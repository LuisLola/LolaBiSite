"""Prueba de los informes con nombre, sin red: Power BI falso y DAX inspeccionado.

Lo que comprueba es lo que puede romperse de verdad:

  · el contrato de medidas: falta una obligatoria -> error que la nombra;
    falta una opcional -> columna vacía y aviso, no otra medida parecida;
  · lo que llega del navegador no entra en el DAX si no está en la lista blanca
    del modelo (campos, temporadas), y los textos se escapan;
  · las fechas, periodos y topes se validan antes de escribir nada;
  · la ruta responde 401 sin identidad, 404 a un informe que no existe, 400 a
    parámetros malos sin consultar el modelo, y la segunda vez sale de cache;
  · `/consulta` (DAX libre) está apagada salvo que se encienda a propósito.

    cd api
    python prueba_informes.py
"""
from __future__ import annotations

import base64
import json
import os
import sys
from pathlib import Path
from datetime import date

sys.path.insert(0, str(Path(__file__).parent))

import azure.functions as func  # noqa: E402

os.environ["SGIRETAIL_SINTETICO"] = "false"
os.environ["PERMITIR_SIN_AUTH"] = "true"

import function_app as fa  # noqa: E402
import informes  # noqa: E402
from shared.config import ConfigError  # noqa: E402
from shared.powerbi import Resultado  # noqa: E402

TABLAS_MEDIDAS = {
    "Ventas": "MedidasRetail",
    "Cantidad": "MedidasRetail",
    "Ventas_YTD": "MedidasRetail",
    "Ventas_YTD_LY": "MedidasRetail",
    "Ventas_YTD_Var_%": "MedidasRetail",
    "Cantidad_YTD": "MedidasRetail",
    "Objetivos_YTD": "MedidasObjetivosRetail",
    "NumeroTransacciones_YTD": "MedidasRetail",
    "PromedioVentaTransaccion_YTD": "MedidasRetail",
    "UPT_YTD": "MedidasRetail",
    "Tasa_Conversion_YTD": "MedidasTrafico",
    "NumeroTransacciones_Var_%": "MedidasRetail",
    "VN_Evol_Anio": "MedidasDesempeño",
    # a propósito faltan Tasa_Atraccion_YTD y el resto de evoluciones
}

COLUMNAS = {
    "LOL_PBISGIRETAIL": ["Temporada", "WhsCode", "TicketData"],
    "LOL_PBITIENDAS": ["TipoTienda", "NombreTienda", "Territorio"],
    "LOL_PBIMODELITEM": ["Categoria", "GrupodeArt", "Descripcion_familia_agregada", "Subfamilia", "Modelo-Color", "ItemCode"],
    "Calendario": ["Date", "Año"],
    "DimensionesB2C1": ["DimensionesB2C1"],
    "DimensionesB2C2": ["DimensionesB2C2"],
    "DimensionesB2C3": ["DimensionesB2C3"],
}


def _b2c(nivel: int) -> list[dict]:
    n = f"DimensionesB2C{nivel}"
    return [
        {f"{n}[{n}]": "TipoTienda", f"{n}[{n} Campos]": "'LOL_PBITIENDAS'[TipoTienda]", f"{n}[{n} Orden]": 0},
        {f"{n}[{n}]": "NombreTienda", f"{n}[{n} Campos]": "'LOL_PBITIENDAS'[NombreTienda]", f"{n}[{n} Orden]": 1},
        {f"{n}[{n}]": "Categoria", f"{n}[{n} Campos]": "'LOL_PBIMODELITEM'[Categoria]", f"{n}[{n} Orden]": 2},
        # una opción que apunta a una columna que ya no existe: se descarta
        {f"{n}[{n}]": "Fantasma", f"{n}[{n} Campos]": "'LOL_PBITIENDAS'[NoExiste]", f"{n}[{n} Orden]": 3},
    ]


class ModeloFalso:
    """Responde a cada consulta según lo que pregunta, y apunta lo preguntado."""

    def __init__(self, medidas: dict[str, str] | None = None):
        self.medidas = TABLAS_MEDIDAS if medidas is None else medidas
        self.consultas: list[tuple[str, str | None]] = []

    def ultimo_refresco(self, ds):
        return {"endTime": "2026-12-07T07:19:43Z", "status": "Completed", "enCurso": False}

    def consultar(self, ds, dax, usuario=None):
        self.consultas.append((dax, usuario))
        return Resultado(filas=self._filas(dax), segundos=0.1)

    def _filas(self, dax: str) -> list[dict]:
        if "INFO.VIEW.TABLES" in dax:
            return [{"[nombre]": t, "[oculta]": False, "[almacen]": "Import"} for t in COLUMNAS]
        if "INFO.VIEW.COLUMNS" in dax:
            return [{"[tabla]": t, "[nombre]": c, "[tipo]": "Text"} for t, cs in COLUMNAS.items() for c in cs]
        if "INFO.VIEW.MEASURES" in dax:
            return [{"[Nombre]": n, "[Tabla]": t} for n, t in self.medidas.items()]
        for nivel in (1, 2, 3):
            if f"'DimensionesB2C{nivel}'" in dax:
                return _b2c(nivel)
        if '"maxima"' in dax:
            return [{"[maxima]": "2026-12-07T00:00:00", "[minima]": "2023-01-01T00:00:00"}]
        if "ADDCOLUMNS" in dax:
            return [{"LOL_PBISGIRETAIL[Temporada]": "F26", "[v]": 1000.0}]
        if "SUMMARIZECOLUMNS" in dax or "ROW(" in dax:
            return [{"LOL_PBITIENDAS[TipoTienda]": "TIENDA", "[VentaNeta]": 123.0}]
        if "VALUES( 'LOL_PBISGIRETAIL'[Temporada] )" in dax:
            return [{"LOL_PBISGIRETAIL[Temporada]": t} for t in ("F24", "S26", "F26", "S25", "S27")]
        if "VALUES( 'LOL_PBITIENDAS'[TipoTienda] )" in dax:
            return [{"LOL_PBITIENDAS[TipoTienda]": c} for c in ("ONLINE", "TIENDA")]
        if "TOPN(" in dax and "VALUES(" in dax:
            return [{"X[Valor]": "A"}]
        return []


def _inventario() -> dict:
    falso = ModeloFalso()
    import modelo

    return modelo.inventario(falso._filas("INFO.VIEW.TABLES"), falso._filas("INFO.VIEW.COLUMNS"))


def _md(medidas: dict[str, str] | None = None) -> dict:
    falso = ModeloFalso(medidas)
    return informes.construir_metadatos(_inventario(), lambda dax: falso.consultar("d", dax).filas)


def _debe_fallar(f, *args, contiene: str = "", **kw) -> None:
    try:
        f(*args, **kw)
    except ConfigError as e:
        assert contiene in str(e), (contiene, str(e))
    else:
        raise AssertionError(f"debía fallar: {f.__name__}{args}")


# ---------------------------------------------------------------- bloques

BASE = {
    "desde": "2026-12-01",
    "hasta": "2026-12-07",
    "periodo": "Año",
    "agrupar": [{"tabla": "LOL_PBITIENDAS", "columna": "TipoTienda"}],
}


def prueba_contrato() -> None:
    md = _md()
    refs = md["_medidas"]["refs"]
    assert refs["ventasPeriodo"] == "'MedidasRetail'[Ventas_YTD]", refs
    assert refs["atraccion"] is None
    assert any("Tasa_Atraccion_YTD" in a for a in md["avisos"]), md["avisos"]
    assert md["_medidas"]["evoluciones"]["VentasEvolucionAnio"] == "'MedidasDesempeño'[VN_Evol_Anio]"

    sin_ventas = {k: v for k, v in TABLAS_MEDIDAS.items() if k != "Ventas_YTD"}
    _debe_fallar(_md, sin_ventas, contiene="Ventas_YTD")

    # lo que se publica no lleva las referencias internas
    assert "_medidas" not in informes.publico(md)
    print("OK · contrato de medidas")


def prueba_metadatos() -> None:
    md = _md()
    assert md["fechaMaxima"] == "2026-12-07" and md["fechaMinima"] == "2023-01-01", md
    assert md["temporadas"] == ["S27", "S26", "F26", "S25", "F24"], md["temporadas"]
    assert md["temporadaActual"] == "F26"
    assert [c["columna"] for c in md["dimensionesB2C"][0]] == ["TipoTienda", "NombreTienda", "Categoria"]
    assert md["opcionesFiltros"]["canales"] == ["ONLINE", "TIENDA"]
    assert md["filtrosModelo"]["grupoArticulo"]["etiqueta"] == "Grupo de artículo"
    print("OK · metadatos")


def prueba_validacion() -> None:
    md = _md()
    v = informes.validar_filtros
    v(BASE, md)  # lo bueno pasa

    _debe_fallar(v, {**BASE, "agrupar": [{"tabla": "LOL_PBISGIRETAIL", "columna": "LineTotal"}]}, md, contiene="no es un campo permitido")
    _debe_fallar(v, {**BASE, "agrupar": [{"tabla": "x' ) EVALUATE 'y", "columna": "z"}]}, md, contiene="no es un campo permitido")
    _debe_fallar(v, {**BASE, "agrupar": []}, md, contiene="agrupar")
    _debe_fallar(v, {**BASE, "desde": "2026-13-01"}, md, contiene="desde")
    _debe_fallar(v, {**BASE, "desde": "1) EVALUATE"}, md, contiene="desde")
    _debe_fallar(v, {**BASE, "desde": "2026-12-08"}, md, contiene="posterior")
    _debe_fallar(v, {**BASE, "periodo": "Siglo"}, md, contiene="periodo")
    _debe_fallar(v, {**BASE, "temporada": "Z99"}, md, contiene="temporada")
    _debe_fallar(v, {**BASE, "limite": 5000}, md, contiene="limite")
    _debe_fallar(v, {**BASE, "limite": True}, md, contiene="limite")
    _debe_fallar(v, {**BASE, "filtros": [{"campo": BASE["agrupar"][0], "valores": ["x"] * 201}]}, md, contiene="valores")
    _debe_fallar(v, {**BASE, "filtros": [{"campo": BASE["agrupar"][0], "valores": [3]}]}, md, contiene="texto")
    _debe_fallar(v, [], md, contiene="objeto")
    _debe_fallar(informes.validar_codigos, {"codigos": ["a"] * 501}, contiene="codigos")
    print("OK · validacion")


