/*
 * Filtros de Retail compartidos por todos los paneles (desempeño, ranking de
 * productos y comparación de temporadas).
 *
 * Se eligen una vez y se aplican en todos: al cambiar de panel se conservan.
 * Viven en sessionStorage, así que sobreviven a recargar la página pero no a
 * cerrar la pestaña. Cada panel solo añade lo suyo: los paneles con fotos, el
 * tamaño del ranking (top N); la comparación, la segunda temporada.
 */
import { useCallback } from 'react';
import { useSyncExternalStore } from '../../hooks/reactCompat';
import { inicioPeriodo, type NivelRetail } from './fechasRetail';
import {
  claveDimension,
  etiquetaCampo,
  nivelesB2CIniciales,
  type CampoModelo,
  type FiltroTexto,
  type FiltroValores,
  type MetadatosDesempeno,
} from './sgiretailDashboard';

export const PERIODOS_RETAIL: NivelRetail[] = ['Año', 'Trimestre', 'Mes', 'Semana', 'Día'];
export const OPCIONES_TOP_N = [5, 10, 20, 50, 100] as const;

export interface EstadoFiltrosRetail {
  periodo: NivelRetail;
  /** AAAA-MM-DD. Vacío: el último día con ventas del modelo. */
  hasta: string;
  /** Vacío: todas las temporadas. */
  temporada: string;
  /** 'Todas' o una categoría. */
  categoria: string;
  /** Vacío: todos los canales. */
  canales: string[];
  /** Texto que contiene el nombre de la tienda. */
  tienda: string;
  /** Vacío: sin filtrar. */
  grupoArticulo: string;
  familia: string;
  subfamilia: string;
  /** Texto que contiene el modelo / color. */
  modeloColor: string;
  /** Desglose en tres niveles (claveDimension). null: el nivel por defecto. */
  niveles: [string | null, string | null, string | null];
  /** Productos por grupo en los paneles con fotos. */
  topN: number;
}

export const FILTROS_RETAIL_INICIALES: EstadoFiltrosRetail = {
  periodo: 'Año',
  hasta: '',
  temporada: '',
  categoria: 'Todas',
  canales: [],
  tienda: '',
  grupoArticulo: '',
  familia: '',
  subfamilia: '',
  modeloColor: '',
  niveles: [null, null, null],
  topN: 10,
};

// ----------------------------------------------------------- derivaciones

/** Fecha final efectiva: la elegida, dentro del rango con datos; si no, el último día con ventas. */
export function fechaHasta(estado: EstadoFiltrosRetail, md: MetadatosDesempeno | null): string {
  if (!md) return estado.hasta;
  if (!estado.hasta) return md.fechaMaxima;
  if (md.fechaMaxima && estado.hasta > md.fechaMaxima) return md.fechaMaxima;
  if (md.fechaMinima && estado.hasta < md.fechaMinima) return md.fechaMinima;
  return estado.hasta;
}

export function rangoFechas(estado: EstadoFiltrosRetail, md: MetadatosDesempeno | null): { desde: string; hasta: string } {
  const hasta = fechaHasta(estado, md);
  return { desde: hasta ? inicioPeriodo(estado.periodo, hasta) : '', hasta };
}

/** Los tres niveles del desglose, sin repetir campo; los que no se eligieron, por defecto. */
export function nivelesActivos(
  estado: EstadoFiltrosRetail,
  md: MetadatosDesempeno | null,
): [CampoModelo | null, CampoModelo | null, CampoModelo | null] {
  if (!md) return [null, null, null];
  let porDefecto: CampoModelo[] = [];
  try {
    porDefecto = nivelesB2CIniciales(md);
  } catch {
    porDefecto = [];
  }
  const elegidos: CampoModelo[] = [];
  const resultado: Array<CampoModelo | null> = [];
  for (let indice = 0; indice < 3; indice += 1) {
    const opciones = md.dimensionesB2C[indice] ?? [];
    const libre = (campo: CampoModelo) => !elegidos.some((otro) => claveDimension(otro) === claveDimension(campo));
    const pedido = estado.niveles[indice];
    const campo = opciones.find((opcion) => claveDimension(opcion) === pedido && libre(opcion))
      ?? [porDefecto[indice]].find((opcion) => opcion && libre(opcion))
      ?? opciones.find(libre)
      ?? null;
    if (campo) elegidos.push(campo);
    resultado.push(campo);
  }
  return resultado as [CampoModelo | null, CampoModelo | null, CampoModelo | null];
}

