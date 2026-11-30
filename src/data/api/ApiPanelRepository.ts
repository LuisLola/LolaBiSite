/*
 * El catalogo de informes leido a traves de la API del servicio, no de
 * Dataverse directamente. Lo compila la cadena de SPFx, no el build de Vite.
 *
 * POR QUE EXISTE ESTE ORIGEN
 * --------------------------
 * DataversePanelRepository lee con el token de QUIEN ABRE EL PORTAL, y una
 * tabla propia de Dataverse no entra en la licencia de Microsoft 365: haria
 * falta Power Apps para cada empleado. Aqui quien lee Dataverse es la identidad
 * de servicio de la Function, en el servidor, y el portal lo ve cualquiera con
 * acceso al sitio. Mismo motivo que el dashboard de proyectos.
 *
 * Escribe tambien, por la misma puerta: el alta y la edicion van a la API, que
 * comprueba que quien llama esta en el grupo de administradores antes de tocar
 * Dataverse. Asi tampoco quien mantiene el catalogo necesita licencia.
 *
 * LO QUE NO HACE: construir consultas OData. No conoce ni la URL del entorno ni
 * el nombre de una sola columna de Dataverse. Si empezara a conocerlas,
 * volveriamos a necesitar permisos propios por persona.
 */
import { AadHttpClient, type HttpClientResponse } from '@microsoft/sp-http';

import { derivarDepartamentos } from '../../domain/departamentos';
import { ordenarPaneles } from '../../domain/paneles';
import type { Departamento, Panel, PanelInput } from '../../domain/types';
import type { AreaDisponible, PanelRepository } from '../PanelRepository';
import { completarPanel } from '../excel/mapeo';

/** Lo que hace falta del contexto de SPFx. Tipado por su forma, como el resto. */
export interface ContextoSpfxApi {
  aadHttpClientFactory: {
    getClient(resourceEndpoint: string): Promise<AadHttpClient>;
  };
}

/** Un informe tal y como lo devuelve la API: ya en el vocabulario del portal. */
interface InformeApi {
  id: string;
  nombre?: string;
  area?: string;
  departamento?: string;
  urlPanel?: string;
  pregunta?: string;
  descripcion?: string;
  grupoAcceso?: string;
  destacado?: boolean;
  orden?: number | null;
  estado?: Panel['estado'];
  horaActualizacion?: string;
  creado?: string;
  modificado?: string;
}

interface CatalogoApi {
  informes?: InformeApi[];
  areas?: AreaDisponible[];
  generado_en?: string;
  puedeEscribir?: boolean;
}

/** Campos que la API acepta. Lo demas (reportId, pageName, ctid) se deriva. */
type CuerpoInforme = Partial<
  Pick<
    PanelInput,
    | 'nombre'
    | 'area'
    | 'urlPanel'
    | 'pregunta'
    | 'descripcion'
    | 'grupoAcceso'
    | 'horaActualizacion'
    | 'orden'
    | 'destacado'
    | 'estado'
  >
>;

export class ApiPanelRepository implements PanelRepository {
  readonly nombre = 'Servicio del catálogo';
  /*
   * Los botones de administracion se siguen enseñando segun el grupo de
   * SharePoint del portal; quien manda de verdad es la API, que responde 403 si
   * quien llama no esta en el grupo de Entra. Si las dos listas se
   * desincronizan, el mensaje del 403 lo dice con todas las letras.
   */
  readonly admiteEscritura = true;

  private readonly contexto: ContextoSpfxApi;
  private readonly urlBase: string;
  private readonly appId: string;
  private cliente?: Promise<AadHttpClient>;
  /** Una sola lectura para informes y areas: el portal necesita las dos. */
  private catalogo?: Promise<CatalogoApi>;
  /** Puesto tras una escritura: la siguiente lectura salta la cache del servidor. */
  private refrescar = false;

  constructor(contexto: ContextoSpfxApi, urlBase: string, appId: string) {
    this.contexto = contexto;
    this.urlBase = urlBase.replace(/\/+$/, '');
    this.appId = appId;
  }

