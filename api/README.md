# API del Portal BI · modelos semánticos SgiRetail, B2BSalesOrder, TransportsTracking, Plan de Servicio B2B, PurchaseOrders, Finanzas y Stock

Azure Function (Python, modelo v2) que lee los **modelos semánticos de Power
BI** del portal y los sirve como JSON, para poder programar el portal en React
sin tocar Power BI desde el navegador.

Mismo camino que `/api/ops/compras` de la API de Operaciones
(`Lola-Seguimiento-Compras`): `POST executeQueries`, que **sólo admite
`EVALUATE`**. El cliente (`shared/powerbi.py`) está copiado de ahí sin cambios;
no expone ningún método que escriba.

- Área de trabajo: `PowerBI Lola :: Test` (`ada8506c-…`)
- Modelo: `SgiRetail` (`d60342f1-…`), 25 tablas, refresco programado
- Modelo: `B2BSalesOrder` (`96734227-…`, `DATASET_B2B`), pedidos de venta B2B
- Modelo: `TransportsTracking` (`026b01c0-…`, `DATASET_TRANSPORT`), envíos B2B y B2C
- Modelo: Plan de Servicio B2B (`bef6e96c-…`, `DATASET_SERVICEPLAN`), cartera pendiente
- Modelo: `PurchaseOrders` (`cec58152-…`, `DATASET_COMPRAS`), pedidos a proveedor y recepción
- Modelo: Finanzas (`f40939af-…`, `DATASET_FINANZAS`), apuntes contables
- Modelo: Stock (`2931e099-…`, `DATASET_STOCK`), foto del stock de la red

Cada modelo con informes es un módulo `informes_*.py` registrado en `MODELOS`
de `function_app.py`: `sgiretail` → `informes.py`, `b2b`, `transport`,
`serviceplan`, `compras`, `finanzas` y `stock`. El comité de dirección no es un
modelo: `informes_comite.py` añade informes a `sgiretail` y a `b2b`.

## Endpoints

| Ruta | Qué devuelve |
|---|---|
| `GET /api/sgiretail` | las tablas del modelo: nombre, oculta, nº de columnas |
| `GET /api/sgiretail/{tabla}` | filas · `?top=100` (máximo 1000) |
| `GET /api/sgiretail/{tabla}/esquema` | columnas y tipos de esa tabla |
| `GET /api/informes/sgiretail/metadatos` | todo lo que un panel necesita al abrir (ver abajo) |
| `POST /api/informes/sgiretail/{nombre}` | un informe con nombre: `resumen`, `kpis`, `tendencia`, `productos`, `imagenes`, `buscar`, `ficha`, `pantalla` y los del comité `ventasComite`, `trafico`, `meses` |
| `GET /api/informes/b2b/metadatos` | temporadas, fechas, opciones de `DimensionB2B1..3` y de los filtros B2B |
| `POST /api/informes/b2b/{nombre}` | informe B2B con nombre: `productos`, `tabla`, `totales`, `motivos`, `facturacion`, `pedido`, `buscar`, `pantalla` y `organica` (ver «Informes B2B») |
| `GET /api/informes/transport/metadatos` | rango de fechas, valores de los filtros y dimensiones de transportes |
| `POST /api/informes/transport/{nombre}` | informe de transportes: `resumen`, `agrupado`, `envios`, `ciclo`, `transportistas` (ver «Informes de transportes») |
| `POST /api/informes/serviceplan/{nombre}` | plan de servicio: `resumen`, `agrupado`, `lineas` |
| `POST /api/informes/stock/{nombre}` | stock: `resumen`, `agrupado`, `modelos`, `reposicion`, `tallas`, `cobertura`, `modelo` |
| `POST /api/informes/compras/{nombre}` | compras: `resumen`, `agrupado`, `calendario`, `plazos`, `rmt`, `tiemposRmt`, `pedido`, `abiertas` |
| `POST /api/informes/finanzas/{nombre}` | finanzas: `cuenta`, `balance`, `balanceMeses`, `periodosMedios`, `saldos` |

Todo modelo de `MODELOS` tiene su `GET /api/informes/{modelo}/metadatos`. Un
informe que no existe devuelve 404 con la lista de los que hay.
| `POST /api/sgiretail/consulta` | DAX propio · **apagado** salvo `PERMITIR_DAX_LIBRE=true` (403) |
| `GET /api/salud` | identidad con la que lee, modelo y último refresco |

### Informes con nombre: el DAX lo escribe el servidor

Los paneles React **no mandan DAX**: mandan parámetros, y `informes.py` los
valida y escribe el DAX con plantillas fijas. Antes el navegador construía el
DAX y lo enviaba a `/consulta`, lo que daba a cualquier usuario autorizado el
modelo entero con la identidad de la Function.

```jsonc
// POST /api/informes/sgiretail/resumen
{
  "desde": "2026-01-01", "hasta": "2026-12-07", "periodo": "Año",
  "categoria": "Todas",
  "agrupar":  [{ "tabla": "LOL_PBITIENDAS", "columna": "TipoTienda" }],
  "filtros":  [{ "campo": { "tabla": "LOL_PBITIENDAS", "columna": "TipoTienda" }, "valores": ["TIENDA", "ONLINE"] }],
  "contiene": [{ "campo": { "tabla": "LOL_PBITIENDAS", "columna": "NombreTienda" }, "texto": "Gran Vía" }]
}
```

`filtros`, `contiene`, `categoria` y `temporada` valen igual en todos los
informes. `productos` admite además `limite` (tope total de filas, hasta 1500)
y `porGrupo` (1–100): con él, el ranking es por grupo (los N más vendidos de
cada combinación de `agrupar`, columna `Puesto`) en vez de un TOPN global.

