define([], function () {
  return {
    PropiedadesDescripcion: 'Ajustes del portal de paneles de Power BI.',
    GrupoBasico: 'General',
    EtiquetaTitulo: 'Título',
    EtiquetaOrigen: 'De dónde salen los informes',
    OrigenApi: 'Servicio del catálogo (recomendado)',
    OrigenDataverse: 'Dataverse directo (exige licencia por persona)',
    OrigenSharePoint: 'Lista de SharePoint',
    EtiquetaUrlApi: 'URL del servicio',
    AyudaUrlApi: 'Sin la barra final y sin /api. Ej.: https://func-lch-bi.azurewebsites.net',
    EtiquetaAppIdApi: 'App ID URI del servicio',
    AyudaAppIdApi:
      'El mismo valor que el "resource" de webApiPermissionRequests. El permiso tiene que ' +
      'estar aprobado en Administración de SharePoint → Avanzado → Acceso a API.',
    EtiquetaUrlApiSgiRetail: 'URL de la API de Retail (SgiRetail)',
    AyudaUrlApiSgiRetail: 'Sin la barra final y sin /api. Ej.: https://lc-portalbi-sgiretail.azurewebsites.net',
    EtiquetaAppIdApiSgiRetail: 'App ID URI de la API de Retail',
    AyudaAppIdApiSgiRetail:
      'La audiencia de Easy Auth (api://…). Tiene que estar aprobada en Administración de SharePoint → Acceso a API.',
    EtiquetaUrlDataverse: 'Entorno de Dataverse',
    AyudaUrlDataverse: 'URL de la organización. Vacío = el que viene en el paquete.',
    EtiquetaLista: 'Lista de paneles',
    EtiquetaListaAreas: 'Lista de áreas',
    EtiquetaUrlSitio: 'Sitio de las listas',
    AyudaUrlSitio: 'URL del sitio donde viven las listas. Vacío = el sitio del portal.',
    EtiquetaModo: 'Cómo se muestra',
    AyudaModo: 'Incrustado ocupa la página. Botón abre el portal en una ventana.',
    ModoInline: 'Incrustado en la página',
    ModoBoton: 'Botón que abre una ventana',
    EtiquetaTextoBoton: 'Texto del botón',
    EtiquetaGrupoAdmin: 'Equipo de administración',
    AyudaGrupoAdmin: 'Sus miembros ven la pantalla de administración.',
    EtiquetaDepartamento: 'Departamento por defecto',
    AyudaDepartamento: 'Se preselecciona al crear un panel. Vacío = ninguno.',
    EtiquetaAdministracion: 'Mostrar la pantalla de administración',
  };
});
