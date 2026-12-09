# Portal BI · Lola Casademunt

Portal de administración y consulta de los paneles de Power BI de la casa,
organizado por departamento. En local los datos salen de un Excel; en la
intranet, de la lista `Paneles PowerBi LolaCasademunt` del sitio
`/sites/PortalBI`, sin tocar un solo componente.

```bash
npm install
npm run dev        # http://localhost:5173 · sin credenciales, sin red
npm run build      # tsc -b && vite build
npm test           # pruebas de dominio y del sistema de tema
npm run typecheck
```

Para el sitio, las listas y el despliegue: **[docs/despliegue.md](docs/despliegue.md)**
y los scripts de **[scripts/pnp/](scripts/pnp/)**. Para los colores
corporativos: **[docs/marca.md](docs/marca.md)**.

## Cómo está montado

```
/src            interfaz, dominio y capa de datos (código compartido)
  /app          raiz <PortalBI />, rutas y configuración del portal
  /catalogo     catálogo de paneles React: área, ruta, modelo y quién los ve
  /components   piezas usadas por varias pantallas
  /config       departamentos, áreas de trabajo y tenant
  /data         repositorios e identidad: interfaz + implementación local + SharePoint
  /domain       tipos, parseo de URLs, orden, agrupación e higiene de datos
  /hooks        estado de servidor, acceso por equipo y «mis paneles»
  /layout       barra superior y armazón de página
  /pages        Portada · Departamento · Administración · Accesos · Pantallas · Buscador
  /ReportsPBI   páginas de Power BI migradas a React, por modelo (ver su README)
  /tema         tokens editables, saneado y aplicación del tema
  /ui           primitivos y tokens del sistema visual; /ui/marca, leopardo y logo
/api            Azure Function que lee los modelos de Power BI (ver api/README.md)
/spfx           web part de SPFx + botón global, montan <PortalBI /> con datos de SharePoint
/scripts/pnp    aprovisionamiento del sitio, las listas, el despliegue y la marca
/docs           despliegue.md · marca.md · pantallas-raspberry.md · puesta-en-produccion.md · informes-a-migrar.md
```

### Las dos fases, una sola interfaz

Toda la aplicación habla con estas tres interfaces y con nada más:

```ts
// src/data/PanelRepository.ts
getPaneles() · getDepartamentos() · createPanel() · updatePanel() · deletePanel()
// src/data/DepartamentoRepository.ts
getAjustes() · guardarAjustes()
// src/data/identidad/ProveedorIdentidad.ts
getUsuarioActual() · buscarGrupos() · getMiembros()
```

El arranque decide qué implementación entra (`ServiciosPortal`); ningún
componente pregunta nunca dónde está corriendo.

| | Fase 1 (hoy) | Fase 2 (intranet) |
|---|---|---|
| Implementación | `ExcelPanelRepository` | `SharePointPanelRepository` |
| Origen | `src/data/paneles.xlsx` (+ `paneles.json` de respaldo) | Lista de SharePoint vía PnPjs v4 |
| Escritura | memoria + `localStorage` + «Exportar a Excel» | elementos de la lista |
| Autenticación | ninguna | contexto de SPFx (`spfi().using(SPFx(context))`) |
| Quién la elige | `src/main.tsx` | `spfx/src/webparts/portalBi/PortalBiWebPart.ts` |

Cambiar de origen es cambiar la línea que construye el repositorio. `.env`
(`VITE_DATA_SOURCE`) permite forzarlo en local.

## Los datos de hoy

Nueve filas, tres departamentos, **cinco informes**: las nueve entradas no son
nueve informes, son páginas. `Retail-Online` son tres páginas de un mismo
informe, y `Multimarca` tres páginas de otro. El modelo guarda `reportId` y
`pageName` por separado, y la ficha de área agrupa las páginas bajo su informe.

| Departamento | Paneles | Informes |
|---|---|---|
| Multimarca | 4 | 2 |
| Retail-Online | 3 | 1 |
| Logistica | 2 | 2 |

Dos cosas que el portal asume porque los datos son así:

- **`Area de Trabajo` está sucia.** Los valores son «Integrantes de la
  Operaciones» y «Luis Díaz»: un grupo y una persona, no áreas de trabajo de
  Power BI. Se trata como texto informativo, nunca como clave, y administración
  lo marca como dato a limpiar.
