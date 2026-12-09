/*
 * Dos rankings lado a lado (temporada A y B), con los grupos abriéndose y
 * cerrándose a la vez en los dos lados. Lo usan el ranking de Retail y el de
 * B2B en el modo «Comparar temporadas».
 */
import { ChevronDown, ChevronRight, Image, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { agruparProductos, type GrupoProductos, type Producto } from '../productosRetail';
import { etiquetaCampo, type CampoModelo } from '../sgiretailDashboard';
import estilos from './ComparacionTemporadasPage.module.css';

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const euros = (valor: number) => `${ENTERO.format(valor)} €`;

export type LadoComparacion<P extends Producto = Producto> = { temporada: string; periodo: string; productos: P[] };

/** Cómo se lee cada producto: la cifra que manda y la secundaria, y la línea bajo el nombre. */
export type Lectura<P extends Producto> = {
  cifra?: (p: P) => { principal: string; secundaria: string };
  detalle?: (p: P) => string;
  /** Para el total de cada lado y de cada grupo (por defecto, las ventas). */
  valor?: (p: P) => number;
  formatoValor?: (v: number) => string;
};

export function ComparacionLadoALado<P extends Producto>({ a, b, dimensiones, cargando, lectura = {} }: {
  a: LadoComparacion<P>;
  b: LadoComparacion<P>;
  dimensiones: CampoModelo[];
  cargando: boolean;
  lectura?: Lectura<P>;
}) {
  const [cerrados, setCerrados] = useState<Set<string>>(() => new Set());
  const gruposA = useMemo(() => agruparProductos(a.productos, dimensiones), [a.productos, dimensiones]);
  const gruposB = useMemo(() => agruparProductos(b.productos, dimensiones), [b.productos, dimensiones]);
  const valor = lectura.valor ?? ((p: P) => p.ventas);
  const totalA = a.productos.reduce((s, p) => s + valor(p), 0);
  const totalB = b.productos.reduce((s, p) => s + valor(p), 0);
  const alternar = (clave: string) => setCerrados((actuales) => {
    const nuevo = new Set(actuales);
    if (nuevo.has(clave)) nuevo.delete(clave);
    else nuevo.add(clave);
    return nuevo;
  });
  const comun = { cerrados, alternar, lectura, valor };
  return (
    <div className={`${estilos.comparacion} ${cargando && (a.productos.length || b.productos.length) ? estilos.atenuado : ''}`} aria-busy={cargando}>
      <PanelTemporada letra="A" lado={a} total={totalA} otro={totalB} grupos={gruposA} cargando={cargando && !a.productos.length} {...comun} />
      <PanelTemporada letra="B" lado={b} total={totalB} grupos={gruposB} cargando={cargando && !b.productos.length} {...comun} />
    </div>
  );
}

type Comun<P extends Producto> = { cerrados: Set<string>; alternar: (clave: string) => void; lectura: Lectura<P>; valor: (p: P) => number };

function PanelTemporada<P extends Producto>({ letra, lado, total, otro, grupos, cargando, ...comun }: Comun<P> & {
  letra: 'A' | 'B';
  lado: LadoComparacion<P>;
  total: number;
  otro?: number;
  grupos: GrupoProductos<P>[];
  cargando: boolean;
}) {
  const diferencia = otro ? total / otro - 1 : null;
  const formato = comun.lectura.formatoValor ?? euros;
  return (
    <section className={estilos.panelTemporada} aria-label={`Temporada ${letra}: ${lado.temporada}`}>
      <header className={`${estilos.cabeceraPanel} ${letra === 'A' ? estilos.panelA : estilos.panelB}`}>
        <div>
          <span className={estilos.letra}>{letra}</span>
          <strong>{lado.temporada || '—'}</strong>
          <small>{lado.periodo}</small>
        </div>
        <div className={estilos.totalPanel}>
          <strong>{formato(total)}</strong>
          {diferencia !== null && Number.isFinite(diferencia) ? (
            <small className={diferencia >= 0 ? estilos.sube : estilos.baja}>
              {diferencia >= 0 ? '+' : '−'}{DECIMAL.format(Math.abs(diferencia) * 100)} % frente a B
            </small>
          ) : <small>de los productos del ranking</small>}
        </div>
      </header>
      <div className={estilos.listaPanel}>
        {cargando ? <div className={estilos.cargando}><RefreshCw size={16} aria-hidden="true" /> Consultando {lado.temporada}…</div> : null}
        {!cargando && !grupos.length ? <div className={estilos.panelVacio}>Sin datos de {lado.temporada} en este periodo con estos filtros.</div> : null}
        {grupos.map((grupo) => <GrupoVista key={grupo.clave} grupo={grupo} prefijo={letra} {...comun} />)}
      </div>
    </section>
  );
}

function GrupoVista<P extends Producto>({ grupo, prefijo, ...comun }: Comun<P> & { grupo: GrupoProductos<P>; prefijo: string }) {
  // El mismo grupo se abre y se cierra a la vez en las dos temporadas.
  const cerrado = comun.cerrados.has(grupo.clave);
  const importe = grupo.productos.reduce((suma, p) => suma + comun.valor(p), 0);
  const formato = comun.lectura.formatoValor ?? euros;
  return (
    <section className={estilos[`nivel${grupo.profundidad + 1}`]}>
      <button type="button" className={estilos.cabeceraGrupo} aria-expanded={!cerrado} onClick={() => comun.alternar(grupo.clave)}>
        {cerrado ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
        <span className={estilos.nivelGrupo}>{etiquetaCampo(grupo.nivel)}</span>
        <strong title={grupo.nombre}>{grupo.nombre}</strong>
        <b>{formato(importe)}</b>
      </button>
      {!cerrado ? (grupo.hijos.length
        ? grupo.hijos.map((hijo) => <GrupoVista key={hijo.clave} grupo={hijo} prefijo={prefijo} {...comun} />)
        : (
          <ol className={estilos.productos}>
            {grupo.productos.map((producto) => <FilaProducto key={`${prefijo}-${producto.codigo}-${producto.puesto}`} producto={producto} lectura={comun.lectura} />)}
          </ol>
        )) : null}
    </section>
  );
}

function FilaProducto<P extends Producto>({ producto, lectura }: { producto: P; lectura: Lectura<P> }) {
  const [imagenFallida, setImagenFallida] = useState(false);
  const cifra = lectura.cifra?.(producto) ?? { principal: euros(producto.ventas), secundaria: `${ENTERO.format(producto.unidades)} uds` };
  const detalle = lectura.detalle?.(producto) ?? `${producto.codigo}${producto.familia ? ` · ${producto.familia}` : ''}`;
  return (
    <li className={estilos.producto}>
      <span className={`${estilos.puesto} ${producto.puesto <= 3 ? estilos.podio : ''}`}>{producto.puesto}</span>
      <div className={estilos.imagen}>
        {producto.imagen && !imagenFallida
          ? <img src={producto.imagen} alt="" loading="lazy" onError={() => setImagenFallida(true)} />
          : <Image size={18} aria-label="Sin imagen" />}
      </div>
      <div className={estilos.detalleProducto}>
        <strong title={producto.nombre}>{producto.nombre}</strong>
        <span>{detalle}</span>
      </div>
      <div className={estilos.cifras}>
        <b>{cifra.principal}</b>
        <span>{cifra.secundaria}</span>
      </div>
    </li>
  );
}
