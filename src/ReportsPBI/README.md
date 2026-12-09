# Paneles React de Power BI

Las páginas de Power BI que se migran a React viven aquí, una carpeta por modelo
semántico. **El modelo se queda en Power BI**: medidas, relaciones y refresco
siguen allí. React sólo pinta, y la API (`api/`) es la única que habla con el
modelo.

```
navegador ──parámetros──▶ API (informes.py) ──DAX──▶ Power BI (modelo semántico)
            ◀──filas JSON──                  ◀──────
```

Están dentro de `/src` a propósito: SPFx enlaza `/src` en `spfx/src/compartido`,
y lo que quede fuera de ahí no compila en el web part.

## SgiRetail

| Vista | Ruta | Página de Power BI que sustituye |
|---|---|---|
| `DesempenoVentas/` | `/desempeno-ventas` | LC - Desempeño de ventas |
| `CatalogoTemporada/` | `/catalogo-temporada` | LC - Ranking por Temporada y, con `?modo=comparar`, LC - Comparación Temporada Seleccionada |
| `MovilRetail/` | `/retail-movil` | resumen móvil de Desempeño (instalable) |

`/comparacion-temporadas` ya no es una vista: redirige a
`/catalogo-temporada?modo=comparar` (ver «Ranking de producto» más abajo).
`ComparacionTemporadas/` se queda como el modo «Comparar» del ranking.

- `sgiretailDashboard.ts`: cliente de la API. **No escribe DAX**: manda
  parámetros a los informes con nombre (`resumen`, `kpis`, `tendencia`,
  `productos`, `imagenes`) y lee `metadatos` una vez.
- `accesoRetail.ts`: quién ve cada vista. La ve quien ve en el portal la página
  de Power BI que sustituye, identificada por su `pageName`.
- `ReportShell.tsx`: navegación lateral y panel lateral con todos los filtros.
- `filtrosRetail.ts`: **filtros comunes a todos los paneles** (periodo, fecha,
  temporada, categoría, canales, tienda, producto, desglose en tres niveles y
  tamaño del ranking). Viven en `sessionStorage`: se conservan al cambiar de
  panel y se reinician al cerrar la pestaña. `filtrosModelo()` es lo que cada
  consulta manda a la API, igual en todos los paneles.
- `BarraFiltrosRetail.tsx`: la barra de filtros de cada panel, con los filtros
  en uso como etiquetas que se quitan con un clic. Cada panel añade lo suyo en
  `extra` (la comparación, la temporada B) y los paneles con fotos activan
  `conTopN`: el ranking es **por grupo** (los N más vendidos de cada
  combinación del desglose; `porGrupo` en el informe `productos`).
- `productosRetail.ts`: de fila del modelo a producto y árbol por niveles
  (ranking y comparación).
- `fechasRetail.ts`: inicio de periodo y desplazamiento entre temporadas.

Sin fecha elegida se usa el último día con ventas del modelo
(`metadatos.fechaMaxima`); la comparación toma como temporada A la del filtro
común o, sin ella, `temporadaActual`. El móvil (`MovilRetail/`) tiene su propia
navegación por niveles y no usa los filtros comunes.

## B2B (B2BSalesOrder, informe «LC Multimarca»)

| Vista | Ruta | Página de Power BI que sustituye |
|---|---|---|
| `RankingProductos/` | `/b2b/ranking-productos` | LC - Rankings Producto (RankingTemporadas); con `?modo=comparar`, dos temporadas |
| `Analisis/` (`vista="temporada"`) | `/b2b/analisis-temporada` | LC - Analisis Temporada |
| `Analisis/` (`vista="servicio"`) | `/b2b/servicio` | LC - Analisis Servicio Temporada |
| `Analisis/` (`vista="prevision"`) | `/b2b/prevision-mes` | Previsión Mes (`f1e58a4d2126eaff44d7`) |
| `Motivos/` | `/b2b/cancelaciones-devoluciones` | Incidencias (`sa09incidencias00000`) y el cuadro de Bi2Go |
| `Documentos/` | `/b2b/facturado-abierto` | Vista nueva: facturación por calendario y lo abierto hoy |
| `PlanServicio/` | `/b2b/plan-servicio` (`?vista=material`: por material) | Plan de Servicio B2B · Plan de Servicio (`2ceb28fea7f7a86a18f9`) y Plan de Material |

