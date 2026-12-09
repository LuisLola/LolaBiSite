/*
 * Cliente de los informes de SgiRetail. AQUÍ NO SE ESCRIBE DAX.
 *
 * Los paneles mandan parámetros (fechas, campos, valores) a un informe con
 * nombre de la API (`api/informes.py`), que los valida contra la lista blanca
 * del modelo y escribe el DAX en el servidor. Antes el DAX se construía aquí y
 * viajaba entero por la red: cualquiera con acceso a la API podía pedir lo que
 * quisiera con la identidad de la Function.
 *
 * Quién llama y con qué token lo decide el arranque, no los paneles:
 *   · Vite (local): `fetch` a VITE_API_SGIRETAIL, sin token (la Function local
 *     corre con PERMITIR_SIN_AUTH).
 *   · SPFx: el web part inyecta un `pedir` con AadHttpClient, que añade el
 *     token de Entra que exige Easy Auth. Ver `ServiciosPortal.sgiretail`.
 */
import { useMemo } from 'react';
import { useServicios } from '../../data/ServiciosProvider';

export interface ModeloSalud {
  ok: boolean;
  origen: string;
  dataset: string;
  ultimoRefresco?: { endTime?: string; enCurso?: boolean } | null;
}

export interface CampoModelo {
  tabla: string;
  columna: string;
  etiqueta: string;
}

export interface MetadatosDesempeno {
  salud: ModeloSalud;
  /** Último día con ventas en el modelo (AAAA-MM-DD). Es la fecha inicial de los paneles. */
  fechaMaxima: string;
  /** Primer día con ventas: el mínimo de los selectores de fecha. */
  fechaMinima: string;
  /** La temporada que más vende en las últimas cuatro semanas. */
  temporadaActual: string;
  /** Medidas opcionales que faltan en el modelo: sus columnas salen vacías. */
  avisos: string[];
  dimensiones: CampoModelo[];
  fecha: CampoModelo;
  categoria: CampoModelo | null;
  categorias: string[];
  temporadas: string[];
  dimensionesB2C: [CampoModelo[], CampoModelo[], CampoModelo[]];
  filtrosModelo: {
    canal: CampoModelo | null;
    nombreTienda: CampoModelo | null;
    grupoArticulo: CampoModelo | null;
    familia: CampoModelo | null;
    subfamilia: CampoModelo | null;
    modeloColor: CampoModelo | null;
  };
  opcionesFiltros: {
    canales: string[];
    gruposArticulo: string[];
    familias: string[];
    subfamilias: string[];
  };
}

export type NivelesB2C = [CampoModelo, CampoModelo, CampoModelo];
export type FilaResultado = Record<string, string | number | boolean | null>;

export function claveDimension(campo: CampoModelo): string {
  return `${campo.tabla}.${campo.columna}`;
}

export function nivelesB2CIniciales(metadatos: MetadatosDesempeno): NivelesB2C {
  const preferidos = ['TipoTienda', 'NombreTienda', 'Categoria'];
  const elegidos: CampoModelo[] = [];
  for (let indice = 0; indice < 3; indice += 1) {
    const opciones = metadatos.dimensionesB2C[indice] ?? [];
    const libre = (opcion: CampoModelo) =>
      !elegidos.some((elegido) => claveDimension(elegido) === claveDimension(opcion));
    const siguiente =
      opciones.find((opcion) => opcion.columna === preferidos[indice] && libre(opcion)) ?? opciones.find(libre);
    if (!siguiente) throw new Error(`No hay una dimensión disponible para el nivel ${indice + 1}.`);
    elegidos.push(siguiente);
  }
  return elegidos as NivelesB2C;
}