def prueba_plantillas() -> None:
    md = _md()
    malicioso = 'TIENDA" }, ALL( x ) ) EVALUATE ROW("a'
    f = informes.validar_filtros(
        {
            **BASE,
            "categoria": 'Bol"sos',
            "filtros": [{"campo": BASE["agrupar"][0], "valores": [malicioso]}],
            "contiene": [{"campo": {"tabla": "LOL_PBITIENDAS", "columna": "NombreTienda"}, "texto": " Gran Vía "}],
        },
        md,
    )
    dax = informes.dax_resumen(md, f)
    # la comilla del valor queda doblada: sigue siendo un único literal
    assert '"TIENDA"" }, ALL( x ) ) EVALUATE ROW(""a"' in dax, dax
    assert 'TREATAS( { "Bol""sos" }' in dax
    assert 'CONTAINSSTRING( \'LOL_PBITIENDAS\'[NombreTienda], "Gran Vía" )' in dax
    assert "TREATAS( { \"Año\" }, 'PeriodoSelector'[Periodo] )" in dax
    assert "'MedidasRetail'[Ventas_YTD]" in dax and "\"Conversion\", 'MedidasTrafico'[Tasa_Conversion_YTD]" in dax

    kpis = informes.dax_kpis(md, informes.validar_filtros({**BASE, "agrupar": []}, md, agrupar_obligatorio=False))
    assert '"Atraccion", BLANK()' in kpis and "\"VentasEvolucionAnio\", 'MedidasDesempeño'[VN_Evol_Anio]" in kpis
    assert '"UPTEvolucionDia", BLANK()' in kpis

    tendencia = informes.dax_tendencia(md, informes.validar_filtros({**BASE, "periodo": None}, md, agrupar_obligatorio=False))
    assert "DATESBETWEEN( 'Calendario'[Date], DATE(2026, 12, 1), DATE(2026, 12, 7) )" in tendencia

    prod = informes.dax_productos(md, informes.validar_filtros({**BASE, "temporada": "S26", "limite": 150}, md))
    assert prod.lstrip().startswith("EVALUATE\nTOPN(\n  150,"), prod
    assert "TREATAS( { \"S26\" }, 'LOL_PBISGIRETAIL'[Temporada] )" in prod
    # la columna de agrupación no se repite en las columnas de producto
    agr = informes.validar_filtros({**BASE, "agrupar": [{"tabla": "LOL_PBIMODELITEM", "columna": "Categoria"}]}, md)
    assert informes.dax_productos(md, agr).count("'LOL_PBIMODELITEM'[Categoria]") == 1
    # ranking por grupo: los N primeros de cada grupo, con tope total
    grupo = informes.validar_filtros({**BASE, "agrupar": [{"tabla": "LOL_PBIMODELITEM", "columna": "Categoria"}], "porGrupo": 10, "limite": 900}, md)
    rk = informes.dax_productos(md, grupo)
    assert "PARTITIONBY( 'LOL_PBIMODELITEM'[Categoria] )" in rk and "[Puesto] <= 10" in rk and "TOPN( 900," in rk, rk
    for malo in (0, 101, "5", True):
        try:
            informes.validar_filtros({**BASE, "porGrupo": malo}, md)
        except informes.ConfigError:
            pass
        else:
            raise AssertionError(f"porGrupo={malo!r} debería rechazarse")

    img = informes.dax_imagenes(informes.validar_codigos({"codigos": ["A1", "A1", 'B"2']}))
    assert 'TREATAS( { "A1", "B""2" }' in img
    print("OK · plantillas")


def _pide(f, nombre=None, body=None, metodo="POST", principal=False, modelo="sgiretail"):
    cab = {"Content-Type": "application/json"} if body is not None else {}
    if principal:
        cab["X-MS-CLIENT-PRINCIPAL"] = base64.b64encode(
            json.dumps({"claims": [{"typ": "preferred_username", "val": "ana@lolacasademunt.com"}]}).encode()
        ).decode()
    r = func.HttpRequest(
        method=metodo,
        url="http://localhost:7071/api/x",
        params={},
        route_params={"modelo": modelo, **({"nombre": nombre} if nombre else {})},
        body=json.dumps(body).encode() if body is not None else b"",
        headers=cab,
    )
    res = f(r)
    return res.status_code, json.loads(res.get_body())


def _reiniciar(cliente, **entorno) -> None:
    os.environ.update(entorno)
    fa._cfg = None
    for cache in (fa._inventario_de, fa._filas, fa._metadatos, fa._informe):
        cache.cache_clear()
    fa._servicio()
    fa._cliente = cliente


def prueba_rutas() -> None:
    falso = ModeloFalso()
    _reiniciar(falso, PERMITIR_SIN_AUTH="false", PERMITIR_DAX_LIBRE="false", IMPERSONAR_USUARIO="false")

    # sin identidad: 401 y ni una consulta al modelo
    assert _pide(fa.metadatos, metodo="GET")[0] == 401
    assert _pide(fa.informe, "resumen", BASE)[0] == 401
    assert falso.consultas == []

    e, b = _pide(fa.metadatos, metodo="GET", principal=True)
    assert e == 200 and b["temporadaActual"] == "F26" and "_medidas" not in b, b
    assert b["salud"]["ultimoRefresco"]["endTime"] == "2026-12-07T07:19:43Z"

    e, b = _pide(fa.informe, "resumen", BASE, principal=True)
    assert e == 200 and b["valor"] == [{"TipoTienda": "TIENDA", "VentaNeta": 123.0}] and not b["deCache"], b
    antes = len(falso.consultas)
    # mismos parámetros en otro orden: misma clave de cache, cero consultas
    e, b = _pide(fa.informe, "resumen", dict(reversed(list(BASE.items()))), principal=True)
    assert e == 200 and b["deCache"] and len(falso.consultas) == antes, b

    assert _pide(fa.informe, "borrarTodo", BASE, principal=True)[0] == 404
    e, b = _pide(fa.informe, "resumen", {**BASE, "agrupar": [{"tabla": "LOL_PBISGIRETAIL", "columna": "LineTotal"}]}, principal=True)
    assert e == 400 and "permitido" in b["error"], b
    assert len(falso.consultas) == antes, "un parámetro malo no debe llegar al modelo"

    # DAX libre apagado por defecto
    e, b = _pide(fa.consulta, body={"dax": 'EVALUATE ROW("a", 1)'}, principal=True)
    assert e == 403, (e, b)
    # sin impersonación, la consulta va con la identidad de la Function
    assert all(u is None for _, u in falso.consultas)
    print("OK · rutas de informes")


def prueba_impersonacion() -> None:
    falso = ModeloFalso()
    _reiniciar(falso, PERMITIR_SIN_AUTH="false", IMPERSONAR_USUARIO="true")
    e, _ = _pide(fa.informe, "kpis", {**BASE, "agrupar": []}, principal=True)
    assert e == 200
    # El esquema (tablas y columnas) se lee con la identidad de la Function: no
    # son datos. Todo lo demás —medidas, opciones de filtro, el informe— va
    # como la persona, para que la vea filtrada por sus roles.
    datos = [(d, u) for d, u in falso.consultas if "INFO.VIEW.TABLES" not in d and "INFO.VIEW.COLUMNS" not in d]
    assert datos and all(u == "ana@lolacasademunt.com" for _, u in datos), datos
    # en local sin identidad no hay a quién suplantar: se dice, no se lee como la Function
    _reiniciar(ModeloFalso(), PERMITIR_SIN_AUTH="true", IMPERSONAR_USUARIO="true")
    assert _pide(fa.metadatos, metodo="GET")[0] == 400
    _reiniciar(ModeloFalso(), IMPERSONAR_USUARIO="false")
    print("OK · impersonacion (RLS)")


