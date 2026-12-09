"""Los informes de B2BSalesOrder (pedidos de venta B2B) como consultas con nombre.

Mismo principio que `informes.py` (SgiRetail): el navegador manda parámetros,
este módulo los valida contra la lista blanca que sale del modelo y escribe el
DAX con plantillas fijas. Aquí no hay medidas de contrato: las cifras se
calculan sobre el hecho igual que la medida `'HTML Catálogo B2B'` del informe
PBIR (`MedidasCatalogo.tmdl`), para que el ranking cuadre con el de Power BI:

  · venta    = SUM( LOL_PBIB2BSALESORDER[ImporteBruto] )
  · unidades = SUMX( ..., VALUE( [Qty] ) )   (Qty es texto en el origen)
  · fuera:     Canceled = "Y" e IsIncidence = "Y"
  · fecha:     DocDate <= fecha de corte (y >= desde, si se pide)
  · temporada: LOL_PBIB2BSALESORDER[Season] = código

ACCESOS
-------
Por ahora todos ven todo (sin RLS: el modelo no tiene roles). El punto de
enganche para filtrar por persona es `filtros_de_usuario`: lo que devuelva se
añade a todos los informes. Con `FILTRA_POR_USUARIO = True`, `function_app`
le pasa la identidad de quien llama y la cache de informes se parte por
persona. Las opciones de filtro de `metadatos` NO se recortan por persona.

Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from informes import (
    MAX_FILTROS,
    MAX_LIMITE,
    MAX_POR_GRUPO,
    MAX_VALORES_FILTRO,
    Consultar,
    _campo,
    _campo_valido,
    _entero,
    _fecha,
    _referencia_parametro,
    _si_existe,
    _texto,
    _v,
    clave_cache,
    con_y_sin_venta,
    fecha_dax,
    ordenar_temporadas,
    publico,
    ref_columna,
    ref_medida,
    texto_dax,
    validar_buscar,
)
from shared.config import ConfigError

__all__ = [
    "INFORMES", "FILTRA_POR_USUARIO", "construir_metadatos", "dax_informe", "publico", "clave_cache",
    "filtros_de_usuario",
]

# ----------------------------------------------------------------- contrato

T_PEDIDOS = "LOL_PBIB2BSALESORDER"
T_ARTICULOS = "LOL_PBIMODELITEM"
T_CLIENTES = "LOL_PBICLIENTES"
T_AGENTES = "LOL_PBIAGENTES"
T_TEMPORADAS = "LOL_PBISEASON"

#: Código de temporada que no es temporada: no se ofrece en el selector.
TEMPORADAS_EXCLUIDAS = {"000", "-1", ""}

#: Filtros del panel lateral del informe PBIR (página RankingTemporadas y las de
#: análisis), con su tabla real. `opciones` = cuántos valores se ofrecen en la
#: lista; None = demasiados para una lista, se filtran escribiendo («contiene»).
FILTROS: dict[str, tuple[str, str, str, int | None]] = {
    "agente": (T_AGENTES, "Agente_Cajero", "Agente", 500),
    "cliente": (T_CLIENTES, "RazonSocial", "Cliente", None),
    "grupoCliente": (T_CLIENTES, "GroupName", "Grupo de cliente", 100),
    "pais": (T_CLIENTES, "Pais", "País", 200),
    "categoria": (T_ARTICULOS, "Categoria", "Categoría", 50),
    "marca": (T_ARTICULOS, "GrupodeArt", "Marca", 50),
    "familiaAgregada": (T_ARTICULOS, "Descripcion_familia_agregada", "Familia agregada", 200),
    "familia": (T_ARTICULOS, "Nombre_familia", "Familia", 200),
    "subfamilia": (T_ARTICULOS, "Subfamilia", "Subfamilia", 300),
    "totalLook": (T_ARTICULOS, "Total Look", "Total Look", 10),
    "modeloColor": (T_ARTICULOS, "Modelo-Color", "Modelo / color", None),
}

#: MUESTRARIO: lo que no es venta a cliente. Medido el 08/12/2026 sobre los
#: pedidos desde 2025:
#:   · el grupo de cliente «Agents» (44 clientes, 3,6 M€) son las cuentas de
#:     muestrario de cada agente («Paula Tello (Muestrario)»…) y «Ferias Sms»:
#:     las entregas a agentes;
#:   · los almacenes de muestras 4-C002L y 4-C402L: casi todo es del grupo
#:     Agents; lo que no (≈ 6.000 €) son muestras servidas a clientes B2B.
#: Sustituye a `EsMuestra` (nombre con MUESTR/SMS): se dejaba «Ferias Sms» y
#: marcaba a «Sms SRL», que es un cliente real.
GRUPO_MUESTRARIO = "Agents"
ALMACENES_MUESTRAS = ("4-C002L", "4-C402L")
#: Columna de almacén de cada hecho; se usan las que existan en el modelo.
ALMACEN_POR_TABLA = (
    (T_PEDIDOS, "WhsCode"),
    ("LOL_PBIINVOICESSALES", "WhsCode"),
    ("LOL_PBICREDITNOTESSALES", "WhsCode"),
    ("LOL_PBIRETURNSALES", "WhsCode"),
    ("LOL_PBIRETURNREQUESTS", "WhsCode"),
    ("LOL_PBISALESDELIVERY", "CodigoAlmacen"),
)
#: "sin": fuera el muestrario (grupo Agents y almacenes de muestras, en todos
#: los hechos). "solo": solo el grupo Agents (los ≈ 6.000 € de muestras a
#: clientes B2B no entran en ninguno de los dos: son de un cliente real).
MUESTRARIO = ("sin", "solo")

#: Orden del ranking: el selector `OrdenSelector` del informe PBIR.
ORDENES = ("ventas", "unidades", "pvp")

Filtro = tuple[tuple[str, str], tuple[str | int, ...]]


def _valor_filtro(crudo: Any, nombre: str) -> str | int:
    """Texto, o entero para las columnas numéricas (Año, Pedido…): TREATAS no
    convierte "2025" en 2025 y el filtro se quedaría sin filas."""
    if isinstance(crudo, int) and not isinstance(crudo, bool) and abs(crudo) < 10**15:
        return crudo
    return _texto(crudo, nombre)


def _literal(valor: str | int) -> str:
    return str(valor) if isinstance(valor, int) else texto_dax(valor)


def _literal_fecha(valor: str | int, nombre: str) -> str:
    """Valor de una columna de fecha al desplegar: llega «2026-12-15T00:00:00»."""
    try:
        return fecha_dax(date.fromisoformat(str(valor)[:10]).isoformat())
    except ValueError:
        raise ConfigError(f"'{nombre}' tiene que ser una fecha AAAA-MM-DD") from None


Contiene = tuple[tuple[str, str], str]


#: Encender cuando `filtros_de_usuario` filtre algo (ver ACCESOS arriba).
FILTRA_POR_USUARIO = False


def filtros_de_usuario(usuario: str) -> list[str]:
    """Filtros DAX que limitan lo que ve `usuario`. HOY NINGUNO: todos ven todo.

    Aquí entrará la regla de la intranet (p. ej. un agente sólo ve sus clientes:
    `TREATAS( { "..." }, 'LOL_PBIAGENTES'[Agente_Cajero] )`). Lo que se devuelva
    se añade a cada informe; el navegador no puede quitarlo.
    """
    del usuario
    return []


# ---------------------------------------------------------------- metadatos


def _con_ventas(consultar: Consultar, tabla: str, columna: str, limite: int) -> list[str]:
    """Valores con algún pedido (no todo el maestro: hay 1.069 agentes y 325.000
    clientes, la mayoría sin venta B2B)."""
    ref = ref_columna(tabla, columna)
    filas = consultar(
        f"EVALUATE TOPN( {limite}, FILTER( CALCULATETABLE( SUMMARIZE( '{T_PEDIDOS}', {ref} ), "
        f"{ref_columna(T_PEDIDOS, 'Canceled')} <> \"Y\" ), NOT ISBLANK( {ref} ) && {ref} <> \"\" ), {ref}, ASC )"
    )
    vistos: dict[str, None] = {}
    for f in filas:
        v = _v(f, columna)
        if v is not None and str(v).strip():
            vistos[str(v)] = None
    return sorted(vistos, key=str.casefold)


def _fecha_texto(v: Any) -> str:
    return str(v or "")[:10]


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    """Todo lo que un panel B2B necesita antes de su primera consulta."""
    for tabla in (T_PEDIDOS, T_ARTICULOS, T_CLIENTES, T_AGENTES, T_TEMPORADAS):
        if tabla not in inv:
            raise ConfigError(f"el modelo B2B no tiene la tabla '{tabla}'")
    for nivel in (1, 2, 3):
        if f"DimensionB2B{nivel}" not in inv:
            raise ConfigError(f"el modelo B2B no tiene la tabla 'DimensionB2B{nivel}'")

    filtros = {
        clave: _si_existe(inv, tabla, columna, etiqueta)
        for clave, (tabla, columna, etiqueta, _) in FILTROS.items()
    }
    fecha = ref_columna(T_PEDIDOS, "DocDate")
    vivo = f"{ref_columna(T_PEDIDOS, 'Canceled')} <> \"Y\""

    with ThreadPoolExecutor(max_workers=6) as hilos:
        f_rango = hilos.submit(
            consultar,
            f"EVALUATE CALCULATETABLE( ROW( \"maxima\", MAX( {fecha} ), \"minima\", MIN( {fecha} ) ), {vivo} )",
        )
        f_dim = [hilos.submit(consultar, f"EVALUATE TOPN( 200, 'DimensionB2B{n}' )") for n in (1, 2, 3)]
        f_maestro = hilos.submit(consultar, f"EVALUATE '{T_TEMPORADAS}'")
        f_con_venta = hilos.submit(
            consultar,
            f"EVALUATE CALCULATETABLE( VALUES( {ref_columna(T_PEDIDOS, 'Season')} ), {vivo} )",
        )
        f_medidas = hilos.submit(consultar, 'EVALUATE SELECTCOLUMNS( INFO.VIEW.MEASURES(), "Nombre", [Name] )')
        f_opciones = {
            clave: hilos.submit(_con_ventas, consultar, c["tabla"], c["columna"], FILTROS[clave][3])
            for clave, c in filtros.items()
            if c and FILTROS[clave][3]
        }
        rango = f_rango.result()
        dim_filas = [f.result() for f in f_dim]
        maestro = f_maestro.result()
        con_venta = {str(_v(f, "Season") or "") for f in f_con_venta.result()}
        opciones = {clave: f.result() for clave, f in f_opciones.items()}
        medidas = {str(_v(f, "Nombre")) for f in f_medidas.result()}

    fecha_maxima = _fecha_texto(_v(rango[0], "maxima")) if rango else ""
    fecha_minima = _fecha_texto(_v(rango[0], "minima")) if rango else ""

    # Temporadas con pedidos, con su nombre y con qué temporada se comparan.
    por_codigo: dict[str, dict] = {}
    for f in maestro:
        codigo = str(_v(f, "Code") or "")
        if codigo in TEMPORADAS_EXCLUIDAS or codigo not in con_venta:
            continue
        por_codigo[codigo] = {
            "codigo": codigo,
            "nombre": str(_v(f, "Name") or codigo),
            "comparar": _v(f, "CompareSeason") or None,
            "anterior": _v(f, "TemporadaAnterior") or None,
            "inicioB2B": _fecha_texto(_v(f, "FechaInicioB2B")) or None,
            "presupuesto": _numero(_v(f, "PptoB2B")),
        }
    temporadas = [por_codigo[c] for c in ordenar_temporadas(list(por_codigo))]

    # Parámetros de campo del modelo: las mismas opciones que el informe PBIR.
    dimensiones: list[list[dict]] = []
    for nivel, filas_nivel in zip((1, 2, 3), dim_filas):
        nombre = f"DimensionB2B{nivel}"
        opciones_nivel = []
        for f in filas_nivel:
            etiqueta = _v(f, nombre)
            partes = _referencia_parametro(str(_v(f, f"{nombre} Campos") or ""))
            orden = _v(f, f"{nombre} Orden")
            if not etiqueta or not partes or not _si_existe(inv, partes[0], partes[1], ""):
                continue
            peso = orden if isinstance(orden, (int, float)) else 1e9
            opciones_nivel.append((peso, _campo(partes[0], partes[1], str(etiqueta))))
        if not opciones_nivel:
            raise ConfigError(f"el modelo B2B no devolvió opciones válidas para {nombre}")
        dimensiones.append([c for _, c in sorted(opciones_nivel, key=lambda x: x[0])])

    # Temporada «actual»: la que más pedidos suma en las últimas cuatro semanas.
    temporada_actual = temporadas[0]["codigo"] if temporadas else ""
    if fecha_maxima and por_codigo:
        hasta = date.fromisoformat(fecha_maxima)
        desde = hasta - timedelta(days=27)
        season = ref_columna(T_PEDIDOS, "Season")
        filas = consultar(
            f"EVALUATE TOPN( 1, FILTER( CALCULATETABLE( ADDCOLUMNS( VALUES( {season} ), \"v\", "
            f"CALCULATE( SUM( {ref_columna(T_PEDIDOS, 'ImporteBruto')} ) ) ), {vivo}, "
            f"{fecha} >= {fecha_dax(desde.isoformat())}, {fecha} <= {fecha_dax(fecha_maxima)}, "
            f"NOT {season} IN {{ {', '.join(texto_dax(t) for t in sorted(TEMPORADAS_EXCLUIDAS))} }} ), "
            f"NOT ISBLANK( [v] ) ), [v], DESC )"
        )
        if filas and str(_v(filas[0], "Season") or "") in por_codigo:
            temporada_actual = str(_v(filas[0], "Season"))

    return {
        "modelo": "B2BSalesOrder",
        "fechaMaxima": fecha_maxima,
        "fechaMinima": fecha_minima,
        "temporadas": temporadas,
        "temporadaActual": temporada_actual,
        "dimensionesB2B": dimensiones,
        "filtrosModelo": filtros,
        "opcionesFiltros": opciones,
        "ordenes": list(ORDENES),
        "vistas": vistas_publicas(medidas, inv),
        "muestrario": {"grupoCliente": GRUPO_MUESTRARIO, "almacenes": list(ALMACENES_MUESTRAS)},
        "avisos": [f"falta la medida '{m}' en el modelo: su columna sale vacía" for m in sorted(medidas_vistas() - medidas)],
        # No viaja al navegador (lo quita `publico`): lo usan las plantillas.
        "_medidas": sorted(medidas & medidas_vistas()),
        "_almacenes": [[t, c] for t, c in ALMACEN_POR_TABLA if _si_existe(inv, t, c, "")],
        "_grupoCliente": bool(_si_existe(inv, T_CLIENTES, "GroupName", "")),
        "_totalLook": bool(_si_existe(inv, "MostrarTotalLook", "Mostrar", "")),
    }


def _numero(v: Any) -> float | None:
    try:
        return float(str(v).replace(",", ".")) if v not in (None, "") else None
    except ValueError:
        return None


# --------------------------------------------------------------- validación


def campos_permitidos(metadatos: dict) -> set[tuple[str, str]]:
    candidatos: list[dict | None] = list(metadatos["filtrosModelo"].values())
    for nivel in metadatos["dimensionesB2B"]:
        candidatos += nivel
    for vista in metadatos.get("vistas", {}).values():
        candidatos += vista.get("dimensiones", [])
    return {(c["tabla"], c["columna"]) for c in candidatos if c}


def columnas_fecha(metadatos: dict) -> set[tuple[str, str]]:
    """Niveles de fecha (fecha fin de servicio, disponibilidad…): al desplegar
    su valor llega como texto ISO y hay que pasarlo a DATE."""
    return {
        (c["tabla"], c["columna"])
        for vista in metadatos.get("vistas", {}).values()
        for c in vista.get("dimensiones", [])
        if c.get("fecha")
    }


@dataclass(frozen=True)
class FiltrosB2B:
    hasta: str
    desde: str | None
    temporada: str | None
    agrupar: tuple[tuple[str, str], ...]
    en: tuple[Filtro, ...]
    contiene: tuple[Contiene, ...]
    orden: str = "ventas"
    limite: int = 300
    por_grupo: int | None = None
    #: "", "sin" o "solo" (ver MUESTRARIO); con las columnas que lo aplican.
    muestrario: str = ""
    almacenes: tuple[tuple[str, str], ...] = ()
    grupo_cliente: bool = True
    fechas: frozenset[tuple[str, str]] = frozenset()


def validar(p: Any, metadatos: dict) -> FiltrosB2B:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    permitidos = campos_permitidos(metadatos)

    hasta = _fecha(p.get("hasta"), "hasta")
    desde = _fecha(p["desde"], "desde") if p.get("desde") is not None else None
    if desde and desde > hasta:
        raise ConfigError("'desde' es posterior a 'hasta'")

    temporada = p.get("temporada")
    if temporada is not None and temporada not in {t["codigo"] for t in metadatos["temporadas"]}:
        raise ConfigError(f"'temporada' no existe en el modelo: {temporada!r}")

    agrupar_crudo = p.get("agrupar", [])
    if not isinstance(agrupar_crudo, list) or len(agrupar_crudo) > 3:
        raise ConfigError("'agrupar' es una lista de hasta 3 campos")
    agrupar: list[tuple[str, str]] = []
    for i, c in enumerate(agrupar_crudo):
        clave = _campo_valido(c, permitidos, f"agrupar[{i}]")
        if clave not in agrupar and clave != (T_ARTICULOS, "Modelo-Color"):
            agrupar.append(clave)

    en_crudo = p.get("filtros", [])
    if not isinstance(en_crudo, list) or len(en_crudo) > MAX_FILTROS:
        raise ConfigError(f"'filtros' es una lista de hasta {MAX_FILTROS}")
    en: list[Filtro] = []
    for i, f in enumerate(en_crudo):
        if not isinstance(f, dict):
            raise ConfigError(f"'filtros[{i}]' tiene que ser {{campo, valores}}")
        clave = _campo_valido(f.get("campo"), permitidos, f"filtros[{i}].campo")
        valores = f.get("valores")
        if not isinstance(valores, list) or not valores or len(valores) > MAX_VALORES_FILTRO:
            raise ConfigError(f"'filtros[{i}].valores' es una lista de 1 a {MAX_VALORES_FILTRO} textos o enteros")
        en.append((clave, tuple(_valor_filtro(v, f"filtros[{i}].valores") for v in valores)))

    contiene_crudo = p.get("contiene", [])
    if not isinstance(contiene_crudo, list) or len(contiene_crudo) > 5:
        raise ConfigError("'contiene' es una lista de hasta 5")
    contiene: list[Contiene] = []
    for i, f in enumerate(contiene_crudo):
        if not isinstance(f, dict):
            raise ConfigError(f"'contiene[{i}]' tiene que ser {{campo, texto}}")
        clave = _campo_valido(f.get("campo"), permitidos, f"contiene[{i}].campo")
        texto = _texto(f.get("texto"), f"contiene[{i}].texto").strip()
        if texto:
            contiene.append((clave, texto))

    orden = p.get("orden", "ventas")
    if orden not in ORDENES:
        raise ConfigError(f"'orden' tiene que ser uno de {list(ORDENES)}")

    muestrario = p.get("muestrario") or ""
    if muestrario and muestrario not in MUESTRARIO:
        raise ConfigError(f"'muestrario' tiene que ser uno de {list(MUESTRARIO)}")

    fechas = columnas_fecha(metadatos)
    for clave, valores in en:
        if clave in fechas:
            for v in valores:
                _literal_fecha(v, "filtros.valores")

    return FiltrosB2B(
        hasta=hasta.isoformat(),
        desde=desde.isoformat() if desde else None,
        temporada=temporada,
        agrupar=tuple(agrupar),
        en=tuple(en),
        contiene=tuple(contiene),
        orden=orden,
        limite=_entero(p.get("limite"), "limite", 1, MAX_LIMITE, 300) or 300,
        por_grupo=_entero(p.get("porGrupo"), "porGrupo", 1, MAX_POR_GRUPO, None),
        muestrario=muestrario,
        almacenes=tuple((str(t), str(c)) for t, c in metadatos.get("_almacenes", [[T_PEDIDOS, "WhsCode"]])),
        grupo_cliente=bool(metadatos.get("_grupoCliente", True)),
        fechas=frozenset(fechas),
    )


def _filtros_muestrario(f: FiltrosB2B) -> list[str]:
    """Muestrario fuera (columna a columna: que no sea del grupo y que no salga
    de un almacén de muestras, en cada hecho que tenga almacén) o solo él."""
    grupo = ref_columna(T_CLIENTES, "GroupName")
    if f.muestrario == "solo":
        return [f"TREATAS( {{ {texto_dax(GRUPO_MUESTRARIO)} }}, {grupo} )"] if f.grupo_cliente else []
    if f.muestrario != "sin":
        return []
    filtros = [f"FILTER( ALL( {grupo} ), {grupo} <> {texto_dax(GRUPO_MUESTRARIO)} )"] if f.grupo_cliente else []
    lista = ", ".join(texto_dax(a) for a in ALMACENES_MUESTRAS)
    for tabla, columna in f.almacenes:
        ref = ref_columna(tabla, columna)
        filtros.append(f"FILTER( ALL( {ref} ), NOT {ref} IN {{ {lista} }} )")
    return filtros


# ---------------------------------------------------------------- plantillas

VENTA = f"SUM( {ref_columna(T_PEDIDOS, 'ImporteBruto')} )"
UNIDADES = f"SUMX( '{T_PEDIDOS}', IFERROR( VALUE( {ref_columna(T_PEDIDOS, 'Qty')} ), 0 ) )"
MODELO_COLOR = ref_columna(T_ARTICULOS, "Modelo-Color")


def _filtros_dax(f: FiltrosB2B, usuario: str) -> list[str]:
    fecha = ref_columna(T_PEDIDOS, "DocDate")
    filtros = [
        f"{ref_columna(T_PEDIDOS, 'Canceled')} <> \"Y\"",
        f"{ref_columna(T_PEDIDOS, 'IsIncidence')} <> \"Y\"",
        f"{fecha} <= {fecha_dax(f.hasta)}",
    ]
    if f.desde:
        filtros.append(f"{fecha} >= {fecha_dax(f.desde)}")
    if f.temporada:
        filtros.append(f"TREATAS( {{ {texto_dax(f.temporada)} }}, {ref_columna(T_PEDIDOS, 'Season')} )")
    for (tabla, columna), valores in f.en:
        lista = ", ".join(_literal(v) for v in valores)
        filtros.append(f"TREATAS( {{ {lista} }}, {ref_columna(tabla, columna)} )")
    for (tabla, columna), texto in f.contiene:
        ref = ref_columna(tabla, columna)
        filtros.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    return filtros + _filtros_muestrario(f) + filtros_de_usuario(usuario)


def _ficha(columna: str) -> str:
    """Un dato del artículo para la fila: la ficha, no el contexto del grupo."""
    return (
        f"VAR _m = {MODELO_COLOR} RETURN CALCULATE( MAX( {ref_columna(T_ARTICULOS, columna)} ), "
        f"ALL( '{T_ARTICULOS}' ), {MODELO_COLOR} = _m )"
    )


def _pvp() -> str:
    """PVP viene como texto «229.000000». El modelo es es-ES: VALUE lo leería
    como 229 millones (el punto es separador de miles); se pasa a coma."""
    return (
        f"VAR _m = {MODELO_COLOR} "
        f"VAR _t = CALCULATE( MAX( {ref_columna(T_ARTICULOS, 'PVP_ESPANA_Y_PORTUGAL')} ), ALL( '{T_ARTICULOS}' ), {MODELO_COLOR} = _m ) "
        f"RETURN IFERROR( VALUE( SUBSTITUTE( _t, \".\", \",\" ) ), BLANK() )"
    )


def dax_productos(f: FiltrosB2B, usuario: str = "") -> str:
    """Ranking de modelo-color, con tope; con `por_grupo`, los N primeros de
    cada combinación de `agrupar` (como el «Top N» del catálogo PBIR)."""
    agrupar = [ref_columna(t, c) for t, c in f.agrupar]
    valor = {"ventas": "[VentaNeta]", "unidades": "[Cantidad]", "pvp": "[PVP]"}[f.orden]
    particion = f", PARTITIONBY( {', '.join(agrupar)} )" if agrupar else ""
    seleccion = f"FILTER( _puestos, [Puesto] <= {f.por_grupo} )" if f.por_grupo else "_puestos"
    return f"""EVALUATE
