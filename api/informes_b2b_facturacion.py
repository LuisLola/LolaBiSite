"""Facturado y abierto: la facturación B2B por calendario (no por temporada).

La facturación de multimarca se sigue por fecha de documento: el mes en curso
y el año completo, frente a las mismas fechas del año anterior, y todo lo que
hoy está abierto (sin cobrar, servido sin facturar, por servir), sea de la
temporada que sea. Cuadrado contra el modelo B2BSalesOrder el 08/12/2026:

  · facturado = SUM( LOL_PBIINVOICESSALES[LineTotal_LC] ), por DocDate;
  · abonado   = SUM( LOL_PBICREDITNOTESSALES[LineTotal_LC] ), por DocDate;
  · neto      = facturado − abonado;
  · mes       = del día 1 del mes de `hasta` a `hasta`; su comparable, las
                mismas fechas un año antes (EDATE −12). Año = 1 ene → `hasta`;
  · abiertas  = facturas con DocStatus "O" (sin cobrar), de cualquier fecha;
                vencidas = abiertas con DocDueDate < hoy;
  · servido sin facturar = líneas de albarán con EstadoLinea "O" cuya
                KAlbaranBase es una línea de pedido B2B (la tabla de albaranes
                lleva envíos que no son B2B). NO es la
                medida [Pendiente Facturar] sin temporada (arrastra restos);
  · pendiente de servir = [Pendiente Servir] de las líneas de pedido abiertas
                (LineStatus "O"; las cerradas arrastran restos),
                partido por la fecha de entrega del pedido (DocDueDate)
                en atrasado (antes del día 1 del mes), este mes y después.

Lo abierto no lleva filtro de calendario: es lo abierto HOY aunque `hasta` sea
otro día. La temporada es un filtro opcional (LOL_PBISEASON[Code]).

Informe `facturacion`, con `modo`:
  · resumen   : una fila con el mes, el año, sus comparables y lo abierto;
  · meses     : facturado y abonado por mes (AAAAMM) del año de `hasta` y del
                anterior, y el pendiente de servir por mes de entrega;
  · niveles   : las columnas de la tabla por un campo (cliente, agente, país…);
  · documentos: con `tipo` «mes» (facturas y abonos del mes), «abiertas»
                (facturas sin cobrar; si pasan del límite, las de mayor importe)
                o «albaranes» (albaranes sin facturar).
"""
from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date
from typing import Any

from informes import _entero, _fecha, ref_columna, texto_dax
from informes_b2b import T_PEDIDOS, T_TEMPORADAS, FiltrosB2B, _filtros_muestrario, _literal, filtros_de_usuario, validar
from shared.config import ConfigError

T_FACTURAS = "LOL_PBIINVOICESSALES"
T_ABONOS = "LOL_PBICREDITNOTESSALES"
T_ALBARANES = "LOL_PBISALESDELIVERY"
T_CALENDARIO = "Calendario"
T_CLIENTES = "LOL_PBICLIENTES"

MODOS = ("resumen", "meses", "niveles", "documentos")
TIPOS_DOCUMENTO = ("mes", "abiertas", "albaranes")
MAX_FILAS = 500


def _f(col: str) -> str:
    return ref_columna(T_FACTURAS, col)


def _a(col: str) -> str:
    return ref_columna(T_ABONOS, col)


def _l(col: str) -> str:
    return ref_columna(T_ALBARANES, col)


def _p(col: str) -> str:
    return ref_columna(T_PEDIDOS, col)


FECHA = ref_columna(T_CALENDARIO, "Date")
SIN_CALENDARIO = f"REMOVEFILTERS( '{T_CALENDARIO}' )"

FACTURADO = f"SUM( {_f('LineTotal_LC')} )"
ABONADO = f"SUM( {_a('LineTotal_LC')} )"
NETO = f"( {FACTURADO} - {ABONADO} )"
FACTURAS = f"DISTINCTCOUNT( {_f('DocNum')} )"
ABONOS = f"DISTINCTCOUNT( {_a('DocNum')} )"
ABIERTA = f"{_f('DocStatus')} = \"O\""
VENCIDA = f"{_f('DocDueDate')} < TODAY()"
ABIERTAS = f"CALCULATE( {FACTURADO}, {ABIERTA}, {SIN_CALENDARIO} )"
FACTURAS_ABIERTAS = f"CALCULATE( {FACTURAS}, {ABIERTA}, {SIN_CALENDARIO} )"
VENCIDAS = f"CALCULATE( {FACTURADO}, {ABIERTA}, {VENCIDA}, {SIN_CALENDARIO} )"
FACTURAS_VENCIDAS = f"CALCULATE( {FACTURAS}, {ABIERTA}, {VENCIDA}, {SIN_CALENDARIO} )"
PENDIENTE = f"CALCULATE( [Pendiente Servir], {_p('LineStatus')} = \"O\", {SIN_CALENDARIO} )"