def prueba_b2b() -> None:
    import informes_b2b as b2b

    cat = {"tabla": "LOL_PBIMODELITEM", "columna": "Categoria", "etiqueta": "Categoría"}
    cli = {"tabla": "LOL_PBICLIENTES", "columna": "RazonSocial", "etiqueta": "Cliente"}
    md = {
        "temporadas": [{"codigo": "S27"}, {"codigo": "F26"}],
        "dimensionesB2B": [[cat], [cat], [cat]],
        "filtrosModelo": {"categoria": cat, "cliente": cli, "modeloColor": None},
    }
    base = {"hasta": "2026-12-07", "temporada": "S27", "agrupar": [cat], "porGrupo": 10}
    dax = b2b.dax_informe("productos", base, md)
    for trozo in (
        "'LOL_PBIB2BSALESORDER'[Canceled] <> \"Y\"",
        "'LOL_PBIB2BSALESORDER'[IsIncidence] <> \"Y\"",
        "'LOL_PBIB2BSALESORDER'[DocDate] <= DATE(2026, 12, 7)",
        "TREATAS( { \"S27\" }, 'LOL_PBIB2BSALESORDER'[Season] )",
        "PARTITIONBY( 'LOL_PBIMODELITEM'[Categoria] )",
        "[Puesto] <= 10",
        "ORDERBY( [VentaNeta], DESC",
        'SUBSTITUTE( _t, ".", "," )',
    ):
        assert trozo in dax, trozo
    assert ">= DATE(" not in dax, "sin 'desde' no se acota por abajo"
    assert "ORDERBY( [PVP], DESC" in b2b.dax_informe("productos", {**base, "orden": "pvp"}, md)
    con_desde = b2b.dax_informe("productos", {**base, "desde": "2026-11-01"}, md)
    assert "'LOL_PBIB2BSALESORDER'[DocDate] >= DATE(2026, 11, 1)" in con_desde
    busca = b2b.dax_informe("productos", {**base, "contiene": [{"campo": cli, "texto": 'mo"da'}]}, md)
    assert 'CONTAINSSTRING( \'LOL_PBICLIENTES\'[RazonSocial], "mo""da" )' in busca

    for malo in (
        {**base, "temporada": "X99"},
        {**base, "orden": "margen"},
        {**base, "porGrupo": 0},
        {**base, "hasta": "07/12/2026"},
        {**base, "desde": "2026-12-08"},
        {**base, "agrupar": [{"tabla": "LOL_PBIB2BSALESORDER", "columna": "ImporteBruto"}]},
    ):
        try:
            b2b.dax_informe("productos", malo, md)
        except ConfigError:
            continue
        raise AssertionError(f"debería rechazar {malo}")
    assert b2b.filtros_de_usuario("ana@lolacasademunt.com") == [] and not b2b.FILTRA_POR_USUARIO

    # vistas de medidas: las medidas por nombre, la temporada y el corte como
    # los segmentadores del informe; una medida que falta sale BLANK().
    md_v = {**md, "_medidas": sorted(b2b.medidas_vistas() - {"Pedido Original"})}
    tabla = b2b.dax_informe("tabla", {"vista": "temporada", "hasta": "2026-12-07", "temporada": "S27", "agrupar": [cat]}, md_v)
    for trozo in (
        "[VentasTemporadaSeleccionadaTotal]",
        "[EvolTemporadaSeleccionada_%]",
        "TREATAS( { \"S27\" }, 'LOL_PBISEASON'[Code] )",
        "TREATAS( { \"S27\" }, 'TemporadasUsadas'[Code] )",
        "FILTER( ALL( 'Calendario'[Date] ), 'Calendario'[Date] <= DATE(2026, 12, 7) )",
        "[ventas], DESC",
    ):
        assert trozo in tabla, trozo
    assert "Canceled" not in tabla, "las reglas del ranking no se cuelan en las vistas"
    # al desplegar, el padre va en `filtros`; los números viajan como números
    hijo = b2b.dax_informe("tabla", {
        "vista": "temporada", "hasta": "2026-12-07", "temporada": "S27", "agrupar": [cat],
        "filtros": [{"campo": cat, "valores": ["Bol\"sos", 2025]}],
    }, md_v)
    assert "IN { \"Bol\"\"sos\", 2025 } )" in hijo, hijo
    try:
        b2b.dax_informe("tabla", {"vista": "temporada", "hasta": "2026-12-07", "temporada": "S27", "agrupar": [cat],
                                  "filtros": [{"campo": cat, "valores": [True]}]}, md_v)
        raise AssertionError("un booleano no es un valor de filtro")
    except ConfigError:
        pass
    servicio = b2b.dax_informe("totales", {"vista": "servicio", "hasta": "2026-12-07"}, md_v)
    assert '"original", BLANK()' in servicio and "[Pedido Final]" in servicio
    prevision = b2b.dax_informe("totales", {"vista": "prevision", "hasta": "2026-12-07", "servicioHasta": "2026-12-31"}, md_v)
    assert "'Calendario'" not in prevision, "previsión va con el mes de hoy"
    assert '"t_cierre", [Cierre previsto del mes]' in prevision
    # el segmentador «Hasta Fecha Servicio», sin blancos; sin fecha, el fin de mes en curso
    corte = "FILTER( ALL( 'LOL_PLANMATERIAL'[Fecha Fin pedido venta] ), NOT ISBLANK( 'LOL_PLANMATERIAL'[Fecha Fin pedido venta] )"
    assert corte + " && 'LOL_PLANMATERIAL'[Fecha Fin pedido venta] <= DATE(2026, 12, 31) )" in prevision
    por_defecto = b2b.dax_informe("totales", {"vista": "prevision", "hasta": "2026-12-07"}, md_v)
    assert corte in por_defecto and b2b.fin_de_mes(date(2026, 2, 10)) == date(2026, 2, 28)
    assert "MostrarTotalLook" not in prevision
    solo_tl = b2b.dax_informe("totales", {"vista": "prevision", "hasta": "2026-12-07", "totalLook": "solo"}, md_v)
    assert "TREATAS( { \"Solo Total Look\" }, 'MostrarTotalLook'[Mostrar] )" in solo_tl
    # el corte de servicio no se cuela en las demás vistas
    assert "Fecha Fin pedido venta" not in b2b.dax_informe("totales", {"vista": "servicio", "hasta": "2026-12-07", "servicioHasta": "2026-12-31"}, md_v)
    # niveles de fecha: el valor ISO pasa a DATE al desplegar
    fecha_fin = {"tabla": "LOL_PLANMATERIAL", "columna": "Fecha Fin pedido venta"}
    md_p = {**md_v, "vistas": b2b.vistas_publicas(set(md_v["_medidas"]))}
    hijo_fecha = b2b.dax_informe("tabla", {
        "vista": "prevision", "hasta": "2026-12-07", "agrupar": [cat],
        "filtros": [{"campo": fecha_fin, "valores": ["2026-12-15T00:00:00"]}],
    }, md_p)
    assert "'LOL_PLANMATERIAL'[Fecha Fin pedido venta] IN { DATE(2026, 12, 15) } )" in hijo_fecha, hijo_fecha
    try:
        b2b.dax_informe("tabla", {"vista": "prevision", "hasta": "2026-12-07", "agrupar": [cat],
                                  "filtros": [{"campo": fecha_fin, "valores": ["ayer"]}]}, md_p)
        raise AssertionError("una fecha mala tiene que rechazarse")
    except ConfigError:
        pass
    # muestrario: fuera el grupo Agents y los almacenes de muestras de cada hecho
    md_m = {**md_v, "_almacenes": [["LOL_PBIB2BSALESORDER", "WhsCode"], ["LOL_PBIINVOICESSALES", "WhsCode"]]}
    sin = b2b.dax_informe("totales", {"vista": "servicio", "hasta": "2026-12-07", "muestrario": "sin"}, md_m)
    assert "FILTER( ALL( 'LOL_PBICLIENTES'[GroupName] ), 'LOL_PBICLIENTES'[GroupName] <> \"Agents\" )" in sin
    for tabla in ("LOL_PBIB2BSALESORDER", "LOL_PBIINVOICESSALES"):
        assert f"NOT '{tabla}'[WhsCode] IN {{ \"4-C002L\", \"4-C402L\" }}" in sin, tabla
    solo = b2b.dax_informe("totales", {"vista": "servicio", "hasta": "2026-12-07", "muestrario": "solo"}, md_m)
    assert "TREATAS( { \"Agents\" }, 'LOL_PBICLIENTES'[GroupName] )" in solo and "WhsCode" not in solo
    ranking_sin = b2b.dax_informe("productos", {**base, "muestrario": "sin"}, md_m)
    assert "<> \"Agents\"" in ranking_sin
    try:
        b2b.dax_informe("productos", {**base, "muestrario": "todo"}, md_m)
        raise AssertionError("muestrario desconocido")
    except ConfigError:
        pass
    for malo in (
        {"vista": "otra", "hasta": "2026-12-07"},
        {"vista": "temporada", "hasta": "2026-12-07"},  # sin temporada
        {"vista": "servicio", "hasta": "2026-12-07", "agrupar": []},
    ):
        try:
            b2b.dax_informe("tabla", malo, md_v)
        except ConfigError:
            continue
        raise AssertionError(f"debería rechazar {malo}")
    publicas = b2b.vistas_publicas(set(md_v["_medidas"]))
    assert not publicas["servicio"]["columnas"][0]["disponible"]
    assert "medida" not in json.dumps(publicas), "los nombres de medida no salen al navegador"
    # Cancelaciones y devoluciones por motivo
    mdm = {**md, "temporadas": [{"codigo": "F26", "comparar": "F25"}, {"codigo": "S27"}], "fechaMaxima": "2026-12-07"}
    dax = b2b.dax_informe("motivos", {"tipo": "devolucion", "temporada": "F26"}, mdm)
    assert "TREATAS( { \"F25\" }, 'LOL_PBISEASON'[Code] )" in dax and "GROUPBY( conNombre, [motivo]" in dax, dax
    assert "'LOL_PBICREDITNOTESSALES'[RMAMotiveCod] = \"1\", \"Deferencia comercial\"" in dax, dax
    assert "-SUM( 'LOL_PBICREDITNOTESSALES'[NetAmt_EUR] )" in dax
    dax = b2b.dax_informe("motivos", {"tipo": "cancelacion", "temporada": "F26", "total": True, "muestrario": "sin"}, mdm)
    assert "SUM( 'VentasIncidencias'[ImporteNetoML] )" in dax and "\"pedido\", CALCULATE( CALCULATE( SUM( 'LOL_PBIB2BSALESORDER'[LineTotal_Num] )" in dax, dax
    assert "<> \"Agents\"" in dax
    dax = b2b.dax_informe("motivos", {"tipo": "cancelacion", "temporada": "F26", "motivo": 'A"B', "nivel": cli}, mdm)
    assert "TREATAS( { \"A\"\"B\" }, 'VentasIncidencias'[IncidenciaMotivo] )" in dax and "'LOL_PBICLIENTES'[RazonSocial]," in dax, dax
    dax = b2b.dax_informe("motivos", {"tipo": "devolucion", "temporada": "F26", "motivo": "Calidad", "nivel": "documento"}, mdm)
    assert "'LOL_PBICREDITNOTESSALES'[DocNum]," in dax and "\"pedido\"" not in dax, dax
    sin_comparable = b2b.dax_informe("motivos", {"tipo": "cancelacion", "temporada": "S27", "total": True}, mdm)
    assert "\"comparada\", BLANK()" in sin_comparable, sin_comparable
    for malo in (
        {"tipo": "abono", "temporada": "F26"},
        {"tipo": "cancelacion"},
        {"tipo": "cancelacion", "temporada": "F26", "nivel": cli},
        {"tipo": "cancelacion", "temporada": "F26", "nivel": "documento"},
        {"tipo": "cancelacion", "temporada": "F26", "motivo": 3},
        {"tipo": "cancelacion", "temporada": "F26", "motivo": "x", "nivel": {"tabla": "LOL_PBIB2BSALESORDER", "columna": "ImporteBruto"}},
    ):
        _debe_fallar(b2b.dax_informe, "motivos", malo, mdm)
    # Facturado y abierto por calendario (informes_b2b_facturacion.py)
    import informes_b2b_facturacion as fb
    from datetime import date as _date

    assert fb.edate_menos_un_ano(_date(2028, 2, 29)) == _date(2027, 2, 28)
    pe = fb.periodos(_date(2026, 12, 8))
    assert (pe.ini_mes, pe.fin_mes, pe.ini_mes_ant, pe.hasta_ant, pe.ini_ano_ant) == (
        _date(2026, 12, 1), _date(2026, 12, 31), _date(2025, 12, 1), _date(2025, 12, 8), _date(2025, 1, 1))
    assert fb.hasta_por_defecto({"fechaMaxima": "2026-12-05"}, _date(2026, 12, 9)) == "2026-12-05"
    assert fb.hasta_por_defecto({"fechaMaxima": "2027-01-01"}, _date(2026, 12, 9)) == "2026-12-09"
    dax = b2b.dax_informe("facturacion", {"modo": "resumen", "hasta": "2026-12-08", "muestrario": "sin"}, mdm)
    assert "\"netoMes\", CALCULATE( ( SUM( 'LOL_PBIINVOICESSALES'[LineTotal_LC] ) - SUM( 'LOL_PBICREDITNOTESSALES'[LineTotal_LC] ) ), DATESBETWEEN( 'Calendario'[Date], DATE(2026, 12, 1), DATE(2026, 12, 8) ) )" in dax, dax
    assert "DATESBETWEEN( 'Calendario'[Date], DATE(2025, 12, 1), DATE(2025, 12, 8) )" in dax and "DATE(2025, 1, 1)" in dax, dax
    assert "'LOL_PBIINVOICESSALES'[DocStatus] = \"O\", REMOVEFILTERS( 'Calendario' )" in dax and "<> \"Agents\"" in dax, dax
    assert "[Pendiente Servir], 'LOL_PBIB2BSALESORDER'[LineStatus] = \"O\"" in dax and "[Pendiente Facturar]" not in dax, dax
    assert "TREATAS( _lineas, 'LOL_PBISALESDELIVERY'[KAlbaranBase] )" in dax and "NOT ISBLANK( 'LOL_PBISALESDELIVERY'[KAlbaranBase] )" in dax, dax
    assert "LOL_PBISEASON" not in dax, "sin temporada no se filtra por temporada"
    dax = b2b.dax_informe("facturacion", {"modo": "resumen", "hasta": "2026-12-08", "temporada": "F26"}, mdm)
    assert "TREATAS( { \"F26\" }, 'LOL_PBISEASON'[Code] )" in dax, dax
    assert "DATE(2026, 12, 7)" in b2b.dax_informe("facturacion", {"modo": "resumen", "temporada": ""}, mdm), "hasta por defecto: fechaMaxima"
    dax = b2b.dax_informe("facturacion", {"modo": "niveles", "hasta": "2026-12-08", "nivel": cli, "limite": 20}, mdm)
    assert dax.startswith("EVALUATE\nTOPN( 20,") and "'LOL_PBICLIENTES'[RazonSocial]," in dax and "facturasAbiertas" not in dax, dax
    dax = b2b.dax_informe("facturacion", {"modo": "meses", "hasta": "2026-12-08"}, mdm)
    assert "DATESBETWEEN( 'Calendario'[Date], DATE(2025, 1, 1), DATE(2026, 12, 31) )" in dax and "GROUPBY( ADDCOLUMNS( _pend" in dax, dax
    for tipo, marca in (("mes", "\"Abono\""), ("abiertas", "\"Vencida\""), ("albaranes", "\"Sin facturar\"")):
        dax = b2b.dax_informe("facturacion", {"modo": "documentos", "tipo": tipo, "hasta": "2026-12-08", "limite": 50}, mdm)
        assert dax.startswith("EVALUATE\n") and dax.count("EVALUATE") == 1 and marca in dax and "TOPN( 50," in dax, dax
    for malo in (
        {"modo": "otro"},
        {"modo": "resumen", "hasta": "08/12/2026"},
        {"modo": "resumen", "hasta": "2026-12-08\" )"},
        {"modo": "resumen", "temporada": "X99"},
        {"modo": "niveles"},
        {"modo": "resumen", "nivel": cli},
        {"modo": "niveles", "nivel": {"tabla": "LOL_PBIB2BSALESORDER", "columna": "ImporteBruto"}},
        {"modo": "documentos"},
        {"modo": "documentos", "tipo": "todo"},
        {"modo": "resumen", "tipo": "mes"},
        {"modo": "documentos", "tipo": "mes", "limite": 501},
        {"modo": "resumen", "desde": "2026-01-01"},
        {"modo": "resumen", "muestrario": "todo"},
    ):
        _debe_fallar(b2b.dax_informe, "facturacion", malo, mdm)

    dax = b2b.dax_informe("pedido", {"pedido": "  4123 "}, mdm)
    assert "'LOL_PBIB2BSALESORDER'[DocNum] = \"4123\"" in dax and "Fecha Fin pedido venta" in dax, dax
    for malo in ({}, {"pedido": "12a"}, {"pedido": True}, {"pedido": "1\" || 1"}):
        _debe_fallar(b2b.dax_informe, "pedido", malo, mdm)

    print("OK · B2B (plantillas y validacion)")


