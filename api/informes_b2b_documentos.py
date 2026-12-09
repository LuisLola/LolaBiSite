"""Facturado y abierto: la temporada vista desde el documento final.

Las vistas de servicio miran el pedido (pedido final › servido › facturado por
la cadena). Esta mira los documentos que salen de él, con su propia relación
a temporada, cliente, agente, artículo y calendario en el modelo
B2BSalesOrder (cuadrado el 08/12/2026, F26: 15,69 M€ facturados en 10.111
facturas, 0,40 M€ abonados, 7,94 M€ en facturas abiertas):

  · facturado  = SUM( LOL_PBIINVOICESSALES[LineTotal_LC] ) (facturas);
  · abonado    = SUM( LOL_PBICREDITNOTESSALES[LineTotal_LC] ) (notas de crédito);
  · neto       = facturado − abonado (la medida «Importe Facturado»);
  · abiertas   = facturas con DocStatus "O": en SAP una factura de cliente se
                 cierra al cobrarse entera, así que es lo facturado sin cobrar;
  · vencidas   = abiertas con vencimiento (DocDueDate) anterior a hoy;
  · servido sin facturar = «Pendiente Facturar» (servido − facturado por la
                 cadena del pedido; la tabla de albaranes lleva también envíos
                 que no son B2B, por eso no se suma sin la cadena);
  · pendiente de servir  = «Pendiente Servir» (pedido final − servido);
  · solicitudes de devolución abiertas = la medida del modelo.

Las medidas de cadena cortan en [FechaLimiteSeleccionada], que sin fecha es
hoy. Temporada completa contra su comparable, como el resto de B2B.

Informes (todos por `documentos`, con `modo`):
  · resumen   : una fila con todas las columnas, de la temporada y la comparable;
  · niveles   : las columnas por un campo del modelo (cliente, agente, país…);
  · documentos: facturas, abonos y albaranes abiertos de la cadena, uno por fila;
  · meses     : facturado y abonado por mes del documento, de las dos temporadas.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from informes import _entero, ref_columna, texto_dax
from informes_b2b import T_PEDIDOS, T_TEMPORADAS, FiltrosB2B, _filtros_muestrario, _literal, filtros_de_usuario, validar
from shared.config import ConfigError

T_FACTURAS = "LOL_PBIINVOICESSALES"
T_ABONOS = "LOL_PBICREDITNOTESSALES"
T_ALBARANES = "LOL_PBISALESDELIVERY"
T_CALENDARIO = "Calendario"

MODOS = ("resumen", "niveles", "documentos", "meses")
MAX_FILAS = 500


def _f(col: str) -> str:
    return ref_columna(T_FACTURAS, col)


def _a(col: str) -> str:
    return ref_columna(T_ABONOS, col)


def _l(col: str) -> str:
    return ref_columna(T_ALBARANES, col)


FACTURADO = f"SUM( {_f('LineTotal_LC')} )"
ABONADO = f"SUM( {_a('LineTotal_LC')} )"
FACTURAS = f"DISTINCTCOUNT( {_f('DocNum')} )"
ABONOS = f"DISTINCTCOUNT( {_a('DocNum')} )"
ABIERTAS = f"CALCULATE( {FACTURADO}, {_f('DocStatus')} = \"O\" )"
FACTURAS_ABIERTAS = f"CALCULATE( {FACTURAS}, {_f('DocStatus')} = \"O\" )"
VENCIDAS = f"CALCULATE( {FACTURADO}, {_f('DocStatus')} = \"O\", {_f('DocDueDate')} < TODAY() )"

#: (alias, expresión, ¿también de la comparable?)
COLUMNAS: tuple[tuple[str, str, bool], ...] = (
    ("facturado", FACTURADO, True),
    ("abonado", ABONADO, True),
    ("neto", f"{FACTURADO} - {ABONADO}", True),
    ("facturas", FACTURAS, True),
    ("abonos", ABONOS, True),
    ("abiertas", ABIERTAS, True),
    ("facturasAbiertas", FACTURAS_ABIERTAS, False),
    ("vencidas", VENCIDAS, True),
    ("servidoSinFacturar", "[Pendiente Facturar]", True),
    ("pendienteServir", "[Pendiente Servir]", True),
    ("pedidoFinal", "[Pedido Final]", True),
    ("solicitudesDevol", "[Solicitudes Devol. Abiertas]", False),
)
#: Las columnas que la tabla por niveles necesita (el resto sólo va en el resumen).
COLUMNAS_NIVEL = ("facturado", "abonado", "neto", "facturas", "abiertas", "vencidas", "servidoSinFacturar", "pendienteServir", "pedidoFinal")


@dataclass(frozen=True)
class FiltrosDocumentos:
    base: FiltrosB2B
    modo: str
    temporada: str
    comparada: str | None
    nivel: tuple[str, str] | None
    limite: int


def validar_documentos(p: Any, md: dict) -> FiltrosDocumentos:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    modo = p.get("modo")
    if modo not in MODOS:
        raise ConfigError(f"'modo' tiene que ser uno de {list(MODOS)}")
    resto = {k: v for k, v in p.items() if k not in ("modo", "nivel", "limite")}
    resto.setdefault("hasta", md.get("fechaMaxima") or "2099-12-31")
    if modo == "niveles":
        if p.get("nivel") is None:
            raise ConfigError("el modo 'niveles' necesita un 'nivel'")
        resto["agrupar"] = [p["nivel"]]
    elif p.get("nivel") is not None:
        raise ConfigError("'nivel' sólo va con el modo 'niveles'")
    base = validar(resto, md)
    if not base.temporada:
        raise ConfigError("falta 'temporada'")
    ficha = next(t for t in md["temporadas"] if t["codigo"] == base.temporada)
    comparada = ficha.get("comparar") or ficha.get("anterior")
    return FiltrosDocumentos(
        base=base,
        modo=modo,
        temporada=base.temporada,
        comparada=str(comparada) if comparada else None,
        nivel=base.agrupar[0] if base.agrupar else None,
        limite=_entero(p.get("limite"), "limite", 1, MAX_FILAS, MAX_FILAS) or MAX_FILAS,
    )


def _filtros(f: FiltrosDocumentos, usuario: str) -> list[str]:
    """Los filtros de la barra, sin temporada (cada importe lleva la suya)."""
    b = f.base
    salida: list[str] = []
    for (tabla, columna), valores in b.en:
        ref = ref_columna(tabla, columna)
        salida.append(f"FILTER( ALL( {ref} ), {ref} IN {{ {', '.join(_literal(v) for v in valores)} }} )")
    for (tabla, columna), texto in b.contiene:
        ref = ref_columna(tabla, columna)
        salida.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    return salida + _filtros_muestrario(b) + filtros_de_usuario(usuario)


def _temporada(codigo: str) -> str:
    return f"TREATAS( {{ {texto_dax(codigo)} }}, {ref_columna(T_TEMPORADAS, 'Code')} )"


def _en(expr: str, temporada: str | None) -> str:
    if not temporada:
        return "BLANK()"
    return f"CALCULATE( {expr}, {_temporada(temporada)} )"


def _pares(f: FiltrosDocumentos, solo: tuple[str, ...] | None = None) -> list[tuple[str, str]]:
    pares: list[tuple[str, str]] = []
    for alias, expr, comparable in COLUMNAS:
        if solo is not None and alias not in solo:
            continue
        pares.append((alias, _en(expr, f.temporada)))
        if comparable:
            pares.append((alias + "Comparada", _en(expr, f.comparada)))
    return pares


def _con_filtros(cuerpo: str, filtros: list[str]) -> str:
    if not filtros:
        return cuerpo
    return "CALCULATETABLE(\n    " + cuerpo + ",\n    " + ",\n    ".join(filtros) + "\n  )"


def _documentos(f: FiltrosDocumentos, filtros: list[str]) -> str:
    """Facturas, abonos y albaranes abiertos de la cadena de la temporada."""
    temporada = _temporada(f.temporada)
    hoy = "TODAY()"

    def fact(t: str, tipo: str, signo: str) -> str:
        col = (lambda c: ref_columna(t, c))
        args = ",\n      ".join([
            col("DocNum"), col("DocDate"), col("DocDueDate"), col("DocStatus"),
            *filtros, temporada,
            f"\"importe\", {signo}SUM( {col('LineTotal_LC')} )",
            f"\"unidades\", SUM( {col('Qty')} )",
            f"\"lineas\", COUNTROWS( '{t}' )",
        ])
        estado = (
            f"IF( {col('DocStatus')} = \"O\", IF( NOT ISBLANK( {col('DocDueDate')} ) && {col('DocDueDate')} < {hoy}, \"Vencida\", \"Abierta\" ), \"Cerrada\" )"
            if tipo == "Factura" else
            f"IF( {col('DocStatus')} = \"O\", \"Abierto\", \"Cerrado\" )"
        )
        return (
            f"SELECTCOLUMNS( SUMMARIZECOLUMNS(\n      {args}\n    ),\n"
            f"    \"tipo\", \"{tipo}\", \"documento\", {col('DocNum')}, \"fecha\", {col('DocDate')},\n"
            f"    \"vencimiento\", {col('DocDueDate')}, \"estado\", {estado},\n"
            "    \"importe\", [importe], \"unidades\", [unidades], \"lineas\", [lineas] )"
        )

    # Albaranes de la cadena (líneas de pedido B2B de la temporada) con la línea
    # aún abierta: lo servido que falta por facturar, documento a documento.
    claves = (
        f"CALCULATETABLE( FILTER( VALUES( {ref_columna(T_PEDIDOS, 'KPedidoLinea')} ), "
        f"NOT ISBLANK( {ref_columna(T_PEDIDOS, 'KPedidoLinea')} ) ), {', '.join([*filtros, temporada])} )"
    )
    albaranes = (
        "SELECTCOLUMNS(\n"
        "    CALCULATETABLE(\n"
        f"      SUMMARIZECOLUMNS( {_l('DocNum')}, {_l('FechaDocumento')}, {_l('FechaVencimiento')},\n"
        f"        \"importe\", SUM( {_l('ImporteNetoLineaML')} ), \"unidades\", SUM( {_l('Cantidad')} ), \"lineas\", COUNTROWS( '{T_ALBARANES}' ) ),\n"
        f"      TREATAS( _claves, {_l('KAlbaranBase')} ), REMOVEFILTERS( '{T_ALBARANES}' ), {_l('EstadoLinea')} = \"O\"\n"
        "    ),\n"
        f"    \"tipo\", \"Albarán sin facturar\", \"documento\", {_l('DocNum')}, \"fecha\", {_l('FechaDocumento')},\n"
        f"    \"vencimiento\", {_l('FechaVencimiento')}, \"estado\", \"Abierto\",\n"
        "    \"importe\", [importe], \"unidades\", [unidades], \"lineas\", [lineas] )"
    )
    return (
        "EVALUATE\n"
        f"VAR _claves = {claves}\n"
        "VAR _todo = UNION(\n"
        f"  {fact(T_FACTURAS, 'Factura', '')},\n"
        f"  {fact(T_ABONOS, 'Abono', '-')},\n"
        f"  {albaranes}\n"
        ")\n"
        f"RETURN TOPN( {f.limite}, _todo, [fecha], DESC, [documento], DESC )\n"
        "ORDER BY [fecha] DESC, [documento] DESC"
    )


def _meses(f: FiltrosDocumentos, filtros: list[str]) -> str:
    mes = ref_columna(T_CALENDARIO, "MesAñoOrden")
    partes = []
    for serie, temporada in (("actual", f.temporada), ("comparada", f.comparada)):
        if not temporada:
            continue
        args = ",\n      ".join([
            mes, *filtros, _temporada(temporada),
            f"\"facturado\", {FACTURADO}", f"\"abonado\", {ABONADO}", f"\"abiertas\", {ABIERTAS}",
        ])
        partes.append(
            f"SELECTCOLUMNS( SUMMARIZECOLUMNS(\n      {args}\n    ),\n"
            f"    \"serie\", \"{serie}\", \"mes\", {mes}, \"facturado\", [facturado], \"abonado\", [abonado], \"abiertas\", [abiertas] )"
        )
    cuerpo = partes[0] if len(partes) == 1 else "UNION(\n  " + ",\n  ".join(partes) + "\n)"
    return "EVALUATE\n" + cuerpo + "\nORDER BY [serie], [mes]"


def dax_documentos(p: Any, md: dict, usuario: str = "") -> str:
    f = validar_documentos(p, md)
    filtros = _filtros(f, usuario)
    if f.modo == "resumen":
        pares = ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in _pares(f))
        return "EVALUATE\n" + _con_filtros(f"ROW(\n    {pares}\n  )", filtros)
    if f.modo == "documentos":
        return _documentos(f, filtros)
    if f.modo == "meses":
        return _meses(f, filtros)
    assert f.nivel is not None
    pares = _pares(f, COLUMNAS_NIVEL)
    args = ",\n    ".join([ref_columna(*f.nivel), *filtros, *(f"{texto_dax(a)}, {e}" for a, e in pares)])
    con_datos = " || ".join(f"NOT ISBLANK( [{a}] )" for a in ("facturado", "facturadoComparada", "abonado", "pendienteServir", "servidoSinFacturar"))
    return (
        "EVALUATE\n"
        f"TOPN( {f.limite},\n  FILTER( SUMMARIZECOLUMNS(\n    {args}\n  ), {con_datos} ),\n"
        "  ABS( [neto] ) + ABS( [netoComparada] ) + ABS( [pendienteServir] ), DESC\n)\n"
        "ORDER BY [neto] DESC"
    )
