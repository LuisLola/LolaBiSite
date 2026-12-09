import type { Panel } from '../../domain/types';
import { panelDePagina } from '../SgiRetail/accesoRetail';

export type TipoPanelTransport = 'seguimiento' | 'tiempos' | 'transportistas';

/** Informe de Power BI que sustituyen estas vistas (TransportsTracking). Informativo. */
export const INFORME_TRANSPORT = '570f590b-4ff6-4744-b343-1f26b2ca98a4';

/**
 * Cada vista hereda el permiso de la página del informe que sustituye, por su
 * `pageName` (ver `accesoRetail.ts`). En el catálogo es «LC - Analisis
 * Transportes», del departamento Logística.
 */
export const PAGINAS_TRANSPORT: Record<TipoPanelTransport, string> = {
  seguimiento: '7cc1f0f314a55003c8ad',
  // «Tiempos en almacén» del mismo informe.
  tiempos: 'fd178000eb346b12e708',
  // No hay página propia en Power BI: hereda la del seguimiento.
  transportistas: '7cc1f0f314a55003c8ad',
};

/** Rutas de las vistas de logística, en el orden del menú. */
export const RUTAS_TRANSPORT: Array<{ tipo: TipoPanelTransport; titulo: string; ruta: string }> = [
  { tipo: 'seguimiento', titulo: 'Seguimiento de transportes', ruta: '/logistica/transportes' },
  { tipo: 'tiempos', titulo: 'Del pedido a la entrega', ruta: '/logistica/tiempos' },
  { tipo: 'transportistas', titulo: 'Evaluación de transportistas', ruta: '/logistica/transportistas' },
];

export function panelDeTransport(paneles: Panel[], tipo: TipoPanelTransport): Panel | undefined {
  return panelDePagina(paneles, PAGINAS_TRANSPORT[tipo]);
}

/** La primera vista de logística que la persona puede abrir (para el menú del portal). */
export function primeraRutaTransport(paneles: Panel[]): string | null {
  return RUTAS_TRANSPORT.find((r) => panelDeTransport(paneles, r.tipo))?.ruta ?? null;
}
