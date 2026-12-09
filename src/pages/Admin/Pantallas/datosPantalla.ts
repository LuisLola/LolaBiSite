/*
 * Datos de las pantallas: lo que se consulta (con la sesión del admin) y se
 * incrusta en el HTML. Aquí NO se escribe DAX: se piden los informes
 * `/api/informes/{sgiretail|b2b}/pantalla` (api/informes.py e
 * informes_b2b.py), que devuelven el top N de modelo-color con su ficha y el
 * total de la vista. El armado de parámetros y filas es puro y tiene tests;
 * la red entra por `ConsultasPantalla`.
 */
import type { FilaResultado } from '../../../ReportsPBI/SgiRetail/sgiretailDashboard';
import { numero, texto } from '../../../ReportsPBI/SgiRetail/productosRetail';
import {
  ETIQUETA_CANAL,
  ETIQUETA_CATEGORIA,
  ETIQUETA_MARCA,
  VALORES_CATEGORIA,
  VALORES_MARCA,
  periodoDe,
  type Canal,
  type Diapositiva,
  type Pantalla,
} from './configPantallas';
import { rangoPeriodo, type RangoPeriodo } from './periodosPantalla';

export interface ProductoPantalla {
  /** Modelo-color, «LF2601017.25Z». */
  codigo: string;
  alias: string;
  nombre: string;
  familia: string;
  /** «LOLA», «MAITE». */
  marca: string;
  categoria: string;
  imagen: string;
  importe: number;
  unidades: number;
  puesto: number;
  /** Puesto en el periodo anterior; null = no estaba (nuevo) o no se sabe. */
  anterior: number | null;
}

export interface VistaPantalla {
  id: string;
  canal: Canal;
  medida: Diapositiva['medida'];
  /** «Retail & online», «Lola & Maite», «Prenda». */
  canalTexto: string;
  marcaTexto: string;
  categoriaTexto: string;
  periodo: RangoPeriodo;
  /** Último día con datos del modelo cuando se consultó (AAAA-MM-DD). */
  fechaDatos: string;
  totalImporte: number;
  totalUnidades: number;
  /** Modelo-color con venta en la vista (no solo el top). */
  productosVendidos: number;
  /** false si no se pudo consultar el periodo anterior: sin flechas. */
  conAnterior: boolean;
  productos: ProductoPantalla[];
}

export interface RecursosPantalla {
  /** data: URI de los PNG negros con transparencia (se colorean con mask). */
  leopardo: string;
  logotipo: string;
  /** data: URI de la fuente woff2 (Manrope, OFL). Vacío: fuentes del sistema. */
  fuente: string;
}

export interface DatosPantalla {
  /** Cuándo se generó el fichero (ISO). */
  generado: string;
  /** El último día con datos de todas las vistas (AAAA-MM-DD). */
  fechaDatos: string;
  vistas: Record<string, VistaPantalla>;
  recursos: RecursosPantalla;
}

export interface MetaCanal {
  fechaMaxima: string;
  fechaMinima: string;
  temporadaActual: string;
}

/** La red: metadatos y el informe `pantalla` de cada modelo. */
export interface ConsultasPantalla {
  meta(canal: Canal): Promise<MetaCanal>;
  ranking(canal: Canal, cuerpo: object): Promise<FilaResultado[]>;
}

const PRODUCTOS = 'LOL_PBIMODELITEM';
/** Para saber de dónde viene cada producto basta con los 100 primeros del periodo anterior. */
export const TOP_ANTERIOR = 100;

/** Cuerpo del informe `pantalla` de una diapositiva, del periodo actual o del anterior. */
export function cuerpoRanking(d: Diapositiva, rango: RangoPeriodo, meta: MetaCanal, anterior = false): object {
  const desde = anterior ? rango.anteriorDesde : rango.desde;
  const hasta = anterior ? rango.anteriorHasta : rango.hasta;
  const deTemporada = rango.desde === '';
  const comun = {
    filtros: [
      { campo: { tabla: PRODUCTOS, columna: 'GrupodeArt' }, valores: VALORES_MARCA[d.marca] },
      { campo: { tabla: PRODUCTOS, columna: 'Categoria' }, valores: VALORES_CATEGORIA[d.categoria] },
    ],
    orden: d.medida === 'importe' ? 'ventas' : 'unidades',
    limite: anterior ? TOP_ANTERIOR : d.top,
    ...(deTemporada && meta.temporadaActual ? { temporada: meta.temporadaActual } : {}),
  };
  if (d.canal === 'B2C') {
    // Retail exige «desde»: en temporada, desde el primer día con ventas.
    return { ...comun, desde: desde || meta.fechaMinima, hasta, categoria: 'Todas' };
  }
  // B2B: sin el muestrario (entregas a agentes), como el ranking del portal.
  return { ...comun, hasta, ...(desde ? { desde } : {}), muestrario: 'sin' };
}

