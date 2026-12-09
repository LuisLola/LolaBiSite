/*
 * Piezas de las vistas 360: cada bloque pide lo suyo y, si su modelo falla,
 * enseña su error sin tumbar el resto.
 */
import { ArrowUpRight, ImageOff, RefreshCw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAcceso } from '../../hooks/useAcceso';
import { usePuedeAbrir } from '../../catalogo/useAccesoReact';
import { mensajeDe } from '../Stock/ComunStock';
import { evolTexto, type PuntoSemana } from './vista360';
import estilos from './Vista360.module.css';

/** Estado de una petición: null mientras carga. */
export type Carga<T> = { datos: T | null; error: string | null };

/**
 * Pide en cuanto cambian las dependencias y descarta lo que llega tarde.
 * `pedir` null: aún no se puede pedir (faltan metadatos).
 */
export function useCarga<T>(pedir: (() => Promise<T>) | null, deps: unknown[]): Carga<T> {
  const [estado, setEstado] = useState<Carga<T>>({ datos: null, error: null });
  useEffect(() => {
    if (!pedir) return undefined;
    let vivo = true;
    setEstado({ datos: null, error: null });
    pedir()
      .then((datos) => { if (vivo) setEstado({ datos, error: null }); })
      .catch((e: unknown) => { if (vivo) setEstado({ datos: null, error: mensajeDe(e, 'No se pudo consultar.') }); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return estado;
}

/** ¿Puede abrir la vista 360 de un ámbito? La abre quien abre alguno de sus paneles. */
export function useAccesoAmbito(rutas: string[]): { cargando: boolean; permitido: boolean } {
  const { cargando } = useAcceso();
  const puedeAbrir = usePuedeAbrir();
  return { cargando, permitido: rutas.some(puedeAbrir) };
}

export function Cargando({ texto = 'Consultando…' }: { texto?: string }) {
  return <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> {texto}</p>;
}

/**
 * Un bloque de la vista: título, de dónde sale el dato y su contenido. Con
 * `carga`, se encarga de «consultando…» y del error; `children` recibe los datos.
 */
export function Bloque<T>({ titulo, fuente, acciones, carga, vacio, children, ancho = 'normal', id }: {
  titulo: string;
  /** El modelo y el informe del que sale: ayuda a entender un error o una cifra. */
  fuente?: string;
  acciones?: ReactNode;
  carga?: Carga<T>;
  /** Si devuelve true con los datos cargados, se enseña «sin datos» en vez del contenido. */
  vacio?: (datos: T) => boolean;
  children: (datos: T) => ReactNode;
  ancho?: 'normal' | 'doble' | 'completo';
  id?: string;
}) {
  const clase = `${estilos.bloque} ${ancho === 'doble' ? estilos.bloqueDoble : ancho === 'completo' ? estilos.bloqueCompleto : ''}`;
  let cuerpo: ReactNode;
  if (!carga) cuerpo = children(undefined as T);
  else if (carga.error) cuerpo = <p className={estilos.error} role="alert">{carga.error}</p>;
  else if (carga.datos === null) cuerpo = <Cargando />;
  else if (vacio?.(carga.datos)) cuerpo = <p className={estilos.vacio}>Sin datos para esta búsqueda.</p>;
  else cuerpo = children(carga.datos);
  return (
    <section className={clase} aria-label={titulo} id={id}>
      <header className={estilos.bloqueCabecera}>
        <div>
          <h2>{titulo}</h2>
          {fuente ? <span className={estilos.fuente}>{fuente}</span> : null}
        </div>
        {acciones ? <div className={estilos.acciones}>{acciones}</div> : null}
      </header>
      <div className={estilos.bloqueCuerpo}>{cuerpo}</div>
    </section>
  );
}

export type Tono = 'positivo' | 'negativo' | 'neutro';

export function tonoDe(v: number | null | undefined, inverso = false): Tono {
  if (v === null || v === undefined || !Number.isFinite(v) || Math.abs(v) < 0.0005) return 'neutro';
  return (v > 0) !== inverso ? 'positivo' : 'negativo';
}

/** Una cifra con su etiqueta y, debajo, el detalle (o la evolución con su color). */
export function Cifra({ etiqueta, valor, detalle, evol, inverso = false, destacada = false, titulo }: {
  etiqueta: string;
  valor: ReactNode;
  detalle?: ReactNode;
  evol?: number | null;
  inverso?: boolean;
  destacada?: boolean;
  titulo?: string;
}) {
  return (
    <div className={`${estilos.cifra} ${destacada ? estilos.cifraDestacada : ''}`} title={titulo}>
      <span className={estilos.cifraEtiqueta}>{etiqueta}</span>
      <strong className={estilos.cifraValor}>{valor}</strong>
      {evol !== undefined ? <Evol valor={evol} inverso={inverso} sufijo="vs año ant." /> : null}
      {detalle ? <span className={estilos.cifraDetalle}>{detalle}</span> : null}
    </div>
  );
}

export function Evol({ valor, inverso = false, sufijo }: { valor: number | null | undefined; inverso?: boolean; sufijo?: string }) {
  const tono = tonoDe(valor, inverso);
  return (
    <span className={`${estilos.evol} ${estilos[`tono_${tono}`]}`}>
      {evolTexto(valor)}{sufijo && valor !== null && valor !== undefined ? <span className={estilos.evolSufijo}> {sufijo}</span> : null}
    </span>
  );
}

export function Foto({ src, alt, grande = false }: { src: string | null | undefined; alt: string; grande?: boolean }) {
  const [fallida, setFallida] = useState(false);
  return (
    <div className={`${estilos.foto} ${grande ? estilos.fotoGrande : ''}`}>
      {src && !fallida
        ? <img src={src} alt={alt} loading="lazy" onError={() => setFallida(true)} />
        : <ImageOff size={grande ? 32 : 18} strokeWidth={1.4} aria-label="Sin imagen" />}
    </div>
  );
}

/** Enlace a un informe completo: antes de ir, deja puesto el filtro (`alAbrir`). */
export function EnlaceInforme({ a, alAbrir, children }: { a: string; alAbrir?: () => void; children: ReactNode }) {
  const navegar = useNavigate();
  return (
    <button type="button" className={estilos.enlace} onClick={() => { alAbrir?.(); navegar(a); }}>
      {children}
      <ArrowUpRight size={14} aria-hidden="true" />
    </button>
  );
}

export function Cabecera360({ ambito, tipo, titulo, subtitulo, foto, chips, enlaces, volver }: {
  ambito: string;
  tipo: string;
  titulo: ReactNode;
  subtitulo?: ReactNode;
  foto?: ReactNode;
  chips?: ReactNode;
  enlaces?: ReactNode;
  volver?: string;
}) {
  return (
    <header className={estilos.cabecera}>
      {foto}
      <div className={estilos.cabeceraTexto}>
        <span className={estilos.antetitulo}>{ambito} · Vista 360 · {tipo}</span>
        <h1>{titulo}</h1>
        {subtitulo ? <p className={estilos.subtitulo}>{subtitulo}</p> : null}
        {chips ? <div className={estilos.chips}>{chips}</div> : null}
      </div>
      {enlaces || volver ? (
        <nav className={estilos.enlaces} aria-label="Informes completos">
          {enlaces ? <span className={estilos.enlacesTitulo}>Ver en el informe completo</span> : null}
          {enlaces}
          {volver ? <Link to={volver} className={estilos.volver}>Volver al panel</Link> : null}
        </nav>
      ) : null}
    </header>
  );
}

export function Chip({ children, titulo }: { children: ReactNode; titulo?: string }) {
  return <span className={estilos.chip} title={titulo}>{children}</span>;
}

/** Barra apilada (100 %) con su leyenda: tramos de un total. */
export function BarraApilada({ tramos, formato }: {
  tramos: Array<{ clave: string; etiqueta: string; valor: number }>;
  formato: (v: number) => string;
}) {
  const total = tramos.reduce((s, t) => s + Math.max(0, t.valor), 0);
  return (
    <div className={estilos.apilada}>
      <div className={estilos.apiladaPista} role="img" aria-label={tramos.map((t) => `${t.etiqueta}: ${formato(t.valor)}`).join(', ')}>
        {total > 0 ? tramos.map((t) => (
          t.valor > 0 ? <span key={`${t.clave}-${t.etiqueta}`} className={`${estilos.tramo} ${estilos[`tramo_${t.clave}`] ?? ''}`} style={{ width: `${(t.valor / total) * 100}%` }} /> : null
        )) : null}
      </div>
      <ul className={estilos.leyenda}>
        {tramos.map((t) => (
          <li key={`${t.clave}-${t.etiqueta}`}>
            <span className={`${estilos.muestra} ${estilos[`tramo_${t.clave}`] ?? ''}`} aria-hidden="true" />
            <span>{t.etiqueta}</span>
            <strong>{formato(t.valor)}</strong>
            <span className={estilos.suave}>{total > 0 ? `${Math.round((Math.max(0, t.valor) / total) * 100)} %` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Una fila con barra proporcional (ranking corto). */
export function FilaRanking({ etiqueta, detalle, valor, maximo, cifra, extra, alPulsar }: {
  etiqueta: ReactNode;
  detalle?: ReactNode;
  valor: number;
  maximo: number;
  cifra: ReactNode;
  extra?: ReactNode;
  alPulsar?: () => void;
}) {
  const ancho = maximo > 0 ? Math.max(0, Math.min(1, valor / maximo)) * 100 : 0;
  const cuerpo = (
    <>
      <span className={estilos.rankingTexto}>
        <span className={estilos.rankingEtiqueta}>{etiqueta}</span>
        {detalle ? <span className={estilos.rankingDetalle}>{detalle}</span> : null}
      </span>
      <span className={estilos.rankingPista}><span className={estilos.rankingValor} style={{ width: `${ancho}%` }} /></span>
      <span className={estilos.rankingCifra}>{cifra}</span>
      <span className={estilos.rankingExtra}>{extra}</span>
    </>
  );
  return alPulsar
    ? <button type="button" className={`${estilos.ranking} ${estilos.rankingBoton}`} onClick={alPulsar}>{cuerpo}</button>
    : <div className={estilos.ranking}>{cuerpo}</div>;
}

/** Venta por semana: este año (línea) contra el anterior (línea discontinua). */
export function GraficoSemanas({ puntos, formato }: { puntos: PuntoSemana[]; formato: (v: number) => string }) {
  const ancho = 640;
  const alto = 150;
  const margen = { izq: 8, der: 8, arr: 10, aba: 22 };
  const maximo = Math.max(1, ...puntos.flatMap((p) => [p.actual, p.anterior]));
  const x = (i: number) => margen.izq + (puntos.length > 1 ? (i / (puntos.length - 1)) * (ancho - margen.izq - margen.der) : 0);
  const y = (v: number) => margen.arr + (1 - v / maximo) * (alto - margen.arr - margen.aba);
  const linea = (clave: 'actual' | 'anterior') => puntos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[clave]).toFixed(1)}`).join(' ');
  const total = (clave: 'actual' | 'anterior') => puntos.reduce((s, p) => s + p[clave], 0);
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const marcas = puntos
    .map((p, i) => ({ i, mes: Number(p.semana.slice(5, 7)), dia: Number(p.semana.slice(8, 10)) }))
    .filter((m) => m.dia <= 7);
  return (
    <figure className={estilos.grafico}>
      <svg viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={`Venta semanal: ${formato(total('actual'))} este año frente a ${formato(total('anterior'))} el anterior`}>
        <line x1={margen.izq} x2={ancho - margen.der} y1={alto - margen.aba} y2={alto - margen.aba} className={estilos.ejeGrafico} />
        {marcas.map((m) => (
          <text key={m.i} x={x(m.i)} y={alto - 6} className={estilos.textoGrafico} textAnchor="middle">{meses[m.mes - 1]}</text>
        ))}
        <path d={linea('anterior')} className={estilos.lineaAnterior} />
        <path d={linea('actual')} className={estilos.lineaActual} />
      </svg>
      <figcaption className={estilos.leyendaGrafico}>
        <span><span className={`${estilos.muestraLinea} ${estilos.muestraActual}`} aria-hidden="true" />Este año · {formato(total('actual'))}</span>
        <span><span className={`${estilos.muestraLinea} ${estilos.muestraAnterior}`} aria-hidden="true" />Año anterior · {formato(total('anterior'))}</span>
      </figcaption>
    </figure>
  );
}

export function EstadoPagina({ children }: { children: ReactNode }) {
  return <div className={estilos.estado}>{children}</div>;
}

export { estilos as estilos360 };
