"""Los informes de Finanzas (modelo Finanzas): la cuenta de pérdidas y
ganancias, legal y de gestión, a partir de los apuntes contables.

Mismo principio que el resto: el navegador manda parámetros de una lista
blanca y este módulo escribe el DAX. El modelo:

  LOL_PBIFINANCIALENTRIES  apuntes (CreditLC − DebitLC), por PostingDate
  LOL_PBIFINANCIALMODEL    el plan de cada estado: CODIGO_MODELO 4 balance,
                           5 PyG, 6 balance operativo, 7 PyG de gestión; filas
                           NIVEL_3 › NIVEL_4 › Nivel5_Limpio ordenadas por
                           VISUAL_ORDER
  CostCenter / _Dim2       nombres del código 1 (canal) y 2 (centro) de la
                           regla de distribución

Por qué no se usan las medidas «Total Base YTD PYG» del informe:

  · El periodo llega por TablaFechasFiltro, cuyas relaciones bidireccionales
    filtran también el plan de cuentas: las filas de subtotal (A, B, C, D,
    Margen bruto…), que no tienen apuntes, desaparecen. Aquí se devuelven las
    líneas con apuntes y los subtotales los suma el front con las reglas de
    `estructura` (las mismas posiciones PyG_POSICION_* del modelo).
  · La regularización de cierre (DocumentTypeCode -3) y la apertura (-2)
    ponen a cero la cuenta de resultados de un año cerrado: fuera, como ya hace
    «PyG 01.ImporteNeto».
  · La PyG de gestión, como la página del informe, sin canal en blanco ni INT
    (interco) y sin centro en blanco ni CTL099. Ojo: el filtro de esa página
    apunta a columnas de JournalEntryItem, que las medidas ya no usan; en
    Power BI hoy no filtra (el margen bruto sale cerca del 98 %).

Año anterior = las mismas fechas un año antes. Sin RLS: todos ven todo.
Sin red ni Power BI:  python prueba_informes.py
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from typing import Any

from informes import MAX_VALORES_FILTRO, Consultar, _entero, _fecha, _v, clave_cache, publico, ref_columna, texto_dax
from shared.config import ConfigError

__all__ = ["INFORMES", "construir_metadatos", "dax_informe", "publico", "clave_cache", "rango_anterior"]

T_APUNTES = "LOL_PBIFINANCIALENTRIES"
T_PLAN = "LOL_PBIFINANCIALMODEL"
T_CANALES = "CostCenter"
T_CENTROS = "CostCenter_Dim2"


def A(col: str) -> str:
    return ref_columna(T_APUNTES, col)


def P(col: str) -> str:
    return ref_columna(T_PLAN, col)


IMPORTE = f"SUM( {A('CreditLC')} ) - SUM( {A('DebitLC')} )"

#: Los estados que se sirven: clave → (CODIGO_MODELO, nombre, con filtro de gestión).
ESTADOS: dict[str, tuple[int, str, bool]] = {
    "pyg": (5, "Pérdidas y ganancias", False),
    "gestion": (7, "Cuenta de resultados de gestión", True),
}

#: Los balances: clave → (CODIGO_MODELO, nombre). Saldo = debe − haber acumulado
#: desde el primer apunte (el 01/01/2023 lleva la apertura como apuntes
#: normales) sin apertura ni cierre: así cuadra en cualquier fecha, también en
#: un 31 de diciembre ya cerrado, y el «Resultado del ejercicio» (129 + 6xx/7xx)
#: es lo que aún no se ha repartido.
BALANCES: dict[str, tuple[int, str]] = {
    "balance": (4, "Balance de situación"),
    "operativo": (6, "Balance operativo"),
}

SALDO = f"SUM( {A('DebitLC')} ) - SUM( {A('CreditLC')} )"
MAX_MESES = 25

#: Filtros de lista: clave → (columna de los apuntes, etiqueta).
FILTROS: dict[str, tuple[str, str]] = {
    "canal": ("DistributionRuleCode1", "Canal"),
    "centro": ("DistributionRuleCode2", "Centro de coste"),
    "sucursal": ("BranchCode", "Sucursal"),
}

#: Desgloses en columnas: clave → columnas por las que se agrupa.
POR: dict[str, tuple[str, ...]] = {
    "canal": (A("DistributionRuleCode1"),),
    "centro": (A("DistributionRuleCode2"),),
    "sucursal": (A("BranchCode"),),
    "mes": (ref_columna("Calendario", "Año"), ref_columna("Calendario", "Mes")),
}

#: Niveles de las filas.
NIVELES = (P("NIVEL_3"), P("NIVEL_4"), P("Nivel5_Limpio"))

#: Fuera siempre: apertura y regularización de cierre.
TIPOS_FUERA = ("-2", "-3")
#: Fuera en la PyG de gestión (lo que filtra la página del informe).
GESTION_FUERA = {"DistributionRuleCode1": ("", "INT"), "DistributionRuleCode2": ("", "CTL099")}

MAX_DIAS = 3 * 366


def rango_anterior(desde: date, hasta: date) -> tuple[date, date]:
    """Las mismas fechas un año antes (el 29 de febrero pasa al 28)."""

    def menos_un_ano(d: date) -> date:
        try:
            return d.replace(year=d.year - 1)
        except ValueError:
            return d.replace(year=d.year - 1, day=28)

    return menos_un_ano(desde), menos_un_ano(hasta)


def _dax_fecha(d: date) -> str:
    return f"DATE({d.year}, {d.month}, {d.day})"


def _pares(columnas: dict[str, str]) -> str:
    return ",\n    ".join(f"{texto_dax(a)}, {e}" for a, e in columnas.items())


def _lista(valores: tuple[str, ...] | list[str]) -> str:
    return "{ " + ", ".join(texto_dax(v) for v in valores) + " }"


# ---------------------------------------------------------------- metadatos


def _hay(inv: dict, tabla: str, col: str) -> bool:
    return any(x["nombre"] == col for x in inv.get(tabla, {}).get("columnas", []))


def construir_metadatos(inv: dict, consultar: Consultar) -> dict:
    if T_APUNTES not in inv or T_PLAN not in inv:
        raise ConfigError(f"el modelo de finanzas no tiene '{T_APUNTES}' / '{T_PLAN}'")
    filtros = {k: {"etiqueta": e} for k, (col, e) in FILTROS.items() if _hay(inv, T_APUNTES, col)}

    def opciones(clave: str) -> list[dict]:
        col = FILTROS[clave][0]
        nombre = None
        if clave == "canal" and _hay(inv, T_CANALES, "Nombre de centro de coste"):
            nombre = f"CALCULATE( MAX( {ref_columna(T_CANALES, 'Nombre de centro de coste')} ) )"
        if clave == "centro" and _hay(inv, T_CENTROS, "Nombre de centro de coste"):
            nombre = f"CALCULATE( MAX( {ref_columna(T_CENTROS, 'Nombre de centro de coste')} ) )"
        extra = f', "nombre", {nombre}' if nombre else ""
        filas = consultar(f'EVALUATE SUMMARIZECOLUMNS( {A(col)}, "apuntes", COUNTROWS( \'{T_APUNTES}\' ){extra} )')
        salida = [
            {"valor": "" if _v(f, col) in (None, "") else str(_v(f, col)), "nombre": str(_v(f, "nombre") or ""), "apuntes": _v(f, "apuntes") or 0}
            for f in filas
        ]
        return sorted(salida, key=lambda x: (x["valor"] == "", -x["apuntes"]))[:MAX_VALORES_FILTRO]

    def estructura(codigo: int) -> list[dict]:
        filas = consultar(
            f"""EVALUATE
