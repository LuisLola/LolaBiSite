/*
 * Evaluación de transportistas: cada uno contra unos objetivos explícitos
 * (`CRITERIOS` en cicloTransport.ts) y comparado con los demás en el tiempo,
 * en plazos y por destino. Las cifras son las medidas del modelo («% A
 * Tiempo», «Tasa Incidencias»…) más la espera a la recogida y el transporte
 * en horas reales (`dax_transportistas` en api/informes_transport.py).
 *
 * No hay página de Power BI equivalente: hereda el permiso del seguimiento.
 */
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, MinusCircle, XCircle } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { COLUMNA_DIMENSION, useTransport, type DimensionTransport, type FilaTransportista, type FiltrosConsultaTransport } from '../clienteTransport';
import { CRITERIOS, MUESTRA_MINIMA, TEXTO_NIVEL, balance, horas, nivelDe, serieDe, type Nivel } from '../cicloTransport';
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
import { consultaTransport, textoValor, useFiltrosTransport } from '../filtrosTransport';
import { dias, entero, mes, nombrePais, porcentaje } from '../formatoTransport';
import estilos from '../Transport.module.css';
import { TransportShell, useTransportPageAccess } from '../TransportShell';

type Por = 'mes' | 'tramo' | 'pais' | 'segmento';
const POR: Por[] = ['mes', 'tramo', 'pais', 'segmento'];

const ICONO_NIVEL: Record<Nivel, typeof CheckCircle2> = {
  bien: CheckCircle2,
  vigilar: AlertTriangle,
  mal: XCircle,
  sinDatos: MinusCircle,
};

function nombreDe(f: FilaTransportista): string {
  return String(f.transportista_norm ?? '');
}

/** El transportista no se filtra aquí: se comparan todos. */
function sinTransportista(c: FiltrosConsultaTransport): FiltrosConsultaTransport {
  const { transportista: _fuera, ...valores } = c.valores;
  return { ...c, valores };
}

export function TransportistasPage() {
  const { cargando: cargandoPermisos, permitido } = useTransportPageAccess('transportistas');
  const api = useTransport();
  const { filtros } = useFiltrosTransport();
  const { metadatos, error: errorInicial } = useMetadatosTransport(!cargandoPermisos && permitido);
  const [filas, setFilas] = useState<FilaTransportista[] | null>(null);
  const [agrupados, setAgrupados] = useState<Partial<Record<Por, FilaTransportista[]>>>({});
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pedida = useMemo(() => consultaTransport(filtros, metadatos), [filtros, metadatos]);
  const consulta = useMemo(() => sinTransportista(pedida), [pedida]);
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    if (!metadatos) return undefined;
    let vivo = true;
    setCargando(true);
    setError(null);
    void Promise.all([api.transportistas(consulta), ...POR.map((p) => api.transportistas(consulta, p as DimensionTransport))])
      .then(([base, ...grupos]) => {
        if (!vivo) return;
        setFilas(base ?? []);
        setAgrupados(Object.fromEntries(POR.map((p, i) => [p, grupos[i]])));
      })
      .catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo evaluar a los transportistas.')); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, metadatos, firma]);

  const puerta = PuertaTransport({ cargando: cargandoPermisos, permitido });
  if (puerta) return puerta;

  const lista = [...(filas ?? [])].filter((f) => nombreDe(f)).sort((a, b) => (b.envios ?? 0) - (a.envios ?? 0));
  const nombres = lista.map(nombreDe);
  const totalEnvios = lista.reduce((s, f) => s + (f.envios ?? 0), 0);

  return (
    <TransportShell>
      <main className={estilos.contenido}>
        <CabeceraTransport
          titulo="Evaluación de transportistas"
          periodo={textoPeriodo(consulta)}
          cargando={cargando}
          metadatos={metadatos}
          consulta={pedida}
          ocultar={['transportista']}
          avisos={errorInicial ? <Aviso titulo="No se pudo abrir el modelo de transportes" mensaje={errorInicial} /> : null}
        />

        {error ? <Aviso titulo="La consulta ha fallado" mensaje={error} /> : null}

        <section className={estilos.fichasTransportista} aria-label="Transportistas">
          {filas === null ? <SinDatos filas={null} /> : null}
          {filas && !lista.length ? <SinDatos filas={[]} /> : null}
          {lista.map((f) => (
            <FichaTransportista
              key={nombreDe(f)}
              fila={f}
              serie={serieDe(nombreDe(f), nombres)}
              parte={totalEnvios ? (f.envios ?? 0) / totalEnvios : null}
              segmentos={(agrupados.segmento ?? []).filter((s) => nombreDe(s) === nombreDe(f))}
            />
          ))}
        </section>

        <div className={estilos.rejillaDos}>
          <Bloque titulo="Puntualidad por mes" detalle="% de entregas dentro del SLA · objetivo 90 %">
            <LineasPuntualidad filas={agrupados.mes} nombres={nombres} />
          </Bloque>
          <Bloque
            titulo="Cuánto tardan en entregar"
            detalle="Envíos entregados por días laborables desde la salida"
            acciones={<Link className={estilos.enlaceVista} to="/logistica/tiempos">Ciclo completo <ArrowRight size={14} aria-hidden="true" /></Link>}
          >
            <RepartoPlazos filas={agrupados.tramo} nombres={nombres} />
          </Bloque>
        </div>

        <Bloque titulo="Por destino" detalle="Transportista › país destino. Pulsa un transportista para ver sus países">
          <TablaDestinos padres={lista} hijos={agrupados.pais} />
        </Bloque>

        <p className={estilos.notaPie}>
          <span>
            Los objetivos son una propuesta para discutir: puntualidad ≥ 90 %, seguimiento ≥ 95 %, incidencias ≤ 1 %, devoluciones ≤ 0,5 % y recogida en ≤ 12 h
            desde que el almacén termina. Con menos de {MUESTRA_MINIMA} envíos un criterio no se juzga. La puntualidad usa el SLA del modelo por
            transportista y destino (TIPSA península 1 día, UPS Europa 2-5…).
          </span>
        </p>
      </main>
    </TransportShell>
  );
}

