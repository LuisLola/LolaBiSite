"""Los informes de Compras (modelo PurchaseOrders): del pedido a proveedor a la
recepción en el almacén.

Mismo principio que el resto: el navegador manda parámetros de una lista blanca
y este módulo escribe el DAX con las medidas del modelo
(ver pbir-models/docs/Compras-PurchaseOrders.md). La cadena:

  pedido (LOL_PBIPURCHASEORDERS, cabecera LOL_PBIPURCHASEHEADER)
    → entrada de mercancía (LOL_PBIPURCHASEGOODRECEIPT, por KBase)
    → solicitud de traslado y traslado real (LOL_PBISTOCKTRANSFERREAL)
    → estado del operador (LOL_PBISTOCKTRANSFERSTATUS, RMT 20 → 100)
  y el packing (LOL_PBIPACKAGES, por pedido).

Las fechas de una línea, en orden (S27, 08/12/2026, en días medios):
  pedido → FechaDelivery (listo en proveedor) → FechaEmbarque → entrada
  (≈ embarque + 6: la entrada se registra en origen) → traslado al almacén
  (≈ entrada + 15) frente a FechaRecepcion (la llegada prevista: el
  traslado real va de media 5 días tarde). Por eso «a tiempo» se mide con el
  traslado real, la única llegada física fiable (no con la entrada ni con los
  campos RMT, que declara el operador).

Anulados fuera siempre (las medidas ya lo hacen: CANCELED = "N").
Sin RLS: el modelo no tiene roles. Todos ven todo.
Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any

from informes import (
    MAX_TEXTO, MAX_VALORES_FILTRO, Consultar, _entero, _fecha, _texto, _v, clave_cache, codigo_modelo, fecha_dax, publico,
    ref_columna, texto_dax,
)
from shared.config import ConfigError

__all__ = ["INFORMES", "construir_metadatos", "dax_informe", "publico", "clave_cache"]

T_LINEAS = "LOL_PBIPURCHASEORDERS"
T_CABECERA = "LOL_PBIPURCHASEHEADER"
T_ENTRADAS = "LOL_PBIPURCHASEGOODRECEIPT"
T_TRASLADOS = "LOL_PBISTOCKTRANSFERREAL"
T_RMT = "LOL_PBISTOCKTRANSFERSTATUS"
T_CAJAS = "LOL_PBIPACKAGES"
T_ARTICULOS = "LOL_PBIMODELITEM"
T_ALMACENES = "LOL_PBITIENDAS"


def L(col: str) -> str:
    return ref_columna(T_LINEAS, col)


def H(col: str) -> str:
    return ref_columna(T_CABECERA, col)


#: Filtros de lista: clave → (tabla, columna, etiqueta).
FILTROS: dict[str, tuple[str, str, str]] = {
    "temporada": (T_LINEAS, "MktDoc_Row_GSP_SEASON", "Temporada"),
    "proveedor": (T_CABECERA, "Proveedor", "Proveedor"),
    "estado": (T_CABECERA, "Estado", "Estado del pedido"),
    "categoria": (T_ARTICULOS, "Categoria", "Categoría"),
    "familia": (T_ARTICULOS, "Nombre_familia", "Familia"),
    "almacen": (T_ALMACENES, "NombreTienda", "Almacén"),
    "operador": (T_ALMACENES, "OperadorLogistico", "Operador logístico"),
    "almacenaje": (T_ARTICULOS, "Tipo_almacenaje", "Tipo de almacenaje"),
    "plancha": (T_ARTICULOS, "Plancha_en_RMT", "Plancha en RMT"),
}

#: Niveles de la tabla: clave → (columnas (tabla, col), etiqueta). La primera
#: es la que se filtra al bajar; las demás acompañan.
DIMENSIONES: dict[str, tuple[tuple[tuple[str, str], ...], str]] = {
    "proveedor": (((T_CABECERA, "Proveedor"),), "Proveedor"),
    "pedido": (
        (
            (T_CABECERA, "Pedido"), (T_CABECERA, "KPedido"), (T_CABECERA, "Proveedor"), (T_CABECERA, "FechaPedido"),
            (T_CABECERA, "Estado"), (T_CABECERA, "OrdenEstado"), (T_CABECERA, "AlmacenPrincipal"),
            (T_CABECERA, "RMTEstadoPedido"), (T_CABECERA, "RMTFechaPedido"), (T_CABECERA, "ConSauco"), (T_CABECERA, "SinCajas"),
        ),
        "Pedido",
    ),
    "estado": (((T_CABECERA, "Estado"), (T_CABECERA, "OrdenEstado")), "Estado del pedido"),
    "temporada": (((T_LINEAS, "MktDoc_Row_GSP_SEASON"),), "Temporada"),
    "categoria": (((T_ARTICULOS, "Categoria"),), "Categoría"),
    "familia": (((T_ARTICULOS, "Nombre_familia"),), "Familia"),
    "modelo": (((T_ARTICULOS, "Referencia-Modelo"),), "Modelo"),
    "almacen": (((T_ALMACENES, "NombreTienda"),), "Almacén"),
    "operador": (((T_ALMACENES, "OperadorLogistico"),), "Operador logístico"),
    "almacenaje": (((T_ARTICULOS, "Tipo_almacenaje"),), "Tipo de almacenaje"),
    "mes": ((("Calendario", "AñoMesKey"), ("Calendario", "MesAño")), "Mes de recepción prevista"),
    "semana": ((("Calendario", "AñoSemanaKey"), ("Calendario", "AñoSemana")), "Semana de recepción prevista"),
}

#: Niveles numéricos (el valor que llega del front es un entero).
NIVELES_ENTEROS = {"pedido", "mes", "semana"}

#: Expresión en contexto de fila de una línea de pedido, para `plazos`.
FILA_PLAZOS: dict[str, str] = {
    "proveedor": f"RELATED( {H('Proveedor')} )",
    "temporada": L("MktDoc_Row_GSP_SEASON"),
    "categoria": f"RELATED( {ref_columna(T_ARTICULOS, 'Categoria')} )",
    "familia": f"RELATED( {ref_columna(T_ARTICULOS, 'Nombre_familia')} )",
    "almacen": f"RELATED( {ref_columna(T_ALMACENES, 'NombreTienda')} )",
    "operador": f"RELATED( {ref_columna(T_ALMACENES, 'OperadorLogistico')} )",
}

MAX_FILAS = 500
MAX_LINEAS = 3000
EJES = ("semana", "mes")


def _vivas(expr: str) -> str:
    return f'CALCULATE( {expr}, {L("CANCELED")} = "N" )'


def _abiertas(expr: str, *extra: str) -> str:
    return "CALCULATE( " + ", ".join((expr, f'{L("CANCELED")} = "N"', f'{L("LineStatus")} = "O"', *extra)) + " )"


#: Columnas de cada fila agregada (resumen, agrupado, calendario).
COLUMNAS: dict[str, str] = {
    "pedidos": "[Pedidos de compra]",
    "lineas": "[Líneas de compra]",
    "unidades": "[Unidades]",
    "importe": _vivas(f"SUM( {L('LineTotalAmountLC')} )"),
    "pendiente": _abiertas(f"SUM( {L('OpenQuantity')} )"),
    "atrasado": _abiertas(f"SUM( {L('OpenQuantity')} )", f"{L('FechaRecepcion')} < TODAY()"),
    "recibidas": "[Unidades recibidas]",
    "enSolicitud": "[Unidades en solicitud]",
    "almacen": "[Unidades en el almacen]",
    "transito": "[Unidades en transito]",
    "cajas": "[Cajas]",
    "entradas": "[Entradas]",
    "previstaDesde": _vivas(f"MIN( {L('FechaRecepcion')} )"),
    "previstaHasta": _vivas(f"MAX( {L('FechaRecepcion')} )"),
}

#: Sólo en el resumen (cifras del total).
RESUMEN: dict[str, str] = {
    "proveedores": "[Proveedores]",
    "referencias": "[Referencias]",
    "pedidosAbiertos": "[Pedidos abiertos]",
    "pedidosCabecera": "[Pedidos]",
    "pedidosConEntrada": "[Pedidos con entrada]",
    "pedidosEnTransito": "[Pedidos en transito]",
    "pedidosLlegadaParcial": "[Pedidos con llegada parcial]",
    "pedidosEnAlmacen": "[Pedidos en el almacen]",
    "pedidosSinCajas": "[Pedidos sin cajas]",
    "pedidosConSauco": "[Pedidos con SAUCO]",
    "entradasConCajas": "[Entradas con cajas]",
    "entradasSinCajas": "[Entradas sin cajas]",
    "cajasCopiadas": "[Cajas copiadas a ST]",
    "cajasPendientes": "[Cajas pendientes de copiar]",
    "pesoEmbalado": "[Peso embalado]",
    "lineasAtrasadas": _abiertas(f"COUNTROWS( '{T_LINEAS}' )", f"{L('FechaRecepcion')} < TODAY()", f"{L('OpenQuantity')} > 0"),
}

#: El detalle del nivel pedido: los dos documentos que lo siguen.
PEDIDO_EXTRA: dict[str, str] = {
    "albaran": "[Albarán de entrada]",
    "solicitud": "[Solicitud de traslado]",
    "estadoRmt": "[Estado RMT]",
    "fechaRmt": "[Fecha estado RMT]",
}


# ---------------------------------------------------------------- metadatos


def _hay(inv: dict, tabla: str, col: str) -> bool:
    return any(x["nombre"] == col for x in inv.get(tabla, {}).get("columnas", []))


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    if T_LINEAS not in inv or T_CABECERA not in inv:
        raise ConfigError(f"el modelo de compras no tiene '{T_LINEAS}' / '{T_CABECERA}'")
    filtros = {k: {"etiqueta": e} for k, (t, col, e) in FILTROS.items() if _hay(inv, t, col)}
    dimensiones = {k: e for k, (cols, e) in DIMENSIONES.items() if all(_hay(inv, t, c) or t == "Calendario" for t, c in cols)}
    unidades = COLUMNAS["unidades"]
    pendiente = COLUMNAS["pendiente"]

    def valores(clave: str) -> list[dict]:
        tabla, col, _ = FILTROS[clave]
        ref = ref_columna(tabla, col)
        filas = consultar(f'EVALUATE SUMMARIZECOLUMNS( {ref}, "unidades", {unidades}, "pendiente", {pendiente} )')
        salida = [
            {"valor": "" if _v(f, col) in (None, "") else str(_v(f, col)), "unidades": _v(f, "unidades") or 0, "pendiente": _v(f, "pendiente") or 0}
            for f in filas
        ]
        return sorted(salida, key=lambda x: (x["valor"] == "", x["valor"].casefold()))

    with ThreadPoolExecutor(max_workers=6) as hilos:
        prevista = L("FechaRecepcion")
        rango_dax = _pares({
            "desde": _vivas(f"MIN( {prevista} )"),
            "hasta": _vivas(f"MAX( {prevista} )"),
            "lineas": _vivas(f"COUNTROWS( '{T_LINEAS}' )"),
        })
        f_rango = hilos.submit(consultar, f"EVALUATE ROW( {rango_dax} )")
        f_valores = {clave: hilos.submit(valores, clave) for clave in filtros}
        rango = f_rango.result()[0] if f_rango.result() else {}
        opciones = {clave: f.result() for clave, f in f_valores.items()}

    # La temporada por defecto: la de más unidades pendientes de recibir (la
    # que se está comprando). «000» y en blanco son compras sin temporada
    # (material, consumibles): no cuentan.
    temporadas = [o for o in opciones.get("temporada", []) if o["valor"] not in ("", "000")]
    actual = max(temporadas, key=lambda o: o["pendiente"])["valor"] if temporadas else ""
    return {
        "modelo": "PurchaseOrders",
        "recepcionMinima": str(_v(rango, "desde") or "")[:10],
        "recepcionMaxima": str(_v(rango, "hasta") or "")[:10],
        "lineas": _v(rango, "lineas"),
        "temporadaActual": actual,
        "filtros": filtros,
        "opcionesFiltros": opciones,
        "dimensiones": dimensiones,
        "ejes": list(EJES),
        "nivelesPlazos": list(FILA_PLAZOS),
    }


# --------------------------------------------------------------- validación

SOLO_DIGITOS = re.compile(r"^\d{1,12}$")


@dataclass(frozen=True)
class FiltrosCompras:
    valores: tuple[tuple[str, tuple[str, ...]], ...]
    padres: tuple[tuple[str, Any], ...]
    desde: str | None
    hasta: str | None
    buscar: str
    #: Referencias de modelo (vista 360): 'LOL_PBIMODELITEM'[Referencia_modelo].
    referencias: tuple[str, ...] = ()


def _valor_nivel(nivel: str, crudo: Any, nombre: str) -> Any:
    if nivel in NIVELES_ENTEROS:
        if isinstance(crudo, bool) or not isinstance(crudo, (int, str)) or not SOLO_DIGITOS.match(str(crudo).strip()):
            raise ConfigError(f"'{nombre}' tiene que ser un número")
        return int(str(crudo).strip())
    if crudo is None:
        return None
    return _texto(crudo, nombre)


def _validar(p: Any, md: dict) -> FiltrosCompras:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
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
            valores.append((clave, tuple(_texto(v if v is not None else "", f"filtros.{clave}") for v in lista)))
    padres_crudos = p.get("padres") or []
    if not isinstance(padres_crudos, list) or len(padres_crudos) > 3:
        raise ConfigError("'padres' es una lista de hasta 3 {nivel, valor}")
    padres = []
    for i, padre in enumerate(padres_crudos):
        if not isinstance(padre, dict) or padre.get("nivel") not in md["dimensiones"]:
            raise ConfigError(f"'padres[{i}].nivel' no es un nivel permitido")
        padres.append((padre["nivel"], _valor_nivel(padre["nivel"], padre.get("valor"), f"padres[{i}].valor")))
    desde = _fecha(p["recepcionDesde"], "recepcionDesde").isoformat() if p.get("recepcionDesde") else None
    hasta = _fecha(p["recepcionHasta"], "recepcionHasta").isoformat() if p.get("recepcionHasta") else None
    if desde and hasta and desde > hasta:
        raise ConfigError("'recepcionDesde' es posterior a 'recepcionHasta'")
    buscar = _texto(p.get("buscar") or "", "buscar", MAX_TEXTO).strip()
    crudas = p.get("referencias") or []
    if not isinstance(crudas, list) or len(crudas) > 20:
        raise ConfigError("'referencias' es una lista de hasta 20 referencias de modelo")
    referencias = tuple(dict.fromkeys(codigo_modelo(r, "referencias") for r in crudas))
    return FiltrosCompras(tuple(valores), tuple(padres), desde, hasta, buscar, referencias)


def _en_lista(ref: str, lista: tuple[Any, ...]) -> str:
    """FILTER + IN; el valor "" también casa con los blancos."""
    literales = [texto_dax(v) if isinstance(v, str) else str(v) for v in lista if v not in ("", None)]
    partes = []
    if literales:
        partes.append(f"{ref} IN {{ {', '.join(literales)} }}")
    if any(v in ("", None) for v in lista):
        partes.append(f'( ISBLANK( {ref} ) || {ref} = "" )' if all(isinstance(v, str) or v is None for v in lista) else f"ISBLANK( {ref} )")
    return f"FILTER( ALL( {ref} ), {' || '.join(partes)} )"


def _buscar_dax(texto: str) -> str:
    """Pedidos (KPedido) que casan con el texto: nº de pedido, proveedor,
    albarán de entrada, solicitud de traslado o SSCC de una caja."""
    t = texto_dax(texto)
    cab = (
        f"SELECTCOLUMNS( FILTER( ALL( '{T_CABECERA}' ), CONTAINSSTRING( {H('PedidoTexto')}, {t} ) || CONTAINSSTRING( {H('Proveedor')}, {t} ) ), "
        f'"k", {H("KPedido")} )'
    )
    entradas = (
        f"SELECTCOLUMNS( FILTER( ALL( '{T_ENTRADAS}' ), CONTAINSSTRING( {ref_columna(T_ENTRADAS, 'DocumentNumber')}, {t} ) ), "
        f'"k", RELATED( {L("DocumentInternalKey")} ) )'
    )
    cajas = (
        f"SELECTCOLUMNS( FILTER( ALL( '{T_CAJAS}' ), CONTAINSSTRING( {ref_columna(T_CAJAS, 'SSCC')} & \"\", {t} ) "
        f"|| CONTAINSSTRING( {ref_columna(T_CAJAS, 'EntradaTexto')} & \"\", {t} ) || CONTAINSSTRING( {ref_columna(T_CAJAS, 'STTexto')} & \"\", {t} ) ), "
        f'"k", {ref_columna(T_CAJAS, "KPedido")} )'
    )
    return f"TREATAS( DISTINCT( UNION( {cab}, {entradas}, {cajas} ) ), {H('KPedido')} )"


def _filtros_dax(f: FiltrosCompras) -> list[str]:
    salida = []
    for clave, lista in f.valores:
        tabla, col, _ = FILTROS[clave]
        salida.append(_en_lista(ref_columna(tabla, col), lista))
    for nivel, valor in f.padres:
        tabla, col = DIMENSIONES[nivel][0][0]
        salida.append(_en_lista(ref_columna(tabla, col), (valor,)))
    if f.desde or f.hasta:
        ref = L("FechaRecepcion")
        cond = [c for c in (f.desde and f"{ref} >= {fecha_dax(f.desde)}", f.hasta and f"{ref} <= {fecha_dax(f.hasta)}") if c]
        salida.append(f"FILTER( ALL( {ref} ), {' && '.join(cond)} )")
    if f.buscar:
        salida.append(_buscar_dax(f.buscar))
    if f.referencias:
        lista = ", ".join(texto_dax(r) for r in f.referencias)
        salida.append(f"TREATAS( {{ {lista} }}, {ref_columna(T_ARTICULOS, 'Referencia_modelo')} )")
    return salida


def _en_contexto(tabla: str, filtros: list[str]) -> str:
    if not filtros:
        return tabla
    return "CALCULATETABLE(\n    " + tabla + ",\n    " + ",\n    ".join(filtros) + "\n  )"


def _pares(columnas: dict[str, str]) -> str:
    return ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in columnas.items())


# ------------------------------------------------------------------ informes


def dax_resumen(p: Any, md: dict) -> str:
    f = _validar(p, md)
    return "EVALUATE\n" + _en_contexto(f"ROW(\n    {_pares({**COLUMNAS, **RESUMEN})}\n  )", _filtros_dax(f))


def dax_agrupado(p: Any, md: dict) -> str:
    f = _validar(p, md)
    nivel = p.get("nivel")
    if nivel not in md["dimensiones"]:
        raise ConfigError(f"'nivel' tiene que ser uno de {sorted(md['dimensiones'])}")
    limite = _entero(p.get("limite"), "limite", 1, MAX_FILAS, MAX_FILAS)
    grupos = ", ".join(ref_columna(t, c) for t, c in DIMENSIONES[nivel][0])
    columnas = {**COLUMNAS, **(PEDIDO_EXTRA if nivel == "pedido" else {})}
    # Cajas y entradas valen 0 (no BLANK) sin datos: sin el FILTER saldrían
    # todos los proveedores/pedidos del modelo aunque no tengan líneas.
    tabla = f"FILTER(\n    SUMMARIZECOLUMNS(\n    {grupos},\n    {_pares(columnas)}\n  ),\n    NOT ISBLANK( [unidades] )\n  )"
    return f"EVALUATE\nTOPN( {limite}, {_en_contexto(tabla, _filtros_dax(f))}, [unidades], DESC )\nORDER BY [unidades] DESC"


def dax_calendario(p: Any, md: dict) -> str:
    f = _validar(p, md)
    eje = p.get("eje") or "semana"
    if eje not in EJES:
        raise ConfigError(f"'eje' tiene que ser uno de {list(EJES)}")
    clave = "AñoSemanaKey" if eje == "semana" else "AñoMesKey"
    columnas = {k: COLUMNAS[k] for k in ("unidades", "pendiente", "atrasado", "recibidas", "almacen", "transito", "pedidos")}
    tabla = (
        f"ADDCOLUMNS(\n    SUMMARIZECOLUMNS( {ref_columna('Calendario', clave)}, {_pares(columnas)} ),\n"
        f'    "inicio", CALCULATE( MIN( {ref_columna("Calendario", "Date")} ) )\n  )'
    )
    return f"EVALUATE\n{_en_contexto(tabla, _filtros_dax(f))}\nORDER BY {ref_columna('Calendario', clave)}"


def _lineas_con_fechas() -> str:
    """Las líneas vivas con sus hitos: primera entrada y primer traslado real."""
    entradas = f"FILTER( RELATEDTABLE( '{T_ENTRADAS}' ), {ref_columna(T_ENTRADAS, 'CANCELED')} = \"N\" )"
    traslados = f"FILTER( RELATEDTABLE( '{T_TRASLADOS}' ), {ref_columna(T_TRASLADOS, 'CantidadTrasladada')} > 0 )"
    return f"""ADDCOLUMNS(
      FILTER( '{T_LINEAS}', {L("CANCELED")} = "N" ),
      "@entrada", MINX( {entradas}, {ref_columna(T_ENTRADAS, "PostingDate")} ),
      "@almacen", MINX( {entradas}, MINX( {traslados}, {ref_columna(T_TRASLADOS, "FechaTraslado")} ) )
    )"""


def dax_plazos(p: Any, md: dict) -> str:
    """Tiempos de la cadena por nivel (o el total): plazo pedido → llegada
    prevista, retraso de la llegada real al almacén, % a tiempo (líneas y
    unidades), embarque → entrada y entrada → almacén."""
    f = _validar(p, md)
    nivel = p.get("nivel") or ""
    if nivel and nivel not in FILA_PLAZOS:
        raise ConfigError(f"'nivel' tiene que ser uno de {list(FILA_PLAZOS)} o vacío")
    prev, ped, emb, deliv = L("FechaRecepcion"), L("DocumentDate"), L("FechaEmbarque"), L("FechaDelivery")
    grupo = FILA_PLAZOS[nivel] if nivel else '"Total"'
    dif = lambda a, b: f"IF( NOT ISBLANK( {a} ) && NOT ISBLANK( {b} ), INT( {b} - {a} ) )"  # noqa: E731
    lineas = f"""ADDCOLUMNS(
    {_lineas_con_fechas()},
    "@grupo", {grupo},
    "@uds", {L("Quantity")},
    "@plazo", {dif(ped, prev)},
    "@retraso", {dif(prev, "[@almacen]")},
    "@conAlmacen", IF( NOT ISBLANK( [@almacen] ), 1, 0 ),
    "@aTiempo", IF( NOT ISBLANK( [@almacen] ) && NOT ISBLANK( {prev} ), IF( [@almacen] <= {prev}, 1, 0 ) ),
    "@embarqueEntrada", {dif(emb, "[@entrada]")},
    "@deliveryEntrada", {dif(deliv, "[@entrada]")},
    "@entradaAlmacen", {dif("[@entrada]", "[@almacen]")},
    "@vencidaSinLlegar", IF( ISBLANK( [@almacen] ) && NOT ISBLANK( {prev} ) && {prev} < TODAY(), 1, 0 )
  )"""
    return f"""DEFINE
  VAR _l = {_en_contexto(lineas, _filtros_dax(f))}