def _cadena(expr: str) -> str:
    """`expr` sobre las líneas de albarán abiertas de la cadena B2B en contexto.

    Primero las bases (no vacías) de las líneas de albarán abiertas; luego las
    líneas de pedido del contexto (filtros, nivel) que son una de ellas, sin
    calendario; y al final el albarán, sólo por esa clave (REMOVEFILTERS quita
    lo que le llegue por sus propias relaciones)."""
    base = _l("KAlbaranBase")
    return (
        "VAR _base = CALCULATETABLE( "
        f"FILTER( VALUES( {base} ), NOT ISBLANK( {base} ) ), REMOVEFILTERS( '{T_ALBARANES}' ), {_l('EstadoLinea')} = \"O\" ) "
        f"VAR _lineas = CALCULATETABLE( VALUES( {_p('KPedidoLinea')} ), {SIN_CALENDARIO}, KEEPFILTERS( TREATAS( _base, {_p('KPedidoLinea')} ) ) ) "
        f"RETURN CALCULATE( {expr}, TREATAS( _lineas, {base} ), REMOVEFILTERS( '{T_ALBARANES}' ), {_l('EstadoLinea')} = \"O\" )"
    )


SIN_FACTURAR = _cadena(f"SUM( {_l('ImporteNetoLineaML')} )")
ALBARANES_SIN_FACTURAR = _cadena(f"DISTINCTCOUNT( {_l('DocNum')} )")


def edate_menos_un_ano(d: date) -> date:
    """EDATE( d, -12 ): el 29 de febrero pasa al 28."""
    return date(d.year - 1, d.month, min(d.day, calendar.monthrange(d.year - 1, d.month)[1]))


@dataclass(frozen=True)
class Periodos:
    hasta: date
    ini_mes: date
    fin_mes: date
    ini_mes_ant: date
    hasta_ant: date
    ini_ano: date
    ini_ano_ant: date


def periodos(hasta: date) -> Periodos:
    ant = edate_menos_un_ano(hasta)
    return Periodos(
        hasta=hasta,
        ini_mes=hasta.replace(day=1),
        fin_mes=hasta.replace(day=calendar.monthrange(hasta.year, hasta.month)[1]),
        ini_mes_ant=ant.replace(day=1),
        hasta_ant=ant,
        ini_ano=date(hasta.year, 1, 1),
        ini_ano_ant=date(hasta.year - 1, 1, 1),
    )


def _d(d: date) -> str:
    return f"DATE({d.year}, {d.month}, {d.day})"


def _entre(expr: str, desde: date, hasta: date) -> str:
    return f"CALCULATE( {expr}, DATESBETWEEN( {FECHA}, {_d(desde)}, {_d(hasta)} ) )"


def _pendiente_entrega(p: Periodos, tramo: str) -> str:
    entrega = _p("DocDueDate")
    condicion = {
        "atrasado": f"{entrega} < {_d(p.ini_mes)}",
        "mes": f"{entrega} >= {_d(p.ini_mes)} && {entrega} <= {_d(p.fin_mes)}",
        "despues": f"{entrega} > {_d(p.fin_mes)}",
    }[tramo]
    return f"CALCULATE( {PENDIENTE}, FILTER( ALL( {entrega} ), {condicion} ) )"


