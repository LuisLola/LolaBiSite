/*
 * Lo que las vistas de tiempos y de transportistas calculan en el navegador:
 * formatos de horas, los tramos del ciclo, la ventana de fechas del almacén y
 * la evaluación de cada transportista contra unos objetivos explícitos.
 * Puro: lo usan los tests.
 */
import {
  CUBOS_CICLO,
  TRAMOS_CONSECUTIVOS,
  type FiltrosConsultaTransport,
  type FilaCiclo,
  type FilaTransportista,
  type MetadatosTransport,
  type TramoCiclo,
} from './clienteTransport';
import { claveTransportista } from './logosTransportista';

const UNO = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const CERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });

/** Por debajo de esto una mediana no se enseña como dato firme. */
export const MUESTRA_MINIMA = 30;

/**
 * Horas → texto legible: «45 min», «6,4 h», «26 h», «3,5 d», «89 d».
 * Por debajo de 48 h se habla en horas (lo que se mide en el almacén); por
 * encima, en días naturales.
 */
export function horas(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return '—';
  if (valor < 0) return `−${horas(-valor)}`;
  if (valor < 1) return `${CERO.format(valor * 60)} min`;
  if (valor < 10) return `${UNO.format(valor)} h`;
  if (valor < 48) return `${CERO.format(valor)} h`;
  const d = valor / 24;
  return d < 10 ? `${UNO.format(d)} d` : `${CERO.format(d)} d`;
}

export interface TramoMedido {
  clave: TramoCiclo;
  etiqueta: string;
  media: number | null;
  mediana: number | null;
  p90: number | null;
  /** Parte de la media del total (los consecutivos suman 1). */
  peso: number;
}

/** Nombres de los tramos (si el servidor no los manda). */
export const ETIQUETAS_TRAMO: Record<TramoCiclo, string> = {
  cartera: 'Pedido → lanzado',
  preparacion: 'Preparación',
  espera: 'Espera a la recogida',
  transporte: 'Transporte',
  almacen: 'Almacén',
  servicio: 'Lanzado → entregado',
  total: 'Pedido → entregado',
};

/** Qué hito abre y cierra cada tramo consecutivo, para la cadena. */
export const HITOS_CICLO: Array<{ clave: string; etiqueta: string; detalle: string }> = [
  { clave: 'pedido', etiqueta: 'Pedido', detalle: 'Fecha del documento de origen (sin hora)' },
  { clave: 'lanzado', etiqueta: 'Lanzado', detalle: 'Picking en estado 20: el almacén lo recibe' },
  { clave: 'preparado', etiqueta: 'Preparado', detalle: 'Estado 40: preparado y embalado' },
  { clave: 'salida', etiqueta: 'Salida', detalle: 'Recogida (UPS) o puesta en tránsito (TIPSA, SEUR)' },
  { clave: 'entrega', etiqueta: 'Entregado', detalle: 'Entrega al cliente (o llegada a la agencia destino)' },
];

