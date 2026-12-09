/*
 * Piezas comunes de las vistas de Compras: formatos, la barra de filtros, la
 * tabla de dos niveles (con el total arriba y fijo) y la ficha del pedido.
 */
import { ChevronDown, ChevronRight, FileText, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  COLUMNAS_NIVEL,
  textoNivel,
  useCompras,
  valorNivel,
  type CabeceraPedidoCompra,
  type CajaPedidoCompra,
  type ConsultaCompras,
  type EntradaPedidoCompra,
  type FilaCompras,
  type LineaPedidoCompra,
  type MetadatosCompras,
  type NivelCompras,
} from './clienteCompras';
import { FILTROS_LISTA_COMPRAS, temporadaCompras, useFiltrosCompras } from './filtrosCompras';
import estilos from './Compras.module.css';

// ------------------------------------------------------------------ formatos

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const EUROS = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const PCT = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const FECHA_CORTA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', timeZone: 'UTC' });

const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const entero = (v: unknown) => (esNumero(v) ? ENTERO.format(v) : '—');
export const euros = (v: unknown) => (esNumero(v) ? EUROS.format(v) : '—');
export const pct = (v: number | null | undefined) => (esNumero(v) ? PCT.format(v) : '—');
export const dias = (v: unknown) => (esNumero(v) ? `${DECIMAL.format(v)} d` : '—');

/** Parte de un total, o null si no hay total. */
export function parte(a: unknown, total: unknown): number | null {
  return esNumero(a) && esNumero(total) && total > 0 ? a / total : null;
}

export function fecha(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/u.test(v) || v.startsWith('0')) return '—';
  return FECHA.format(new Date(`${v.slice(0, 10)}T00:00:00Z`));
}

export function fechaCorta(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/u.test(v)) return '';
  return FECHA_CORTA.format(new Date(`${v.slice(0, 10)}T00:00:00Z`));
}

export function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

/** El estado del pedido (columna Estado de la cabecera), con su tono. */
export const ESTADOS_PEDIDO: Array<{ orden: number; clave: string; etiqueta: string; tono: string }> = [
  { orden: 0, clave: 'anulado', etiqueta: 'Anulado', tono: 'e0' },
  { orden: 1, clave: 'pendiente', etiqueta: 'Sin entrada', tono: 'e1' },
  { orden: 2, clave: 'sin traslado', etiqueta: 'Sin traslado', tono: 'e2' },
  { orden: 3, clave: 'en tránsito', etiqueta: 'En tránsito', tono: 'e3' },
  { orden: 4, clave: 'llegada parcial', etiqueta: 'Llegada parcial', tono: 'e4' },
  { orden: 5, clave: 'en el almacén', etiqueta: 'En el almacén', tono: 'e5' },
];

export function EstadoPedido({ orden, texto }: { orden: unknown; texto?: unknown }) {
  const e = ESTADOS_PEDIDO.find((x) => x.orden === orden) ?? ESTADOS_PEDIDO.find((x) => x.clave === texto);
  if (!e) return <span className={`${estilos.pildora} ${estilos.e0}`}>{typeof texto === 'string' && texto ? texto : '—'}</span>;
  return <span className={`${estilos.pildora} ${estilos[e.tono]}`}>{e.etiqueta}</span>;
}

/** Los estados del operador logístico (RMT). */
export const ESTADOS_RMT: Array<{ codigo: number; etiqueta: string; corta: string }> = [
  { codigo: 20, etiqueta: 'Documento recibido', corta: 'Doc. recibido' },
  { codigo: 25, etiqueta: 'En plancha', corta: 'Plancha' },
  { codigo: 28, etiqueta: 'Control de calidad', corta: 'Calidad' },
  { codigo: 30, etiqueta: 'Mercancía llegada', corta: 'Llegada' },
  { codigo: 50, etiqueta: 'Recepción recibida', corta: 'Recepción' },
  { codigo: 100, etiqueta: 'Recepción finalizada', corta: 'Finalizada' },
];

export function nombreRmt(codigo: unknown): string {
  return ESTADOS_RMT.find((e) => e.codigo === codigo)?.etiqueta ?? (esNumero(codigo) ? `Estado ${codigo}` : 'Sin estado RMT');
}

// ------------------------------------------------------------------- barra

