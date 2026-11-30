# Despliegue en la intranet de SharePoint

> Para poner el portal en manos de la empresa, empieza por
> **[puesta-en-produccion.md](puesta-en-produccion.md)**: va en orden y dice qué
> comprobar en cada paso. Este documento es la referencia técnica de debajo.

El portal vive en su propio sitio, `/sites/PortalBI`, y lee sus datos de dos
listas de ese sitio. Se publica como **web part de SPFx** y se puede montar de
tres formas con el mismo paquete:

- **incrustado** en una página del sitio del portal (lo normal),
- como **botón que abre el portal en una ventana**, dentro de cualquier página,
- como **botón global** en la barra superior de todos los sitios del tenant
  (extensión de tipo Application Customizer).

La interfaz es la misma que se ve en local: `/spfx` no duplica ni un componente,
solo monta `<PortalBI />` de `/src` y le inyecta los repositorios de SharePoint.

## 0. Antes de empezar

| Requisito | Valor |
|---|---|
| Node.js | v22 LTS (`>=22.14.0 <23.0.0`) para `/spfx`, igual que el repo de la intranet |
| Heft | `npm i -g @rushstack/heft` (opcional: también está en el proyecto) |
| PowerShell | 7 con el módulo `PnP.PowerShell` |
| Permisos | Administrador de SharePoint (`serviceaccountm365@lolacasademunt.com`) |

`/spfx` usa **SPFx 1.22.1 con la cadena Heft**, no gulp: `gulp bundle --ship` no
existe en este proyecto. Es la misma versión y el mismo toolchain que
`lola-intranet/spfx-home`, a propósito.

El proyecto raíz (Vite) corre con cualquier Node moderno. Si tu Node por defecto
es otro, `fnm` sirve para cambiar solo en esa terminal:

```powershell
fnm env --shell power-shell | Out-String | Invoke-Expression
fnm use 22.19.0
```

## 1. Aprovisionar sitio y listas

Todo está en scripts idempotentes: **[scripts/pnp/](../scripts/pnp/)**. Lee su
[README](../scripts/pnp/README.md), que incluye el paso previo de registrar la
app de PnP PowerShell (sin eso, `Connect-PnPOnline -Interactive` falla).

```powershell
cd scripts\pnp
.\1-Aprovisionar-Sitio.ps1          # Communication site + las 2 listas + permisos
.\2-Migrar-Paneles.ps1 -Simular     # revisar
.\2-Migrar-Paneles.ps1              # copiar los paneles desde /sites/Operaciones
```

Las dos listas que crea:

| Lista | Para qué |
|---|---|
| `Paneles PowerBi LolaCasademunt` | Un panel por fila. 12 columnas, contrato en `src/data/excel/columnas.ts` |
| `Departamentos BI` | Lo que ata cada departamento con su grupo de SharePoint. Contrato en `src/data/sharepoint/SharePointDepartamentoRepository.ts` |

**Los nombres internos de columna son lo que más se rompe.** SharePoint los
congela al crear el campo y los deriva del nombre visible (un espacio pasa a
`_x0020_`); renombrar después no los cambia, y el síntoma de equivocarse no es un
error sino una columna vacía en todas las filas. Por eso los scripts los crean
con XML explícito y validan al final. Si esa validación falla, no sigas.

La lista de `/sites/Operaciones` **no se toca**: el script de migración solo lee.
Qué hacer con ella después (dejarla, ponerla en solo lectura, dejar un enlace al
portal nuevo) es una decisión aparte.

## 2. Los grupos de SharePoint y los permisos de API

Quién ve qué lo deciden los **grupos del sitio del portal**, no equipos de Teams
ni grupos de Microsoft 365. El portal lee `currentUser.groups` del sitio y
compara con lo que cada área tiene guardado en `Departamentos BI`.

