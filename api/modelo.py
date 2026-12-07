"""El DAX contra el modelo semantico SgiRetail y la lectura de su respuesta.

Mismo camino que `/api/ops/compras` de la API de Operaciones: `executeQueries`,
que solo admite `EVALUATE`. No hay forma de escribir en el modelo desde aqui.

QUE TABLA SE PUEDE PEDIR
------------------------
La lista sale del propio modelo con `INFO.VIEW.TABLES()`, no de una lista
escrita a mano: si manana el modelo gana o pierde una tabla, la API lo refleja
sin tocar codigo. Y es ademas la lista blanca: el nombre que llega por la URL
tiene que estar en ella **antes** de entrar en el texto DAX.

`INFO.VIEW.*` y no `INFO.*`: las crudas devuelven 400 contra `executeQueries`
(probado en la API de Operaciones), y las vistas resuelven los identificadores
a nombres.

Comprobacion (no toca la red):  python modelo.py
"""
from __future__ import annotations

from typing import Any

from shared.config import ConfigError

INFO_TABLAS = (
    'EVALUATE SELECTCOLUMNS( INFO.VIEW.TABLES(), "nombre", [Name], '
    '"oculta", [IsHidden], "almacen", [StorageMode] )'
)
INFO_COLUMNAS = (
    'EVALUATE SELECTCOLUMNS( INFO.VIEW.COLUMNS(), "tabla", [Table], "nombre", [Name], '
    '"tipo", [DataType] )'
)

#: Tablas que Power BI genera solo por cada campo fecha. Ruido, no modelo.
PREFIJOS_RUIDO = ("LocalDateTable_", "DateTableTemplate_")

#: Tope de filas por peticion. El de la API son 100 000; este es mucho mas bajo
#: a proposito: es un banco de pruebas para el portal, no una exportacion.
TOPE_FILAS = 1000


def _v(fila: dict, clave: str) -> Any:
    """El valor de una columna del resultado. `executeQueries` las trae entre corchetes."""
    return fila.get(f"[{clave}]", fila.get(clave))


def inventario(filas_tablas: list[dict], filas_columnas: list[dict]) -> dict[str, dict]:
    """`{nombre: {oculta, almacen, columnas}}` a partir de las dos consultas INFO."""
    tablas: dict[str, dict] = {}
    for f in filas_tablas:
        nombre = _v(f, "nombre")
        if not nombre or str(nombre).startswith(PREFIJOS_RUIDO):
            continue
        tablas[str(nombre)] = {
            "nombre": str(nombre),
            "oculta": bool(_v(f, "oculta")),
            "almacen": _v(f, "almacen"),
            "columnas": [],
        }

    for f in filas_columnas:
        tabla, nombre = _v(f, "tabla"), _v(f, "nombre")
        if tabla in tablas and nombre:
            tablas[tabla]["columnas"].append({"nombre": str(nombre), "tipo": _v(f, "tipo")})

    for t in tablas.values():
        t["columnas"].sort(key=lambda c: c["nombre"])
    return dict(sorted(tablas.items()))


def dax_filas(tabla: str, top: int) -> str:
    """`EVALUATE TOPN(top, 'tabla')`.

    `tabla` TIENE que venir ya validada contra el inventario del modelo: aqui se
    concatena en el texto DAX. Se duplica la comilla simple por si acaso, que es
    como se escapa en DAX, pero el cierre de verdad es la lista blanca.
    """
    if not isinstance(top, int) or not 1 <= top <= TOPE_FILAS:
        raise ConfigError(f"'top' fuera de rango: {top!r} (1..{TOPE_FILAS})")
    return f"EVALUATE TOPN( {top}, '{tabla.replace(chr(39), chr(39) * 2)}' )"


def limpiar(filas: list[dict]) -> list[dict]:
    """`{'LOL_PBISGIRETAIL[Temporada]': 'F26'}` -> `{'Temporada': 'F26'}`.

    El nombre de la tabla ya va en la respuesta; repetirlo en cada clave de cada
    fila engorda el JSON y obliga al cliente a escribirlo en cada acceso. Si dos
    columnas colisionan al quitar el prefijo, se deja la clave entera: perder una
    columna en silencio seria peor que una clave fea.
    """
    salida = []
    for f in filas:
        corta: dict[str, Any] = {}
        for clave, valor in f.items():
            nombre = clave.rsplit("[", 1)[-1].rstrip("]") if "[" in clave else clave
            corta[clave if nombre in corta else nombre] = valor
        salida.append(corta)
    return salida


def _comprobacion() -> None:
    tablas = [
        {"[nombre]": "LOL_PBISGIRETAIL", "[oculta]": False, "[almacen]": "Import"},
        {"[nombre]": "Calendario", "[oculta]": False, "[almacen]": "Import"},
        {"[nombre]": "LocalDateTable_abc", "[oculta]": True, "[almacen]": "Import"},
    ]
    columnas = [
        {"[tabla]": "LOL_PBISGIRETAIL", "[nombre]": "Temporada", "[tipo]": "String"},
        {"[tabla]": "LOL_PBISGIRETAIL", "[nombre]": "Cantidad", "[tipo]": "Double"},
        {"[tabla]": "LocalDateTable_abc", "[nombre]": "Date", "[tipo]": "DateTime"},
    ]
    inv = inventario(tablas, columnas)

    # el ruido de Power BI no se sirve, ni sus columnas
    assert set(inv) == {"Calendario", "LOL_PBISGIRETAIL"}, inv
    assert [c["nombre"] for c in inv["LOL_PBISGIRETAIL"]["columnas"]] == ["Cantidad", "Temporada"]
    assert inv["Calendario"]["columnas"] == []

    # el DAX sale con el tope dentro y la comilla escapada
    assert dax_filas("LOL_PBISGIRETAIL", 5) == "EVALUATE TOPN( 5, 'LOL_PBISGIRETAIL' )"
    assert dax_filas("Ventas 'X'", 1) == "EVALUATE TOPN( 1, 'Ventas ''X''' )"
    for malo in (0, -1, TOPE_FILAS + 1, "10", 3.0):
        try:
            dax_filas("T", malo)  # type: ignore[arg-type]
        except ConfigError:
            pass
        else:
            raise AssertionError(f"'top' invalido aceptado: {malo!r}")

    # las claves pierden el prefijo de tabla, y ninguna columna se pierde
    assert limpiar([{"T[A]": 1, "T[B]": 2}]) == [{"A": 1, "B": 2}]
    assert limpiar([{"[uds]": 3}]) == [{"uds": 3}]
    chocan = limpiar([{"T[A]": 1, "U[A]": 2}])[0]
    assert len(chocan) == 2 and set(chocan.values()) == {1, 2}, chocan

    print("OK · inventario, DAX y limpieza de filas")


if __name__ == "__main__":
    _comprobacion()
