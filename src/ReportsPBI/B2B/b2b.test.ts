import { describe, expect, it } from 'vitest';
import type { Panel } from '../../domain/types';
import { PAGINAS_B2B, panelDeB2B } from './accesoB2B';
import { nombreDeValor } from './Analisis/AnalisisB2BPage';
import { formatear } from './Analisis/formatoB2B';
import { parametrosRanking, parametrosVista, type MetadatosB2B, type VistaB2B } from './clienteB2B';
import {
  FILTROS_B2B_INICIALES,
  fechaCorte,
  filtrosActivosB2B,
  filtrosModeloB2B,
  nivelesB2B,
  finDeMes,
  nivelesDeVista,
  normalizarFiltrosB2B,
  servicioHastaEfectivo,
  temporadaEfectiva,
  temporadaVista,
} from './filtrosB2B';
import { aProductoB2B } from './RankingProductos/RankingProductosB2BPage';

const categoria = { tabla: 'LOL_PBIMODELITEM', columna: 'Categoria', etiqueta: 'Categoría' };
const familia = { tabla: 'LOL_PBIMODELITEM', columna: 'Descripcion_familia_agregada', etiqueta: 'Familia agregada' };
const marca = { tabla: 'LOL_PBIMODELITEM', columna: 'GrupodeArt', etiqueta: 'Marca' };
const cliente = { tabla: 'LOL_PBICLIENTES', columna: 'RazonSocial', etiqueta: 'Cliente' };
const fechaFin = { tabla: 'LOL_PLANMATERIAL', columna: 'Fecha Fin pedido venta', etiqueta: 'Fecha fin servicio', fecha: true };

const ano = { tabla: 'Calendario', columna: 'Año', etiqueta: 'Año' };

function vistaDePrueba(niveles: Array<string | null>, temporadaObligatoria: boolean, conFecha = true): VistaB2B {
  return {
    titulo: 'Vista', temporadaObligatoria, conFecha, niveles,
    columnas: [{ alias: 'ventas', etiqueta: 'Ventas', formato: 'euros', disponible: true }],
    tarjetas: [],
  };
}

const md: MetadatosB2B = {
  salud: { ok: true, origen: 'modelo semantico', dataset: 'x' },
  modelo: 'B2BSalesOrder',
  fechaMaxima: '2026-12-07',
  fechaMinima: '2023-06-15',
  temporadas: [
    { codigo: 'S27', nombre: 'Spring Summer 2027', comparar: 'S26', anterior: 'F26', inicioB2B: null, presupuesto: null },
    { codigo: 'F26', nombre: 'Fall Winter 2026', comparar: 'F25', anterior: 'S26', inicioB2B: null, presupuesto: 16229224 },
  ],
  temporadaActual: 'F26',
  dimensionesB2B: [[familia, categoria, marca], [familia, categoria, marca], [categoria]],
  filtrosModelo: {
    agente: null, cliente, grupoCliente: null, pais: null, categoria, marca,
    familiaAgregada: familia, familia: null, subfamilia: null, totalLook: null, modeloColor: null,
  },
  opcionesFiltros: { marca: ['LOLA', 'MAITE'] },
  ordenes: ['ventas', 'unidades', 'pvp'],
  vistas: {
    temporada: vistaDePrueba(['Marca', 'Categoría', 'Marca'], true),
    servicio: vistaDePrueba(['Familia agregada', 'Categoría', null], false),
    prevision: { ...vistaDePrueba(['Nada', null, null], false, false), dimensiones: [fechaFin], opciones: ['servicioHasta', 'totalLook'] },
    incidencias: vistaDePrueba(['Categoría', 'Marca', 'Categoría'], true),
  },
  avisos: [],
};