def prueba_transport() -> None:
    import informes_transport as tr

    inv = {
        tr.T_ENVIOS: {"columnas": [{"nombre": c} for c in (
            *tr.DETALLE.values(), "estado_grupo", "segmento", "transportista_norm", "pais_destino",
            "ciudad_destino_limpia", "Tramo Tiempo", "Tramo Orden")]},
        tr.T_ORIGEN: {"columnas": [{"nombre": "TipoOrigen"}]},
        tr.T_CALENDARIO: {"columnas": [{"nombre": "Date"}, {"nombre": "AñoMes"}]},
        tr.T_ALMACEN: {"columnas": [{"nombre": c} for c in tr.COLUMNAS_ALMACEN]},
    }

    def consultar(dax: str) -> list[dict]:
        if "INFO.VIEW.MEASURES" in dax:
            return [{"[Nombre]": m} for m in tr.RESUMEN.values() if m != "Clientes Unicos"]
        if "MIN(" in dax:
            return [{"[minima]": "2025-09-04T00:00:00", "[maxima]": "2026-12-07T20:41:00"}]
        if "FechaLog20" in dax:
            return [{"[maxima]": "2026-10-19T10:54:08"}]
        if "TipoOrigen" in dax:
            return [{"LOL_PBIPICKINGORIGEN[TipoOrigen]": None}, {"LOL_PBIPICKINGORIGEN[TipoOrigen]": "Reposicion"}]
        return [{"x[segmento]": "B2C"}, {"x[segmento]": "B2B"}]

    md = tr.construir_metadatos(inv, consultar)
    pub = tr.publico(md)
    assert pub["fechaMaxima"] == "2026-12-07" and pub["fechaMinima"] == "2025-09-04", pub
    assert pub["opcionesFiltros"]["origen"] == ["Reposicion", ""], pub["opcionesFiltros"]
    assert set(pub["dimensiones"]) == set(tr.DIMENSIONES), pub["dimensiones"]
    assert any("Clientes Unicos" in a for a in pub["avisos"]) and "_medidas" not in pub

    base = {"desde": "2026-10-08", "hasta": "2026-12-08"}
    dax = tr.dax_resumen({**base, "filtros": {"origen": ["", "Reposicion"], "segmento": ["B2B"]}}, md)
    assert "DATESBETWEEN( 'Calendario'[Date], DATE(2026, 10, 8), DATE(2026, 12, 8) )" in dax, dax
    assert "TREATAS( { BLANK(), \"Reposicion\" }, 'LOL_PBIPICKINGORIGEN'[TipoOrigen] )" in dax, dax
    assert "[% A Tiempo]" in dax and "\"clientes\", BLANK()" in dax, dax

    dax = tr.dax_agrupado({**base, "por": ["tramo", "estado"], "limite": 50}, md)
    assert "'LOL_TRANSPORT_TRACKING'[Tramo Orden]" in dax and "TOPN(\n  50," in dax, dax
    dax = tr.dax_envios({**base, "buscar": 'MODA "SL"', "orden": "lentos"}, md)
    assert "CONTAINSSTRING( 'LOL_TRANSPORT_TRACKING'[cliente], \"MODA \"\"SL\"\"\" )" in dax, dax
    assert "RELATED( 'LOL_PBIPICKINGORIGEN'[TipoOrigen] )" in dax and "[diasLaborables], DESC" in dax, dax
    # Sin la columna Pedidos en el modelo no se pide ni se busca por ella.
    assert md["_pedidos"] is False and "Pedidos" not in dax, dax
    inv_p = {**inv, tr.T_ORIGEN: {"columnas": [{"nombre": "TipoOrigen"}, {"nombre": "Pedidos"}]}}
    md_p = tr.construir_metadatos(inv_p, consultar)
    dax = tr.dax_envios({**base, "buscar": "264000001"}, md_p)
    assert "\"pedidos\", RELATED( 'LOL_PBIPICKINGORIGEN'[Pedidos] )" in dax, dax
    assert "CONTAINSSTRING( RELATED( 'LOL_PBIPICKINGORIGEN'[Pedidos] ), \"264000001\" )" in dax, dax
    assert "_pedidos" not in tr.publico(md_p), tr.publico(md_p)
    assert md["_urlTracking"] is False and "urlTracking" not in dax, dax
    inv_u = {**inv, tr.T_ALBARANES: {"columnas": [{"nombre": "DocNum"}, {"nombre": "U_GSP_LOLURLTRACK"}]}}
    dax = tr.dax_envios(base, tr.construir_metadatos(inv_u, consultar))
    assert "\"urlTracking\", VAR _albaran = [albaran]" in dax and "'LOL_PBISALESDELIVERY'[DocNum] = _albaran" in dax, dax
    assert dax.startswith("EVALUATE\nADDCOLUMNS(\n  TOPN(") and dax.endswith("[lanzamiento] DESC"), dax

    # El ciclo: hitos en orden, el pedido sin hora y el tope por tramo.
    assert pub["fechaMaximaAlmacen"] == "2026-10-19" and pub["ciclo"] is True, pub
    assert [t["clave"] for t in pub["tramos"]][:4] == ["cartera", "preparacion", "espera", "transporte"]
    dax = tr.dax_ciclo(base, md)
    assert dax.startswith("DEFINE\n") and "ROW(" in dax and '"d10", [_d10]' in dax, dax
    assert "[@pedido] <= TRUNC( [@lanzado] )" in dax and "[@salida] <= [@entrega]" in dax, dax
    assert "DATEDIFF( [@preparado], [@salida], DAY ) <= 60" in dax, dax
    assert "DATEDIFF( [@pedido], [@lanzado], DAY )" not in dax, dax
    assert "'LOL_TRANSPORT_TRACKING'[fecha_recogido]" in dax and "RELATED( 'LOL_PBITIMEWHS'[FechaLog40] )" in dax, dax
    dax = tr.dax_ciclo({**base, "por": "segmento"}, md)
    assert "SUMMARIZECOLUMNS(\n  'LOL_TRANSPORT_TRACKING'[segmento]" in dax and "[_d0]" not in dax, dax
    _debe_fallar(tr.dax_ciclo, {**base, "por": "ciudad"}, md, contiene="'por'")
    sin_almacen = {**md, "ciclo": False}
    _debe_fallar(tr.dax_ciclo, base, sin_almacen, contiene="almacén")

    dax = tr.dax_transportistas({**base, "por": "mes"}, md)
    assert "'LOL_TRANSPORT_TRACKING'[transportista_norm],\n  'Calendario'[AñoMes]" in dax, dax
    assert '"esperaMediana", [_esperaMediana]' in dax and "[% A Tiempo]" in dax, dax
    assert "esperaMediana" not in tr.dax_transportistas(base, sin_almacen), "sin almacén no hay espera"
    _debe_fallar(tr.dax_transportistas, {**base, "por": "transportista"}, md, contiene="distinta")

    _debe_fallar(tr.dax_resumen, {"desde": "2026-12-09", "hasta": "2026-12-08"}, md, contiene="posterior")
    _debe_fallar(tr.dax_resumen, {"desde": "2020-01-01", "hasta": "2026-12-08"}, md, contiene="800")
    _debe_fallar(tr.dax_resumen, {**base, "filtros": {"estado_norm": ["x"]}}, md, contiene="filtrar")
    _debe_fallar(tr.dax_resumen, {**base, "filtros": {"segmento": [1]}}, md)
    _debe_fallar(tr.dax_agrupado, {**base, "por": ["cliente"]}, md, contiene="agrupar")
    _debe_fallar(tr.dax_agrupado, {**base, "por": ["mes", "mes"]}, md)
    _debe_fallar(tr.dax_agrupado, {**base, "por": ["mes"], "limite": 5000}, md)
    _debe_fallar(tr.dax_envios, {**base, "orden": "DROP"}, md)
    _debe_fallar(tr.dax_envios, {**base, "buscar": "x" * 500}, md)
    try:
        tr.dax_informe("borrar", base, md)
    except LookupError:
        pass
    else:
        raise AssertionError("informe desconocido")
    print("OK · transport")


