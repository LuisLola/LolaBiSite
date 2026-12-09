/*
 * La cartera B2B (pedidos de multimarca sin servir, modelo Plan de Servicio)
 * cruzada con el stock central (modelo Stock) y con lo pedido a proveedor
 * que aún no tiene entrada (modelo Compras). Funciones puras: ver
 * carteraB2B.test.ts.
 *
 * Cada modelo-color de la cartera tiene lo pendiente repartido en picking,
 * asignado en almacén, tránsito (con su fecha de disponibilidad) y faltas.
 * Las faltas se intentan cubrir, en este orden:
 *   1. con lo libre (físico − comprometido) en los almacenes del departamento;
 *   2. con lo que viene en los tránsitos y aún no está comprometido;
 *   3. con lo libre en los demás almacenes centrales (traspaso);
 *   4. con lo pedido a proveedor sin entrada (llega en la fecha prevista);
 *   5. lo que quede, sin cubrir.
 * Lo libre se mira por modelo-color y almacén, no talla a talla: es una
 * cota optimista.
 */
import type { FilaPlan } from '../B2B/PlanServicio/clientePlan';
import type { FilaAbierta } from '../Compras/clienteCompras';
import type { FilaCobertura } from './clienteStock';

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** «001 - BLANCO» → «001» (el plan de servicio da el color con su descripción). */
export function codigoColor(color: unknown): string {
  return (String(color ?? '').split(' - ')[0] ?? '').trim();
}