- **Lista blanca.** Un campo sólo entra si está entre los que publica
  `metadatos` (parámetros de campo `DimensionesB2C1..3` y filtros del panel);
  una temporada, si existe en el modelo. Todo lo demás es 400 **antes** de
  escribir DAX. Los textos se escapan (`"` → `""`).
- **Contrato de medidas.** Se piden por nombre exacto (`informes.CONTRATO`),
  verificado contra `INFO.VIEW.MEASURES()` el 07/12/2026. Si falta una
  obligatoria (`Ventas`, `Ventas_YTD`…), `metadatos` falla diciendo cuál; si
  falta una opcional, su columna sale vacía y se avisa en `metadatos.avisos`.
  Antes se buscaban por expresión regular y un renombrado podía colar otra.
- **Cache por refresco.** `metadatos` e informes se guardan con el `endTime` del
  último refresco en la clave: mismos parámetros (en cualquier orden) = cero
  consultas a Power BI hasta el siguiente refresco.
- **Fechas del modelo.** `metadatos` trae `fechaMaxima` (último día con ventas),
  `fechaMinima` y `temporadaActual` (la que más vende en las últimas 4 semanas):
  los paneles ya no llevan fechas fijas en el código.

Medido contra el modelo real el 07/12/2026: `metadatos` ~2 s (una docena de
consultas en paralelo, una vez por refresco), `resumen` 0,65 s, `kpis` 0,66 s,
`tendencia` 0,42 s, `productos` 0,33 s.

### Informes B2B (`informes_b2b.py`)

Mismas reglas (lista blanca, escapado, cache por refresco), sobre el hecho en
vez de medidas, replicando la medida `'HTML Catálogo B2B'` del informe PBIR:
importe bruto (`ImporteBruto`), unidades (`VALUE(Qty)`), fuera `Canceled = "Y"`
e `IsIncidence = "Y"`, `DocDate <= hasta`.

```jsonc
// POST /api/informes/b2b/productos
{
  "hasta": "2026-12-07", "temporada": "S26",          // desde: opcional
  "agrupar": [{ "tabla": "LOL_PBIMODELITEM", "columna": "Categoria" }],
  "orden": "ventas",                                  // | "unidades" | "pvp"
  "porGrupo": 10, "limite": 1500,
  "filtros":  [{ "campo": { "tabla": "LOL_PBIMODELITEM", "columna": "GrupodeArt" }, "valores": ["MAITE"] }],
  "contiene": [{ "campo": { "tabla": "LOL_PBICLIENTES", "columna": "RazonSocial" }, "texto": "MODA" }]
}
```

Devuelve por modelo-color `VentaNeta`, `Cantidad`, `PVP` (numérico: el texto
«229.000000» se convierte con coma, porque `VALUE` en el modelo es-ES lo leería
como 229 millones), `Puesto`, `Articulo`, `Imagen`, `Tipo` y `Marca`.
Medido el 08/12/2026: `metadatos` ~6 s (una vez por refresco), `productos`
0,3–0,5 s; con «cliente contiene» ~5 s (325.000 clientes).

#### Vistas de medidas: `tabla` y `totales`

Las páginas Análisis temporada, Análisis servicio por temporada, Previsión del
mes e Incidencias y devoluciones usan **las medidas del modelo** por nombre
(`VISTAS` en `informes_b2b.py`: columnas, tarjetas, formato y niveles por
defecto de cada una). El contexto replica los segmentadores del informe:
temporada en `LOL_PBISEASON[Code]` y `TemporadasUsadas[Code]` (de ahí lee
`[TemporadaSeleccionada]`), y `Calendario[Date] <= hasta` (de ahí
`[FechaLimiteSeleccionada]`). Previsión no lleva fecha: sus medidas van con el
mes de hoy. Una medida que falta en el modelo sale `BLANK()` y un aviso en
`metadatos`; los nombres de medida no llegan al navegador.

```jsonc
// POST /api/informes/b2b/tabla   (totales: igual, sin agrupar)
{
  "vista": "servicio",                        // temporada | servicio | prevision | incidencias
  "hasta": "2026-12-07", "temporada": "F26",  // obligatoria en temporada e incidencias
  "agrupar": [{ "tabla": "PedidosB2B", "columna": "NumeroPedido" }],
  // el padre desplegado va como un filtro más; Año y similares, como número
  "filtros": [{ "campo": { "tabla": "Calendario", "columna": "Año" }, "valores": [2025] }]
}
```

`tabla` devuelve una fila por valor del nivel (alias de columna como clave);
`totales`, una fila con las columnas y las tarjetas (`t_<alias>`). El front
pide cada nivel al desplegar. Medido el 08/12/2026: primer nivel 0,4–4 s
(servicio por agente es la más lenta), niveles de detalle 0,3–1 s.

**Accesos.** El modelo no tiene roles RLS y, por ahora, todos ven todo. El
enganche para filtrar por persona es `informes_b2b.filtros_de_usuario` +
`FILTRA_POR_USUARIO`: al encenderlo, `function_app` le pasa la identidad y la
cache de informes se parte por usuario.

### Muestrario (B2B)

