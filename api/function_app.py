"""API del Portal BI: lee los modelos semánticos SgiRetail y B2BSalesOrder. Azure Functions v2.

    GET  /api/sgiretail                  las tablas del modelo, con sus columnas
    GET  /api/sgiretail/{tabla}          filas          (?top=100)
    GET  /api/sgiretail/{tabla}/esquema  sólo columnas y tipos
    POST /api/sgiretail/consulta         DAX propio (APAGADO salvo PERMITIR_DAX_LIBRE)
    GET  /api/informes/{modelo}/metadatos          lo que un panel necesita al abrir
    POST /api/informes/{modelo}/{nombre}           informe con nombre y parámetros
                                                   ({modelo}: sgiretail | b2b)
    GET  /api/salud                      identidad, modelo y último refresco

EL DAX LO ESCRIBE EL SERVIDOR
-----------------------------
Los paneles no mandan DAX: mandan parámetros a un informe con nombre
(`informes.py`), que los valida contra la lista blanca del modelo y escribe el
DAX con plantillas fijas. `/consulta` queda para diagnóstico y apagada.

SÓLO LEE. Mismo camino que `/api/ops/compras` de la API de Operaciones:
`POST executeQueries`, que sólo admite `EVALUATE`. La API de Power BI rechaza
`ALTER`, `REFRESH` y cualquier verbo de escritura, y `shared/powerbi.py` no
expone ningún método que escriba.

QUIÉN PUEDE LLAMAR: EASY AUTH, NO UNA CLAVE
--------------------------------------------
Delante hay **Easy Auth** (App Service Authentication), que valida el token de
Entra ID —audiencia incluida— antes de que este código exista, e inyecta las
cabeceras `X-MS-CLIENT-PRINCIPAL-*`. El corte lo da `_autorizar()`: sin
identidad inyectada, 401 y no se lee nada del modelo.

`auth_level=ANONYMOUS` **no** significa abierto: significa que la puerta no es
una *function key*. Una clave tendría que viajar dentro del bundle del portal,
que es JavaScript público, y sería un secreto en el navegador. Con Easy Auth el
token lo pone el usuario conectado y no hay nada que esconder en el cliente.

Y OJO CON CÓMO SE CONFIGURA EASY AUTH
--------------------------------------
Va en **`AllowAnonymous`** («permitir peticiones no autenticadas»), NO en
«rechazar con 401». En modo rechazar devuelve 401 a todo preflight `OPTIONS`, y
por especificación un preflight nunca lleva credenciales: el navegador bloquea
la llamada antes de intentar el GET. En `AllowAnonymous`, Easy Auth sigue
validando el token cuando viene; lo único que no hace es cortar. Corta el código.

En local no hay Easy Auth: `PERMITIR_SIN_AUTH=true` deja pasar, y `/api/salud`
lo avisa. Ese ajuste en Azure dejaría el endpoint abierto a cualquiera.

CACHE POR REFRESCO, NO POR RELOJ
--------------------------------
La clave de cache es el `endTime` del último refresco completado. Mientras el
modelo no se refresque, la respuesta guardada no es aproximada: es exacta. Un
TTL inventado sólo acierta por casualidad.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import time
from functools import lru_cache

import azure.functions as func

import datos
import informes
import informes_b2b
import informes_compras
import informes_finanzas
import informes_stock
import informes_serviceplan
import informes_transport
import modelo
from shared.config import NOMBRE_TABLA, Config, ConfigError, cargar
from shared.powerbi import ClientePowerBI, PowerBIError

log = logging.getLogger(__name__)

app = func.FunctionApp(http_auth_level=func.AuthLevel.ANONYMOUS)

_cfg: Config | None = None
_cliente: ClientePowerBI | None = None


#: Modelos con informes con nombre y su módulo de plantillas. Cada módulo expone
#: `construir_metadatos`, `publico`, `INFORMES`, `dax_informe` y `clave_cache`.
MODELOS = {
    "sgiretail": informes,
    "b2b": informes_b2b,
    "transport": informes_transport,
    "serviceplan": informes_serviceplan,
    "compras": informes_compras,
    "finanzas": informes_finanzas,
    "stock": informes_stock,
}


def _dataset(cfg: Config, nombre_modelo: str) -> str:
    return {
        "b2b": cfg.dataset_b2b,
        "transport": cfg.dataset_transport,
        "serviceplan": cfg.dataset_serviceplan,
        "compras": cfg.dataset_compras,
        "finanzas": cfg.dataset_finanzas,
        "stock": cfg.dataset_stock,
    }.get(nombre_modelo, cfg.dataset)


def _servicio() -> tuple[Config, ClientePowerBI]:
    """Config y cliente viven en el módulo para sobrevivir entre invocaciones."""
    global _cfg, _cliente
    if _cfg is None:
        _cfg = cargar()
        _cliente = ClientePowerBI(_cfg)
    return _cfg, _cliente  # type: ignore[return-value]


def _json(cuerpo, estado: int = 200) -> func.HttpResponse:
    return func.HttpResponse(
        json.dumps(cuerpo, ensure_ascii=False, default=str),
        status_code=estado,
        mimetype="application/json",
        headers={"Cache-Control": "no-store"},
    )


def _principal(req: func.HttpRequest) -> dict | None:
    """La identidad que inyecta Easy Auth, o None si no vino ninguna."""
    crudo = req.headers.get("X-MS-CLIENT-PRINCIPAL")
    if not crudo:
        return None
    try:
        return json.loads(base64.b64decode(crudo))
    except Exception:
        log.warning("X-MS-CLIENT-PRINCIPAL ilegible")
        return None


def _quien(principal: dict | None, req: func.HttpRequest) -> str:
    """Para el log. Nunca para decidir: decidir es cosa de `_autorizar`.

    Por orden de preferencia, no por el orden en que vengan los claims: un token
    trae a la vez el `appid` del cliente —la CLI de Azure, por ejemplo— y el
    `upn` de la persona. Interesa la persona; el cliente es el programa que usó.
    """
    if not principal:
        return "sin-identidad"
    claims = {c.get("typ"): c.get("val") for c in principal.get("claims", [])}
    for tipo in ("preferred_username", "upn", "email", "unique_name", "appid"):
        if claims.get(tipo):
            return str(claims[tipo])
    return req.headers.get("X-MS-CLIENT-PRINCIPAL-NAME", "entra")


def _autorizar(req: func.HttpRequest, cfg: Config) -> tuple[str, func.HttpResponse | None]:
    """`(quien, respuesta_de_error)`. Si hay error, no se lee nada del modelo."""
    principal = _principal(req)
    if principal is not None:
        return _quien(principal, req), None
    if cfg.permitir_sin_auth:
        return "local", None
    return "", _json({"error": "no autorizado"}, 401)


def _fallo(e: Exception) -> func.HttpResponse:
    """Traduce el fallo sin filtrar detalle interno al navegador."""
    if isinstance(e, ConfigError):
        return _json({"error": str(e)}, 400)
    if isinstance(e, PowerBIError):
        log.error("Power BI %s: %s", e.estado, e.detalle)
        # 401/403 es configuración nuestra (el permiso del servicio principal en
        # el área de trabajo), no culpa de quien llama: 502, y se dice qué mirar.
        if e.estado in (401, 403):
            return _json(
                {
                    "error": "Power BI rechazó la identidad de esta Function",
                    "revisar": [
                        "el servicio principal tiene acceso al área de trabajo",
                        "ajuste de inquilino 'Service principals can use Power BI APIs'",
                    ],
                },
                502,
            )
        mapa = {404: 404, 429: 503}
        return _json({"error": "el modelo semántico no respondió"}, mapa.get(e.estado, 502))
    log.exception("fallo no previsto")
    return _json({"error": "error interno"}, 500)


# 64 y no 16: la clave lleva el minuto, asi que cada minuto nacen SIETE
# entradas nuevas, una por dataset. Con 16 huecos la cache se llenaba en dos
# minutos y desalojaba entradas del minuto en curso (medido: 28 fallos por 14
# aciertos). Cada fallo es un viaje a Power BI que ademas cuenta para su limite.
@lru_cache(maxsize=64)
def _refresco(dataset: str, minuto: int) -> dict:
    """El último refresco, como mucho una llamada por dataset y minuto.

    `minuto` no se usa dentro: está en la firma para que la clave de cache
    caduque sola. Sin esto, `_sello` pedía `/refreshes` a Power BI en CADA
    petición —la home son unas veinte— y ese viaje era casi todo el tiempo de
    una respuesta que por lo demás salía de cache. Un refresco de SgiRetail
    tarda ~15 min, así que enterarse hasta un minuto tarde no cambia nada.
    """
    _, cliente = _servicio()
    return cliente.ultimo_refresco(dataset) or {}


def _sello(cliente: ClientePowerBI, cfg: Config, dataset: str | None = None) -> tuple[str, dict]:
    """Clave de cache: el `endTime` del último refresco COMPLETADO.

    `or`, no el defecto de `.get`: si la clave existe valiendo None, el sello
    sería la cadena "None", igual en todos los refrescos, y la cache serviría
    datos viejos como buenos. Ver `powerbi.ultimo_refresco`.
    """
    if cfg.sintetico:
        return "sintetico", {}
    refresco = _refresco(dataset or cfg.dataset, int(time.time() // 60))
    return str(refresco.get("endTime") or "sin-refresco"), refresco


def _top(req: func.HttpRequest, defecto: int = 100) -> int:
    crudo = (req.params.get("top") or "").strip()
    if not crudo:
        return defecto
    try:
        top = int(crudo)
    except ValueError:
        raise ConfigError(f"'top' tiene que ser un número: {crudo!r}") from None
    if not 1 <= top <= modelo.TOPE_FILAS:
        raise ConfigError(f"'top' fuera de rango: {top} (1..{modelo.TOPE_FILAS})")
    return top


# ---------------------------------------------------------------------- cache


def _inventario(sello: str) -> dict:
    """Tablas y columnas de SgiRetail (o las sintéticas)."""
    cfg, _ = _servicio()
    if cfg.sintetico:
        return datos.inventario()
    return _inventario_de(cfg.dataset, sello)


# 64, no 8: hay SIETE modelos, y con 8 huecos cualquier entrada nueva expulsaba
# por LRU a una que seguia en uso. Volver a entrar costaba dos consultas DAX, y
# con la portada pidiendo los siete a la vez eso disparaba el 429 de Power BI
# (`Retry-After: 60`). Medido el 10/12/2026. Cada entrada son unos pocos KB.
@lru_cache(maxsize=64)
def _inventario_de(dataset: str, sello: str) -> dict:
    """Tablas y columnas de un modelo. Dos consultas por refresco, no por petición.

    `sello` no se usa dentro: está en la firma para formar la clave de cache.
    """
    _, cliente = _servicio()
    tablas = cliente.consultar(dataset, modelo.INFO_TABLAS)
    columnas = cliente.consultar(dataset, modelo.INFO_COLUMNAS)
    return modelo.inventario(tablas.filas, columnas.filas)


@lru_cache(maxsize=64)
def _filas(tabla: str, top: int, sello: str) -> tuple[list, float]:
    cfg, cliente = _servicio()
    if cfg.sintetico:
        return datos.filas(tabla, top=top), 0.0
    r = cliente.consultar(cfg.dataset, modelo.dax_filas(tabla, top))
    return modelo.limpiar(r.filas), r.segundos


@lru_cache(maxsize=64)  # siete modelos, y mas si se impersona: ver _inventario_de
def _metadatos(nombre_modelo: str, sello: str, usuario: str) -> dict:
    """Metadatos de los paneles. Una vez por refresco (y por persona con RLS)."""
    cfg, cliente = _servicio()
    if cfg.sintetico:
        raise ConfigError("los informes necesitan el modelo real: SGIRETAIL_SINTETICO está activo")
    dataset = _dataset(cfg, nombre_modelo)
    inv = _inventario_de(dataset, sello)
    return MODELOS[nombre_modelo].construir_metadatos(
        inv, lambda dax: cliente.consultar(dataset, dax, usuario or None).filas
    )


@lru_cache(maxsize=256)
def _informe(
    nombre_modelo: str, sello: str, usuario: str, quien: str, nombre: str, parametros: str
) -> tuple[list, float, bool]:
    """Un informe con nombre. Mismos parámetros y mismo refresco = misma respuesta.

    `parametros` es el JSON canónico (`clave_cache`): forma parte de la clave,
    y se vuelve a leer aquí para no fiarse de nada que no sea texto. `quien`
    sólo llega relleno si el modelo filtra por persona (`_quien_filtra`).
    """
    cfg, cliente = _servicio()
    md = _metadatos(nombre_modelo, sello, usuario)
    if nombre_modelo != "sgiretail":
        dax = MODELOS[nombre_modelo].dax_informe(nombre, json.loads(parametros), md, quien)
    else:
        dax = informes.dax_informe(nombre, json.loads(parametros), md)
    r = cliente.consultar(_dataset(cfg, nombre_modelo), dax, usuario or None)
    return modelo.limpiar(r.filas), r.segundos, r.truncado


def _quien_filtra(nombre_modelo: str, quien: str) -> str:
    """Identidad para `informes_b2b.filtros_de_usuario`. Vacía mientras no se
    filtre por persona: así la cache no se parte por usuario sin necesidad."""
    return quien if nombre_modelo == "b2b" and informes_b2b.FILTRA_POR_USUARIO else ""


def _usuario_rls(cfg: Config, quien: str) -> str:
    """Con quién se evalúa la consulta. Vacío = con la identidad de la Function."""
    if not cfg.impersonar:
        return ""
    if "@" not in quien:
        raise ConfigError("IMPERSONAR_USUARIO necesita un usuario de Entra con UPN")
    return quien


def _tabla_valida(nombre: str, inventario: dict) -> str:
    """Lista blanca. Lo que no esté en el modelo no entra en el DAX."""
    if not NOMBRE_TABLA.match(nombre or ""):
        raise ConfigError("nombre de tabla inválido")
    if nombre not in inventario:
        raise LookupError(nombre)
    return nombre


# ------------------------------------------------------------------ endpoints


@app.route(route="sgiretail", methods=["GET"])
def catalogo(req: func.HttpRequest) -> func.HttpResponse:
    """Qué hay en el modelo. Es la primera llamada: de aquí salen los nombres."""
    try:
        cfg, cliente = _servicio()
        _, error = _autorizar(req, cfg)
        if error:
            return error
        sello, refresco = _sello(cliente, cfg)
        inv = _inventario(sello)
        return _json(
            {
                "modelo": "SgiRetail",
                "origen": "sintetico" if cfg.sintetico else "modelo semantico",
                "datoHasta": refresco.get("endTime"),
                "refrescoEnCurso": bool(refresco.get("enCurso")),
                "valor": [
                    {
                        "tabla": t["nombre"],
                        "oculta": t["oculta"],
                        "almacen": t["almacen"],
                        "columnas": len(t["columnas"]),
                        "url": f"/api/sgiretail/{t['nombre']}",
                    }
                    for t in inv.values()
                ],
            }
        )
    except Exception as e:  # noqa: BLE001 - se traduce, no se traga
        return _fallo(e)


@app.route(route="sgiretail/consulta", methods=["POST"])
def consulta(req: func.HttpRequest) -> func.HttpResponse:
    """DAX propio, para lo que estos endpoints no cubran.

    Se exige que empiece por `EVALUATE` o `DEFINE`: es lo único que acepta
    `executeQueries`, pero mejor un 400 claro aquí que un 400 de Power BI.
    """
    try:
        cfg, cliente = _servicio()
        quien, error = _autorizar(req, cfg)
        if error:
            return error
        if cfg.sintetico:
            raise ConfigError("en modo sintético no hay motor DAX que consultar")
        if not cfg.dax_libre:
            return _json(
                {"error": "el DAX libre está desactivado; usa /api/informes/sgiretail/{nombre}"},
                403,
            )

        cuerpo = req.get_json() if req.get_body() else {}
        dax = str(cuerpo.get("dax", "")).strip().lstrip("﻿")
        if not dax:
            raise ConfigError("falta 'dax' en el cuerpo")
        if not dax.upper().startswith(("EVALUATE", "DEFINE")):
            raise ConfigError("el DAX tiene que empezar por EVALUATE o DEFINE")

        log.info("consulta DAX quien=%s", quien)
        r = cliente.consultar(cfg.dataset, dax, _usuario_rls(cfg, quien) or None)
        return _json(
            {
                "segundosConsulta": round(r.segundos, 3),
                "truncado": r.truncado,
                "filas": len(r.filas),
                "valor": modelo.limpiar(r.filas),
            }
        )
    except ValueError:
        return _json({"error": "el cuerpo no es JSON válido"}, 400)
    except Exception as e:  # noqa: BLE001
        return _fallo(e)


@app.route(route="sgiretail/{tabla}/esquema", methods=["GET"])
def esquema(req: func.HttpRequest) -> func.HttpResponse:
    try:
        cfg, cliente = _servicio()
        _, error = _autorizar(req, cfg)
        if error:
            return error
        sello, _ = _sello(cliente, cfg)
        inv = _inventario(sello)
        nombre = _tabla_valida(req.route_params["tabla"], inv)
        return _json({"tabla": nombre, "valor": inv[nombre]["columnas"]})
    except LookupError as e:
        return _no_existe(str(e))
    except Exception as e:  # noqa: BLE001
        return _fallo(e)


@app.route(route="sgiretail/{tabla}", methods=["GET"])
def tabla(req: func.HttpRequest) -> func.HttpResponse:
    """Filas de una tabla del modelo. `top` acota: esto es para probar, no exportar."""
    try:
        cfg, cliente = _servicio()
        quien, error = _autorizar(req, cfg)
        if error:
            return error
        sello, refresco = _sello(cliente, cfg)
        inv = _inventario(sello)
        nombre = _tabla_valida(req.route_params["tabla"], inv)
        top = _top(req)

        antes = _filas.cache_info().hits
        filas, segundos = _filas(nombre, top, sello)
        de_cache = _filas.cache_info().hits > antes

        log.info("sgiretail tabla=%s top=%s cache=%s quien=%s", nombre, top, de_cache, quien)
        return _json(
            {
                "tabla": nombre,
                "top": top,
                "filas": len(filas),
                "datoHasta": refresco.get("endTime"),
                "refrescoEnCurso": bool(refresco.get("enCurso")),
                "deCache": de_cache,
                "segundosConsulta": round(segundos, 3),
                "valor": filas,
            }
        )
    except LookupError as e:
        return _no_existe(str(e))
    except Exception as e:  # noqa: BLE001
        return _fallo(e)


def _modelo_no_existe(nombre_modelo: str) -> func.HttpResponse:
    return _json({"error": f"no existe el modelo '{nombre_modelo}'", "modelos": list(MODELOS)}, 404)


@app.route(route="informes/{modelo}/metadatos", methods=["GET"])
def metadatos(req: func.HttpRequest) -> func.HttpResponse:
    """Campos, opciones de filtro, temporadas y fechas de datos, en una llamada."""
    try:
        cfg, cliente = _servicio()
        quien, error = _autorizar(req, cfg)
        if error:
            return error
        nombre_modelo = req.route_params.get("modelo", "")
        if nombre_modelo not in MODELOS:
            return _modelo_no_existe(nombre_modelo)
        dataset = _dataset(cfg, nombre_modelo)
        sello, refresco = _sello(cliente, cfg, dataset)
        md = _metadatos(nombre_modelo, sello, _usuario_rls(cfg, quien))
        return _json(
            {
                **MODELOS[nombre_modelo].publico(md),
                "salud": {
                    "ok": True,
                    "origen": "modelo semantico",
                    "dataset": dataset,
                    "ultimoRefresco": refresco or None,
                },
            }
        )
    except Exception as e:  # noqa: BLE001
        return _fallo(e)


@app.route(route="informes/{modelo}/{nombre}", methods=["POST"])
def informe(req: func.HttpRequest) -> func.HttpResponse:
    """Un informe con nombre. El cuerpo son parámetros, nunca DAX."""
    try:
        cfg, cliente = _servicio()
        quien, error = _autorizar(req, cfg)
        if error:
            return error
        nombre_modelo = req.route_params.get("modelo", "")
        if nombre_modelo not in MODELOS:
            return _modelo_no_existe(nombre_modelo)
        plantillas = MODELOS[nombre_modelo]
        nombre = req.route_params.get("nombre", "")
        if nombre not in plantillas.INFORMES:
            return _json({"error": f"no existe el informe '{nombre}'", "informes": list(plantillas.INFORMES)}, 404)
        try:
            parametros = req.get_json() if req.get_body() else {}
        except ValueError:
            raise ConfigError("el cuerpo no es JSON válido") from None

        sello, refresco = _sello(cliente, cfg, _dataset(cfg, nombre_modelo))
        usuario = _usuario_rls(cfg, quien)
        antes = _informe.cache_info().hits
        filas, segundos, truncado = _informe(
            nombre_modelo, sello, usuario, _quien_filtra(nombre_modelo, quien), nombre,
            plantillas.clave_cache(parametros),
        )
        de_cache = _informe.cache_info().hits > antes
        log.info("informe=%s/%s filas=%s cache=%s quien=%s", nombre_modelo, nombre, len(filas), de_cache, quien)
        return _json(
            {
                "informe": nombre,
                "filas": len(filas),
                "truncado": truncado,
                "deCache": de_cache,
                "datoHasta": refresco.get("endTime"),
                "segundosConsulta": round(segundos, 3),
                "valor": filas,
            }
        )
    except Exception as e:  # noqa: BLE001
        return _fallo(e)


@app.timer_trigger(
    schedule="0 */5 * * * *", arg_name="temporizador", run_on_startup=True
)
def precalentar(temporizador: func.TimerRequest) -> None:
    """Mantiene viva la instancia y la cache caliente. Sin esto, la primera
    persona que entra despues de un rato paga el calculo de los siete modelos.

    Es el efecto de `alwaysReady` sin su coste: `alwaysReady` factura una
    instancia 24x7 (~20 EUR/mes), y esto son 288 ejecuciones al dia que casi
    siempre solo leen un diccionario. Trabajo de verdad solo hay cuando el
    modelo se ha refrescado y el sello cambia, que es justo cuando interesa:
    recalienta el timer, no la persona que abre la portada.

    Llama a `_metadatos` directamente, sin pasar por HTTP: no hay token que
    pedir ni Easy Auth que atravesar. `usuario=""` vale para todos porque
    `IMPERSONAR_USUARIO` esta apagado; si se enciende, la cache pasa a estar
    partida por persona y esto solo calentaria la parte comun.

    Nunca propaga el fallo: un modelo caido no puede tumbar el temporizador ni
    dejar sin calentar a los otros seis.
    """
    cfg, cliente = _servicio()
    if cfg.sintetico:
        return
    for nombre_modelo in MODELOS:
        try:
            sello, _ = _sello(cliente, cfg, _dataset(cfg, nombre_modelo))
            antes = _metadatos.cache_info().hits
            _metadatos(nombre_modelo, sello, "")
            if _metadatos.cache_info().hits == antes:
                log.info("precalentado %s (sello nuevo: %s)", nombre_modelo, sello)
        except Exception:  # noqa: BLE001 - calentar es opcional, fallar no cuenta
            log.warning("no se pudo precalentar %s", nombre_modelo, exc_info=True)


@app.route(route="salud", methods=["GET"])
def salud(req: func.HttpRequest) -> func.HttpResponse:
    """Sin datos de negocio: dice con qué identidad lee y cuándo refrescó el modelo.

    No exige autorización a propósito: es el diagnóstico, y tiene que poder
    contestar justo cuando la autorización es lo que está fallando. Dice si la
    petición traía identidad, que es la mitad de las preguntas de «no me deja».
    """
    try:
        cfg, cliente = _servicio()
        cuerpo = {
            "ok": True,
            "origen": "sintetico" if cfg.sintetico else "modelo semantico",
            "quienLlama": _quien(_principal(req), req),
            "audiencia": cfg.audiencia or None,
            # Mismo orden que `powerbi._token_valido`: si no coincide, el
            # diagnóstico miente sobre qué identidad está leyendo.
            "modoToken": (
                "identidad administrada" if os.environ.get("IDENTITY_ENDPOINT")
                else "az (local)" if cfg.token_por_az
                else "aplicacion"
            ),
            "grupo": cfg.grupo,
            "dataset": cfg.dataset,
            "datasetB2B": cfg.dataset_b2b,
            "datasetTransport": cfg.dataset_transport,
            "datasetServicePlan": cfg.dataset_serviceplan,
            "datasetCompras": cfg.dataset_compras,
            "datasetFinanzas": cfg.dataset_finanzas,
            "datasetStock": cfg.dataset_stock,
            "avisos": list(cfg.avisos),
            "daxLibre": cfg.dax_libre,
            "impersonacion": cfg.impersonar,
            # Aciertos y desalojos de cada cache. `currsize` pegado a `maxsize`
            # con `misses` subiendo es el sintoma de un tope corto: la entrada
            # se desaloja y se vuelve a pagar en consultas a Power BI.
            "caches": {
                nombre: miembro.cache_info()._asdict()
                for nombre, miembro in sorted(globals().items())
                if hasattr(miembro, "cache_info")
            },
        }
        if not cfg.sintetico:
            try:
                cuerpo["ultimoRefresco"] = cliente.ultimo_refresco(cfg.dataset)
            except PowerBIError as e:
                cuerpo["ok"] = False
                cuerpo["ultimoRefresco"] = {"error": e.estado, "detalle": e.detalle[:200]}
        return _json(cuerpo)
    except Exception as e:  # noqa: BLE001
        return _fallo(e)


def _no_existe(tabla: str) -> func.HttpResponse:
    return _json({"error": f"la tabla '{tabla}' no está en el modelo SgiRetail"}, 404)
