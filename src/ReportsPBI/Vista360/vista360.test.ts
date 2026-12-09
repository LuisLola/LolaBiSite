import { describe, expect, it } from 'vitest';
import type { MetadatosStock } from '../Stock/clienteStock';
import {
  agruparSugerencias,
  aplanar,
  codigoColorPlan,
  evolTexto,
  evolucion,
  fechaCorta,
  filtroModeloColor,
  leerSeleccion,
  llegadasTransito,
  lunesDe,
  moverIndice,
  normalizarSugerencias,
  numeroDeTexto,
  partirModeloColor,
  primeros,
  resumirStockModelo,
  ruta360,
  semanasContraAnterior,
  sumarDias,
  textoBuscable,
  tramosPendiente,
} from './vista360';

describe('buscador 360', () => {
  const filas = [
    { tipo: 'tienda', id: 'Lola - Diagonal', codigo: '4-T028L', nombre: 'Lola - Diagonal', detalle: 'TIENDA · CATALUÑA', imagen: null, ventas: 500 },
    { tipo: 'modelo', id: 'LS1', codigo: 'LS1', nombre: 'Vestido', detalle: 'S26 · ', imagen: 'x.jpg', ventas: 10 },
    { tipo: 'modelo', id: 'LS2', codigo: 'LS2', nombre: 'Blusa', detalle: ' · ', imagen: null, ventas: 90 },
    { tipo: 'modelo', id: 'LS2', nombre: 'repetido', ventas: 1 },
    { tipo: 'cliente', id: 'ACME', nombre: 'ACME', ventas: 1 },
    { tipo: 'modelo', id: '', nombre: 'sin id' },
    null,
    'basura',
  ];

  it('solo deja los tipos del ámbito, sin repetidos ni filas rotas', () => {
    const retail = normalizarSugerencias(filas, 'retail');
    expect(retail.map((s) => `${s.tipo}:${s.id}`)).toEqual(['tienda:Lola - Diagonal', 'modelo:LS1', 'modelo:LS2']);
    expect(retail[1]!.detalle).toBe('S26');
    expect(retail[2]!.detalle).toBeNull();
    expect(normalizarSugerencias(filas, 'b2b').map((s) => s.tipo)).toEqual(['modelo', 'modelo', 'cliente']);
  });

  it('agrupa en el orden del ámbito y ordena por venta', () => {
    const grupos = agruparSugerencias(normalizarSugerencias(filas, 'retail'), 'retail');
    expect(grupos.map((g) => g.etiqueta)).toEqual(['Productos', 'Tiendas']);
    expect(grupos[0]!.items.map((s) => s.id)).toEqual(['LS2', 'LS1']);
    expect(aplanar(grupos).map((s) => s.id)).toEqual(['LS2', 'LS1', 'Lola - Diagonal']);
  });

  it('mueve la selección con las flechas dando la vuelta', () => {
    expect(moverIndice(-1, 3, 1)).toBe(0);
    expect(moverIndice(-1, 3, -1)).toBe(2);
    expect(moverIndice(2, 3, 1)).toBe(0);
    expect(moverIndice(0, 3, -1)).toBe(2);
    expect(moverIndice(0, 0, 1)).toBe(-1);
  });

  it('no busca textos cortos y limpia espacios', () => {
    expect(textoBuscable(' a ')).toBeNull();
    expect(textoBuscable('  vestido   midi ')).toBe('vestido midi');
    expect(textoBuscable('x'.repeat(300))).toHaveLength(120);
  });
});

describe('rutas 360', () => {
  it('ida y vuelta por la URL', () => {
    const ruta = ruta360('b2b', { tipo: 'cliente', id: 'EL CORTE INGLES (0000)', nombre: 'EL CORTE INGLES (0000)', codigo: 'M00002103', detalle: 'ES · B2B' });
    expect(ruta.startsWith('/b2b/360?tipo=cliente&id=EL+CORTE+INGLES')).toBe(true);
    expect(ruta).not.toContain('nombre=');
    const sel = leerSeleccion(new URLSearchParams(ruta.split('?')[1]), 'b2b');
    expect(sel).toMatchObject({ tipo: 'cliente', id: 'EL CORTE INGLES (0000)', codigo: 'M00002103', detalle: 'ES · B2B' });
  });

  it('rechaza tipos de otro ámbito o sin id', () => {
    expect(leerSeleccion(new URLSearchParams('tipo=tienda&id=X'), 'b2b')).toBeNull();
    expect(leerSeleccion(new URLSearchParams('tipo=agente&id=X'), 'retail')).toBeNull();
    expect(leerSeleccion(new URLSearchParams('tipo=modelo&id=%20'), 'retail')).toBeNull();
    expect(leerSeleccion(new URLSearchParams('tipo=modelo&id=LS1'), 'retail')).toMatchObject({ tipo: 'modelo', id: 'LS1' });
  });
});