`muestrario` en `productos`, `tabla`, `totales`, `motivos` y `facturacion`: `""` (incluido), `"sin"` o
`"solo"`. Muestrario = clientes del grupo **Agents** (las cuentas «(Muestrario)»
de los agentes y Ferias Sms) **y** lo servido desde los almacenes de muestras
`4-C002L` / `4-C402L` (en pedidos, albaranes, facturas, abonos, devoluciones y
solicitudes). Sustituye a la columna `EsMuestra`, que se dejaba Ferias Sms y
marcaba por error a «Sms SRL». El front lo deja fuera por defecto: lo servido
sin facturar es casi todo muestrario (las muestras no se facturan).

Previsión del mes admite además `servicioHasta` (AAAA-MM-DD; por defecto, el fin
del mes en curso: el segmentador «Hasta Fecha Servicio» sobre `Fecha Fin pedido
venta`, sin fechas en blanco) y `totalLook` (`"solo"` / `"sin"`, el interruptor
`MostrarTotalLook`). Sus niveles propios (fecha fin de servicio, disponibilidad
del artículo, lanzamiento de picking, bloqueado) llegan en
`metadatos.vistas.prevision.dimensiones`.

### Cancelaciones y devoluciones por motivo: `motivos` (`informes_b2b_motivos.py`)

El cuadro de Bi2Go «Cancelaciones / Devoluciones F26 vs F25», temporada completa
contra su comparable (`CompareSeason`, si no `TemporadaAnterior`):

```jsonc
{ "tipo": "cancelacion",          // o "devolucion"
  "temporada": "F26",
  "motivo": "Calidad",            // opcional: para bajar de nivel
  "nivel": { "tabla": "…", "columna": "…" },  // o "documento" (pedido / abono)
  "total": true,                  // opcional: una fila con el total
  "muestrario": "sin", "filtros": [ … ], "contiene": [ … ] }
```

Cancelación = `VentasIncidencias[ImporteNetoML]` por `IncidenciaMotivo`;
devolución = `−LOL_PBICREDITNOTESSALES[NetAmt_EUR]` por `RMAMotiveCod` (el código
se traduce a nombre en el servidor: 1 Deferencia comercial, 2 Calidad, 3 Error en
servicio, 4 Fuera de plazo, 5 Cambio de temporada, 7 Refacturación; el resto,
«Motivo N»; en blanco o texto libre, «Sin motivo»). Cada fila trae `actual`,
`comparada`, `documentos`, `documentosComparada` y, salvo en el documento, el
pedido neto vivo de las dos temporadas para el «% ped.».

### Facturado y abierto: `facturacion` (`informes_b2b_facturacion.py`)

La facturación de multimarca por **calendario** (fecha de documento), no por
temporada. Parámetros: `hasta` (AAAA-MM-DD; por defecto hoy, o la fecha máxima
del modelo si es anterior), `temporada` (opcional: `LOL_PBISEASON[Code]`), los
`filtros` / `contiene` / `muestrario` de siempre y `modo`:

- `resumen`: una fila. Mes (día 1 → `hasta`) y su comparable (mismas fechas un
  año antes, EDATE −12): `facturadoMes`, `abonadoMes`, `netoMes`, `facturasMes`,
  `abonosMes`, `…MesAnt`; año a la fecha (1 ene → `hasta`): `facturadoAno`,
  `abonadoAno`, `netoAno`, `netoAnoAnt`. Abierto hoy, sin filtro de calendario:
  `abiertas` / `facturasAbiertas` (facturas DocStatus «O»), `vencidas` /
  `facturasVencidas` (DocDueDate < hoy), `servidoSinFacturar` /
  `albaranesSinFacturar` (líneas de albarán con EstadoLinea «O» cuya
  `KAlbaranBase` es una línea de pedido B2B: la tabla de albaranes lleva envíos
  que no son B2B), `pendienteServir` (`[Pendiente Servir]` de las líneas de
  pedido con LineStatus «O») y su reparto por la entrega del pedido
  (`DocDueDate`): `pendienteAtrasado` (antes del día 1 del mes), `pendienteMes`,
  `pendienteDespues`;
- `meses`: filas `{mes: AAAAMM, facturado, abonado, pendiente}`: facturado y
  abonado por mes de los años de `hasta` y anterior; y, en filas aparte, lo
  pendiente de servir por mes de entrega;
- `niveles` (con `nivel`): neto del mes, del año y sus comparables, sin cobrar,
  vencido, servido sin facturar, por servir y atrasado por un campo (cliente,
  agente, país, temporada, marca…); hasta 500, por el neto del año;
- `documentos` (con `tipo`): `mes` (facturas y abonos del mes, los más
  recientes), `abiertas` (facturas sin cobrar, Abierta / Vencida; si pasan del
  límite, las de mayor importe) o `albaranes` (albaranes sin facturar de la
  cadena); con cliente, fecha, vencimiento, estado, importe y líneas; `limite`
  ≤ 500.

No se usa `[Pendiente Facturar]` sin temporada (arrastra restos de temporadas
viejas) ni `[Pendiente Servir]` sin el filtro de LineStatus (las líneas cerradas
arrastran importe). Cuadrado el 08/12/2026 contra el modelo (facturado, abonado,
abiertas, vencidas, servido sin facturar y pendiente de servir, con y sin
muestrario).

### Ficha de pedido: `pedido` (`informes_b2b_pedido.py`)

`{"pedido": "264038903"}` → una fila por línea del pedido (cabecera repetida):
cliente, fechas, estado, almacén, artículo (modelo, color, talla, familia),
unidades y pendiente (`Qty` / `OpenQty` con VALUE), importe (`LineTotal_Num`),
anulada / incidencia y, de `LOL_PLANMATERIAL` (1:1 por `KPedidoLinea`),
picking, asignado, tránsito, disponibilidad y fin de servicio. Sin filtros de
la vista: es el pedido entero. Es el último escalón de las vistas de medidas.

