/*
 * Cliente de los informes de TransportsTracking (seguimiento de envíos B2B y
 * B2C). AQUÍ NO SE ESCRIBE DAX: se mandan parámetros a
 * `/api/informes/transport/{nombre}` y el servidor (`api/informes_transport.py`)
 * los valida y escribe la consulta con las medidas del modelo.
 *
 * Misma Function y misma conexión que SgiRetail y B2B (`useConexionApi`).
 */
import { useMemo } from 'react';
import {
  pedirApi,
  useConexionApi,
  type CampoModelo,
  type ConexionSgiRetail,
  type ModeloSalud,
} from '../SgiRetail/sgiretailDashboard';

/** Filtros de lista que sirve la API (claves de `FILTROS` en el servidor). */
export type ClaveFiltroTransport = 'estado' | 'segmento' | 'transportista' | 'pais' | 'origen';

/** Por qué se puede agrupar (claves de `DIMENSIONES` en el servidor). */
export type DimensionTransport = 'estado' | 'segmento' | 'origen' | 'transportista' | 'pais' | 'ciudad' | 'tramo' | 'mes';

export type OrdenEnvios = 'recientes' | 'lentos';

export interface MetadatosTransport {
  salud: ModeloSalud;
  modelo: string;
  /** Primer y último día con envíos lanzados (AAAA-MM-DD). */
  fechaMinima: string;
  fechaMaxima: string;
  filtros: Partial<Record<ClaveFiltroTransport, CampoModelo>>;
  /** Valores de cada filtro. "" es «sin valor» (p. ej. un envío sin picking no tiene origen). */
  opcionesFiltros: Partial<Record<ClaveFiltroTransport, string[]>>;
  dimensiones: Partial<Record<DimensionTransport, string>>;
  ordenes: OrdenEnvios[];
  avisos: string[];
  /** Último día con datos del almacén (LOL_PBITIMEWHS va por su lado y suele ir por detrás). */
  fechaMaximaAlmacen?: string;
  /** Si el modelo tiene las fechas del almacén para medir el ciclo del pedido. */
  ciclo?: boolean;
  tramos?: Array<{ clave: TramoCiclo; etiqueta: string; desde: string; hasta: string }>;
}

/**
 * Tramos del ciclo (claves de `TRAMOS` en el servidor). Los cuatro primeros
 * son consecutivos: pedido → lanzado (20) → preparado (40) → salida → entrega.
 */
export type TramoCiclo = 'cartera' | 'preparacion' | 'espera' | 'transporte' | 'almacen' | 'servicio' | 'total';

export const TRAMOS_CONSECUTIVOS: TramoCiclo[] = ['cartera', 'preparacion', 'espera', 'transporte'];

/** Por qué se agrupa el ciclo (`POR_CICLO` en el servidor). */
export type PorCiclo = 'segmento' | 'transportista' | 'origen' | 'pais' | 'mes';

/**
 * Una fila de `ciclo`. Horas; las medias de los tramos consecutivos suman la
 * media del total (misma población: envíos con los cinco hitos en orden).
 * Sin `por` trae además los cubos de «lanzado → entregado» (d0…d10).
 */
export type FilaCiclo = Record<string, string | number | null> & {
  envios: number | null;
  conAlmacen: number | null;
  entregados: number | null;
  completos: number | null;
};

export const CUBOS_CICLO: Array<{ alias: string; etiqueta: string }> = [
  { alias: 'd0', etiqueta: '< 1 d' },
  { alias: 'd1', etiqueta: '1-2 d' },
  { alias: 'd2', etiqueta: '2-3 d' },
  { alias: 'd3', etiqueta: '3-5 d' },
  { alias: 'd5', etiqueta: '5-10 d' },
  { alias: 'd10', etiqueta: '> 10 d' },
];

/** Una fila de `transportistas`: el resumen del modelo y los tramos que dependen de él. */
export type FilaTransportista = ResumenTransport & Record<string, string | number | null> & {
  transportista_norm: string | null;
  slaMedio: number | null;
  esperaMediana?: number | null;
  esperaP90?: number | null;
  esperaN?: number | null;
  transporteMediana: number | null;
  transporteP90: number | null;
  transporteN: number | null;
};

/** Las seis tarjetas de la página y lo que las explica (alias de `RESUMEN`). */
export interface ResumenTransport {
  envios: number | null;
  entregados: number | null;
  pctEntregados: number | null;
  pctATiempo: number | null;
  tiempoMedio: number | null;
  incidencias: number | null;
  tasaIncidencias: number | null;
  tasaDevoluciones: number | null;
  operativos: number | null;
  enCurso: number | null;
  enReparto: number | null;
  errores: number | null;
  devueltos: number | null;
  conTiempo: number | null;
  tiempoMediana: number | null;
  tiempoP90: number | null;
  cobertura: number | null;
  clientes: number | null;
}

/** Una fila de `agrupado`: las columnas de la dimensión y las medidas fijas. */
export type FilaAgrupada = Record<string, string | number | null> & {
  envios: number | null;
  entregados: number | null;
  pctEntregados: number | null;
  pctATiempo: number | null;
  tiempoMedio: number | null;
  incidencias: number | null;
  tasaIncidencias: number | null;
  tasaDevoluciones: number | null;
};