- **No se conoce el `workspaceId`.** No afecta al enlace normal, que usa la URL
  de la lista; solo al secundario «Abrir en Power BI», que mientras tanto pasa
  por el resolutor. Se arregla rellenando el `WorkspaceId` de cada área en
  Administración → Accesos (un departamento, un área de trabajo).

## Qué abre cada enlace

Hay dos formas de abrir un panel y el portal usa las dos, a propósito:

| Dónde | URL | Qué se ve |
|---|---|---|
| Tarjetas, tablas, buscador, portada | `Url Panel` de la lista, tal cual (`reportEmbed…autoAuth=true`) | La página sola, limpia, sin el cromo de Power BI |
| «Abrir en Power BI» de la vista de panel y de `/admin` | derivada (ver abajo) | El informe dentro del servicio, con filtros, exportar y suscribirse |
| `<iframe>` del visor del portal (`VisorPanel`, un modal) | `Url Panel` | Igual que la primera, incrustada |
| Tarjetas de los paneles React (portada, menús, buscador) | su ruta del catálogo (`#/stock/red`, `#/comite`…) | El panel hecho en React, con datos de la API; no abre Power BI |

El encargo original pedía que ninguna tarjeta ni tabla enlazara a una URL de
incrustación. **Se cambió a posta** después de comprobar en el navegador que esa
URL abre perfectamente como página independiente: como el portal ya lista cada
página por separado, no hace falta el panel de páginas del servicio, y así el
enlace lleva exactamente a lo que el usuario ha pedido, sin ruido alrededor.
El enlace al portal completo sigue a un clic de distancia.

El enlace derivado (`urlDirectaEfectiva`) sale así:

- con `workspaceId`: `app.powerbi.com/groups/{ws}/reports/{reportId}/{pageName}?ctid=…`
- sin él: `app.powerbi.com/Redirect?action=OpenReport&reportObjectId=…&ctid=…&reportPage=…`,
  el resolutor de Power BI, que busca el informe por su id y redirige.

Lo que **no** existe y da error es `app.powerbi.com/reports/{reportId}/{pageName}`.
No lo pongas en `UrlDirecta`.

## Pantallas

- **Portada** (`#/`): los paneles React del catálogo (`src/catalogo/catalogoReact.ts`)
  agrupados por área, cada uno con su pregunta y sus cifras clave de hoy; debajo,
  lo que aún vive en Power BI. Un fallo en las cifras de una tarjeta solo afecta
  a esa tarjeta.
- **Departamento** (`#/departamento/:slug`): ficha del área y tabla de informes
  con las páginas agrupadas bajo su informe.
- **Visor**: un informe de Power BI se abre en un modal dentro del portal
  (`src/ui/VisorPanel.tsx`), no en otra pestaña.
- **Administración** (`#/admin`): todos los paneles en cualquier estado, con
  filtros, edición en línea, alta y edición en modal con validación, reordenar,
  duplicar, retirar (borrado lógico) e importar/exportar Excel. `#/admin?nuevo=1`
  abre directamente el formulario de alta.
- **Pantallas de la oficina** (`#/admin/pantallas`, desde Administración): se
  componen los rankings animados de las teles de la oficina y se descarga un
  **HTML autónomo** por pantalla para la Raspberry. El fichero lleva los datos
  dentro y no llama a la API, porque la Raspberry no tiene sesión. Cómo montarlo:
  **[docs/pantallas-raspberry.md](docs/pantallas-raspberry.md)**.
- **Buscador global**: `Ctrl/Cmd + K` en cualquier pantalla.

### Paneles React

Las páginas de Power BI migradas a React, por área. Cada una lee de su modelo a
través de la API (`api/`); el detalle de cada vista está en
**[src/ReportsPBI/README.md](src/ReportsPBI/README.md)**. Hoy todos ven todos los
paneles (`puedeVerPanelReact`); el filtro por persona irá en el servidor.

