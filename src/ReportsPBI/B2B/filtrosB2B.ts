/*
 * Filtros compartidos por los paneles B2B (Rankings, Análisis de temporada…).
 * Mismo patrón que `filtrosRetail.ts`: un estado en sessionStorage y un hook
 * con useSyncExternalStore, para que al cambiar de panel se conserven.
 *
 * Son los del panel lateral del informe PBIR: temporada, fecha de corte,
 * agente, cliente, país, grupo de cliente, muestras, categoría, marca,
 * familias, Total Look y modelo-color.
 */
import { useCallback } from 'react';
import { useSyncExternalStore } from '../../hooks/reactCompat';
import { claveDimension, etiquetaCampo, type CampoModelo } from '../SgiRetail/sgiretailDashboard';
import type { ClaveFiltroB2B, ClaveVista, MetadatosB2B, Muestrario, OrdenRanking, TotalLookCartera } from './clienteB2B';

/** Filtros que se eligen de una lista (los demás se escriben). */
export const FILTROS_LISTA = [
  'agente',
  'grupoCliente',
  'pais',
  'categoria',
  'marca',
  'familiaAgregada',
  'familia',
  'subfamilia',
  'totalLook',
] as const satisfies readonly ClaveFiltroB2B[];
export type ClaveFiltroLista = (typeof FILTROS_LISTA)[number];

export const ETIQUETAS_FILTRO: Record<ClaveFiltroB2B, string> = {
  agente: 'Agente',
  cliente: 'Cliente',
  grupoCliente: 'Grupo de cliente',
  pais: 'País',
  categoria: 'Categoría',
  marca: 'Marca',
  familiaAgregada: 'Familia agregada',
  familia: 'Familia',
  subfamilia: 'Subfamilia',
  totalLook: 'Total Look',
  modeloColor: 'Modelo / color',
};

/** El muestrario, en palabras. Por defecto fuera: no es venta a cliente. */
export const OPCIONES_MUESTRARIO: Array<{ valor: Muestrario; etiqueta: string }> = [
  { valor: 'sin', etiqueta: 'Sin muestrario' },
  { valor: '', etiqueta: 'Con muestrario' },
  { valor: 'solo', etiqueta: 'Solo muestrario' },
];

export const OPCIONES_TOTAL_LOOK: Array<{ valor: TotalLookCartera; etiqueta: string }> = [
  { valor: '', etiqueta: 'Todo' },
  { valor: 'solo', etiqueta: 'Solo Total Look' },
  { valor: 'sin', etiqueta: 'Sin Total Look' },
];

export const ORDENES_RANKING: Array<{ valor: OrdenRanking; etiqueta: string }> = [
  { valor: 'ventas', etiqueta: 'Ventas (€)' },
  { valor: 'unidades', etiqueta: 'Unidades' },
  { valor: 'pvp', etiqueta: 'PVP' },
];

/** Los valores del selector «Top N» del informe PBIR (`ParamTopN`). */
export const OPCIONES_TOP_N_B2B = [5, 10, 15, 20, 25, 30, 40, 50] as const;

/** Claves (`tabla.columna`) de los tres niveles de una vista; null = sin nivel. */
export type NivelesVista = [string | null, string | null, string | null];

export const CLAVES_VISTA: readonly ClaveVista[] = ['temporada', 'servicio', 'prevision', 'incidencias'];

export interface EstadoFiltrosB2B {
  /** null: la temporada actual del modelo. '': todas. */
  temporada: string | null;
  /** '': el último día con pedidos. */
  hasta: string;
  /** Claves (`tabla.columna`) de los niveles; null en el 1 = Categoría. */
  niveles: [string | null, string | null];
  /** Desglose de cada vista de medidas; sin entrada, el del informe PBIR. */
  nivelesVista: Partial<Record<ClaveVista, NivelesVista>>;
  orden: OrdenRanking;
  topN: number;
  valores: Partial<Record<ClaveFiltroLista, string[]>>;
  cliente: string;
  modeloColor: string;
  /** Por defecto 'sin': las entregas a agentes y los almacenes de muestras fuera. */
  muestrario: Muestrario;
  /** Previsión: corte de servicio. '': el fin del mes en curso. */
  servicioHasta: string;
  totalLook: TotalLookCartera;
}