Dos rutas viejas redirigen: `/b2b/incidencias` a Cancelaciones y devoluciones
(la cubre entera) y `/b2b/plan-material` a `/b2b/plan-servicio?vista=material`.
`Analisis/` aún conoce la vista `incidencias`, pero ya no tiene ruta.

Pendiente: Detalle de pedido.

**Muestrario** (selector en la barra, por defecto «Sin muestrario»): entregas a
agentes (grupo de cliente Agents) y almacenes de muestras. Lo aplica el
servidor. **Previsión del mes** replica la página viva: corte «Servicio hasta»
(por defecto, fin del mes en curso), interruptor Total Look y niveles propios
(fecha fin de servicio, disponibilidad del artículo…); las fechas de los
niveles se pintan dd/mm/aaaa. En las cuatro vistas el total va arriba, fijo bajo
la cabecera, y el nivel Pedido lleva un botón «Ficha» que abre
`FichaPedidoB2B` (informe `pedido`): cabecera, reparto de unidades (servido /
picking / asignado / tránsito / sin cubrir / cancelado) y líneas por
modelo-color desplegables por talla.

**Cancelaciones y devoluciones** (`Motivos/`): tarjetas, treemap y tabla por
motivo de cada lado (temporada contra la comparable, total fijo arriba) que se
despliega motivo › cliente (u otro nivel) › pedido o abono. **Facturado y
abierto** (`Documentos/`, informe `facturacion`): por calendario, no por
temporada (la temporada es un filtro opcional, por defecto todas). Neto del mes
en curso y del año a la fecha frente a las mismas fechas del año anterior; lo
que aún puede facturarse este mes (servido sin facturar + por servir con
entrega este mes) y el cierre posible; facturas sin cobrar y vencidas; lo
pendiente de servir (atrasado / este mes / después). El año completo mes a mes
frente al anterior (`facturacion.ts`: cálculos puros). Tabla por cliente,
agente, país, grupo, temporada, marca o categoría que se despliega en sus
documentos, o «Documento»: pestañas de facturas y abonos del mes, facturas sin
cobrar y albaranes sin facturar. Fecha de corte, temporada y nivel son de la
página (sessionStorage), no los filtros B2B compartidos.

**Plan de servicio / material** (`PlanServicio/`, modelo propio `serviceplan`,
filtros propios en `filtrosPlan.ts`): lo pendiente repartido en picking,
1ª quincena, 2ª, más de 30 días y faltas (o asignado / tránsito / faltas en
material), calendario por fin de servicio o semana de entrega, y tabla de dos
niveles elegibles (cliente › pedido; modelo-color › pedido) con barra de reparto
por fila; un pedido abre su ficha con las líneas, la orden de compra y la llegada.

`Analisis/AnalisisB2BPage.tsx` es una sola página para las cuatro vistas de
medidas: columnas, tarjetas y formatos los manda el servidor
(`metadatos.vistas`). Matriz de hasta tres niveles que se piden al desplegar
(el padre va como filtro), orden por cualquier columna, total fijo abajo,
búsqueda en el primer nivel y «Mostrar más» cada 200 filas. Los niveles de
cada vista se guardan aparte (`nivelesVista`); por defecto, los del informe.

- `clienteB2B.ts`: cliente de `/api/informes/b2b/…` (`metadatos`, `productos`,
  `tabla`, `totales`).
  Misma conexión que SgiRetail (`useConexionApi`, `pedirApi`).
- `accesoB2B.ts`: `pageName` de cada página del informe (`PAGINAS_B2B`).
- `filtrosB2B.ts` + `BarraFiltrosB2B.tsx`: filtros comunes a los paneles B2B
  (temporada, pedidos hasta, agente, cliente, país, grupo de cliente, muestras,
  marca, categoría, familias, Total Look, modelo-color, agrupación en dos
  niveles, orden y top; en las vistas de medidas, tres niveles por vista), en
  `sessionStorage` con su propia clave.