def columnas_resumen(p: Periodos) -> list[tuple[str, str]]:
    return [
        ("facturadoMes", _entre(FACTURADO, p.ini_mes, p.hasta)),
        ("abonadoMes", _entre(ABONADO, p.ini_mes, p.hasta)),
        ("netoMes", _entre(NETO, p.ini_mes, p.hasta)),
        ("facturasMes", _entre(FACTURAS, p.ini_mes, p.hasta)),
        ("abonosMes", _entre(ABONOS, p.ini_mes, p.hasta)),
        ("facturadoMesAnt", _entre(FACTURADO, p.ini_mes_ant, p.hasta_ant)),
        ("abonadoMesAnt", _entre(ABONADO, p.ini_mes_ant, p.hasta_ant)),
        ("netoMesAnt", _entre(NETO, p.ini_mes_ant, p.hasta_ant)),
        ("facturadoAno", _entre(FACTURADO, p.ini_ano, p.hasta)),
        ("abonadoAno", _entre(ABONADO, p.ini_ano, p.hasta)),
        ("netoAno", _entre(NETO, p.ini_ano, p.hasta)),
        ("netoAnoAnt", _entre(NETO, p.ini_ano_ant, p.hasta_ant)),
        ("abiertas", ABIERTAS),
        ("facturasAbiertas", FACTURAS_ABIERTAS),
        ("vencidas", VENCIDAS),
        ("facturasVencidas", FACTURAS_VENCIDAS),
        ("servidoSinFacturar", SIN_FACTURAR),
        ("albaranesSinFacturar", ALBARANES_SIN_FACTURAR),
        ("pendienteServir", PENDIENTE),
        ("pendienteAtrasado", _pendiente_entrega(p, "atrasado")),
        ("pendienteMes", _pendiente_entrega(p, "mes")),
        ("pendienteDespues", _pendiente_entrega(p, "despues")),
    ]


#: Las columnas de la tabla por niveles (el resto sólo va en el resumen).
COLUMNAS_NIVEL = (
    "netoMes", "netoMesAnt", "netoAno", "netoAnoAnt", "abiertas", "vencidas",
    "servidoSinFacturar", "pendienteServir", "pendienteAtrasado", "pendienteMes",
)


@dataclass(frozen=True)
class FiltrosFacturacion:
    base: FiltrosB2B
    modo: str
    periodos: Periodos
    nivel: tuple[str, str] | None
    tipo: str | None
    limite: int


def hasta_por_defecto(md: dict, hoy: date | None = None) -> str:
    """Hoy, o la fecha máxima del modelo si es anterior."""
    hoy = hoy or date.today()
    maxima = md.get("fechaMaxima")
    if maxima:
        try:
            return min(hoy, date.fromisoformat(str(maxima)[:10])).isoformat()
        except ValueError:
            pass
    return hoy.isoformat()


def validar_facturacion(p: Any, md: dict) -> FiltrosFacturacion:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    modo = p.get("modo")
    if modo not in MODOS:
        raise ConfigError(f"'modo' tiene que ser uno de {list(MODOS)}")
    for clave in ("agrupar", "desde", "orden", "porGrupo"):
        if clave in p:
            raise ConfigError(f"'{clave}' no va en este informe")
    resto = {k: v for k, v in p.items() if k not in ("modo", "nivel", "tipo", "limite")}
    if not resto.get("temporada"):
        resto.pop("temporada", None)
    if resto.get("hasta") is None:
        resto["hasta"] = hasta_por_defecto(md)
    hasta = _fecha(resto["hasta"], "hasta")
    if not 2000 <= hasta.year <= 2100:
        raise ConfigError("'hasta' fuera de rango")
    if modo == "niveles":
        if p.get("nivel") is None:
            raise ConfigError("el modo 'niveles' necesita un 'nivel'")
        resto["agrupar"] = [p["nivel"]]
    elif p.get("nivel") is not None:
        raise ConfigError("'nivel' sólo va con el modo 'niveles'")
    tipo = p.get("tipo")
    if modo == "documentos":
        if tipo not in TIPOS_DOCUMENTO:
            raise ConfigError(f"'tipo' tiene que ser uno de {list(TIPOS_DOCUMENTO)}")
    elif tipo is not None:
        raise ConfigError("'tipo' sólo va con el modo 'documentos'")
    base = validar(resto, md)
    return FiltrosFacturacion(
        base=base,
        modo=modo,
        periodos=periodos(hasta),
        nivel=base.agrupar[0] if base.agrupar else None,
        tipo=tipo,
        limite=_entero(p.get("limite"), "limite", 1, MAX_FILAS, MAX_FILAS) or MAX_FILAS,
    )


