/*
 * Cliente de los informes de Compras (modelo PurchaseOrders, ver
 * api/informes_compras.py): del pedido a proveedor a la recepción en almacén.
 */
import { useMemo } from 'react';
import { pedirApi, useConexionApi, type ConexionSgiRetail } from '../SgiRetail/sgiretailDashboard';

export type ClaveFiltroCompras = 'temporada' | 'proveedor' | 'estado' | 'categoria' | 'familia' | 'almacen' | 'operador' | 'almacenaje' | 'plancha';

export type NivelCompras =
  | 'proveedor' | 'pedido' | 'estado' | 'temporada' | 'categoria' | 'familia' | 'modelo'
  | 'almacen' | 'operador' | 'almacenaje' | 'mes' | 'semana';

export type NivelPlazos = 'proveedor' | 'temporada' | 'categoria' | 'familia' | 'almacen' | 'operador';

export type OpcionCompras = { valor: string; unidades: number; pendiente: number };

export type MetadatosCompras = {
  modelo: string;
  recepcionMinima: string;
  recepcionMaxima: string;
  lineas: number | null;
  temporadaActual: string;
  filtros: Partial<Record<ClaveFiltroCompras, { etiqueta: string }>>;
  opcionesFiltros: Partial<Record<ClaveFiltroCompras, OpcionCompras[]>>;
  dimensiones: Partial<Record<NivelCompras, string>>;
};

/** Lo que llevan todas las consultas (los filtros de la barra). */
export type ConsultaCompras = {
  filtros: Partial<Record<ClaveFiltroCompras, string[]>>;
  recepcionDesde?: string;
  recepcionHasta?: string;
  buscar?: string;
};

export type Padre = { nivel: NivelCompras; valor: string | number | null };

export type CifrasCompras = {
  pedidos: number | null;
  lineas: number | null;
  unidades: number | null;
  importe: number | null;
  pendiente: number | null;
  atrasado: number | null;
  recibidas: number | null;
  enSolicitud: number | null;
  almacen: number | null;
  transito: number | null;
  cajas: number | null;
  entradas: number | null;
  previstaDesde: string | null;
  previstaHasta: string | null;
};

export type ResumenCompras = CifrasCompras & {
  proveedores: number | null;
  referencias: number | null;
  pedidosAbiertos: number | null;
  pedidosCabecera: number | null;
  pedidosConEntrada: number | null;
  pedidosEnTransito: number | null;
  pedidosLlegadaParcial: number | null;
  pedidosEnAlmacen: number | null;
  pedidosSinCajas: number | null;
  pedidosConSauco: number | null;
  entradasConCajas: number | null;
  entradasSinCajas: number | null;
  cajasCopiadas: number | null;
  cajasPendientes: number | null;
  pesoEmbalado: number | null;
  lineasAtrasadas: number | null;
};

/** Una fila agrupada: las cifras y las columnas del nivel (por su nombre en el modelo). */
export type FilaCompras = CifrasCompras & Record<string, unknown> & {
  albaran?: string | null;
  solicitud?: string | null;
  estadoRmt?: string | null;
  fechaRmt?: string | null;
};

export type PuntoCalendario = {
  clave: number | null;
  inicio: string | null;
  unidades: number | null;
  pendiente: number | null;
  atrasado: number | null;
  recibidas: number | null;
  almacen: number | null;
  transito: number | null;
  pedidos: number | null;
};

/** Pedido a proveedor abierto y sin ninguna entrada (ni en origen), por modelo-color o por semana prevista. */
export type FilaAbierta = {
  Referencia_modelo?: string | null;
  Codigo_de_color?: string | null;
  /** Lunes de la semana de recepción prevista (por semana). */
  semana?: string | null;
  sinEntrada: number;
  previstaDesde: string | null;
  previstaHasta: string | null;
  lineas: number;
};

export type FilaPlazos = {
  grupo: string | null;
  lineas: number;
  unidades: number;
  plazoMedio: number | null;
  conAlmacen: number | null;
  aTiempo: number | null;
  udsConAlmacen: number | null;
  udsATiempo: number | null;
  retrasoMedio: number | null;
  retrasoMaximo: number | null;
  embarqueEntrada: number | null;
  deliveryEntrada: number | null;
  entradaAlmacen: number | null;
  vencidasSinLlegar: number | null;
};