### Informes de transportes (`informes_transport.py`)

Sustituyen a la página «Seguimiento Transportes» de TransportsTracking. Las
cifras son las medidas del modelo (`Envios Totales`, `% A Tiempo`, `Tasa
Incidencias`…). La fecha es `Calendario[Date]` (= fecha de lanzamiento del
envío). Filtros de lista: `estado` (`estado_grupo`, el estado fiable), `segmento`,
`transportista`, `pais`, `origen` (`TipoOrigen` del picking; `""` = sin picking).

```jsonc
// POST /api/informes/transport/agrupado
{ "desde": "2026-10-08", "hasta": "2026-12-08",          // como mucho 800 días
  "filtros": { "segmento": ["B2B"], "origen": [""] },
  "por": ["mes", "estado"], "limite": 500 }               // 1-2 de DIMENSIONES
// resumen: las tarjetas (una fila) · envios: detalle con todos los hitos,
// "orden": "recientes" | "lentos", "buscar": albarán, tracking, cliente, picking o nº de pedido o de ST (LOL_PBIPICKINGORIGEN[Pedidos], si el modelo la tiene).
// Cada envío trae "urlTracking": el enlace del transportista del albarán (LOL_PBISALESDELIVERY[U_GSP_LOLURLTRACK], por DocNum = albarán), si el modelo lo tiene
```

Sin RLS (el modelo no tiene roles). Medido el 08/12/2026: 0,3 s por consulta;
el detalle con búsqueda, unos 2 s.

### Plan de servicio (`informes_serviceplan.py`, modelo `serviceplan`)

Dataset «Plan de Servicio B2B» (`DATASET_SERVICEPLAN`). Una tabla,
`LOL_PLANMATERIAL`: cada línea de pedido pendiente con lo que la cubre (picking,
asignado en almacén, tránsito) y cuándo llega. Informes:

- `resumen`: pendiente, original, entregado, picking, asignado, tránsito,
  `q1` / `q2` / `q30` (las medidas «Valor Servicio … (Importe Real)», replicadas
  para poder darlas también en unidades), cubierto, faltas, retrasado, y nº de
  líneas, pedidos, clientes y referencias;
- `agrupado` (`nivel`: cliente, pedido, representante, país, temporada, almacén,
  semana, fechaFin, fechaEntrega, disponibilidad, clasificacion, modelo,
  modeloColor, articulo, proveedor, ordenCompra) con los `padres` ya abiertos
  (`{nivel, valor}`; modeloColor lleva `[modelo, color]`);
- `lineas`: las líneas del pedido (ficha), con orden de compra, proveedor,
  entrada de mercancías y fechas.

Comunes: `medida` (`importe` | `unidades`), `filtros` ({temporada, representante,
pais, almacen, tipoPedido, ph, autorizado, bloqueado, lanzamiento, retraso,
cubierta, semana}: [valores]), `muestrario` (almacenes de muestras),
`entregaDesde` / `entregaHasta` (el «Horizonte» del informe) y `buscar`.
Cuadrado el 08/12/2026: S27, 15,79 M€ pendientes; 1ª quincena 13.897.604,63 €,
igual que la medida.

### Buscador y vista 360: `buscar` y `ficha`

El buscador de la cabecera de los paneles manda un texto y recibe candidatos
por tipo, los que más venden primero. Mismo contrato en los dos modelos:

```jsonc
// POST /api/informes/sgiretail/buscar   (y /b2b/buscar)
{ "texto": "vestido", "limite": 6 }   // texto: 2 a 120 caracteres · limite: 1–10, por tipo
// → filas { tipo, id, codigo, nombre, detalle, imagen, ventas }
```

- **SgiRetail** (`informes.dax_buscar`): modelos (referencia, descripción o
  modelo-color) y tiendas (nombre o código), con la venta de los últimos 365
  días hasta el último dato. Si no llegan al límite, completa con los que no
  venden, la temporada más nueva primero.
- **B2B** (`informes_b2b.dax_buscar`): modelos, clientes (razón social o
  código), agentes y, si el texto son tres cifras o más, pedidos; por pedido
  acumulado, sin anulados. Clientes y agentes, solo los que tienen pedidos: el
  maestro tiene 325.000 clientes.

`ficha` (SgiRetail) da los atributos de un modelo del maestro de artículos:
`{"referencia": "LS2616135"}` (todos sus colores) o `{"modelosColor": [...]}`
(1 a 60). Una referencia solo admite letras, cifras, punto, guion y barra baja
(`codigo_modelo`): es lista blanca, no solo escape, porque viaja en la URL de
la vista 360. Lo demás de la vista 360 sale de los informes de siempre filtrando
por esa referencia (`modelo` de Stock, `abiertas` de Compras).

### Pantallas de la oficina: `pantalla` (SgiRetail y B2B)

El ranking de las pantallas de la Raspberry ([docs/pantallas-raspberry.md](../docs/pantallas-raspberry.md)):
los N modelo-color que más venden, con su ficha. Lo consulta el portal con la
sesión del administrador y el resultado va dentro del HTML: la Raspberry no
llama a la API.

```jsonc
{ "orden": "ventas",       // o "unidades"
  "limite": 10,            // 1–100
  "desde": "…", "hasta": "…", "categoria": "…", "temporada": "…",
  "filtros": [ … ] }       // los filtros de cada modelo; agrupar y porGrupo, no
```

