/*
 * Cancelaciones y devoluciones por motivo: la temporada contra su comparable,
 * como el cuadro de Bi2Go, con el modelo B2BSalesOrder (ver
 * api/informes_b2b_motivos.py). Importes netos y temporada completa.
 *
 * Cada lado (cancelaciones / devoluciones) tiene su treemap de la temporada y
 * una tabla con el total arriba y fijo. Se baja de nivel: motivo › cliente (o
 * el nivel elegido) › pedido o abono. Cada nivel se pide al desplegar.
 */
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { claveDimension, type CampoModelo } from '../../SgiRetail/sgiretailDashboard';
import { formatear } from '../Analisis/formatoB2B';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import { BarraFiltrosB2B } from '../BarraFiltrosB2B';
import { useB2B, type FilaMotivo, type FiltrosMotivosB2B, type MetadatosB2B, type TipoMotivo, type ValorNivel } from '../clienteB2B';
import { filtrosModeloB2B, temporadaEfectiva, useFiltrosB2B } from '../filtrosB2B';
import { treemap } from './treemap';
import estilos from './MotivosB2BPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const TIPOS: Record<TipoMotivo, { titulo: string; corto: string; documento: string; ayuda: string }> = {
  cancelacion: {
    titulo: 'Cancelaciones',
    corto: 'cancel.',
    documento: 'Pedido',
    ayuda: 'Líneas de pedido anuladas como incidencia, importe neto, por el motivo de la incidencia',
  },
  devolucion: {
    titulo: 'Devoluciones',
    corto: 'devol.',
    documento: 'Abono',
    ayuda: 'Notas de crédito (abonos) de la temporada, importe neto, por el motivo de devolución',
  },
};

/** Niveles que no tienen sentido bajo un motivo (la temporada ya está fijada; el pedido es el último nivel). */
const NIVELES_FUERA = new Set(['Temporada', 'Pedido', 'Año', 'Mes', 'Semana']);

function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

const euros = (v: unknown) => formatear(v, 'euros').texto;
const pct = (v: number | null) => formatear(v, 'porcentaje').texto;
const entero = (v: unknown) => formatear(v, 'entero').texto;

function cuota(parte: number | null | undefined, total: number | null | undefined): number | null {
  if (parte === null || parte === undefined || !total) return null;
  return Math.abs(parte) / Math.abs(total);
}

