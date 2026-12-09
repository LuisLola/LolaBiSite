/*
 * Productos del ranking (paneles con fotos): de fila del modelo a producto, y
 * el árbol por los niveles del desglose.
 */
import { claveDimension, type CampoModelo, type FilaResultado } from './sgiretailDashboard';

export type Producto = {
  codigo: string;
  nombre: string;
  familia: string;
  categoria: string;
  temporada: string;
  precioLista: number | null;
  ventas: number;
  unidades: number;
  puesto: number;
  imagen: string;
  valoresNivel: string[];
};

export type GrupoProductos<P extends Producto = Producto> = {
  nombre: string;
  clave: string;
  nivel: CampoModelo;
  profundidad: number;
  productos: P[];
  hijos: GrupoProductos<P>[];
};

export function texto(fila: FilaResultado, campo: string): string {
  const valor = fila[campo];
  return typeof valor === 'string' ? valor : typeof valor === 'number' ? String(valor) : '';
}

export function numero(fila: FilaResultado, campo: string): number {
  const valor = fila[campo];
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (typeof valor === 'string') return Number.parseFloat(valor) || 0;
  return 0;
}

/** Fila del modelo → producto del ranking. Compartido con la comparación de temporadas. */
export function aProducto(fila: FilaResultado, dimensiones: CampoModelo[], imagenes: Map<string, string>, indice: number): Producto {
  const codigo = texto(fila, 'ItemCode');
  return {
    codigo,
    nombre: texto(fila, 'Descripcion_modelo') || codigo,
    familia: texto(fila, 'Nombre_familia'),
    categoria: texto(fila, 'Categoria'),
    temporada: texto(fila, 'Temporada'),
    precioLista: numero(fila, 'PVP_ESPANA_Y_PORTUGAL') || null,
    ventas: numero(fila, 'VentaNeta'),
    unidades: numero(fila, 'Cantidad'),
    puesto: numero(fila, 'Puesto') || indice + 1,
    imagen: imagenes.get(codigo) ?? '',
    valoresNivel: dimensiones.map((dimension) => texto(fila, dimension.columna).trim() || 'Sin valor'),
  };
}

/** Árbol por los niveles del desglose; dentro de cada grupo, por venta. */
export function agruparProductos<P extends Producto>(productos: P[], dimensiones: CampoModelo[]): GrupoProductos<P>[] {
  type Nodo = Omit<GrupoProductos<P>, 'hijos'> & { hijos: Map<string, Nodo> };
  const raices = new Map<string, Nodo>();
  for (const producto of productos) {
    let nivel = raices;
    let ruta = '';
    dimensiones.forEach((dimension, indice) => {
      const nombre = producto.valoresNivel[indice] ?? 'Sin valor';
      ruta += `/${claveDimension(dimension)}=${nombre}`;
      let nodo = nivel.get(nombre);
      if (!nodo) {
        nodo = { nombre, clave: ruta, nivel: dimension, profundidad: indice, productos: [], hijos: new Map() };
        nivel.set(nombre, nodo);
      }
      nodo.productos.push(producto);
      nivel = nodo.hijos;
    });
  }
  const suma = (grupo: { productos: Producto[] }) => grupo.productos.reduce((total, p) => total + p.ventas, 0);
  const materializar = (nodos: Map<string, Nodo>): GrupoProductos<P>[] => [...nodos.values()]
    .map((nodo) => ({ ...nodo, productos: [...nodo.productos].sort((a, b) => a.puesto - b.puesto || b.ventas - a.ventas), hijos: materializar(nodo.hijos) }))
    .sort((a, b) => suma(b) - suma(a));
  return materializar(raices);
}

export function clavesGrupos<P extends Producto>(grupos: GrupoProductos<P>[]): string[] {
  return grupos.flatMap((grupo) => [grupo.clave, ...clavesGrupos(grupo.hijos)]);
}

