/*
 * Compras · Pedidos a proveedor: cuánto se ha pedido, cuándo tiene que llegar
 * (previsión por semana o mes), qué va con retraso y cómo cumple cada proveedor.
 */
import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ComprasShell, useComprasPageAccess } from './ComprasShell';
import {
  BarraCompras,
  FichaPedidoCompra,
  TablaCompras,
  dias,
  entero,
  euros,
  fecha,
  fechaCorta,
  mensajeDe,
  parte,
  pct,
  type ColumnaTabla,
} from './ComprasComun';
import { useCompras, type FilaPlazos, type MetadatosCompras, type NivelPlazos, type PuntoCalendario, type ResumenCompras } from './clienteCompras';
import { consultaCompras, useFiltrosCompras } from './filtrosCompras';
import estilos from './Compras.module.css';
import { CabeceraFija } from '../../ui/CabeceraFija';

const RUTA = '/compras/pedidos';

export const COLUMNAS_PEDIDOS: ColumnaTabla[] = [
  { clave: 'pedidos', etiqueta: 'Pedidos', valor: (f) => entero(f.pedidos) },
  { clave: 'unidades', etiqueta: 'Unidades', valor: (f) => entero(f.unidades), separa: true },
  { clave: 'importe', etiqueta: 'Importe', valor: (f) => euros(f.importe) },
  { clave: 'pendiente', etiqueta: 'Pendiente', valor: (f) => entero(f.pendiente), separa: true },
  {
    clave: 'atrasado',
    etiqueta: 'Atrasado',
    titulo: 'Pendiente con la llegada prevista ya pasada',
    valor: (f) => (f.atrasado ? <span className={estilos.malo}>{entero(f.atrasado)}</span> : ''),
  },
  { clave: 'recibidas', etiqueta: 'Con entrada', valor: (f) => entero(f.recibidas), separa: true },
  { clave: 'pctRecibido', etiqueta: '% entrada', valor: (f) => <BarraPct valor={parte(f.recibidas, f.unidades)} /> },
  { clave: 'almacen', etiqueta: 'En almacén', valor: (f) => entero(f.almacen) },
  { clave: 'prevista', etiqueta: 'Llegada prevista', separa: true, valor: (f) => rango(f.previstaDesde, f.previstaHasta) },
];

function rango(desde: string | null, hasta: string | null): string {
  if (!desde) return '—';
  const a = fecha(desde);
  const b = fecha(hasta);
  return a === b || !hasta ? a : `${a} – ${b}`;
}

export function BarraPct({ valor }: { valor: number | null }) {
  const v = valor === null ? 0 : Math.max(0, Math.min(1, valor));
  return (
    <span className={estilos.barraPct}>
      <span className={estilos.barraPctPista}><span style={{ width: `${v * 100}%` }} /></span>
      {pct(valor)}
    </span>
  );
}

function Tarjeta({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle?: string; tono?: 'malo' | 'bueno' }) {
  return (
    <div className={estilos.tarjeta}>
      <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
      <strong className={tono ? estilos[tono] : undefined}>{valor}</strong>
      {detalle ? <span className={estilos.tarjetaDetalle}>{detalle}</span> : null}
    </div>
  );
}

export function PedidosCompraPage() {
  const acceso = useComprasPageAccess(RUTA);
  return (
    <ComprasShell>
      {acceso.cargando ? <p className={estilos.cargando}>Comprobando acceso…</p> : null}
      {!acceso.cargando && !acceso.permitido ? <div className={estilos.error}>No tienes acceso a este panel.</div> : null}
      {!acceso.cargando && acceso.permitido ? <Contenido /> : null}
    </ComprasShell>
  );
}

