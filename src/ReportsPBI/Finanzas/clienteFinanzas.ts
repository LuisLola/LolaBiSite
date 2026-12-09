/*
 * Cliente de los informes de Finanzas (modelo Finanzas, ver
 * api/informes_finanzas.py): la cuenta de resultados legal y la de gestión a
 * partir de los apuntes contables.
 */
import { useMemo } from 'react';
import { pedirApi, useConexionApi, type ConexionSgiRetail } from '../SgiRetail/sgiretailDashboard';

export type EstadoFinanzas = 'pyg' | 'gestion';
export type EstadoBalance = 'balance' | 'operativo';
/** Saldo (debe − haber) a la fecha y a la de comparación, por NIVEL_1 › NIVEL_2 › nivel pedido. */
export type FilaBalance = Record<string, unknown> & { NIVEL_1: string; NIVEL_2: string; orden: number | null; actual: number | null; anterior?: number | null };
export type FilaBalanceMes = { 'Año': number; Mes: number; NIVEL_1: string; NIVEL_2: string; orden: number | null; saldo: number | null };

export type ClaveFiltroFinanzas = 'canal' | 'centro' | 'sucursal';
export type PorFinanzas = '' | 'canal' | 'centro' | 'sucursal' | 'mes';

export type LineaEstructura = { nivel1: string | null; nivel2?: string | null; nombre: string; orden: number; ordenN3: number | null; cuentas: number | null };

export type Subtotal = {
  clave: string;
  nombre: string;
  orden: number;
  /** Suma las líneas con el orden dentro de estos intervalos abiertos. */
  entre: [number, number][];
  /** Más estos otros subtotales (ya calculados: van antes en la lista). */
  mas: string[];
};

export type EstadoMetadatos = { nombre: string; gestion: boolean; lineas: LineaEstructura[]; subtotales: Subtotal[] };

export type OpcionFinanzas = { valor: string; nombre: string; apuntes: number };

export type MetadatosFinanzas = {
  modelo: string;
  fechaMinima: string;
  fechaMaxima: string;
  apuntes: number | null;
  estados: Record<EstadoFinanzas, EstadoMetadatos>;
  balances: Record<EstadoBalance, { nombre: string; lineas: LineaEstructura[] }>;
  filtros: Partial<Record<ClaveFiltroFinanzas, { etiqueta: string }>>;
  opcionesFiltros: Partial<Record<ClaveFiltroFinanzas, OpcionFinanzas[]>>;
  gestionFuera: Partial<Record<ClaveFiltroFinanzas, string[]>>;
  tiposFuera: string[];
};

/** Lo que llevan todas las consultas. */
export type ConsultaFinanzas = {
  estado: EstadoFinanzas;
  desde: string;
  hasta: string;
  filtros: Partial<Record<ClaveFiltroFinanzas, string[]>>;
  /** Sin canal/centro en blanco, interco ni CTL099 (por defecto, solo en gestión). */
  gestion?: boolean;
};

/** Una fila de la cuenta: el nivel (NIVEL_3, NIVEL_4, Nivel5_Limpio), el desglose y los importes. */
export type FilaCuenta = Record<string, unknown> & { orden: number | null; actual: number | null; anterior: number | null };

export const COLUMNA_NIVEL: Record<3 | 4 | 5, string> = { 3: 'NIVEL_3', 4: 'NIVEL_4', 5: 'Nivel5_Limpio' };
export const COLUMNA_POR: Record<Exclude<PorFinanzas, '' | 'mes'>, string> = {
  canal: 'DistributionRuleCode1',
  centro: 'DistributionRuleCode2',
  sucursal: 'BranchCode',
};

export function cuerpoCuenta(c: ConsultaFinanzas, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const filtros = Object.fromEntries(Object.entries(c.filtros).filter(([, v]) => v && v.length));
  return {
    estado: c.estado,
    desde: c.desde,
    hasta: c.hasta,
    filtros,
    ...(c.gestion === undefined ? {} : { gestion: c.gestion }),
    ...extra,
  };
}

export class ClienteFinanzas {
  private metadatosEnVuelo: Promise<MetadatosFinanzas> | null = null;

  constructor(private readonly conexion: ConexionSgiRetail) {}

  metadatos(): Promise<MetadatosFinanzas> {
    if (!this.metadatosEnVuelo) {
      this.metadatosEnVuelo = pedirApi<MetadatosFinanzas>(this.conexion, '/api/informes/finanzas/metadatos', undefined, 'finanzas')
        .catch((error: unknown) => {
          this.metadatosEnVuelo = null;
          throw error;
        });
    }
    return this.metadatosEnVuelo;
  }

  /** Las secciones (nivel 3), opcionalmente desglosadas por canal, centro, sucursal o mes. */
  secciones(c: ConsultaFinanzas, por: PorFinanzas = ''): Promise<FilaCuenta[]> {
    return this.informe(cuerpoCuenta(c, por ? { por } : {}));
  }

  /** Lo que hay dentro de una sección (nivel 4) o de un subgrupo (nivel 5). */
  detalle(c: ConsultaFinanzas, n3: string, n4?: string): Promise<FilaCuenta[]> {
    return this.informe(cuerpoCuenta(c, n4 === undefined ? { nivel: 4, padres: { n3 } } : { nivel: 5, padres: { n3, n4 } }));
  }

  /** Saldos a `fecha` (y a `comparar`); con n3 / n4, el detalle de esa línea. */
  balance(estado: EstadoBalance, fecha: string, comparar: string | null, n3?: string, n4?: string): Promise<FilaBalance[]> {
    const nivel = n3 === undefined ? {} : n4 === undefined ? { nivel: 4, padres: { n3 } } : { nivel: 5, padres: { n3, n4 } };
    return this.informe({ estado, fecha, ...(comparar ? { comparar } : {}), ...nivel }, 'balance') as Promise<FilaBalance[]>;
  }

  /** Saldo de cada grupo (NIVEL_2) al cierre de cada mes. */
  balanceMeses(estado: EstadoBalance, desde: string, fecha: string): Promise<FilaBalanceMes[]> {
    return this.informe({ estado, desde, fecha }, 'balanceMeses') as unknown as Promise<FilaBalanceMes[]>;
  }

  private async informe(cuerpo: object, nombre = 'cuenta'): Promise<FilaCuenta[]> {
    const respuesta = await pedirApi<{ valor?: FilaCuenta[] }>(
      this.conexion,
      `/api/informes/finanzas/${nombre}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
      'finanzas',
    );
    return respuesta.valor ?? [];
  }
}

const clientes = new WeakMap<ConexionSgiRetail, ClienteFinanzas>();

export function useFinanzas(): ClienteFinanzas {
  const conexion = useConexionApi();
  return useMemo(() => {
    let cliente = clientes.get(conexion);
    if (!cliente) {
      cliente = new ClienteFinanzas(conexion);
      clientes.set(conexion, cliente);
    }
    return cliente;
  }, [conexion]);
}
