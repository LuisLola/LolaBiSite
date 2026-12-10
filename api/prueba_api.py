"""Prueba de las rutas sin red: Power BI falso y peticiones fabricadas a mano.

No hace falta `func start`, ni token, ni acceso al área de trabajo: se invocan
las funciones con un `HttpRequest` construido aquí y un cliente de Power BI de
mentira. Lo que comprueba es lo que puede romperse de verdad:

  · el modo sintético y el modo modelo devuelven la misma forma de respuesta;
  · lo que llega por la URL no entra en el DAX si no está en el modelo;
  · `top` fuera de rango no llega a generar consulta;
  · la cache responde a la segunda llamada sin volver a preguntar;
  · un 403 de Power BI se traduce a 502 diciendo qué revisar, no a un cero;
  · **sin el principal de Easy Auth, 401 y no se consulta nada del modelo.**

    cd api
    python prueba_api.py        # OK en cuatro bloques

Requiere `pip install -r requirements.txt` (sólo por `azure-functions`).
"""
from __future__ import annotations

import base64
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import azure.functions as func  # noqa: E402

os.environ["SGIRETAIL_SINTETICO"] = "true"
os.environ["PERMITIR_SIN_AUTH"] = "true"

import function_app as fa  # noqa: E402
from shared.powerbi import PowerBIError, Resultado  # noqa: E402

#: Lo mismo que inyecta Easy Auth en la cabecera `X-MS-CLIENT-PRINCIPAL`.
PRINCIPAL = base64.b64encode(
    json.dumps(
        {
            "auth_typ": "aad",
            "claims": [{"typ": "preferred_username", "val": "luisdiaz@lolacasademunt.com"}],
        }
    ).encode()
).decode()


def pide(f, params=None, rp=None, body=None, metodo="GET", principal=False):
    cabeceras = {}
    if body is not None:
        cabeceras["Content-Type"] = "application/json"
    if principal:
        cabeceras["X-MS-CLIENT-PRINCIPAL"] = PRINCIPAL
    r = func.HttpRequest(
        method=metodo,
        url="http://localhost:7071/api/x",
        params=params or {},
        route_params=rp or {},
        body=json.dumps(body).encode() if body is not None else b"",
        headers=cabeceras,
    )
    res = f(r)
    return res.status_code, json.loads(res.get_body())


class ClienteFalso:
    """Un Power BI de mentira: responde a las dos consultas INFO y a TOPN."""

    def __init__(self):
        self.consultas: list[str] = []

    def ultimo_refresco(self, ds):
        return {"endTime": "2026-12-07T07:19:43Z", "status": "Completed", "enCurso": False}

    def consultar(self, ds, dax, usuario=None):
        self.consultas.append(dax)
        if "INFO.VIEW.TABLES" in dax:
            return Resultado(
                filas=[
                    {"[nombre]": "LOL_PBISGIRETAIL", "[oculta]": False, "[almacen]": "Import"},
                    {"[nombre]": "Calendario", "[oculta]": False, "[almacen]": "Import"},
                    {"[nombre]": "LocalDateTable_x", "[oculta]": True, "[almacen]": "Import"},
                ],
                segundos=0.4,
            )
        if "INFO.VIEW.COLUMNS" in dax:
            return Resultado(
                filas=[
                    {"[tabla]": "LOL_PBISGIRETAIL", "[nombre]": "Temporada", "[tipo]": "String"},
                    {"[tabla]": "LOL_PBISGIRETAIL", "[nombre]": "Cantidad", "[tipo]": "Double"},
                ],
                segundos=0.3,
            )
        if "TOPN" in dax:
            return Resultado(
                filas=[{"LOL_PBISGIRETAIL[Temporada]": "F26", "LOL_PBISGIRETAIL[Cantidad]": 2.0}],
                segundos=1.2,
            )
        return Resultado(filas=[{"[uds]": 7}], segundos=0.9)


class ClienteRoto(ClienteFalso):
    """Power BI que rechaza la identidad: el 403 de un permiso que falta."""

    def ultimo_refresco(self, ds):
        raise PowerBIError("403", 403, "no access")


def _reiniciar(cliente, **entorno) -> None:
    """Config y caches a cero, con el entorno que pida cada bloque."""
    os.environ.update(entorno)
    fa._cfg = None
    # Todas las `lru_cache` del módulo, no una lista fija: una cache nueva que
    # nadie añada aquí hace que un bloque herede el resultado del anterior y
    # pase por razones falsas.
    for miembro in vars(fa).values():
        if hasattr(miembro, "cache_clear"):
            miembro.cache_clear()
    fa._servicio()
    fa._cliente = cliente


def prueba_sintetico() -> None:
    _reiniciar(None, SGIRETAIL_SINTETICO="true", PERMITIR_SIN_AUTH="true")

    e, b = pide(fa.catalogo)
    assert e == 200 and b["origen"] == "sintetico" and len(b["valor"]) == 10, b
    e, b = pide(fa.tabla, {"top": "3"}, {"tabla": "objetivosretail"})
    assert e == 200 and b["filas"] == 3, b
    # sin modelo detrás no hay motor DAX al que preguntar, y se dice
    assert pide(fa.consulta, body={"dax": "EVALUATE T"}, metodo="POST")[0] == 400
    print("OK · modo sintetico")


