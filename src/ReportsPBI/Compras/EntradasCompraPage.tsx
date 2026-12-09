/*
 * Compras · Entradas y recepción: del albarán de entrada (en origen) al
 * traslado al almacén y los estados del operador logístico (RMT), con las
 * cajas del packing del proveedor.
 */
import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ComprasShell, useComprasPageAccess } from './ComprasShell';
import {
  BarraCompras,
  BarraFlujo,
  ESTADOS_PEDIDO,
  ESTADOS_RMT,
  EstadoPedido,
  FichaPedidoCompra,
  TablaCompras,
  dias,
  entero,
  fecha,
  mensajeDe,
  parte,
  pct,
  type ColumnaTabla,
} from './ComprasComun';
import { BarraPct } from './PedidosCompraPage';
import { useCompras, type ConsultaCompras, type FilaCompras, type FilaRmt, type MetadatosCompras, type ResumenCompras, type TiemposRmt } from './clienteCompras';
import { consultaCompras, useFiltrosCompras } from './filtrosCompras';
import estilos from './Compras.module.css';
import { CabeceraFija } from '../../ui/CabeceraFija';

const RUTA = '/compras/entradas';

export const COLUMNAS_ENTRADAS: ColumnaTabla[] = [
  { clave: 'pedidos', etiqueta: 'Pedidos', valor: (f) => entero(f.pedidos) },
  { clave: 'lineas', etiqueta: 'Líneas', valor: (f) => entero(f.lineas) },
  { clave: 'albaran', etiqueta: 'Albarán', titulo: 'Albarán de entrada (si hay varios, el primero y cuántos)', valor: (f) => f.albaran ?? '' },
  { clave: 'solicitud', etiqueta: 'ST', titulo: 'Solicitud de traslado al almacén', valor: (f) => f.solicitud ?? '' },
  { clave: 'unidades', etiqueta: 'Pedidas', valor: (f) => entero(f.unidades), separa: true },
  { clave: 'recibidas', etiqueta: 'Con entrada', valor: (f) => entero(f.recibidas) },
  { clave: 'pctRecibido', etiqueta: '% entrada', valor: (f) => <BarraPct valor={parte(f.recibidas, f.unidades)} /> },
  { clave: 'transito', etiqueta: 'En tránsito', titulo: 'En solicitud de traslado y aún sin trasladar', valor: (f) => entero(f.transito), separa: true },
  { clave: 'almacen', etiqueta: 'En almacén', valor: (f) => entero(f.almacen) },
  { clave: 'pctAlmacen', etiqueta: '% almacén', valor: (f) => <BarraPct valor={parte(f.almacen, f.unidades)} /> },
  { clave: 'cajas', etiqueta: 'Cajas', valor: (f) => entero(f.cajas), separa: true },
  { clave: 'estadoRmt', etiqueta: 'Estado RMT', valor: (f) => f.estadoRmt ?? (f.RMTEstadoPedido as string | undefined) ?? '' },
  { clave: 'fechaRmt', etiqueta: 'Fecha RMT', valor: (f) => (f.fechaRmt || f.RMTFechaPedido ? fecha(f.fechaRmt ?? f.RMTFechaPedido) : '') },
];

function Tarjeta({ etiqueta, valor, detalle, tono }: { etiqueta: string; valor: string; detalle?: string; tono?: 'malo' | 'bueno' }) {
  return (
    <div className={estilos.tarjeta}>
      <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
      <strong className={tono ? estilos[tono] : undefined}>{valor}</strong>
      {detalle ? <span className={estilos.tarjetaDetalle}>{detalle}</span> : null}
    </div>
  );
}

