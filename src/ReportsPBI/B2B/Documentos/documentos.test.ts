import { describe, expect, it } from 'vitest';
import { parametrosFacturacion, type MesFacturacion, type ResumenFacturacion } from '../clienteB2B';
import {
  cierrePosible,
  diasDesde,
  eurosCortos,
  evolucion,
  fechaCorta,
  hastaFacturacion,
  marcasEje,
  pendienteTrasAno,
  porFacturarMes,
  serieAnual,
  suma,
  textoPeriodo,
  tramoMes,
  unAnoAntes,
} from './facturacion';

const cliente = { tabla: 'LOL_PBICLIENTES', columna: 'RazonSocial', etiqueta: 'Cliente' };
const base = { hasta: '2026-12-08', temporada: '', valores: [], textos: [] };

describe('parametrosFacturacion', () => {
  it('sin temporada no la manda; los padres van como filtro', () => {
    const p = parametrosFacturacion({ ...base, muestrario: 'sin', padres: [{ campo: cliente, valor: 'X' }] } as never, 'niveles', { nivel: cliente as never, limite: 200 });
    expect(p).toMatchObject({ modo: 'niveles', hasta: '2026-12-08', muestrario: 'sin', limite: 200 });
    expect('temporada' in p).toBe(false);
    expect(p.filtros).toHaveLength(1);
    expect('nivel' in p).toBe(true);
  });

  it('la temporada es opcional; el tipo sólo va con documentos', () => {
    expect(parametrosFacturacion({ ...base, temporada: 'F26' }, 'resumen', { tipo: 'mes' })).toEqual({
      modo: 'resumen', hasta: '2026-12-08', temporada: 'F26', filtros: [], contiene: [],
    });
    expect(parametrosFacturacion(base, 'documentos', { tipo: 'abiertas', limite: 500 })).toMatchObject({ tipo: 'abiertas', limite: 500 });
  });
});

describe('fechas', () => {
  it('fecha de corte: la elegida u hoy, nunca después de la del modelo', () => {
    const hoy = new Date(2026, 11, 9);
    expect(hastaFacturacion('', '2026-12-09', hoy)).toBe('2026-12-09');
    expect(hastaFacturacion('', '2026-12-05', hoy)).toBe('2026-12-05');
    expect(hastaFacturacion('2026-06-30', '2026-12-09', hoy)).toBe('2026-06-30');
    expect(hastaFacturacion('2027-01-10', '2026-12-09', hoy)).toBe('2026-12-09');
  });

  it('textos del periodo y comparable', () => {
    expect(textoPeriodo('2026-12-08')).toBe('Diciembre 2026 · a 8 dic');
    expect(unAnoAntes('2026-12-08')).toBe('2025-12-08');
    expect(unAnoAntes('2028-02-29')).toBe('2027-02-28');
    expect(tramoMes('2025-12-08')).toBe('1–8 dic 2025');
    expect(tramoMes('2025-12-01')).toBe('1 dic 2025');
    expect(fechaCorta('2026-09-25T00:00:00')).toBe('25/09/2026');
    expect(fechaCorta(null)).toBe('—');
    expect(diasDesde('2026-12-01T00:00:00', new Date(2026, 11, 9))).toBe(8);
  });
});

describe('cifras', () => {
  const r = { netoMes: 100_000, servidoSinFacturar: 40_000, pendienteMes: 300_000, pendienteAtrasado: 600_000 } as unknown as ResumenFacturacion;

  it('por facturar = servido sin facturar + entrega este mes (sin lo atrasado)', () => {
    expect(porFacturarMes(r)).toBe(340_000);
    expect(cierrePosible(r)).toBe(440_000);
    expect(porFacturarMes(null)).toBeNull();
  });

  it('evolución contra un año anterior negativo o vacío', () => {
    expect(evolucion(120, 100)).toBeCloseTo(0.2);
    expect(evolucion(50, -100)).toBeCloseTo(1.5);
    expect(evolucion(5, 0)).toBeNull();
    expect(suma([null, null])).toBeNull();
    expect(suma([1, null, 2])).toBe(3);
  });

  it('serie anual: 12 meses, el en curso a medias con su por facturar, los futuros con lo pendiente', () => {
    const filas: MesFacturacion[] = [
      { mes: 202501, facturado: 3_000_000, abonado: 200_000, pendiente: null },
      { mes: 202601, facturado: 4_000_000, abonado: 100_000, pendiente: null },
      { mes: 202610, facturado: 100, abonado: 10, pendiente: null },
      { mes: 202610, facturado: null, abonado: null, pendiente: 5 },
      { mes: 202611, facturado: null, abonado: null, pendiente: 70 },
      { mes: 202612, facturado: null, abonado: null, pendiente: 80 },
      { mes: 202701, facturado: null, abonado: null, pendiente: 1_000 },
    ];
    const s = serieAnual(filas, '2026-10-15', r);
    expect(s).toHaveLength(12);
    expect(s[0]).toMatchObject({ mes: 1, actual: 3_900_000, anterior: 2_800_000, parcial: false, futuro: false, porFacturar: null });
    expect(s[9]).toMatchObject({ actual: 90, parcial: true, porFacturar: 340_000 });
    expect(s[10]).toMatchObject({ actual: null, futuro: true, porFacturar: 70 });
    expect(s[11]!.porFacturar).toBe(80);
    expect(pendienteTrasAno(filas, '2026-10-15')).toBe(1_000);
  });

  it('formato corto y eje', () => {
    expect(eurosCortos(5_123_456)).toBe('5,1 M€');
    expect(eurosCortos(12_300_000)).toBe('12 M€');
    expect(eurosCortos(850_400)).toBe('850 k€');
    expect(eurosCortos(1_234)).toBe('1 k€');
    expect(eurosCortos(900)).toBe('900 €');
    expect(marcasEje(5_800_000)).toEqual([0, 2_000_000, 4_000_000, 6_000_000]);
    expect(marcasEje(0)).toEqual([0]);
  });
});
