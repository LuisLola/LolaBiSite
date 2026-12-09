"""Los informes de SgiRetail como consultas con nombre. El DAX vive aquí.

POR QUÉ EN EL SERVIDOR
----------------------
Antes el navegador escribía el DAX y lo mandaba a `/consulta`. Eso significaba
que cualquier persona con acceso a la API podía pedir *cualquier* cosa del
modelo con la identidad de la Function, que lo ve todo. Ahora el navegador sólo
manda **parámetros** (fechas, campos, valores) y este módulo:

  1. los valida contra una lista blanca que sale del propio modelo
     (`metadatos`): un campo que no esté ahí no entra en el DAX;
  2. escribe el DAX con plantillas fijas, escapando cada literal;
  3. devuelve el texto para que `function_app` lo ejecute y lo guarde en cache.

CONTRATO DE MEDIDAS
-------------------
Las medidas se piden por su **nombre exacto** (`CONTRATO`), verificado contra
`INFO.VIEW.MEASURES()` el 07/12/2026. Antes se buscaban por expresión regular,
y un renombrado en el modelo podía colar otra medida parecida sin ningún error.
Ahora: si falta una obligatoria, `metadatos` falla diciendo cuál; si falta una
opcional, la columna sale vacía (`BLANK()`) y se avisa en `metadatos.avisos`.

Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date
from typing import Any, Callable

from shared.config import ConfigError

# ----------------------------------------------------------------- contrato

T_VENTAS = "LOL_PBISGIRETAIL"
T_TIENDAS = "LOL_PBITIENDAS"
T_PRODUCTOS = "LOL_PBIMODELITEM"
T_CALENDARIO = "Calendario"

#: Rol -> nombre exacto de la medida en el modelo.
#: `_YTD` son las del «periodo seleccionado»: dependen de los selectores
#: `PeriodoSelector` y `FechaHastaSelector`, igual que en el informe PBIR.
CONTRATO: dict[str, str] = {
    "ventas": "Ventas",
    "cantidad": "Cantidad",
    "ventasPeriodo": "Ventas_YTD",
    "ventasPeriodoAA": "Ventas_YTD_LY",
    "ventasPeriodoEvol": "Ventas_YTD_Var_%",
    "cantidadPeriodo": "Cantidad_YTD",
    "objetivoPeriodo": "Objetivos_YTD",
    "ticketsPeriodo": "NumeroTransacciones_YTD",
    "ticketMedioPeriodo": "PromedioVentaTransaccion_YTD",
    "uptPeriodo": "UPT_YTD",
    "conversion": "Tasa_Conversion_YTD",
    "atraccion": "Tasa_Atraccion_YTD",
    "ticketsEvol": "NumeroTransacciones_Var_%",
    "ticketMedioEvol": "PromedioVentaTransaccion_Var_%",
    "uptEvol": "UPT_Var_%",
    "conversionEvol": "Tasa_Conversion_YTD_Var",
    "fechaInicioPeriodo": "FechaInicioPeriodoSeleccionado",
    "fechaHastaPeriodo": "FechaHastaSeleccionada",
}
#: Sin estas no hay informe que enseñar: se falla en vez de pintar ceros.
OBLIGATORIAS = ("ventas", "cantidad", "ventasPeriodo", "cantidadPeriodo", "ticketsPeriodo")

#: Evolución por granularidad, en el orden de las chips del panel.
PERIODOS_EVOLUCION = ("Anio", "Mes", "Sem", "Dia")
EVOLUCIONES = {
    "Ventas": "VN_Evol_",
    "TicketMedio": "TM_Evol_",
    "UPT": "UPT_Evol_",
    "Conversion": "Conv_Evol_",
}

#: Valor del selector `PeriodoSelector[Periodo]` para cada nivel de la interfaz.
PERIODOS = {"Año": "Año", "Trimestre": "Trimestre", "Mes": "Mes", "Semana": "Semana", "Día": "Dia", "Dia": "Dia"}

#: Columnas fijas de la ficha de producto en el catálogo.
COLUMNAS_PRODUCTO = (
    "ItemCode", "Descripcion_modelo", "Nombre_familia", "Categoria", "Nombre_de_Proveedor", "PVP_ESPANA_Y_PORTUGAL",
)

#: Topes. Una petición que los pase es un 400, no una consulta enorme.
MAX_VALORES_FILTRO = 200
MAX_FILTROS = 10
MAX_TEXTO = 120
MAX_CODIGOS = 500
MAX_LIMITE = 1500
MAX_POR_GRUPO = 100

FECHA_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")

Consultar = Callable[[str], list[dict[str, Any]]]


# ------------------------------------------------------------ DAX: literales


def texto_dax(valor: str) -> str:
    """Literal de cadena DAX. La única secuencia especial es la comilla doble."""
    return '"' + str(valor).replace('"', '""') + '"'


def ref_columna(tabla: str, columna: str) -> str:
    return "'" + tabla.replace("'", "''") + "'[" + columna.replace("]", "]]") + "]"


def ref_medida(tabla: str, nombre: str) -> str:
    return ref_columna(tabla, nombre) if tabla else "[" + nombre.replace("]", "]]") + "]"


def fecha_dax(valor: str) -> str:
    d = _fecha(valor, "fecha")
    return f"DATE({d.year}, {d.month}, {d.day})"


def _fecha(valor: Any, nombre: str) -> date:
    if not isinstance(valor, str) or not FECHA_ISO.match(valor):
        raise ConfigError(f"'{nombre}' tiene que ser una fecha AAAA-MM-DD")
    try:
        return date.fromisoformat(valor)
    except ValueError:
        raise ConfigError(f"'{nombre}' no es una fecha válida: {valor!r}") from None


def _v(fila: dict, clave: str) -> Any:
    """Valor de una fila de `executeQueries`, venga como `[x]`, `T[x]` o `x`."""
    if clave in fila:
        return fila[clave]
    for k, v in fila.items():
        if k == f"[{clave}]" or k.endswith(f"[{clave}]"):
            return v
    return None


# ---------------------------------------------------------------- metadatos


@dataclass(frozen=True)
class Medidas:
    """Referencias DAX resueltas para cada rol del contrato. None = no está."""

    refs: dict[str, str | None]
    evoluciones: dict[str, str | None]

    def ref(self, rol: str) -> str | None:
        return self.refs.get(rol)

    def o_blank(self, rol: str) -> str:
        return self.refs.get(rol) or "BLANK()"


def resolver_medidas(filas: list[dict]) -> tuple[Medidas, list[str]]:
    """Del inventario de medidas al contrato. Falla si falta una obligatoria."""
    por_nombre: dict[str, str] = {}
    for f in filas:
        nombre, tabla = _v(f, "Nombre"), _v(f, "Tabla")
        if nombre:
            por_nombre.setdefault(str(nombre), str(tabla or ""))

    refs: dict[str, str | None] = {}
    avisos: list[str] = []
    for rol, nombre in CONTRATO.items():
        if nombre in por_nombre:
            refs[rol] = ref_medida(por_nombre[nombre], nombre)
        else:
            refs[rol] = None
            avisos.append(f"falta la medida '{nombre}' ({rol})")
    faltan = [CONTRATO[r] for r in OBLIGATORIAS if refs[r] is None]
    if faltan:
        raise ConfigError("el modelo no tiene las medidas obligatorias: " + ", ".join(faltan))

    evol: dict[str, str | None] = {}
    for indicador, prefijo in EVOLUCIONES.items():
        for sufijo in PERIODOS_EVOLUCION:
            nombre = prefijo + sufijo
            evol[f"{indicador}Evolucion{sufijo}"] = (
                ref_medida(por_nombre[nombre], nombre) if nombre in por_nombre else None
            )
    return Medidas(refs, evol), avisos


def _campo(tabla: str, columna: str, etiqueta: str) -> dict:
    return {"tabla": tabla, "columna": columna, "etiqueta": etiqueta}


def _si_existe(inv: dict, tabla: str, columna: str, etiqueta: str) -> dict | None:
    columnas = {c["nombre"] for c in inv.get(tabla, {}).get("columnas", [])}
    return _campo(tabla, columna, etiqueta) if columna in columnas else None


def _numero_temporada(t: str) -> int:
    m = re.search(r"\d+", t)
    return int(m.group()) if m else 0


def ordenar_temporadas(temporadas: list[str]) -> list[str]:
    """Más reciente primero: S27, F27... no ordenado como texto (F24 < S22)."""
    return sorted(set(temporadas), key=lambda t: (_numero_temporada(t), t), reverse=True)


def _valores(consultar: Consultar, campo: dict | None, limite: int = 500) -> list[str]:
    if not campo:
        return []
    ref = ref_columna(campo["tabla"], campo["columna"])
    filas = consultar(
        f'EVALUATE TOPN( {limite}, FILTER( VALUES( {ref} ), NOT ISBLANK( {ref} ) && {ref} <> "" ), {ref}, ASC )'
    )
    vistos: dict[str, None] = {}
    for f in filas:
        v = _v(f, campo["columna"])
        if v is not None and str(v).strip():
            vistos[str(v)] = None
    return list(vistos)


def _referencia_parametro(texto: str) -> tuple[str, str] | None:
    m = re.match(r"^'(.+?)'\[(.+)\]$", texto or "")
    return (m.group(1).replace("''", "'"), m.group(2).replace("]]", "]")) if m else None


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    """Todo lo que un panel necesita antes de su primera consulta, de una vez.

    Antes eran ~16 llamadas desde el navegador en cada carga; ahora es una, y
    se guarda en cache hasta el siguiente refresco del modelo.
    """
    for tabla in (T_VENTAS, T_TIENDAS, T_PRODUCTOS, T_CALENDARIO):
        if tabla not in inv:
            raise ConfigError(f"el modelo no tiene la tabla '{tabla}'")
    fecha = _si_existe(inv, T_CALENDARIO, "Date", "Fecha")
    if not fecha:
        raise ConfigError("el modelo no tiene 'Calendario'[Date]")

    filtros = {
        "canal": _si_existe(inv, T_TIENDAS, "TipoTienda", "Canal"),
        "nombreTienda": _si_existe(inv, T_TIENDAS, "NombreTienda", "Tienda"),
        "grupoArticulo": _si_existe(inv, T_PRODUCTOS, "GrupodeArt", "Grupo de artículo"),
        "familia": _si_existe(inv, T_PRODUCTOS, "Descripcion_familia_agregada", "Familia"),
        "subfamilia": _si_existe(inv, T_PRODUCTOS, "Subfamilia", "Subfamilia"),
        "modeloColor": _si_existe(inv, T_PRODUCTOS, "Modelo-Color", "Modelo / color"),
    }
    categoria = _si_existe(inv, T_PRODUCTOS, "Categoria", "Categoría")
    dimensiones = [
        d
        for d in (
            _si_existe(inv, T_TIENDAS, "TipoTienda", "Tipo de tienda"),
            _si_existe(inv, T_TIENDAS, "NombreTienda", "Nombre de tienda"),
            _si_existe(inv, T_VENTAS, "Temporada", "Temporada"),
            _si_existe(inv, T_VENTAS, "WhsCode", "Código de tienda"),
        )
        if d
    ]
    for nivel in (1, 2, 3):
        if f"DimensionesB2C{nivel}" not in inv:
            raise ConfigError(f"el modelo no tiene la tabla 'DimensionesB2C{nivel}'")

    ref_fecha = ref_columna(T_CALENDARIO, "Date")
    # Una docena de consultas independientes: en serie son ~12 s, en paralelo
    # lo que tarde la más lenta. Power BI admite varias a la vez por modelo.
    with ThreadPoolExecutor(max_workers=6) as hilos:
        f_medidas = hilos.submit(
            consultar, 'EVALUATE SELECTCOLUMNS( INFO.VIEW.MEASURES(), "Nombre", [Name], "Tabla", [Table] )'
        )
        f_b2c = [hilos.submit(consultar, f"EVALUATE TOPN( 200, 'DimensionesB2C{n}' )") for n in (1, 2, 3)]
        f_rango = hilos.submit(
            consultar,
            f"EVALUATE ROW( \"maxima\", CALCULATE( MAX( {ref_fecha} ), '{T_VENTAS}' ), "
            f"\"minima\", CALCULATE( MIN( {ref_fecha} ), '{T_VENTAS}' ) )",
        )
        f_temporadas = hilos.submit(_valores, consultar, _campo(T_VENTAS, "Temporada", ""), 100)
        f_categorias = hilos.submit(_valores, consultar, categoria, 100)
        f_opciones = {
            clave: hilos.submit(_valores, consultar, filtros[campo], limite)
            for clave, campo, limite in (
                ("canales", "canal", 200),
                ("gruposArticulo", "grupoArticulo", 500),
                ("familias", "familia", 500),
                ("subfamilias", "subfamilia", 500),
            )
        }
        medidas, avisos = resolver_medidas(f_medidas.result())
        rango = f_rango.result()
        b2c_filas = [f.result() for f in f_b2c]
        temporadas = ordenar_temporadas(f_temporadas.result())
        categorias = f_categorias.result()
        opciones = {clave: f.result() for clave, f in f_opciones.items()}

    # Parámetros de campo del modelo: las mismas opciones que el informe PBIR.
    dimensiones_b2c: list[list[dict]] = []
    for nivel, filas_nivel in zip((1, 2, 3), b2c_filas):
        nombre = f"DimensionesB2C{nivel}"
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
            raise ConfigError(f"el modelo no devolvió opciones válidas para {nombre}")
        dimensiones_b2c.append([c for _, c in sorted(opciones_nivel, key=lambda x: x[0])])

    fecha_maxima = str(_v(rango[0], "maxima") or "")[:10] if rango else ""
    fecha_minima = str(_v(rango[0], "minima") or "")[:10] if rango else ""

    # La temporada «actual» es la que más vende en las últimas cuatro semanas:
    # el calendario no la trae y una fecha fija dejaba de valer al mes.
    temporada_actual = temporadas[0] if temporadas else ""
    if fecha_maxima and medidas.ref("ventas"):
        ref_t = ref_columna(T_VENTAS, "Temporada")
        filas = consultar(
            f"EVALUATE TOPN( 1, FILTER( ADDCOLUMNS( VALUES( {ref_t} ), \"v\", "
            f"CALCULATE( {medidas.ref('ventas')}, DATESBETWEEN( {ref_fecha}, {fecha_dax(fecha_maxima)} - 27, "
            f"{fecha_dax(fecha_maxima)} ) ) ), NOT ISBLANK( [v] ) ), [v], DESC )"
        )
        if filas and _v(filas[0], "Temporada"):
            temporada_actual = str(_v(filas[0], "Temporada"))

    return {
        "fecha": fecha,
        "fechaMaxima": fecha_maxima,
        "fechaMinima": fecha_minima,
        "categoria": categoria,
        "categorias": categorias,
        "temporadas": temporadas,
        "temporadaActual": temporada_actual,
        "dimensiones": dimensiones,
        "dimensionesB2C": dimensiones_b2c,
        "filtrosModelo": filtros,
        "opcionesFiltros": opciones,
        "avisos": avisos,
        # No viaja al navegador (lo quita `publico`): lo usan las plantillas.
        "_medidas": {"refs": medidas.refs, "evoluciones": medidas.evoluciones},
    }


def publico(metadatos: dict) -> dict:
    return {k: v for k, v in metadatos.items() if not k.startswith("_")}


def _medidas_de(metadatos: dict) -> Medidas:
    m = metadatos["_medidas"]
    return Medidas(m["refs"], m["evoluciones"])


# --------------------------------------------------------------- validación


def campos_permitidos(metadatos: dict) -> set[tuple[str, str]]:
    """Lista blanca de columnas que pueden llegar desde el navegador."""
    candidatos: list[dict | None] = [metadatos.get("categoria"), *metadatos["dimensiones"]]
    candidatos += list(metadatos["filtrosModelo"].values())
    for nivel in metadatos["dimensionesB2C"]:
        candidatos += nivel
    return {(c["tabla"], c["columna"]) for c in candidatos if c}


def _campo_valido(crudo: Any, permitidos: set[tuple[str, str]], nombre: str) -> tuple[str, str]:
    if not isinstance(crudo, dict):
        raise ConfigError(f"'{nombre}' tiene que ser un campo {{tabla, columna}}")
    clave = (str(crudo.get("tabla", "")), str(crudo.get("columna", "")))
    if clave not in permitidos:
        raise ConfigError(f"'{nombre}' no es un campo permitido: {clave[0]}[{clave[1]}]")
    return clave


def _texto(crudo: Any, nombre: str, maximo: int = MAX_TEXTO) -> str:
    if not isinstance(crudo, str) or len(crudo) > maximo:
        raise ConfigError(f"'{nombre}' tiene que ser un texto de hasta {maximo} caracteres")
    return crudo


def _entero(crudo: Any, nombre: str, minimo: int, maximo: int, defecto: int | None) -> int | None:
    if crudo is None:
        return defecto
    if not isinstance(crudo, int) or isinstance(crudo, bool) or not minimo <= crudo <= maximo:
        raise ConfigError(f"'{nombre}' tiene que ser un entero entre {minimo} y {maximo}")
    return crudo


@dataclass(frozen=True)
class Filtros:
    desde: str
    hasta: str
    periodo: str | None
    categoria: str
    agrupar: tuple[tuple[str, str], ...]
    en: tuple[tuple[tuple[str, str], tuple[str, ...]], ...]
    contiene: tuple[tuple[tuple[str, str], str], ...]
    temporada: str | None = None
    limite: int = 300
    # Ranking por grupo: los N primeros de cada combinación de «agrupar».
    por_grupo: int | None = None


def validar_filtros(p: Any, metadatos: dict, *, agrupar_obligatorio: bool = True) -> Filtros:
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    permitidos = campos_permitidos(metadatos)

    desde, hasta = _fecha(p.get("desde"), "desde"), _fecha(p.get("hasta"), "hasta")
    if desde > hasta:
        raise ConfigError("'desde' es posterior a 'hasta'")

    periodo = p.get("periodo")
    if periodo is not None and periodo not in PERIODOS:
        raise ConfigError(f"'periodo' tiene que ser uno de {sorted(PERIODOS)}")

    agrupar_crudo = p.get("agrupar", [])
    if not isinstance(agrupar_crudo, list) or len(agrupar_crudo) > 3:
        raise ConfigError("'agrupar' es una lista de hasta 3 campos")
    agrupar: list[tuple[str, str]] = []
    for i, c in enumerate(agrupar_crudo):
        clave = _campo_valido(c, permitidos, f"agrupar[{i}]")
        if clave not in agrupar:
            agrupar.append(clave)
    if agrupar_obligatorio and not agrupar:
        raise ConfigError("falta al menos un campo en 'agrupar'")

    en_crudo = p.get("filtros", [])
    if not isinstance(en_crudo, list) or len(en_crudo) > MAX_FILTROS:
        raise ConfigError(f"'filtros' es una lista de hasta {MAX_FILTROS}")
    en = []
    for i, f in enumerate(en_crudo):
        if not isinstance(f, dict):
            raise ConfigError(f"'filtros[{i}]' tiene que ser {{campo, valores}}")
        clave = _campo_valido(f.get("campo"), permitidos, f"filtros[{i}].campo")
        valores = f.get("valores")
        if not isinstance(valores, list) or not valores or len(valores) > MAX_VALORES_FILTRO:
            raise ConfigError(f"'filtros[{i}].valores' es una lista de 1 a {MAX_VALORES_FILTRO} textos")
        en.append((clave, tuple(_texto(v, f"filtros[{i}].valores") for v in valores)))

    contiene_crudo = p.get("contiene", [])
    if not isinstance(contiene_crudo, list) or len(contiene_crudo) > 5:
        raise ConfigError("'contiene' es una lista de hasta 5")
    contiene = []
    for i, f in enumerate(contiene_crudo):
        if not isinstance(f, dict):
            raise ConfigError(f"'contiene[{i}]' tiene que ser {{campo, texto}}")
        clave = _campo_valido(f.get("campo"), permitidos, f"contiene[{i}].campo")
        texto = _texto(f.get("texto"), f"contiene[{i}].texto").strip()
        if texto:
            contiene.append((clave, texto))

    categoria = _texto(p.get("categoria", "Todas") or "Todas", "categoria")

    temporada = p.get("temporada")
    if temporada is not None and temporada not in metadatos["temporadas"]:
        raise ConfigError(f"'temporada' no existe en el modelo: {temporada!r}")

    return Filtros(
        desde=desde.isoformat(),
        hasta=hasta.isoformat(),
        periodo=periodo,
        categoria=categoria,
        agrupar=tuple(agrupar),
        en=tuple(en),
        contiene=tuple(contiene),
        temporada=temporada,
        limite=_entero(p.get("limite"), "limite", 1, MAX_LIMITE, 300) or 300,
        por_grupo=_entero(p.get("porGrupo"), "porGrupo", 1, MAX_POR_GRUPO, None),
    )


def validar_codigos(p: Any) -> list[str]:
    codigos = p.get("codigos") if isinstance(p, dict) else None
    if not isinstance(codigos, list) or len(codigos) > MAX_CODIGOS:
        raise ConfigError(f"'codigos' es una lista de hasta {MAX_CODIGOS} textos")
    return list(dict.fromkeys(_texto(c, "codigos", 60) for c in codigos))


# ---------------------------------------------------------------- plantillas


def _filtros_dax(md: dict, f: Filtros, *, con_periodo: bool) -> list[str]:
    fecha = ref_columna(T_CALENDARIO, "Date")
    if con_periodo and f.periodo:
        filtros = [
            f"TREATAS( {{ {texto_dax(PERIODOS[f.periodo])} }}, 'PeriodoSelector'[Periodo] )",
            f"TREATAS( {{ {fecha_dax(f.hasta)} }}, 'FechaHastaSelector'[Date] )",
        ]
    else:
        filtros = [f"DATESBETWEEN( {fecha}, {fecha_dax(f.desde)}, {fecha_dax(f.hasta)} )"]
    # El informe PBIR excluye los canales sin valor y las cadenas vacías.
    canal = ref_columna(T_TIENDAS, "TipoTienda")
    filtros.append(f'FILTER( VALUES( {canal} ), NOT ISBLANK( {canal} ) && {canal} <> "" )')
    if md.get("categoria") and f.categoria != "Todas":
        cat = md["categoria"]
        filtros.append(f"TREATAS( {{ {texto_dax(f.categoria)} }}, {ref_columna(cat['tabla'], cat['columna'])} )")
    for (tabla, columna), valores in f.en:
        lista = ", ".join(texto_dax(v) for v in valores)
        filtros.append(f"TREATAS( {{ {lista} }}, {ref_columna(tabla, columna)} )")
    for (tabla, columna), texto in f.contiene:
        ref = ref_columna(tabla, columna)
        filtros.append(f"FILTER( ALL( {ref} ), NOT ISBLANK( {ref} ) && CONTAINSSTRING( {ref}, {texto_dax(texto)} ) )")
    if f.temporada:
        filtros.append(f"TREATAS( {{ {texto_dax(f.temporada)} }}, {ref_columna(T_VENTAS, 'Temporada')} )")
    return filtros


def _medidas_periodo(m: Medidas) -> list[tuple[str, str]]:
    ventas = m.ref("ventasPeriodo")
    venta_aa = m.ref("ventasPeriodoAA") or (
        f"CALCULATE( {m.ref('ventas')}, DATESBETWEEN( {ref_columna(T_CALENDARIO, 'Date')}, "
        f"{m.o_blank('fechaInicioPeriodo')} - 364, {m.o_blank('fechaHastaPeriodo')} - 364 ) )"
    )
    tickets = m.ref("ticketsPeriodo")
    cantidad = m.ref("cantidadPeriodo")
    return [
        ("VentaNeta", ventas),
        ("Objetivo", m.o_blank("objetivoPeriodo")),
        ("VentaAA", venta_aa),
        ("VentasEvolucion", m.ref("ventasPeriodoEvol") or f"DIVIDE( {ventas} - {venta_aa}, {venta_aa} )"),
        ("Tickets", tickets),
        ("TicketsEvolucion", m.o_blank("ticketsEvol")),
        ("Cantidad", cantidad),
        ("TicketMedio", m.ref("ticketMedioPeriodo") or f"DIVIDE( {ventas}, {tickets} )"),
        ("TicketMedioEvolucion", m.o_blank("ticketMedioEvol")),
        ("UPT", m.ref("uptPeriodo") or f"DIVIDE( {cantidad}, {tickets} )"),
        ("UPTEvolucion", m.o_blank("uptEvol")),
        ("Conversion", m.o_blank("conversion")),
        ("ConversionEvolucion", m.o_blank("conversionEvol")),
    ]  # type: ignore[list-item]


def _columnas(pares: list[tuple[str, str]]) -> str:
    return ",\n    ".join(f"{texto_dax(alias)}, {expr}" for alias, expr in pares)


def _agrupar(f: Filtros) -> list[str]:
    return [ref_columna(t, c) for t, c in f.agrupar]


def dax_resumen(md: dict, f: Filtros) -> str:
    m = _medidas_de(md)
    return f"""EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    {",\n    ".join(_agrupar(f))},
    {_columnas(_medidas_periodo(m))}
  ),
  {",\n  ".join(_filtros_dax(md, f, con_periodo=True))}
)"""


def dax_kpis(md: dict, f: Filtros) -> str:
    """Medidas del periodo completo: los KPI no se rehacen sumando filas."""
    m = _medidas_de(md)
    pares = _medidas_periodo(m)
    pares.insert(11, ("Atraccion", m.o_blank("atraccion")))
    pares += [(alias, ref or "BLANK()") for alias, ref in m.evoluciones.items()]
    return f"""EVALUATE
