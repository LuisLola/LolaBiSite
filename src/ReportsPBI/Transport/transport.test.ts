import { describe, expect, it } from 'vitest';
import type { Panel } from '../../domain/types';
import { PAGINAS_TRANSPORT, panelDeTransport, primeraRutaTransport } from './accesoTransport';
import { enlaceSeguimiento, parametrosTransport, type MetadatosTransport } from './clienteTransport';
import {
  FILTROS_TRANSPORT_INICIALES,
  consultaTransport,
  normalizarFiltrosTransport,
  rangoPeriodo,
  textoValor,
} from './filtrosTransport';
import { dias, entero, fechaHora, intervalo, mes, nombrePais, porcentaje } from './formatoTransport';

const md = {
  opcionesFiltros: { estado: ['Entregado', 'En curso'], segmento: ['B2B', 'B2C'], origen: ['Reposicion', ''] },
} as unknown as MetadatosTransport;

describe('filtros de transportes', () => {
  it('por defecto, los dos últimos meses como el segmentador de Power BI', () => {
    expect(rangoPeriodo(FILTROS_TRANSPORT_INICIALES, new Date(2026, 11, 8))).toEqual({ desde: '2026-10-08', hasta: '2026-12-08' });
    // 31 de mayo menos dos meses: 31 de marzo; 30 de abril: último de febrero
    expect(rangoPeriodo(FILTROS_TRANSPORT_INICIALES, new Date(2026, 3, 30)).desde).toBe('2026-02-28');
    expect(rangoPeriodo({ ...FILTROS_TRANSPORT_INICIALES, periodo: 'ultimos7Dias' }, new Date(2026, 11, 8))).toEqual({ desde: '2026-12-02', hasta: '2026-12-08' });
    expect(rangoPeriodo({ ...FILTROS_TRANSPORT_INICIALES, periodo: 'mesActual' }, new Date(2026, 11, 8)).desde).toBe('2026-12-01');
    const raro = { ...FILTROS_TRANSPORT_INICIALES, periodo: 'personalizado' as const, desde: '2026-12-10', hasta: '2026-12-01' };
    expect(rangoPeriodo(raro, new Date(2026, 11, 8))).toEqual({ desde: '2026-12-01', hasta: '2026-12-01' });
  });

  it('manda solo valores que existen, y nada si están todos marcados', () => {
    const estado = { ...FILTROS_TRANSPORT_INICIALES, valores: { estado: ['Entregado', 'En curso'], segmento: ['B2B', 'X'], origen: [''] } };
    const c = consultaTransport(estado, md, new Date(2026, 11, 8));
    expect(c.valores).toEqual({ segmento: ['B2B'], origen: [''] });
    expect(parametrosTransport(c)).toEqual({ desde: '2026-10-08', hasta: '2026-12-08', filtros: { segmento: ['B2B'], origen: [''] } });
    expect(parametrosTransport({ ...c, valores: {} })).not.toHaveProperty('filtros');
    expect(textoValor('origen', '')).toBe('Sin picking enlazado');
  });

  it('normaliza un estado guardado corrupto', () => {
    expect(normalizarFiltrosTransport('x')).toEqual(FILTROS_TRANSPORT_INICIALES);
    expect(normalizarFiltrosTransport({ periodo: 'siempre', desde: 'ayer', valores: { estado: ['Entregado', 3], otro: ['x'] } }))
      .toEqual({ ...FILTROS_TRANSPORT_INICIALES, valores: { estado: ['Entregado'] } });
  });
});

describe('formatos de transportes', () => {
  it('pinta números, fechas y países en español', () => {
    expect(entero(20151)).toBe('20.151');
    expect(entero(null)).toBe('—');
    expect(porcentaje(0.8645)).toBe('86,5 %');
    expect(dias(1.3537)).toBe('1,4 d');
    expect(fechaHora('2026-12-07T19:49:00')).toBe('07/12/2026, 19:49');
    expect(fechaHora('2026-12-07T00:00:00')).toBe('07/12/2026');
    expect(mes('2026-10')).toBe('oct 2026');
    expect(nombrePais('ES')).toBe('España');
    expect(nombrePais('EL')).toBe('Grecia');
    expect(nombrePais('')).toBe('(Sin país)');
    expect(intervalo(new Date(2026, 0, 1, 10), new Date(2026, 0, 1, 10, 30))).toBe('30 min');
    expect(intervalo(new Date(2026, 0, 1), new Date(2026, 0, 4))).toBe('3,0 días');
  });
});

describe('acceso a transportes', () => {
  it('se abre con el panel «LC - Analisis Transportes» del catálogo', () => {
    const panel = { pageName: PAGINAS_TRANSPORT.seguimiento } as Panel;
    expect(panelDeTransport([panel], 'seguimiento')).toBe(panel);
    expect(primeraRutaTransport([panel])).toBe('/logistica/transportes');
    expect(primeraRutaTransport([])).toBeNull();
  });
});

describe('enlace de seguimiento del transportista', () => {
  it('deja pasar las direcciones web y nada más', () => {
    expect(enlaceSeguimiento('https://www.ups.com/track?loc=es_ES&tracknum=1Z0000000000000001')).toBe('https://www.ups.com/track?loc=es_ES&tracknum=1Z0000000000000001');
    expect(enlaceSeguimiento(' https://www.seur.com/miseur/mis-envios?tracking=123 ')).toBe('https://www.seur.com/miseur/mis-envios?tracking=123');
    expect(enlaceSeguimiento('javascript:alert(1)')).toBeNull();
    expect(enlaceSeguimiento('no es un enlace')).toBeNull();
    expect(enlaceSeguimiento('')).toBeNull();
    expect(enlaceSeguimiento(null)).toBeNull();
  });
});