export function EntradasCompraPage() {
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
  const [estados, setEstados] = useState<FilaCompras[] | null>(null);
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
    setEstados(null);
    const fallo = (e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar.')); };
    void api.resumen(consulta).then((r) => { if (vivo) setResumen(r); }).catch(fallo);
    void api.agrupado(consulta, 'estado').then((r) => { if (vivo) setEstados(r); }).catch(fallo);
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, md, firma]);

  const r = resumen;
  const conEntrada = r?.pedidosConEntrada ?? null;
  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Compras · entradas y recepción</span>
            <h1>¿Dónde está la mercancía que ya ha salido?</h1>
          </div>
          <p className={estilos.periodo}>
            {consulta.filtros.temporada?.length ? <strong>Temporada {consulta.filtros.temporada.join(', ')}</strong> : <strong>Todas las temporadas</strong>}
            <span>Albarán de entrada → solicitud de traslado → almacén → RMT</span>
          </p>
        </header>
        <BarraCompras metadatos={md} />
      </CabeceraFija>
      {error ? <div className={estilos.error} role="alert">{error}</div> : null}

      <section className={estilos.tarjetas} aria-label="Resumen de entradas">
        <Tarjeta etiqueta="Pedidos con entrada" valor={entero(conEntrada)} detalle={r ? `${pct(parte(conEntrada, r.pedidosCabecera))} de ${entero(r.pedidosCabecera)} pedidos` : '…'} />
        <Tarjeta etiqueta="En tránsito" valor={entero(r?.pedidosEnTransito)} detalle={r ? `${entero(r.transito)} uds en camino` : undefined} />
        <Tarjeta etiqueta="Llegada parcial" valor={entero(r?.pedidosLlegadaParcial)} detalle="parte ya en el almacén" />
        <Tarjeta etiqueta="En el almacén" tono="bueno" valor={entero(r?.pedidosEnAlmacen)} detalle={r ? `${entero(r.almacen)} uds trasladadas` : undefined} />
        <Tarjeta etiqueta="Entradas con cajas" valor={pct(parte(r?.entradasConCajas, (r?.entradasConCajas ?? 0) + (r?.entradasSinCajas ?? 0)))} detalle={r ? `${entero(r.entradasSinCajas)} albaranes sin packing` : undefined} />
        <Tarjeta etiqueta="Pedidos sin cajas" tono={r?.pedidosSinCajas ? 'malo' : undefined} valor={entero(r?.pedidosSinCajas)} detalle="el proveedor no ha cargado el packing" />
        <Tarjeta etiqueta="Cajas" valor={entero(r?.cajas)} detalle={r ? `${entero(r.cajasPendientes)} sin copiar a su ST` : undefined} tono={r?.cajasPendientes ? 'malo' : undefined} />
        <Tarjeta etiqueta="Pedidos con id SAUCO" valor={pct(parte(r?.pedidosConSauco, r?.pedidosCabecera))} detalle={r ? `${entero(r.pedidosConSauco)} pedidos · ${entero(r.pesoEmbalado)} kg embalados` : undefined} />
      </section>

      <div className={estilos.dosColumnas}>
        <section className={estilos.panel}>
          <header className={estilos.panelCabecera}>
            <div>
              <h2>Del pedido al almacén</h2>
              <span>Unidades que han pasado cada etapa</span>
            </div>
          </header>
          <div className={estilos.panelCuerpo}>
            <BarraFlujo pedidas={r?.unidades ?? null} recibidas={r?.recibidas ?? null} solicitud={r?.enSolicitud ?? null} almacen={r?.almacen ?? null} />
          </div>
        </section>
        <EscalaEstados filas={estados} />
      </div>

      {md ? <Rmt consulta={consulta} firma={firma} /> : null}

      {md ? (
        <TablaCompras
          consulta={consulta}
          metadatos={md}
          total={resumen}
          columnas={COLUMNAS_ENTRADAS}
          niveles={['estado', 'pedido']}
          titulo="Entradas por estado"
          subtitulo="Despliega un estado para ver sus pedidos; la ficha lleva a las entradas y las cajas"
          alAbrirPedido={setFicha}
        />
      ) : null}
      {ficha ? <FichaPedidoCompra kPedido={ficha} alCerrar={() => setFicha(null)} /> : null}
    </div>
  );
}

// ----------------------------------------------------- escala de estados

