import { describe, expect, it } from 'vitest';
import type { FilaBalance } from './clienteFinanzas';
import { fechaComparar, ladoDe, montarBalance, seriesGrupos } from './balanceFinanzas';
import { margenesDe, montarCuenta } from './cuentaFinanzas';

const fila = (n1: string, n2: string, n3: string, actual: number, anterior: number, orden = 1): FilaBalance => ({ NIVEL_1: n1, NIVEL_2: n2, NIVEL_3: n3, orden, actual, anterior });

describe('montarBalance', () => {
  it('pone cada lado con su signo, el patrimonio neto primero y cuadra', () => {
    const b = montarBalance('balance', [
      fila('ACTIVO', 'B) ACTIVO CORRIENTE', 'II. Existencias', 100, 80, 174),
      fila('ACTIVO', 'A) ACTIVO NO CORRIENTE', 'II. Inmovilizado material', 50, 50, 32),
      fila('PATRIMONIO NETO Y PASIVO', 'C) PASIVO CORRIENTE', 'V. Acreedores comerciales', -90, -70, 592),
      fila('PATRIMONIO NETO Y PASIVO', 'A) PATRIMONIO NETO', 'I. Capital', -60, -60, 644),
      fila('PATRIMONIO NETO Y PASIVO', 'A) PATRIMONIO NETO', 'IV. Acciones propias', 0, 0, 659),
    ]);
    const [a, p] = b.lados;
    expect(a.grupos.map((g) => g.nombre)).toEqual(['A) ACTIVO NO CORRIENTE', 'B) ACTIVO CORRIENTE']);
    expect(p.grupos.map((g) => g.nombre)).toEqual(['A) PATRIMONIO NETO', 'C) PASIVO CORRIENTE']);
    expect(p.grupos[0]!.lineas.map((l) => l.nombre)).toEqual(['I. Capital']);
    expect([a.actual, p.actual, a.anterior, p.anterior]).toEqual([150, 150, 130, 130]);
    expect(b.descuadre).toBe(0);
  });

  it('en el operativo, activos y circulante a un lado; lo demás, financiación', () => {
    expect(ladoDe('operativo', 'TOTAL GENERAL', 'CIRCULANTE')).toBe('A');
    expect(ladoDe('operativo', 'TOTAL GENERAL', 'DEUDA NETA')).toBe('B');
    const s = seriesGrupos('operativo', [
      { 'Año': 2026, Mes: 2, NIVEL_1: 'T', NIVEL_2: 'DEUDA NETA', orden: 371, saldo: -20 },
      { 'Año': 2026, Mes: 1, NIVEL_1: 'T', NIVEL_2: 'DEUDA NETA', orden: 371, saldo: -25 },
      { 'Año': 2026, Mes: 1, NIVEL_1: 'T', NIVEL_2: 'ACTIVOS', orden: 7, saldo: 10 },
    ]);
    expect(s.map((x) => x.nombre)).toEqual(['ACTIVOS', 'DEUDA NETA']);
    expect(s[1]!.puntos.map((p) => p.saldo)).toEqual([25, 20]);
  });

  it('compara con el cierre, el mismo día de hace un año o el fin del mes anterior', () => {
    expect(fechaComparar('cierre', '2026-08-14')).toBe('2025-12-31');
    expect(fechaComparar('anio', '2024-02-29')).toBe('2023-02-28');
    expect(fechaComparar('mes', '2026-03-10')).toBe('2026-02-28');
  });
});

describe('margenesDe', () => {
  it('bruto con los aprovisionamientos; sin cifra de negocios, sin márgenes', () => {
    const estado = {
      nombre: 'PyG', gestion: false,
      lineas: [
        { nivel1: null, nombre: '01. Importe neto', orden: 1, ordenN3: 5003, cuentas: 1 },
        { nivel1: null, nombre: '04. Aprovisionamientos', orden: 30, ordenN3: 5011, cuentas: 1 },
      ],
      subtotales: [
        { clave: 'A', nombre: 'A)', orden: 211, entre: [[0, 211]] as [number, number][], mas: [] },
        { clave: 'C', nombre: 'C)', orden: 365, entre: [] as [number, number][], mas: ['A'] },
      ],
    };
    const c = montarCuenta(estado, [
      { NIVEL_3: '01. Importe neto', orden: null, actual: 10_000, anterior: 500 },
      { NIVEL_3: '04. Aprovisionamientos', orden: null, actual: -4_000, anterior: -100 },
    ]);
    expect(margenesDe(c, 'actual')).toEqual({ cn: 10_000, mb: 0.6, mo: 0.6, mn: 0.6 });
    expect(margenesDe(c, 'anterior').mb).toBeNull();
  });
});
