"""Los informes del «Plan de Servicio B2B» (cartera pendiente y su cobertura).

Mismo principio que el resto: el navegador manda parámetros de una lista
blanca y este módulo escribe el DAX. Sustituye a las páginas «Plan de Servicio»
(pageName 2ceb28fea7f7a86a18f9) y «Plan de Material» (2d520e27202a54590927).

El modelo es una tabla, `LOL_PLANMATERIAL`: una línea por línea de pedido de
venta pendiente (pedido × artículo), con lo que la cubre:

  · en picking         'Import en Piciking'      / 'Uniades en Piciking'
  · asignado (almacén) 'Importe asignado'        / 'Unidades asignadas'
  · en tránsito        'AssignTransitLineTotal'  / 'Unidades asignadas Transito'
  · faltas             pendiente − cubierto

y cuándo llega lo que está en tránsito ('Fecha disponibilidad'), contra el fin
del pedido ('Fecha Fin pedido venta' = entrega + 15). Las medidas «Valor
Servicio … (Importe Real)» reparten lo cubierto en quincenas:

  · 1ª quincena  = asignado + tránsito con disponibilidad ≤ fin − 4
  · 2ª quincena  = tránsito con disponibilidad en (fin − 4, fin + 11]
  · > 30 días    = tránsito con disponibilidad > fin + 11
  · retrasado    = cubierto − 1ª − 2ª − >30 − picking (tránsito sin fecha o
                   fuera del rango de 'RangoDisponibilidad')

así que pendiente = picking + 1ª + 2ª + >30 + retrasado + faltas. Aquí la DAX
replica esas medidas (cuadra al céntimo: S27 1ª quincena 13.897.604,63 € el
08/12/2026), para poder dar lo mismo en unidades; en Power BI la medida de
unidades de la 1ª quincena suma también el picking, aquí no, para que las
unidades se repartan igual que los importes.

«Horizonte» del informe = 'Fecha Entrega pedido venta' (desde / hasta).
Muestrario: el almacén de muestras 4-C402L / 4-C002L, como en B2B.

Sin RLS: el modelo no tiene roles. Todos ven todo.
Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any

from informes import (
    MAX_TEXTO,
    MAX_VALORES_FILTRO,
    Consultar,
    _entero,
    _fecha,
    _texto,
    _v,
    clave_cache,
    fecha_dax,
    publico,
    ref_columna,
    texto_dax,
)
from shared.config import ConfigError

__all__ = ["INFORMES", "construir_metadatos", "dax_informe", "publico", "clave_cache"]

T = "LOL_PLANMATERIAL"
T_RANGO = "RangoDisponibilidad"
ALMACENES_MUESTRAS = ("4-C002L", "4-C402L")
MUESTRARIO = ("sin", "solo")


def c(columna: str) -> str:
    return ref_columna(T, columna)


#: Filtros de lista: clave → (columna, etiqueta, tipo).
FILTROS: dict[str, tuple[str, str, str]] = {
    "temporada": ("Temporada", "Temporada", "texto"),
    "representante": ("Representante", "Representante", "texto"),
    "pais": ("País", "País", "texto"),
    "almacen": ("Almacén", "Almacén", "texto"),
    "tipoPedido": ("TipoPedido", "Tipo de pedido", "texto"),
    "ph": ("P&H", "P&H", "texto"),
    "autorizado": ("Autorizado", "Autorizado", "texto"),
    "bloqueado": ("Bloqueado", "Bloqueado", "texto"),
    "lanzamiento": ("Lanzamiento Picking", "Lanzamiento de picking", "texto"),
    "retraso": ("Servicio con retraso", "Servicio con retraso", "texto"),
    "cubierta": ("Cartera cubierta", "Cartera cubierta", "texto"),
    "semana": ("Semana Entrega", "Semana de entrega", "entero"),
}

#: Niveles: clave → (columnas, etiqueta, tipo de la primera). La primera
#: columna es la que se filtra al bajar; las demás acompañan.
DIMENSIONES: dict[str, tuple[tuple[str, ...], str, str]] = {
    "cliente": (("CardName", "Código Cliente"), "Cliente", "texto"),
    "pedido": (("Nº Pedido Ventas", "CardName", "Fecha Entrega pedido venta", "Fecha Fin pedido venta", "TipoPedido"), "Pedido", "entero"),
    "representante": (("Representante",), "Representante", "texto"),
    "pais": (("País",), "País", "texto"),
    "temporada": (("Temporada",), "Temporada", "texto"),
    "almacen": (("Almacén",), "Almacén", "texto"),
    "semana": (("Semana Entrega",), "Semana de entrega", "entero"),
    "fechaFin": (("Fecha Fin pedido venta",), "Fin de servicio", "fecha"),
    "fechaEntrega": (("Fecha Entrega pedido venta",), "Entrega del pedido", "fecha"),
    "disponibilidad": (("Fecha disponibilidad (línea del articulo)",), "Disponibilidad del artículo", "fecha"),
    "clasificacion": (("Clasificación Entrega",), "Clasificación de entrega", "texto"),
    "modelo": (("Ref. Modelo",), "Modelo", "texto"),
    "modeloColor": (("Ref. Modelo", "Color"), "Modelo / color", "texto"),
    "articulo": (("ItemCode", "Descripción Artículo"), "Artículo", "texto"),
    "proveedor": (("Proveedor",), "Proveedor", "texto"),
    "ordenCompra": (("Orden de compra", "Proveedor", "Fecha llegada orden de compra (línea del articulo)"), "Orden de compra", "entero"),
}

#: Niveles cuya clave son varias columnas (al bajar, el valor es una lista).
CLAVES_MULTIPLES: dict[str, int] = {"modeloColor": 2}

#: Las cantidades base en cada medida: clave → (importe, unidades).
BASE: dict[str, tuple[str, str]] = {
    "original": ("Importe Original", "Cantidad Original"),
    "entregado": ("Importe Entregado", "Cantidad Entregada"),
    "pendiente": ("Importe pendiente Entregar", "Unidades pendientes Entregar"),
    "picking": ("Import en Piciking", "Uniades en Piciking"),
    "ptePicking": ("Imporet pte. picking", "Unidades pte. picking"),
    "asignado": ("Importe asignado", "Unidades asignadas"),
    "transito": ("AssignTransitLineTotal", "Unidades asignadas Transito"),
}

#: Columnas de una línea (el detalle de un pedido).
LINEA: dict[str, str] = {
    "pedido": "Nº Pedido Ventas",
    "cliente": "CardName",
    "itemCode": "ItemCode",
    "articulo": "Descripción Artículo",
    "modelo": "Ref. Modelo",
    "color": "Color",
    "talla": "Talla",
    "ean": "EAN",
    "almacen": "Almacén",
    "pendiente": "Unidades pendientes Entregar",
    "importePendiente": "Importe pendiente Entregar",
    "picking": "Uniades en Piciking",
    "asignadas": "Unidades asignadas",
    "transito": "Unidades asignadas Transito",
    "faltas": "Faltas",
    "original": "Cantidad Original",
    "entregada": "Cantidad Entregada",
    "fechaEntrega": "Fecha Entrega pedido venta",
    "fechaFin": "Fecha Fin pedido venta",
    "disponibilidad": "Fecha disponibilidad (línea del articulo)",
    "clasificacion": "Clasificación Entrega",
    "ordenCompra": "Orden de compra",
    "proveedor": "Proveedor",
    "llegadaOC": "Fecha llegada orden de compra (línea del articulo)",
    "entrada": "NºEntrada mcias.",
    "llegadaEntrada": "Fecha llegada entrada mcias.",
    "traslado": "Solicitud traslado",
    "lanzamiento": "Lanzamiento Picking",
    "retraso": "Servicio con retraso",
}

MEDIDAS = ("importe", "unidades")
MAX_FILAS = 500
MAX_LINEAS = 2000
#: Dónde busca el texto libre.
BUSCAR_EN = ("CardName", "Código Cliente", "Descripción Artículo", "Ref. Modelo", "ItemCode")


# ---------------------------------------------------------------- metadatos


def _columnas_modelo(inv: dict) -> set[str]:
    return {x["nombre"] for x in inv.get(T, {}).get("columnas", [])}


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    if T not in inv:
        raise ConfigError(f"el plan de servicio no tiene la tabla '{T}'")
    hay = _columnas_modelo(inv)
    filtros = {k: {"columna": col, "etiqueta": e} for k, (col, e, _) in FILTROS.items() if col in hay}
    dimensiones = {k: e for k, (cols, e, _) in DIMENSIONES.items() if all(x in hay for x in cols)}
    pendiente = f"SUM( {c('Importe pendiente Entregar')} )"

    def valores(clave: str) -> list[dict]:
        col = FILTROS[clave][0]
        filas = consultar(f'EVALUATE SUMMARIZECOLUMNS( {c(col)}, "pendiente", {pendiente}, "lineas", COUNTROWS( \'{T}\' ) )')
        salida = [
            {"valor": "" if _v(f, col) is None else _v(f, col), "pendiente": _v(f, "pendiente") or 0, "lineas": _v(f, "lineas") or 0}
            for f in filas
        ]
        if FILTROS[clave][2] == "entero":
            return sorted(salida, key=lambda x: (x["valor"] == "", x["valor"] if x["valor"] != "" else 0))
        return sorted(salida, key=lambda x: (x["valor"] == "", str(x["valor"]).casefold()))

    with ThreadPoolExecutor(max_workers=6) as hilos:
        f_rango = hilos.submit(
            consultar,
            f'EVALUATE ROW( "entregaMin", MIN( {c("Fecha Entrega pedido venta")} ), "entregaMax", MAX( {c("Fecha Entrega pedido venta")} ), '
            f'"lineas", COUNTROWS( \'{T}\' ) )',
        )
        f_valores = {clave: hilos.submit(valores, clave) for clave in filtros}
        rango = f_rango.result()[0] if f_rango.result() else {}
        opciones = {clave: f.result() for clave, f in f_valores.items()}

    # La temporada por defecto: la de más cartera pendiente (la que se sirve).
    temporadas = [o for o in opciones.get("temporada", []) if o["valor"] not in ("", "000")]
    actual = max(temporadas, key=lambda o: o["pendiente"])["valor"] if temporadas else ""
    return {
        "modelo": "Plan de Servicio B2B",
        "entregaMinima": str(_v(rango, "entregaMin") or "")[:10],
        "entregaMaxima": str(_v(rango, "entregaMax") or "")[:10],
        "lineas": _v(rango, "lineas"),
        "temporadaActual": actual,
        "filtros": filtros,
        "opcionesFiltros": opciones,
        "dimensiones": dimensiones,
        "medidas": list(MEDIDAS),
        "almacenesMuestras": list(ALMACENES_MUESTRAS),
        "_hay": sorted(hay),
    }


# --------------------------------------------------------------- validación

FECHA_DAX_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}")


@dataclass(frozen=True)
class FiltrosPlan:
    medida: str
    valores: tuple[tuple[str, tuple[Any, ...]], ...]
    padres: tuple[tuple[str, Any], ...]
    muestrario: str
    entrega_desde: str | None
    entrega_hasta: str | None
    buscar: str


def _valor_tipado(crudo: Any, tipo: str, nombre: str) -> Any:
    if crudo is None or crudo == "":
        return None
    if tipo == "entero":
        if isinstance(crudo, bool) or not isinstance(crudo, (int, float, str)):
            raise ConfigError(f"'{nombre}' tiene que ser un número")
        try:
            n = int(float(crudo))
        except ValueError:
            raise ConfigError(f"'{nombre}' tiene que ser un número") from None
        if abs(n) >= 10**12:
            raise ConfigError(f"'{nombre}' fuera de rango")
        return n
    if tipo == "fecha":
        if not isinstance(crudo, str) or not FECHA_DAX_ISO.match(crudo):
            raise ConfigError(f"'{nombre}' tiene que ser una fecha AAAA-MM-DD")
        return _fecha(crudo[:10], nombre).isoformat()
    return _texto(crudo, nombre)


def _literal(valor: Any, tipo: str) -> str:
    if valor is None:
        return "BLANK()"
    if tipo == "entero":
        return str(int(valor))
    if tipo == "fecha":
        return fecha_dax(valor)
    return texto_dax(str(valor))


def _validar(p: Any, md: dict) -> FiltrosPlan:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    medida = p.get("medida") or "importe"
    if medida not in MEDIDAS:
        raise ConfigError(f"'medida' tiene que ser una de {list(MEDIDAS)}")
    crudos = p.get("filtros") or {}
    if not isinstance(crudos, dict):
        raise ConfigError("'filtros' tiene que ser un objeto {clave: [valores]}")
    valores = []
    for clave in sorted(crudos):
        if clave not in md["filtros"]:
            raise ConfigError(f"no se puede filtrar por '{clave}'")
        lista = crudos[clave]
        if not isinstance(lista, list) or len(lista) > MAX_VALORES_FILTRO:
            raise ConfigError(f"'filtros.{clave}' tiene que ser una lista de hasta {MAX_VALORES_FILTRO} valores")
        if lista:
            tipo = FILTROS[clave][2]
            valores.append((clave, tuple(_valor_tipado(v, tipo, f"filtros.{clave}") for v in lista)))
    padres_crudos = p.get("padres") or []
    if not isinstance(padres_crudos, list) or len(padres_crudos) > 3:
        raise ConfigError("'padres' es una lista de hasta 3 {nivel, valor}")
    padres = []
    for i, padre in enumerate(padres_crudos):
        if not isinstance(padre, dict) or padre.get("nivel") not in md["dimensiones"]:
            raise ConfigError(f"'padres[{i}].nivel' no es un nivel permitido")
        nivel = padre["nivel"]
        n = CLAVES_MULTIPLES.get(nivel, 1)
        if n > 1:
            lista = padre.get("valor")
            if not isinstance(lista, list) or len(lista) != n:
                raise ConfigError(f"'padres[{i}].valor' tiene que ser una lista de {n} valores")
            padres.append((nivel, tuple(_valor_tipado(v, "texto", f"padres[{i}].valor") for v in lista)))
        else:
            padres.append((nivel, _valor_tipado(padre.get("valor"), DIMENSIONES[nivel][2], f"padres[{i}].valor")))
    muestrario = p.get("muestrario") or ""
    if muestrario and muestrario not in MUESTRARIO:
        raise ConfigError(f"'muestrario' tiene que ser uno de {list(MUESTRARIO)}")
    desde = _fecha(p["entregaDesde"], "entregaDesde").isoformat() if p.get("entregaDesde") else None
    hasta = _fecha(p["entregaHasta"], "entregaHasta").isoformat() if p.get("entregaHasta") else None
    if desde and hasta and desde > hasta:
        raise ConfigError("'entregaDesde' es posterior a 'entregaHasta'")
    buscar = _texto(p.get("buscar") or "", "buscar", MAX_TEXTO).strip()
    return FiltrosPlan(medida, tuple(valores), tuple(padres), muestrario, desde, hasta, buscar)


def _filtros_dax(f: FiltrosPlan) -> list[str]:
    salida = []
    for clave, valores in f.valores:
        col, _, tipo = FILTROS[clave]
        salida.append(f"TREATAS( {{ {', '.join(_literal(v, tipo) for v in valores)} }}, {c(col)} )")
    for nivel, valor in f.padres:
        cols, _, tipo = DIMENSIONES[nivel]
        if isinstance(valor, tuple):
            for col, v in zip(cols, valor):
                salida.append(f"TREATAS( {{ {_literal(v, 'texto')} }}, {c(col)} )")
        else:
            salida.append(f"TREATAS( {{ {_literal(valor, tipo)} }}, {c(cols[0])} )")
    almacen = c("Almacén")
    lista = ", ".join(texto_dax(a) for a in ALMACENES_MUESTRAS)
    if f.muestrario == "sin":
        salida.append(f"FILTER( ALL( {almacen} ), NOT {almacen} IN {{ {lista} }} )")
    elif f.muestrario == "solo":
        salida.append(f"TREATAS( {{ {lista} }}, {almacen} )")
    entrega = c("Fecha Entrega pedido venta")
    if f.entrega_desde or f.entrega_hasta:
        cond = []
        if f.entrega_desde:
            cond.append(f"{entrega} >= {fecha_dax(f.entrega_desde)}")
        if f.entrega_hasta:
            cond.append(f"{entrega} <= {fecha_dax(f.entrega_hasta)}")
        salida.append(f"FILTER( ALL( {entrega} ), {' && '.join(cond)} )")
    if f.buscar:
        texto = texto_dax(f.buscar)
        cond = " || ".join(f"CONTAINSSTRING( {c(x)}, {texto} )" for x in BUSCAR_EN)
        cond += f" || CONTAINSSTRING( FORMAT( {c('Nº Pedido Ventas')}, \"0\" ), {texto} )"
        salida.append(f"FILTER( '{T}', {cond} )")
    return salida


# ---------------------------------------------------------------- columnas


def _suma(clave: str, medida: str) -> str:
    importe, unidades = BASE[clave]
    return f"SUM( {c(importe if medida == 'importe' else unidades)} )"


def _quincena(cual: str, medida: str) -> str:
    """Las medidas «Valor Servicio … (Importe Real)», también en unidades."""
    asignado = c(BASE["asignado"][0 if medida == "importe" else 1])
    transito = c(BASE["transito"][0 if medida == "importe" else 1])
    fin = c("Fecha Fin pedido venta")
    disp = c("Fecha disponibilidad (línea del articulo)")
    base = f"NOT ISBLANK( {disp} ) && {disp} >= _ini && {disp} <= _fin && NOT ISBLANK( {fin} )"
    tramo = {
        "q1": f"{disp} <= {fin} - 4",
        "q2": f"{disp} > {fin} - 4 && {disp} <= {fin} + 11",
        "q30": f"{disp} > {fin} + 11",
    }[cual]
    suma = f"IF( {base} && {tramo}, {transito}, 0 )"
    if cual == "q1":
        suma = f"{asignado} + {suma}"
    rango = ref_columna(T_RANGO, "Fecha")
    return f"VAR _ini = MIN( {rango} ) VAR _fin = MAX( {rango} ) RETURN SUMX( '{T}', {suma} )"


def _columnas(medida: str) -> list[tuple[str, str]]:
    """(alias, expresión). Las compuestas se calculan sobre las de antes con
    VAR en `_fila`, así que aquí van las sumas y las quincenas."""
    return [
        *((k, _suma(k, medida)) for k in BASE),
        ("q1", _quincena("q1", medida)),
        ("q2", _quincena("q2", medida)),
        ("q30", _quincena("q30", medida)),
        ("lineas", f"COUNTROWS( '{T}' )"),
        ("pedidos", f"DISTINCTCOUNT( {c('Nº Pedido Ventas')} )"),
        ("clientes", f"DISTINCTCOUNT( {c('Código Cliente')} )"),
        ("referencias", f"DISTINCTCOUNT( {c('ItemCode')} )"),
    ]


def _compuestas() -> list[tuple[str, str]]:
    """Las que salen de las anteriores (en ADDCOLUMNS sobre la fila)."""
    return [
        ("cubierto", "[picking] + [asignado] + [transito]"),
        ("faltas", "[pendiente] - ( [picking] + [asignado] + [transito] )"),
        ("retrasado", "[asignado] + [transito] - [q1] - [q2] - [q30]"),
    ]


def _con_compuestas(tabla: str) -> str:
    pares = ",\n  ".join(f"{texto_dax(a)}, {e}" for a, e in _compuestas())
    return f"ADDCOLUMNS(\n  {tabla},\n  {pares}\n)"


def _en_contexto(tabla: str, filtros: list[str]) -> str:
    if not filtros:
        return tabla
    return "CALCULATETABLE(\n    " + tabla + ",\n    " + ",\n    ".join(filtros) + "\n  )"


# ------------------------------------------------------------------ informes


def dax_resumen(p: Any, md: dict) -> str:
    f = _validar(p, md)
    pares = ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in _columnas(f.medida))
    fila = _en_contexto(f"ROW(\n    {pares}\n  )", _filtros_dax(f))
    return "EVALUATE\n" + _con_compuestas(fila)


def dax_agrupado(p: Any, md: dict) -> str:
    """Una fila por valor de un nivel (con los padres ya abiertos como filtro)."""
    f = _validar(p, md)
    nivel = p.get("nivel")
    if nivel not in md["dimensiones"]:
        raise ConfigError("'nivel' no es un nivel permitido")
    limite = _entero(p.get("limite"), "limite", 1, MAX_FILAS, MAX_FILAS) or MAX_FILAS
    cols = [c(x) for x in DIMENSIONES[nivel][0]]
    pares = ",\n      ".join(f"{texto_dax(a)}, {e}" for a, e in _columnas(f.medida))
    tabla = f"SUMMARIZECOLUMNS(\n      {',\n      '.join(cols)},\n      {pares}\n    )"
    filtrada = f"FILTER(\n  {_en_contexto(tabla, _filtros_dax(f))},\n  [pendiente] <> 0 || [original] <> 0\n)"
    return (
        "EVALUATE\n"
        f"TOPN( {limite},\n{_con_compuestas(filtrada)},\n  [pendiente], DESC\n)\n"
        "ORDER BY [pendiente] DESC"
    )


def dax_lineas(p: Any, md: dict) -> str:
    """Las líneas (pedido × artículo) que cumplen los filtros: la ficha del pedido."""
    f = _validar(p, md)
    if not f.padres and not f.buscar:
        raise ConfigError("las líneas necesitan un pedido (o un nivel) en 'padres', o 'buscar'")
    limite = _entero(p.get("limite"), "limite", 1, MAX_LINEAS, MAX_LINEAS) or MAX_LINEAS
    hay = set(md.get("_hay") or LINEA.values())
    pares = ",\n      ".join(f"{texto_dax(a)}, {c(col)}" for a, col in LINEA.items() if col in hay)
    filas = f"SELECTCOLUMNS(\n      '{T}',\n      {pares}\n    )"
    return (
        "EVALUATE\n"
        f"TOPN( {limite},\n  {_en_contexto(filas, _filtros_dax(f))},\n  [pedido], ASC, [modelo], ASC, [color], ASC, [talla], ASC\n)\n"
        "ORDER BY [pedido], [modelo], [color], [talla]"
    )


INFORMES = ("resumen", "agrupado", "lineas")


def dax_informe(nombre: str, parametros: Any, md: dict, usuario: str = "") -> str:
    del usuario  # sin RLS ni filtro por persona
    if nombre == "resumen":
        return dax_resumen(parametros, md)
    if nombre == "agrupado":
        return dax_agrupado(parametros, md)
    if nombre == "lineas":
        return dax_lineas(parametros, md)
    raise LookupError(nombre)