// ------------------------------------------------------------------ fichas

function valorCriterio(formato: 'pct' | 'horas', v: number | null): string {
  return formato === 'pct' ? porcentaje(v) : horas(v);
}

function FichaTransportista({ fila: f, serie, parte, segmentos }: { fila: FilaTransportista; serie: number; parte: number | null; segmentos: FilaTransportista[] }) {
  const b = balance(f);
  const tono = b.mal ? estilos.balanceMal : b.vigilar ? estilos.balanceVigilar : estilos.balanceBien;
  return (
    <article className={`${estilos.fichaTransportista} ${estilos[`serie${serie}`]}`}>
      <header>
        <LogoTransportista nombre={nombreDe(f)} tamano="grande" />
        <div className={estilos.fichaTitulo}>
          <h2>{nombreDe(f)}</h2>
          <span>{entero(f.envios)} envíos · {porcentaje(parte)} del total</span>
          <span>{segmentos.filter((s) => s.segmento).sort((a, c) => (c.envios ?? 0) - (a.envios ?? 0)).map((s) => `${textoValor('segmento', s.segmento as string)} ${entero(s.envios)}`).join(' · ')}</span>
        </div>
        <span className={`${estilos.balance} ${tono}`} title="Criterios que cumple de los que tienen datos suficientes">
          {b.juzgados ? `${b.cumple} de ${b.juzgados}` : 'Sin juzgar'}
        </span>
      </header>
      <ul className={estilos.criterios}>
        {CRITERIOS.map((c) => {
          const nivel = nivelDe(c, f);
          const Icono = ICONO_NIVEL[nivel];
          return (
            <li key={c.clave} title={`${c.ayuda}. Muestra: ${entero(c.muestra(f))} envíos`}>
              <span className={estilos.criterioNombre}>{c.etiqueta}</span>
              <strong className={nivel === 'sinDatos' ? estilos.valorDudoso : ''}>{valorCriterio(c.formato, c.valor(f))}</strong>
              <span className={estilos.criterioObjetivo}>obj. {c.objetivo}</span>
              <span className={`${estilos.nivel} ${estilos[`nivel_${nivel}`]}`}>
                <Icono size={13} aria-hidden="true" />{TEXTO_NIVEL[nivel]}
              </span>
            </li>
          );
        })}
      </ul>
      <dl className={estilos.fichaPie}>
        <div><dt>Entrega</dt><dd>{dias(f.tiempoMediana)} <small>mediana lab. · P90 {dias(f.tiempoP90)}</small></dd></div>
        <div><dt>Transporte</dt><dd>{horas(f.transporteMediana)} <small>mediana real · P90 {horas(f.transporteP90)}</small></dd></div>
        <div><dt>SLA medio</dt><dd>{dias(f.slaMedio)} <small>según destinos</small></dd></div>
        <div><dt>En curso</dt><dd>{entero(f.enCurso)} <small>{entero(f.incidencias)} con incidencia</small></dd></div>
      </dl>
    </article>
  );
}

