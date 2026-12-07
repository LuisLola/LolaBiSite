"""Modo sin Power BI: filas inventadas con el esquema real del espejo de SAP.

**No es el camino normal.** Por defecto la API lee el modelo semántico SgiRetail
(`modelo.py` + `shared/powerbi.py`). Esto se enciende con `SGIRETAIL_SINTETICO=true`
y existe para una sola cosa: poder programar el portal sin acceso al área de
trabajo de Power BI —mientras el servicio principal no esté dado de alta, o sin
`az login` delante.

Los nombres y tipos de columna son reales: salen de `docs/DICCIONARIO-DE-DATOS.md`
del repositorio de migración, volcados a `tablas.json`. Las tablas son las diez
del espejo de SAP, no las del modelo semántico: en modo sintético no hay modelo
al que preguntar cómo se llaman sus tablas.

Las filas son deterministas: la misma tabla y la misma posición devuelven
siempre lo mismo, así una prueba de React puede comparar contra un valor fijo.

Comprobación:  python datos.py
"""
from __future__ import annotations

import json
import random
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ESQUEMA: dict = json.loads(
    (Path(__file__).parent / "tablas.json").read_text(encoding="utf-8")
)["tablas"]

FILAS_POR_TABLA = 500
_ORIGEN = date(2026, 1, 1)
_NS = uuid.UUID("5f662917-4305-4545-bd15-7a9d55c155a5")  # fijo: ids reproducibles

# ponytail: el tipo no basta. En SAP casi todo llega como nvarchar(max), así que
# un importe y un nombre de tienda tienen el mismo tipo. Se mira el nombre de la
# columna para que fechas e importes salgan con pinta de fecha e importe. Si hace
# falta más realismo (catálogo de tiendas, EANs válidos), es ampliar estas listas.
_IMPORTE = ("precio", "total", "importe", "venta", "coste", "pvp", "objetivo")
_CANTIDAD = ("quantity", "cantidad", "unidades", "aforo", "stock", "linenum")
_FECHA = ("fecha", "date", "data")
_SINO = ("activo", "canceled", "congelado", "sostenible")
_MONEDA = ("moneda", "currency")
_CODIGO = ("code", "key", "ticket", "doc", "num", "ean", "referencia")


def tablas() -> list[str]:
    return sorted(ESQUEMA)


def columnas(tabla: str) -> list[dict]:
    return ESQUEMA[tabla]["columnas"]


def inventario() -> dict:
    """La misma forma que `modelo.inventario()`, para que el endpoint no se entere."""
    return {
        t: {
            "nombre": t,
            "oculta": False,
            "almacen": "Sintetico",
            "columnas": [{"nombre": c["nombre"], "tipo": c["tipo"]} for c in columnas(t)],
        }
        for t in tablas()
    }


def _valor(tabla: str, col: dict, i: int, rnd: random.Random):
    nombre, tipo = col["nombre"], col["tipo"]

    if tipo == "uniqueidentifier":
        return str(uuid.uuid5(_NS, f"{tabla}:{nombre}:{i}"))
    if tipo.startswith("datetime"):
        return (
            datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(hours=i * 7)
        ).isoformat()
    if tipo == "float":
        if any(p in nombre for p in _CANTIDAD):
            return float(rnd.randint(1, 40))  # unidades, no decimales de 4 cifras
        return round(rnd.uniform(1, 2500), 2)

    if "hora" in nombre:
        return f"{(i * 7) % 24:02d}:{(i * 13) % 60:02d}:00"
    if any(p in nombre for p in _FECHA):
        return (_ORIGEN + timedelta(days=i % 330)).isoformat()
    if any(p in nombre for p in _IMPORTE):
        return f"{rnd.uniform(5, 3000):.2f}"
    if any(p in nombre for p in _CANTIDAD):
        return str(rnd.randint(1, 40))
    if any(p in nombre for p in _SINO):
        return rnd.choice(("S", "N"))
    if any(p in nombre for p in _MONEDA):
        return "EUR"
    if nombre.endswith("id") or any(p in nombre for p in _CODIGO):
        return f"{nombre.upper()}-{i:05d}"
    return f"{nombre} {i:04d}"


def fila(tabla: str, i: int) -> dict:
    rnd = random.Random(f"{tabla}:{i}")
    return {c["nombre"]: _valor(tabla, c, i, rnd) for c in columnas(tabla)}


def filas(tabla: str, top: int = 50, skip: int = 0) -> list[dict]:
    """Página de filas. `top` se recorta a [1, 1000]; `skip` nunca es negativo."""
    top = max(1, min(int(top), 1000))
    skip = max(0, int(skip))
    return [fila(tabla, i) for i in range(skip, min(skip + top, FILAS_POR_TABLA))]


def _comprobacion() -> None:
    assert len(tablas()) == 10, tablas()
    assert "ventas_canales_retail_online" in tablas()

    # misma petición, mismo resultado
    assert fila("lol_pbitiendas", 3) == fila("lol_pbitiendas", 3)

    # las columnas que entrega son exactamente las del esquema
    f = fila("ventas_canales_retail_online", 0)
    assert set(f) == {c["nombre"] for c in columnas("ventas_canales_retail_online")}
    assert all(v is not None for v in f.values())

    # tipos: uuid válido, fecha ISO, float de verdad
    uuid.UUID(f["ventas_canales_retail_onlineid"])
    datetime.fromisoformat(f["ticketdata"])
    assert isinstance(f["linetotal"], float)

    # paginación: sin solapes, sin huecos y con el tope respetado
    p1 = filas("catalogoproducto", top=10, skip=0)
    p2 = filas("catalogoproducto", top=10, skip=10)
    assert len(p1) == len(p2) == 10
    assert p1[-1] != p2[0]
    assert p2[0] == fila("catalogoproducto", 10)
    assert len(filas("catalogoproducto", top=99999)) == FILAS_POR_TABLA
    assert len(filas("catalogoproducto", top=0)) == 1
    assert filas("catalogoproducto", top=5, skip=-7) == p1[:5]
    assert filas("catalogoproducto", skip=FILAS_POR_TABLA) == []

    # el inventario sale con la misma forma que el del modelo semántico
    inv = inventario()
    assert set(inv) == set(tablas())
    assert set(inv["objetivosretail"]) == {"nombre", "oculta", "almacen", "columnas"}
    assert inv["objetivosretail"]["columnas"][0].keys() == {"nombre", "tipo"}

    print(f"OK · {len(tablas())} tablas · {FILAS_POR_TABLA} filas cada una")


if __name__ == "__main__":
    _comprobacion()
