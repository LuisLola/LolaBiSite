"""Configuracion de la API de pruebas del Portal BI. Solo lectura.

Copiada y recortada de `Lola-Seguimiento-Compras/api/shared/config.py`, que es la
API que ya lee modelos semanticos en produccion. Aqui sobra casi todo: dos modelos
(`SgiRetail` y `B2BSalesOrder`) y ninguna decision de negocio.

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

#: `B2BSalesOrder`, pedidos de venta B2B. Listado el 08/12/2026 en la misma área.
DATASET_B2B = "96734227-73a9-4f5b-8619-7a2094330e58"
#: TransportsTracking: seguimiento de envíos B2B y B2C (informe «LC - Analisis Transportes»).
DATASET_TRANSPORT = "026b01c0-4edb-42be-a414-bcc370a453d5"
#: «Plan de Servicio B2B» (cartera pendiente y su cobertura por quincena).
DATASET_SERVICEPLAN = "bef6e96c-03d1-45e9-b35e-a2f93720d04a"
#: `PurchaseOrders`: compras, entradas, traslados y estado RMT. Listado el 08/12/2026.
DATASET_COMPRAS = "cec58152-88d0-4b08-bc4b-3a633ffc9a7f"
#: «Finanzas»: apuntes contables y planes de cuentas (PyG legal y de gestión, balance).
DATASET_FINANZAS = "f40939af-1b68-4202-a2d4-2573f8e6eb84"
DATASET_STOCK = "2931e099-2833-4273-b97d-691ed619394f"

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
    #: Habilita `POST /api/sgiretail/consulta` (DAX escrito por quien llama).
    #: Apagado por defecto: el portal usa los informes con nombre, que validan
    #: cada parámetro. Encenderlo da a cualquier usuario autorizado el modelo
    #: entero con la identidad de la Function. Sólo para diagnóstico.
    dax_libre: bool = False
    #: Ejecuta cada consulta como la persona que llama (`impersonatedUserName`),
    #: para que apliquen los roles RLS del modelo. Sólo funciona si el modelo
    #: TIENE roles RLS; si no, Power BI rechaza la consulta.
    impersonar: bool = False
    grupo: str = GRUPO_TEST
    dataset: str = DATASET_SGIRETAIL
    dataset_b2b: str = DATASET_B2B
    dataset_transport: str = DATASET_TRANSPORT
    dataset_serviceplan: str = DATASET_SERVICEPLAN
    dataset_compras: str = DATASET_COMPRAS
    dataset_finanzas: str = DATASET_FINANZAS
    dataset_stock: str = DATASET_STOCK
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
    dax_libre = os.environ.get("PERMITIR_DAX_LIBRE", "").strip().lower() in ("1", "true", "si")
    impersonar = os.environ.get("IMPERSONAR_USUARIO", "").strip().lower() in ("1", "true", "si")

    avisos: list[str] = []
    por_az = not (tenant and cliente and secreto)

    if sin_auth:
        avisos.append(
            "PERMITIR_SIN_AUTH activo: se sirve sin identidad. Sólo vale en local."
        )
    if dax_libre:
        avisos.append(
            "PERMITIR_DAX_LIBRE activo: /consulta acepta DAX arbitrario de quien llame"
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
        dax_libre=dax_libre,
        impersonar=impersonar,
        grupo=os.environ.get("GRUPO_POWERBI", GRUPO_TEST).strip() or GRUPO_TEST,
        dataset=os.environ.get("DATASET_SGIRETAIL", DATASET_SGIRETAIL).strip() or DATASET_SGIRETAIL,
        dataset_b2b=os.environ.get("DATASET_B2B", DATASET_B2B).strip() or DATASET_B2B,
        dataset_transport=os.environ.get("DATASET_TRANSPORT", DATASET_TRANSPORT).strip() or DATASET_TRANSPORT,
        dataset_serviceplan=os.environ.get("DATASET_SERVICEPLAN", DATASET_SERVICEPLAN).strip() or DATASET_SERVICEPLAN,
        dataset_compras=os.environ.get("DATASET_COMPRAS", DATASET_COMPRAS).strip() or DATASET_COMPRAS,
        dataset_finanzas=os.environ.get("DATASET_FINANZAS", DATASET_FINANZAS).strip() or DATASET_FINANZAS,
        dataset_stock=os.environ.get("DATASET_STOCK", DATASET_STOCK).strip() or DATASET_STOCK,
        reintentos=_entero("REINTENTOS_429", 3),
        token_por_az=por_az,
        sintetico=sintetico,
        avisos=tuple(avisos),
    )
