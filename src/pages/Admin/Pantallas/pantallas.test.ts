import { describe, expect, it } from 'vitest';
import {
  CLAVE_ALMACEN,
  ErrorConfig,
  PRESETS,
  SEGUNDOS_POR_DEFECTO,
  VERSION_ESQUEMA,
  configInicial,
  diapositivasVisibles,
  diasAvisoDe,
  duplicarPantalla,
  duracionCiclo,
  duracionDiapositiva,
  etiquetaCorta,
  exportarConfig,
  fasesVisibles,
  formatoDuracion,
  leerConfig,
  mover,
  nuevaDiapositiva,
  nuevaPantalla,
  validarConfig,
  type Pantalla,
} from './configPantallas';
import { cuerpoRanking, fechaDatosDe, productosDeFilas, vistaDeFilas, type DatosPantalla } from './datosPantalla';
import { cargaPantalla, dataUriSegura, htmlPantalla, jsonEnScript, nombreFichero, pasosPantalla } from './htmlPantalla';
import { rangoPeriodo, semanaISO, textoRango } from './periodosPantalla';
import { JS_PANTALLA } from './runtimePantalla';

function pantallaDe(...diapositivas: ReturnType<typeof nuevaDiapositiva>[]): Pantalla {
  return { ...nuevaPantalla('Cocina', diapositivas) };
}

