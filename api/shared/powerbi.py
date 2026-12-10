"""Cliente de Power BI. Lee modelos semanticos y nada mas.

QUE HACE Y QUE NO
-----------------
Dos llamadas, las dos de lectura:

    POST /groups/{g}/datasets/{d}/executeQueries   consulta DAX
    GET  /groups/{g}/datasets/{d}/refreshes?$top=1 fecha del ultimo refresco

`executeQueries` es un POST por diseno de la API -el DAX va en el cuerpo porque
no cabe en una query string-, pero solo admite `EVALUATE`. La API rechaza
`ALTER`, `REFRESH` y cualquier otra cosa. No hay forma de escribir con ella.

Este modulo NO expone ningun metodo que escriba. Si alguien lo necesita algun
dia, que lo anada a proposito y lo justifique por escrito.

PORQUE MIDE EL TIEMPO
---------------------
Cada llamada devuelve los segundos que ha tardado. Es el unico insumo del
calculo de coste: en Flex Consumption se paga GB por segundo, y el segundo lo
marca el ida y vuelta a Power BI. Ver `medir.py` y `04-analisis/08-costes.md`.
"""
from __future__ import annotations

import json
import logging
import os
import subprocess
import threading
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import requests

from .config import Config, ConfigError

log = logging.getLogger(__name__)

API = "https://api.powerbi.com/v1.0/myorg"
RECURSO = "https://analysis.windows.net/powerbi/api"

#: Tope de la API. Una consulta que lo pase devuelve error, no una respuesta
#: recortada en silencio.
LIMITE_FILAS = 100_000
#: Corte de Azure: la peticion se aborta a los 225 s. No lo tocamos, lo sufrimos.
TIMEOUT = 230

#: Cuantos refrescos se piden para encontrar el ultimo COMPLETADO. Con 5 basta:
#: a lo sumo hay uno en curso, y los modelos refrescan como mucho 7 veces al dia.
HISTORIAL_REFRESCOS = 5

#: Consultas DAX a la vez contra Power BI, por proceso.
#:
#: La portada pide siete modelos de golpe y cada `construir_metadatos` abre seis
#: hilos: mas de ochenta consultas simultaneas. Power BI responde 429 con
#: `Retry-After: 60`, y medido el 10/12/2026 en produccion eso dejaba las
#: peticiones en 63 s y agotaba el `functionTimeout` de 120 s.
#:
#: Hacer cola aqui cuesta segundos; el 429 cuesta un minuto por cabeza. El tope
#: es por proceso, asi que depende de que las instancias no se multipliquen
#: (`perInstanceConcurrency` y `maximumInstanceCount` en la Function App).
SIMULTANEAS = int(os.environ.get("PBI_SIMULTANEAS", "6"))
_turno = threading.Semaphore(SIMULTANEAS)


class PowerBIError(RuntimeError):
    """Fallo contra la API. Lleva el codigo HTTP para poder traducirlo arriba."""

    def __init__(self, mensaje: str, estado: int = 0, detalle: str = ""):
        super().__init__(mensaje)
        self.estado = estado
        self.detalle = detalle


@dataclass(frozen=True)
class Resultado:
    """Lo devuelto por una consulta, con su coste en tiempo."""

    filas: list[dict[str, Any]]
    segundos: float
    #: Verdadero si la API corto por el tope de filas. No se ignora en silencio.
    truncado: bool = False


