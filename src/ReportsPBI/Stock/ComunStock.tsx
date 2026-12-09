/* Piezas comunes de las vistas de Stock. */
import { ImageOff, RefreshCw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import { useStock, type ClaveFiltroStock, type MetadatosStock } from './clienteStock';
import { euros, unidadesCortas } from './analisisStock';
import estilos from './Stock.module.css';

export function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error && error.message ? error.message : defecto;
}

/** Los metadatos del modelo (una petición compartida por todas las vistas). */
export function useMetadatosStock(): { md: MetadatosStock | null; error: string | null } {
  const api = useStock();
  const [md, setMd] = useState<MetadatosStock | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void api.metadatos()
      .then((m) => { if (vivo) setMd(m); })
      .catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo leer el modelo de stock.')); });
    return () => { vivo = false; };
  }, [api]);
  return { md, error };
}

/**
 * Pide en cuanto cambian las dependencias y descarta lo que llega tarde.
 * `null` mientras carga; el error, aparte.
 */
export function useConsulta<T>(pedir: (() => Promise<T>) | null, deps: unknown[]): { datos: T | null; error: string | null } {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!pedir) return undefined;
    let vivo = true;
    setDatos(null);
    setError(null);
    pedir()
      .then((d) => { if (vivo) setDatos(d); })
      .catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar el stock.')); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { datos, error };
}

// ------------------------------------------------------------ filtros (URL)

/** Filtros de producto en la URL: parámetro → clave de la API. */
export const PARAMETROS_PRODUCTO: { param: string; clave: ClaveFiltroStock; etiqueta: string; todas: string }[] = [
  { param: 'temporada', clave: 'temporada', etiqueta: 'Temporada', todas: 'Todas' },
  { param: 'marca', clave: 'marca', etiqueta: 'Marca', todas: 'Todas' },
  { param: 'familia', clave: 'familiaAgregada', etiqueta: 'Familia', todas: 'Todas' },
];

export function filtrosProducto(params: URLSearchParams): Partial<Record<ClaveFiltroStock, string[]>> {
  const salida: Partial<Record<ClaveFiltroStock, string[]>> = {};
  for (const p of PARAMETROS_PRODUCTO) {
    const v = params.get(p.param);
    if (v) salida[p.clave] = [v];
  }
  return salida;
}

export function cambiarParametro(params: URLSearchParams, setParams: SetURLSearchParams, nombre: string, valor: string | null): void {
  const nuevo = new URLSearchParams(params);
  if (valor) nuevo.set(nombre, valor);
  else nuevo.delete(nombre);
  setParams(nuevo, { replace: true });
}

export function Selector({ etiqueta, valor, opciones, todas = 'Todas', alCambiar, nombres }: {
  etiqueta: string;
  valor: string;
  opciones: string[];
  todas?: string;
  alCambiar: (v: string) => void;
  nombres?: (v: string) => string;
}) {
  return (
    <label className={estilos.selector}>
      <span>{etiqueta}</span>
      <select value={valor} onChange={(e) => alCambiar(e.target.value)}>
        <option value="">{todas}</option>
        {opciones.map((o) => <option key={o} value={o}>{nombres ? nombres(o) : o || '(en blanco)'}</option>)}
      </select>
    </label>
  );
}

/** Los selectores de producto (temporada, marca, familia) leyendo y escribiendo la URL. */
export function FiltrosProducto({ md, params, setParams, temporadas }: { md: MetadatosStock | null; params: URLSearchParams; setParams: SetURLSearchParams; temporadas?: string[] }) {
  return (
    <>
      {PARAMETROS_PRODUCTO.map((p) => {
        let opciones = md?.opcionesFiltros[p.clave] ?? [];
        if (p.clave === 'temporada') opciones = (temporadas ?? opciones).filter((t) => t !== '000');
        return (
          <Selector
            key={p.param}
            etiqueta={p.etiqueta}
            valor={params.get(p.param) ?? ''}
            opciones={opciones.filter(Boolean)}
            todas={p.todas}
            alCambiar={(v) => cambiarParametro(params, setParams, p.param, v)}
            nombres={p.clave === 'temporada' && md ? (t) => (t === md.temporadaActual ? `${t} · en curso` : t) : undefined}
          />
        );
      })}
    </>
  );
}

// ------------------------------------------------------------------- piezas

export function Cargando({ texto = 'Consultando…' }: { texto?: string }) {
  return <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> {texto}</p>;
}

export function Tarjeta({ etiqueta, valor, detalle, principal = false, titulo }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode; principal?: boolean; titulo?: string }) {
  return (
    <div className={`${estilos.tarjeta} ${principal ? estilos.tarjetaPrincipal : ''}`} title={titulo}>
      <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
      <strong>{valor ?? '…'}</strong>
      {detalle ? <span className={estilos.tarjetaDetalle}>{detalle}</span> : null}
    </div>
  );
}

