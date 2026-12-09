/*
 * Facturado y abierto: la temporada vista desde el documento final (facturas,
 * abonos y albaranes), no desde el pedido. Ver api/informes_b2b_documentos.py.
 *
 *   · arriba, las tarjetas: neto facturado, cobro pendiente y vencido, servido
 *     sin facturar, pendiente de servir; siempre contra la temporada comparable;
 *   · «dónde está el pedido»: el pedido final de cada temporada repartido en
 *     cobrado / pendiente de cobro / vencido / servido sin facturar / por servir;
 *   · facturación por mes de las dos temporadas;
 *   · la tabla por cliente (o el nivel elegido), con el total fijo arriba, que se
 *     despliega hasta cada factura, abono o albarán abierto.
 */
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { claveDimension, type CampoModelo } from '../../SgiRetail/sgiretailDashboard';
import { formatear } from '../Analisis/formatoB2B';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import { BarraFiltrosB2B } from '../BarraFiltrosB2B';
import {
  useB2B,
  type DocumentoB2B,
  type FilaDocumentos,
  type FiltrosDocumentosB2B,
  type MesDocumentos,
  type MetadatosB2B,
  type ValorNivel,
} from '../clienteB2B';
import { filtrosModeloB2B, temporadaEfectiva, useFiltrosB2B } from '../filtrosB2B';
import base from '../Motivos/MotivosB2BPage.module.css';
import estilos from './FacturadoAbiertoB2BPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const NIVELES_FUERA = new Set(['Temporada', 'Pedido', 'Año', 'Mes', 'Semana']);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const euros = (v: unknown) => formatear(v, 'euros').texto;
const pct = (v: number | null) => formatear(v, 'porcentaje').texto;
const entero = (v: unknown) => formatear(v, 'entero').texto;

function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

function parte(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === null || a === undefined || !b) return null;
  return a / b;
}

function evolucion(actual: number | null | undefined, anterior: number | null | undefined): number | null {
  if (actual === null || actual === undefined || !anterior) return null;
  return actual / anterior - 1;
}

/** dd/mm/aaaa de un «2026-09-25T00:00:00». */
export function fechaCorta(valor: string | null | undefined): string {
  if (!valor) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

/** «202609» → «sep 26». */
export function nombreMes(aaaamm: string): string {
  const mes = Number(aaaamm.slice(4, 6));
  return `${MESES[mes - 1] ?? '?'} ${aaaamm.slice(2, 4)}`;
}

/**
 * Las dos series por mes, alineadas: el mes de la comparable va con el mismo
 * mes del año siguiente (F25 sep 25 junto a F26 sep 26). Exportado para los tests.
 */
export function alinearMeses(filas: MesDocumentos[]): Array<{ mes: string; actual: MesDocumentos | null; comparada: MesDocumentos | null }> {
  const mapa = new Map<string, { actual: MesDocumentos | null; comparada: MesDocumentos | null }>();
  for (const f of filas) {
    const clave = f.serie === 'actual' ? f.mes : String(Number(f.mes) + 100);
    const hueco = mapa.get(clave) ?? { actual: null, comparada: null };
    hueco[f.serie] = f;
    mapa.set(clave, hueco);
  }
  return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mes, v]) => ({ mes, ...v }));
}

/** Los tramos de «dónde está el pedido». Exportado para los tests. */
export function tramosPedido(f: FilaDocumentos, comparada: boolean) {
  const v = (c: string) => {
    const n = f[comparada ? `${c}Comparada` : c];
    return typeof n === 'number' ? n : 0;
  };
  const vencido = Math.max(0, v('vencidas'));
  const pendienteCobro = Math.max(0, v('abiertas') - vencido);
  const cobrado = Math.max(0, v('neto') - v('abiertas'));
  return [
    { clave: 'cobrado', etiqueta: 'Cobrado', valor: cobrado },
    { clave: 'pendienteCobro', etiqueta: 'Facturado sin cobrar', valor: pendienteCobro },
    { clave: 'vencido', etiqueta: 'Vencido sin cobrar', valor: vencido },
    { clave: 'sinFacturar', etiqueta: 'Servido sin facturar', valor: Math.max(0, v('servidoSinFacturar')) },
    { clave: 'porServir', etiqueta: 'Pendiente de servir', valor: Math.max(0, v('pendienteServir')) },
  ] as const;
}

