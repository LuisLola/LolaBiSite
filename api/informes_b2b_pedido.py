"""Ficha de un pedido B2B: sus líneas con artículo, unidades y estado de servicio.

Es el último escalón de «profundizar hasta el pedido» en las vistas de medidas
(Análisis temporada, servicio, previsión): al llegar al nivel Pedido, el front
abre esta ficha. Réplica de la página «9 Detalle pedido» del informe:

  · unidades: `Qty` y `OpenQty` llegan como TEXTO, se pasan con VALUE (el
    modelo comprueba que no hay decimales);
  · importe: `LineTotal_Num` (la única columna de importe numérica);
  · estado de servicio de la línea: `LOL_PLANMATERIAL` por `KPedidoLinea`
    (relación 1:1): picking, asignado a stock, tránsito y disponibilidad.

Sin filtro de muestrario ni de fechas: la ficha enseña el pedido entero.
"""
from __future__ import annotations

from typing import Any

from informes import ref_columna, texto_dax
from informes_b2b import T_PEDIDOS, filtros_de_usuario
from shared.config import ConfigError

T_PLAN = "LOL_PLANMATERIAL"
MAX_LINEAS = 3000


def validar_pedido(p: Any) -> str:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    crudo = p.get("pedido")
    if isinstance(crudo, bool) or not isinstance(crudo, (int, str)):
        raise ConfigError("'pedido' tiene que ser el número de pedido")
    texto = str(crudo).strip()
    if not texto.isdigit() or len(texto) > 12:
        raise ConfigError("'pedido' tiene que ser el número de pedido")
    return str(int(texto))


def _numero(columna: str) -> str:
    return f"IFERROR( VALUE( {ref_columna(T_PEDIDOS, columna)} ), 0 )"


def dax_pedido(p: Any, md: dict, usuario: str = "") -> str:
    """Una fila por línea del pedido (con la cabecera repetida en cada una)."""
    del md
    pedido = validar_pedido(p)
    item = lambda c: f"RELATED( {ref_columna('LOL_PBIMODELITEM', c)} )"  # noqa: E731
    plan = lambda c: f"RELATED( {ref_columna(T_PLAN, c)} )"  # noqa: E731
    cliente = f"RELATED( {ref_columna('LOL_PBICLIENTES', 'RazonSocial')} )"
    columnas = {
        "linea": ref_columna(T_PEDIDOS, "LineNum"),
        "cliente": cliente,
        "codigoCliente": ref_columna(T_PEDIDOS, "CardCode"),
        "fecha": ref_columna(T_PEDIDOS, "DocDate"),
        "entrega": ref_columna(T_PEDIDOS, "DocDueDate"),
        "estadoPedido": ref_columna(T_PEDIDOS, "DocStatus"),
        "temporada": ref_columna(T_PEDIDOS, "Season"),
        "almacen": ref_columna(T_PEDIDOS, "WhsCode"),
        "articulo": ref_columna(T_PEDIDOS, "ItemCode"),
        "modelo": item("Referencia_modelo"),
        "descripcion": item("Descripcion_modelo"),
        "color": item("Descripcion_color"),
        "talla": item("Descripcion_talla"),
        "familia": item("Nombre_familia"),
        "estadoLinea": ref_columna(T_PEDIDOS, "LineStatus"),
        "anulada": ref_columna(T_PEDIDOS, "Canceled"),
        "incidencia": ref_columna(T_PEDIDOS, "IsIncidence"),
        "unidades": _numero("Qty"),
        "pendiente": _numero("OpenQty"),
        "importe": ref_columna(T_PEDIDOS, "LineTotal_Num"),
        "picking": plan("Uniades en Piciking"),
        "asignado": plan("Unidades asignadas"),
        "transito": plan("Unidades asignadas Transito"),
        "disponible": plan("Fecha disponibilidad (línea del articulo)"),
        "finServicio": plan("Fecha Fin pedido venta"),
        "bloqueado": plan("Bloqueado"),
    }
    pares = ",\n      ".join(f"{texto_dax(a)}, {e}" for a, e in columnas.items())
    filtro = f"{ref_columna(T_PEDIDOS, 'DocNum')} = {texto_dax(pedido)}"
    tabla = f"SELECTCOLUMNS(\n    FILTER( '{T_PEDIDOS}', {filtro} ),\n      {pares}\n  )"
    usuario_f = filtros_de_usuario(usuario)
    if usuario_f:
        tabla = "CALCULATETABLE(\n    " + tabla + ",\n    " + ",\n    ".join(usuario_f) + "\n  )"
    return f"EVALUATE\nTOPN( {MAX_LINEAS}, {tabla}, [linea], ASC )\nORDER BY [linea]"
