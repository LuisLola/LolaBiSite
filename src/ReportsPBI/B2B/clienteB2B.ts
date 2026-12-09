/*
 * Cliente de los informes de B2BSalesOrder (pedidos de venta B2B). AQUÍ NO SE
 * ESCRIBE DAX: se mandan parámetros a `/api/informes/b2b/{nombre}` y el
 * servidor (`api/informes_b2b.py`) los valida y escribe la consulta.
 *
 * Misma Function y misma conexión que SgiRetail (`useConexionApi`).
 */
import { useMemo } from 'react';
import {
  claveDimension,
  pedirApi,
  useConexionApi,
  type CampoModelo,
  type ConexionSgiRetail,
  type FilaResultado,
  type ModeloSalud,
} from '../SgiRetail/sgiretailDashboard';

export interface TemporadaB2B {
  codigo: string;
  nombre: string;
  /** Temporada con la que se compara (F26 → F25). */
  comparar: string | null;
  anterior: string | null;
  inicioB2B: string | null;
  presupuesto: number | null;
}

/** Claves de `filtrosModelo` / `opcionesFiltros` que sirve la API. */
export type ClaveFiltroB2B =
  | 'agente'
  | 'cliente'
  | 'grupoCliente'
  | 'pais'
  | 'categoria'
  | 'marca'
  | 'familiaAgregada'
  | 'familia'
  | 'subfamilia'
  | 'totalLook'
  | 'modeloColor';

export type OrdenRanking = 'ventas' | 'unidades' | 'pvp';

/**
 * Muestrario: las entregas a agentes (grupo de cliente «Agents») y lo servido
 * desde los almacenes de muestras. '' = incluido; 'sin' = fuera; 'solo' = solo él.
 * La regla la aplica el servidor (`MUESTRARIO` en api/informes_b2b.py).
 */
export type Muestrario = '' | 'sin' | 'solo';

/** El interruptor `MostrarTotalLook` del modelo (solo previsión). '' = todo. */
export type TotalLookCartera = '' | 'solo' | 'sin';

/** Las páginas de medidas del informe que sirve `/api/informes/b2b/tabla`. */
export type ClaveVista = 'temporada' | 'servicio' | 'prevision' | 'incidencias';

/**
 * Cómo se pinta un valor. `evolPorcentajeInverso`: subir es malo (rojo),
 * p. ej. la evolución de las incidencias.
 */
export type FormatoB2B = 'euros' | 'evolEuros' | 'porcentaje' | 'evolPorcentaje' | 'evolPorcentajeInverso' | 'entero' | 'texto';

export interface ColumnaVistaB2B {
  /** Clave de la columna en las filas de la API. */
  alias: string;
  etiqueta: string;
  formato: FormatoB2B;
  /** false si la medida no está en el modelo publicado: la columna sale vacía. */
  disponible: boolean;
}

/** Nivel propio de una vista (no está en DimensionB2B1..3), p. ej. la fecha fin de servicio. */
export type DimensionVista = CampoModelo & { fecha?: boolean };

export interface VistaB2B {
  titulo: string;
  temporadaObligatoria: boolean;
  /** false: las medidas van con el mes de hoy y no usan la fecha de corte. */
  conFecha: boolean;
  /** Niveles por defecto, por etiqueta de `DimensionB2B` (null = sin nivel). */
  niveles: Array<string | null>;
  columnas: ColumnaVistaB2B[];
  /** Medidas que sólo tienen sentido en total (tarjetas). */
  tarjetas: ColumnaVistaB2B[];
  /** Niveles que solo ofrece esta vista. */
  dimensiones?: DimensionVista[];
  /** Controles propios: 'servicioHasta' (corte de servicio), 'totalLook'. */
  opciones?: string[];
}

