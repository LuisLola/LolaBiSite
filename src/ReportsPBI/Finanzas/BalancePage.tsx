/*
 * Finanzas · Balance: el balance de situación (modelo 4 del plan) y el
 * operativo (modelo 6) a una fecha, contra el cierre anterior, el mismo día del
 * año anterior o el cierre del mes anterior; cada línea se abre hasta la
 * cuenta, y abajo la evolución de cada bloque a fin de mes.
 * Sustituye las páginas «Balance» y «Balance Operativo».
 */
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CabeceraFija } from '../../ui/CabeceraFija';
import { FinanzasShell, useFinanzasPageAccess } from './FinanzasShell';
import { AvisoDatos, Tarjeta } from './FinanzasComun';
import { COLUMNA_NIVEL, useFinanzas, type EstadoBalance, type FilaBalance, type FilaBalanceMes, type MetadatosFinanzas } from './clienteFinanzas';
import {
  COMPARACIONES,
  buscar,
  fechaComparar,

  montarBalance,
  seriesGrupos,
  type Balance,
  type LadoBalance,
  type ModoComparar,
  type SerieGrupo,
} from './balanceFinanzas';
import { euros, eurosCortos, fecha, mensajeDe, nombreMes, pct, sobre, variacion } from './cuentaFinanzas';
import estilos from './Finanzas.module.css';

const RUTA = '/finanzas/balance';

export function BalancePage() {
  const acceso = useFinanzasPageAccess(RUTA);
  return (
    <FinanzasShell>
      {acceso.cargando ? <p className={estilos.cargando}>Comprobando acceso…</p> : null}
      {!acceso.cargando && !acceso.permitido ? <div className={estilos.error}>No tienes acceso a este panel.</div> : null}
      {!acceso.cargando && acceso.permitido ? <Contenido /> : null}
    </FinanzasShell>
  );
}

type Seleccion = { estado: EstadoBalance; fecha: string; modo: ModoComparar; comparar: string };

function useSeleccion(md: MetadatosFinanzas | null): [Seleccion | null, (c: Partial<Omit<Seleccion, 'comparar'>>) => void] {
  const [params, setParams] = useSearchParams();
  const seleccion = useMemo<Seleccion | null>(() => {
    if (!md) return null;
    const estado: EstadoBalance = params.get('estado') === 'operativo' ? 'operativo' : 'balance';
    const pedida = params.get('fecha');
    const dia = pedida && /^\d{4}-\d{2}-\d{2}$/u.test(pedida) && pedida <= md.fechaMaxima && pedida >= md.fechaMinima ? pedida : md.fechaMaxima;
    const modo = (['cierre', 'anio', 'mes'] as const).find((m) => m === params.get('comparar')) ?? 'cierre';
    return { estado, fecha: dia, modo, comparar: fechaComparar(modo, dia) };
  }, [md, params]);
  const cambiar = (c: Partial<Omit<Seleccion, 'comparar'>>) => {
    if (!seleccion || !md) return;
    const s = { ...seleccion, ...c };
    const nuevo = new URLSearchParams();
    if (s.estado !== 'balance') nuevo.set('estado', s.estado);
    if (s.fecha !== md.fechaMaxima) nuevo.set('fecha', s.fecha);
    if (s.modo !== 'cierre') nuevo.set('comparar', s.modo);
    setParams(nuevo, { replace: true });
  };
  return [seleccion, cambiar];
}