export const FILTROS_B2B_INICIALES: EstadoFiltrosB2B = {
  temporada: null,
  hasta: '',
  niveles: [null, null],
  nivelesVista: {},
  orden: 'ventas',
  topN: 10,
  valores: {},
  cliente: '',
  modeloColor: '',
  muestrario: 'sin',
  servicioHasta: '',
  totalLook: '',
};

export function temporadaEfectiva(estado: EstadoFiltrosB2B, md: MetadatosB2B | null): string {
  if (!md) return '';
  if (estado.temporada === null) return md.temporadaActual;
  if (estado.temporada === '') return '';
  return md.temporadas.some((t) => t.codigo === estado.temporada) ? estado.temporada : md.temporadaActual;
}

export function nombreTemporada(md: MetadatosB2B | null, codigo: string): string {
  if (!codigo) return 'Todas las temporadas';
  return md?.temporadas.find((t) => t.codigo === codigo)?.nombre ?? codigo;
}

/** Fecha de corte dentro del rango con datos. */
export function fechaCorte(estado: EstadoFiltrosB2B, md: MetadatosB2B | null): string {
  if (!md?.fechaMaxima) return '';
  const elegida = estado.hasta || md.fechaMaxima;
  if (elegida > md.fechaMaxima) return md.fechaMaxima;
  if (md.fechaMinima && elegida < md.fechaMinima) return md.fechaMinima;
  return elegida;
}

/** Niveles del ranking resueltos contra las opciones del modelo (sin repetir). */
export function nivelesB2B(estado: EstadoFiltrosB2B, md: MetadatosB2B | null): [CampoModelo | null, CampoModelo | null] {
  if (!md) return [null, null];
  const buscar = (indice: number, clave: string | null) =>
    clave ? md.dimensionesB2B[indice]?.find((campo) => claveDimension(campo) === clave) ?? null : null;
  const primero = buscar(0, estado.niveles[0])
    ?? md.dimensionesB2B[0]?.find((campo) => campo.columna === 'Categoria')
    ?? md.dimensionesB2B[0]?.[0]
    ?? null;
  const segundo = buscar(1, estado.niveles[1]);
  return [primero, segundo && primero && claveDimension(segundo) === claveDimension(primero) ? null : segundo];
}

/** AAAA-MM-DD del último día del mes de `hoy`. */
export function finDeMes(hoy: Date = new Date()): string {
  const fin = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() + 1, 0));
  return fin.toISOString().slice(0, 10);
}

/** Corte de servicio de la previsión: el elegido o, si no, el fin del mes en curso. */
export function servicioHastaEfectivo(estado: EstadoFiltrosB2B, hoy: Date = new Date()): string {
  return estado.servicioHasta || finDeMes(hoy);
}

/** Opciones de un nivel de una vista: las de DimensionB2B y las propias de la vista. */
export function opcionesNivelVista(md: MetadatosB2B | null, vista: ClaveVista | undefined, indice: number): CampoModelo[] {
  if (!md) return [];
  const base = md.dimensionesB2B[indice] ?? md.dimensionesB2B[0] ?? [];
  const propias = vista ? md.vistas?.[vista]?.dimensiones ?? [] : [];
  return [...base, ...propias.filter((p) => !base.some((b) => claveDimension(b) === claveDimension(p)))];
}

/** Temporada de una vista: si la vista la exige, «Todas» pasa a la actual. */
export function temporadaVista(estado: EstadoFiltrosB2B, md: MetadatosB2B | null, vista: ClaveVista): string {
  const elegida = temporadaEfectiva(estado, md);
  return !elegida && md?.vistas?.[vista]?.temporadaObligatoria ? md.temporadaActual : elegida;
}

/**
 * Niveles de una vista resueltos contra `DimensionB2B1..3`: los elegidos o, si
 * no hay, los del informe (por etiqueta). Sin huecos ni repetidos.
 */