CALCULATETABLE(
  GROUPBY( '{T_PLAN}', {P("NIVEL_1")}, {P("NIVEL_2")}, {P("NIVEL_3")},
    "orden", MINX( CURRENTGROUP(), {P("VISUAL_ORDER")} ),
    "ordenN3", MINX( CURRENTGROUP(), {P("ORDER_N3")} ),
    "cuentas", COUNTX( CURRENTGROUP(), 1 ) ),
  {P("CODIGO_MODELO")} = {codigo}
)"""
        )
        return sorted(
            ({"nivel1": _v(f, "NIVEL_1"), "nivel2": _v(f, "NIVEL_2"), "nombre": _v(f, "NIVEL_3"), "orden": _v(f, "orden"), "ordenN3": _v(f, "ordenN3"), "cuentas": _v(f, "cuentas")} for f in filas),
            key=lambda x: x["orden"] or 0,
        )

    with ThreadPoolExecutor(max_workers=6) as hilos:
        f_rango = hilos.submit(
            consultar,
            f"EVALUATE ROW( \"desde\", MIN( {A('PostingDate')} ), \"hasta\", MAX( {A('PostingDate')} ), \"apuntes\", COUNTROWS( '{T_APUNTES}' ) )",
        )
        f_opciones = {k: hilos.submit(opciones, k) for k in filtros}
        f_estructuras = {k: hilos.submit(estructura, codigo) for k, (codigo, _, _) in ESTADOS.items()}
        f_balances = {k: hilos.submit(estructura, codigo) for k, (codigo, _) in BALANCES.items()}
        rango = (f_rango.result() or [{}])[0]
        opciones_filtros = {k: f.result() for k, f in f_opciones.items()}
        estructuras = {k: f.result() for k, f in f_estructuras.items()}
        balances = {k: f.result() for k, f in f_balances.items()}

    hasta = str(_v(rango, "hasta") or "")[:10]
    return {
        "modelo": "Finanzas",
        "fechaMinima": str(_v(rango, "desde") or "")[:10],
        "fechaMaxima": hasta,
        "apuntes": _v(rango, "apuntes"),
        "estados": {
            k: {"nombre": nombre, "gestion": gestion, "lineas": estructuras[k], "subtotales": subtotales(k, estructuras[k])}
            for k, (_, nombre, gestion) in ESTADOS.items()
        },
        "balances": {k: {"nombre": nombre, "lineas": balances[k]} for k, (_, nombre) in BALANCES.items()},
        "filtros": filtros,
        "opcionesFiltros": opciones_filtros,
        "gestionFuera": {FILTROS_INV[c]: list(v) for c, v in GESTION_FUERA.items()},
        "tiposFuera": list(TIPOS_FUERA),
    }


FILTROS_INV = {col: k for k, (col, _) in FILTROS.items()}


def subtotales(estado: str, lineas: list[dict]) -> list[dict]:
    """Las filas de subtotal de un estado y cómo se suman.

    Cada una: `orden` (dónde va), `entre` (suma las líneas con orden en esos
    intervalos abiertos) y `mas` (más otros subtotales, por clave). Los nombres
    y posiciones salen del plan: son filas de una sola cuenta sin apuntes.
    """
    por_nombre = {str(x["nombre"] or "").upper(): x for x in lineas}

    def buscar(prefijo: str) -> dict | None:
        return next((x for n, x in por_nombre.items() if n.startswith(prefijo)), None)

    if estado == "pyg":
        a, b, c, d = buscar("A)"), buscar("B)"), buscar("C)"), buscar("D)")
        if not all((a, b, c, d)):
            return []
        return [
            {"clave": "A", "nombre": a["nombre"], "orden": a["orden"], "entre": [[0, a["orden"]]], "mas": []},
            {"clave": "B", "nombre": b["nombre"], "orden": b["orden"], "entre": [[a["orden"], b["orden"]]], "mas": []},
            {"clave": "C", "nombre": c["nombre"], "orden": c["orden"], "entre": [], "mas": ["A", "B"]},
            {"clave": "D", "nombre": d["nombre"], "orden": d["orden"], "entre": [[c["orden"], d["orden"]]], "mas": ["C"]},
        ]
    if estado == "gestion":
        mb, tg = buscar("MARGEN BRUTO"), buscar("TOTAL GASTOS")
        if not (mb and tg):
            return []
        return [
            {"clave": "MB", "nombre": mb["nombre"], "orden": mb["orden"], "entre": [[0, mb["orden"]]], "mas": []},
            {"clave": "TG", "nombre": tg["nombre"], "orden": tg["orden"], "entre": [[mb["orden"], tg["orden"]]], "mas": []},
            # No está en el plan: margen bruto menos los gastos de explotación.
            {"clave": "RG", "nombre": "RESULTADO DE GESTIÓN (EBITDA)", "orden": tg["orden"] + 0.5, "entre": [], "mas": ["MB", "TG"]},
        ]
    return []


# ------------------------------------------------------------------ validar


def _validar(p: Any, md: dict) -> dict:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    estado = p.get("estado") or "pyg"
    if estado not in ESTADOS:
        raise ConfigError(f"'estado' tiene que ser uno de {list(ESTADOS)}")
    desde = _fecha(p.get("desde"), "desde")
    hasta = _fecha(p.get("hasta"), "hasta")
    if hasta < desde:
        raise ConfigError("'hasta' no puede ser anterior a 'desde'")
    if (hasta - desde).days > MAX_DIAS:
        raise ConfigError("el periodo no puede pasar de tres años")
    crudos = p.get("filtros") or {}
    if not isinstance(crudos, dict):
        raise ConfigError("'filtros' tiene que ser un objeto")
    filtros: dict[str, list[str]] = {}
    for clave, valores in crudos.items():
        if clave not in md.get("filtros", {}):
            raise ConfigError(f"filtro desconocido: {clave!r}")
        if not isinstance(valores, list) or len(valores) > MAX_VALORES_FILTRO or not all(isinstance(v, str) and len(v) <= 60 for v in valores):
            raise ConfigError(f"'filtros.{clave}' tiene que ser una lista de textos")
        if valores:
            filtros[clave] = valores
    gestion = p.get("gestion")
    if gestion is not None and not isinstance(gestion, bool):
        raise ConfigError("'gestion' tiene que ser true o false")
    return {
        "estado": estado,
        "desde": desde,
        "hasta": hasta,
        "filtros": filtros,
        # Por defecto, lo que manda el estado (la PyG de gestión, con el filtro).
        "gestion": ESTADOS[estado][2] if gestion is None else gestion,
    }


def _en(col: str, valores: tuple[str, ...] | list[str]) -> str:
    """`col IN {…}`; "" casa también con BLANK (en DAX, IN no los iguala)."""
    ref = A(col)
    condicion = f"{ref} IN {_lista(valores)}"
    return f"( {condicion} || ISBLANK( {ref} ) )" if "" in valores else condicion


def _filtros_dax(v: dict) -> list[str]:
    """Filtros de tabla para SUMMARIZECOLUMNS / CALCULATETABLE."""
    salida = [
        f"TREATAS( {{ {ESTADOS[v['estado']][0]} }}, {P('CODIGO_MODELO')} )",
        f"FILTER( ALL( {A('DocumentTypeCode')} ), NOT {A('DocumentTypeCode')} IN {_lista(TIPOS_FUERA)} )",
    ]
    for clave, valores in v["filtros"].items():
        col = FILTROS[clave][0]
        salida.append(f"FILTER( ALL( {A(col)} ), {_en(col, valores)} )")
    if v["gestion"]:
        for col, fuera in GESTION_FUERA.items():
            salida.append(f"FILTER( ALL( {A(col)} ), NOT {_en(col, fuera)} )")
    return salida


# ------------------------------------------------------------------ informes


def dax_cuenta(p: Any, md: dict) -> str:
    """Las líneas del estado con importe, del periodo y del año anterior.

    `nivel` 3 (secciones), 4 (subgrupos de `padres.n3`) o 5 (cuentas de
    `padres.n3` › `padres.n4`); `por` desglosa en columnas (canal, centro,
    sucursal o mes; solo con nivel 3).
    """
    v = _validar(p, md)
    nivel = _entero(p.get("nivel"), "nivel", 3, 5, 3)
    por = p.get("por") or ""
    if por and por not in POR:
        raise ConfigError(f"'por' tiene que ser uno de {list(POR)} o vacío")
    if por and nivel != 3:
        raise ConfigError("'por' solo va con nivel 3")
    padres = p.get("padres") or {}
    if not isinstance(padres, dict):
        raise ConfigError("'padres' tiene que ser un objeto")
    filtros = _filtros_dax(v)
    for i, clave in enumerate(("n3", "n4")[: nivel - 3]):
        valor = padres.get(clave)
        if not isinstance(valor, str) or not valor or len(valor) > 200:
            raise ConfigError(f"'padres.{clave}' hace falta para el nivel {nivel}")
        filtros.append(f"TREATAS( {{ {texto_dax(valor)} }}, {NIVELES[i]} )")
    anterior = rango_anterior(v["desde"], v["hasta"])
    actual = f"DATESBETWEEN( 'Calendario'[Date], {_dax_fecha(v['desde'])}, {_dax_fecha(v['hasta'])} )"
    previo = f"DATESBETWEEN( 'Calendario'[Date], {_dax_fecha(anterior[0])}, {_dax_fecha(anterior[1])} )"
    grupos = [*NIVELES[:nivel - 2], *POR.get(por, ())]
    if por == "mes":
        # Calendario está marcado como tabla de fechas: un filtro sobre Date
        # quita el de Año/Mes. Por meses, el periodo va como filtro de la tabla
        # y el año anterior se desplaza mes a mes.
        filtros.append(actual)
        columnas = {
            "orden": f"MIN( {P('VISUAL_ORDER')} )",
            "actual": f"CALCULATE( {IMPORTE} )",
            "anterior": f"CALCULATE( {IMPORTE}, DATEADD( 'Calendario'[Date], -1, YEAR ) )",
        }
    else:
        columnas = {
            "orden": f"MIN( {P('VISUAL_ORDER')} )",
            "actual": f"CALCULATE( {IMPORTE}, {actual} )",
            "anterior": f"CALCULATE( {IMPORTE}, {previo} )",
        }
    tabla = f"""SUMMARIZECOLUMNS(
    {", ".join(grupos)},
    {", ".join(filtros)},
    {_pares(columnas)}
  )"""
    # Sin importe en ninguno de los dos periodos, la fila no dice nada.
    return f"EVALUATE\nFILTER(\n  {tabla},\n  NOT ISBLANK( [actual] ) || NOT ISBLANK( [anterior] )\n)\nORDER BY [orden]"


# ------------------------------------------------------------------ balance


def _validar_balance(p: Any) -> tuple[int, date, date | None]:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    estado = p.get("estado") or "balance"
    if estado not in BALANCES:
        raise ConfigError(f"'estado' tiene que ser uno de {list(BALANCES)}")
    fecha = _fecha(p.get("fecha"), "fecha")
    comparar = _fecha(p.get("comparar"), "comparar") if p.get("comparar") else None
    return BALANCES[estado][0], fecha, comparar


def _filtros_balance(codigo: int) -> list[str]:
    return [
        f"TREATAS( {{ {codigo} }}, {P('CODIGO_MODELO')} )",
        f"FILTER( ALL( {A('DocumentTypeCode')} ), NOT {_en('DocumentTypeCode', TIPOS_FUERA)} )",
    ]


def _hasta(d: date) -> str:
    return f"CALCULATE( {SALDO}, FILTER( ALL( 'Calendario'[Date] ), 'Calendario'[Date] <= {_dax_fecha(d)} ) )"


def dax_balance(p: Any) -> str:
    """Saldos a `fecha` (y a `comparar`) por NIVEL_1 › NIVEL_2 › NIVEL_3, o el
    detalle de un NIVEL_3 (nivel 4) o de un NIVEL_4 (nivel 5). Debe − haber."""
    codigo, fecha, comparar = _validar_balance(p)
    nivel = _entero(p.get("nivel"), "nivel", 3, 5, 3)
    padres = p.get("padres") or {}
    if not isinstance(padres, dict):
        raise ConfigError("'padres' tiene que ser un objeto")
    filtros = _filtros_balance(codigo)
    for i, clave in enumerate(("n3", "n4")[: nivel - 3]):
        valor = padres.get(clave)
        if not isinstance(valor, str) or not valor or len(valor) > 200:
            raise ConfigError(f"'padres.{clave}' hace falta para el nivel {nivel}")
        filtros.append(f"TREATAS( {{ {texto_dax(valor)} }}, {NIVELES[i]} )")
    grupos = [P("NIVEL_1"), P("NIVEL_2"), *NIVELES[: nivel - 2]]
    columnas = {"orden": f"MIN( {P('VISUAL_ORDER')} )", "actual": _hasta(fecha)}
    if comparar:
        columnas["anterior"] = _hasta(comparar)
    condicion = "NOT ISBLANK( [actual] )" + (" || NOT ISBLANK( [anterior] )" if comparar else "")
    return f"""EVALUATE
