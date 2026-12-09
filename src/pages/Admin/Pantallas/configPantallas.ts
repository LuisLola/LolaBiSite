/*
 * Configuración de las pantallas de la oficina (TV de la cocina, recepción…).
 *
 * Una PANTALLA es un fichero HTML autónomo que se lleva a una Raspberry: tiene
 * nombre, título, periodo por defecto, tiempos por fase, elementos opcionales
 * y una lista de DIAPOSITIVAS. Cada diapositiva es un ranking (canal, marca,
 * categoría, medida, periodo, top N) que se cuenta en fases:
 *
 *   portada → cuenta atrás (N…4) → podio (3-2 y el nº 1) → rejilla final
 *
 * Todo lo de aquí es puro (sin React ni red) y tiene tests: validar lo que se
 * importa, calcular duraciones, ordenar y filtrar lo desactivado.
 */

export const VERSION_ESQUEMA = 1;
export const CLAVE_ALMACEN = 'portalbi.pantallas.v1';

export type Canal = 'B2C' | 'B2B';
export type Marca = 'L' | 'M' | 'LM';
export type Categoria = 'P' | 'A' | 'PA';
export type Medida = 'importe' | 'unidades';
export type Periodo = 'semanaEnCurso' | 'ultimaSemana' | 'ultimos7' | 'mesEnCurso' | 'ultimoMes' | 'temporada';
export type Fase = 'portada' | 'cuenta' | 'podio' | 'rejilla';

export const FASES: Fase[] = ['portada', 'cuenta', 'podio', 'rejilla'];
export const CANALES: Canal[] = ['B2C', 'B2B'];
export const MARCAS: Marca[] = ['LM', 'L', 'M'];
export const CATEGORIAS: Categoria[] = ['P', 'A', 'PA'];
export const MEDIDAS: Medida[] = ['importe', 'unidades'];
export const PERIODOS: Periodo[] = ['ultimaSemana', 'semanaEnCurso', 'ultimos7', 'ultimoMes', 'mesEnCurso', 'temporada'];

export const ETIQUETA_FASE: Record<Fase, string> = {
  portada: 'Portada',
  cuenta: 'Cuenta atrás',
  podio: 'Podio y nº 1',
  rejilla: 'Rejilla final',
};
export const ETIQUETA_CANAL: Record<Canal, string> = { B2C: 'Retail & online', B2B: 'Multimarca' };
export const ETIQUETA_MARCA: Record<Marca, string> = { L: 'Lola', M: 'Maite', LM: 'Lola & Maite' };
export const ETIQUETA_CATEGORIA: Record<Categoria, string> = { P: 'Prenda', A: 'Accesorio', PA: 'Prenda y accesorio' };
export const ETIQUETA_MEDIDA: Record<Medida, string> = { importe: 'Importe €', unidades: 'Unidades' };
export const ETIQUETA_PERIODO: Record<Periodo, string> = {
  semanaEnCurso: 'Semana en curso',
  ultimaSemana: 'Última semana cerrada',
  ultimos7: 'Últimos 7 días',
  mesEnCurso: 'Mes en curso',
  ultimoMes: 'Último mes cerrado',
  temporada: 'Temporada en curso',
};
/** Valores de 'LOL_PBIMODELITEM'[GrupodeArt] y [Categoria] de cada opción. */
export const VALORES_MARCA: Record<Marca, string[]> = { L: ['LOLA'], M: ['MAITE'], LM: ['LOLA', 'MAITE'] };
export const VALORES_CATEGORIA: Record<Categoria, string[]> = { P: ['Prenda'], A: ['Accesorio'], PA: ['Prenda', 'Accesorio'] };

export type Opcion = 'ticker' | 'flechas' | 'total' | 'logo' | 'avisoAntiguos';
export const OPCIONES: Opcion[] = ['ticker', 'flechas', 'total', 'logo', 'avisoAntiguos'];
export const ETIQUETA_OPCION: Record<Opcion, string> = {
  ticker: 'Ticker inferior',
  flechas: 'Flechas ↑↓ / «nuevo» frente al periodo anterior',
  total: 'Total del periodo',
  logo: 'Logo',
  avisoAntiguos: 'Aviso de datos antiguos',
};

