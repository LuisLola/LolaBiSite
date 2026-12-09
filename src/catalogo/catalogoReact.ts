/*
 * Catálogo de los paneles del portal hechos en React.
 *
 * Es la lista que administra el portal, no Power BI: la home, el buscador, los
 * menús y la pantalla de administración salen de aquí. Power BI sigue siendo
 * el motor de datos (los modelos semánticos y el DAX que escribe la API), pero
 * qué paneles hay, cómo se llaman, a qué área van y quién los ve se decide en
 * este fichero.
 *
 * Para dar de alta un panel nuevo: añadir su entrada aquí (y su ruta en
 * app/Rutas.tsx). `sustituye` es la página del informe de Power BI que
 * reemplaza (su pageName): solo informativo, para saber qué queda por migrar.
 */
import type { UsuarioActual } from '../domain/acceso';

export type AreaReact = 'direccion' | 'retail' | 'b2b' | 'logistica' | 'compras' | 'finanzas';

export type EstadoReact = 'activo' | 'pruebas';

export type Area = {
  id: AreaReact;
  nombre: string;
  /** Una línea: qué se mira en esta área. */
  lema: string;
  /** Token del tema para el acento del área (sin `var()`). */
  color: string;
};

export const AREAS: readonly Area[] = [
  { id: 'direccion', nombre: 'Dirección', lema: 'Comité · cifras de todos los modelos', color: 'texto' },
  { id: 'retail', nombre: 'Retail y online', lema: 'B2C · tiendas propias y web', color: 'primario' },
  { id: 'b2b', nombre: 'Multimarca', lema: 'B2B · clientes, servicio y facturación', color: 'azul' },
  { id: 'logistica', nombre: 'Logística', lema: 'Transportes y envíos', color: 'positivo' },
  { id: 'compras', nombre: 'Compras y almacén', lema: 'Pedidos a proveedor, entradas y recepción', color: 'alerta' },
  { id: 'finanzas', nombre: 'Finanzas', lema: 'Cuenta de resultados, legal y de gestión', color: 'texto-secundario' },
];

export type EntradaCatalogo = {
  /** Estable: se usa en enlaces, recientes y administración. */
  id: string;
  area: AreaReact;
  titulo: string;
  /** La pregunta que contesta, como la haría quien lo usa. */
  pregunta: string;
  descripcion: string;
  ruta: string;
  /** Nombre del icono de lucide (ver catalogo/iconos.ts). */
  icono: string;
  /** Modelo semántico del que lee (el `modelo` de la API). */
  /** `varios`: mezcla modelos (el comité). */
  modelo: 'sgiretail' | 'b2b' | 'serviceplan' | 'transport' | 'compras' | 'finanzas' | 'stock' | 'varios';
  estado: EstadoReact;
  /** Palabras extra para el buscador. */
  claves?: string[];
  /** pageName de la página de Power BI que sustituye, si la hay. */
  sustituye?: string;
};

