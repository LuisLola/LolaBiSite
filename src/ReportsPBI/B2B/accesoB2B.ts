import type { Panel } from '../../domain/types';
import { panelDePagina } from '../SgiRetail/accesoRetail';

export type TipoPanelB2B = 'ranking' | 'analisis' | 'servicio' | 'prevision' | 'incidencias' | 'motivos' | 'documentos' | 'planServicio';

/** Informe de Power BI del que salen estas páginas («LC Multimarca», B2BSalesOrder). Informativo. */
export const INFORME_B2B = 'a04a0571-f32d-4e68-93c5-8bd9dfdc8541';

/**
 * Cada vista React hereda el permiso de la página del informe que sustituye,
 * identificada por su `pageName` (ver `accesoRetail.ts`: no cambia al
 * republicar ni al renombrar el panel). Por ahora todo el que ve la página la
 * ve entera; el filtro por persona irá en el servidor (`informes_b2b.py`).
 */
export const PAGINAS_B2B: Record<TipoPanelB2B, string> = {
  ranking: 'e2e768671c6e226314f1',
  analisis: '29e357fa2a7af56d6aeb',
  servicio: 'ae2d803c570e5bf27f6e',
  prevision: 'f1e58a4d2126eaff44d7',
  incidencias: 'sa09incidencias00000',
  // Sin página propia en Power BI (es el cuadro de Bi2Go): la abre quien ve Incidencias.
  // Sustituye en el menú a «Incidencias y devoluciones» (/b2b/incidencias redirige aquí).
  motivos: 'sa09incidencias00000',
  // Sin página propia: es la vista por documento del servicio; la abre quien ve Servicio.
  documentos: 'ae2d803c570e5bf27f6e',
  // Informe «Plan de Servicio B2B» (modelo propio, ver api/informes_serviceplan.py).
  // Una vista con dos lecturas (por quincena y por material): la página «Plan de
  // Material» (2d520e27202a54590927) no está en el catálogo, va con esta.
  planServicio: '2ceb28fea7f7a86a18f9',
};

/** Rutas de las vistas B2B, en el orden del menú. */
export const RUTAS_B2B: Array<{ tipo: TipoPanelB2B; titulo: string; ruta: string }> = [
  { tipo: 'ranking', titulo: 'Rankings de producto', ruta: '/b2b/ranking-productos' },
  { tipo: 'analisis', titulo: 'Análisis temporada', ruta: '/b2b/analisis-temporada' },
  { tipo: 'servicio', titulo: 'Servicio por temporada', ruta: '/b2b/servicio' },
  { tipo: 'documentos', titulo: 'Facturado y abierto', ruta: '/b2b/facturado-abierto' },
  { tipo: 'prevision', titulo: 'Previsión del mes', ruta: '/b2b/prevision-mes' },
  { tipo: 'planServicio', titulo: 'Plan de servicio', ruta: '/b2b/plan-servicio' },
  { tipo: 'motivos', titulo: 'Cancelaciones y devoluciones', ruta: '/b2b/cancelaciones-devoluciones' },
];

/** La primera vista B2B que la persona puede abrir (para el menú del portal). */
export function primeraRutaB2B(paneles: Panel[]): string | null {
  return RUTAS_B2B.find((r) => panelDeB2B(paneles, r.tipo))?.ruta ?? null;
}

export function panelDeB2B(paneles: Panel[], tipo: TipoPanelB2B): Panel | undefined {
  return panelDePagina(paneles, PAGINAS_B2B[tipo]);
}
