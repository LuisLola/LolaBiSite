/*
 * Cálculos de las vistas de Stock sobre las filas de la API: sumar por grupo
 * de ubicación, montar la ficha de cada tienda (con su tránsito y la edad de
 * su stock) y el cruce temporada × ubicación. Funciones puras: ver stock.test.ts.
 *
 * Ojo: modelos y SKUs son recuentos distintos, no se suman entre almacenes.
 * Al agrupar almacenes solo se suman unidades, valor, comprometido y solicitado.
 */
import { COLUMNA_DIMENSION, type AlmacenStock, type FilaStock, type GrupoStock, type Medidas, type MetadatosStock } from './clienteStock';

// ------------------------------------------------------------------ formato

// Con punto también en los miles de cuatro cifras (5.886), que en tabla se alinean mejor.
const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean });
const UNO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function entero(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : ENTERO.format(v);
}

/** 1.246.540 → «1,25 M»; 170.569 → «171 k»; 5.886 → «5.886». */
export function unidadesCortas(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e6) return `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(v / 1e6)} M`;
  if (a >= 100_000) return `${ENTERO.format(v / 1e3)} k`;
  return ENTERO.format(v);
}

/** 141.584.474 → «141,6 M€»; 62.400 → «62 k€». */
export function euros(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e6) return `${UNO.format(v / 1e6)} M€`;
  if (a >= 1e3) return `${ENTERO.format(v / 1e3)} k€`;
  return `${ENTERO.format(v)} €`;
}

export function pct(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : `${UNO.format(v * 100)} %`;
}

export function cociente(a: number | null | undefined, b: number | null | undefined): number | null {
  return a === null || a === undefined || !b ? null : a / b;
}

// --------------------------------------------------------------- temporadas

/** Clave de orden: S27 > F26 > S26… La F va después de la S del mismo año. */
export function claveTemporada(t: string): number | null {
  const m = /^([SF])(\d{2})$/u.exec(t);
  return m ? Number(m[2]) * 2 + (m[1] === 'F' ? 1 : 0) : null;
}

/** De la más nueva a la más vieja; lo que no es temporada («000»), al final. */
export function ordenarTemporadas(ts: Iterable<string>): string[] {
  return [...new Set(ts)].sort((a, b) => {
    const ka = claveTemporada(a);
    const kb = claveTemporada(b);
    if (ka === null || kb === null) return ka === null && kb === null ? a.localeCompare(b) : ka === null ? 1 : -1;
    return kb - ka;
  });
}

export type Edad = 'proxima' | 'actual' | 'anterior' | 'antigua' | 'sin';
export const ETIQUETA_EDAD: Record<Edad, string> = {
  proxima: 'Próximas',
  actual: 'En curso',
  anterior: 'Anterior',
  antigua: 'Más antiguas',
  sin: 'Sin temporada',
};

/** La edad de una temporada frente a la en curso: F26 en curso → S26 anterior, F25 y antes antiguas. */
export function edadTemporada(t: string, actual: string): Edad {
  const k = claveTemporada(t);
  const ka = claveTemporada(actual);
  if (k === null || ka === null) return 'sin';
  if (k > ka) return 'proxima';
  if (k === ka) return 'actual';
  return k === ka - 1 ? 'anterior' : 'antigua';
}

// ----------------------------------------------------------------- almacenes

export function indiceAlmacenes(md: MetadatosStock): Map<string, AlmacenStock> {
  return new Map(md.almacenes.map((a) => [a.codigo, a]));
}

const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const codigoDe = (f: FilaStock): string => String(f[COLUMNA_DIMENSION.almacen] ?? '');

export type Sumas = { unidades: number; valor: number; comprometido: number; solicitado: number };
const cero = (): Sumas => ({ unidades: 0, valor: 0, comprometido: 0, solicitado: 0 });
function sumar(s: Sumas, f: Partial<Sumas>): void {
  s.unidades += numero(f.unidades);
  s.valor += numero(f.valor);
  s.comprometido += numero(f.comprometido);
  s.solicitado += numero(f.solicitado);
}