export const CATALOGO_REACT: readonly EntradaCatalogo[] = [
  // ------------------------------------------------------------ dirección
  {
    id: 'direccion-comite', area: 'direccion', titulo: 'Comité de dirección', icono: 'Presentation',
    pregunta: '¿Cómo va la compañía esta semana?',
    descripcion: 'El informe de comité: ventas retail y online, multimarca, cancelaciones y devoluciones, cuenta de resultados, periodos medios y deuda a una misma fecha de corte.',
    ruta: '/comite', modelo: 'varios', estado: 'pruebas', sustituye: 'Informe de comité',
    claves: ['comité', 'dirección', 'resumen', 'objetivo', 'presupuesto', 'ebitda', 'periodo medio de cobro', 'pmc', 'pmp', 'deuda', 'caja'],
  },
  // ------------------------------------------------------------ retail
  {
    id: 'retail-desempeno', area: 'retail', titulo: 'Desempeño de ventas', icono: 'TrendingUp',
    pregunta: '¿Cómo van las ventas de tienda y online?',
    descripcion: 'Ventas, margen y unidades por tienda, canal y producto frente al año anterior.',
    ruta: '/desempeno-ventas', modelo: 'sgiretail', estado: 'activo', sustituye: '94444b40d96605bad7e4',
    claves: ['tiendas', 'b2c', 'online', 'margen'],
  },
  {
    // Une el antiguo «Catálogo de temporada» y «Comparar temporadas» (176ae7a51d90993cae5e):
    // un conmutador pasa del ranking único a dos temporadas lado a lado.
    id: 'retail-catalogo', area: 'retail', titulo: 'Ranking de producto', icono: 'Shirt',
    pregunta: '¿Qué se vende de la colección?',
    descripcion: 'Los modelos más vendidos de cada grupo con su foto, de una temporada o de dos lado a lado en el mismo tramo del año.',
    ruta: '/catalogo-temporada', modelo: 'sgiretail', estado: 'activo', sustituye: 'a4c82d91b06e359cbdd5',
    claves: ['producto', 'colección', 'catálogo', 'fotos', 'comparar temporadas', 'comparación', 'temporada anterior'],
  },
  {
    id: 'retail-movil', area: 'retail', titulo: 'Ventas en el móvil', icono: 'Smartphone',
    pregunta: '¿Cómo vamos hoy?',
    descripcion: 'Resumen de ventas pensado para el teléfono: hoy, semana y temporada.',
    ruta: '/retail-movil', modelo: 'sgiretail', estado: 'activo', sustituye: '94444b40d96605bad7e4',
  },
  {
    id: 'retail-stock-tiendas', area: 'retail', titulo: 'Stock por tienda', icono: 'Store',
    pregunta: '¿Qué stock tiene cada tienda?',
    descripcion: 'Unidades, valor, edad y tránsito de cada tienda, corner y outlet; y qué se le puede reponer desde el almacén.',
    ruta: '/stock/tiendas', modelo: 'stock', estado: 'pruebas',
    claves: ['stock', 'existencias', 'reposición', 'tallas', 'corners', 'outlets', 'territorio', 'area manager'],
  },
  {
    id: 'retail-stock-central', area: 'retail', titulo: 'Stock central para tiendas y online', icono: 'Boxes',
    pregunta: '¿Qué hay en el almacén para tiendas y online?',
    descripcion: 'B2C y Marketplaces en RMT y DC: disponible talla a talla, lo que viene en camino y las compras que llegan.',
    ruta: '/stock/centrales/retail', modelo: 'stock', estado: 'pruebas',
    claves: ['stock', 'almacén', 'rmt', 'dc', 'b2c', 'marketplaces', 'web', 'disponible', 'tallas'],
  },
  // --------------------------------------------------------------- b2b
  {
    id: 'b2b-ranking', area: 'b2b', titulo: 'Rankings de producto', icono: 'Medal',
    pregunta: '¿Qué productos piden más los clientes multimarca?',
    descripcion: 'Los modelos más pedidos de cada grupo con su foto, de una temporada o frente a su comparable a la misma altura.',
    ruta: '/b2b/ranking-productos', modelo: 'b2b', estado: 'activo', sustituye: 'e2e768671c6e226314f1',
    claves: ['catálogo', 'fotos', 'comparar temporadas', 'temporada anterior'],
  },
  {
    id: 'b2b-temporada', area: 'b2b', titulo: 'Análisis temporada', icono: 'CalendarRange',
    pregunta: '¿Cómo va la campaña frente a la anterior?',
    descripcion: 'Pedido de la temporada contra la anterior a la misma fecha, por agente, cliente y pedido.',
    ruta: '/b2b/analisis-temporada', modelo: 'b2b', estado: 'activo', sustituye: '29e357fa2a7af56d6aeb',
    claves: ['campaña', 'agentes', 'clientes'],
  },
  {
    id: 'b2b-servicio', area: 'b2b', titulo: 'Servicio por temporada', icono: 'Truck',
    pregunta: '¿Estamos sirviendo bien a multimarca?',
    descripcion: 'Pedido original, cancelado, servido y facturado; hasta la ficha de cada pedido.',
    ruta: '/b2b/servicio', modelo: 'b2b', estado: 'activo', sustituye: 'ae2d803c570e5bf27f6e',
  },
  {
    id: 'b2b-documentos', area: 'b2b', titulo: 'Facturado y abierto', icono: 'ReceiptText',
    pregunta: '¿Qué se ha facturado y qué queda por cobrar?',
    descripcion: 'Por calendario: neto del mes y del año frente al anterior, lo que queda por facturar este mes, sin cobrar, vencido y por servir.',
    ruta: '/b2b/facturado-abierto', modelo: 'b2b', estado: 'activo',
    claves: ['facturas', 'abonos', 'cobro', 'vencido', 'facturación', 'mes'],
  },
  {
    id: 'b2b-prevision', area: 'b2b', titulo: 'Previsión del mes', icono: 'CalendarClock',
    pregunta: '¿Cómo cerraremos el mes?',
    descripcion: 'Facturado del mes, cartera que vence y cierre previsto, por cliente y fecha de servicio.',
    ruta: '/b2b/prevision-mes', modelo: 'b2b', estado: 'activo', sustituye: 'f1e58a4d2126eaff44d7',
  },
  {
    id: 'b2b-plan', area: 'b2b', titulo: 'Plan de servicio', icono: 'CalendarCheck',
    pregunta: '¿Cuándo y con qué serviremos lo pendiente?',
    descripcion: 'La cartera repartida por quincena o por cobertura de material (almacén, tránsito, faltas).',
    ruta: '/b2b/plan-servicio', modelo: 'serviceplan', estado: 'activo', sustituye: '2ceb28fea7f7a86a18f9',
    claves: ['quincena', 'material', 'faltas', 'cartera'],
  },
  {
    id: 'b2b-motivos', area: 'b2b', titulo: 'Cancelaciones y devoluciones', icono: 'PieChart',
    pregunta: '¿Por qué se cancela y se devuelve?',
    descripcion: 'Motivos de cancelación y devolución frente a la temporada anterior, hasta el pedido o el abono.',
    ruta: '/b2b/cancelaciones-devoluciones', modelo: 'b2b', estado: 'activo', sustituye: 'sa09incidencias00000',
    claves: ['incidencias', 'abonos', 'motivos'],
  },
  {
    id: 'b2b-stock-central', area: 'b2b', titulo: 'Stock y compras multimarca', icono: 'PackageOpen',
    pregunta: '¿Con qué stock servimos a multimarca?',
    descripcion: 'B2B, Palacio de Hierro y Cimaco en RMT y DC: comprometido, libre, en camino y compras pendientes, talla a talla.',
    ruta: '/stock/centrales/b2b', modelo: 'stock', estado: 'pruebas',
    claves: ['stock', 'almacén', 'rmt', 'dc', 'palacio de hierro', 'méxico', 'comprometido', 'compras'],
  },
  // ---------------------------------------------------------- logística
  {
    id: 'logistica-transportes', area: 'logistica', titulo: 'Seguimiento de transportes', icono: 'Truck',
    pregunta: '¿Cómo van los transportes?',
    descripcion: 'Envíos por transportista y estado, puntualidad, incidencias y devoluciones.',
    ruta: '/logistica/transportes', modelo: 'transport', estado: 'activo',
    claves: ['envíos', 'tracking', 'transportistas'],
  },
  {
    id: 'logistica-tiempos', area: 'logistica', titulo: 'Del pedido a la entrega', icono: 'Timer',
    pregunta: '¿Cuánto tarda un pedido en llegar al cliente?',
    descripcion: 'El ciclo por tramos: cartera, preparación en almacén, espera a la recogida y transporte.',
    ruta: '/logistica/tiempos', modelo: 'transport', estado: 'activo', sustituye: 'fd178000eb346b12e708',
    claves: ['tiempos en almacén', 'preparación', 'picking', 'lead time'],
  },
  {
    id: 'logistica-transportistas', area: 'logistica', titulo: 'Evaluación de transportistas', icono: 'Medal',
    pregunta: '¿Qué transportista lo hace mejor?',
    descripcion: 'Puntualidad, seguimiento, incidencias, devoluciones y recogida de cada transportista, contra objetivo.',
    ruta: '/logistica/transportistas', modelo: 'transport', estado: 'activo',
    claves: ['TIPSA', 'UPS', 'SEUR', 'SLA', 'puntualidad'],
  },
  {
    id: 'logistica-stock-central', area: 'logistica', titulo: 'Stock en almacenes centrales', icono: 'Container',
    pregunta: '¿Qué hay en RMT y DC y qué va a entrar?',
    descripcion: 'Cada canal en RMT y DC: físico, comprometido, tránsitos, devoluciones y taras, con las compras que llegan por mes.',
    ruta: '/stock/centrales/logistica', modelo: 'stock', estado: 'pruebas',
    claves: ['stock', 'almacén', 'rmt', 'dc', 'tránsito', 'taras', 'devoluciones', 'entradas'],
  },
  // ------------------------------------------------------------ compras
  {
    id: 'compras-pedidos', area: 'compras', titulo: 'Pedidos de compra', icono: 'ClipboardList',
    pregunta: '¿Qué hemos pedido y cuándo llega?',
    descripcion: 'Pedidos a proveedor por temporada, proveedor y fecha prevista de recepción; lo pendiente y lo que llega tarde.',
    ruta: '/compras/pedidos', modelo: 'compras', estado: 'pruebas',
    claves: ['proveedores', 'aprovisionamiento', 'previsión entradas'],
  },
  {
    id: 'compras-entradas', area: 'compras', titulo: 'Análisis de entradas', icono: 'PackageCheck',
    pregunta: '¿Dónde está la mercancía que compramos?',
    descripcion: 'Del pedido al almacén: entrada, solicitud de traslado, tránsito, cajas y estado RMT.',
    ruta: '/compras/entradas', modelo: 'compras', estado: 'pruebas', sustituye: 'cp01analisisentrada',
    claves: ['albaranes', 'recepción', 'rmt', 'cajas', 'traslados', 'almacén'],
  },
  {
    id: 'compras-stock-red', area: 'compras', titulo: 'Stock en la red', icono: 'Warehouse',
    pregunta: '¿Dónde está el stock de Lola?',
    descripcion: 'Todo el stock ahora mismo: tiendas, online, almacenes y tránsitos, por temporada, familia y modelo.',
    ruta: '/stock/red', modelo: 'stock', estado: 'pruebas',
    claves: ['stock', 'existencias', 'inventario', 'almacén', 'tránsito', 'temporada', 'valor'],
  },
  // ------------------------------------------------------------ finanzas
  {
    id: 'finanzas-resultados', area: 'finanzas', titulo: 'Cuenta de resultados', icono: 'Landmark',
    pregunta: '¿Cómo va la cuenta de resultados?',
    descripcion: 'Pérdidas y ganancias legal y de gestión contra el año anterior, del total a cada cuenta, por mes y por canal.',
    ruta: '/finanzas/resultados', modelo: 'finanzas', estado: 'pruebas', sustituye: 'Pérdida y Ganancias',
    claves: ['pyg', 'pérdidas y ganancias', 'margen bruto', 'ebitda', 'gastos', 'contabilidad', 'resultado'],
  },
  {
    id: 'finanzas-balance', area: 'finanzas', titulo: 'Balance', icono: 'Scale',
    pregunta: '¿Cómo está el balance?',
    descripcion: 'Balance de situación y operativo a una fecha contra el cierre anterior: fondo de maniobra, deuda, existencias y cada cuenta.',
    ruta: '/finanzas/balance', modelo: 'finanzas', estado: 'pruebas', sustituye: 'Balance',
    claves: ['activo', 'pasivo', 'patrimonio', 'deuda neta', 'tesorería', 'fondo de maniobra', 'circulante'],
  },
  {
    id: 'finanzas-margenes', area: 'finanzas', titulo: 'Márgenes por canal', icono: 'Percent',
    pregunta: '¿Dónde ganamos más margen?',
    descripcion: 'Cifra de negocios y márgenes bruto, operativo y antes de impuestos de cada canal, centro o sucursal, contra el año anterior.',
    ruta: '/finanzas/margenes', modelo: 'finanzas', estado: 'pruebas', sustituye: 'PyG Tarjetas',
    claves: ['margen', 'rentabilidad', 'canal', 'tienda', 'centro de coste'],
  },
];

