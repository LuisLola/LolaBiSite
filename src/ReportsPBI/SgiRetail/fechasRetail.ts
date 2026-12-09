export type NivelRetail = 'Año' | 'Trimestre' | 'Mes' | 'Semana' | 'Día';

export function parsearFechaISO(valor: string): Date {
  const [ano, mes, dia] = valor.split('-').map(Number);
  return new Date(Date.UTC(ano || 2026, (mes || 1) - 1, dia || 1));
}

export function fechaISO(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

export function inicioPeriodo(nivel: NivelRetail, fin: string): string {
  const fecha = parsearFechaISO(fin);
  const ano = fecha.getUTCFullYear();
  if (nivel === 'Año') return `${ano}-01-01`;
  if (nivel === 'Trimestre') return fechaISO(new Date(Date.UTC(ano, Math.floor(fecha.getUTCMonth() / 3) * 3, 1)));
  if (nivel === 'Mes') return fechaISO(new Date(Date.UTC(ano, fecha.getUTCMonth(), 1)));
  if (nivel === 'Día') return fechaISO(fecha);
  const lunes = new Date(fecha);
  lunes.setUTCDate(lunes.getUTCDate() - ((lunes.getUTCDay() + 6) % 7));
  return fechaISO(lunes);
}

export function desplazarFechaAnios(valor: string, delta: number): string {
  const fecha = parsearFechaISO(valor);
  const mes = fecha.getUTCMonth();
  fecha.setUTCFullYear(fecha.getUTCFullYear() + delta);
  // El 29 de febrero se ajusta al último día válido del mes correspondiente.
  if (fecha.getUTCMonth() !== mes) fecha.setUTCDate(0);
  return fechaISO(fecha);
}

export function anioTemporada(temporada: string): number | null {
  const numero = Number(temporada.match(/\d+/u)?.[0]);
  return Number.isFinite(numero) && numero > 0 ? 2000 + numero : null;
}

export function diferenciaTemporadas(origen: string, destino: string): number {
  const anioOrigen = anioTemporada(origen);
  const anioDestino = anioTemporada(destino);
  return anioOrigen !== null && anioDestino !== null ? anioDestino - anioOrigen : 0;
}