/** Disponible = físico − comprometido (nunca negativo). */
export function disponible(s: { unidades: number; comprometido: number }): number {
  return Math.max(0, s.unidades - s.comprometido);
}

export type FilaAlmacen = Medidas & { almacen: AlmacenStock };
export type BloqueGrupo = Sumas & { grupo: GrupoStock; nombre: string; venta: boolean; almacenes: FilaAlmacen[] };

/**
 * Las filas por almacén sumadas por grupo, en el orden de los metadatos y sin
 * los grupos vacíos. Cada grupo lleva sus almacenes de más a menos unidades.
 */
export function porGrupo(filas: FilaStock[], md: MetadatosStock): BloqueGrupo[] {
  const indice = indiceAlmacenes(md);
  const bloques = new Map<GrupoStock, BloqueGrupo>(md.grupos.map((g) => [g.clave, { grupo: g.clave, nombre: g.nombre, venta: g.venta, ...cero(), almacenes: [] }]));
  for (const f of filas) {
    const almacen = indice.get(codigoDe(f));
    const bloque = bloques.get(almacen?.grupo ?? 'otros');
    if (!bloque) continue;
    sumar(bloque, f);
    bloque.almacenes.push({ unidades: f.unidades, valor: f.valor, modelos: f.modelos, skus: f.skus, comprometido: f.comprometido, solicitado: f.solicitado, almacen: almacen ?? { codigo: codigoDe(f), nombre: codigoDe(f), grupo: 'otros', tipo: null, territorio: null, areaManager: null, apertura: null, cierre: null, tiendaDe: null, conStock: true, central: null } });
  }
  return [...bloques.values()]
    .filter((b) => b.unidades !== 0)
    .map((b) => ({ ...b, almacenes: b.almacenes.sort((x, y) => y.unidades - x.unidades) }));
}

// -------------------------------------------------------------------- tiendas

export type FichaTienda = {
  almacen: AlmacenStock;
  unidades: number;
  valor: number;
  modelos: number;
  skus: number;
  /** Unidades por modelo-color: cuántas tallas/piezas hay de cada cosa. */
  profundidad: number | null;
  /** Unidades por edad de temporada. */
  edades: Record<Edad, number>;
  /** Parte de las unidades que es de la temporada en curso (o próxima). */
  pctActual: number | null;
  /** Parte de dos temporadas atrás o más. */
  pctAntigua: number | null;
  /** Lo que va de camino (su almacén de tránsito). */
  enCamino: number;
};

/**
 * Una ficha por punto de venta (tiendas, corners, outlets) con:
 *  · `porAlmacen`: filas de `agrupado` por [almacen];
 *  · `porAlmacenTemporada`: por [almacen, temporada], para la edad del stock.
 * Las filas de los tránsitos («…T») se suman a su tienda como `enCamino`.
 * Salen también las tiendas sin stock pero con tránsito.
 */
