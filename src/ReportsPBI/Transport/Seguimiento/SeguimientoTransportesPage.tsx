/*
 * Seguimiento de transportes: la página «Seguimiento Transportes» del informe
 * TransportsTracking, con las medidas del modelo (ver api/informes_transport.py).
 *
 * Lo que cambia frente a Power BI, a propósito:
 *  - El filtro de estado es el estado fiable (`estado_grupo`, sale de las
 *    fechas de los hitos), no el texto del transportista, que llega desfasado.
 *    El texto se sigue viendo en la ficha del envío.
 *  - El donut «Estado actual» es una barra apilada al 100 % con la leyenda
 *    pulsable (filtra por ese estado).
 *  - La página-tooltip «HTML Detalle Envio» es la ficha que se abre al pulsar
 *    un envío del detalle.
 *  - El mapa de calor (Azure Maps) no se migra: los destinos van en barras.
 */
import { ArrowRight, ChevronDown, ChevronRight, ExternalLink, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import barra from '../../SgiRetail/BarraFiltrosRetail.module.css';
import {
  COLUMNA_DIMENSION,
  enlaceSeguimiento,
  useTransport,
  type DimensionTransport,
  type Envio,
  type FilaAgrupada,
  type OrdenEnvios,
  type ResumenTransport,
} from '../clienteTransport';
import { SIN_VALOR, consultaTransport, textoValor, useFiltrosTransport } from '../filtrosTransport';
import { aFecha, dias, entero, fecha, fechaHora, intervalo, mes, nombrePais, porcentaje } from '../formatoTransport';
import { TransportShell, useTransportPageAccess } from '../TransportShell';
import estilos from '../Transport.module.css';
import {
  Aviso,
  Bloque,
  CabeceraTransport,
  LogoTransportista,
  PuertaTransport,
  SinDatos,
  mensajeDe,
  textoPeriodo,
  useMetadatosTransport,
} from '../ComunTransport';

/** Estados en el orden de la barra; el color sale de los tokens de estado del tema. */
const ESTADOS: Array<{ valor: string; clase: string; ayuda: string }> = [
  { valor: 'Entregado', clase: 'estadoEntregado', ayuda: 'Entregado al cliente (incluye los que acaban en agencia destino)' },
  { valor: 'En curso', clase: 'estadoEnCurso', ayuda: 'Etiqueta creada, recogido, en tránsito o en reparto' },
  { valor: 'Incidencia', clase: 'estadoIncidencia', ayuda: 'Incidencia abierta: ni entregado ni devuelto' },
  { valor: 'Devuelto', clase: 'estadoDevuelto', ayuda: 'Devuelto al origen sin entregar' },
  { valor: 'Sin datos', clase: 'estadoSinDatos', ayuda: 'Sin seguimiento: lanzado sin datos del transportista o error de tracking' },
];

type Agrupados = Partial<Record<string, FilaAgrupada[]>>;

/** Las consultas de la página: clave → dimensiones (y tope de filas). */
const CONSULTAS: Array<{ clave: string; por: DimensionTransport[]; limite?: number }> = [
  { clave: 'estado', por: ['estado'] },
  { clave: 'mesEstado', por: ['mes', 'estado'] },
  { clave: 'segmento', por: ['segmento'] },
  { clave: 'segmentoOrigen', por: ['segmento', 'origen'] },
  { clave: 'transportista', por: ['transportista'] },
  { clave: 'transportistaPais', por: ['transportista', 'pais'] },
  { clave: 'tramo', por: ['tramo'] },
  { clave: 'pais', por: ['pais'], limite: 10 },
  { clave: 'ciudad', por: ['ciudad'], limite: 10 },
];

function valor(fila: FilaAgrupada, dimension: DimensionTransport): string | number | null {
  return fila[COLUMNA_DIMENSION[dimension]] ?? null;
}

function porEnvios(a: FilaAgrupada, b: FilaAgrupada): number {
  return (b.envios ?? 0) - (a.envios ?? 0);
}

export function SeguimientoTransportesPage() {
  const { cargando: cargandoPermisos, permitido } = useTransportPageAccess('seguimiento');
  const api = useTransport();
  const { filtros, alternar } = useFiltrosTransport();
  const { metadatos, error: errorInicial } = useMetadatosTransport(!cargandoPermisos && permitido);
  const [resumen, setResumen] = useState<ResumenTransport | null>(null);
  const [agrupados, setAgrupados] = useState<Agrupados>({});
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [errorDatos, setErrorDatos] = useState<string | null>(null);

  const consulta = useMemo(() => consultaTransport(filtros, metadatos), [filtros, metadatos]);
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    if (!metadatos) return undefined;
    let vivo = true;
    setCargandoDatos(true);
    setErrorDatos(null);
    void Promise.all([
      api.resumen(consulta),
      ...CONSULTAS.map((c) => api.agrupado(consulta, c.por, c.limite)),
    ]).then(([nuevoResumen, ...filas]) => {
      if (!vivo) return;
      setResumen(nuevoResumen as ResumenTransport | null);
      setAgrupados(Object.fromEntries(CONSULTAS.map((c, i) => [c.clave, filas[i] as FilaAgrupada[]])));
    }).catch((error: unknown) => {
      if (vivo) setErrorDatos(mensajeDe(error, 'No se pudo consultar el modelo de transportes.'));
    }).finally(() => {
      if (vivo) setCargandoDatos(false);
    });
    return () => { vivo = false; };
    // `consulta` cambia de identidad en cada render; la firma es su contenido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, metadatos, firma]);

  const puerta = PuertaTransport({ cargando: cargandoPermisos, permitido });
  if (puerta) return puerta;

  return (
    <TransportShell>
      <main className={estilos.contenido}>
        <CabeceraTransport
          titulo="Seguimiento de transportes"
          periodo={textoPeriodo(consulta)}
          cargando={cargandoDatos}
          metadatos={metadatos}
          consulta={consulta}
          avisos={<>
            {errorInicial ? <Aviso titulo="No se pudo abrir el modelo de transportes" mensaje={errorInicial} /> : null}
            {metadatos?.avisos.length ? <Aviso titulo="Avisos del modelo" mensaje={metadatos.avisos.join(' · ')} /> : null}
          </>}
        />

        {errorDatos ? <Aviso titulo="La consulta ha fallado" mensaje={errorDatos} /> : null}

        <Tarjetas resumen={resumen} />

        <div className={estilos.rejillaDos}>
          <Bloque titulo="Estado actual" detalle="Envíos por estado del seguimiento. Pulsa uno para filtrar.">
            <BarraEstados filas={agrupados.estado} marcados={consulta.valores.estado ?? []} alPulsar={(v) => alternar('estado', v)} />
          </Bloque>
          <Bloque titulo="Envíos por mes" detalle="Mes de lanzamiento, por estado">
            <ColumnasMes filas={agrupados.mesEstado} />
          </Bloque>
        </div>

        <div className={estilos.rejillaDos}>
          <Bloque titulo="Segmento de cliente" detalle="Segmento › origen del picking">
            <Matriz
              padres={agrupados.segmento}
              hijos={agrupados.segmentoOrigen}
              dimPadre="segmento"
              dimHijo="origen"
              textoPadre={(v) => textoValor('segmento', v)}
              textoHijo={(v) => textoValor('origen', v)}
              columnas={['envios', 'pctATiempo', 'tasaIncidencias', 'tasaDevoluciones']}
            />
          </Bloque>
          <Bloque
            titulo="Rendimiento por transportista"
            detalle="Transportista › país destino"
            acciones={<Link className={estilos.enlaceVista} to="/logistica/transportistas">Evaluar transportistas <ArrowRight size={14} aria-hidden="true" /></Link>}
          >
            <Matriz
              padres={agrupados.transportista}
              hijos={agrupados.transportistaPais}
              dimPadre="transportista"
              dimHijo="pais"
              textoPadre={(v) => textoValor('transportista', v)}
              iconoPadre={(v) => <LogoTransportista nombre={String(v ?? '')} tamano="pequeno" />}
              textoHijo={(v) => nombrePais(v)}
              columnas={['envios', 'tiempoMedio', 'pctATiempo', 'incidencias']}
            />
          </Bloque>
        </div>

        <div className={estilos.rejillaTres}>
          <Bloque
            titulo="Tiempo de entrega"
            detalle="Días laborables desde la salida del almacén, envíos entregados"
            acciones={<Link className={estilos.enlaceVista} to="/logistica/tiempos">Del pedido a la entrega <ArrowRight size={14} aria-hidden="true" /></Link>}
          >
            <ColumnasTramo filas={agrupados.tramo} />
          </Bloque>
          <Bloque titulo="Destinos por país" detalle="Los 10 con más envíos">
            <BarrasHorizontales filas={agrupados.pais} dimension="pais" texto={nombrePais} />
          </Bloque>
          <Bloque titulo="Ciudades destino más frecuentes" detalle="Las 10 con más envíos">
            <BarrasHorizontales filas={agrupados.ciudad} dimension="ciudad" texto={(v) => String(v ?? '(Sin ciudad)')} />
          </Bloque>
        </div>

        {metadatos ? <DetalleEnvios firma={firma} /> : null}
      </main>
    </TransportShell>
  );
}

// ------------------------------------------------------------------ piezas

function Tarjetas({ resumen: r }: { resumen: ResumenTransport | null }) {
  const tarjetas: Array<{ etiqueta: string; valor: string; detalle: string; ayuda: string }> = [
    {
      etiqueta: 'Envíos',
      valor: entero(r?.envios),
      detalle: `${entero(r?.operativos)} con seguimiento · ${entero(r?.clientes)} clientes`,
      ayuda: 'Envíos Totales: un envío por albarán lanzado en el periodo',
    },
    {
      etiqueta: '% Entregados',
      valor: porcentaje(r?.pctEntregados),
      detalle: `${entero(r?.entregados)} entregados · ${entero(r?.enCurso)} en curso`,
      ayuda: 'Entregados sobre los envíos con seguimiento válido (sin error de tracking ni solo lanzados)',
    },
    {
      etiqueta: '% A tiempo',
      valor: porcentaje(r?.pctATiempo),
      detalle: `de ${entero(r?.conTiempo)} entregas con tiempo`,
      ayuda: 'Entregas dentro del SLA de su transportista y destino (TIPSA península 1 día, UPS Europa 2-5…), en días laborables',
    },
    {
      etiqueta: 'Tiempo medio entrega',
      valor: dias(r?.tiempoMedio),
      detalle: `laborables · mediana ${dias(r?.tiempoMediana)} · P90 ${dias(r?.tiempoP90)}`,
      ayuda: 'Días laborables desde la salida del almacén (UPS: desde la recogida) hasta la entrega; mínimo 1',
    },
    {
      etiqueta: 'Incidencias',
      valor: entero(r?.incidencias),
      detalle: `${porcentaje(r?.tasaIncidencias)} de los envíos con seguimiento`,
      ayuda: 'Envíos con incidencia abierta (ni entregados ni devueltos)',
    },
    {
      etiqueta: 'Devoluciones',
      valor: porcentaje(r?.tasaDevoluciones),
      detalle: `${entero(r?.devueltos)} devueltos al origen`,
      ayuda: 'Devueltos sin entregar sobre los envíos con seguimiento',
    },
  ];
  return (
    <section className={estilos.tarjetas} aria-label="Indicadores">
      {tarjetas.map((t) => (
        <article key={t.etiqueta} className={estilos.tarjeta} title={t.ayuda}>
          <span className={estilos.tarjetaEtiqueta}>{t.etiqueta}</span>
          <strong>{r ? t.valor : '…'}</strong>
          <span className={estilos.tarjetaDetalle}>{r ? t.detalle : ''}</span>
        </article>
      ))}
    </section>
  );
}

function BarraEstados({ filas, marcados, alPulsar }: { filas: FilaAgrupada[] | undefined; marcados: string[]; alPulsar: (estado: string) => void }) {
  const total = (filas ?? []).reduce((s, f) => s + (f.envios ?? 0), 0);
  if (!filas || !total) return <SinDatos filas={filas} />;
  const porEstado = new Map(filas.map((f) => [String(valor(f, 'estado') ?? ''), f.envios ?? 0]));
  const tramos = ESTADOS.map((e) => ({ ...e, n: porEstado.get(e.valor) ?? 0 }));
  return (
    <div className={estilos.estados}>
      <div className={estilos.barraEstados} role="img" aria-label={tramos.map((t) => `${t.valor}: ${entero(t.n)}`).join(', ')}>
        {tramos.filter((t) => t.n > 0).map((t) => (
          <span
            key={t.valor}
            className={`${estilos.segmento} ${estilos[t.clase]}`}
            style={{ flexGrow: t.n }}
            title={`${t.valor}: ${entero(t.n)} (${porcentaje(t.n / total)})`}
          />
        ))}
      </div>
      <ul className={estilos.leyendaEstados}>
        {tramos.map((t) => {
          const activo = marcados.length === 1 && marcados[0] === t.valor;
          return (
            <li key={t.valor}>
              <button type="button" className={activo ? estilos.leyendaActiva : ''} aria-pressed={activo} onClick={() => alPulsar(t.valor)} title={t.ayuda}>
                <span className={`${estilos.muestra} ${estilos[t.clase]}`} aria-hidden="true" />
                <span className={estilos.leyendaNombre}>{t.valor}</span>
                <span className={estilos.leyendaValor}>{entero(t.n)}</span>
                <span className={estilos.leyendaPct}>{porcentaje(t.n / total)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ColumnasMes({ filas }: { filas: FilaAgrupada[] | undefined }) {
  const [activo, setActivo] = useState<string | null>(null);
  const meses = useMemo(() => {
    const porMes = new Map<string, Map<string, number>>();
    for (const f of filas ?? []) {
      const m = String(valor(f, 'mes') ?? '');
      if (!m) continue;
      const estados = porMes.get(m) ?? new Map<string, number>();
      estados.set(String(valor(f, 'estado') ?? ''), (estados.get(String(valor(f, 'estado') ?? '')) ?? 0) + (f.envios ?? 0));
      porMes.set(m, estados);
    }
    return [...porMes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, estados]) => ({
      mes: m,
      estados,
      total: [...estados.values()].reduce((s, n) => s + n, 0),
    }));
  }, [filas]);
  if (!meses.length) return <SinDatos filas={filas} />;
  const maximo = Math.max(...meses.map((m) => m.total));
  return (
    <div className={estilos.columnas} onMouseLeave={() => setActivo(null)}>
      {meses.map((m) => (
        <div
          key={m.mes}
          className={estilos.columna}
          onMouseEnter={() => setActivo(m.mes)}
          onFocus={() => setActivo(m.mes)}
          onBlur={() => setActivo(null)}
          tabIndex={0}
          aria-label={`${mes(m.mes)}: ${entero(m.total)} envíos`}
        >
          <span className={estilos.valorColumna}>{entero(m.total)}</span>
          <div className={estilos.pila} style={{ height: `${(m.total / maximo) * 100}%` }}>
            {ESTADOS.filter((e) => m.estados.get(e.valor)).map((e) => (
              <span key={e.valor} className={`${estilos.trozo} ${estilos[e.clase]}`} style={{ flexGrow: m.estados.get(e.valor) }} />
            ))}
          </div>
          <span className={estilos.ejeColumna}>{mes(m.mes)}</span>
          {activo === m.mes ? (
            <div className={estilos.tooltip} role="tooltip">
              <strong>{mes(m.mes)} · {entero(m.total)} envíos</strong>
              {ESTADOS.map((e) => (
                <span key={e.valor}>
                  <i className={`${estilos.muestra} ${estilos[e.clase]}`} aria-hidden="true" />
                  {e.valor}<b>{entero(m.estados.get(e.valor) ?? 0)}</b>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ColumnasTramo({ filas }: { filas: FilaAgrupada[] | undefined }) {
  const tramos = (filas ?? [])
    .filter((f) => valor(f, 'tramo') !== null)
    .sort((a, b) => Number(a['Tramo Orden'] ?? 0) - Number(b['Tramo Orden'] ?? 0));
  const sinTiempo = (filas ?? []).find((f) => valor(f, 'tramo') === null)?.envios ?? 0;
  if (!tramos.length) return <SinDatos filas={filas} />;
  const total = tramos.reduce((s, f) => s + (f.envios ?? 0), 0);
  const maximo = Math.max(...tramos.map((f) => f.envios ?? 0));
  return (
    <>
      <div className={estilos.columnas}>
        {tramos.map((f) => {
          const n = f.envios ?? 0;
          const nombre = String(valor(f, 'tramo'));
          return (
            <div key={nombre} className={estilos.columna} title={`${nombre}: ${entero(n)} envíos (${porcentaje(n / total)}) · ${porcentaje(f.pctATiempo)} a tiempo`}>
              <span className={estilos.valorColumna}>{porcentaje(n / total)}</span>
              <div className={`${estilos.pila} ${estilos.pilaUnica}`} style={{ height: `${(n / maximo) * 100}%` }} />
              <span className={estilos.ejeColumna}>{nombre}</span>
            </div>
          );
        })}
      </div>
      {sinTiempo ? <p className={estilos.nota}>{entero(sinTiempo)} envíos sin entregar todavía no tienen tiempo.</p> : null}
    </>
  );
}

function BarrasHorizontales({ filas, dimension, texto }: { filas: FilaAgrupada[] | undefined; dimension: DimensionTransport; texto: (v: string | number | null) => string }) {
  const orden = [...(filas ?? [])].sort(porEnvios);
  if (!orden.length) return <SinDatos filas={filas} />;
  const maximo = orden[0]!.envios ?? 1;
  return (
    <ol className={estilos.barras}>
      {orden.map((f) => {
        const nombre = texto(valor(f, dimension));
        return (
          <li key={nombre} title={`${nombre}: ${entero(f.envios)} envíos · ${porcentaje(f.pctATiempo)} a tiempo · ${dias(f.tiempoMedio)} de media`}>
            <span className={estilos.barraNombre}>{nombre}</span>
            <span className={estilos.barraPista}><span style={{ width: `${((f.envios ?? 0) / maximo) * 100}%` }} /></span>
            <span className={estilos.barraValor}>{entero(f.envios)}</span>
          </li>
        );
      })}
    </ol>
  );
}

type ColumnaMatriz = 'envios' | 'pctATiempo' | 'tasaIncidencias' | 'tasaDevoluciones' | 'tiempoMedio' | 'incidencias';

const COLUMNAS_MATRIZ: Record<ColumnaMatriz, { etiqueta: string; formato: (v: number | null) => string }> = {
  envios: { etiqueta: 'Envíos', formato: entero },
  pctATiempo: { etiqueta: '% a tiempo', formato: porcentaje },
  tasaIncidencias: { etiqueta: 'Tasa incid.', formato: porcentaje },
  tasaDevoluciones: { etiqueta: 'Tasa devol.', formato: porcentaje },
  tiempoMedio: { etiqueta: 'Tiempo medio', formato: dias },
  incidencias: { etiqueta: 'Incidencias', formato: entero },
};

function Matriz({
  padres, hijos, dimPadre, dimHijo, textoPadre, textoHijo, columnas, iconoPadre,
}: {
  padres: FilaAgrupada[] | undefined;
  hijos: FilaAgrupada[] | undefined;
  dimPadre: DimensionTransport;
  dimHijo: DimensionTransport;
  textoPadre: (v: string | number | null) => string;
  textoHijo: (v: string | number | null) => string;
  columnas: ColumnaMatriz[];
  iconoPadre?: (v: string | number | null) => ReactNode;
}) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const alternar = useCallback((clave: string) => {
    setAbiertos((actual) => {
      const siguiente = new Set(actual);
      if (siguiente.has(clave)) siguiente.delete(clave);
      else siguiente.add(clave);
      return siguiente;
    });
  }, []);
  if (!padres?.length) return <SinDatos filas={padres} />;
  const celdas = (f: FilaAgrupada) => columnas.map((c) => <td key={c}>{COLUMNAS_MATRIZ[c].formato(f[c] as number | null)}</td>);
  return (
    <div className={estilos.tablaDesplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr>
            <th scope="col">{dimPadre === 'segmento' ? 'Segmento' : 'Transportista'}</th>
            {columnas.map((c) => <th key={c} scope="col">{COLUMNAS_MATRIZ[c].etiqueta}</th>)}
          </tr>
        </thead>
        <tbody>
          {[...padres].sort(porEnvios).map((p) => {
            const clave = String(valor(p, dimPadre) ?? '');
            const abierto = abiertos.has(clave);
            const suyos = (hijos ?? []).filter((h) => String(valor(h, dimPadre) ?? '') === clave).sort(porEnvios);
            return [
              <tr key={`p-${clave}`} className={estilos.filaPadre}>
                <th scope="row">
                  <button type="button" onClick={() => alternar(clave)} aria-expanded={abierto} disabled={!suyos.length}>
                    {abierto ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                    {iconoPadre ? iconoPadre(valor(p, dimPadre)) : null}
                    {textoPadre(valor(p, dimPadre))}
                  </button>
                </th>
                {celdas(p)}
              </tr>,
              ...(abierto ? suyos.map((h) => (
                <tr key={`h-${clave}-${String(valor(h, dimHijo))}`} className={estilos.filaHija}>
                  <th scope="row">{textoHijo(valor(h, dimHijo))}</th>
                  {celdas(h)}
                </tr>
              )) : []),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ detalle

function DetalleEnvios({ firma }: { firma: string }) {
  const api = useTransport();
  const [orden, setOrden] = useState<OrdenEnvios>('recientes');
  const [texto, setTexto] = useState('');
  const [buscar, setBuscar] = useState('');
  const [envios, setEnvios] = useState<Envio[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [ficha, setFicha] = useState<Envio | null>(null);
  const espera = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    clearTimeout(espera.current);
    espera.current = setTimeout(() => setBuscar(texto.trim()), 450);
    return () => clearTimeout(espera.current);
  }, [texto]);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    const consulta = JSON.parse(firma) as ReturnType<typeof consultaTransport>;
    void api.envios(consulta, orden, buscar).then((filas) => { if (vivo) setEnvios(filas); }).catch((e: unknown) => {
      if (vivo) setError(mensajeDe(e, 'No se pudo leer el detalle de envíos.'));
    }).finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [api, firma, orden, buscar]);

  return (
    <section className={estilos.seccionTabla}>
      <header className={estilos.cabeceraTabla}>
        <div>
          <h2>Detalle de envíos</h2>
          <span>
            {envios ? `${entero(envios.length)} ${envios.length === 500 ? 'primeros' : ''} envíos · ${orden === 'recientes' ? 'los más recientes' : 'los más lentos'}` : ''}
            {cargando ? ' · consultando…' : ''}
          </span>
        </div>
        <div className={estilos.accionesTabla}>
          <label className={estilos.buscar}>
            <Search size={15} aria-hidden="true" />
            <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Albarán, pedido, ST, tracking, cliente…" aria-label="Buscar envío" />
          </label>
          <label className={`${barra.control} ${estilos.selectorOrden}`}>
            <select value={orden} onChange={(e) => setOrden(e.target.value as OrdenEnvios)} aria-label="Orden del detalle">
              <option value="recientes">Más recientes</option>
              <option value="lentos">Más lentos</option>
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </div>
      </header>
      {error ? <div className={estilos.margen}><Aviso titulo="El detalle ha fallado" mensaje={error} /></div> : null}
      <div className={estilos.tablaDesplazable}>
        <table className={`${estilos.tabla} ${estilos.tablaDetalle}`}>
          <thead>
            <tr>
              <th scope="col">Lanzado</th>
              <th scope="col">Albarán</th>
              <th scope="col">Cliente</th>
              <th scope="col">Seg.</th>
              <th scope="col">Transportista</th>
              <th scope="col">Destino</th>
              <th scope="col">Estado</th>
              <th scope="col">Entregado</th>
              <th scope="col">Días lab.</th>
              <th scope="col">SLA</th>
            </tr>
          </thead>
          <tbody>
            {(envios ?? []).map((e, i) => {
              const fuera = e.diasLaborables !== null && e.sla !== null && e.diasLaborables > e.sla;
              return (
                <tr key={`${e.albaran}-${e.tracking ?? ''}-${i}`} className={estilos.filaEnvio} onClick={() => setFicha(e)}>
                  <td>{fechaHora(e.lanzamiento)}</td>
                  <th scope="row"><button type="button" onClick={(ev) => { ev.stopPropagation(); setFicha(e); }}>{e.albaran}</button>
                    {e.pedidos ? <span className={estilos.pedidoFila}>Origen {e.pedidos}</span> : null}
                  </th>
                  <td className={estilos.textoLargo}>{e.cliente ?? '—'}</td>
                  <td>{e.segmento ?? '—'}</td>
                  <td>{e.transportista ? <LogoTransportista nombre={e.transportista} tamano="pequeno" conNombre /> : '—'}</td>
                  <td className={estilos.textoLargo}>{[e.ciudad, e.pais].filter(Boolean).join(' · ') || '—'}</td>
                  <td><EtiquetaEstado estado={e.estado} detalle={e.estadoDetalle} /></td>
                  <td>{fecha(e.entregado)}</td>
                  <td className={fuera ? estilos.fueraSla : ''}>{e.diasLaborables ?? '—'}</td>
                  <td>{e.sla ?? '—'}</td>
                </tr>
              );
            })}
            {envios && !envios.length ? (
              <tr><td colSpan={10} className={estilos.vacio}>Ningún envío con estos filtros{buscar ? ` que contenga «${buscar}»` : ''}.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {ficha ? <FichaEnvio envio={ficha} alCerrar={() => setFicha(null)} /> : null}
    </section>
  );
}

function EtiquetaEstado({ estado, detalle }: { estado: string | null; detalle: string | null }) {
  const definicion = ESTADOS.find((e) => e.valor === estado);
  return (
    <span className={estilos.etiquetaEstado} title={detalle ?? undefined}>
      <i className={`${estilos.muestra} ${definicion ? estilos[definicion.clase] : estilos.estadoSinDatos}`} aria-hidden="true" />
      {detalle && detalle !== estado ? detalle : (estado ?? '—')}
    </span>
  );
}

const HITOS: Array<{ clave: keyof Envio; etiqueta: string }> = [
  { clave: 'lanzamiento', etiqueta: 'Lanzado' },
  { clave: 'etiqueta', etiqueta: 'Etiqueta creada' },
  { clave: 'recogido', etiqueta: 'Recogido' },
  { clave: 'enTransito', etiqueta: 'En tránsito' },
  { clave: 'agenciaDestino', etiqueta: 'En agencia destino' },
  { clave: 'enReparto', etiqueta: 'En reparto' },
  { clave: 'incidencia', etiqueta: 'Incidencia' },
  { clave: 'faltaDefinitiva', etiqueta: 'Falta definitiva' },
  { clave: 'devuelto', etiqueta: 'Devuelto' },
  { clave: 'entregado', etiqueta: 'Entregado' },
];

/** La ficha del envío (la página-tooltip «HTML Detalle Envio» de Power BI). */
function FichaEnvio({ envio: e, alCerrar }: { envio: Envio; alCerrar: () => void }) {
  const cerrar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cerrar.current?.focus();
    const alPulsar = (ev: KeyboardEvent) => { if (ev.key === 'Escape') alCerrar(); };
    document.addEventListener('keydown', alPulsar);
    return () => document.removeEventListener('keydown', alPulsar);
  }, [alCerrar]);
  const hitos = HITOS
    .map((h) => ({ ...h, cuando: aFecha(e[h.clave] as string | null) }))
    .filter((h): h is typeof h & { cuando: Date } => h.cuando !== null)
    .sort((a, b) => a.cuando.getTime() - b.cuando.getTime());
  const fuera = e.diasLaborables !== null && e.sla !== null && e.diasLaborables > e.sla;
  const enlace = enlaceSeguimiento(e.urlTracking);
  const datos: Array<[string, ReactNode]> = [
    ['Cliente', `${e.cliente ?? '—'}${e.codigoCliente ? ` · ${e.codigoCliente}` : ''}`],
    ['Segmento', e.segmento ?? '—'],
    ['Transportista', e.transportista ? <LogoTransportista key="t" nombre={e.transportista} conNombre /> : '—'],
    ['Tracking', enlace ? (
      <a key="t" className={estilos.enlaceTracking} href={enlace} target="_blank" rel="noopener noreferrer">
        {e.tracking ?? 'Ver seguimiento'}
        <ExternalLink size={14} aria-hidden="true" />
        <span className={estilos.oculto}>(abre la web del transportista)</span>
      </a>
    ) : e.tracking ?? '—'],
    ['Picking', e.picking && e.picking !== '0' ? e.picking : '—'],
    ['Origen', e.origen ?? SIN_VALOR.origen],
    ['Pedido / ST', e.pedidos || '—'],
    ['Destino', `${e.ciudad ?? '—'} · ${nombrePais(e.pais)}`],
    ['Estado', <EtiquetaEstado key="estado" estado={e.estado} detalle={e.estadoDetalle} />],
    ['Texto del transportista', e.estadoTransportista ?? '—'],
    ['Entrega prevista', fecha(e.entregaPrevista)],
    ['Tiempo de entrega', e.diasLaborables === null ? '—' : <span key="t" className={fuera ? estilos.fueraSla : ''}>{e.diasLaborables} días laborables · SLA {e.sla ?? '—'} {fuera ? '· fuera de plazo' : '· en plazo'}</span>],
  ];
  return (
    <>
      <button type="button" className={estilos.velo} aria-label="Cerrar la ficha" onClick={alCerrar} />
      <aside className={estilos.ficha} role="dialog" aria-modal="true" aria-labelledby="ficha-envio-titulo">
        <header>
          <div>
            <span className={estilos.antetitulo}>Envío</span>
            <h2 id="ficha-envio-titulo">Albarán {e.albaran}</h2>
          </div>
          <button ref={cerrar} type="button" className={estilos.cerrar} onClick={alCerrar} aria-label="Cerrar">
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <dl className={estilos.datosFicha}>
          {datos.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <h3>Línea de tiempo</h3>
        <ol className={estilos.lineaTiempo}>
          {hitos.map((h, i) => (
            <li key={h.clave} className={h.clave === 'incidencia' || h.clave === 'faltaDefinitiva' ? estilos.hitoIncidencia : ''}>
              <strong>{h.etiqueta}</strong>
              <span>{fechaHora(e[h.clave] as string)}</span>
              {i > 0 ? <small>+{intervalo(hitos[i - 1]!.cuando, h.cuando)}</small> : null}
            </li>
          ))}
        </ol>
      </aside>
    </>
  );
}
