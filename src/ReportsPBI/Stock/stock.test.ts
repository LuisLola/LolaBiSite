import { describe, expect, it } from 'vitest';
import type { AlmacenStock, FilaStock, MetadatosStock } from './clienteStock';
import {
  cruceTemporadaGrupo,
  edadTemporada,
  euros,
  fichasTiendas,
  intensidad,
  ordenarFichas,
  ordenarTemporadas,
  porGrupo,
  unidadesCortas,
} from './analisisStock';

const almacen = (codigo: string, grupo: AlmacenStock['grupo'], extra: Partial<AlmacenStock> = {}): AlmacenStock => ({
  codigo, nombre: codigo, grupo, tipo: null, territorio: null, areaManager: null, apertura: null, cierre: null, tiendaDe: null, conStock: true, central: null, ...extra,
});

const md: MetadatosStock = {
  modelo: 'Stock',
  grupos: [
    { clave: 'tiendas', nombre: 'Tiendas', venta: true },
    { clave: 'corners', nombre: 'Corners', venta: true },
    { clave: 'transitoTienda', nombre: 'En camino a tienda', venta: false },
    { clave: 'rmt', nombre: 'Almacén RMT', venta: false },
    { clave: 'otros', nombre: 'Otros almacenes', venta: false },
  ],
  almacenes: [
    almacen('4-T001L', 'tiendas', { nombre: 'Serrano' }),
    almacen('4-T001T', 'transitoTienda', { tiendaDe: '4-T001L' }),
    almacen('4-T002L', 'corners', { nombre: 'Corner' }),
    almacen('4-T002T', 'transitoTienda', { tiendaDe: '4-T002L' }),
    almacen('4-C003L', 'rmt'),
  ],
  reposicion: ['4-C003L'],
  perfiles: [],
  temporadaActual: 'F26',
  opcionesFiltros: {},
  dimensiones: {} as MetadatosStock['dimensiones'],
  avisos: [],
};

const fila = (WhsCode: string, unidades: number, extra: Record<string, string | number> = {}): FilaStock => ({
  WhsCode, unidades, valor: unidades * 100, modelos: Math.ceil(unidades / 4), skus: unidades, comprometido: 0, solicitado: 0, ...extra,
});

describe('stock: formato y temporadas', () => {
  it('formatea unidades y euros', () => {
    expect(unidadesCortas(1_246_540)).toBe('1,25 M');
    expect(unidadesCortas(170_569)).toBe('171 k');
    expect(unidadesCortas(5886)).toBe('5.886');
    expect(euros(141_584_474)).toBe('141,6 M€');
    expect(euros(62_400)).toBe('62 k€');
  });

  it('ordena temporadas de la más nueva a la más vieja', () => {
    expect(ordenarTemporadas(['S26', '000', 'F26', 'S27', 'F25', 'F26'])).toEqual(['S27', 'F26', 'S26', 'F25', '000']);
  });

  it('la edad de una temporada frente a la en curso', () => {
    expect(edadTemporada('S27', 'F26')).toBe('proxima');
    expect(edadTemporada('F26', 'F26')).toBe('actual');
    expect(edadTemporada('S26', 'F26')).toBe('anterior');
    expect(edadTemporada('F25', 'F26')).toBe('antigua');
    expect(edadTemporada('000', 'F26')).toBe('sin');
  });
});

describe('stock: agrupaciones', () => {
  it('suma por grupo sin los vacíos y con los almacenes ordenados', () => {
    const g = porGrupo([fila('4-T001L', 10), fila('4-T002L', 5), fila('4-C003L', 100), fila('4-T001T', 3), fila('X-RARO', 2)], md);
    expect(g.map((b) => [b.grupo, b.unidades])).toEqual([['tiendas', 10], ['corners', 5], ['transitoTienda', 3], ['rmt', 100], ['otros', 2]]);
    expect(g.find((b) => b.grupo === 'otros')?.almacenes[0]?.almacen.nombre).toBe('X-RARO');
  });

  it('monta la ficha de cada tienda con su tránsito y la edad del stock', () => {
    const fichas = fichasTiendas(
      [fila('4-T001L', 40), fila('4-T001T', 7), fila('4-T002T', 9), fila('4-C003L', 1000)],
      [fila('4-T001L', 30, { temporada: 'F26' }), fila('4-T001L', 4, { temporada: 'S27' }), fila('4-T001L', 6, { temporada: 'F24' })],
      md,
    );
    expect(fichas.map((f) => f.almacen.codigo)).toEqual(['4-T001L', '4-T002L']);
    const serrano = fichas[0]!;
    expect(serrano.enCamino).toBe(7);
    expect(serrano.profundidad).toBe(4);
    expect(serrano.pctActual).toBeCloseTo(34 / 40);
    expect(serrano.pctAntigua).toBeCloseTo(6 / 40);
    expect(fichas[1]).toMatchObject({ unidades: 0, enCamino: 9, profundidad: null });
    expect(ordenarFichas(fichas, 'enCamino', false).map((f) => f.almacen.codigo)).toEqual(['4-T002L', '4-T001L']);
    expect(ordenarFichas(fichas, 'nombre', true).map((f) => f.almacen.nombre)).toEqual(['Corner', 'Serrano']);
  });

  it('cruza temporada y ubicación', () => {
    const c = cruceTemporadaGrupo([
      fila('4-T001L', 30, { temporada: 'F26' }), fila('4-T002L', 5, { temporada: 'F24' }), fila('4-C003L', 90, { temporada: 'F26' }),
    ], md);
    expect(c.temporadas).toEqual(['F26', 'F24']);
    expect(c.grupos.map((g) => g.grupo)).toEqual(['tiendas', 'corners', 'rmt']);
    expect(c.celda('F26', 'rmt')).toBe(90);
    expect(c.celda('F24', 'rmt')).toBe(0);
    expect(c.totalTemporada.get('F26')).toBe(120);
    expect(c.maximo).toBe(90);
    expect(intensidad(90, 90)).toBe(1);
    expect(intensidad(0, 90)).toBe(0);
  });
});
