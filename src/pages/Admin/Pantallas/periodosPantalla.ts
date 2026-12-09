/*
 * Fechas de cada periodo de las pantallas, a partir del último día con datos
 * del modelo (no de hoy: si el modelo va un día por detrás, la «semana en
 * curso» es la de sus datos). Puro y con tests.
 */
import { fechaISO, parsearFechaISO } from '../../../ReportsPBI/SgiRetail/fechasRetail';
import type { Periodo } from './configPantallas';

export interface RangoPeriodo {
  /** '' en temporada: desde el principio de la temporada (lo pone quien consulta). */
  desde: string;
  hasta: string;
  /** El periodo con el que se comparan los puestos (flechas ↑↓). */
  anteriorDesde: string;
  anteriorHasta: string;
  /** «SEMANA 49», «NOVIEMBRE», «TEMPORADA F26», «ÚLTIMOS 7 DÍAS». */
  titulo: string;
  /** «1 – 7 dic 2026». */
  rango: string;
  /** «semanal», «mensual», «de temporada»: para «TOP 10 SEMANAL». */
  adjetivo: string;
  /** Frente a qué se comparan las flechas, en una línea. */
  comparacion: string;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function sumarDias(iso: string, dias: number): string {
  const fecha = parsearFechaISO(iso);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fechaISO(fecha);
}

function lunes(iso: string): string {
  const fecha = parsearFechaISO(iso);
  return sumarDias(iso, -((fecha.getUTCDay() + 6) % 7));
}

function finDeMes(ano: number, mes: number): string {
  return fechaISO(new Date(Date.UTC(ano, mes + 1, 0)));
}

/** Semana ISO 8601 (la que usa el calendario de tiendas). */
export function semanaISO(iso: string): number {
  const fecha = parsearFechaISO(iso);
  const jueves = new Date(fecha);
  jueves.setUTCDate(fecha.getUTCDate() + 3 - ((fecha.getUTCDay() + 6) % 7));
  const primero = new Date(Date.UTC(jueves.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((jueves.getTime() - primero.getTime()) / 86400000 - 3 + ((primero.getUTCDay() + 6) % 7)) / 7);
}

/** «1 – 7 dic 2026», «28 nov – 4 dic 2026», «30 dic 2025 – 5 ene 2026». */
export function textoRango(desde: string, hasta: string): string {
  const a = parsearFechaISO(desde);
  const b = parsearFechaISO(hasta);
  const fin = `${b.getUTCDate()} ${MESES_CORTOS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
  if (desde === hasta) return fin;
  if (a.getUTCFullYear() !== b.getUTCFullYear()) {
    return `${a.getUTCDate()} ${MESES_CORTOS[a.getUTCMonth()]} ${a.getUTCFullYear()} – ${fin}`;
  }
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${a.getUTCDate()} ${MESES_CORTOS[a.getUTCMonth()]} – ${fin}`;
  return `${a.getUTCDate()} – ${fin}`;
}

/** «8 dic 2026». */
export function textoFecha(iso: string): string {
  return textoRango(iso, iso);
}

function semana(desde: string, hasta: string, comparacion: string): RangoPeriodo {
  return {
    desde,
    hasta,
    anteriorDesde: sumarDias(desde, -7),
    anteriorHasta: sumarDias(hasta, -7),
    titulo: `SEMANA ${semanaISO(desde)}`,
    rango: textoRango(desde, hasta),
    adjetivo: 'semanal',
    comparacion,
  };
}

/**
 * @param fechaMaxima último día con datos (AAAA-MM-DD)
 * @param temporada código de la temporada en curso, para el periodo «temporada»
 */
export function rangoPeriodo(periodo: Periodo, fechaMaxima: string, temporada = ''): RangoPeriodo {
  const ref = fechaMaxima;
  const fecha = parsearFechaISO(ref);
  const ano = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth();
  switch (periodo) {
    case 'semanaEnCurso':
      return semana(lunes(ref), ref, 'frente a los mismos días de la semana anterior');
    case 'ultimaSemana': {
      // Con datos hasta el domingo, la semana de esos datos ya está cerrada.
      const domingo = fecha.getUTCDay() === 0 ? ref : sumarDias(lunes(ref), -1);
      return semana(sumarDias(domingo, -6), domingo, 'frente a la semana anterior');
    }
    case 'ultimos7': {
      const desde = sumarDias(ref, -6);
      return {
        desde,
        hasta: ref,
        anteriorDesde: sumarDias(desde, -7),
        anteriorHasta: sumarDias(ref, -7),
        titulo: 'ÚLTIMOS 7 DÍAS',
        rango: textoRango(desde, ref),
        adjetivo: 'semanal',
        comparacion: 'frente a los 7 días anteriores',
      };
    }
    case 'mesEnCurso': {
      const desde = fechaISO(new Date(Date.UTC(ano, mes, 1)));
      const anteriorDesde = fechaISO(new Date(Date.UTC(ano, mes - 1, 1)));
      // Mismos días del mes anterior, sin pasar de su último día.
      const finAnterior = finDeMes(ano, mes - 1);
      const mismoDia = fechaISO(new Date(Date.UTC(ano, mes - 1, fecha.getUTCDate())));
      return {
        desde,
        hasta: ref,
        anteriorDesde,
        anteriorHasta: mismoDia < finAnterior ? mismoDia : finAnterior,
        titulo: MESES[mes]!.toUpperCase(),
        rango: textoRango(desde, ref),
        adjetivo: 'mensual',
        comparacion: 'frente a los mismos días del mes anterior',
      };
    }
    case 'ultimoMes': {
      const cerrado = ref === finDeMes(ano, mes) ? mes : mes - 1;
      const desde = fechaISO(new Date(Date.UTC(ano, cerrado, 1)));
      const hasta = finDeMes(ano, cerrado);
      const mesCerrado = parsearFechaISO(desde).getUTCMonth();
      return {
        desde,
        hasta,
        anteriorDesde: fechaISO(new Date(Date.UTC(ano, cerrado - 1, 1))),
        anteriorHasta: finDeMes(ano, cerrado - 1),
        titulo: MESES[mesCerrado]!.toUpperCase(),
        rango: textoRango(desde, hasta),
        adjetivo: 'mensual',
        comparacion: 'frente al mes anterior',
      };
    }
    case 'temporada':
      return {
        desde: '',
        hasta: ref,
        anteriorDesde: '',
        anteriorHasta: sumarDias(ref, -7),
        titulo: temporada ? `TEMPORADA ${temporada}` : 'TEMPORADA',
        rango: `hasta el ${textoFecha(ref)}`,
        adjetivo: 'de temporada',
        comparacion: 'frente a hace una semana',
      };
  }
}

/** Días completos entre dos fechas ISO (b − a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((parsearFechaISO(b).getTime() - parsearFechaISO(a).getTime()) / 86400000);
}
