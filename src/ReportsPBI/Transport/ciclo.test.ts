import { describe, expect, it } from 'vitest';
import type { FilaCiclo, FilaTransportista } from './clienteTransport';
import {
  CRITERIOS,
  balance,
  coberturaCiclo,
  cubosDe,
  horas,
  nivelDe,
  serieDe,
  tramosDe,
  ventanaAlmacen,
} from './cicloTransport';
import { claveTransportista, inicialesTransportista, logoDe } from './logosTransportista';

const fila = {
  envios: 100, conAlmacen: 90, entregados: 85, completos: 80,
  carteraMedia: 20, carteraMediana: 17, carteraP90: 30,
  preparacionMedia: 30, preparacionMediana: 20, preparacionP90: 60,
  esperaMedia: 10, esperaMediana: 6, esperaP90: 25,
  transporteMedia: 40, transporteMediana: 22, transporteP90: 90,
  d0: 5, d1: 20, d2: 25, d3: 30, d5: 15, d10: 5,
} as FilaCiclo;

describe('ciclo del pedido', () => {
  it('formatea horas: minutos, horas y, pasadas 48, días', () => {
    expect(horas(0.5)).toBe('30 min');
    expect(horas(6.38)).toBe('6,4 h');
    expect(horas(26.55)).toBe('27 h');
    expect(horas(84)).toBe('3,5 d');
    expect(horas(2136)).toBe('89 d');
    expect(horas(-12)).toBe('−12 h');
    expect(horas(null)).toBe('—');
  });

  it('los tramos consecutivos reparten la media del total; sin pedido, sin cartera', () => {
    const desdeAlmacen = tramosDe(fila, false);
    expect(desdeAlmacen.map((t) => t.clave)).toEqual(['preparacion', 'espera', 'transporte']);
    expect(desdeAlmacen.reduce((s, t) => s + t.peso, 0)).toBeCloseTo(1);
    expect(desdeAlmacen[0]!.peso).toBeCloseTo(30 / 80);
    const desdePedido = tramosDe(fila, true);
    expect(desdePedido[0]).toMatchObject({ clave: 'cartera', media: 20, mediana: 17, p90: 30 });
    expect(desdePedido[0]!.peso).toBeCloseTo(0.2);
  });

  it('cubos y cobertura', () => {
    const cubos = cubosDe(fila);
    expect(cubos.map((c) => c.n)).toEqual([5, 20, 25, 30, 15, 5]);
    expect(cubos[3]!.parte).toBeCloseTo(0.3);
    expect(coberturaCiclo(fila)).toBeCloseTo(0.8);
    expect(cubosDe(null)).toEqual([]);
  });

  it('si el almacén va por detrás, desplaza la ventana con la misma duración', () => {
    const consulta = { desde: '2026-10-08', hasta: '2026-12-08', valores: { segmento: ['B2C'] } };
    const r = ventanaAlmacen(consulta, { fechaMaximaAlmacen: '2026-10-19' });
    expect(r.desplazada).toBe(true);
    expect(r.consulta).toEqual({ desde: '2026-08-19', hasta: '2026-10-19', valores: { segmento: ['B2C'] } });
    expect(ventanaAlmacen({ ...consulta, hasta: '2026-10-01' }, { fechaMaximaAlmacen: '2026-10-19' }).desplazada).toBe(false);
    expect(ventanaAlmacen(consulta, null).consulta).toBe(consulta);
  });
});

describe('evaluación de transportistas', () => {
  const base = {
    transportista_norm: 'UPS', envios: 1733, operativos: 1733, cobertura: 1, conTiempo: 1611, pctATiempo: 0.54,
    tasaIncidencias: 0.0375, tasaDevoluciones: null, esperaMediana: 8.9, esperaN: 370,
  } as unknown as FilaTransportista;

  it('juzga cada criterio contra su objetivo, en el sentido que toca', () => {
    const nivel = (clave: string, f: FilaTransportista) => nivelDe(CRITERIOS.find((c) => c.clave === clave)!, f);
    expect(nivel('puntualidad', base)).toBe('mal');
    expect(nivel('seguimiento', base)).toBe('bien');
    expect(nivel('incidencias', base)).toBe('mal');
    // Sin devueltos el modelo da BLANK: es un 0 %, no «sin datos».
    expect(nivel('devoluciones', base)).toBe('bien');
    expect(nivel('recogida', base)).toBe('bien');
    expect(nivel('recogida', { ...base, esperaMediana: 18 })).toBe('vigilar');
    expect(balance(base)).toEqual({ cumple: 3, vigilar: 0, mal: 2, juzgados: 5 });
  });

  it('con menos de 30 envíos no se juzga', () => {
    const seur = { ...base, transportista_norm: 'SEUR', esperaMediana: 1174, esperaN: 8, conTiempo: 12 } as FilaTransportista;
    const recogida = CRITERIOS.find((c) => c.clave === 'recogida')!;
    expect(nivelDe(recogida, seur)).toBe('sinDatos');
    expect(nivelDe(CRITERIOS[0]!, seur)).toBe('sinDatos');
  });

  it('el color sigue al transportista, no a su puesto', () => {
    expect(serieDe('TIPSA')).toBe(1);
    expect(serieDe('UPS', ['SEUR', 'UPS'])).toBe(2);
    expect(serieDe('Seur')).toBe(3);
    expect(serieDe('GLS', ['TIPSA', 'GLS', 'MRW'])).toBe(4);
    expect(serieDe('MRW', ['TIPSA', 'GLS', 'MRW'])).toBe(5);
  });

  it('logos: normaliza el nombre y cae en iniciales', () => {
    expect(claveTransportista('Tipsa Baleares')).toBe('TIPSA');
    expect(claveTransportista(' ups ')).toBe('UPS');
    expect(logoDe('SEUR')?.nombre).toBe('SEUR');
    expect(logoDe('Correos Express')).toBeNull();
    expect(inicialesTransportista('Correos Express')).toBe('CE');
    expect(inicialesTransportista('GLS')).toBe('GLS');
    expect(inicialesTransportista('')).toBe('?');
  });
});