class ClientePowerBI:
    def __init__(self, cfg: Config):
        self._cfg = cfg
        self._sesion = requests.Session()
        self._token: str | None = None
        self._caduca = 0.0

    # ------------------------------------------------------------------ token

    def _token_valido(self) -> str:
        """Token cacheado hasta un minuto antes de caducar.

        Un token nuevo por consulta anadiria ~300 ms a cada llamada, que en este
        servicio es un tercio del tiempo total. Se cachea en el worker.
        """
        if self._token and time.time() < self._caduca - 60:
            return self._token

        # Orden de preferencia, de mas seguro a menos:
        #   1. Identidad administrada  -> no hay secreto en ningun sitio
        #   2. client_credentials      -> secreto en Key Vault
        #   3. az                      -> solo local, para medir
        if os.environ.get("IDENTITY_ENDPOINT"):
            self._token, self._caduca = self._token_identidad()
        elif self._cfg.token_por_az:
            self._token, self._caduca = self._token_az()
        else:
            self._token, self._caduca = self._token_aplicacion()
        return self._token

    @staticmethod
    def _token_expirado(respuesta: requests.Response) -> bool:
        return respuesta.status_code == 401 or (
            respuesta.status_code == 403
            and ("TokenExpired" in respuesta.text or "Access token has expired" in respuesta.text)
        )

    def _token_identidad(self) -> tuple[str, float]:
        """Identidad administrada de la propia Function. EL MODO RECOMENDADO.

        Azure le da a la Function su propia identidad y le entrega el token por
        un canal interno. **No hay contrasena ni secreto en ninguna parte**: ni
        en la configuracion, ni en Key Vault, ni que rotar cuando caduque.

        Para Power BI es un servicio principal mas: se le da permiso sobre el
        area de trabajo igual que a una persona, y necesita el mismo ajuste de
        inquilino "Service principals can use Power BI APIs".

        Por que esto y no la cuenta de servicio de M365: esa cuenta tiene E5,
        Copilot, Power Apps y Power Automate. Guardar su contrasena aqui le da
        a este servicio acceso a todo eso, cuando solo necesita leer cinco
        informes. Ademas, una cuenta de persona con MFA no puede autenticarse
        sin que haya una persona delante.
        """
        punto = os.environ["IDENTITY_ENDPOINT"]
        cabecera = os.environ.get("IDENTITY_HEADER", "")
        r = self._sesion.get(
            punto,
            params={"resource": RECURSO, "api-version": "2019-08-01"},
            headers={"X-IDENTITY-HEADER": cabecera},
            timeout=30,
        )
        if r.status_code != 200:
            raise PowerBIError(
                "no se pudo obtener token de la identidad administrada",
                r.status_code,
                r.text[:400],
            )
        cuerpo = r.json()
        # `expires_on` viene como epoch en texto, no como segundos restantes.
        caduca = cuerpo.get("expires_on")
        try:
            caduca = float(caduca)
        except (TypeError, ValueError):
            caduca = time.time() + 3000
        return cuerpo["access_token"], caduca

    def _token_aplicacion(self) -> tuple[str, float]:
        """client_credentials. Segunda opcion: funciona, pero hay un secreto."""
        url = f"https://login.microsoftonline.com/{self._cfg.tenant_id}/oauth2/v2.0/token"
        r = self._sesion.post(
            url,
            data={
                "grant_type": "client_credentials",
                "client_id": self._cfg.client_id,
                "client_secret": self._cfg.client_secret,
                "scope": f"{RECURSO}/.default",
            },
            timeout=30,
        )
        if r.status_code != 200:
            raise PowerBIError(
                "no se pudo obtener token de aplicacion", r.status_code, r.text[:400]
            )
        cuerpo = r.json()
        return cuerpo["access_token"], time.time() + int(cuerpo.get("expires_in", 3600))

    def _token_az(self) -> tuple[str, float]:
        """Token del usuario de `az`. SOLO local: en Azure no existe `az`."""
        try:
            salida = subprocess.run(
                ["az", "account", "get-access-token", "--resource", RECURSO, "-o", "json"],
                capture_output=True,
                text=True,
                timeout=60,
                shell=True,
            )
        except FileNotFoundError:
            raise ConfigError("`az` no esta instalado y no hay CLIENT_SECRET") from None
        if salida.returncode != 0:
            raise ConfigError(
                "`az account get-access-token` fallo. Haz `az login` primero.\n"
                + salida.stderr[:400]
            )
        cuerpo = json.loads(salida.stdout)
        caducidad = cuerpo.get("expires_on")
        try:
            instante_caducidad = float(caducidad)
        except (TypeError, ValueError):
            try:
                instante_caducidad = datetime.fromisoformat(str(cuerpo["expiresOn"])).astimezone().timestamp()
            except (KeyError, TypeError, ValueError):
                instante_caducidad = time.time() + int(cuerpo.get("expires_in", 300))
        return cuerpo["accessToken"], instante_caducidad

    # --------------------------------------------------------------- lecturas

    def consultar(self, dataset: str, dax: str, usuario: str | None = None) -> Resultado:
        """Ejecuta un `EVALUATE` y devuelve filas y segundos.

        Reintenta el 429 respetando `Retry-After`. Si recibe 401 o un 403 con
        `TokenExpired`, descarta el token y obtiene uno nuevo una vez.
        """
        url = f"{API}/groups/{self._cfg.grupo}/datasets/{dataset}/executeQueries"
        peticion: dict[str, Any] = {
            "queries": [{"query": dax}],
            "serializerSettings": {"includeNulls": True},
        }
        if usuario:
            # RLS: la consulta se evalúa con los roles de esta persona. Sólo vale
            # para modelos con roles; ver `Config.impersonar`.
            peticion["impersonatedUserName"] = usuario
        cuerpo = json.dumps(peticion, ensure_ascii=False).encode("utf-8")

        reintentos_token = 1
        for intento in range(self._cfg.reintentos + 1):
            cabeceras = {
                "Authorization": f"Bearer {self._token_valido()}",
                # charset explicito: las columnas llevan enes y acentos
                # (`Calendario[AnoSemanaKey]`). Sin esto el DAX falla con
                # "column cannot be found", que despista mucho.
                "Content-Type": "application/json; charset=utf-8",
            }
            arranque = time.perf_counter()
            with _turno:
                r = self._sesion.post(url, data=cuerpo, headers=cabeceras, timeout=TIMEOUT)
            segundos = time.perf_counter() - arranque

            if r.status_code == 200:
                return self._parsear(r.json(), segundos)

            if self._token_expirado(r) and reintentos_token:
                reintentos_token -= 1
                self._token = None
                self._caduca = 0.0
                continue

            if r.status_code == 429 and intento < self._cfg.reintentos:
                espera = int(r.headers.get("Retry-After", 20))
                log.warning("429 de Power BI, esperando %ss", espera)
                time.sleep(espera)
                continue

            raise PowerBIError(
                f"executeQueries devolvio {r.status_code}",
                r.status_code,
                r.text[:600],
            )

        raise PowerBIError("executeQueries agoto los reintentos", 429)

    @staticmethod
    def _parsear(cuerpo: dict, segundos: float) -> Resultado:
        try:
            tabla = cuerpo["results"][0]["tables"][0]
        except (KeyError, IndexError):
            raise PowerBIError("respuesta sin tabla", 200, json.dumps(cuerpo)[:400]) from None
        filas = tabla.get("rows", [])
        return Resultado(filas=filas, segundos=segundos, truncado=len(filas) >= LIMITE_FILAS)

    def ultimo_refresco(self, dataset: str) -> dict[str, Any] | None:
        """Ultimo refresco COMPLETADO. Es la clave de cache y el aviso de frescura.

        NO devuelve el primero del historial. Un refresco en curso aparece el
        primero con `status: "Unknown"` y **sin `endTime`**, y eso rompia dos
        cosas, medido el 25/11/2026 con tres modelos refrescando a la vez:

          1. La cabecera del site se quedaba sin fecha durante cada refresco.
             `SgiRetail` refresca 7 veces al dia y tarda ~15 min: casi dos horas
             diarias sin fecha.
          2. Peor: el sello de cache pasaba a ser la cadena "None", igual en
             todos los refrescos. `lru_cache` no tiene caducidad, asi que un
             resultado guardado durante un refresco se seguia sirviendo en el
             siguiente, y en el siguiente. Datos viejos servidos como buenos,
             sin ningun error.

        Por eso se piden varios y se devuelve el primero que tenga `endTime`. Se
        anade `enCurso` para que el site pueda decir "actualizando" en vez de
        callarse.

        Devuelve None solo si no hay ningun refresco completado en el historial.
        """
        url = (
            f"{API}/groups/{self._cfg.grupo}/datasets/{dataset}"
            f"/refreshes?$top={HISTORIAL_REFRESCOS}"
        )
        r = self._sesion.get(
            url,
            headers={"Authorization": f"Bearer {self._token_valido()}"},
            timeout=30,
        )
        if self._token_expirado(r):
            self._token = None
            self._caduca = 0.0
            r = self._sesion.get(
                url,
                headers={"Authorization": f"Bearer {self._token_valido()}"},
                timeout=30,
            )
        if r.status_code != 200:
            raise PowerBIError(
                f"refreshes devolvio {r.status_code}", r.status_code, r.text[:400]
            )
        valores = r.json().get("value", [])
        en_curso = any(not v.get("endTime") for v in valores)
        for v in valores:
            if v.get("endTime"):
                return {**v, "enCurso": en_curso}
        return None
