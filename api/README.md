# API del Portal BI · modelo semántico SgiRetail

Azure Function (Python, modelo v2) que lee el **modelo semántico SgiRetail** de
Power BI y lo sirve como JSON, para poder programar el portal en React sin
tocar Power BI desde el navegador.

Mismo camino que `/api/ops/compras` de la API de Operaciones
(`Lola-Seguimiento-Compras`): `POST executeQueries`, que **sólo admite
`EVALUATE`**. El cliente (`shared/powerbi.py`) está copiado de ahí sin cambios;
no expone ningún método que escriba.

- Área de trabajo: `PowerBI Lola :: Test` (`ada8506c-…`)
- Modelo: `SgiRetail` (`d60342f1-…`), 25 tablas, refresco programado

## Endpoints

| Ruta | Qué devuelve |
|---|---|
| `GET /api/sgiretail` | las tablas del modelo: nombre, oculta, nº de columnas |
| `GET /api/sgiretail/{tabla}` | filas · `?top=100` (máximo 1000) |
| `GET /api/sgiretail/{tabla}/esquema` | columnas y tipos de esa tabla |
| `POST /api/sgiretail/consulta` | DAX propio: `{"dax": "EVALUATE ..."}` |
| `GET /api/salud` | identidad con la que lee, modelo y último refresco |

Toda respuesta de datos lleva `datoHasta` (el `endTime` del último refresco
completado) y `refrescoEnCurso`. Si el portal pinta un número, puede decir de
cuándo es.