export function FacturadoAbiertoB2BPage() {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess('documentos');
  const api = useB2B();
  const { filtros } = useFiltrosB2B();
  const [metadatos, setMetadatos] = useState<MetadatosB2B | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [claveNivel, setClaveNivel] = useState('');
  const [resumen, setResumen] = useState<FilaDocumentos | null | undefined>(undefined);
  const [meses, setMeses] = useState<MesDocumentos[] | null>(null);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((r) => { if (vivo) setMetadatos(r); }).catch((e: unknown) => {
      if (vivo) setErrorInicial(mensajeDe(e, 'No se pudo leer el modelo B2B.'));
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  const temporada = (temporadaEfectiva(filtros, metadatos) || metadatos?.temporadaActual) ?? '';
  const ficha = metadatos?.temporadas.find((t) => t.codigo === temporada);
  const comparada = ficha?.comparar ?? ficha?.anterior ?? null;
  const modelo = useMemo(() => filtrosModeloB2B(filtros, metadatos), [filtros, metadatos]);
  const opcionesNivel = useMemo(
    () => (metadatos?.dimensionesB2B[0] ?? []).filter((c) => !NIVELES_FUERA.has(c.etiqueta)),
    [metadatos],
  );
  const nivel = opcionesNivel.find((c) => claveDimension(c) === claveNivel)
    ?? opcionesNivel.find((c) => c.etiqueta === 'Cliente')
    ?? opcionesNivel[0]
    ?? null;
  const consulta = useMemo<FiltrosDocumentosB2B | null>(
    () => (metadatos && temporada ? { temporada, ...modelo, muestrario: filtros.muestrario } : null),
    [metadatos, temporada, modelo, filtros.muestrario],
  );
  const firma = JSON.stringify(consulta);

  const [errorResumen, setErrorResumen] = useState<string | null>(null);
  useEffect(() => {
    if (!consulta) return undefined;
    let vivo = true;
    setResumen(undefined);
    setMeses(null);
    setErrorResumen(null);
    void api.resumenDocumentos(consulta).then((r) => { if (vivo) setResumen(r); }).catch((e: unknown) => {
      if (vivo) { setResumen(null); setErrorResumen(mensajeDe(e, 'No se pudo consultar el modelo.')); }
    });
    void api.mesesDocumentos(consulta).then((r) => { if (vivo) setMeses(r); }).catch(() => { if (vivo) setMeses([]); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  if (cargandoPermisos) return <B2BShell><div className={base.estado}><span className={base.spinner} aria-hidden="true" />Comprobando acceso…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={base.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

  return (
    <B2BShell metadatos={metadatos}>
      <main className={base.contenido}>
        <CabeceraFija>
          <header className={base.cabecera}>
            <div>
              <span className={base.antetitulo}>B2B · Multimarca</span>
              <h1>Facturado y abierto</h1>
            </div>
            <div className={base.periodo}>
              <strong>{temporada ? `${temporada}${comparada ? ` frente a ${comparada}` : ''}` : '—'}</strong>
              <span>Por documento final · importes netos · a hoy</span>
            </div>
          </header>

          <BarraFiltrosB2B metadatos={metadatos} soloTemporada />
        </CabeceraFija>

        {errorInicial ? <div className={base.error} role="alert"><strong>No se pudo abrir el modelo B2B</strong><p>{errorInicial}</p></div> : null}
        {errorResumen ? <div className={base.error} role="alert"><strong>La consulta ha fallado</strong><p>{errorResumen}</p></div> : null}

        {consulta ? (
          <>
            <Tarjetas r={resumen} temporada={temporada} comparada={comparada} />
            <div className={estilos.fila}>
              <RepartoPedido r={resumen} temporada={temporada} comparada={comparada} />
              <Meses filas={meses} temporada={temporada} comparada={comparada} />
            </div>
            <TablaNiveles
              consulta={consulta}
              resumen={resumen ?? null}
              temporada={temporada}
              comparada={comparada}
              nivel={nivel}
              opciones={opcionesNivel}
              alCambiarNivel={setClaveNivel}
            />
            <p className={base.nota}>
              Facturado = facturas de la temporada; abonado = sus notas de crédito; neto = facturado − abonado. «Sin cobrar» son las facturas que SAP
              tiene abiertas (una factura de cliente se cierra al cobrarse entera); «vencido», las abiertas con el vencimiento pasado. «Servido sin
              facturar» y «pendiente de servir» siguen la cadena del pedido (servido − facturado y pedido final − servido). La comparable
              ({comparada ?? 'sin comparable'}) va completa: sus importes abiertos son los de hoy.
            </p>
          </>
        ) : null}
      </main>
    </B2BShell>
  );
}

/* ------------------------------------------------------------- tarjetas */

function Tarjetas({ r, temporada, comparada }: { r: FilaDocumentos | null | undefined; temporada: string; comparada: string | null }) {
  const cargando = r === undefined;
  const tarjetas: Array<{ etiqueta: string; valor: string; detalle: string; delta?: Delta | null; aviso?: boolean }> = [
    {
      etiqueta: `Facturado neto ${temporada}`,
      valor: euros(r?.neto),
      detalle: `${entero(r?.facturas)} facturas · ${entero(r?.abonos)} abonos (${euros(r?.abonado)})`,
      delta: r ? deltaTexto(evolucion(r.neto, r.netoComparada), 'evolPorcentaje', `vs ${euros(r.netoComparada)} en ${comparada ?? '—'}`) : null,
    },
    {
      etiqueta: 'Facturado del pedido',
      valor: pct(parte(r?.neto, r?.pedidoFinal)),
      detalle: `de ${euros(r?.pedidoFinal)} de pedido final`,
      delta: r ? deltaPuntos(parte(r.neto, r.pedidoFinal), parte(r.netoComparada, r.pedidoFinalComparada), comparada, false) : null,
    },
    {
      etiqueta: 'Facturado sin cobrar',
      valor: euros(r?.abiertas),
      detalle: `${entero(r?.facturasAbiertas)} facturas abiertas · ${pct(parte(r?.abiertas, r?.facturado))} de lo facturado`,
      delta: r ? { texto: euros(r.abiertasComparada), tono: null, nota: `abierto hoy en ${comparada ?? '—'}` } : null,
    },
    {
      etiqueta: 'Vencido sin cobrar',
      valor: euros(r?.vencidas),
      detalle: `${pct(parte(r?.vencidas, r?.abiertas))} de lo abierto`,
      aviso: (r?.vencidas ?? 0) > 0,
      delta: r ? { texto: euros(r.vencidasComparada), tono: null, nota: `vencido hoy en ${comparada ?? '—'}` } : null,
    },
    {
      etiqueta: 'Servido sin facturar',
      valor: euros(r?.servidoSinFacturar),
      detalle: 'albaranado de la cadena aún sin factura',
      delta: r ? { texto: euros(r.servidoSinFacturarComparada), tono: null, nota: `en ${comparada ?? '—'}` } : null,
    },
    {
      etiqueta: 'Pendiente de servir',
      valor: euros(r?.pendienteServir),
      detalle: `${pct(parte(r?.pendienteServir, r?.pedidoFinal))} del pedido final · devol. abiertas ${euros(r?.solicitudesDevol)}`,
      delta: r ? { texto: euros(r.pendienteServirComparada), tono: null, nota: `en ${comparada ?? '—'}` } : null,
    },
  ];
  return (
    <section className={estilos.tarjetas} aria-label="Resumen">
      {tarjetas.map((t) => (
        <article key={t.etiqueta} className={`${base.tarjeta} ${t.aviso ? estilos.tarjetaAviso : ''}`}>
          <span className={base.tarjetaEtiqueta}>{t.etiqueta}</span>
          <strong>{cargando ? '…' : t.valor}</strong>
          <span className={base.tarjetaDetalle}>{cargando ? '' : t.detalle}</span>
          {t.delta ? (
            <span className={`${base.delta} ${t.delta.tono ? base[t.delta.tono] : ''}`}>
              {t.delta.texto}
              {t.delta.nota ? <em> {t.delta.nota}</em> : null}
            </span>
          ) : null}
        </article>
      ))}
    </section>
  );
}

type Delta = { texto: string; tono: string | null; nota?: string };

function deltaTexto(valor: number | null, formato: 'evolPorcentaje' | 'evolPorcentajeInverso', nota: string) {
  if (valor === null) return { texto: '—', tono: null, nota };
  const c = formatear(valor, formato);
  return { texto: c.texto, tono: c.tono, nota };
}

function deltaPuntos(actual: number | null, anterior: number | null, comparada: string | null, inverso: boolean) {
  if (actual === null || anterior === null) return null;
  const c = formatear(actual - anterior, inverso ? 'evolPorcentajeInverso' : 'evolPorcentaje');
  return { texto: c.texto.replace(' %', ' pts'), tono: c.tono, nota: `vs ${pct(anterior)} en ${comparada ?? '—'}` };
}

/* ------------------------------------------------- dónde está el pedido */

function RepartoPedido({ r, temporada, comparada }: { r: FilaDocumentos | null | undefined; temporada: string; comparada: string | null }) {
  if (!r) return <section className={`${base.panel} ${estilos.reparto}`}><h2 className={estilos.titulo}>Dónde está el pedido</h2><div className={estilos.vacio}>{r === undefined ? 'Consultando…' : 'Sin datos'}</div></section>;
  const series = [
    { nombre: temporada, tramos: tramosPedido(r, false) },
    ...(comparada ? [{ nombre: comparada, tramos: tramosPedido(r, true) }] : []),
  ];
  const maximo = Math.max(...series.map((s) => s.tramos.reduce((a, t) => a + t.valor, 0)), 1);
  const actual = series[0]!.tramos;
  return (
    <section className={`${base.panel} ${estilos.reparto}`}>
      <header>
        <h2 className={estilos.titulo}>Dónde está el pedido</h2>
        <span className={estilos.subtitulo}>Lo facturado (neto), cobrado o no, y lo que queda por facturar y por servir</span>
      </header>
      <div className={estilos.barras}>
        {series.map((s) => {
          const suma = s.tramos.reduce((a, t) => a + t.valor, 0);
          return (
            <div key={s.nombre} className={estilos.barraFila}>
              <span className={estilos.barraNombre}>{s.nombre}</span>
              <div className={estilos.barra} style={{ width: `${(suma / maximo) * 100}%` }}>
                {s.tramos.filter((t) => t.valor > 0).map((t) => (
                  <span
                    key={t.clave}
                    className={`${estilos.tramo} ${estilos[t.clave]}`}
                    style={{ flexGrow: t.valor }}
                    title={`${s.nombre} · ${t.etiqueta}: ${euros(t.valor)} (${pct(t.valor / suma)})`}
                  />
                ))}
              </div>
              <span className={estilos.barraTotal}>{euros(suma)}</span>
            </div>
          );
        })}
      </div>
      <ul className={estilos.leyenda}>
        {actual.map((t, i) => (
          <li key={t.clave}>
            <span className={`${estilos.muestra} ${estilos[t.clave]}`} aria-hidden="true" />
            <span className={estilos.leyendaNombre}>{t.etiqueta}</span>
            <strong>{euros(t.valor)}</strong>
            {comparada ? <span className={estilos.leyendaAnt}>{comparada} {euros(series[1]?.tramos[i]?.valor)}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------- por mes */

function Meses({ filas, temporada, comparada }: { filas: MesDocumentos[] | null; temporada: string; comparada: string | null }) {
  const [activo, setActivo] = useState<string | null>(null);
  const meses = useMemo(() => {
    if (!filas) return [];
    const todos = alinearMeses(filas).filter((m) => (m.actual?.facturado ?? 0) > 0 || (m.comparada?.facturado ?? 0) > 0);
    // Hasta el último mes con facturas de la temporada: más allá sólo quedan
    // las facturas tardías de la comparable, en meses que aún no han llegado.
    const ultimo = todos.filter((m) => (m.actual?.facturado ?? 0) > 0).at(-1)?.mes;
    return ultimo ? todos.filter((m) => m.mes <= ultimo) : todos;
  }, [filas]);
  const maximo = Math.max(1, ...meses.flatMap((m) => [m.actual?.facturado ?? 0, m.comparada?.facturado ?? 0]));
  const elegido = meses.find((m) => m.mes === activo) ?? null;
  return (
    <section className={`${base.panel} ${estilos.meses}`}>
      <header className={estilos.mesesCabecera}>
        <div>
          <h2 className={estilos.titulo}>Facturación por mes</h2>
          <span className={estilos.subtitulo}>Por fecha de factura; {comparada ?? 'la comparable'} un año antes, en el mismo mes</span>
        </div>
        <ul className={estilos.leyenda} aria-label="Series">
          <li><span className={`${estilos.muestra} ${estilos.serieActual}`} aria-hidden="true" />{temporada}</li>
          {comparada ? <li><span className={`${estilos.muestra} ${estilos.serieComparada}`} aria-hidden="true" />{comparada}</li> : null}
        </ul>
      </header>
      {filas === null ? <div className={estilos.vacio}>Consultando…</div> : !meses.length ? <div className={estilos.vacio}>Sin facturas</div> : (
        <>
          <div className={estilos.detalleMes} aria-live="polite">
            {elegido ? (
              <>
                <strong>{nombreMes(elegido.mes)}</strong>
                <span>{temporada} {euros(elegido.actual?.facturado)} · abonos {euros(elegido.actual?.abonado)} · sin cobrar {euros(elegido.actual?.abiertas)}</span>
                {comparada ? <span>{comparada} {euros(elegido.comparada?.facturado)} · abonos {euros(elegido.comparada?.abonado)}</span> : null}
              </>
            ) : <span>Pasa por un mes para ver las cifras</span>}
          </div>
          <div className={estilos.columnas} role="list">
            {meses.map((m) => (
              <div
                key={m.mes}
                role="listitem"
                tabIndex={0}
                className={`${estilos.mes} ${activo === m.mes ? estilos.mesActivo : ''}`}
                onMouseEnter={() => setActivo(m.mes)}
                onFocus={() => setActivo(m.mes)}
                onMouseLeave={() => setActivo(null)}
                aria-label={`${nombreMes(m.mes)}: ${temporada} ${euros(m.actual?.facturado)}, ${comparada ?? ''} ${euros(m.comparada?.facturado)}`}
              >
                <div className={estilos.parBarras}>
                  <span className={`${estilos.columna} ${estilos.serieComparada}`} style={{ height: `${((m.comparada?.facturado ?? 0) / maximo) * 100}%` }} />
                  <span className={`${estilos.columna} ${estilos.serieActual}`} style={{ height: `${((m.actual?.facturado ?? 0) / maximo) * 100}%` }} />
                </div>
                <span className={estilos.mesNombre}>{nombreMes(m.mes)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------- la tabla */

type Orden = { columna: string; desc: boolean };

/** Las medidas que devuelve el modo `niveles`; la otra columna es el nivel. */
const METRICAS = new Set(['facturado', 'abonado', 'neto', 'facturas', 'abiertas', 'vencidas', 'servidoSinFacturar', 'pendienteServir', 'pedidoFinal']);

const COLUMNAS: Array<{ clave: string; etiqueta: string; titulo?: string; formato: 'euros' | 'porcentaje' | 'evol' }> = [
  { clave: 'neto', etiqueta: 'Facturado neto', formato: 'euros' },
  { clave: 'netoComparada', etiqueta: 'Neto comparable', formato: 'euros' },
  { clave: 'evol', etiqueta: 'Evol.', formato: 'evol' },
  { clave: 'facturadoPct', etiqueta: '% del pedido', titulo: 'Facturado neto sobre el pedido final', formato: 'porcentaje' },
  { clave: 'abonado', etiqueta: 'Abonado', formato: 'euros' },
  { clave: 'abiertas', etiqueta: 'Sin cobrar', formato: 'euros' },
  { clave: 'vencidas', etiqueta: 'Vencido', formato: 'euros' },
  { clave: 'servidoSinFacturar', etiqueta: 'Servido sin facturar', formato: 'euros' },
  { clave: 'pendienteServir', etiqueta: 'Pendiente de servir', formato: 'euros' },
];

function valorColumna(f: FilaDocumentos, clave: string): number | null {
  if (clave === 'evol') return evolucion(f.neto, f.netoComparada);
  if (clave === 'facturadoPct') return parte(f.neto, f.pedidoFinal);
  const v = f[clave];
  return typeof v === 'number' ? v : null;
}

/** La columna 4 (abonado) abre el bloque «abierto»: lleva el separador. */
const SEPARADOR = 4;

function Celda({ fila, columna, indice }: { fila: FilaDocumentos; columna: (typeof COLUMNAS)[number]; indice: number }) {
  const v = valorColumna(fila, columna.clave);
  const clases = [indice === SEPARADOR ? base.separadorCol : ''];
  let texto = columna.formato === 'porcentaje' ? pct(v) : euros(v);
  if (columna.formato === 'evol') {
    const c = formatear(v, 'evolPorcentaje');
    texto = c.texto;
    clases.push(c.tono === 'positivo' ? base.positivo : c.tono === 'negativo' ? base.negativo : '');
  } else if (columna.clave === 'vencidas' && (v ?? 0) > 0.5) {
    clases.push(estilos.celdaVencida);
  } else if (columna.clave === 'netoComparada') {
    clases.push(base.suave);
  }
  return <td className={clases.filter(Boolean).join(' ')}>{texto}</td>;
}

type EstadoDocs = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'ok'; filas: DocumentoB2B[] };

function TablaNiveles({ consulta, resumen, temporada, comparada, nivel, opciones, alCambiarNivel }: {
  consulta: FiltrosDocumentosB2B;
  resumen: FilaDocumentos | null;
  temporada: string;
  comparada: string | null;
  nivel: CampoModelo | null;
  opciones: CampoModelo[];
  alCambiarNivel: (clave: string) => void;
}) {
  const api = useB2B();
  const [filas, setFilas] = useState<FilaDocumentos[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orden, setOrden] = useState<Orden>({ columna: 'neto', desc: true });
  const [abiertos, setAbiertos] = useState<Map<string, EstadoDocs>>(new Map());
  const firma = JSON.stringify([consulta, nivel ? claveDimension(nivel) : null]);

  useEffect(() => {
    if (!nivel) return undefined;
    let vivo = true;
    setFilas(null);
    setError(null);
    setAbiertos(new Map());
    void api.nivelesDocumentos(consulta, nivel).then((r) => { if (vivo) setFilas(r); }).catch((e: unknown) => {
      if (vivo) { setFilas([]); setError(mensajeDe(e, 'No se pudo consultar el modelo.')); }
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const columnaNombre = filas?.[0] ? Object.keys(filas[0]).find((k) => !METRICAS.has(k.replace(/Comparada$/, ''))) ?? '' : '';
  const ordenadas = useMemo(() => {
    if (!filas) return [];
    const signo = orden.desc ? -1 : 1;
    return [...filas].sort((a, b) => {
      if (orden.columna === 'nombre') return signo * String(a[columnaNombre] ?? '').localeCompare(String(b[columnaNombre] ?? ''), 'es');
      const va = valorColumna(a, orden.columna);
      const vb = valorColumna(b, orden.columna);
      if (va === null) return 1;
      if (vb === null) return -1;
      return signo * (va - vb);
    });
  }, [filas, orden, columnaNombre]);

  const alternar = (nombre: string, valor: ValorNivel | null) => {
    if (abiertos.has(nombre)) {
      setAbiertos((m) => { const n = new Map(m); n.delete(nombre); return n; });
      return;
    }
    if (!nivel || valor === null) return;
    setAbiertos((m) => new Map(m).set(nombre, { estado: 'cargando' }));
    void api.listaDocumentos({ ...consulta, padres: [{ campo: nivel, valor }] }).then((r) => {
      setAbiertos((m) => (m.has(nombre) ? new Map(m).set(nombre, { estado: 'ok', filas: r }) : m));
    }).catch((e: unknown) => {
      setAbiertos((m) => (m.has(nombre) ? new Map(m).set(nombre, { estado: 'error', mensaje: mensajeDe(e, 'No se pudo consultar.') }) : m));
    });
  };

  const cabecera = (clave: string, etiqueta: string, titulo?: string) => {
    const activa = orden.columna === clave;
    return (
      <button type="button" className={estilos.botonOrden} title={titulo} onClick={() => setOrden((o) => ({ columna: clave, desc: o.columna === clave ? !o.desc : true }))}>
        {etiqueta}
        {activa ? (orden.desc ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" />) : null}
      </button>
    );
  };

  return (
    <section className={base.panel}>
      <header className={base.panelCabecera}>
        <div>
          <h2>Por {nivel?.etiqueta.toLowerCase() ?? '—'}</h2>
          <span>Despliega una fila para ver sus facturas, abonos y albaranes sin facturar de {temporada}</span>
        </div>
        <span className={base.selector}>
          <select value={nivel ? claveDimension(nivel) : ''} onChange={(e) => alCambiarNivel(e.target.value)} aria-label="Ver por">
            {opciones.map((c) => <option key={claveDimension(c)} value={claveDimension(c)}>{c.etiqueta}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </span>
      </header>
      {error ? <div className={base.error} role="alert"><strong>La consulta ha fallado</strong><p>{error}</p></div> : null}
      <div className={`${base.tablaDesplazable} ${estilos.tablaAlta}`}>
        <table className={`${base.tabla} ${estilos.tabla}`}>
          <thead>
            <tr className={base.grupos}>
              <th scope="col" />
              <th scope="colgroup" colSpan={4}>Facturado · {temporada} frente a {comparada ?? '—'}</th>
              <th scope="colgroup" colSpan={5} className={base.separadorCol}>Abierto hoy · {temporada}</th>
            </tr>
            <tr>
              <th scope="col">{cabecera('nombre', nivel?.etiqueta ?? '')}</th>
              {COLUMNAS.map((c, i) => <th key={c.clave} scope="col" className={i === SEPARADOR ? base.separadorCol : ''}>{cabecera(c.clave, c.etiqueta, c.titulo)}</th>)}
            </tr>
            <tr className={base.total}>
              <th scope="row">Total{filas ? <span className={estilos.cuenta}> · {entero(filas.length)}{filas.length >= 500 ? '+' : ''}</span> : null}</th>
              {resumen ? COLUMNAS.map((c, i) => <Celda key={c.clave} fila={resumen} columna={c} indice={i} />) : <td colSpan={COLUMNAS.length} />}
            </tr>
          </thead>
          <tbody>
            {filas === null ? (
              <tr><td colSpan={COLUMNAS.length + 1} className={base.suave}><span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Consultando…</span></td></tr>
            ) : !filas.length ? (
              <tr><td colSpan={COLUMNAS.length + 1} className={base.suave}>Sin documentos con estos filtros.</td></tr>
            ) : ordenadas.map((f) => {
              const valor = (f[columnaNombre] ?? null) as ValorNivel | null;
              const nombre = valor === null || valor === '' ? '(En blanco)' : String(valor);
              const estado = abiertos.get(nombre);
              return (
                <Fragment key={nombre}>
                  <tr className={base.nivel0}>
                    <th scope="row">
                      <button type="button" onClick={() => alternar(nombre, valor)} aria-expanded={!!estado} title={nombre}>
                        {estado ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                        <span>{nombre}</span>
                      </button>
                    </th>
                    {COLUMNAS.map((c, i) => <Celda key={c.clave} fila={f} columna={c} indice={i} />)}
                  </tr>
                  {estado ? (
                    <tr className={estilos.filaDocs}>
                      <td colSpan={COLUMNAS.length + 1}>
                        {estado.estado === 'cargando' ? <span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Cargando documentos…</span>
                          : estado.estado === 'error' ? <span className={base.errorFila}>{estado.mensaje}</span>
                          : <Documentos filas={estado.filas} />}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const CLASE_ESTADO: Record<string, string> = {
  Abierta: 'estadoAbierta',
  Abierto: 'estadoAbierta',
  Vencida: 'estadoVencida',
  Cerrada: 'estadoCerrada',
  Cerrado: 'estadoCerrada',
};

function Documentos({ filas }: { filas: DocumentoB2B[] }) {
  const [tipo, setTipo] = useState<string>('');
  if (!filas.length) return <span className={base.suave}>Sin documentos en la temporada.</span>;
  const tipos = [...new Set(filas.map((f) => f.tipo))];
  const visibles = tipo ? filas.filter((f) => f.tipo === tipo) : filas;
  const suma = (t: string) => filas.filter((f) => f.tipo === t).reduce((a, f) => a + (f.importe ?? 0), 0);
  return (
    <div className={estilos.documentos}>
      <div className={estilos.chips} role="group" aria-label="Tipo de documento">
        <button type="button" className={!tipo ? estilos.chipActivo : ''} onClick={() => setTipo('')}>Todos · {entero(filas.length)}</button>
        {tipos.map((t) => (
          <button key={t} type="button" className={tipo === t ? estilos.chipActivo : ''} onClick={() => setTipo(t)}>
            {t} · {entero(filas.filter((f) => f.tipo === t).length)} · {euros(suma(t))}
          </button>
        ))}
        {filas.length >= 500 ? <span className={base.suave}>Se muestran los 500 más recientes</span> : null}
      </div>
      <table className={estilos.tablaDocs}>
        <thead>
          <tr>
            <th scope="col">Documento</th>
            <th scope="col">Nº</th>
            <th scope="col">Fecha</th>
            <th scope="col">Vencimiento</th>
            <th scope="col">Estado</th>
            <th scope="col">Líneas</th>
            <th scope="col">Unidades</th>
            <th scope="col">Importe</th>
          </tr>
        </thead>
        <tbody>
          {visibles.map((d) => (
            <tr key={`${d.tipo}-${d.documento}`}>
              <td>{d.tipo}</td>
              <td className={estilos.numeroDoc}>{d.documento}</td>
              <td>{fechaCorta(d.fecha)}</td>
              <td>{d.tipo === 'Factura' ? fechaCorta(d.vencimiento) : '—'}</td>
              <td><span className={`${estilos.estado} ${estilos[CLASE_ESTADO[d.estado] ?? 'estadoCerrada']}`}>{d.estado}</span></td>
              <td>{entero(d.lineas)}</td>
              <td>{entero(d.unidades)}</td>
              <td>{euros(d.importe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