`1-Aprovisionar-Sitio.ps1` crea `BI-Administradores` (con permiso de Edición) y
un grupo vacío por área: `BI-Multimarca`, `BI-RetailGeneral`,
`BI-OperacionesSistemas`. Meter a la gente dentro se hace en Configuración del
sitio → Permisos; el portal solo lee la pertenencia, nunca la cambia.

Para añadir administradores desde el propio script:

```powershell
.-Aprovisionar-Sitio.ps1 -Administradores 'luisdiaz@lolacasademunt.com'
```

**Cerrado por defecto**: un área sin grupo elegido en `#/admin/accesos` no la ve
nadie salvo los administradores. La pantalla lo marca con «Sin grupo: no lo ve
nadie».

Permisos de API que hay que aprobar en el catálogo de aplicaciones, declarados
en `spfx/config/package-solution.json` y aprobados por `3-Desplegar-App.ps1`:

| Permiso | Para qué | Si falta |
|---|---|---|
| `LCH-Portal-BI-Api / Catalogo.ReadWrite` | Hablar con el servicio del catálogo | **El portal no arranca** con el origen `api`, que es el de por defecto |
| `Microsoft Graph / User.Read.All` | El selector de personas (responsable de área) | Solo falla ese buscador |
| `Dataverse / user_impersonation` | Leer `dig_informe` con origen `dataverse` | El portal sale vacío **solo con ese origen** |

Comprobar con:

```powershell
Get-PnPTenantServicePrincipalPermissionGrants
```

Y un aviso que conviene tener claro: los repositorios leen con el contexto del
usuario, así que **todo el que use el portal necesita lectura en la lista
completa** y puede ver todas las filas entrando a `/Lists/`. El filtrado por
grupo es de interfaz; el permiso real sobre los datos lo aplica Power BI al
cargar cada panel.

## 3. El área de trabajo de cada área

Esto **no** afecta al enlace principal: tarjetas y tablas abren con la `Url Panel`
de la lista, que ya funciona. Afecta solo al botón secundario «Abrir en Power BI»
y al aviso de calidad «falta área de trabajo».

Se rellena desde la propia aplicación: **Administración → Accesos**, columna
`WorkspaceId` del área. Abre el informe en Power BI y copia el GUID que aparece
tras `/groups/` en la barra de direcciones.

Con el `workspaceId` relleno se enlaza directo:

```
https://app.powerbi.com/groups/{workspaceId}/reports/{reportId}/{pageName}?ctid={tenant}
```

Sin él se abre por el resolutor, que funciona igual pero da un salto de más:

```
https://app.powerbi.com/Redirect?action=OpenReport&reportObjectId={reportId}&ctid={tenant}&reportPage={pageName}
```

Ojo: `https://app.powerbi.com/reports/{reportId}/{pageName}` **no** es una ruta
válida del servicio; da error. No la uses en `UrlDirecta`.

`src/config/workspaces.config.ts` sigue existiendo, pero solo como excepción para
un informe que viva fuera del área de su departamento. Lo normal es dejarlo
vacío: un departamento, un área.

## 4. Empaquetar y desplegar

```powershell
cd spfx
npm install
npm run build     # heft test --clean --production && heft package-solution --production
```

Sale `spfx/sharepoint/solution/portal-bi.sppkg`. Luego:

```powershell
cd ..\scripts\pnp
.\3-Desplegar-App.ps1 -ConfigurarPagina
```

Ese script sube el paquete con `Add-PnPApp -Scope Tenant -Publish
-SkipFeatureDeployment`, aprueba los permisos de Graph y, con
`-ConfigurarPagina`, publica la home del portal con el web part ya configurado.

**No hace falta `Install-PnPApp`**: con `skipFeatureDeployment: true` la app queda
disponible en todos los sitios al publicarla, e instalarla daría error.

Al publicar también se crea la fila del botón global en la lista **Tenant Wide
Extensions** del catálogo (`spfx/sharepoint/assets/ClientSideInstance.xml`). Desde
ahí se puede desactivar el botón sin volver a desplegar.