Cada fila lleva además `TotalVentaNeta`, `TotalCantidad` y `Productos` de toda
la vista, no solo del top: van repetidos para no pagar otra consulta. B2B usa la
misma plantilla (`informes.dax_ranking_pantalla`) con sus cifras y su
validación.

### Comité de dirección (`informes_comite.py`)

El comité mezcla los cinco modelos y casi todo sale de informes que ya
existían. Aquí van solo las piezas que faltaban, enganchadas en el despacho de
`informes.py` y de `informes_b2b.py` (no es un modelo de `MODELOS`):

- `ventasComite` (SgiRetail): como `resumen` (venta neta y objetivo del
  periodo), pero con el año anterior del comité. En año y mes, **las mismas
  fechas del calendario** un año antes (1/1–7/12/2025 para el 7/12/2026: así
  cuadra con la captura del comité); en semana, la semana comparable (− 364
  días). El `Ventas_YTD_LY` del modelo usa − 364 días también en año y mes, y
  no cuadraría. `agrupar` y `periodo` obligatorios.
- `trafico` (SgiRetail): una fila con ticket medio, UPT, tráfico exterior,
  entradas, atracción y conversión, del periodo y de su año anterior (misma
  regla). `periodo` obligatorio.
- `meses` (SgiRetail): venta, unidades, tickets, entradas y exterior por mes
  natural entre `desde` y `hasta`.
- `organica` (B2B): la venta de pedidos iniciales (`Reposicion` <> "Y") de la
  temporada hasta la fecha de corte y de su comparable completa, la regla de
  `VentasTemporadaAnterior_SoloInicio`. Cuenta las líneas anuladas, como la
  vista `temporada`, para que cuadren. `temporada` obligatoria; agrupa como
  mucho por un campo.

Las medidas se piden por su nombre exacto (verificadas el 08/12/2026): si una
se renombra, la consulta falla (502) en vez de pintar otra cifra. Los periodos
medios y la deuda del comité están en Finanzas (`periodosMedios`, `saldos`).

### Stock (`informes_stock.py`, modelo `stock`)

Dataset Stock (`DATASET_STOCK`). Una foto: no hay fecha. `LOL_PBISTOCK` tiene
una fila por almacén y SKU con físico, comprometido y solicitado **en texto**;
`LOL_PBIMODELITEM`, los atributos (también en texto, con punto decimal: `VALUE`
en es-ES leería «49.950000» como 49 950 000, así que se cambia el punto por
coma antes); `LOL_PBITIENDAS`, el maestro de almacenes. El modelo no tiene
medidas: van en `DEFINE MEASURE`.

`metadatos` decide en Python el **grupo** de cada almacén (tiendas, corners,
outlets, online, marketplaces, en camino a tienda, RMT, DC, tránsito,
devoluciones, taras…), el sitio y canal de los centrales y los **perfiles**
(los centrales que ve de entrada cada departamento: retail, canales B2C y
Marketplaces; b2b, B2B, Palacio de Hierro y Cimaco; logística, todos). Los
tránsitos de tienda («4-T034T») no están en el maestro: se reconocen por el
código.

Comunes: `filtros` de producto (`temporada`, `marca`, `categoria`,
`familiaAgregada`, `familia`) y de ubicación (`grupo`, `almacen`, `territorio`,
`areaManager`, que se resuelven a una lista de almacenes; el tránsito de una
tienda va con su tienda), y `genericos` (bolsas, perchas, etiquetas; fuera por
defecto). Un grupo o almacén que no existe es 400.

- `resumen`: una fila con unidades, valor (físico × PVP España y Portugal),
  modelos, SKUs, comprometido, solicitado y almacenes;
- `agrupado`: por una o dos `por` (almacen, temporada, marca, categoria,
  familiaAgregada, familia, talla, color), hasta 5.000 filas; por almacén, el
  navegador suma después por grupo, territorio o area manager;
- `modelos`: los modelo-color con más `unidades` o `valor` (hasta 300), con
  atributos e imagen;
- `reposicion`: qué llevar a una tienda (`almacen`, tiene que ser tienda,
  corner u outlet) desde los almacenes de reposición (`4-C003L`, `4-C403L`).
  `tipo` `tallas`: modelos que tiene con tallas que le faltan y el almacén
  tiene disponibles; `ausentes`: modelos con disponible que no tiene;
- `tallas`: los modelo-color con más `disponible`, `comprometido` o `fisico`
  (hasta 60), una fila por talla y almacén. **Obliga a filtrar por almacén o
  grupo.** El orden cuenta solo los físicos («…L»); los tránsitos salen en las
  filas para enseñarlos como «en camino»;
- `cobertura`: para la cartera B2B. `pares` ([[referencia, color]], hasta
  200), `almacenes` (los del departamento, obligatoria) y `otros` (el resto de
  centrales). Por par: `fisico`, `comprometido`, `libre` (Σ por almacén físico
  de max(0, físico − comprometido)), `enCamino` (físico en los tránsitos),
  `caminoLibre` (lo de los tránsitos sin comprometer) y `libreOtros` (lo libre
  en `otros`, para traspasos). Sumar almacén a almacén evita que lo
  sobrecomprometido en uno se coma lo libre en otro;
- `modelo`: el stock de una `referencia` (vista 360), una fila por almacén y
  color con físico y comprometido. Sin filtros de producto.

Sin RLS: todos ven todo.

### Compras (`informes_compras.py`, modelo `compras`)

Dataset PurchaseOrders (`DATASET_COMPRAS`): del pedido a proveedor a la
recepción. La cadena: línea de pedido → entrada de mercancía (en origen) →
solicitud de traslado y traslado real al almacén → estados del operador (RMT
20 → 100), más las cajas del packing. «A tiempo» se mide con el traslado real,
la única llegada física fiable: la entrada se registra en origen y los campos
RMT los declara el operador. Anulados fuera siempre.

