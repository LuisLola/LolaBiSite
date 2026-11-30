# Puesta en producción del Portal BI

Qué falta para que el portal esté en manos de la empresa: Luis dando de alta
informes y gente de verdad probando que cada uno ve solo lo suyo.

Está en orden. Cada paso dice quién lo hace y cómo se comprueba que ha salido
bien. Lo que no se comprueba, no cuenta como hecho.

---

## 0. Cómo queda montado

El catálogo sigue siendo **Dataverse** (`dig_informe`, `dig_area`,
`dig_departamento`): es donde está el organigrama y no se mueve de ahí.

Lo que cambia es **quién lo lee**. Hasta ahora el portal leía Dataverse con el
token de cada persona que lo abría, y eso exige una licencia de Power Apps
Premium por usuario: una tabla propia de Dataverse no entra en Microsoft 365
E3/E5. Quien no la tuviera no veía el portal a medias, lo veía entero en un 403.

Ahora en medio hay un **servicio** que lee y escribe Dataverse con su propia
identidad de servicio, que no consume licencia:

```
Portal BI (SPFx)  ──token del usuario──▶  Function (Easy Auth)
                                               │  identidad de servicio
                                               ▼
                                          Dataverse  dig_informe / dig_area
```

- **Leer**: cualquiera con acceso al sitio. Cero licencias.
- **Escribir**: solo quien esté en el grupo de Entra que diga `GRUPO_ADMIN_ID`.
  También sin licencia: escribe el servicio, no la persona.

El servicio es la Function que ya existe, `Lola-Dashboard-Proyectos/api`, la
misma que sirve el dashboard de proyectos. Endpoints nuevos:

| Endpoint | Quién |
|---|---|
| `GET /api/catalogo` | Cualquiera autenticado. Informes + áreas en una lectura |
| `POST /api/informes` | Solo administradores |
| `PATCH /api/informes/{id}` | Solo administradores. También el retirado lógico |

**No hay DELETE a propósito**: retirar un informe es un `PATCH` con
`estado: "Retirado"`. Nunca se borra una fila.

### Las dos listas de administradores, y por qué hay dos

| Dónde | Qué decide | Dónde se toca |
|---|---|---|
| Grupo de **SharePoint** `BI-Administradores` | Quién **ve** la pantalla de administración | Permisos del sitio del portal |
| Grupo de **Entra** (`GRUPO_ADMIN_ID`) | Quién puede **guardar** de verdad | Entra ID |

Son dos porque el servidor no puede ver un grupo de SharePoint: ese grupo vive
dentro del sitio y Graph no lo conoce. **Tienen que contener a la misma gente.**
Lo normal es meter el grupo de Entra dentro del grupo de SharePoint, que es
justo lo que hace el script de aprovisionamiento.

Si se desincronizan, el fallo es visible y no es peligroso: la persona ve los
botones y, al guardar, el portal le dice literalmente que está en el grupo de
SharePoint pero no en el de Entra.

---

## 1. El entorno de Dataverse de producción

Lo hace **Stefany**. Es el primer paso y no depende de nada más.

coDEV es de tipo **Developer**: solo entra su propietario. Por eso Luis no pudo
añadir nada; no era un permiso del portal.

1. Exporta de coDEV la solución con `dig_informe`, `dig_area` y
   `dig_departamento` (gestionada, si se va a seguir desarrollando en coDEV).
2. Impórtala en el entorno de **producción**.

**Recomendación: impórtala en el mismo entorno que ya usa el dashboard de
proyectos.** Ahí el service principal `LCH-Provisioning-SP` ya está dado de alta
como application user y tiene rol, así que no hay nada más que configurar. Si
decides un entorno distinto, hay que darlo de alta allí también, con permisos de
lectura y escritura sobre esas dos tablas, y rellenar
`DATAVERSE_URL_CATALOGO` en el paso 2.

3. Lleva los informes de coDEV al entorno nuevo. Si son pocos, a mano desde el
   portal una vez esté todo montado; si son muchos, exporta/importa los datos.

**Comprobación**: `GET /api/health` (paso 2) responde `ok: true` y el
`dataverse_url_catalogo` que sale es el entorno nuevo.

---

## 2. El servicio

Lo hace **Stefany**, en `Lola-Dashboard-Proyectos`. El código ya está escrito y
con tests; lo que falta es configuración de Azure y de Entra.

### 2.1 Permiso de Graph para el servicio

En la app registration del API, permiso de **aplicación**
`GroupMember.Read.All`, con consentimiento de administrador. Es lo que le
permite preguntar «¿esta persona está en el grupo de administradores?».

Sin él, el servicio falla **cerrado**: nadie es administrador y las escrituras
responden 403. No se abre nunca por error.

### 2.2 App settings nuevos

| Setting | Valor |
|---|---|
| `GRUPO_ADMIN_ID` | objectId del grupo de **Entra** de administradores. Vacío = catálogo de solo lectura (503 al escribir) |
| `DATAVERSE_URL_CATALOGO` | **Vacío** si el catálogo vive en el mismo entorno que la cartera. Si no, la URL de su entorno |

