/*
 * Cálculos del comité de dirección (ruta /comite), sin React: pesos,
 * evoluciones, el cuadro de canales retail, las series mensuales de los KPI,
 * los periodos medios (PMC / PMP) y los saldos de deuda. Las filas llegan de la
 * API (api/informes_comite.py y los informes que ya existían); aquí solo se
 * suman y se dividen.
 */

// ------------------------------------------------------------ números

export type Num = number | null;

export function numero(v: unknown): Num {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function sumar(a: Num, b: Num): Num {
  if (a === null) return b;
  if (b === null) return a;
  return a + b;
}

/** (actual − base) / |base|; sin base, null. */
export function evolucion(actual: Num, base: Num): Num {
  if (actual === null || base === null || Math.abs(base) < 1e-6) return null; // residuos de redondeo en saldos a cero
  return (actual - base) / Math.abs(base);
}

/** Parte sobre total (peso, % realizado…). */
export function cuota(parte: Num, total: Num): Num {
  if (parte === null || total === null || total === 0) return null;
  return parte / total;
}

/** Diferencia de dos ratios en puntos porcentuales (0,25 − 0,20 → 5). */
export function puntos(actual: Num, base: Num): Num {
  if (actual === null || base === null) return null;
  return (actual - base) * 100;
}

// ------------------------------------------------------------ fechas

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** El día anterior a `hoy` (el último con ventas cerradas): la fecha de corte por defecto. */
export function fechaCortePorDefecto(hoy: Date = new Date()): string {
  return iso(new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1)));
}

/** «7 diciembre 2026». */
export function fechaLarga(fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${d} ${MESES_LARGOS[m - 1] ?? ''} ${a}`;
}

/** La misma fecha un año antes (29/02 → 28/02). */
export function haceUnAnio(fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(a - 1, m, 0)).getUTCDate();
  return `${a - 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Inicio de la semana (lunes) y del mes de una fecha, como `FechaInicioPeriodoSeleccionado` del modelo. */
export function inicioPeriodo(fecha: string, periodo: PeriodoComite): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number) as [number, number, number];
  if (periodo === 'Año') return `${a}-01-01`;
  if (periodo === 'Mes') return `${a}-${String(m).padStart(2, '0')}-01`;
  const dia = new Date(Date.UTC(a, m - 1, d));
  const desdeLunes = (dia.getUTCDay() + 6) % 7;
  return iso(new Date(Date.UTC(a, m - 1, d - desdeLunes)));
}

export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ------------------------------------------------------------ retail

export type PeriodoComite = 'Año' | 'Mes' | 'Semana';
export const PERIODOS_COMITE: { id: PeriodoComite; titulo: string }[] = [
  { id: 'Año', titulo: 'Acumulado año' },
  { id: 'Mes', titulo: 'Acumulado mes' },
  { id: 'Semana', titulo: 'Acumulado semana' },
];

/** Una fila del cuadro de ventas: tipo de tienda (o tienda online) con sus tres importes. */
export type FilaVentas = {
  clave: string;
  nombre: string;
  venta: Num;
  objetivo: Num;
  anterior: Num;
  hijos: FilaVentas[];
};

export type CuadroVentas = { total: FilaVentas; filas: FilaVentas[] };

/**
 * Cómo agrupa el comité los tipos de tienda del modelo: CORNER es el corner de
 * El Corte Inglés y MARKETPLACE va dentro de ONLINE (desplegable a sus tiendas).
 * Lo que no esté aquí sale con su nombre, detrás.
 */
export const GRUPOS_CANAL: { clave: string; nombre: string; tipos: string[]; desplegable: boolean }[] = [
  { clave: 'TIENDA', nombre: 'Tienda', tipos: ['TIENDA'], desplegable: false },
  { clave: 'CORNER', nombre: 'Corner ECI', tipos: ['CORNER'], desplegable: false },
  { clave: 'OUTLET', nombre: 'Outlet', tipos: ['OUTLET'], desplegable: false },
  { clave: 'ONLINE', nombre: 'Online', tipos: ['ONLINE', 'MARKETPLACE'], desplegable: true },
];

function vacia(clave: string, nombre: string): FilaVentas {
  return { clave, nombre, venta: null, objetivo: null, anterior: null, hijos: [] };
}

function acumular(destino: FilaVentas, venta: Num, objetivo: Num, anterior: Num): void {
  destino.venta = sumar(destino.venta, venta);
  destino.objetivo = sumar(destino.objetivo, objetivo);
  destino.anterior = sumar(destino.anterior, anterior);
}

/**
 * Del `resumen` por TipoTienda › NombreTienda al cuadro del comité: los grupos
 * de `GRUPOS_CANAL` en su orden, el resto detrás y el total. Las tiendas solo
 * se conservan en los grupos desplegables, ordenadas por venta.
 */