Comunes (`_validar`):

- `filtros`: {temporada, proveedor, estado, categoria, familia, almacen,
  operador, almacenaje, plancha}: [valores], hasta `MAX_VALORES_FILTRO`; `""`
  casa también con los blancos;
- `padres`: hasta 3 `{nivel, valor}` ya abiertos (pedido, mes y semana, como
  número);
- `recepcionDesde` / `recepcionHasta`: la llegada prevista (`FechaRecepcion`);
- `buscar`: nº de pedido, proveedor, albarán de entrada, solicitud de traslado
  o SSCC de una caja;
- `referencias`: hasta 20 referencias de modelo (vista 360), con la misma lista
  blanca de caracteres que `ficha`.

Informes:

- `resumen` y `agrupado` (`nivel`: proveedor, pedido, estado, temporada,
  categoria, familia, modelo, almacen, operador, almacenaje, mes, semana; hasta
  500 filas): unidades, pendiente, atrasado, recibido, en almacén, en tránsito,
  cajas…;
- `calendario` (`eje`: `semana` o `mes`): la previsión de llegadas;
- `plazos` (`nivel` opcional): plazo pedido → llegada prevista, retraso de la
  llegada real, % a tiempo (líneas y unidades), embarque → entrada y entrada →
  almacén;
- `rmt` y `tiemposRmt`: líneas por estado del operador y días medios entre
  estados;
- `pedido`: la ficha (`pedido` = KPedido, solo cifras; `modo`: cabecera,
  lineas, entradas o cajas);
- `abiertas`: lo pedido a proveedor que **aún no tiene ninguna entrada**:
  líneas abiertas (LineStatus «O», no anuladas, con cantidad abierta) sin
  entrada viva. Lo que ya tiene entrada en origen y no ha llegado es tránsito y
  lo cuenta Stock: así no se cuenta dos veces. `por`: `modeloColor` (para
  cruzar con la cartera y el stock) o `semana` (lunes de la recepción
  prevista); hasta 3.000 filas, con `sinEntrada`, `previstaDesde`,
  `previstaHasta` y `lineas`.

Sin RLS: el modelo no tiene roles.

### Finanzas (`informes_finanzas.py`, modelo `finanzas`)

Dataset Finanzas (`DATASET_FINANZAS`): los apuntes contables
(`LOL_PBIFINANCIALENTRIES`) y el plan de cada estado (`LOL_PBIFINANCIALMODEL`:
4 balance, 5 PyG, 6 balance operativo, 7 PyG de gestión). Fuera siempre la
apertura (tipo −2) y la regularización de cierre (−3): ponen a cero la cuenta
de resultados de un año cerrado.

No se usan las medidas «Total Base YTD PYG» del informe: su periodo llega por
una tabla con relaciones bidireccionales que filtra también el plan de cuentas,
y las filas de subtotal (que no tienen apuntes) desaparecen. Aquí se devuelven
las líneas con apuntes y los subtotales los suma el front con las reglas de
`metadatos`.

- `cuenta`: la PyG (`estado`: `pyg` o `gestion`) entre `desde` y `hasta` (como
  mucho tres años) y en **las mismas fechas un año antes** (el 29 de febrero
  pasa al 28). `nivel` 3 (secciones), 4 (con `padres.n3`) o 5 (con
  `padres.n3` y `padres.n4`); `por` desglosa en columnas por canal, centro,
  sucursal o mes, solo en nivel 3. `filtros`: canal, centro, sucursal.
  `gestion` (por defecto, el del estado) quita canal en blanco o INT y centro
  en blanco o CTL099, como la página del informe;
- `balance`: saldos (debe − haber acumulado desde el primer apunte) a `fecha`
  y, si se pide, a `comparar` (`estado`: `balance` u `operativo`; mismos
  niveles y `padres`). Acumulado desde el principio cuadra en cualquier fecha,
  también en un 31 de diciembre ya cerrado;
- `balanceMeses`: el saldo de cada bloque (NIVEL_2) al cierre de cada mes
  entre `desde` y `fecha`, como mucho 25 meses;
- `periodosMedios` (comité): por mes de los `meses` (1–24, por defecto 12)
  cerrados antes de `fecha`, saldo y facturado de clientes multimarca (cuentas
  430–437, 490 y 493; sucursales 4, 5 y 6; interlocutor «M»; facturas y
  abonos), saldo de proveedores (400, 401) y compras de producto (60), saldo de
  acreedores (410, 411) y compras de servicios (62). Las compras llegan sin IVA:
  lo aplica el front;
- `saldos` (comité): saldo a `fecha` (y a `comparar`) de cada cuenta de deuda a
  largo (170), a corto (520) y de caja (57), con su grupo y su nombre. Por
  prefijo de cuenta, estén o no en el plan del balance: 170004–170007, por
  ejemplo, no están en ninguna línea.

Sin RLS: todos ven todo.

### RLS: `IMPERSONAR_USUARIO`

Con `IMPERSONAR_USUARIO=true` cada consulta de datos va con
`impersonatedUserName` = el UPN que inyecta Easy Auth, y se aplican los roles RLS
del modelo a esa persona. **Sólo funciona si el modelo tiene roles RLS**: sin
ellos Power BI rechaza la consulta. Hoy está apagado, y quien decide qué ve
cada uno es la asignación de la app registration más el filtrado del portal.
Encendido, la cache separa por persona.

