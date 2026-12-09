import { describe, expect, it } from 'vitest';
import type { EstadoMetadatos, FilaCuenta } from './clienteFinanzas';
import { cuentasPor, eurosCortos, montarCuenta, rangoPeriodo, variacion } from './cuentaFinanzas';

const PYG: EstadoMetadatos = {
  nombre: 'Pérdidas y ganancias',
  gestion: false,
  lineas: [
    { nivel1: null, nombre: '01. Importe neto', orden: 1, ordenN3: 5003, cuentas: 1 },
    { nivel1: null, nombre: '04. Aprovisionamientos', orden: 30, ordenN3: 5011, cuentas: 1 },
    { nivel1: null, nombre: 'A) RESULTADO DE EXPLOTACIÓN', orden: 211, ordenN3: 5083, cuentas: 1 },
    { nivel1: null, nombre: '13. Gastos financieros', orden: 231, ordenN3: 5092, cuentas: 1 },
    { nivel1: null, nombre: 'B) RESULTADO FINANCIERO', orden: 364, ordenN3: 5109, cuentas: 1 },
    { nivel1: null, nombre: 'C) RESULTADO ANTES DE IMPUESTOS (A+B)', orden: 365, ordenN3: 5110, cuentas: 1 },
    { nivel1: null, nombre: '17. Impuestos sobre beneficios', orden: 366, ordenN3: 5113, cuentas: 1 },
    { nivel1: null, nombre: 'D) RESULTADO DEL EJERCICIO (C+17)', orden: 414, ordenN3: 5133, cuentas: 1 },
  ],
  subtotales: [
    { clave: 'A', nombre: 'A) RESULTADO DE EXPLOTACIÓN', orden: 211, entre: [[0, 211]], mas: [] },
    { clave: 'B', nombre: 'B) RESULTADO FINANCIERO', orden: 364, entre: [[211, 364]], mas: [] },
    { clave: 'C', nombre: 'C) RESULTADO ANTES DE IMPUESTOS (A+B)', orden: 365, entre: [], mas: ['A', 'B'] },
    { clave: 'D', nombre: 'D) RESULTADO DEL EJERCICIO (C+17)', orden: 414, entre: [[365, 414]], mas: ['C'] },
  ],
};

const fila = (nombre: string, actual: number | null, anterior: number | null, extra: Record<string, unknown> = {}): FilaCuenta => ({
  NIVEL_3: nombre,
  orden: null,
  actual,
  anterior,
  ...extra,
});

describe('montarCuenta', () => {
  it('suma los subtotales con las reglas del plan y los ordena', () => {
    const c = montarCuenta(PYG, [
      fila('13. Gastos financieros', -10, -20),
      fila('01. Importe neto', 1000, 900),
      fila('04. Aprovisionamientos', -400, null),
      fila('17. Impuestos sobre beneficios', -50, -40),
    ]);
    expect(c.lineas.map((l) => l.clave ?? l.nombre)).toEqual([
      '01. Importe neto', '04. Aprovisionamientos', 'A', '13. Gastos financieros', 'B', 'C', '17. Impuestos sobre beneficios', 'D',
    ]);
    expect(c.subtotales.A).toMatchObject({ actual: 600, anterior: 900 });
    expect(c.subtotales.B).toMatchObject({ actual: -10, anterior: -20 });
    expect(c.subtotales.C).toMatchObject({ actual: 590, anterior: 880 });
    expect(c.subtotales.D).toMatchObject({ actual: 540, anterior: 840 });
    expect(c.base?.nombre).toBe('01. Importe neto');
  });

  it('agrupa por mes y junta las filas repetidas de una sección', () => {
    const cuentas = cuentasPor(PYG, [
      fila('01. Importe neto', 10, 5, { Año: 2026, Mes: 1 }),
      fila('01. Importe neto', 20, 5, { Año: 2026, Mes: 2 }),
      fila('04. Aprovisionamientos', -4, -2, { Año: 2026, Mes: 2 }),
    ], (f) => `${String(f.Año)}-${String(f.Mes)}`);
    expect(cuentas.get('2026-2')?.subtotales.A?.actual).toBe(16);
    expect(cuentas.get('2026-1')?.subtotales.D?.anterior).toBe(5);
  });
});

describe('periodos y formatos', () => {
  it('calcula los periodos rápidos desde el último apunte', () => {
    expect(rangoPeriodo('anio', '2026-08-14')).toEqual({ desde: '2026-01-01', hasta: '2026-08-14' });
    expect(rangoPeriodo('mes', '2026-08-14')).toEqual({ desde: '2026-08-01', hasta: '2026-08-14' });
    expect(rangoPeriodo('doce', '2026-08-14')).toEqual({ desde: '2025-08-15', hasta: '2026-08-14' });
    expect(rangoPeriodo('anterior', '2026-08-14')).toEqual({ desde: '2025-01-01', hasta: '2025-12-31' });
  });

  it('la variación de un gasto que baja es positiva', () => {
    expect(variacion(-80, -100)).toBeCloseTo(0.2);
    expect(variacion(120, 100)).toBeCloseTo(0.2);
    expect(variacion(5, 0)).toBeNull();
    expect(eurosCortos(39_182_251)).toBe('39,2 M€');
  });
});
