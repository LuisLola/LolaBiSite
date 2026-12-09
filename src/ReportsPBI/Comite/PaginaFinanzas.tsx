/*
 * Comité · Performance finanzas y Comprobaciones.
 *
 * Performance: facturación, margen bruto y EBITDA (cuenta de gestión, como el
 * panel «Cuenta de resultados») acumulados del año hasta la fecha de corte
 * contra las mismas fechas del año anterior, con su línea mensual; los
 * periodos medios de cobro y pago; deuda a largo y corto plazo y caja contra
 * el cierre anterior.
 *
 * Comprobaciones: el detalle de los periodos medios mes a mes y la deuda cuenta
 * a cuenta, para poder cuadrarlos a mano.
 */
import type { ReactNode } from 'react';
import { useFinanzas, type FilaCuenta } from '../Finanzas/clienteFinanzas';
import { cuentasPor, montarCuenta, type Cuenta } from '../Finanzas/cuentaFinanzas';
import { useCarga, useComite } from './clienteComite';
import {
  cuota,
  evolucion,
  fechaLarga,
  formato,
  haceUnAnio,
  IVA,
  MESES_CORTOS,
  periodosMedios,
  puntos,
  saldosPorGrupo,
  serieAnual,
  type FilaPeriodoMedio,
  type Num,
  type PeriodoMedio,
} from './comite';
import { Bloque, Estado, Evol, Leyenda, LineaMensual } from './Piezas';
import estilos from './Comite.module.css';

type Indicador = { clave: string; nombre: string; ratio: boolean; valor: (c: Cuenta, k: 'actual' | 'anterior') => Num };

const INDICADORES: Indicador[] = [
  { clave: 'ventas', nombre: 'Facturación', ratio: false, valor: (c, k) => c.base?.[k] ?? null },
  { clave: 'mb', nombre: 'Margen bruto', ratio: false, valor: (c, k) => c.subtotales.MB?.[k] ?? null },
  { clave: 'mbPct', nombre: 'MB / ventas', ratio: true, valor: (c, k) => cuota(c.subtotales.MB?.[k] ?? null, c.base?.[k] ?? null) },
  { clave: 'ebitda', nombre: 'EBITDA', ratio: false, valor: (c, k) => c.subtotales.RG?.[k] ?? null },
  { clave: 'ebitdaPct', nombre: 'EBITDA / ventas', ratio: true, valor: (c, k) => cuota(c.subtotales.RG?.[k] ?? null, c.base?.[k] ?? null) },
];

function useDatosFinanzas(fecha: string) {
  const api = useFinanzas();
  const comite = useComite();
  const md = useCarga(() => api.metadatos(), [api]);
  const anio = Number(fecha.slice(0, 4));
  const m = md.datos;
  const cuenta = useCarga(
    m
      ? () => {
          const c = { estado: 'gestion' as const, desde: `${anio}-01-01`, hasta: fecha, filtros: {} };
          return Promise.all([api.secciones(c), api.secciones(c, 'mes')]);
        }
      : null,
    [m, fecha],
  );
  const pm = useCarga(() => Promise.all([comite.periodosMedios(fecha), comite.periodosMedios(haceUnAnio(fecha))]), [comite, fecha]);
  const saldos = useCarga(() => comite.saldos(fecha, `${anio - 1}-12-31`), [comite, fecha]);
  return { md, cuenta, pm, saldos, anio };
}

function Tarjeta({ etiqueta, valor, detalle, children }: { etiqueta: string; valor: string; detalle?: ReactNode; children?: ReactNode }) {
  return (
    <div className={estilos.tarjeta}>
      <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
      <strong className={estilos.tarjetaValor}>{valor}</strong>
      {detalle ? <span className={estilos.tarjetaDetalle}>{detalle}</span> : null}
      {children}
    </div>
  );
}