export function nivelesDeVista(estado: EstadoFiltrosB2B, md: MetadatosB2B | null, vista: ClaveVista): CampoModelo[] {
  if (!md) return [];
  const elegidos = estado.nivelesVista[vista];
  const defecto = md.vistas?.[vista]?.niveles ?? [];
  const resultado: CampoModelo[] = [];
  for (let indice = 0; indice < 3; indice += 1) {
    const opciones = opcionesNivelVista(md, vista, indice);
    const campo = elegidos
      ? opciones.find((c) => claveDimension(c) === elegidos[indice]) ?? null
      : opciones.find((c) => c.etiqueta === defecto[indice]) ?? null;
    if (campo && !resultado.some((r) => claveDimension(r) === claveDimension(campo))) resultado.push(campo);
  }
  if (!resultado.length) {
    const primero = md.dimensionesB2B[0]?.[0];
    if (primero) resultado.push(primero);
  }
  return resultado;
}

/** Filtros del estado listos para la API: por valor y por texto. */
export function filtrosModeloB2B(estado: EstadoFiltrosB2B, md: MetadatosB2B | null) {
  const valores: Array<{ campo: CampoModelo; valores: string[] }> = [];
  const textos: Array<{ campo: CampoModelo; texto: string }> = [];
  if (!md) return { valores, textos };
  for (const clave of FILTROS_LISTA) {
    const campo = md.filtrosModelo[clave];
    const elegidos = (estado.valores[clave] ?? []).filter(Boolean);
    if (campo && elegidos.length) valores.push({ campo, valores: elegidos });
  }
  if (md.filtrosModelo.cliente && estado.cliente.trim()) textos.push({ campo: md.filtrosModelo.cliente, texto: estado.cliente.trim() });
  if (md.filtrosModelo.modeloColor && estado.modeloColor.trim()) {
    textos.push({ campo: md.filtrosModelo.modeloColor, texto: estado.modeloColor.trim() });
  }
  return { valores, textos };
}

export interface FiltroActivoB2B {
  id: string;
  etiqueta: string;
  valor: string;
  quitar: Partial<EstadoFiltrosB2B>;
}

/** Filtros de datos en uso, como etiquetas que se quitan con un clic. */
export function filtrosActivosB2B(estado: EstadoFiltrosB2B, md: MetadatosB2B | null): FiltroActivoB2B[] {
  const activos: FiltroActivoB2B[] = [];
  for (const clave of FILTROS_LISTA) {
    const elegidos = estado.valores[clave] ?? [];
    if (!elegidos.length || !md?.filtrosModelo[clave]) continue;
    const resto = { ...estado.valores };
    delete resto[clave];
    const texto = elegidos;
    activos.push({
      id: clave,
      etiqueta: ETIQUETAS_FILTRO[clave],
      valor: texto.length > 2 ? `${texto.slice(0, 2).join(', ')} y ${texto.length - 2} más` : texto.join(', '),
      quitar: { valores: resto },
    });
  }
  if (estado.cliente.trim()) activos.push({ id: 'cliente', etiqueta: 'Cliente contiene', valor: estado.cliente.trim(), quitar: { cliente: '' } });
  if (estado.modeloColor.trim()) {
    activos.push({ id: 'modeloColor', etiqueta: 'Modelo / color contiene', valor: estado.modeloColor.trim(), quitar: { modeloColor: '' } });
  }
  return activos;
}

/** «Categoría › Marca». En B2B manda la etiqueta del parámetro de campo del modelo. */
export function textoNiveles(niveles: Array<CampoModelo | null>): string {
  return niveles.filter((n): n is CampoModelo => n !== null).map((n) => n.etiqueta || etiquetaCampo(n)).join(' › ');
}

// ------------------------------------------------------------------- store

const CLAVE = 'portalbi.b2b.filtros.v1';

function cadena(valor: unknown, defecto: string): string {
  return typeof valor === 'string' ? valor : defecto;
}