FILTER(
  SUMMARIZECOLUMNS(
    {", ".join(grupos)},
    {", ".join(filtros)},
    {_pares(columnas)}
  ),
  {condicion}
)
ORDER BY [orden]"""


def dax_balance_meses(p: Any) -> str:
    """Saldo de cada NIVEL_2 al cierre de cada mes entre `desde` y `fecha` (el
    último mes, a `fecha`)."""
    codigo, fecha, _ = _validar_balance(p)
    desde = _fecha(p.get("desde"), "desde")
    if desde > fecha:
        raise ConfigError("'desde' no puede ser posterior a 'fecha'")
    if (fecha.year - desde.year) * 12 + fecha.month - desde.month >= MAX_MESES:
        raise ConfigError(f"como mucho {MAX_MESES} meses")
    fin = _dax_fecha(fecha)
    return f"""EVALUATE
SUMMARIZECOLUMNS(
    'Calendario'[Año], 'Calendario'[Mes], {P("NIVEL_1")}, {P("NIVEL_2")},
    DATESBETWEEN( 'Calendario'[Date], {_dax_fecha(desde)}, {fin} ),
    {", ".join(_filtros_balance(codigo))},
    "orden", MIN( {P('VISUAL_ORDER')} ),
    "saldo", VAR cierre = MIN( MAX( 'Calendario'[Date] ), {fin} )
      RETURN CALCULATE( {SALDO}, FILTER( ALL( 'Calendario' ), 'Calendario'[Date] <= cierre ) )
)
ORDER BY 'Calendario'[Año], 'Calendario'[Mes]"""


# ---------------------------------------------------- comité: periodos medios

#: Periodo medio de cobro multimarca (PMC), de pago de producto y de servicios
#: (PMP), como los define el comité:
#:
#:   PM = saldo medio de fin de mes / (compras o facturado, IVA incluido, de
#:        los últimos 12 meses cerrados) × 365
#:
#: Clientes: cuentas 430–437, 490 y 493; sucursales 4, 5 y 6; interlocutor
#: que empieza por «M» (los clientes multimarca de SAP: el modelo Finanzas no
#: tiene el tipo de cliente; de los 3.339 «M» del maestro de clientes del
#: modelo B2B, 79 son agentes o interco, y quitarlos mueve el PMC menos de una
#: décima de día). Facturado = facturas (13) y abonos (14) de clientes: el
#: cargo en la 430 ya lleva el IVA.
#: Proveedores 400 y 401 contra el grupo 60; acreedores 410 y 411 contra el
#: grupo 62. Las compras del grupo van sin IVA: el front aplica `IVA` (21 %).
PM_CLIENTES = ("430", "431", "432", "433", "434", "435", "436", "437", "490", "493")
PM_INTERLOCUTOR_CLIENTES = "M"
PM_SUCURSALES = ("4", "5", "6")
PM_TIPOS_FACTURA = ("13", "14")
PM_PROVEEDORES = ("400", "401")
PM_ACREEDORES = ("410", "411")
PM_COMPRAS_PRODUCTO = "60"
PM_COMPRAS_SERVICIOS = "62"
PM_MESES = 12

#: Saldos del bloque de deuda del comité, por prefijo de cuenta (todas las de
#: ese prefijo, estén o no en el plan del balance: 170004–170007, por ejemplo,
#: no están en ninguna línea de los balances del modelo).
SALDOS: dict[str, tuple[str, ...]] = {
    "deudaLP": ("170",),
    "deudaCP": ("520",),
    "caja": ("57",),
}


def _prefijos(col: str, prefijos: tuple[str, ...]) -> str:
    """`LEFT( col, n ) IN { … }` por cada longitud de prefijo."""
    por_largo: dict[int, list[str]] = {}
    for p in prefijos:
        por_largo.setdefault(len(p), []).append(p)
    return " || ".join(f"LEFT( {A(col)}, {n} ) IN {_lista(ps)}" for n, ps in sorted(por_largo.items()))


def _cuentas(prefijos: tuple[str, ...]) -> str:
    return f"FILTER( ALL( {A('AccountCode')} ), {_prefijos('AccountCode', prefijos)} )"



def meses_cerrados(fecha: date, meses: int) -> tuple[date, date]:
    """Los `meses` meses cerrados antes del mes de `fecha`: (primer día, último día)."""
    fin = date.fromordinal(date(fecha.year, fecha.month, 1).toordinal() - 1)
    total = fin.year * 12 + fin.month - 1 - (meses - 1)
    return date(total // 12, total % 12 + 1, 1), fin


def dax_periodos_medios(p: Any) -> str:
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    fecha = _fecha(p.get("fecha"), "fecha")
    meses = _entero(p.get("meses"), "meses", 1, 24, PM_MESES) or PM_MESES
    inicio, fin = meses_cerrados(fecha, meses)
    tipos = f"FILTER( ALL( {A('DocumentTypeCode')} ), NOT {_en('DocumentTypeCode', TIPOS_FUERA)} )"
    clientes = [
        _cuentas(PM_CLIENTES),
        f"FILTER( ALL( {A('BusinessPartnerCode')} ), LEFT( {A('BusinessPartnerCode')}, 1 ) = {texto_dax(PM_INTERLOCUTOR_CLIENTES)} )",
        f"TREATAS( {_lista(PM_SUCURSALES)}, {A('BranchCode')} )",
    ]
    hasta_cierre = "FILTER( ALL( 'Calendario' ), 'Calendario'[Date] <= _cierre )"

    def saldo(filtros: list[str], signo: str = "") -> str:
        return (
            f"VAR _cierre = MAX( 'Calendario'[Date] ) RETURN {signo}CALCULATE( {SALDO}, "
            + ", ".join([*filtros, tipos, hasta_cierre])
            + " )"
        )

    def movimiento(filtros: list[str]) -> str:
        return f"CALCULATE( {SALDO}, {', '.join(filtros)} )"

    columnas = {
        "saldoClientes": saldo(clientes),
        "facturadoClientes": movimiento([*clientes, f"TREATAS( {_lista(PM_TIPOS_FACTURA)}, {A('DocumentTypeCode')} )"]),
        # Proveedores y acreedores: saldo acreedor en positivo.
        "saldoProveedores": saldo([_cuentas(PM_PROVEEDORES)], "-"),
        "comprasProducto": movimiento([_cuentas((PM_COMPRAS_PRODUCTO,)), tipos]),
        "saldoAcreedores": saldo([_cuentas(PM_ACREEDORES)], "-"),
        "comprasServicios": movimiento([_cuentas((PM_COMPRAS_SERVICIOS,)), tipos]),
    }
    return f"""EVALUATE
