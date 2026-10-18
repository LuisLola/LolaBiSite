import { Version } from '@microsoft/sp-core-library';
import { SPComponentLoader } from '@microsoft/sp-loader';
import {
  IPropertyPaneConfiguration,
  PropertyPaneCheckbox,
  PropertyPaneChoiceGroup,
  PropertyPaneTextField,
} from '@microsoft/sp-property-pane';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import * as React from 'react';
import * as ReactDom from 'react-dom';
import * as strings from 'PortalBiWebPartStrings';

import { PortalBI } from '../../compartido/app/PortalBI';
import {
  URL_DATAVERSE,
  URL_PAGINA_PORTAL,
  URL_SITIO_PORTAL,
} from '../../compartido/config/tenant.config';
import type { ServiciosPortal } from '../../compartido/data/ServiciosProvider';
import { DataversePanelRepository } from '../../compartido/data/dataverse/DataversePanelRepository';
import { IdentidadSharePoint } from '../../compartido/data/sharepoint/IdentidadSharePoint';
import { MarcaRepository } from '../../compartido/data/sharepoint/MarcaRepository';
import { SharePointDepartamentoRepository } from '../../compartido/data/sharepoint/SharePointDepartamentoRepository';
import { SharePointPanelRepository } from '../../compartido/data/sharepoint/SharePointPanelRepository';
import { PortalEnModal } from '../../compartido/ui/PortalEnModal';

export interface IPortalBiWebPartProps {
  titulo: string;
  /**
   * De donde sale el catalogo de informes.
   *
   * 'dataverse' es lo nuevo: la tabla dig_informe, con el area del organigrama.
   * 'sharepoint' sigue leyendo la lista de siempre, y es la via de vuelta si
   * algo falla: se cambia esta propiedad, sin volver a desplegar.
   */
  origenDatos: 'sharepoint' | 'dataverse';
  /** Entorno de Dataverse. Vacio = URL_DATAVERSE (coDEV). */
  urlDataverse: string;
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
    const { origenDatos, urlDataverse } = this.properties;
    const clave = [
      nombreLista,
      nombreListaDepartamentos,
      grupoAdministradores,
      urlSitio,
      origenDatos,
      urlDataverse,
    ].join('|');
    if (this.servicios && this.claveServicios === clave) return this.servicios;

    const sitio = urlSitio || URL_SITIO_PORTAL;
    this.servicios = {
      paneles:
        origenDatos === 'dataverse'
          ? new DataversePanelRepository(this.context, urlDataverse || URL_DATAVERSE)
          : new SharePointPanelRepository(this.context, nombreLista || undefined, sitio),
      departamentos: new SharePointDepartamentoRepository(
        this.context,
        nombreListaDepartamentos || undefined,
        sitio,
      ),
      identidad: new IdentidadSharePoint(this.context, grupoAdministradores || undefined),
    };
    this.claveServicios = clave;
    return this.servicios;
  }

  public render(): void {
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
                    { key: 'dataverse', text: strings.OrigenDataverse },
                    { key: 'sharepoint', text: strings.OrigenSharePoint },
                  ],
                }),
                PropertyPaneTextField('urlDataverse', {
                  label: strings.EtiquetaUrlDataverse,
                  description: strings.AyudaUrlDataverse,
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