  async getPaneles(): Promise<Panel[]> {
    const catalogo = await this.obtenerCatalogo();
    return ordenarPaneles(
      (catalogo.informes ?? []).map((informe, indice) => aPanel(informe, indice)),
    );
  }

  async getDepartamentos(): Promise<Departamento[]> {
    return derivarDepartamentos(await this.getPaneles());
  }

  async getAreas(): Promise<AreaDisponible[]> {
    return (await this.obtenerCatalogo()).areas ?? [];
  }

  async createPanel(entrada: PanelInput): Promise<Panel> {
    const creado = await this.escribir('POST', '/api/informes', cuerpoDe(entrada));
    return aPanel(creado, 0);
  }

  async updatePanel(id: string, cambios: Partial<PanelInput>): Promise<Panel> {
    const actualizado = await this.escribir(
      'PATCH',
      `/api/informes/${encodeURIComponent(id)}`,
      cuerpoDe(cambios),
    );
    return aPanel(actualizado, 0);
  }

  /** Borrado logico, igual que en los demas origenes: la fila no se borra. */
  async deletePanel(id: string): Promise<void> {
    await this.escribir('PATCH', `/api/informes/${encodeURIComponent(id)}`, {
      estado: 'Retirado',
    });
  }

  /**
   * El catalogo entero, cacheado mientras viva la instancia. Lo invalida cada
   * escritura; la relectura pide ademas `refrescar=1`, porque la API cachea por
   * su cuenta y si no, lo recien guardado tardaria minutos en verse.
   */
  private obtenerCatalogo(): Promise<CatalogoApi> {
    if (!this.catalogo) {
      this.catalogo = this.pedir('GET', `/api/catalogo${this.refrescar ? '?refrescar=1' : ''}`).then(
        (cuerpo) => {
          this.refrescar = false;
          return cuerpo as CatalogoApi;
        },
        (error) => {
          // Un fallo no se cachea: si no, el portal se queda roto hasta que
          // alguien recargue la pagina entera.
          this.catalogo = undefined;
          throw error;
        },
      );
    }
    return this.catalogo;
  }

  private async escribir(
    metodo: 'POST' | 'PATCH',
    ruta: string,
    cuerpo: CuerpoInforme,
  ): Promise<InformeApi> {
    const guardado = (await this.pedir(metodo, ruta, cuerpo)) as InformeApi;
    this.catalogo = undefined;
    this.refrescar = true;
    return guardado;
  }

  private async pedir(
    metodo: 'GET' | 'POST' | 'PATCH',
    ruta: string,
    cuerpo?: CuerpoInforme,
  ): Promise<unknown> {
    const cliente = await this.obtenerCliente();
    const url = this.urlBase + ruta;
    let respuesta: HttpClientResponse;

    if (metodo === 'GET') {
      respuesta = await cliente.get(url, AadHttpClient.configurations.v1, {
        headers: { Accept: 'application/json' },
      });
    } else {
      respuesta = await cliente.fetch(url, AadHttpClient.configurations.v1, {
        method: metodo,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo ?? {}),
      });
    }

    if (!respuesta.ok) throw new Error(await mensajeDeError(respuesta));
    if (respuesta.status === 204) return {};
    return respuesta.json();
  }

  private obtenerCliente(): Promise<AadHttpClient> {
    if (!this.cliente) {
      this.cliente = this.contexto.aadHttpClientFactory.getClient(this.appId).catch((error) => {
        this.cliente = undefined;
        /*
         * Un fallo aqui casi nunca es la API: es el token. Los dos casos
         * tipicos son que el permiso de API no este aprobado en el centro de
         * administracion de SharePoint, y que el App ID URI configurado no
         * coincida con el de la app registration.
         */
        throw new Error(
          `No se ha podido obtener un token para «${this.appId}». Comprueba que el permiso ` +
            'de API está aprobado en Administración de SharePoint → Avanzado → Acceso a API, ' +
            `y que el App ID URI coincide. Detalle: ${describir(error)}`,
        );
      });
    }
    return this.cliente;
  }
}