export interface MetadatosB2B {
  salud: ModeloSalud;
  modelo: string;
  /** Último día con pedidos (AAAA-MM-DD): la fecha de corte por defecto. */
  fechaMaxima: string;
  fechaMinima: string;
  /** Más reciente primero; sólo las que tienen pedidos. */
  temporadas: TemporadaB2B[];
  /** La que más pedidos suma en las últimas cuatro semanas. */
  temporadaActual: string;
  /** Opciones de los tres parámetros de campo `DimensionB2B1..3` del modelo. */
  dimensionesB2B: [CampoModelo[], CampoModelo[], CampoModelo[]];
  filtrosModelo: Record<ClaveFiltroB2B, CampoModelo | null>;
  /** Valores con pedidos de cada filtro de lista (cliente y modelo-color se escriben). */
  opcionesFiltros: Partial<Record<ClaveFiltroB2B, string[]>>;
  ordenes: OrdenRanking[];
  vistas: Record<ClaveVista, VistaB2B>;
  /** Qué es muestrario, para explicarlo en pantalla. */
  muestrario?: { grupoCliente: string; almacenes: string[] };
  avisos: string[];
}

export interface FiltrosRankingB2B {
  hasta: string;
  desde?: string;
  /** Vacío: todas las temporadas. */
  temporada: string;
  niveles: CampoModelo[];
  orden: OrdenRanking;
  porGrupo: number;
  limite: number;
  valores: Array<{ campo: CampoModelo; valores: string[] }>;
  textos: Array<{ campo: CampoModelo; texto: string }>;
  muestrario?: Muestrario;
}

export const MAX_FILAS_RANKING_B2B = 1500;

/** Filas por nivel de las vistas de medidas (la API admite hasta 1500). */
export const MAX_FILAS_VISTA_B2B = 1500;

/** Un valor de un nivel: texto, o número para Año y similares (la API los respeta). */
export type ValorNivel = string | number;

export interface FiltrosVistaB2B {
  vista: ClaveVista;
  hasta: string;
  /** Vacío: todas las temporadas. */
  temporada: string;
  /** El nivel que se pide (vacío en los totales). */
  agrupar: CampoModelo | null;
  /** Los niveles de arriba ya abiertos: campo y su valor. */
  padres: Array<{ campo: CampoModelo; valor: ValorNivel }>;
  valores: Array<{ campo: CampoModelo; valores: string[] }>;
  textos: Array<{ campo: CampoModelo; texto: string }>;
  muestrario?: Muestrario;
  /** Previsión: corte de servicio (AAAA-MM-DD). */
  servicioHasta?: string;
  totalLook?: TotalLookCartera;
}

type RefCampo = { tabla: string; columna: string };

function ref(campo: CampoModelo): RefCampo {
  return { tabla: campo.tabla, columna: campo.columna };
}

/** Lo que viaja a la API. Exportado para los tests. */
export function parametrosRanking(f: FiltrosRankingB2B) {
  const vistos = new Set<string>();
  const agrupar = f.niveles.filter((campo) => {
    const clave = claveDimension(campo);
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  }).map(ref);
  const temporada = f.temporada.trim();
  return {
    hasta: f.hasta,
    ...(f.desde ? { desde: f.desde } : {}),
    ...(temporada ? { temporada } : {}),
    agrupar,
    orden: f.orden,
    porGrupo: Math.max(1, Math.min(100, Math.floor(f.porGrupo))),
    limite: Math.max(1, Math.min(MAX_FILAS_RANKING_B2B, Math.floor(f.limite))),
    filtros: f.valores.filter((v) => v.valores.length).map((v) => ({ campo: ref(v.campo), valores: v.valores })),
    contiene: f.textos
      .map((t) => ({ campo: ref(t.campo), texto: t.texto.trim() }))
      .filter((t) => t.texto.length > 0),
    ...(f.muestrario ? { muestrario: f.muestrario } : {}),
  };
}

/** Lo que viaja a `tabla` / `totales`. Exportado para los tests. */
export function parametrosVista(f: FiltrosVistaB2B) {
  const temporada = f.temporada.trim();
  return {
    vista: f.vista,
    hasta: f.hasta,
    ...(temporada ? { temporada } : {}),
    agrupar: f.agrupar ? [ref(f.agrupar)] : [],
    limite: MAX_FILAS_VISTA_B2B,
    filtros: [
      ...f.valores.filter((v) => v.valores.length).map((v) => ({ campo: ref(v.campo), valores: v.valores as ValorNivel[] })),
      ...f.padres.map((p) => ({ campo: ref(p.campo), valores: [p.valor] })),
    ],
    contiene: f.textos
      .map((t) => ({ campo: ref(t.campo), texto: t.texto.trim() }))
      .filter((t) => t.texto.length > 0),
    ...(f.muestrario ? { muestrario: f.muestrario } : {}),
    ...(f.servicioHasta ? { servicioHasta: f.servicioHasta } : {}),
    ...(f.totalLook ? { totalLook: f.totalLook } : {}),
  };
}

