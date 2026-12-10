"""Los informes de TransportsTracking (seguimiento de envíos B2B y B2C).

Mismo principio que `informes.py` e `informes_b2b.py`: el navegador manda
parámetros, este módulo los valida contra una lista blanca y escribe el DAX con
plantillas fijas. Las cifras son las MEDIDAS del modelo (`_Medidas`), no
cálculos propios: «% A Tiempo», «Tasa Incidencias»… cuadran con Power BI.

Sustituye a la página «Seguimiento Transportes» del informe TransportsTracking
(pageName 7cc1f0f314a55003c8ad). Lo que hay que saber del modelo (ver
pbir-models/docs/Transport-TransportsTracking.md):

  · un registro por envío (albarán) en `LOL_TRANSPORT_TRACKING`;
  · la fecha del panel es `Calendario[Date]`, relacionada con
    `fecha_lanzamiento` (el segmentador del informe: «últimos 2 meses»);
  · el estado fiable es `estado_grupo` (sale de las fechas de los hitos), no
    `estado`, que es el texto del transportista y llega desfasado;
  · las tasas van sobre «Envios Operativos» (con seguimiento válido);
  · el origen del picking (pedido de cliente / reposición) está en
    `LOL_PBIPICKINGORIGEN`; un envío sin picking no tiene origen (BLANK).
    Su columna `Pedidos` lleva los nº de pedido (ORDR.DocNum, «264000001,
    264000002») y el buscador del detalle también mira ahí.

Sin RLS: el modelo no tiene roles. Todos ven todo.

Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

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
    ref_medida,
    texto_dax,
)
from shared.config import ConfigError

__all__ = ["INFORMES", "construir_metadatos", "dax_informe", "publico", "clave_cache"]

T_ENVIOS = "LOL_TRANSPORT_TRACKING"
T_ORIGEN = "LOL_PBIPICKINGORIGEN"
T_ALMACEN = "LOL_PBITIMEWHS"
#: Las líneas de albarán de SAP: de ahí sale el enlace de seguimiento del
#: transportista (`U_GSP_LOLURLTRACK`), por nº de albarán (`DocNum`).
T_ALBARANES = "LOL_PBISALESDELIVERY"
COL_URL_TRACKING = "U_GSP_LOLURLTRACK"
T_CALENDARIO = "Calendario"

#: Filtros de lista: clave → (tabla, columna, etiqueta). El valor "" es BLANK
#: (p. ej. un envío sin picking no tiene origen).
FILTROS: dict[str, tuple[str, str, str]] = {
    "estado": (T_ENVIOS, "estado_grupo", "Estado"),
    "segmento": (T_ENVIOS, "segmento", "Segmento"),
    "transportista": (T_ENVIOS, "transportista_norm", "Transportista"),
    "pais": (T_ENVIOS, "pais_destino", "País destino"),
    "origen": (T_ORIGEN, "TipoOrigen", "Origen del picking"),
}

#: Por qué se puede agrupar: clave → (columnas, etiqueta). La primera columna
#: es el nombre; las demás acompañan (el orden de los tramos).
DIMENSIONES: dict[str, tuple[tuple[tuple[str, str], ...], str]] = {
    "estado": (((T_ENVIOS, "estado_grupo"),), "Estado"),
    "segmento": (((T_ENVIOS, "segmento"),), "Segmento"),
    "origen": (((T_ORIGEN, "TipoOrigen"),), "Origen del picking"),
    "transportista": (((T_ENVIOS, "transportista_norm"),), "Transportista"),
    "pais": (((T_ENVIOS, "pais_destino"),), "País destino"),
    "ciudad": (((T_ENVIOS, "ciudad_destino_limpia"),), "Ciudad destino"),
    "tramo": (((T_ENVIOS, "Tramo Tiempo"), (T_ENVIOS, "Tramo Orden")), "Tiempo de entrega"),
    "mes": (((T_CALENDARIO, "AñoMes"),), "Mes"),
}

#: Las medidas de las tablas agrupadas: alias → medida del modelo.
COLUMNAS: dict[str, str] = {
    "envios": "Envios Totales",
    "entregados": "Entregados",
    "pctEntregados": "% Entregados",
    "pctATiempo": "% A Tiempo",
    "tiempoMedio": "Tiempo Entrega Media (Lab)",
    "incidencias": "Incidencias Bloqueantes",
    "tasaIncidencias": "Tasa Incidencias",
    "tasaDevoluciones": "Tasa Devoluciones",
}

#: Las del resumen: las seis tarjetas de la página y lo que las explica.
RESUMEN: dict[str, str] = {
    **COLUMNAS,
    "operativos": "Envios Operativos",
    "enCurso": "En Curso",
    "enReparto": "En Reparto",
    "errores": "Errores Tracking",
    "devueltos": "Devueltos",
    "conTiempo": "Envios Con Tiempo Lab",
    "tiempoMediana": "Tiempo Entrega Mediana (Lab)",
    "tiempoP90": "Tiempo Entrega P90 (Lab)",
    "cobertura": "% Cobertura Seguimiento",
    "clientes": "Clientes Unicos",
}

#: El detalle: alias → columna de `LOL_TRANSPORT_TRACKING` (o expresión).
DETALLE: dict[str, str] = {
    "albaran": "albaran",
    "tracking": "tracking",
    "picking": "picking",
    "codigoCliente": "codigo_cliente",
    "cliente": "cliente",
    "segmento": "segmento",
    "transportista": "transportista_norm",
    "estado": "estado_grupo",
    "estadoDetalle": "estado_norm",
    "estadoTransportista": "estado",
    "ciudad": "ciudad_destino",
    "pais": "pais_destino",
    "lanzamiento": "fecha_lanzamiento",
    "etiqueta": "fecha_etiqueta",
    "recogido": "fecha_recogido",
    "enTransito": "fecha_en_transito",
    "agenciaDestino": "fecha_agencia_destino",
    "enReparto": "fecha_en_reparto",
    "incidencia": "fecha_incidencia",
    "faltaDefinitiva": "fecha_falta_definitiva",
    "devuelto": "fecha_devuelto",
    "entregado": "fecha_entrega_real",
    "entregaPrevista": "fecha_entrega_prevista",
    "inicio": "f_inicio",
    "diasLaborables": "dias_entrega_laborables",
    "sla": "sla_objetivo",
}

ORDENES_DETALLE = {
    "recientes": ("lanzamiento", "DESC"),
    "lentos": ("diasLaborables", "DESC"),
}
#: Dónde busca el texto del detalle.
BUSCAR_EN = ("albaran", "tracking", "cliente", "codigo_cliente", "picking")

MAX_FILAS_AGRUPADO = 500
MAX_FILAS_DETALLE = 1000
MAX_DIAS = 800


# ---------------------------------------------------------------- metadatos


def _columnas(inv: dict, tabla: str) -> set[str]:
    return {c["nombre"] for c in inv.get(tabla, {}).get("columnas", [])}


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    """Rango de fechas, valores de cada filtro y qué medidas hay."""
    if T_ENVIOS not in inv:
        raise ConfigError(f"el modelo de transporte no tiene la tabla '{T_ENVIOS}'")
    if T_CALENDARIO not in inv:
        raise ConfigError(f"el modelo de transporte no tiene la tabla '{T_CALENDARIO}'")
    filtros = {
        clave: {"tabla": t, "columna": c, "etiqueta": e}
        for clave, (t, c, e) in FILTROS.items()
        if c in _columnas(inv, t)
    }
    dimensiones = {
        clave: etiqueta
        for clave, (cols, etiqueta) in DIMENSIONES.items()
        if all(c in _columnas(inv, t) for t, c in cols)
    }
    lanzamiento = ref_columna(T_ENVIOS, "fecha_lanzamiento")
    ciclo = all(c in _columnas(inv, T_ALMACEN) for c in COLUMNAS_ALMACEN)

    def valores(clave: str) -> list[str]:
        ref = ref_columna(filtros[clave]["tabla"], filtros[clave]["columna"])
        filas = consultar(f'EVALUATE SUMMARIZECOLUMNS( {ref}, "n", COUNTROWS( \'{T_ENVIOS}\' ) )')
        vistos = {"" if _v(f, filtros[clave]["columna"]) is None else str(_v(f, filtros[clave]["columna"])) for f in filas}
        return sorted(vistos, key=lambda v: (v == "", v.casefold()))

    with ThreadPoolExecutor(max_workers=6) as hilos:
        f_rango = hilos.submit(
            consultar,
            f'EVALUATE ROW( "minima", MIN( {lanzamiento} ), "maxima", MAX( {lanzamiento} ) )',
        )
        f_medidas = hilos.submit(consultar, 'EVALUATE SELECTCOLUMNS( INFO.VIEW.MEASURES(), "Nombre", [Name] )')
        f_valores = {clave: hilos.submit(valores, clave) for clave in filtros}
        f_almacen = hilos.submit(
            consultar,
            f'EVALUATE ROW( "maxima", MAX( {ref_columna(T_ALMACEN, "FechaLog20")} ) )',
        ) if ciclo else None
        rango = f_rango.result()[0] if f_rango.result() else {}
        almacen = (f_almacen.result() or [{}])[0] if f_almacen else {}
        medidas = {str(_v(f, "Nombre")) for f in f_medidas.result()}
        opciones = {clave: f.result() for clave, f in f_valores.items()}

    usadas = set(RESUMEN.values())
    faltan = sorted(usadas - medidas)
    return {
        "modelo": "TransportsTracking",
        "fechaMinima": str(_v(rango, "minima") or "")[:10],
        "fechaMaxima": str(_v(rango, "maxima") or "")[:10],
        # Hasta dónde llegan los datos del almacén (LOL_PBITIMEWHS se carga
        # aparte del seguimiento y puede ir por detrás).
        "fechaMaximaAlmacen": str(_v(almacen, "maxima") or "")[:10],
        "ciclo": ciclo,
        "tramos": [{"clave": k, "etiqueta": e, "desde": d, "hasta": h} for k, d, h, e in TRAMOS],
        "filtros": filtros,
        "opcionesFiltros": opciones,
        "dimensiones": dimensiones,
        "ordenes": list(ORDENES_DETALLE),
        "avisos": [f"el modelo no tiene la medida «{m}»: sale vacía" for m in faltan],
        "_medidas": sorted(usadas & medidas),
        "_detalle": [a for a, c in DETALLE.items() if c in _columnas(inv, T_ENVIOS)],
        # Los nº de pedido del picking (ORDR.DocNum). Si el modelo aún no los
        # tiene, ni se devuelven ni se busca por ellos.
        "_pedidos": "Pedidos" in _columnas(inv, T_ORIGEN),
        # El enlace al seguimiento del transportista, si el modelo lo tiene.
        "_urlTracking": {"DocNum", COL_URL_TRACKING} <= _columnas(inv, T_ALBARANES),
    }


# --------------------------------------------------------------- validación


@dataclass(frozen=True)
class FiltrosTransport:
    desde: str
    hasta: str
    valores: tuple[tuple[str, tuple[str, ...]], ...] = ()


def _validar_filtros(p: dict, md: dict) -> FiltrosTransport:
    desde = _fecha(p.get("desde"), "desde")
    hasta = _fecha(p.get("hasta"), "hasta")
    if desde > hasta:
        raise ConfigError("'desde' no puede ser posterior a 'hasta'")
    if (hasta - desde).days > MAX_DIAS:
        raise ConfigError(f"el periodo no puede pasar de {MAX_DIAS} días")
    crudos = p.get("filtros") or {}
    if not isinstance(crudos, dict):
        raise ConfigError("'filtros' tiene que ser un objeto {clave: [valores]}")
    valores = []
    for clave in sorted(crudos):
        if clave not in md["filtros"]:
            raise ConfigError(f"no se puede filtrar por '{clave}'")
        lista = crudos[clave]
        if not isinstance(lista, list) or len(lista) > MAX_VALORES_FILTRO:
            raise ConfigError(f"'filtros.{clave}' tiene que ser una lista de hasta {MAX_VALORES_FILTRO} textos")
        if lista:
            valores.append((clave, tuple(_texto(v, f"filtros.{clave}") for v in lista)))
    return FiltrosTransport(desde.isoformat(), hasta.isoformat(), tuple(valores))


def _filtros_dax(f: FiltrosTransport, md: dict) -> list[str]:
    salida = [f"DATESBETWEEN( {ref_columna(T_CALENDARIO, 'Date')}, {fecha_dax(f.desde)}, {fecha_dax(f.hasta)} )"]
    for clave, valores in f.valores:
        campo = md["filtros"][clave]
        literales = ", ".join("BLANK()" if v == "" else texto_dax(v) for v in valores)
        salida.append(f"TREATAS( {{ {literales} }}, {ref_columna(campo['tabla'], campo['columna'])} )")
    return salida


def _medida(nombre: str, md: dict) -> str:
    return ref_medida("", nombre) if nombre in md.get("_medidas", []) else "BLANK()"


def _en_contexto(tabla: str, filtros: list[str]) -> str:
    return "CALCULATETABLE(\n    " + tabla + ",\n    " + ",\n    ".join(filtros) + "\n  )"


# ------------------------------------------------------------------ informes


def dax_resumen(p: Any, md: dict) -> str:
    """Una fila: las tarjetas de la página y lo que las explica."""
    f = _validar_filtros(_objeto(p), md)
    pares = ",\n    ".join(f"{texto_dax(a)}, {_medida(m, md)}" for a, m in RESUMEN.items())
    return "EVALUATE\n" + _en_contexto(f"ROW(\n    {pares}\n  )", _filtros_dax(f, md))


def dax_agrupado(p: Any, md: dict) -> str:
    """Una fila por valor de una o dos dimensiones, con las columnas fijas.

    `por`: lista de 1-2 claves de `DIMENSIONES` (p. ej. ["mes", "estado"]).
    """
    p = _objeto(p)
    f = _validar_filtros(p, md)
    por = p.get("por")
    if not isinstance(por, list) or not 1 <= len(por) <= 2 or len(set(por)) != len(por):
        raise ConfigError("'por' tiene que ser una lista de una o dos dimensiones distintas")
    columnas: list[str] = []
    for clave in por:
        if clave not in md["dimensiones"]:
            raise ConfigError(f"no se puede agrupar por '{clave}'")
        columnas += [ref_columna(t, c) for t, c in DIMENSIONES[clave][0]]
    limite = _entero(p.get("limite"), "limite", 1, MAX_FILAS_AGRUPADO, MAX_FILAS_AGRUPADO)
    pares = ",\n      ".join(f"{texto_dax(a)}, {_medida(m, md)}" for a, m in COLUMNAS.items())
    tabla = f"SUMMARIZECOLUMNS(\n      {',\n      '.join(columnas)},\n      {pares}\n    )"
    return f"EVALUATE\nTOPN(\n  {limite},\n  {_en_contexto(tabla, _filtros_dax(f, md))},\n  [envios], DESC\n)"


def dax_envios(p: Any, md: dict) -> str:
    """El detalle: un envío por fila, con todos sus hitos (la ficha del envío
    sale de aquí, como la página-tooltip «HTML Detalle Envio»)."""
    p = _objeto(p)
    f = _validar_filtros(p, md)
    orden = p.get("orden") or "recientes"
    if orden not in ORDENES_DETALLE:
        raise ConfigError(f"'orden' tiene que ser uno de {list(ORDENES_DETALLE)}")
    limite = _entero(p.get("limite"), "limite", 1, MAX_FILAS_DETALLE, 500)
    buscar = _texto(p.get("buscar") or "", "buscar", MAX_TEXTO).strip()
    disponibles = md.get("_detalle", list(DETALLE))
    pares = [f"{texto_dax(a)}, {ref_columna(T_ENVIOS, DETALLE[a])}" for a in DETALLE if a in disponibles]
    pares.append(f"{texto_dax('origen')}, RELATED( {ref_columna(T_ORIGEN, 'TipoOrigen')} )")
    if md.get("_pedidos"):
        pares.append(f"{texto_dax('pedidos')}, RELATED( {ref_columna(T_ORIGEN, 'Pedidos')} )")
    filas = f"SELECTCOLUMNS(\n      '{T_ENVIOS}',\n      " + ",\n      ".join(pares) + "\n    )"
    filtros = _filtros_dax(f, md)
    if buscar:
        texto = texto_dax(buscar)
        condiciones = [f"CONTAINSSTRING( {ref_columna(T_ENVIOS, c)}, {texto} )" for c in BUSCAR_EN]
        if md.get("_pedidos"):
            # Por nº de pedido, cuando el origen del picking es un pedido de cliente.
            condiciones.append(f"CONTAINSSTRING( RELATED( {ref_columna(T_ORIGEN, 'Pedidos')} ), {texto} )")
        condicion = " || ".join(condiciones)
        filtros.append(f"FILTER( '{T_ENVIOS}', {condicion} )")
    alias, sentido = ORDENES_DETALLE[orden]
    top = f"TOPN(\n  {limite},\n  {_en_contexto(filas, filtros)},\n  [{alias}], {sentido}, [lanzamiento], DESC\n)"
    if md.get("_urlTracking") and "albaran" in disponibles:
        # Sólo para las filas que salen. El modelo no relaciona el envío con el
        # albarán de SAP: se cruza por nº de albarán quitando cualquier otro
        # filtro (el del envío llegaría por el picking y no toca).
        url = (
            f"VAR _albaran = [albaran] RETURN CALCULATE( MAX( {ref_columna(T_ALBARANES, COL_URL_TRACKING)} ), "
            f"REMOVEFILTERS(), {ref_columna(T_ALBARANES, 'DocNum')} = _albaran )"
        )
        top = f"ADDCOLUMNS(\n  {top},\n  {texto_dax('urlTracking')}, {url}\n)"
    return f"EVALUATE\n{top}\nORDER BY [{alias}] {sentido}, [lanzamiento] DESC"

# ---------------------------------------------------------------- el ciclo
#
# Del pedido a la entrega, por envío. Los hitos salen de dos tablas: el
# almacén (LOL_PBITIMEWHS, por picking) y el transportista (una fila por
# envío). Lo que se ha visto en los datos y decide las fórmulas:
#
#   · el pedido es `FechaContabilizacion_Origen` (fecha del documento de
#     origen, sin hora). Es la única fecha de pedido que tienen B2C y B2B;
#     en B2B son prepedidos y la espera se mide en semanas;
#   · 20 = picking lanzado, 40 = preparado. El 60 es un cierre administrativo
#     que se sella DESPUÉS de la recogida (ver «Tramo 60 a recogida»), por eso
#     no es un hito del ciclo;
#   · la salida con hora real: UPS informa la recogida; TIPSA y SEUR la
#     puesta en tránsito (`f_inicio` vale lo mismo pero truncado al día);
#   · la entrega es `fecha_entrega_real` (incluye «En agencia destino»).
#
# El ciclo completo exige los cinco hitos en orden. Las medias de los tramos
# sobre esa población suman la media del total; las medianas no suman.

COLUMNAS_ALMACEN = ("FechaContabilizacion_Origen", "FechaLog20", "FechaLog40")

#: Los hitos, en el contexto de fila de LOL_TRANSPORT_TRACKING.
HITOS: dict[str, str] = {
    "pedido": f"RELATED( {ref_columna(T_ALMACEN, 'FechaContabilizacion_Origen')} )",
    "lanzado": f"RELATED( {ref_columna(T_ALMACEN, 'FechaLog20')} )",
    "preparado": f"RELATED( {ref_columna(T_ALMACEN, 'FechaLog40')} )",
    "salida": (
        f"IF( {ref_columna(T_ENVIOS, 'transportista_norm')} = \"UPS\", "
        f"COALESCE( {ref_columna(T_ENVIOS, 'fecha_recogido')}, {ref_columna(T_ENVIOS, 'fecha_en_transito')} ), "
        f"COALESCE( {ref_columna(T_ENVIOS, 'fecha_en_transito')}, {ref_columna(T_ENVIOS, 'fecha_recogido')} ) )"
    ),
    "entrega": ref_columna(T_ENVIOS, "fecha_entrega_real"),
}
ORDEN_HITOS = tuple(HITOS)
MAX_DIAS_TRAMO = 60

#: clave, hito de inicio, hito de fin, etiqueta. Los cuatro primeros son
#: consecutivos; los tres últimos, sumas que interesan por sí mismas.
TRAMOS: tuple[tuple[str, str, str, str], ...] = (
    ("cartera", "pedido", "lanzado", "Pedido → lanzado al almacén"),
    ("preparacion", "lanzado", "preparado", "Preparación (20 → 40)"),
    ("espera", "preparado", "salida", "Espera a la recogida"),
    ("transporte", "salida", "entrega", "Transporte"),
    ("almacen", "lanzado", "salida", "Almacén (20 → salida)"),
    ("servicio", "lanzado", "entrega", "Lanzado → entregado"),
    ("total", "pedido", "entrega", "Pedido → entregado"),
)
_TRAMO = {k: (d, h) for k, d, h, _ in TRAMOS}

#: Cubos de «lanzado → entregado», en días naturales: (alias, desde, hasta).
CUBOS: tuple[tuple[str, float, float | None], ...] = (
    ("d0", 0, 1), ("d1", 1, 2), ("d2", 2, 3), ("d3", 3, 5), ("d5", 5, 10), ("d10", 10, None),
)

#: Por qué se agrupa el ciclo.
POR_CICLO = ("segmento", "transportista", "origen", "pais", "mes")


def _col(h: str) -> str:
    return f"[@{h}]"


def _base_hitos(hitos: tuple[str, ...]) -> str:
    """Los envíos del contexto con los hitos pedidos presentes y en orden."""
    cols = ", ".join(f'"@{h}", {HITOS[h]}' for h in hitos)
    presentes = [f"NOT ISBLANK( {_col(h)} )" for h in hitos]
    orden = [f"{_col(a)} <= {_col(b)}" for a, b in zip(hitos, hitos[1:])]
    # El pedido no tiene hora: si el lanzado es del mismo día, vale.
    orden = [o.replace("[@pedido] <= [@lanzado]", "[@pedido] <= TRUNC( [@lanzado] )") for o in orden]
    # Un tramo de almacén o transporte de más de MAX_DIAS_TRAMO es un dato
    # mal enlazado (p. ej. SEUR, con fechas de tránsito de otro envío), no un
    # envío lento: fuera, como hace el modelo con dias_entrega_natural. La
    # cartera no lleva tope: un prepedido B2B espera meses de verdad.
    topes = [
        f"DATEDIFF( {_col(a)}, {_col(b)}, DAY ) <= {MAX_DIAS_TRAMO}"
        for a, b in zip(hitos, hitos[1:]) if a != "pedido"
    ]
    return f"FILTER( SELECTCOLUMNS( '{T_ENVIOS}', {cols} ), {' && '.join(presentes + orden + topes)} )"


def _horas(desde: str, hasta: str) -> str:
    return f"DATEDIFF( {_col(desde)}, {_col(hasta)}, MINUTE ) / 60"


def _medidas_ciclo(cubos: bool) -> list[tuple[str, str]]:
    """(alias, expresión) de las medidas del ciclo. Todo en horas."""
    completo = _base_hitos(ORDEN_HITOS)
    salida: list[tuple[str, str]] = [
        ("envios", f"COUNTROWS( '{T_ENVIOS}' ) + 0"),
        ("conAlmacen", f"COUNTROWS( FILTER( '{T_ENVIOS}', NOT ISBLANK( {HITOS['lanzado']} ) ) ) + 0"),
        ("entregados", f"COUNTROWS( FILTER( '{T_ENVIOS}', NOT ISBLANK( {HITOS['entrega']} ) ) ) + 0"),
        ("completos", f"COUNTROWS( {completo} ) + 0"),
    ]
    for clave, desde, hasta, _ in TRAMOS:
        h = _horas(desde, hasta)
        salida += [
            (f"{clave}Media", f"AVERAGEX( {completo}, {h} )"),
            (f"{clave}Mediana", f"MEDIANX( {completo}, {h} )"),
            (f"{clave}P90", f"PERCENTILEX.INC( {completo}, {h}, 0.9 )"),
        ]
    if cubos:
        h = _horas("lanzado", "entrega")
        for alias, a, b in CUBOS:
            cond = f"{h} >= {a * 24}" + (f" && {h} < {b * 24}" if b is not None else "")
            salida.append((alias, f"COUNTROWS( FILTER( {completo}, {cond} ) ) + 0"))
    return salida


def _define(medidas: list[tuple[str, str]]) -> tuple[str, list[str]]:
    """DEFINE con una medida por alias; devuelve el bloque y los pares de salida."""
    defs = "\n".join(f"  MEASURE '{T_ENVIOS}'[_{a}] = {e}" for a, e in medidas)
    return "DEFINE\n" + defs + "\n", [f"{texto_dax(a)}, [_{a}]" for a, _ in medidas]


def _exigir_ciclo(md: dict) -> None:
    if not md.get("ciclo"):
        raise ConfigError(f"el modelo no tiene las fechas del almacén ({T_ALMACEN})")


def dax_ciclo(p: Any, md: dict) -> str:
    """Los tiempos del pedido a la entrega. Sin `por`, una fila con el total y
    el reparto en cubos; con `por`, una fila por valor de esa dimensión."""
    p = _objeto(p)
    _exigir_ciclo(md)
    f = _validar_filtros(p, md)
    por = p.get("por")
    if por is not None and (por not in POR_CICLO or por not in md["dimensiones"]):
        raise ConfigError(f"'por' tiene que ser uno de {list(POR_CICLO)}")
    define, pares = _define(_medidas_ciclo(cubos=por is None))
    filtros = _filtros_dax(f, md)
    if por is None:
        return define + "EVALUATE\n" + _en_contexto("ROW(\n    " + ",\n    ".join(pares) + "\n  )", filtros)
    cols = [ref_columna(t, c) for t, c in DIMENSIONES[por][0]]
    cuerpo = ",\n  ".join([*cols, *filtros, *pares])
    return (
        define
        + f"EVALUATE\nFILTER(\n  SUMMARIZECOLUMNS(\n  {cuerpo}\n  ),\n  [envios] > 0\n)\n"
        + f"ORDER BY [envios] DESC"
    )


# -------------------------------------------------------- transportistas

#: Lo que se le pide a un transportista, aparte de las medidas del modelo:
#: cuánto tarda en recoger y en llevar (horas, sobre los envíos que tienen
#: las dos fechas en orden).
TRAMOS_TRANSPORTISTA = ("espera", "transporte")


def _medidas_transportista(md: dict) -> list[tuple[str, str]]:
    salida = [(a, _medida(m, md)) for a, m in RESUMEN.items()]
    salida.append(("slaMedio", f"AVERAGE( {ref_columna(T_ENVIOS, 'sla_objetivo')} )"))
    # (La fecha de entrega prevista no sirve para medir: en UPS es la real.)
    for clave in TRAMOS_TRANSPORTISTA:
        if clave == "espera" and not md.get("ciclo"):
            continue
        desde, hasta = _TRAMO[clave]
        base = _base_hitos((desde, hasta))
        h = _horas(desde, hasta)
        salida += [
            (f"{clave}Mediana", f"MEDIANX( {base}, {h} )"),
            (f"{clave}P90", f"PERCENTILEX.INC( {base}, {h}, 0.9 )"),
            (f"{clave}N", f"COUNTROWS( {base} ) + 0"),
        ]
    return salida


def dax_transportistas(p: Any, md: dict) -> str:
    """Una fila por transportista (y, si se pide, por una segunda dimensión),
    con todo lo que sirve para evaluarlo."""
    p = _objeto(p)
    f = _validar_filtros(p, md)
    por = p.get("por")
    if por is not None and (por == "transportista" or por not in md["dimensiones"]):
        raise ConfigError("'por' tiene que ser otra dimensión distinta de 'transportista'")
    define, pares = _define(_medidas_transportista(md))
    cols = [ref_columna(T_ENVIOS, "transportista_norm")]
    if por is not None:
        cols += [ref_columna(t, c) for t, c in DIMENSIONES[por][0]]
    cuerpo = ",\n  ".join([*cols, *_filtros_dax(f, md), *pares])
    return (
        define
        + f"EVALUATE\nTOPN(\n  {MAX_FILAS_AGRUPADO},\n  FILTER(\n  SUMMARIZECOLUMNS(\n  {cuerpo}\n  ),\n  [envios] > 0\n  ),\n  [envios], DESC\n)\n"
        + "ORDER BY [envios] DESC"
    )


def _objeto(p: Any) -> dict:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    return p


# ---------------------------------------------------------------- despacho

INFORMES = ("resumen", "agrupado", "envios", "ciclo", "transportistas")


def dax_informe(nombre: str, parametros: Any, md: dict, usuario: str = "") -> str:
    del usuario  # sin RLS ni filtro por persona: todos ven todo
    if nombre == "resumen":
        return dax_resumen(parametros, md)
    if nombre == "agrupado":
        return dax_agrupado(parametros, md)
    if nombre == "envios":
        return dax_envios(parametros, md)
    if nombre == "ciclo":
        return dax_ciclo(parametros, md)
    if nombre == "transportistas":
        return dax_transportistas(parametros, md)
    raise LookupError(nombre)
