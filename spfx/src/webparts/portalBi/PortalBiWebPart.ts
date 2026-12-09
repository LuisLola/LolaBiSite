import { DisplayMode, Version } from '@microsoft/sp-core-library';
import { SPComponentLoader } from '@microsoft/sp-loader';
import {
  IPropertyPaneConfiguration,
  PropertyPaneCheckbox,
  PropertyPaneChoiceGroup,
  PropertyPaneTextField,
} from '@microsoft/sp-property-pane';
import { AadHttpClient } from '@microsoft/sp-http';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import * as React from 'react';
import * as ReactDom from 'react-dom';
import * as strings from 'PortalBiWebPartStrings';

import { PortalBI } from '../../compartido/app/PortalBI';
import {
  PARAMETRO_SIN_CROMO,
  URL_DATAVERSE,
  URL_PAGINA_PORTAL,
  URL_SITIO_PORTAL,
} from '../../compartido/config/tenant.config';
import type { ServiciosPortal } from '../../compartido/data/ServiciosProvider';
import { ApiPanelRepository } from '../../compartido/data/api/ApiPanelRepository';
import { DataversePanelRepository } from '../../compartido/data/dataverse/DataversePanelRepository';
import { IdentidadSharePoint } from '../../compartido/data/sharepoint/IdentidadSharePoint';
import { MarcaRepository } from '../../compartido/data/sharepoint/MarcaRepository';
import { SharePointDepartamentoRepository } from '../../compartido/data/sharepoint/SharePointDepartamentoRepository';
import { SharePointPanelRepository } from '../../compartido/data/sharepoint/SharePointPanelRepository';
import type { ConexionSgiRetail } from '../../compartido/ReportsPBI/SgiRetail/sgiretailDashboard';
import { PortalEnModal } from '../../compartido/ui/PortalEnModal';

export interface IPortalBiWebPartProps {
  titulo: string;
  /**
   * De donde sale el catalogo de informes. Se cambia sin volver a desplegar.
   *
   * 'api'        el servicio lee Dataverse con su identidad de servicio. Es el
   *              unico que vale para toda la plantilla: nadie necesita licencia
   *              de Power Apps. Es el valor por defecto.
   * 'dataverse'  lectura directa con el token de cada persona. Solo sirve si
   *              TODO el que abra el portal tiene licencia de Power Apps.
   * 'sharepoint' la lista de siempre. La via de vuelta si el servicio cae.
   */
  origenDatos: 'api' | 'sharepoint' | 'dataverse';
  /** Entorno de Dataverse, solo para el origen 'dataverse'. */
  urlDataverse: string;
  /** Base del servicio del catalogo, sin barra final y sin /api. */
  urlApi: string;
  /** App ID URI de la app registration que expone el servicio. */
  appIdApi: string;
  /**
   * API de los informes de SgiRetail (Function `lc-portalbi-sgiretail`), sin
   * barra final y sin /api. Vacio = las vistas de Retail no tienen datos.
   */
  urlApiSgiRetail: string;
  /** App ID URI de `lc-portalbi-sgiretail-api`: la audiencia que valida Easy Auth. */
  appIdApiSgiRetail: string;
  nombreLista: string;
  nombreListaDepartamentos: string;
  /** Sitio donde viven las listas. Vacio = URL_SITIO_PORTAL. */
  urlSitio: string;
  grupoAdministradores: string;
  departamentoPorDefecto: string;
  mostrarAdministracion: boolean;
  /** 'inline' ocupa la pagina; 'boton' abre el portal en un modal. */
  modo: 'inline' | 'boton';
  textoBoton: string;
}

// Solo 400 y 700: son los dos pesos del sistema de marca y los unicos que usan
// los tokens de --display a --helper-text-01.
const FUENTE_MANROPE = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;700&display=swap';

/**
 * Fase 2. El web part no duplica interfaz: monta <PortalBI /> de /src y le
 * inyecta el repositorio de SharePoint. Cambiar de Excel a la lista es cambiar
 * esta linea, no los componentes.
 */
export default class PortalBiWebPart extends BaseClientSideWebPart<IPortalBiWebPartProps> {
  private servicios?: ServiciosPortal;
  private claveServicios = '';
  private marca?: MarcaRepository;

  protected onInit(): Promise<void> {
    // Manrope: si el tenant bloquea Google Fonts, sustituye esta carga por el
    // paquete @fontsource-variable/manrope empaquetado en la solucion.
    SPComponentLoader.loadCss(FUENTE_MANROPE);
    return super.onInit();
  }