- `B2BShell.tsx`: navegación y cajón de filtros (reusa los estilos y
  `useCajonFiltros` de Retail).

Sin temporada elegida se usa `metadatos.temporadaActual` (la que más pedidos
suma en las últimas cuatro semanas); «Todas» es una opción explícita. Las cifras
siguen la medida `'HTML Catálogo B2B'`: importe bruto, sin anulados ni
incidencias, hasta la fecha de corte. **Accesos**: por ahora quien ve la página
la ve entera; el filtro por persona irá en el servidor
(`informes_b2b.filtros_de_usuario`).

## Logística (TransportsTracking, informe «LC - Analisis Transportes»)

| Vista | Ruta | Página de Power BI que sustituye |
|---|---|---|
| `Transport/Seguimiento/` | `/logistica/transportes` | Seguimiento Transportes (`7cc1f0f314a55003c8ad`) |
| `Transport/Tiempos/` | `/logistica/tiempos` | Tiempos en almacén (`fd178000eb346b12e708`) |
| `Transport/Transportistas/` | `/logistica/transportistas` | Ninguna: vista nueva |

Seis tarjetas (envíos, % entregados, % a tiempo, tiempo medio, incidencias,
devoluciones), estado actual (barra al 100 % con la leyenda pulsable, que
filtra), envíos por mes y estado, matrices segmento › origen y transportista ›
país, tiempo de entrega por tramo, países y ciudades, y el detalle de envíos con
búsqueda. Al pulsar un envío se abre su ficha con la línea de tiempo de hitos
(la página-tooltip «HTML Detalle Envio»). Diferencias con Power BI: el filtro de
estado usa `estado_grupo` (no el texto del transportista) y el mapa de Azure no
se migra.

- `clienteTransport.ts`: cliente de `/api/informes/transport/…`.
- `filtrosTransport.ts`: periodo (por defecto «últimos 2 meses», como el
  segmentador relativo del informe) y filtros de lista, en `sessionStorage`.
- `accesoTransport.ts` + `TransportShell.tsx`: permiso por `pageName` y
  navegación. El menú superior enseña «Logística» a quien ve el panel.

**Del pedido a la entrega** (`Tiempos/`, `dax_ciclo` en la API): el ciclo por
tramos (cartera, preparación, espera a la recogida, transporte) con las fechas
del almacén y las del transportista. La cadena va en medias, porque las medias
de los tramos se suman; tarjetas y tablas, en medianas, que no las mueve la cola
larga. **Evaluación de transportistas** (`Transportistas/`): cada uno contra los
objetivos de `CRITERIOS` (`cicloTransport.ts`) y contra los demás. No tiene
página de Power BI: hereda el permiso del seguimiento.

Pendiente: Inbound.

## Ranking de producto (Retail y B2B)

Un solo panel por modelo con dos modos, elegidos con el selector
`SgiRetail/Ranking/ModoRanking.tsx`: **«Ranking único»** (una temporada) y
**«Comparar temporadas»** (dos lado a lado, en el mismo tramo del año). El modo
va en la URL (`?modo=comparar`) para poder enlazarlo. En Retail sustituye a
los antiguos «Catálogo de temporada» y «Comparar temporadas».

- Retail: `CatalogoTemporada/` pinta el ranking único y
  `ComparacionTemporadas/` el modo comparar.
- B2B: `RankingProductos/RankingComparadoB2B.tsx` compara la temporada elegida
  con su comparable (la que dice el modelo o, si no, la misma letra un año
  antes: S27 → S26), con los pedidos hasta la misma altura del año.
- Los dos lados los pinta `ComparacionTemporadas/PanelesComparacion.tsx`: los
  grupos se abren y se cierran a la vez en los dos lados.

## Stock (modelo Stock, `informes_stock.py`)