Toda respuesta de datos lleva `datoHasta` (el `endTime` del último refresco
completado) y `refrescoEnCurso`. Si el portal pinta un número, puede decir de
cuándo es.

En Azure toda llamada va con un token de Entra (ver [Quién puede llamar](#quién-puede-llamar));
en local, con `PERMITIR_SIN_AUTH=true`, no hace falta nada:

```bash
curl "http://localhost:7071/api/sgiretail"
curl "http://localhost:7071/api/sgiretail/LOL_PBISGIRETAIL?top=5"
curl "http://localhost:7071/api/informes/sgiretail/metadatos"
curl -X POST http://localhost:7071/api/informes/sgiretail/kpis \
  -H "Content-Type: application/json" \
  -d '{"desde":"2026-01-01","hasta":"2026-12-07","periodo":"Año"}'
```

```jsonc
// GET /api/sgiretail/LOL_PBISGIRETAIL?top=2   (datos reales, 07/12/2026)
{
  "tabla": "LOL_PBISGIRETAIL",
  "top": 2, "filas": 2,
  "datoHasta": "2026-12-07T07:19:43.593Z",
  "refrescoEnCurso": false,
  "deCache": false,
  "segundosConsulta": 0.41,
  "valor": [
    {
      "Ticket": "VTI - 4-E015L - 00 - 6099",
      "TicketData": "2024-09-25T00:00:00",
      "ItemCode": "LF2415027.00B.XS",
      "Quantity": 1.0,
      "LineTotal": 119.0,
      "Temporada": "S25",
      "WhsCode": "4-E015L"
      // … 26 columnas
    }
  ]
}
```

Las claves de cada fila vienen **sin el prefijo de tabla**: `Temporada`, no
`LOL_PBISGIRETAIL[Temporada]`. Si dos columnas chocasen al quitarlo, esa se
queda con la clave entera; ninguna se pierde en silencio.

## Las 25 tablas del modelo

Leídas del propio modelo el 07/12/2026 con `INFO.VIEW.TABLES()`. La API no tiene
ninguna lista escrita a mano: si el modelo cambia, la API cambia sola.

| Tabla | Columnas | |
|---|---:|---|
| `LOL_PBISGIRETAIL` | 26 | las ventas, el hecho principal |
| `LOL_PBIMODELITEM` | 59 | catálogo de producto |
| `Calendario` | 36 | |
| `LOL_PBITIENDAS` | 18 | |
| `LOL_PBITRAFICOTIENDAS` | 11 | |
| `LOL_PBISEASON` | 10 | |
| `LOL_PBIOBJETIVOSRETAIL` | 5 | |
| `DimensionesB2C1/2/3`, `FechaHastaSelector`, `OrdenSelector`, `PeriodoSelector`, `ParamTopN` | 2–4 | tablas de selección del informe |
| `MedidasRetail`, `MedidasCanales`, `MedidasCatalogo`, `MedidasTrafico`, `MedidasIndicadores`, `MedidasObjetivosRetail`, `MedidasCalculadasRetailOnline`, `MedidasDesempeño`, `MedidasSelector`, `MedidasB2C1`, `UltimaActualizacion` | 2–5 | contenedores de medidas |

Las tablas de medidas casi no tienen filas: lo que interesa de ellas son las
medidas (`[Ventas]`, `[Cantidad]`…), y ésas se piden a través de los informes
con nombre. Para explorar a mano, enciende `PERMITIR_DAX_LIBRE` **en local**.

> **Ojo con las medidas YTD.** Cuelgan de `FechaHastaSelector`, que en el informe
> es una segmentación. Llamadas desde la API sin filtrar nada caen a `TODAY()` y
> devuelven cero, y un cero no parece un error: parece un dato. Para sumas usa
> las medidas base `[Ventas]` y `[Cantidad]`. Lo documenta
> `Lola-Seguimiento-Compras/docs/analisis/07-lectura-modelo-semantico.md`.

## Arrancar en local

```bash
cd api
python -m venv .venv && .venv/Scripts/activate      # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp local.settings.json.example local.settings.json
az login                                            # el token sale de aquí en local
func start                                          # http://localhost:7071
```

Hace falta [Azure Functions Core Tools v4](https://learn.microsoft.com/azure/azure-functions/functions-run-local)
y Python 3.11 o superior.

Desde React, con Vite en `localhost:5173` (el CORS de `local.settings.json` ya lo
permite):

```ts
const base = import.meta.env.VITE_API_SGIRETAIL ?? 'http://localhost:7071';
const r = await fetch(`${base}/api/sgiretail/LOL_PBISGIRETAIL?top=100`);
const { valor, datoHasta } = await r.json();
```

Contra Azure, esa misma llamada necesita `Authorization: Bearer <token>` con un
token para `api://f643ee67-…`. Desde SPFx lo da `AadHttpClient`; desde la
terminal, `az account get-access-token`.

## Desplegar a Azure

```powershell
pwsh -File infra/Azure-SgiRetail.ps1 -CheckOnly   # dice qué hay y qué falta
pwsh -File infra/Azure-SgiRetail.ps1              # crea lo que falte y sube el código
pwsh -File infra/Azure-SgiRetail.ps1 -SoloDesplegar
```

Idempotente. Crea (si no existen) cuenta de almacenamiento, Application Insights
con tope de 0,1 GB/día, Function App en Flex Consumption —Python 3.12, 512 MB,
**always-ready 0**— con identidad administrada, le da **Contributor** sobre el
área de trabajo de Power BI y abre CORS para `localhost:5173`.

Quien lo ejecute tiene que ser **Admin del área de trabajo** `PowerBI Lola ::
Test` (hoy: `serviceaccountm365`, Luis Díaz, Ángel Aguado). El ajuste de
inquilino «Service principals can use Power BI APIs» ya está activo; el script
sólo lo comprueba.

El script también monta Easy Auth: crea la app registration, expone el ámbito
`user_impersonation`, preautoriza la CLI de Azure —sin eso,
`az account get-access-token` falla con `AADSTS65001: consent_required`—, exige
asignación y da acceso a quien diga `-Autorizados`.

### Cuánto cuesta

Anclas medidas en `Lola-Seguimiento-Compras/spike/medicion/_medicion/INFORME.md`
(25/11/2026): entre 0,000008 €/s (catálogo, 512 MB) y 0,000145 €/s (factura real
de una Function con más memoria). Las llamadas a Power BI no tienen tarifa, y
Flex Consumption incluye el primer millón de ejecuciones al mes.

Con 3.000 llamadas al mes —1.000 al modelo a 0,45 s, 2.000 de cache a 0,05 s—
son 600 s/mes: **entre 0,005 € y 0,09 € al mes** de Function, más la cuenta de
almacenamiento (céntimos). Una hora seguida de consultas sin parar son 0,03 € –
0,52 €. Lo caro sería una instancia *always-ready*: ~20 €/mes por tenerla
encendida. Por eso va en 0.

## Identidad

Por orden de preferencia, lo resuelve `shared/powerbi.py`:

1. **Identidad administrada** de la Function (en Azure). Sin secretos.
2. `CLIENT_ID` + `CLIENT_SECRET`. El secreto, por referencia a Key Vault.
3. **`az account get-access-token`** (sólo local): el usuario que tenga `az login`.

Los modos 1 y 2 necesitan dos cosas del lado de Power BI, y sin ellas salen
401/403: el servicio principal con acceso al área de trabajo (rol *Viewer* basta)
y el ajuste de inquilino **«Service principals can use Power BI APIs»** activo.
`GET /api/salud` dice con cuál de los tres está leyendo y si Power BI contesta.

## Quién puede llamar

Delante hay **Easy Auth** (App Service Authentication) con la app registration
`lc-portalbi-sgiretail-api` (`api://f643ee67-75ad-44b0-aff5-703abe2a0aed`).
Valida el token de Entra —audiencia incluida— antes de que corra este código e
inyecta `X-MS-CLIENT-PRINCIPAL-*`. El corte lo da `_autorizar()`: sin identidad,
401 y no se lee nada del modelo.

La aplicación **exige asignación**, así que no basta con ser del inquilino: hay
que estar en la lista. Hoy están Luis Díaz y `serviceaccountm365`. Se añade gente
en el parámetro `-Autorizados` del script de infraestructura, o desde
*Aplicaciones empresariales → lc-portalbi-sgiretail-api → Usuarios y grupos*.

```bash
TOKEN=$(az account get-access-token \
  --resource api://f643ee67-75ad-44b0-aff5-703abe2a0aed --query accessToken -o tsv)
curl -H "Authorization: Bearer $TOKEN" "$BASE/sgiretail/LOL_PBISGIRETAIL?top=5"
```

`auth_level=ANONYMOUS` **no** quiere decir abierto: quiere decir que la puerta no
es una *function key*. Una clave tendría que viajar dentro del bundle del portal,
que es JavaScript público, y sería un secreto en el navegador.

Easy Auth va en **`AllowAnonymous`**, no en «rechazar con 401». En modo rechazar
devuelve 401 a todo preflight `OPTIONS`, y por especificación un preflight nunca
lleva credenciales: el navegador bloquearía la llamada antes del GET. En
`AllowAnonymous` sigue validando el token cuando viene; lo único que no hace es
cortar. Corta el código.

En local no hay Easy Auth: `PERMITIR_SIN_AUTH=true`. Ese ajuste en Azure dejaría
el endpoint abierto a cualquiera, y `/api/salud` lo avisa.

## Seguridad

Lo que llega por la URL no entra nunca en el DAX sin pasar por la lista blanca
que sale del propio modelo (`modelo.dax_filas` sólo recibe nombres que están en
`INFO.VIEW.TABLES()`), y `top` se valida como entero en `1..1000`.

## Modo sin Power BI

`SGIRETAIL_SINTETICO=true` sirve filas inventadas con los nombres y tipos reales
del espejo de SAP (`datos.py` + `tablas.json`, sacados del diccionario de datos
de `Lola-Migracion-Azure`). Es para programar sin acceso al área de trabajo. No
hay DAX en ese modo, y las tablas son las diez del espejo de SAP, no las 25 del
modelo.

## Comprobación

```bash
python prueba_api.py        # OK · sintetico, modelo, 403 traducido, Easy Auth
python prueba_informes.py   # OK · contrato, metadatos, validacion, plantillas, rutas, RLS
python modelo.py       # OK · inventario, DAX y limpieza de filas
python datos.py        # OK · 10 tablas · 500 filas cada una
```

Ninguna toca la red ni necesita token: `prueba_api.py` invoca las funciones con
un `HttpRequest` fabricado y un Power BI de mentira. Comprueban que el ruido de
Power BI (`LocalDateTable_*`) no se sirve, que `top` fuera de rango no llega a
generar DAX, que lo que llega por la URL no entra en la consulta si no está en
el modelo, que un 403 de Power BI se traduce a 502 diciendo qué revisar —y no a
un cero—, y que **sin el principal de Easy Auth no se lee nada del modelo**.