export interface FiltrosModelo {
  categoria: string;
  temporada: string;
  dimensionesFiltradas: FiltroValores[];
  dimensionesTexto: FiltroTexto[];
}

/** Lo que cada consulta manda a la API, igual en todos los paneles. */
export function filtrosModelo(estado: EstadoFiltrosRetail, md: MetadatosDesempeno | null): FiltrosModelo {
  const campos = md?.filtrosModelo;
  const dimensionesFiltradas: FiltroValores[] = [];
  const todosLosCanales = md?.opcionesFiltros.canales ?? [];
  const canales = estado.canales.filter((canal) => !todosLosCanales.length || todosLosCanales.includes(canal));
  if (campos?.canal && canales.length && canales.length < (todosLosCanales.length || Infinity)) {
    dimensionesFiltradas.push({ campo: campos.canal, valor: canales });
  }
  if (campos?.grupoArticulo && estado.grupoArticulo) dimensionesFiltradas.push({ campo: campos.grupoArticulo, valor: estado.grupoArticulo });
  if (campos?.familia && estado.familia) dimensionesFiltradas.push({ campo: campos.familia, valor: estado.familia });
  if (campos?.subfamilia && estado.subfamilia) dimensionesFiltradas.push({ campo: campos.subfamilia, valor: estado.subfamilia });
  const dimensionesTexto: FiltroTexto[] = [];
  if (campos?.nombreTienda && estado.tienda.trim()) dimensionesTexto.push({ campo: campos.nombreTienda, valor: estado.tienda.trim() });
  if (campos?.modeloColor && estado.modeloColor.trim()) dimensionesTexto.push({ campo: campos.modeloColor, valor: estado.modeloColor.trim() });
  const temporada = md && !md.temporadas.includes(estado.temporada) ? '' : estado.temporada;
  return { categoria: estado.categoria || 'Todas', temporada, dimensionesFiltradas, dimensionesTexto };
}

export interface FiltroActivo {
  id: string;
  etiqueta: string;
  valor: string;
  /** Lo que hay que cambiar para quitar este filtro. */
  quitar: Partial<EstadoFiltrosRetail>;
}

/** Filtros de datos en uso, para enseñarlos como etiquetas que se pueden quitar. */
export function filtrosActivos(estado: EstadoFiltrosRetail, md: MetadatosDesempeno | null): FiltroActivo[] {
  const activos: FiltroActivo[] = [];
  const modelo = filtrosModelo(estado, md);
  if (modelo.temporada) activos.push({ id: 'temporada', etiqueta: 'Temporada', valor: modelo.temporada, quitar: { temporada: '' } });
  if (modelo.categoria !== 'Todas') activos.push({ id: 'categoria', etiqueta: 'Categoría', valor: modelo.categoria, quitar: { categoria: 'Todas' } });
  const canal = modelo.dimensionesFiltradas.find((filtro) => filtro.campo === md?.filtrosModelo.canal);
  if (canal) {
    const valores = Array.isArray(canal.valor) ? canal.valor : [canal.valor];
    activos.push({ id: 'canales', etiqueta: valores.length > 1 ? 'Canales' : 'Canal', valor: valores.join(', '), quitar: { canales: [] } });
  }
  if (estado.tienda.trim() && md?.filtrosModelo.nombreTienda) activos.push({ id: 'tienda', etiqueta: 'Tienda contiene', valor: estado.tienda.trim(), quitar: { tienda: '' } });
  if (estado.grupoArticulo && md?.filtrosModelo.grupoArticulo) activos.push({ id: 'grupo', etiqueta: 'Grupo de artículo', valor: estado.grupoArticulo, quitar: { grupoArticulo: '' } });
  if (estado.familia && md?.filtrosModelo.familia) activos.push({ id: 'familia', etiqueta: 'Familia', valor: estado.familia, quitar: { familia: '' } });
  if (estado.subfamilia && md?.filtrosModelo.subfamilia) activos.push({ id: 'subfamilia', etiqueta: 'Subfamilia', valor: estado.subfamilia, quitar: { subfamilia: '' } });
  if (estado.modeloColor.trim() && md?.filtrosModelo.modeloColor) activos.push({ id: 'modelo', etiqueta: 'Modelo / color contiene', valor: estado.modeloColor.trim(), quitar: { modeloColor: '' } });
  return activos;
}