CALCULATETABLE(
  ROW(
    {_columnas(pares)}
  ),
  {",\n  ".join(_filtros_dax(md, f, con_periodo=True))}
)"""


def dax_tendencia(md: dict, f: Filtros) -> str:
    m = _medidas_de(md)
    return f"""EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    {ref_columna(T_CALENDARIO, 'Date')},
    "VentaNeta", {m.ref('ventas')}
  ),
  {",\n  ".join(_filtros_dax(md, f, con_periodo=False))}
)"""


def dax_productos(md: dict, f: Filtros) -> str:
    """Ranking de artículos con tope: nunca se descarga el hecho completo.

    Con `por_grupo`, el ranking es por grupo (los N primeros de cada
    combinación de `agrupar`) y `limite` es solo el tope total de filas.
    """
    m = _medidas_de(md)
    agrupar = _agrupar(f)
    columnas = [
        ref_columna(T_PRODUCTOS, c) for c in COLUMNAS_PRODUCTO if (T_PRODUCTOS, c) not in f.agrupar
    ]
    codigo = ref_columna(T_PRODUCTOS, "ItemCode")
    if f.por_grupo:
        particion = f",\n      PARTITIONBY( {', '.join(agrupar)} )" if agrupar else ""
        return f"""EVALUATE
VAR _filas =
  CALCULATETABLE(
    SUMMARIZECOLUMNS(
      {",\n      ".join(agrupar + columnas)},
      "VentaNeta", {m.ref('ventas')},
      "Cantidad", {m.ref('cantidad')}
    ),
    {",\n    ".join(_filtros_dax(md, f, con_periodo=False))}
  )