Cada vez que cambien los assets de la solución hay que **subir la versión** de
`spfx/config/package-solution.json`, o el catálogo puede seguir sirviendo el XML
viejo.

## 5. Colocar el portal en una página

1. Ve a la página donde deba vivir el portal.
2. **Editar** → `+` → busca **Portal BI** (grupo «Avanzado»).
3. En el panel de propiedades:
   - **Título**: lo que se lee en la barra y en el héroe.
   - **Cómo se muestra**: *Incrustado en la página* o *Botón que abre una ventana*.
   - **Lista de paneles** y **Lista de áreas**: normalmente los valores por defecto.
   - **Sitio de las listas**: vacío = `/sites/PortalBI`. **Rellénalo si pones el
     web part en otro sitio**, o buscará las listas en el sitio equivocado.
   - **Departamento por defecto**: preselección al crear un panel.
   - **Mostrar la pantalla de administración**: desmárcalo en la página que ven
     todos y publica una segunda página solo para el equipo de BI.
4. **Publicar**.

Incrustado, el portal ocupa el ancho de la zona donde se coloque; para que se vea
como en el diseño, usa una sección de **una columna a ancho completo**.

### El botón global

La extensión pone un botón «Paneles BI» en la barra superior de cualquier sitio
del tenant, y se auto-inhibe en el propio sitio del portal. Se configura desde la
lista **Tenant Wide Extensions** del catálogo (propiedades `urlPortal` y
`etiqueta`).

### En Teams

La vía sin código es una pestaña de tipo **Sitio web** apuntando a
`https://lolacasademunt.sharepoint.com/sites/PortalBI/SitePages/Home.aspx`.
Publicar la app SPFx como pestaña de Teams (`TeamsTab` en `supportedHosts`)
requiere además dos iconos PNG con el GUID del web part y sincronizar la solución
a Teams; no está hecho.

## 6. Probar sin empaquetar

```powershell
cd spfx
npm start          # heft start --clean
```

y abre el workbench **del sitio del portal**:
`https://lolacasademunt.sharepoint.com/sites/PortalBI/_layouts/15/workbench.aspx`
(ya es el `initialPage` de `spfx/config/serve.json`). El workbench de SharePoint,
no el local, es el único que da contexto real de la lista.

Para probar el botón global sobre una página real, sin desplegar:

```
https://…/sites/Operaciones/SitePages/Home.aspx?loadSPFX=true&debugManifestsFile=https://localhost:4321/temp/build/manifests.js&customActions={"65d56318-40c5-429b-a467-78d63e071bb6":{"location":"ClientSideExtension.ApplicationCustomizer","properties":{"urlPortal":"https://lolacasademunt.sharepoint.com/sites/PortalBI/SitePages/Home.aspx"}}}
```

La comprobación importante ahí no es que salga el botón, es que **la página
anfitriona no cambie de aspecto**: eso demuestra que el CSS del portal no se
escapa.

## Carga masiva de paneles

Es `scripts/pnp/2-Migrar-Paneles.ps1`. El botón «Importar Excel» de la pantalla de
administración solo aparece en el modo local: el repositorio de SharePoint no
implementa `reemplazarTodo` a propósito, porque «importar un Excel encima de una
lista viva» es un borrado masivo sin vuelta atrás, y el script hace el mismo
trabajo siendo idempotente, con `-Simular` y sin borrar nada.

## Colores corporativos

Están en una lista aparte y se cambian sin recompilar. Ver **[docs/marca.md](marca.md)**.

## Detalles de integración que conviene conocer

- **`spfx/src/compartido` es un enlace a `/src`.** La cadena Heft fija `rootDir`
  al `src` del proyecto de SPFx y el plugin de sass **solo escanea esa carpeta**:
  con el código compartido fuera, sus `*.module.css` no reciben tipos ni se
  compilan, y el emit se descoloca a `lib/spfx/src/…` rompiendo los entrypoints
  de `config.json`. El enlace lo resuelve sin duplicar código: se edita `/src` y
  lo ven los dos builds. Lo crea `npm install` (postinstall) o `npm run enlazar`,
  y está en `.gitignore`. Por eso `tsconfig.json` necesita
  `preserveSymlinks: true`.