describe('configuración de pantallas', () => {
  it('la duración de una diapositiva suma sus fases visibles, con los segundos de la pantalla o los propios', () => {
    const d = nuevaDiapositiva({ segundos: { podio: 30 } });
    const p = pantallaDe(d);
    const { portada, cuenta, rejilla } = SEGUNDOS_POR_DEFECTO;
    expect(duracionDiapositiva(p, d)).toBe(portada + cuenta + 30 + rejilla);
    const sinCuenta = { ...d, fases: { ...d.fases, cuenta: false } };
    expect(duracionDiapositiva(p, sinCuenta)).toBe(portada + 30 + rejilla);
  });

  it('las desactivadas y las que no tienen fases no cuentan en el ciclo', () => {
    const a = nuevaDiapositiva();
    const b = nuevaDiapositiva({ activa: false });
    const c = nuevaDiapositiva({ fases: { portada: false, cuenta: false, podio: false, rejilla: false } });
    const p = pantallaDe(a, b, c);
    expect(diapositivasVisibles(p).map((d) => d.id)).toEqual([a.id]);
    expect(duracionCiclo(p)).toBe(duracionDiapositiva(p, a));
  });

  it('sin 4º puesto no hay cuenta atrás, y con uno solo no hay rejilla', () => {
    const d = nuevaDiapositiva();
    expect(fasesVisibles(d, 3)).toEqual(['portada', 'podio', 'rejilla']);
    expect(fasesVisibles(d, 1)).toEqual(['portada', 'podio']);
  });

  it('mover reordena y no toca nada fuera de rango', () => {
    expect(mover(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(mover(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
    const lista = ['a', 'b'];
    expect(mover(lista, 0, 5)).toBe(lista);
  });

  it('formatoDuracion', () => {
    expect(formatoDuracion(45)).toBe('45 s');
    expect(formatoDuracion(212)).toBe('3 min 32 s');
  });

  it('los presets reproducen las pestañas de BI2GO', () => {
    expect(PRESETS.map((p) => p.etiqueta)).toContain('B2B | A | L | €');
    for (const p of PRESETS) expect(etiquetaCorta(p.valores)).toBe(p.etiqueta);
  });

  it('el aviso de datos antiguos depende del periodo más largo', () => {
    const p = pantallaDe(nuevaDiapositiva());
    expect(diasAvisoDe(p)).toBe(8);
    expect(diasAvisoDe({ ...p, periodo: 'ultimoMes' })).toBe(35);
    expect(diasAvisoDe({ ...p, diasAviso: 3 })).toBe(3);
  });

  it('duplicar da ids nuevos y un nombre que no choca', () => {
    const p = pantallaDe(nuevaDiapositiva());
    const copia = duplicarPantalla(p, ['Cocina', 'Cocina (copia)']);
    expect(copia.nombre).toBe('Cocina (copia 2)');
    expect(copia.id).not.toBe(p.id);
    expect(copia.diapositivas[0]!.id).not.toBe(p.diapositivas[0]!.id);
    expect(copia.diapositivas[0]!.canal).toBe(p.diapositivas[0]!.canal);
  });

  it('exportar e importar es ida y vuelta', () => {
    const config = configInicial();
    config.pantallas.push(nuevaPantalla('Recepción'));
    const vuelta = validarConfig(JSON.parse(exportarConfig(config)));
    expect(vuelta).toEqual(config);
  });

  it('importar rechaza lo que no es una configuración, o es de una versión más nueva', () => {
    expect(() => validarConfig([])).toThrow(ErrorConfig);
    expect(() => validarConfig({ pantallas: [] })).toThrow(/version/u);
    expect(() => validarConfig({ version: VERSION_ESQUEMA + 1, pantallas: [{}] })).toThrow(/más nueva/u);
    expect(() => validarConfig({ version: 1, pantallas: [] })).toThrow(/al menos una/u);
    expect(() =>
      validarConfig({ version: 1, pantallas: [{ diapositivas: [{ canal: 'B2X' }] }] }),
    ).toThrow(/pantallas\[0\]\.diapositivas\[0\]\.canal/u);
    expect(() => validarConfig({ version: 1, pantallas: [{ segundos: { portada: 'mucho' } }] })).toThrow(/número/u);
  });

  it('importar completa lo que falta, recorta lo que se pasa y repara ids repetidos', () => {
    const c = validarConfig({
      version: 1,
      pantallas: [
        { id: 'x', nombre: '  ', diapositivas: [{ id: 'a', top: 99, segundos: { portada: 1 } }, { id: 'a' }] },
        { id: 'x', nombre: 'Recepción' },
      ],
    });
    const [p1, p2] = c.pantallas;
    expect(p1!.nombre).toBe('Pantalla');
    expect(p1!.segundos).toEqual(SEGUNDOS_POR_DEFECTO);
    expect(p1!.diapositivas[0]).toMatchObject({ top: 20, segundos: { portada: 3 }, activa: true, periodo: '' });
    expect(p1!.diapositivas[1]!.id).not.toBe('a');
    expect(p2!.id).not.toBe('x');
  });

  it('leerConfig vuelve a la inicial si el almacén está vacío o roto', () => {
    expect(leerConfig(undefined).pantallas).toHaveLength(1);
    expect(leerConfig({ getItem: () => '{roto' }).pantallas[0]!.nombre).toBe('Cocina');
    const guardada = configInicial();
    guardada.pantallas[0]!.nombre = 'Recepción';
    expect(leerConfig({ getItem: (k) => (k === CLAVE_ALMACEN ? JSON.stringify(guardada) : null) }).pantallas[0]!.nombre).toBe('Recepción');
  });
});

describe('periodos', () => {
  it('semana ISO', () => {
    expect(semanaISO('2026-12-07')).toBe(50);
    expect(semanaISO('2026-12-03')).toBe(49);
    expect(semanaISO('2027-01-01')).toBe(53);
    expect(semanaISO('2026-01-01')).toBe(1);
  });

  it('última semana cerrada: de lunes a domingo, y con datos hasta el domingo es esa', () => {
    const r = rangoPeriodo('ultimaSemana', '2026-12-08');
    expect([r.desde, r.hasta, r.anteriorDesde, r.anteriorHasta]).toEqual(['2026-11-30', '2026-12-06', '2026-11-23', '2026-11-29']);
    expect(r.titulo).toBe('SEMANA 49');
    expect(rangoPeriodo('ultimaSemana', '2026-12-06').hasta).toBe('2026-12-06');
  });

  it('semana en curso, últimos 7 días', () => {
    const s = rangoPeriodo('semanaEnCurso', '2026-12-08');
    expect([s.desde, s.hasta, s.anteriorDesde, s.anteriorHasta]).toEqual(['2026-12-07', '2026-12-08', '2026-11-30', '2026-12-01']);
    const u = rangoPeriodo('ultimos7', '2026-12-09');
    expect([u.desde, u.hasta]).toEqual(['2026-12-03', '2026-12-09']);
  });

  it('meses: en curso contra los mismos días del anterior, y cerrado', () => {
    const m = rangoPeriodo('mesEnCurso', '2026-03-31');
    expect([m.desde, m.hasta, m.anteriorDesde, m.anteriorHasta]).toEqual(['2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28']);
    expect(m.titulo).toBe('MARZO');
    const c = rangoPeriodo('ultimoMes', '2026-01-10');
    expect([c.desde, c.hasta, c.anteriorDesde, c.anteriorHasta]).toEqual(['2025-12-01', '2025-12-31', '2025-11-01', '2025-11-30']);
    expect(c.titulo).toBe('DICIEMBRE');
    expect(rangoPeriodo('ultimoMes', '2026-11-30').desde).toBe('2026-11-01');
  });

  it('temporada: sin «desde», comparada con hace una semana', () => {
    const t = rangoPeriodo('temporada', '2026-12-08', 'F26');
    expect(t).toMatchObject({ desde: '', hasta: '2026-12-08', anteriorHasta: '2026-12-01', titulo: 'TEMPORADA F26' });
  });

  it('texto de rangos', () => {
    expect(textoRango('2026-12-01', '2026-12-07')).toBe('1 – 7 dic 2026');
    expect(textoRango('2026-11-28', '2026-12-04')).toBe('28 nov – 4 dic 2026');
    expect(textoRango('2025-12-29', '2026-01-04')).toBe('29 dic 2025 – 4 ene 2026');
  });
});

const META = { fechaMaxima: '2026-12-08', fechaMinima: '2023-01-01', temporadaActual: 'F26' };

function fila(codigo: string, puesto: number, importe: number, extra: Record<string, string | number> = {}) {
  return {
    'Modelo-Color': codigo, Puesto: puesto, VentaNeta: importe, Cantidad: puesto + 1, Articulo: `Abrigo ${codigo}`,
    Alias: `ALIAS${puesto}`, Familia: 'Prenda Exterior', Marca: 'LOLA', Tipo: 'Prenda', Imagen: `https://img/${codigo}.jpg`,
    TotalVentaNeta: 10000.4, TotalCantidad: 90, Productos: 643, ...extra,
  };
}

describe('datos de las diapositivas', () => {
  it('B2C manda fechas, marca y categoría como filtros, y el periodo anterior con más filas', () => {
    const d = nuevaDiapositiva({ marca: 'LM', categoria: 'P', medida: 'unidades', top: 10 });
    const r = rangoPeriodo('ultimaSemana', META.fechaMaxima);
    expect(cuerpoRanking(d, r, META)).toEqual({
      filtros: [
        { campo: { tabla: 'LOL_PBIMODELITEM', columna: 'GrupodeArt' }, valores: ['LOLA', 'MAITE'] },
        { campo: { tabla: 'LOL_PBIMODELITEM', columna: 'Categoria' }, valores: ['Prenda'] },
      ],
      orden: 'unidades',
      limite: 10,
      desde: '2026-11-30',
      hasta: '2026-12-06',
      categoria: 'Todas',
    });
    expect(cuerpoRanking(d, r, META, true)).toMatchObject({ desde: '2026-11-23', hasta: '2026-11-29', limite: 100 });
  });

  it('B2B sin muestrario; en temporada, con su código y sin «desde»', () => {
    const d = nuevaDiapositiva({ canal: 'B2B', marca: 'M', categoria: 'A' });
    const r = rangoPeriodo('temporada', META.fechaMaxima, 'F26');
    const cuerpo = cuerpoRanking(d, r, META) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({ hasta: '2026-12-08', temporada: 'F26', muestrario: 'sin', orden: 'ventas' });
    expect(cuerpo).not.toHaveProperty('desde');
    // Retail en temporada: desde el primer día con datos.
    expect(cuerpoRanking({ ...d, canal: 'B2C' }, r, META)).toMatchObject({ desde: '2023-01-01', temporada: 'F26' });
  });

  it('filas -> productos ordenados, con puesto anterior (null = nuevo) y alias de reserva', () => {
    const filas = [fila('B', 2, 50), fila('A', 1, 80, { Alias: '' }), fila('C', 3, 20)];
    const productos = productosDeFilas(filas, [fila('B', 1, 70), fila('A', 4, 10)]);
    expect(productos.map((p) => [p.codigo, p.puesto, p.anterior])).toEqual([['A', 1, 4], ['B', 2, 1], ['C', 3, null]]);
    expect(productos[0]!.alias).toBe('Abrigo A');
    const sinAnterior = vistaDeFilas(nuevaDiapositiva(), rangoPeriodo('ultimaSemana', '2026-12-08'), filas, null, '2026-12-08');
    expect(sinAnterior).toMatchObject({ conAnterior: false, totalImporte: 10000, totalUnidades: 90, productosVendidos: 643, fechaDatos: '2026-12-08' });
    expect(fechaDatosDe([sinAnterior, { ...sinAnterior, fechaDatos: '2026-12-01' }])).toBe('2026-12-08');
  });
});

function datosDe(pantalla: Pantalla, productos = 10): DatosPantalla {
  const filas = Array.from({ length: productos }, (_, i) => fila(`M${i + 1}`, i + 1, 1000 - i * 10));
  const r = rangoPeriodo('ultimaSemana', '2026-12-08');
  return {
    generado: '2026-12-09T08:00:00.000Z',
    fechaDatos: '2026-12-08',
    vistas: Object.fromEntries(pantalla.diapositivas.map((d) => [d.id, vistaDeFilas(d, r, filas, [], '2026-12-08')])),
    recursos: { leopardo: 'data:image/png;base64,AAAA', logotipo: 'data:image/png;base64,BBBB', fuente: 'data:font/woff2;base64,CCCC' },
  };
}

describe('secuencia y HTML', () => {
  it('top 10: portada, cuenta 10–4, podio 3–2, nº 1 y rejilla, con los segundos repartidos', () => {
    const d = nuevaDiapositiva();
    const p = pantallaDe(d);
    const { pasos } = pasosPantalla(p, datosDe(p));
    expect(pasos.map((x) => [x.escena, x.desde, x.hasta])).toEqual([
      ['portada', 1, 10], ['cuenta', 4, 10], ['podio', 2, 3], ['uno', 1, 1], ['rejilla', 1, 10],
    ]);
    const total = pasos.reduce((s, x) => s + x.ms, 0);
    expect(total).toBe(duracionDiapositiva(p, d) * 1000);
    expect(pasos[1]!.etiqueta).toBe('1 · B2C Lola & Maite Prenda € · Cuenta atrás (10–4)');
  });

  it('top 15: la cuenta atrás se parte en páginas de 7 como mucho', () => {
    const d = nuevaDiapositiva({ top: 15 });
    const p = pantallaDe(d);
    const cuenta = pasosPantalla(p, datosDe(p, 15)).pasos.filter((x) => x.escena === 'cuenta');
    expect(cuenta.map((x) => [x.desde, x.hasta])).toEqual([[10, 15], [4, 9]]);
  });

  it('se salta lo desactivado, las fases apagadas y las vistas vacías', () => {
    const a = nuevaDiapositiva({ fases: { portada: false, cuenta: true, podio: true, rejilla: false } });
    const b = nuevaDiapositiva({ activa: false });
    const c = nuevaDiapositiva();
    const p = pantallaDe(a, b, c);
    const datos = datosDe(p);
    datos.vistas[c.id] = { ...datos.vistas[c.id]!, productos: [] };
    const { vistas, pasos } = pasosPantalla(p, datos);
    expect(vistas).toHaveLength(1);
    expect(pasos.map((x) => x.escena)).toEqual(['cuenta', 'podio', 'uno']);
  });

  it('con menos productos que el top, el título y los pasos se ajustan', () => {
    const d = nuevaDiapositiva({ top: 10 });
    const p = pantallaDe(d);
    const { vistas, pasos } = pasosPantalla(p, datosDe(p, 3));
    expect(vistas[0]!.tituloTop).toBe('TOP 3 SEMANAL');
    expect(pasos.map((x) => x.escena)).toEqual(['portada', 'podio', 'uno', 'rejilla']);
  });

  it('el HTML es autónomo: sin llamadas a la API ni recursos de internet, y con los datos dentro', () => {
    const p = pantallaDe(nuevaDiapositiva());
    const datos = datosDe(p);
    datos.vistas[p.diapositivas[0]!.id]!.productos[0]!.alias = '</script><b>';
    const html = htmlPantalla(p, datos);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).not.toMatch(/\/api\/|fetch\(|XMLHttpRequest|<link (?![^>]*href="data:)/u);
    expect(html).not.toContain('</script><b>');
    expect(html).toContain('\\u003c/script\\u003e');
    expect(html).toContain('--img-leo:url("data:image/png;base64,AAAA")');
    expect(html).toContain("font-family:'Manrope LC'");
    const carga = JSON.parse(html.match(/<script type="application\/json" id="datos-pantalla">(.*?)<\/script>/su)![1]!);
    expect(carga).toEqual(JSON.parse(JSON.stringify(cargaPantalla(p, datos))));
    // misma entrada, mismo fichero: la vista previa es la descarga
    expect(htmlPantalla(p, datos)).toBe(html);
  });

  it('el JS del fichero es sintácticamente válido', () => {
    expect(() => new Function(JS_PANTALLA)).not.toThrow();
  });

  it('solo se aceptan data: URI en base64 para logo y fuente', () => {
    expect(dataUriSegura('data:image/png;base64,AB+/=')).toBe('data:image/png;base64,AB+/=');
    expect(dataUriSegura('data:image/png;base64,AB")};body{')).toBe('');
    expect(dataUriSegura('https://x/y.png')).toBe('');
    expect(jsonEnScript({ a: '<\u2028&' })).toBe('{"a":"\\u003c\\u2028\\u0026"}');
  });

  it('nombre del fichero', () => {
    expect(nombreFichero({ ...nuevaPantalla('Recepción planta 2') }, '2026-12-09')).toBe('pantalla-recepcion-planta-2-2026-12-09.html');
  });
});

describe('pantalla en vivo', () => {
  it('el enlace lleva la pantalla entera y vuelve igual, tildes incluidas', async () => {
    const { codificarPantalla, decodificarPantalla } = await import('./configPantallas');
    const p = { ...nuevaPantalla('Recepción · planta 2'), titulo: 'Lola Casademunt — ñ' };
    const codigo = codificarPantalla(p);
    expect(codigo).toMatch(/^[A-Za-z0-9_-]+$/u);
    const vuelta = decodificarPantalla(codigo);
    expect(vuelta.nombre).toBe('Recepción · planta 2');
    expect(vuelta.titulo).toBe('Lola Casademunt — ñ');
    expect(vuelta.diapositivas).toEqual(p.diapositivas);
  });

  it('un enlace cortado o manipulado da un error claro', async () => {
    const { codificarPantalla, decodificarPantalla } = await import('./configPantallas');
    const codigo = codificarPantalla(nuevaPantalla('Cocina'));
    expect(() => decodificarPantalla(codigo.slice(0, 20))).toThrow(/enlace/u);
    expect(() => decodificarPantalla(btoa(JSON.stringify({ version: 1, pantallas: [] })))).toThrow(/pantallas/u);
  });

  it('el refresco va de 15 min a 12 h; por defecto, cada hora', async () => {
    const { minutosRefresco } = await import('./PantallaEnVivoPage');
    expect(minutosRefresco(null)).toBe(60);
    expect(minutosRefresco('abc')).toBe(60);
    expect(minutosRefresco('5')).toBe(15);
    expect(minutosRefresco('30')).toBe(30);
    expect(minutosRefresco('9999')).toBe(720);
  });
});