/** Cancelaciones (líneas de incidencia) o devoluciones (notas de crédito). */
export type TipoMotivo = 'cancelacion' | 'devolucion';

export interface FiltrosMotivosB2B {
  tipo: TipoMotivo;
  temporada: string;
  valores: Array<{ campo: CampoModelo; valores: string[] }>;
  textos: Array<{ campo: CampoModelo; texto: string }>;
  muestrario?: Muestrario;
  /** El motivo desplegado (para bajar de nivel). */
  motivo?: string;
  /** El nivel pedido bajo el motivo: un campo del modelo o el documento (pedido / abono). */
  nivel?: CampoModelo | 'documento';
  /** Los niveles de arriba ya abiertos (bajo el motivo). */
  padres?: Array<{ campo: CampoModelo; valor: ValorNivel }>;
}

/** Una fila de `motivos`: importes netos (negativos) de la temporada y de su comparable. */
export interface FilaMotivo {
  [columna: string]: string | number | null | undefined;
  actual: number | null;
  comparada: number | null;
  documentos: number | null;
  documentosComparada: number | null;
  pedido?: number | null;
  pedidoComparada?: number | null;
}

/** Lo que viaja a `motivos`. Exportado para los tests. */
export function parametrosMotivos(f: FiltrosMotivosB2B, total = false) {
  return {
    tipo: f.tipo,
    temporada: f.temporada,
    filtros: [
      ...f.valores.filter((v) => v.valores.length).map((v) => ({ campo: ref(v.campo), valores: v.valores as ValorNivel[] })),
      ...(f.padres ?? []).map((p) => ({ campo: ref(p.campo), valores: [p.valor] })),
    ],
    contiene: f.textos.map((t) => ({ campo: ref(t.campo), texto: t.texto.trim() })).filter((t) => t.texto.length > 0),
    ...(f.muestrario ? { muestrario: f.muestrario } : {}),
    ...(f.motivo !== undefined ? { motivo: f.motivo } : {}),
    ...(f.nivel ? { nivel: f.nivel === 'documento' ? 'documento' : ref(f.nivel) } : {}),
    ...(total ? { total: true } : {}),
  };
}

/** Una línea del pedido con su cabecera repetida (`api/informes_b2b_pedido.py`). */
export type LineaPedidoB2B = {
  linea: string;
  cliente: string | null;
  codigoCliente: string | null;
  fecha: string | null;
  entrega: string | null;
  estadoPedido: string | null;
  temporada: string | null;
  almacen: string | null;
  articulo: string | null;
  modelo: string | null;
  descripcion: string | null;
  color: string | null;
  talla: string | null;
  familia: string | null;
  estadoLinea: string | null;
  anulada: string | null;
  incidencia: string | null;
  unidades: number | null;
  pendiente: number | null;
  importe: number | null;
  picking: number | null;
  asignado: number | null;
  transito: number | null;
  disponible: string | null;
  finServicio: string | null;
  bloqueado: string | null;
};

export type ModoFacturacion = 'resumen' | 'meses' | 'niveles' | 'documentos';
/** Pestañas de documentos: facturas y abonos del mes, facturas sin cobrar, albaranes sin facturar. */
export type TipoDocFacturacion = 'mes' | 'abiertas' | 'albaranes';

/** Facturado y abierto (`api/informes_b2b_facturacion.py`): por calendario, la temporada es opcional. */
export interface FiltrosFacturacionB2B {
  /** AAAA-MM-DD: fecha de corte (el mes en curso y el año a la fecha acaban aquí). */
  hasta: string;
  /** '' = todas. */
  temporada: string;
  valores: Array<{ campo: CampoModelo; valores: string[] }>;
  textos: Array<{ campo: CampoModelo; texto: string }>;
  muestrario?: Muestrario;
  /** La fila desplegada de la tabla (para sus documentos). */
  padres?: Array<{ campo: CampoModelo; valor: ValorNivel }>;
}

