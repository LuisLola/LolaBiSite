import { describe, expect, it } from 'vitest';
import type { Panel } from '../../domain/types';
import { PAGINAS_RETAIL, panelDeRetail } from './accesoRetail';
import {
  ClienteSgiRetail,
  nivelesB2CIniciales,
  parametrosCatalogo,
  parametrosPanel,
  temporadaAnterior,
  type CampoModelo,
  type MetadatosDesempeno,
} from './sgiretailDashboard';

const canal: CampoModelo = { tabla: 'LOL_PBITIENDAS', columna: 'TipoTienda', etiqueta: 'Canal' };
const tienda: CampoModelo = { tabla: 'LOL_PBITIENDAS', columna: 'NombreTienda', etiqueta: 'Tienda' };
const categoria: CampoModelo = { tabla: 'LOL_PBIMODELITEM', columna: 'Categoria', etiqueta: 'Categoría' };

describe('parámetros que viajan a la API', () => {
  it('no mandan DAX ni etiquetas: solo tabla y columna de cada campo', () => {
    const p = parametrosPanel(
      {
        desde: '2026-01-01',
        hasta: '2026-12-07',
        periodo: 'Año',
        categoria: 'Todas',
        principal: canal,
        secundario: tienda,
        dimensionesFiltradas: [{ campo: canal, valor: 'TIENDA' }, { campo: tienda, valor: [] }],
        dimensionesTexto: [{ campo: tienda, valor: '  Gran Vía ' }, { campo: tienda, valor: '   ' }],
      },
      [canal, tienda, canal, null],
    );
    expect(p.agrupar).toEqual([
      { tabla: 'LOL_PBITIENDAS', columna: 'TipoTienda' },
      { tabla: 'LOL_PBITIENDAS', columna: 'NombreTienda' },
    ]);
    // un valor suelto se manda como lista, y un filtro vacío no se manda
    expect(p.filtros).toEqual([{ campo: { tabla: 'LOL_PBITIENDAS', columna: 'TipoTienda' }, valores: ['TIENDA'] }]);
    expect(p.contiene).toEqual([{ campo: { tabla: 'LOL_PBITIENDAS', columna: 'NombreTienda' }, texto: 'Gran Vía' }]);
    expect(JSON.stringify(p)).not.toMatch(/EVALUATE|etiqueta/u);
  });

  it('el catálogo acota el límite a 1..1500 y el ranking por grupo a 1..100', () => {
    const base = { desde: '2026-12-01', hasta: '2026-12-07', temporada: 'F26', categoria: 'Todas', nivel1: canal, nivel2: null, nivel3: null };
    expect(parametrosCatalogo({ ...base, limite: 9999 }).limite).toBe(1500);
    expect(parametrosCatalogo({ ...base, limite: 0 }).limite).toBe(1);
    expect(parametrosCatalogo(base).limite).toBe(300);
    expect(parametrosCatalogo({ ...base, porGrupo: 500 }).porGrupo).toBe(100);
    expect(parametrosCatalogo(base)).not.toHaveProperty('porGrupo');
  });

  it('el catálogo lleva los mismos filtros que el resto de paneles', () => {
    const base = { desde: '2026-12-01', hasta: '2026-12-07', temporada: '', categoria: 'Todas', nivel1: canal, nivel2: null, nivel3: null };
    const p = parametrosCatalogo({ ...base, dimensionesFiltradas: [{ campo: canal, valor: ['TIENDA', 'CORNER'] }] });
    expect(p.filtros).toEqual([{ campo: { tabla: 'LOL_PBITIENDAS', columna: 'TipoTienda' }, valores: ['TIENDA', 'CORNER'] }]);
    // temporada vacía = todas: no se manda
    expect(p).not.toHaveProperty('temporada');
    expect(parametrosCatalogo({ ...base, temporada: 'F26' }).temporada).toBe('F26');
  });
});

