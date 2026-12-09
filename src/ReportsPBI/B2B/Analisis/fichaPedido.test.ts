import { describe, expect, it } from 'vitest';
import type { LineaPedidoB2B } from '../clienteB2B';
import { esNivelPedido } from './AnalisisB2BPage';
import { agruparLineas, fechaFicha, repartir } from './FichaPedidoB2B';

const linea = (parcial: Partial<LineaPedidoB2B>): LineaPedidoB2B => ({
  linea: '0', cliente: 'C', codigoCliente: 'C1', fecha: null, entrega: null, estadoPedido: 'O', temporada: 'S27',
  almacen: 'A', articulo: 'M1.01.S', modelo: 'M1', descripcion: 'Vestido', color: 'ROJO', talla: 'S', familia: 'Vestido',
  estadoLinea: 'O', anulada: 'N', incidencia: 'N', unidades: 0, pendiente: 0, importe: 0, picking: 0, asignado: 0,
  transito: 0, disponible: null, finServicio: null, bloqueado: 'NO', ...parcial,
});

describe('ficha de pedido B2B', () => {
  it('reparte lo pendiente en picking › asignado › tránsito › sin cubrir', () => {
    const r = repartir([linea({ unidades: 10, pendiente: 8, picking: 2, asignado: 3, transito: 5, importe: 100 })]);
    expect(r).toMatchObject({ unidades: 10, servido: 2, picking: 2, asignado: 3, transito: 3, sinCubrir: 0, importe: 100 });
    const falta = repartir([linea({ unidades: 4, pendiente: 4, picking: 1 })]);
    expect(falta).toMatchObject({ servido: 0, picking: 1, sinCubrir: 3 });
  });

  it('las anuladas, las de incidencia y lo pendiente de una línea cerrada cuentan como cancelado', () => {
    const r = repartir([
      linea({ unidades: 3, pendiente: 3, anulada: 'Y' }),
      linea({ unidades: 2, pendiente: 2, incidencia: 'Y' }),
      linea({ unidades: 5, pendiente: 1, estadoLinea: 'C' }),
    ]);
    expect(r).toMatchObject({ unidades: 10, cancelado: 6, servido: 4, sinCubrir: 0 });
  });

  it('agrupa por modelo y color', () => {
    const grupos = agruparLineas([
      linea({ linea: '0', talla: 'S', unidades: 1 }),
      linea({ linea: '1', talla: 'M', unidades: 2 }),
      linea({ linea: '2', color: 'AZUL', unidades: 4 }),
    ]);
    expect(grupos.map((g) => [g.modelo, g.color, g.lineas.length, g.reparto.unidades])).toEqual([
      ['M1', 'ROJO', 2, 3],
      ['M1', 'AZUL', 1, 4],
    ]);
  });

  it('formatea fechas y detecta el nivel de pedido', () => {
    expect(fechaFicha('2026-11-15T00:00:00')).toBe('15/11/2026');
    expect(fechaFicha(null)).toBe('—');
    expect(esNivelPedido({ tabla: 'PedidosB2B', columna: 'NumeroPedido', etiqueta: 'Pedido' })).toBe(true);
    expect(esNivelPedido({ tabla: 'LOL_PBICLIENTES', columna: 'RazonSocial', etiqueta: 'Cliente' })).toBe(false);
  });
});
