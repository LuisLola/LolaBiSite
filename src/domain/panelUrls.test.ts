import { describe, expect, it } from 'vitest';
import { esUrlEmbed, parsearUrlPanel, urlIframe } from './panelUrls';
import type { Panel } from './types';

const URL_EMBED =
  'https://app.powerbi.com/reportEmbed?reportId=5f662917-4305-4545-bd15-7a9d55c155a5&autoAuth=true' +
  '&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=94444b40d96605bad7e4' +
  '&navContentPaneEnabled=false&filterPaneEnabled=false';

function panelDePrueba(extra: Partial<Panel> = {}): Panel {
  return {
    id: 'p1',
    nombre: 'LC - Desempeño de ventas',
    urlPanel: URL_EMBED,
    reportId: '5f662917-4305-4545-bd15-7a9d55c155a5',
    pageName: '94444b40d96605bad7e4',
    departamento: 'Retail-Online',
    destacado: false,
    orden: 10,
    estado: 'Activo',
    ...extra,
  };
}

describe('parsearUrlPanel', () => {
  it('extrae reportId, pageName y ctid de una URL de incrustación', () => {
    expect(parsearUrlPanel(URL_EMBED)).toEqual({
      reportId: '5f662917-4305-4545-bd15-7a9d55c155a5',
      pageName: '94444b40d96605bad7e4',
      ctid: '52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70',
    });
  });

  it('acepta el &amp; que deja algún export de SharePoint', () => {
    const sucia = URL_EMBED.replace(/&/g, '&amp;');
    expect(parsearUrlPanel(sucia)?.pageName).toBe('94444b40d96605bad7e4');
  });

  it('también entiende una URL de apertura con grupo', () => {
    const abierta =
      'https://app.powerbi.com/groups/11111111-2222-3333-4444-555555555555' +
      '/reports/a04a0571-f32d-4e68-93c5-8bd9dfdc8541/ae2d803c570e5bf27f6e';
    expect(parsearUrlPanel(abierta)).toEqual({
      reportId: 'a04a0571-f32d-4e68-93c5-8bd9dfdc8541',
      pageName: 'ae2d803c570e5bf27f6e',
    });
  });

  it('devuelve null con basura o vacío', () => {
    expect(parsearUrlPanel('')).toBeNull();
    expect(parsearUrlPanel(undefined)).toBeNull();
    expect(parsearUrlPanel('https://intranet/algo')).toBeNull();
  });
});

describe('esUrlEmbed', () => {
  it('reconoce las URL que no deben usarse como enlace', () => {
    expect(esUrlEmbed(URL_EMBED)).toBe(true);
    expect(esUrlEmbed('https://app.powerbi.com/reports/abc/def')).toBe(false);
  });
});

/*
 * urlIframe es lo unico que construye una URL desde que los informes se ven
 * solo dentro del portal. Si se rompe, el visor sale en blanco.
 */
describe('urlIframe', () => {
  it('usa la URL de la lista tal cual cuando la hay', () => {
    expect(urlIframe(panelDePrueba())).toBe(URL_EMBED);
  });

  it('recorta los espacios de una URL pegada a mano', () => {
    expect(urlIframe(panelDePrueba({ urlPanel: `  ${URL_EMBED}  ` }))).toBe(URL_EMBED);
  });

  it('sin URL la construye desde el reportId, sin paneles de Power BI', () => {
    const url = urlIframe(panelDePrueba({ urlPanel: '' }));
    expect(url).toContain('reportEmbed?');
    expect(url).toContain('reportId=5f662917-4305-4545-bd15-7a9d55c155a5');
    expect(url).toContain('pageName=94444b40d96605bad7e4');
    expect(url).toContain('autoAuth=true');
    expect(url).toContain('navContentPaneEnabled=false');
    expect(url).toContain('filterPaneEnabled=false');
  });

  it('no mete el ctid si el panel no lo trae', () => {
    const url = urlIframe(panelDePrueba({ urlPanel: '', ctid: undefined }));
    expect(url).not.toContain('ctid=');
  });
});
