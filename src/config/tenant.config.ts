/**
 * Tenant de Lola Casademunt. Va en config, no por fila: las 9 filas del export
 * repiten el mismo ctid.
 */
export const TENANT_ID = '52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70';

/**
 * Sitio donde viven las listas del portal. Los repositorios lo usan como URL
 * absoluta en spfi(), porque spfi() sin argumento resuelve al web actual: sin
 * esto, el web part solo funcionaria en su propio sitio.
 */
export const URL_SITIO_PORTAL = 'https://lolacasademunt.sharepoint.com/sites/PortalBI';

/**
 * Página del portal. La abre el botón que lo muestra en un modal, y es el
 * enlace que se reparte.
 *
 * `env=WebView` quita la cabecera de suite y la navegación de SharePoint, así
 * que el portal ocupa la pantalla entera. Es el mismo parámetro con el que se
 * publica el portal de Retail de la intranet.
 */
export const PARAMETRO_SIN_CROMO = 'env=WebView';
export const URL_PAGINA_PORTAL = `${URL_SITIO_PORTAL}/SitePages/Home.aspx?${PARAMETRO_SIN_CROMO}`;

/** Nombre por defecto de la lista de SharePoint (fase 2). */
export const NOMBRE_LISTA = 'Paneles PowerBi LolaCasademunt';

/** Nombre por defecto de la lista de ajustes de área (fase 2). */
export const NOMBRE_LISTA_DEPARTAMENTOS = 'Departamentos BI';

/**
 * Colores corporativos. Vive en el sitio raíz porque todo el mundo tiene
 * lectura ahí y así el mismo origen sirve a cualquier sitio del tenant.
 * Ver docs/marca.md.
 */
export const URL_SITIO_MARCA = 'https://lolacasademunt.sharepoint.com';
export const NOMBRE_LISTA_MARCA = 'Marca LC';

/**
 * Entorno de Dataverse donde vive el catálogo de informes (tabla dig_informe).
 *
 * Hoy apunta a coDEV, que es un entorno de tipo Developer: solo entra su
 * propietario. Al pasar a producción cambia esta URL, que es también una
 * propiedad del web part para no tener que recompilar.
 */
export const URL_DATAVERSE = 'https://orgf0181714.crm4.dynamics.com';

/**
 * Grupo de SharePoint cuyos miembros entran en Administración.
 * Se puede cambiar desde las propiedades del web part.
 */
export const GRUPO_ADMINISTRADORES = 'BI-Administradores';