describe('filtros B2B', () => {
  it('usa la temporada actual hasta que se elige otra, y "" es todas', () => {
    expect(temporadaEfectiva(FILTROS_B2B_INICIALES, md)).toBe('F26');
    expect(temporadaEfectiva({ ...FILTROS_B2B_INICIALES, temporada: 'S27' }, md)).toBe('S27');
    expect(temporadaEfectiva({ ...FILTROS_B2B_INICIALES, temporada: '' }, md)).toBe('');
    expect(temporadaEfectiva({ ...FILTROS_B2B_INICIALES, temporada: 'X01' }, md)).toBe('F26');
  });

  it('acota la fecha de corte al rango con pedidos', () => {
    expect(fechaCorte(FILTROS_B2B_INICIALES, md)).toBe('2026-12-07');
    expect(fechaCorte({ ...FILTROS_B2B_INICIALES, hasta: '2030-01-01' }, md)).toBe('2026-12-07');
    expect(fechaCorte({ ...FILTROS_B2B_INICIALES, hasta: '2020-01-01' }, md)).toBe('2023-06-15');
  });

  it('agrupa por Categoría por defecto y no repite el nivel', () => {
    expect(nivelesB2B(FILTROS_B2B_INICIALES, md)).toEqual([categoria, null]);
    const repetido = { ...FILTROS_B2B_INICIALES, niveles: ['LOL_PBIMODELITEM.GrupodeArt', 'LOL_PBIMODELITEM.GrupodeArt'] as [string, string] };
    expect(nivelesB2B(repetido, md)).toEqual([marca, null]);
  });

  it('convierte el estado en filtros del modelo y etiquetas', () => {
    const estado = { ...FILTROS_B2B_INICIALES, valores: { marca: ['MAITE'], pais: ['ES'] }, cliente: ' moda ' };
    const { valores, textos } = filtrosModeloB2B(estado, md);
    // país no está en este modelo: no se manda
    expect(valores).toEqual([{ campo: marca, valores: ['MAITE'] }]);
    expect(textos).toEqual([{ campo: cliente, texto: 'moda' }]);
    const activos = filtrosActivosB2B(estado, md);
    expect(activos.map((a) => a.valor)).toEqual(['MAITE', 'moda']);
    expect(activos[0]!.quitar).toEqual({ valores: { pais: ['ES'] } });
  });

  it('deja fuera el muestrario por defecto y migra el antiguo EsMuestra', () => {
    expect(FILTROS_B2B_INICIALES.muestrario).toBe('sin');
    expect(normalizarFiltrosB2B({ valores: { muestra: ['Y'] } }).muestrario).toBe('solo');
    expect(normalizarFiltrosB2B({ valores: { muestra: ['N'] } }).muestrario).toBe('sin');
    expect(normalizarFiltrosB2B({ muestrario: '' }).muestrario).toBe('');
    expect(normalizarFiltrosB2B({ muestrario: 'todo' }).muestrario).toBe('sin');
  });

  it('corta el servicio a fin de mes salvo que se elija otro día', () => {
    expect(finDeMes(new Date(2026, 1, 10))).toBe('2026-02-28');
    expect(servicioHastaEfectivo(FILTROS_B2B_INICIALES, new Date(2026, 11, 8))).toBe('2026-12-31');
    expect(servicioHastaEfectivo({ ...FILTROS_B2B_INICIALES, servicioHasta: '2027-01-15' })).toBe('2027-01-15');
    expect(normalizarFiltrosB2B({ servicioHasta: 'mañana', totalLook: 'raro' })).toEqual(FILTROS_B2B_INICIALES);
  });

  it('normaliza un estado guardado corrupto', () => {
    expect(normalizarFiltrosB2B('basura')).toEqual(FILTROS_B2B_INICIALES);
    const raro = normalizarFiltrosB2B({ temporada: 3, orden: 'margen', topN: 7, valores: { marca: ['LOLA', 1], otro: ['x'] }, hasta: 'ayer' });
    expect(raro).toEqual({ ...FILTROS_B2B_INICIALES, valores: { marca: ['LOLA'] } });
  });
});