def prueba_serviceplan() -> None:
    import informes_serviceplan as sp

    inv = {sp.T: {"columnas": [{"nombre": x} for x in {
        *(col for col, _, _ in sp.FILTROS.values()),
        *(x for cols, _, _ in sp.DIMENSIONES.values() for x in cols),
        *(x for par in sp.BASE.values() for x in par),
        *sp.LINEA.values(),
    }]}}

    def consultar(dax: str) -> list[dict]:
        if "entregaMin" in dax:
            return [{"[entregaMin]": "2024-04-17T00:00:00", "[entregaMax]": "2027-12-10T00:00:00", "[lineas]": 10}]
        if "[Temporada]" in dax:
            return [
                {"LOL_PLANMATERIAL[Temporada]": "F27", "[pendiente]": 10.0, "[lineas]": 1},
                {"LOL_PLANMATERIAL[Temporada]": "S27", "[pendiente]": 99.0, "[lineas]": 9},
                {"LOL_PLANMATERIAL[Temporada]": "000", "[pendiente]": 500.0, "[lineas]": 1},
            ]
        return [{"x": "a", "[pendiente]": 1.0, "[lineas]": 1}]

    md = sp.construir_metadatos(inv, consultar)
    pub = sp.publico(md)
    assert pub["temporadaActual"] == "S27" and pub["entregaMaxima"] == "2027-12-10", pub
    assert set(pub["dimensiones"]) == set(sp.DIMENSIONES) and "_hay" not in pub, pub

    dax = sp.dax_informe("resumen", {"filtros": {"temporada": ["S27"], "semana": [3]}, "muestrario": "sin"}, md)
    assert "TREATAS( { \"S27\" }, 'LOL_PLANMATERIAL'[Temporada] )" in dax and "TREATAS( { 3 }, 'LOL_PLANMATERIAL'[Semana Entrega] )" in dax, dax
    assert "NOT 'LOL_PLANMATERIAL'[Almacén] IN { \"4-C002L\", \"4-C402L\" }" in dax, dax
    assert "'LOL_PLANMATERIAL'[Fecha disponibilidad (línea del articulo)] <= 'LOL_PLANMATERIAL'[Fecha Fin pedido venta] - 4" in dax, dax
    assert "SUM( 'LOL_PLANMATERIAL'[AssignTransitLineTotal] )" in dax and "\"faltas\", [pendiente] - ( [picking] + [asignado] + [transito] )" in dax, dax
    dax = sp.dax_informe("resumen", {"medida": "unidades"}, md)
    assert "SUM( 'LOL_PLANMATERIAL'[Unidades asignadas Transito] )" in dax and "AssignTransitLineTotal" not in dax, dax
    dax = sp.dax_informe("agrupado", {"nivel": "pedido", "padres": [{"nivel": "cliente", "valor": 'A"B'}, {"nivel": "fechaFin", "valor": "2027-01-30T00:00:00"}], "limite": 7}, md)
    assert "TREATAS( { \"A\"\"B\" }, 'LOL_PLANMATERIAL'[CardName] )" in dax and "TREATAS( { DATE(2027, 1, 30) }, 'LOL_PLANMATERIAL'[Fecha Fin pedido venta] )" in dax, dax
    assert dax.startswith("EVALUATE\nTOPN( 7,") and "'LOL_PLANMATERIAL'[Nº Pedido Ventas]," in dax, dax
    dax = sp.dax_informe("lineas", {"padres": [{"nivel": "pedido", "valor": "264021606"}], "entregaDesde": "2027-01-01", "buscar": "corte"}, md)
    assert "TREATAS( { 264021606 }, 'LOL_PLANMATERIAL'[Nº Pedido Ventas] )" in dax and ">= DATE(2027, 1, 1)" in dax and "CONTAINSSTRING" in dax, dax
    for nombre, malo in (
        ("resumen", {"medida": "euros"}),
        ("resumen", {"filtros": {"cliente": ["x"]}}),
        ("resumen", {"filtros": {"semana": ["tres"]}}),
        ("resumen", {"muestrario": "todo"}),
        ("resumen", {"entregaDesde": "2027-02-01", "entregaHasta": "2027-01-01"}),
        ("agrupado", {"nivel": "Nº Pedido Ventas"}),
        ("agrupado", {"nivel": "cliente", "padres": [{"nivel": "x", "valor": 1}]}),
        ("agrupado", {"nivel": "cliente", "padres": [{"nivel": "fechaFin", "valor": "mañana"}]}),
        ("lineas", {}),
        ("agrupado", {"nivel": "pedido", "padres": [{"nivel": "modeloColor", "valor": "LS27"}]}),
    ):
        _debe_fallar(sp.dax_informe, nombre, malo, md)
    dax = sp.dax_informe("agrupado", {"nivel": "pedido", "padres": [{"nivel": "modeloColor", "valor": ["LS27", "000 - NEGRO"]}]}, md)
    assert "TREATAS( { \"LS27\" }, 'LOL_PLANMATERIAL'[Ref. Modelo] )" in dax and "TREATAS( { \"000 - NEGRO\" }, 'LOL_PLANMATERIAL'[Color] )" in dax, dax
    print("OK · plan de servicio")


def prueba_compras() -> None:
    import informes_compras as cp

    columnas: dict[str, set[str]] = {}
    for t, col, _ in cp.FILTROS.values():
        columnas.setdefault(t, set()).add(col)
    for cols, _ in cp.DIMENSIONES.values():
        for t, col in cols:
            columnas.setdefault(t, set()).add(col)
    inv = {t: {"columnas": [{"nombre": x} for x in cols]} for t, cols in columnas.items()}

    def consultar(dax: str) -> list[dict]:
        if '"desde"' in dax:
            return [{"[desde]": "2024-04-17T00:00:00", "[hasta]": "2027-03-22T00:00:00", "[lineas]": 10}]
        if "MktDoc_Row_GSP_SEASON" in dax:
            return [
                {"LOL_PBIPURCHASEORDERS[MktDoc_Row_GSP_SEASON]": "F27", "[unidades]": 10, "[pendiente]": 5.0},
                {"LOL_PBIPURCHASEORDERS[MktDoc_Row_GSP_SEASON]": "S27", "[unidades]": 99, "[pendiente]": 90.0},
                {"LOL_PBIPURCHASEORDERS[MktDoc_Row_GSP_SEASON]": "000", "[unidades]": 500, "[pendiente]": 500.0},
                {"LOL_PBIPURCHASEORDERS[MktDoc_Row_GSP_SEASON]": None, "[unidades]": 1, "[pendiente]": 1.0},
            ]
        return [{"x": "a", "[unidades]": 1, "[pendiente]": 1.0}]

    md = cp.construir_metadatos(inv, consultar)
    pub = cp.publico(md)
    assert pub["temporadaActual"] == "S27" and pub["recepcionMaxima"] == "2027-03-22", pub
    assert set(pub["dimensiones"]) == set(cp.DIMENSIONES) and set(pub["filtros"]) == set(cp.FILTROS), pub
    assert pub["opcionesFiltros"]["temporada"][-1]["valor"] == "", pub

    dax = cp.dax_informe("resumen", {"filtros": {"temporada": ["S27", ""]}, "recepcionDesde": "2026-12-01", "buscar": 'A"B'}, md)
    assert "'LOL_PBIPURCHASEORDERS'[MktDoc_Row_GSP_SEASON] IN { \"S27\" } || ( ISBLANK( 'LOL_PBIPURCHASEORDERS'[MktDoc_Row_GSP_SEASON] )" in dax, dax
    assert ">= DATE(2026, 12, 1)" in dax and "CONTAINSSTRING( 'LOL_PBIPURCHASEHEADER'[PedidoTexto], \"A\"\"B\" )" in dax, dax
    assert "[Unidades en el almacen]" in dax and "[Pedidos sin cajas]" in dax and "'LOL_PBIPURCHASEORDERS'[FechaRecepcion] < TODAY()" in dax, dax
    dax = cp.dax_informe("agrupado", {"nivel": "pedido", "padres": [{"nivel": "proveedor", "valor": "X"}], "limite": 9}, md)
    assert dax.startswith("EVALUATE\nTOPN( 9,") and "[Albarán de entrada]" in dax and "'LOL_PBIPURCHASEHEADER'[Proveedor] IN { \"X\" }" in dax, dax
    dax = cp.dax_informe("agrupado", {"nivel": "modelo", "padres": [{"nivel": "semana", "valor": "202652"}]}, md)
    assert "'Calendario'[AñoSemanaKey] IN { 202652 }" in dax and "[Albarán de entrada]" not in dax, dax
    dax = cp.dax_informe("calendario", {"eje": "mes"}, md)
    # Abiertas sin entrada: lo que ya tiene entrada en origen es tránsito (lo cuenta Stock).
    abiertas = cp.dax_informe("abiertas", {"por": "modeloColor", "limite": 50}, md)
    assert '[LineStatus] = "O"' in abiertas and "ISEMPTY( FILTER( RELATEDTABLE( 'LOL_PBIPURCHASEGOODRECEIPT' )" in abiertas, abiertas
    assert "TOPN( 50," in abiertas and "ORDER BY [sinEntrada] DESC" in abiertas and "Codigo_de_color" in abiertas, abiertas
    assert "WEEKDAY(" in cp.dax_informe("abiertas", {"por": "semana"}, md)
    _debe_fallar(cp.dax_abiertas, {"por": "mes"}, md, contiene="por")
    assert "'Calendario'[AñoMesKey]" in dax and "ORDER BY" in dax, dax
    dax = cp.dax_informe("plazos", {"nivel": "proveedor"}, md)
    assert "GROUPBY(" in dax and "RELATED( 'LOL_PBIPURCHASEHEADER'[Proveedor] )" in dax and "'LOL_PBISTOCKTRANSFERREAL'[FechaTraslado]" in dax, dax
    assert '"Total"' in cp.dax_informe("plazos", {}, md)
    dax = cp.dax_informe("tiemposRmt", {}, md)
    assert "'LOL_PBISTOCKTRANSFERSTATUS'[Fecha30MercanciaLlegada]" in dax and '"d20a100"' in dax, dax
    assert "RMTCodigo" in cp.dax_informe("rmt", {}, md)
    for modo in cp.MODOS_PEDIDO:
        dax = cp.dax_informe("pedido", {"pedido": " 15338 ", "modo": modo}, md)
        assert '"15338"' in dax, (modo, dax)
    for nombre, malo in (
        ("resumen", {"filtros": {"cliente": ["x"]}}),
        ("resumen", {"recepcionDesde": "2027-02-01", "recepcionHasta": "2027-01-01"}),
        ("agrupado", {"nivel": "albaran"}),
        ("agrupado", {"nivel": "proveedor", "padres": [{"nivel": "pedido", "valor": "12a"}]}),
        ("calendario", {"eje": "dia"}),
        ("plazos", {"nivel": "pedido"}),
        ("pedido", {"pedido": "1 OR 1"}),
        ("pedido", {"pedido": "1", "modo": "todo"}),
        ("pedido", {}),
    ):
        _debe_fallar(cp.dax_informe, nombre, malo, md)
    print("OK · compras")


