import { describe, expect, it } from 'vitest';
import {
  FILTROS_RETAIL_INICIALES,
  fechaHasta,
  filtrosActivos,
  filtrosModelo,
  nivelesActivos,
  normalizarFiltros,
  rangoFechas,
  type EstadoFiltrosRetail,
} from './filtrosRetail';
import type { CampoModelo, MetadatosDesempeno } from './sgiretailDashboard';

const canal: CampoModelo = { tabla: 'LOL_PBITIENDAS', columna: 'TipoTienda', etiqueta: 'TipoTienda' };
const tienda: CampoModelo = { tabla: 'LOL_PBITIENDAS', columna: 'NombreTienda', etiqueta: 'NombreTienda' };
const categoria: CampoModelo = { tabla: 'LOL_PBIMODELITEM', columna: 'Categoria', etiqueta: 'Categoria' };
const familia: CampoModelo = { tabla: 'LOL_PBIMODELITEM', columna: 'Descripcion_familia_agregada', etiqueta: 'Descripcion_familia_agregada' };
const modelo: CampoModelo = { tabla: 'LOL_PBIMODELITEM', columna: 'ModeloColor', etiqueta: 'ModeloColor' };
const opciones = [canal, tienda, categoria, familia];

const md = {
  fechaMaxima: '2026-12-07',
  fechaMinima: '2023-01-02',
  temporadas: ['F26', 'S26', 'F25'],
  dimensionesB2C: [opciones, opciones, opciones],
  filtrosModelo: { canal, nombreTienda: tienda, grupoArticulo: null, familia, subfamilia: null, modeloColor: modelo },
  opcionesFiltros: { canales: ['CORNER', 'ONLINE', 'OUTLET', 'TIENDA'], gruposArticulo: [], familias: [], subfamilias: [] },
} as unknown as MetadatosDesempeno;

const con = (cambios: Partial<EstadoFiltrosRetail>): EstadoFiltrosRetail => ({ ...FILTROS_RETAIL_INICIALES, ...cambios });

describe('filtros compartidos de Retail', () => {
  it('sin fecha elegida usan el último día con ventas, y nunca salen del rango con datos', () => {
    expect(fechaHasta(con({}), md)).toBe('2026-12-07');
    expect(fechaHasta(con({ hasta: '2030-01-01' }), md)).toBe('2026-12-07');
    expect(fechaHasta(con({ hasta: '2001-01-01' }), md)).toBe('2023-01-02');
    expect(rangoFechas(con({ periodo: 'Mes', hasta: '2026-11-15' }), md)).toEqual({ desde: '2026-11-01', hasta: '2026-11-15' });
  });

  it('todos los canales marcados equivale a no filtrar por canal', () => {
    expect(filtrosModelo(con({ canales: ['CORNER', 'ONLINE', 'OUTLET', 'TIENDA'] }), md).dimensionesFiltradas).toEqual([]);
    expect(filtrosModelo(con({ canales: ['TIENDA', 'INVENTADO'] }), md).dimensionesFiltradas)
      .toEqual([{ campo: canal, valor: ['TIENDA'] }]);
  });

  it('mandan las búsquedas de texto recortadas y olvidan una temporada que ya no existe', () => {
    const f = filtrosModelo(con({ tienda: '  Gran Vía ', modeloColor: '  ', familia: 'Bolsos', temporada: 'X99' }), md);
    expect(f.dimensionesTexto).toEqual([{ campo: tienda, valor: 'Gran Vía' }]);
    expect(f.dimensionesFiltradas).toEqual([{ campo: familia, valor: 'Bolsos' }]);
    expect(f.temporada).toBe('');
  });

  it('cada filtro activo sabe cómo quitarse', () => {
    const activos = filtrosActivos(con({ temporada: 'F26', canales: ['TIENDA'], categoria: 'Prenda' }), md);
    expect(activos.map((a) => [a.etiqueta, a.valor])).toEqual([['Temporada', 'F26'], ['Categoría', 'Prenda'], ['Canal', 'TIENDA']]);
    expect(activos.find((a) => a.id === 'canales')?.quitar).toEqual({ canales: [] });
    expect(filtrosActivos(FILTROS_RETAIL_INICIALES, md)).toEqual([]);
  });

  it('el desglose no repite campo y rellena con los niveles por defecto', () => {
    const [a, b, c] = nivelesActivos(con({ niveles: ['LOL_PBIMODELITEM.Categoria', 'LOL_PBIMODELITEM.Categoria', null] }), md);
    expect([a?.columna, b?.columna, c?.columna]).toEqual(['Categoria', 'NombreTienda', 'TipoTienda']);
    expect(nivelesActivos(FILTROS_RETAIL_INICIALES, md).map((n) => n?.columna)).toEqual(['TipoTienda', 'NombreTienda', 'Categoria']);
  });

  it('un estado guardado con mala forma vuelve a los valores iniciales campo a campo', () => {
    const leido = normalizarFiltros({ periodo: 'Siglo', hasta: 'ayer', canales: ['TIENDA', 3], topN: 7, niveles: ['a', 5], categoria: 'Prenda' });
    expect(leido.periodo).toBe('Año');
    expect(leido.hasta).toBe('');
    expect(leido.canales).toEqual(['TIENDA']);
    expect(leido.topN).toBe(10);
    expect(leido.niveles).toEqual(['a', null, null]);
    expect(leido.categoria).toBe('Prenda');
    expect(normalizarFiltros(null)).toEqual(FILTROS_RETAIL_INICIALES);
  });
});