/**
 * Quién ve cada panel. HOY TODOS VEN TODO (decisión de diciembre de 2026: «por
 * ahora verán todos, después veremos los accesos mediante algo en la
 * intranet»). Cuando llegue esa regla, entra aquí y solo aquí: home, menús y
 * páginas preguntan a esta función. El filtro de datos por persona va aparte,
 * en el servidor (`filtros_de_usuario` en la API).
 */
export function puedeVerPanelReact(entrada: EntradaCatalogo, usuario: UsuarioActual | null | undefined): boolean {
  void entrada;
  void usuario;
  return true;
}

export function entradaPorRuta(ruta: string): EntradaCatalogo | undefined {
  return CATALOGO_REACT.find((e) => e.ruta === ruta);
}

export function entradasDeArea(area: AreaReact, entradas: readonly EntradaCatalogo[] = CATALOGO_REACT): EntradaCatalogo[] {
  return entradas.filter((e) => e.area === area);
}

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Buscador de la home: todas las palabras en título, pregunta, descripción, área o claves. */
export function buscarEnCatalogo(consulta: string, entradas: readonly EntradaCatalogo[] = CATALOGO_REACT): EntradaCatalogo[] {
  const terminos = normalizar(consulta).split(/\s+/u).filter(Boolean);
  if (!terminos.length) return [...entradas];
  return entradas.filter((e) => {
    const area = AREAS.find((a) => a.id === e.area);
    const heno = normalizar([e.titulo, e.pregunta, e.descripcion, area?.nombre, area?.lema, ...(e.claves ?? [])].join(' '));
    return terminos.every((t) => heno.includes(t));
  });
}
