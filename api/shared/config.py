"""Configuracion de la API de pruebas del Portal BI. Solo lectura.

Copiada y recortada de `Lola-Seguimiento-Compras/api/shared/config.py`, que es la
API que ya lee modelos semanticos en produccion. Aqui sobra casi todo: un solo
modelo (`SgiRetail`) y ninguna decision de negocio.

IDENTIDAD, por orden de preferencia (lo resuelve `powerbi._token_valido`):

  1. Identidad administrada de la Function  -> en Azure, sin ningun secreto.
  2. `CLIENT_ID` + `CLIENT_SECRET`          -> client_credentials, secreto en Key Vault.
  3. `az account get-access-token`          -> SOLO local; en Azure no hay `az`.

Los modos 1 y 2 necesitan dos cosas en Power BI, y sin ellas sale 401/403:
  · el servicio principal con acceso al area de trabajo (rol Viewer basta);
  · el ajuste de inquilino "Service principals can use Power BI APIs" activo.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

#: Area de trabajo `PowerBI Lola :: Test`. Es la que tiene los modelos vivos,
#: con actualizacion programada. Mismo GUID que usa la API de Operaciones.
GRUPO_TEST = "ada8506c-8d95-45ab-a86b-962ad287a785"

#: El modelo que sirve esta API. Listado el 24/11/2026 en `PowerBI Lola :: Test`.
DATASET_SGIRETAIL = "d60342f1-11a2-44a3-a79f-c4851b49d859"

#: Nombre de tabla aceptable antes de mirar el modelo. Es el primer filtro, no el
#: unico: el de verdad es la lista blanca que sale de `INFO.VIEW.TABLES()`.
NOMBRE_TABLA = re.compile(r"^[\w .\-]{1,128}$", re.UNICODE)


class ConfigError(RuntimeError):
    """Falta configuracion o es invalida. Se responde 400/500, nunca 200 a medias."""


def _entero(nombre: str, defecto: int) -> int:
    crudo = os.environ.get(nombre, "").strip()
    if not crudo:
        return defecto
    try:
        return int(crudo)
    except ValueError:
        raise ConfigError(f"{nombre} no es un entero: {crudo!r}") from None


@dataclass(frozen=True)
class Config:
    tenant_id: str
    client_id: str
    client_secret: str
    #: App ID URI de la app registration que expone este API. Es la audiencia que
    #: valida Easy Auth; aquí sólo se enseña en `/api/salud` para poder
    #: diagnosticar. Quien corta es la presencia del principal inyectado.
    audiencia: str = ""
    #: Deja pasar sin identidad. SÓLO para desarrollo local, donde no hay Easy
    #: Auth delante. Si aparece en Azure, el endpoint queda abierto a cualquiera.
    permitir_sin_auth: bool = False
    grupo: str = GRUPO_TEST
    dataset: str = DATASET_SGIRETAIL
    #: Tope de reintentos ante 429. La API devuelve `Retry-After`; se respeta.
    reintentos: int = 3
    #: Modo local: sin secreto, el token sale de `az`. Nunca debe ser True en Azure.
    token_por_az: bool = False
    #: Sin Power BI delante: sirve filas inventadas con el esquema real (`datos.py`).
    #: Es para programar el portal sin acceso al area de trabajo, no para desplegar.
    sintetico: bool = False
    avisos: tuple[str, ...] = field(default_factory=tuple)


def cargar() -> Config:
    tenant = os.environ.get("TENANT_ID", "").strip()
    cliente = os.environ.get("CLIENT_ID", "").strip()
    secreto = os.environ.get("CLIENT_SECRET", "")
    sintetico = os.environ.get("SGIRETAIL_SINTETICO", "").strip().lower() in ("1", "true", "si")
    audiencia = os.environ.get("API_AUDIENCE", "").strip()
    sin_auth = os.environ.get("PERMITIR_SIN_AUTH", "").strip().lower() in ("1", "true", "si")

    avisos: list[str] = []
    por_az = not (tenant and cliente and secreto)

    if sin_auth:
        avisos.append(
            "PERMITIR_SIN_AUTH activo: se sirve sin identidad. Sólo vale en local."
        )
    if sintetico:
        avisos.append(
            "SGIRETAIL_SINTETICO activo: los datos son inventados, no salen del modelo"
        )
    elif por_az and not os.environ.get("IDENTITY_ENDPOINT"):
        avisos.append(
            "sin CLIENT_SECRET: el token sale de `az account get-access-token`. "
            "Modo local; en Azure esto no arranca."
        )

    return Config(
        tenant_id=tenant,
        client_id=cliente,
        client_secret=secreto,
        audiencia=audiencia,
        permitir_sin_auth=sin_auth,
        grupo=os.environ.get("GRUPO_POWERBI", GRUPO_TEST).strip() or GRUPO_TEST,
        dataset=os.environ.get("DATASET_SGIRETAIL", DATASET_SGIRETAIL).strip() or DATASET_SGIRETAIL,
        reintentos=_entero("REINTENTOS_429", 3),
        token_por_az=por_az,
        sintetico=sintetico,
        avisos=tuple(avisos),
    )