describe('modelo', () => {
  it('parte y filtra modelo-color', () => {
    expect(filtroModeloColor(' LS2616135 ')).toBe('LS2616135.');
    expect(partirModeloColor('LS2616135.270')).toEqual({ referencia: 'LS2616135', color: '270' });
    expect(partirModeloColor('SINCOLOR')).toEqual({ referencia: 'SINCOLOR', color: '' });
    expect(codigoColorPlan('049 - BERENJENA')).toBe('049');
    expect(codigoColorPlan(null)).toBe('');
  });

  it('lee precios en texto con punto decimal', () => {
    expect(numeroDeTexto('129.000000')).toBe(129);
    expect(numeroDeTexto('49,95')).toBe(49.95);
    expect(numeroDeTexto(12)).toBe(12);
    expect(numeroDeTexto('')).toBeNull();
    expect(numeroDeTexto('n/d')).toBeNull();
  });

  it('evolución y primeros', () => {
    expect(evolucion(110, 100)).toBeCloseTo(0.1);
    expect(evolucion(50, -100)).toBeCloseTo(1.5);
    expect(evolucion(10, 0)).toBeNull();
    expect(evolucion(null, 10)).toBeNull();
    expect(primeros([{ v: 1 }, { v: null }, { v: 5 }], (f) => f.v, 2)).toEqual([{ v: 5 }, { v: 1 }]);
  });
});

describe('fechas y semanas', () => {
  it('suma días y busca el lunes', () => {
    expect(sumarDias('2026-12-30', 3)).toBe('2027-01-02');
    expect(lunesDe('2026-12-08')).toBe('2026-12-07');
    expect(lunesDe('2026-12-13T00:00:00')).toBe('2026-12-07');
  });

  it('cuadra cada semana con la del año anterior a 364 días', () => {
    const puntos = semanasContraAnterior(
      [{ Date: '2026-12-01T00:00:00', VentaNeta: 10 }, { Date: '2026-12-08', VentaNeta: 5 }, { Date: '2026-12-09', VentaNeta: null }],
      [{ Date: '2025-12-02', VentaNeta: 7 }, { Date: '2020-01-01', VentaNeta: 99 }],
      '2026-11-30',
      '2026-12-08',
    );
    expect(puntos).toEqual([
      { semana: '2026-11-30', actual: 10, anterior: 7 },
      { semana: '2026-12-07', actual: 5, anterior: 0 },
    ]);
  });

  it('formatea fechas y evoluciones', () => {
    expect(fechaCorta('2026-12-15T00:00:00')).toBe('15 dic 2026');
    expect(fechaCorta(null)).toBe('—');
    expect(evolTexto(0.123)).toBe('+12,3 %');
    expect(evolTexto(-0.04)).toBe('−4,0 %');
    expect(evolTexto(null)).toBe('—');
  });
});

describe('stock de un modelo', () => {
  const md = {
    grupos: [
      { clave: 'tiendas', nombre: 'Tiendas', venta: true },
      { clave: 'rmt', nombre: 'Almacén RMT', venta: false },
      { clave: 'transito', nombre: 'Tránsito entrante', venta: false },
      { clave: 'otros', nombre: 'Otros', venta: false },
    ],
    almacenes: [
      { codigo: '4-T034L', nombre: 'Serrano', grupo: 'tiendas', central: null },
      { codigo: '4-C003L', nombre: 'B2C RMT', grupo: 'rmt', central: { sitio: 'RMT', canal: 3, nombreCanal: 'B2C', clase: 'fisico' } },
      { codigo: '4-C401T', nombre: 'B2B tránsito', grupo: 'transito', central: { sitio: 'DC', canal: 1, nombreCanal: 'B2B', clase: 'transito' } },
    ],
  } as unknown as MetadatosStock;

  it('suma por grupo, libre almacén a almacén y por color', () => {
    const r = resumirStockModelo([
      { WhsCode: '4-T034L', Codigo_de_color: '001', Descripcion_color: 'BLANCO', fisico: 4, comprometido: 0 },
      { WhsCode: '4-C003L', Codigo_de_color: '001', Descripcion_color: 'BLANCO', fisico: 10, comprometido: 12 },
      { WhsCode: '4-C003L', Codigo_de_color: '002', Descripcion_color: 'NEGRO', fisico: 6, comprometido: 1 },
      { WhsCode: '4-C401T', Codigo_de_color: '002', Descripcion_color: 'NEGRO', fisico: 30, comprometido: 30 },
      { WhsCode: '9-X', Codigo_de_color: '002', Descripcion_color: 'NEGRO', fisico: 1, comprometido: 0 },
    ], md);
    expect(r.enTiendas).toBe(4);
    expect(r.centralFisico).toBe(16);
    // 10 − 12 no resta: el libre se cuenta almacén a almacén y color a color.
    expect(r.centralLibre).toBe(5);
    expect(r.enCamino).toBe(30);
    expect(r.total).toBe(51);
    expect(r.grupos.map((g) => g.grupo)).toEqual(['tiendas', 'rmt', 'transito', 'otros']);
    expect(r.porColor).toEqual([
      { color: '002', nombre: 'NEGRO', fisico: 37, libreCentral: 5 },
      { color: '001', nombre: 'BLANCO', fisico: 14, libreCentral: 0 },
    ]);
  });
});

describe('servicio B2B', () => {
  it('reparte el pendiente sin negativos ni restos de coma flotante', () => {
    expect(tramosPendiente({ picking: 10, asignado: null, transito: 5.004, faltas: -1e-10 }).map((t) => t.valor)).toEqual([10, 0, 5, 0]);
  });

  it('ordena las llegadas del tránsito y quita las vacías', () => {
    const filas = [
      { fecha: '2027-01-10T00:00:00', transito: 3, pendiente: 4 },
      { fecha: null, transito: 2, pendiente: 2 },
      { fecha: '2026-12-20T00:00:00', transito: 1, pendiente: 1 },
      { fecha: '2026-12-01T00:00:00', transito: 0, pendiente: 9 },
    ];
    expect(llegadasTransito(filas, 'fecha').map((f) => f.fecha)).toEqual(['2026-12-20', '2027-01-10', null]);
  });
});