export function PaginaFinanzas({ fecha }: { fecha: string }) {
  const { md, cuenta, pm, saldos, anio } = useDatosFinanzas(fecha);
  const estado = md.datos?.estados.gestion;
  const ytd = estado && cuenta.datos ? montarCuenta(estado, cuenta.datos[0]) : null;
  const porMes = estado && cuenta.datos ? cuentasPor(estado, cuenta.datos[1], (f: FilaCuenta) => `${f['Año']}-${f.Mes}`) : null;
  const filasMes = porMes ? [...porMes].map(([k, c]) => ({ Año: Number(k.split('-')[0]), Mes: Number(k.split('-')[1]), c })) : [];
  const mesCorte = Number(fecha.slice(5, 7));

  const pmActual = pm.datos ? periodosMedios(pm.datos[0]) : null;
  const pmAnterior = pm.datos ? periodosMedios(pm.datos[1]) : null;
  const s = saldos.datos ? saldosPorGrupo(saldos.datos) : null;

  return (
    <>
      <p className={estilos.aviso} role="note">
        Información válida solo a mes cerrado: {MESES_CORTOS[mesCorte - 1]} de {anio} va hasta el {fechaLarga(fecha)} y puede faltar
        contabilidad. {md.datos ? <>Último apunte en el modelo: {fechaLarga(md.datos.fechaMaxima)}.</> : null}
      </p>
      <Bloque titulo="Cuenta de resultados de gestión" detalle={`1 enero – ${fechaLarga(fecha)} contra las mismas fechas de ${anio - 1}`}>
        <Leyenda actual={`${anio} por mes`} anterior={String(anio - 1)} />
        <Estado cargando={cuenta.cargando || md.cargando} error={cuenta.error ?? md.error}>
          {ytd ? (
            <div className={estilos.rejillaFinanzas}>
              {INDICADORES.map((ind) => {
                const actual = ind.valor(ytd, 'actual');
                const anterior = ind.valor(ytd, 'anterior');
                const serie = serieAnual(filasMes, anio, (f) => ind.valor(f.c, 'actual'));
                const serieAnt = serieAnual(filasMes, anio, (f) => ind.valor(f.c, 'anterior'));
                return (
                  <Tarjeta
                    key={ind.clave}
                    etiqueta={ind.nombre}
                    valor={ind.ratio ? formato.pct(actual) : formato.euros(actual)}
                    detalle={
                      <>
                        <Evol valor={ind.ratio ? puntos(actual, anterior) : evolucion(actual, anterior)} unidad={ind.ratio ? 'p.p.' : '%'} /> vs{' '}
                        {ind.ratio ? formato.pct(anterior) : formato.euros(anterior)} en {anio - 1}
                      </>
                    }
                  >
                    <LineaMensual
                      serie={{ actual: serie.actual, anterior: serieAnt.actual }}
                      titulo={`${ind.nombre} por mes, ${anio} frente a ${anio - 1}`}
                      formato={(v) => (ind.ratio ? formato.pct(v, 0) : formato.corto(v))}
                    />
                  </Tarjeta>
                );
              })}
            </div>
          ) : null}
        </Estado>
      </Bloque>
      <div className={estilos.dosColumnas}>
        <Bloque titulo="Periodos medios" detalle={`Doce meses cerrados antes de ${MESES_CORTOS[mesCorte - 1]} ${anio}, contra hace un año`}>
          <Estado cargando={pm.cargando} error={pm.error}>
            {pmActual && pmAnterior ? (
              <div className={estilos.tarjetas}>
                <TarjetaPM etiqueta="PM cobro B2B" actual={pmActual.cobro} anterior={pmAnterior.cobro} alReves />
                <TarjetaPM etiqueta="PMP producto" actual={pmActual.pagoProducto} anterior={pmAnterior.pagoProducto} />
                <TarjetaPM etiqueta="PMP servicios" actual={pmActual.pagoServicios} anterior={pmAnterior.pagoServicios} />
              </div>
            ) : null}
            <p className={estilos.nota}>Cómo se calculan: pestaña «Comprobaciones».</p>
          </Estado>
        </Bloque>
        <Bloque titulo="Deuda y caja" detalle={`A ${fechaLarga(fecha)} contra el 31/12/${anio - 1}`}>
          <Estado cargando={saldos.cargando} error={saldos.error}>
            {s ? (
              <div className={estilos.tarjetas}>
                <Tarjeta etiqueta="Deuda a LP" valor={formato.euros(s.deudaLP.actual)} detalle={<><Evol valor={evolucion(s.deudaLP.actual, s.deudaLP.anterior)} alReves /> vs {formato.euros(s.deudaLP.anterior)}</>} />
                <Tarjeta etiqueta="Deuda a CP" valor={formato.euros(s.deudaCP.actual)} detalle={<><Evol valor={evolucion(s.deudaCP.actual, s.deudaCP.anterior)} alReves /> vs {formato.euros(s.deudaCP.anterior)}</>} />
                <Tarjeta etiqueta="Caja" valor={formato.euros(s.caja.actual)} detalle={<><Evol valor={evolucion(s.caja.actual, s.caja.anterior)} /> vs {formato.euros(s.caja.anterior)}</>} />
              </div>
            ) : null}
            <p className={estilos.nota}>LP: cuentas 170 (entidades de crédito). CP: 520. Caja: 57. Detalle por cuenta en «Comprobaciones».</p>
          </Estado>
        </Bloque>
      </div>
    </>
  );
}