/** El modo `resumen`: mes, año, sus comparables (…Ant) y lo abierto hoy. */
export interface ResumenFacturacion {
  [columna: string]: number | null | undefined;
  facturadoMes: number | null;
  abonadoMes: number | null;
  netoMes: number | null;
  facturasMes: number | null;
  abonosMes: number | null;
  facturadoMesAnt: number | null;
  abonadoMesAnt: number | null;
  netoMesAnt: number | null;
  facturadoAno: number | null;
  abonadoAno: number | null;
  netoAno: number | null;
  netoAnoAnt: number | null;
  abiertas: number | null;
  facturasAbiertas: number | null;
  vencidas: number | null;
  facturasVencidas: number | null;
  servidoSinFacturar: number | null;
  albaranesSinFacturar: number | null;
  pendienteServir: number | null;
  pendienteAtrasado: number | null;
  pendienteMes: number | null;
  pendienteDespues: number | null;
}

/** Una fila del modo `niveles`: el valor del nivel y las columnas de la tabla. */
export interface FilaFacturacion {
  [columna: string]: string | number | null | undefined;
  netoMes: number | null;
  netoMesAnt: number | null;
  netoAno: number | null;
  netoAnoAnt: number | null;
  abiertas: number | null;
  vencidas: number | null;
  servidoSinFacturar: number | null;
  pendienteServir: number | null;
  pendienteAtrasado: number | null;
  pendienteMes: number | null;
}

/** El modo `meses`: facturado y abonado por mes del documento, o pendiente de servir por mes de entrega. */
export interface MesFacturacion {
  /** AAAAMM */
  mes: number;
  facturado: number | null;
  abonado: number | null;
  pendiente: number | null;
}

export interface DocumentoFacturacion {
  tipo: 'Factura' | 'Abono' | 'Albarán';
  documento: string;
  cliente: string | null;
  fecha: string | null;
  vencimiento: string | null;
  estado: 'Abierta' | 'Vencida' | 'Cobrada' | 'Abierto' | 'Cerrado' | 'Sin facturar';
  importe: number | null;
  lineas: number | null;
}

/** Lo que viaja a `facturacion`. Exportado para los tests. */
export function parametrosFacturacion(
  f: FiltrosFacturacionB2B,
  modo: ModoFacturacion,
  extra: { nivel?: CampoModelo; tipo?: TipoDocFacturacion; limite?: number } = {},
) {
  return {
    modo,
    hasta: f.hasta,
    ...(f.temporada ? { temporada: f.temporada } : {}),
    filtros: [
      ...f.valores.filter((v) => v.valores.length).map((v) => ({ campo: ref(v.campo), valores: v.valores as ValorNivel[] })),
      ...(f.padres ?? []).map((p) => ({ campo: ref(p.campo), valores: [p.valor] })),
    ],
    contiene: f.textos.map((t) => ({ campo: ref(t.campo), texto: t.texto.trim() })).filter((t) => t.texto.length > 0),
    ...(f.muestrario ? { muestrario: f.muestrario } : {}),
    ...(modo === 'niveles' && extra.nivel ? { nivel: ref(extra.nivel) } : {}),
    ...(modo === 'documentos' && extra.tipo ? { tipo: extra.tipo } : {}),
    ...(extra.limite ? { limite: extra.limite } : {}),
  };
}

