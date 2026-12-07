"""API del Portal BI: lee el modelo semántico SgiRetail. Azure Functions v2.

    GET  /api/sgiretail                  las tablas del modelo, con sus columnas
    GET  /api/sgiretail/{tabla}          filas          (?top=100)
    GET  /api/sgiretail/{tabla}/esquema  sólo columnas y tipos
    POST /api/sgiretail/consulta         DAX propio     {"dax": "EVALUATE ..."}
    GET  /api/salud                      identidad, modelo y último refresco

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
from functools import lru_cache

import azure.functions as func

import datos
import modelo
from shared.config import NOMBRE_TABLA, Config, ConfigError, cargar
from shared.powerbi import ClientePowerBI, PowerBIError

log = logging.getLogger(__name__)

app = func.FunctionApp(http_auth_level=func.AuthLevel.ANONYMOUS)

_cfg: Config | None = None
_cliente: ClientePowerBI | None = None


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


def _sello(cliente: ClientePowerBI, cfg: Config) -> tuple[str, dict]:
    """Clave de cache: el `endTime` del último refresco COMPLETADO.

    `or`, no el defecto de `.get`: si la clave existe valiendo None, el sello
    sería la cadena "None", igual en todos los refrescos, y la cache serviría
    datos viejos como buenos. Ver `powerbi.ultimo_refresco`.
    """
    if cfg.sintetico:
        return "sintetico", {}
    refresco = cliente.ultimo_refresco(cfg.dataset) or {}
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


@lru_cache(maxsize=4)
def _inventario(sello: str) -> dict:
    """Tablas y columnas del modelo. Dos consultas por refresco, no por petición.

    `sello` no se usa dentro: está en la firma para formar la clave de cache.
    """
    cfg, cliente = _servicio()
    if cfg.sintetico:
        return datos.inventario()
    tablas = cliente.consultar(cfg.dataset, modelo.INFO_TABLAS)
    columnas = cliente.consultar(cfg.dataset, modelo.INFO_COLUMNAS)
    return modelo.inventario(tablas.filas, columnas.filas)


@lru_cache(maxsize=64)
def _filas(tabla: str, top: int, sello: str) -> tuple[list, float]:
    cfg, cliente = _servicio()
    if cfg.sintetico:
        return datos.filas(tabla, top=top), 0.0
    r = cliente.consultar(cfg.dataset, modelo.dax_filas(tabla, top))
    return modelo.limpiar(r.filas), r.segundos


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

        cuerpo = req.get_json() if req.get_body() else {}
        dax = str(cuerpo.get("dax", "")).strip().lstrip("﻿")
        if not dax:
            raise ConfigError("falta 'dax' en el cuerpo")
        if not dax.upper().startswith(("EVALUATE", "DEFINE")):
            raise ConfigError("el DAX tiene que empezar por EVALUATE o DEFINE")

        log.info("consulta DAX quien=%s", quien)
        r = cliente.consultar(cfg.dataset, dax)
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
            "avisos": list(cfg.avisos),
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
