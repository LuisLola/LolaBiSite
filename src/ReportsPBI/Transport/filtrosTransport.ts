/*
 * Filtros del panel de transportes. Se guardan en sessionStorage, como los de
 * B2B: duran mientras la pestaña está abierta y no se mezclan con otros paneles.
 *
 * El periodo por defecto es el del informe de Power BI: el segmentador relativo
 * «últimos 2 meses» sobre Calendario[Date] (= fecha de lanzamiento del envío).
 */
import { useCallback } from 'react';
import { useSyncExternalStore } from '../../hooks/reactCompat';
import type { ClaveFiltroTransport, FiltrosConsultaTransport, MetadatosTransport } from './clienteTransport';

const CLAVE = 'portalbi.transport.filtros.v1';

export type PeriodoTransport = 'ultimos2Meses' | 'ultimos30Dias' | 'ultimos7Dias' | 'mesActual' | 'personalizado';

export const PERIODOS: Array<{ valor: PeriodoTransport; etiqueta: string }> = [
  { valor: 'ultimos2Meses', etiqueta: 'Últimos 2 meses' },
  { valor: 'ultimos30Dias', etiqueta: 'Últimos 30 días' },
  { valor: 'ultimos7Dias', etiqueta: 'Últimos 7 días' },
  { valor: 'mesActual', etiqueta: 'Este mes' },
  { valor: 'personalizado', etiqueta: 'Personalizado' },
];

export const FILTROS_LISTA: ClaveFiltroTransport[] = ['estado', 'segmento', 'transportista', 'pais', 'origen'];

export const PLURALES: Record<ClaveFiltroTransport, string> = {
  estado: 'estados',
  segmento: 'segmentos',
  transportista: 'transportistas',
  pais: 'países',
  origen: 'orígenes',
};

/** Cómo se enseña el valor vacío de cada filtro (el servidor lo recibe como ""). */
export const SIN_VALOR: Record<ClaveFiltroTransport, string> = {
  estado: '(Sin estado)',
  segmento: '(Sin segmento)',
  transportista: '(Sin transportista)',
  pais: '(Sin país)',
  origen: 'Sin picking enlazado',
};

export interface EstadoFiltrosTransport {
  periodo: PeriodoTransport;
  /** Solo con periodo personalizado (AAAA-MM-DD). */
  desde: string;
  hasta: string;
  valores: Partial<Record<ClaveFiltroTransport, string[]>>;
}

export const FILTROS_TRANSPORT_INICIALES: EstadoFiltrosTransport = {
  periodo: 'ultimos2Meses',
  desde: '',
  hasta: '',
  valores: {},
};