const ETIQUETAS_CAMPO: Record<string, string> = {
  TipoTienda: 'Tipo de tienda',
  NombreTienda: 'Tienda',
  Categoria: 'Categoría',
  Descripcion_familia_agregada: 'Familia',
  Nombre_familia: 'Familia detallada',
  Subfamilia: 'Subfamilia',
  GrupodeArt: 'Grupo de artículo',
  ResponsableTienda: 'Responsable de tienda',
  AreaManager: 'Area manager',
  Territorio: 'Territorio',
  Temporada: 'Temporada',
  MesTexto: 'Mes',
  NombreSemana: 'Semana',
  'NombreDíaCorto': 'Día de la semana',
  'Año': 'Año',
};

/** Nombre legible de un campo: el modelo trae nombres de columna («Descripcion_familia_agregada»). */
export function etiquetaCampo(campo: CampoModelo | null | undefined): string {
  if (!campo) return '';
  return ETIQUETAS_CAMPO[campo.columna] ?? campo.etiqueta.replace(/_/gu, ' ');
}

export function opcionesNivelB2C(
  metadatos: MetadatosDesempeno | null,
  niveles: Array<CampoModelo | null>,
  indice: number,
): CampoModelo[] {
  const opciones = metadatos?.dimensionesB2C[indice] ?? [];
  return opciones.filter((opcion) => !niveles.some((seleccionado, otroIndice) =>
    otroIndice !== indice && seleccionado !== null && claveDimension(seleccionado) === claveDimension(opcion)));
}

/** Temporada comparable del año anterior (F26 -> F25), o la siguiente de la lista. */
export function temporadaAnterior(temporadas: string[], temporada: string): string {
  const coincidencia = temporada.match(/^(\D*)(\d+)(.*)$/u);
  if (coincidencia) {
    const [, prefijo, numero, sufijo] = coincidencia;
    const candidata = `${prefijo}${String(Number(numero) - 1).padStart(numero!.length, '0')}${sufijo}`;
    if (temporadas.includes(candidata)) return candidata;
  }
  return temporadas.find((otra) => otra !== temporada) ?? temporada;
}

// --------------------------------------------------------------- filtros

export interface FiltrosPanel {
  desde: string;
  hasta: string;
  periodo?: string;
  categoria: string;
  principal: CampoModelo;
  secundario: CampoModelo | null;
  terciario?: CampoModelo | null;
  dimensionesFiltradas?: FiltroValores[];
  dimensionesTexto?: FiltroTexto[];
  /** Vacío o ausente: todas las temporadas. */
  temporada?: string;
}

export type FiltroValores = { campo: CampoModelo; valor: string | string[] };
export type FiltroTexto = { campo: CampoModelo; valor: string };

export interface FiltrosCatalogo {
  desde: string;
  hasta: string;
  /** Vacío: todas las temporadas. */
  temporada: string;
  categoria: string;
  nivel1: CampoModelo;
  nivel2: CampoModelo | null;
  nivel3: CampoModelo | null;
  /** Tope total de filas. */
  limite?: number;
  /** Ranking por grupo: los N primeros de cada combinación de niveles. */
  porGrupo?: number;
  dimensionesFiltradas?: FiltroValores[];
  dimensionesTexto?: FiltroTexto[];
}

export const MAX_FILAS_CATALOGO = 1500;

/** Lo que viaja a la API: un campo se identifica por tabla y columna, nada más. */
type RefCampo = { tabla: string; columna: string };

interface ParametrosInforme {
  desde: string;
  hasta: string;
  periodo?: string | null;
  categoria?: string;
  agrupar: RefCampo[];
  filtros?: Array<{ campo: RefCampo; valores: string[] }>;
  contiene?: Array<{ campo: RefCampo; texto: string }>;
  temporada?: string;
  limite?: number;
  porGrupo?: number;
}

function ref(campo: CampoModelo): RefCampo {
  return { tabla: campo.tabla, columna: campo.columna };
}

function sinRepetir(campos: Array<CampoModelo | null | undefined>): RefCampo[] {
  const vistos = new Set<string>();
  const salida: RefCampo[] = [];
  for (const campo of campos) {
    if (!campo || vistos.has(claveDimension(campo))) continue;
    vistos.add(claveDimension(campo));
    salida.push(ref(campo));
  }
  return salida;
}

