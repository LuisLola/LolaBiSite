import { describe, expect, it } from 'vitest';
import { parametrosMotivos } from '../clienteB2B';
import { treemap } from './treemap';

const cliente = { tabla: 'LOL_PBIBUSINESSPARTNERS', columna: 'CardName', etiqueta: 'Cliente' };

describe('parametrosMotivos', () => {
  it('lleva el motivo, el nivel y los padres como filtros', () => {
    const p = parametrosMotivos({
      tipo: 'devolucion',
      temporada: 'F26',
      valores: [{ campo: cliente, valores: [] }],
      textos: [{ campo: cliente, texto: '  ' }],
      muestrario: 'sin',
      motivo: 'Calidad',
      nivel: 'documento',
      padres: [{ campo: cliente, valor: 'TIENDA X' }],
    } as never);
    expect(p.tipo).toBe('devolucion');
    expect(p.motivo).toBe('Calidad');
    expect(p.nivel).toBe('documento');
    expect(p.filtros).toHaveLength(1);
    expect(p.filtros[0]!.valores).toEqual(['TIENDA X']);
    expect(p.contiene).toEqual([]);
    expect('total' in p).toBe(false);
  });

  it('el total solo añade la marca', () => {
    const p = parametrosMotivos({ tipo: 'cancelacion', temporada: 'F26', valores: [], textos: [] }, true);
    expect(p).toEqual({ tipo: 'cancelacion', temporada: 'F26', filtros: [], contiene: [], total: true });
  });
});

describe('treemap', () => {
  it('reparte el área en proporción y sin salirse', () => {
    const valores = [60, 25, 10, 5];
    const cajas = treemap(valores, 100, 100);
    cajas.forEach((c, i) => {
      expect(c.ancho * c.alto).toBeCloseTo(valores[i]! * 100, 5);
      expect(c.x).toBeGreaterThanOrEqual(-1e-9);
      expect(c.y).toBeGreaterThanOrEqual(-1e-9);
      expect(c.x + c.ancho).toBeLessThanOrEqual(100 + 1e-9);
      expect(c.y + c.alto).toBeLessThanOrEqual(100 + 1e-9);
    });
  });

  it('los ceros y negativos quedan sin caja y el orden de entrada se respeta', () => {
    const cajas = treemap([0, 10, -3, 30], 50, 20);
    expect(cajas[0]!.ancho * cajas[0]!.alto).toBe(0);
    expect(cajas[2]!.ancho * cajas[2]!.alto).toBe(0);
    expect(cajas[3]!.ancho * cajas[3]!.alto).toBeCloseTo(750, 5);
  });
});
