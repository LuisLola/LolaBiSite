/*
 * Los almacenes centrales (RMT, DC) vistos por departamento: qué almacenes
 * ve cada uno, la matriz canal × sitio y el disponible de cada modelo talla a
 * talla. Funciones puras: ver centrales.test.ts.
 *
 * Disponible = físico − comprometido de los almacenes físicos («…L»), nunca
 * negativo; si lo comprometido pasa del físico, la diferencia es lo que se
 * espera del tránsito («sobrecomprometido»).
 */
import { COLUMNA_DIMENSION, type AlmacenStock, type FilaStock, type FilaTalla, type MetadatosStock, type PerfilStock, type SitioStock } from './clienteStock';
import { indiceAlmacenes } from './analisisStock';

export const SITIOS: SitioStock[] = ['RMT', 'DC', 'Cardedeu'];

export type DatosPerfil = {
  clave: PerfilStock;
  titulo: string;
  antetitulo: string;
  pregunta: string;
  /** Qué ordena la lista de modelos al entrar. */
  ordenTallas: 'disponible' | 'comprometido' | 'fisico';
  lectura: string;
};

export const PERFILES: Record<PerfilStock, DatosPerfil> = {
  retail: {
    clave: 'retail',
    titulo: 'Stock central para tiendas y online',
    antetitulo: 'Stock · almacenes de retail y online',
    pregunta: '¿Qué hay en el almacén para tiendas y online?',
    ordenTallas: 'disponible',
    lectura: 'B2C y Marketplaces en RMT y DC. Lo que hay en RMT se puede servir ya; el DC y los tránsitos, después.',
  },
  b2b: {
    clave: 'b2b',
    titulo: 'Stock y compras multimarca',
    antetitulo: 'Stock · almacenes de multimarca',
    pregunta: '¿Con qué stock servimos a multimarca?',
    ordenTallas: 'comprometido',
    lectura: 'B2B, Palacio de Hierro y Cimaco en RMT y DC: lo comprometido con pedidos, lo libre y lo que llega.',
  },
  logistica: {
    clave: 'logistica',
    titulo: 'Stock en almacenes centrales',
    antetitulo: 'Stock · RMT y DC',
    pregunta: '¿Qué hay en RMT y DC y qué va a entrar?',
    ordenTallas: 'fisico',
    lectura: 'Todos los almacenes centrales: físico, tránsitos y devoluciones de cada canal, y las compras que vienen.',
  },
};

/** Los almacenes del perfil, con su ficha (solo los centrales que existen). */
export function almacenesDePerfil(md: MetadatosStock, perfil: PerfilStock, sitio: SitioStock | '' = ''): AlmacenStock[] {
  const codigos = new Set(md.perfiles.find((p) => p.clave === perfil)?.almacenes ?? []);
  return md.almacenes.filter((a) => codigos.has(a.codigo) && a.central && (!sitio || a.central.sitio === sitio));
}

/** Los nombres con que el modelo de compras conoce a estos almacenes («Lola - B2C RMT»). */
export function nombresCompras(almacenes: AlmacenStock[], opciones: string[]): string[] {
  const existen = new Set(opciones);
  return almacenes
    .filter((a) => a.central?.clase === 'fisico')
    .map((a) => `Lola - ${a.nombre}`)
    .filter((n) => existen.has(n));
}

/**
 * Disponible y falta se suman almacén a almacén (talla a talla en los
 * modelos): lo que sobra comprometido en el DC no se come lo libre en RMT.
 */
export type Cifras = { fisico: number; comprometido: number; disponible: number; falta: number };
const cero = (): Cifras => ({ fisico: 0, comprometido: 0, disponible: 0, falta: 0 });
export function cifrasDe(fisico: number, comprometido: number): Cifras {
  return { fisico, comprometido, disponible: Math.max(0, fisico - comprometido), falta: Math.max(0, comprometido - fisico) };
}
function sumarA(a: Cifras, b: Cifras): void {
  a.fisico += b.fisico;
  a.comprometido += b.comprometido;
  a.disponible += b.disponible;
  a.falta += b.falta;
}
export const disponibleDe = (c: Cifras): number => c.disponible;
/** Lo comprometido que no tiene físico detrás: se espera de los tránsitos. */
export const faltaDe = (c: Cifras): number => c.falta;

export type FilaCanal = {
  canal: number;
  nombre: string;
  /** Físico y comprometido en los almacenes físicos («…L») de cada sitio. */
  sitios: Partial<Record<SitioStock, Cifras>>;
  enCamino: Cifras;
  devoluciones: number;
  total: Cifras;
};