export class ClienteB2B {
  private metadatosEnVuelo: Promise<MetadatosB2B> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  metadatos(): Promise<MetadatosB2B> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = pedirApi<MetadatosB2B>(this.conexion, '/api/informes/b2b/metadatos', undefined, 'B2B')
        .catch((error: unknown) => {
          this.metadatosEnVuelo = null;
          throw error;
        });
    }
    return this.metadatosEnVuelo;
  }

  /** Ranking de modelo-color: los N primeros de cada grupo, con foto y ficha. */
  async ranking(filtros: FiltrosRankingB2B): Promise<FilaResultado[]> {
    const respuesta = await pedirApi<{ valor?: FilaResultado[] }>(
      this.conexion,
      '/api/informes/b2b/productos',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parametrosRanking(filtros)) },
      'B2B',
    );
    return respuesta.valor ?? [];
  }

  /** Una fila por valor del nivel pedido, con las columnas de la vista. */
  async tabla(filtros: FiltrosVistaB2B): Promise<FilaResultado[]> {
    return this.informeVista('tabla', filtros);
  }

  /** Una fila: el total de las columnas y las tarjetas (con prefijo `t_`). */
  async totales(filtros: FiltrosVistaB2B): Promise<FilaResultado> {
    return (await this.informeVista('totales', { ...filtros, agrupar: null, padres: [] }))[0] ?? {};
  }

  /** Una fila por motivo (o por valor del nivel bajo un motivo), temporada contra su comparable. */
  async motivos(filtros: FiltrosMotivosB2B): Promise<FilaMotivo[]> {
    return this.informeMotivos(parametrosMotivos(filtros));
  }

  /** Los totales de cancelaciones o devoluciones y el pedido neto de las dos temporadas. */
  async totalMotivos(filtros: FiltrosMotivosB2B): Promise<FilaMotivo | null> {
    return (await this.informeMotivos(parametrosMotivos({ ...filtros, motivo: undefined, nivel: undefined, padres: [] }, true)))[0] ?? null;
  }

  async resumenFacturacion(f: FiltrosFacturacionB2B): Promise<ResumenFacturacion | null> {
    return (await this.informeFacturacion<ResumenFacturacion>(parametrosFacturacion(f, 'resumen')))[0] ?? null;
  }

  mesesFacturacion(f: FiltrosFacturacionB2B): Promise<MesFacturacion[]> {
    return this.informeFacturacion<MesFacturacion>(parametrosFacturacion(f, 'meses'));
  }

  nivelesFacturacion(f: FiltrosFacturacionB2B, nivel: CampoModelo, limite = 500): Promise<FilaFacturacion[]> {
    return this.informeFacturacion<FilaFacturacion>(parametrosFacturacion(f, 'niveles', { nivel, limite }));
  }

  documentosFacturacion(f: FiltrosFacturacionB2B, tipo: TipoDocFacturacion, limite = 500): Promise<DocumentoFacturacion[]> {
    return this.informeFacturacion<DocumentoFacturacion>(parametrosFacturacion(f, 'documentos', { tipo, limite }));
  }

  /** Las líneas de un pedido (ficha «9 Detalle pedido»), sin filtros de la vista. */
  async lineasPedido(pedido: ValorNivel): Promise<LineaPedidoB2B[]> {
    const respuesta = await pedirApi<{ valor?: LineaPedidoB2B[] }>(
      this.conexion,
      '/api/informes/b2b/pedido',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pedido: String(pedido) }) },
      'B2B',
    );
    return (respuesta.valor ?? []).sort((a, b) => Number(a.linea) - Number(b.linea));
  }

  private async informeFacturacion<T>(cuerpo: object): Promise<T[]> {
    const respuesta = await pedirApi<{ valor?: T[] }>(
      this.conexion,
      '/api/informes/b2b/facturacion',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      'B2B',
    );
    return respuesta.valor ?? [];
  }

  private async informeMotivos(cuerpo: object): Promise<FilaMotivo[]> {
    const respuesta = await pedirApi<{ valor?: FilaMotivo[] }>(
      this.conexion,
      '/api/informes/b2b/motivos',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      'B2B',
    );
    return respuesta.valor ?? [];
  }

  private async informeVista(nombre: 'tabla' | 'totales', filtros: FiltrosVistaB2B): Promise<FilaResultado[]> {
    const respuesta = await pedirApi<{ valor?: FilaResultado[] }>(
      this.conexion,
      `/api/informes/b2b/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parametrosVista(filtros)) },
      'B2B',
    );
    return respuesta.valor ?? [];
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteB2B>();

export function useB2B(): ClienteB2B {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteB2B(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
