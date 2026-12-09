/*
 * Plan de servicio (informe «Plan de Servicio B2B», ver
 * api/informes_serviceplan.py). Una sola pestaña con dos lecturas, que se
 * cambian con el selector bajo el título (y ?vista=material en la URL):
 *
 *   · servicio: la cartera pendiente repartida en picking / 1ª quincena /
 *     2ª quincena / más de 30 días / faltas, por fin de servicio del pedido,
 *     y por cliente › pedido › líneas (la ficha del pedido);
 *   · material: lo mismo desde el artículo: qué está en almacén, en tránsito o
 *     falta, por modelo-color › pedido, en unidades.
 *
 * Totales arriba y fijos; cada nivel se pide al desplegar.
 */
import { ChevronDown, ChevronRight, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatear } from '../Analisis/formatoB2B';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import base from '../Motivos/MotivosB2BPage.module.css';
import {
  COLUMNA_NIVEL,
  DETALLE_NIVEL,
  usePlan,
  type CifrasPlan,
  type ClaveFiltroPlan,
  type ConsultaPlan,
  type FilaPlan,
  type LineaPlan,
  type MedidaPlan,
  type MetadatosPlan,
  type NivelPlan,
  type ValorPlan,
  valorDeFila,
} from './clientePlan';
import { FILTROS_LISTA, consultaPlan, temporadaPlan, useFiltrosPlan } from './filtrosPlan';
import estilos from './PlanServicioPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';

export type VistaPlan = 'servicio' | 'material';

type ClaveTramo = 'picking' | 'q1' | 'q2' | 'q30' | 'retrasado' | 'faltas' | 'asignado' | 'transito';

/** Los tramos en que se reparte lo pendiente, en cada vista (suman lo pendiente). */
export const TRAMOS: Record<VistaPlan, Array<{ clave: ClaveTramo; etiqueta: string; ayuda: string }>> = {
  servicio: [
    { clave: 'picking', etiqueta: 'En picking', ayuda: 'Ya lanzado a picking en el almacén' },
    { clave: 'q1', etiqueta: '1ª quincena', ayuda: 'Asignado en almacén, o en tránsito y disponible antes del fin de servicio − 4 días' },
    { clave: 'q2', etiqueta: '2ª quincena', ayuda: 'En tránsito, disponible hasta 11 días después del fin de servicio' },
    { clave: 'q30', etiqueta: 'Más de 30 días', ayuda: 'En tránsito, disponible más de 11 días después del fin de servicio' },
    { clave: 'retrasado', etiqueta: 'Retrasado', ayuda: 'En tránsito sin fecha de disponibilidad' },
    { clave: 'faltas', etiqueta: 'Faltas', ayuda: 'Pendiente sin stock asignado ni en tránsito' },
  ],
  material: [
    { clave: 'picking', etiqueta: 'En picking', ayuda: 'Ya lanzado a picking en el almacén' },
    { clave: 'asignado', etiqueta: 'Asignado en almacén', ayuda: 'Stock del almacén reservado para el pedido' },
    { clave: 'transito', etiqueta: 'En tránsito', ayuda: 'Asignado a una orden de compra o traslado en camino' },
    { clave: 'faltas', etiqueta: 'Faltas', ayuda: 'Pendiente sin stock asignado ni en tránsito' },
  ],
};

const NIVELES_POR_DEFECTO: Record<VistaPlan, [NivelPlan, NivelPlan]> = {
  servicio: ['cliente', 'pedido'],
  material: ['modeloColor', 'pedido'],
};

const euros = (v: unknown) => formatear(v, 'euros').texto;
const entero = (v: unknown) => formatear(v, 'entero').texto;
const pct = (v: number | null) => formatear(v, 'porcentaje').texto;

function cifra(valor: unknown, medida: MedidaPlan): string {
  return medida === 'importe' ? euros(valor) : `${entero(valor)} uds`;
}

function parte(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === null || a === undefined || !b) return null;
  return a / b;
}

function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