describe('cliente B2B', () => {
  it('manda parámetros, nunca DAX, y acota top y límite', () => {
    const p = parametrosRanking({
      hasta: '2026-12-07', temporada: ' ', niveles: [categoria, categoria, marca], orden: 'pvp', porGrupo: 500, limite: 99999,
      valores: [{ campo: marca, valores: [] }], textos: [{ campo: cliente, texto: '  ' }],
    });
    expect(p).toEqual({
      hasta: '2026-12-07',
      agrupar: [{ tabla: categoria.tabla, columna: categoria.columna }, { tabla: marca.tabla, columna: marca.columna }],
      orden: 'pvp', porGrupo: 100, limite: 1500, filtros: [], contiene: [],
    });
    expect(JSON.stringify(p)).not.toMatch(/EVALUATE|CALCULATE/u);
  });

  it('lee la fila del ranking', () => {
    const fila = {
      Categoria: 'Prenda', 'Modelo-Color': 'LS2702003.049', VentaNeta: 131015, Cantidad: 1639, PVP: 199, Puesto: 1,
      Articulo: 'Americana posicionada', Imagen: 'https://x/LS2702003_049.jpg', Tipo: 'Prenda', Marca: 'LOLA',
    };
    expect(aProductoB2B(fila, [categoria], 0)).toMatchObject({
      codigo: 'LS2702003.049', nombre: 'Americana posicionada', marca: 'LOLA', precioLista: 199, ventas: 131015,
      unidades: 1639, puesto: 1, imagen: 'https://x/LS2702003_049.jpg', valoresNivel: ['Prenda'],
    });
  });
});

describe('acceso B2B', () => {
  const panel = (pageName: string): Panel => ({ nombre: 'LC - Rankings Producto', pageName } as Panel);
  it('se abre por pageName de la página del informe', () => {
    expect(panelDeB2B([panel(PAGINAS_B2B.ranking)], 'ranking')).toBeDefined();
    expect(panelDeB2B([panel(`ReportSection${PAGINAS_B2B.ranking}`)], 'ranking')).toBeDefined();
    expect(panelDeB2B([panel(PAGINAS_B2B.analisis)], 'ranking')).toBeUndefined();
  });
});