function numero(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Los tramos consecutivos de una fila. `desdePedido` incluye la cartera
 * (pedido → lanzado); sin ella la cadena empieza cuando el almacén recibe
 * el picking, que es lo que se puede gestionar.
 */
export function tramosDe(fila: FilaCiclo | null | undefined, desdePedido: boolean): TramoMedido[] {
  if (!fila) return [];
  const claves = TRAMOS_CONSECUTIVOS.filter((c) => desdePedido || c !== 'cartera');
  const medidos = claves.map((clave) => ({
    clave,
    etiqueta: ETIQUETAS_TRAMO[clave],
    media: numero(fila[`${clave}Media`]),
    mediana: numero(fila[`${clave}Mediana`]),
    p90: numero(fila[`${clave}P90`]),
    peso: 0,
  }));
  const total = medidos.reduce((s, t) => s + Math.max(t.media ?? 0, 0), 0);
  return medidos.map((t) => ({ ...t, peso: total > 0 ? Math.max(t.media ?? 0, 0) / total : 0 }));
}

/** Medidas de un tramo cualquiera (también las sumas: almacén, servicio, total). */
export function tramo(fila: FilaCiclo | null | undefined, clave: TramoCiclo): { media: number | null; mediana: number | null; p90: number | null } {
  return {
    media: numero(fila?.[`${clave}Media`]),
    mediana: numero(fila?.[`${clave}Mediana`]),
    p90: numero(fila?.[`${clave}P90`]),
  };
}

/** El reparto de «lanzado → entregado» en cubos de días. */
export function cubosDe(fila: FilaCiclo | null | undefined): Array<{ alias: string; etiqueta: string; n: number; parte: number }> {
  if (!fila) return [];
  const cubos = CUBOS_CICLO.map((c) => ({ ...c, n: numero(fila[c.alias]) ?? 0 }));
  const total = cubos.reduce((s, c) => s + c.n, 0);
  return cubos.map((c) => ({ ...c, parte: total > 0 ? c.n / total : 0 }));
}

/** Envíos con el ciclo completo sobre todos los del periodo. */
export function coberturaCiclo(fila: FilaCiclo | null | undefined): number | null {
  const envios = numero(fila?.envios);
  const completos = numero(fila?.completos);
  return envios && completos !== null ? completos / envios : null;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function aDia(texto: string): Date {
  const [a, m, d] = texto.split('-').map(Number);
  return new Date(a!, m! - 1, d!);
}

/**
 * El almacén (LOL_PBITIMEWHS) se carga aparte y va por detrás del
 * seguimiento. Si el periodo pedido acaba después de su último dato, la
 * ventana se desplaza para acabar ese día, con la misma duración: así «últimos
 * 2 meses» sigue siendo dos meses con datos y no unos pocos días.
 */
export function ventanaAlmacen(
  consulta: FiltrosConsultaTransport,
  md: Pick<MetadatosTransport, 'fechaMaximaAlmacen'> | null,
): { consulta: FiltrosConsultaTransport; desplazada: boolean } {
  const tope = md?.fechaMaximaAlmacen;
  if (!tope || consulta.hasta <= tope) return { consulta, desplazada: false };
  const dias = Math.round((aDia(consulta.hasta).getTime() - aDia(consulta.desde).getTime()) / 86400000);
  const hasta = aDia(tope);
  const desde = new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate() - dias);
  return { consulta: { ...consulta, desde: iso(desde), hasta: tope }, desplazada: true };
}

// ------------------------------------------------------------- evaluación

export type Nivel = 'bien' | 'vigilar' | 'mal' | 'sinDatos';

export interface Criterio {
  clave: 'puntualidad' | 'seguimiento' | 'incidencias' | 'devoluciones' | 'recogida';
  etiqueta: string;
  /** Qué se mide, en una frase. */
  ayuda: string;
  /** El objetivo en palabras («≥ 90 %»). */
  objetivo: string;
  /** Mejor cuanto más alto (true) o cuanto más bajo (false). */
  alto: boolean;
  /** Umbrales: [bien, vigilar]. Pasado el segundo, mal. */
  umbrales: [number, number];
  valor: (f: FilaTransportista) => number | null;
  /** Tamaño de la muestra del valor (para no juzgar con 5 envíos). */
  muestra: (f: FilaTransportista) => number | null;
  formato: 'pct' | 'horas';
}

/**
 * Los criterios con que se evalúa a un transportista. Los objetivos son
 * propuestas razonables para paquetería nacional/europea, a la vista para
 * que se discutan; cambiarlos es cambiar este array.
 */
export const CRITERIOS: Criterio[] = [
  {
    clave: 'puntualidad', etiqueta: 'Puntualidad', objetivo: '≥ 90 %', alto: true, umbrales: [0.9, 0.75], formato: 'pct',
    ayuda: 'Entregas dentro del SLA de su destino (días laborables desde la salida)',
    valor: (f) => numero(f.pctATiempo), muestra: (f) => numero(f.conTiempo),
  },
  {
    clave: 'seguimiento', etiqueta: 'Seguimiento', objetivo: '≥ 95 %', alto: true, umbrales: [0.95, 0.8], formato: 'pct',
    ayuda: 'Envíos con datos de seguimiento válidos (sin error de tracking ni «solo lanzado»)',
    valor: (f) => numero(f.cobertura), muestra: (f) => numero(f.envios),
  },
  {
    clave: 'incidencias', etiqueta: 'Incidencias', objetivo: '≤ 1 %', alto: false, umbrales: [0.01, 0.03], formato: 'pct',
    ayuda: 'Envíos con una incidencia abierta que bloquea la entrega',
    valor: (f) => numero(f.tasaIncidencias) ?? (numero(f.operativos) ? 0 : null), muestra: (f) => numero(f.operativos),
  },
  {
    clave: 'devoluciones', etiqueta: 'Devoluciones', objetivo: '≤ 0,5 %', alto: false, umbrales: [0.005, 0.01], formato: 'pct',
    ayuda: 'Envíos devueltos al origen sin entregar',
    valor: (f) => numero(f.tasaDevoluciones) ?? (numero(f.operativos) ? 0 : null), muestra: (f) => numero(f.operativos),
  },
  {
    clave: 'recogida', etiqueta: 'Recogida', objetivo: '≤ 12 h', alto: false, umbrales: [12, 24], formato: 'horas',
    ayuda: 'Mediana de horas desde que el almacén termina (40) hasta que el transportista se lo lleva',
    valor: (f) => numero(f.esperaMediana), muestra: (f) => numero(f.esperaN),
  },
];

export function nivelDe(c: Criterio, f: FilaTransportista): Nivel {
  const v = c.valor(f);
  const n = c.muestra(f) ?? 0;
  if (v === null || n < MUESTRA_MINIMA) return 'sinDatos';
  const [bien, vigilar] = c.umbrales;
  if (c.alto) return v >= bien ? 'bien' : v >= vigilar ? 'vigilar' : 'mal';
  return v <= bien ? 'bien' : v <= vigilar ? 'vigilar' : 'mal';
}

export const TEXTO_NIVEL: Record<Nivel, string> = {
  bien: 'Cumple',
  vigilar: 'Vigilar',
  mal: 'No cumple',
  sinDatos: 'Pocos datos',
};

/** El resumen de un transportista: cuántos criterios cumple de los que se pueden juzgar. */
export function balance(f: FilaTransportista): { cumple: number; vigilar: number; mal: number; juzgados: number } {
  const niveles = CRITERIOS.map((c) => nivelDe(c, f));
  const cumple = niveles.filter((n) => n === 'bien').length;
  const vigilar = niveles.filter((n) => n === 'vigilar').length;
  const mal = niveles.filter((n) => n === 'mal').length;
  return { cumple, vigilar, mal, juzgados: cumple + vigilar + mal };
}

/**
 * El color sigue al transportista, no a su puesto: TIPSA siempre es la serie
 * 1 aunque un filtro la deje fuera. Los desconocidos, por orden de llegada.
 */
const SERIES_FIJAS: Record<string, number> = { TIPSA: 1, UPS: 2, SEUR: 3 };

export function serieDe(nombre: string | null | undefined, otros: string[] = []): number {
  const clave = claveTransportista(nombre);
  if (SERIES_FIJAS[clave]) return SERIES_FIJAS[clave]!;
  const i = otros.filter((o) => !SERIES_FIJAS[claveTransportista(o)]).indexOf(String(nombre ?? ''));
  return i >= 0 && i < 2 ? 4 + i : 6;
}