function iso(dia: Date): string {
  return `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
}

/**
 * Desde y hasta del periodo. «Últimos 2 meses» es el relativo de Power BI:
 * de hoy hace dos meses hasta hoy (incluidos).
 */
export function rangoPeriodo(estado: EstadoFiltrosTransport, hoy: Date = new Date()): { desde: string; hasta: string } {
  const dia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const atras = (dias: number) => iso(new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() - dias));
  switch (estado.periodo) {
    case 'ultimos7Dias':
      return { desde: atras(6), hasta: iso(dia) };
    case 'ultimos30Dias':
      return { desde: atras(29), hasta: iso(dia) };
    case 'mesActual':
      return { desde: iso(new Date(dia.getFullYear(), dia.getMonth(), 1)), hasta: iso(dia) };
    case 'personalizado': {
      const hasta = estado.hasta || iso(dia);
      const desde = estado.desde && estado.desde <= hasta ? estado.desde : hasta;
      return { desde, hasta };
    }
    default: {
      // El día del mes se acota: el 31 de diciembre menos dos meses es el 31 de octubre; el 31 de mayo, el 31 de marzo; el 30 de abril, el 28/29 de febrero.
      const mes = new Date(dia.getFullYear(), dia.getMonth() - 2, 1);
      const ultimo = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
      return { desde: iso(new Date(mes.getFullYear(), mes.getMonth(), Math.min(dia.getDate(), ultimo))), hasta: iso(dia) };
    }
  }
}

/** Lo que se manda al servidor: periodo resuelto y solo los valores que existen. */
export function consultaTransport(estado: EstadoFiltrosTransport, md: MetadatosTransport | null, hoy?: Date): FiltrosConsultaTransport {
  const valores: FiltrosConsultaTransport['valores'] = {};
  for (const clave of FILTROS_LISTA) {
    const opciones = md?.opcionesFiltros[clave];
    const marcados = (estado.valores[clave] ?? []).filter((v) => !opciones || opciones.includes(v));
    // Todos marcados es lo mismo que ninguno: no se manda.
    if (marcados.length && (!opciones || marcados.length < opciones.length)) valores[clave] = marcados;
  }
  return { ...rangoPeriodo(estado, hoy), valores };
}

/** Texto de un valor de filtro o de dimensión, con el vacío en palabras. */
export function textoValor(clave: ClaveFiltroTransport, valor: string | number | null | undefined): string {
  return valor === null || valor === undefined || valor === '' ? SIN_VALOR[clave] : String(valor);
}

export function normalizarFiltrosTransport(crudo: unknown): EstadoFiltrosTransport {
  if (!crudo || typeof crudo !== 'object') return FILTROS_TRANSPORT_INICIALES;
  const o = crudo as Record<string, unknown>;
  const fecha = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(v) ? v : '');
  const valores: EstadoFiltrosTransport['valores'] = {};
  const crudos = o.valores && typeof o.valores === 'object' ? (o.valores as Record<string, unknown>) : {};
  for (const clave of FILTROS_LISTA) {
    const lista = crudos[clave];
    if (Array.isArray(lista)) {
      const textos = lista.filter((v): v is string => typeof v === 'string');
      if (textos.length) valores[clave] = textos;
    }
  }
  return {
    periodo: PERIODOS.some((p) => p.valor === o.periodo) ? (o.periodo as PeriodoTransport) : FILTROS_TRANSPORT_INICIALES.periodo,
    desde: fecha(o.desde),
    hasta: fecha(o.hasta),
    valores,
  };
}

function leer(): EstadoFiltrosTransport {
  try {
    const guardado = globalThis.sessionStorage?.getItem(CLAVE);
    return guardado ? normalizarFiltrosTransport(JSON.parse(guardado)) : FILTROS_TRANSPORT_INICIALES;
  } catch {
    return FILTROS_TRANSPORT_INICIALES;
  }
}

let estadoActual: EstadoFiltrosTransport | null = null;
const oyentes = new Set<() => void>();

function obtener(): EstadoFiltrosTransport {
  estadoActual ??= leer();
  return estadoActual;
}

function guardar(siguiente: EstadoFiltrosTransport) {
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

export function useFiltrosTransport() {
  const filtros = useSyncExternalStore(suscribir, obtener, obtener);
  const cambiar = useCallback((cambios: Partial<EstadoFiltrosTransport>) => {
    guardar({ ...obtener(), ...cambios });
  }, []);
  const cambiarValores = useCallback((clave: ClaveFiltroTransport, valores: string[]) => {
    const actual = obtener();
    guardar({ ...actual, valores: { ...actual.valores, [clave]: valores } });
  }, []);
  /** Marca o desmarca un único valor (al pulsar un estado en la gráfica). */
  const alternar = useCallback((clave: ClaveFiltroTransport, valor: string) => {
    const actual = obtener();
    const marcados = actual.valores[clave] ?? [];
    const siguiente = marcados.length === 1 && marcados[0] === valor ? [] : [valor];
    guardar({ ...actual, valores: { ...actual.valores, [clave]: siguiente } });
  }, []);
  const quitarFiltros = useCallback(() => {
    guardar({ ...obtener(), valores: {} });
  }, []);
  return { filtros, cambiar, cambiarValores, alternar, quitarFiltros };
}