function Contenido() {
  const api = useFinanzas();
  const [md, setMd] = useState<MetadatosFinanzas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, cambiar] = useSeleccion(md);
  const [filas, setFilas] = useState<FilaBalance[] | null>(null);
  const [meses, setMeses] = useState<FilaBalanceMes[] | null>(null);

  useEffect(() => {
    let vivo = true;
    void api.metadatos().then((m) => { if (vivo) setMd(m); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo leer el modelo de finanzas.')); });
    return () => { vivo = false; };
  }, [api]);

  const firma = JSON.stringify(seleccion);
  useEffect(() => {
    if (!seleccion) return undefined;
    let vivo = true;
    setError(null);
    setFilas(null);
    setMeses(null);
    const fallo = (e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar el balance.')); };
    void api.balance(seleccion.estado, seleccion.fecha, seleccion.comparar).then((f) => { if (vivo) setFilas(f); }).catch(fallo);
    const [a, m] = seleccion.fecha.split('-').map(Number) as [number, number];
    const desde = new Date(Date.UTC(a - 1, m - 1, 1)).toISOString().slice(0, 10);
    void api.balanceMeses(seleccion.estado, desde < (md?.fechaMinima ?? '') ? md!.fechaMinima : desde, seleccion.fecha).then((f) => { if (vivo) setMeses(f); }).catch(fallo);
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const ordenes = useMemo(() => new Map((seleccion && md ? md.balances[seleccion.estado].lineas : []).map((l) => [l.nombre, l.orden])), [md, seleccion]);
  const balance = useMemo(() => (seleccion && filas ? montarBalance(seleccion.estado, filas, ordenes) : null), [seleccion, filas, ordenes]);
  const modo = COMPARACIONES.find((c) => c.id === seleccion?.modo);

  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Finanzas · {seleccion && md ? md.balances[seleccion.estado].nombre.toLowerCase() : 'balance'}</span>
            <h1>¿Cómo está el balance?</h1>
          </div>
          <p className={estilos.periodo}>
            <strong>{seleccion ? `A ${fecha(seleccion.fecha)}` : '…'}</strong>
            <span>{seleccion ? `frente al ${fecha(seleccion.comparar)} (${modo?.etiqueta.toLowerCase()})` : ''}</span>
          </p>
        </header>
        {md && seleccion ? (
          <div className={estilos.barra}>
            <div className={estilos.segmentado} role="group" aria-label="Balance">
              {(['balance', 'operativo'] as const).map((e) => (
                <button key={e} type="button" aria-pressed={seleccion.estado === e} className={seleccion.estado === e ? estilos.segmentoActivo : ''} onClick={() => cambiar({ estado: e })}>
                  {e === 'balance' ? 'De situación' : 'Operativo'}
                </button>
              ))}
            </div>
            <label className={estilos.campoFecha}>
              <span className={estilos.etiquetaCampo}>Saldos a</span>
              <input type="date" value={seleccion.fecha} min={md.fechaMinima} max={md.fechaMaxima} onChange={(e) => e.target.value && cambiar({ fecha: e.target.value })} />
            </label>
            <div className={estilos.periodos} role="group" aria-label="Comparar con">
              <span className={estilos.etiquetaCampo}>Comparar con</span>
              {COMPARACIONES.map((c) => (
                <button key={c.id} type="button" aria-pressed={seleccion.modo === c.id} className={`${estilos.chip} ${seleccion.modo === c.id ? estilos.chipActivo : ''}`} onClick={() => cambiar({ modo: c.id })}>
                  {c.etiqueta}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </CabeceraFija>

      {error ? <div className={estilos.error} role="alert">{error}</div> : null}
      <AvisoDatos md={md} />

      {seleccion ? <Tarjetas balance={balance} estado={seleccion.estado} /> : null}

      {seleccion ? (
        <div className={estilos.dosColumnasBalance}>
          {[0, 1].map((i) => (
            <TablaLado key={`${firma}-${i}`} lado={balance?.lados[i as 0 | 1] ?? null} seleccion={seleccion} />
          ))}
        </div>
      ) : null}
      {balance && Math.abs(balance.descuadre) >= 1 ? (
        <p className={estilos.pie}>
          Diferencia entre los dos lados: <strong>{euros(balance.descuadre)}</strong>. Son apuntes en cuentas que el plan de este balance no clasifica.
        </p>
      ) : null}

      {seleccion ? <Evolucion meses={meses} estado={seleccion.estado} /> : null}

      <p className={estilos.pie}>
        Saldos acumulados desde el primer apunte ({md ? fecha(md.fechaMinima) : '…'}), sin los asientos de apertura y de cierre: el resultado del ejercicio es lo que aún no se ha
        repartido (si el año anterior no está cerrado, incluye también el suyo).
      </p>
    </div>
  );
}

// --------------------------------------------------------------- tarjetas

function Tarjetas({ balance, estado }: { balance: Balance | null; estado: EstadoBalance }) {
  const [a, b] = balance?.lados ?? [null, null];
  if (estado === 'operativo') {
    const grupos = [...(a?.grupos ?? []), ...(b?.grupos ?? [])];
    return (
      <section className={estilos.tarjetas} aria-label="Resumen del balance">
        <Tarjeta principal etiqueta="Capital empleado" valor={balance ? a!.actual : undefined} anterior={a?.anterior ?? null} />
        {(balance ? grupos : [1, 2, 3, 4].map((n) => ({ nombre: String(n), actual: undefined, anterior: null }))).map((g) => (
          <Tarjeta
            key={g.nombre}
            etiqueta={balance ? capitalizar(g.nombre) : '…'}
            valor={g.actual}
            anterior={g.anterior}
            alReves={/deuda|pasivo/iu.test(g.nombre)}
            detalle={balance && a ? `${pct(sobre(g.actual ?? null, a.actual))} del capital empleado` : undefined}
          />
        ))}
      </section>
    );
  }
  const linea = (lado: LadoBalance | null, grupo: string, linea: string) => buscar(buscar(lado?.grupos ?? [], grupo)?.lineas ?? [], linea);
  const pn = buscar(b?.grupos ?? [], 'patrimonio neto');
  const ac = buscar(a?.grupos ?? [], 'activo corriente');
  const pc = buscar(b?.grupos ?? [], 'pasivo corriente');
  const existencias = linea(a, 'activo corriente', 'existencias');
  const caja = linea(a, 'activo corriente', 'efectivo');
  const deudas = (b?.grupos ?? []).flatMap((g) => g.lineas).filter((l) => /^[IVX]+\.\s*deudas/iu.test(l.nombre));
  const deuda = (k: 'actual' | 'anterior') => deudas.reduce((t, l) => t + (l[k] ?? 0), 0) - (caja?.[k] ?? 0);
  const fm = (k: 'actual' | 'anterior') => (ac && pc ? (ac[k] ?? 0) - (pc[k] ?? 0) : null);
  const v = (x: number | null | undefined) => (balance ? x ?? null : undefined);
  const conAnterior = a?.anterior !== null;
  return (
    <section className={estilos.tarjetas} aria-label="Resumen del balance">
      <Tarjeta principal etiqueta="Total activo" valor={v(a?.actual)} anterior={conAnterior ? a?.anterior ?? null : undefined} />
      <Tarjeta etiqueta="Patrimonio neto" valor={v(pn?.actual)} anterior={pn?.anterior ?? null} detalle={a ? `${pct(sobre(pn?.actual ?? null, a.actual))} del activo` : undefined} />
      <Tarjeta etiqueta="Fondo de maniobra" valor={v(fm('actual'))} anterior={fm('anterior')} titulo="Activo corriente − pasivo corriente" detalle={ac && pc ? `Liquidez ${(ac.actual / (pc.actual || 1)).toLocaleString('es-ES', { maximumFractionDigits: 2 })}` : undefined} />
      <Tarjeta etiqueta="Existencias" valor={v(existencias?.actual)} anterior={existencias?.anterior ?? null} alReves />
      <Tarjeta etiqueta="Deuda financiera neta" valor={v(balance ? deuda('actual') : null)} anterior={balance && conAnterior ? deuda('anterior') : null} alReves titulo="Deudas a largo y corto plazo (también con el grupo) menos el efectivo" detalle={caja ? `Tesorería ${eurosCortos(caja.actual)}` : undefined} />
    </section>
  );
}

function capitalizar(t: string): string {
  const s = t.replace(/^[A-Z]\)\s*/u, '').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ------------------------------------------------------------------ tabla

type Detalle = { cargando: boolean; filas: FilaBalance[]; error?: string };

function TablaLado({ lado, seleccion }: { lado: LadoBalance | null; seleccion: Seleccion }) {
  const api = useFinanzas();
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [detalles, setDetalles] = useState<Record<string, Detalle>>({});

  const alternar = (clave: string, n3: string, n4?: string) => {
    const siguiente = new Set(abiertos);
    if (siguiente.has(clave)) siguiente.delete(clave);
    else {
      siguiente.add(clave);
      if (!detalles[clave]) {
        setDetalles((d) => ({ ...d, [clave]: { cargando: true, filas: [] } }));
        api.balance(seleccion.estado, seleccion.fecha, seleccion.comparar, n3, n4)
          .then((filas) => setDetalles((d) => ({ ...d, [clave]: { cargando: false, filas: [...filas].sort((x, y) => (x.orden ?? 0) - (y.orden ?? 0)) } })))
          .catch((e: unknown) => setDetalles((d) => ({ ...d, [clave]: { cargando: false, filas: [], error: mensajeDe(e, 'No se pudo abrir.') } })));
      }
    }
    setAbiertos(siguiente);
  };

  const celdas = (actual: number | null, anterior: number | null) => {
    const dif = actual !== null && anterior !== null ? actual - anterior : null;
    const v = variacion(actual, anterior);
    return (
      <>
        <td>{euros(actual)}</td>
        <td className={estilos.suave}>{euros(anterior)}</td>
        <td title={[v === null ? '' : `Variación ${pct(v)}`, lado ? `${pct(sobre(actual, lado.actual))} del total` : ''].filter(Boolean).join(' · ')}>
          {dif === null || Math.abs(dif) < 0.5 ? '—' : `${dif > 0 ? '+' : ''}${euros(dif)}`}
        </td>
      </>
    );
  };

  const detalle = (clave: string, nivel: 4 | 5, n3: string, signo: number): ReactNode[] => {
    if (!abiertos.has(clave)) return [];
    const d = detalles[clave];
    if (!d || d.cargando) return [<tr key={`${clave}·c`}><td colSpan={4} className={estilos.cargandoFila}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</td></tr>];
    if (d.error) return [<tr key={`${clave}·e`}><td colSpan={4} className={estilos.malo}>{d.error}</td></tr>];
    return d.filas
      .filter((f) => Math.abs(f.actual ?? 0) >= 0.5 || Math.abs(f.anterior ?? 0) >= 0.5)
      .flatMap((f) => {
        const nombre = String(f[COLUMNA_NIVEL[nivel]] ?? '(sin nombre)');
        const hija = `${clave}›${nombre}`;
        const abierta = abiertos.has(hija);
        return [
          <tr key={hija} className={nivel === 4 ? estilos.nivel4 : estilos.nivel5}>
            <th scope="row" title={nombre}>
              {nivel === 4 ? (
                <button type="button" className={estilos.desplegar} aria-expanded={abierta} onClick={() => alternar(hija, n3, nombre)}>
                  {abierta ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                  {nombre}
                </button>
              ) : <span>{nombre}</span>}
            </th>
            {celdas((f.actual ?? 0) * signo, f.anterior === undefined ? null : (f.anterior ?? 0) * signo)}
          </tr>,
          ...(nivel === 4 ? detalle(hija, 5, n3, signo) : []),
        ];
      });
  };

  const signo = lado?.clave === 'B' ? -1 : 1;
  return (
    <section className={estilos.panel} aria-label={lado?.titulo ?? 'Balance'}>
      <div className={estilos.tablaBalance}>
        <table className={`${estilos.tabla} ${estilos.tablaLado}`}>
          <thead>
            <tr>
              <th scope="col">{lado?.titulo ?? '…'}</th>
              <th scope="col">Saldo</th>
              <th scope="col">Comparado</th>
              <th scope="col">Variación</th>
            </tr>
          </thead>
          <tbody>
            {!lado ? (
              <tr><td colSpan={4} className={estilos.cargandoFila}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Consultando…</td></tr>
            ) : (
              lado.grupos.flatMap((g) => [
                <tr key={`g·${g.nombre}`} className={estilos.subtotal}>
                  <th scope="row">{g.nombre}</th>
                  {celdas(g.actual, g.anterior)}
                </tr>,
                ...g.lineas.flatMap((l) => {
                  const clave = l.nombre;
                  const abierta = abiertos.has(clave);
                  return [
                    <tr key={clave} className={estilos.seccion}>
                      <th scope="row" title={l.nombre}>
                        <button type="button" className={estilos.desplegar} aria-expanded={abierta} onClick={() => alternar(clave, l.nombre)}>
                          {abierta ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                          {l.nombre}
                        </button>
                      </th>
                      {celdas(l.actual, l.anterior)}
                    </tr>,
                    ...detalle(clave, 4, l.nombre, signo),
                  ];
                }),
              ])
            )}
          </tbody>
          {lado ? (
            <tfoot>
              <tr>
                <th scope="row">Total {lado.titulo.toLowerCase()}</th>
                {celdas(lado.actual, lado.anterior)}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </section>
  );
}

// -------------------------------------------------------------- evolución

function Evolucion({ meses, estado }: { meses: FilaBalanceMes[] | null; estado: EstadoBalance }) {
  const series = useMemo(() => (meses ? seriesGrupos(estado, meses) : null), [meses, estado]);
  return (
    <section className={estilos.panel} aria-label="Evolución a fin de mes">
      <div className={estilos.panelCabecera}>
        <div>
          <h2>Mes a mes</h2>
          <span>Saldo de cada bloque al cierre de cada mes de los últimos doce.</span>
        </div>
      </div>
      <div className={estilos.panelCuerpo}>
        {!series ? (
          <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Consultando…</p>
        ) : (
          <div className={estilos.miniaturas}>
            {series.map((s) => <Miniatura key={s.nombre} serie={s} />)}
          </div>
        )}
      </div>
    </section>
  );
}

function Miniatura({ serie }: { serie: SerieGrupo }) {
  const [encima, setEncima] = useState<number | null>(null);
  const puntos = serie.puntos;
  const ultimo = puntos[puntos.length - 1];
  const primero = puntos[0];
  const max = Math.max(0, ...puntos.map((p) => p.saldo));
  const min = Math.min(0, ...puntos.map((p) => p.saldo));
  const rango = max - min || 1;
  const ancho = 240;
  const alto = 72;
  const paso = ancho / Math.max(1, puntos.length);
  const y = (v: number) => 4 + ((max - v) / rango) * (alto - 8);
  const sel = encima === null ? ultimo : puntos[encima];
  const deuda = /deuda|pasivo/iu.test(serie.nombre);
  return (
    <div className={estilos.miniatura} onMouseLeave={() => setEncima(null)}>
      <span className={estilos.tarjetaEtiqueta}>{capitalizar(serie.nombre)}</span>
      <strong className={estilos.miniaturaValor}>{eurosCortos(sel?.saldo)}</strong>
      <span className={estilos.tarjetaDetalle}>
        {sel ? (encima === null ? `a ${nombreMes(sel.anio, sel.mes, true)}` : nombreMes(sel.anio, sel.mes, true)) : ''}
        {encima === null && primero && ultimo && primero !== ultimo ? (
          <>
            {' · '}
            <span className={(ultimo.saldo - primero.saldo >= 0) !== deuda ? estilos.bueno : estilos.malo}>
              {ultimo.saldo - primero.saldo >= 0 ? '+' : ''}{eurosCortos(ultimo.saldo - primero.saldo)}
            </span>{' '}
            en el año
          </>
        ) : null}
      </span>
      <svg viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={`${serie.nombre} a fin de mes`}>
        <line x1={0} x2={ancho} y1={y(0)} y2={y(0)} className={estilos.cero} />
        {puntos.map((p, i) => {
          const y0 = y(0);
          const y1 = y(p.saldo);
          return (
            <g key={`${p.anio}-${p.mes}`}>
              <rect
                x={i * paso + paso * 0.18}
                y={Math.min(y0, y1)}
                width={paso * 0.64}
                height={Math.max(1, Math.abs(y1 - y0))}
                rx={2}
                className={i === (encima ?? puntos.length - 1) ? estilos.barraActual : estilos.barraSuave}
              />
              <rect x={i * paso} y={0} width={paso} height={alto} fill="transparent" onMouseEnter={() => setEncima(i)} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