VAR _puestos =
  ADDCOLUMNS(
    _filas,
    "Puesto", RANK(
      SKIP, _filas,
      ORDERBY( [VentaNeta], DESC, {codigo}, ASC ){particion}
    )
  )
RETURN
  TOPN( {f.limite}, FILTER( _puestos, [Puesto] <= {f.por_grupo} ), [VentaNeta], DESC, {codigo}, ASC )"""
    return f"""EVALUATE
TOPN(
  {f.limite},
  CALCULATETABLE(
    SUMMARIZECOLUMNS(
      {",\n      ".join(agrupar + columnas)},
      "VentaNeta", {m.ref('ventas')},
      "Cantidad", {m.ref('cantidad')}
    ),
    {",\n    ".join(_filtros_dax(md, f, con_periodo=False))}
  ),
  [VentaNeta], DESC,
  {ref_columna(T_PRODUCTOS, 'ItemCode')}, ASC
)"""


def dax_imagenes(codigos: list[str]) -> str:
    """URL de imagen sólo de los artículos visibles, sin agrupar el hecho por ella."""
    if not codigos:
        return 'EVALUATE FILTER( ROW( "ItemCode", BLANK() ), FALSE() )'
    lista = ", ".join(texto_dax(c) for c in codigos)
    item = ref_columna(T_PRODUCTOS, "ItemCode")
    return f"""EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    {item},
    "Imagen", SELECTEDVALUE( {ref_columna(T_PRODUCTOS, 'URL_imagen_producto')} )
  ),
  TREATAS( {{ {lista} }}, {item} )
)"""


# ------------------------------------------------------------ pantallas
#
# Ranking de modelo-color para las pantallas de la oficina (`/admin/pantallas`):
# los N primeros por importe o unidades, con la ficha que se enseña (alias,
# familia agregada, marca, foto) y el total del periodo de la vista. Lo
# comparten SgiRetail y B2B: cambian las medidas y los filtros, no la forma.

#: Top N máximo: la pantalla enseña 10; el periodo anterior pide más para
#: saber de dónde viene cada producto.
MAX_PANTALLA = 100
ORDENES_PANTALLA = ("ventas", "unidades")
#: Alias de salida -> columna de 'LOL_PBIMODELITEM'.
FICHA_PANTALLA = (
    ("Articulo", "Descripcion_modelo"),
    ("Alias", "Alias"),
    ("Familia", "Descripcion_familia_agregada"),
    ("Marca", "GrupodeArt"),
    ("Tipo", "Categoria"),
    ("Imagen", "URL_imagen_producto"),
)


def dax_ranking_pantalla(venta: str, unidades: str, filtros: list[str], orden: str, limite: int) -> str:
    """Top `limite` de modelo-color por `orden`, con ficha y totales de la vista.

    Los totales (`TotalVentaNeta`, `TotalCantidad`, `Productos`) son de todos
    los modelo-color del filtro, no sólo del top: van repetidos en cada fila
    para no pagar otra consulta.
    """
    if orden not in ORDENES_PANTALLA:
        raise ConfigError(f"'orden' tiene que ser uno de {list(ORDENES_PANTALLA)}")
    mc = ref_columna(T_PRODUCTOS, "Modelo-Color")
    valor = "[VentaNeta]" if orden == "ventas" else "[Cantidad]"

    def ficha(columna: str) -> str:
        return (
            f"VAR _m = {mc} RETURN CALCULATE( MAX( {ref_columna(T_PRODUCTOS, columna)} ), "
            f"ALL( '{T_PRODUCTOS}' ), {mc} = _m )"
        )

    fichas = ",\n    ".join(f'"{alias}", {ficha(col)}' for alias, col in FICHA_PANTALLA)
    return f"""EVALUATE