// ----------------------------------------------------------------- líneas

const ANCHO = 640;
const ALTO = 230;
const MARGEN = { arriba: 14, derecha: 64, abajo: 26, izquierda: 40 };

function LineasPuntualidad({ filas, nombres }: { filas: FilaTransportista[] | undefined; nombres: string[] }) {
  const [activo, setActivo] = useState<number | null>(null);
  const meses = useMemo(() => [...new Set((filas ?? []).map((f) => String(f[COLUMNA_DIMENSION.mes] ?? '')).filter(Boolean))].sort(), [filas]);
  if (!filas) return <SinDatos filas={null} />;
  if (!meses.length) return <SinDatos filas={[]} />;
  const series = nombres.map((nombre) => ({
    nombre,
    serie: serieDe(nombre, nombres),
    puntos: meses.map((m) => {
      const f = filas.find((x) => nombreDe(x) === nombre && String(x[COLUMNA_DIMENSION.mes]) === m);
      const n = f?.conTiempo ?? 0;
      return { mes: m, v: f && n >= MUESTRA_MINIMA ? f.pctATiempo : null, n, envios: f?.envios ?? 0 };
    }),
  })).filter((s) => s.puntos.some((p) => p.v !== null));
  const valores = series.flatMap((s) => s.puntos.map((p) => p.v)).filter((v): v is number => v !== null);
  const minimo = Math.max(0, Math.floor((Math.min(0.9, ...valores) - 0.05) * 10) / 10);
  const anchoUtil = ANCHO - MARGEN.izquierda - MARGEN.derecha;
  const altoUtil = ALTO - MARGEN.arriba - MARGEN.abajo;
  const x = (i: number) => MARGEN.izquierda + (meses.length === 1 ? anchoUtil / 2 : (i / (meses.length - 1)) * anchoUtil);
  const y = (v: number) => MARGEN.arriba + (1 - (v - minimo) / (1 - minimo)) * altoUtil;
  const marcas = [];
  for (let v = minimo; v <= 1.0001; v += minimo >= 0.5 ? 0.1 : 0.2) marcas.push(Math.round(v * 100) / 100);
  const paso = meses.length > 1 ? anchoUtil / (meses.length - 1) : anchoUtil;

  return (
    <div className={estilos.graficoLineas} onMouseLeave={() => setActivo(null)}>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-label={`Puntualidad por mes: ${series.map((s) => s.nombre).join(', ')}`}>
        {marcas.map((v) => (
          <g key={v}>
            <line className={estilos.rejillaLinea} x1={MARGEN.izquierda} x2={ANCHO - MARGEN.derecha} y1={y(v)} y2={y(v)} />
            <text className={estilos.ejeTexto} x={MARGEN.izquierda - 6} y={y(v) + 4} textAnchor="end">{Math.round(v * 100)} %</text>
          </g>
        ))}
        <line className={estilos.lineaObjetivo} x1={MARGEN.izquierda} x2={ANCHO - MARGEN.derecha} y1={y(0.9)} y2={y(0.9)} />
        {meses.map((m, i) => (
          <text key={m} className={estilos.ejeTexto} x={x(i)} y={ALTO - 6} textAnchor="middle">{mes(m)}</text>
        ))}
        {activo !== null ? <line className={estilos.cruceta} x1={x(activo)} x2={x(activo)} y1={MARGEN.arriba} y2={ALTO - MARGEN.abajo} /> : null}
        {series.map((s) => {
          const tramos: string[] = [];
          let actual = '';
          s.puntos.forEach((p, i) => {
            if (p.v === null) { if (actual) tramos.push(actual); actual = ''; return; }
            actual += `${actual ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`;
          });
          if (actual) tramos.push(actual);
          const ultimo = [...s.puntos.keys()].reverse().find((i) => s.puntos[i]!.v !== null);
          return (
            <g key={s.nombre} className={estilos[`serie${s.serie}`]}>
              {tramos.map((d) => <path key={d} className={estilos.lineaSerie} d={d} />)}
              {s.puntos.map((p, i) => (p.v === null ? null : (
                <circle key={p.mes} className={estilos.puntoSerie} cx={x(i)} cy={y(p.v)} r={activo === i ? 5 : 4} />
              )))}
              {ultimo !== undefined ? (
                <text className={estilos.etiquetaSerie} x={x(ultimo) + 9} y={y(s.puntos[ultimo]!.v!) + 4}>{s.nombre}</text>
              ) : null}
            </g>
          );
        })}
        {meses.map((m, i) => (
          <rect
            key={`zona-${m}`}
            className={estilos.zonaHover}
            x={x(i) - paso / 2}
            y={0}
            width={paso}
            height={ALTO}
            onMouseEnter={() => setActivo(i)}
          />
        ))}
      </svg>
      {activo !== null ? (
        <div className={estilos.tooltipFijo} role="tooltip" style={{ left: `${(x(activo) / ANCHO) * 100}%` }}>
          <strong>{mes(meses[activo])}</strong>
          {series.map((s) => {
            const p = s.puntos[activo]!;
            return (
              <span key={s.nombre}>
                <i className={`${estilos.muestra} ${estilos[`fondoSerie${s.serie}`]}`} aria-hidden="true" />
                {s.nombre}
                <b>{p.v === null ? (p.envios ? `${entero(p.n)} entregas` : '—') : porcentaje(p.v)}</b>
              </span>
            );
          })}
        </div>
      ) : null}
      <ul className={estilos.leyendaSeries}>
        {series.map((s) => (
          <li key={s.nombre}><i className={`${estilos.muestraLinea} ${estilos[`fondoSerie${s.serie}`]}`} aria-hidden="true" /><LogoTransportista nombre={s.nombre} tamano="pequeno" conNombre /></li>
        ))}
        <li><i className={estilos.muestraObjetivo} aria-hidden="true" />Objetivo 90 %</li>
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- plazos

/** Del 18 % de primario (el tramo más rápido) al 100 % (el más lento). `orden` es la posición (1…pasos) entre los tramos con envíos. */
function intensidad(orden: number, pasos: number): number {
  return Math.round(18 + ((orden - 1) / Math.max(pasos - 1, 1)) * 82);
}

function RepartoPlazos({ filas, nombres }: { filas: FilaTransportista[] | undefined; nombres: string[] }) {
  if (!filas) return <SinDatos filas={null} />;
  const tramos = [...new Map(
    filas.filter((f) => f['Tramo Tiempo']).map((f) => [String(f['Tramo Tiempo']), Number(f['Tramo Orden'] ?? 0)]),
  ).entries()].sort((a, b) => a[1] - b[1]).map(([t], i) => [t, i + 1] as [string, number]);
  const filasPorTransportista = nombres.map((nombre) => {
    const suyas = filas.filter((f) => nombreDe(f) === nombre && f['Tramo Tiempo']);
    const total = suyas.reduce((s, f) => s + (f.envios ?? 0), 0);
    return {
      nombre,
      total,
      trozos: tramos.map(([t, orden]) => {
        const n = suyas.find((f) => String(f['Tramo Tiempo']) === t)?.envios ?? 0;
        return { tramo: t, orden, n, parte: total ? n / total : 0 };
      }),
    };
  }).filter((f) => f.total > 0);
  if (!filasPorTransportista.length) return <SinDatos filas={[]} />;
  const pasos = tramos.length;
  return (
    <div className={estilos.plazos}>
      {filasPorTransportista.map((f) => (
        <div key={f.nombre} className={estilos.filaPlazo}>
          <LogoTransportista nombre={f.nombre} tamano="pequeno" conNombre />
          <div className={estilos.pistaPlazo} role="img" aria-label={`${f.nombre}: ${f.trozos.map((t) => `${t.tramo} ${porcentaje(t.parte)}`).join(', ')}`}>
            {f.trozos.filter((t) => t.n > 0).map((t) => (
              <span
                key={t.tramo}
                className={`${estilos.trozoPlazo} ${intensidad(t.orden, pasos) > 55 ? estilos.trozoOscuro : ''}`}
                style={{ flexGrow: t.parte, ['--local-intensidad' as string]: `${intensidad(t.orden, pasos)}%` }}
                title={`${t.tramo}: ${entero(t.n)} envíos (${porcentaje(t.parte)})`}
              >
                {t.parte >= 0.1 ? porcentaje(t.parte).replace(/,\d/u, '') : ''}
              </span>
            ))}
          </div>
          <span className={estilos.totalPlazo}>{entero(f.total)}</span>
        </div>
      ))}
      <ul className={estilos.leyendaPlazos}>
        {tramos.map(([t, orden]) => (
          <li key={t}>
            <i className={`${estilos.muestra} ${estilos.muestraPlazo}`} style={{ ['--local-intensidad' as string]: `${intensidad(orden, pasos)}%` }} aria-hidden="true" />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

// --------------------------------------------------------------- destinos

function TablaDestinos({ padres, hijos }: { padres: FilaTransportista[]; hijos: FilaTransportista[] | undefined }) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  if (!padres.length) return <SinDatos filas={hijos ? [] : null} />;
  const alternar = (clave: string) => setAbiertos((a) => {
    const s = new Set(a);
    if (s.has(clave)) s.delete(clave); else s.add(clave);
    return s;
  });
  const celdas = (f: FilaTransportista) => {
    const fuera = f.pctATiempo !== null && (f.conTiempo ?? 0) >= MUESTRA_MINIMA && f.pctATiempo < 0.75;
    return (
      <>
        <td>{entero(f.envios)}</td>
        <td className={fuera ? estilos.fueraSla : ''}>{porcentaje(f.pctATiempo)}</td>
        <td>{dias(f.tiempoMediana)}</td>
        <td>{dias(f.slaMedio)}</td>
        <td>{porcentaje(f.tasaIncidencias ?? (f.operativos ? 0 : null))}</td>
        <td>{porcentaje(f.cobertura)}</td>
      </>
    );
  };
  return (
    <div className={estilos.tablaDesplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr>
            <th scope="col">Transportista / país</th>
            <th scope="col">Envíos</th>
            <th scope="col">% a tiempo</th>
            <th scope="col" title="Mediana de días laborables">Entrega</th>
            <th scope="col">SLA</th>
            <th scope="col">Incidencias</th>
            <th scope="col">Seguimiento</th>
          </tr>
        </thead>
        <tbody>
          {padres.map((p) => {
            const nombre = nombreDe(p);
            const abierto = abiertos.has(nombre);
            const suyos = (hijos ?? []).filter((h) => nombreDe(h) === nombre).sort((a, b) => (b.envios ?? 0) - (a.envios ?? 0));
            return (
              <Fragment key={nombre}>
                <tr className={estilos.filaPadre}>
                  <th scope="row">
                    <button type="button" onClick={() => alternar(nombre)} aria-expanded={abierto} disabled={!suyos.length}>
                      {abierto ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                      <LogoTransportista nombre={nombre} tamano="pequeno" conNombre />
                      <span className={estilos.cuentaHijos}>{suyos.length ? `${suyos.length} países` : ''}</span>
                    </button>
                  </th>
                  {celdas(p)}
                </tr>
                {abierto ? suyos.map((h) => (
                  <tr key={`${nombre}-${String(h[COLUMNA_DIMENSION.pais])}`} className={estilos.filaHija}>
                    <th scope="row">{nombrePais(h[COLUMNA_DIMENSION.pais] as string | null)}</th>
                    {celdas(h)}
                  </tr>
                )) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