export function Panel({ titulo, subtitulo, acciones, children, id }: { titulo: string; subtitulo?: ReactNode; acciones?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className={estilos.panel} aria-label={titulo} id={id}>
      <header className={estilos.panelCabecera}>
        <div>
          <h2>{titulo}</h2>
          {subtitulo ? <span>{subtitulo}</span> : null}
        </div>
        {acciones}
      </header>
      <div className={estilos.panelCuerpo}>{children}</div>
    </section>
  );
}

export function Conmutador<T extends string>({ valor, opciones, alCambiar, etiqueta }: { valor: T; opciones: { id: T; etiqueta: string }[]; alCambiar: (v: T) => void; etiqueta: string }) {
  return (
    <div className={estilos.segmentado} role="group" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.id} type="button" aria-pressed={valor === o.id} className={valor === o.id ? estilos.segmentoActivo : ''} onClick={() => alCambiar(o.id)}>
          {o.etiqueta}
        </button>
      ))}
    </div>
  );
}

/**
 * Una barra horizontal con su etiqueta y su cifra. `parte` (0–1 de `valor`)
 * pinta dentro otra barra más oscura: p. ej. lo que está en tienda.
 */
export function FilaBarra({ etiqueta, valor, maximo, cifra, detalle, parte, alPulsar, activa = false, titulo }: {
  etiqueta: ReactNode;
  valor: number;
  maximo: number;
  cifra: ReactNode;
  detalle?: ReactNode;
  parte?: number | null;
  alPulsar?: () => void;
  activa?: boolean;
  titulo?: string;
}) {
  const ancho = maximo > 0 ? Math.max(0, Math.min(1, valor / maximo)) * 100 : 0;
  const cuerpo = (
    <>
      <span className={estilos.barraEtiqueta}>{etiqueta}</span>
      <span className={estilos.barraPista}>
        <span className={estilos.barraValor} style={{ width: `${ancho}%` }}>
          {parte !== undefined && parte !== null ? <span className={estilos.barraParte} style={{ width: `${Math.max(0, Math.min(1, parte)) * 100}%` }} /> : null}
        </span>
      </span>
      <span className={estilos.barraCifra}>{cifra}</span>
      <span className={estilos.barraDetalle}>{detalle}</span>
    </>
  );
  return alPulsar ? (
    <button type="button" className={`${estilos.filaBarra} ${estilos.filaBarraBoton} ${activa ? estilos.filaBarraActiva : ''}`} onClick={alPulsar} aria-expanded={activa} title={titulo}>
      {cuerpo}
    </button>
  ) : (
    <div className={estilos.filaBarra} title={titulo}>{cuerpo}</div>
  );
}

/** La foto del modelo (del servidor de imágenes interno); si no carga, un hueco. */
export function Foto({ src, alt }: { src: string | null | undefined; alt: string }) {
  const [fallida, setFallida] = useState(false);
  return (
    <div className={estilos.foto}>
      {src && !fallida
        ? <img src={src} alt={alt} loading="lazy" onError={() => setFallida(true)} />
        : <ImageOff size={22} strokeWidth={1.4} aria-label="Sin imagen" />}
    </div>
  );
}

export function TarjetaModelo({ modelo, children }: {
  modelo: { Referencia_modelo: string; Codigo_de_color: string; descripcion: string | null; descripcionColor: string | null; familia: string | null; temporada: string | null; imagen: string | null; pvp: number | null };
  children?: ReactNode;
}) {
  const nombre = modelo.descripcion || modelo.familia || modelo.Referencia_modelo;
  return (
    <article className={estilos.modelo}>
      <Foto src={modelo.imagen} alt={`${nombre} ${modelo.descripcionColor ?? ''}`} />
      <div className={estilos.modeloTexto}>
        <h3 title={nombre}>{nombre}</h3>
        <span className={estilos.suave}>{modelo.Referencia_modelo} · {modelo.descripcionColor ?? modelo.Codigo_de_color}</span>
        <span className={estilos.suave}>{[modelo.temporada, modelo.familia, modelo.pvp ? `${modelo.pvp.toLocaleString('es-ES')} €` : null].filter(Boolean).join(' · ')}</span>
        {children}
      </div>
    </article>
  );
}

export function CifrasModelo({ unidades, valor }: { unidades: number; valor: number }) {
  return (
    <span className={estilos.modeloCifras}>
      <strong>{unidadesCortas(unidades)} uds</strong> · {euros(valor)}
    </span>
  );
}