/** Lee un estado guardado sin fiarse de su forma. */
export function normalizarFiltrosB2B(crudo: unknown): EstadoFiltrosB2B {
  const base = FILTROS_B2B_INICIALES;
  if (!crudo || typeof crudo !== 'object') return base;
  const o = crudo as Record<string, unknown>;
  const niveles = Array.isArray(o.niveles) ? o.niveles : [];
  const valoresCrudos = o.valores && typeof o.valores === 'object' ? (o.valores as Record<string, unknown>) : {};
  const valores: EstadoFiltrosB2B['valores'] = {};
  for (const clave of FILTROS_LISTA) {
    const lista = valoresCrudos[clave];
    if (Array.isArray(lista)) {
      const limpios = lista.filter((v): v is string => typeof v === 'string' && v.length > 0);
      if (limpios.length) valores[clave] = limpios;
    }
  }
  return {
    temporada: o.temporada === null || typeof o.temporada === 'string' ? (o.temporada as string | null) : base.temporada,
    hasta: /^\d{4}-\d{2}-\d{2}$/u.test(cadena(o.hasta, '')) ? cadena(o.hasta, '') : '',
    niveles: [0, 1].map((i) => (typeof niveles[i] === 'string' ? niveles[i] : null)) as EstadoFiltrosB2B['niveles'],
    nivelesVista: normalizarNivelesVista(o.nivelesVista),
    orden: ORDENES_RANKING.some((x) => x.valor === o.orden) ? (o.orden as OrdenRanking) : base.orden,
    topN: typeof o.topN === 'number' && (OPCIONES_TOP_N_B2B as readonly number[]).includes(o.topN) ? o.topN : base.topN,
    valores,
    cliente: cadena(o.cliente, ''),
    modeloColor: cadena(o.modeloColor, ''),
    muestrario: muestrarioGuardado(o, valoresCrudos),
    servicioHasta: /^\d{4}-\d{2}-\d{2}$/u.test(cadena(o.servicioHasta, '')) ? cadena(o.servicioHasta, '') : '',
    totalLook: OPCIONES_TOTAL_LOOK.some((x) => x.valor === o.totalLook) ? (o.totalLook as TotalLookCartera) : base.totalLook,
  };
}

/** El muestrario guardado o, de la versión anterior, el filtro EsMuestra (N = sin, Y = solo). */
function muestrarioGuardado(o: Record<string, unknown>, valores: Record<string, unknown>): Muestrario {
  if (OPCIONES_MUESTRARIO.some((x) => x.valor === o.muestrario)) return o.muestrario as Muestrario;
  const antiguo = Array.isArray(valores.muestra) ? valores.muestra[0] : undefined;
  if (antiguo === 'Y') return 'solo';
  return FILTROS_B2B_INICIALES.muestrario;
}

function normalizarNivelesVista(crudo: unknown): EstadoFiltrosB2B['nivelesVista'] {
  const resultado: EstadoFiltrosB2B['nivelesVista'] = {};
  if (!crudo || typeof crudo !== 'object') return resultado;
  for (const vista of CLAVES_VISTA) {
    const lista = (crudo as Record<string, unknown>)[vista];
    if (Array.isArray(lista)) {
      resultado[vista] = [0, 1, 2].map((i) => (typeof lista[i] === 'string' ? lista[i] : null)) as NivelesVista;
    }
  }
  return resultado;
}

function leer(): EstadoFiltrosB2B {
  try {
    const guardado = globalThis.sessionStorage?.getItem(CLAVE);
    return guardado ? normalizarFiltrosB2B(JSON.parse(guardado)) : FILTROS_B2B_INICIALES;
  } catch {
    return FILTROS_B2B_INICIALES;
  }
}

let estadoActual: EstadoFiltrosB2B | null = null;
const oyentes = new Set<() => void>();

function obtener(): EstadoFiltrosB2B {
  estadoActual ??= leer();
  return estadoActual;
}

function guardar(siguiente: EstadoFiltrosB2B) {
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

export function useFiltrosB2B() {
  const filtros = useSyncExternalStore(suscribir, obtener, obtener);
  const cambiar = useCallback((cambios: Partial<EstadoFiltrosB2B>) => {
    guardar({ ...obtener(), ...cambios });
  }, []);
  /** Quita los filtros de datos; temporada, desglose, orden y top se conservan. */
  const quitarFiltros = useCallback(() => {
    guardar({ ...obtener(), valores: {}, cliente: '', modeloColor: '' });
  }, []);
  return { filtros, cambiar, quitarFiltros };
}
