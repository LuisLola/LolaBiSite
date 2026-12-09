/*
 * Cálculos puros de «Facturado y abierto» (por calendario). Sin React: los usa
 * la página y la tarjeta del portal, y se prueban en documentos.test.ts.
 */
import type { MesFacturacion, ResumenFacturacion } from '../clienteB2B';

export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** AAAA-MM-DD de una fecha local. */
export function isoLocal(d: Date): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

/**
 * La fecha de corte: la elegida o hoy; nunca después de la fecha máxima del
 * modelo (los datos no llegan más allá).
 */
export function hastaFacturacion(elegida: string, fechaMaxima: string | null | undefined, hoy: Date = new Date()): string {
  const base = elegida || isoLocal(hoy);
  return fechaMaxima && base > fechaMaxima ? fechaMaxima : base;
}

type PartesFecha = { ano: number; mes: number; dia: number };

export function partes(iso: string): PartesFecha {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { ano: a ?? 0, mes: m ?? 1, dia: d ?? 1 };
}

/** EDATE(−12): el 29 de febrero pasa al 28. */
export function unAnoAntes(iso: string): string {
  const { ano, mes, dia } = partes(iso);
  const ultimo = new Date(Date.UTC(ano - 1, mes, 0)).getUTCDate();
  return `${ano - 1}-${String(mes).padStart(2, '0')}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
}

/** «Diciembre 2026 · a 8 dic». */
export function textoPeriodo(hasta: string): string {
  const { ano, mes, dia } = partes(hasta);
  const nombre = MESES_LARGOS[mes - 1] ?? '';
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${ano} · a ${dia} ${MESES_CORTOS[mes - 1] ?? ''}`;
}

/** «1–8 dic 2025»: el tramo del mes comparable. */
export function tramoMes(hasta: string): string {
  const { ano, mes, dia } = partes(hasta);
  return `${dia === 1 ? '1' : `1–${dia}`} ${MESES_CORTOS[mes - 1] ?? ''} ${ano}`;
}

/** dd/mm/aaaa de un «2026-09-25T00:00:00». */
export function fechaCorta(valor: string | null | undefined): string {
  if (!valor) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

/** Días entre una fecha ISO y `hoy` (positivo si ya pasó). */
export function diasDesde(valor: string | null | undefined, hoy: Date = new Date()): number | null {
  if (!valor) return null;
  const { ano, mes, dia } = partes(valor);
  const a = Date.UTC(ano, mes - 1, dia);
  const b = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((b - a) / 86_400_000);
}

export function evolucion(actual: number | null | undefined, anterior: number | null | undefined): number | null {
  if (actual === null || actual === undefined || !anterior) return null;
  return (actual - anterior) / Math.abs(anterior);
}

const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Lo que aún puede facturarse este mes: servido sin facturar + por servir con entrega este mes. */
export function porFacturarMes(r: ResumenFacturacion | null | undefined): number | null {
  if (!r) return null;
  return n(r.servidoSinFacturar) + n(r.pendienteMes);
}

/** Neto del mes + lo que aún puede facturarse este mes (sin lo atrasado). */
export function cierrePosible(r: ResumenFacturacion | null | undefined): number | null {
  if (!r) return null;
  return n(r.netoMes) + (porFacturarMes(r) ?? 0);
}

export interface MesAnual {
  /** 1..12 */
  mes: number;
  actual: number | null;
  anterior: number | null;
  /** Mes en curso: el mismo tramo (día 1 → día de `hasta`) un año antes; si no, null. */
  anteriorTramo: number | null;
  /** El mes de `hasta`: va a medias. */
  parcial: boolean;
  /** Meses posteriores al de `hasta`. */
  futuro: boolean;
  /** Mes en curso: lo que puede facturarse aún; meses futuros: lo pendiente de servir con entrega ese mes. */
  porFacturar: number | null;
}

/**
 * Los 12 meses del año de `hasta` frente al anterior (neto = facturado − abonado).
 * El mes en curso lleva su «por facturar» (del resumen); los futuros, lo
 * pendiente de servir con entrega en ese mes.
 */
export function serieAnual(filas: MesFacturacion[], hasta: string, resumen: ResumenFacturacion | null | undefined): MesAnual[] {
  const { ano, mes: mesHasta } = partes(hasta);
  const neto = new Map<number, number>();
  const pendiente = new Map<number, number>();
  for (const f of filas) {
    const clave = Number(f.mes);
    if (f.facturado !== null || f.abonado !== null) neto.set(clave, (neto.get(clave) ?? 0) + n(f.facturado) - n(f.abonado));
    if (f.pendiente !== null) pendiente.set(clave, (pendiente.get(clave) ?? 0) + n(f.pendiente));
  }
  return Array.from({ length: 12 }, (_, i) => {
    const mes = i + 1;
    const futuro = mes > mesHasta;
    const parcial = mes === mesHasta;
    return {
      mes,
      actual: futuro ? null : neto.get(ano * 100 + mes) ?? null,
      anterior: neto.get((ano - 1) * 100 + mes) ?? null,
      anteriorTramo: parcial ? resumen?.netoMesAnt ?? null : null,
      parcial,
      futuro,
      porFacturar: parcial ? porFacturarMes(resumen) : futuro ? pendiente.get(ano * 100 + mes) ?? null : null,
    };
  });
}

/** Suma de una serie (null si no hay ningún valor). */
export function suma(valores: Array<number | null>): number | null {
  const con = valores.filter((v): v is number => v !== null);
  return con.length ? con.reduce((a, b) => a + b, 0) : null;
}

/** Pendiente de servir con entrega posterior al año de `hasta`. */
export function pendienteTrasAno(filas: MesFacturacion[], hasta: string): number {
  const limite = (partes(hasta).ano + 1) * 100;
  return filas.reduce((a, f) => a + (Number(f.mes) > limite && f.pendiente !== null ? f.pendiente : 0), 0);
}

/** «5,1 M€», «850 k€», «900 €»: para el eje y las etiquetas cortas. */
export function eurosCortos(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const fmt = (x: number, dec: number) => x.toLocaleString('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
  if (abs >= 1e6) return `${fmt(v / 1e6, abs >= 1e7 ? 0 : 1)} M€`;
  if (abs >= 1e3) return `${fmt(v / 1e3, 0)} k€`;
  return `${fmt(v, 0)} €`;
}

/** Divisiones redondas del eje (0 … máximo) con 3–5 marcas. */
export function marcasEje(maximo: number): number[] {
  if (!(maximo > 0)) return [0];
  const bruto = maximo / 4;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * potencia).find((p) => p >= bruto) ?? bruto;
  const marcas: number[] = [];
  for (let v = 0; v < maximo + paso * 0.999; v += paso) marcas.push(Math.round(v * 100) / 100);
  return marcas;
}