def prueba_finanzas() -> None:
    import informes_finanzas as fz

    inv = {
        fz.T_APUNTES: {"columnas": [{"nombre": c} for c, _ in fz.FILTROS.values()]},
        fz.T_PLAN: {"columnas": [{"nombre": "NIVEL_3"}]},
        fz.T_CANALES: {"columnas": [{"nombre": "Nombre de centro de coste"}]},
    }
    plan = {
        5: [("A) RESULTADO DE EXPLOTACIÓN", 211), ("01. Importe neto", 2), ("B) RESULTADO FINANCIERO", 364), ("C) RESULTADO ANTES", 365), ("D) RESULTADO DEL EJERCICIO", 414)],
        7: [("VENTAS", 1), ("MARGEN BRUTO", 39), ("TOTAL GASTOS DE EXPLOTACIÓN", 106)],
    }

    def consultar(dax: str) -> list[dict]:
        if '"desde"' in dax:
            return [{"[desde]": "2023-01-01T00:00:00", "[hasta]": "2026-08-14T00:00:00", "[apuntes]": 5}]
        if "GROUPBY" in dax:
            codigo = next(c for c in (4, 5, 6, 7) if f"= {c}" in dax)
            return [{"LOL_PBIFINANCIALMODEL[NIVEL_3]": n, "[orden]": o, "[ordenN3]": 0, "[cuentas]": 1} for n, o in plan.get(codigo, [])]
        return [{"LOL_PBIFINANCIALENTRIES[DistributionRuleCode1]": "TP", "[apuntes]": 3, "[nombre]": "TIENDAS"}, {"x": None, "[apuntes]": 9}]

    md = fz.construir_metadatos(inv, consultar)
    pub = fz.publico(md)
    assert pub["fechaMaxima"] == "2026-08-14" and set(pub["estados"]) == {"pyg", "gestion"}, pub
    assert [s["clave"] for s in pub["estados"]["pyg"]["subtotales"]] == ["A", "B", "C", "D"], pub
    assert pub["estados"]["gestion"]["subtotales"][2]["mas"] == ["MB", "TG"], pub
    assert pub["opcionesFiltros"]["canal"][0] == {"valor": "TP", "nombre": "TIENDAS", "apuntes": 3}, pub
    assert fz.rango_anterior(date(2024, 2, 29), date(2024, 3, 31)) == (date(2023, 2, 28), date(2023, 3, 31))

    base = {"desde": "2026-01-01", "hasta": "2026-08-14"}
    dax = fz.dax_informe("cuenta", {**base, "filtros": {"canal": ["TP", ""]}}, md)
    assert "TREATAS( { 5 }, 'LOL_PBIFINANCIALMODEL'[CODIGO_MODELO] )" in dax and 'IN { "-2", "-3" }' in dax, dax
    assert "DATE(2025, 1, 1), DATE(2025, 8, 14)" in dax and '[DistributionRuleCode1] IN { "TP", "" } || ISBLANK(' in dax, dax
    assert "CTL099" not in dax, dax
    dax = fz.dax_informe("cuenta", {**base, "estado": "gestion", "por": "mes"}, md)
    assert "NOT ( 'LOL_PBIFINANCIALENTRIES'[DistributionRuleCode2] IN { \"\", \"CTL099\" } || ISBLANK(" in dax and "DATEADD(" in dax, dax
    assert "CTL099" not in fz.dax_informe("cuenta", {**base, "estado": "gestion", "gestion": False}, md)
    dax = fz.dax_informe("cuenta", {**base, "nivel": 5, "padres": {"n3": 'a"b', "n4": "621"}}, md)
    assert "TREATAS( { \"a\"\"b\" }, 'LOL_PBIFINANCIALMODEL'[NIVEL_3] )" in dax and "'LOL_PBIFINANCIALMODEL'[Nivel5_Limpio]" in dax, dax
    for malo in (
        {},
        {**base, "estado": "balance"},
        {**base, "hasta": "2025-01-01"},
        {"desde": "2020-01-01", "hasta": "2026-01-01"},
        {**base, "filtros": {"cuenta": ["x"]}},
        {**base, "filtros": {"canal": "TP"}},
        {**base, "nivel": 4},
        {**base, "nivel": 4, "padres": {"n3": "x"}, "por": "canal"},
        {**base, "por": "dia"},
        {**base, "gestion": "si"},
    ):
        _debe_fallar(fz.dax_informe, "cuenta", malo, md)
    assert set(pub["balances"]) == {"balance", "operativo"}, pub
    dax = fz.dax_informe("balance", {"estado": "operativo", "fecha": "2026-08-14", "comparar": "2025-12-31"}, md)
    assert "TREATAS( { 6 }, 'LOL_PBIFINANCIALMODEL'[CODIGO_MODELO] )" in dax and "<= DATE(2025, 12, 31)" in dax and "[anterior]" in dax, dax
    assert "SUM( 'LOL_PBIFINANCIALENTRIES'[DebitLC] ) - SUM( 'LOL_PBIFINANCIALENTRIES'[CreditLC] )" in dax, dax
    dax = fz.dax_informe("balance", {"fecha": "2026-08-14", "nivel": 4, "padres": {"n3": "II. Existencias"}}, md)
    assert "TREATAS( { 4 }," in dax and "'LOL_PBIFINANCIALMODEL'[NIVEL_4]" in dax and "[anterior]" not in dax, dax
    dax = fz.dax_informe("balanceMeses", {"fecha": "2026-08-14", "desde": "2025-08-01"}, md)
    assert "DATESBETWEEN( 'Calendario'[Date], DATE(2025, 8, 1), DATE(2026, 8, 14) )" in dax, dax
    for nombre, malo in (
        ("balance", {}),
        ("balance", {"estado": "pyg", "fecha": "2026-01-01"}),
        ("balance", {"fecha": "2026-01-01", "nivel": 5, "padres": {"n3": "x"}}),
        ("balanceMeses", {"fecha": "2026-01-01", "desde": "2023-01-01"}),
        ("balanceMeses", {"fecha": "2026-01-01", "desde": "2026-02-01"}),
    ):
        _debe_fallar(fz.dax_informe, nombre, malo, md)
    print("OK · finanzas")


def prueba_stock() -> None:
    import informes_stock as st

    inv = {st.T_STOCK: {"columnas": []}, st.T_ITEM: {"columnas": []}, st.T_ALMACEN: {"columnas": []}}

    def consultar(dax: str) -> list[dict]:
        if "SELECTCOLUMNS( 'LOL_PBITIENDAS'" in dax:
            return [
                {"[codigo]": "4-T034L", "[nombre]": "Lola - LC MADRID Serrano", "[tipo]": "TIENDA", "[territorio]": "CENTRO", "[am]": "AM - LOLA R. C."},
                {"[codigo]": "4-E041L", "[nombre]": "Lola - ECI BARCELONA Diagonal MUJER", "[tipo]": "CORNER", "[territorio]": "CATALUÑA", "[am]": "AM - BEATRIZ C."},
                {"[codigo]": "4-C003L", "[nombre]": "Lola - B2C RMT", "[tipo]": "RMT"},
                {"[codigo]": "4-C401T", "[nombre]": "Lola - B2B Tránsito a DC", "[tipo]": "DC"},
                {"[codigo]": "4-C099L", "[nombre]": "Lola - Taras RMT", "[tipo]": "RMT"},
                {"[codigo]": "4-D001L", "[nombre]": "Lola - Depósito Barcelona", "[tipo]": None},
            ]
        if "SUMMARIZECOLUMNS( 'LOL_PBISTOCK'[WhsCode]" in dax:
            return [{"LOL_PBISTOCK[WhsCode]": c, "[u]": 10} for c in ("4-T034L", "4-T034T", "4-C003L", "4-X999L")]
        if "'LOL_PBITIENDAS'[TipoTienda]" in dax:
            return [
                {"LOL_PBISTOCK[temporada]": "F26", "LOL_PBITIENDAS[TipoTienda]": "TIENDA", "[u]": 900},
                {"LOL_PBISTOCK[temporada]": "S27", "LOL_PBITIENDAS[TipoTienda]": "TIENDA", "[u]": 100},
                {"LOL_PBISTOCK[temporada]": "S27", "LOL_PBITIENDAS[TipoTienda]": "DC", "[u]": 99999},
            ]
        if "[temporada]" in dax:
            return [{"x[temporada]": t} for t in ("F25", "000", "S27", "F26", "S26")]
        return [{"x[Categoria]": "Prenda"}, {"x[Categoria]": "Generico"}]

    md = st.construir_metadatos(inv, consultar)
    grupos = {a["codigo"]: a["grupo"] for a in md["almacenes"]}
    assert grupos == {
        "4-T034L": "tiendas", "4-T034T": "transitoTienda", "4-E041L": "corners", "4-C003L": "rmt",
        "4-C401T": "transito", "4-C099L": "taras", "4-D001L": "depositos", "4-X999L": "otros",
    }, grupos
    transito = next(a for a in md["almacenes"] if a["codigo"] == "4-T034T")
    assert transito["tiendaDe"] == "4-T034L" and transito["nombre"] == "Tránsito a LC MADRID Serrano", transito
    assert md["temporadaActual"] == "F26", md["temporadaActual"]
    assert md["opcionesFiltros"]["temporada"] == ["S27", "F26", "S26", "F25", "000"], md["opcionesFiltros"]["temporada"]
    assert md["opcionesFiltros"]["territorio"] == ["CATALUÑA", "CENTRO"] and md["reposicion"] == ["4-C003L"], md

    # El texto numérico se lee con coma: VALUE("49.950000") en es-ES da 49 950 000.
    dax = st.dax_resumen({}, md)
    assert 'VALUE( SUBSTITUTE( _t, ".", "," ) )' in dax and '<> "Generico"' in dax, dax
    assert '<> "Generico"' not in st.dax_resumen({"genericos": True}, md)

    # Territorio: sus tiendas y sus tránsitos; cruzado con grupo, la intersección.
    dax = st.dax_resumen({"filtros": {"territorio": ["CENTRO"]}}, md)
    assert "TREATAS( { \"4-T034L\", \"4-T034T\" }, 'LOL_PBISTOCK'[WhsCode] )" in dax, dax
    dax = st.dax_resumen({"filtros": {"territorio": ["CENTRO"], "grupo": ["tiendas"], "temporada": ["F26"]}}, md)
    assert "TREATAS( { \"4-T034L\" }, 'LOL_PBISTOCK'[WhsCode] )" in dax and "'LOL_PBISTOCK'[temporada]" in dax, dax

    dax = st.dax_agrupado({"por": ["temporada", "almacen"], "limite": 20}, md)
    assert "TOPN(\n  20," in dax and "'LOL_PBISTOCK'[temporada],\n    'LOL_PBISTOCK'[WhsCode]" in dax, dax
    dax = st.dax_modelos({"filtros": {"almacen": ["4-T034L"]}, "orden": "valor"}, md)
    assert "[valor], DESC" in dax and "URL_imagen_producto" in dax, dax

    dax = st.dax_reposicion({"almacen": "4-T034L", "filtros": {"territorio": ["CATALUÑA"], "temporada": ["F26"]}}, md)
    assert "TREATAS( { \"4-T034L\" }" in dax and "TREATAS( { \"4-C003L\" }" in dax, dax
    assert "CATALU" not in dax and "NOT ( 'LOL_PBISTOCK'[ItemCode] IN _skus )" in dax and "tallasFaltan" in dax, dax
    dax = st.dax_reposicion({"almacen": "4-E041L", "tipo": "ausentes"}, md)
    assert "NOT ( ( 'LOL_PBIMODELITEM'[Referencia_modelo], 'LOL_PBIMODELITEM'[Codigo_de_color] ) IN _modelos )" in dax, dax

    _debe_fallar(st.dax_reposicion, {"almacen": "4-C003L"}, md, contiene="tienda")
    _debe_fallar(st.dax_resumen, {"filtros": {"grupo": ["luna"]}}, md, contiene="grupo")
    _debe_fallar(st.dax_resumen, {"filtros": {"almacen": ["9-Z"]}}, md, contiene="almacén")
    _debe_fallar(st.dax_agrupado, {"por": ["tienda"]}, md, contiene="agrupar")

    # Almacenes centrales: el mismo canal en RMT (0/1) y en DC (4/5).
    assert st.central_de("4-C403L") == {"sitio": "DC", "canal": 3, "nombreCanal": "B2C", "clase": "fisico"}
    assert st.central_de("4-C500T")["canal"] == 100 and st.central_de("4-C500T")["sitio"] == "DC"
    assert st.central_de("4-C100L")["sitio"] == "RMT" and st.central_de("4-C041L")["sitio"] == "Cardedeu"
    assert st.central_de("4-T034L") is None and st.central_de("4-C203L") is None
    perfiles = {p["clave"]: p["almacenes"] for p in md["perfiles"]}
    assert perfiles["retail"] == ["4-C003L"] and perfiles["b2b"] == ["4-C401T"], perfiles
    assert set(perfiles["logistica"]) == {"4-C003L", "4-C401T", "4-C099L"}, perfiles

    dax = st.dax_tallas({"filtros": {"almacen": ["4-C003L", "4-C401T"]}, "orden": "comprometido", "limite": 5}, md)
    assert "TOPN( 5," in dax and 'RIGHT( [almacen], 1 ) = "L", [c]' in dax and "GENERATE(" in dax, dax
    _debe_fallar(st.dax_tallas, {}, md, contiene="almacén")
    _debe_fallar(st.dax_tallas, {"filtros": {"almacen": ["4-C003L"]}, "orden": "x"}, md, contiene="orden")

    dax = st.dax_cobertura({"pares": [["LF1", "001"], ['A"B', "00N"]], "almacenes": ["4-C401T"], "otros": ["4-C003L"]}, md)
    assert '( "LF1", "001" ), ( "A""B", "00N" )' in dax and "RIGHT( 'LOL_PBISTOCK'[WhsCode], 1 ) = \"T\"" in dax, dax
    assert '"libreOtros", VAR' in dax and 'TREATAS( { "4-C003L" }' in dax, dax
    assert '"caminoLibre", VAR' in dax, dax
    assert '"libreOtros", 0' in st.dax_cobertura({"pares": [["LF1", "001"]], "almacenes": ["4-C401T"]}, md)
    _debe_fallar(st.dax_cobertura, {"pares": [], "almacenes": ["4-C401T"]}, md, contiene="pares")
    _debe_fallar(st.dax_cobertura, {"pares": [["LF1"]], "almacenes": ["4-C401T"]}, md, contiene="pares")
    _debe_fallar(st.dax_cobertura, {"pares": [["LF1", "1"]], "almacenes": ["9-Z"]}, md, contiene="almacén")
    print("OK · stock")