- **CSS Modules.** La interfaz usa `.module.css`, y la cadena Heft los procesa de
  serie: el rig declara `fileExtensions: ['.sass','.scss','.css']` y genera los
  tipos. Los ficheros que **no** son módulos llevan el sufijo `.global.css`
  (`src/ui/tokens.global.css`, `src/ui/base.global.css`). Ninguna regla de
  webpack a mano.
- **Dos copias de los tipos de React.** La raíz trae `@types/react` 18 (Vite) y
  `/spfx` la 17 (SPFx). Los ficheros compartidos resolverían hacia arriba y
  cogerían la 18, con cientos de errores falsos de `ReactNode`. `tsconfig.json`
  fija la 17 con `paths`.
- **JSX automático.** `/src` no escribe `import React`; el rig compila con JSX
  clásico, así que `tsconfig.json` pone `jsx: react-jsx` (React 17 ya trae
  `react/jsx-runtime`). También sube `target` a `es2019`: el rig apunta a `es5` y
  el código compartido usa `Object.entries`, `Promise.finally`, iteración de
  `Map`/`Set` y `\p{…}` en expresiones regulares.
- **El CSS va scopeado.** `src/ui/base.global.css` y `src/ui/tokens.global.css` cuelgan todo
  de `.portalBiRaiz` / `.portalBiTokens`. Dentro de SPFx, `style-loader` inyecta
  ese CSS en el `<head>` de la página anfitriona: un selector de elemento suelto
  (`body`, `a`, `ul`, `h1`) repintaría la página de SharePoint entera. No añadas
  selectores globales.
- **Los overlays van a `document.body`.** El modal y el buscador (Ctrl+K) usan
  `createPortal` con `z-index` por encima del millón, porque el cromo de
  SharePoint llega hasta ahí. El envoltorio lleva `portalBiTokens` para no perder
  las variables del tema.
- **React 17.** SPFx 1.20 va con React 17, así que el código compartido evita a
  propósito las novedades de React 18 (`useId`, `createRoot`) y no usa ninguna
  librería de estado que exija 18.
- **Roboto Flex.** El web part la carga con `SPComponentLoader.loadCss` desde
  Google Fonts. Si el tenant lo bloquea, instala `@fontsource-variable/roboto-flex`
  en `/spfx` e impórtalo en `PortalBiWebPart.ts`.
- **Rutas.** Se usa `HashRouter` porque dentro de una página de SharePoint no se
  controla la URL del navegador. Las rutas quedan como
  `…/pagina.aspx#/departamento/multimarca`.
- **El modal es un iframe.** El botón no monta el portal en la página anfitriona:
  abre su propia página en un `<iframe>`. Así no hay CSS que se escape, no hay dos
  `HashRouter` peleándose por la URL y el bundle del botón no lleva el portal
  dentro (se descarga en todas las páginas del tenant).
- **`ExcelPanelRepository` no viaja.** Está excluido del `tsconfig` de `/spfx`,
  igual que `main.tsx`: SheetJS solo se empaqueta en la aplicación local.
- **Los servicios se eligen en `render()`.** El web part construye
  `SharePointPanelRepository`, `SharePointDepartamentoRepository`,
  `IdentidadSharePoint` y `MarcaRepository`, y se los pasa a
  `<PortalBI servicios={…} />`. Es el único sitio del proyecto donde se decide la
  fase. Están memoizados porque SPFx llama a `render()` en cada tecla del panel
  de propiedades.
- **`spfi(urlSitio)`, no `spfi()`.** `spfi()` sin argumento resuelve al sitio
  actual, así que el web part fuera de `/sites/PortalBI` buscaría las listas donde
  no están.
- **Sin MSAL.** Graph se llama con `context.msGraphClientFactory`, que ya viene
  autenticado por SPFx.
