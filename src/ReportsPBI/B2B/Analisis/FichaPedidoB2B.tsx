/*
 * Ficha de un pedido B2B: el último escalón al profundizar en las vistas de
 * medidas. Réplica mejorada de la página «9 Detalle pedido» del informe:
 * cabecera, reparto de unidades (servido / picking / asignado / tránsito /
 * sin cubrir) y las líneas agrupadas por modelo-color, desplegables por talla.
 */
import { ChevronDown, ChevronRight, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useB2B, type LineaPedidoB2B, type ValorNivel } from '../clienteB2B';
import estilos from './FichaPedidoB2B.module.css';

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const EUROS = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const PCT = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

export function fechaFicha(valor: string | null | undefined): string {
  if (!valor || !/^\d{4}-\d{2}-\d{2}/u.test(valor)) return '—';
  return FECHA.format(new Date(`${valor.slice(0, 10)}T00:00:00Z`));
}

const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Lo que no sigue vivo: anulada o cancelada por incidencia. */
export function lineaCancelada(l: LineaPedidoB2B): boolean {
  return l.anulada === 'Y' || l.incidencia === 'Y';
}

export type Reparto = { unidades: number; servido: number; picking: number; asignado: number; transito: number; sinCubrir: number; cancelado: number; importe: number };

/** Reparto de unidades de un grupo de líneas. Lo pendiente se cubre en orden picking › asignado › tránsito. */
export function repartir(lineas: LineaPedidoB2B[]): Reparto {
  const r: Reparto = { unidades: 0, servido: 0, picking: 0, asignado: 0, transito: 0, sinCubrir: 0, cancelado: 0, importe: 0 };
  for (const l of lineas) {
    const uds = n(l.unidades);
    r.unidades += uds;
    r.importe += n(l.importe);
    if (lineaCancelada(l)) {
      r.cancelado += uds;
      continue;
    }
    const pendiente = Math.max(0, n(l.pendiente));
    r.servido += Math.max(0, uds - pendiente);
    // Una línea cerrada con pendiente no se va a servir: cuenta como cancelada.
    if (l.estadoLinea === 'C') {
      r.cancelado += pendiente;
      continue;
    }
    const picking = Math.min(pendiente, n(l.picking));
    const asignado = Math.min(pendiente - picking, n(l.asignado));
    const transito = Math.min(pendiente - picking - asignado, n(l.transito));
    r.picking += picking;
    r.asignado += asignado;
    r.transito += transito;
    r.sinCubrir += pendiente - picking - asignado - transito;
  }
  return r;
}

const TRAMOS: { clave: keyof Reparto; etiqueta: string; clase: string }[] = [
  { clave: 'servido', etiqueta: 'Servido', clase: 't_servido' },
  { clave: 'picking', etiqueta: 'En picking', clase: 't_picking' },
  { clave: 'asignado', etiqueta: 'Asignado a stock', clase: 't_asignado' },
  { clave: 'transito', etiqueta: 'En tránsito', clase: 't_transito' },
  { clave: 'sinCubrir', etiqueta: 'Sin cubrir', clase: 't_sinCubrir' },
  { clave: 'cancelado', etiqueta: 'Cancelado', clase: 't_cancelado' },
];

type Grupo = { clave: string; modelo: string; color: string; descripcion: string; familia: string; lineas: LineaPedidoB2B[]; reparto: Reparto };

export function agruparLineas(lineas: LineaPedidoB2B[]): Grupo[] {
  const mapa = new Map<string, LineaPedidoB2B[]>();
  for (const l of lineas) {
    const clave = `${l.modelo ?? l.articulo ?? ''}|${l.color ?? ''}`;
    const lista = mapa.get(clave);
    if (lista) lista.push(l);
    else mapa.set(clave, [l]);
  }
  return [...mapa.entries()].map(([clave, ls]) => ({
    clave,
    modelo: ls[0]?.modelo ?? ls[0]?.articulo ?? '—',
    color: ls[0]?.color ?? '',
    descripcion: ls[0]?.descripcion ?? '',
    familia: ls[0]?.familia ?? '',
    lineas: ls,
    reparto: repartir(ls),
  }));
}