En Azure toda llamada va con un token de Entra (ver [Quién puede llamar](#quién-puede-llamar));
en local, con `PERMITIR_SIN_AUTH=true`, no hace falta nada:

```bash
curl "http://localhost:7071/api/sgiretail"
curl "http://localhost:7071/api/sgiretail/LOL_PBISGIRETAIL?top=5"
curl -X POST http://localhost:7071/api/sgiretail/consulta \
  -H "Content-Type: application/json" \
  -d '{"dax":"EVALUATE SUMMARIZECOLUMNS(LOL_PBISGIRETAIL[Temporada], \"eur\", [Ventas])"}'
```

```jsonc
// GET /api/sgiretail/LOL_PBISGIRETAIL?top=2   (datos reales, 07/12/2026)
{
  "tabla": "LOL_PBISGIRETAIL",
  "top": 2, "filas": 2,
  "datoHasta": "2026-12-07T07:19:43.593Z",
  "refrescoEnCurso": false,
  "deCache": false,
  "segundosConsulta": 0.41,
  "valor": [
    {
      "Ticket": "VTI - 4-E015L - 00 - 6099",
      "TicketData": "2024-09-25T00:00:00",
      "ItemCode": "LF2415027.00B.XS",
      "Quantity": 1.0,
      "LineTotal": 119.0,
      "Temporada": "S25",
      "WhsCode": "4-E015L"
      // … 26 columnas
    }
  ]
}
```

Las claves de cada fila vienen **sin el prefijo de tabla**: `Temporada`, no
`LOL_PBISGIRETAIL[Temporada]`. Si dos columnas chocasen al quitarlo, esa se
queda con la clave entera; ninguna se pierde en silencio.

## Las 25 tablas del modelo

Leídas del propio modelo el 07/12/2026 con `INFO.VIEW.TABLES()`. La API no tiene
ninguna lista escrita a mano: si el modelo cambia, la API cambia sola.

| Tabla | Columnas | |
|---|---:|---|
| `LOL_PBISGIRETAIL` | 26 | las ventas, el hecho principal |
| `LOL_PBIMODELITEM` | 59 | catálogo de producto |
| `Calendario` | 36 | |
| `LOL_PBITIENDAS` | 18 | |
| `LOL_PBITRAFICOTIENDAS` | 11 | |
| `LOL_PBISEASON` | 10 | |
| `LOL_PBIOBJETIVOSRETAIL` | 5 | |
| `DimensionesB2C1/2/3`, `FechaHastaSelector`, `OrdenSelector`, `PeriodoSelector`, `ParamTopN` | 2–4 | tablas de selección del informe |
| `MedidasRetail`, `MedidasCanales`, `MedidasCatalogo`, `MedidasTrafico`, `MedidasIndicadores`, `MedidasObjetivosRetail`, `MedidasCalculadasRetailOnline`, `MedidasDesempeño`, `MedidasSelector`, `MedidasB2C1`, `UltimaActualizacion` | 2–5 | contenedores de medidas |

Las tablas de medidas casi no tienen filas: lo que interesa de ellas son las
medidas (`[Ventas]`, `[Cantidad]`…), y ésas se piden con
`POST /api/sgiretail/consulta`, agregando por la dimensión que haga falta.

> **Ojo con las medidas YTD.** Cuelgan de `FechaHastaSelector`, que en el informe
> es una segmentación. Llamadas desde la API sin filtrar nada caen a `TODAY()` y
> devuelven cero, y un cero no parece un error: parece un dato. Para sumas usa
> las medidas base `[Ventas]` y `[Cantidad]`. Lo documenta
> `Lola-Seguimiento-Compras/docs/analisis/07-lectura-modelo-semantico.md`.

## Arrancar en local

```bash
cd api
python -m venv .venv && .venv/Scripts/activate      # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp local.settings.json.example local.settings.json
az login                                            # el token sale de aquí en local
func start                                          # http://localhost:7071
```

Hace falta [Azure Functions Core Tools v4](https://learn.microsoft.com/azure/azure-functions/functions-run-local)
y Python 3.11 o superior.

Desde React, con Vite en `localhost:5173` (el CORS de `local.settings.json` ya lo
permite):

```ts
const base = import.meta.env.VITE_API_SGIRETAIL ?? 'http://localhost:7071';
const r = await fetch(`${base}/api/sgiretail/LOL_PBISGIRETAIL?top=100`);
const { valor, datoHasta } = await r.json();
```

Contra Azure, esa misma llamada necesita `Authorization: Bearer <token>` con un
token para `api://f643ee67-…`. Desde SPFx lo da `AadHttpClient`; desde la
terminal, `az account get-access-token`.

## Desplegar a Azure

```powershell
pwsh -File infra/Azure-SgiRetail.ps1 -CheckOnly   # dice qué hay y qué falta
pwsh -File infra/Azure-SgiRetail.ps1              # crea lo que falte y sube el código
pwsh -File infra/Azure-SgiRetail.ps1 -SoloDesplegar
```

Idempotente. Crea (si no existen) cuenta de almacenamiento, Application Insights
con tope de 0,1 GB/día, Function App en Flex Consumption —Python 3.12, 512 MB,
**always-ready 0**— con identidad administrada, le da **Contributor** sobre el
área de trabajo de Power BI y abre CORS para `localhost:5173`.

Quien lo ejecute tiene que ser **Admin del área de trabajo** `PowerBI Lola ::
Test` (hoy: `serviceaccountm365`, Luis Díaz, Ángel Aguado). El ajuste de
inquilino «Service principals can use Power BI APIs» ya está activo; el script
sólo lo comprueba.

El script también monta Easy Auth: crea la app registration, expone el ámbito
`user_impersonation`, preautoriza la CLI de Azure —sin eso,
`az account get-access-token` falla con `AADSTS65001: consent_required`—, exige
asignación y da acceso a quien diga `-Autorizados`.

### Cuánto cuesta

Anclas medidas en `Lola-Seguimiento-Compras/spike/medicion/_medicion/INFORME.md`
(25/11/2026): entre 0,000008 €/s (catálogo, 512 MB) y 0,000145 €/s (factura real
de una Function con más memoria). Las llamadas a Power BI no tienen tarifa, y
Flex Consumption incluye el primer millón de ejecuciones al mes.

Con 3.000 llamadas al mes —1.000 al modelo a 0,45 s, 2.000 de cache a 0,05 s—
son 600 s/mes: **entre 0,005 € y 0,09 € al mes** de Function, más la cuenta de
almacenamiento (céntimos). Una hora seguida de consultas sin parar son 0,03 € –
0,52 €. Lo caro sería una instancia *always-ready*: ~20 €/mes por tenerla
encendida. Por eso va en 0.

## Identidad

Por orden de preferencia, lo resuelve `shared/powerbi.py`:

1. **Identidad administrada** de la Function (en Azure). Sin secretos.
2. `CLIENT_ID` + `CLIENT_SECRET`. El secreto, por referencia a Key Vault.
3. **`az account get-access-token`** (sólo local): el usuario que tenga `az login`.

Los modos 1 y 2 necesitan dos cosas del lado de Power BI, y sin ellas salen
401/403: el servicio principal con acceso al área de trabajo (rol *Viewer* basta)
y el ajuste de inquilino **«Service principals can use Power BI APIs»** activo.
`GET /api/salud` dice con cuál de los tres está leyendo y si Power BI contesta.

## Quién puede llamar

Delante hay **Easy Auth** (App Service Authentication) con la app registration
`lc-portalbi-sgiretail-api` (`api://f643ee67-75ad-44b0-aff5-703abe2a0aed`).
Valida el token de Entra —audiencia incluida— antes de que corra este código e
inyecta `X-MS-CLIENT-PRINCIPAL-*`. El corte lo da `_autorizar()`: sin identidad,
401 y no se lee nada del modelo.

La aplicación **exige asignación**, así que no basta con ser del inquilino: hay
que estar en la lista. Hoy están Luis Díaz y `serviceaccountm365`. Se añade gente
en el parámetro `-Autorizados` del script de infraestructura, o desde
*Aplicaciones empresariales → lc-portalbi-sgiretail-api → Usuarios y grupos*.

```bash
TOKEN=$(az account get-access-token \
  --resource api://f643ee67-75ad-44b0-aff5-703abe2a0aed --query accessToken -o tsv)
curl -H "Authorization: Bearer $TOKEN" "$BASE/sgiretail/LOL_PBISGIRETAIL?top=5"
```

`auth_level=ANONYMOUS` **no** quiere decir abierto: quiere decir que la puerta no
es una *function key*. Una clave tendría que viajar dentro del bundle del portal,
que es JavaScript público, y sería un secreto en el navegador.

Easy Auth va en **`AllowAnonymous`**, no en «rechazar con 401». En modo rechazar
devuelve 401 a todo preflight `OPTIONS`, y por especificación un preflight nunca
lleva credenciales: el navegador bloquearía la llamada antes del GET. En
`AllowAnonymous` sigue validando el token cuando viene; lo único que no hace es
cortar. Corta el código.

En local no hay Easy Auth: `PERMITIR_SIN_AUTH=true`. Ese ajuste en Azure dejaría
el endpoint abierto a cualquiera, y `/api/salud` lo avisa.

## Seguridad

Lo que llega por la URL no entra nunca en el DAX sin pasar por la lista blanca
que sale del propio modelo (`modelo.dax_filas` sólo recibe nombres que están en
`INFO.VIEW.TABLES()`), y `top` se valida como entero en `1..1000`.

## Modo sin Power BI

`SGIRETAIL_SINTETICO=true` sirve filas inventadas con los nombres y tipos reales
del espejo de SAP (`datos.py` + `tablas.json`, sacados del diccionario de datos
de `Lola-Migracion-Azure`). Es para programar sin acceso al área de trabajo. No
hay DAX en ese modo, y las tablas son las diez del espejo de SAP, no las 25 del
modelo.

## Comprobación

```bash
python prueba_api.py   # OK · sintetico, modelo, 403 traducido, Easy Auth
python modelo.py       # OK · inventario, DAX y limpieza de filas
python datos.py        # OK · 10 tablas · 500 filas cada una
```

Ninguna toca la red ni necesita token: `prueba_api.py` invoca las funciones con
un `HttpRequest` fabricado y un Power BI de mentira. Comprueban que el ruido de
Power BI (`LocalDateTable_*`) no se sirve, que `top` fuera de rango no llega a
generar DAX, que lo que llega por la URL no entra en la consulta si no está en
el modelo, que un 403 de Power BI se traduce a 502 diciendo qué revisar —y no a
un cero—, y que **sin el principal de Easy Auth no se lee nada del modelo**.