def prueba_modelo() -> ClienteFalso:
    falso = ClienteFalso()
    _reiniciar(falso, SGIRETAIL_SINTETICO="false", PERMITIR_SIN_AUTH="true", PERMITIR_DAX_LIBRE="true")

    e, b = pide(fa.catalogo)
    assert e == 200 and b["origen"] == "modelo semantico", b
    # el ruido que Power BI genera por cada campo fecha no se sirve
    assert [t["tabla"] for t in b["valor"]] == ["Calendario", "LOL_PBISGIRETAIL"], b
    assert b["datoHasta"] == "2026-12-07T07:19:43Z"

    e, b = pide(fa.tabla, {"top": "5"}, {"tabla": "LOL_PBISGIRETAIL"})
    assert e == 200 and b["valor"] == [{"Temporada": "F26", "Cantidad": 2.0}], b
    assert "EVALUATE TOPN( 5, 'LOL_PBISGIRETAIL' )" in falso.consultas
    assert b["deCache"] is False
    # segunda llamada igual: misma respuesta, sin volver a Power BI
    assert pide(fa.tabla, {"top": "5"}, {"tabla": "LOL_PBISGIRETAIL"})[1]["deCache"] is True

    e, b = pide(fa.esquema, {}, {"tabla": "LOL_PBISGIRETAIL"})
    assert e == 200 and [c["nombre"] for c in b["valor"]] == ["Cantidad", "Temporada"], b

    assert pide(fa.tabla, {}, {"tabla": "LocalDateTable_x"})[0] == 404
    assert pide(fa.tabla, {}, {"tabla": "NoExiste"})[0] == 404
    assert pide(fa.tabla, {"top": "99999"}, {"tabla": "LOL_PBISGIRETAIL"})[0] == 400
    assert pide(fa.tabla, {"top": "cero"}, {"tabla": "LOL_PBISGIRETAIL"})[0] == 400
    # nada de lo anterior llegó a convertirse en DAX
    assert not any("NoExiste" in c or "LocalDateTable" in c for c in falso.consultas)

    e, b = pide(fa.consulta, body={"dax": 'EVALUATE ROW("uds", 7)'}, metodo="POST")
    assert e == 200 and b["valor"] == [{"uds": 7}], b
    assert pide(fa.consulta, body={"dax": "DROP TABLE x"}, metodo="POST")[0] == 400
    assert pide(fa.consulta, body={}, metodo="POST")[0] == 400

    e, b = pide(fa.salud)
    assert e == 200 and b["ok"] and b["ultimoRefresco"]["status"] == "Completed", b
    # apagado (el valor por defecto), el DAX libre no llega al modelo
    _reiniciar(falso, PERMITIR_DAX_LIBRE="false")
    n = len(falso.consultas)
    assert pide(fa.consulta, body={"dax": 'EVALUATE ROW("uds", 7)'}, metodo="POST")[0] == 403
    assert len(falso.consultas) == n
    print("OK · modelo semantico")
    return falso


def prueba_fallo_de_power_bi() -> None:
    _reiniciar(ClienteRoto(), SGIRETAIL_SINTETICO="false", PERMITIR_SIN_AUTH="true")

    # Un permiso que falta no se sirve como cero: 502 diciendo qué revisar.
    e, b = pide(fa.catalogo)
    assert e == 502 and "revisar" in b, (e, b)
    e, b = pide(fa.salud)
    assert e == 200 and b["ok"] is False, b
    print("OK · 403 de Power BI traducido")


def prueba_easy_auth() -> None:
    falso = ClienteFalso()
    _reiniciar(falso, SGIRETAIL_SINTETICO="false", PERMITIR_SIN_AUTH="false")

    for f, rp in (
        (fa.catalogo, None),
        (fa.tabla, {"tabla": "LOL_PBISGIRETAIL"}),
        (fa.esquema, {"tabla": "LOL_PBISGIRETAIL"}),
    ):
        assert pide(f, {}, rp)[0] == 401, f
    assert pide(fa.consulta, body={"dax": "EVALUATE T"}, metodo="POST")[0] == 401
    # lo importante: sin identidad no se ha leído nada del modelo
    assert falso.consultas == [], falso.consultas

    assert pide(fa.catalogo, principal=True)[0] == 200
    e, b = pide(fa.tabla, {"top": "2"}, {"tabla": "LOL_PBISGIRETAIL"}, principal=True)
    assert e == 200 and b["filas"] == 1, b

    # salud contesta siempre: es el diagnóstico de por qué no deja pasar
    assert pide(fa.salud)[1]["quienLlama"] == "sin-identidad"
    assert pide(fa.salud, principal=True)[1]["quienLlama"] == "luisdiaz@lolacasademunt.com"
    print("OK · Easy Auth")


def prueba_precalentar() -> None:
    """El temporizador intenta los siete modelos y nunca propaga un fallo.

    El cliente de mentira solo tiene dos tablas, asi que ningun modelo llega a
    construirse: lo que se comprueba aqui es justo el contrato del temporizador,
    que es intentarlos todos y tragarse lo que falle. Que la cache se llene de
    verdad se ve en produccion en `/api/salud`, con `hits` subiendo.
    """
    falso = ClienteFalso()
    _reiniciar(falso, SGIRETAIL_SINTETICO="false", PERMITIR_SIN_AUTH="true")

    fa.precalentar(None)  # no lanza, pase lo que pase
    assert fa._metadatos.cache_info().misses == len(fa.MODELOS), fa._metadatos.cache_info()

    # en modo sintetico no hay nada que calentar: ni consulta ni revienta
    sintetico = ClienteFalso()
    _reiniciar(sintetico, SGIRETAIL_SINTETICO="true")
    fa.precalentar(None)
    assert sintetico.consultas == [], sintetico.consultas
    assert fa._metadatos.cache_info().misses == 0

    # un Power BI caido tampoco tumba el temporizador
    _reiniciar(ClienteRoto(), SGIRETAIL_SINTETICO="false")
    fa.precalentar(None)
    print("OK · precalentado")


if __name__ == "__main__":
    prueba_sintetico()
    prueba_modelo()
    prueba_fallo_de_power_bi()
    prueba_easy_auth()
    prueba_precalentar()