def _filtros(f: FiltrosFacturacion, usuario: str) -> list[str]:
    """Los filtros de la barra (y la temporada, si se elige) como tablas."""
    b = f.base
    salida: list[str] = []
    if b.temporada:
        salida.append(f"TREATAS( {{ {texto_dax(b.temporada)} }}, {ref_columna(T_TEMPORADAS, 'Code')} )")
    for (tabla, columna), valores in b.en:
        ref = ref_columna(tabla, columna)
        salida.append(f"FILTER( ALL( {ref} ), {ref} IN {{ {', '.join(_literal(v) for v in valores)} }} )")
    for (tabla, columna), texto in b.contiene:
        ref = ref_columna(tabla, columna)
        salida.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    return salida + _filtros_muestrario(b) + filtros_de_usuario(usuario)


def _con_filtros(cuerpo: str, filtros: list[str]) -> str:
    if not filtros:
        return cuerpo
    return "CALCULATETABLE(\n    " + cuerpo + ",\n    " + ",\n    ".join(filtros) + "\n  )"


def _resumen(f: FiltrosFacturacion, filtros: list[str]) -> str:
    pares = ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in columnas_resumen(f.periodos))
    return "EVALUATE\n" + _con_filtros(f"ROW(\n    {pares}\n  )", filtros)


def _niveles(f: FiltrosFacturacion, filtros: list[str]) -> str:
    assert f.nivel is not None
    pares = [(a, e) for a, e in columnas_resumen(f.periodos) if a in COLUMNAS_NIVEL]
    args = ",\n    ".join([ref_columna(*f.nivel), *filtros, *(f"{texto_dax(a)}, {e}" for a, e in pares)])
    con_datos = " || ".join(f"NOT ISBLANK( [{a}] )" for a in ("netoAno", "netoAnoAnt", "abiertas", "servidoSinFacturar", "pendienteServir"))
    return (
        "EVALUATE\n"
        f"TOPN( {f.limite},\n  FILTER( SUMMARIZECOLUMNS(\n    {args}\n  ), {con_datos} ),\n"
        "  ABS( [netoAno] ) + ABS( [netoAnoAnt] ) + ABS( [abiertas] ) + ABS( [pendienteServir] ), DESC\n)\n"
        "ORDER BY [netoAno] DESC"
    )


def _meses(f: FiltrosFacturacion, filtros: list[str]) -> str:
    p = f.periodos
    mes = ref_columna(T_CALENDARIO, "AñoMesKey")
    entrega = _p("DocDueDate")
    fact = ",\n      ".join([
        mes, f"DATESBETWEEN( {FECHA}, {_d(p.ini_ano_ant)}, {_d(date(p.hasta.year, 12, 31))} )", *filtros,
        f"\"facturado\", {FACTURADO}", f"\"abonado\", {ABONADO}",
    ])
    pend = ",\n      ".join([
        entrega, *filtros, f"TREATAS( {{ \"O\" }}, {_p('LineStatus')} )", f"\"pendiente\", CALCULATE( [Pendiente Servir], {SIN_CALENDARIO} )",
    ])
    return (
        "EVALUATE\n"
        f"VAR _fact = SUMMARIZECOLUMNS(\n      {fact}\n    )\n"
        f"VAR _pend = SUMMARIZECOLUMNS(\n      {pend}\n    )\n"
        f"VAR _porMes = GROUPBY( ADDCOLUMNS( _pend, \"@mes\", YEAR( {entrega} ) * 100 + MONTH( {entrega} ) ), [@mes],\n"
        "      \"pendiente\", SUMX( CURRENTGROUP(), [pendiente] ) )\n"
        "RETURN UNION(\n"
        f"  SELECTCOLUMNS( _fact, \"mes\", {mes}, \"facturado\", [facturado], \"abonado\", [abonado], \"pendiente\", BLANK() ),\n"
        "  SELECTCOLUMNS( FILTER( _porMes, NOT ISBLANK( [@mes] ) ), \"mes\", [@mes], \"facturado\", BLANK(), \"abonado\", BLANK(), \"pendiente\", [pendiente] )\n"
        ")\n"
        "ORDER BY [mes]"
    )