function EscalaEstados({ filas }: { filas: FilaCompras[] | null }) {
  const porOrden = new Map((filas ?? []).map((f) => [f.OrdenEstado as number, f]));
  const pasos = ESTADOS_PEDIDO.filter((e) => e.orden > 0).map((e) => ({ ...e, fila: porOrden.get(e.orden) ?? null }));
  const totalPedidos = pasos.reduce((a, p) => a + (p.fila?.pedidos ?? 0), 0);
  return (
    <section className={estilos.panel}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>Estado de los pedidos</h2>
          <span>Cada pedido en el paso más avanzado que ha alcanzado</span>
        </div>
      </header>
      {!filas ? <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</p> : (
        <ol className={estilos.escala}>
          {pasos.map((p) => {
            const cuota = parte(p.fila?.pedidos ?? 0, totalPedidos) ?? 0;
            return (
              <li key={p.orden}>
                <EstadoPedido orden={p.orden} />
                <span className={estilos.escalaPista}><span className={estilos[`b${p.tono}`]} style={{ width: `${cuota * 100}%` }} /></span>
                <strong>{entero(p.fila?.pedidos ?? 0)}</strong>
                <small>{entero(p.fila?.unidades ?? 0)} uds</small>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// -------------------------------------------------------------------- RMT

/** Tiempos entre estados del operador: [desde, hasta, clave de tiemposRmt]. */
const TRAMOS_RMT: Array<[number, number, string]> = [
  [20, 30, 'd20a30'],
  [30, 50, 'd30a50'],
  [50, 100, 'd50a100'],
];

function Rmt({ consulta, firma }: { consulta: ConsultaCompras; firma: string }) {
  const api = useCompras();
  const [filas, setFilas] = useState<FilaRmt[] | null>(null);
  const [tiempos, setTiempos] = useState<TiemposRmt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setFilas(null);
    setTiempos(null);
    setError(null);
    const fallo = (e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar.')); };
    void api.rmt(consulta).then((f) => { if (vivo) setFilas(f); }).catch(fallo);
    void api.tiemposRmt(consulta).then((t) => { if (vivo) setTiempos(t); }).catch(fallo);
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const porCodigo = new Map((filas ?? []).map((f) => [f.RMTCodigo, f]));
  const sinEstado = porCodigo.get(null);
  const maximo = Math.max(1, ...(filas ?? []).map((f) => f.enviadas ?? 0));

  return (
    <section className={estilos.panel}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>Recepción en el operador logístico (RMT)</h2>
          <span>Unidades enviadas al almacén en cada estado de la recepción y días entre estados</span>
        </div>
        {tiempos ? <span className={estilos.nota}>{entero(tiempos.lineas)} líneas con estado · de documento recibido a finalizada: <strong>{dias(tiempos.d20a100)}</strong></span> : null}
      </header>
      {error ? <div className={estilos.error}>{error}</div> : null}
      {!filas && !error ? <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</p> : null}
      {filas ? (
        <ol className={estilos.rmt}>
          {ESTADOS_RMT.map((e, i) => {
            const f = porCodigo.get(e.codigo);
            const tramo = TRAMOS_RMT.find(([desde]) => desde === e.codigo);
            const siguiente = tramo ? ESTADOS_RMT.findIndex((x) => x.codigo === tramo[1]) : -1;
            const pasan = tiempos?.[`pasan${e.codigo}`];
            return (
              <li key={e.codigo} className={f ? '' : estilos.rmtVacio}>
                <span className={estilos.rmtNumero}>{e.codigo}</span>
                <span className={estilos.rmtNombre}>{e.etiqueta}</span>
                <span className={estilos.rmtPista}><span style={{ width: `${((f?.enviadas ?? 0) / maximo) * 100}%` }} /></span>
                <strong>{f ? entero(f.enviadas) : '—'}</strong>
                <small>
                  {f ? `${entero(f.lineas)} líneas` : 'sin líneas'}
                  {f?.ultimaFecha ? ` · último ${fecha(f.ultimaFecha)}` : ''}
                  {typeof pasan === 'number' ? ` · ${entero(pasan)} han pasado` : ''}
                  {f && (f.diferencias ?? 0) !== 0 && (f.recibidas ?? 0) > 0 ? ` · dif. ${entero(f.diferencias)}` : ''}
                </small>
                {tramo && i < ESTADOS_RMT.length - 1 ? (
                  <span className={estilos.rmtTramo} title={`De ${e.corta.toLowerCase()} a ${ESTADOS_RMT[siguiente]?.corta.toLowerCase() ?? ''}`}>
                    ↓ {dias(tiempos?.[tramo[2]])} hasta {ESTADOS_RMT[siguiente]?.corta.toLowerCase()}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      {sinEstado ? <p className={estilos.nota}>{entero(sinEstado.enviadas)} uds ({entero(sinEstado.lineas)} líneas) en solicitudes de traslado que el operador aún no ha registrado.</p> : null}
    </section>
  );
}