describe('vistas de medidas B2B', () => {
  it('toma los niveles del informe, sin repetir ni huecos, y los elegidos si los hay', () => {
    expect(nivelesDeVista(FILTROS_B2B_INICIALES, md, 'temporada')).toEqual([marca, categoria]);
    expect(nivelesDeVista(FILTROS_B2B_INICIALES, md, 'servicio')).toEqual([familia, categoria]);
    // ninguna etiqueta casa: al menos el primer campo
    expect(nivelesDeVista(FILTROS_B2B_INICIALES, md, 'prevision')).toEqual([familia]);
    const elegidos = { ...FILTROS_B2B_INICIALES, nivelesVista: { servicio: ['LOL_PBIMODELITEM.GrupodeArt', null, 'LOL_PBIMODELITEM.Categoria'] as [string, null, string] } };
    expect(nivelesDeVista(elegidos, md, 'servicio')).toEqual([marca, categoria]);
    expect(nivelesDeVista(elegidos, md, 'temporada')).toEqual([marca, categoria]);
    // los niveles propios de la previsión (la fecha fin de servicio) se pueden elegir
    const porFecha = { ...FILTROS_B2B_INICIALES, nivelesVista: { prevision: ['LOL_PLANMATERIAL.Fecha Fin pedido venta', null, null] as [string, null, null] } };
    expect(nivelesDeVista(porFecha, md, 'prevision')).toEqual([fechaFin]);
    expect(nivelesDeVista(porFecha, md, 'servicio')).toEqual([familia, categoria]);
  });

  it('pinta las fechas de los niveles como dd/mm/aaaa', () => {
    expect(nombreDeValor('2026-12-15T00:00:00')).toBe('15/12/2026');
    expect(nombreDeValor('2026-12-15')).toBe('15/12/2026');
    expect(nombreDeValor('MODA SL')).toBe('MODA SL');
    expect(nombreDeValor(2025)).toBe('2025');
  });

  it('una vista que exige temporada no admite «Todas»', () => {
    const todas = { ...FILTROS_B2B_INICIALES, temporada: '' };
    expect(temporadaVista(todas, md, 'temporada')).toBe('F26');
    expect(temporadaVista(todas, md, 'servicio')).toBe('');
    expect(temporadaVista({ ...FILTROS_B2B_INICIALES, temporada: 'S27' }, md, 'incidencias')).toBe('S27');
  });

  it('guarda los niveles por vista y descarta lo que no entiende', () => {
    const estado = normalizarFiltrosB2B({ nivelesVista: { temporada: ['a', 2, null], otra: ['x'], servicio: 'no' } });
    expect(estado.nivelesVista).toEqual({ temporada: ['a', null, null] });
  });

  it('manda el nivel pedido y los padres desplegados como filtros (los números como números)', () => {
    const p = parametrosVista({
      vista: 'servicio', hasta: '2026-12-07', temporada: ' ', agrupar: marca,
      padres: [{ campo: ano, valor: 2025 }, { campo: cliente, valor: 'MODA SL' }],
      valores: [{ campo: categoria, valores: ['Bolsos'] }, { campo: familia, valores: [] }],
      textos: [{ campo: cliente, texto: '  ' }],
    });
    expect(p).toEqual({
      vista: 'servicio', hasta: '2026-12-07',
      agrupar: [{ tabla: 'LOL_PBIMODELITEM', columna: 'GrupodeArt' }],
      limite: 1500,
      filtros: [
        { campo: { tabla: 'LOL_PBIMODELITEM', columna: 'Categoria' }, valores: ['Bolsos'] },
        { campo: { tabla: 'Calendario', columna: 'Año' }, valores: [2025] },
        { campo: { tabla: 'LOL_PBICLIENTES', columna: 'RazonSocial' }, valores: ['MODA SL'] },
      ],
      contiene: [],
    });
    const prevision = parametrosVista({
      vista: 'prevision', hasta: '2026-12-07', temporada: 'F26', agrupar: null, padres: [], valores: [], textos: [],
      muestrario: 'sin', servicioHasta: '2026-12-31', totalLook: 'solo',
    });
    expect(prevision.agrupar).toEqual([]);
    expect(prevision).toMatchObject({ muestrario: 'sin', servicioHasta: '2026-12-31', totalLook: 'solo' });
    const conTodo = parametrosVista({ vista: 'servicio', hasta: '2026-12-07', temporada: '', agrupar: null, padres: [], valores: [], textos: [], muestrario: '', totalLook: '' });
    expect(conTodo).not.toHaveProperty('muestrario');
    expect(conTodo).not.toHaveProperty('totalLook');
  });

  it('formatea importes, porcentajes y evoluciones sin ruido de coma flotante', () => {
    expect(formatear(1234567.4, 'euros').texto).toBe('1.234.567 €');
    expect(formatear(-5e-9, 'euros').texto).toBe('0 €');
    expect(formatear(null, 'euros')).toEqual({ texto: '—', tono: 'neutro' });
    expect(formatear(-1500, 'evolEuros')).toEqual({ texto: '−1.500 €', tono: 'negativo' });
    expect(formatear(0.1234, 'evolPorcentaje')).toEqual({ texto: '+12,3 %', tono: 'positivo' });
    expect(formatear(0.1234, 'evolPorcentajeInverso').tono).toBe('negativo');
    expect(formatear(0.0002, 'evolPorcentaje')).toEqual({ texto: '0,0 %', tono: 'neutro' });
    expect(formatear(-0.0344, 'porcentaje').texto).toBe('−3,4 %');
    expect(formatear(12, 'entero').texto).toBe('12');
    expect(formatear('2026-12', 'texto')).toEqual({ texto: '2026-12', tono: null });
  });
});
