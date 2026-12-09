/*
 * Logos de los transportistas (los mismos que usa el informe de Power BI:
 * pbir-models/Transport/logos). Un transportista sin logo se pinta con sus
 * iniciales (ver `LogoTransportista` en ComunTransport.tsx).
 */
import seur from './logos/seur.png';
import tipsa from './logos/tipsa.png';
import ups from './logos/ups.png';

export interface LogoConocido {
  /** URL del PNG (la resuelve Vite). */
  src: string;
  /** Nombre comercial, para el texto alternativo. */
  nombre: string;
}

/** Clave normalizada → logo. La clave es lo que `claveTransportista` devuelve. */
const LOGOS: Record<string, LogoConocido> = {
  SEUR: { src: seur, nombre: 'SEUR' },
  TIPSA: { src: tipsa, nombre: 'TIPSA' },
  UPS: { src: ups, nombre: 'UPS' },
};

/**
 * «TIPSA BALEARES», «Ups Standard», «seur» → TIPSA, UPS, SEUR. El modelo ya
 * normaliza TIPSA (`transportista_norm`); aquí se cubre también el resto por
 * si llega el texto crudo.
 */
export function claveTransportista(nombre: string | null | undefined): string {
  const texto = String(nombre ?? '').trim().toUpperCase();
  if (!texto) return '';
  for (const clave of Object.keys(LOGOS)) {
    if (texto === clave || texto.startsWith(`${clave} `) || texto.includes(clave)) return clave;
  }
  return texto;
}

export function logoDe(nombre: string | null | undefined): LogoConocido | null {
  return LOGOS[claveTransportista(nombre)] ?? null;
}

/** Iniciales para el sello de un transportista sin logo: «Correos Express» → CE. */
export function inicialesTransportista(nombre: string | null | undefined): string {
  const palabras = String(nombre ?? '').trim().split(/\s+/u).filter(Boolean);
  if (!palabras.length) return '?';
  if (palabras.length === 1) return palabras[0]!.slice(0, 3).toUpperCase();
  return palabras.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}