function Contenido() {
  const api = useCompras();
  const { filtros } = useFiltrosCompras();
  const [md, setMd] = useState<MetadatosCompras | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resumen, setResumen] = useState<ResumenCompras | null>(null);
  const [plazoTotal, setPlazoTotal] = useState<FilaPlazos | null>(null);
  const [ficha, setFicha] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void api.metadatos().then((m) => { if (vivo) setMd(m); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo leer el modelo de compras.')); });
    return () => { vivo = false; };
  }, [api]);

  const consulta = useMemo(() => consultaCompras(filtros, md), [filtros, md]);
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    if (!md) return undefined;
    let vivo = true;
    setResumen(null);
    setPlazoTotal(null);
    void api.resumen(consulta).then((r) => { if (vivo) setResumen(r); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar.')); });
    void api.plazos(consulta, '').then((r) => { if (vivo) setPlazoTotal(r[0] ?? null); }).catch(() => undefined);
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, md, firma]);

  const r = resumen;
  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Compras · pedidos a proveedor</span>
            <h1>¿Qué hemos pedido y cuándo llega?</h1>
          </div>
          <p className={estilos.periodo}>
            {consulta.filtros.temporada?.length ? <strong>Temporada {consulta.filtros.temporada.join(', ')}</strong> : <strong>Todas las temporadas</strong>}
            <span>Modelo {md?.modelo ?? 'PurchaseOrders'}</span>
          </p>
        </header>
        <BarraCompras metadatos={md} />
      </CabeceraFija>
      {error ? <div className={estilos.error} role="alert">{error}</div> : null}

      <section className={estilos.tarjetas} aria-label="Resumen de pedidos">
        <Tarjeta etiqueta="Pedidos" valor={entero(r?.pedidos)} detalle={r ? `${entero(r.pedidosAbiertos)} con algo pendiente` : '…'} />
        <Tarjeta etiqueta="Proveedores · referencias" valor={r ? `${entero(r.proveedores)} · ${entero(r.referencias)}` : '…'} />
        <Tarjeta etiqueta="Unidades pedidas" valor={entero(r?.unidades)} detalle={r ? `${entero(r.lineas)} líneas` : undefined} />
        <Tarjeta etiqueta="Importe" valor={euros(r?.importe)} />
        <Tarjeta etiqueta="Pendiente de recibir" valor={entero(r?.pendiente)} detalle={r ? `${pct(parte(r.pendiente, r.unidades))} de lo pedido` : undefined} />
        <Tarjeta etiqueta="Atrasado" tono="malo" valor={entero(r?.atrasado)} detalle={r ? `${entero(r.lineasAtrasadas)} líneas con la llegada ya pasada` : undefined} />
        <Tarjeta etiqueta="Llegadas a tiempo" tono="bueno" valor={pct(parte(plazoTotal?.udsATiempo, plazoTotal?.udsConAlmacen))} detalle={plazoTotal ? `de ${entero(plazoTotal.udsConAlmacen)} uds ya en almacén` : undefined} />
        <Tarjeta etiqueta="Llegada prevista" valor={r ? rango(r.previstaDesde, r.previstaHasta) : '…'} />
      </section>

      {md ? <Prevision consulta={consulta} firma={firma} /> : null}
      {md ? <Plazos consulta={consulta} firma={firma} total={plazoTotal} /> : null}
      {md ? (
        <TablaCompras
          consulta={consulta}
          metadatos={md}
          total={resumen}
          columnas={COLUMNAS_PEDIDOS}
          niveles={['proveedor', 'pedido']}
          titulo="Pedidos"
          subtitulo="Despliega para bajar al siguiente nivel; la ficha enseña el recorrido del pedido"
          alAbrirPedido={setFicha}
        />
      ) : null}
      {ficha ? <FichaPedidoCompra kPedido={ficha} alCerrar={() => setFicha(null)} /> : null}
    </div>
  );
}

// --------------------------------------------------------------- previsión

type Tramo = { clave: 'almacen' | 'camino' | 'pendiente' | 'atrasado'; etiqueta: string; clase: string };
const TRAMOS: Tramo[] = [
  { clave: 'almacen', etiqueta: 'En el almacén', clase: estilos.sAlmacen ?? '' },
  { clave: 'camino', etiqueta: 'Con entrada, en camino', clase: estilos.sCamino ?? '' },
  { clave: 'pendiente', etiqueta: 'Pendiente (a tiempo)', clase: estilos.sPendiente ?? '' },
  { clave: 'atrasado', etiqueta: 'Pendiente atrasado', clase: estilos.sAtrasado ?? '' },
];

/** Reparte las unidades de un periodo: almacén, en camino, pendiente a tiempo y atrasado. */
export function tramosPeriodo(p: PuntoCalendario): Record<Tramo['clave'], number> {
  const almacen = Math.max(0, p.almacen ?? 0);
  const camino = Math.max(0, (p.recibidas ?? 0) - almacen);
  const atrasado = Math.max(0, p.atrasado ?? 0);
  const pendiente = Math.max(0, (p.pendiente ?? 0) - atrasado);
  return { almacen, camino, pendiente, atrasado };
}