VAR _filas =
  FILTER(
    CALCULATETABLE(
      SUMMARIZECOLUMNS(
        {mc},
        "VentaNeta", {venta},
        "Cantidad", {unidades}
      ),
      {",\n      ".join(filtros)}
    ),
    NOT ISBLANK( {mc} ) && {mc} <> ""
  )
VAR _totalVenta = SUMX( _filas, [VentaNeta] )
VAR _totalCantidad = SUMX( _filas, [Cantidad] )
VAR _productos = COUNTROWS( _filas )
VAR _puestos =
  ADDCOLUMNS( _filas, "Puesto", RANK( SKIP, _filas, ORDERBY( {valor}, DESC, {mc}, ASC ) ) )
VAR _top = TOPN( {limite}, _puestos, {valor}, DESC, {mc}, ASC )
RETURN
  ADDCOLUMNS(
    _top,
    {fichas},
    "TotalVentaNeta", _totalVenta,
    "TotalCantidad", _totalCantidad,
    "Productos", _productos
  )"""


def validar_pantalla(p: Any) -> tuple[str, int]:
    """`orden` y `limite` de una diapositiva; el resto lo valida cada modelo."""
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    orden = p.get("orden", "ventas")
    if orden not in ORDENES_PANTALLA:
        raise ConfigError(f"'orden' tiene que ser uno de {list(ORDENES_PANTALLA)}")
    limite = _entero(p.get("limite"), "limite", 1, MAX_PANTALLA, 10) or 10
    return orden, limite


def dax_pantalla(md: dict, p: Any) -> str:
    """Retail y online: fechas, categoría, marca (GrupodeArt) y temporada."""
    orden, limite = validar_pantalla(p)
    f = validar_filtros({**p, "agrupar": [], "limite": None, "porGrupo": None}, md, agrupar_obligatorio=False)
    m = _medidas_de(md)
    return dax_ranking_pantalla(
        m.ref("ventas") or "BLANK()", m.ref("cantidad") or "BLANK()",
        _filtros_dax(md, f, con_periodo=False), orden, limite,
    )


# ------------------------------------------------------------ vista 360
#
# El buscador de la cabecera de los paneles: un texto -> candidatos por tipo
# (modelo, tienda), los que más venden primero. La vista 360 de un modelo pide
# después su ficha (`ficha`) y el resto con los informes de siempre filtrando
# por 'LOL_PBIMODELITEM'[Modelo-Color] («REF.COLOR»).

MIN_BUSCAR = 2
MAX_SUGERENCIAS = 10
MAX_FICHA = 60
#: Referencia de modelo o modelo-color: letras, dígitos, punto, guion y barra baja.
CODIGO_MODELO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$")

ATRIBUTOS_FICHA = (
    ("descripcion", "Descripcion_modelo"),
    ("color", "Descripcion_color"),
    ("codigoColor", "Codigo_de_color"),
    ("familia", "Nombre_familia"),
    ("subfamilia", "Subfamilia"),
    ("categoria", "Categoria"),
    ("marca", "GrupodeArt"),
    ("temporada", "Codigo_de_temporada"),
    ("proveedor", "Nombre_de_Proveedor"),
    ("composicion", "Composicion_modelo"),
    ("pvp", "PVP_ESPANA_Y_PORTUGAL"),
    ("imagen", "URL_imagen_producto"),
)


def validar_buscar(p: Any) -> tuple[str, int]:
    """El texto del buscador (2..120 caracteres) y cuántos candidatos por tipo."""
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    texto = _texto(p.get("texto"), "texto").strip()
    if len(texto) < MIN_BUSCAR:
        raise ConfigError(f"'texto' tiene que tener al menos {MIN_BUSCAR} caracteres")
    return texto, _entero(p.get("limite"), "limite", 1, MAX_SUGERENCIAS, 6) or 6


def codigo_modelo(crudo: Any, nombre: str) -> str:
    """Una referencia o un modelo-color: lista blanca de caracteres, no solo escape."""
    if not isinstance(crudo, str) or not CODIGO_MODELO.match(crudo.strip()):
        raise ConfigError(f"'{nombre}' tiene que ser una referencia de modelo (letras, números, punto o guion)")
    return crudo.strip()


def con_y_sin_venta(
    prefijo: str, candidatos: str, columna: str, ventas: str, filtros: list[str], limite: int, *, sin_venta: bool = True
) -> str:
    """Variables DAX `_{prefijo}top`: los `limite` candidatos que más venden;
    con `sin_venta`, si no llegan, también los que no venden (el código más
    alto primero: la temporada más nueva). `candidatos` es una tabla de una
    columna `id` con valores de `columna`. La venta sale de un solo
    SUMMARIZECOLUMNS (no un CALCULATE por candidato)."""
    v, cand = f"_{prefijo}v", f"_{prefijo}cand"
    filtros_v = "".join(f",\n      {f}" for f in filtros)
    salida = (
        f"VAR {cand} = {candidatos}\n"
        f"VAR {v} = SELECTCOLUMNS(\n    SUMMARIZECOLUMNS(\n      {columna},\n      TREATAS( {cand}, {columna} ){filtros_v},\n"
        f"      \"@v\", {ventas}\n    ),\n    \"id\", {columna}, \"ventas\", [@v]\n  )\n"
    )
    if sin_venta:
        salida += (
            f"VAR _{prefijo}sin = SELECTCOLUMNS( EXCEPT( {cand}, SELECTCOLUMNS( {v}, \"id\", [id] ) ), \"id\", [id], \"ventas\", 0 )\n"
            f"VAR _{prefijo}top = TOPN( {limite}, UNION( {v}, _{prefijo}sin ), [ventas], DESC, [id], DESC )\n"
        )
    else:
        salida += f"VAR _{prefijo}top = TOPN( {limite}, {v}, [ventas], DESC, [id], ASC )\n"
    return salida


def dax_buscar(p: Any, md: dict) -> str:
    """Candidatos de modelo (referencia o descripción) y de tienda (nombre o
    código), con la venta de los últimos 365 días hasta el último dato."""
    texto, limite = validar_buscar(p)
    m = _medidas_de(md)
    t = texto_dax(texto)
    hasta = fecha_dax(md["fechaMaxima"]) if md.get("fechaMaxima") else "TODAY()"
    fecha = ref_columna(T_CALENDARIO, "Date")
    ultimo_anio = f"DATESBETWEEN( {fecha}, {hasta} - 364, {hasta} )"
    ref = ref_columna(T_PRODUCTOS, "Referencia_modelo")
    desc = ref_columna(T_PRODUCTOS, "Descripcion_modelo")
    mc = ref_columna(T_PRODUCTOS, "Modelo-Color")
    nombre_t = ref_columna(T_TIENDAS, "NombreTienda")
    id_t = ref_columna(T_TIENDAS, "TiendaID")

    def atributo(tabla: str, clave: str, columna: str) -> str:
        return f"VAR _i = [id] RETURN CALCULATE( MAX( {ref_columna(tabla, columna)} ), ALL( '{tabla}' ), {clave} = _i )"

    modelos = con_y_sin_venta(
        "m",
        f"DISTINCT( SELECTCOLUMNS( FILTER( ALL( {ref}, {desc}, {mc} ), "
        f"CONTAINSSTRING( {ref}, {t} ) || CONTAINSSTRING( {desc}, {t} ) || CONTAINSSTRING( {mc}, {t} ) ), \"id\", {ref} ) )",
        ref, m.ref("ventas") or "BLANK()", [ultimo_anio], limite,
    )
    tiendas = con_y_sin_venta(
        "t",
        f"DISTINCT( SELECTCOLUMNS( FILTER( ALL( {nombre_t}, {id_t} ), "
        f"NOT ISBLANK( {nombre_t} ) && ( CONTAINSSTRING( {nombre_t}, {t} ) || CONTAINSSTRING( {id_t}, {t} ) ) ), \"id\", {nombre_t} ) )",
        nombre_t, m.ref("ventas") or "BLANK()", [ultimo_anio], limite,
    )
    return (
        "EVALUATE\n"
        + modelos
        + tiendas
        + "RETURN UNION(\n"
        f"  SELECTCOLUMNS( _mtop, \"tipo\", \"modelo\", \"id\", [id], \"codigo\", [id],\n"
        f"    \"nombre\", {atributo(T_PRODUCTOS, ref, 'Descripcion_modelo')},\n"
        f"    \"detalle\", VAR _i = [id] RETURN CALCULATE( MAX( {ref_columna(T_PRODUCTOS, 'Codigo_de_temporada')} ) & \" · \" & MAX( {ref_columna(T_PRODUCTOS, 'Nombre_familia')} ), ALL( '{T_PRODUCTOS}' ), {ref} = _i ),\n"
        f"    \"imagen\", {atributo(T_PRODUCTOS, ref, 'URL_imagen_producto')},\n"
        "    \"ventas\", [ventas] ),\n"
        f"  SELECTCOLUMNS( _ttop, \"tipo\", \"tienda\", \"id\", [id],\n"
        f"    \"codigo\", {atributo(T_TIENDAS, nombre_t, 'TiendaID')},\n"
        "    \"nombre\", [id],\n"
        f"    \"detalle\", VAR _i = [id] RETURN CALCULATE( MAX( {ref_columna(T_TIENDAS, 'TipoTienda')} ) & \" · \" & MAX( {ref_columna(T_TIENDAS, 'Territorio')} ), ALL( '{T_TIENDAS}' ), {nombre_t} = _i ),\n"
        "    \"imagen\", BLANK(),\n"
        "    \"ventas\", [ventas] )\n"
        ")"
    )


def dax_ficha(p: Any) -> str:
    """La ficha de cada modelo-color de una referencia (`referencia`) o de una
    lista de modelos-color (`modelosColor`): atributos, foto y PVP (texto)."""
    if not isinstance(p, dict):
        raise ConfigError("el cuerpo tiene que ser un objeto JSON")
    mc = ref_columna(T_PRODUCTOS, "Modelo-Color")
    if p.get("referencia") is not None:
        filtro = f"TREATAS( {{ {texto_dax(codigo_modelo(p['referencia'], 'referencia'))} }}, {ref_columna(T_PRODUCTOS, 'Referencia_modelo')} )"
    else:
        lista = p.get("modelosColor")
        if not isinstance(lista, list) or not 1 <= len(lista) <= MAX_FICHA:
            raise ConfigError(f"hace falta 'referencia' o 'modelosColor' (lista de 1 a {MAX_FICHA})")
        codigos = list(dict.fromkeys(codigo_modelo(c, "modelosColor") for c in lista))
        filtro = f"TREATAS( {{ {', '.join(texto_dax(c) for c in codigos)} }}, {mc} )"
    pares = ",\n    ".join(f"{texto_dax(a)}, MAX( {ref_columna(T_PRODUCTOS, c)} )" for a, c in ATRIBUTOS_FICHA)
    return (
        "EVALUATE\n"
        f"SUMMARIZECOLUMNS(\n    {mc},\n    {ref_columna(T_PRODUCTOS, 'Referencia_modelo')},\n    {filtro},\n    {pares},\n"
        f"    \"tallas\", DISTINCTCOUNT( {ref_columna(T_PRODUCTOS, 'Codigo_de_talla')} )\n)\n"
        f"ORDER BY {mc}"
    )


# ---------------------------------------------------------------- despacho

INFORMES = (
    "resumen", "kpis", "tendencia", "productos", "imagenes", "buscar", "ficha", "ventasComite", "trafico", "meses",
    "pantalla",
)


def dax_informe(nombre: str, parametros: Any, md: dict) -> str:
    """Parámetros validados -> DAX. Lo que no pase la validación no genera DAX."""
    if nombre == "imagenes":
        return dax_imagenes(validar_codigos(parametros))
    if nombre == "resumen":
        return dax_resumen(md, validar_filtros(parametros, md))
    if nombre == "kpis":
        return dax_kpis(md, validar_filtros(parametros, md, agrupar_obligatorio=False))
    if nombre == "tendencia":
        return dax_tendencia(md, validar_filtros(parametros, md, agrupar_obligatorio=False))
    if nombre == "productos":
        return dax_productos(md, validar_filtros(parametros, md))
    if nombre == "pantalla":
        return dax_pantalla(md, parametros)
    if nombre == "buscar":
        return dax_buscar(parametros, md)
    if nombre == "ficha":
        return dax_ficha(parametros)
    if nombre in ("ventasComite", "trafico", "meses"):
        from informes_comite import dax_retail  # comité de dirección; importa de este módulo

        return dax_retail(nombre, parametros, md)
    raise LookupError(nombre)


def clave_cache(parametros: Any) -> str:
    """Los mismos parámetros en otro orden son la misma consulta."""
    return json.dumps(parametros, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
