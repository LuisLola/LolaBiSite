/*
 * Formato de las celdas de las vistas B2B. Las medidas llegan con ruido de
 * coma flotante (p. ej. -5e-9 en «Pendiente facturar»): por debajo de medio
 * céntimo, o de media décima de punto porcentual, es cero.
 */
import type { FormatoB2B } from '../clienteB2B';

// 'always': en es-ES 1500 sale sin punto y en una columna de importes desentona.
const MILES = { maximumFractionDigits: 0, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;
const EUROS = new Intl.NumberFormat('es-ES', MILES);
const ENTERO = new Intl.NumberFormat('es-ES', MILES);
const PORCENTAJE = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export type Tono = 'positivo' | 'negativo' | 'neutro' | null;

export interface Celda {
  texto: string;
  tono: Tono;
}

const VACIA: Celda = { texto: '—', tono: 'neutro' };

function limpiar(valor: number, esPorcentaje: boolean): number {
  return Math.abs(valor) < (esPorcentaje ? 0.0005 : 0.005) ? 0 : valor;
}

function signo(valor: number): string {
  return valor > 0 ? '+' : valor < 0 ? '−' : '';
}

function tono(valor: number, inverso: boolean): Tono {
  if (valor === 0) return 'neutro';
  return (valor > 0) !== inverso ? 'positivo' : 'negativo';
}

/** Valor de la API → texto y color de la celda. */
export function formatear(valor: unknown, formato: FormatoB2B): Celda {
  if (formato === 'texto') {
    if (valor === null || valor === undefined || valor === '') return VACIA;
    return { texto: String(valor), tono: null };
  }
  const numero = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number.parseFloat(valor) : Number.NaN;
  if (!Number.isFinite(numero)) return VACIA;
  const esPorcentaje = formato === 'porcentaje' || formato === 'evolPorcentaje' || formato === 'evolPorcentajeInverso';
  const v = limpiar(numero, esPorcentaje);
  switch (formato) {
    case 'euros':
      return { texto: `${EUROS.format(v === 0 ? 0 : v)} €`, tono: null };
    case 'evolEuros':
      return { texto: `${signo(v)}${EUROS.format(Math.abs(v))} €`, tono: tono(v, false) };
    case 'porcentaje':
      return { texto: `${v < 0 ? '−' : ''}${PORCENTAJE.format(Math.abs(v) * 100)} %`, tono: null };
    case 'evolPorcentaje':
    case 'evolPorcentajeInverso':
      return { texto: `${signo(v)}${PORCENTAJE.format(Math.abs(v) * 100)} %`, tono: tono(v, formato === 'evolPorcentajeInverso') };
    case 'entero':
      return { texto: ENTERO.format(v === 0 ? 0 : v), tono: null };
    default:
      return VACIA;
  }
}

/** Para ordenar: los vacíos siempre al final. */
export function valorOrdenable(valor: unknown): number | null {
  const numero = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number.parseFloat(valor) : Number.NaN;
  return Number.isFinite(numero) ? numero : null;
}