export type SegundosFase = Record<Fase, number>;

export interface Diapositiva {
  id: string;
  activa: boolean;
  canal: Canal;
  marca: Marca;
  categoria: Categoria;
  medida: Medida;
  /** '' = el periodo de la pantalla. */
  periodo: Periodo | '';
  top: number;
  fases: Record<Fase, boolean>;
  /** Solo las fases que cambian respecto a la pantalla. */
  segundos: Partial<SegundosFase>;
}

export interface Pantalla {
  id: string;
  nombre: string;
  /** Línea de firma de la portada y del ticker. */
  titulo: string;
  periodo: Periodo;
  segundos: SegundosFase;
  opciones: Record<Opcion, boolean>;
  /** Días a partir de los cuales se avisa de datos antiguos; 0 = según el periodo. */
  diasAviso: number;
  diapositivas: Diapositiva[];
}

export interface ConfigPantallas {
  version: number;
  pantallas: Pantalla[];
}

export const SEGUNDOS_POR_DEFECTO: SegundosFase = { portada: 7, cuenta: 16, podio: 20, rejilla: 10 };
export const LIMITES_SEGUNDOS = { min: 3, max: 120 };
export const LIMITES_TOP = { min: 3, max: 20 };

// ------------------------------------------------------------------ fábrica

let contador = 0;
export function nuevoId(prefijo: string): string {
  contador += 1;
  return `${prefijo}-${Date.now().toString(36)}-${contador.toString(36)}`;
}

const TODAS_LAS_FASES: Record<Fase, boolean> = { portada: true, cuenta: true, podio: true, rejilla: true };

export function nuevaDiapositiva(base: Partial<Omit<Diapositiva, 'id'>> = {}): Diapositiva {
  return {
    id: nuevoId('d'),
    activa: true,
    canal: 'B2C',
    marca: 'LM',
    categoria: 'P',
    medida: 'importe',
    periodo: '',
    top: 10,
    fases: { ...TODAS_LAS_FASES },
    segundos: {},
    ...base,
  };
}

export function nuevaPantalla(nombre = 'Cocina', diapositivas?: Diapositiva[]): Pantalla {
  return {
    id: nuevoId('p'),
    nombre,
    titulo: 'Lola Casademunt',
    periodo: 'ultimaSemana',
    segundos: { ...SEGUNDOS_POR_DEFECTO },
    opciones: { ticker: true, flechas: true, total: true, logo: true, avisoAntiguos: true },
    diasAviso: 0,
    diapositivas: diapositivas ?? PRESETS.slice(0, 4).map((p) => nuevaDiapositiva(p.valores)),
  };
}

export function configInicial(): ConfigPantallas {
  return { version: VERSION_ESQUEMA, pantallas: [nuevaPantalla('Cocina')] };
}

/** Las pestañas que hoy tiene BI2GO, a un clic. */
export const PRESETS: Array<{ etiqueta: string; valores: Pick<Diapositiva, 'canal' | 'marca' | 'categoria' | 'medida'> }> = [
  { etiqueta: 'B2C | P | M+L | €', valores: { canal: 'B2C', categoria: 'P', marca: 'LM', medida: 'importe' } },
  { etiqueta: 'B2C | A | M+L | €', valores: { canal: 'B2C', categoria: 'A', marca: 'LM', medida: 'importe' } },
  { etiqueta: 'B2C | P | M+L | Ud.', valores: { canal: 'B2C', categoria: 'P', marca: 'LM', medida: 'unidades' } },
  { etiqueta: 'B2B | P | M | €', valores: { canal: 'B2B', categoria: 'P', marca: 'M', medida: 'importe' } },
  { etiqueta: 'B2B | A | L | €', valores: { canal: 'B2B', categoria: 'A', marca: 'L', medida: 'importe' } },
  { etiqueta: 'B2C | A | M+L | Ud.', valores: { canal: 'B2C', categoria: 'A', marca: 'LM', medida: 'unidades' } },
  { etiqueta: 'B2B | P | L | €', valores: { canal: 'B2B', categoria: 'P', marca: 'L', medida: 'importe' } },
  { etiqueta: 'B2B | A | M | €', valores: { canal: 'B2B', categoria: 'A', marca: 'M', medida: 'importe' } },
];