| Vista | Ruta | Para quién |
|---|---|---|
| `Red/` | `/stock/red` | Compras: todo el stock de la red |
| `Tiendas/` | `/stock/tiendas` | Retail: cada tienda, corner y outlet |
| `Centrales/` (`perfil="retail"`) | `/stock/centrales/retail` | Retail y online: B2C y Marketplaces |
| `Centrales/` (`perfil="b2b"`) | `/stock/centrales/b2b` | Multimarca: B2B, Palacio de Hierro y Cimaco |
| `Centrales/` (`perfil="logistica"`) | `/stock/centrales/logistica` | Logística: todos los centrales |

Ninguna sustituye a una página de Power BI. El modelo es **una foto**: no
tiene fecha, es lo que hay ahora. La categoría «Generico» (bolsas, perchas,
etiquetas) va fuera salvo que se pida.

- **En la red**: dónde está el stock (tiendas, corners, online, almacenes,
  tránsitos…), de qué temporada es (cruce temporada × ubicación) y qué familias
  y modelos pesan más.
- **Por tienda**: unidades, valor, edad y tránsito de cada punto de venta. En
  la ficha, qué se le puede mandar desde los almacenes de reposición (B2C de
  RMT y del DC): las tallas que le faltan de lo que ya tiene y los modelos con
  disponible que no tiene.
- **Centrales**: una vista con tres entradas; cada perfil arranca con los
  almacenes de su departamento (`PERFILES` en la API y en `centralesStock.ts`).
  Matriz canal × sitio (RMT, DC, Cardedeu) con físico, comprometido y
  disponible, y aparte lo que viene en los tránsitos; las compras pendientes de
  llegar a esos almacenes, por mes (modelo Compras); los modelos, talla a
  talla. Cada perfil ordena los modelos por lo suyo: retail por disponible,
  multimarca por comprometido, logística por físico.

**Disponible = físico − comprometido**, nunca negativo, de los almacenes
físicos («…L») y **sumado almacén a almacén** (talla a talla en los modelos): lo
que sobra comprometido en el DC no se come lo libre en RMT. Si lo comprometido
pasa del físico, la diferencia («sin físico») es lo que se espera de los
tránsitos. Los almacenes centrales se leen por su código: `4-C` + sitio (0/1
RMT, 4/5 DC) + canal + `L` (físico), `T` (tránsito) o `D` (devoluciones).

**Cartera multimarca** (`Centrales/CarteraB2B.tsx`, solo en los perfiles
multimarca y logística): los pedidos B2B sin servir (plan de servicio, por
modelo-color) cruzados con el stock de los almacenes del perfil (informe
`cobertura`) y con lo pedido a proveedor sin ninguna entrada (informe
`abiertas` de Compras). Las faltas se cubren en este orden
(`cruzarCobertura` en `carteraB2B.ts`):

1. con lo **libre** en los almacenes del departamento;
2. con lo que viene **en camino** y aún no está comprometido;
3. con lo libre en los demás centrales (**traspaso**);
4. con la **compra sin entrada** (llega en la fecha prevista);
5. lo que quede, **sin cubrir**.

Lo libre se mira por modelo-color y almacén, no talla a talla: es una cota
optimista. Si Compras solo conoce el modelo con color «000» (líneas sin
color), ese pedido se reparte entre los colores del modelo por orden de faltas,
sin contarlo dos veces. Debajo, el calendario semana a semana: el tránsito ya
asignado a pedidos y las compras sin entrada, con lo atrasado aparte.

- `clienteStock.ts`: cliente de `/api/informes/stock/…` y tipos.
- `analisisStock.ts`: sumas por grupo, ficha de tienda, edad de la temporada y
  cruce temporada × ubicación (`stock.test.ts`).
- `centralesStock.ts`: perfiles, matriz canal × sitio y modelos por talla
  (`centrales.test.ts`).
- `carteraB2B.ts`: el cruce de la cartera y su calendario (`carteraB2B.test.ts`).
- `ComunStock.tsx` + `StockShell.tsx`: piezas comunes, filtros de producto en
  la URL y navegación (las vistas del catálogo con modelo `stock`).

## Compras (modelo PurchaseOrders, `informes_compras.py`)

| Vista | Ruta | Página de Power BI que sustituye |
|---|---|---|
| `PedidosCompraPage` | `/compras/pedidos` | Ninguna: vista nueva |
| `EntradasCompraPage` | `/compras/entradas` | Análisis de entradas (`cp01analisisentrada`) |

