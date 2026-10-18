/*
 * Fase 2b. El catalogo de informes, leido de Dataverse en vez de la lista de
 * SharePoint. Lo compila la cadena de SPFx, no el build de Vite.
 *
 * Misma interfaz que SharePointPanelRepository, asi que ningun componente se
 * entera del cambio: lo unico que cambia es que linea monta el web part.
 *
 * LA CADENA ES informe -> area -> departamento. El informe guarda el area
 * (dig_Area) y el departamento se deduce de ella. Por eso basta un $expand
 * anidado y no hacen falta dos lecturas.
 *
 * OJO con el nombre de navegacion del lookup: es dig_Area y dig_Departamento,
 * con mayuscula. Con el nombre del campo (dig_area) la Web API responde
 * "Could not find a property named 'dig_area'".
 *
 * De solo lectura a proposito: el catalogo se edita en la app de Dataverse.
 * createPanel/updatePanel/deletePanel lanzan, y administracion esconde sus
 * botones mirando admiteEscritura.
 */
import { AadHttpClient, type HttpClientResponse } from '@microsoft/sp-http';

import { URL_DATAVERSE } from '../../config/tenant.config';
import { derivarDepartamentos } from '../../domain/departamentos';
import { ordenarPaneles } from '../../domain/paneles';
import type { Departamento, Panel, PanelInput } from '../../domain/types';
import type { PanelRepository } from '../PanelRepository';
import { completarPanel } from '../excel/mapeo';

/** Lo que hace falta del contexto de SPFx. Tipado por su forma, como en el resto. */
export interface ContextoSpfxDataverse {
  aadHttpClientFactory: {
    getClient(resourceEndpoint: string): Promise<AadHttpClient>;
  };
}

const ESTADOS: Record<number, Panel['estado']> = {
  776820000: 'Activo',
  776820001: 'En pruebas',
  776820002: 'Retirado',
};

const SELECT = [
  'dig_nombreinforme',
  'dig_pregunta',
  'dig_descripcion',
  'dig_urlpanel',
  'dig_urldirecta',
  'dig_orden',
  'dig_destacado',
  'dig_estado',
  'dig_horaactualizacion',
  'dig_grupoacceso',
].join(',');

const EXPAND =
  'dig_Area($select=dig_nombrearea;$expand=dig_Departamento($select=dig_nombredepartamento))';

const CONSULTA = `/api/data/v9.2/dig_informes?$select=${SELECT}&$expand=${EXPAND}&$top=2000`;

interface AreaDv {
  dig_nombrearea?: string;
  dig_Departamento?: { dig_nombredepartamento?: string };
}

interface InformeDv {
  dig_informeid: string;
  dig_nombreinforme?: string;
  dig_pregunta?: string;
  dig_descripcion?: string;
  dig_urlpanel?: string;
  dig_urldirecta?: string;
  dig_orden?: number;
  dig_destacado?: boolean;
  dig_estado?: number;
  dig_horaactualizacion?: string;
  dig_grupoacceso?: string;
  dig_Area?: AreaDv;
  createdon?: string;
  modifiedon?: string;
}

const SOLO_LECTURA =
  'El catálogo de informes se edita en la app de Informes de Power Apps, no desde el portal.';

export class DataversePanelRepository implements PanelRepository {
  readonly nombre = 'Dataverse';
  readonly admiteEscritura = false;

  private readonly contexto: ContextoSpfxDataverse;
  private readonly urlOrg: string;
  private cliente?: Promise<AadHttpClient>;

  constructor(contexto: ContextoSpfxDataverse, urlOrg: string = URL_DATAVERSE) {
    this.contexto = contexto;
    // Sin barra final: se concatena con rutas que ya empiezan por "/".
    this.urlOrg = urlOrg.replace(/\/+$/, '');
  }

  async getPaneles(): Promise<Panel[]> {
    const cliente = await this.obtenerCliente();
    const respuesta: HttpClientResponse = await cliente.get(
      this.urlOrg + CONSULTA,
      AadHttpClient.configurations.v1,
      { headers: { Accept: 'application/json', 'OData-Version': '4.0' } },
    );

    if (!respuesta.ok) {
      // El 403 es el caso normal cuando falta la licencia o el rol de
      // seguridad, y sin este mensaje el portal sale vacio sin decir por que.
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Dataverse ha respondido ${respuesta.status} al leer los informes. ` +
          `Comprueba que tienes licencia de Power Apps y un rol de seguridad en el entorno. ${detalle}`.trim(),
      );
    }

    const cuerpo = (await respuesta.json()) as { value?: InformeDv[] };
    return ordenarPaneles((cuerpo.value ?? []).map((fila, indice) => this.aPanel(fila, indice)));
  }

  async getDepartamentos(): Promise<Departamento[]> {
    return derivarDepartamentos(await this.getPaneles());
  }

  async createPanel(_entrada: PanelInput): Promise<Panel> {
    throw new Error(SOLO_LECTURA);
  }

  async updatePanel(_id: string, _cambios: Partial<PanelInput>): Promise<Panel> {
    throw new Error(SOLO_LECTURA);
  }

  async deletePanel(_id: string): Promise<void> {
    throw new Error(SOLO_LECTURA);
  }

  private obtenerCliente(): Promise<AadHttpClient> {
    // Una sola vez: getClient() negocia el token y no hace falta repetirlo en
    // cada lectura.
    if (!this.cliente) this.cliente = this.contexto.aadHttpClientFactory.getClient(this.urlOrg);
    return this.cliente;
  }

  private aPanel(fila: InformeDv, indice: number): Panel {
    const area = fila.dig_Area?.dig_nombrearea ?? '';
    return completarPanel(
      {
        id: fila.dig_informeid,
        nombre: fila.dig_nombreinforme ?? '(sin titulo)',
        // El departamento sale del area, no se guarda en el informe: una sola
        // fuente de verdad y el organigrama manda.
        departamento: fila.dig_Area?.dig_Departamento?.dig_nombredepartamento ?? '',
        area,
        urlPanel: fila.dig_urlpanel ?? '',
        urlDirecta: fila.dig_urldirecta ?? '',
        pregunta: fila.dig_pregunta ?? '',
        descripcion: fila.dig_descripcion ?? '',
        grupoAcceso: fila.dig_grupoacceso ?? '',
        destacado: fila.dig_destacado === true,
        orden: typeof fila.dig_orden === 'number' ? fila.dig_orden : undefined,
        estado: ESTADOS[fila.dig_estado ?? 776820000] ?? 'Activo',
        horaActualizacion: fila.dig_horaactualizacion ?? '',
        creado: fila.createdon,
        modificado: fila.modifiedon,
      },
      indice,
    );
  }
}
