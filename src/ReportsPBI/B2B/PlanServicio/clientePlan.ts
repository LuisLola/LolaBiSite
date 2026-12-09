/*
 * Cliente del «Plan de Servicio B2B» (cartera pendiente y su cobertura por
 * quincena). AQUÍ NO SE ESCRIBE DAX: los parámetros van a
 * `/api/informes/serviceplan/{nombre}` y el servidor
 * (`api/informes_serviceplan.py`) los valida y escribe la consulta.
 */
import { useMemo } from 'react';
import { pedirApi, useConexionApi, type ConexionSgiRetail, type ModeloSalud } from '../../SgiRetail/sgiretailDashboard';

export type ClaveFiltroPlan =
  | 'temporada' | 'representante' | 'pais' | 'almacen' | 'tipoPedido' | 'ph'
  | 'autorizado' | 'bloqueado' | 'lanzamiento' | 'retraso' | 'cubierta' | 'semana';

export type NivelPlan =
  | 'cliente' | 'pedido' | 'representante' | 'pais' | 'temporada' | 'almacen' | 'semana'
  | 'fechaFin' | 'fechaEntrega' | 'disponibilidad' | 'clasificacion'
  | 'modelo' | 'modeloColor' | 'articulo' | 'proveedor' | 'ordenCompra';

export type MedidaPlan = 'importe' | 'unidades';
export type ValorPlan = string | number;

export interface OpcionFiltroPlan {
  valor: ValorPlan;
  pendiente: number;
  lineas: number;
}

export interface MetadatosPlan {
  salud: ModeloSalud;
  modelo: string;
  entregaMinima: string;
  entregaMaxima: string;
  lineas: number | null;
  /** La temporada con más cartera pendiente. */
  temporadaActual: string;
  filtros: Partial<Record<ClaveFiltroPlan, { columna: string; etiqueta: string }>>;
  opcionesFiltros: Partial<Record<ClaveFiltroPlan, OpcionFiltroPlan[]>>;
  dimensiones: Partial<Record<NivelPlan, string>>;
  almacenesMuestras: string[];
}

/** Las cifras de `resumen` y de cada fila de `agrupado` (importe o unidades). */
export interface CifrasPlan {
  original: number | null;
  entregado: number | null;
  pendiente: number | null;
  picking: number | null;
  ptePicking: number | null;
  asignado: number | null;
  transito: number | null;
  q1: number | null;
  q2: number | null;
  q30: number | null;
  cubierto: number | null;
  faltas: number | null;
  retrasado: number | null;
  lineas: number | null;
  pedidos: number | null;
  clientes: number | null;
  referencias: number | null;
}

export type FilaPlan = CifrasPlan & Record<string, string | number | null>;

/** Una línea de pedido (pedido × artículo) con su cobertura. */
export interface LineaPlan {
  pedido: number;
  cliente: string | null;
  itemCode: string;
  articulo: string | null;
  modelo: string | null;
  color: string | null;
  talla: string | null;
  ean: string | null;
  almacen: string | null;
  pendiente: number | null;
  importePendiente: number | null;
  picking: number | null;
  asignadas: number | null;
  transito: number | null;
  faltas: number | null;
  original: number | null;
  entregada: number | null;
  fechaEntrega: string | null;
  fechaFin: string | null;
  disponibilidad: string | null;
  clasificacion: string | null;
  ordenCompra: number | null;
  proveedor: string | null;
  llegadaOC: string | null;
  entrada: number | null;
  llegadaEntrada: string | null;
  traslado: number | null;
  lanzamiento: string | null;
  retraso: string | null;
}

/** La columna que da nombre a cada nivel en las filas de `agrupado` (la primera del servidor). */
export const COLUMNA_NIVEL: Record<NivelPlan, string> = {
  cliente: 'CardName',
  pedido: 'Nº Pedido Ventas',
  representante: 'Representante',
  pais: 'País',
  temporada: 'Temporada',
  almacen: 'Almacén',
  semana: 'Semana Entrega',
  fechaFin: 'Fecha Fin pedido venta',
  fechaEntrega: 'Fecha Entrega pedido venta',
  disponibilidad: 'Fecha disponibilidad (línea del articulo)',
  clasificacion: 'Clasificación Entrega',
  modelo: 'Ref. Modelo',
  modeloColor: 'Ref. Modelo',
  articulo: 'ItemCode',
  proveedor: 'Proveedor',
  ordenCompra: 'Orden de compra',
};

