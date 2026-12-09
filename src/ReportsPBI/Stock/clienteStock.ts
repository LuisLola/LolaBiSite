/*
 * Cliente de los informes de Stock (modelo Stock, ver api/informes_stock.py):
 * la foto del stock de toda la red, almacén por almacén y SKU por SKU, con los
 * atributos del producto y el maestro de tiendas. No hay fecha: es lo que hay
 * ahora mismo.
 */
import { useMemo } from 'react';
import { pedirApi, useConexionApi, type ConexionSgiRetail } from '../SgiRetail/sgiretailDashboard';

/** Dónde está un almacén. El servidor decide el grupo; aquí solo se lee. */
export type GrupoStock =
  | 'tiendas' | 'corners' | 'outlets' | 'online' | 'marketplaces' | 'transitoTienda'
  | 'rmt' | 'dc' | 'transito' | 'devoluciones' | 'taras' | 'depositos' | 'norci' | 'otros';

export type AlmacenStock = {
  codigo: string;
  nombre: string;
  grupo: GrupoStock;
  tipo: string | null;
  territorio: string | null;
  areaManager: string | null;
  apertura: string | null;
  cierre: string | null;
  /** Si es el tránsito de una tienda: el código de la tienda. */
  tiendaDe: string | null;
  conStock: boolean;
  /** Solo los almacenes centrales (4-C…): sitio, canal y si es físico, tránsito o devoluciones. */
  central: CentralStock | null;
};

export type SitioStock = 'RMT' | 'DC' | 'Cardedeu';
export type CentralStock = { sitio: SitioStock; canal: number; nombreCanal: string; clase: 'fisico' | 'transito' | 'devoluciones' };

export type PerfilStock = 'retail' | 'b2b' | 'logistica';
export type PerfilMetadatos = { clave: PerfilStock; nombre: string; canales: number[]; almacenes: string[] };

export type ClaveFiltroStock = 'temporada' | 'marca' | 'categoria' | 'familiaAgregada' | 'familia';
export type ClaveUbicacionStock = 'grupo' | 'almacen' | 'territorio' | 'areaManager';
export type DimensionStock = 'almacen' | 'temporada' | 'marca' | 'categoria' | 'familiaAgregada' | 'familia' | 'talla' | 'color';

export type MetadatosStock = {
  modelo: string;
  grupos: { clave: GrupoStock; nombre: string; venta: boolean }[];
  almacenes: AlmacenStock[];
  /** Los almacenes desde los que se repone tienda. */
  reposicion: string[];
  /** Los almacenes centrales que ve de entrada cada departamento. */
  perfiles: PerfilMetadatos[];
  /** La temporada con más unidades en tiendas y corners. */
  temporadaActual: string;
  opcionesFiltros: Partial<Record<ClaveFiltroStock | 'territorio' | 'areaManager', string[]>>;
  dimensiones: Record<DimensionStock, string>;
  avisos: string[];
};

export type FiltrosStock = Partial<Record<ClaveFiltroStock | ClaveUbicacionStock, string[]>>;

export type ConsultaStock = {
  filtros: FiltrosStock;
  /** Con bolsas, perchas, etiquetas… (categoría «Generico»). Por defecto, no. */
  genericos?: boolean;
};

export type Medidas = {
  unidades: number;
  valor: number;
  modelos: number;
  skus: number;
  comprometido: number;
  solicitado: number;
};

export type ResumenStock = Medidas & { almacenes: number };

/** Una fila de `agrupado`: las columnas de la dimensión con su nombre en el modelo. */
export type FilaStock = Medidas & Record<string, string | number | null>;

export const COLUMNA_DIMENSION: Record<DimensionStock, string> = {
  almacen: 'WhsCode',
  temporada: 'temporada',
  marca: 'GrupodeArt',
  categoria: 'Categoria',
  familiaAgregada: 'Descripcion_familia_agregada',
  familia: 'Nombre_familia',
  talla: 'Descripcion_talla',
  color: 'Descripcion_color',
};

type AtributosModelo = {
  Referencia_modelo: string;
  Codigo_de_color: string;
  descripcion: string | null;
  descripcionColor: string | null;
  familia: string | null;
  subfamilia: string | null;
  temporada: string | null;
  marca: string | null;
  imagen: string | null;
  pvp: number | null;
};

export type ModeloStock = AtributosModelo & { unidades: number; valor: number; skus: number; almacenes: number };