| Área | Ruta | Panel |
|---|---|---|
| Dirección | `#/comite` | Comité de dirección: páginas retail, multimarca, cancelaciones, finanzas y comprobaciones, a una misma fecha de corte |
| Retail y online | `#/desempeno-ventas` | Desempeño de ventas |
| | `#/catalogo-temporada` | Ranking de producto |
| | `#/retail-movil` | Ventas en el móvil |
| | `#/stock/tiendas` | Stock por tienda |
| | `#/stock/centrales/retail` | Stock central para tiendas y online |
| Multimarca | `#/b2b/ranking-productos` | Rankings de producto |
| | `#/b2b/analisis-temporada` · `#/b2b/servicio` · `#/b2b/prevision-mes` | Análisis temporada, servicio por temporada, previsión del mes |
| | `#/b2b/facturado-abierto` | Facturado y abierto |
| | `#/b2b/plan-servicio` | Plan de servicio |
| | `#/b2b/cancelaciones-devoluciones` | Cancelaciones y devoluciones |
| | `#/stock/centrales/b2b` | Stock y compras multimarca, con la cartera |
| Logística | `#/logistica/transportes` · `#/logistica/tiempos` · `#/logistica/transportistas` | Transportes, del pedido a la entrega, transportistas |
| | `#/stock/centrales/logistica` | Stock en almacenes centrales, con la cartera |
| Compras y almacén | `#/compras/pedidos` · `#/compras/entradas` | Pedidos de compra, análisis de entradas |
| | `#/stock/red` | Stock en la red |
| Finanzas | `#/finanzas/resultados` · `#/finanzas/balance` · `#/finanzas/margenes` | Cuenta de resultados, balance, márgenes por canal |

- **Stock**: una foto del stock de ahora. Los centrales tienen tres entradas
  (retail, multimarca, logística), cada una con los almacenes de su
  departamento; multimarca y logística cruzan además la cartera B2B sin servir
  con el stock y con las compras sin entrada.
- **Ranking de producto** (Retail y B2B): un selector cambia entre «Ranking
  único» y «Comparar temporadas» (`?modo=comparar`). `#/comparacion-temporadas`
  redirige ahí.
- **Vista 360** (`#/retail/360`, `#/b2b/360`): no está en el catálogo. Se abre
  desde el **buscador de la cabecera** de los paneles de Retail (producto o
  tienda) y de B2B (artículo, cliente, agente o pedido), y junta en una pantalla
  lo de todos los modelos; cada bloque falla por su cuenta.

## Permisos: un área, un grupo de SharePoint

Cada departamento se ata a un **grupo del sitio del portal**, el mismo mecanismo
con el que se gobierna el resto de la intranet:

```
Departamento "MULTIMARCA"
   └─ grupo de SharePoint  (BI-Multimarca, por su id)  ← decide quién lo ve
```

**Quien no está en el grupo no ve el área.** Ni atenuada, ni con un botón de
pedir acceso: no aparece. Las cifras de la portada, el buscador, la ruta
`#/departamento/…`, «Mis paneles» y el visor se comportan como si no existiera.

**Cerrado por defecto.** Un área sin grupo asignado no la ve nadie salvo los
administradores, y un informe cuyo departamento no está configurado, tampoco.
Antes se veían, para que el portal no pareciera roto mientras no había nada
configurado; con gente real dentro eso es una fuga: basta olvidar un grupo para
que unos informes salgan a toda la empresa. Las reglas están en
`src/domain/acceso.ts` (`puedeVerDepartamento`, `puedeVerPanel`) y tienen test.

Un informe puede llevar además su propio **grupo**, que manda sobre el del área:
sirve para restringirlo a menos gente (márgenes, nóminas) o para abrirlo a otra.
Se configura en `#/admin/accesos`, dentro de cada área, en «Acceso por informe».

Esto es filtrado de interfaz. **El permiso de verdad lo aplica Power BI** al
abrir el informe.

### De dónde sale la identidad

| | Fase 1 (local) | Fase 2 (intranet) |
|---|---|---|
| Implementación | `IdentidadSimulada` | `IdentidadSharePoint` |
| Usuario | selector «Ver como» en la barra | `context.pageContext.user` |
| Grupos | tres de mentira | `currentUser.groups` del sitio del portal |
| Administración | el usuario de prueba marcado como tal | pertenencia a `BI-Administradores` |

La interfaz común es `ProveedorIdentidad` (`getUsuarioActual`, `buscarGrupos`,
`getMiembros`). Fase 1 no hace ni una llamada de red.

### Administración → Quién ve qué

`#/admin/accesos` es la única pantalla de permisos. Por área: el grupo que la ve
y cuántas personas son; dentro, el acceso informe a informe. Y dos cosas que
siempre se preguntan: quién entra en Administración, y el tema del portal. Los
cambios se guardan en `localStorage` en local y en la lista `Departamentos BI`
dentro de la intranet.

El grupo se guarda por **id**, no por nombre: así un renombrado en SharePoint no
deja el área fuera del portal. Un valor viejo guardado solo por el nombre sigue
funcionando y la tarjeta lo marca como «enlace frágil».

