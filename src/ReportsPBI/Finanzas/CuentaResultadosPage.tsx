/*
 * Finanzas · Cuenta de resultados: la PyG legal (modelo 5 del plan) y la de
 * gestión (modelo 7) del periodo elegido contra las mismas fechas del año
 * anterior, con el detalle por cuenta, la evolución por meses y el reparto por
 * canal. Sustituye las páginas «Pérdida y Ganancias» y «PyG Gestión».
 */
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CabeceraFija } from '../../ui/CabeceraFija';
import { FinanzasShell, useFinanzasPageAccess } from './FinanzasShell';
import {
  COLUMNA_NIVEL,
  COLUMNA_POR,
  useFinanzas,
  type ConsultaFinanzas,
  type EstadoFinanzas,
  type FilaCuenta,
  type MetadatosFinanzas,
} from './clienteFinanzas';
import {
  PERIODOS,
  cuentasPor,
  euros,
  eurosCortos,
  fecha,
  mensajeDe,
  montarCuenta,
  nombreMes,
  pct,
  rangoPeriodo,
  sobre,
  variacion,
  type Cuenta,
  type LineaCuenta,
  type Periodo,
} from './cuentaFinanzas';
import estilos from './Finanzas.module.css';

const RUTA = '/finanzas/resultados';

export function CuentaResultadosPage() {
  const acceso = useFinanzasPageAccess(RUTA);
  return (
    <FinanzasShell>
      {acceso.cargando ? <p className={estilos.cargando}>Comprobando acceso…</p> : null}
      {!acceso.cargando && !acceso.permitido ? <div className={estilos.error}>No tienes acceso a este panel.</div> : null}
      {!acceso.cargando && acceso.permitido ? <Contenido /> : null}
    </FinanzasShell>
  );
}

// ----------------------------------------------------------------- estado

type Seleccion = {
  estado: EstadoFinanzas;
  periodo: Periodo;
  desde: string;
  hasta: string;
  canal: string;
  centro: string;
  /** Solo cuenta en gestión: false = con interco y CTL099. */
  todo: boolean;
};

function useSeleccion(md: MetadatosFinanzas | null): [Seleccion | null, (cambio: Partial<Seleccion>) => void] {
  const [params, setParams] = useSearchParams();
  const seleccion = useMemo<Seleccion | null>(() => {
    if (!md) return null;
    const estado: EstadoFinanzas = params.get('estado') === 'gestion' ? 'gestion' : 'pyg';
    const periodo = (params.get('periodo') as Periodo | null) ?? 'anio';
    const libre = periodo === 'libre' && params.get('desde') && params.get('hasta');
    const rango = libre
      ? { desde: params.get('desde')!, hasta: params.get('hasta')! }
      : rangoPeriodo(periodo === 'libre' ? 'anio' : periodo, md.fechaMaxima);
    return {
      estado,
      periodo: libre ? 'libre' : periodo === 'libre' ? 'anio' : periodo,
      ...rango,
      canal: params.get('canal') ?? '',
      centro: params.get('centro') ?? '',
      todo: params.get('todo') === '1',
    };
  }, [md, params]);

  const cambiar = (cambio: Partial<Seleccion>) => {
    if (!seleccion) return;
    const s = { ...seleccion, ...cambio };
    const nuevo = new URLSearchParams();
    if (s.estado !== 'pyg') nuevo.set('estado', s.estado);
    if (s.periodo !== 'anio') nuevo.set('periodo', s.periodo);
    if (s.periodo === 'libre') {
      nuevo.set('desde', s.desde);
      nuevo.set('hasta', s.hasta);
    }
    if (s.canal) nuevo.set('canal', s.canal);
    if (s.centro) nuevo.set('centro', s.centro);
    if (s.todo) nuevo.set('todo', '1');
    setParams(nuevo, { replace: true });
  };
  return [seleccion, cambiar];
}

function consultaDe(s: Seleccion): ConsultaFinanzas {
  return {
    estado: s.estado,
    desde: s.desde,
    hasta: s.hasta,
    filtros: { ...(s.canal ? { canal: [s.canal] } : {}), ...(s.centro ? { centro: [s.centro] } : {}) },
    ...(s.estado === 'gestion' && s.todo ? { gestion: false } : {}),
  };
}

