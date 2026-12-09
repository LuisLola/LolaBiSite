/*
 * Vista 360: el buscador de la cabecera de los paneles (Retail y B2B) y lo que
 * se cruza en la ficha de cada resultado. Funciones puras (ver vista360.test.ts):
 * aquí no se pide nada a la API ni se escribe DAX.
 */
import { porGrupo, type BloqueGrupo } from '../Stock/analisisStock';
import type { FilaStock, MetadatosStock } from '../Stock/clienteStock';

export type Ambito = 'retail' | 'b2b';
export type Tipo360 = 'modelo' | 'tienda' | 'cliente' | 'agente' | 'pedido';

/** Qué se puede buscar en cada ámbito, en el orden en que se enseña. */
export const TIPOS_AMBITO: Record<Ambito, readonly Tipo360[]> = {
  retail: ['modelo', 'tienda'],
  b2b: ['modelo', 'cliente', 'agente', 'pedido'],
};

export const ETIQUETAS_TIPO: Record<Tipo360, { singular: string; plural: string }> = {
  modelo: { singular: 'Producto', plural: 'Productos' },
  tienda: { singular: 'Tienda', plural: 'Tiendas' },
  cliente: { singular: 'Cliente', plural: 'Clientes' },
  agente: { singular: 'Agente', plural: 'Agentes' },
  pedido: { singular: 'Pedido', plural: 'Pedidos' },
};

export const PLACEHOLDER_AMBITO: Record<Ambito, string> = {
  retail: 'Buscar producto o tienda…',
  b2b: 'Buscar artículo, cliente, agente o pedido…',
};

/** Lo mínimo que se escribe antes de preguntar a la API (como `MIN_BUSCAR` del servidor). */
export const MIN_TEXTO = 2;

export interface Sugerencia {
  tipo: Tipo360;
  /** Lo que identifica el resultado en los informes: referencia, nombre de tienda, razón social… */
  id: string;
  /** Código para enseñar (referencia, código de tienda o de cliente, nº de pedido). */
  codigo: string | null;
  nombre: string;
  detalle: string | null;
  imagen: string | null;
  /** Venta del último año (Retail) o pedido acumulado (B2B): ordena los candidatos. */
  ventas: number;
}

