/** Formatos del panel de transportes (es-ES). Puros: los usan los tests. */

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
const DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const MES = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });

let regiones: Intl.DisplayNames | null = null;
try {
  regiones = new Intl.DisplayNames(['es'], { type: 'region' });
} catch {
  regiones = null;
}

/** Códigos de país que no son ISO 3166 (Grecia llega como EL, el código de la UE). */
const ISO_PAIS: Record<string, string> = { EL: 'GR', UK: 'GB' };

export function entero(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? '—' : ENTERO.format(valor);
}

export function porcentaje(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? '—' : `${DECIMAL.format(valor * 100)} %`;
}

export function dias(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? '—' : `${DECIMAL.format(valor)} d`;
}

/** «2026-12-07T19:49:00» → 07/12/2026 (la hora del modelo es la local de España). */
export function fecha(valor: string | null | undefined): string {
  const d = aFecha(valor);
  return d ? FECHA.format(d) : '—';
}

export function fechaHora(valor: string | null | undefined): string {
  const d = aFecha(valor);
  if (!d) return '—';
  // Medianoche exacta: el origen no trajo hora; no se inventa «00:00».
  return d.getHours() === 0 && d.getMinutes() === 0 ? FECHA.format(d) : FECHA_HORA.format(d);
}

/** Las fechas del modelo llegan sin zona: se leen como hora local. */
export function aFecha(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/u.exec(valor);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
}

/** «2026-10» → «oct 2026». */
export function mes(valor: string | number | null | undefined): string {
  const m = /^(\d{4})-(\d{2})$/u.exec(String(valor ?? ''));
  return m ? MES.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1))).replace('.', '') : String(valor ?? '—');
}

/** «ES» → «España»; un código desconocido se deja tal cual. */
export function nombrePais(codigo: string | number | null | undefined): string {
  const texto = String(codigo ?? '').trim();
  if (!texto) return '(Sin país)';
  try {
    const nombre = regiones?.of(ISO_PAIS[texto] ?? texto);
    return nombre && nombre !== texto ? nombre : texto;
  } catch {
    return texto;
  }
}

/** Tiempo entre dos hitos, para la línea de tiempo del envío. */
export function intervalo(desde: Date, hasta: Date): string {
  const minutos = Math.round((hasta.getTime() - desde.getTime()) / 60000);
  if (minutos < 0) return 'antes del hito anterior';
  if (minutos < 60) return `${minutos} min`;
  const horas = minutos / 60;
  if (horas < 48) return `${DECIMAL.format(horas)} h`;
  return `${DECIMAL.format(horas / 24)} días`;
}