export type FilaRmt = {
  RMTCodigo: number | null;
  RMTEstado: string | null;
  lineas: number | null;
  enviadas: number | null;
  recibidas: number | null;
  pedidas: number | null;
  diferencias: number | null;
  ultimaFecha: string | null;
};

export type TiemposRmt = Record<string, number | null>;

export type CabeceraPedidoCompra = Record<string, unknown>;
export type LineaPedidoCompra = {
  linea: string;
  articulo: string | null;
  modelo: string | null;
  descripcion: string | null;
  color: string | null;
  talla: string | null;
  almacen: string | null;
  estado: string | null;
  unidades: number | null;
  pendiente: number | null;
  importe: number | null;
  prevista: string | null;
  delivery: string | null;
  embarque: string | null;
  disponibilidad: string | null;
  recibidas: number | null;
  primeraEntrada: string | null;
  enSolicitud: number | null;
  almacenadas: number | null;
  rmt: number | null;
};
export type EntradaPedidoCompra = {
  DocumentNumber: string;
  PostingDate: string | null;
  WarehouseCode: string | null;
  lineas: number | null;
  unidades: number | null;
  solicitudes: string | null;
  enSolicitud: number | null;
  almacenadas: number | null;
  traslado: string | null;
  destino: string | null;
  rmt: number | null;
  rmtFecha: string | null;
  cajas: number | null;
};
export type CajaPedidoCompra = {
  PackCode: string;
  SSCC: string | null;
  NumCaja: number | null;
  TipoEmbalaje: string | null;
  AlmacenActual: string | null;
  ApuntaA: string | null;
  AlbaranEntrada: number | null;
  SolicitudTraslado: number | null;
  Traslado: number | null;
  FechaCreacion: string | null;
  unidades: number | null;
  referencias: number | null;
  peso: number | null;
};

/** Columnas del modelo que identifican cada nivel (la primera es la que se filtra al bajar). */
export const COLUMNAS_NIVEL: Record<NivelCompras, string[]> = {
  proveedor: ['Proveedor'],
  pedido: ['Pedido', 'KPedido', 'Proveedor', 'FechaPedido', 'Estado', 'OrdenEstado', 'AlmacenPrincipal', 'RMTEstadoPedido', 'RMTFechaPedido', 'ConSauco', 'SinCajas'],
  estado: ['Estado', 'OrdenEstado'],
  temporada: ['MktDoc_Row_GSP_SEASON'],
  categoria: ['Categoria'],
  familia: ['Nombre_familia'],
  modelo: ['Referencia-Modelo'],
  almacen: ['NombreTienda'],
  operador: ['OperadorLogistico'],
  almacenaje: ['Tipo_almacenaje'],
  mes: ['AñoMesKey', 'MesAño'],
  semana: ['AñoSemanaKey', 'AñoSemana'],
};

/** El valor de la fila que identifica su nivel (el que se manda como padre). */
export function valorNivel(fila: Record<string, unknown>, nivel: NivelCompras): string | number | null {
  const v = fila[COLUMNAS_NIVEL[nivel][0]!];
  return typeof v === 'number' || typeof v === 'string' ? v : null;
}

/** Lo que se lee de la fila: en mes y semana, la etiqueta («2026-52») y no la clave. */
export function textoNivel(fila: Record<string, unknown>, nivel: NivelCompras): string {
  const columnas = COLUMNAS_NIVEL[nivel];
  const v = nivel === 'mes' || nivel === 'semana' ? fila[columnas[1]!] : fila[columnas[0]!];
  if (v === null || v === undefined || v === '') return '(En blanco)';
  return String(v);
}

export function cuerpoConsulta(c: ConsultaCompras, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const filtros = Object.fromEntries(Object.entries(c.filtros).filter(([, v]) => v && v.length));
  return {
    filtros,
    ...(c.recepcionDesde ? { recepcionDesde: c.recepcionDesde } : {}),
    ...(c.recepcionHasta ? { recepcionHasta: c.recepcionHasta } : {}),
    ...(c.buscar?.trim() ? { buscar: c.buscar.trim() } : {}),
    ...extra,
  };
}