  /**
   * Aqui, y solo aqui, se decide de donde salen datos e identidad en la
   * intranet. La interfaz es exactamente la misma que corre en local.
   *
   * Memoizado porque SPFx llama a render() en cada cambio del panel de
   * propiedades: sin esto, cada pulsacion de tecla crea un SPFI nuevo y
   * dispara una relectura completa de la lista.
   */
  private obtenerServicios(): ServiciosPortal {
    const { nombreLista, nombreListaDepartamentos, grupoAdministradores, urlSitio } = this.properties;
    const { origenDatos, urlDataverse, urlApi, appIdApi, urlApiSgiRetail, appIdApiSgiRetail } = this.properties;
    const clave = [
      nombreLista,
      nombreListaDepartamentos,
      grupoAdministradores,
      urlSitio,
      origenDatos,
      urlDataverse,
      urlApi,
      appIdApi,
      urlApiSgiRetail,
      appIdApiSgiRetail,
    ].join('|');
    if (this.servicios && this.claveServicios === clave) return this.servicios;

    const sitio = urlSitio || URL_SITIO_PORTAL;
    this.servicios = {
      paneles: this.repositorioDePaneles(sitio),
      departamentos: new SharePointDepartamentoRepository(
        this.context,
        nombreListaDepartamentos || undefined,
        sitio,
      ),
      identidad: new IdentidadSharePoint(this.context, grupoAdministradores || undefined),
      sgiretail: this.conexionSgiRetail(),
    };
    this.claveServicios = clave;
    return this.servicios;
  }

  /**
   * El unico sitio del proyecto donde se decide de donde salen los informes.
   *
   * El origen 'api' sin configurar NO cae en otro origen en silencio: serviria
   * un catalogo distinto del que se cree que se esta viendo. Se lanza, y el
   * mensaje dice que falta rellenar.
   */
  private repositorioDePaneles(sitio: string) {
    const { origenDatos, urlDataverse, urlApi, appIdApi } = this.properties;

    if (origenDatos === 'dataverse') {
      return new DataversePanelRepository(this.context, urlDataverse || URL_DATAVERSE);
    }
    if (origenDatos === 'sharepoint') {
      return new SharePointPanelRepository(this.context, this.properties.nombreLista || undefined, sitio);
    }
    if (!urlApi.trim() || !appIdApi.trim()) {
      throw new Error(
        'Falta configurar el servicio del catálogo: edita la página, abre las propiedades del ' +
          'web part y rellena «URL del servicio» y «App ID URI del servicio».',
      );
    }
    if (!/^https:\/\//i.test(urlApi.trim())) {
      // Un http:// fallaria igual, pero con un error de contenido mixto en la
      // consola que no señala a la configuracion.
      throw new Error(`La URL del servicio tiene que empezar por https:// (tiene «${urlApi}»).`);
    }
    return new ApiPanelRepository(this.context, urlApi.trim(), appIdApi.trim());
  }

  /**
   * Conexion a la API de SgiRetail con el token de Entra de quien abre el
   * portal. Easy Auth valida ese token; sin el, la API responde 401.
   *
   * El cliente se pide una vez y se reutiliza: AadHttpClient cachea y renueva
   * el token por su cuenta. Requiere el permiso de package-solution.json
   * aprobado en Administracion de SharePoint -> Acceso a API.
   */
  private conexionSgiRetail(): ConexionSgiRetail | undefined {
    const base = (this.properties.urlApiSgiRetail || '').trim().replace(/\/$/, '');
    const audiencia = (this.properties.appIdApiSgiRetail || '').trim();
    if (!base || !audiencia) return undefined;
    if (!/^https:\/\//i.test(base)) {
      throw new Error(`La URL de la API de SgiRetail tiene que empezar por https:// (tiene «${base}»).`);
    }
    let cliente: Promise<AadHttpClient> | undefined;
    return {
      base,
      pedir: async (url, init) => {
        // El catch borra la cache: sin el, una promesa RECHAZADA se queda
        // guardada aqui y toda llamada posterior espera a ese mismo rechazo.
        // El sintoma es «Token request previously failed» en todos los
        // paneles, repetido para siempre, tapando el motivo del primer fallo.
        // ApiPanelRepository.obtenerCliente() hace lo mismo, y por lo mismo.
        if (!cliente) {
          cliente = this.context.aadHttpClientFactory.getClient(audiencia).catch((error: unknown) => {
            cliente = undefined;
            throw new Error(
              `No se ha podido obtener un token para «${audiencia}». Comprueba que el permiso ` +
                'de API está aprobado en Administración de SharePoint → Avanzado → Acceso a API, ' +
                `y que el App ID URI coincide. Detalle: ${String(error)}`,
            );
          });
        }
        const respuesta = await (await cliente).fetch(url, AadHttpClient.configurations.v1, init);
        // HttpClientResponse envuelve la Response nativa: el cliente solo usa
        // status, ok y json(), que tiene igual.
        return respuesta as unknown as Response;
      },
    };
  }

  /**
   * La pagina del portal se ve SIN el cromo de SharePoint.
   *
   * `env=WebView` quita la cabecera de suite y la navegacion del sitio. El
   * enlace que se reparte ya lo lleva, pero quien llega por favoritos, por el
   * historial o desde el propio SharePoint cae en la pagina con el cromo
   * puesto, que es justo lo que no queremos que vea nadie. Asi que si falta, se
   * pone y se recarga.
   *
   * Tres guardas, y ninguna sobra:
   *  - solo en modo lectura: en edicion hace falta el cromo para poder editar;
   *  - solo en modo 'inline': en modo boton el web part vive en OTRA pagina, y
   *    ahi quitarle el cromo seria estropear la pagina de otro;
   *  - solo si el parametro no esta ya, porque si no es un bucle de recargas.
   *
   * `replace` y no `href`: no deja una entrada en el historial, asi que el
   * boton de atras del navegador sigue llevando a donde el usuario venia.
   */
  private quitarCromoDeSharePoint(): boolean {
    if (this.displayMode !== DisplayMode.Read) return false;
    if (this.properties.modo === 'boton') return false;

    const [clave, valor] = PARAMETRO_SIN_CROMO.split('=');
    const url = new URL(window.location.href);
    if (url.searchParams.get(clave) === valor) return false;

    url.searchParams.set(clave, valor);
    window.location.replace(url.toString());
    return true;
  }

