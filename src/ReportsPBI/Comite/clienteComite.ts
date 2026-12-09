/*
 * Las piezas del comité que no tenían cliente: tráfico y meses (SgiRetail),
 * venta orgánica (B2B), periodos medios y saldos de deuda (Finanzas). Ver
 * api/informes_comite.py y api/informes_finanzas.py. Lo demás se pide con los
 * clientes de siempre (useSgiRetail, useB2B, useFinanzas).
 */
import { useEffect, useMemo, useState } from 'react';
import { pedirApi, useConexionApi, type CampoModelo, type ConexionSgiRetail } from '../SgiRetail/sgiretailDashboard';
import type { Muestrario } from '../B2B/clienteB2B';
import type { FilaMes, FilaPeriodoMedio, FilaSaldo, Num, PeriodoComite } from './comite';

export type FilaTrafico = {
  Tickets: Num; TicketsAA: Num;
  TicketMedio: Num; TicketMedioAA: Num;
  UPT: Num; UPTAA: Num;
  Exterior: Num; ExteriorAA: Num;
  Entradas: Num; EntradasAA: Num;
  Atraccion: Num; AtraccionAA: Num;
  Conversion: Num; ConversionAA: Num;
};

export type FilaOrganica = Record<string, unknown> & { ventas: Num; organica: Num; anteriorTotal: Num; anteriorIniciales: Num };

const ref = (c: CampoModelo) => ({ tabla: c.tabla, columna: c.columna });

export class ClienteComite {
  constructor(private readonly conexion: ConexionSgiRetail) {}

  private async informe<T>(modelo: string, nombre: string, cuerpo: object, api: string): Promise<T[]> {
    const r = await pedirApi<{ valor?: T[] }>(
      this.conexion,
      `/api/informes/${modelo}/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      api,
    );
    return r.valor ?? [];
  }

  /**
   * Venta neta y objetivo del periodo (año, mes o semana hasta `fecha`) por los
   * campos de `agrupar`, con el año anterior del comité (mismas fechas del
   * calendario en año y mes; semana comparable en semana).
   */
  ventas(fecha: string, periodo: PeriodoComite, agrupar: CampoModelo[]): Promise<Record<string, unknown>[]> {
    return this.informe('sgiretail', 'ventasComite', { desde: fecha, hasta: fecha, periodo, agrupar: agrupar.map(ref) }, 'SgiRetail');
  }

  /** KPI de tienda del periodo (año, mes o semana hasta `fecha`) y del año anterior. */
  async trafico(fecha: string, periodo: PeriodoComite): Promise<FilaTrafico | null> {
    return (await this.informe<FilaTrafico>('sgiretail', 'trafico', { desde: fecha, hasta: fecha, periodo }, 'SgiRetail'))[0] ?? null;
  }

  /** Venta, unidades, tickets y tráfico por mes natural. */
  meses(desde: string, hasta: string): Promise<FilaMes[]> {
    return this.informe<FilaMes>('sgiretail', 'meses', { desde, hasta }, 'SgiRetail');
  }

  /** Venta orgánica (sin reposición) de la temporada a la fecha y de su comparable completa. */
  organica(temporada: string, hasta: string, agrupar: CampoModelo | null, muestrario: Muestrario = 'sin'): Promise<FilaOrganica[]> {
    return this.informe<FilaOrganica>(
      'b2b',
      'organica',
      { temporada, hasta, agrupar: agrupar ? [ref(agrupar)] : [], ...(muestrario ? { muestrario } : {}) },
      'B2B',
    );
  }

  /** Saldos y flujos de los 12 meses cerrados antes del mes de `fecha`. */
  periodosMedios(fecha: string): Promise<FilaPeriodoMedio[]> {
    return this.informe<FilaPeriodoMedio>('finanzas', 'periodosMedios', { fecha }, 'finanzas');
  }

  /** Deuda a largo y corto plazo y caja, cuenta a cuenta, a `fecha` y a `comparar`. */
  saldos(fecha: string, comparar: string): Promise<FilaSaldo[]> {
    return this.informe<FilaSaldo>('finanzas', 'saldos', { fecha, comparar }, 'finanzas');
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteComite>();

export function useComite(): ClienteComite {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteComite(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}

export type Carga<T> = { datos: T | null; error: string | null; cargando: boolean };

/** Carga una promesa cuando cambian `deps`; descarta respuestas de peticiones anteriores. */
export function useCarga<T>(cargar: (() => Promise<T>) | null, deps: readonly unknown[]): Carga<T> {
  const [estado, setEstado] = useState<Carga<T>>({ datos: null, error: null, cargando: Boolean(cargar) });
  useEffect(() => {
    if (!cargar) {
      setEstado({ datos: null, error: null, cargando: false });
      return;
    }
    let vivo = true;
    setEstado((e) => ({ ...e, cargando: true, error: null }));
    cargar()
      .then((datos) => vivo && setEstado({ datos, error: null, cargando: false }))
      .catch((e: unknown) => vivo && setEstado({ datos: null, error: e instanceof Error ? e.message : 'No se pudo cargar', cargando: false }));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return estado;
}
