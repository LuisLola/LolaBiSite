import type { Panel } from '../../domain/types';

export type TipoPanelRetail = 'desempeno' | 'catalogo' | 'comparacion' | 'movil';

/** Informe de Power BI del que salen estas páginas («LC Retail & Online»). Informativo. */
export const INFORME_RETAIL = '5f662917-4305-4545-bd15-7a9d55c155a5';

/**
 * Cada vista React sustituye a una página del informe, y hereda su permiso: se
 * ve si el catálogo del portal deja ver ESA página a quien entra.
 *
 * Se identifica por `pageName`, no por el nombre del panel: el nombre lo edita
 * cualquiera en Administración, y antes una búsqueda por «desempeno de ventas»
 * casaba con lo que no debía. Tampoco por `reportId`: cambia al publicar el
 * informe en otra área de trabajo (coDEV -> LC-PROD), mientras que el
 * `pageName` va dentro del propio fichero del informe y se conserva.
 *
 * La vista móvil es un resumen de Desempeño: la ve quien ve Desempeño.
 */
export const PAGINAS_RETAIL: Record<TipoPanelRetail, string> = {
  desempeno: '94444b40d96605bad7e4',
  catalogo: 'a4c82d91b06e359cbdd5',
  comparacion: '176ae7a51d90993cae5e',
  movil: '94444b40d96605bad7e4',
};

function normalizarPagina(pageName: string | undefined): string {
  return (pageName ?? '').trim().toLowerCase().replace(/^reportsection/u, '');
}

/** El panel visible que corresponde a esta página de Power BI, o undefined: cerrado por defecto. */
export function panelDePagina(paneles: Panel[], pageName: string): Panel | undefined {
  const pagina = normalizarPagina(pageName);
  return paneles.find((panel) => normalizarPagina(panel.pageName) === pagina);
}

/** El panel del catálogo que da acceso a esta vista, o undefined: cerrado por defecto. */
export function panelDeRetail(paneles: Panel[], tipo: TipoPanelRetail): Panel | undefined {
  return panelDePagina(paneles, PAGINAS_RETAIL[tipo]);
}
