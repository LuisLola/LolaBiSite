"""Informes del comité de dirección que no tenía ningún panel (ruta /comite).

El comité mezcla los cinco modelos. Casi todo sale de informes que ya existían
(`resumen` de SgiRetail, la vista `temporada` y `motivos` de B2B, `cuenta` y
`balance` de Finanzas); aquí van solo las piezas que faltaban, con el mismo
principio: el navegador manda parámetros validados y el DAX se escribe aquí.

SgiRetail (se enganchan en `informes.dax_informe`):

  · ventasComite  Como `resumen` (venta neta y objetivo del periodo del
             modelo: año, mes o semana hasta la fecha), pero con el año
             anterior del informe de comité: en año y mes, las MISMAS FECHAS
             del calendario un año antes (1/1–7/12/2025 para el 7/12/2026: así
             sale el 41.303.954 € de su captura); en semana, la semana
             comparable del modelo (− 364 días, mismo día de la semana). El
             `Ventas_YTD_LY` del modelo usa − 364 días también en año y mes.
  · trafico  KPIs de tienda del periodo y de su año anterior (misma regla):
             ticket medio, UPT, tráfico exterior, entradas, ratio de atracción
             y de conversión.
  · meses    Venta, unidades, tickets, entradas y exterior por mes natural
             (`Calendario`[Año] / [Mes]) entre `desde` y `hasta`: la línea
             mensual año actual contra anterior de cada KPI.

  Las medidas se piden por su nombre exacto, sin tabla (`[Entradas_YTD]`):
  verificadas en el modelo el 08/12/2026 (MedidasTrafico, MedidasRetail). Si
  alguna se renombra, la consulta falla (502) en vez de pintar otra cifra.

B2B (se engancha en `informes_b2b.dax_informe`):

  · organica La venta «orgánica» (pedidos iniciales, `Reposicion` <> "Y") de
             la temporada hasta la fecha de corte, y de la temporada con la que
             se compara (`CompareSeason`) completa: la misma regla que la
             medida `VentasTemporadaAnterior_SoloInicio` del modelo. Como
             `VentasTemporadaSeleccionadaTotal`, cuenta también las líneas
             anuladas: así cuadra con la vista «temporada».

Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from informes import _filtros_dax, _medidas_de, fecha_dax, ref_columna, ref_medida, texto_dax, validar_filtros
from shared.config import ConfigError

INFORMES_RETAIL = ("ventasComite", "trafico", "meses")
INFORMES_B2B = ("organica",)


def _m(nombre: str) -> str:
    return ref_medida("", nombre)


def _pares(pares: list[tuple[str, str]], sangria: str = "    ") -> str:
    return f",\n{sangria}".join(f"{texto_dax(a)}, {e}" for a, e in pares)


# ------------------------------------------------------------------ retail


def _inicio_periodo(hasta: date, periodo: str) -> date:
    """Como `FechaInicioPeriodoSeleccionado` del modelo."""
    if periodo == "Año":
        return date(hasta.year, 1, 1)
    if periodo == "Mes":
        return date(hasta.year, hasta.month, 1)
    if periodo == "Trimestre":
        return date(hasta.year, (hasta.month - 1) // 3 * 3 + 1, 1)
    if periodo == "Semana":
        return hasta - timedelta(days=hasta.weekday())
    return hasta


def _un_anio_antes(d: date) -> date:
    try:
        return d.replace(year=d.year - 1)
    except ValueError:  # 29 de febrero
        return d.replace(year=d.year - 1, day=28)


def rango_anterior(hasta: str, periodo: str) -> tuple[date, date] | None:
    """Fechas del año anterior por calendario (año, trimestre, mes); None en
    semana y día, que se comparan con la semana comparable del modelo."""
    if periodo not in ("Año", "Trimestre", "Mes"):
        return None
    h = date.fromisoformat(hasta)
    return _un_anio_antes(_inicio_periodo(h, periodo)), _un_anio_antes(h)


def _aa(medida: str, rango: tuple[date, date] | None, del_modelo: str) -> str:
    if rango is None:
        return del_modelo
    return (
        f"CALCULATE( {medida}, DATESBETWEEN( {ref_columna('Calendario', 'Date')}, "
        f"{fecha_dax(rango[0].isoformat())}, {fecha_dax(rango[1].isoformat())} ) )"
    )


def _validar_periodo(p: Any, md: dict, nombre: str, *, agrupar_obligatorio: bool):
    f = validar_filtros(p, md, agrupar_obligatorio=agrupar_obligatorio)
    if not f.periodo:
        raise ConfigError(f"'{nombre}' necesita un 'periodo' (Año, Mes, Semana…)")
    return f


def dax_ventas_comite(md: dict, p: Any) -> str:
    f = _validar_periodo(p, md, "ventasComite", agrupar_obligatorio=True)
    m = _medidas_de(md)
    rango = rango_anterior(f.hasta, f.periodo)
    pares = [
        ("VentaNeta", m.o_blank("ventasPeriodo")),
        ("Objetivo", m.o_blank("objetivoPeriodo")),
        ("VentaAA", _aa(m.o_blank("ventas"), rango, m.o_blank("ventasPeriodoAA"))),
    ]
    agrupar = ",\n    ".join(ref_columna(t, c) for t, c in f.agrupar)
    filtros = ",\n  ".join(_filtros_dax(md, f, con_periodo=True))
    return f"""EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    {agrupar},
    {_pares(pares)}
  ),
  {filtros}
)"""


def dax_trafico(md: dict, p: Any) -> str:
    f = _validar_periodo(p, md, "trafico", agrupar_obligatorio=False)
    m = _medidas_de(md)
    rango = rango_anterior(f.hasta, f.periodo)
    ventas, cantidad, tickets = m.o_blank("ventas"), m.o_blank("cantidad"), _m("NumeroTransacciones")
    entradas, exterior = _m("Entradas"), _m("Exterior")
    tickets_aa = _aa(tickets, rango, _m("NumeroTransacciones_LY"))
    entradas_aa = _aa(entradas, rango, _m("Entradas_YTD_LY"))
    exterior_aa = _aa(exterior, rango, _m("Exterior_YTD_LY"))
    pares = [
        ("Tickets", m.o_blank("ticketsPeriodo")),
        ("TicketsAA", tickets_aa),
        ("TicketMedio", m.o_blank("ticketMedioPeriodo")),
        ("TicketMedioAA", f"DIVIDE( {_aa(ventas, rango, m.o_blank('ventasPeriodoAA'))}, {tickets_aa} )"),
        ("UPT", m.o_blank("uptPeriodo")),
        ("UPTAA", f"DIVIDE( {_aa(cantidad, rango, _m('Cantidad_YTD_LY'))}, {tickets_aa} )"),
        ("Exterior", _m("Exterior_YTD")),
        ("ExteriorAA", exterior_aa),
        ("Entradas", _m("Entradas_YTD")),
        ("EntradasAA", entradas_aa),
        ("Atraccion", _m("Tasa_Atraccion_YTD")),
        ("AtraccionAA", f"DIVIDE( {entradas_aa}, {exterior_aa} )"),
        ("Conversion", _m("Tasa_Conversion_YTD")),
        ("ConversionAA", f"DIVIDE( {tickets_aa}, {entradas_aa} )"),
    ]
    filtros = ",\n  ".join(_filtros_dax(md, f, con_periodo=True))
    return f"EVALUATE\nCALCULATETABLE(\n  ROW(\n    {_pares(pares)}\n  ),\n  {filtros}\n)"


def dax_meses(md: dict, p: Any) -> str:
    f = validar_filtros({**p, "periodo": None} if isinstance(p, dict) else p, md, agrupar_obligatorio=False)
    m = _medidas_de(md)
    pares = [
        ("Ventas", m.o_blank("ventas")),
        ("Cantidad", m.o_blank("cantidad")),
        ("Tickets", _m("NumeroTransacciones")),
        ("Entradas", _m("Entradas")),
        ("Exterior", _m("Exterior")),
    ]
    filtros = ",\n    ".join(_filtros_dax(md, f, con_periodo=False))
    return f"""EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    {ref_columna('Calendario', 'Año')}, {ref_columna('Calendario', 'Mes')},
    {_pares(pares)}
  ),
  {filtros}
)
ORDER BY {ref_columna('Calendario', 'Año')}, {ref_columna('Calendario', 'Mes')}"""


def dax_retail(nombre: str, p: Any, md: dict) -> str:
    if nombre == "ventasComite":
        return dax_ventas_comite(md, p)
    if nombre == "trafico":
        return dax_trafico(md, p)
    if nombre == "meses":
        return dax_meses(md, p)
    raise LookupError(nombre)


# --------------------------------------------------------------------- B2B


def dax_organica(p: Any, md: dict, usuario: str = "") -> str:
    """Venta orgánica de la temporada a la fecha y de su comparable completa.

    `agrupar`: como mucho un campo (marca, categoría…), de la lista blanca.
    """
    from informes_b2b import T_PEDIDOS, VENTA, _filtros_muestrario, _literal, filtros_de_usuario, validar

    f = validar(p, md)
    if not f.temporada:
        raise ConfigError("falta 'temporada'")
    if len(f.agrupar) > 1:
        raise ConfigError("'organica' agrupa como mucho por un campo")
    temporada = next(t for t in md["temporadas"] if t["codigo"] == f.temporada)
    comparada = temporada.get("comparar") or temporada.get("anterior")

    season = ref_columna(T_PEDIDOS, "Season")
    reposicion = ref_columna(T_PEDIDOS, "Reposicion")
    fecha = ref_columna(T_PEDIDOS, "DocDate")
    inicial = f'{reposicion} <> "Y"'

    def venta(t: str | None, *condiciones: str) -> str:
        if not t:
            return "BLANK()"
        return f"CALCULATE( {', '.join([VENTA, f'{season} = {texto_dax(t)}', *condiciones])} )"

    corte = f"{fecha} <= {fecha_dax(f.hasta)}"
    pares = [
        ("ventas", venta(f.temporada, corte)),
        ("organica", venta(f.temporada, corte, inicial)),
        ("anteriorTotal", venta(comparada)),
        ("anteriorIniciales", venta(comparada, inicial)),
    ]
    filtros: list[str] = []
    for (tabla, columna), valores in f.en:
        filtros.append(f"TREATAS( {{ {', '.join(_literal(v) for v in valores)} }}, {ref_columna(tabla, columna)} )")
    for (tabla, columna), texto in f.contiene:
        ref = ref_columna(tabla, columna)
        filtros.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    filtros += _filtros_muestrario(f) + filtros_de_usuario(usuario)

    if f.agrupar:
        args = [ref_columna(*f.agrupar[0]), *filtros, _pares(pares)]
        cuerpo = "SUMMARIZECOLUMNS(\n    " + ",\n    ".join(args) + "\n  )"
        return f"EVALUATE\nFILTER(\n  {cuerpo},\n  NOT ISBLANK( [ventas] ) || NOT ISBLANK( [anteriorTotal] )\n)\nORDER BY [ventas] DESC"
    fila = f"ROW(\n    {_pares(pares)}\n  )"
    if filtros:
        fila = "CALCULATETABLE(\n    " + fila + ",\n    " + ",\n    ".join(filtros) + "\n  )"
    return "EVALUATE\n" + fila


def dax_b2b(nombre: str, p: Any, md: dict, usuario: str = "") -> str:
    if nombre == "organica":
        return dax_organica(p, md, usuario)
    raise LookupError(nombre)