function Estado({ r }: { r: Reparto }) {
  const vivo = r.unidades - r.cancelado;
  if (r.unidades > 0 && vivo <= 0) return <span className={`${estilos.pildora} ${estilos.p_cancelado}`}>Cancelado</span>;
  if (vivo > 0 && r.servido >= vivo) return <span className={`${estilos.pildora} ${estilos.p_servido}`}>Servido</span>;
  if (r.sinCubrir > 0) return <span className={`${estilos.pildora} ${estilos.p_falta}`}>Falta stock</span>;
  if (r.transito > 0) return <span className={`${estilos.pildora} ${estilos.p_transito}`}>En tránsito</span>;
  if (r.servido > 0) return <span className={`${estilos.pildora} ${estilos.p_parcial}`}>Parcial</span>;
  return <span className={`${estilos.pildora} ${estilos.p_cubierto}`}>Cubierto</span>;
}

function Barra({ r, grande = false }: { r: Reparto; grande?: boolean }) {
  const total = TRAMOS.reduce((s, t) => s + r[t.clave], 0);
  if (total <= 0) return <span className={estilos.barraVacia} />;
  return (
    <span className={grande ? estilos.barraGrande : estilos.barra} role="img" aria-label={TRAMOS.filter((t) => r[t.clave] > 0).map((t) => `${t.etiqueta} ${ENTERO.format(r[t.clave])}`).join(', ')}>
      {TRAMOS.filter((t) => r[t.clave] > 0).map((t) => (
        <span key={t.clave} className={estilos[t.clase]} style={{ flexGrow: r[t.clave] }} title={`${t.etiqueta}: ${ENTERO.format(r[t.clave])} uds (${PCT.format(r[t.clave] / total)})`} />
      ))}
    </span>
  );
}

