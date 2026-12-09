/*
 * Lo que la vista 360 pide a la API y no cubren ya los clientes de cada modelo
 * (sgiretailDashboard, clienteB2B, clientePlan, clienteStock, clienteCompras):
 * el buscador, la ficha de un modelo, el stock de una referencia y las
 * compras de una referencia. AQUÍ NO SE ESCRIBE DAX: parámetros a informes
 * con nombre (`api/informes*.py`).
 */
import { useMemo } from 'react';
import { pedirApi, useConexionApi, type ConexionSgiRetail } from '../SgiRetail/sgiretailDashboard';
import type { FilaAbierta, ResumenCompras } from '../Compras/clienteCompras';
import { normalizarSugerencias, type Ambito, type FilaStockModelo, type Sugerencia } from './vista360';

/** Un modelo-color en el maestro de artículos (informe `ficha` de SgiRetail). */
export interface FichaModeloColor {
  'Modelo-Color': string;
  Referencia_modelo: string;
  descripcion: string | null;
  color: string | null;
  codigoColor: string | null;
  familia: string | null;
  subfamilia: string | null;
  categoria: string | null;
  marca: string | null;
  temporada: string | null;
  proveedor: string | null;
  composicion: string | null;
  /** Texto con punto decimal («129.000000»): ver `numeroDeTexto`. */
  pvp: string | null;
  imagen: string | null;
  tallas: number | null;
}

const NOMBRE_API: Record<string, string> = { sgiretail: 'SgiRetail', b2b: 'B2B', stock: 'Stock', compras: 'Compras' };

export class Cliente360 {
  constructor(private readonly conexion: ConexionSgiRetail) {}

  private async informe<T>(modelo: string, nombre: string, cuerpo: object, senal?: AbortSignal): Promise<T[]> {
    const respuesta = await pedirApi<{ valor?: T[] }>(
      this.conexion,
      `/api/informes/${modelo}/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: senal },
      NOMBRE_API[modelo] ?? modelo,
    );
    return respuesta.valor ?? [];
  }

  /** Candidatos del buscador de la cabecera, ya validados para el ámbito. */
  async buscar(ambito: Ambito, texto: string, senal?: AbortSignal): Promise<Sugerencia[]> {
    const filas = await this.informe<unknown>(ambito === 'retail' ? 'sgiretail' : 'b2b', 'buscar', { texto, limite: 6 }, senal);
    return normalizarSugerencias(filas, ambito);
  }

  /** Los modelos-color de una referencia con sus atributos y foto. */
  fichaModelo(referencia: string): Promise<FichaModeloColor[]> {
    return this.informe<FichaModeloColor>('sgiretail', 'ficha', { referencia });
  }

  /** La ficha de una lista de modelos-color (para los más vendidos de una tienda). */
  fichaModelosColor(modelosColor: string[]): Promise<FichaModeloColor[]> {
    const lista = [...new Set(modelosColor.filter(Boolean))].slice(0, 60);
    return lista.length ? this.informe<FichaModeloColor>('sgiretail', 'ficha', { modelosColor: lista }) : Promise.resolve([]);
  }

  /** El stock de una referencia en toda la red, por almacén y color. */
  stockModelo(referencia: string): Promise<FilaStockModelo[]> {
    return this.informe<FilaStockModelo>('stock', 'modelo', { referencia });
  }

  /** Las compras a proveedor de una referencia: el total de la cadena (pedido → entrada → traslado). */
  async comprasModelo(referencia: string): Promise<ResumenCompras | null> {
    return (await this.informe<ResumenCompras>('compras', 'resumen', { filtros: {}, referencias: [referencia] }))[0] ?? null;
  }

  /** Lo pedido al proveedor sin ninguna entrada, por modelo-color, con la recepción prevista. */
  comprasAbiertasModelo(referencia: string): Promise<FilaAbierta[]> {
    return this.informe<FilaAbierta>('compras', 'abiertas', { filtros: {}, referencias: [referencia], por: 'modeloColor' });
  }
}

const clientes = new WeakMap<ConexionSgiRetail, Cliente360>();

export function useCliente360(): Cliente360 {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new Cliente360(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