  public render(): void {
    // Si hay que recargar, no se monta nada: la pagina se va a reemplazar.
    if (this.quitarCromoDeSharePoint()) return;

    // Modo boton: no se monta el portal aqui, se abre su propia pagina en un
    // iframe. Ver el comentario de cabecera de PortalEnModal.
    if (this.properties.modo === 'boton') {
      ReactDom.render(
        React.createElement(PortalEnModal, {
          urlPortal: URL_PAGINA_PORTAL,
          etiqueta: this.properties.textoBoton || undefined,
          titulo: this.properties.titulo || undefined,
        }),
        this.domElement,
      );
      return;
    }

    // Estable entre renders: si cambiara de identidad, el proveedor de tema
    // releeria la lista de marca en cada cambio del panel de propiedades.
    if (!this.marca) this.marca = new MarcaRepository(this.context);

    const elemento = React.createElement(PortalBI, {
      servicios: this.obtenerServicios(),
      marca: this.marca,
      titulo: this.properties.titulo || 'Portal BI',
      departamentoPorDefecto: this.properties.departamentoPorDefecto || undefined,
      grupoAdministradores: this.properties.grupoAdministradores || undefined,
      mostrarAdministracion: this.properties.mostrarAdministracion !== false,
    });

    ReactDom.render(elemento, this.domElement);
  }

  protected onDispose(): void {
    ReactDom.unmountComponentAtNode(this.domElement);
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [
        {
          header: { description: strings.PropiedadesDescripcion },
          groups: [
            {
              groupName: strings.GrupoBasico,
              groupFields: [
                PropertyPaneTextField('titulo', { label: strings.EtiquetaTitulo }),
                PropertyPaneChoiceGroup('origenDatos', {
                  label: strings.EtiquetaOrigen,
                  options: [
                    { key: 'api', text: strings.OrigenApi },
                    { key: 'sharepoint', text: strings.OrigenSharePoint },
                    { key: 'dataverse', text: strings.OrigenDataverse },
                  ],
                }),
                PropertyPaneTextField('urlApi', {
                  label: strings.EtiquetaUrlApi,
                  description: strings.AyudaUrlApi,
                  disabled: this.properties.origenDatos !== 'api',
                }),
                PropertyPaneTextField('appIdApi', {
                  label: strings.EtiquetaAppIdApi,
                  description: strings.AyudaAppIdApi,
                  disabled: this.properties.origenDatos !== 'api',
                }),
                PropertyPaneTextField('urlApiSgiRetail', {
                  label: strings.EtiquetaUrlApiSgiRetail,
                  description: strings.AyudaUrlApiSgiRetail,
                }),
                PropertyPaneTextField('appIdApiSgiRetail', {
                  label: strings.EtiquetaAppIdApiSgiRetail,
                  description: strings.AyudaAppIdApiSgiRetail,
                }),
                PropertyPaneTextField('urlDataverse', {
                  label: strings.EtiquetaUrlDataverse,
                  description: strings.AyudaUrlDataverse,
                  disabled: this.properties.origenDatos !== 'dataverse',
                }),
                PropertyPaneChoiceGroup('modo', {
                  label: strings.EtiquetaModo,
                  options: [
                    { key: 'inline', text: strings.ModoInline },
                    { key: 'boton', text: strings.ModoBoton },
                  ],
                }),
                PropertyPaneTextField('textoBoton', {
                  label: strings.EtiquetaTextoBoton,
                  description: strings.AyudaModo,
                }),
                PropertyPaneTextField('nombreLista', {
                  label: strings.EtiquetaLista,
                  disabled: this.properties.origenDatos === 'dataverse',
                }),
                PropertyPaneTextField('nombreListaDepartamentos', {
                  label: strings.EtiquetaListaAreas,
                }),
                PropertyPaneTextField('urlSitio', {
                  label: strings.EtiquetaUrlSitio,
                  description: strings.AyudaUrlSitio,
                }),
                PropertyPaneTextField('grupoAdministradores', {
                  label: strings.EtiquetaGrupoAdmin,
                  description: strings.AyudaGrupoAdmin,
                }),
                PropertyPaneTextField('departamentoPorDefecto', {
                  label: strings.EtiquetaDepartamento,
                  description: strings.AyudaDepartamento,
                }),
                PropertyPaneCheckbox('mostrarAdministracion', {
                  text: strings.EtiquetaAdministracion,
                }),
              ],
            },
          ],
        },
      ],
    };
  }
}
