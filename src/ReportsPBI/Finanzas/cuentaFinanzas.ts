/*
 * La cuenta de resultados a partir de las filas de la API: las secciones con
 * importe, los subtotales (que el modelo no tiene: son filas sin apuntes y las
 * suma aquí con las reglas que da `metadatos.estados[x].subtotales`), los
 * periodos rápidos y los formatos.
 */
import type { EstadoMetadatos, FilaCuenta } from './clienteFinanzas';

export type LineaCuenta = {
  nombre: string;
  orden: number;
  actual: number | null;
  anterior: number | null;
  /** `seccion`: una línea del plan con importe; `subtotal`: A), Margen bruto… */
  tipo: 'seccion' | 'subtotal';
  clave?: string;
};

export type Cuenta = {
  lineas: LineaCuenta[];
  /** La primera línea del plan (cifra de negocios / ventas): la base de los %. */
  base: LineaCuenta | null;
  subtotales: Record<string, LineaCuenta>;
};

function suma(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return a + b;
}

function numero(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Monta la cuenta (secciones + subtotales, por orden) con las filas de nivel 3. */
export function montarCuenta(estado: EstadoMetadatos, filas: readonly FilaCuenta[], columna = 'NIVEL_3'): Cuenta {
  const ordenDe = new Map(estado.lineas.map((l) => [l.nombre, l.orden]));
  const nombresSubtotal = new Set(estado.subtotales.map((s) => s.nombre));
  const porNombre = new Map<string, LineaCuenta>();
  for (const f of filas) {
    const nombre = String(f[columna] ?? '');
    if (!nombre || nombresSubtotal.has(nombre)) continue;
    const previa = porNombre.get(nombre);
    const orden = ordenDe.get(nombre) ?? numero(f.orden) ?? Number.MAX_SAFE_INTEGER;
    porNombre.set(nombre, {
      nombre,
      orden,
      actual: suma(previa?.actual ?? null, numero(f.actual)),
      anterior: suma(previa?.anterior ?? null, numero(f.anterior)),
      tipo: 'seccion',
    });
  }
  const secciones = [...porNombre.values()];
  const subtotales: Record<string, LineaCuenta> = {};
  for (const s of estado.subtotales) {
    let actual: number | null = null;
    let anterior: number | null = null;
    for (const l of secciones) {
      if (s.entre.some(([a, b]) => l.orden > a && l.orden < b)) {
        actual = suma(actual, l.actual);
        anterior = suma(anterior, l.anterior);
      }
    }
    for (const otra of s.mas) {
      actual = suma(actual, subtotales[otra]?.actual ?? null);
      anterior = suma(anterior, subtotales[otra]?.anterior ?? null);
    }
    subtotales[s.clave] = { nombre: s.nombre, orden: s.orden, actual: actual ?? 0, anterior: anterior ?? 0, tipo: 'subtotal', clave: s.clave };
  }
  const lineas = [...secciones, ...Object.values(subtotales)].sort((a, b) => a.orden - b.orden || (a.tipo === 'subtotal' ? 1 : -1));
  const primera = [...estado.lineas].sort((a, b) => a.orden - b.orden).find((l) => !nombresSubtotal.has(l.nombre));
  return { lineas, base: (primera && porNombre.get(primera.nombre)) ?? null, subtotales };
}

/** Agrupa las filas por una columna de desglose y monta una cuenta por grupo. */
export function cuentasPor(estado: EstadoMetadatos, filas: readonly FilaCuenta[], clave: (f: FilaCuenta) => string): Map<string, Cuenta> {
  const grupos = new Map<string, FilaCuenta[]>();
  for (const f of filas) {
    const k = clave(f);
    const lista = grupos.get(k);
    if (lista) lista.push(f);
    else grupos.set(k, [f]);
  }
  return new Map([...grupos].map(([k, fs]) => [k, montarCuenta(estado, fs)]));
}

/** Los cuatro números de una tarjeta, del periodo y del año anterior. */
export type Margenes = { cn: number | null; mb: number | null; mo: number | null; mn: number | null };

/** Márgenes de una cuenta legal; sin cifra de negocios apreciable, sin márgenes. */
export function margenesDe(c: Cuenta, k: 'actual' | 'anterior'): Margenes {
  const cn = c.base?.[k] ?? null;
  const ap = c.lineas.find((l) => /^0?4\./u.test(l.nombre))?.[k] ?? 0;
  const vale = cn !== null && cn > 1000;
  const sobre = (v: number | null | undefined) => (vale && v !== null && v !== undefined ? v / cn! : null);
  return { cn, mb: vale ? (cn! + ap) / cn! : null, mo: sobre(c.subtotales.A?.[k]), mn: sobre(c.subtotales.C?.[k]) };
}


// -------------------------------------------------------------- periodos

export type Periodo = 'anio' | 'mes' | 'doce' | 'anterior' | 'libre';

export const PERIODOS: { id: Periodo; etiqueta: string }[] = [
  { id: 'anio', etiqueta: 'Año en curso' },
  { id: 'mes', etiqueta: 'Último mes' },
  { id: 'doce', etiqueta: 'Últimos 12 meses' },
  { id: 'anterior', etiqueta: 'Año anterior' },
];

function iso(a: number, m: number, d: number): string {
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Las fechas de un periodo rápido, contadas desde el último día con apuntes. */
export function rangoPeriodo(periodo: Exclude<Periodo, 'libre'>, fechaMaxima: string): { desde: string; hasta: string } {
  const [a, m, d] = fechaMaxima.slice(0, 10).split('-').map(Number) as [number, number, number];
  switch (periodo) {
    case 'anio':
      return { desde: iso(a, 1, 1), hasta: fechaMaxima };
    case 'mes':
      return { desde: iso(a, m, 1), hasta: fechaMaxima };
    case 'doce': {
      // El mismo día un año antes, más uno: doce meses justos.
      const inicio = new Date(Date.UTC(a - 1, m - 1, d + 1));
      return { desde: inicio.toISOString().slice(0, 10), hasta: fechaMaxima };
    }
    case 'anterior':
      return { desde: iso(a - 1, 1, 1), hasta: iso(a - 1, 12, 31) };
  }
}

// -------------------------------------------------------------- formatos

const FORMATO_EUROS = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const FORMATO_PCT = new Intl.NumberFormat('es-ES', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FORMATO_COMPACTO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function euros(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : FORMATO_EUROS.format(v);
}

/** 39,2 M€ · 812,4 k€ · 950 €. */
export function eurosCortos(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${FORMATO_COMPACTO.format(v / 1e6)} M€`;
  if (abs >= 1e4) return `${FORMATO_COMPACTO.format(v / 1e3)} k€`;
  return FORMATO_EUROS.format(v);
}

export function pct(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : FORMATO_PCT.format(v);
}

/** Variación relativa sobre el valor absoluto del anterior (para gastos, negativos). */
export function variacion(actual: number | null, anterior: number | null): number | null {
  if (actual === null || anterior === null || anterior === 0) return null;
  return (actual - anterior) / Math.abs(anterior);
}

export function sobre(valor: number | null, base: number | null): number | null {
  if (valor === null || base === null || base === 0) return null;
  return valor / base;
}

export function fecha(v: string | null | undefined): string {
  if (!v) return '—';
  const [a, m, d] = v.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error && error.message ? error.message : defecto;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function nombreMes(anio: number, mes: number, conAnio = false): string {
  const m = MESES[mes - 1] ?? String(mes);
  return conAnio ? `${m} ${String(anio).slice(2)}` : m;
}