`/compras` lleva a pedidos. **Pedidos a proveedor**: cuánto se ha pedido, la
previsión de llegadas por semana o mes (en almacén, en camino, pendiente a
tiempo y atrasado), qué va con retraso y los plazos y la puntualidad de cada
proveedor. **Entradas y recepción**: del albarán de entrada (en origen) al
traslado al almacén y los estados del operador logístico (RMT), con las cajas
del packing.

«A tiempo» se mide con el **traslado real al almacén**: la entrada se registra
en origen, días antes de que la mercancía llegue, y los campos RMT los declara
el operador.

- `clienteCompras.ts`: cliente y niveles de la tabla.
- `filtrosCompras.ts`: filtros en `sessionStorage`, compartidos por las dos
  vistas. Temporada `null` = la que se está comprando (la de más unidades
  pendientes, la da el servidor); `''` = todas.
- `ComprasComun.tsx`: barra de filtros, tabla de dos niveles elegibles (total
  arriba y fijo) y la ficha del pedido (hitos y cuánto ha durado cada etapa).

## Finanzas (modelo Finanzas, `informes_finanzas.py`)

| Vista | Ruta | Página de Power BI que sustituye |
|---|---|---|
| `CuentaResultadosPage` | `/finanzas/resultados` | Pérdida y Ganancias · PyG Gestión |
| `BalancePage` | `/finanzas/balance` | Balance · Balance Operativo |
| `MargenesPage` | `/finanzas/margenes` | PyG Tarjetas |

`/finanzas` lleva a resultados. **Cuenta de resultados**: la PyG legal (modelo
5 del plan) y la de gestión (modelo 7) del periodo contra las mismas fechas del
año anterior, de la sección a la cuenta, por meses y por canal. Los subtotales
(A, B, C, margen bruto…) no tienen apuntes en el modelo: los suma
`cuentaFinanzas.ts` con las reglas de `metadatos.estados[x].subtotales`.
**Balance**: de situación (modelo 4) y operativo (modelo 6) a una fecha, contra
el cierre anterior, el mismo día del año anterior o el cierre del mes anterior;
cada línea se abre hasta la cuenta, y abajo, cada bloque a fin de mes
(`balanceFinanzas.ts`). **Márgenes**: cifra de negocios y márgenes bruto,
operativo y antes de impuestos de cada canal, centro de coste o sucursal.

`FinanzasComun.tsx` avisa si el último apunte tiene más de un mes: la
contabilidad no va al día y una cifra vieja no lo parece.

## Comité de dirección (`Comite/`, ruta `/comite`)

El informe de comité que antes vivía en Power BI, con datos de todos los
modelos (`modelo: 'varios'` en el catálogo). Cinco páginas con **una fecha de
corte común** (por defecto, ayer, el último día con ventas cerradas); página,
fecha y temporada van en la URL (`?pagina=&fecha=&temporada=`) para compartir
el enlace tal cual.

| Página | `?pagina=` | De dónde sale |
|---|---|---|
| Ventas retail y online | `retail` | `ventasComite`, `trafico` y `meses` de SgiRetail |
| Ventas multimarca | `multimarca` | vista `temporada` de B2B y `organica` |
| Cancelaciones y devoluciones | `cancelaciones` | `motivos` de B2B, temporada completa, sin muestrario |
| Performance finanzas | `finanzas` | `cuenta` (gestión), `periodosMedios` y `saldos` de Finanzas |
| Comprobaciones | `comprobaciones` | lo mismo, mes a mes y cuenta a cuenta, para cuadrarlo a mano |

- Retail: año, mes y semana a la fecha por tipo de tienda, con objetivo y año
  anterior. En año y mes, el anterior son **las mismas fechas del calendario**
  (así cuadra con la captura del comité); en semana, la semana comparable
  (− 364 días). CORNER es el corner de El Corte Inglés y MARKETPLACE va dentro
  de ONLINE. Los KPI de tráfico salen «No disponible» mientras el modelo no
  tenga datos de contadores.