export type MatrizCentral = { filas: FilaCanal[]; sitios: SitioStock[]; total: FilaCanal; hayDevoluciones: boolean };

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Filas de `agrupado` por [almacen] → una fila por canal con sus sitios (en el orden de los canales). */
export function matrizCentral(filas: FilaStock[], md: MetadatosStock): MatrizCentral {
  const indice = indiceAlmacenes(md);
  const porCanal = new Map<number, FilaCanal>();
  const total: FilaCanal = { canal: -1, nombre: 'Total', sitios: {}, enCamino: cero(), devoluciones: 0, total: cero() };
  const sitios = new Set<SitioStock>();
  for (const f of filas) {
    const a = indice.get(String(f[COLUMNA_DIMENSION.almacen] ?? ''));
    if (!a?.central) continue;
    const { canal, nombreCanal, sitio, clase } = a.central;
    let fila = porCanal.get(canal);
    if (!fila) {
      fila = { canal, nombre: nombreCanal, sitios: {}, enCamino: cero(), devoluciones: 0, total: cero() };
      porCanal.set(canal, fila);
    }
    const cifras = cifrasDe(n(f.unidades), n(f.comprometido));
    if (clase === 'fisico') {
      sitios.add(sitio);
      for (const destino of [fila, total]) {
        sumarA((destino.sitios[sitio] ??= cero()), cifras);
        sumarA(destino.total, cifras);
      }
    } else if (clase === 'transito') {
      for (const destino of [fila, total]) sumarA(destino.enCamino, cifras);
    } else {
      fila.devoluciones += cifras.fisico;
      total.devoluciones += cifras.fisico;
    }
  }
  const lista = [...porCanal.values()]
    .filter((f) => f.total.fisico || f.enCamino.fisico || f.devoluciones || f.total.comprometido)
    .sort((a, b) => a.canal - b.canal);
  return { filas: lista, sitios: SITIOS.filter((s) => sitios.has(s)), total, hayDevoluciones: total.devoluciones > 0 };
}

export type TallaModelo = { talla: string; orden: string; sitios: Partial<Record<SitioStock, Cifras>>; enCamino: number; total: Cifras };
export type ModeloTallas = Omit<FilaTalla, 'talla' | 'ordenTalla' | 'almacen' | 'fisico' | 'comprometido'> & {
  tallas: TallaModelo[];
  total: Cifras;
  enCamino: number;
  sitios: SitioStock[];
};

/** Las filas de `tallas` (una por talla y almacén) → un modelo con sus tallas en orden. */
export function modelosPorTalla(filas: FilaTalla[], md: MetadatosStock): ModeloTallas[] {
  const indice = indiceAlmacenes(md);
  const modelos = new Map<string, ModeloTallas & { porTalla: Map<string, TallaModelo>; conSitio: Set<SitioStock> }>();
  for (const f of filas) {
    const clave = `${f.Referencia_modelo}|${f.Codigo_de_color}`;
    let m = modelos.get(clave);
    if (!m) {
      const { talla: _t, ordenTalla: _o, almacen: _a, fisico: _f, comprometido: _c, ...atributos } = f;
      m = { ...atributos, tallas: [], total: cero(), enCamino: 0, sitios: [], porTalla: new Map(), conSitio: new Set() };
      modelos.set(clave, m);
    }
    let t = m.porTalla.get(f.talla);
    if (!t) {
      t = { talla: f.talla, orden: f.ordenTalla ?? '', sitios: {}, enCamino: 0, total: cero() };
      m.porTalla.set(f.talla, t);
    }
    const central = indice.get(f.almacen)?.central;
    if (central?.clase === 'fisico') {
      const c = cifrasDe(n(f.fisico), n(f.comprometido));
      sumarA((t.sitios[central.sitio] ??= cero()), c);
      sumarA(t.total, c);
      sumarA(m.total, c);
      m.conSitio.add(central.sitio);
    } else if (central?.clase === 'transito') {
      t.enCamino += n(f.fisico);
      m.enCamino += n(f.fisico);
    }
  }
  return [...modelos.values()]
    .sort((a, b) => b.orden - a.orden)
    .map(({ porTalla, conSitio, ...m }) => ({
      ...m,
      tallas: [...porTalla.values()].sort((a, b) => a.orden.localeCompare(b.orden) || a.talla.localeCompare(b.talla)),
      sitios: SITIOS.filter((s) => conSitio.has(s)),
    }));
}
