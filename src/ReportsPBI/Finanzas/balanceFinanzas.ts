/*
 * El balance a partir de los saldos de la API (debe − haber): los dos lados,
 * cada uno con su signo natural, sus grupos (NIVEL_2) y sus líneas (NIVEL_3).
 *
 *   Balance de situación: Activo | Patrimonio neto y pasivo.
 *   Balance operativo:    Capital empleado (activos fijos y circulante) |
 *                         Financiación (deuda neta, otros pasivos y fondos propios).
 */
import type { EstadoBalance, FilaBalance, FilaBalanceMes } from './clienteFinanzas';

export type Importe = { actual: number; anterior: number | null };
export type LineaBalance = Importe & { nombre: string; orden: number };
export type GrupoBalance = Importe & { nombre: string; orden: number; lineas: LineaBalance[] };
export type LadoBalance = Importe & { clave: 'A' | 'B'; titulo: string; grupos: GrupoBalance[] };
export type Balance = { lados: [LadoBalance, LadoBalance]; descuadre: number };

const TITULOS: Record<EstadoBalance, [string, string]> = {
  balance: ['Activo', 'Patrimonio neto y pasivo'],
  operativo: ['Capital empleado', 'Financiación'],
};

/** A: saldo deudor en positivo (activo); B: acreedor en positivo (lo que lo financia). */
export function ladoDe(estado: EstadoBalance, nivel1: string, nivel2: string): 'A' | 'B' {
  if (estado === 'balance') return /^ACTIVO/iu.test(nivel1.trim()) ? 'A' : 'B';
  return /^(ACTIVOS|CIRCULANTE)$/iu.test(nivel2.trim()) ? 'A' : 'B';
}

/** «A) PATRIMONIO NETO» antes que «B) PASIVO NO CORRIENTE»; sin letra, por el orden del plan. */
function ordenGrupo(g: GrupoBalance): [number, number] {
  const letra = /^([A-Z])\)/u.exec(g.nombre)?.[1];
  return [letra ? letra.charCodeAt(0) : 999, g.orden];
}

const CERO = 0.5;

export function montarBalance(
  estado: EstadoBalance,
  filas: readonly FilaBalance[],
  ordenes: ReadonlyMap<string, number> = new Map(),
): Balance {
  const conComparacion = filas.some((f) => f.anterior !== undefined);
  const lados = new Map<'A' | 'B', Map<string, GrupoBalance>>([['A', new Map()], ['B', new Map()]]);
  for (const f of filas) {
    const lado = ladoDe(estado, String(f.NIVEL_1 ?? ''), String(f.NIVEL_2 ?? ''));
    const signo = lado === 'A' ? 1 : -1;
    const actual = (f.actual ?? 0) * signo;
    const anterior = conComparacion ? (f.anterior ?? 0) * signo : null;
    const nombreGrupo = String(f.NIVEL_2 ?? '');
    const nombre = String(f.NIVEL_3 ?? '');
    const orden = ordenes.get(nombre) ?? f.orden ?? Number.MAX_SAFE_INTEGER;
    const grupos = lados.get(lado)!;
    let g = grupos.get(nombreGrupo);
    if (!g) {
      g = { nombre: nombreGrupo, orden, actual: 0, anterior: conComparacion ? 0 : null, lineas: [] };
      grupos.set(nombreGrupo, g);
    }
    g.orden = Math.min(g.orden, orden);
    g.actual += actual;
    if (anterior !== null) g.anterior = (g.anterior ?? 0) + anterior;
    if (Math.abs(actual) >= CERO || Math.abs(anterior ?? 0) >= CERO) g.lineas.push({ nombre, orden, actual, anterior });
  }
  const montar = (clave: 'A' | 'B', titulo: string): LadoBalance => {
    const grupos = [...lados.get(clave)!.values()]
      .filter((g) => g.lineas.length)
      .map((g) => ({ ...g, lineas: [...g.lineas].sort((a, b) => a.orden - b.orden) }))
      .sort((a, b) => {
        const [la, oa] = ordenGrupo(a);
        const [lb, ob] = ordenGrupo(b);
        return estado === 'balance' ? la - lb || oa - ob : oa - ob;
      });
    return {
      clave,
      titulo,
      grupos,
      actual: grupos.reduce((t, g) => t + g.actual, 0),
      anterior: conComparacion ? grupos.reduce((t, g) => t + (g.anterior ?? 0), 0) : null,
    };
  };
  const [ta, tb] = TITULOS[estado];
  const a = montar('A', ta);
  const b = montar('B', tb);
  return { lados: [a, b], descuadre: a.actual - b.actual };
}

/** Un grupo o una línea por un trozo de su nombre (sin mayúsculas ni tildes). */
export function buscar<T extends { nombre: string }>(lista: readonly T[], trozo: string): T | undefined {
  const n = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  return lista.find((x) => n(x.nombre).includes(n(trozo)));
}

export type ModoComparar = 'cierre' | 'anio' | 'mes';

export const COMPARACIONES: { id: ModoComparar; etiqueta: string }[] = [
  { id: 'cierre', etiqueta: 'Cierre anterior' },
  { id: 'anio', etiqueta: 'Hace un año' },
  { id: 'mes', etiqueta: 'Mes anterior' },
];

/** La fecha contra la que se compara: 31/12 del año anterior, un año antes o el cierre del mes anterior. */
export function fechaComparar(modo: ModoComparar, fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number) as [number, number, number];
  if (modo === 'cierre') return `${a - 1}-12-31`;
  if (modo === 'mes') return new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10);
  const ultimo = new Date(Date.UTC(a - 1, m, 0)).getUTCDate();
  return `${a - 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

export type SerieGrupo = { nombre: string; lado: 'A' | 'B'; orden: number; puntos: { anio: number; mes: number; saldo: number }[] };

/** Las series de cierre de mes de cada grupo, con el signo de su lado. */
export function seriesGrupos(estado: EstadoBalance, filas: readonly FilaBalanceMes[]): SerieGrupo[] {
  const series = new Map<string, SerieGrupo>();
  for (const f of filas) {
    const lado = ladoDe(estado, f.NIVEL_1 ?? '', f.NIVEL_2 ?? '');
    let s = series.get(f.NIVEL_2);
    if (!s) {
      s = { nombre: f.NIVEL_2, lado, orden: f.orden ?? 0, puntos: [] };
      series.set(f.NIVEL_2, s);
    }
    s.orden = Math.min(s.orden, f.orden ?? s.orden);
    s.puntos.push({ anio: f['Año'], mes: f.Mes, saldo: (f.saldo ?? 0) * (lado === 'A' ? 1 : -1) });
  }
  return [...series.values()]
    .map((s) => ({ ...s, puntos: s.puntos.sort((a, b) => a.anio * 100 + a.mes - (b.anio * 100 + b.mes)) }))
    .sort((a, b) => (a.lado === b.lado ? a.orden - b.orden : a.lado === 'A' ? -1 : 1));
}