/** Niveles cuya clave son varias columnas (como `CLAVES_MULTIPLES` en el servidor). */
export const COLUMNAS_CLAVE: Partial<Record<NivelPlan, string[]>> = {
  modeloColor: ['Ref. Modelo', 'Color'],
};

/** El valor con que se baja desde una fila (una lista en los niveles de varias columnas). */
export function valorDeFila(nivel: NivelPlan, fila: Record<string, unknown>): ValorPlan | null | ValorPlan[] {
  const columnas = COLUMNAS_CLAVE[nivel];
  if (columnas) return columnas.map((c) => (fila[c] ?? '') as ValorPlan);
  return (fila[COLUMNA_NIVEL[nivel]] ?? null) as ValorPlan | null;
}

/** Lo que acompaña al nombre en cada nivel (se pinta debajo). */
export const DETALLE_NIVEL: Partial<Record<NivelPlan, string[]>> = {
  cliente: ['Código Cliente'],
  pedido: ['CardName', 'Fecha Entrega pedido venta', 'Fecha Fin pedido venta', 'TipoPedido'],
  articulo: ['Descripción Artículo'],
  ordenCompra: ['Proveedor', 'Fecha llegada orden de compra (línea del articulo)'],
};

export interface ConsultaPlan {
  medida: MedidaPlan;
  filtros: Partial<Record<ClaveFiltroPlan, ValorPlan[]>>;
  muestrario: '' | 'sin' | 'solo';
  entregaDesde: string;
  entregaHasta: string;
  buscar: string;
  /** Los niveles ya abiertos. Modelo / color lleva [modelo, color]. */
  padres?: Array<{ nivel: NivelPlan; valor: ValorPlan | null | ValorPlan[] }>;
}

/** Lo que viaja a la API. Exportado para los tests. */
export function parametrosPlan(c: ConsultaPlan) {
  const filtros: Partial<Record<ClaveFiltroPlan, ValorPlan[]>> = {};
  for (const [clave, valores] of Object.entries(c.filtros) as Array<[ClaveFiltroPlan, ValorPlan[] | undefined]>) {
    if (valores?.length) filtros[clave] = valores;
  }
  const buscar = c.buscar.trim();
  return {
    medida: c.medida,
    ...(Object.keys(filtros).length ? { filtros } : {}),
    ...(c.muestrario ? { muestrario: c.muestrario } : {}),
    ...(c.entregaDesde ? { entregaDesde: c.entregaDesde } : {}),
    ...(c.entregaHasta ? { entregaHasta: c.entregaHasta } : {}),
    ...(buscar ? { buscar } : {}),
    ...(c.padres?.length ? { padres: c.padres } : {}),
  };
}

export class ClientePlan {
  private metadatosEnVuelo: Promise<MetadatosPlan> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  metadatos(): Promise<MetadatosPlan> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = pedirApi<MetadatosPlan>(this.conexion, '/api/informes/serviceplan/metadatos', undefined, 'plan de servicio')
        .catch((error: unknown) => {
          this.metadatosEnVuelo = null;
          throw error;
        });
    }
    return this.metadatosEnVuelo;
  }

  async resumen(c: ConsultaPlan): Promise<CifrasPlan | null> {
    return ((await this.informe('resumen', parametrosPlan(c)))[0] as unknown as CifrasPlan | undefined) ?? null;
  }

  async agrupado(c: ConsultaPlan, nivel: NivelPlan, limite = 500): Promise<FilaPlan[]> {
    return (await this.informe('agrupado', { ...parametrosPlan(c), nivel, limite })) as FilaPlan[];
  }

  async lineas(c: ConsultaPlan, limite = 2000): Promise<LineaPlan[]> {
    return (await this.informe('lineas', { ...parametrosPlan(c), limite })) as unknown as LineaPlan[];
  }

  private async informe(nombre: string, cuerpo: object): Promise<Array<Record<string, unknown>>> {
    const respuesta = await pedirApi<{ valor?: Array<Record<string, unknown>> }>(
      this.conexion,
      `/api/informes/serviceplan/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      'plan de servicio',
    );
    return respuesta.valor ?? [];
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClientePlan>();

export function usePlan(): ClientePlan {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClientePlan(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