/** Texto corto del desglose, p. ej. «Tipo de tienda › Tienda › Categoría». */
export function textoDesglose(niveles: Array<CampoModelo | null>): string {
  return niveles.filter((campo): campo is CampoModelo => campo !== null).map(etiquetaCampo).join(' › ');
}

// ------------------------------------------------------------------- store

const CLAVE = 'portalbi.retail.filtros.v1';

function cadena(valor: unknown, defecto: string): string {
  return typeof valor === 'string' ? valor : defecto;
}

/** Lee un estado guardado sin fiarse de su forma: lo que no encaja vuelve al valor inicial. */
export function normalizarFiltros(crudo: unknown): EstadoFiltrosRetail {
  const base = FILTROS_RETAIL_INICIALES;
  if (!crudo || typeof crudo !== 'object') return base;
  const o = crudo as Record<string, unknown>;
  const niveles = Array.isArray(o.niveles) ? o.niveles : [];
  const topN = typeof o.topN === 'number' && (OPCIONES_TOP_N as readonly number[]).includes(o.topN) ? o.topN : base.topN;
  return {
    periodo: PERIODOS_RETAIL.includes(o.periodo as NivelRetail) ? (o.periodo as NivelRetail) : base.periodo,
    hasta: /^\d{4}-\d{2}-\d{2}$/u.test(cadena(o.hasta, '')) ? cadena(o.hasta, '') : '',
    temporada: cadena(o.temporada, base.temporada),
    categoria: cadena(o.categoria, base.categoria) || base.categoria,
    canales: Array.isArray(o.canales) ? o.canales.filter((canal): canal is string => typeof canal === 'string') : base.canales,
    tienda: cadena(o.tienda, ''),
    grupoArticulo: cadena(o.grupoArticulo, ''),
    familia: cadena(o.familia, ''),
    subfamilia: cadena(o.subfamilia, ''),
    modeloColor: cadena(o.modeloColor, ''),
    niveles: [0, 1, 2].map((i) => (typeof niveles[i] === 'string' ? niveles[i] : null)) as EstadoFiltrosRetail['niveles'],
    topN,
  };
}

function leer(): EstadoFiltrosRetail {
  try {
    const guardado = globalThis.sessionStorage?.getItem(CLAVE);
    return guardado ? normalizarFiltros(JSON.parse(guardado)) : FILTROS_RETAIL_INICIALES;
  } catch {
    return FILTROS_RETAIL_INICIALES;
  }
}

let estadoActual: EstadoFiltrosRetail | null = null;
const oyentes = new Set<() => void>();

function obtener(): EstadoFiltrosRetail {
  estadoActual ??= leer();
  return estadoActual;
}

function guardar(siguiente: EstadoFiltrosRetail) {
  estadoActual = siguiente;
  try {
    globalThis.sessionStorage?.setItem(CLAVE, JSON.stringify(siguiente));
  } catch {
    // Sin almacenamiento (modo privado estricto) los filtros solo duran en memoria.
  }
  oyentes.forEach((oyente) => oyente());
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function useFiltrosRetail() {
  const filtros = useSyncExternalStore(suscribir, obtener, obtener);
  const cambiar = useCallback((cambios: Partial<EstadoFiltrosRetail>) => {
    guardar({ ...obtener(), ...cambios });
  }, []);
  /** Vuelve a los valores iniciales; el tamaño del ranking se conserva. */
  const restablecer = useCallback(() => {
    guardar({ ...FILTROS_RETAIL_INICIALES, topN: obtener().topN });
  }, []);
  return { filtros, cambiar, restablecer };
}