export function MotivosB2BPage() {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess('motivos');
  const api = useB2B();
  const { filtros } = useFiltrosB2B();
  const [metadatos, setMetadatos] = useState<MetadatosB2B | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [claveNivel, setClaveNivel] = useState<string>('');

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

  const base = useMemo(
    () => (metadatos && temporada ? { temporada, ...modelo, muestrario: filtros.muestrario } : null),
    [metadatos, temporada, modelo, filtros.muestrario],
  );

  if (cargandoPermisos) return <B2BShell><div className={estilos.estado}><span className={estilos.spinner} aria-hidden="true" />Comprobando acceso…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={estilos.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

  return (
    <B2BShell metadatos={metadatos}>
      <main className={estilos.contenido}>
        <CabeceraFija>
          <header className={estilos.cabecera}>
            <div>
              <span className={estilos.antetitulo}>B2B · Multimarca</span>
              <h1>Cancelaciones y devoluciones</h1>
            </div>
            <div className={estilos.periodo}>
              <strong>{temporada ? `${temporada}${comparada ? ` frente a ${comparada}` : ''}` : '—'}</strong>
              <span>Temporada completa · importes netos · {filtros.muestrario === 'sin' ? 'sin muestrario' : filtros.muestrario === 'solo' ? 'solo muestrario' : 'con muestrario'}</span>
            </div>
          </header>

          <BarraFiltrosB2B metadatos={metadatos} soloTemporada />
        </CabeceraFija>

        {errorInicial ? <div className={estilos.error} role="alert"><strong>No se pudo abrir el modelo B2B</strong><p>{errorInicial}</p></div> : null}

        {base ? (
          <>
            <Resumen base={base} temporada={temporada} comparada={comparada} />
            <div className={estilos.nivelElegido}>
              <span>Al desplegar un motivo, ver por</span>
              <span className={estilos.selector}>
                <select value={nivel ? claveDimension(nivel) : ''} onChange={(e) => setClaveNivel(e.target.value)} aria-label="Nivel bajo el motivo">
                  {opcionesNivel.map((c) => <option key={claveDimension(c)} value={claveDimension(c)}>{c.etiqueta}</option>)}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </span>
              <span>› y después el pedido o el abono</span>
            </div>
            <div className={estilos.lados}>
              {(['cancelacion', 'devolucion'] as const).map((tipo) => (
                <PanelMotivos key={tipo} tipo={tipo} base={base} temporada={temporada} comparada={comparada} nivel={nivel} />
              ))}
            </div>
            <p className={estilos.nota}>
              Como Bi2Go: la temporada completa contra su comparable ({comparada ?? 'sin comparable'}), sin fecha de corte. «% ped.» es el importe sobre el
              pedido neto vivo de la temporada (sin anulados ni incidencias) con los mismos filtros. Los motivos de devolución llegan como código; los nombres
              se han cruzado con Bi2Go y los códigos sin nombre salen como «Motivo N». Un motivo escrito a mano o en blanco es «Sin motivo».
            </p>
          </>
        ) : null}
      </main>
    </B2BShell>
  );
}

type Base = Omit<FiltrosMotivosB2B, 'tipo'>;

/** Las tarjetas: lo cancelado y lo devuelto, sobre el pedido, y su evolución. */
function Resumen({ base, temporada, comparada }: { base: Base; temporada: string; comparada: string | null }) {
  const api = useB2B();
  const [totales, setTotales] = useState<Partial<Record<TipoMotivo, FilaMotivo | null>>>({});
  const firma = JSON.stringify(base);
  useEffect(() => {
    let vivo = true;
    setTotales({});
    void Promise.all([api.totalMotivos({ ...base, tipo: 'cancelacion' }), api.totalMotivos({ ...base, tipo: 'devolucion' })])
      .then(([c, d]) => { if (vivo) setTotales({ cancelacion: c, devolucion: d }); })
      .catch(() => { if (vivo) setTotales({ cancelacion: null, devolucion: null }); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);
  const c = totales.cancelacion;
  const d = totales.devolucion;
  const pedido = c?.pedido ?? d?.pedido ?? null;
  const pedidoAnt = c?.pedidoComparada ?? d?.pedidoComparada ?? null;
  const impacto = c || d ? (c?.actual ?? 0) + (d?.actual ?? 0) : null;
  const impactoAnt = c || d ? (c?.comparada ?? 0) + (d?.comparada ?? 0) : null;
  const evolPedido = pedido !== null && pedidoAnt ? pedido / pedidoAnt - 1 : null;
  const tarjetas = [
    { etiqueta: `Pedido neto ${temporada}`, valor: euros(pedido), detalle: `${comparada ?? ''} ${euros(pedidoAnt)}`, delta: evolPedido, deltaFormato: 'evolPorcentaje' as const },
    { etiqueta: `Cancelado ${temporada}`, valor: euros(c?.actual), detalle: `${pct(cuota(c?.actual, pedido))} del pedido · ${entero(c?.documentos)} pedidos`, delta: cuota(c?.actual, pedido) !== null && cuota(c?.comparada, pedidoAnt) !== null ? cuota(c?.actual, pedido)! - cuota(c?.comparada, pedidoAnt)! : null, deltaFormato: 'evolPorcentajeInverso' as const, nota: `vs ${pct(cuota(c?.comparada, pedidoAnt))} en ${comparada ?? '—'}` },
    { etiqueta: `Devuelto ${temporada}`, valor: euros(d?.actual), detalle: `${pct(cuota(d?.actual, pedido))} del pedido · ${entero(d?.documentos)} abonos`, delta: cuota(d?.actual, pedido) !== null && cuota(d?.comparada, pedidoAnt) !== null ? cuota(d?.actual, pedido)! - cuota(d?.comparada, pedidoAnt)! : null, deltaFormato: 'evolPorcentajeInverso' as const, nota: `vs ${pct(cuota(d?.comparada, pedidoAnt))} en ${comparada ?? '—'}` },
    { etiqueta: 'Impacto total', valor: euros(impacto), detalle: `${pct(cuota(impacto, pedido))} del pedido neto`, delta: cuota(impacto, pedido) !== null && cuota(impactoAnt, pedidoAnt) !== null ? cuota(impacto, pedido)! - cuota(impactoAnt, pedidoAnt)! : null, deltaFormato: 'evolPorcentajeInverso' as const, nota: `vs ${pct(cuota(impactoAnt, pedidoAnt))} en ${comparada ?? '—'}` },
  ];
  return (
    <section className={estilos.tarjetas} aria-label="Resumen">
      {tarjetas.map((t) => {
        const delta = t.delta === null ? null : formatear(t.delta, t.deltaFormato);
        return (
          <article key={t.etiqueta} className={estilos.tarjeta}>
            <span className={estilos.tarjetaEtiqueta}>{t.etiqueta}</span>
            <strong>{c === undefined ? '…' : t.valor}</strong>
            <span className={estilos.tarjetaDetalle}>{c === undefined ? '' : t.detalle}</span>
            {delta ? (
              <span className={`${estilos.delta} ${delta.tono ? estilos[delta.tono] : ''}`}>
                {t.deltaFormato === 'evolPorcentajeInverso' ? delta.texto.replace(' %', ' pts') : delta.texto}{'nota' in t && t.nota ? <em> {t.nota}</em> : <em> vs {comparada}</em>}
              </span>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}

type Rama = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'ok'; filas: FilaMotivo[] };

interface Nodo {
  clave: string;
  nombre: string;
  fila: FilaMotivo;
  profundidad: number;
  motivo: string;
  padres: Array<{ campo: CampoModelo; valor: ValorNivel }>;
}

function PanelMotivos({ tipo, base, temporada, comparada, nivel }: { tipo: TipoMotivo; base: Base; temporada: string; comparada: string | null; nivel: CampoModelo | null }) {
  const api = useB2B();
  const def = TIPOS[tipo];
  const [total, setTotal] = useState<FilaMotivo | null | undefined>(undefined);
  const [ramas, setRamas] = useState<Map<string, Rama>>(new Map());
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const firma = JSON.stringify([base, nivel ? claveDimension(nivel) : null]);
  const vigente = useRef(firma);

  const cargar = useCallback((clave: string, peticion: FiltrosMotivosB2B) => {
    setRamas((m) => new Map(m).set(clave, { estado: 'cargando' }));
    const firmaPedida = vigente.current;
    void api.motivos(peticion).then((filas) => {
      if (vigente.current === firmaPedida) setRamas((m) => new Map(m).set(clave, { estado: 'ok', filas }));
    }).catch((e: unknown) => {
      if (vigente.current === firmaPedida) setRamas((m) => new Map(m).set(clave, { estado: 'error', mensaje: mensajeDe(e, 'No se pudo consultar el modelo.') }));
    });
  }, [api]);

  useEffect(() => {
    vigente.current = firma;
    setAbiertos(new Set());
    setRamas(new Map());
    setTotal(undefined);
    cargar('', { ...base, tipo });
    let vivo = true;
    void api.totalMotivos({ ...base, tipo }).then((t) => { if (vivo) setTotal(t); }).catch(() => { if (vivo) setTotal(null); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, tipo]);

  const raiz = ramas.get('');
  const motivos = raiz?.estado === 'ok' ? [...raiz.filas].sort((a, b) => Math.abs(b.actual ?? 0) - Math.abs(a.actual ?? 0) || Math.abs(b.comparada ?? 0) - Math.abs(a.comparada ?? 0)) : [];

  const alternar = (nodo: Nodo) => {
    const abierto = abiertos.has(nodo.clave);
    setAbiertos((s) => {
      const n = new Set(s);
      if (abierto) n.delete(nodo.clave);
      else n.add(nodo.clave);
      return n;
    });
    if (abierto || ramas.get(nodo.clave)?.estado === 'ok' || ramas.get(nodo.clave)?.estado === 'cargando') return;
    const documento = nodo.profundidad === 1 || !nivel;
    cargar(nodo.clave, { ...base, tipo, motivo: nodo.motivo, nivel: documento ? 'documento' : nivel!, padres: nodo.padres });
  };

  const filasTabla: JSX.Element[] = [];
  const pintar = (filas: FilaMotivo[], profundidad: number, motivo: string | null, padres: Nodo['padres'], totalPadre: number | null, clavePadre: string) => {
    const orden = [...filas].sort((a, b) => Math.abs(b.actual ?? 0) - Math.abs(a.actual ?? 0) || Math.abs(b.comparada ?? 0) - Math.abs(a.comparada ?? 0));
    const totalPadreAnt = profundidad === 0 ? total?.comparada ?? null : null;
    for (const fila of orden) {
      const nombreCol = profundidad === 0 ? 'motivo' : Object.keys(fila).find((k) => !['actual', 'comparada', 'documentos', 'documentosComparada', 'pedido', 'pedidoComparada'].includes(k)) ?? '';
      const valor = (fila[nombreCol] ?? null) as ValorNivel | null;
      const nombre = valor === null || valor === '' ? '(En blanco)' : String(valor);
      const clave = `${clavePadre}/${nombre}`;
      const nodo: Nodo = {
        clave,
        nombre,
        fila,
        profundidad,
        motivo: motivo ?? nombre,
        padres: profundidad === 1 && nivel && valor !== null ? [...padres, { campo: nivel, valor }] : padres,
      };
      const ultimoNivel = profundidad >= 2;
      const abierto = abiertos.has(clave);
      const pedidoFila = profundidad === 0 ? total?.pedido ?? null : fila.pedido ?? null;
      const pedidoFilaAnt = profundidad === 0 ? total?.pedidoComparada ?? null : fila.pedidoComparada ?? null;
      const delta = fila.actual !== null || fila.comparada !== null ? (fila.actual ?? 0) - (fila.comparada ?? 0) : null;
      const cuotaActual = cuota(fila.actual, totalPadre);
      const cuotaAnt = profundidad === 0 ? cuota(fila.comparada, totalPadreAnt) : null;
      filasTabla.push(
        <tr key={clave} className={estilos[`nivel${profundidad}`]}>
          <th scope="row">
            {ultimoNivel ? (
              <span className={estilos.hoja} title={nombre}>{profundidad === 2 ? `${def.documento} ${nombre}` : nombre}</span>
            ) : (
              <button type="button" onClick={() => alternar(nodo)} aria-expanded={abierto} title={nombre}>
                {abierto ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                <span>{nombre}</span>
              </button>
            )}
          </th>
          <td>{euros(fila.actual)}</td>
          <td><Cuota valor={cuotaActual} /></td>
          <td className={estilos.suave}>{pct(cuota(fila.actual, pedidoFila))}</td>
          <td className={estilos.separadorCol}>{euros(fila.comparada)}</td>
          <td>{profundidad === 0 ? <Cuota valor={cuotaAnt} apagada /> : <span className={estilos.suave}>—</span>}</td>
          <td className={estilos.suave}>{pct(cuota(fila.comparada, pedidoFilaAnt))}</td>
          <td className={delta === null ? '' : delta > 0.5 ? estilos.positivo : delta < -0.5 ? estilos.negativo : ''}>{delta === null ? '—' : formatear(delta, 'evolEuros').texto}</td>
        </tr>,
      );
      if (abierto) {
        const rama = ramas.get(clave);
        if (!rama || rama.estado === 'cargando') {
          filasTabla.push(<tr key={`${clave}-c`} className={estilos[`nivel${profundidad + 1}`]}><th scope="row" colSpan={8}><span className={estilos.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Cargando…</span></th></tr>);
        } else if (rama.estado === 'error') {
          filasTabla.push(<tr key={`${clave}-e`}><td colSpan={8} className={estilos.errorFila}>{rama.mensaje}</td></tr>);
        } else if (!rama.filas.length) {
          filasTabla.push(<tr key={`${clave}-v`} className={estilos[`nivel${profundidad + 1}`]}><th scope="row" colSpan={8} className={estilos.suave}>Sin datos</th></tr>);
        } else {
          pintar(rama.filas, profundidad + 1, nodo.motivo, nodo.padres, fila.actual, clave);
        }
      }
    }
  };
  if (raiz?.estado === 'ok') pintar(motivos, 0, null, [], total?.actual ?? null, '');

  return (
    <section className={estilos.panel}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>{def.titulo}</h2>
          <span>{def.ayuda}</span>
        </div>
        <div className={estilos.panelTotal}>
          <strong>{total === undefined ? '…' : euros(total?.actual)}</strong>
          <span>{pct(cuota(total?.actual, total?.pedido))} del pedido {temporada}</span>
        </div>
      </header>

      {raiz?.estado === 'error' ? <div className={estilos.error} role="alert"><strong>La consulta ha fallado</strong><p>{raiz.mensaje}</p></div> : null}

      <div className={estilos.cuerpo}>
      <Treemap filas={motivos} temporada={temporada} alPulsar={(nombre) => {
        const fila = motivos.find((m) => m.motivo === nombre);
        if (fila) alternar({ clave: `/${nombre}`, nombre, fila, profundidad: 0, motivo: nombre, padres: [] });
      }} abiertos={abiertos} />

      <div className={estilos.tablaDesplazable}>
        <table className={estilos.tabla}>
          <thead>
            <tr className={estilos.grupos}>
              <th scope="col" />
              <th scope="colgroup" colSpan={3}>Temporada {temporada}</th>
              <th scope="colgroup" colSpan={3} className={estilos.separadorCol}>Temporada {comparada ?? '—'}</th>
              <th scope="col" />
            </tr>
            <tr>
              <th scope="col">Motivo{nivel ? ` › ${nivel.etiqueta.toLowerCase()} › ${def.documento.toLowerCase()}` : ''}</th>
              <th scope="col">€ {def.corto}</th>
              <th scope="col">%</th>
              <th scope="col">% ped.</th>
              <th scope="col" className={estilos.separadorCol}>€ {def.corto}</th>
              <th scope="col">%</th>
              <th scope="col">% ped.</th>
              <th scope="col" title={`${temporada} menos ${comparada ?? ''}: positivo es menos ${def.titulo.toLowerCase()}`}>Diferencia</th>
            </tr>
            <tr className={estilos.total}>
              <th scope="row">Total</th>
              <td>{euros(total?.actual)}</td>
              <td />
              <td>{pct(cuota(total?.actual, total?.pedido))}</td>
              <td className={estilos.separadorCol}>{euros(total?.comparada)}</td>
              <td />
              <td>{pct(cuota(total?.comparada, total?.pedidoComparada))}</td>
              <td>{total ? formatear((total.actual ?? 0) - (total.comparada ?? 0), 'evolEuros').texto : '—'}</td>
            </tr>
          </thead>
          <tbody>
            {!raiz || raiz.estado === 'cargando' ? (
              <tr><td colSpan={8} className={estilos.suave}><span className={estilos.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Consultando…</span></td></tr>
            ) : raiz.estado === 'ok' && !raiz.filas.length ? (
              <tr><td colSpan={8} className={estilos.suave}>Sin {def.titulo.toLowerCase()} con estos filtros.</td></tr>
            ) : filasTabla}
          </tbody>
        </table>
      </div>
      </div>
    </section>
  );
}

function Cuota({ valor, apagada = false }: { valor: number | null; apagada?: boolean }) {
  if (valor === null) return <span className={estilos.suave}>—</span>;
  return (
    <span className={estilos.cuota}>
      <span className={`${estilos.cuotaBarra} ${apagada ? estilos.cuotaApagada : ''}`} style={{ width: `${Math.min(100, valor * 100)}%` }} />
      <span className={estilos.cuotaTexto}>{Math.round(valor * 100)} %</span>
    </span>
  );
}

/** Treemap de la temporada: el área es el importe; el tono, también (un solo color). */
function Treemap({ filas, temporada, alPulsar, abiertos }: { filas: FilaMotivo[]; temporada: string; alPulsar: (motivo: string) => void; abiertos: Set<string> }) {
  const datos = filas.filter((f) => Math.abs(f.actual ?? 0) > 0);
  if (!datos.length) return <div className={estilos.treemapVacio}>{filas.length ? `Sin importe en ${temporada}` : ''}</div>;
  const total = datos.reduce((s, f) => s + Math.abs(f.actual ?? 0), 0);
  const cajas = treemap(datos.map((f) => Math.abs(f.actual ?? 0)), 100, 100);
  const maximo = Math.abs(datos[0]!.actual ?? 0);
  return (
    <div className={estilos.treemap} role="list" aria-label={`Reparto por motivo en ${temporada}`}>
      {datos.map((f, i) => {
        const caja = cajas[i]!;
        const parte = Math.abs(f.actual ?? 0) / total;
        // 30 %–100 % de intensidad según el importe: el mayor, el más oscuro.
        const intensidad = 30 + Math.round((Math.abs(f.actual ?? 0) / maximo) * 70);
        const claro = intensidad < 55;
        const nombre = String(f.motivo ?? '');
        return (
          <button
            key={nombre}
            type="button"
            role="listitem"
            className={`${estilos.caja} ${claro ? estilos.cajaClara : ''} ${abiertos.has(`/${nombre}`) ? estilos.cajaAbierta : ''}`}
            style={{
              left: `${caja.x}%`, top: `${caja.y}%`, width: `${caja.ancho}%`, height: `${caja.alto}%`,
              background: `color-mix(in srgb, var(--primario) ${intensidad}%, var(--tarjeta))`,
            }}
            title={`${nombre}: ${euros(f.actual)} (${pct(parte)})`}
            onClick={() => alPulsar(nombre)}
          >
            {caja.ancho >= 14 && caja.alto >= 12 ? (
              <>
                <span className={estilos.cajaNombre}>{nombre}</span>
                <span className={estilos.cajaValor}>{pct(parte)}</span>
              </>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