Están documentados en `api/local.settings.json.example`.

### 2.3 Exponer el scope y desplegar

1. En la app registration, **Exponer una API** → scope `Catalogo.ReadWrite`.
2. Despliega la Function (`infra/Deploy-Api.ps1`).

**Comprobación**: `GET /api/health` devuelve `ok: true`,
`catalogo_escribible: true` y ningún aviso. `GET /api/catalogo` devuelve
informes y áreas.

---

## 3. El sitio, los grupos y los administradores

Lo hace **Stefany**, con PowerShell 7 y `PnP.PowerShell`.

```powershell
cd scripts\pnp
.\1-Aprovisionar-Sitio.ps1 -Administradores 'luisdiaz@lolacasademunt.com' `
  -GrupoEntraAdmin '<objectId del grupo de Entra>'
```

El script es idempotente. Crea el sitio y sus listas (que siguen haciendo falta:
ahí viven el enlace área↔grupo, los colores y los ajustes de cada área), crea
`BI-Administradores` con permiso de Edición y los grupos de área vacíos
`BI-Multimarca`, `BI-RetailGeneral`, `BI-OperacionesSistemas`, y mete en
administración a quien se le pase.

Quedan dos cosas a mano, y las dos son necesarias:

1. **Meter a la gente en cada grupo de área**: Configuración del sitio →
   Permisos del sitio.
2. **Atar área y grupo en el portal**: `#/admin/accesos`, una vez por área.
   Hasta que no se hace, el área no la ve nadie.

Y una tercera que es la del paso 0: **el grupo de Entra de `GRUPO_ADMIN_ID`
tiene que contener a las mismas personas que `BI-Administradores`**. Lo más
cómodo es meter el de Entra dentro del de SharePoint.

**Comprobación**: en `#/admin/accesos`, ninguna tarjeta con la etiqueta «Sin
grupo: no lo ve nadie», y la tarjeta «Quién entra en Administración» lista a la
cuenta de servicio y a Luis.

---

## 4. Desplegar el portal

Lo hace **Stefany**. El build va con Node 22, aparte:

```powershell
cd spfx
npm install
npm run build

cd ..\scripts\pnp
.\3-Desplegar-App.ps1 -ConfigurarPagina `
  -UrlApi 'https://<la-function>.azurewebsites.net' `
  -AppIdApi 'api://<guid-de-la-app-del-api>'
```

El origen por defecto es `api`; el script se niega a configurar la página sin
esos dos valores, porque un web part sin ellos no arranca.

Hay que **aprobar el permiso de API** en Administración de SharePoint → Avanzado
→ Acceso a API. El script lo intenta y, si la API no le deja, dice la URL exacta
donde aprobarlo a mano. Si no se aprueba, el portal no consigue token y lo dice
con ese mensaje, no con una pantalla vacía.

Las otras dos opciones de origen siguen ahí, en las propiedades del web part, y
se cambian sin redesplegar:

- `sharepoint`: la lista del sitio. Es la vía de vuelta si el servicio cae.
- `dataverse`: lectura directa. Solo si todo el mundo tiene licencia de Power
  Apps.

Cada cambio en `/spfx` exige **subir la versión** en
`spfx/config/package-solution.json`, o el catálogo puede seguir sirviendo el
paquete viejo.

---

## 5. La prueba, con gente de la empresa

Es lo que de verdad valida el trabajo.

**Escritura**, con Luis:

1. Da de alta un informe desde `#/admin`. Tiene que aparecer en la lista al
   momento, no a los cinco minutos: el servicio invalida su caché al escribir.
2. Lo edita, lo reordena y lo retira. Nada de eso debe dar 403.

**Lectura**, con tres personas de departamentos distintos:

3. Cada una entra y dice qué áreas ve. Las suyas y ninguna más.
4. Se saca a una de su grupo. Al recargar, sus informes desaparecen, también de
   «Mis paneles» y del buscador (`Ctrl+K`).
5. Se le pone a un informe un grupo propio en «Acceso por informe», uno al que
   esa persona no pertenezca. El informe desaparece para ella y sigue estando
   para el resto del área.
6. Se abre un informe: Power BI pide su propia sesión y aplica sus permisos. Que
   el portal lo enseñe no significa que Power BI lo deje ver, y está bien así.

**Y una prueba negativa que conviene no saltarse**: alguien que no sea
administrador llama a mano a `POST /api/informes`. Tiene que recibir 403.

---

## Lo que el portal **no** protege, y conviene decirlo en voz alta

El filtrado por grupos del portal es **de interfaz**: decide qué se enseña, no a
qué se puede llegar. Con el origen `api` el servicio devuelve el catálogo
completo a cualquiera autenticado, así que los títulos y las URL de todos los
informes son técnicamente accesibles para quien sepa llamar al endpoint.

Lo que de verdad impide ver **datos** es Power BI al cargar el informe.

Si algún día hay informes cuyo **título** ya sea confidencial, el filtrado
tendrá que bajar al servidor: el servicio tendría que resolver los grupos de
quien llama y devolver solo lo suyo. Está hecho a mano y no es difícil, pero hoy
no hace falta y no se ha hecho.