export function cuadroCanales(filas: readonly Record<string, unknown>[]): CuadroVentas {
  const total = vacia('TOTAL', 'Total retail y online');
  const grupos = new Map<string, FilaVentas>(GRUPOS_CANAL.map((g) => [g.clave, vacia(g.clave, g.nombre)]));
  const grupoDe = new Map(GRUPOS_CANAL.flatMap((g) => g.tipos.map((t) => [t, g] as const)));
  for (const f of filas) {
    const tipo = String(f.TipoTienda ?? '').trim();
    if (!tipo) continue;
    const venta = numero(f.VentaNeta);
    const objetivo = numero(f.Objetivo);
    const anterior = numero(f.VentaAA);
    const def = grupoDe.get(tipo);
    const clave = def?.clave ?? tipo;
    let grupo = grupos.get(clave);
    if (!grupo) {
      grupo = vacia(clave, tipo.charAt(0) + tipo.slice(1).toLowerCase());
      grupos.set(clave, grupo);
    }
    acumular(grupo, venta, objetivo, anterior);
    acumular(total, venta, objetivo, anterior);
    if (def?.desplegable) {
      const nombre = String(f.NombreTienda ?? '').trim() || 'Sin tienda';
      let hijo = grupo.hijos.find((h) => h.nombre === nombre);
      if (!hijo) {
        hijo = vacia(`${clave}|${nombre}`, nombre);
        grupo.hijos.push(hijo);
      }
      acumular(hijo, venta, objetivo, anterior);
    }
  }
  const lista = [...grupos.values()].filter((g) => g.venta !== null || g.anterior !== null || g.objetivo !== null);
  for (const g of lista) g.hijos.sort((a, b) => (b.venta ?? 0) - (a.venta ?? 0));
  return { total, filas: lista };
}

/** Venta por una columna (marca, categoría) a partir de filas con varias columnas: se suma. */
export function ventasPor(filas: readonly Record<string, unknown>[], columna: string): FilaVentas[] {
  const grupos = new Map<string, FilaVentas>();
  for (const f of filas) {
    const nombre = String(f[columna] ?? '').trim() || 'Sin valor';
    let g = grupos.get(nombre);
    if (!g) {
      g = vacia(nombre, nombre);
      grupos.set(nombre, g);
    }
    acumular(g, numero(f.VentaNeta), numero(f.Objetivo), numero(f.VentaAA));
  }
  return [...grupos.values()].filter((g) => Math.abs(g.venta ?? 0) >= 1 || Math.abs(g.anterior ?? 0) >= 1).sort((a, b) => (b.venta ?? 0) - (a.venta ?? 0));
}

// ------------------------------------------------------------ KPI mensuales

export type FilaMes = { Año: number; Mes: number; Ventas: Num; Cantidad: Num; Tickets: Num; Entradas: Num; Exterior: Num };
export type ClaveKpi = 'ticketMedio' | 'upt' | 'exterior' | 'entradas' | 'atraccion' | 'conversion';

/** El valor de un KPI en un mes con las sumas de ese mes. */
export function kpiDeMes(f: Pick<FilaMes, 'Ventas' | 'Cantidad' | 'Tickets' | 'Entradas' | 'Exterior'>, kpi: ClaveKpi): Num {
  switch (kpi) {
    case 'ticketMedio':
      return cuota(numero(f.Ventas), numero(f.Tickets));
    case 'upt':
      return cuota(numero(f.Cantidad), numero(f.Tickets));
    case 'exterior':
      return numero(f.Exterior);
    case 'entradas':
      return numero(f.Entradas);
    case 'atraccion':
      return cuota(numero(f.Entradas), numero(f.Exterior));
    case 'conversion':
      return cuota(numero(f.Tickets), numero(f.Entradas));
  }
}

export type Serie = { actual: Num[]; anterior: Num[] };

/** Doce meses del año de la fecha de corte y del anterior (hasta el mes de corte el actual). */
export function serieAnual<T extends { Año: number; Mes: number }>(filas: readonly T[], anio: number, valor: (f: T) => Num): Serie {
  const actual: Num[] = Array(12).fill(null);
  const anterior: Num[] = Array(12).fill(null);
  for (const f of filas) {
    const i = Number(f.Mes) - 1;
    if (i < 0 || i > 11) continue;
    if (Number(f.Año) === anio) actual[i] = valor(f);
    else if (Number(f.Año) === anio - 1) anterior[i] = valor(f);
  }
  return { actual, anterior };
}

// ------------------------------------------------------------ periodos medios

export type FilaPeriodoMedio = {
  Año: number;
  Mes: number;
  saldoClientes: Num;
  facturadoClientes: Num;
  saldoProveedores: Num;
  comprasProducto: Num;
  saldoAcreedores: Num;
  comprasServicios: Num;
};

/** IVA general: las compras de los grupos 60 y 62 llegan sin él. */
export const IVA = 0.21;

export type PeriodoMedio = {
  /** Media de los saldos de fin de mes. */
  saldoMedio: Num;
  /** Suma del flujo de los meses (facturado o compras), con IVA. */
  flujo: Num;
  dias: Num;
  meses: number;
};