/** Filas del informe -> productos ordenados por puesto, con el puesto anterior. */
export function productosDeFilas(filas: FilaResultado[], anteriores: FilaResultado[] | null): ProductoPantalla[] {
  const puestosAnteriores = new Map<string, number>();
  for (const fila of anteriores ?? []) puestosAnteriores.set(texto(fila, 'Modelo-Color'), numero(fila, 'Puesto'));
  return filas
    .map((fila, indice) => {
      const codigo = texto(fila, 'Modelo-Color');
      const nombre = texto(fila, 'Articulo').trim();
      return {
        codigo,
        alias: texto(fila, 'Alias').trim() || nombre.split(/\s+/u).slice(0, 2).join(' ') || codigo,
        nombre,
        familia: texto(fila, 'Familia').trim(),
        marca: texto(fila, 'Marca').trim(),
        categoria: texto(fila, 'Tipo').trim(),
        imagen: texto(fila, 'Imagen').trim(),
        importe: Math.round(numero(fila, 'VentaNeta') * 100) / 100,
        unidades: Math.round(numero(fila, 'Cantidad')),
        puesto: numero(fila, 'Puesto') || indice + 1,
        anterior: puestosAnteriores.get(codigo) ?? null,
      };
    })
    .filter((p) => p.codigo)
    .sort((a, b) => a.puesto - b.puesto || a.codigo.localeCompare(b.codigo))
    // El puesto que se enseña es el de la lista: con empates, 1..N sin huecos.
    .map((p, indice) => ({ ...p, puesto: indice + 1 }));
}

export function vistaDeFilas(
  d: Diapositiva,
  rango: RangoPeriodo,
  filas: FilaResultado[],
  anteriores: FilaResultado[] | null,
  fechaDatos = rango.hasta,
): VistaPantalla {
  const primera = filas[0] ?? {};
  return {
    id: d.id,
    canal: d.canal,
    medida: d.medida,
    canalTexto: ETIQUETA_CANAL[d.canal],
    marcaTexto: ETIQUETA_MARCA[d.marca],
    categoriaTexto: ETIQUETA_CATEGORIA[d.categoria],
    periodo: rango,
    fechaDatos,
    totalImporte: Math.round(numero(primera, 'TotalVentaNeta')),
    totalUnidades: Math.round(numero(primera, 'TotalCantidad')),
    productosVendidos: numero(primera, 'Productos'),
    conAnterior: anteriores !== null,
    productos: productosDeFilas(filas, anteriores),
  };
}

/** Clave de cache de una vista: lo que cambia la consulta, no la presentación. */
export function claveVista(pantalla: Pantalla, d: Diapositiva): string {
  return [d.canal, d.marca, d.categoria, d.medida, periodoDe(pantalla, d), d.top].join('|');
}

/** Consulta una diapositiva: periodo actual y anterior en paralelo. Sin anterior no hay flechas. */
export async function cargarVista(pantalla: Pantalla, d: Diapositiva, red: ConsultasPantalla): Promise<VistaPantalla> {
  const meta = await red.meta(d.canal);
  const rango = rangoPeriodo(periodoDe(pantalla, d), meta.fechaMaxima, meta.temporadaActual);
  const [filas, anteriores] = await Promise.all([
    red.ranking(d.canal, cuerpoRanking(d, rango, meta)),
    red.ranking(d.canal, cuerpoRanking(d, rango, meta, true)).catch(() => null),
  ]);
  return vistaDeFilas(d, rango, filas, anteriores, meta.fechaMaxima);
}

/** La fecha de datos del fichero: la más reciente de las vistas. */
export function fechaDatosDe(vistas: VistaPantalla[]): string {
  return vistas.reduce((maxima, v) => (v.fechaDatos > maxima ? v.fechaDatos : maxima), '');
}
