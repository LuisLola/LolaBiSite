import { describe, expect, it } from 'vitest';
import {
  conSigno,
  cuadroCanales,
  cuota,
  evolucion,
  fechaCortePorDefecto,
  fechaLarga,
  formato,
  haceUnAnio,
  inicioPeriodo,
  kpiDeMes,
  periodoMedio,
  periodosMedios,
  puntos,
  saldosPorGrupo,
  serieAnual,
  ventasPor,
} from './comite';

describe('números del comité', () => {
  it('evolución, cuota y puntos', () => {
    expect(evolucion(50_000_000, 40_000_000)).toBeCloseTo(0.25, 4);
    expect(evolucion(-90, -100)).toBeCloseTo(0.1);
    expect(evolucion(5, 0)).toBeNull();
    expect(evolucion(-39, -3.6e-11)).toBeNull();
    expect(cuota(25, 100)).toBe(0.25);
    expect(cuota(1, null)).toBeNull();
    expect(puntos(0.25, 0.2)).toBeCloseTo(5);
  });

  it('formatos es-ES con miles también en cuatro cifras y signo explícito', () => {
    expect(formato.euros(4321)).toBe('4.321 €');
    expect(formato.euros(12_345_678)).toBe('12.345.678 €');
    expect(formato.pct(0.183)).toBe('18,3 %');
    expect(conSigno(0.1666)).toBe('+16,7 %');
    expect(conSigno(-0.02)).toBe('−2,0 %');
    expect(conSigno(1.44, 'p.p.')).toBe('+1,4 p.p.');
    expect(conSigno(0)).toBe('0,0 %');
    expect(conSigno(null)).toBe('—');
  });

  it('fechas: corte por defecto, inicio de periodo y año anterior', () => {
    expect(fechaCortePorDefecto(new Date(2026, 11, 8, 10))).toBe('2026-12-07');
    expect(fechaCortePorDefecto(new Date(2026, 0, 1, 10))).toBe('2025-12-31');
    expect(fechaLarga('2026-12-07')).toBe('7 diciembre 2026');
    expect(inicioPeriodo('2026-12-07', 'Año')).toBe('2026-01-01');
    expect(inicioPeriodo('2026-12-07', 'Mes')).toBe('2026-12-01');
    // el 7/12/2026 es lunes; el 13/12/2026, domingo
    expect(inicioPeriodo('2026-12-07', 'Semana')).toBe('2026-12-07');
    expect(inicioPeriodo('2026-12-13', 'Semana')).toBe('2026-12-07');
    expect(haceUnAnio('2028-02-29')).toBe('2027-02-28');
  });
});

describe('cuadro de ventas retail', () => {
  const filas = [
    { TipoTienda: 'TIENDA', NombreTienda: 'Bilbao', VentaNeta: 100, Objetivo: 90, VentaAA: 80 },
    { TipoTienda: 'TIENDA', NombreTienda: 'Madrid', VentaNeta: 200, Objetivo: 210, VentaAA: 150 },
    { TipoTienda: 'CORNER', NombreTienda: 'ECI Castellana', VentaNeta: 50, Objetivo: null, VentaAA: 40 },
    { TipoTienda: 'ONLINE', NombreTienda: 'Web', VentaNeta: 70, Objetivo: 60, VentaAA: 50 },
    { TipoTienda: 'MARKETPLACE', NombreTienda: 'Zalando', VentaNeta: 30, Objetivo: 20, VentaAA: 10 },
    { TipoTienda: 'RMT', NombreTienda: 'Remate', VentaNeta: 5, Objetivo: null, VentaAA: null },
    { TipoTienda: '', NombreTienda: 'x', VentaNeta: 1000 },
  ];

  it('agrupa por tipo, mete el marketplace en online y suma el total', () => {
    const c = cuadroCanales(filas);
    expect(c.filas.map((f) => f.nombre)).toEqual(['Tienda', 'Corner ECI', 'Online', 'Rmt']);
    expect(c.total).toMatchObject({ venta: 455, objetivo: 380, anterior: 330 });
    const online = c.filas.find((f) => f.clave === 'ONLINE')!;
    expect(online).toMatchObject({ venta: 100, objetivo: 80, anterior: 60 });
    expect(online.hijos.map((h) => h.nombre)).toEqual(['Web', 'Zalando']);
    expect(c.filas.find((f) => f.clave === 'TIENDA')!.hijos).toEqual([]);
    expect(c.filas.find((f) => f.clave === 'CORNER')!.objetivo).toBe(null);
  });

  it('venta por marca o categoría sumando el resto de columnas', () => {
    const v = ventasPor(
      [
        { GrupodeArt: 'LOLA', Categoria: 'Prenda', VentaNeta: 10, VentaAA: 8 },
        { GrupodeArt: 'LOLA', Categoria: 'Accesorio', VentaNeta: 5, VentaAA: 5 },
        { GrupodeArt: 'MAITE', Categoria: 'Prenda', VentaNeta: 20, VentaAA: 10 },
        { GrupodeArt: 'SIN MARCA', Categoria: 'Generico', VentaNeta: 0.2, VentaAA: 0 },
      ],
      'GrupodeArt',
    );
    expect(v.map((x) => [x.nombre, x.venta, x.anterior])).toEqual([['MAITE', 20, 10], ['LOLA', 15, 13]]);
  });
});