/** PM = saldo medio / (flujo de los meses × (1 + iva)) × 365 · (12 / meses). */
export function periodoMedio(saldos: readonly Num[], flujos: readonly Num[], iva = 0): PeriodoMedio {
  const validos = saldos.filter((s): s is number => s !== null);
  const meses = flujos.length;
  const saldoMedio = validos.length ? validos.reduce((t, s) => t + s, 0) / validos.length : null;
  const suma = flujos.reduce<Num>((t, f) => sumar(t, f), null);
  const flujo = suma === null ? null : suma * (1 + iva);
  const anual = flujo !== null && meses ? (flujo * 12) / meses : null;
  const dias = saldoMedio !== null && anual ? (saldoMedio / anual) * 365 : null;
  return { saldoMedio, flujo, dias, meses };
}

export type PeriodosMedios = { cobro: PeriodoMedio; pagoProducto: PeriodoMedio; pagoServicios: PeriodoMedio };

export function periodosMedios(filas: readonly FilaPeriodoMedio[], iva = IVA): PeriodosMedios {
  const col = (k: keyof FilaPeriodoMedio) => filas.map((f) => numero(f[k]));
  return {
    cobro: periodoMedio(col('saldoClientes'), col('facturadoClientes')),
    pagoProducto: periodoMedio(col('saldoProveedores'), col('comprasProducto'), iva),
    pagoServicios: periodoMedio(col('saldoAcreedores'), col('comprasServicios'), iva),
  };
}

// ------------------------------------------------------------ deuda y caja

export type FilaSaldo = { AccountCode: string; grupo: string | null; nombre?: string | null; actual: Num; anterior?: Num };
export type GrupoSaldo = 'deudaLP' | 'deudaCP' | 'caja';
export type Saldo = { actual: Num; anterior: Num; cuentas: { cuenta: string; nombre: string; actual: Num; anterior: Num }[] };

/**
 * Suma por grupo. La deuda (saldo acreedor, negativo en debe − haber) sale en
 * positivo; la caja, con su signo.
 */
export function saldosPorGrupo(filas: readonly FilaSaldo[]): Record<GrupoSaldo, Saldo> {
  const salida: Record<GrupoSaldo, Saldo> = {
    deudaLP: { actual: null, anterior: null, cuentas: [] },
    deudaCP: { actual: null, anterior: null, cuentas: [] },
    caja: { actual: null, anterior: null, cuentas: [] },
  };
  for (const f of filas) {
    const g = f.grupo as GrupoSaldo;
    if (!(g in salida)) continue;
    const signo = g === 'caja' ? 1 : -1;
    const actual = numero(f.actual) === null ? null : numero(f.actual)! * signo;
    const anterior = numero(f.anterior) === null ? null : numero(f.anterior)! * signo;
    salida[g].actual = sumar(salida[g].actual, actual);
    salida[g].anterior = sumar(salida[g].anterior, anterior);
    if (Math.abs(actual ?? 0) >= 0.5 || Math.abs(anterior ?? 0) >= 0.5) {
      salida[g].cuentas.push({ cuenta: f.AccountCode, nombre: f.nombre ?? '', actual, anterior });
    }
  }
  return salida;
}

// ------------------------------------------------------------ formatos

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always', signDisplay: 'negative' } as unknown as Intl.NumberFormatOptions);
const UN_DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: 'always', signDisplay: 'negative' } as unknown as Intl.NumberFormatOptions);
const DOS_DECIMALES = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always', signDisplay: 'negative' } as unknown as Intl.NumberFormatOptions);

export const formato = {
  euros: (v: Num) => (v === null ? '—' : `${ENTERO.format(v)} €`),
  entero: (v: Num) => (v === null ? '—' : ENTERO.format(v)),
  decimal: (v: Num, dos = false) => (v === null ? '—' : (dos ? DOS_DECIMALES : UN_DECIMAL).format(v)),
  /** 0,183 → «18,3 %». */
  pct: (v: Num, decimales = 1) => (v === null ? '—' : `${(decimales ? UN_DECIMAL : ENTERO).format(v * 100)} %`),
  /** 17,1 M€ · 812 k€. */
  corto: (v: Num) => {
    if (v === null) return '—';
    if (Math.abs(v) >= 1e6) return `${DOS_DECIMALES.format(v / 1e6)} M€`;
    if (Math.abs(v) >= 1e4) return `${ENTERO.format(v / 1e3)} k€`;
    return `${ENTERO.format(v)} €`;
  },
};

/** Signo explícito: «+18,3 %», «−2,0 %», «+1,4 p.p.». */
export function conSigno(v: Num, unidad: '%' | 'p.p.' | 'días' = '%'): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const valor = unidad === '%' ? v * 100 : v;
  const redondeado = Math.round(valor * 10) / 10;
  const signo = redondeado > 0 ? '+' : redondeado < 0 ? '−' : '';
  return `${signo}${UN_DECIMAL.format(Math.abs(redondeado))} ${unidad}`;
}