EVALUATE
TOPN( {MAX_FILAS}, GROUPBY(
    _l, [@grupo],
    "lineas", SUMX( CURRENTGROUP(), 1 ),
    "unidades", SUMX( CURRENTGROUP(), [@uds] ),
    "plazoMedio", AVERAGEX( CURRENTGROUP(), [@plazo] ),
    "conAlmacen", SUMX( CURRENTGROUP(), [@conAlmacen] ),
    "aTiempo", SUMX( CURRENTGROUP(), [@aTiempo] ),
    "udsConAlmacen", SUMX( CURRENTGROUP(), [@conAlmacen] * [@uds] ),
    "udsATiempo", SUMX( CURRENTGROUP(), [@aTiempo] * [@uds] ),
    "retrasoMedio", AVERAGEX( CURRENTGROUP(), [@retraso] ),
    "retrasoMaximo", MAXX( CURRENTGROUP(), [@retraso] ),
    "embarqueEntrada", AVERAGEX( CURRENTGROUP(), [@embarqueEntrada] ),
    "deliveryEntrada", AVERAGEX( CURRENTGROUP(), [@deliveryEntrada] ),
    "entradaAlmacen", AVERAGEX( CURRENTGROUP(), [@entradaAlmacen] ),
    "vencidasSinLlegar", SUMX( CURRENTGROUP(), [@vencidaSinLlegar] )
  ), [unidades], DESC )"""


#: Estados del operador (RMT), con su fecha en la tabla de estado.
ETAPAS_RMT = (
    (20, "Documento recibido", "Fecha20DocRecibido"),
    (25, "En plancha", "Fecha25EnPlancha"),
    (28, "Control de calidad", "Fecha28ControlCalidad"),
    (30, "Mercancía llegada", "Fecha30MercanciaLlegada"),
    (50, "Recepción recibida", "Fecha50RecepcionRecibida"),
    (100, "Recepción finalizada", "Fecha100RecepcionFinalizada"),
)
#: Tramos medidos (desde, hasta).
TRAMOS_RMT = ((20, 30), (25, 28), (30, 50), (50, 100), (20, 100))


def dax_rmt(p: Any, md: dict) -> str:
    """Una fila por estado RMT actual: líneas, unidades enviadas y recibidas."""
    f = _validar(p, md)
    r = lambda c: ref_columna(T_RMT, c)  # noqa: E731
    tabla = (
        f"SUMMARIZECOLUMNS( {r('RMTCodigo')}, {r('RMTEstado')}, "
        f'"lineas", COUNTROWS( \'{T_RMT}\' ), "enviadas", SUM( {r("CantidadesEnviadasRMT")} ), '
        f'"recibidas", SUM( {r("CantidadesRecibidasRMT")} ), "pedidas", SUM( {r("CantidadPedida")} ), '
        f'"diferencias", SUM( {r("Diferencias")} ), "ultimaFecha", MAX( {r("RMTFecha")} ) )'
    )
    return f"EVALUATE\n{_en_contexto(tabla, _filtros_dax(f))}\nORDER BY {r('RMTCodigo')}"


def dax_tiempos_rmt(p: Any, md: dict) -> str:
    """Días medios entre estados del operador y cuántas líneas pasan por cada uno."""
    f = _validar(p, md)
    fecha = {cod: ref_columna(T_RMT, col) for cod, _, col in ETAPAS_RMT}
    pares: dict[str, str] = {"lineas": f"COUNTROWS( '{T_RMT}' )"}
    for cod, _, col in ETAPAS_RMT:
        pares[f"pasan{cod}"] = f"COUNTROWS( FILTER( '{T_RMT}', NOT ISBLANK( {fecha[cod]} ) ) )"
    for a, b in TRAMOS_RMT:
        pares[f"d{a}a{b}"] = (
            f"AVERAGEX( FILTER( '{T_RMT}', NOT ISBLANK( {fecha[a]} ) && NOT ISBLANK( {fecha[b]} ) && {fecha[b]} >= {fecha[a]} ), "
            f"DATEDIFF( {fecha[a]}, {fecha[b]}, HOUR ) / 24 )"
        )
    return "EVALUATE\n" + _en_contexto(f"ROW(\n    {_pares(pares)}\n  )", _filtros_dax(f))


# ------------------------------------------------------------- ficha pedido

MODOS_PEDIDO = ("cabecera", "lineas", "entradas", "cajas")


def _pedido(p: Any) -> str:
    crudo = p.get("pedido") if isinstance(p, dict) else None
    if isinstance(crudo, bool) or not isinstance(crudo, (int, str)) or not SOLO_DIGITOS.match(str(crudo).strip()):
        raise ConfigError("'pedido' tiene que ser el DocEntry del pedido (KPedido)")
    return str(int(str(crudo).strip()))


def dax_pedido(p: Any, md: dict) -> str:
    del md
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    modo = p.get("modo") or "cabecera"
    if modo not in MODOS_PEDIDO:
        raise ConfigError(f"'modo' tiene que ser uno de {list(MODOS_PEDIDO)}")
    k = _pedido(p)
    filtro = f"TREATAS( {{ {texto_dax(k)} }}, {H('KPedido')} )"
    if modo == "cabecera":
        cab = {
            c: f"CALCULATE( SELECTEDVALUE( {H(c)} ), {filtro} )"
            for c in ("Pedido", "FechaPedido", "Temporada", "CodProveedor", "Proveedor", "Estado", "OrdenEstado", "AlmacenPrincipal",
                      "IdSauco", "CajasDeclaradas", "PalesDeclarados", "RMTEstadoPedido", "RMTFechaPedido", "Anulado")
        }
        fechas = {
            "delivery": _vivas(f"MIN( {L('FechaDelivery')} )"),
            "deliveryActualizada": _vivas(f"MAX( {L('FechaDeliveryActualizada')} )"),
            "embarque": _vivas(f"MIN( {L('FechaEmbarque')} )"),
            "disponibilidad": _vivas(f"MAX( {L('FechaDisponibilidad')} )"),
            "inspeccion": _vivas(f"MAX( {L('FechaInspeccion')} )"),
            "inspeccionReal": _vivas(f"MAX( {L('FechaInspeccionReal')} )"),
            "transporte": _vivas(f"SELECTEDVALUE( {L('Tipo_Transporte')} )"),
            "puerto": _vivas(f"SELECTEDVALUE( {L('U_LOL_PORT')} )"),
            "primeraEntrada": f"CALCULATE( MIN( {ref_columna(T_ENTRADAS, 'PostingDate')} ), {ref_columna(T_ENTRADAS, 'CANCELED')} = \"N\" )",
            "primerTraslado": f"CALCULATE( MIN( {ref_columna(T_TRASLADOS, 'FechaTraslado')} ), {ref_columna(T_TRASLADOS, 'CantidadTrasladada')} > 0 )",
            "ultimoTraslado": f"CALCULATE( MAX( {ref_columna(T_TRASLADOS, 'FechaTraslado')} ), {ref_columna(T_TRASLADOS, 'CantidadTrasladada')} > 0 )",
        }
        medidas = {**COLUMNAS, **{k2: RESUMEN[k2] for k2 in ("referencias", "cajasCopiadas", "cajasPendientes", "pesoEmbalado")}, **PEDIDO_EXTRA,
                   "udsEnCaja": "[Unidades en caja]"}
        todo = {**cab, **{a: f"CALCULATE( {e}, {filtro} )" for a, e in {**fechas, **medidas}.items()}}
        return f"EVALUATE\nROW(\n    {_pares(todo)}\n  )"
    if modo == "lineas":
        art = lambda c: f"RELATED( {ref_columna(T_ARTICULOS, c)} )"  # noqa: E731
        entradas = f"FILTER( RELATEDTABLE( '{T_ENTRADAS}' ), {ref_columna(T_ENTRADAS, 'CANCELED')} = \"N\" )"
        columnas = {
            "linea": L("DocumentLineInternalKey"),
            "articulo": L("ItemCode"),
            "modelo": art("Referencia_modelo"),
            "descripcion": art("Descripcion_modelo"),
            "color": art("Descripcion_color"),
            "talla": art("Descripcion_talla"),
            "almacen": L("WarehouseCode"),
            "estado": L("LineStatus"),
            "unidades": L("Quantity"),
            "pendiente": L("OpenQuantity"),
            "importe": L("LineTotalAmountLC"),
            "prevista": L("FechaRecepcion"),
            "delivery": L("FechaDelivery"),
            "embarque": L("FechaEmbarque"),
            "disponibilidad": L("FechaDisponibilidad"),
            "recibidas": f"SUMX( {entradas}, {ref_columna(T_ENTRADAS, 'Quantity')} )",
            "primeraEntrada": f"MINX( {entradas}, {ref_columna(T_ENTRADAS, 'PostingDate')} )",
            "enSolicitud": f"SUMX( {entradas}, SUMX( RELATEDTABLE( '{T_TRASLADOS}' ), {ref_columna(T_TRASLADOS, 'CantidadSolicitada')} ) )",
            "almacenadas": f"SUMX( {entradas}, SUMX( RELATEDTABLE( '{T_TRASLADOS}' ), {ref_columna(T_TRASLADOS, 'CantidadTrasladada')} ) )",
            "rmt": f"MINX( {entradas}, MINX( RELATEDTABLE( '{T_RMT}' ), {ref_columna(T_RMT, 'RMTCodigo')} ) )",
        }
        tabla = f"SELECTCOLUMNS(\n    FILTER( '{T_LINEAS}', {L('CANCELED')} = \"N\" && {L('DocumentInternalKey')} = {texto_dax(k)} ),\n    {_pares(columnas)}\n  )"
        return f"EVALUATE\nTOPN( {MAX_LINEAS}, {tabla}, [linea], ASC )"
    if modo == "entradas":
        e = lambda c: ref_columna(T_ENTRADAS, c)  # noqa: E731
        t = lambda c: ref_columna(T_TRASLADOS, c)  # noqa: E731
        tabla = f"""ADDCOLUMNS(
    CALCULATETABLE( SUMMARIZE( '{T_ENTRADAS}', {e("DocumentNumber")}, {e("PostingDate")}, {e("WarehouseCode")} ), {e("CANCELED")} = "N", {filtro} ),
    "lineas", CALCULATE( COUNTROWS( '{T_ENTRADAS}' ), {e("CANCELED")} = "N", {filtro} ),
    "unidades", CALCULATE( SUM( {e("Quantity")} ), {e("CANCELED")} = "N", {filtro} ),
    "solicitudes", CALCULATE( CONCATENATEX( VALUES( {t("Solicitud_traslado")} ), {t("Solicitud_traslado")}, ", " ), {e("CANCELED")} = "N", {filtro} ),
    "enSolicitud", CALCULATE( SUM( {t("CantidadSolicitada")} ), {e("CANCELED")} = "N", {filtro} ),
    "almacenadas", CALCULATE( SUM( {t("CantidadTrasladada")} ), {e("CANCELED")} = "N", {filtro} ),
    "traslado", CALCULATE( MAX( {t("FechaTraslado")} ), {e("CANCELED")} = "N", {filtro} ),
    "destino", CALCULATE( CONCATENATEX( VALUES( {t("AlmacenDestino")} ), {t("AlmacenDestino")}, ", " ), {e("CANCELED")} = "N", {filtro} ),
    "rmt", CALCULATE( MIN( {ref_columna(T_RMT, "RMTCodigo")} ), {e("CANCELED")} = "N", {filtro} ),
    "rmtFecha", CALCULATE( MAX( {ref_columna(T_RMT, "RMTFecha")} ), {e("CANCELED")} = "N", {filtro} ),
    "cajas", CALCULATE( DISTINCTCOUNT( {ref_columna(T_CAJAS, "PackCode")} ), TREATAS( VALUES( {e("DocumentNumber")} ), {ref_columna(T_CAJAS, "AlbaranEntrada")} ), {filtro} )
  )"""
        return f"EVALUATE\n{tabla}\nORDER BY {e('PostingDate')}"
    # cajas
    c = lambda col: ref_columna(T_CAJAS, col)  # noqa: E731
    tabla = f"""ADDCOLUMNS(
    CALCULATETABLE(
      SUMMARIZE( '{T_CAJAS}', {c("PackCode")}, {c("SSCC")}, {c("NumCaja")}, {c("TipoEmbalaje")}, {c("AlmacenActual")}, {c("ApuntaA")},
                 {c("AlbaranEntrada")}, {c("SolicitudTraslado")}, {c("Traslado")}, {c("FechaCreacion")} ),
      TREATAS( {{ {texto_dax(k)} }}, {c("KPedido")} )
    ),
    "unidades", CALCULATE( SUM( {c("Cantidad")} ) ),
    "referencias", CALCULATE( DISTINCTCOUNT( {c("SKU")} ) ),
    "peso", CALCULATE( SUM( {c("PesoCajaUnaVez")} ) )
  )"""
    return f"EVALUATE\nTOPN( {MAX_LINEAS}, {tabla}, {c('NumCaja')}, ASC )"


# ---------------------------------------------------------------- despacho

def dax_abiertas(p: Any, md: dict) -> str:
    """Lo pedido a proveedor que aún no tiene entrada: las líneas abiertas
    (LineStatus O, no anuladas) sin ninguna entrada de mercancía viva. Lo que
    ya tiene entrada en origen y no ha llegado es tránsito (lo cuenta Stock).

    `por`: "modeloColor" (para cruzar con la cartera y el stock) o "semana"
    (lunes de la fecha prevista de recepción)."""
    f = _validar(p, md)
    por = p.get("por") or "modeloColor"
    if por not in ("modeloColor", "semana"):
        raise ConfigError("'por' tiene que ser 'modeloColor' o 'semana'")
    limite = _entero(p.get("limite"), "limite", 1, MAX_LINEAS, MAX_LINEAS)
    sin_entrada = f"ISEMPTY( FILTER( RELATEDTABLE( '{T_ENTRADAS}' ), {ref_columna(T_ENTRADAS, 'CANCELED')} = \"N\" ) )"
    lineas = (
        f"FILTER(\n    '{T_LINEAS}',\n"
        f"    {L('CANCELED')} = \"N\" && {L('LineStatus')} = \"O\" && {L('OpenQuantity')} > 0\n"
        f"      && {sin_entrada}\n  )"
    )
    if por == "modeloColor":
        extra = (
            f"\"@r\", RELATED( {ref_columna(T_ARTICULOS, 'Referencia_modelo')} ), "
            f"\"@k\", RELATED( {ref_columna(T_ARTICULOS, 'Codigo_de_color')} )"
        )
        claves = "[@r], [@k]"
        salida = '"Referencia_modelo", [@r], "Codigo_de_color", [@k]'
        orden = "[sinEntrada], DESC"
    else:
        fecha = L("FechaRecepcion")
        extra = f'"@s", IF( ISBLANK( {fecha} ), BLANK(), {fecha} - WEEKDAY( {fecha}, 2 ) + 1 )'
        claves = "[@s]"
        salida = '"semana", [@s]'
        orden = "[semana], ASC"
    agrupado = (
        f"GROUPBY(\n    ADDCOLUMNS( _l, {extra} ),\n    {claves},\n"
        f"    \"@u\", SUMX( CURRENTGROUP(), {L('OpenQuantity')} ),\n"
        f"    \"@desde\", MINX( CURRENTGROUP(), {L('FechaRecepcion')} ),\n"
        f"    \"@hasta\", MAXX( CURRENTGROUP(), {L('FechaRecepcion')} ),\n"
        f"    \"@n\", COUNTX( CURRENTGROUP(), 1 )\n  )"
    )
    columnas = f'{salida}, "sinEntrada", [@u], "previstaDesde", [@desde], "previstaHasta", [@hasta], "lineas", [@n]'
    return (
        f"EVALUATE\nVAR _l = {_en_contexto(lineas, _filtros_dax(f))}\n"
        f"VAR _g = {agrupado}\n"
        f"RETURN TOPN( {limite}, SELECTCOLUMNS( _g, {columnas} ), {orden} )\n"
        f"ORDER BY {orden.replace(',', '')}"
    )


INFORMES = ("resumen", "agrupado", "calendario", "plazos", "rmt", "tiemposRmt", "pedido", "abiertas")


def dax_informe(nombre: str, parametros: Any, md: dict, usuario: str = "") -> str:
    del usuario  # sin RLS
    if nombre == "resumen":
        return dax_resumen(parametros, md)
    if nombre == "agrupado":
        return dax_agrupado(parametros, md)
    if nombre == "calendario":
        return dax_calendario(parametros, md)
    if nombre == "plazos":
        return dax_plazos(parametros, md)
    if nombre == "rmt":
        return dax_rmt(parametros, md)
    if nombre == "tiemposRmt":
        return dax_tiempos_rmt(parametros, md)
    if nombre == "pedido":
        return dax_pedido(parametros, md)
    if nombre == "abiertas":
        return dax_abiertas(parametros, md)
    raise LookupError(nombre)