function TarjetaPM({ etiqueta, actual, anterior, alReves = false }: { etiqueta: string; actual: PeriodoMedio; anterior: PeriodoMedio; alReves?: boolean }) {
  const diferencia = actual.dias !== null && anterior.dias !== null ? Math.round(actual.dias) - Math.round(anterior.dias) : null;
  return (
    <Tarjeta
      etiqueta={etiqueta}
      valor={actual.dias === null ? '—' : `${formato.entero(actual.dias)} días`}
      detalle={<><Evol valor={diferencia} unidad="días" alReves={alReves} /> vs {formato.entero(anterior.dias)} días hace un año</>}
    />
  );
}

// ------------------------------------------------------------ comprobaciones

export function PaginaComprobaciones({ fecha }: { fecha: string }) {
  const { pm, saldos } = useDatosFinanzas(fecha);
  const filas = pm.datos?.[0] ?? [];
  const r = pm.datos ? periodosMedios(filas) : null;
  const s = saldos.datos ? saldosPorGrupo(saldos.datos) : null;
  return (
    <>
      <Bloque titulo="Periodos medios: detalle" detalle={`Doce meses cerrados antes de ${fechaLarga(fecha)}`}>
        <Estado cargando={pm.cargando} error={pm.error}>
          <div className={estilos.dosColumnas}>
            <div>
              <p className={estilos.formula}>PM cobro multimarca = saldo medio de clientes / (facturado con IVA, últimos 12 meses) × 365</p>
              <ul className={estilos.condiciones}>
                <li>Clientes multimarca: código de interlocutor que empieza por «M» (el modelo de Finanzas no tiene el tipo de cliente B2B)</li>
                <li>Sucursales 4, 5 y 6</li>
                <li>Cuentas de clientes 430 a 437, 490 y 493</li>
                <li>Facturado: facturas y abonos de cliente; el cargo en la 430 ya lleva el IVA</li>
                <li>Saldo de fin de mes, sin asientos de apertura ni de regularización</li>
              </ul>
            </div>
            <div>
              <p className={estilos.formula}>PMP producto = saldo medio de proveedores (400, 401) / (compras del grupo 60 + IVA) × 365</p>
              <p className={estilos.formula}>PMP servicios = saldo medio de acreedores (410, 411) / (compras del grupo 62 + IVA) × 365</p>
              <ul className={estilos.condiciones}>
                <li>IVA: {formato.pct(IVA, 0)} sobre las compras netas de cada grupo (el modelo no separa la parte sin IVA)</li>
                <li>Saldos acreedores en positivo</li>
              </ul>
            </div>
          </div>
          <div className={estilos.desplazable}>
            <table className={estilos.tabla}>
              <thead>
                <tr className={estilos.grupoCabecera}>
                  <th />
                  <th colSpan={2} className={estilos.inicioGrupo}>Cobro multimarca</th>
                  <th colSpan={2} className={estilos.inicioGrupo}>Pago producto</th>
                  <th colSpan={2} className={estilos.inicioGrupo}>Pago servicios</th>
                </tr>
                <tr>
                  <th scope="col">Mes</th>
                  <th scope="col" className={estilos.inicioGrupo}>Saldo clientes</th>
                  <th scope="col">Facturado + IVA</th>
                  <th scope="col" className={estilos.inicioGrupo}>Saldo proveedores</th>
                  <th scope="col">Compras grupo 60</th>
                  <th scope="col" className={estilos.inicioGrupo}>Saldo acreedores</th>
                  <th scope="col">Compras grupo 62</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f: FilaPeriodoMedio) => (
                  <tr key={`${f['Año']}-${f.Mes}`}>
                    <td>{MESES_CORTOS[f.Mes - 1]} {f['Año']}</td>
                    <td className={estilos.inicioGrupo}>{formato.euros(f.saldoClientes)}</td>
                    <td>{formato.euros(f.facturadoClientes)}</td>
                    <td className={estilos.inicioGrupo}>{formato.euros(f.saldoProveedores)}</td>
                    <td>{formato.euros(f.comprasProducto)}</td>
                    <td className={estilos.inicioGrupo}>{formato.euros(f.saldoAcreedores)}</td>
                    <td>{formato.euros(f.comprasServicios)}</td>
                  </tr>
                ))}
                {r ? (
                  <>
                    <tr className={estilos.filaTotal}>
                      <td>Saldo medio · total con IVA</td>
                      <td className={estilos.inicioGrupo}>{formato.euros(r.cobro.saldoMedio)}</td>
                      <td>{formato.euros(r.cobro.flujo)}</td>
                      <td className={estilos.inicioGrupo}>{formato.euros(r.pagoProducto.saldoMedio)}</td>
                      <td>{formato.euros(r.pagoProducto.flujo)}</td>
                      <td className={estilos.inicioGrupo}>{formato.euros(r.pagoServicios.saldoMedio)}</td>
                      <td>{formato.euros(r.pagoServicios.flujo)}</td>
                    </tr>
                    <tr className={estilos.filaTotal}>
                      <td>Periodo medio</td>
                      <td colSpan={2} className={estilos.inicioGrupo}>{formato.entero(r.cobro.dias)} días</td>
                      <td colSpan={2} className={estilos.inicioGrupo}>{formato.entero(r.pagoProducto.dias)} días</td>
                      <td colSpan={2} className={estilos.inicioGrupo}>{formato.entero(r.pagoServicios.dias)} días</td>
                    </tr>
                  </>
                ) : null}
              </tbody>
            </table>
          </div>
        </Estado>
      </Bloque>
      <Bloque titulo="Deuda y caja: cuenta a cuenta" detalle={`A ${fechaLarga(fecha)} y al 31/12/${Number(fecha.slice(0, 4)) - 1}`}>
        <Estado cargando={saldos.cargando} error={saldos.error}>
          {s ? <TablaSaldos s={s} /> : null}
        </Estado>
      </Bloque>
    </>
  );
}