describe('temporadas', () => {
  const temporadas = ['S27', 'F27', 'S26', 'F26', 'S25', 'F25'];
  it('la anterior es la misma estación del año anterior', () => {
    expect(temporadaAnterior(temporadas, 'F26')).toBe('F25');
    expect(temporadaAnterior(temporadas, 'S26')).toBe('S25');
  });
  it('si no existe, cae en otra cualquiera distinta', () => {
    expect(temporadaAnterior(temporadas, 'F25')).toBe('S27');
    expect(temporadaAnterior(['F26'], 'F26')).toBe('F26');
  });
});

describe('niveles iniciales', () => {
  it('prefiere canal, tienda y categoría sin repetir', () => {
    const opciones = [tienda, canal, categoria];
    const md = { dimensionesB2C: [opciones, opciones, opciones] } as unknown as MetadatosDesempeno;
    expect(nivelesB2CIniciales(md).map((c) => c.columna)).toEqual(['TipoTienda', 'NombreTienda', 'Categoria']);
  });
});

describe('acceso a las vistas de Retail', () => {
  const panel = (pageName: string, nombre = 'Cualquiera'): Panel =>
    ({ id: pageName, nombre, pageName, reportId: 'otro-informe', urlPanel: '', departamento: 'X', destacado: false, orden: 0, estado: 'Activo' }) as Panel;

  it('se decide por la página del informe, no por el nombre del panel', () => {
    expect(panelDeRetail([panel('nada', 'LC - Desempeño de ventas')], 'desempeno')).toBeUndefined();
    expect(panelDeRetail([panel(PAGINAS_RETAIL.catalogo, 'Renombrado')], 'catalogo')?.nombre).toBe('Renombrado');
  });
  it('acepta el prefijo ReportSection y mayúsculas', () => {
    expect(panelDeRetail([panel(`ReportSection${PAGINAS_RETAIL.comparacion.toUpperCase()}`)], 'comparacion')).toBeDefined();
  });
  it('la vista móvil la ve quien ve Desempeño, y nadie más', () => {
    expect(panelDeRetail([panel(PAGINAS_RETAIL.desempeno)], 'movil')).toBeDefined();
    expect(panelDeRetail([panel(PAGINAS_RETAIL.catalogo)], 'movil')).toBeUndefined();
  });
});

describe('cliente de la API', () => {
  function respuesta(estado: number, cuerpo: unknown): Response {
    return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });
  }

  it('pide los metadatos una vez y usa la conexión inyectada', async () => {
    const urls: string[] = [];
    const cliente = new ClienteSgiRetail({
      base: 'https://api.ejemplo',
      pedir: async (url) => {
        urls.push(url);
        return respuesta(200, { fechaMaxima: '2026-12-07' });
      },
    });
    const [a, b] = await Promise.all([cliente.metadatos(), cliente.metadatos()]);
    expect(a.fechaMaxima).toBe('2026-12-07');
    expect(b).toBe(a);
    expect(urls).toEqual(['https://api.ejemplo/api/informes/sgiretail/metadatos']);
  });

  it('un fallo de metadatos no se queda en cache', async () => {
    let llamadas = 0;
    const cliente = new ClienteSgiRetail({
      base: '',
      pedir: async () => (++llamadas === 1 ? respuesta(502, { error: 'caído', revisar: ['el permiso'] }) : respuesta(200, {})),
    });
    await expect(cliente.metadatos()).rejects.toThrow('caído · el permiso');
    await expect(cliente.metadatos()).resolves.toBeDefined();
    expect(llamadas).toBe(2);
  });

  it('un 401 se explica como sesión, no como fallo del modelo', async () => {
    const cliente = new ClienteSgiRetail({ base: '', pedir: async () => respuesta(401, { error: 'no autorizado' }) });
    await expect(cliente.kpis({ desde: '2026-01-01', hasta: '2026-01-02', categoria: 'Todas', principal: canal, secundario: null }))
      .rejects.toThrow(/sesión/u);
  });

  it('las imágenes sin códigos no llaman a la API', async () => {
    let llamadas = 0;
    const cliente = new ClienteSgiRetail({ base: '', pedir: async () => { llamadas += 1; return respuesta(200, {}); } });
    expect(await cliente.imagenes(['', ''])).toEqual([]);
    expect(llamadas).toBe(0);
  });
});
