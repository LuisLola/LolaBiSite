import { describe, expect, it } from 'vitest';
import type { FilaPlan } from '../B2B/PlanServicio/clientePlan';
import type { FilaCobertura } from './clienteStock';
import { calendarioCartera, codigoColor, cruzarCobertura, lunesDe, modelosCartera, sumarReparto } from './carteraB2B';

const plan = (o: Record<string, unknown>) => o as unknown as FilaPlan;
const stock = (r: string, k: string, libre: number, libreOtros = 0, caminoLibre = 0): FilaCobertura => ({
  r, k, fisico: libre, comprometido: 0, libre, enCamino: caminoLibre, caminoLibre, libreOtros,
  descripcion: null, descripcionColor: null, familia: null, subfamilia: null, temporada: null, marca: null, imagen: null,
});

describe('cartera B2B', () => {
  it('separa el código de color y el lunes de la semana', () => {
    expect(codigoColor('001 - BLANCO')).toBe('001');
    expect(codigoColor(null)).toBe('');
    expect(lunesDe('2026-12-08T00:00:00')).toBe('2026-12-07');
    expect(lunesDe('2026-12-13')).toBe('2026-12-07');
    expect(lunesDe('2026-12-07')).toBe('2026-12-07');
  });

  it('lee la cartera por modelo-color y descarta lo que no tiene pendiente', () => {
    const m = modelosCartera([
      plan({ 'Ref. Modelo': 'A', Color: '001 - BLANCO - ROTO', pendiente: 10, faltas: 4, asignado: 6 }),
      plan({ 'Ref. Modelo': 'B', Color: '002 - NEGRO', pendiente: 0 }),
    ]);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ r: 'A', k: '001', color: 'BLANCO - ROTO', faltas: 4, asignado: 6, transito: 0 });
  });

  it('cubre las faltas con libre, camino, traspaso, compra y deja el resto sin cubrir', () => {
    const modelos = modelosCartera([
      plan({ 'Ref. Modelo': 'A', Color: '001 - X', pendiente: 20, faltas: 10 }),
      plan({ 'Ref. Modelo': 'B', Color: '001 - X', pendiente: 5, faltas: 0, asignado: 5 }),
      plan({ 'Ref. Modelo': 'C', Color: '002 - Y', pendiente: 8, faltas: 8 }),
      plan({ 'Ref. Modelo': 'C', Color: '003 - Z', pendiente: 6, faltas: 6 }),
      plan({ 'Ref. Modelo': 'D', Color: '001 - X', pendiente: 3, faltas: 3 }),
      plan({ 'Ref. Modelo': 'E', Color: '001 - X', pendiente: 4, faltas: 4 }),
    ]);
    const r = cruzarCobertura(
      modelos,
      [stock('A', '001', 3, 2), stock('D', '001', 5), stock('E', '001', 1, 0, 9)],
      [
        { Referencia_modelo: 'A', Codigo_de_color: '001', sinEntrada: 4, previstaDesde: '2027-01-04', previstaHasta: '2027-01-11', lineas: 2 },
        // C solo con el modelo (color «000»): 10 uds para sus dos colores.
        { Referencia_modelo: 'C', Codigo_de_color: '000', sinEntrada: 10, previstaDesde: '2027-02-01', previstaHasta: '2027-02-01', lineas: 1 },
      ],
    );
    const a = r.find((m) => m.r === 'A')!;
    expect(a.reparto).toEqual({ libre: 3, camino: 0, traspaso: 2, compra: 4, sinCubrir: 1 });
    expect(r.find((m) => m.r === 'E')!).toMatchObject({ veredicto: 'camino', reparto: { libre: 1, camino: 3 } });
    expect(a.veredicto).toBe('sinCubrir');
    expect(a.compra).toMatchObject({ unidades: 4, desde: '2027-01-04', deModelo: false });
    expect(r.find((m) => m.r === 'B')!.veredicto).toBe('cubierto');
    expect(r.find((m) => m.r === 'D')!).toMatchObject({ veredicto: 'libre', reparto: { libre: 3, camino: 0, traspaso: 0, compra: 0, sinCubrir: 0 } });
    const c2 = r.find((m) => m.r === 'C' && m.k === '002')!;
    const c3 = r.find((m) => m.r === 'C' && m.k === '003')!;
    expect(c2).toMatchObject({ veredicto: 'compra', reparto: { compra: 8 } });
    expect(c3.reparto).toEqual({ libre: 0, camino: 0, traspaso: 0, compra: 2, sinCubrir: 4 });
    expect(c3.compra?.deModelo).toBe(true);
    // Ordenado por faltas.
    expect(r.map((m) => m.r)).toEqual(['A', 'C', 'C', 'E', 'D', 'B']);
    expect(sumarReparto(r)).toEqual({ libre: 7, camino: 3, traspaso: 2, compra: 14, sinCubrir: 5, faltas: 31 });
  });

  it('pone tránsito y compras en su semana, con lo pasado aparte', () => {
    const F = 'Fecha disponibilidad (línea del articulo)';
    const cal = calendarioCartera(
      [
        plan({ [F]: null, transito: 0, faltas: 100 }),
        plan({ [F]: '2026-11-30T00:00:00', transito: 50 }),
        plan({ [F]: '2026-12-09T00:00:00', transito: 20 }),
        plan({ [F]: '2026-12-21T00:00:00', transito: 5 }),
      ],
      [
        { semana: '2026-12-07T00:00:00', sinEntrada: 7, previstaDesde: null, previstaHasta: null, lineas: 1 },
        { semana: '2027-03-01T00:00:00', sinEntrada: 9, previstaDesde: null, previstaHasta: null, lineas: 1 },
        { semana: null, sinEntrada: 3, previstaDesde: null, previstaHasta: null, lineas: 1 },
      ],
      '2026-12-08',
      2,
    );
    expect(cal.atrasado).toEqual({ transito: 50, compras: 0 });
    expect(cal.semanas).toEqual([
      { semana: '2026-12-07', transito: 20, compras: 7 },
      { semana: '2026-12-21', transito: 5, compras: 0 },
    ]);
    expect(cal.despues).toEqual({ transito: 0, compras: 9 });
    expect(cal.sinFecha).toEqual({ transito: 0, compras: 3 });
  });
});