export interface GrupoSugerencias {
  tipo: Tipo360;
  etiqueta: string;
  items: Sugerencia[];
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** El texto que de verdad se busca, o null si aún es corto. */
export function textoBuscable(crudo: string): string | null {
  const limpio = crudo.trim().replace(/\s+/gu, ' ').slice(0, 120);
  return limpio.length >= MIN_TEXTO ? limpio : null;
}

/** Las filas de `buscar` a sugerencias válidas del ámbito (lo demás se descarta). */
export function normalizarSugerencias(filas: unknown[], ambito: Ambito): Sugerencia[] {
  const tipos = TIPOS_AMBITO[ambito];
  const salida: Sugerencia[] = [];
  const vistos = new Set<string>();
  for (const fila of filas) {
    if (!fila || typeof fila !== 'object') continue;
    const f = fila as Record<string, unknown>;
    const tipo = f.tipo as Tipo360;
    const id = texto(f.id);
    if (!tipos.includes(tipo) || !id || vistos.has(`${tipo}|${id}`)) continue;
    vistos.add(`${tipo}|${id}`);
    const detalle = texto(f.detalle);
    salida.push({
      tipo,
      id,
      codigo: texto(f.codigo),
      nombre: texto(f.nombre) ?? id,
      // «S26 · » sin familia, o « · » sin nada: sobra el separador.
      detalle: detalle ? detalle.replace(/^\s*·\s*|\s*·\s*$/gu, '').trim() || null : null,
      imagen: texto(f.imagen),
      ventas: numero(f.ventas),
    });
  }
  return salida;
}

/** Por tipo (en el orden del ámbito) y, dentro, de más a menos venta. Sin grupos vacíos. */
export function agruparSugerencias(sugerencias: Sugerencia[], ambito: Ambito): GrupoSugerencias[] {
  return TIPOS_AMBITO[ambito]
    .map((tipo) => ({
      tipo,
      etiqueta: ETIQUETAS_TIPO[tipo].plural,
      items: sugerencias.filter((s) => s.tipo === tipo).sort((a, b) => b.ventas - a.ventas || a.nombre.localeCompare(b.nombre, 'es')),
    }))
    .filter((g) => g.items.length > 0);
}

/** La lista plana en el orden en que se pinta: la recorren las flechas del teclado. */
export function aplanar(grupos: GrupoSugerencias[]): Sugerencia[] {
  return grupos.flatMap((g) => g.items);
}

/** El índice siguiente al pulsar ↑ / ↓, dando la vuelta; -1 = ninguno marcado. */
export function moverIndice(actual: number, total: number, paso: 1 | -1): number {
  if (total <= 0) return -1;
  if (actual < 0) return paso === 1 ? 0 : total - 1;
  return (actual + paso + total) % total;
}

// ------------------------------------------------------------------ rutas

export interface Seleccion360 {
  tipo: Tipo360;
  id: string;
  nombre?: string | null;
  codigo?: string | null;
  detalle?: string | null;
}

/** `/retail/360?tipo=modelo&id=LS2616135&…`: el nombre y el código viajan para pintar la cabecera al momento. */
export function ruta360(ambito: Ambito, s: Seleccion360): string {
  const p = new URLSearchParams({ tipo: s.tipo, id: s.id });
  if (s.nombre && s.nombre !== s.id) p.set('nombre', s.nombre);
  if (s.codigo && s.codigo !== s.id) p.set('codigo', s.codigo);
  if (s.detalle) p.set('detalle', s.detalle);
  return `/${ambito}/360?${p.toString()}`;
}

/** Lo que pide la URL, o null si el tipo no es de este ámbito o falta el id. */
export function leerSeleccion(params: URLSearchParams, ambito: Ambito): Seleccion360 | null {
  const tipo = params.get('tipo') as Tipo360 | null;
  const id = params.get('id')?.trim();
  if (!tipo || !TIPOS_AMBITO[ambito].includes(tipo) || !id) return null;
  return { tipo, id, nombre: params.get('nombre'), codigo: params.get('codigo'), detalle: params.get('detalle') };
}

// ----------------------------------------------------------------- modelo

/** Texto para filtrar «Modelo-Color contiene»: «LS2616135.» no casa con «LS26161350.…». */
export function filtroModeloColor(referencia: string): string {
  return `${referencia.trim()}.`;
}

/** «LS2616135.270» → { referencia: «LS2616135», color: «270» }. */
export function partirModeloColor(modeloColor: string): { referencia: string; color: string } {
  const i = modeloColor.lastIndexOf('.');
  return i < 0 ? { referencia: modeloColor, color: '' } : { referencia: modeloColor.slice(0, i), color: modeloColor.slice(i + 1) };
}

/** El código de color del plan de servicio («049 - BERENJENA» → «049»). */
export function codigoColorPlan(color: string | null | undefined): string {
  return (color ?? '').split(' - ')[0]!.trim();
}

/** Precios del maestro en texto con punto decimal («129.000000»): a número sin el error de cultura. */
export function numeroDeTexto(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const n = Number(v.trim().replace(/,/gu, '.'));
  return Number.isFinite(n) ? n : null;
}

/** Evolución contra el año anterior (0,12 = +12 %); null sin base. */
export function evolucion(actual: number | null | undefined, anterior: number | null | undefined): number | null {
  if (actual === null || actual === undefined || !anterior) return null;
  return (actual - anterior) / Math.abs(anterior);
}

/** Los `n` primeros por una columna numérica (los blancos cuentan como 0 y van al final). */
export function primeros<T>(filas: readonly T[], valor: (f: T) => number | null | undefined, n: number): T[] {
  return [...filas].sort((a, b) => (valor(b) ?? -Infinity) - (valor(a) ?? -Infinity)).slice(0, n);
}

// ------------------------------------------------------------------ fechas

export function sumarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  const fecha = new Date(Date.UTC(a!, m! - 1, d!));
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha ISO. */
export function lunesDe(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  const fecha = new Date(Date.UTC(a!, m! - 1, d!));
  const dia = (fecha.getUTCDay() + 6) % 7;
  return sumarDias(fecha.toISOString().slice(0, 10), -dia);
}

export interface PuntoSemana {
  /** Lunes de la semana (del año en curso). */
  semana: string;
  actual: number;
  anterior: number;
}

/**
 * Venta diaria a semanas, la de este año contra la del anterior a 364 días
 * (mismo día de la semana). `actual` y `anterior` son filas de `tendencia`
 * ({ Date, VentaNeta }); las semanas salen de `desde` a `hasta`.
 */
export function semanasContraAnterior(
  actual: Array<Record<string, unknown>>,
  anterior: Array<Record<string, unknown>>,
  desde: string,
  hasta: string,
): PuntoSemana[] {
  const semanas = new Map<string, PuntoSemana>();
  for (let lunes = lunesDe(desde); lunes <= hasta; lunes = sumarDias(lunes, 7)) {
    semanas.set(lunes, { semana: lunes, actual: 0, anterior: 0 });
  }
  const fechaDe = (f: Record<string, unknown>) => String(f.Date ?? f['Calendario[Date]'] ?? '').slice(0, 10);
  for (const f of actual) {
    const p = semanas.get(lunesDe(fechaDe(f) || desde));
    if (p && fechaDe(f)) p.actual += numero(f.VentaNeta);
  }
  for (const f of anterior) {
    const fecha = fechaDe(f);
    const p = fecha ? semanas.get(lunesDe(sumarDias(fecha, 364))) : undefined;
    if (p) p.anterior += numero(f.VentaNeta);
  }
  return [...semanas.values()];
}

// ------------------------------------------------------------------- stock

/** Una fila del informe de stock `modelo`: un almacén y un color. */
export interface FilaStockModelo {
  WhsCode: string;
  Codigo_de_color: string | null;
  Descripcion_color: string | null;
  fisico: number;
  comprometido: number;
}

export interface StockModelo {
  /** Por grupo de ubicación (tiendas, corners, centrales, tránsitos…), con sus almacenes. */
  grupos: BloqueGrupo[];
  /** Puntos de venta (tiendas, corners, outlets). */
  enTiendas: number;
  /** Almacenes centrales físicos (RMT, DC, Cardedeu): físico y libre. */
  centralFisico: number;
  centralLibre: number;
  /** Tránsitos (entrantes a central y hacia tienda). */
  enCamino: number;
  total: number;
  /** Por color: físico total y libre en centrales. */
  porColor: Array<{ color: string; nombre: string; fisico: number; libreCentral: number }>;
}

/**
 * El stock de un modelo por almacén, sumado por grupo con los metadatos de
 * Stock: cuánto hay en tiendas, cuánto en los centrales (y libre, físico −
 * comprometido almacén a almacén) y cuánto viene de camino.
 */
export function resumirStockModelo(filas: FilaStockModelo[], md: MetadatosStock): StockModelo {
  const porAlmacen = new Map<string, FilaStockModelo & { libre: number }>();
  const colores = new Map<string, { color: string; nombre: string; fisico: number; libreCentral: number }>();
  const almacenes = new Map(md.almacenes.map((a) => [a.codigo, a]));
  let centralFisico = 0;
  let centralLibre = 0;
  for (const f of filas) {
    const fisico = numero(f.fisico);
    const comprometido = numero(f.comprometido);
    const previo = porAlmacen.get(f.WhsCode) ?? { ...f, fisico: 0, comprometido: 0, libre: 0 };
    previo.fisico += fisico;
    previo.comprometido += comprometido;
    previo.libre += Math.max(0, fisico - comprometido);
    porAlmacen.set(f.WhsCode, previo);
    const central = almacenes.get(f.WhsCode)?.central;
    const esCentralFisico = central?.clase === 'fisico';
    if (esCentralFisico) {
      centralFisico += fisico;
      centralLibre += Math.max(0, fisico - comprometido);
    }
    const clave = f.Codigo_de_color ?? '';
    const c = colores.get(clave) ?? { color: clave, nombre: f.Descripcion_color ?? clave, fisico: 0, libreCentral: 0 };
    c.fisico += fisico;
    if (esCentralFisico) c.libreCentral += Math.max(0, fisico - comprometido);
    colores.set(clave, c);
  }
  const comoStock: FilaStock[] = [...porAlmacen.values()].map((f) => ({
    WhsCode: f.WhsCode, unidades: f.fisico, comprometido: f.comprometido, valor: 0, modelos: 0, skus: 0, solicitado: 0,
  }));
  const grupos = porGrupo(comoStock, md);
  const suma = (claves: string[]) => grupos.filter((g) => claves.includes(g.grupo)).reduce((s, g) => s + g.unidades, 0);
  return {
    grupos,
    enTiendas: suma(['tiendas', 'corners', 'outlets']),
    centralFisico,
    centralLibre,
    enCamino: suma(['transito', 'transitoTienda']),
    total: grupos.reduce((s, g) => s + g.unidades, 0),
    porColor: [...colores.values()].sort((a, b) => b.fisico - a.fisico),
  };
}

// -------------------------------------------------------------- servicio B2B

export interface TramoServicio {
  clave: 'picking' | 'asignado' | 'transito' | 'faltas';
  etiqueta: string;
  valor: number;
}

/** El pendiente de servir repartido: en picking, asignado a stock, en tránsito y sin cubrir. */
export function tramosPendiente(c: { picking?: number | null; asignado?: number | null; transito?: number | null; faltas?: number | null }): TramoServicio[] {
  const v = (x: number | null | undefined) => Math.max(0, Math.round((x ?? 0) * 100) / 100);
  return [
    { clave: 'picking', etiqueta: 'En picking', valor: v(c.picking) },
    { clave: 'asignado', etiqueta: 'Asignado a stock', valor: v(c.asignado) },
    { clave: 'transito', etiqueta: 'En tránsito', valor: v(c.transito) },
    { clave: 'faltas', etiqueta: 'Sin cubrir (faltas)', valor: v(c.faltas) },
  ];
}

/** Fechas de disponibilidad del tránsito, de la más cercana a la más lejana, sin las vacías. */
export function llegadasTransito(filas: Array<Record<string, unknown>>, columnaFecha: string): Array<{ fecha: string | null; transito: number; pendiente: number }> {
  return filas
    .map((f) => ({ fecha: texto(f[columnaFecha])?.slice(0, 10) ?? null, transito: numero(f.transito), pendiente: numero(f.pendiente) }))
    .filter((f) => f.transito > 0)
    .sort((a, b) => (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999'));
}

// ------------------------------------------------------------------ formato

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean });
const UNO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Euros enteros con miles: «1.234.567 €». */
export function eurosEnteros(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : `${ENTERO.format(v)} €`;
}

/** «+12,3 %» / «−4,0 %»; null → «—». */
export function evolTexto(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const signo = v > 0 ? '+' : v < 0 ? '−' : '';
  return `${signo}${UNO.format(Math.abs(v) * 100)} %`;
}

/** «2026-12-15T00:00:00» → «15 dic 2026». */
export function fechaCorta(v: unknown): string {
  const t = texto(v);
  if (!t || !/^\d{4}-\d{2}-\d{2}/u.test(t)) return '—';
  const [a, m, d] = t.slice(0, 10).split('-').map(Number);
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${d} ${meses[m! - 1]} ${a}`;
}
