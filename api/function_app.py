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

LA CLAVE DE FUNCIÓN NO SOBRA
----------------------------
`auth_level=FUNCTION`: esto sirve **datos de ventas reales**, no una maqueta.
Sin clave, cualquiera con la URL se lleva el modelo entero. En local `func start`
no la exige; en Azure, sí. Si algún día lo consume el portal desde el navegador,
la clave se queda corta —iría dentro de un bundle público— y toca poner Easy
Auth delante, como en la API de Operaciones.

CACHE POR REFRESCO, NO POR RELOJ
--------------------------------
La clave de cache es el `endTime` del último refresco completado. Mientras el
modelo no se refresque, la respuesta guardada no es aproximada: es exacta. Un
TTL inventado sólo acierta por casualidad.
"""
from __future__ import annotations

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

app = func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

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
        if cfg.sintetico:
            raise ConfigError("en modo sintético no hay motor DAX que consultar")

        cuerpo = req.get_json() if req.get_body() else {}
        dax = str(cuerpo.get("dax", "")).strip().lstrip("﻿")
        if not dax:
            raise ConfigError("falta 'dax' en el cuerpo")
        if not dax.upper().startswith(("EVALUATE", "DEFINE")):
            raise ConfigError("el DAX tiene que empezar por EVALUATE o DEFINE")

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
        sello, refresco = _sello(cliente, cfg)
        inv = _inventario(sello)
        nombre = _tabla_valida(req.route_params["tabla"], inv)
        top = _top(req)

        antes = _filas.cache_info().hits
        filas, segundos = _filas(nombre, top, sello)
        de_cache = _filas.cache_info().hits > antes

        log.info("sgiretail tabla=%s top=%s cache=%s", nombre, top, de_cache)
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
    """Sin datos de negocio: dice con qué identidad lee y cuándo refrescó el modelo."""
    try:
        cfg, cliente = _servicio()
        cuerpo = {
            "ok": True,
            "origen": "sintetico" if cfg.sintetico else "modelo semantico",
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
