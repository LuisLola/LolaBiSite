/*
 * Filtros del plan de servicio y de material. En sessionStorage, como los del
 * resto de paneles: duran mientras la pestaña está abierta. Los comparten las
 * dos vistas (cambiar de una a otra no pierde lo elegido).
 *
 * Temporada `null` = la de más cartera pendiente (la que da el servidor).
 */
import { useCallback } from 'react';
import { useSyncExternalStore } from '../../../hooks/reactCompat';
import type { ClaveFiltroPlan, ConsultaPlan, MetadatosPlan, ValorPlan } from './clientePlan';

const CLAVE = 'portalbi.planServicio.filtros.v1';

export interface EstadoFiltrosPlan {
  temporada: string | null;
  valores: Partial<Record<ClaveFiltroPlan, ValorPlan[]>>;
  muestrario: '' | 'sin' | 'solo';
  entregaDesde: string;
  entregaHasta: string;
  buscar: string;
}

export const FILTROS_PLAN_INICIALES: EstadoFiltrosPlan = {
  temporada: null,
  valores: {},
  muestrario: 'sin',
  entregaDesde: '',
  entregaHasta: '',
  buscar: '',
};

/** Los filtros de lista que van en «Más filtros» (la temporada va aparte). */
export const FILTROS_LISTA: ClaveFiltroPlan[] = [
  'representante', 'pais', 'almacen', 'tipoPedido', 'semana', 'cubierta',
  'retraso', 'lanzamiento', 'autorizado', 'bloqueado', 'ph',
];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function normalizarFiltrosPlan(crudo: unknown): EstadoFiltrosPlan {
  if (!crudo || typeof crudo !== 'object') return FILTROS_PLAN_INICIALES;
  const o = crudo as Record<string, unknown>;
  const valores: EstadoFiltrosPlan['valores'] = {};
  if (o.valores && typeof o.valores === 'object') {
    for (const [clave, lista] of Object.entries(o.valores as Record<string, unknown>)) {
      if (Array.isArray(lista)) {
        const limpios = lista.filter((v): v is ValorPlan => typeof v === 'string' || typeof v === 'number');
        if (limpios.length) valores[clave as ClaveFiltroPlan] = limpios;
      }
    }
  }
  return {
    temporada: typeof o.temporada === 'string' ? o.temporada : null,
    valores,
    muestrario: o.muestrario === '' || o.muestrario === 'solo' ? o.muestrario : 'sin',
    entregaDesde: typeof o.entregaDesde === 'string' && FECHA.test(o.entregaDesde) ? o.entregaDesde : '',
    entregaHasta: typeof o.entregaHasta === 'string' && FECHA.test(o.entregaHasta) ? o.entregaHasta : '',
    buscar: typeof o.buscar === 'string' ? o.buscar.slice(0, 120) : '',
  };
}

/** La temporada que se consulta: la elegida, si existe, o la del servidor. */
export function temporadaPlan(estado: EstadoFiltrosPlan, md: MetadatosPlan | null): string {
  if (!md) return '';
  const opciones = md.opcionesFiltros.temporada ?? [];
  if (estado.temporada === '') return '';
  if (estado.temporada && opciones.some((o) => String(o.valor) === estado.temporada)) return estado.temporada;
  return md.temporadaActual;
}

/** El estado de la barra → la consulta (sin medida ni padres). */
export function consultaPlan(estado: EstadoFiltrosPlan, md: MetadatosPlan | null): Omit<ConsultaPlan, 'medida'> {
  const temporada = temporadaPlan(estado, md);
  return {
    filtros: { ...estado.valores, ...(temporada ? { temporada: [temporada] } : {}) },
    muestrario: estado.muestrario,
    entregaDesde: estado.entregaDesde,
    entregaHasta: estado.entregaHasta,
    buscar: estado.buscar,
  };
}

function leer(): EstadoFiltrosPlan {
  try {
    const guardado = globalThis.sessionStorage?.getItem(CLAVE);
    return guardado ? normalizarFiltrosPlan(JSON.parse(guardado)) : FILTROS_PLAN_INICIALES;
  } catch {
    return FILTROS_PLAN_INICIALES;
  }
}

let estadoActual: EstadoFiltrosPlan | null = null;
const oyentes = new Set<() => void>();

function obtener(): EstadoFiltrosPlan {
  estadoActual ??= leer();
  return estadoActual;
}

function guardar(siguiente: EstadoFiltrosPlan) {
  estadoActual = siguiente;
  try {
    globalThis.sessionStorage?.setItem(CLAVE, JSON.stringify(siguiente));
  } catch {
    // Sin almacenamiento los filtros solo duran en memoria.
  }
  oyentes.forEach((oyente) => oyente());
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function useFiltrosPlan() {
  const filtros = useSyncExternalStore(suscribir, obtener, obtener);
  const cambiar = useCallback((cambios: Partial<EstadoFiltrosPlan>) => {
    guardar({ ...obtener(), ...cambios });
  }, []);
  const cambiarValores = useCallback((clave: ClaveFiltroPlan, valores: ValorPlan[]) => {
    const actual = obtener();
    const siguiente = { ...actual.valores, [clave]: valores };
    if (!valores.length) delete siguiente[clave];
    guardar({ ...actual, valores: siguiente });
  }, []);
  const quitarFiltros = useCallback(() => {
    guardar({ ...obtener(), valores: {}, entregaDesde: '', entregaHasta: '', buscar: '' });
  }, []);
  return { filtros, cambiar, cambiarValores, quitarFiltros };
}