function TablaSaldos({ s }: { s: ReturnType<typeof saldosPorGrupo> }) {
  const grupos = [
    { clave: 'deudaLP' as const, nombre: 'Deuda a LP (170)' },
    { clave: 'deudaCP' as const, nombre: 'Deuda a CP (520)' },
    { clave: 'caja' as const, nombre: 'Caja (57)' },
  ];
  return (
    <div className={estilos.desplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr>
            <th scope="col">Cuenta</th>
            <th scope="col">Saldo</th>
            <th scope="col">31/12 anterior</th>
            <th scope="col">Evol. %</th>
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <FilasGrupo key={g.clave} nombre={g.nombre} saldo={s[g.clave]} alReves={g.clave !== 'caja'} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilasGrupo({ nombre, saldo, alReves }: { nombre: string; saldo: ReturnType<typeof saldosPorGrupo>['caja']; alReves: boolean }) {
  return (
    <>
      <tr className={estilos.filaTotal}>
        <td>{nombre}</td>
        <td>{formato.euros(saldo.actual)}</td>
        <td>{formato.euros(saldo.anterior)}</td>
        <td><Evol valor={evolucion(saldo.actual, saldo.anterior)} alReves={alReves} /></td>
      </tr>
      {saldo.cuentas.map((c) => (
        <tr key={c.cuenta} className={estilos.filaHija}>
          <td>{c.cuenta}{c.nombre ? ` · ${c.nombre}` : ''}</td>
          <td>{formato.euros(c.actual)}</td>
          <td>{formato.euros(c.anterior)}</td>
          <td><Evol valor={evolucion(c.actual, c.anterior)} alReves={alReves} /></td>
        </tr>
      ))}
    </>
  );
}


