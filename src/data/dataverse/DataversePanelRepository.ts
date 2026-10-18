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
 * Escribe tambien. El catalogo se mantiene desde la propia pantalla de
 * administracion del portal: es donde ya estaban la tabla, los filtros y el
 * formulario, y montar una segunda herramienta para lo mismo solo anade un
 * sitio al que ir.
 *
 * El area se guarda como ENLACE (dig_Area@odata.bind), asi que al escribir hay
 * que traducir el nombre del area a su GUID. El mapa se cachea: son 45 filas
 * que no cambian durante una sesion.
 */
import { AadHttpClient, type HttpClientResponse } from '@microsoft/sp-http';

import { URL_DATAVERSE } from '../../config/tenant.config';
import { derivarDepartamentos } from '../../domain/departamentos';
import { ordenarPaneles } from '../../domain/paneles';
import type { Departamento, Panel, PanelInput } from '../../domain/types';
import type { AreaDisponible, PanelRepository } from '../PanelRepository';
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

/** Lo mismo pero leyendo la tabla de areas directamente, con su clave. */
interface AreaDv2 extends AreaDv {
  dig_areaid: string;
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

/** Opcion -> numero. El reves de ESTADOS. */
const VALOR_ESTADO: Record<Panel['estado'], number> = {
  Activo: 776820000,
  'En pruebas': 776820001,
  Retirado: 776820002,
};

export class DataversePanelRepository implements PanelRepository {
  readonly nombre = 'Dataverse';
  readonly admiteEscritura = true;

  private readonly contexto: ContextoSpfxDataverse;
  private readonly urlOrg: string;
  private cliente?: Promise<AadHttpClient>;
  /** nombre del area -> GUID. Se llena con la primera lectura que lo necesite. */
  private areas?: Promise<AreaDisponible[]>;

  constructor(contexto: ContextoSpfxDataverse, urlOrg: string = URL_DATAVERSE) {
    this.contexto = contexto;
    // Sin barra final: se concatena con rutas que ya empiezan por "/".
    this.urlOrg = urlOrg.replace(/\/+$/, '');
  }

  async getPaneles(): Promise<Panel[]> {
    const cuerpo = (await this.pedir(CONSULTA)) as { value?: InformeDv[] };
    return ordenarPaneles((cuerpo.value ?? []).map((fila, indice) => this.aPanel(fila, indice)));
  }

  async getDepartamentos(): Promise<Departamento[]> {
    return derivarDepartamentos(await this.getPaneles());
  }

  /** Las areas del organigrama, para el selector del formulario. */
  async getAreas(): Promise<AreaDisponible[]> {
    if (!this.areas) {
      this.areas = this.pedir(
        '/api/data/v9.2/dig_areas?$select=dig_areaid,dig_nombrearea' +
          '&$expand=dig_Departamento($select=dig_nombredepartamento)&$top=500',
      ).then((cuerpo) =>
        ((cuerpo as { value?: AreaDv2[] }).value ?? [])
          .map((a) => ({
            id: a.dig_areaid,
            nombre: a.dig_nombrearea ?? '',
            departamento: a.dig_Departamento?.dig_nombredepartamento ?? '',
          }))
          .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')),
      );
    }
    return this.areas;
  }

  async createPanel(entrada: PanelInput): Promise<Panel> {
    const creado = await this.pedir('/api/data/v9.2/dig_informes', {
      metodo: 'POST',
      cuerpo: await this.aElemento(entrada),
    });
    return this.aPanel(creado as InformeDv, 0);
  }

  async updatePanel(id: string, cambios: Partial<PanelInput>): Promise<Panel> {
    const actualizado = await this.pedir(`/api/data/v9.2/dig_informes(${id})`, {
      metodo: 'PATCH',
      cuerpo: await this.aElemento(cambios),
    });
    return this.aPanel(actualizado as InformeDv, 0);
  }

