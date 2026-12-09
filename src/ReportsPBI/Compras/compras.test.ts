import { describe, expect, it } from 'vitest';
import { cuerpoConsulta, textoNivel, valorNivel, type MetadatosCompras } from './clienteCompras';
import { fecha, hitosPedido, parte } from './ComprasComun';
import { consultaCompras, FILTROS_COMPRAS_INICIALES, normalizarFiltrosCompras, temporadaCompras } from './filtrosCompras';
import { tramosPeriodo } from './PedidosCompraPage';

const md: MetadatosCompras = {
  modelo: 'PurchaseOrders',
  recepcionMinima: '',
  recepcionMaxima: '',
  lineas: 10,
  temporadaActual: 'S27',
  filtros: { proveedor: { etiqueta: 'Proveedor' } },
  opcionesFiltros: { temporada: [{ valor: 'S27', unidades: 1, pendiente: 1 }, { valor: 'W26', unidades: 1, pendiente: 0 }] },
  dimensiones: { proveedor: 'Proveedor' },
};

describe('filtros de compras', () => {
  it('normaliza lo guardado y descarta lo que no vale', () => {
    const f = normalizarFiltrosCompras({ temporada: 'W26', valores: { proveedor: ['A', 3], raro: ['x'] }, recepcionDesde: '2026-01-01', recepcionHasta: 'ayer', buscar: 7 });
    expect(f).toEqual({ temporada: 'W26', valores: { proveedor: ['A'] }, recepcionDesde: '2026-01-01', recepcionHasta: '', buscar: '' });
    expect(normalizarFiltrosCompras(null)).toBe(FILTROS_COMPRAS_INICIALES);
  });

  it('usa la temporada del servidor si no hay elegida o ya no existe; "" son todas', () => {
    expect(temporadaCompras(FILTROS_COMPRAS_INICIALES, md)).toBe('S27');
    expect(temporadaCompras({ ...FILTROS_COMPRAS_INICIALES, temporada: 'W26' }, md)).toBe('W26');
    expect(temporadaCompras({ ...FILTROS_COMPRAS_INICIALES, temporada: 'X99' }, md)).toBe('S27');
    expect(temporadaCompras({ ...FILTROS_COMPRAS_INICIALES, temporada: '' }, md)).toBe('');
  });

  it('arma el cuerpo sin filtros vacíos', () => {
    const c = consultaCompras({ ...FILTROS_COMPRAS_INICIALES, valores: { proveedor: ['A'] }, buscar: ' 15338 ' }, md);
    expect(cuerpoConsulta(c, { nivel: 'pedido' })).toEqual({ filtros: { proveedor: ['A'], temporada: ['S27'] }, buscar: '15338', nivel: 'pedido' });
  });
});

describe('niveles', () => {
  it('filtra por la clave y enseña la etiqueta en semana y mes', () => {
    const fila = { AñoSemanaKey: 202652, AñoSemana: '2026-52', Proveedor: '' };
    expect(valorNivel(fila, 'semana')).toBe(202652);
    expect(textoNivel(fila, 'semana')).toBe('2026-52');
    expect(textoNivel(fila, 'proveedor')).toBe('(En blanco)');
  });
});

describe('previsión de llegadas', () => {
  it('reparte almacén, en camino, pendiente a tiempo y atrasado', () => {
    const t = tramosPeriodo({ clave: 1, inicio: null, unidades: 100, pendiente: 40, atrasado: 15, recibidas: 60, almacen: 25, transito: 35, pedidos: 2 });
    expect(t).toEqual({ almacen: 25, camino: 35, pendiente: 25, atrasado: 15 });
  });

  it('no da tramos negativos con datos incompletos', () => {
    const t = tramosPeriodo({ clave: 1, inicio: null, unidades: 10, pendiente: null, atrasado: null, recibidas: 5, almacen: 8, transito: null, pedidos: 1 });
    expect(t).toEqual({ almacen: 8, camino: 0, pendiente: 0, atrasado: 0 });
  });
});

describe('ficha del pedido', () => {
  it('ordena los hitos y prefiere el delivery actualizado', () => {
    const h = hitosPedido({ FechaPedido: '2026-01-02', delivery: '2026-03-01', deliveryActualizada: '2026-03-10', primeraEntrada: '2026-03-20T00:00:00' });
    expect(h.map((x) => x.clave)).toEqual(['pedido', 'delivery', 'embarque', 'entrada', 'prevista', 'almacen']);
    expect(h[1]!.fecha).toBe('2026-03-10');
    expect(h[2]!.fecha).toBeNull();
  });

  it('formatea fechas y descarta las imposibles del origen', () => {
    expect(fecha('2026-03-20T00:00:00')).toBe('20/03/2026');
    expect(fecha('0204-02-25')).toBe('—');
    expect(parte(5, 0)).toBeNull();
    expect(parte(1, 4)).toBe(0.25);
  });
});
