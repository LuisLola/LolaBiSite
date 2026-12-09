import { describe, expect, it } from 'vitest';
import { parametrosDocumentos, type FilaDocumentos, type MesDocumentos } from '../clienteB2B';
import { alinearMeses, fechaCorta, nombreMes, tramosPedido } from './FacturadoAbiertoB2BPage';

const cliente = { tabla: 'LOL_PBICLIENTES', columna: 'RazonSocial', etiqueta: 'Cliente' };

describe('parametrosDocumentos', () => {
  it('niveles lleva el nivel; los padres van como filtro', () => {
    const p = parametrosDocumentos(
      { temporada: 'F26', valores: [], textos: [], muestrario: 'sin', padres: [{ campo: cliente, valor: 'X' }] } as never,
      'niveles',
      cliente as never,
      200,
    );
    expect(p).toMatchObject({ modo: 'niveles', temporada: 'F26', muestrario: 'sin', limite: 200 });
    expect(p.filtros).toHaveLength(1);
    expect('nivel' in p).toBe(true);
  });

  it('los demás modos no llevan nivel', () => {
    const p = parametrosDocumentos({ temporada: 'F26', valores: [], textos: [] }, 'resumen', cliente as never);
    expect(p).toEqual({ modo: 'resumen', temporada: 'F26', filtros: [], contiene: [] });
  });
});

describe('formato y series', () => {
  it('fechas y meses', () => {
    expect(fechaCorta('2026-09-25T00:00:00')).toBe('25/09/2026');
    expect(fechaCorta(null)).toBe('—');
    expect(nombreMes('202609')).toBe('sep 26');
  });

  it('alinea la comparable con el mismo mes del año siguiente', () => {
    const filas: MesDocumentos[] = [
      { serie: 'actual', mes: '202609', facturado: 10, abonado: null, abiertas: null },
      { serie: 'comparada', mes: '202509', facturado: 7, abonado: null, abiertas: null },
      { serie: 'comparada', mes: '202601', facturado: 1, abonado: null, abiertas: null },
    ];
    const r = alinearMeses(filas);
    expect(r.map((m) => m.mes)).toEqual(['202609', '202701']);
    expect(r[0]!.actual?.facturado).toBe(10);
    expect(r[0]!.comparada?.facturado).toBe(7);
    expect(r[1]!.actual).toBeNull();
  });

  it('reparte el pedido sin tramos negativos', () => {
    const f = { neto: 100, abiertas: 40, vencidas: 15, servidoSinFacturar: -3, pendienteServir: 20 } as unknown as FilaDocumentos;
    expect(tramosPedido(f, false).map((t) => t.valor)).toEqual([60, 25, 15, 0, 20]);
  });
});
