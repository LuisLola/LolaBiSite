/*
 * Filtros de Compras. En sessionStorage, como los del resto de paneles: duran
 * mientras la pestaña está abierta y los comparten las dos vistas (pedidos y
 * entradas). Temporada `null` = la que se está comprando (la de más unidades
 * pendientes, la da el servidor); `''` = todas.
 */
import { useCallback } from 'react';
import { useSyncExternalStore } from '../../hooks/reactCompat';
import type { ClaveFiltroCompras, ConsultaCompras, MetadatosCompras } from './clienteCompras';

const CLAVE = 'portalbi.compras.filtros.v1';

export interface EstadoFiltrosCompras {
  temporada: string | null;
  valores: Partial<Record<ClaveFiltroCompras, string[]>>;
  recepcionDesde: string;
  recepcionHasta: string;
  buscar: string;
}

export const FILTROS_COMPRAS_INICIALES: EstadoFiltrosCompras = {
  temporada: null,
  valores: {},
  recepcionDesde: '',
  recepcionHasta: '',
  buscar: '',
};

/** Los filtros de lista que van en «Más filtros» (la temporada va aparte). */
export const FILTROS_LISTA_COMPRAS: ClaveFiltroCompras[] = ['proveedor', 'estado', 'categoria', 'familia', 'almacen', 'operador', 'almacenaje', 'plancha'];

const FECHA = /^\d{4}-\d{2}-\d{2}$/u;

export function normalizarFiltrosCompras(crudo: unknown): EstadoFiltrosCompras {
  if (!crudo || typeof crudo !== 'object') return FILTROS_COMPRAS_INICIALES;
  const o = crudo as Record<string, unknown>;
  const valores: EstadoFiltrosCompras['valores'] = {};
  if (o.valores && typeof o.valores === 'object') {
    for (const [clave, lista] of Object.entries(o.valores as Record<string, unknown>)) {
      if (FILTROS_LISTA_COMPRAS.includes(clave as ClaveFiltroCompras) && Array.isArray(lista)) {
        const limpios = lista.filter((v): v is string => typeof v === 'string');
        if (limpios.length) valores[clave as ClaveFiltroCompras] = limpios;
      }
    }
  }
  return {
    temporada: typeof o.temporada === 'string' ? o.temporada : null,
    valores,
    recepcionDesde: typeof o.recepcionDesde === 'string' && FECHA.test(o.recepcionDesde) ? o.recepcionDesde : '',
    recepcionHasta: typeof o.recepcionHasta === 'string' && FECHA.test(o.recepcionHasta) ? o.recepcionHasta : '',
    buscar: typeof o.buscar === 'string' ? o.buscar.slice(0, 120) : '',
  };
}

/** La temporada que se consulta: la elegida, si existe, o la del servidor. */
export function temporadaCompras(estado: EstadoFiltrosCompras, md: MetadatosCompras | null): string {
  if (!md) return '';
  if (estado.temporada === '') return '';
  const opciones = md.opcionesFiltros.temporada ?? [];
  if (estado.temporada && opciones.some((o) => o.valor === estado.temporada)) return estado.temporada;
  return md.temporadaActual;
}

export function consultaCompras(estado: EstadoFiltrosCompras, md: MetadatosCompras | null): ConsultaCompras {
  const temporada = temporadaCompras(estado, md);
  return {
    filtros: { ...estado.valores, ...(temporada ? { temporada: [temporada] } : {}) },
    recepcionDesde: estado.recepcionDesde,
    recepcionHasta: estado.recepcionHasta,
    buscar: estado.buscar,
  };
}

function leer(): EstadoFiltrosCompras {
  try {
    const guardado = globalThis.sessionStorage?.getItem(CLAVE);
    return guardado ? normalizarFiltrosCompras(JSON.parse(guardado)) : FILTROS_COMPRAS_INICIALES;
  } catch {
    return FILTROS_COMPRAS_INICIALES;
  }
}

let estadoActual: EstadoFiltrosCompras | null = null;
const oyentes = new Set<() => void>();

function obtener(): EstadoFiltrosCompras {
  estadoActual ??= leer();
  return estadoActual;
}

function guardar(siguiente: EstadoFiltrosCompras) {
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

export function useFiltrosCompras() {
  const filtros = useSyncExternalStore(suscribir, obtener, obtener);
  const cambiar = useCallback((cambios: Partial<EstadoFiltrosCompras>) => guardar({ ...obtener(), ...cambios }), []);
  const cambiarValores = useCallback((clave: ClaveFiltroCompras, valores: string[]) => {
    const actual = obtener();
    const siguiente = { ...actual.valores, [clave]: valores };
    if (!valores.length) delete siguiente[clave];
    guardar({ ...actual, valores: siguiente });
  }, []);
  const quitarFiltros = useCallback(() => guardar({ ...obtener(), valores: {}, recepcionDesde: '', recepcionHasta: '', buscar: '' }), []);
  return { filtros, cambiar, cambiarValores, quitarFiltros };
}