export function FichaPedidoB2B({ pedido, alCerrar }: { pedido: ValorNivel; alCerrar: () => void }) {
  const api = useB2B();
  const [lineas, setLineas] = useState<LineaPedidoB2B[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const [soloPendiente, setSoloPendiente] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  useEffect(() => {
    let vivo = true;
    setLineas(null);
    setError(null);
    void api.lineasPedido(pedido).then((r) => { if (vivo) setLineas(r); }).catch((e: unknown) => {
      if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el pedido.');
    });
    return () => { vivo = false; };
  }, [api, pedido]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);

  const grupos = useMemo(() => agruparLineas(lineas ?? []), [lineas]);
  const total = useMemo(() => repartir(lineas ?? []), [lineas]);
  const termino = busqueda.trim().toLocaleLowerCase('es');
  const visibles = grupos.filter((g) => {
    if (soloPendiente && g.reparto.picking + g.reparto.asignado + g.reparto.transito + g.reparto.sinCubrir <= 0) return false;
    if (!termino) return true;
    return `${g.modelo} ${g.color} ${g.descripcion} ${g.familia}`.toLocaleLowerCase('es').includes(termino);
  });
  const p = lineas?.[0];
  const vivo = total.unidades - total.cancelado;
  const estadoPedido = p?.estadoPedido === 'O' ? 'Abierto' : p?.estadoPedido === 'C' ? 'Cerrado' : p?.estadoPedido ?? '';
  const alternar = (clave: string) => setAbiertos((a) => {
    const nuevo = new Set(a);
    if (nuevo.has(clave)) nuevo.delete(clave);
    else nuevo.add(clave);
    return nuevo;
  });

  return (
    <>
      <button type="button" className={estilos.fondo} aria-label="Cerrar la ficha" onClick={alCerrar} />
      <aside className={estilos.ficha} role="dialog" aria-modal="true" aria-label={`Pedido ${String(pedido)}`}>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Pedido de venta B2B</span>
            <h2>
              {String(pedido)}
              {estadoPedido ? <span className={`${estilos.pildora} ${estadoPedido === 'Abierto' ? estilos.p_transito : estilos.p_cancelado}`}>{estadoPedido}</span> : null}
            </h2>
            <span className={estilos.subtitulo}>{p ? `${p.cliente ?? ''} · ${p.codigoCliente ?? ''}` : 'Cargando…'}</span>
          </div>
          <button type="button" className={estilos.cerrar} onClick={alCerrar} aria-label="Cerrar"><X size={18} aria-hidden="true" /></button>
        </header>

        {error ? <div className={estilos.error} role="alert">{error}</div> : null}
        {lineas === null && !error ? <span className={estilos.cargando}><RefreshCw size={14} aria-hidden="true" /> Cargando líneas…</span> : null}

        {lineas && p ? (
          <>
            <dl className={estilos.datos}>
              <div><dt>Fecha pedido</dt><dd>{fechaFicha(p.fecha)}</dd></div>
              <div><dt>Entrega</dt><dd>{fechaFicha(p.entrega)}</dd></div>
              <div><dt>Fin de servicio</dt><dd>{fechaFicha(lineas.find((l) => l.finServicio)?.finServicio)}</dd></div>
              <div><dt>Temporada · almacén</dt><dd>{p.temporada ?? '—'} · {p.almacen ?? '—'}</dd></div>
              <div><dt>Importe</dt><dd>{EUROS.format(total.importe)}</dd></div>
              <div><dt>Modelos · líneas</dt><dd>{ENTERO.format(grupos.length)} · {ENTERO.format(lineas.length)}</dd></div>
              <div><dt>Unidades</dt><dd>{ENTERO.format(total.unidades)}</dd></div>
              <div className={estilos.destacado}><dt>Servido</dt><dd>{vivo > 0 ? PCT.format(total.servido / vivo) : '—'} <small>{ENTERO.format(total.servido)} uds</small></dd></div>
            </dl>

            <section className={estilos.reparto} aria-label="Reparto de unidades">
              <Barra r={total} grande />
              <ul className={estilos.leyenda}>
                {TRAMOS.map((t) => (
                  <li key={t.clave} className={total[t.clave] > 0 ? '' : estilos.leyendaCero}>
                    <span className={`${estilos.muestra} ${estilos[t.clase]}`} aria-hidden="true" />
                    {t.etiqueta} <strong>{ENTERO.format(total[t.clave])}</strong>
                  </li>
                ))}
              </ul>
            </section>

            <div className={estilos.herramientas}>
              <label className={estilos.buscar}>
                <Search size={15} aria-hidden="true" />
                <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar modelo, color, familia" aria-label="Buscar en el pedido" />
              </label>
              <label className={estilos.interruptor}>
                <input type="checkbox" checked={soloPendiente} onChange={(e) => setSoloPendiente(e.target.checked)} />
                Solo con pendiente
              </label>
              <span className={estilos.cuenta}>{ENTERO.format(visibles.length)} de {ENTERO.format(grupos.length)} modelos-color</span>
            </div>

            <div className={estilos.tabla}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Modelo · color</th>
                    <th scope="col">Familia</th>
                    <th scope="col">Uds.</th>
                    <th scope="col">Servidas</th>
                    <th scope="col">Picking</th>
                    <th scope="col">Asign.</th>
                    <th scope="col">Tránsito</th>
                    <th scope="col">Sin cubrir</th>
                    <th scope="col">Importe</th>
                    <th scope="col" className={estilos.colBarra}>Reparto</th>
                    <th scope="col">Estado</th>
                  </tr>
                  <tr className={estilos.total}>
                    <th scope="row">Total pedido</th>
                    <td />
                    <td>{ENTERO.format(total.unidades)}</td>
                    <td>{ENTERO.format(total.servido)}</td>
                    <td>{ENTERO.format(total.picking)}</td>
                    <td>{ENTERO.format(total.asignado)}</td>
                    <td>{ENTERO.format(total.transito)}</td>
                    <td className={total.sinCubrir > 0 ? estilos.falta : ''}>{ENTERO.format(total.sinCubrir)}</td>
                    <td>{EUROS.format(total.importe)}</td>
                    <td className={estilos.colBarra}><Barra r={total} /></td>
                    <td><Estado r={total} /></td>
                  </tr>
                </thead>
                <tbody>
                  {visibles.length ? null : <tr><td colSpan={11} className={estilos.vacio}>Ninguna línea coincide.</td></tr>}
                  {visibles.flatMap((g) => {
                    const abierto = abiertos.has(g.clave);
                    const filas = [
                      <tr key={g.clave}>
                        <th scope="row">
                          <span className={estilos.nombre}>
                            <button type="button" className={estilos.expandir} onClick={() => alternar(g.clave)} aria-expanded={abierto} aria-label={`${abierto ? 'Contraer' : 'Ver tallas de'} ${g.modelo}`}>
                              {abierto ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                            </button>
                            <span className={estilos.textoNombre}>
                              {g.modelo} · {g.color}
                              <small title={g.descripcion}>{g.descripcion}</small>
                            </span>
                          </span>
                        </th>
                        <td className={estilos.izquierda}>{g.familia}</td>
                        <td>{ENTERO.format(g.reparto.unidades)}</td>
                        <td>{g.reparto.servido ? ENTERO.format(g.reparto.servido) : ''}</td>
                        <td>{g.reparto.picking ? ENTERO.format(g.reparto.picking) : ''}</td>
                        <td>{g.reparto.asignado ? ENTERO.format(g.reparto.asignado) : ''}</td>
                        <td>{g.reparto.transito ? ENTERO.format(g.reparto.transito) : ''}</td>
                        <td className={g.reparto.sinCubrir > 0 ? estilos.falta : ''}>{g.reparto.sinCubrir ? ENTERO.format(g.reparto.sinCubrir) : ''}</td>
                        <td>{EUROS.format(g.reparto.importe)}</td>
                        <td className={estilos.colBarra}><Barra r={g.reparto} /></td>
                        <td><Estado r={g.reparto} /></td>
                      </tr>,
                    ];
                    if (abierto) {
                      for (const l of g.lineas) {
                        const r = repartir([l]);
                        filas.push(
                          <tr key={`${g.clave}-${l.linea}`} className={estilos.talla}>
                            <th scope="row"><span className={estilos.textoTalla}>Talla {l.talla ?? '—'} <small>{l.articulo} · línea {l.linea}</small></span></th>
                            <td className={estilos.izquierda}>{l.disponible ? `Disp. ${fechaFicha(l.disponible)}` : l.bloqueado === 'SI' ? 'Bloqueada' : ''}</td>
                            <td>{ENTERO.format(r.unidades)}</td>
                            <td>{r.servido ? ENTERO.format(r.servido) : ''}</td>
                            <td>{r.picking ? ENTERO.format(r.picking) : ''}</td>
                            <td>{r.asignado ? ENTERO.format(r.asignado) : ''}</td>
                            <td>{r.transito ? ENTERO.format(r.transito) : ''}</td>
                            <td className={r.sinCubrir > 0 ? estilos.falta : ''}>{r.sinCubrir ? ENTERO.format(r.sinCubrir) : ''}</td>
                            <td>{EUROS.format(r.importe)}</td>
                            <td className={estilos.colBarra}><Barra r={r} /></td>
                            <td><Estado r={r} /></td>
                          </tr>,
                        );
                      }
                    }
                    return filas;
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </aside>
    </>
  );
}