function Prevision({ consulta, firma }: { consulta: Parameters<ReturnType<typeof useCompras>['calendario']>[0]; firma: string }) {
  const api = useCompras();
  const [eje, setEje] = useState<'semana' | 'mes'>('semana');
  const [puntos, setPuntos] = useState<PuntoCalendario[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activo, setActivo] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    setPuntos(null);
    setError(null);
    void api.calendario(consulta, eje).then((p) => { if (vivo) setPuntos(p.filter((x) => x.clave !== null)); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar.')); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma, eje]);

  const filas = useMemo(() => (puntos ?? []).map((p) => ({ p, t: tramosPeriodo(p) })), [puntos]);
  const maximo = Math.max(1, ...filas.map(({ t }) => t.almacen + t.camino + t.pendiente + t.atrasado));
  const hoy = new Date().toISOString().slice(0, 10);
  const detalle = activo !== null ? filas[activo] : null;
  const totales = filas.reduce((a, { t }) => ({ almacen: a.almacen + t.almacen, camino: a.camino + t.camino, pendiente: a.pendiente + t.pendiente, atrasado: a.atrasado + t.atrasado }), { almacen: 0, camino: 0, pendiente: 0, atrasado: 0 });

  return (
    <section className={estilos.panel}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>Previsión de llegadas</h2>
          <span>Unidades por {eje} de llegada prevista al almacén (fecha de recepción de la línea)</span>
        </div>
        <div className={estilos.segmentos} role="tablist" aria-label="Agrupar por">
          {(['semana', 'mes'] as const).map((e) => (
            <button key={e} type="button" role="tab" aria-selected={eje === e} className={eje === e ? estilos.segmentoActivo : ''} onClick={() => setEje(e)}>Por {e}</button>
          ))}
        </div>
      </header>
      <ul className={estilos.leyenda}>
        {TRAMOS.map((t) => (
          <li key={t.clave}><span className={`${estilos.muestra} ${t.clase}`} aria-hidden="true" />{t.etiqueta} <strong>{entero(totales[t.clave])}</strong></li>
        ))}
      </ul>
      {error ? <div className={estilos.error}>{error}</div> : null}
      {!puntos && !error ? <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</p> : null}
      {puntos && !puntos.length ? <p className={estilos.vacio}>Sin llegadas previstas para estos filtros.</p> : null}
      {puntos && puntos.length ? (
        <>
          <div className={estilos.columnas} onMouseLeave={() => setActivo(null)} role="list" aria-label="Unidades por periodo">
            {filas.map(({ p, t }, i) => {
              const pasado = Boolean(p.inicio && p.inicio.slice(0, 10) < hoy);
              const etiqueta = eje === 'semana' ? fechaCorta(p.inicio) : String(p.clave).replace(/^(\d{4})(\d{2})$/u, '$2/$1');
              return (
                <button
                  key={p.clave}
                  type="button"
                  role="listitem"
                  className={`${estilos.columna} ${activo === i ? estilos.columnaActiva : ''} ${pasado ? estilos.columnaPasada : ''}`}
                  onMouseEnter={() => setActivo(i)}
                  onFocus={() => setActivo(i)}
                  aria-label={`${etiqueta}: ${entero(p.unidades)} unidades, ${entero(t.atrasado)} atrasadas`}
                >
                  <span className={estilos.pila} style={{ height: `${((t.almacen + t.camino + t.pendiente + t.atrasado) / maximo) * 100}%` }}>
                    {TRAMOS.slice().reverse().map((tr) => (t[tr.clave] > 0 ? <span key={tr.clave} className={tr.clase} style={{ flexGrow: t[tr.clave] }} /> : null))}
                  </span>
                  <span className={estilos.columnaEtiqueta}>{i % Math.ceil(filas.length / 18) === 0 ? etiqueta : ''}</span>
                </button>
              );
            })}
          </div>
          <p className={estilos.detalleColumna} aria-live="polite">
            {detalle ? (
              <>
                <strong>{eje === 'semana' ? `Semana del ${fecha(detalle.p.inicio)}` : `Mes ${String(detalle.p.clave).replace(/^(\d{4})(\d{2})$/u, '$2/$1')}`}</strong>
                {' · '}{entero(detalle.p.unidades)} uds en {entero(detalle.p.pedidos)} pedidos · almacén {entero(detalle.t.almacen)} · en camino {entero(detalle.t.camino)} · pendiente {entero(detalle.t.pendiente)}
                {detalle.t.atrasado ? <> · <span className={estilos.malo}>atrasado {entero(detalle.t.atrasado)}</span></> : null}
              </>
            ) : 'Pasa por una columna para ver su detalle. Las columnas atenuadas son periodos ya pasados.'}
          </p>
        </>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ plazos

const NIVELES_PLAZOS: Array<{ nivel: NivelPlazos; etiqueta: string }> = [
  { nivel: 'proveedor', etiqueta: 'Proveedor' },
  { nivel: 'temporada', etiqueta: 'Temporada' },
  { nivel: 'categoria', etiqueta: 'Categoría' },
  { nivel: 'familia', etiqueta: 'Familia' },
  { nivel: 'almacen', etiqueta: 'Almacén' },
  { nivel: 'operador', etiqueta: 'Operador logístico' },
];

function Plazos({ consulta, firma, total }: { consulta: Parameters<ReturnType<typeof useCompras>['plazos']>[0]; firma: string; total: FilaPlazos | null }) {
  const api = useCompras();
  const [nivel, setNivel] = useState<NivelPlazos>('proveedor');
  const [filas, setFilas] = useState<FilaPlazos[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setFilas(null);
    setError(null);
    void api.plazos(consulta, nivel).then((f) => { if (vivo) setFilas(f.sort((a, b) => (b.unidades ?? 0) - (a.unidades ?? 0))); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar.')); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma, nivel]);

  const etapas = [
    { etiqueta: 'Listo en proveedor → entrada', valor: total?.deliveryEntrada, ayuda: 'Desde la fecha de delivery hasta el albarán de entrada' },
    { etiqueta: 'Embarque → entrada', valor: total?.embarqueEntrada, ayuda: 'La entrada se registra en origen, unos días después del embarque' },
    { etiqueta: 'Entrada → almacén', valor: total?.entradaAlmacen, ayuda: 'Desde el albarán hasta el traslado al almacén (llegada real)' },
  ];

  return (
    <section className={estilos.panel}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>Plazos y puntualidad</h2>
          <span>Cuánto tarda cada etapa y cuánto llega al almacén antes de la fecha prevista</span>
        </div>
        <label className={estilos.selector}>
          <span className={estilos.oculto}>Agrupar por</span>
          <select value={nivel} onChange={(e) => setNivel(e.target.value as NivelPlazos)}>
            {NIVELES_PLAZOS.map((n) => <option key={n.nivel} value={n.nivel}>Por {n.etiqueta.toLowerCase()}</option>)}
          </select>
        </label>
      </header>
      <div className={estilos.etapas}>
        {etapas.map((e, i) => (
          <div key={e.etiqueta} className={estilos.etapa} title={e.ayuda}>
            <span className={estilos.etapaNumero}>{i + 1}</span>
            <span className={estilos.etapaEtiqueta}>{e.etiqueta}</span>
            <strong>{dias(e.valor)}</strong>
          </div>
        ))}
        <div className={`${estilos.etapa} ${estilos.etapaResultado}`}>
          <span className={estilos.etapaEtiqueta}>Retraso medio sobre la prevista</span>
          <strong>{dias(total?.retrasoMedio)}</strong>
          <small>máximo {dias(total?.retrasoMaximo)} · {entero(total?.vencidasSinLlegar)} líneas vencidas sin llegar</small>
        </div>
      </div>
      {error ? <div className={estilos.error}>{error}</div> : null}
      <div className={`${estilos.tablaDesplazable} ${estilos.tablaBaja}`}>
        <table className={estilos.tabla}>
          <thead>
            <tr>
              <th scope="col">{NIVELES_PLAZOS.find((n) => n.nivel === nivel)?.etiqueta}</th>
              <th scope="col">Líneas</th>
              <th scope="col">Unidades</th>
              <th scope="col" title="Unidades ya trasladadas al almacén">Uds. en almacén</th>
              <th scope="col" title="De las unidades en almacén, las que llegaron no más tarde de la prevista">% a tiempo</th>
              <th scope="col">Retraso medio</th>
              <th scope="col">Retraso máx.</th>
              <th scope="col">Delivery → entrada</th>
              <th scope="col">Entrada → almacén</th>
              <th scope="col" title="Líneas con la llegada prevista pasada y sin traslado al almacén">Vencidas sin llegar</th>
            </tr>
          </thead>
          <tbody>
            {!filas && !error ? <tr><td colSpan={10} className={estilos.vacio}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</td></tr> : null}
            {(filas ?? []).map((f) => {
              const aTiempo = parte(f.udsATiempo, f.udsConAlmacen);
              return (
                <tr key={f.grupo ?? '_'} className={estilos.nivel1}>
                  <th scope="row"><span className={estilos.textoFila} title={f.grupo ?? ''}>{f.grupo || '(En blanco)'}</span></th>
                  <td>{entero(f.lineas)}</td>
                  <td>{entero(f.unidades)}</td>
                  <td>{entero(f.udsConAlmacen)}</td>
                  <td>{f.udsConAlmacen ? <BarraPct valor={aTiempo} /> : '—'}</td>
                  <td className={(f.retrasoMedio ?? 0) > 7 ? estilos.malo : undefined}>{dias(f.retrasoMedio)}</td>
                  <td>{dias(f.retrasoMaximo)}</td>
                  <td>{dias(f.deliveryEntrada)}</td>
                  <td>{dias(f.entradaAlmacen)}</td>
                  <td className={f.vencidasSinLlegar ? estilos.malo : undefined}>{f.vencidasSinLlegar ? entero(f.vencidasSinLlegar) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