VAR _filas =
  CALCULATETABLE(
    SUMMARIZECOLUMNS(
      {",\n      ".join(agrupar + [MODELO_COLOR])},
      "VentaNeta", {VENTA},
      "Cantidad", {UNIDADES}
    ),
    {",\n    ".join(_filtros_dax(f, usuario))}
  )
VAR _conPvp = ADDCOLUMNS( _filas, "PVP", {_pvp()} )
VAR _puestos =
  ADDCOLUMNS(
    _conPvp,
    "Puesto", RANK( SKIP, _conPvp, ORDERBY( {valor}, DESC, {MODELO_COLOR}, ASC ){particion} )
  )
VAR _top = TOPN( {f.limite}, {seleccion}, {valor}, DESC, {MODELO_COLOR}, ASC )
RETURN
  ADDCOLUMNS(
    _top,
    "Articulo", {_ficha('Descripcion_modelo')},
    "Imagen", {_ficha('URL_imagen_producto')},
    "Tipo", {_ficha('Categoria')},
    "Marca", {_ficha('GrupodeArt')}
  )"""


def dax_pantalla(p: Any, md: dict, usuario: str = "") -> str:
    """Ranking de modelo-color para las pantallas de la oficina: misma forma
    que el de SgiRetail (`informes.dax_ranking_pantalla`), cifras de B2B."""
    from informes import dax_ranking_pantalla, validar_pantalla

    orden, limite = validar_pantalla(p)
    f = validar({**p, "agrupar": [], "orden": orden, "limite": None, "porGrupo": None}, md)
    return dax_ranking_pantalla(VENTA, UNIDADES, _filtros_dax(f, usuario), orden, limite)


# ------------------------------------------------------ vistas de medidas
#
# Las páginas de análisis del informe PBIR son tablas dinámicas de MEDIDAS del
# modelo, por tres niveles. Aquí no se recalcula nada: se piden las medidas
# por su nombre exacto, con el mismo contexto que ponen los segmentadores de
# Power BI, y salen las mismas cifras:
#
#   · temporada  -> 'LOL_PBISEASON'[Code] (y 'TemporadasUsadas'[Code], 1:1):
#                   de ahí lee [TemporadaSeleccionada].
#   · fecha      -> 'Calendario'[Date] <= hasta: de ahí lee
#                   [FechaLimiteSeleccionada] = MIN( MAX( Date ), TODAY() ).
#
# Cada columna: (alias, medida, etiqueta, formato). Formatos que entiende el
# front: euros, evolEuros (con signo), porcentaje, evolPorcentaje (subir es
# bueno), evolPorcentajeInverso (subir es malo), entero, texto.
# `tarjetas` son medidas sólo del total (no van por fila: alguna devuelve 0 en
# vez de BLANK y haría el producto cartesiano de los niveles).

Columna = tuple[str, str, str, str]

VISTAS: dict[str, dict[str, Any]] = {
    "temporada": {
        "titulo": "Análisis temporada",
        "temporadaObligatoria": True,
        "conFecha": True,
        "niveles": ["Agente", "Cliente", "Pedido"],
        "columnas": [
            ("ventas", "VentasTemporadaSeleccionadaTotal", "Temporada", "euros"),
            ("anterior", "VentasTemporadaAnterior", "Anterior a la misma fecha", "euros"),
            ("evol", "EvolTemporadaSeleccionada", "Evolución", "evolEuros"),
            ("evolPct", "EvolTemporadaSeleccionada_%", "Evol. %", "evolPorcentaje"),
            ("anteriorInicio", "VentasTemporadaAnterior_SoloInicio", "Anterior sin reposición", "euros"),
            ("evolPctInicio", "EvolTemporadaSeleccionada_%Completa", "Evol. % vs sin repos.", "evolPorcentaje"),
            ("anteriorTotal", "VentasTemporadaAnterior_Total", "Anterior total", "euros"),
            ("realizado", "RealizadoTemporadaAnterior_%", "% realizado de la anterior", "porcentaje"),
            ("pasadaInicio", "VentasTemporadaPasada_SoloInicio", "Temporada pasada", "euros"),
        ],
        "tarjetas": [],
    },
    "servicio": {
        "titulo": "Análisis servicio por temporada",
        "temporadaObligatoria": False,
        "conFecha": True,
        "niveles": ["Agente", "Cliente", "Pedido"],
        "columnas": [
            ("original", "Pedido Original", "Pedido original", "euros"),
            ("cancelado", "Pedidos Cancelados", "Cancelado", "euros"),
            ("final", "Pedido Final", "Pedido final", "euros"),
            ("canceladoPct", "% Cancelado", "% cancelado", "porcentaje"),
            ("servido", "Servido (cadena)", "Servido", "euros"),
            ("servidoPct", "% Servido", "% servido", "porcentaje"),
            ("pendienteServir", "Pendiente Servir", "Pendiente de servir", "euros"),
            ("facturado", "Facturado (cadena)", "Facturado", "euros"),
            ("pendienteFacturar", "Pendiente Facturar", "Pendiente de facturar", "euros"),
            ("notasDevol", "Notas + Devol. Abiertas (cadena)", "Abonos y devol. abiertas", "euros"),
            ("solicitudes", "Solicitudes Devol. Abiertas", "Solicitudes devol. abiertas", "euros"),
        ],
        "tarjetas": [],
    },
    "prevision": {
        "titulo": "Previsión del mes",
        "temporadaObligatoria": False,
        # Las medidas de cartera van con el mes de hoy (TODAY en el modelo).
        "conFecha": False,
        # La matriz de la página viva: Cliente › Fecha fin pedido venta › Pedido,
        # con el filtro de visual «Vence en el mes = 1».
        "niveles": ["Cliente", "Fecha fin servicio", "Pedido"],
        # Niveles que no están en DimensionB2B1..3: (tabla, columna, etiqueta, ¿fecha?)
        "dimensiones": [
            ("LOL_PLANMATERIAL", "Fecha Fin pedido venta", "Fecha fin servicio", True),
            ("LOL_PLANMATERIAL", "Fecha disponibilidad (línea del articulo)", "Disponibilidad del artículo", True),
            ("LOL_PLANMATERIAL", "Lanzamiento Picking", "Lanzamiento picking", False),
            ("LOL_PLANMATERIAL", "Bloqueado", "Bloqueado", False),
        ],
        # servicioHasta: el segmentador «Hasta Fecha Servicio» (Fecha Fin
        # pedido venta). totalLook: el interruptor MostrarTotalLook.
        "opciones": ["servicioHasta", "totalLook"],
        "columnas": [
            ("pendiente", "Cartera pendiente", "Cartera pendiente", "euros"),
            ("picking", "Cartera en picking", "En picking", "euros"),
            ("asignada", "Cartera asignada stock", "Asignada a stock", "euros"),
            ("transito", "Cartera en transito", "En tránsito", "euros"),
            ("facturable", "Importe facturable", "Facturable", "euros"),
            ("noFacturable", "Importe no facturable", "No facturable", "euros"),
            ("facturablePct", "% Facturable", "% facturable", "porcentaje"),
        ],
        "tarjetas": [
            ("facturadoMes", "Facturado del mes", "Facturado del mes", "euros"),
            ("servidoSinFacturar", "Servido sin facturar", "Servido sin facturar", "euros"),
            ("carteraMes", "Cartera que vence en el mes", "Cartera que vence en el mes", "euros"),
            ("cierre", "Cierre previsto del mes", "Cierre previsto del mes", "euros"),
            ("adelanto", "Adelanto entrega", "Adelanto en entrega", "euros"),
            ("mes", "Mes de cierre", "Mes de cierre", "texto"),
            ("avance", "% Avance del cierre", "Avance del cierre", "porcentaje"),
        ],
    },
    "incidencias": {
        "titulo": "Incidencias y devoluciones",
        "temporadaObligatoria": True,
        "conFecha": True,
        "niveles": ["Agente", "Cliente", "Marca"],
        "columnas": [
            ("pedidoBruto", "Pedido bruto temporada", "Pedido bruto", "euros"),
            ("incidencias", "Importe incidencias temporada", "Cancelado", "euros"),
            ("canceladoPct", "% cancelado temporada", "% cancelado", "porcentaje"),
            ("motAnulacion", "Mot. Anulación cliente", "Anulación cliente", "euros"),
            ("motCierre", "Mot. Cierre tienda", "Cierre tienda", "euros"),
            ("motCredito", "Mot. Crédito insuficiente", "Crédito insuficiente", "euros"),
            ("motMinProduccion", "Mot. No llega a mínimos de producción", "Mín. producción", "euros"),
            ("motPlazo", "Mot. Fuera de plazo de entrega", "Fuera de plazo", "euros"),
            ("motRotura", "Mot. Rotura stock", "Rotura stock", "euros"),
            ("motCalidad", "Mot. Calidad", "Calidad", "euros"),
            ("motComercial", "Mot. Motivo comercial", "Motivo comercial", "euros"),
            ("motImagen", "Mot. No conforme con política de imagen", "Política de imagen", "euros"),
            ("motMinCompra", "Mot. Mínimos de compras no alcanzados", "Mín. de compra", "euros"),
            ("motSin", "Mot. Sin motivo", "Sin motivo", "euros"),
        ],
        "tarjetas": [
            ("importe", "Importe incidencias temporada", "Importe cancelado", "euros"),
            ("evolPct", "Evol incidencias %", "Vs. temporada anterior", "evolPorcentajeInverso"),
            ("lineas", "Incidencias temporada", "Líneas", "entero"),
            ("unidades", "Unidades incidencias temporada", "Unidades", "entero"),
            ("canceladoPct", "% cancelado temporada", "% cancelado", "porcentaje"),
            ("anterior", "Importe incidencias temporada anterior", "Cancelado temporada anterior", "euros"),
            ("solicitudes", "Solicitudes de devolución", "Solicitudes de devolución", "entero"),
            ("devoluciones", "Devoluciones", "Devoluciones", "entero"),
            ("devuelto", "Importe devuelto", "Importe devuelto", "euros"),
            ("devueltoPct", "% devuelto sobre venta", "% devuelto sobre venta", "porcentaje"),
            ("abonado", "Importe abonado", "Importe abonado", "euros"),
            ("solicitudADevol", "% solicitud que acaba en devolución", "Solicitudes que acaban en devolución", "porcentaje"),
        ],
    },
}

def medidas_vistas() -> set[str]:
    return {m for v in VISTAS.values() for _, m, _, _ in (*v["columnas"], *v["tarjetas"])}


def vistas_publicas(existentes: set[str], inv: dict | None = None) -> dict[str, dict]:
    """Lo que el front necesita para pintar cada vista: columnas, formatos y
    niveles por defecto (por etiqueta de `DimensionB2B`). Sin nombres de medida."""
    def cols(lista: list[Columna]) -> list[dict]:
        return [
            {"alias": a, "etiqueta": e, "formato": fmt, "disponible": m in existentes}
            for a, m, e, fmt in lista
        ]
    return {
        clave: {
            "titulo": v["titulo"],
            "temporadaObligatoria": v["temporadaObligatoria"],
            "conFecha": v["conFecha"],
            "niveles": v["niveles"],
            "columnas": cols(v["columnas"]),
            "tarjetas": cols(v["tarjetas"]),
            "dimensiones": [
                {**_campo(t, c, e), "fecha": fecha}
                for t, c, e, fecha in v.get("dimensiones", [])
                if inv is None or _si_existe(inv, t, c, e)
            ],
            "opciones": list(v.get("opciones", [])),
        }
        for clave, v in VISTAS.items()
    }


#: Valores del interruptor `MostrarTotalLook[Mostrar]` del modelo.
TOTAL_LOOK = {"solo": "Solo Total Look", "sin": "Sin Total Look"}
OPCIONES_VISTA = ("servicioHasta", "totalLook")


@dataclass(frozen=True)
class FiltrosTabla:
    base: FiltrosB2B
    vista: str
    #: Corte de servicio: 'LOL_PLANMATERIAL'[Fecha Fin pedido venta] <= esta fecha.
    servicio_hasta: str | None = None
    total_look: str = ""
    con_total_look: bool = True


def fin_de_mes(dia: date) -> date:
    siguiente = (dia.replace(day=28) + timedelta(days=4)).replace(day=1)
    return siguiente - timedelta(days=1)


def validar_tabla(p: Any, md: dict, *, agrupar_obligatorio: bool) -> FiltrosTabla:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    vista = p.get("vista")
    if vista not in VISTAS:
        raise ConfigError(f"'vista' tiene que ser una de {sorted(VISTAS)}")
    base = validar({k: v for k, v in p.items() if k not in ("vista", "orden", "porGrupo", *OPCIONES_VISTA)}, md)
    if VISTAS[vista]["temporadaObligatoria"] and not base.temporada:
        raise ConfigError(f"la vista '{vista}' necesita una temporada")
    if agrupar_obligatorio and not base.agrupar:
        raise ConfigError("falta al menos un campo en 'agrupar'")
    opciones = VISTAS[vista].get("opciones", [])
    servicio = None
    if "servicioHasta" in opciones:
        # Sin fecha: hasta el fin del mes en curso (lo que vence este mes).
        crudo = p.get("servicioHasta")
        servicio = (_fecha(crudo, "servicioHasta") if crudo else fin_de_mes(date.today())).isoformat()
    total_look = ""
    if "totalLook" in opciones:
        total_look = p.get("totalLook") or ""
        if total_look and total_look not in TOTAL_LOOK:
            raise ConfigError(f"'totalLook' tiene que ser uno de {sorted(TOTAL_LOOK)}")
    return FiltrosTabla(
        base=base, vista=vista, servicio_hasta=servicio, total_look=total_look,
        con_total_look=bool(md.get("_totalLook", True)),
    )


def _filtros_vista(f: FiltrosTabla, usuario: str) -> list[str]:
    """El contexto de los segmentadores del informe, sin las reglas del ranking
    (anulados e incidencias los trata cada medida)."""
    b, vista = f.base, VISTAS[f.vista]
    filtros: list[str] = []
    if vista["conFecha"]:
        fecha = ref_columna("Calendario", "Date")
        filtros.append(f"FILTER( ALL( {fecha} ), {fecha} <= {fecha_dax(b.hasta)} )")
    if b.temporada:
        filtros.append(f"TREATAS( {{ {texto_dax(b.temporada)} }}, {ref_columna(T_TEMPORADAS, 'Code')} )")
        filtros.append(f"TREATAS( {{ {texto_dax(b.temporada)} }}, {ref_columna('TemporadasUsadas', 'Code')} )")
    if f.servicio_hasta:
        # Como el segmentador de fecha de Power BI: sin blancos (la cartera sin
        # fecha fin no «vence» nunca: la medida 'Vence en el mes' la deja fuera).
        ref = ref_columna("LOL_PLANMATERIAL", "Fecha Fin pedido venta")
        filtros.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && {ref} <= {fecha_dax(f.servicio_hasta)} )")
    if f.total_look and f.con_total_look:
        filtros.append(f"TREATAS( {{ {texto_dax(TOTAL_LOOK[f.total_look])} }}, {ref_columna('MostrarTotalLook', 'Mostrar')} )")
    for (tabla, columna), valores in b.en:
        # FILTER + IN y no TREATAS: con TREATAS sobre 'Calendario'[Año] (al
        # bajar de un año a sus meses) las medidas salían en blanco.
        if (tabla, columna) in b.fechas:
            lista = ", ".join(_literal_fecha(v, "filtros.valores") for v in valores)
        else:
            lista = ", ".join(_literal(v) for v in valores)
        ref = ref_columna(tabla, columna)
        filtros.append(f"FILTER( ALL( {ref} ), {ref} IN {{ {lista} }} )")
    for (tabla, columna), texto in b.contiene:
        ref = ref_columna(tabla, columna)
        filtros.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    return filtros + _filtros_muestrario(b) + filtros_de_usuario(usuario)


def _medida(nombre: str, existentes: set[str]) -> str:
    return ref_medida("", nombre) if nombre in existentes else "BLANK()"


def dax_tabla(f: FiltrosTabla, md: dict, usuario: str = "") -> str:
    """Una fila por combinación de `agrupar` con las columnas de la vista. El
    front pide un nivel cada vez (con el padre en `filtros`)."""
    existentes = set(md.get("_medidas", []))
    columnas = VISTAS[f.vista]["columnas"]
    agrupar = [ref_columna(t, c) for t, c in f.base.agrupar]
    pares = ",\n      ".join(f"{texto_dax(a)}, {_medida(m, existentes)}" for a, m, _, _ in columnas)
    tabla = f"""SUMMARIZECOLUMNS(
      {",\n      ".join(agrupar)},
      {pares}
    )"""
    return f"""EVALUATE