def prueba_vista360() -> None:
    """Buscador de la cabecera y piezas de la vista 360 (retail, B2B, stock, compras)."""
    import informes_b2b as b2b
    import informes_compras as cp
    import informes_stock as st

    md = _md()
    # retail: texto escapado, venta del último año hasta el último dato, dos tipos
    dax = informes.dax_informe("buscar", {"texto": 'vestido "midi"', "limite": 4}, md)
    for trozo in (
        "CONTAINSSTRING( 'LOL_PBIMODELITEM'[Referencia_modelo], \"vestido \"\"midi\"\"\" )",
        "CONTAINSSTRING( 'LOL_PBITIENDAS'[NombreTienda]",
        "TOPN( 4, UNION( _mv, _msin ), [ventas], DESC, [id], DESC )",
        '"tipo", "modelo"', '"tipo", "tienda"', "'MedidasRetail'[Ventas]",
    ):
        assert trozo in dax, (trozo, dax)
    assert "- 364" in dax and "DATE(" in dax, dax
    _debe_fallar(informes.dax_informe, "buscar", {"texto": "a"}, md, contiene="al menos")
    _debe_fallar(informes.dax_informe, "buscar", {"texto": "x" * 200}, md, contiene="texto")
    _debe_fallar(informes.dax_informe, "buscar", {"texto": "abc", "limite": 50}, md, contiene="limite")
    _debe_fallar(informes.dax_informe, "buscar", "abc", md, contiene="objeto")

    # ficha: por referencia o por lista de modelos-color, y solo códigos de modelo
    dax = informes.dax_informe("ficha", {"referencia": "LS2616135"}, md)
    assert "TREATAS( { \"LS2616135\" }, 'LOL_PBIMODELITEM'[Referencia_modelo] )" in dax and '"imagen", MAX(' in dax, dax
    dax = informes.dax_informe("ficha", {"modelosColor": ["LS1.001", "LS1.001", "LS2.20Z"]}, md)
    assert """TREATAS( { "LS1.001", "LS2.20Z" }, 'LOL_PBIMODELITEM'[Modelo-Color] )""" in dax, dax
    for malo in ('LS1" )', "", "a b", None, 5):
        _debe_fallar(informes.dax_informe, "ficha", {"referencia": malo}, md, contiene="referencia")
    _debe_fallar(informes.dax_informe, "ficha", {}, md, contiene="modelosColor")
    _debe_fallar(informes.dax_informe, "ficha", {"modelosColor": ["X"] * 61}, md, contiene="modelosColor")

    # B2B: modelos, clientes y agentes con pedido vivo; pedidos solo si son cifras
    dax = b2b.dax_informe("buscar", {"texto": "cristina"}, {})
    for trozo in (
        "CONTAINSSTRING( 'LOL_PBICLIENTES'[RazonSocial], \"cristina\" )",
        "CONTAINSSTRING( 'LOL_PBIAGENTES'[Agente_Cajero], \"cristina\" )",
        "'LOL_PBIB2BSALESORDER'[Canceled] <> \"Y\"",
        '"tipo", "cliente"', '"tipo", "agente"', '"tipo", "modelo"',
    ):
        assert trozo in dax, (trozo, dax)
    assert '"tipo", "pedido"' not in dax and "_csin" not in dax, dax
    dax = b2b.dax_informe("buscar", {"texto": "26012"}, {})
    assert '"tipo", "pedido"' in dax and "CONTAINSSTRING( 'LOL_PBIB2BSALESORDER'[DocNum] & \"\", \"26012\" )" in dax, dax
    _debe_fallar(b2b.dax_informe, "buscar", {"texto": " "}, {}, contiene="al menos")

    # stock de una referencia por almacén y color
    dax = st.dax_informe("modelo", {"referencia": "LS2715065"}, {})
    assert "TREATAS( { \"LS2715065\" }, 'LOL_PBIMODELITEM'[Referencia_modelo] )" in dax and "'LOL_PBISTOCK'[WhsCode]" in dax, dax
    assert "[fisico] <> 0 || [comprometido] <> 0" in dax, dax
    _debe_fallar(st.dax_informe, "modelo", {"referencia": "x' )"}, {}, contiene="referencia")
    _debe_fallar(st.dax_informe, "modelo", {}, {}, contiene="referencia")

    # compras: el filtro opcional por referencia, en resumen y en abiertas
    mdc = {"filtros": {}, "dimensiones": {"modelo": "Modelo"}}
    dax = cp.dax_informe("abiertas", {"referencias": ["LS2715065", "LS2715065"]}, mdc)
    assert dax.count("TREATAS( { \"LS2715065\" }, 'LOL_PBIMODELITEM'[Referencia_modelo] )") == 1, dax
    assert "TREATAS( {" not in cp.dax_informe("resumen", {}, mdc), "sin referencias no hay filtro"
    _debe_fallar(cp.dax_informe, "resumen", {"referencias": "LS1"}, mdc, contiene="referencias")
    _debe_fallar(cp.dax_informe, "resumen", {"referencias": ['LS1" )']}, mdc, contiene="referencias")
    _debe_fallar(cp.dax_informe, "resumen", {"referencias": ["A"] * 21}, mdc, contiene="referencias")
    print("OK · vista 360 (buscador, ficha, stock y compras por modelo)")


def prueba_rutas_modelo() -> None:
    _reiniciar(ModeloFalso(), PERMITIR_SIN_AUTH="true")
    e, b = _pide(fa.metadatos, metodo="GET", modelo="inexistente")
    assert e == 404 and {"b2b", "transport", "serviceplan", "compras", "finanzas", "stock"} <= set(b["modelos"]), b
    e, b = _pide(fa.informe, "resumen", BASE, modelo="b2b")
    assert e == 404 and b["informes"] == ["productos", "tabla", "totales", "motivos", "facturacion", "pedido", "buscar", "organica", "pantalla"], b
    _reiniciar(ModeloFalso(), PERMITIR_SIN_AUTH="false")
    print("OK · rutas por modelo")