def _doc_factura(t: str, tipo: str, signo: str, filtros: list[str], extra: list[str]) -> str:
    col = (lambda c: ref_columna(t, c))
    args = ",\n      ".join([
        col("DocNum"), col("DocDate"), col("DocDueDate"), col("DocStatus"), ref_columna(T_CLIENTES, "RazonSocial"),
        *filtros, *extra,
        f"\"importe\", {signo}SUM( {col('LineTotal_LC')} )",
        f"\"lineas\", COUNTROWS( '{t}' )",
    ])
    estado = (
        f"IF( {col('DocStatus')} = \"O\", IF( NOT ISBLANK( {col('DocDueDate')} ) && {col('DocDueDate')} < TODAY(), \"Vencida\", \"Abierta\" ), \"Cobrada\" )"
        if tipo == "Factura" else
        f"IF( {col('DocStatus')} = \"O\", \"Abierto\", \"Cerrado\" )"
    )
    return (
        f"SELECTCOLUMNS( SUMMARIZECOLUMNS(\n      {args}\n    ),\n"
        f"    \"tipo\", \"{tipo}\", \"documento\", {col('DocNum')}, \"cliente\", {ref_columna(T_CLIENTES, 'RazonSocial')},\n"
        f"    \"fecha\", {col('DocDate')}, \"vencimiento\", {col('DocDueDate')}, \"estado\", {estado},\n"
        "    \"importe\", [importe], \"lineas\", [lineas] )"
    )


def _documentos(f: FiltrosFacturacion, filtros: list[str]) -> str:
    p = f.periodos
    if f.tipo == "mes":
        rango = [f"DATESBETWEEN( {FECHA}, {_d(p.ini_mes)}, {_d(p.hasta)} )"]
        cuerpo = (
            "UNION(\n"
            f"  {_doc_factura(T_FACTURAS, 'Factura', '', filtros, rango)},\n"
            f"  {_doc_factura(T_ABONOS, 'Abono', '-', filtros, rango)}\n"
            ")"
        )
        return (
            f"EVALUATE\nTOPN( {f.limite}, {cuerpo}, [fecha], DESC, [documento], DESC )\n"
            "ORDER BY [fecha] DESC, [documento] DESC"
        )
    if f.tipo == "abiertas":
        cuerpo = _doc_factura(T_FACTURAS, "Factura", "", filtros, [f"TREATAS( {{ \"O\" }}, {_f('DocStatus')} )"])
        return (
            f"EVALUATE\nTOPN( {f.limite}, {cuerpo}, [importe], DESC, [documento], ASC )\n"
            "ORDER BY [vencimiento], [documento]"
        )
    # Albaranes sin facturar: las líneas abiertas de la cadena, por albarán.
    base = _l("KAlbaranBase")
    claves = (
        f"CALCULATETABLE( VALUES( {_p('KPedidoLinea')} ), {', '.join([*filtros, 'KEEPFILTERS( TREATAS( _base, ' + _p('KPedidoLinea') + ' ) )'])} )"
    )
    return (
        "EVALUATE\n"
        f"VAR _base = CALCULATETABLE( FILTER( VALUES( {base} ), NOT ISBLANK( {base} ) ), {_l('EstadoLinea')} = \"O\" )\n"
        f"VAR _lineas = {claves}\n"
        "VAR _alb = CALCULATETABLE(\n"
        f"    SUMMARIZECOLUMNS( {_l('DocNum')}, {_l('FechaDocumento')}, {_l('FechaVencimiento')}, {ref_columna(T_CLIENTES, 'RazonSocial')},\n"
        f"      \"importe\", SUM( {_l('ImporteNetoLineaML')} ), \"lineas\", COUNTROWS( '{T_ALBARANES}' ) ),\n"
        f"    TREATAS( _lineas, {base} ), {_l('EstadoLinea')} = \"O\"\n"
        "  )\n"
        f"RETURN TOPN( {f.limite}, SELECTCOLUMNS( _alb, \"tipo\", \"Albarán\", \"documento\", {_l('DocNum')},\n"
        f"    \"cliente\", {ref_columna(T_CLIENTES, 'RazonSocial')}, \"fecha\", {_l('FechaDocumento')}, \"vencimiento\", {_l('FechaVencimiento')},\n"
        "    \"estado\", \"Sin facturar\", \"importe\", [importe], \"lineas\", [lineas] ), [fecha], DESC, [documento], DESC )\n"
        "ORDER BY [fecha] DESC, [documento] DESC"
    )


def dax_facturacion(p: Any, md: dict, usuario: str = "") -> str:
    f = validar_facturacion(p, md)
    filtros = _filtros(f, usuario)
    if f.modo == "resumen":
        return _resumen(f, filtros)
    if f.modo == "meses":
        return _meses(f, filtros)
    if f.modo == "documentos":
        return _documentos(f, filtros)
    return _niveles(f, filtros)
