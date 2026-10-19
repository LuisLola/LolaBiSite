import type { Panel } from './types';

export interface DatosUrlEmbed {
  reportId: string;
  pageName: string;
  ctid?: string;
}

const RE_GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Extrae reportId / pageName / ctid de una URL de Power BI, sea de incrustacion
 * (reportEmbed?reportId=...&pageName=...) o de apertura
 * (/groups/{ws}/reports/{reportId}/{pageName}).
 * Devuelve null si no reconoce nada aprovechable.
 */
export function parsearUrlPanel(url: string | undefined | null): DatosUrlEmbed | null {
  if (!url) return null;
  const texto = String(url).trim();
  if (!texto) return null;

  // Formato embed: query string.
  const query = texto.includes('?') ? texto.slice(texto.indexOf('?') + 1) : '';
  if (query) {
    const params = new URLSearchParams(query.replace(/&amp;/g, '&'));
    // reportId lo usa reportEmbed; reportObjectId, el resolutor /Redirect.
    const reportId = params.get('reportId') ?? params.get('reportObjectId');
    if (reportId && RE_GUID.test(reportId)) {
      const datos: DatosUrlEmbed = {
        reportId: reportId.toLowerCase(),
        pageName: params.get('pageName') ?? params.get('reportPage') ?? '',
      };
      const ctid = params.get('ctid');
      if (ctid) datos.ctid = ctid.toLowerCase();
      return datos;
    }
  }

  // Formato de apertura: /reports/{reportId}/{pageName}
  const ruta = texto.split('?')[0] ?? '';
  const porRuta = ruta.match(
    /\/reports\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/([^/]+))?/i,
  );
  if (porRuta) {
    return {
      reportId: porRuta[1]!.toLowerCase(),
      pageName: porRuta[2] ?? '',
    };
  }

  return null;
}

/** true si la URL es de incrustacion: no debe usarse nunca como enlace. */
export function esUrlEmbed(url: string | undefined | null): boolean {
  if (!url) return false;
  const texto = url.toLowerCase();
  return texto.includes('reportembed') || texto.includes('autoauth=true');
}

/**
 * URL para el <iframe> del visor.
 *
 * Lo normal es que la lista ya traiga la URL de incrustacion copiada de Power
 * BI y se use tal cual. Lo de abajo es el respaldo para un alta manual sin
 * URL: sin groupId, porque ya no se guarda el area de trabajo.
 */
export function urlIframe(panel: Panel): string {
  if (panel.urlPanel?.trim()) return panel.urlPanel.trim();
  const params = new URLSearchParams({ reportId: panel.reportId, autoAuth: 'true' });
  if (panel.ctid) params.set('ctid', panel.ctid);
  if (panel.pageName) params.set('pageName', panel.pageName);
  params.set('navContentPaneEnabled', 'false');
  params.set('filterPaneEnabled', 'false');
  return `https://app.powerbi.com/reportEmbed?${params.toString()}`;
}
