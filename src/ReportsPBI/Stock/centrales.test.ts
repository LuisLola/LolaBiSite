import { describe, expect, it } from 'vitest';
import type { AlmacenStock, FilaStock, FilaTalla, MetadatosStock } from './clienteStock';
import { almacenesDePerfil, cifrasDe, disponibleDe, faltaDe, matrizCentral, modelosPorTalla, nombresCompras } from './centralesStock';

const central = (codigo: string, nombre: string, sitio: 'RMT' | 'DC', canal: number, nombreCanal: string, clase: 'fisico' | 'transito' | 'devoluciones'): AlmacenStock => ({
  codigo, nombre, grupo: 'rmt', tipo: null, territorio: null, areaManager: null, apertura: null, cierre: null, tiendaDe: null, conStock: true,
  central: { sitio, canal, nombreCanal, clase },
});

const md = {
  almacenes: [
    central('4-C003L', 'B2C RMT', 'RMT', 3, 'B2C', 'fisico'),
    central('4-C003T', 'B2C Tránsito a RMT', 'RMT', 3, 'B2C', 'transito'),
    central('4-C403L', 'B2C DC', 'DC', 3, 'B2C', 'fisico'),
    central('4-C004L', 'Marketplaces RMT', 'RMT', 4, 'Marketplaces', 'fisico'),
    central('4-C401L', 'B2B DC', 'DC', 1, 'B2B', 'fisico'),
    central('4-C003D', 'B2C Devoluciones a RMT', 'RMT', 3, 'B2C', 'devoluciones'),
  ],
  perfiles: [
    { clave: 'retail', nombre: 'Retail y online', canales: [3, 4], almacenes: ['4-C003L', '4-C003T', '4-C403L', '4-C004L'] },
    { clave: 'b2b', nombre: 'Multimarca', canales: [1], almacenes: ['4-C401L'] },
  ],
} as unknown as MetadatosStock;

const fila = (WhsCode: string, unidades: number, comprometido = 0): FilaStock => ({ WhsCode, unidades, comprometido, valor: 0, modelos: 0, skus: 0, solicitado: 0 });

describe('stock central por departamento', () => {
  it('cada perfil ve sus almacenes, y compras los conoce por nombre', () => {
    expect(almacenesDePerfil(md, 'retail').map((a) => a.codigo)).toEqual(['4-C003L', '4-C003T', '4-C403L', '4-C004L']);
    expect(almacenesDePerfil(md, 'retail', 'DC').map((a) => a.codigo)).toEqual(['4-C403L']);
    expect(nombresCompras(almacenesDePerfil(md, 'retail'), ['Lola - B2C RMT', 'Lola - B2C DC', 'Lola - B2B DC'])).toEqual(['Lola - B2C RMT', 'Lola - B2C DC']);
  });

  it('disponible y lo comprometido sin físico', () => {
    expect(disponibleDe(cifrasDe(10, 4))).toBe(6);
    expect(disponibleDe(cifrasDe(10, 14))).toBe(0);
    expect(faltaDe(cifrasDe(10, 14))).toBe(4);
  });

  it('monta la matriz canal × sitio con tránsitos y devoluciones aparte', () => {
    const m = matrizCentral([fila('4-C003L', 100, 10), fila('4-C403L', 50, 60), fila('4-C003T', 30, 30), fila('4-C004L', 7), fila('4-C003D', 2), fila('4-T001L', 999)], md);
    expect(m.sitios).toEqual(['RMT', 'DC']);
    expect(m.filas.map((f) => f.nombre)).toEqual(['B2C', 'Marketplaces']);
    const b2c = m.filas[0]!;
    expect(b2c.sitios.RMT).toEqual(cifrasDe(100, 10));
    expect(b2c.sitios.DC).toEqual(cifrasDe(50, 60));
    expect(b2c.enCamino.fisico).toBe(30);
    expect(b2c.devoluciones).toBe(2);
    // Lo libre de RMT no se lo come lo que sobra comprometido en el DC.
    expect(m.total.total).toEqual({ fisico: 157, comprometido: 70, disponible: 97, falta: 10 });
    expect(m.hayDevoluciones).toBe(true);
  });

  it('agrupa las tallas de cada modelo, en orden de talla', () => {
    const base = { Referencia_modelo: 'LF1', Codigo_de_color: '001', orden: 9, descripcion: 'Abrigo', descripcionColor: 'NEGRO', familia: null, subfamilia: null, temporada: 'F26', marca: 'LOLA', imagen: null, pvp: 199 };
    const filas: FilaTalla[] = [
      { ...base, talla: 'M', ordenTalla: '02', almacen: '4-C003L', fisico: 5, comprometido: 1 },
      { ...base, talla: 'S', ordenTalla: '01', almacen: '4-C003L', fisico: 3, comprometido: 0 },
      { ...base, talla: 'S', ordenTalla: '01', almacen: '4-C403L', fisico: 4, comprometido: 0 },
      { ...base, talla: 'S', ordenTalla: '01', almacen: '4-C003T', fisico: 6, comprometido: 6 },
    ];
    const [m] = modelosPorTalla(filas, md);
    expect(m!.tallas.map((t) => t.talla)).toEqual(['S', 'M']);
    expect(m!.sitios).toEqual(['RMT', 'DC']);
    expect(m!.tallas[0]!.sitios.DC).toEqual(cifrasDe(4, 0));
    expect(m!.tallas[0]!.enCamino).toBe(6);
    expect(m!.total).toEqual({ fisico: 12, comprometido: 1, disponible: 11, falta: 0 });
    expect(m!.descripcion).toBe('Abrigo');
  });
});