def prueba_comite() -> None:
    """Las piezas del comité de dirección: tráfico y meses (retail), venta
    orgánica (B2B), periodos medios y saldos de deuda (finanzas)."""
    import informes_b2b as b2b
    import informes_finanzas as fz

    md = _md()
    dax = informes.dax_informe("trafico", {**BASE, "periodo": "Semana", "agrupar": []}, md)
    for trozo in (
        "TREATAS( { \"Semana\" }, 'PeriodoSelector'[Periodo] )",
        '"EntradasAA", [Entradas_YTD_LY]', '"Atraccion", [Tasa_Atraccion_YTD]',
        "\"TicketMedio\", 'MedidasRetail'[PromedioVentaTransaccion_YTD]",
    ):
        assert trozo in dax, (trozo, dax)
    _debe_fallar(informes.dax_informe, "trafico", {**BASE, "periodo": None}, md, contiene="periodo")
    # año anterior del comité: por calendario en año y mes, semana comparable en semana
    dax = informes.dax_informe("ventasComite", BASE, md)
    assert "\"VentaAA\", CALCULATE( 'MedidasRetail'[Ventas], DATESBETWEEN( 'Calendario'[Date], DATE(2025, 1, 1), DATE(2025, 12, 7) ) )" in dax, dax
    assert "'LOL_PBITIENDAS'[TipoTienda]" in dax and "\"Objetivo\", 'MedidasObjetivosRetail'[Objetivos_YTD]" in dax, dax
    dax = informes.dax_informe("ventasComite", {**BASE, "periodo": "Mes", "hasta": "2028-02-29", "desde": "2028-02-01"}, md)
    assert "DATE(2027, 2, 1), DATE(2027, 2, 28)" in dax, dax
    assert "\"VentaAA\", 'MedidasRetail'[Ventas_YTD_LY]" in informes.dax_informe("ventasComite", {**BASE, "periodo": "Semana"}, md)
    dax = informes.dax_informe("trafico", {**BASE, "agrupar": []}, md)
    assert '"TicketMedioAA", DIVIDE( CALCULATE( \'MedidasRetail\'[Ventas], DATESBETWEEN(' in dax, dax
    _debe_fallar(informes.dax_informe, "ventasComite", {**BASE, "agrupar": []}, md, contiene="agrupar")
    canal = {"campo": BASE["agrupar"][0], "valores": ['TIENDA"']}
    dax = informes.dax_informe("meses", {**BASE, "desde": "2025-01-01", "filtros": [canal]}, md)
    assert "'Calendario'[Año], 'Calendario'[Mes]" in dax and "DATE(2025, 1, 1), DATE(2026, 12, 7)" in dax, dax
    assert 'TREATAS( { "TIENDA""" }' in dax and "PeriodoSelector" not in dax and '"Exterior", [Exterior]' in dax, dax

    cat = {"tabla": "LOL_PBIMODELITEM", "columna": "GrupodeArt", "etiqueta": "Marca"}
    mdb = {
        "temporadas": [{"codigo": "F26", "comparar": "F25", "anterior": "S26"}, {"codigo": "F25"}],
        "dimensionesB2B": [[cat], [cat], [cat]],
        "filtrosModelo": {"marca": cat},
    }
    base = {"hasta": "2026-12-07", "temporada": "F26", "muestrario": "sin"}
    dax = b2b.dax_informe("organica", base, mdb)
    for trozo in (
        "'LOL_PBIB2BSALESORDER'[Season] = \"F26\", 'LOL_PBIB2BSALESORDER'[DocDate] <= DATE(2026, 12, 7), 'LOL_PBIB2BSALESORDER'[Reposicion] <> \"Y\"",
        "\"anteriorIniciales\", CALCULATE( SUM( 'LOL_PBIB2BSALESORDER'[ImporteBruto] ), 'LOL_PBIB2BSALESORDER'[Season] = \"F25\", 'LOL_PBIB2BSALESORDER'[Reposicion] <> \"Y\" )",
        "'LOL_PBICLIENTES'[GroupName] <> \"Agents\"", "ROW(",
    ):
        assert trozo in dax, (trozo, dax)
    assert "SUMMARIZECOLUMNS(\n    'LOL_PBIMODELITEM'[GrupodeArt]" in b2b.dax_informe("organica", {**base, "agrupar": [cat]}, mdb)
    _debe_fallar(b2b.dax_informe, "organica", {"hasta": "2026-12-07"}, mdb, contiene="temporada")
    _debe_fallar(b2b.dax_informe, "organica", {**base, "agrupar": [cat, {**cat, "columna": "Categoria"}]}, mdb)

    assert fz.meses_cerrados(date(2026, 12, 7), 12) == (date(2025, 12, 1), date(2026, 11, 30))
    assert fz.meses_cerrados(date(2026, 1, 31), 3) == (date(2025, 10, 1), date(2025, 12, 31))
    dax = fz.dax_informe("periodosMedios", {"fecha": "2026-12-07"}, {})
    for trozo in (
        "DATESBETWEEN( 'Calendario'[Date], DATE(2025, 12, 1), DATE(2026, 11, 30) )",
        'LEFT( \'LOL_PBIFINANCIALENTRIES\'[AccountCode], 3 ) IN { "430", "431", "432", "433", "434", "435", "436", "437", "490", "493" }',
        'LEFT( \'LOL_PBIFINANCIALENTRIES\'[BusinessPartnerCode], 1 ) = "M"',
        'TREATAS( { "4", "5", "6" }, \'LOL_PBIFINANCIALENTRIES\'[BranchCode] )',
        'TREATAS( { "13", "14" }, \'LOL_PBIFINANCIALENTRIES\'[DocumentTypeCode] )',
        'LEFT( \'LOL_PBIFINANCIALENTRIES\'[AccountCode], 2 ) IN { "62" }',
        '"saldoAcreedores", VAR _cierre',
    ):
        assert trozo in dax, (trozo, dax)
    for malo in ({}, {"fecha": "7/12/2026"}, {"fecha": "2026-12-07", "meses": 40}, []):
        _debe_fallar(fz.dax_informe, "periodosMedios", malo, {})
    dax = fz.dax_informe("saldos", {"fecha": "2026-12-07", "comparar": "2025-12-31"}, {})
    assert '"grupo", SWITCH( TRUE(), LEFT(' in dax and '"deudaCP"' in dax and "<= DATE(2025, 12, 31)" in dax, dax
    assert 'LEFT( \'LOL_PBIFINANCIALENTRIES\'[AccountCode], 2 ) IN { "57" } || LEFT( \'LOL_PBIFINANCIALENTRIES\'[AccountCode], 3 ) IN { "170", "520" }' in dax, dax
    _debe_fallar(fz.dax_informe, "saldos", {"fecha": "ayer"}, {}, contiene="fecha")
    print("OK · comité (tráfico, meses, orgánica, periodos medios, saldos)")


def prueba_pantallas() -> None:
    """Ranking de modelo-color de las pantallas de la oficina (SgiRetail y B2B)."""
    import informes_b2b as b2b

    md = _md()
    marca = {"campo": {"tabla": "LOL_PBIMODELITEM", "columna": "GrupodeArt"}, "valores": ["LOLA", "MAITE"]}
    cat = {"campo": {"tabla": "LOL_PBIMODELITEM", "columna": "Categoria"}, "valores": ["Prenda"]}
    base = {"desde": "2026-11-30", "hasta": "2026-12-06", "filtros": [marca, cat], "orden": "unidades", "limite": 10}
    dax = informes.dax_informe("pantalla", base, md)
    for trozo in (
        "SUMMARIZECOLUMNS(\n        'LOL_PBIMODELITEM'[Modelo-Color],",
        "\"VentaNeta\", 'MedidasRetail'[Ventas]",
        "\"Cantidad\", 'MedidasRetail'[Cantidad]",
        "DATESBETWEEN( 'Calendario'[Date], DATE(2026, 11, 30), DATE(2026, 12, 6) )",
        "TREATAS( { \"LOLA\", \"MAITE\" }, 'LOL_PBIMODELITEM'[GrupodeArt] )",
        "ORDERBY( [Cantidad], DESC, 'LOL_PBIMODELITEM'[Modelo-Color], ASC )",
        "TOPN( 10, _puestos, [Cantidad], DESC",
        "\"Alias\", VAR _m = 'LOL_PBIMODELITEM'[Modelo-Color] RETURN CALCULATE( MAX( 'LOL_PBIMODELITEM'[Alias] )",
        "\"Familia\", VAR _m",
        "'LOL_PBIMODELITEM'[Descripcion_familia_agregada]",
        "\"TotalVentaNeta\", _totalVenta",
        "\"Productos\", _productos",
    ):
        assert trozo in dax, (trozo, dax)
    # agrupar o porGrupo del navegador no entran: siempre por modelo-color
    otra = informes.dax_informe("pantalla", {**base, "agrupar": [{"tabla": "LOL_PBITIENDAS", "columna": "TipoTienda"}], "porGrupo": 3}, md)
    assert "PARTITIONBY" not in otra and "'LOL_PBITIENDAS'[TipoTienda]," not in otra, otra
    assert "ORDERBY( [VentaNeta], DESC" in informes.dax_informe("pantalla", {**base, "orden": "ventas"}, md)
    for malo in (
        {**base, "orden": "pvp"},
        {**base, "limite": 101},
        {**base, "limite": 0},
        {**base, "filtros": [{"campo": {"tabla": "LOL_PBIMODELITEM", "columna": "Alias"}, "valores": ["x"]}]},
        {**base, "desde": "2026-12-07"},
        [],
    ):
        _debe_fallar(informes.dax_informe, "pantalla", malo, md)

    catb = {"tabla": "LOL_PBIMODELITEM", "columna": "Categoria", "etiqueta": "Categoría"}
    marcab = {"tabla": "LOL_PBIMODELITEM", "columna": "GrupodeArt", "etiqueta": "Marca"}
    mdb = {
        "temporadas": [{"codigo": "F26"}],
        "dimensionesB2B": [[catb], [catb], [catb]],
        "filtrosModelo": {"categoria": catb, "marca": marcab, "modeloColor": None},
    }
    cuerpo = {"hasta": "2026-12-08", "temporada": "F26", "filtros": [marca, cat], "orden": "ventas", "limite": 10, "muestrario": "sin"}
    dax = b2b.dax_informe("pantalla", cuerpo, mdb)
    for trozo in (
        "SUM( 'LOL_PBIB2BSALESORDER'[ImporteBruto] )",
        "'LOL_PBIB2BSALESORDER'[Canceled] <> \"Y\"",
        "TREATAS( { \"F26\" }, 'LOL_PBIB2BSALESORDER'[Season] )",
        "<> \"Agents\"",
        "\"Alias\", VAR _m",
        "TOPN( 10, _puestos, [VentaNeta], DESC",
    ):
        assert trozo in dax, (trozo, dax)
    _debe_fallar(b2b.dax_informe, "pantalla", {**cuerpo, "orden": "pvp"}, mdb)
    _debe_fallar(b2b.dax_informe, "pantalla", {**cuerpo, "temporada": "X99"}, mdb)
    print("OK · pantallas (ranking de modelo-color, retail y B2B)")


if __name__ == "__main__":
    prueba_pantallas()
    prueba_comite()
    prueba_vista360()
    prueba_stock()
    prueba_finanzas()
    prueba_compras()
    prueba_serviceplan()
    prueba_transport()
    prueba_b2b()
    prueba_rutas_modelo()
    prueba_contrato()
    prueba_metadatos()
    prueba_validacion()
    prueba_plantillas()
    prueba_rutas()
    prueba_impersonacion()