export function fichasTiendas(porAlmacen: FilaStock[], porAlmacenTemporada: FilaStock[], md: MetadatosStock): FichaTienda[] {
  const indice = indiceAlmacenes(md);
  const venta = new Set(md.grupos.filter((g) => g.venta).map((g) => g.clave));
  const fichas = new Map<string, FichaTienda>();
  const ficha = (almacen: AlmacenStock): FichaTienda => {
    let f = fichas.get(almacen.codigo);
    if (!f) {
      f = { almacen, unidades: 0, valor: 0, modelos: 0, skus: 0, profundidad: null, edades: { proxima: 0, actual: 0, anterior: 0, antigua: 0, sin: 0 }, pctActual: null, pctAntigua: null, enCamino: 0 };
      fichas.set(almacen.codigo, f);
    }
    return f;
  };
  for (const fila of porAlmacen) {
    const a = indice.get(codigoDe(fila));
    if (!a) continue;
    if (venta.has(a.grupo)) {
      const f = ficha(a);
      f.unidades += numero(fila.unidades);
      f.valor += numero(fila.valor);
      f.modelos += numero(fila.modelos);
      f.skus += numero(fila.skus);
    } else if (a.grupo === 'transitoTienda' && a.tiendaDe) {
      const tienda = indice.get(a.tiendaDe);
      if (tienda && venta.has(tienda.grupo)) ficha(tienda).enCamino += numero(fila.unidades);
    }
  }
  for (const fila of porAlmacenTemporada) {
    const f = fichas.get(codigoDe(fila));
    if (f) f.edades[edadTemporada(String(fila[COLUMNA_DIMENSION.temporada] ?? ''), md.temporadaActual)] += numero(fila.unidades);
  }
  for (const f of fichas.values()) {
    f.profundidad = cociente(f.unidades, f.modelos);
    const conEdad = Object.values(f.edades).reduce((t, v) => t + v, 0);
    f.pctActual = cociente(f.edades.actual + f.edades.proxima, conEdad);
    f.pctAntigua = cociente(f.edades.antigua, conEdad);
  }
  return [...fichas.values()].sort((a, b) => b.unidades - a.unidades || b.enCamino - a.enCamino);
}

export type ColumnaTiendas = 'nombre' | 'unidades' | 'valor' | 'modelos' | 'profundidad' | 'pctActual' | 'pctAntigua' | 'enCamino';

export function ordenarFichas(fichas: FichaTienda[], columna: ColumnaTiendas, asc: boolean): FichaTienda[] {
  const valor = (f: FichaTienda): number | string => (columna === 'nombre' ? f.almacen.nombre : f[columna] ?? -Infinity);
  const signo = asc ? 1 : -1;
  return [...fichas].sort((a, b) => {
    const x = valor(a);
    const y = valor(b);
    return signo * (typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y, 'es') : Number(x) - Number(y));
  });
}

// ------------------------------------------------- temporada × ubicación

export type Cruce = {
  temporadas: string[];
  grupos: { grupo: GrupoStock; nombre: string }[];
  celda: (temporada: string, grupo: GrupoStock) => number;
  totalTemporada: Map<string, number>;
  totalGrupo: Map<GrupoStock, number>;
  maximo: number;
};

/** Filas por [almacen, temporada] → unidades por temporada y grupo de ubicación. */
export function cruceTemporadaGrupo(filas: FilaStock[], md: MetadatosStock): Cruce {
  const indice = indiceAlmacenes(md);
  const celdas = new Map<string, number>();
  const totalTemporada = new Map<string, number>();
  const totalGrupo = new Map<GrupoStock, number>();
  for (const f of filas) {
    const t = String(f[COLUMNA_DIMENSION.temporada] ?? '');
    const g = indice.get(codigoDe(f))?.grupo ?? 'otros';
    const u = numero(f.unidades);
    celdas.set(`${t}|${g}`, (celdas.get(`${t}|${g}`) ?? 0) + u);
    totalTemporada.set(t, (totalTemporada.get(t) ?? 0) + u);
    totalGrupo.set(g, (totalGrupo.get(g) ?? 0) + u);
  }
  return {
    temporadas: ordenarTemporadas(totalTemporada.keys()),
    grupos: md.grupos.filter((g) => (totalGrupo.get(g.clave) ?? 0) !== 0).map((g) => ({ grupo: g.clave, nombre: g.nombre })),
    celda: (t, g) => celdas.get(`${t}|${g}`) ?? 0,
    totalTemporada,
    totalGrupo,
    maximo: Math.max(0, ...celdas.values()),
  };
}

/** Intensidad de una celda (0–1) en escala raíz: que se vean también las pequeñas. */
export function intensidad(v: number, maximo: number): number {
  return maximo > 0 && v > 0 ? Math.min(1, Math.sqrt(v / maximo)) : 0;
}

/** «XS M L» → ['XS', 'M', 'L']. */
export function tallas(texto: string | null | undefined): string[] {
  return (texto ?? '').split(' ').filter(Boolean);
}