SUMMARIZECOLUMNS(
    'Calendario'[Año], 'Calendario'[Mes],
    DATESBETWEEN( 'Calendario'[Date], {_dax_fecha(inicio)}, {_dax_fecha(fin)} ),
    {_pares(columnas)}
)
ORDER BY 'Calendario'[Año], 'Calendario'[Mes]"""


def dax_saldos(p: Any) -> str:
    """Saldo (debe − haber) de cada cuenta de deuda y caja a `fecha` (y a `comparar`)."""
    if not isinstance(p, dict):
        raise ConfigError("los parámetros tienen que ser un objeto JSON")
    fecha = _fecha(p.get("fecha"), "fecha")
    comparar = _fecha(p.get("comparar"), "comparar") if p.get("comparar") else None
    todos = tuple(x for ps in SALDOS.values() for x in ps)
    grupo = "SWITCH( TRUE(), " + ", ".join(
        f"{_prefijos('AccountCode', ps)}, {texto_dax(clave)}" for clave, ps in SALDOS.items()
    ) + ", BLANK() )"
    columnas = {"actual": _hasta(fecha)}
    if comparar:
        columnas["anterior"] = _hasta(comparar)
    condicion = "NOT ISBLANK( [actual] )" + (" || NOT ISBLANK( [anterior] )" if comparar else "")
    nombre = (
        f"VAR _c = {A('AccountCode')} RETURN CALCULATE( MAX( {P('NOMBRE_CUENTA')} ), "
        f"ALL( '{T_PLAN}' ), {P('CODIGO_CUENTA')} = _c )"
    )
    return f"""EVALUATE
ADDCOLUMNS(
  FILTER(
    SUMMARIZECOLUMNS(
      {A('AccountCode')},
      {_cuentas(todos)},
      FILTER( ALL( {A('DocumentTypeCode')} ), NOT {_en('DocumentTypeCode', TIPOS_FUERA)} ),
      {_pares(columnas)}
    ),
    {condicion}
  ),
  "grupo", {grupo},
  "nombre", {nombre}
)
ORDER BY {A('AccountCode')}"""


# ---------------------------------------------------------------- despacho

INFORMES = ("cuenta", "balance", "balanceMeses", "periodosMedios", "saldos")


def dax_informe(nombre: str, parametros: Any, md: dict, usuario: str = "") -> str:
    del usuario  # sin RLS
    if nombre == "cuenta":
        return dax_cuenta(parametros, md)
    if nombre == "balance":
        return dax_balance(parametros)
    if nombre == "balanceMeses":
        return dax_balance_meses(parametros)
    if nombre == "periodosMedios":
        return dax_periodos_medios(parametros)
    if nombre == "saldos":
        return dax_saldos(parametros)
    raise LookupError(nombre)