/** Filtros por valor, búsquedas de texto y temporada: iguales en todos los informes. */
function filtrosComunes(filtros: {
  dimensionesFiltradas?: FiltroValores[];
  dimensionesTexto?: FiltroTexto[];
  temporada?: string;
}): Pick<ParametrosInforme, 'filtros' | 'contiene' | 'temporada'> {
  const temporada = filtros.temporada?.trim();
  return {
    filtros: (filtros.dimensionesFiltradas ?? [])
      .map((filtro) => ({ campo: ref(filtro.campo), valores: Array.isArray(filtro.valor) ? filtro.valor : [filtro.valor] }))
      .filter((filtro) => filtro.valores.length > 0),
    contiene: (filtros.dimensionesTexto ?? [])
      .map((filtro) => ({ campo: ref(filtro.campo), texto: filtro.valor.trim() }))
      .filter((filtro) => filtro.texto.length > 0),
    ...(temporada ? { temporada } : {}),
  };
}

export function parametrosPanel(filtros: FiltrosPanel, agrupar: Array<CampoModelo | null | undefined>): ParametrosInforme {
  return {
    desde: filtros.desde,
    hasta: filtros.hasta,
    periodo: filtros.periodo ?? null,
    categoria: filtros.categoria,
    agrupar: sinRepetir(agrupar),
    ...filtrosComunes(filtros),
  };
}

export function parametrosCatalogo(filtros: FiltrosCatalogo): ParametrosInforme {
  const porGrupo = filtros.porGrupo === undefined ? undefined : Math.max(1, Math.min(100, Math.floor(filtros.porGrupo)));
  return {
    desde: filtros.desde,
    hasta: filtros.hasta,
    categoria: filtros.categoria,
    agrupar: sinRepetir([filtros.nivel1, filtros.nivel2, filtros.nivel3]),
    limite: Math.max(1, Math.min(MAX_FILAS_CATALOGO, Math.floor(filtros.limite ?? 300))),
    ...(porGrupo ? { porGrupo } : {}),
    ...filtrosComunes(filtros),
  };
}

// ---------------------------------------------------------------- conexión

/** Cómo se llega a la API. Lo elige el arranque (Vite o el web part). */
export interface ConexionSgiRetail {
  /** Base sin barra final y sin `/api`, p. ej. https://lc-portalbi-sgiretail.azurewebsites.net */
  base: string;
  /** `fetch` con el token puesto. Sin él, `fetch` sin credenciales (desarrollo local). */
  pedir?: (url: string, init: RequestInit) => Promise<Response>;
}

let baseLocal = '';

/**
 * La fija el arranque local (`src/main.tsx`) desde VITE_API_SGIRETAIL. Dentro
 * de SPFx no se llama nunca: la conexión llega por propiedad del web part.
 *
 * Es una función y no `import.meta.env` aquí porque este fichero lo compilan
 * las dos cadenas, y `import.meta` es de Vite: webpack lo empaqueta en AMD y
 * no existe.
 */
export function fijarBaseLocalSgiRetail(base: string | undefined): void {
  baseLocal = (base?.trim() || '').replace(/\/$/u, '');
}

export function conexionPorDefecto(): ConexionSgiRetail {
  // Sin base se usa el mismo origen: en desarrollo Vite reenvía /api a la
  // Function local (vite.config.ts); publicado, la API va detrás del sitio.
  return { base: baseLocal };
}

/**
 * GET/POST a la API del portal con la conexión del arranque. Lo comparten los
 * clientes de cada modelo (SgiRetail, B2B): misma Function, mismo token.
 */