export type ReposicionTallas = AtributosModelo & { faltan: number; disponible: number; tallasFaltan: string; tallasTiene: string };
export type ReposicionAusente = AtributosModelo & { tallas: number; disponible: number; tallasAlmacen: string };

/** Una talla de un modelo-color en un almacén, con los atributos del modelo. */
export type FilaTalla = AtributosModelo & { orden: number; talla: string; ordenTalla: string; almacen: string; fisico: number; comprometido: number };
export type OrdenTallas = 'disponible' | 'comprometido' | 'fisico';

/**
 * Un modelo-color en los almacenes pedidos: físico, comprometido y libre
 * (almacén a almacén: max(0, físico − comprometido)) en los «…L», en camino en
 * los «…T» (y lo que de eso no está comprometido) y lo libre en los almacenes `otros` (candidato a traspaso).
 */
export type FilaCobertura = Omit<AtributosModelo, 'Referencia_modelo' | 'Codigo_de_color' | 'pvp'> & {
  r: string;
  k: string;
  fisico: number;
  comprometido: number;
  libre: number;
  enCamino: number;
  /** Lo de los tránsitos aún sin comprometer con pedidos. */
  caminoLibre: number;
  libreOtros: number;
};

function cuerpo(c: ConsultaStock, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const filtros = Object.fromEntries(Object.entries(c.filtros).filter(([, v]) => v && v.length));
  return { filtros, ...(c.genericos ? { genericos: true } : {}), ...extra };
}

export class ClienteStock {
  private metadatosEnVuelo: Promise<MetadatosStock> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  metadatos(): Promise<MetadatosStock> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = pedirApi<MetadatosStock>(this.conexion, '/api/informes/stock/metadatos', undefined, 'Stock')
        .catch((error: unknown) => {
          this.metadatosEnVuelo = null;
          throw error;
        });
    }
    return this.metadatosEnVuelo;
  }

  async resumen(c: ConsultaStock): Promise<ResumenStock | null> {
    const filas = await this.informe<ResumenStock>('resumen', cuerpo(c));
    return filas[0] ?? null;
  }

  /** Una fila por valor de una o dos dimensiones (las que tienen stock). */
  agrupado(c: ConsultaStock, por: DimensionStock[], limite?: number): Promise<FilaStock[]> {
    return this.informe<FilaStock>('agrupado', cuerpo(c, { por, ...(limite ? { limite } : {}) }));
  }

  /** Los modelos-color con más unidades (o valor), con foto y atributos. */
  modelos(c: ConsultaStock, orden: 'unidades' | 'valor' = 'unidades', limite = 24): Promise<ModeloStock[]> {
    return this.informe<ModeloStock>('modelos', cuerpo(c, { orden, limite }));
  }

  /** Tallas que le faltan a una tienda de modelos que ya tiene y que el almacén puede mandar. */
  reposicionTallas(almacen: string, c: ConsultaStock, limite = 40): Promise<ReposicionTallas[]> {
    return this.informe<ReposicionTallas>('reposicion', cuerpo(c, { almacen, tipo: 'tallas', limite }));
  }

  /** Modelos con disponible en el almacén que la tienda no tiene. */
  reposicionAusentes(almacen: string, c: ConsultaStock, limite = 40): Promise<ReposicionAusente[]> {
    return this.informe<ReposicionAusente>('reposicion', cuerpo(c, { almacen, tipo: 'ausentes', limite }));
  }

  /** Los modelos con más disponible (o comprometido, o físico) en los almacenes filtrados, talla a talla. */
  tallas(c: ConsultaStock, orden: OrdenTallas = 'disponible', limite = 24): Promise<FilaTalla[]> {
    return this.informe<FilaTalla>('tallas', cuerpo(c, { orden, limite }));
  }

  /** El stock de unos modelos-color concretos (máximo 200 pares) en unos almacenes. */
  cobertura(pares: Array<[string, string]>, almacenes: string[], otros: string[] = []): Promise<FilaCobertura[]> {
    if (!pares.length) return Promise.resolve([]);
    return this.informe<FilaCobertura>('cobertura', { pares, almacenes, ...(otros.length ? { otros } : {}) });
  }

  private async informe<T>(nombre: string, c: object): Promise<T[]> {
    const respuesta = await pedirApi<{ valor?: T[] }>(
      this.conexion,
      `/api/informes/stock/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) },
      'Stock',
    );
    return respuesta.valor ?? [];
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteStock>();

export function useStock(): ClienteStock {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteStock(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