/** «B2C | P | M+L | €»: la etiqueta corta de BI2GO, para la lista del admin. */
export function etiquetaCorta(d: Pick<Diapositiva, 'canal' | 'marca' | 'categoria' | 'medida'>): string {
  const marca = { L: 'L', M: 'M', LM: 'M+L' }[d.marca];
  const categoria = { P: 'P', A: 'A', PA: 'P+A' }[d.categoria];
  return `${d.canal} | ${categoria} | ${marca} | ${d.medida === 'importe' ? '€' : 'Ud.'}`;
}

// -------------------------------------------------------------- operaciones

export function periodoDe(pantalla: Pantalla, d: Diapositiva): Periodo {
  return d.periodo || pantalla.periodo;
}

export function segundosDe(pantalla: Pantalla, d: Diapositiva): SegundosFase {
  return { ...pantalla.segundos, ...d.segundos };
}

/** Fases que tienen algo que enseñar con un top N: sin 4º puesto no hay cuenta atrás. */
export function fasesVisibles(d: Diapositiva, productos = d.top): Fase[] {
  return FASES.filter((fase) => d.fases[fase] && (fase !== 'cuenta' || productos > 3) && (fase !== 'rejilla' || productos > 1));
}

/** Diapositivas que salen en pantalla: activas y con alguna fase. */
export function diapositivasVisibles(pantalla: Pantalla): Diapositiva[] {
  return pantalla.diapositivas.filter((d) => d.activa && fasesVisibles(d).length > 0);
}

export function duracionDiapositiva(pantalla: Pantalla, d: Diapositiva, productos = d.top): number {
  const segundos = segundosDe(pantalla, d);
  return fasesVisibles(d, productos).reduce((total, fase) => total + segundos[fase], 0);
}

/** Un ciclo completo de la pantalla, en segundos (las desactivadas no cuentan). */
export function duracionCiclo(pantalla: Pantalla): number {
  return diapositivasVisibles(pantalla).reduce((total, d) => total + duracionDiapositiva(pantalla, d), 0);
}