export class ClienteCompras {
  private metadatosEnVuelo: Promise<MetadatosCompras> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  metadatos(): Promise<MetadatosCompras> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = pedirApi<MetadatosCompras>(this.conexion, '/api/informes/compras/metadatos', undefined, 'compras')
        .catch((error: unknown) => {
          this.metadatosEnVuelo = null;
          throw error;
        });
    }
    return this.metadatosEnVuelo;
  }

  async resumen(c: ConsultaCompras): Promise<ResumenCompras | null> {
    return (await this.informe<ResumenCompras>('resumen', cuerpoConsulta(c)))[0] ?? null;
  }

  agrupado(c: ConsultaCompras, nivel: NivelCompras, padres: Padre[] = [], limite = 500): Promise<FilaCompras[]> {
    return this.informe<FilaCompras>('agrupado', cuerpoConsulta(c, { nivel, padres, limite }));
  }

  async calendario(c: ConsultaCompras, eje: 'semana' | 'mes'): Promise<PuntoCalendario[]> {
    const filas = await this.informe<Record<string, unknown>>('calendario', cuerpoConsulta(c, { eje }));
    const clave = eje === 'semana' ? 'AñoSemanaKey' : 'AñoMesKey';
    return filas.map((f) => ({
      clave: typeof f[clave] === 'number' ? (f[clave] as number) : null,
      inicio: (f.inicio as string | null) ?? null,
      unidades: f.unidades as number | null,
      pendiente: f.pendiente as number | null,
      atrasado: f.atrasado as number | null,
      recibidas: f.recibidas as number | null,
      almacen: f.almacen as number | null,
      transito: f.transito as number | null,
      pedidos: f.pedidos as number | null,
    }));
  }

  async plazos(c: ConsultaCompras, nivel: NivelPlazos | ''): Promise<FilaPlazos[]> {
    const filas = await this.informe<Record<string, unknown>>('plazos', cuerpoConsulta(c, nivel ? { nivel } : {}));
    return filas.map((f) => ({ ...(f as unknown as FilaPlazos), grupo: (f['@grupo'] as string | null) ?? null }));
  }

  rmt(c: ConsultaCompras): Promise<FilaRmt[]> {
    return this.informe<FilaRmt>('rmt', cuerpoConsulta(c));
  }

  async tiemposRmt(c: ConsultaCompras): Promise<TiemposRmt | null> {
    return (await this.informe<TiemposRmt>('tiemposRmt', cuerpoConsulta(c)))[0] ?? null;
  }

  async cabeceraPedido(pedido: string): Promise<CabeceraPedidoCompra | null> {
    return (await this.informe<CabeceraPedidoCompra>('pedido', { pedido, modo: 'cabecera' }))[0] ?? null;
  }

  async lineasPedido(pedido: string): Promise<LineaPedidoCompra[]> {
    const filas = await this.informe<LineaPedidoCompra>('pedido', { pedido, modo: 'lineas' });
    return filas.sort((a, b) => Number(a.linea) - Number(b.linea));
  }

  entradasPedido(pedido: string): Promise<EntradaPedidoCompra[]> {
    return this.informe<EntradaPedidoCompra>('pedido', { pedido, modo: 'entradas' });
  }

  cajasPedido(pedido: string): Promise<CajaPedidoCompra[]> {
    return this.informe<CajaPedidoCompra>('pedido', { pedido, modo: 'cajas' });
  }

  abiertas(c: ConsultaCompras, por: 'modeloColor' | 'semana', limite = 3000): Promise<FilaAbierta[]> {
    return this.informe<FilaAbierta>('abiertas', cuerpoConsulta(c, { por, limite }));
  }

  private async informe<T>(nombre: string, cuerpo: object): Promise<T[]> {
    const respuesta = await pedirApi<{ valor?: T[] }>(
      this.conexion,
      `/api/informes/compras/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      'compras',
    );
    return respuesta.valor ?? [];
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteCompras>();

export function useCompras(): ClienteCompras {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteCompras(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