describe('KPI mensuales', () => {
  it('ticket medio, UPT y ratios de tráfico de un mes', () => {
    const f = { Ventas: 900, Cantidad: 15, Tickets: 10, Entradas: 100, Exterior: 1000 };
    expect(kpiDeMes(f, 'ticketMedio')).toBe(90);
    expect(kpiDeMes(f, 'upt')).toBe(1.5);
    expect(kpiDeMes(f, 'atraccion')).toBe(0.1);
    expect(kpiDeMes(f, 'conversion')).toBe(0.1);
    expect(kpiDeMes({ ...f, Entradas: null }, 'conversion')).toBeNull();
  });

  it('serie de doce meses del año y del anterior', () => {
    const s = serieAnual(
      [
        { Año: 2025, Mes: 1, v: 1 },
        { Año: 2026, Mes: 1, v: 2 },
        { Año: 2026, Mes: 12, v: 3 },
        { Año: 2024, Mes: 5, v: 9 },
      ],
      2026,
      (f) => f.v,
    );
    expect(s.actual[0]).toBe(2);
    expect(s.actual[11]).toBe(3);
    expect(s.anterior[0]).toBe(1);
    expect(s.anterior.filter((x) => x !== null)).toEqual([1]);
  });
});

describe('periodos medios', () => {
  it('saldo medio / flujo anual × 365, con IVA en las compras', () => {
    const pm = periodoMedio([100, 200, 300], [100, 100, 100], 0);
    // flujo de 3 meses anualizado = 1200; saldo medio 200 → 200 / 1200 × 365
    expect(pm.saldoMedio).toBe(200);
    expect(pm.dias).toBeCloseTo((200 / 1200) * 365);
    const conIva = periodoMedio(Array(12).fill(121), Array(12).fill(100), 0.21);
    expect(conIva.flujo).toBeCloseTo(1452);
    expect(conIva.dias).toBeCloseTo((121 / 1452) * 365);
    expect(periodoMedio([null], [null]).dias).toBeNull();
  });

  it('cobro sin IVA añadido (el facturado ya lo lleva) y pagos con él', () => {
    const filas = Array.from({ length: 12 }, (_, i) => ({
      Año: 2026,
      Mes: i + 1,
      saldoClientes: 5_861_000,
      facturadoClientes: 32_427_000 / 12,
      saldoProveedores: 6_230_000,
      comprasProducto: 31_191_000 / 12,
      saldoAcreedores: 5_444_000,
      comprasServicios: 25_699_000 / 12,
    }));
    const pm = periodosMedios(filas);
    expect(Math.round(pm.cobro.dias!)).toBe(66);
    expect(Math.round(pm.pagoProducto.dias!)).toBe(60);
    expect(Math.round(pm.pagoServicios.dias!)).toBe(64);
  });
});

describe('deuda y caja', () => {
  it('la deuda en positivo, la caja con su signo y sin cuentas a cero', () => {
    const s = saldosPorGrupo([
      { AccountCode: '170001', grupo: 'deudaLP', nombre: 'Préstamo', actual: -833_333, anterior: -1_000_000 },
      { AccountCode: '170000', grupo: 'deudaLP', actual: 0, anterior: 0 },
      { AccountCode: '520004', grupo: 'deudaCP', actual: -350_000, anterior: null },
      { AccountCode: '572006', grupo: 'caja', actual: 1_325_820, anterior: 900_000 },
      { AccountCode: '999', grupo: null, actual: 5 },
    ]);
    expect(s.deudaLP).toMatchObject({ actual: 833_333, anterior: 1_000_000 });
    expect(s.deudaLP.cuentas.map((c) => c.cuenta)).toEqual(['170001']);
    expect(s.deudaCP.actual).toBe(350_000);
    expect(s.caja.actual).toBe(1_325_820);
  });
});