export async function pedirApi<T>(
  conexion: ConexionSgiRetail,
  ruta: string,
  opciones?: RequestInit,
  nombreApi = 'SgiRetail',
): Promise<T> {
  const url = `${conexion.base}${ruta}`;
  const init: RequestInit = { ...opciones, headers: { Accept: 'application/json', ...opciones?.headers } };
  let respuesta: Response;
  try {
    respuesta = await (conexion.pedir ?? ((u, i) => fetch(u, i)))(url, init);
  } catch (error) {
    const detalle = error instanceof Error && error.message ? ` (${error.message})` : '';
    throw new Error(
      `No responde la API de ${nombreApi}${detalle}. En local, inicia api/ con «func start»; en la intranet, revisa la URL configurada en el web part.`,
    );
  }
  const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string; revisar?: string[] };
  if (respuesta.status === 401) {
    throw new Error(`La API de ${nombreApi} no reconoce tu sesión. Vuelve a entrar en el portal o pide acceso a la aplicación.`);
  }
  if (!respuesta.ok) {
    const detalle = [cuerpo.error, ...(cuerpo.revisar ?? [])].filter(Boolean).join(' · ');
    throw new Error(detalle || `La API de ${nombreApi} respondió con HTTP ${respuesta.status}.`);
  }
  return cuerpo as T;
}

/** La conexión que haya inyectado el arranque (SPFx), o la local de Vite. */
export function useConexionApi(): ConexionSgiRetail {
  const { sgiretail } = useServicios();
  return useMemo(() => sgiretail ?? (conexionLocal ??= conexionPorDefecto()), [sgiretail]);
}

export class ClienteSgiRetail {
  private metadatosEnVuelo: Promise<MetadatosDesempeno> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  private pedir<T>(ruta: string, opciones?: RequestInit): Promise<T> {
    return pedirApi<T>(this.conexion, ruta, opciones);
  }

  /** Una sola llamada, cacheada en el servidor hasta el siguiente refresco del modelo. */
  metadatos(): Promise<MetadatosDesempeno> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = this.pedir<MetadatosDesempeno>('/api/informes/sgiretail/metadatos').catch((error: unknown) => {
        this.metadatosEnVuelo = null;
        throw error;
      });
    }
    return this.metadatosEnVuelo;
  }

  private async informe(nombre: string, parametros: unknown): Promise<FilaResultado[]> {
    const respuesta = await this.pedir<{ valor?: FilaResultado[] }>(`/api/informes/sgiretail/${nombre}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parametros),
    });
    return respuesta.valor ?? [];
  }

  /** Filas agrupadas por los niveles elegidos, con las medidas del periodo seleccionado. */
  resumen(filtros: FiltrosPanel): Promise<FilaResultado[]> {
    return this.informe('resumen', parametrosPanel(filtros, [filtros.principal, filtros.secundario, filtros.terciario]));
  }

  /** Medidas del periodo completo, sin agrupar: los KPI no se rehacen sumando filas. */
  kpis(filtros: FiltrosPanel): Promise<FilaResultado[]> {
    return this.informe('kpis', parametrosPanel(filtros, []));
  }

  /** Venta neta por día del rango. */
  tendencia(filtros: FiltrosPanel): Promise<FilaResultado[]> {
    return this.informe('tendencia', { ...parametrosPanel(filtros, []), periodo: null });
  }

  /** Ranking de artículos de una temporada, con tope. */
  productos(filtros: FiltrosCatalogo): Promise<FilaResultado[]> {
    return this.informe('productos', parametrosCatalogo(filtros));
  }

  /** URL de imagen de los artículos visibles, en lotes de 500 (el máximo de la API). */
  async imagenes(codigos: string[]): Promise<FilaResultado[]> {
    const unicos = [...new Set(codigos.filter(Boolean))];
    const lotes: string[][] = [];
    for (let inicio = 0; inicio < unicos.length; inicio += 500) lotes.push(unicos.slice(inicio, inicio + 500));
    const resultados = await Promise.all(lotes.map((lote) => this.informe('imagenes', { codigos: lote })));
    return resultados.flat();
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteSgiRetail>();
let conexionLocal: ConexionSgiRetail | null = null;

/** El cliente de la conexión que haya inyectado el arranque, o el local de Vite. */
export function useSgiRetail(): ClienteSgiRetail {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteSgiRetail(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