  /** Borrado logico, igual que en la lista: nunca se borra la fila. */
  async deletePanel(id: string): Promise<void> {
    await this.pedir(`/api/data/v9.2/dig_informes(${id})`, {
      metodo: 'PATCH',
      cuerpo: { dig_estado: VALOR_ESTADO.Retirado },
    });
  }

  /**
   * De PanelInput a columnas de Dataverse. Solo viaja lo que viene en los
   * cambios: un PATCH con el objeto entero pisaria con '' lo que no se toco.
   */
  private async aElemento(cambios: Partial<PanelInput>): Promise<Record<string, unknown>> {
    const e: Record<string, unknown> = {};
    if (cambios.nombre !== undefined) e['dig_nombreinforme'] = cambios.nombre;
    if (cambios.pregunta !== undefined) e['dig_pregunta'] = cambios.pregunta;
    if (cambios.descripcion !== undefined) e['dig_descripcion'] = cambios.descripcion;
    if (cambios.urlPanel !== undefined) e['dig_urlpanel'] = cambios.urlPanel;
    if (cambios.urlDirecta !== undefined) e['dig_urldirecta'] = cambios.urlDirecta;
    if (cambios.orden !== undefined) e['dig_orden'] = cambios.orden;
    if (cambios.destacado !== undefined) e['dig_destacado'] = cambios.destacado;
    if (cambios.estado !== undefined) e['dig_estado'] = VALOR_ESTADO[cambios.estado];
    if (cambios.horaActualizacion !== undefined) e['dig_horaactualizacion'] = cambios.horaActualizacion;
    if (cambios.grupoAcceso !== undefined) e['dig_grupoacceso'] = cambios.grupoAcceso;

    if (cambios.area !== undefined) {
      const nombre = cambios.area.trim();
      if (nombre) {
        const area = (await this.getAreas()).find((a) => a.nombre === nombre);
        if (!area) {
          throw new Error(
            `El área «${nombre}» no existe en el organigrama. Elígela de la lista en vez de escribirla.`,
          );
        }
        e['dig_Area@odata.bind'] = `/dig_areas(${area.id})`;
      }
    }
    return e;
  }

  /**
   * Una peticion a la Web API. Centraliza el token, las cabeceras y el 403,
   * que es el fallo normal cuando falta licencia o rol de seguridad: sin este
   * mensaje el portal sale vacio y nadie sabe por que.
   *
   * Prefer: return=representation hace que POST y PATCH devuelvan la fila ya
   * guardada, y evita una segunda lectura por cada escritura.
   */
  private async pedir(
    ruta: string,
    opciones: { metodo?: 'POST' | 'PATCH'; cuerpo?: Record<string, unknown> } = {},
  ): Promise<unknown> {
    const cliente = await this.obtenerCliente();
    const cabeceras: Record<string, string> = {
      Accept: 'application/json',
      'OData-Version': '4.0',
    };
    let respuesta: HttpClientResponse;

    if (opciones.metodo) {
      cabeceras['Content-Type'] = 'application/json; charset=utf-8';
      cabeceras['Prefer'] = 'return=representation';
      respuesta = await cliente.fetch(this.urlOrg + ruta, AadHttpClient.configurations.v1, {
        method: opciones.metodo,
        headers: cabeceras,
        body: JSON.stringify(opciones.cuerpo ?? {}),
      });
    } else {
      respuesta = await cliente.get(this.urlOrg + ruta, AadHttpClient.configurations.v1, {
        headers: cabeceras,
      });
    }

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      if (respuesta.status === 403 || respuesta.status === 401) {
        throw new Error(
          'Dataverse ha denegado el acceso. Comprueba que tienes licencia de Power Apps y un ' +
            `rol de seguridad en el entorno. ${detalle}`.trim(),
        );
      }
      throw new Error(`Dataverse ha respondido ${respuesta.status}. ${detalle}`.trim());
    }

    if (respuesta.status === 204) return {};
    return respuesta.json();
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