/** dd/mm/aaaa de un «2027-01-30T00:00:00». */
export function fechaPlan(valor: unknown): string {
  if (typeof valor !== 'string' || !valor) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

/** Texto de un valor de nivel (fechas dd/mm/aaaa; vacío, «(En blanco)»). */
export function textoNivel(nivel: NivelPlan, valor: unknown): string {
  if (Array.isArray(valor)) return valor.filter((v) => v !== '' && v !== null).join(' · ') || '(En blanco)';
  if (valor === null || valor === undefined || valor === '') return '(En blanco)';
  if (nivel === 'fechaFin' || nivel === 'fechaEntrega' || nivel === 'disponibilidad') return fechaPlan(valor);
  if (nivel === 'semana') return `Semana ${String(valor)}`;
  return String(valor);
}

/** Valor de cada tramo (nunca negativo: el «retrasado» llega con ruido de coma flotante). */
export function valorTramo(f: CifrasPlan, clave: ClaveTramo): number {
  const v = f[clave];
  return typeof v === 'number' && v > 0.004 ? v : 0;
}

/** Las dos lecturas del plan, en la misma página («Plan de servicio»). */
export const VISTAS_PLAN: Array<{ clave: VistaPlan; etiqueta: string; titulo: string }> = [
  { clave: 'servicio', etiqueta: 'Por quincena', titulo: 'Cuándo se sirve: picking, 1ª y 2ª quincena, más de 30 días y faltas' },
  { clave: 'material', etiqueta: 'Por material', titulo: 'Con qué se cubre: picking, asignado en almacén, en tránsito y faltas' },
];

/** `?vista=material` abre la lectura de material; cualquier otra cosa, la de quincenas. */
export function vistaDeUrl(valor: string | null): VistaPlan {
  return valor === 'material' ? 'material' : 'servicio';
}

export function PlanServicioPage() {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess('planServicio');
  const [parametros, setParametros] = useSearchParams();
  const vista = vistaDeUrl(parametros.get('vista'));
  const api = usePlan();
  const { filtros } = useFiltrosPlan();
  const [metadatos, setMetadatos] = useState<MetadatosPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [medida, setMedida] = useState<MedidaPlan>(vista === 'servicio' ? 'importe' : 'unidades');
  const cambiarVista = (nueva: VistaPlan) => {
    if (nueva === vista) return;
    setParametros(nueva === 'material' ? { vista: 'material' } : {}, { replace: true });
    // Cada lectura tiene su medida natural: importe para el servicio, unidades para el material.
    setMedida(nueva === 'servicio' ? 'importe' : 'unidades');
  };
  const [resumen, setResumen] = useState<CifrasPlan | null | undefined>(undefined);
  const [errorResumen, setErrorResumen] = useState<string | null>(null);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((m) => { if (vivo) setMetadatos(m); }).catch((e: unknown) => {
      if (vivo) setError(mensajeDe(e, 'No se pudo leer el plan de servicio.'));
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  const consulta = useMemo<ConsultaPlan | null>(
    () => (metadatos ? { ...consultaPlan(filtros, metadatos), medida } : null),
    [filtros, metadatos, medida],
  );
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    if (!consulta) return undefined;
    let vivo = true;
    setResumen(undefined);
    setErrorResumen(null);
    void api.resumen(consulta).then((r) => { if (vivo) setResumen(r); }).catch((e: unknown) => {
      if (vivo) { setResumen(null); setErrorResumen(mensajeDe(e, 'No se pudo consultar el plan.')); }
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  if (cargandoPermisos) return <B2BShell><div className={base.estado}><span className={base.spinner} aria-hidden="true" />Comprobando acceso…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={base.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

  const temporada = temporadaPlan(filtros, metadatos);
  return (
    <B2BShell>
      <main className={base.contenido}>
        <CabeceraFija>
          <header className={base.cabecera}>
            <div>
              <span className={base.antetitulo}>B2B · Plan de servicio</span>
              <h1>Plan de servicio</h1>
              <div className={estilos.selectorVista} role="tablist" aria-label="Lectura del plan">
                {VISTAS_PLAN.map((v) => (
                  <button
                    key={v.clave}
                    type="button"
                    role="tab"
                    aria-selected={vista === v.clave}
                    className={vista === v.clave ? estilos.vistaActiva : ''}
                    title={v.titulo}
                    onClick={() => cambiarVista(v.clave)}
                  >
                    {v.etiqueta}
                  </button>
                ))}
              </div>
            </div>
            <div className={base.periodo}>
              <strong>{temporada ? `Temporada ${temporada}` : 'Todas las temporadas'}</strong>
              <span>Cartera pendiente de entregar · {metadatos ? `${entero(metadatos.lineas)} líneas en el plan` : '…'}</span>
            </div>
          </header>

          <BarraPlan metadatos={metadatos} medida={medida} alCambiarMedida={setMedida} />
        </CabeceraFija>

        {error ? <div className={base.error} role="alert"><strong>No se pudo abrir el plan de servicio</strong><p>{error}</p></div> : null}
        {errorResumen ? <div className={base.error} role="alert"><strong>La consulta ha fallado</strong><p>{errorResumen}</p></div> : null}

        {consulta && metadatos ? (
          <>
            <Tarjetas r={resumen} medida={medida} vista={vista} />
            <Reparto r={resumen} medida={medida} vista={vista} />
            <Calendario consulta={consulta} vista={vista} />
            <TablaPlan key={vista} consulta={consulta} resumen={resumen ?? null} vista={vista} metadatos={metadatos} />
            <p className={base.nota}>
              Como el informe «Plan de Servicio B2B»: lo pendiente de entregar se cubre con lo que ya está en picking, lo asignado en almacén y
              lo asignado en tránsito (orden de compra o traslado). La quincena sale de comparar la disponibilidad de lo que está en tránsito
              con el fin de servicio del pedido (entrega + 15 días): hasta 4 días antes, 1ª quincena; hasta 11 días después, 2ª; más tarde,
              más de 30 días. Lo asignado en almacén cuenta en la 1ª quincena. Faltas = pendiente − cubierto. «Sin muestrario» deja fuera
              los almacenes de muestras ({metadatos.almacenesMuestras.join(', ')}).
            </p>
          </>
        ) : null}
      </main>
    </B2BShell>
  );
}

/* --------------------------------------------------------------- barra */

function BarraPlan({ metadatos, medida, alCambiarMedida }: { metadatos: MetadatosPlan | null; medida: MedidaPlan; alCambiarMedida: (m: MedidaPlan) => void }) {
  const { filtros, cambiar, cambiarValores, quitarFiltros } = useFiltrosPlan();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(filtros.buscar);
  useEffect(() => setTexto(filtros.buscar), [filtros.buscar]);
  const temporadas = (metadatos?.opcionesFiltros.temporada ?? []).filter((o) => o.valor !== '');
  const temporada = temporadaPlan(filtros, metadatos);
  const activos = Object.values(filtros.valores).filter((v) => v?.length).length
    + (filtros.entregaDesde || filtros.entregaHasta ? 1 : 0) + (filtros.buscar ? 1 : 0);

  return (
    <section className={estilos.barra} aria-label="Filtros del plan">
      <div className={estilos.barraFila}>
        <label className={estilos.campo}>
          <span>Temporada</span>
          <select value={temporada} onChange={(e) => cambiar({ temporada: e.target.value })}>
            <option value="">Todas</option>
            {temporadas.map((o) => <option key={String(o.valor)} value={String(o.valor)}>{String(o.valor)} · {euros(o.pendiente)}</option>)}
          </select>
        </label>
        <label className={estilos.campo}>
          <span>Muestrario</span>
          <select value={filtros.muestrario} onChange={(e) => cambiar({ muestrario: e.target.value as '' | 'sin' | 'solo' })}>
            <option value="sin">Sin muestrario</option>
            <option value="">Con muestrario</option>
            <option value="solo">Solo muestrario</option>
          </select>
        </label>
        <div className={estilos.campo}>
          <span>Ver en</span>
          <div className={estilos.segmentos} role="radiogroup" aria-label="Medida">
            {(['importe', 'unidades'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={medida === m} className={medida === m ? estilos.segmentoActivo : ''} onClick={() => alCambiarMedida(m)}>
                {m === 'importe' ? 'Importe' : 'Unidades'}
              </button>
            ))}
          </div>
        </div>
        <label className={estilos.campo}>
          <span>Entrega desde</span>
          <input type="date" value={filtros.entregaDesde} min={metadatos?.entregaMinima} max={metadatos?.entregaMaxima} onChange={(e) => cambiar({ entregaDesde: e.target.value })} />
        </label>
        <label className={estilos.campo}>
          <span>hasta</span>
          <input type="date" value={filtros.entregaHasta} min={metadatos?.entregaMinima} max={metadatos?.entregaMaxima} onChange={(e) => cambiar({ entregaHasta: e.target.value })} />
        </label>
        <form className={estilos.buscar} role="search" onSubmit={(e) => { e.preventDefault(); cambiar({ buscar: texto.trim() }); }}>
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={texto}
            placeholder="Cliente, pedido, artículo…"
            aria-label="Buscar cliente, pedido o artículo"
            onChange={(e) => setTexto(e.target.value)}
            onBlur={() => { if (texto.trim() !== filtros.buscar) cambiar({ buscar: texto.trim() }); }}
          />
        </form>
        <button type="button" className={estilos.botonFiltros} aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
          <SlidersHorizontal size={15} aria-hidden="true" /> Más filtros{activos ? ` · ${activos}` : ''}
        </button>
      </div>
      {abierto && metadatos ? (
        <div className={estilos.masFiltros}>
          {FILTROS_LISTA.filter((c) => metadatos.filtros[c]).map((clave) => (
            <FiltroLista key={clave} clave={clave} metadatos={metadatos} valores={filtros.valores[clave] ?? []} alCambiar={(v) => cambiarValores(clave, v)} />
          ))}
        </div>
      ) : null}
      {activos ? (
        <div className={estilos.chips}>
          {Object.entries(filtros.valores).map(([clave, valores]) => (valores?.length ? (
            <button key={clave} type="button" className={estilos.chip} onClick={() => cambiarValores(clave as ClaveFiltroPlan, [])}>
              {metadatos?.filtros[clave as ClaveFiltroPlan]?.etiqueta ?? clave}: {valores.join(', ')} <X size={12} aria-hidden="true" />
            </button>
          ) : null))}
          {filtros.entregaDesde || filtros.entregaHasta ? (
            <button type="button" className={estilos.chip} onClick={() => cambiar({ entregaDesde: '', entregaHasta: '' })}>
              Entrega {filtros.entregaDesde ? `desde ${fechaPlan(filtros.entregaDesde)} ` : ''}{filtros.entregaHasta ? `hasta ${fechaPlan(filtros.entregaHasta)}` : ''} <X size={12} aria-hidden="true" />
            </button>
          ) : null}
          {filtros.buscar ? (
            <button type="button" className={estilos.chip} onClick={() => cambiar({ buscar: '' })}>«{filtros.buscar}» <X size={12} aria-hidden="true" /></button>
          ) : null}
          <button type="button" className={estilos.quitar} onClick={quitarFiltros}>Quitar todos</button>
        </div>
      ) : null}
    </section>
  );
}

function FiltroLista({ clave, metadatos, valores, alCambiar }: { clave: ClaveFiltroPlan; metadatos: MetadatosPlan; valores: ValorPlan[]; alCambiar: (v: ValorPlan[]) => void }) {
  const opciones = metadatos.opcionesFiltros[clave] ?? [];
  const elegido = valores.length === 1 ? String(valores[0]) : '';
  return (
    <label className={estilos.campo}>
      <span>{metadatos.filtros[clave]?.etiqueta ?? clave}</span>
      <select
        value={elegido}
        onChange={(e) => {
          const opcion = opciones.find((o) => String(o.valor) === e.target.value);
          alCambiar(opcion ? [opcion.valor] : []);
        }}
      >
        <option value="">Todos</option>
        {opciones.filter((o) => o.valor !== '').map((o) => (
          <option key={String(o.valor)} value={String(o.valor)}>{clave === 'semana' ? `Semana ${String(o.valor)}` : String(o.valor)}</option>
        ))}
      </select>
    </label>
  );
}

/* ------------------------------------------------------------ tarjetas */

function Tarjetas({ r, medida, vista }: { r: CifrasPlan | null | undefined; medida: MedidaPlan; vista: VistaPlan }) {
  const cargando = r === undefined;
  const p = r?.pendiente ?? null;
  const tarjetas = vista === 'servicio'
    ? [
      { etiqueta: 'Pendiente de entregar', valor: cifra(p, medida), detalle: `${entero(r?.pedidos)} pedidos · ${entero(r?.clientes)} clientes · ${entero(r?.lineas)} líneas` },
      { etiqueta: '1ª quincena', valor: pct(parte(r?.q1, p)), detalle: cifra(r?.q1, medida), clase: estilos.tq1 },
      { etiqueta: '2ª quincena', valor: pct(parte(r?.q2, p)), detalle: cifra(r?.q2, medida), clase: estilos.tq2 },
      { etiqueta: 'Más de 30 días', valor: pct(parte(r?.q30, p)), detalle: cifra(r?.q30, medida), clase: estilos.tq30 },
      { etiqueta: 'En picking', valor: pct(parte(r?.picking, p)), detalle: cifra(r?.picking, medida), clase: estilos.tpicking },
      { etiqueta: 'Faltas', valor: pct(parte(r?.faltas, p)), detalle: cifra(r?.faltas, medida), clase: estilos.tfaltas },
    ]
    : [
      { etiqueta: 'Pendiente de entregar', valor: cifra(p, medida), detalle: `${entero(r?.referencias)} referencias · ${entero(r?.pedidos)} pedidos` },
      { etiqueta: 'Cubierto', valor: pct(parte(r?.cubierto, p)), detalle: cifra(r?.cubierto, medida) },
      { etiqueta: 'Asignado en almacén', valor: pct(parte(r?.asignado, p)), detalle: cifra(r?.asignado, medida), clase: estilos.tasignado },
      { etiqueta: 'En tránsito', valor: pct(parte(r?.transito, p)), detalle: cifra(r?.transito, medida), clase: estilos.ttransito },
      { etiqueta: 'En picking', valor: pct(parte(r?.picking, p)), detalle: cifra(r?.picking, medida), clase: estilos.tpicking },
      { etiqueta: 'Faltas', valor: pct(parte(r?.faltas, p)), detalle: cifra(r?.faltas, medida), clase: estilos.tfaltas },
    ];
  return (
    <section className={estilos.tarjetas} aria-label="Resumen">
      {tarjetas.map((t) => (
        <article key={t.etiqueta} className={`${base.tarjeta} ${estilos.tarjeta} ${'clase' in t ? t.clase : ''}`}>
          <span className={base.tarjetaEtiqueta}>{t.etiqueta}</span>
          <strong>{cargando ? '…' : t.valor}</strong>
          <span className={base.tarjetaDetalle}>{cargando ? '' : t.detalle}</span>
        </article>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------- reparto */

function Reparto({ r, medida, vista }: { r: CifrasPlan | null | undefined; medida: MedidaPlan; vista: VistaPlan }) {
  const tramos = TRAMOS[vista].filter((t) => t.clave !== 'retrasado' || (r && valorTramo(r, 'retrasado') > 0));
  const total = r ? tramos.reduce((s, t) => s + valorTramo(r, t.clave), 0) : 0;
  return (
    <section className={`${base.panel} ${estilos.reparto}`} aria-label="Reparto de lo pendiente">
      <div className={estilos.repartoCabecera}>
        <h2 className={estilos.titulo}>{vista === 'servicio' ? 'Cuándo se sirve lo pendiente' : 'Con qué se cubre lo pendiente'}</h2>
        <span className={estilos.subtitulo}>{r ? cifra(r.pendiente, medida) : '…'} pendientes de entregar</span>
      </div>
      <div className={estilos.barraGrande} role="img" aria-label={tramos.map((t) => `${t.etiqueta} ${r ? pct(parte(valorTramo(r, t.clave), total)) : ''}`).join(', ')}>
        {r && total > 0 ? tramos.map((t) => {
          const v = valorTramo(r, t.clave);
          return v > 0 ? (
            <span key={t.clave} className={`${estilos.tramo} ${estilos[`c_${t.clave}`]}`} style={{ flexGrow: v }} title={`${t.etiqueta}: ${cifra(v, medida)} (${pct(v / total)})`}>
              {v / total > 0.07 ? <span className={estilos.tramoTexto}>{pct(v / total)}</span> : null}
            </span>
          ) : null;
        }) : <span className={estilos.vacio}>{r === undefined ? 'Consultando…' : 'Sin cartera pendiente'}</span>}
      </div>
      <ul className={estilos.leyenda}>
        {tramos.map((t) => (
          <li key={t.clave} title={t.ayuda}>
            <span className={`${estilos.muestra} ${estilos[`c_${t.clave}`]}`} aria-hidden="true" />
            <span>{t.etiqueta}</span>
            <strong>{r ? cifra(valorTramo(r, t.clave), medida) : '…'}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ----------------------------------------------------------- calendario */

function Calendario({ consulta, vista }: { consulta: ConsultaPlan; vista: VistaPlan }) {
  const api = usePlan();
  const [eje, setEje] = useState<'fechaFin' | 'semana'>('fechaFin');
  const [filas, setFilas] = useState<FilaPlan[] | null>(null);
  const [activo, setActivo] = useState<string | null>(null);
  const firma = JSON.stringify([consulta, eje]);
  useEffect(() => {
    let vivo = true;
    setFilas(null);
    void api.agrupado(consulta, eje, 200).then((r) => { if (vivo) setFilas(r); }).catch(() => { if (vivo) setFilas([]); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);
  const tramos = TRAMOS[vista].filter((t) => t.clave !== 'retrasado');
  const columna = COLUMNA_NIVEL[eje];
  const ordenadas = useMemo(() => [...(filas ?? [])].sort((a, b) => String(a[columna] ?? '').localeCompare(String(b[columna] ?? ''), 'es', { numeric: true })), [filas, columna]);
  const maximo = Math.max(1, ...ordenadas.map((f) => tramos.reduce((s, t) => s + valorTramo(f, t.clave), 0)));
  const elegida = ordenadas.find((f) => String(f[columna]) === activo) ?? null;
  const hoy = new Date().toISOString().slice(0, 10);
  const vencida = (f: FilaPlan) => eje === 'fechaFin' && typeof f[columna] === 'string' && String(f[columna]).slice(0, 10) < hoy;
  return (
    <section className={base.panel} aria-label="Calendario de servicio">
      <div className={estilos.repartoCabecera}>
        <div>
          <h2 className={estilos.titulo}>Por {eje === 'fechaFin' ? 'fin de servicio' : 'semana de entrega'}</h2>
          <span className={estilos.subtitulo}>Cada columna, lo pendiente de los pedidos que vencen ese día, por tramo; en rojo, los que ya han vencido</span>
        </div>
        <div className={estilos.segmentos} role="radiogroup" aria-label="Eje">
          <button type="button" role="radio" aria-checked={eje === 'fechaFin'} className={eje === 'fechaFin' ? estilos.segmentoActivo : ''} onClick={() => setEje('fechaFin')}>Fin de servicio</button>
          <button type="button" role="radio" aria-checked={eje === 'semana'} className={eje === 'semana' ? estilos.segmentoActivo : ''} onClick={() => setEje('semana')}>Semana de entrega</button>
        </div>
      </div>
      <div className={estilos.detalleColumna} aria-live="polite">
        {elegida ? (
          <>
            <strong>{textoNivel(eje, elegida[columna])}{vencida(elegida) ? ' · fin de servicio ya pasado' : ''}</strong>
            <span>{cifra(elegida.pendiente, consulta.medida)} · {entero(elegida.pedidos)} pedidos</span>
            {tramos.map((t) => <span key={t.clave}><i className={`${estilos.muestra} ${estilos[`c_${t.clave}`]}`} aria-hidden="true" /> {t.etiqueta} {cifra(valorTramo(elegida, t.clave), consulta.medida)}</span>)}
          </>
        ) : <span>Pasa por una columna para ver el detalle</span>}
      </div>
      {filas === null ? <div className={estilos.vacio}>Consultando…</div> : !ordenadas.length ? <div className={estilos.vacio}>Sin cartera pendiente</div> : (
        <div className={estilos.calendario} role="list">
          {ordenadas.map((f) => {
            const clave = String(f[columna]);
            const suma = tramos.reduce((s, t) => s + valorTramo(f, t.clave), 0);
            return (
              <div
                key={clave}
                role="listitem"
                tabIndex={0}
                className={`${estilos.dia} ${activo === clave ? estilos.diaActivo : ''}`}
                onMouseEnter={() => setActivo(clave)}
                onFocus={() => setActivo(clave)}
                onMouseLeave={() => setActivo(null)}
                aria-label={`${textoNivel(eje, f[columna])}: ${cifra(f.pendiente, consulta.medida)}`}
              >
                <div className={estilos.pila}>
                  <div className={estilos.pilaInterior} style={{ height: `${(suma / maximo) * 100}%` }}>
                    {tramos.map((t) => {
                      const v = valorTramo(f, t.clave);
                      return v > 0 ? <span key={t.clave} className={estilos[`c_${t.clave}`]} style={{ flexGrow: v }} /> : null;
                    })}
                  </div>
                </div>
                <span className={`${estilos.diaEtiqueta} ${vencida(f) ? estilos.diaVencido : ''}`}>{eje === 'semana' ? `S${String(f[columna] ?? '?')}` : fechaPlan(f[columna]).slice(0, 5)}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* --------------------------------------------------------------- tabla */

type Rama = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'ok'; filas: FilaPlan[] };

function columnasTabla(vista: VistaPlan): Array<{ clave: string; etiqueta: string; pct?: boolean }> {
  return vista === 'servicio'
    ? [
      { clave: 'pendiente', etiqueta: 'Pendiente' },
      { clave: 'picking', etiqueta: 'En picking' },
      { clave: 'q1', etiqueta: '1ª quincena' },
      { clave: 'q2', etiqueta: '2ª quincena' },
      { clave: 'q30', etiqueta: '+30 días' },
      { clave: 'faltas', etiqueta: 'Faltas' },
      { clave: 'q1Pct', etiqueta: '% 1ª q.', pct: true },
    ]
    : [
      { clave: 'pendiente', etiqueta: 'Pendiente' },
      { clave: 'picking', etiqueta: 'En picking' },
      { clave: 'asignado', etiqueta: 'Asignado' },
      { clave: 'transito', etiqueta: 'En tránsito' },
      { clave: 'faltas', etiqueta: 'Faltas' },
      { clave: 'cubiertoPct', etiqueta: '% cubierto', pct: true },
    ];
}

function valorCelda(f: CifrasPlan, clave: string): number | null {
  if (clave === 'q1Pct') return parte(f.q1, f.pendiente);
  if (clave === 'cubiertoPct') return parte(f.cubierto, f.pendiente);
  if (clave === 'faltas' || clave === 'retrasado') return valorTramo(f, clave);
  const v = (f as unknown as Record<string, unknown>)[clave];
  return typeof v === 'number' ? v : null;
}

function TablaPlan({ consulta, resumen, vista, metadatos }: { consulta: ConsultaPlan; resumen: CifrasPlan | null; vista: VistaPlan; metadatos: MetadatosPlan }) {
  const api = usePlan();
  const [n1, setN1] = useState<NivelPlan>(NIVELES_POR_DEFECTO[vista][0]);
  const [n2, setN2] = useState<NivelPlan>(NIVELES_POR_DEFECTO[vista][1]);
  const [filas, setFilas] = useState<FilaPlan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ramas, setRamas] = useState<Map<string, Rama>>(new Map());
  const [ficha, setFicha] = useState<{ pedido: ValorPlan; fila: FilaPlan } | null>(null);
  const firma = JSON.stringify([consulta, n1]);
  const columnas = columnasTabla(vista);
  const niveles = Object.entries(metadatos.dimensiones) as Array<[NivelPlan, string]>;

  useEffect(() => {
    let vivo = true;
    setFilas(null);
    setError(null);
    setRamas(new Map());
    void api.agrupado(consulta, n1).then((r) => { if (vivo) setFilas(r); }).catch((e: unknown) => {
      if (vivo) { setFilas([]); setError(mensajeDe(e, 'No se pudo consultar el plan.')); }
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);
  useEffect(() => setRamas(new Map()), [n2]);

  const abrir = (clave: string, valor: ValorPlan | null | ValorPlan[]) => {
    if (ramas.has(clave)) {
      setRamas((m) => { const n = new Map(m); n.delete(clave); return n; });
      return;
    }
    setRamas((m) => new Map(m).set(clave, { estado: 'cargando' }));
    void api.agrupado({ ...consulta, padres: [{ nivel: n1, valor }] }, n2).then((r) => {
      setRamas((m) => (m.has(clave) ? new Map(m).set(clave, { estado: 'ok', filas: r }) : m));
    }).catch((e: unknown) => {
      setRamas((m) => (m.has(clave) ? new Map(m).set(clave, { estado: 'error', mensaje: mensajeDe(e, 'No se pudo consultar.') }) : m));
    });
  };

  const fila = (f: FilaPlan, nivel: NivelPlan, profundidad: 0 | 1, clavePadre: string) => {
    const valor = valorDeFila(nivel, f);
    const nombre = textoNivel(nivel, valor);
    const clave = `${clavePadre}/${nombre}`;
    const detalle = (DETALLE_NIVEL[nivel] ?? []).map((c) => (/Fecha/.test(c) ? fechaPlan(f[c]) : f[c])).filter((x) => x !== null && x !== undefined && x !== '' && x !== '—');
    const esPedido = nivel === 'pedido';
    const desplegable = profundidad === 0 && !esPedido;
    const abierta = ramas.get(clave);
    return (
      <Fragment key={clave}>
        <tr className={profundidad ? base.nivel1 : base.nivel0}>
          <th scope="row">
            {desplegable ? (
              <button type="button" onClick={() => abrir(clave, valor)} aria-expanded={!!abierta} title={nombre}>
                {abierta ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                <span className={estilos.nombreNivel}>{nombre}{detalle.length ? <small>{detalle.join(' · ')}</small> : null}</span>
              </button>
            ) : esPedido && valor !== null && !Array.isArray(valor) ? (
              <button type="button" className={estilos.enlacePedido} onClick={() => setFicha({ pedido: valor, fila: f })} title="Abrir la ficha del pedido">
                <span className={estilos.nombreNivel}>Pedido {nombre}{detalle.length ? <small>{detalle.join(' · ')}</small> : null}</span>
              </button>
            ) : (
              <span className={estilos.nombreNivel}>{nombre}{detalle.length ? <small>{detalle.join(' · ')}</small> : null}</span>
            )}
          </th>
          <td className={estilos.celdaBarra}><MiniBarra f={f} vista={vista} /></td>
          {columnas.map((c) => {
            const v = valorCelda(f, c.clave);
            return <td key={c.clave} className={c.clave === 'faltas' && (v ?? 0) > 0 ? estilos.celdaFaltas : ''}>{c.pct ? pct(v) : cifra(v, consulta.medida)}</td>;
          })}
        </tr>
        {abierta ? (
          abierta.estado === 'cargando' ? <tr className={base.nivel1}><th scope="row" colSpan={columnas.length + 2}><span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Cargando…</span></th></tr>
            : abierta.estado === 'error' ? <tr><td colSpan={columnas.length + 2} className={base.errorFila}>{abierta.mensaje}</td></tr>
            : abierta.filas.map((h) => fila(h, n2, 1, clave))
        ) : null}
      </Fragment>
    );
  };

  return (
    <section className={base.panel}>
      <header className={base.panelCabecera}>
        <div>
          <h2>Por {metadatos.dimensiones[n1]?.toLowerCase() ?? n1}</h2>
          <span>Despliega una fila para ver {metadatos.dimensiones[n2]?.toLowerCase() ?? n2}; un pedido abre su ficha con las líneas</span>
        </div>
        <div className={estilos.selectores}>
          <span className={base.selector}>
            <select value={n1} onChange={(e) => setN1(e.target.value as NivelPlan)} aria-label="Ver por">
              {niveles.map(([k, e]) => <option key={k} value={k}>{e}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </span>
          <span aria-hidden="true">›</span>
          <span className={base.selector}>
            <select value={n2} onChange={(e) => setN2(e.target.value as NivelPlan)} aria-label="Y después por">
              {niveles.filter(([k]) => k !== n1).map(([k, e]) => <option key={k} value={k}>{e}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </span>
        </div>
      </header>
      {error ? <div className={base.error} role="alert"><strong>La consulta ha fallado</strong><p>{error}</p></div> : null}
      <div className={`${base.tablaDesplazable} ${estilos.tablaAlta}`}>
        <table className={`${base.tabla} ${estilos.tabla}`}>
          <thead>
            <tr className={base.grupos}>
              <th scope="col" />
              <th scope="col">Reparto</th>
              <th scope="colgroup" colSpan={columnas.length}>{consulta.medida === 'importe' ? 'Importe pendiente' : 'Unidades pendientes'}</th>
            </tr>
            <tr>
              <th scope="col">{metadatos.dimensiones[n1]} › {metadatos.dimensiones[n2]}</th>
              <th scope="col" />
              {columnas.map((c) => <th key={c.clave} scope="col">{c.etiqueta}</th>)}
            </tr>
            <tr className={base.total}>
              <th scope="row">Total{filas ? <span className={estilos.cuenta}> · {entero(filas.length)}{filas.length >= 500 ? '+' : ''}</span> : null}</th>
              <td className={estilos.celdaBarra}>{resumen ? <MiniBarra f={resumen} vista={vista} /> : null}</td>
              {columnas.map((c) => {
                const v = resumen ? valorCelda(resumen, c.clave) : null;
                return <td key={c.clave}>{c.pct ? pct(v) : cifra(v, consulta.medida)}</td>;
              })}
            </tr>
          </thead>
          <tbody>
            {filas === null ? (
              <tr><td colSpan={columnas.length + 2} className={base.suave}><span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Consultando…</span></td></tr>
            ) : !filas.length ? (
              <tr><td colSpan={columnas.length + 2} className={base.suave}>Sin cartera pendiente con estos filtros.</td></tr>
            ) : filas.map((f) => fila(f, n1, 0, ''))}
          </tbody>
        </table>
      </div>
      {ficha ? <FichaPedido pedido={ficha.pedido} fila={ficha.fila} consulta={consulta} alCerrar={() => setFicha(null)} /> : null}
    </section>
  );
}

function MiniBarra({ f, vista }: { f: CifrasPlan; vista: VistaPlan }) {
  const tramos = TRAMOS[vista];
  const total = tramos.reduce((s, t) => s + valorTramo(f, t.clave), 0);
  if (!total) return null;
  return (
    <span className={estilos.miniBarra} aria-hidden="true">
      {tramos.map((t) => {
        const v = valorTramo(f, t.clave);
        return v > 0 ? <span key={t.clave} className={estilos[`c_${t.clave}`]} style={{ flexGrow: v }} /> : null;
      })}
    </span>
  );
}

/* --------------------------------------------------------- ficha pedido */

function FichaPedido({ pedido, fila, consulta, alCerrar }: { pedido: ValorPlan; fila: FilaPlan; consulta: ConsultaPlan; alCerrar: () => void }) {
  const api = usePlan();
  const [lineas, setLineas] = useState<LineaPlan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    // La ficha es el pedido entero: sólo lo acotan la búsqueda de muestrario y los filtros de la barra.
    void api.lineas({ ...consulta, buscar: '', padres: [{ nivel: 'pedido', valor: pedido }] }).then((r) => { if (vivo) setLineas(r); }).catch((e: unknown) => {
      if (vivo) setError(mensajeDe(e, 'No se pudo leer el pedido.'));
    });
    return () => { vivo = false; };
  }, [api, consulta, pedido]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);

  const suma = (c: keyof LineaPlan) => (lineas ?? []).reduce((s, l) => s + (typeof l[c] === 'number' ? (l[c] as number) : 0), 0);
  const primera = lineas?.[0];
  return (
    <>
      <button type="button" className={estilos.fondo} aria-label="Cerrar la ficha" onClick={alCerrar} />
      <aside className={estilos.ficha} role="dialog" aria-modal="true" aria-label={`Pedido ${String(pedido)}`}>
        <header className={estilos.fichaCabecera}>
          <div>
            <span className={base.antetitulo}>Pedido de venta</span>
            <h2>{String(pedido)}</h2>
            <span className={estilos.subtitulo}>{primera?.cliente ?? (fila.CardName as string | null) ?? ''}</span>
          </div>
          <button type="button" className={estilos.cerrar} onClick={alCerrar} aria-label="Cerrar"><X size={18} aria-hidden="true" /></button>
        </header>
        <dl className={estilos.fichaDatos}>
          <div><dt>Entrega</dt><dd>{fechaPlan(primera?.fechaEntrega ?? fila['Fecha Entrega pedido venta'])}</dd></div>
          <div><dt>Fin de servicio</dt><dd>{fechaPlan(primera?.fechaFin ?? fila['Fecha Fin pedido venta'])}</dd></div>
          <div><dt>Pendiente</dt><dd>{euros(suma('importePendiente'))}</dd></div>
          <div><dt>Unidades</dt><dd>{entero(suma('pendiente'))} de {entero(suma('original'))}</dd></div>
          <div><dt>1ª quincena</dt><dd>{pct(parte(fila.q1, fila.pendiente))}</dd></div>
          <div><dt>Faltas</dt><dd>{entero(suma('faltas'))} uds</dd></div>
        </dl>
        <div className={estilos.fichaBarra}><MiniBarra f={fila} vista="servicio" /></div>
        {error ? <div className={base.error} role="alert"><p>{error}</p></div> : null}
        {lineas === null && !error ? <span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Cargando líneas…</span> : null}
        {lineas ? (
          <div className={estilos.fichaTabla}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Artículo</th>
                  <th scope="col">Talla</th>
                  <th scope="col">Pend.</th>
                  <th scope="col">Picking</th>
                  <th scope="col">Asign.</th>
                  <th scope="col">Tránsito</th>
                  <th scope="col">Faltas</th>
                  <th scope="col">Disponible</th>
                  <th scope="col">Servicio</th>
                  <th scope="col">Orden de compra</th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((l) => (
                  <tr key={`${l.itemCode}-${l.almacen ?? ''}`}>
                    <th scope="row" title={l.articulo ?? ''}>
                      <span className={estilos.nombreNivel}>{l.modelo} · {l.color}<small>{l.articulo}</small></span>
                    </th>
                    <td>{l.talla}</td>
                    <td>{entero(l.pendiente)}</td>
                    <td>{l.picking ? entero(l.picking) : ''}</td>
                    <td>{l.asignadas ? entero(l.asignadas) : ''}</td>
                    <td>{l.transito ? entero(l.transito) : ''}</td>
                    <td className={(l.faltas ?? 0) > 0 ? estilos.celdaFaltas : ''}>{l.faltas ? entero(l.faltas) : ''}</td>
                    <td>{fechaPlan(l.disponibilidad)}</td>
                    <td><EtiquetaServicio texto={l.clasificacion} faltas={(l.faltas ?? 0) > 0} /></td>
                    <td className={estilos.oc} title={l.proveedor ?? ''}>{l.ordenCompra ? <>{l.ordenCompra}<small>{l.proveedor}{l.llegadaOC ? ` · llega ${fechaPlan(l.llegadaOC)}` : ''}</small></> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </aside>
    </>
  );
}

function EtiquetaServicio({ texto, faltas }: { texto: string | null; faltas: boolean }) {
  if (!texto) return faltas ? <span className={`${estilos.etiqueta} ${estilos.e_faltas}`}>Falta</span> : <span className={base.suave}>—</span>;
  const clase = /1º/.test(texto) ? estilos.e_q1 : /2º/.test(texto) ? estilos.e_q2 : estilos.e_q30;
  const corto = /1º/.test(texto) ? '1ª quincena' : /2º/.test(texto) ? '2ª quincena' : '+30 días';
  return <span className={`${estilos.etiqueta} ${clase}`}>{corto}</span>;
}