La pantalla **lee** la pertenencia; no añade ni quita gente de los grupos. Eso se
hace en los permisos del sitio, y hay un enlace directo en cada tarjeta.

## Sistema visual

Roboto Flex en todo, lienzo rosado `#fff8f7` y superficies derivadas del
burdeos, cifras tabulares. Los primitivos (`Card`, `Badge`, `Button`, `Table`,
`SectionLabel`, `AreaAvatar`, campos y `Modal`) están en `src/ui/`. Sin
Tailwind, sin librerías de componentes con estilo propio, sin degradados y sin
azul de SharePoint.

**Dos registros de forma, y no se mezclan.** La portada invita a entrar:
tarjetas de 28 px de radio rellenas con el tono del departamento, píldoras de
999 px, titular de 57 px, un círculo de flecha por tarjeta. Las pantallas de
administración se dejan trabajar: rectángulos de 8 px, controles de 36 px, un
solo botón relleno por pantalla, tablas con cabecera gris y filas separadas por
un filete. Lo que las une es la tipografía, el fondo, el burdeos y la barra
superior, que es idéntica en las dos. Llevar las píldoras y los radios grandes a
una tabla es exactamente lo que hace que una pantalla de trabajo parezca un
juguete; los tokens `radio-expresivo` y `radio-pildora` existen para la portada
y solo para ella.

Ningún componente escribe un color a mano: todos salen de los tokens de
`src/ui/tokens.global.css`, y hay un test que falla si alguien mete un hex en un CSS de
módulo. Los colores corporativos se cambian **sin recompilar**, desde una lista
de SharePoint; el hover, los velos y los tintes de los chips se derivan del color
de marca con `color-mix()`, así que siguen al cambio solos. Cómo se toca eso está
en **[docs/marca.md](docs/marca.md)**.

**La marca va dentro del paquete.** El leopardo solo y el logo completo de Lola
Casademunt están en `src/ui/marca/` y se pintan con `<Leopardo />` y
`<LogoLC />` (`src/ui/MarcaLC.tsx`). Se dibujan con **máscara CSS**: la imagen
solo da la forma y el color es `currentColor`, así que el mismo PNG sale crema
sobre la barra granate o granate sobre fondo claro, y sigue al tema. El
leopardo va en la barra de navegación de cada panel React; el logo, en la barra
superior cuando la lista `Marca LC` no pone otro en su celda `logo`.

## Añadir cosas sin tocar código

- **Un panel**: `#/admin` → «Nuevo panel».
- **Un departamento**: aparece solo en cuanto un panel lo use. Cae en un estilo
  neutro hasta que se le den iniciales y color, en `#/admin/accesos` o, como
  valor de arranque, en `src/config/departamentos.config.ts`.
- **Su grupo de acceso**: `#/admin/accesos`.
- **Los colores corporativos**: la lista `Marca LC`. Ver [docs/marca.md](docs/marca.md).

## Pendiente

Lo que falta para que el portal esté en manos de la empresa está en
**[docs/puesta-en-produccion.md](docs/puesta-en-produccion.md)**, en orden y con
quién lo hace. De los paneles React queda:

- **Rehacer «Facturado y abierto» B2B por fecha.** Hoy va por temporada. Tiene
  que ir por calendario (año a hoy contra el año anterior) y por documento,
  cliente, agente y país.
- **Cuadrar el Comité**: la deuda a corto y largo plazo, la caja y los periodos
  medios, con las cuentas y la fórmula del Power BI del usuario. Hoy salen de
  los prefijos 170, 520 y 57 y de la fórmula de `informes_finanzas.py`.
- **Tráfico de retail.** La tabla de tráfico del modelo SgiRetail está vacía:
  tráfico, entradas, atracción y conversión salen «No disponible» en el Comité.
- **Primera carga lenta de la vista 360 B2B**: más de 70 s sin caché.
- **El HTML de las pantallas se regenera a mano.** Los datos no se actualizan
  solos: hay que descargarlo otra vez y cambiarlo en la Raspberry.
- **Motivos de devolución 6, 8, 9, 10 y 14 por aclarar.**
  El modelo no trae nombres de motivo: los que hay (`MOTIVOS_DEVOLUCION` en
  `api/informes_b2b_motivos.py`) salieron de cruzar importes con Bi2Go, y
  estos salen como «Motivo N».