function haceDias(iso: string): number {
  return Math.floor((Date.now() - new Date(`${iso.slice(0, 10)}T00:00:00`).getTime()) / 86_400_000);
}

// --------------------------------------------------------------- contenido

function Contenido() {
  const api = useFinanzas();
  const [md, setMd] = useState<MetadatosFinanzas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, cambiar] = useSeleccion(md);
  const [secciones, setSecciones] = useState<FilaCuenta[] | null>(null);
  const [meses, setMeses] = useState<FilaCuenta[] | null>(null);
  const [canales, setCanales] = useState<FilaCuenta[] | null>(null);

  useEffect(() => {
    let vivo = true;
    void api.metadatos().then((m) => { if (vivo) setMd(m); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo leer el modelo de finanzas.')); });
    return () => { vivo = false; };
  }, [api]);

  const consulta = useMemo(() => (seleccion ? consultaDe(seleccion) : null), [seleccion]);
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    if (!consulta) return undefined;
    let vivo = true;
    setError(null);
    setSecciones(null);
    setMeses(null);
    setCanales(null);
    const fallo = (e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar la cuenta de resultados.')); };
    void api.secciones(consulta).then((f) => { if (vivo) setSecciones(f); }).catch(fallo);
    void api.secciones(consulta, 'mes').then((f) => { if (vivo) setMeses(f); }).catch(fallo);
    void api.secciones(consulta, 'canal').then((f) => { if (vivo) setCanales(f); }).catch(fallo);
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const estado = md && seleccion ? md.estados[seleccion.estado] : null;
  const cuenta = useMemo(() => (estado && secciones ? montarCuenta(estado, secciones) : null), [estado, secciones]);
  const antiguedad = md ? haceDias(md.fechaMaxima) : 0;

  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Finanzas · {estado?.nombre.toLowerCase() ?? 'cuenta de resultados'}</span>
            <h1>¿Cómo va la cuenta de resultados?</h1>
          </div>
          <p className={estilos.periodo}>
            <strong>{seleccion ? `${fecha(seleccion.desde)} – ${fecha(seleccion.hasta)}` : '…'}</strong>
            <span>frente a las mismas fechas del año anterior</span>
          </p>
        </header>
        {md && seleccion ? <Barra md={md} s={seleccion} cambiar={cambiar} /> : null}
      </CabeceraFija>

      {error ? <div className={estilos.error} role="alert">{error}</div> : null}
      {md && antiguedad > 31 ? (
        <div className={estilos.aviso} role="note">
          Los apuntes llegan hasta el <strong>{fecha(md.fechaMaxima)}</strong> (hace {antiguedad} días): lo posterior aún no está en el modelo.
        </div>
      ) : null}

      <Tarjetas cuenta={cuenta} estado={seleccion?.estado ?? 'pyg'} />

      <TablaCuenta cuenta={cuenta} consulta={consulta} />

      <div className={estilos.dosColumnas}>
        {estado && seleccion ? <Evolucion filas={meses} estadoMd={estado} /> : null}
        {estado && md ? <PorCanal filas={canales} estadoMd={estado} md={md} /> : null}
      </div>

      {md && seleccion ? (
        <p className={estilos.pie}>
          Sin la apertura ni la regularización de cierre (tipos {md.tiposFuera.join(' y ')}).
          {seleccion.estado === 'gestion' && !seleccion.todo
            ? ` Gestión: sin canal en blanco ni ${(md.gestionFuera.canal ?? []).filter(Boolean).join(', ')} y sin centro en blanco ni ${(md.gestionFuera.centro ?? []).filter(Boolean).join(', ')}.`
            : ''}
          {' '}Modelo {md.modelo} · {md.apuntes?.toLocaleString('es-ES')} apuntes desde {fecha(md.fechaMinima)}.
        </p>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ barra

function Barra({ md, s, cambiar }: { md: MetadatosFinanzas; s: Seleccion; cambiar: (c: Partial<Seleccion>) => void }) {
  const canales = md.opcionesFiltros.canal ?? [];
  const centros = md.opcionesFiltros.centro ?? [];
  return (
    <div className={estilos.barra}>
      <div className={estilos.segmentado} role="group" aria-label="Cuenta">
        {(['pyg', 'gestion'] as const).map((e) => (
          <button key={e} type="button" aria-pressed={s.estado === e} className={s.estado === e ? estilos.segmentoActivo : ''} onClick={() => cambiar({ estado: e })}>
            {e === 'pyg' ? 'PyG legal' : 'Gestión'}
          </button>
        ))}
      </div>
      <div className={estilos.periodos} role="group" aria-label="Periodo">
        {PERIODOS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={s.periodo === p.id}
            className={`${estilos.chip} ${s.periodo === p.id ? estilos.chipActivo : ''}`}
            onClick={() => cambiar({ periodo: p.id })}
          >
            {p.etiqueta}
          </button>
        ))}
        <label className={estilos.campoFecha}>
          <span className={estilos.oculto}>Desde</span>
          <input type="date" value={s.desde} min={md.fechaMinima} max={s.hasta} onChange={(e) => e.target.value && cambiar({ periodo: 'libre', desde: e.target.value })} />
        </label>
        <span className={estilos.suave}>–</span>
        <label className={estilos.campoFecha}>
          <span className={estilos.oculto}>Hasta</span>
          <input type="date" value={s.hasta} min={s.desde} max={md.fechaMaxima} onChange={(e) => e.target.value && cambiar({ periodo: 'libre', hasta: e.target.value })} />
        </label>
      </div>
      <div className={estilos.selectores}>
        <label>
          <span>Canal</span>
          <select value={s.canal} onChange={(e) => cambiar({ canal: e.target.value })}>
            <option value="">Todos</option>
            {canales.filter((c) => c.valor).map((c) => (
              <option key={c.valor} value={c.valor}>{c.nombre && c.nombre !== c.valor ? `${c.nombre} (${c.valor})` : c.valor}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Centro</span>
          <select value={s.centro} onChange={(e) => cambiar({ centro: e.target.value })}>
            <option value="">Todos</option>
            {centros.filter((c) => c.valor).map((c) => (
              <option key={c.valor} value={c.valor}>{c.nombre ? `${c.valor} · ${c.nombre}` : c.valor}</option>
            ))}
          </select>
        </label>
        {s.estado === 'gestion' ? (
          <label className={estilos.casilla} title="La página de gestión de Power BI quita el canal en blanco e INT (interco) y el centro en blanco y CTL099">
            <input type="checkbox" checked={!s.todo} onChange={(e) => cambiar({ todo: !e.target.checked })} />
            <span>Sin interco ni sin asignar</span>
          </label>
        ) : null}
      </div>
    </div>
  );
}

// --------------------------------------------------------------- tarjetas

function Delta({ actual, anterior, sufijo = '' }: { actual: number | null; anterior: number | null; sufijo?: string }) {
  const v = variacion(actual, anterior);
  if (v === null) return <span className={estilos.suave}>sin año anterior</span>;
  return (
    <span className={v >= 0 ? estilos.bueno : estilos.malo}>
      {v >= 0 ? '▲' : '▼'} {pct(Math.abs(v))}
      {sufijo}
    </span>
  );
}

function Tarjetas({ cuenta, estado }: { cuenta: Cuenta | null; estado: EstadoFinanzas }) {
  const claves = estado === 'pyg' ? ['A', 'C', 'D'] : ['MB', 'TG', 'RG'];
  const base = cuenta?.base ?? null;
  const fichas: { linea: LineaCuenta | null; etiqueta: string; principal?: boolean }[] = [
    { linea: base, etiqueta: estado === 'pyg' ? 'Cifra de negocios' : 'Ventas', principal: true },
    ...claves.map((k) => ({ linea: cuenta?.subtotales[k] ?? null, etiqueta: etiquetaCorta(cuenta?.subtotales[k]?.nombre ?? k) })),
  ];
  return (
    <section className={estilos.tarjetas} aria-label="Resumen de la cuenta">
      {fichas.map(({ linea, etiqueta, principal }) => (
        <div key={etiqueta} className={`${estilos.tarjeta} ${principal ? estilos.tarjetaPrincipal : ''}`}>
          <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
          <strong className={linea && (linea.actual ?? 0) < 0 && !principal ? estilos.negativoValor : undefined}>{cuenta ? eurosCortos(linea?.actual) : '…'}</strong>
          <span className={estilos.tarjetaDetalle}>
            {cuenta && linea ? (
              <>
                <Delta actual={linea.actual} anterior={linea.anterior} /> <span className={estilos.suave}>vs {eurosCortos(linea.anterior)}</span>
              </>
            ) : null}
          </span>
          {cuenta && linea && !principal ? (
            <span className={estilos.tarjetaDetalle}>{pct(sobre(linea.actual, base?.actual ?? null))} s/ ventas</span>
          ) : null}
        </div>
      ))}
    </section>
  );
}

/** Para cabeceras estrechas: «Rdo. de explotación». */
function etiquetaColumna(nombre: string): string {
  return etiquetaCorta(nombre).replace(/^Resultado\s+/u, 'Rdo. ').replace(/^Total gastos de explotación$/u, 'Gastos');
}

/** «A) RESULTADO DE EXPLOTACIÓN» → «Resultado de explotación». */
function etiquetaCorta(nombre: string): string {
  const sin = nombre.replace(/^[A-Z]\)\s*/u, '').replace(/\s*\(.*\)$/u, '').toLowerCase();
  return sin.charAt(0).toUpperCase() + sin.slice(1);
}

// ------------------------------------------------------------------ tabla

type Detalle = { cargando: boolean; filas: FilaCuenta[]; error?: string };

function TablaCuenta({ cuenta, consulta }: { cuenta: Cuenta | null; consulta: ConsultaFinanzas | null }) {
  const api = useFinanzas();
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [detalles, setDetalles] = useState<Record<string, Detalle>>({});
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    setAbiertos(new Set());
    setDetalles({});
  }, [firma]);

  const base = cuenta?.base?.actual ?? null;
  const baseAnterior = cuenta?.base?.anterior ?? null;

  const alternar = (clave: string, n3: string, n4?: string) => {
    const siguiente = new Set(abiertos);
    if (siguiente.has(clave)) {
      siguiente.delete(clave);
    } else {
      siguiente.add(clave);
      if (!detalles[clave] && consulta) {
        setDetalles((d) => ({ ...d, [clave]: { cargando: true, filas: [] } }));
        api.detalle(consulta, n3, n4)
          .then((filas) => setDetalles((d) => ({ ...d, [clave]: { cargando: false, filas: [...filas].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)) } })))
          .catch((e: unknown) => setDetalles((d) => ({ ...d, [clave]: { cargando: false, filas: [], error: mensajeDe(e, 'No se pudo abrir.') } })));
      }
    }
    setAbiertos(siguiente);
  };

  const celdas = (actual: number | null, anterior: number | null) => {
    const v = variacion(actual, anterior);
    const dif = actual !== null && anterior !== null ? actual - anterior : actual ?? (anterior === null ? null : -anterior);
    return (
      <>
        <td>{euros(actual)}</td>
        <td className={estilos.suave}>{euros(anterior)}</td>
        <td className={dif === null || dif === 0 ? '' : dif > 0 ? estilos.bueno : estilos.malo}>{dif === null ? '—' : `${dif > 0 ? '+' : ''}${euros(dif)}`}</td>
        <td className={v === null ? estilos.suave : v >= 0 ? estilos.bueno : estilos.malo}>{v === null ? '—' : `${v > 0 ? '+' : ''}${pct(v)}`}</td>
        <td>{pct(sobre(actual, base))}</td>
        <td className={estilos.suave}>{pct(sobre(anterior, baseAnterior))}</td>
      </>
    );
  };

  const filasDetalle = (clave: string, nivel: 4 | 5, n3: string): ReactNode[] => {
    if (!abiertos.has(clave)) return [];
    const d = detalles[clave];
    if (!d || d.cargando) {
      return [<tr key={`${clave}·c`}><td colSpan={7} className={estilos.cargandoFila}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</td></tr>];
    }
    if (d.error) return [<tr key={`${clave}·e`}><td colSpan={7} className={estilos.malo}>{d.error}</td></tr>];
    return d.filas.flatMap((f) => {
      const nombre = String(f[COLUMNA_NIVEL[nivel]] ?? '(sin nombre)');
      const hija = `${clave}›${nombre}`;
      const abierta = abiertos.has(hija);
      return [
        <tr key={hija} className={nivel === 4 ? estilos.nivel4 : estilos.nivel5}>
          <th scope="row">
            {nivel === 4 ? (
              <button type="button" className={estilos.desplegar} aria-expanded={abierta} onClick={() => alternar(hija, n3, nombre)}>
                {abierta ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                {nombre}
              </button>
            ) : (
              <span>{nombre}</span>
            )}
          </th>
          {celdas(f.actual, f.anterior)}
        </tr>,
        ...(nivel === 4 ? filasDetalle(hija, 5, n3) : []),
      ];
    });
  };

  return (
    <section className={estilos.panel} aria-label="Cuenta de resultados">
      <div className={estilos.panelCabecera}>
        <div>
          <h2>Cuenta de resultados</h2>
          <span>Abre una línea para ver sus grupos de cuentas y, dentro, cada cuenta.</span>
        </div>
      </div>
      <div className={estilos.tablaDesplazable}>
        <table className={estilos.tabla}>
          <thead>
            <tr>
              <th scope="col">Concepto</th>
              <th scope="col">Periodo</th>
              <th scope="col">Año anterior</th>
              <th scope="col">Variación</th>
              <th scope="col">Var. %</th>
              <th scope="col" title="Sobre la cifra de negocios / ventas del periodo">% s/ ventas</th>
              <th scope="col">% s/ ventas a. a.</th>
            </tr>
          </thead>
          <tbody>
            {!cuenta ? (
              <tr><td colSpan={7} className={estilos.cargandoFila}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Consultando…</td></tr>
            ) : cuenta.lineas.length === 0 ? (
              <tr><td colSpan={7} className={estilos.vacio}>Sin apuntes en el periodo con estos filtros.</td></tr>
            ) : (
              cuenta.lineas.flatMap((l) => {
                if (l.tipo === 'subtotal') {
                  return [
                    <tr key={`s·${l.clave}`} className={estilos.subtotal}>
                      <th scope="row">{l.nombre}</th>
                      {celdas(l.actual, l.anterior)}
                    </tr>,
                  ];
                }
                const clave = l.nombre;
                const abierta = abiertos.has(clave);
                return [
                  <tr key={clave} className={estilos.seccion}>
                    <th scope="row">
                      <button type="button" className={estilos.desplegar} aria-expanded={abierta} onClick={() => alternar(clave, l.nombre)}>
                        {abierta ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                        {l.nombre}
                      </button>
                    </th>
                    {celdas(l.actual, l.anterior)}
                  </tr>,
                  ...filasDetalle(clave, 4, l.nombre),
                ];
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// -------------------------------------------------------------- evolución

type Punto = { clave: number; anio: number; mes: number; actual: number | null; anterior: number | null };

function Evolucion({ filas, estadoMd }: { filas: FilaCuenta[] | null; estadoMd: MetadatosFinanzas['estados'][EstadoFinanzas] }) {
  const opciones = useMemo(
    () => [{ clave: 'base', nombre: 'Ventas' }, ...estadoMd.subtotales.map((s) => ({ clave: s.clave, nombre: etiquetaCorta(s.nombre) }))],
    [estadoMd],
  );
  const [medida, setMedida] = useState('base');
  const [encima, setEncima] = useState<number | null>(null);
  const valida = opciones.some((o) => o.clave === medida) ? medida : 'base';

  const puntos = useMemo<Punto[] | null>(() => {
    if (!filas) return null;
    const cuentas = cuentasPor(estadoMd, filas, (f) => `${String(f['Año'])}-${String(f.Mes)}`);
    return [...cuentas]
      .map(([k, c]) => {
        const [anio, mes] = k.split('-').map(Number) as [number, number];
        const l = valida === 'base' ? c.base : c.subtotales[valida];
        return { clave: anio * 100 + mes, anio, mes, actual: l?.actual ?? null, anterior: l?.anterior ?? null };
      })
      .filter((p) => p.actual !== null && p.actual !== 0)
      .sort((a, b) => a.clave - b.clave);
  }, [filas, estadoMd, valida]);

  const ancho = 720;
  const alto = 260;
  const margen = { arriba: 12, abajo: 28, izquierda: 64, derecha: 8 };
  const valores = (puntos ?? []).flatMap((p) => [p.actual ?? 0, p.anterior ?? 0]);
  const max = Math.max(0, ...valores);
  const min = Math.min(0, ...valores);
  const rangoY = max - min || 1;
  const y = (v: number) => margen.arriba + ((max - v) / rangoY) * (alto - margen.arriba - margen.abajo);
  const n = puntos?.length ?? 0;
  const paso = n ? (ancho - margen.izquierda - margen.derecha) / n : 0;
  const barra = Math.max(3, Math.min(18, paso * 0.32));
  const marcas = [max, max - rangoY / 3, max - (2 * rangoY) / 3, min];
  const varios = new Set((puntos ?? []).map((p) => p.anio)).size > 1;
  const sel = encima !== null && puntos ? puntos[encima] : null;

  return (
    <section className={estilos.panel} aria-label="Evolución mensual">
      <div className={estilos.panelCabecera}>
        <div>
          <h2>Mes a mes</h2>
          <span>Cada mes del periodo frente al mismo mes del año anterior.</span>
        </div>
        <label className={estilos.selectorPanel}>
          <span className={estilos.oculto}>Medida</span>
          <select value={valida} onChange={(e) => setMedida(e.target.value)}>
            {opciones.map((o) => <option key={o.clave} value={o.clave}>{o.nombre}</option>)}
          </select>
        </label>
      </div>
      <div className={estilos.panelCuerpo}>
        <div className={estilos.leyenda}>
          <span><i className={estilos.muestraActual} /> Periodo</span>
          <span><i className={estilos.muestraAnterior} /> Año anterior</span>
        </div>
        {!puntos ? (
          <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Consultando…</p>
        ) : n === 0 ? (
          <p className={estilos.vacio}>Sin meses con importe.</p>
        ) : (
          <div className={estilos.grafico} onMouseLeave={() => setEncima(null)}>
            <svg viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={`${opciones.find((o) => o.clave === valida)?.nombre} por mes`}>
              {marcas.map((m, i) => (
                <g key={i}>
                  <line x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(m)} y2={y(m)} className={estilos.rejilla} />
                  <text x={margen.izquierda - 6} y={y(m) + 4} textAnchor="end" className={estilos.eje}>{eurosCortos(m)}</text>
                </g>
              ))}
              <line x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(0)} y2={y(0)} className={estilos.cero} />
              {puntos.map((p, i) => {
                const x = margen.izquierda + i * paso + paso / 2;
                const rect = (v: number | null, dx: number, clase?: string) => {
                  if (v === null) return null;
                  const y0 = y(0);
                  const y1 = y(v);
                  return <rect x={x + dx} y={Math.min(y0, y1)} width={barra} height={Math.max(1, Math.abs(y1 - y0))} rx={2} className={clase} />;
                };
                return (
                  <g key={p.clave} className={encima === i ? estilos.grupoActivo : undefined}>
                    {rect(p.anterior, -barra - 1, estilos.barraAnterior)}
                    {rect(p.actual, 1, estilos.barraActual)}
                    <text x={x} y={alto - 8} textAnchor="middle" className={estilos.eje}>{nombreMes(p.anio, p.mes, varios)}</text>
                    <rect x={x - paso / 2} y={0} width={paso} height={alto} fill="transparent" onMouseEnter={() => setEncima(i)} />
                  </g>
                );
              })}
            </svg>
            {sel ? (
              <div className={estilos.tooltip} style={{ left: `${((margen.izquierda + (encima! + 0.5) * paso) / ancho) * 100}%` }} role="status">
                <strong>{nombreMes(sel.anio, sel.mes, true)}</strong>
                <span>Periodo <b>{euros(sel.actual)}</b></span>
                <span>Año anterior <b>{euros(sel.anterior)}</b></span>
                <Delta actual={sel.actual} anterior={sel.anterior} />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

// --------------------------------------------------------------- por canal

function PorCanal({ filas, estadoMd, md }: { filas: FilaCuenta[] | null; estadoMd: MetadatosFinanzas['estados'][EstadoFinanzas]; md: MetadatosFinanzas }) {
  const columna = COLUMNA_POR.canal;
  const nombres = new Map((md.opcionesFiltros.canal ?? []).map((o) => [o.valor, o.nombre]));
  const subtotales = estadoMd.subtotales;
  const medio = subtotales[0];
  const final = subtotales[subtotales.length - 1];
  const filasCanal = useMemo(() => {
    if (!filas) return null;
    const cuentas = cuentasPor(estadoMd, filas, (f) => String(f[columna] ?? ''));
    return [...cuentas]
      .map(([canal, c]) => ({ canal, c }))
      .sort((a, b) => (b.c.base?.actual ?? 0) - (a.c.base?.actual ?? 0));
  }, [filas, estadoMd, columna]);
  const total = filas ? montarCuenta(estadoMd, filas) : null;

  return (
    <section className={estilos.panel} aria-label="Por canal">
      <div className={estilos.panelCabecera}>
        <div>
          <h2>Por canal</h2>
          <span>El canal es el código 1 de la regla de distribución del apunte.</span>
        </div>
      </div>
      <div className={estilos.tablaBaja}>
        <table className={`${estilos.tabla} ${estilos.tablaCompacta}`}>
          <thead>
            <tr>
              <th scope="col">Canal</th>
              <th scope="col">Ventas</th>
              <th scope="col">Var.</th>
              {medio ? <th scope="col" title={medio.nombre}>{etiquetaColumna(medio.nombre)}</th> : null}
              {final && final !== medio ? <th scope="col" title={final.nombre}>{etiquetaColumna(final.nombre)}</th> : null}
              <th scope="col" title="Sobre las ventas del canal">%</th>
            </tr>
          </thead>
          <tbody>
            {!filasCanal ? (
              <tr><td colSpan={6} className={estilos.cargandoFila}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Consultando…</td></tr>
            ) : (
              filasCanal.map(({ canal, c }) => {
                const ventas = c.base;
                const res = final ? c.subtotales[final.clave] : null;
                return (
                  <tr key={canal || '—'}>
                    <th scope="row">{canal ? nombres.get(canal) || canal : <span className={estilos.suave}>(Sin canal)</span>}</th>
                    <td>{eurosCortos(ventas?.actual)}</td>
                    <td><Delta actual={ventas?.actual ?? null} anterior={ventas?.anterior ?? null} /></td>
                    {medio ? <td>{eurosCortos(c.subtotales[medio.clave]?.actual)}</td> : null}
                    {final && final !== medio ? <td className={(res?.actual ?? 0) < 0 ? estilos.malo : ''}>{eurosCortos(res?.actual)}</td> : null}
                    <td>{pct(sobre(res?.actual ?? null, ventas?.actual ?? null))}</td>
                  </tr>
                );
              })
            )}
          </tbody>
          {total && filasCanal?.length ? (
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{eurosCortos(total.base?.actual)}</td>
                <td><Delta actual={total.base?.actual ?? null} anterior={total.base?.anterior ?? null} /></td>
                {medio ? <td>{eurosCortos(total.subtotales[medio.clave]?.actual)}</td> : null}
                {final && final !== medio ? <td>{eurosCortos(total.subtotales[final.clave]?.actual)}</td> : null}
                <td>{pct(sobre(final ? total.subtotales[final.clave]?.actual ?? null : null, total.base?.actual ?? null))}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </section>
  );
}
