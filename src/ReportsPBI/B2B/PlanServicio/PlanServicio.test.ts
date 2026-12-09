import { describe, expect, it } from 'vitest';
import { parametrosPlan, valorDeFila, type CifrasPlan } from './clientePlan';
import { FILTROS_PLAN_INICIALES, consultaPlan, normalizarFiltrosPlan, temporadaPlan } from './filtrosPlan';
import { TRAMOS, VISTAS_PLAN, fechaPlan, textoNivel, valorTramo, vistaDeUrl } from './PlanServicioPage';

const md = {
  temporadaActual: 'S27',
  opcionesFiltros: { temporada: [{ valor: 'S27', pendiente: 10, lineas: 1 }, { valor: 'F27', pendiente: 1, lineas: 1 }] },
} as never;

describe('filtros del plan', () => {
  it('normaliza lo guardado y descarta lo que no vale', () => {
    const f = normalizarFiltrosPlan({ temporada: 'F27', valores: { semana: [3, {}], pais: [] }, muestrario: 'x', entregaDesde: 'ayer', buscar: 7 });
    expect(f).toEqual({ ...FILTROS_PLAN_INICIALES, temporada: 'F27', valores: { semana: [3] } });
  });

  it('la temporada por defecto es la del servidor; una que no existe, también', () => {
    expect(temporadaPlan(FILTROS_PLAN_INICIALES, md)).toBe('S27');
    expect(temporadaPlan({ ...FILTROS_PLAN_INICIALES, temporada: 'F27' }, md)).toBe('F27');
    expect(temporadaPlan({ ...FILTROS_PLAN_INICIALES, temporada: 'X' }, md)).toBe('S27');
    expect(temporadaPlan({ ...FILTROS_PLAN_INICIALES, temporada: '' }, md)).toBe('');
  });

  it('la consulta lleva la temporada como filtro y sólo lo que tiene valor', () => {
    const c = { ...consultaPlan({ ...FILTROS_PLAN_INICIALES, buscar: '  corte ' }, md), medida: 'importe' as const };
    expect(parametrosPlan(c)).toEqual({ medida: 'importe', filtros: { temporada: ['S27'] }, muestrario: 'sin', buscar: 'corte' });
  });
});

describe('niveles y tramos', () => {
  it('modelo / color baja con las dos columnas', () => {
    expect(valorDeFila('modeloColor', { 'Ref. Modelo': 'LS27', Color: '000 - NEGRO' })).toEqual(['LS27', '000 - NEGRO']);
    expect(valorDeFila('pedido', { 'Nº Pedido Ventas': 264 })).toBe(264);
    expect(textoNivel('modeloColor', ['LS27', '000 - NEGRO'])).toBe('LS27 · 000 - NEGRO');
    expect(textoNivel('fechaFin', '2027-01-30T00:00:00')).toBe('30/01/2027');
    expect(textoNivel('semana', 3)).toBe('Semana 3');
    expect(fechaPlan(null)).toBe('—');
  });

  it('los tramos de servicio suman lo pendiente y el ruido no cuenta', () => {
    const f = { pendiente: 100, picking: 5, q1: 70, q2: 10, q30: 5, retrasado: -1e-9, faltas: 10 } as CifrasPlan;
    expect(TRAMOS.servicio.reduce((s, t) => s + valorTramo(f, t.clave), 0)).toBe(100);
    expect(valorTramo(f, 'retrasado')).toBe(0);
  });
});

describe('una pestaña, dos lecturas', () => {
  it('la URL elige la lectura; por defecto, quincenas', () => {
    expect(vistaDeUrl(null)).toBe('servicio');
    expect(vistaDeUrl('material')).toBe('material');
    expect(vistaDeUrl('otra')).toBe('servicio');
    expect(VISTAS_PLAN.map((v) => v.clave)).toEqual(['servicio', 'material']);
  });
});