/** Un envío con todos sus hitos (fechas ISO; null si no lo tiene). */
export interface Envio {
  albaran: string;
  tracking: string | null;
  picking: string | null;
  codigoCliente: string | null;
  cliente: string | null;
  segmento: string | null;
  transportista: string | null;
  estado: string | null;
  estadoDetalle: string | null;
  estadoTransportista: string | null;
  ciudad: string | null;
  pais: string | null;
  lanzamiento: string | null;
  etiqueta: string | null;
  recogido: string | null;
  enTransito: string | null;
  agenciaDestino: string | null;
  enReparto: string | null;
  incidencia: string | null;
  faltaDefinitiva: string | null;
  devuelto: string | null;
  entregado: string | null;
  entregaPrevista: string | null;
  inicio: string | null;
  diasLaborables: number | null;
  sla: number | null;
  origen: string | null;
  /** Nº de pedido(s) o de ST del picking, como en SAP («264000001, 264000002»,
   * «ST 600001»); no llega si el modelo aún no tiene la columna. */
  pedidos?: string | null;
  /** Enlace al seguimiento en la web del transportista (U_GSP_LOLURLTRACK del
   * albarán); no llega si el modelo no lo tiene o el albarán no lo trae. */
  urlTracking?: string | null;
}

/** El enlace de seguimiento, sólo si es una dirección web (nada de `javascript:`). */
export function enlaceSeguimiento(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/** La columna que da nombre a cada dimensión en las filas de `agrupado`. */
export const COLUMNA_DIMENSION: Record<DimensionTransport, string> = {
  estado: 'estado_grupo',
  segmento: 'segmento',
  origen: 'TipoOrigen',
  transportista: 'transportista_norm',
  pais: 'pais_destino',
  ciudad: 'ciudad_destino_limpia',
  tramo: 'Tramo Tiempo',
  mes: 'AñoMes',
};

export interface FiltrosConsultaTransport {
  desde: string;
  hasta: string;
  valores: Partial<Record<ClaveFiltroTransport, string[]>>;
}

/** Lo que viaja a la API. Exportado para los tests. */
export function parametrosTransport(f: FiltrosConsultaTransport) {
  const filtros: Partial<Record<ClaveFiltroTransport, string[]>> = {};
  for (const [clave, valores] of Object.entries(f.valores) as Array<[ClaveFiltroTransport, string[] | undefined]>) {
    if (valores?.length) filtros[clave] = [...valores].sort();
  }
  return { desde: f.desde, hasta: f.hasta, ...(Object.keys(filtros).length ? { filtros } : {}) };
}

export class ClienteTransport {
  private metadatosEnVuelo: Promise<MetadatosTransport> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  metadatos(): Promise<MetadatosTransport> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = pedirApi<MetadatosTransport>(this.conexion, '/api/informes/transport/metadatos', undefined, 'transporte')
        .catch((error: unknown) => {
          this.metadatosEnVuelo = null;
          throw error;
        });
    }
    return this.metadatosEnVuelo;
  }

  async resumen(f: FiltrosConsultaTransport): Promise<ResumenTransport | null> {
    return ((await this.informe('resumen', parametrosTransport(f)))[0] as unknown as ResumenTransport | undefined) ?? null;
  }

  /** Una fila por valor de una o dos dimensiones (las primeras por envíos). */
  async agrupado(f: FiltrosConsultaTransport, por: DimensionTransport[], limite?: number): Promise<FilaAgrupada[]> {
    return (await this.informe('agrupado', { ...parametrosTransport(f), por, ...(limite ? { limite } : {}) })) as FilaAgrupada[];
  }

  async envios(f: FiltrosConsultaTransport, orden: OrdenEnvios, buscar: string, limite = 500): Promise<Envio[]> {
    const texto = buscar.trim();
    return (await this.informe('envios', { ...parametrosTransport(f), orden, limite, ...(texto ? { buscar: texto } : {}) })) as unknown as Envio[];
  }

  /** El ciclo del pedido a la entrega: total (sin `por`) o por dimensión. */
  async ciclo(f: FiltrosConsultaTransport, por?: PorCiclo): Promise<FilaCiclo[]> {
    return (await this.informe('ciclo', { ...parametrosTransport(f), ...(por ? { por } : {}) })) as FilaCiclo[];
  }

  /** Una fila por transportista (y por la segunda dimensión, si se da). */
  async transportistas(f: FiltrosConsultaTransport, por?: DimensionTransport): Promise<FilaTransportista[]> {
    return (await this.informe('transportistas', { ...parametrosTransport(f), ...(por ? { por } : {}) })) as unknown as FilaTransportista[];
  }

  private async informe(nombre: string, cuerpo: object): Promise<Array<Record<string, unknown>>> {
    const respuesta = await pedirApi<{ valor?: Array<Record<string, unknown>> }>(
      this.conexion,
      `/api/informes/transport/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      'transporte',
    );
    return respuesta.valor ?? [];
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteTransport>();

export function useTransport(): ClienteTransport {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteTransport(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