TOPN(
  {f.base.limite},
  {_en_contexto(tabla, _filtros_vista(f, usuario))},
  [{columnas[0][0]}], DESC
)"""


def _en_contexto(tabla: str, filtros: list[str]) -> str:
    """CALCULATETABLE exige al menos un filtro: sin ninguno, la tabla tal cual."""
    if not filtros:
        return tabla
    return "CALCULATETABLE(\n    " + tabla + ",\n    " + ",\n    ".join(filtros) + "\n  )"


def dax_totales(f: FiltrosTabla, md: dict, usuario: str = "") -> str:
    """Una fila: el total de las columnas y las tarjetas de la vista."""
    existentes = set(md.get("_medidas", []))
    vista = VISTAS[f.vista]
    vistos: dict[str, str] = {}
    for a, m, _, _ in (*vista["columnas"], *[(f"t_{a}", m, e, fmt) for a, m, e, fmt in vista["tarjetas"]]):
        vistos.setdefault(a, _medida(m, existentes))
    pares = ",\n    ".join(f"{texto_dax(a)}, {expr}" for a, expr in vistos.items())
    return "EVALUATE\n" + _en_contexto(f"ROW(\n    {pares}\n  )", _filtros_vista(f, usuario))


# ------------------------------------------------------------ vista 360


def dax_buscar(p: Any, md: dict, usuario: str = "") -> str:
    """El buscador de la cabecera B2B: un texto -> modelos (referencia,
    descripción o modelo-color), clientes (razón social o código), agentes y,
    si el texto son cifras, pedidos. Cada tipo con sus `limite` candidatos que
    más pedido suman (sin anulados); clientes y agentes, solo con pedidos (el
    maestro tiene 325.000 clientes y 1.069 agentes)."""
    texto, limite = validar_buscar(p)
    t = texto_dax(texto)
    vivo = f"FILTER( ALL( {ref_columna(T_PEDIDOS, 'Canceled')} ), {ref_columna(T_PEDIDOS, 'Canceled')} <> \"Y\" )"
    filtros = [vivo, *filtros_de_usuario(usuario)]
    ref = ref_columna(T_ARTICULOS, "Referencia_modelo")
    desc = ref_columna(T_ARTICULOS, "Descripcion_modelo")
    razon = ref_columna(T_CLIENTES, "RazonSocial")
    codigo = ref_columna(T_CLIENTES, "CodeCliente")
    agente = ref_columna(T_AGENTES, "Agente_Cajero")
    docnum = ref_columna(T_PEDIDOS, "DocNum")

    def atributo(tabla: str, clave: str, expr: str) -> str:
        return f"VAR _i = [id] RETURN CALCULATE( {expr}, ALL( '{tabla}' ), {clave} = _i )"

    bloques = [
        con_y_sin_venta(
            "m",
            f"DISTINCT( SELECTCOLUMNS( FILTER( ALL( {ref}, {desc}, {MODELO_COLOR} ), "
            f"CONTAINSSTRING( {ref}, {t} ) || CONTAINSSTRING( {desc}, {t} ) || CONTAINSSTRING( {MODELO_COLOR}, {t} ) ), \"id\", {ref} ) )",
            ref, VENTA, filtros, limite,
        ),
        con_y_sin_venta(
            "c",
            f"DISTINCT( SELECTCOLUMNS( FILTER( ALL( {razon}, {codigo} ), "
            f"NOT ISBLANK( {razon} ) && ( CONTAINSSTRING( {razon}, {t} ) || CONTAINSSTRING( {codigo}, {t} ) ) ), \"id\", {razon} ) )",
            razon, VENTA, filtros, limite, sin_venta=False,
        ),
        con_y_sin_venta(
            "a",
            f"DISTINCT( SELECTCOLUMNS( FILTER( ALL( {agente} ), NOT ISBLANK( {agente} ) && CONTAINSSTRING( {agente}, {t} ) ), \"id\", {agente} ) )",
            agente, VENTA, filtros, limite, sin_venta=False,
        ),
    ]
    salidas = [
        f"SELECTCOLUMNS( _mtop, \"tipo\", \"modelo\", \"id\", [id], \"codigo\", [id],\n"
        f"    \"nombre\", {atributo(T_ARTICULOS, ref, f'MAX( {desc} )')},\n"
        f"    \"detalle\", {atributo(T_ARTICULOS, ref, f'MAX( {ref_columna(T_ARTICULOS, 'Codigo_de_temporada')} ) & \" · \" & MAX( {ref_columna(T_ARTICULOS, 'Nombre_familia')} )')},\n"
        f"    \"imagen\", {atributo(T_ARTICULOS, ref, f'MAX( {ref_columna(T_ARTICULOS, 'URL_imagen_producto')} )')},\n"
        "    \"ventas\", [ventas] )",
        f"SELECTCOLUMNS( _ctop, \"tipo\", \"cliente\", \"id\", [id],\n"
        f"    \"codigo\", {atributo(T_CLIENTES, razon, f'MAX( {codigo} )')},\n"
        "    \"nombre\", [id],\n"
        f"    \"detalle\", {atributo(T_CLIENTES, razon, f'MAX( {ref_columna(T_CLIENTES, 'Pais')} ) & \" · \" & MAX( {ref_columna(T_CLIENTES, 'GroupName')} )')},\n"
        "    \"imagen\", BLANK(), \"ventas\", [ventas] )",
        "SELECTCOLUMNS( _atop, \"tipo\", \"agente\", \"id\", [id], \"codigo\", BLANK(), \"nombre\", [id],\n"
        "    \"detalle\", BLANK(), \"imagen\", BLANK(), \"ventas\", [ventas] )",
    ]
    if texto.isdigit() and len(texto) >= 3:
        bloques.append(
            "VAR _ptop = TOPN( "
            f"{limite}, CALCULATETABLE( ADDCOLUMNS( FILTER( VALUES( {docnum} ), CONTAINSSTRING( {docnum} & \"\", {t} ) ), "
            f"\"ventas\", CALCULATE( {VENTA} ) ), {', '.join(filtros)} ), {docnum}, DESC )\n"
        )
        salidas.append(
            f"SELECTCOLUMNS( _ptop, \"tipo\", \"pedido\", \"id\", {docnum} & \"\", \"codigo\", {docnum} & \"\",\n"
            f"    \"nombre\", \"Pedido \" & {docnum},\n"
            f"    \"detalle\", CALCULATE( MAXX( '{T_PEDIDOS}', RELATED( {razon} ) ) ),\n"
            "    \"imagen\", BLANK(), \"ventas\", [ventas] )"
        )
    return "EVALUATE\n" + "".join(bloques) + "RETURN UNION(\n  " + ",\n  ".join(salidas) + "\n)"


# ---------------------------------------------------------------- despacho

INFORMES = ("productos", "tabla", "totales", "motivos", "facturacion", "pedido", "buscar", "organica", "pantalla")


def dax_informe(nombre: str, parametros: Any, md: dict, usuario: str = "") -> str:
    if nombre == "productos":
        return dax_productos(validar(parametros, md), usuario)
    if nombre == "pantalla":
        return dax_pantalla(parametros, md, usuario)
    if nombre == "tabla":
        return dax_tabla(validar_tabla(parametros, md, agrupar_obligatorio=True), md, usuario)
    if nombre == "totales":
        return dax_totales(validar_tabla(parametros, md, agrupar_obligatorio=False), md, usuario)
    if nombre == "motivos":
        from informes_b2b_motivos import dax_motivos  # import tardío: ese módulo importa de este

        return dax_motivos(parametros, md, usuario)
    if nombre == "facturacion":
        from informes_b2b_facturacion import dax_facturacion  # import tardío, como motivos

        return dax_facturacion(parametros, md, usuario)
    if nombre == "pedido":
        from informes_b2b_pedido import dax_pedido  # import tardío, como motivos

        return dax_pedido(parametros, md, usuario)
    if nombre == "buscar":
        return dax_buscar(parametros, md, usuario)
    if nombre == "organica":
        from informes_comite import dax_b2b  # comité de dirección; importa de este módulo

        return dax_b2b(nombre, parametros, md, usuario)
    raise LookupError(nombre)