export function BarraCompras({ metadatos }: { metadatos: MetadatosCompras | null }) {
  const { filtros, cambiar, cambiarValores, quitarFiltros } = useFiltrosCompras();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(filtros.buscar);
  useEffect(() => setTexto(filtros.buscar), [filtros.buscar]);
  const temporadas = (metadatos?.opcionesFiltros.temporada ?? []).filter((o) => o.valor !== '');
  const temporada = temporadaCompras(filtros, metadatos);
  const chips = FILTROS_LISTA_COMPRAS.flatMap((clave) => (filtros.valores[clave] ?? []).map((valor) => ({ clave, valor })));
  const activos = chips.length + (filtros.recepcionDesde || filtros.recepcionHasta ? 1 : 0) + (filtros.buscar ? 1 : 0);

  return (
    <section className={estilos.barra} aria-label="Filtros de compras">
      <div className={estilos.barraFila}>
        <label className={estilos.campo}>
          <span>Temporada</span>
          <select value={temporada} onChange={(e) => cambiar({ temporada: e.target.value })}>
            <option value="">Todas</option>
            {temporadas.map((o) => (
              <option key={o.valor} value={o.valor}>{o.valor === '000' ? '000 · sin temporada' : o.valor} · {entero(o.unidades)} uds</option>
            ))}
          </select>
        </label>
        <label className={estilos.campo}>
          <span>Llegada prevista desde</span>
          <input type="date" value={filtros.recepcionDesde} onChange={(e) => cambiar({ recepcionDesde: e.target.value })} />
        </label>
        <label className={estilos.campo}>
          <span>Hasta</span>
          <input type="date" value={filtros.recepcionHasta} onChange={(e) => cambiar({ recepcionHasta: e.target.value })} />
        </label>
        <form className={estilos.buscar} role="search" onSubmit={(e) => { e.preventDefault(); cambiar({ buscar: texto.trim() }); }}>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={texto}
            onChange={(e) => { setTexto(e.target.value); if (!e.target.value) cambiar({ buscar: '' }); }}
            onBlur={() => { if (texto.trim() !== filtros.buscar) cambiar({ buscar: texto.trim() }); }}
            placeholder="Nº de pedido, proveedor, albarán, SSCC o ST…"
            aria-label="Buscar pedido, proveedor, albarán, SSCC o solicitud de traslado"
          />
        </form>
        <button type="button" className={`${estilos.botonSecundario} ${abierto ? estilos.botonActivo : ''}`} onClick={() => setAbierto((a) => !a)} aria-expanded={abierto}>
          <SlidersHorizontal size={16} aria-hidden="true" /> Más filtros{chips.length ? ` (${chips.length})` : ''}
        </button>
      </div>
      {abierto && metadatos ? (
        <div className={estilos.masFiltros}>
          {FILTROS_LISTA_COMPRAS.filter((clave) => metadatos.filtros[clave]).map((clave) => (
            <label key={clave} className={estilos.campo}>
              <span>{metadatos.filtros[clave]!.etiqueta}</span>
              <select
                value=""
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__') return;
                  const actuales = filtros.valores[clave] ?? [];
                  if (!actuales.includes(v)) cambiarValores(clave, [...actuales, v]);
                }}
              >
                <option value="__">Añadir…</option>
                {(metadatos.opcionesFiltros[clave] ?? []).map((o) => (
                  <option key={o.valor || '_'} value={o.valor}>{o.valor || '(En blanco)'} · {entero(o.unidades)} uds</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
      {activos ? (
        <div className={estilos.chips}>
          {chips.map(({ clave, valor }) => (
            <button key={`${clave}-${valor}`} type="button" className={estilos.chip} onClick={() => cambiarValores(clave, (filtros.valores[clave] ?? []).filter((v) => v !== valor))}>
              {metadatos?.filtros[clave]?.etiqueta}: {valor || '(En blanco)'} <X size={13} aria-hidden="true" />
            </button>
          ))}
          {filtros.buscar ? (
            <button type="button" className={estilos.chip} onClick={() => cambiar({ buscar: '' })}>Busca: «{filtros.buscar}» <X size={13} aria-hidden="true" /></button>
          ) : null}
          {filtros.recepcionDesde || filtros.recepcionHasta ? (
            <button type="button" className={estilos.chip} onClick={() => cambiar({ recepcionDesde: '', recepcionHasta: '' })}>
              Llegada {filtros.recepcionDesde ? `desde ${fecha(filtros.recepcionDesde)}` : ''} {filtros.recepcionHasta ? `hasta ${fecha(filtros.recepcionHasta)}` : ''} <X size={13} aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" className={estilos.enlace} onClick={quitarFiltros}>Quitar filtros</button>
        </div>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------- tabla

export type ColumnaTabla = {
  clave: string;
  etiqueta: string;
  valor: (f: FilaCompras) => ReactNode;
  /** Separa grupos de columnas con una línea. */
  separa?: boolean;
  titulo?: string;
};

type Rama = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'lista'; filas: FilaCompras[] };

/**
 * Tabla de dos niveles elegibles. El total va arriba, fijo bajo la cabecera.
 * Una fila de pedido (en el nivel que sea) abre su ficha.
 */
export function TablaCompras({
  consulta,
  metadatos,
  total,
  columnas,
  niveles: inicial,
  titulo,
  subtitulo,
  alAbrirPedido,
}: {
  consulta: ConsultaCompras;
  metadatos: MetadatosCompras;
  total: FilaCompras | null;
  columnas: ColumnaTabla[];
  niveles: [NivelCompras, NivelCompras];
  titulo: string;
  subtitulo: string;
  alAbrirPedido: (kPedido: string) => void;
}) {
  const api = useCompras();
  const [n1, setN1] = useState<NivelCompras>(inicial[0]);
  const [n2, setN2] = useState<NivelCompras>(inicial[1]);
  const [raiz, setRaiz] = useState<Rama>({ estado: 'cargando' });
  const [hijos, setHijos] = useState<Map<string, Rama>>(() => new Map());
  const firma = JSON.stringify([consulta, n1, n2]);

  useEffect(() => {
    let vivo = true;
    setRaiz({ estado: 'cargando' });
    setHijos(new Map());
    void api.agrupado(consulta, n1, [], 500).then((filas) => { if (vivo) setRaiz({ estado: 'lista', filas }); }).catch((e: unknown) => {
      if (vivo) setRaiz({ estado: 'error', mensaje: mensajeDe(e, 'No se pudo consultar el modelo de compras.') });
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const alternar = (clave: string, valor: string | number | null) => {
    if (hijos.has(clave)) {
      setHijos((h) => { const n = new Map(h); n.delete(clave); return n; });
      return;
    }
    setHijos((h) => new Map(h).set(clave, { estado: 'cargando' }));
    void api.agrupado(consulta, n2, [{ nivel: n1, valor }], 500).then((filas) => {
      setHijos((h) => (h.has(clave) ? new Map(h).set(clave, { estado: 'lista', filas }) : h));
    }).catch((e: unknown) => {
      setHijos((h) => (h.has(clave) ? new Map(h).set(clave, { estado: 'error', mensaje: mensajeDe(e, 'No se pudo consultar.') }) : h));
    });
  };

  const opciones = (Object.keys(COLUMNAS_NIVEL) as NivelCompras[]).filter((n) => metadatos.dimensiones[n]);
  const celdas = (f: FilaCompras) => columnas.map((c) => <td key={c.clave} className={c.separa ? estilos.separa : undefined}>{c.valor(f)}</td>);
  const nombreFila = (f: FilaCompras, nivel: NivelCompras) => {
    const texto = textoNivel(f, nivel);
    if (nivel === 'estado') return <EstadoPedido orden={f.OrdenEstado} texto={f.Estado} />;
    if (nivel !== 'pedido') return <span className={estilos.textoFila} title={texto}>{texto}</span>;
    return (
      <span className={estilos.textoPedido}>
        <span>{texto}<small>{String(f.Proveedor ?? '')} · {fecha(f.FechaPedido)}</small></span>
        <button type="button" className={estilos.botonFicha} onClick={() => alAbrirPedido(String(f.KPedido))} aria-label={`Ver la ficha del pedido ${texto}`}>
          <FileText size={13} aria-hidden="true" /> Ficha
        </button>
      </span>
    );
  };

  return (
    <section className={estilos.panel}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>{titulo}</h2>
          <span>{subtitulo}{raiz.estado === 'lista' ? ` · ${entero(raiz.filas.length)} filas` : ''}</span>
        </div>
        <div className={estilos.selectores}>
          <label className={estilos.selector}>
            <span className={estilos.oculto}>Primer nivel</span>
            <select value={n1} onChange={(e) => { const v = e.target.value as NivelCompras; setN1(v); if (v === n2) setN2(v === 'pedido' ? 'modelo' : 'pedido'); }}>
              {opciones.map((n) => <option key={n} value={n}>{metadatos.dimensiones[n]}</option>)}
            </select>
          </label>
          <ChevronRight size={14} aria-hidden="true" />
          <label className={estilos.selector}>
            <span className={estilos.oculto}>Segundo nivel</span>
            <select value={n2} onChange={(e) => setN2(e.target.value as NivelCompras)}>
              {opciones.filter((n) => n !== n1).map((n) => <option key={n} value={n}>{metadatos.dimensiones[n]}</option>)}
            </select>
          </label>
        </div>
      </header>
      <div className={estilos.tablaDesplazable}>
        <table className={estilos.tabla}>
          <thead>
            <tr>
              <th scope="col">{metadatos.dimensiones[n1]} › {metadatos.dimensiones[n2]}</th>
              {columnas.map((c) => <th key={c.clave} scope="col" title={c.titulo} className={c.separa ? estilos.separa : undefined}>{c.etiqueta}</th>)}
            </tr>
            <tr className={estilos.filaTotal}>
              <th scope="row">Total</th>
              {total ? celdas(total) : columnas.map((c) => <td key={c.clave}>…</td>)}
            </tr>
          </thead>
          <tbody>
            {raiz.estado === 'cargando' ? <tr><td colSpan={columnas.length + 1} className={estilos.vacio}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</td></tr> : null}
            {raiz.estado === 'error' ? <tr><td colSpan={columnas.length + 1} className={estilos.vacio}>{raiz.mensaje}</td></tr> : null}
            {raiz.estado === 'lista' && !raiz.filas.length ? <tr><td colSpan={columnas.length + 1} className={estilos.vacio}>Sin datos para estos filtros.</td></tr> : null}
            {raiz.estado === 'lista' ? raiz.filas.map((f, i) => {
              const valor = valorNivel(f, n1);
              const clave = `${i}:${String(valor)}`;
              const rama = hijos.get(clave);
              return (
                <Fragment key={clave}>
                  <tr className={estilos.nivel1}>
                    <th scope="row">
                      <span className={estilos.nombreFila}>
                        <button type="button" className={estilos.expandir} onClick={() => alternar(clave, valor)} aria-expanded={Boolean(rama)} aria-label={`${rama ? 'Contraer' : 'Desplegar'} ${textoNivel(f, n1)}`}>
                          {rama ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                        </button>
                        {nombreFila(f, n1)}
                      </span>
                    </th>
                    {celdas(f)}
                  </tr>
                  {rama?.estado === 'cargando' ? <tr className={estilos.nivel2}><th scope="row" className={estilos.sangria}><RefreshCw size={13} className={estilos.girando} aria-hidden="true" /> Cargando…</th><td colSpan={columnas.length} /></tr> : null}
                  {rama?.estado === 'error' ? <tr className={estilos.nivel2}><td colSpan={columnas.length + 1} className={estilos.sangria}>{rama.mensaje}</td></tr> : null}
                  {rama?.estado === 'lista' ? rama.filas.map((h, j) => (
                    <tr key={`${clave}-${j}`} className={estilos.nivel2}>
                      <th scope="row" className={estilos.sangria}>{nombreFila(h, n2)}</th>
                      {celdas(h)}
                    </tr>
                  )) : null}
                </Fragment>
              );
            }) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ ficha pedido

type PestanaFicha = 'lineas' | 'entradas' | 'cajas';

/** Hitos del pedido, en orden, con la fecha que haya. */
export function hitosPedido(c: CabeceraPedidoCompra): Array<{ clave: string; etiqueta: string; fecha: string | null; prevista?: boolean }> {
  const f = (k: string) => (typeof c[k] === 'string' ? (c[k] as string) : null);
  return [
    { clave: 'pedido', etiqueta: 'Pedido', fecha: f('FechaPedido') },
    { clave: 'delivery', etiqueta: 'Listo en proveedor', fecha: f('deliveryActualizada') ?? f('delivery') },
    { clave: 'embarque', etiqueta: 'Embarque', fecha: f('embarque') },
    { clave: 'entrada', etiqueta: 'Entrada (albarán)', fecha: f('primeraEntrada') },
    { clave: 'prevista', etiqueta: 'Llegada prevista', fecha: f('previstaDesde'), prevista: true },
    { clave: 'almacen', etiqueta: 'En el almacén', fecha: f('primerTraslado') },
  ];
}

export function FichaPedidoCompra({ kPedido, alCerrar }: { kPedido: string; alCerrar: () => void }) {
  const api = useCompras();
  const [cabecera, setCabecera] = useState<CabeceraPedidoCompra | null>(null);
  const [lineas, setLineas] = useState<LineaPedidoCompra[] | null>(null);
  const [entradas, setEntradas] = useState<EntradaPedidoCompra[] | null>(null);
  const [cajas, setCajas] = useState<CajaPedidoCompra[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<PestanaFicha>('lineas');

  useEffect(() => {
    let vivo = true;
    const fallo = (e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo leer el pedido.')); };
    void api.cabeceraPedido(kPedido).then((r) => { if (vivo) setCabecera(r); }).catch(fallo);
    void api.lineasPedido(kPedido).then((r) => { if (vivo) setLineas(r); }).catch(fallo);
    void api.entradasPedido(kPedido).then((r) => { if (vivo) setEntradas(r); }).catch(fallo);
    void api.cajasPedido(kPedido).then((r) => { if (vivo) setCajas(r); }).catch(fallo);
    return () => { vivo = false; };
  }, [api, kPedido]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);

  const c = cabecera ?? {};
  const unidades = c.unidades as number | null;
  const hitos = useMemo(() => (cabecera ? hitosPedido(cabecera) : []), [cabecera]);
  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <>
      <button type="button" className={estilos.fondo} aria-label="Cerrar la ficha" onClick={alCerrar} />
      <aside className={estilos.ficha} role="dialog" aria-modal="true" aria-label={`Pedido de compra ${String(c.Pedido ?? '')}`}>
        <header className={estilos.fichaCabecera}>
          <div>
            <span className={estilos.antetitulo}>Pedido de compra</span>
            <h2>{c.Pedido ? String(c.Pedido) : '…'} {cabecera ? <EstadoPedido orden={c.OrdenEstado} texto={c.Estado} /> : null}</h2>
            <span className={estilos.subtitulo}>{String(c.Proveedor ?? '')}{c.CodProveedor ? ` · ${String(c.CodProveedor)}` : ''}{c.Temporada ? ` · ${String(c.Temporada)}` : ''}</span>
          </div>
          <button type="button" className={estilos.cerrar} onClick={alCerrar} aria-label="Cerrar"><X size={18} aria-hidden="true" /></button>
        </header>
        {error ? <div className={estilos.error} role="alert">{error}</div> : null}
        {!cabecera && !error ? <span className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando el pedido…</span> : null}
        {cabecera ? (
          <>
            <ol className={estilos.hitos} aria-label="Recorrido del pedido">
              {hitos.map((h) => {
                const hecho = Boolean(h.fecha) && !h.prevista && h.fecha!.slice(0, 10) <= hoy;
                const tarde = h.prevista && h.fecha && h.fecha.slice(0, 10) < hoy && !hitos.find((x) => x.clave === 'almacen')?.fecha;
                return (
                  <li key={h.clave} className={`${hecho ? estilos.hitoHecho : ''} ${h.prevista ? estilos.hitoPrevisto : ''} ${tarde ? estilos.hitoTarde : ''}`}>
                    <span className={estilos.hitoPunto} aria-hidden="true" />
                    <span className={estilos.hitoEtiqueta}>{h.etiqueta}</span>
                    <strong>{fecha(h.fecha)}</strong>
                  </li>
                );
              })}
            </ol>
            <dl className={estilos.datos}>
              <div><dt>Unidades</dt><dd>{entero(unidades)}</dd></div>
              <div><dt>Importe</dt><dd>{euros(c.importe)}</dd></div>
              <div><dt>Recibidas</dt><dd>{entero(c.recibidas)} <small>{pct(parte(c.recibidas, unidades))}</small></dd></div>
              <div><dt>En el almacén</dt><dd>{entero(c.almacen)} <small>{pct(parte(c.almacen, unidades))}</small></dd></div>
              <div><dt>En tránsito</dt><dd>{entero(c.transito)}</dd></div>
              <div><dt>Pendiente de recibir</dt><dd>{entero(c.pendiente)}</dd></div>
              <div><dt>Cajas</dt><dd>{entero(c.cajas)} <small>{!c.cajas ? 'sin packing' : c.cajasPendientes ? `${entero(c.cajasPendientes)} sin copiar a ST` : 'todas en su ST'}</small></dd></div>
              <div><dt>Albarán · ST</dt><dd>{String(c.albaran ?? '—')} · {String(c.solicitud ?? '—')}</dd></div>
              <div><dt>Almacén principal</dt><dd>{String(c.AlmacenPrincipal ?? '—')}</dd></div>
              <div><dt>Estado RMT</dt><dd>{String(c.RMTEstadoPedido ?? c.estadoRmt ?? '—')} <small>{fecha(c.RMTFechaPedido ?? c.fechaRmt)}</small></dd></div>
              <div><dt>Transporte</dt><dd>{String(c.transporte ?? '—')}{c.puerto ? ` · ${String(c.puerto)}` : ''}</dd></div>
              <div><dt>SAUCO</dt><dd>{c.IdSauco ? 'Con id' : 'Sin id'}</dd></div>
            </dl>
            <BarraFlujo pedidas={unidades} recibidas={c.recibidas as number | null} solicitud={c.enSolicitud as number | null} almacen={c.almacen as number | null} />
            <div className={estilos.pestanas} role="tablist">
              {([['lineas', `Líneas (${lineas?.length ?? '…'})`], ['entradas', `Entradas (${entradas?.length ?? '…'})`], ['cajas', `Cajas (${cajas?.length ?? '…'})`]] as const).map(([clave, etiqueta]) => (
                <button key={clave} type="button" role="tab" aria-selected={pestana === clave} className={pestana === clave ? estilos.pestanaActiva : ''} onClick={() => setPestana(clave)}>{etiqueta}</button>
              ))}
            </div>
            <div className={estilos.fichaTabla}>
              {pestana === 'lineas' ? <TablaLineas lineas={lineas} /> : null}
              {pestana === 'entradas' ? <TablaEntradas entradas={entradas} /> : null}
              {pestana === 'cajas' ? <TablaCajas cajas={cajas} /> : null}
            </div>
          </>
        ) : null}
      </aside>
    </>
  );
}

/** Del pedido al almacén: cuánto ha pasado cada etapa. */
export function BarraFlujo({ pedidas, recibidas, solicitud, almacen }: { pedidas: number | null; recibidas: number | null; solicitud: number | null; almacen: number | null }) {
  const pasos = [
    { etiqueta: 'Pedidas', valor: pedidas, tono: estilos.f0 },
    { etiqueta: 'Con entrada', valor: recibidas, tono: estilos.f1 },
    { etiqueta: 'En solicitud de traslado', valor: solicitud, tono: estilos.f2 },
    { etiqueta: 'En el almacén', valor: almacen, tono: estilos.f3 },
  ];
  const base = pedidas && pedidas > 0 ? pedidas : 1;
  return (
    <div className={estilos.flujo} role="list" aria-label="Del pedido al almacén">
      {pasos.map((p) => {
        const ancho = Math.max(0, Math.min(1, (p.valor ?? 0) / base));
        return (
          <div key={p.etiqueta} className={estilos.flujoPaso} role="listitem">
            <span className={estilos.flujoEtiqueta}>{p.etiqueta}</span>
            <span className={estilos.flujoPista}><span className={`${estilos.flujoBarra} ${p.tono}`} style={{ width: `${ancho * 100}%` }} /></span>
            <strong>{entero(p.valor)}</strong>
            <small>{pct(parte(p.valor, pedidas))}</small>
          </div>
        );
      })}
    </div>
  );
}

function Cargando() {
  return <span className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Cargando…</span>;
}

function TablaLineas({ lineas }: { lineas: LineaPedidoCompra[] | null }) {
  if (!lineas) return <Cargando />;
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Artículo</th><th scope="col">Talla</th><th scope="col">Uds.</th><th scope="col">Pendiente</th>
          <th scope="col">Recibidas</th><th scope="col">En ST</th><th scope="col">En almacén</th><th scope="col">Prevista</th>
          <th scope="col">1ª entrada</th><th scope="col">RMT</th><th scope="col">Importe</th>
        </tr>
      </thead>
      <tbody>
        {lineas.map((l) => (
          <tr key={l.linea}>
            <th scope="row" title={l.articulo ?? ''}><span className={estilos.textoPedido}><span>{l.modelo} · {l.color}<small>{l.descripcion}</small></span></span></th>
            <td>{l.talla}</td>
            <td>{entero(l.unidades)}</td>
            <td className={(l.pendiente ?? 0) > 0 ? estilos.aviso : ''}>{l.pendiente ? entero(l.pendiente) : ''}</td>
            <td>{entero(l.recibidas)}</td>
            <td>{entero(l.enSolicitud)}</td>
            <td className={(l.almacenadas ?? 0) > 0 ? estilos.bien : ''}>{entero(l.almacenadas)}</td>
            <td>{fecha(l.prevista)}</td>
            <td>{fecha(l.primeraEntrada)}</td>
            <td>{l.rmt ? ESTADOS_RMT.find((e) => e.codigo === l.rmt)?.corta ?? l.rmt : '—'}</td>
            <td>{euros(l.importe)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TablaEntradas({ entradas }: { entradas: EntradaPedidoCompra[] | null }) {
  if (!entradas) return <Cargando />;
  if (!entradas.length) return <p className={estilos.vacio}>El pedido aún no tiene entradas de mercancía.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Albarán</th><th scope="col">Fecha</th><th scope="col">Almacén</th><th scope="col">Líneas</th><th scope="col">Uds.</th>
          <th scope="col">Solicitud de traslado</th><th scope="col">En ST</th><th scope="col">Trasladadas</th><th scope="col">Traslado</th>
          <th scope="col">Estado RMT</th><th scope="col">Cajas del albarán</th>
        </tr>
      </thead>
      <tbody>
        {entradas.map((e, i) => (
          <tr key={`${e.DocumentNumber}-${e.WarehouseCode ?? i}`}>
            <th scope="row">{e.DocumentNumber}</th>
            <td>{fecha(e.PostingDate)}</td>
            <td>{e.WarehouseCode}</td>
            <td>{entero(e.lineas)}</td>
            <td>{entero(e.unidades)}</td>
            <td>{e.solicitudes || '—'}</td>
            <td>{entero(e.enSolicitud)}</td>
            <td className={(e.almacenadas ?? 0) > 0 ? estilos.bien : ''}>{entero(e.almacenadas)}</td>
            <td>{fecha(e.traslado)}</td>
            <td>{nombreRmt(e.rmt)} <small className={estilos.suave}>{fecha(e.rmtFecha)}</small></td>
            <td>{entero(e.cajas)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TablaCajas({ cajas }: { cajas: CajaPedidoCompra[] | null }) {
  if (!cajas) return <Cargando />;
  if (!cajas.length) return <p className={estilos.vacio}>El proveedor no ha cargado el packing de este pedido.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Caja</th><th scope="col">SSCC</th><th scope="col">Embalaje</th><th scope="col">Uds.</th><th scope="col">Refs.</th>
          <th scope="col">Peso</th><th scope="col">Albarán</th><th scope="col">ST</th><th scope="col">Traslado</th><th scope="col">Dónde está</th>
        </tr>
      </thead>
      <tbody>
        {cajas.map((k) => (
          <tr key={k.PackCode}>
            <th scope="row">{k.NumCaja ?? '—'}</th>
            <td>{k.SSCC}</td>
            <td>{k.TipoEmbalaje}</td>
            <td>{entero(k.unidades)}</td>
            <td>{entero(k.referencias)}</td>
            <td>{entero(k.peso)}</td>
            <td>{k.AlbaranEntrada ?? '—'}</td>
            <td>{k.SolicitudTraslado ?? '—'}</td>
            <td>{k.Traslado ?? '—'}</td>
            <td>{k.ApuntaA ?? k.AlmacenActual ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