export function formatoDuracion(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const min = Math.floor(s / 60);
  return min ? `${min} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}

/** Mueve un elemento a otra posición (arrastrar o subir/bajar). Fuera de rango: sin cambios. */
export function mover<T>(lista: T[], desde: number, hasta: number): T[] {
  if (desde === hasta || desde < 0 || desde >= lista.length || hasta < 0 || hasta >= lista.length) return lista;
  const copia = [...lista];
  const [elemento] = copia.splice(desde, 1);
  copia.splice(hasta, 0, elemento as T);
  return copia;
}

/** Días para el aviso de datos antiguos: el de la pantalla o el del periodo más largo que usa. */
export function diasAvisoDe(pantalla: Pantalla): number {
  if (pantalla.diasAviso > 0) return pantalla.diasAviso;
  const periodos = pantalla.diapositivas.map((d) => periodoDe(pantalla, d));
  return periodos.some((p) => p === 'mesEnCurso' || p === 'ultimoMes') ? 35 : 8;
}

export function duplicarPantalla(pantalla: Pantalla, nombres: string[]): Pantalla {
  let nombre = `${pantalla.nombre} (copia)`;
  for (let n = 2; nombres.includes(nombre); n += 1) nombre = `${pantalla.nombre} (copia ${n})`;
  return {
    ...structuredCloneSeguro(pantalla),
    id: nuevoId('p'),
    nombre,
    diapositivas: pantalla.diapositivas.map((d) => ({ ...structuredCloneSeguro(d), id: nuevoId('d') })),
  };
}

function structuredCloneSeguro<T>(valor: T): T {
  return JSON.parse(JSON.stringify(valor)) as T;
}

// --------------------------------------------------------------- validación

export class ErrorConfig extends Error {}

type Crudo = Record<string, unknown>;

function esObjeto(v: unknown): v is Crudo {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function uno<T extends string>(v: unknown, opciones: readonly T[], defecto: T, ruta: string, estricto: boolean): T {
  if (v === undefined) return defecto;
  if (typeof v === 'string' && (opciones as readonly string[]).includes(v)) return v as T;
  if (estricto) throw new ErrorConfig(`${ruta}: «${String(v)}» no es uno de ${opciones.join(', ')}`);
  return defecto;
}

function entero(v: unknown, min: number, max: number, defecto: number, ruta: string): number {
  if (v === undefined) return defecto;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ErrorConfig(`${ruta}: tiene que ser un número`);
  return Math.max(min, Math.min(max, Math.round(v)));
}

function texto(v: unknown, defecto: string, max: number, ruta: string): string {
  if (v === undefined) return defecto;
  if (typeof v !== 'string') throw new ErrorConfig(`${ruta}: tiene que ser un texto`);
  return v.trim().slice(0, max) || defecto;
}

function booleanos<K extends string>(v: unknown, claves: readonly K[], defecto: Record<K, boolean>, ruta: string): Record<K, boolean> {
  if (v === undefined) return { ...defecto };
  if (!esObjeto(v)) throw new ErrorConfig(`${ruta}: tiene que ser un objeto`);
  const salida = { ...defecto };
  for (const clave of claves) if (typeof v[clave] === 'boolean') salida[clave] = v[clave] as boolean;
  return salida;
}

function segundos(v: unknown, ruta: string, parcial: boolean): Partial<SegundosFase> {
  if (v === undefined) return parcial ? {} : { ...SEGUNDOS_POR_DEFECTO };
  if (!esObjeto(v)) throw new ErrorConfig(`${ruta}: tiene que ser un objeto`);
  const salida: Partial<SegundosFase> = parcial ? {} : { ...SEGUNDOS_POR_DEFECTO };
  for (const fase of FASES) {
    if (v[fase] === undefined || v[fase] === null) continue;
    salida[fase] = entero(v[fase], LIMITES_SEGUNDOS.min, LIMITES_SEGUNDOS.max, SEGUNDOS_POR_DEFECTO[fase], `${ruta}.${fase}`);
  }
  return salida;
}

function validarDiapositiva(v: unknown, ruta: string, ids: Set<string>): Diapositiva {
  if (!esObjeto(v)) throw new ErrorConfig(`${ruta}: tiene que ser un objeto`);
  let id = typeof v.id === 'string' && v.id ? v.id.slice(0, 60) : nuevoId('d');
  if (ids.has(id)) id = nuevoId('d');
  ids.add(id);
  return {
    id,
    activa: v.activa === undefined ? true : v.activa === true,
    canal: uno(v.canal, CANALES, 'B2C', `${ruta}.canal`, true),
    marca: uno(v.marca, MARCAS, 'LM', `${ruta}.marca`, true),
    categoria: uno(v.categoria, CATEGORIAS, 'P', `${ruta}.categoria`, true),
    medida: uno(v.medida, MEDIDAS, 'importe', `${ruta}.medida`, true),
    periodo: v.periodo === '' || v.periodo === undefined ? '' : uno(v.periodo, PERIODOS, 'ultimaSemana', `${ruta}.periodo`, true),
    top: entero(v.top, LIMITES_TOP.min, LIMITES_TOP.max, 10, `${ruta}.top`),
    fases: booleanos(v.fases, FASES, TODAS_LAS_FASES, `${ruta}.fases`),
    segundos: segundos(v.segundos, `${ruta}.segundos`, true),
  };
}

function validarPantalla(v: unknown, ruta: string, ids: Set<string>): Pantalla {
  if (!esObjeto(v)) throw new ErrorConfig(`${ruta}: tiene que ser un objeto`);
  if (v.diapositivas !== undefined && !Array.isArray(v.diapositivas)) {
    throw new ErrorConfig(`${ruta}.diapositivas: tiene que ser una lista`);
  }
  let id = typeof v.id === 'string' && v.id ? v.id.slice(0, 60) : nuevoId('p');
  if (ids.has(id)) id = nuevoId('p');
  ids.add(id);
  const idsDiapositivas = new Set<string>();
  const lista = (v.diapositivas as unknown[] | undefined) ?? [];
  if (lista.length > 40) throw new ErrorConfig(`${ruta}.diapositivas: como mucho 40`);
  return {
    id,
    nombre: texto(v.nombre, 'Pantalla', 60, `${ruta}.nombre`),
    titulo: texto(v.titulo, 'Lola Casademunt', 80, `${ruta}.titulo`),
    periodo: uno(v.periodo, PERIODOS, 'ultimaSemana', `${ruta}.periodo`, true),
    segundos: segundos(v.segundos, `${ruta}.segundos`, false) as SegundosFase,
    opciones: booleanos(v.opciones, OPCIONES, { ticker: true, flechas: true, total: true, logo: true, avisoAntiguos: true }, `${ruta}.opciones`),
    diasAviso: entero(v.diasAviso, 0, 365, 0, `${ruta}.diasAviso`),
    diapositivas: lista.map((d, i) => validarDiapositiva(d, `${ruta}.diapositivas[${i}]`, idsDiapositivas)),
  };
}

/**
 * Lo que llega de un JSON importado (o de localStorage) -> configuración
 * válida. Lanza ErrorConfig con la ruta del primer fallo; los valores fuera
 * de rango se recortan, los desconocidos se rechazan.
 */
export function validarConfig(crudo: unknown): ConfigPantallas {
  if (!esObjeto(crudo)) throw new ErrorConfig('el fichero no es una configuración de pantallas');
  const version = crudo.version;
  if (typeof version !== 'number') throw new ErrorConfig('falta «version»: no parece una exportación de pantallas');
  if (version > VERSION_ESQUEMA) {
    throw new ErrorConfig(`la configuración es de una versión más nueva (${version}); actualiza el portal`);
  }
  if (!Array.isArray(crudo.pantallas) || crudo.pantallas.length === 0) {
    throw new ErrorConfig('«pantallas» tiene que ser una lista con al menos una pantalla');
  }
  if (crudo.pantallas.length > 20) throw new ErrorConfig('como mucho 20 pantallas');
  const ids = new Set<string>();
  return {
    version: VERSION_ESQUEMA,
    pantallas: crudo.pantallas.map((p, i) => validarPantalla(p, `pantallas[${i}]`, ids)),
  };
}

export function exportarConfig(config: ConfigPantallas): string {
  return JSON.stringify({ ...config, version: VERSION_ESQUEMA, exportado: new Date().toISOString() }, null, 2);
}

/** Lee de localStorage; si no hay nada o está roto, la configuración inicial. */
export function leerConfig(almacen: Pick<Storage, 'getItem'> | undefined): ConfigPantallas {
  try {
    const crudo = almacen?.getItem(CLAVE_ALMACEN);
    return crudo ? validarConfig(JSON.parse(crudo)) : configInicial();
  } catch {
    return configInicial();
  }
}

// ------------------------------------------------------------ enlace en vivo
//
// La pantalla en vivo (`#/pantalla?p=…`) lleva su configuración en el propio
// enlace: la Raspberry no comparte el localStorage del admin y así no hace
// falta guardarla en ningún servidor. JSON → UTF-8 → base64url. Al leerla
// pasa por la misma validación que una importación.

function aBase64Url(texto: string): string {
  const bytes = new TextEncoder().encode(texto);
  let binario = '';
  for (const b of bytes) binario += String.fromCharCode(b);
  return btoa(binario).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

function deBase64Url(codigo: string): string {
  const base = codigo.replace(/-/gu, '+').replace(/_/gu, '/');
  const binario = atob(base + '='.repeat((4 - (base.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binario, (c) => c.charCodeAt(0)));
}

export function codificarPantalla(pantalla: Pantalla): string {
  return aBase64Url(JSON.stringify({ version: VERSION_ESQUEMA, pantallas: [pantalla] }));
}

/** Lanza ErrorConfig si el código no es una pantalla válida. */
export function decodificarPantalla(codigo: string): Pantalla {
  let crudo: unknown;
  try {
    crudo = JSON.parse(deBase64Url(codigo.trim()));
  } catch {
    throw new ErrorConfig('el enlace de la pantalla está incompleto o dañado; cópialo de nuevo desde el admin');
  }
  return validarConfig(crudo).pantallas[0]!;
}
