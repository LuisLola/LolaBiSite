"""Los informes del modelo Stock (foto del stock de toda la red).

Mismo principio que el resto de `informes_*.py`: el navegador manda
parámetros, aquí se validan contra listas blancas y el DAX sale de
plantillas fijas.

El modelo (pbir-models/StockProducts/Stock.SemanticModel) es pequeño y crudo:

  · `LOL_PBISTOCK`: una fila por almacén y SKU, con Fisico, Comprometido y
    Solicitado EN TEXTO (enteros). Es una foto: no hay fecha;
  · `LOL_PBIMODELITEM`: el SKU con todos sus atributos (temporada, familia,
    marca, talla, color, PVP…), también en texto. Los precios llevan punto
    decimal («49.950000») y el modelo es es-ES: `VALUE` los lee como 49 950 000,
    así que se cambia el punto por coma antes (`_numero`);
  · `LOL_PBITIENDAS`: cada almacén con su tipo (TIENDA, CORNER, OUTLET, DC,
    RMT…), territorio y area manager. Los almacenes de tránsito de cada
    tienda («4-T034T») no están: se reconocen por el código.

Sin medidas en el modelo: las de aquí van en `DEFINE MEASURE`. La categoría
«Generico» (bolsas, perchas, etiquetas: 1,2 M de unidades) queda fuera salvo
que se pida.

El grupo de cada almacén (Tiendas, Almacén RMT, Tránsito a tienda…) se decide
en Python al leer los metadatos y viaja al navegador: los filtros por grupo,
territorio o area manager se convierten aquí en una lista de almacenes.

Sin RLS: todos ven todo.  Sin red:  python prueba_informes.py
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any

from informes import MAX_VALORES_FILTRO, Consultar, _entero, _texto, _v, clave_cache, codigo_modelo, publico, ref_columna, texto_dax
from shared.config import ConfigError

__all__ = ["INFORMES", "construir_metadatos", "dax_informe", "publico", "clave_cache"]

T_STOCK = "LOL_PBISTOCK"
T_ITEM = "LOL_PBIMODELITEM"
T_ALMACEN = "LOL_PBITIENDAS"

#: Los grupos de ubicación, en el orden en que se enseñan. `venta`: puntos de
#: venta físicos (los de la vista por tienda).
GRUPOS: tuple[tuple[str, str], ...] = (
    ("tiendas", "Tiendas"),
    ("corners", "Corners"),
    ("outlets", "Outlets"),
    ("online", "Online"),
    ("marketplaces", "Marketplaces"),
    ("transitoTienda", "En camino a tienda"),
    ("rmt", "Almacén RMT"),
    ("dc", "Almacén DC"),
    ("transito", "Tránsito entrante"),
    ("devoluciones", "Devoluciones"),
    ("taras", "Taras y venta privada"),
    ("depositos", "Depósitos"),
    ("norci", "NORCI"),
    ("otros", "Otros almacenes"),
)
GRUPOS_VENTA = ("tiendas", "corners", "outlets")
_POR_TIPO = {
    "TIENDA": "tiendas", "CORNER": "corners", "OUTLET": "outlets", "ONLINE": "online",
    "MARKETPLACE": "marketplaces", "DC": "dc", "RMT": "rmt", "NORCI": "norci",
}

#: De dónde se repone una tienda: el stock B2C de los almacenes centrales.
#: (Visto en los datos: 4-C003L «B2C RMT» tiene el grueso de la temporada en
#: curso; el DC está recibiendo la siguiente.)
ALMACENES_REPOSICION = ("4-C003L", "4-C403L")

#: Filtros de producto: clave → (tabla, columna, etiqueta).
FILTROS: dict[str, tuple[str, str, str]] = {
    "temporada": (T_STOCK, "temporada", "Temporada"),
    "marca": (T_ITEM, "GrupodeArt", "Marca"),
    "categoria": (T_ITEM, "Categoria", "Categoría"),
    "familiaAgregada": (T_ITEM, "Descripcion_familia_agregada", "Familia agregada"),
    "familia": (T_ITEM, "Nombre_familia", "Familia"),
}
#: Filtros de ubicación (se resuelven a una lista de almacenes).
FILTROS_UBICACION = ("grupo", "almacen", "territorio", "areaManager")

#: Por qué se agrupa: clave → (columnas, etiqueta). La primera da el nombre.
DIMENSIONES: dict[str, tuple[tuple[tuple[str, str], ...], str]] = {
    "almacen": (((T_STOCK, "WhsCode"),), "Almacén"),
    "temporada": (((T_STOCK, "temporada"),), "Temporada"),
    "marca": (((T_ITEM, "GrupodeArt"),), "Marca"),
    "categoria": (((T_ITEM, "Categoria"),), "Categoría"),
    "familiaAgregada": (((T_ITEM, "Descripcion_familia_agregada"),), "Familia agregada"),
    "familia": (((T_ITEM, "Nombre_familia"),), "Familia"),
    "talla": (((T_ITEM, "Descripcion_talla"), (T_ITEM, "Codigo_de_talla")), "Talla"),
    "color": (((T_ITEM, "Descripcion_color"),), "Color"),
}

#: Almacenes centrales: «4-C» + sitio (0/1 RMT, 4/5 DC) + canal + L/T/D.
#: El mismo número de canal en RMT y en DC: 4-C003L B2C RMT ↔ 4-C403L B2C DC.
CANALES: dict[int, str] = {
    1: "B2B", 2: "SMS", 3: "B2C", 4: "Marketplaces", 5: "Reservas iniciales",
    41: "Cardedeu", 88: "Showroom Paseo de Gracia", 89: "Incidencias", 90: "Venta privada", 91: "En manipulación",
    92: "Reservas tiendas", 93: "Outlet", 94: "Taras scrap", 95: "Calidad", 96: "Marketing",
    97: "Showroom", 98: "Taras Cardedeu", 99: "Taras", 100: "Palacio del Hierro", 101: "Cimaco",
}
_EN_CARDEDEU = {41, 96, 97, 98}
CLASES = {"L": "fisico", "T": "transito", "D": "devoluciones"}

#: Qué almacenes centrales ve de entrada cada departamento (canales; None = todos).
#: Retail y online: solo B2C y Marketplaces (decisión de diciembre de 2026: sin
#: B2B ni Palacio de Hierro); su tránsito se enseña aparte como «en camino».
PERFILES: dict[str, tuple[str, tuple[int, ...] | None]] = {
    "retail": ("Retail y online", (3, 4)),
    "b2b": ("Multimarca", (1, 100, 101)),
    "logistica": ("Logística", None),
}

MAX_FILAS = 5000
MAX_MODELOS = 300


def _numero(expr: str) -> str:
    """Texto numérico del modelo («49.950000», «3») a número, sin el error de cultura."""
    return f'VAR _t = {expr} RETURN IF( ISBLANK( _t ) || _t = "", 0, VALUE( SUBSTITUTE( _t, ".", "," ) ) )'


def _suma(columna: str) -> str:
    return f"SUMX( '{T_STOCK}', {_numero(ref_columna(T_STOCK, columna))} )"


PVP = _numero(f"RELATED( {ref_columna(T_ITEM, 'PVP_ESPANA_Y_PORTUGAL')} )")

#: Las medidas: alias → expresión (contexto de filtro de LOL_PBISTOCK).
MEDIDAS: dict[str, str] = {
    "unidades": _suma("Fisico"),
    "comprometido": _suma("Comprometido"),
    "solicitado": _suma("Solicitado"),
    "valor": (
        f"SUMX( '{T_STOCK}', ( {_numero(ref_columna(T_STOCK, 'Fisico'))} ) * ( {PVP} ) )"
    ),
    "modelos": (
        f"COUNTROWS( SUMMARIZE( '{T_STOCK}', {ref_columna(T_ITEM, 'Referencia_modelo')}, "
        f"{ref_columna(T_ITEM, 'Codigo_de_color')} ) ) + 0"
    ),
    "skus": f"DISTINCTCOUNT( {ref_columna(T_STOCK, 'ItemCode')} ) + 0",
    "almacenes": f"DISTINCTCOUNT( {ref_columna(T_STOCK, 'WhsCode')} ) + 0",
}


# ---------------------------------------------------------------- metadatos


def grupo_de(codigo: str, tipo: str | None, nombre: str | None, puntos_venta: set[str]) -> str:
    """El grupo de un almacén. El código manda sobre el tipo: los «…T» son
    tránsitos y los «…D» devoluciones aunque el maestro los tipifique DC."""
    codigo = codigo.strip().upper()
    nombre_m = (nombre or "").upper()
    if codigo.endswith("T"):
        return "transitoTienda" if codigo[:-1] + "L" in puntos_venta else "transito"
    if codigo.endswith("D"):
        return "devoluciones"
    if "TARA" in nombre_m or "SCRAP" in nombre_m or "VENTA PRIV" in nombre_m:
        return "taras"
    grupo = _POR_TIPO.get((tipo or "").strip().upper())
    if grupo:
        return grupo
    if "-D" in codigo:
        return "depositos"
    return "otros"


def central_de(codigo: str) -> dict | None:
    """Sitio (RMT, DC, Cardedeu), canal y clase de un almacén central, o None."""
    import re

    m = re.fullmatch(r"4-C([0145])(\d\d)([LTD])", codigo.strip().upper())
    if not m:
        return None
    primero, dd, clase = m.groups()
    canal = int(dd) + (100 if primero in "15" else 0)
    sitio = "Cardedeu" if canal in _EN_CARDEDEU else ("RMT" if primero in "01" else "DC")
    return {"sitio": sitio, "canal": canal, "nombreCanal": CANALES.get(canal, f"Canal {canal}"), "clase": CLASES[clase]}


def _orden_temporada(t: str) -> tuple[int, int, str]:
    """S27 > F26 > S26 > F25… («000» y vacío al final)."""
    if len(t) == 3 and t[0] in "SF" and t[1:].isdigit():
        return (0, -(int(t[1:]) * 2 + (1 if t[0] == "F" else 0)), t)
    return (1, 0, t)


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    for tabla in (T_STOCK, T_ITEM, T_ALMACEN):
        if tabla not in inv:
            raise ConfigError(f"el modelo de stock no tiene la tabla '{tabla}'")
    no_generico = f'{ref_columna(T_ITEM, "Categoria")} <> "Generico"'

    def valores(clave: str) -> list[str]:
        tabla, columna, _ = FILTROS[clave]
        filas = consultar(f"EVALUATE SUMMARIZECOLUMNS( {ref_columna(tabla, columna)}, \"n\", COUNTROWS( '{T_STOCK}' ) )")
        vistos = {str(_v(f, columna) or "") for f in filas}
        if clave == "temporada":
            return sorted(vistos, key=_orden_temporada)
        return sorted(vistos, key=lambda v: (v == "", v.casefold()))

    with ThreadPoolExecutor(max_workers=6) as hilos:
        f_tiendas = hilos.submit(consultar, (
            f"EVALUATE SELECTCOLUMNS( '{T_ALMACEN}', \"codigo\", [TiendaID], \"nombre\", [NombreTienda], "
            "\"tipo\", [TipoTienda], \"territorio\", [Territorio], \"am\", [AreaManager], "
            "\"apertura\", [FechaApertura], \"cierre\", [FechaCierre] )"
        ))
        f_stock = hilos.submit(consultar, (
            f"EVALUATE SUMMARIZECOLUMNS( {ref_columna(T_STOCK, 'WhsCode')}, "
            f"FILTER( ALL( {ref_columna(T_ITEM, 'Categoria')} ), {no_generico} ), "
            f"\"u\", {MEDIDAS['unidades']} )"
        ))
        f_temporadas = hilos.submit(consultar, (
            f"EVALUATE SUMMARIZECOLUMNS( {ref_columna(T_STOCK, 'temporada')}, {ref_columna(T_ALMACEN, 'TipoTienda')}, "
            f"FILTER( ALL( {ref_columna(T_ITEM, 'Categoria')} ), {no_generico} ), "
            f"\"u\", {MEDIDAS['unidades']} )"
        ))
        f_valores = {clave: hilos.submit(valores, clave) for clave in FILTROS}
        tiendas = f_tiendas.result()
        stock = f_stock.result()
        temporadas = f_temporadas.result()
        opciones = {clave: f.result() for clave, f in f_valores.items()}

    maestro = {str(_v(t, "codigo") or "").strip(): t for t in tiendas if _v(t, "codigo")}
    puntos_venta = {c for c, t in maestro.items() if str(_v(t, "tipo") or "").upper() in ("TIENDA", "CORNER", "OUTLET")}
    con_stock = {str(_v(f, "WhsCode") or "").strip(): float(_v(f, "u") or 0) for f in stock}
    almacenes = []
    for codigo in sorted(set(maestro) | set(con_stock)):
        t = maestro.get(codigo, {})
        grupo = grupo_de(codigo, _v(t, "tipo"), _v(t, "nombre"), puntos_venta)
        de = codigo[:-1] + "L" if grupo == "transitoTienda" else None
        nombre = _v(t, "nombre") or (f"Tránsito a {_v(maestro[de], 'nombre')}" if de and de in maestro else codigo)
        almacenes.append({
            "codigo": codigo,
            "nombre": str(nombre).replace("Lola - ", "").strip(),
            "grupo": grupo,
            "tipo": _v(t, "tipo") or None,
            "territorio": _v(t, "territorio") or None,
            "areaManager": _v(t, "am") or None,
            "apertura": str(_v(t, "apertura") or "")[:10] or None,
            "cierre": str(_v(t, "cierre") or "")[:10] or None,
            "tiendaDe": de,
            "conStock": codigo in con_stock,
            "central": central_de(codigo),
        })

    # La temporada «en curso» es la que más unidades tiene en tiendas y corners.
    en_tienda: dict[str, float] = {}
    for f in temporadas:
        if str(_v(f, "TipoTienda") or "").upper() in ("TIENDA", "CORNER"):
            t = str(_v(f, "temporada") or "")
            en_tienda[t] = en_tienda.get(t, 0) + float(_v(f, "u") or 0)
    actual = max(en_tienda, key=en_tienda.get) if en_tienda else ""

    venta = [a for a in almacenes if a["grupo"] in GRUPOS_VENTA]
    perfiles = [
        {
            "clave": clave,
            "nombre": nombre,
            "canales": list(canales) if canales else sorted({a["central"]["canal"] for a in almacenes if a["central"]}),
            "almacenes": [
                a["codigo"] for a in almacenes
                if a["central"] and (canales is None or a["central"]["canal"] in canales)
                and (canales is None or a["central"]["clase"] != "devoluciones")
            ],
        }
        for clave, (nombre, canales) in PERFILES.items()
    ]
    return {
        "modelo": "Stock",
        "grupos": [{"clave": k, "nombre": n, "venta": k in GRUPOS_VENTA} for k, n in GRUPOS],
        "almacenes": almacenes,
        "reposicion": [c for c in ALMACENES_REPOSICION if c in maestro or c in con_stock],
        "perfiles": perfiles,
        "temporadaActual": actual,
        "filtros": {k: {"tabla": t, "columna": c, "etiqueta": e} for k, (t, c, e) in FILTROS.items()},
        "opcionesFiltros": {
            **opciones,
            "territorio": sorted({a["territorio"] for a in venta if a["territorio"]}),
            "areaManager": sorted({a["areaManager"] for a in venta if a["areaManager"]}),
        },
        "dimensiones": {k: e for k, (_, e) in DIMENSIONES.items()},
        "avisos": [],
    }


# --------------------------------------------------------------- validación


def _objeto(p: Any) -> dict:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    return p


def _lista(p: dict, clave: str) -> list[str]:
    crudo = p.get(clave)
    if crudo is None:
        return []
    if not isinstance(crudo, list) or len(crudo) > MAX_VALORES_FILTRO:
        raise ConfigError(f"'{clave}' tiene que ser una lista de hasta {MAX_VALORES_FILTRO} textos")
    return [_texto(v, clave) for v in crudo]


def _almacenes_de(p: dict, md: dict) -> list[str] | None:
    """Los almacenes que dejan pasar los filtros de ubicación (None: todos)."""
    filtros = p.get("filtros") or {}
    if not isinstance(filtros, dict):
        raise ConfigError("'filtros' tiene que ser un objeto {clave: [valores]}")
    todos = md["almacenes"]
    elegidos: set[str] | None = None

    def cortar(conjunto: set[str]) -> None:
        nonlocal elegidos
        elegidos = conjunto if elegidos is None else elegidos & conjunto

    grupos = _lista(filtros, "grupo")
    if grupos:
        validos = {g["clave"] for g in md["grupos"]}
        if not set(grupos) <= validos:
            raise ConfigError("'filtros.grupo' tiene un grupo que no existe")
        cortar({a["codigo"] for a in todos if a["grupo"] in grupos})
    codigos = _lista(filtros, "almacen")
    if codigos:
        conocidos = {a["codigo"] for a in todos}
        if not set(codigos) <= conocidos:
            raise ConfigError("'filtros.almacen' tiene un almacén que no existe")
        cortar(set(codigos))
    for clave, campo in (("territorio", "territorio"), ("areaManager", "areaManager")):
        valores = _lista(filtros, clave)
        if valores:
            # El tránsito de una tienda va con su tienda.
            tiendas = {a["codigo"] for a in todos if a[campo] in valores}
            cortar(tiendas | {a["codigo"] for a in todos if a["tiendaDe"] in tiendas})
    return None if elegidos is None else sorted(elegidos)


def _filtros_dax(p: dict, md: dict) -> list[str]:
    """Los filtros de la consulta como argumentos de CALCULATETABLE / SUMMARIZECOLUMNS."""
    salida: list[str] = []
    almacenes = _almacenes_de(p, md)
    if almacenes is not None:
        literales = ", ".join(texto_dax(c) for c in almacenes) or '"(ninguno)"'
        salida.append(f"TREATAS( {{ {literales} }}, {ref_columna(T_STOCK, 'WhsCode')} )")
    filtros = p.get("filtros") or {}
    for clave in sorted(filtros):
        if clave in FILTROS_UBICACION:
            continue
        if clave not in FILTROS:
            raise ConfigError(f"no se puede filtrar por '{clave}'")
        valores = _lista(filtros, clave)
        if valores:
            tabla, columna, _ = FILTROS[clave]
            literales = ", ".join("BLANK()" if v == "" else texto_dax(v) for v in valores)
            salida.append(f"TREATAS( {{ {literales} }}, {ref_columna(tabla, columna)} )")
    if not p.get("genericos"):
        cat = ref_columna(T_ITEM, "Categoria")
        salida.append(f'FILTER( ALL( {cat} ), {cat} <> "Generico" )')
    return salida


def _define(alias: list[str]) -> tuple[str, list[str]]:
    defs = "\n".join(f"  MEASURE '{T_STOCK}'[_{a}] = {MEDIDAS[a]}" for a in alias)
    return "DEFINE\n" + defs + "\n", [f"{texto_dax(a)}, [_{a}]" for a in alias]


def _en_contexto(tabla: str, filtros: list[str]) -> str:
    if not filtros:
        return tabla
    return "CALCULATETABLE(\n    " + tabla + ",\n    " + ",\n    ".join(filtros) + "\n  )"


# ------------------------------------------------------------------ informes


def dax_resumen(p: Any, md: dict) -> str:
    """Una fila con todas las medidas."""
    p = _objeto(p)
    define, pares = _define(list(MEDIDAS))
    return define + "EVALUATE\n" + _en_contexto("ROW(\n    " + ",\n    ".join(pares) + "\n  )", _filtros_dax(p, md))


def dax_agrupado(p: Any, md: dict) -> str:
    """Una fila por valor de una o dos dimensiones. Por `almacen` el navegador
    suma después por grupo, territorio o area manager con los metadatos."""
    p = _objeto(p)
    por = p.get("por")
    if not isinstance(por, list) or not 1 <= len(por) <= 2 or len(set(por)) != len(por):
        raise ConfigError("'por' tiene que ser una lista de una o dos dimensiones distintas")
    columnas: list[str] = []
    for clave in por:
        if clave not in DIMENSIONES:
            raise ConfigError(f"no se puede agrupar por '{clave}'")
        columnas += [ref_columna(t, c) for t, c in DIMENSIONES[clave][0]]
    limite = _entero(p.get("limite"), "limite", 1, MAX_FILAS, MAX_FILAS)
    medidas = ["unidades", "valor", "modelos", "skus", "comprometido", "solicitado"]
    define, pares = _define(medidas)
    cuerpo = ",\n    ".join([*columnas, *_filtros_dax(p, md), *pares])
    return (
        define
        + f"EVALUATE\nTOPN(\n  {limite},\n  FILTER(\n    SUMMARIZECOLUMNS(\n    {cuerpo}\n    ),\n    [unidades] <> 0\n  ),\n  [unidades], DESC\n)\n"
        + "ORDER BY [unidades] DESC"
    )


_REF = ref_columna(T_ITEM, "Referencia_modelo")
_COLOR = ref_columna(T_ITEM, "Codigo_de_color")
_SKU = ref_columna(T_STOCK, "ItemCode")
_TALLA = ref_columna(T_ITEM, "Descripcion_talla")
_ORDEN_TALLA = ref_columna(T_ITEM, "Codigo_de_talla")
_ATRIBUTOS_MODELO = (
    ("descripcion", "Descripcion_modelo"),
    ("descripcionColor", "Descripcion_color"),
    ("familia", "Nombre_familia"),
    ("subfamilia", "Subfamilia"),
    ("temporada", "Codigo_de_temporada"),
    ("marca", "GrupodeArt"),
    ("imagen", "URL_imagen_producto"),
)


def _atributos() -> str:
    """Los atributos del modelo-color (el primero que haya: son iguales en sus tallas)."""
    pares = [f'"{a}", CALCULATE( MAX( {ref_columna(T_ITEM, c)} ) )' for a, c in _ATRIBUTOS_MODELO]
    pares.append(f'"pvp", CALCULATE( MAXX( \'{T_STOCK}\', {PVP} ) )')
    return ",\n      ".join(pares)


def dax_modelos(p: Any, md: dict) -> str:
    """Los modelos-color con más unidades (o más valor) con los filtros dados,
    con sus atributos e imagen."""
    p = _objeto(p)
    orden = p.get("orden") or "unidades"
    if orden not in ("unidades", "valor"):
        raise ConfigError("'orden' tiene que ser 'unidades' o 'valor'")
    limite = _entero(p.get("limite"), "limite", 1, MAX_MODELOS, 60)
    define, pares = _define(["unidades", "valor", "skus", "almacenes"])
    cuerpo = ",\n    ".join([_REF, _COLOR, *_filtros_dax(p, md), *pares])
    return (
        define
        + f"EVALUATE\nVAR _m = TOPN(\n  {limite},\n  FILTER(\n    SUMMARIZECOLUMNS(\n    {cuerpo}\n    ),\n    [unidades] > 0\n  ),\n  [{orden}], DESC\n)\n"
        + f"RETURN ADDCOLUMNS(\n  _m,\n      {_atributos()}\n)\nORDER BY [{orden}] DESC"
    )


def dax_reposicion(p: Any, md: dict) -> str:
    """Lo que se puede llevar a una tienda desde los almacenes de reposición.

    `tipo`:
      · "tallas": modelos-color que la tienda TIENE pero con tallas que le
        faltan y que el almacén tiene disponibles (físico − comprometido > 0);
      · "ausentes": modelos-color con disponible en el almacén que la tienda
        NO tiene, por unidades disponibles.
    Los filtros de producto se aplican; los de ubicación no (la tienda es `almacen`).
    """
    p = _objeto(p)
    tipo = p.get("tipo") or "tallas"
    if tipo not in ("tallas", "ausentes"):
        raise ConfigError("'tipo' tiene que ser 'tallas' o 'ausentes'")
    almacen = _texto(p.get("almacen") or "", "almacen")
    venta = {a["codigo"] for a in md["almacenes"] if a["grupo"] in GRUPOS_VENTA}
    if almacen not in venta:
        raise ConfigError("'almacen' tiene que ser una tienda, corner u outlet")
    origen = md.get("reposicion") or []
    if not origen:
        raise ConfigError("el modelo no tiene los almacenes de reposición")
    limite = _entero(p.get("limite"), "limite", 1, MAX_MODELOS, 40)
    producto = {**p, "filtros": {k: v for k, v in (p.get("filtros") or {}).items() if k not in FILTROS_UBICACION}}
    filtros = _filtros_dax(producto, md)
    whs = ref_columna(T_STOCK, "WhsCode")
    fisico = _numero(ref_columna(T_STOCK, "Fisico"))
    comprometido = _numero(ref_columna(T_STOCK, "Comprometido"))

    def en(codigos: list[str]) -> str:
        return f"TREATAS( {{ {', '.join(texto_dax(c) for c in codigos)} }}, {whs} )"

    resto = "".join(f",\n    {f}" for f in filtros)
    claves = f"{_REF}, {_COLOR}, {_SKU}, {_TALLA}, {_ORDEN_TALLA}"
    mismo = f"{_REF} = EARLIER( {_REF} ) && {_COLOR} = EARLIER( {_COLOR} )"
    lineas = [
        "EVALUATE",
        f"VAR _tienda = CALCULATETABLE(\n    SUMMARIZE( '{T_STOCK}', {claves} ),\n    {en([almacen])}{resto}\n)",
        "VAR _almacen = CALCULATETABLE(\n  FILTER(\n"
        f"    ADDCOLUMNS( SUMMARIZE( '{T_STOCK}', {claves} ),\n"
        f"      \"@disp\", CALCULATE( SUMX( '{T_STOCK}', ( {fisico} ) - ( {comprometido} ) ) ) ),\n"
        f"    [@disp] > 0\n  ),\n    {en(origen)}{resto}\n)",
        f"VAR _modelos = SUMMARIZE( _tienda, {_REF}, {_COLOR} )",
    ]
    if tipo == "tallas":
        lineas += [
            f"VAR _skus = SELECTCOLUMNS( _tienda, \"s\", {_SKU} )",
            f"VAR _faltan = FILTER( _almacen, NOT ( {_SKU} IN _skus ) && ( {_REF}, {_COLOR} ) IN _modelos )",
            f"VAR _grupos = GROUPBY( _faltan, {_REF}, {_COLOR}, \"faltan\", COUNTX( CURRENTGROUP(), 1 ), \"disponible\", SUMX( CURRENTGROUP(), [@disp] ) )",
            f"VAR _top = TOPN( {limite}, _grupos, [faltan], DESC, [disponible], DESC )",
            "RETURN ADDCOLUMNS(\n  _top,",
            f"  \"tallasFaltan\", CONCATENATEX( FILTER( _faltan, {mismo} ), {_TALLA}, \" \", {_ORDEN_TALLA}, ASC ),",
            f"  \"tallasTiene\", CONCATENATEX( FILTER( _tienda, {mismo} ), {_TALLA}, \" \", {_ORDEN_TALLA}, ASC ),",
            f"  {_atributos()}\n)",
            "ORDER BY [faltan] DESC, [disponible] DESC",
        ]
    else:
        lineas += [
            f"VAR _nuevos = FILTER( _almacen, NOT ( ( {_REF}, {_COLOR} ) IN _modelos ) )",
            f"VAR _grupos = GROUPBY( _nuevos, {_REF}, {_COLOR}, \"tallas\", COUNTX( CURRENTGROUP(), 1 ), \"disponible\", SUMX( CURRENTGROUP(), [@disp] ) )",
            f"VAR _top = TOPN( {limite}, _grupos, [disponible], DESC )",
            "RETURN ADDCOLUMNS(\n  _top,",
            f"  \"tallasAlmacen\", CONCATENATEX( FILTER( _nuevos, {mismo} ), {_TALLA}, \" \", {_ORDEN_TALLA}, ASC ),",
            f"  {_atributos()}\n)",
            "ORDER BY [disponible] DESC",
        ]
    return "\n".join(lineas)


def dax_tallas(p: Any, md: dict) -> str:
    """Los modelos-color con más disponible (o comprometido, o físico) en los
    almacenes filtrados, con una fila por talla y almacén: físico y
    comprometido. El orden cuenta solo los almacenes físicos («…L»): los
    tránsitos salen en las filas, para enseñarlos como «en camino»."""
    p = _objeto(p)
    orden = p.get("orden") or "disponible"
    if orden not in ("disponible", "comprometido", "fisico"):
        raise ConfigError("'orden' tiene que ser 'disponible', 'comprometido' o 'fisico'")
    if _almacenes_de(p, md) is None:
        raise ConfigError("'tallas' necesita filtrar por almacén (o grupo)")
    limite = _entero(p.get("limite"), "limite", 1, 60, 30)
    define, _ = _define(["unidades", "comprometido"])
    whs = ref_columna(T_STOCK, "WhsCode")
    cuerpo = ",\n    ".join([_REF, _COLOR, _TALLA, _ORDEN_TALLA, whs, *_filtros_dax(p, md),
                             '"f", [_unidades]', '"c", [_comprometido]'])
    item = lambda c: ref_columna(T_ITEM, c)  # noqa: E731
    atributos = ",\n  ".join(
        [f'"{a}", VAR _r = [r] VAR _k = [k] RETURN CALCULATE( MAX( {item(c)} ), {_REF} = _r, {_COLOR} = _k )' for a, c in _ATRIBUTOS_MODELO]
        + [f'"pvp", VAR _r = [r] VAR _k = [k] RETURN CALCULATE( MAXX( \'{T_ITEM}\', {_numero(item("PVP_ESPANA_Y_PORTUGAL"))} ), {_REF} = _r, {_COLOR} = _k )']
    )
    medida = {
        "disponible": 'IF( RIGHT( [almacen], 1 ) = "L", MAX( 0, [f] - [c] ) )',
        "comprometido": 'IF( RIGHT( [almacen], 1 ) = "L", [c] )',
        "fisico": 'IF( RIGHT( [almacen], 1 ) = "L", [f] )',
    }[orden]
    return (
        define
        + "EVALUATE\n"
        + f"VAR _base = FILTER(\n  SUMMARIZECOLUMNS(\n    {cuerpo}\n  ),\n  [f] <> 0 || [c] <> 0\n)\n"
        + f'VAR _b = SELECTCOLUMNS( _base, "r", {_REF}, "k", {_COLOR}, "talla", {_TALLA}, "ordenTalla", {_ORDEN_TALLA}, "almacen", {whs}, "f", [f], "c", [c] )\n'
        + f'VAR _g = GROUPBY( _b, [r], [k], "@orden", SUMX( CURRENTGROUP(), {medida} ) )\n'
        + f"VAR _top = TOPN( {limite}, FILTER( _g, [@orden] > 0 ), [@orden], DESC )\n"
        + f"VAR _conAtributos = ADDCOLUMNS(\n  _top,\n  {atributos}\n)\n"
        + 'RETURN SELECTCOLUMNS(\n  GENERATE( _conAtributos, VAR _rr = [r] VAR _kk = [k] RETURN SELECTCOLUMNS( FILTER( _b, [r] = _rr && [k] = _kk ), "talla", [talla], "ordenTalla", [ordenTalla], "almacen", [almacen], "fisico", [f], "comprometido", [c] ) ),\n'
        + '  "Referencia_modelo", [r], "Codigo_de_color", [k], "orden", [@orden], "talla", [talla], "ordenTalla", [ordenTalla], "almacen", [almacen], "fisico", [fisico], "comprometido", [comprometido],\n  '
        + ", ".join(f'"{a}", [{a}]' for a, _ in _ATRIBUTOS_MODELO) + ', "pvp", [pvp]\n)\n'
        + "ORDER BY [orden] DESC, [Referencia_modelo], [Codigo_de_color], [ordenTalla], [almacen]"
    )


MAX_PARES = 200


def dax_cobertura(p: Any, md: dict) -> str:
    """Para una lista de modelos-color (`pares`: [[referencia, color], …], los
    de la cartera B2B pendiente), sus atributos y su stock en `almacenes` (los
    del departamento) y en `otros` (el resto de centrales, para traspasos):

      · fisico, comprometido de los físicos («…L»);
      · libre = Σ por almacén físico de max(0, físico − comprometido);
      · enCamino = físico en los tránsitos («…T»);
      · caminoLibre = lo de los tránsitos aún sin comprometer (Σ por tránsito);
      · libreOtros = lo libre en los almacenes de `otros`.
    """
    p = _objeto(p)
    pares = p.get("pares")
    if not isinstance(pares, list) or not 1 <= len(pares) <= MAX_PARES:
        raise ConfigError(f"'pares' tiene que ser una lista de 1 a {MAX_PARES} [referencia, color]")
    limpios = []
    for i, par in enumerate(pares):
        if not isinstance(par, list) or len(par) != 2:
            raise ConfigError(f"'pares[{i}]' tiene que ser [referencia, color]")
        limpios.append((_texto(par[0], f"pares[{i}]"), _texto(par[1], f"pares[{i}]")))
    conocidos = {a["codigo"] for a in md["almacenes"]}

    def lista(clave: str, obligatoria: bool) -> list[str]:
        valores = p.get(clave) or []
        if not isinstance(valores, list) or len(valores) > MAX_VALORES_FILTRO or (obligatoria and not valores):
            raise ConfigError(f"'{clave}' tiene que ser una lista de almacenes")
        valores = [_texto(v, clave) for v in valores]
        if not set(valores) <= conocidos:
            raise ConfigError(f"'{clave}' tiene un almacén que no existe")
        return valores

    almacenes = lista("almacenes", True)
    otros = lista("otros", False)
    whs = ref_columna(T_STOCK, "WhsCode")
    fisico = _numero(ref_columna(T_STOCK, "Fisico"))
    comprometido = _numero(ref_columna(T_STOCK, "Comprometido"))

    def en(codigos: list[str]) -> str:
        return f"TREATAS( {{ {', '.join(texto_dax(c) for c in codigos) or chr(34) + '(ninguno)' + chr(34)} }}, {whs} )"

    def por_almacen(expr: str, codigos: list[str], sufijo: str) -> str:
        """Σ por almacén (con ese sufijo) de una expresión de sus filas del modelo-color."""
        return (
            f"VAR _r = [r] VAR _k = [k] RETURN CALCULATE(\n"
            f"      SUMX( FILTER( VALUES( {whs} ), RIGHT( {whs}, 1 ) = \"{sufijo}\" ), {expr} ),\n"
            f"      {_REF} = _r, {_COLOR} = _k, {en(codigos)}\n    ) + 0"
        )

    f_ = f"CALCULATE( SUMX( '{T_STOCK}', {fisico} ) )"
    c_ = f"CALCULATE( SUMX( '{T_STOCK}', {comprometido} ) )"
    item = lambda c: ref_columna(T_ITEM, c)  # noqa: E731
    atributos = ",\n  ".join(
        f'"{a}", VAR _r = [r] VAR _k = [k] RETURN CALCULATE( MAX( {item(c)} ), {_REF} = _r, {_COLOR} = _k )'
        for a, c in _ATRIBUTOS_MODELO
    )
    tabla = "{ " + ", ".join(f"( {texto_dax(r)}, {texto_dax(k)} )" for r, k in limpios) + " }"
    return (
        "EVALUATE\n"
        f'ADDCOLUMNS(\n  SELECTCOLUMNS( {tabla}, "r", [Value1], "k", [Value2] ),\n'
        f'  "fisico", {por_almacen(f_, almacenes, "L")},\n'
        f'  "comprometido", {por_almacen(c_, almacenes, "L")},\n'
        f'  "libre", {por_almacen(f"MAX( 0, {f_} - {c_} )", almacenes, "L")},\n'
        f'  "enCamino", {por_almacen(f_, almacenes, "T")},\n'
        f'  "caminoLibre", {por_almacen(f"MAX( 0, {f_} - {c_} )", almacenes, "T")},\n'
        f'  "libreOtros", {por_almacen(f"MAX( 0, {f_} - {c_} )", otros, "L") if otros else "0"},\n'
        f"  {atributos}\n)"
    )


def dax_modelo(p: Any, md: dict) -> str:
    """El stock de una referencia (vista 360): una fila por almacén y color
    con físico y comprometido. El navegador agrupa los almacenes por grupo
    (tiendas, centrales, tránsitos…) con los metadatos. Sin filtros de producto:
    la referencia ya lo es."""
    del md
    p = _objeto(p)
    referencia = codigo_modelo(p.get("referencia"), "referencia")
    define, _ = _define(["unidades", "comprometido"])
    whs = ref_columna(T_STOCK, "WhsCode")
    return (
        define
        + "EVALUATE\nFILTER(\n  SUMMARIZECOLUMNS(\n"
        + f"    {whs}, {_COLOR}, {ref_columna(T_ITEM, 'Descripcion_color')},\n"
        + f"    TREATAS( {{ {texto_dax(referencia)} }}, {_REF} ),\n"
        + '    "fisico", [_unidades], "comprometido", [_comprometido]\n  ),\n'
        + "  [fisico] <> 0 || [comprometido] <> 0\n)\n"
        + f"ORDER BY {whs}, {_COLOR}"
    )


# ---------------------------------------------------------------- despacho

INFORMES = ("resumen", "agrupado", "modelos", "reposicion", "tallas", "cobertura", "modelo")


def dax_informe(nombre: str, parametros: Any, md: dict, usuario: str = "") -> str:
    del usuario  # sin RLS: todos ven todo
    if nombre == "resumen":
        return dax_resumen(parametros, md)
    if nombre == "agrupado":
        return dax_agrupado(parametros, md)
    if nombre == "modelos":
        return dax_modelos(parametros, md)
    if nombre == "reposicion":
        return dax_reposicion(parametros, md)
    if nombre == "tallas":
        return dax_tallas(parametros, md)
    if nombre == "cobertura":
        return dax_cobertura(parametros, md)
    if nombre == "modelo":
        return dax_modelo(parametros, md)
    raise LookupError(nombre)