/** Lunes (AAAA-MM-DD) de la semana de una fecha ISO. */
export function lunesDe(fecha: string): string {
  const d = new Date(`${fecha.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export type ModeloCartera = {
  r: string;
  k: string;
  color: string;
  pendiente: number;
  picking: number;
  asignado: number;
  transito: number;
  faltas: number;
  pedidos: number;
  clientes: number;
};

/** Filas de `agrupado` nivel modeloColor → modelos (sin los que no tienen nada pendiente). */
export function modelosCartera(filas: FilaPlan[]): ModeloCartera[] {
  return filas
    .map((f) => ({
      r: String(f['Ref. Modelo'] ?? ''),
      k: codigoColor(f.Color),
      color: String(f.Color ?? '').split(' - ').slice(1).join(' - ').trim(),
      pendiente: n(f.pendiente),
      picking: n(f.picking),
      asignado: n(f.asignado),
      transito: n(f.transito),
      faltas: n(f.faltas),
      pedidos: n(f.pedidos),
      clientes: n(f.clientes),
    }))
    .filter((m) => m.r && m.pendiente > 0);
}

export type Veredicto = 'cubierto' | 'libre' | 'camino' | 'traspaso' | 'compra' | 'sinCubrir';
export type Reparto = { libre: number; camino: number; traspaso: number; compra: number; sinCubrir: number };

export type CoberturaModelo = ModeloCartera & {
  stock: FilaCobertura | null;
  /** Lo pedido a proveedor sin entrada para este modelo-color. */
  compra: { unidades: number; desde: string | null; hasta: string | null; deModelo: boolean } | null;
  /** Cómo se cubren las faltas. */
  reparto: Reparto;
  veredicto: Veredicto;
};

const clave = (r: string, k: string) => `${r}|${k}`;

/**
 * Cruza la cartera con el stock y las compras abiertas. Si compras solo
 * conoce el modelo con color «000» (líneas sin color), ese pedido se reparte
 * entre los colores del modelo por orden de faltas, sin contarlo dos veces.
 */
export function cruzarCobertura(modelos: ModeloCartera[], stock: FilaCobertura[], abiertas: FilaAbierta[]): CoberturaModelo[] {
  const porPar = new Map(stock.map((s) => [clave(s.r, s.k), s]));
  const compras = new Map<string, { unidades: number; desde: string | null; hasta: string | null }>();
  for (const a of abiertas) {
    if (!a.Referencia_modelo) continue;
    const c = clave(a.Referencia_modelo, a.Codigo_de_color ?? '000');
    const previa = compras.get(c);
    compras.set(c, {
      unidades: (previa?.unidades ?? 0) + n(a.sinEntrada),
      desde: [previa?.desde, a.previstaDesde].filter(Boolean).sort()[0] ?? null,
      hasta: [previa?.hasta, a.previstaHasta].filter(Boolean).sort().at(-1) ?? null,
    });
  }
  // Bolsa por modelo (color «000»), que se va gastando.
  const bolsaModelo = new Map<string, number>();
  for (const [c, v] of compras) if (c.endsWith('|000')) bolsaModelo.set(c.slice(0, -4), v.unidades);

  const ordenados = [...modelos].sort((a, b) => b.faltas - a.faltas || b.pendiente - a.pendiente);
  return ordenados.map((m) => {
    const s = porPar.get(clave(m.r, m.k)) ?? null;
    const exacta = m.k !== '000' ? compras.get(clave(m.r, m.k)) : undefined;
    const delModelo = compras.get(clave(m.r, '000'));
    let resto = m.faltas;
    const reparto: Reparto = { libre: 0, camino: 0, traspaso: 0, compra: 0, sinCubrir: 0 };
    reparto.libre = Math.min(resto, n(s?.libre));
    resto -= reparto.libre;
    reparto.camino = Math.min(resto, n(s?.caminoLibre));
    resto -= reparto.camino;
    reparto.traspaso = Math.min(resto, n(s?.libreOtros));
    resto -= reparto.traspaso;
    let compra: CoberturaModelo['compra'] = null;
    if (exacta) {
      compra = { ...exacta, deModelo: false };
      reparto.compra = Math.min(resto, exacta.unidades);
    } else if (delModelo) {
      const queda = bolsaModelo.get(m.r) ?? 0;
      compra = { unidades: queda, desde: delModelo.desde, hasta: delModelo.hasta, deModelo: true };
      reparto.compra = Math.min(resto, queda);
      bolsaModelo.set(m.r, queda - reparto.compra);
    }
    resto -= reparto.compra;
    reparto.sinCubrir = resto;
    const veredicto: Veredicto = m.faltas <= 0 ? 'cubierto'
      : reparto.sinCubrir > 0 ? 'sinCubrir'
        : reparto.compra > 0 ? 'compra'
          : reparto.traspaso > 0 ? 'traspaso'
            : reparto.camino > 0 ? 'camino'
              : 'libre';
    return { ...m, stock: s, compra, reparto, veredicto };
  });
}

export function sumarReparto(modelos: CoberturaModelo[]): Reparto & { faltas: number } {
  const t = { libre: 0, camino: 0, traspaso: 0, compra: 0, sinCubrir: 0, faltas: 0 };
  for (const m of modelos) {
    t.libre += m.reparto.libre;
    t.camino += m.reparto.camino;
    t.traspaso += m.reparto.traspaso;
    t.compra += m.reparto.compra;
    t.sinCubrir += m.reparto.sinCubrir;
    t.faltas += m.faltas;
  }
  return t;
}

export type SemanaCartera = { semana: string; transito: number; compras: number };
export type CalendarioCartera = {
  /** Fechas ya pasadas: tránsito que debía estar disponible y compras que debían haber llegado. */
  atrasado: { transito: number; compras: number };
  semanas: SemanaCartera[];
  /** Lo que cae después de la última semana mostrada. */
  despues: { transito: number; compras: number };
  sinFecha: { transito: number; compras: number };
};

/**
 * Semana a semana: el tránsito ya asignado a pedidos (por su fecha de
 * disponibilidad) y lo pedido a proveedor sin entrada (por su recepción prevista).
 */
export function calendarioCartera(
  disponibilidad: FilaPlan[],
  comprasSemana: FilaAbierta[],
  hoy: string,
  semanasMax = 16,
): CalendarioCartera {
  const esta = lunesDe(hoy);
  const res: CalendarioCartera = { atrasado: { transito: 0, compras: 0 }, semanas: [], despues: { transito: 0, compras: 0 }, sinFecha: { transito: 0, compras: 0 } };
  const porSemana = new Map<string, SemanaCartera>();
  const sumar = (fecha: string | null | undefined, campo: 'transito' | 'compras', v: number) => {
    if (!v) return;
    if (!fecha) {
      res.sinFecha[campo] += v;
      return;
    }
    const lunes = lunesDe(fecha);
    if (lunes < esta) {
      res.atrasado[campo] += v;
      return;
    }
    let s = porSemana.get(lunes);
    if (!s) {
      s = { semana: lunes, transito: 0, compras: 0 };
      porSemana.set(lunes, s);
    }
    s[campo] += v;
  };
  for (const f of disponibilidad) {
    const fecha = f['Fecha disponibilidad (línea del articulo)'];
    sumar(typeof fecha === 'string' ? fecha : null, 'transito', n(f.transito));
  }
  for (const a of comprasSemana) sumar(a.semana ?? null, 'compras', n(a.sinEntrada));
  const todas = [...porSemana.values()].sort((a, b) => a.semana.localeCompare(b.semana));
  res.semanas = todas.slice(0, semanasMax);
  for (const s of todas.slice(semanasMax)) {
    res.despues.transito += s.transito;
    res.despues.compras += s.compras;
  }
  return res;
}