/** De lo que devuelve la API a un Panel de dominio. */
function aPanel(informe: InformeApi, indice: number): Panel {
  return completarPanel(
    {
      id: informe.id,
      nombre: informe.nombre ?? '(sin titulo)',
      departamento: informe.departamento ?? '',
      area: informe.area ?? '',
      urlPanel: informe.urlPanel ?? '',
      pregunta: informe.pregunta ?? '',
      descripcion: informe.descripcion ?? '',
      grupoAcceso: informe.grupoAcceso ?? '',
      destacado: informe.destacado === true,
      orden: typeof informe.orden === 'number' ? informe.orden : undefined,
      estado: informe.estado ?? 'Activo',
      horaActualizacion: informe.horaActualizacion ?? '',
      creado: informe.creado,
      modificado: informe.modificado,
    },
    indice,
  );
}

/**
 * De PanelInput al cuerpo que acepta la API.
 *
 * Solo viaja lo que viene en los cambios: un PATCH con el objeto entero pisaria
 * con '' lo que no se toco. Y `departamento` NO viaja a proposito: sale del
 * area, y la API rechaza los campos que no conoce.
 */
function cuerpoDe(cambios: Partial<PanelInput>): CuerpoInforme {
  const cuerpo: CuerpoInforme = {};
  if (cambios.nombre !== undefined) cuerpo.nombre = cambios.nombre;
  if (cambios.area !== undefined) cuerpo.area = cambios.area;
  if (cambios.urlPanel !== undefined) cuerpo.urlPanel = cambios.urlPanel;
  if (cambios.pregunta !== undefined) cuerpo.pregunta = cambios.pregunta;
  if (cambios.descripcion !== undefined) cuerpo.descripcion = cambios.descripcion;
  if (cambios.grupoAcceso !== undefined) cuerpo.grupoAcceso = cambios.grupoAcceso;
  if (cambios.horaActualizacion !== undefined) {
    cuerpo.horaActualizacion = cambios.horaActualizacion;
  }
  if (cambios.orden !== undefined) cuerpo.orden = cambios.orden;
  if (cambios.destacado !== undefined) cuerpo.destacado = cambios.destacado;
  if (cambios.estado !== undefined) cuerpo.estado = cambios.estado;
  return cuerpo;
}

/**
 * Cada codigo significa una cosa distinta y accionable, asi que se traducen en
 * vez de enseñar «Error 502». El 403 es el importante: es el grupo de Entra que
 * no coincide con el grupo de SharePoint del portal.
 */
async function mensajeDeError(respuesta: HttpClientResponse): Promise<string> {
  let detalle = '';
  try {
    const cuerpo = (await respuesta.json()) as { error?: string; detalle?: string };
    detalle = cuerpo.detalle ? `${cuerpo.error} — ${cuerpo.detalle}` : (cuerpo.error ?? '');
  } catch {
    // El cuerpo no era JSON: nos quedamos con el codigo.
  }

  switch (respuesta.status) {
    case 401:
      return `El servicio del catálogo ha rechazado la petición (401). ${detalle}`.trim();
    case 403:
      return (
        'El servicio no te reconoce como administrador del catálogo (403). Estás en el grupo ' +
        'de SharePoint que abre esta pantalla, pero no en el grupo de Entra que autoriza a ' +
        `escribir. ${detalle}`
      ).trim();
    case 400:
      return `El informe no se ha guardado: ${detalle || 'los datos no son válidos.'}`;
    case 503:
      return `El catálogo está en sólo lectura. ${detalle}`.trim();
    case 502:
      return `El servicio no ha podido hablar con Dataverse (502). ${detalle}`.trim();
    default:
      return `El servicio del catálogo ha respondido ${respuesta.status}. ${detalle}`.trim();
  }
}

function describir(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
