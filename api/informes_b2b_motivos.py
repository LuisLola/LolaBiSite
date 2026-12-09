"""Cancelaciones y devoluciones por motivo, temporada contra su comparable.

Réplica del cuadro de Bi2Go «Cancelaciones / Devoluciones F26 vs F25», cuadrado
con el modelo B2BSalesOrder el 08/12/2026 (importes netos, al euro en
devoluciones):

  · cancelación = líneas de incidencia (`VentasIncidencias`), importe neto
    `ImporteNetoML` (negativo), por `IncidenciaMotivo`;
  · devolución  = notas de crédito (`LOL_PBICREDITNOTESSALES`), `−NetAmt_EUR`,
    por `RMAMotiveCod`. El código llega sin tabla de nombres: los nombres
    salen de cruzar importes con Bi2Go (ver MOTIVOS_DEVOLUCION). Bi2Go deja
    fuera el código 6; aquí sale como «Motivo 6». Un texto libre o en blanco
    es «Sin motivo»;
  · % ped. = importe / pedido neto vivo de la temporada
    (`SUM(LineTotal_Num)` sin anulados ni incidencias), con los mismos filtros;
  · temporada completa, sin fecha de corte (como Bi2Go); la comparable es
    `LOL_PBISEASON[CompareSeason]` (si no hay, `TemporadaAnterior`).

Niveles: motivo › (cliente, agente, marca… o el documento: pedido / abono).
El front pide un nivel cada vez; el motivo elegido viaja en `motivo` y el
padre de los niveles de abajo, como un filtro más.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from informes import _entero, _texto, ref_columna, texto_dax
from informes_b2b import T_PEDIDOS, T_TEMPORADAS, FiltrosB2B, _filtros_muestrario, _literal, filtros_de_usuario, validar
from shared.config import ConfigError

T_INCIDENCIAS = "VentasIncidencias"
T_ABONOS = "LOL_PBICREDITNOTESSALES"

#: Código de motivo de devolución → nombre (deducido de Bi2Go, ver arriba).
MOTIVOS_DEVOLUCION = {
    "1": "Deferencia comercial",
    "2": "Calidad",
    "3": "Error en servicio",
    "4": "Fuera de plazo",
    "5": "Cambio de temporada",
    "7": "Refacturación",
}
SIN_MOTIVO = "Sin motivo"

TIPOS = ("cancelacion", "devolucion")
#: El nivel «documento» de cada tipo: el pedido cancelado o el abono.
DOCUMENTO = {
    "cancelacion": (T_INCIDENCIAS, "NumeroPedido"),
    "devolucion": (T_ABONOS, "DocNum"),
}
MAX_FILAS = 500


def nombre_motivo_dax(tipo: str) -> str:
    """Expresión (en contexto de fila sobre la columna de motivo) que da el nombre."""
    if tipo == "cancelacion":
        return ref_columna(T_INCIDENCIAS, "IncidenciaMotivo")
    col = ref_columna(T_ABONOS, "RMAMotiveCod")
    ramas = ",\n        ".join(f"{col} = {texto_dax(c)}, {texto_dax(n)}" for c, n in MOTIVOS_DEVOLUCION.items())
    return (
        "SWITCH( TRUE(),\n"
        f"        ISBLANK( {col} ) || TRIM( {col} ) = \"\", {texto_dax(SIN_MOTIVO)},\n"
        f"        {ramas},\n"
        f"        UPPER( TRIM( {col} ) ) = \"DEFERENCIA COMERCIAL\", {texto_dax(MOTIVOS_DEVOLUCION['1'])},\n"
        f"        NOT ISERROR( VALUE( {col} ) ), \"Motivo \" & {col},\n"
        f"        {texto_dax(SIN_MOTIVO)}\n      )"
    )


def _columna_motivo(tipo: str) -> str:
    return ref_columna(T_INCIDENCIAS, "IncidenciaMotivo") if tipo == "cancelacion" else ref_columna(T_ABONOS, "RMAMotiveCod")


def _importe(tipo: str) -> str:
    if tipo == "cancelacion":
        return f"SUM( {ref_columna(T_INCIDENCIAS, 'ImporteNetoML')} )"
    return f"-SUM( {ref_columna(T_ABONOS, 'NetAmt_EUR')} )"


def _documentos(tipo: str) -> str:
    t, c = DOCUMENTO[tipo]
    return f"DISTINCTCOUNT( {ref_columna(t, c)} )"


PEDIDO_NETO = (
    f"CALCULATE( SUM( {ref_columna(T_PEDIDOS, 'LineTotal_Num')} ), "
    f"{ref_columna(T_PEDIDOS, 'Canceled')} <> \"Y\", {ref_columna(T_PEDIDOS, 'IsIncidence')} <> \"Y\" )"
)


@dataclass(frozen=True)
class FiltrosMotivos:
    base: FiltrosB2B
    tipo: str
    temporada: str
    comparada: str | None
    motivo: str | None
    #: El nivel pedido: un campo del modelo, «documento» o nada (los motivos).
    nivel: tuple[str, str] | None
    total: bool
    limite: int


def validar_motivos(p: Any, md: dict) -> FiltrosMotivos:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    tipo = p.get("tipo")
    if tipo not in TIPOS:
        raise ConfigError(f"'tipo' tiene que ser uno de {list(TIPOS)}")
    nivel_crudo = p.get("nivel")
    resto = {k: v for k, v in p.items() if k not in ("tipo", "motivo", "nivel", "total", "limite")}
    resto.setdefault("hasta", md.get("fechaMaxima") or "2099-12-31")
    documento = nivel_crudo == "documento"
    if nivel_crudo is not None and not documento:
        resto["agrupar"] = [nivel_crudo]
    base = validar(resto, md)
    if not base.temporada:
        raise ConfigError("falta 'temporada'")
    temporada = next(t for t in md["temporadas"] if t["codigo"] == base.temporada)
    comparada = temporada.get("comparar") or temporada.get("anterior")
    motivo = p.get("motivo")
    if motivo is not None:
        motivo = _texto(motivo, "motivo")
    if documento and motivo is None:
        raise ConfigError("el nivel 'documento' necesita un 'motivo'")
    nivel = DOCUMENTO[tipo] if documento else (base.agrupar[0] if base.agrupar else None)
    if nivel is not None and motivo is None:
        raise ConfigError("para bajar de nivel hace falta el 'motivo'")
    return FiltrosMotivos(
        base=base,
        tipo=tipo,
        temporada=base.temporada,
        comparada=str(comparada) if comparada else None,
        motivo=motivo,
        nivel=nivel,
        total=bool(p.get("total")),
        limite=_entero(p.get("limite"), "limite", 1, MAX_FILAS, MAX_FILAS) or MAX_FILAS,
    )


def _filtros(f: FiltrosMotivos, usuario: str) -> list[str]:
    """Los filtros de la barra, sin temporada (cada importe lleva la suya)."""
    b = f.base
    salida: list[str] = []
    for (tabla, columna), valores in b.en:
        ref = ref_columna(tabla, columna)
        salida.append(f"FILTER( ALL( {ref} ), {ref} IN {{ {', '.join(_literal(v) for v in valores)} }} )")
    for (tabla, columna), texto in b.contiene:
        ref = ref_columna(tabla, columna)
        salida.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    if f.motivo is not None:
        if f.tipo == "cancelacion":
            salida.append(f"TREATAS( {{ {texto_dax(f.motivo)} }}, {_columna_motivo(f.tipo)} )")
        else:
            col = _columna_motivo(f.tipo)
            salida.append(f"FILTER( ALL( {col} ), {nombre_motivo_dax(f.tipo)} = {texto_dax(f.motivo)} )")
    return salida + _filtros_muestrario(b) + filtros_de_usuario(usuario)


def _en_temporada(expr: str, temporada: str | None) -> str:
    if not temporada:
        return "BLANK()"
    return f"CALCULATE( {expr}, TREATAS( {{ {texto_dax(temporada)} }}, {ref_columna(T_TEMPORADAS, 'Code')} ) )"


def _columnas(f: FiltrosMotivos, con_pedido: bool) -> list[tuple[str, str]]:
    imp, docs = _importe(f.tipo), _documentos(f.tipo)
    columnas = [
        ("actual", _en_temporada(imp, f.temporada)),
        ("comparada", _en_temporada(imp, f.comparada)),
        ("documentos", _en_temporada(docs, f.temporada)),
        ("documentosComparada", _en_temporada(docs, f.comparada)),
    ]
    if con_pedido:
        columnas += [
            ("pedido", _en_temporada(PEDIDO_NETO, f.temporada)),
            ("pedidoComparada", _en_temporada(PEDIDO_NETO, f.comparada)),
        ]
    return columnas


def dax_motivos(p: Any, md: dict, usuario: str = "") -> str:
    f = validar_motivos(p, md)
    filtros = _filtros(f, usuario)
    if f.total:
        pares = ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in _columnas(f, con_pedido=True))
        cuerpo = f"ROW(\n    {pares}\n  )"
        if filtros:
            cuerpo = "CALCULATETABLE(\n    " + cuerpo + ",\n    " + ",\n    ".join(filtros) + "\n  )"
        return "EVALUATE\n" + cuerpo

    con_datos = "NOT ISBLANK( [actual] ) || NOT ISBLANK( [comparada] )"
    if f.nivel is None:
        # Un nivel: los motivos. Para devoluciones el código se convierte en
        # nombre y se agrupa (varios códigos pueden dar el mismo nombre).
        columnas = _columnas(f, con_pedido=False)
        pares = ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in columnas)
        args = ",\n    ".join([_columna_motivo(f.tipo), *filtros, pares])
        suma = ",\n  ".join(f"{texto_dax(a)}, SUMX( CURRENTGROUP(), [{a}] )" for a, _ in columnas)
        return (
            "EVALUATE\n"
            f"VAR base = FILTER( SUMMARIZECOLUMNS(\n    {args}\n  ), {con_datos} )\n"
            f"VAR conNombre = ADDCOLUMNS( base, \"motivo\", {nombre_motivo_dax(f.tipo)} )\n"
            f"RETURN GROUPBY( conNombre, [motivo],\n  {suma}\n)\n"
            "ORDER BY [actual] ASC"
        )

    documento = f.nivel == DOCUMENTO[f.tipo]
    columnas = _columnas(f, con_pedido=not documento)
    pares = ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in columnas)
    args = ",\n    ".join([ref_columna(*f.nivel), *filtros, pares])
    return (
        "EVALUATE\n"
        f"TOPN( {f.limite},\n  FILTER( SUMMARIZECOLUMNS(\n    {args}\n  ), {con_datos} ),\n"
        "  ABS( [actual] ) + ABS( [comparada] ), DESC\n)\n"
        "ORDER BY [actual] ASC"
    )