- Multimarca: venta contra presupuesto y contra la comparable (a la misma fecha
  y completa), venta orgánica (pedidos iniciales, sin reposición) y desglose
  por marca y categoría. Sin muestrario.
- Finanzas: facturación, margen bruto y EBITDA del año a la fecha; periodo
  medio de cobro multimarca y de pago (producto y servicios); deuda a largo y
  corto plazo y caja contra el cierre anterior. PM = saldo medio de fin de mes
  / (facturado o compras con IVA de los últimos 12 meses cerrados) × 365.

`comite.ts` tiene todos los cálculos sin React (`comite.test.ts`);
`clienteComite.ts` pide lo que no tenía cliente (tráfico, meses, orgánica,
periodos medios, saldos) y lo demás va por los clientes de siempre.

## Vista 360 y buscador (`Vista360/`)

| Vista | Ruta | Qué se busca |
|---|---|---|
| `Retail360Page` | `/retail/360` | un producto (referencia de modelo) o una tienda |
| `B2B360Page` | `/b2b/360` | un artículo, un cliente, un agente o un pedido |

No están en el catálogo: se abren desde el **buscador de la cabecera**
(`Buscador360.tsx`), que está en `ReportShell` (Retail) y en `B2BShell` (B2B).
A partir de dos letras pide el informe `buscar` de su modelo y enseña los
candidatos por tipo, los que más venden primero; en B2B, si el texto son tres
cifras o más, también pedidos. Se recorren con las flechas. Al elegir uno se
abre `/{ámbito}/360?tipo=…&id=…`; nombre y código viajan en la URL para pintar
la cabecera sin esperar. La vista 360 la abre quien puede abrir alguno de los
paneles de su ámbito.

Todo lo de esa selección en una pantalla, **cada bloque pidiendo a su modelo y
fallando por su cuenta** (`Comun360.tsx`): si Stock no contesta, las ventas
siguen.

- Retail: ventas de año, mes y semana con su evolución, venta semanal de las
  últimas 26 semanas contra el año anterior; de un producto, por color, dónde se
  vende más, su stock en toda la red y sus compras al proveedor
  (`BloquesModelo.tsx`); de una tienda, su stock y lo más vendido del mes.
- B2B: vendido, entregado y facturado; lo pendiente y con qué se cubre (picking,
  asignado, tránsito, faltas); lo que viene en camino; pedidos con pendiente;
  por temporada; cancelaciones y devoluciones; de un artículo, por color contra
  el stock de los centrales multimarca y las compras; de un pedido, sus líneas.

`vista360.ts` tiene la lógica pura (sugerencias, teclado, URL, semanas, stock
por grupo; `vista360.test.ts`) y `cliente360.ts` lo que no cubrían los clientes
de cada modelo: `buscar` y `ficha` de SgiRetail, `modelo` de Stock y
`abiertas` de Compras por referencia.

## Migrar una página nueva

1. **Servidor** (`api/informes.py`): si necesita medidas nuevas, añádelas a
   `CONTRATO` con su nombre exacto; si necesita otra forma de consulta, una
   plantilla `dax_…` y su entrada en `dax_informe`. Pruébalo en
   `prueba_informes.py`.
2. **Cliente** (`sgiretailDashboard.ts`): un método en `ClienteSgiRetail` que
   llame al informe.
3. **Vista**: una carpeta con la página y su `.module.css` (sólo tokens: el test
   de `src/tema` falla con un color escrito a mano).
4. **Catálogo y ruta**: su entrada en `src/catalogo/catalogoReact.ts` (área,
   título, pregunta, modelo; `sustituye`, el `pageName` de Power BI si lo hay)
   y la ruta en `src/app/Rutas.tsx`. Portada, menús, buscador y acceso salen
   del catálogo; hoy `puedeVerPanelReact` deja ver todo a todos.

Un modelo nuevo es otra carpeta aquí y otro módulo de informes en la API,
registrado en `MODELOS` de `api/function_app.py` (como `b2b` →
`informes_b2b.py`). El comité no es un modelo: `informes_comite.py` se engancha
en los despachos de `informes.py` y de `informes_b2b.py`.
