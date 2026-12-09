/*
 * Piezas comunes de las vistas de logística: la cabecera con el periodo, la
 * barra de filtros (compartida: los filtros viven en sessionStorage y valen
 * para las tres vistas), los avisos, los bloques y el logo del transportista.
 */
import { ChevronDown, RefreshCw, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CabeceraFija } from '../../ui/CabeceraFija';
import { SelectorMultiple } from '../SgiRetail/BarraFiltrosRetail';
import barra from '../SgiRetail/BarraFiltrosRetail.module.css';
import { useTransport, type ClaveFiltroTransport, type FiltrosConsultaTransport, type MetadatosTransport } from './clienteTransport';
import {
  FILTROS_LISTA,
  PERIODOS,
  PLURALES,
  SIN_VALOR,
  useFiltrosTransport,
  type PeriodoTransport,
} from './filtrosTransport';
import { fecha, fechaHora, nombrePais } from './formatoTransport';
import { inicialesTransportista, logoDe } from './logosTransportista';
import estilos from './Transport.module.css';
import { TransportShell } from './TransportShell';

export const ETIQUETAS_FILTRO: Record<ClaveFiltroTransport, string> = {
  estado: 'Estado',
  segmento: 'Segmento',
  transportista: 'Transportista',
  pais: 'País destino',
  origen: 'Origen del picking',
};

export function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

/** Los metadatos del modelo, una vez por sesión (el cliente los guarda). */
export function useMetadatosTransport(activo: boolean) {
  const api = useTransport();
  const [metadatos, setMetadatos] = useState<MetadatosTransport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!activo) return undefined;
    let vivo = true;
    void api.metadatos().then((r) => { if (vivo) setMetadatos(r); }).catch((e: unknown) => {
      if (vivo) setError(mensajeDe(e, 'No se pudo leer el modelo de transportes.'));
    });
    return () => { vivo = false; };
  }, [api, activo]);
  return { metadatos, error };
}

/** Mientras se comprueba el permiso, o si no lo hay. Devuelve null si se puede pasar. */
export function PuertaTransport({ cargando, permitido }: { cargando: boolean; permitido: boolean }) {
  if (cargando) {
    return <TransportShell><div className={estilos.estado}><span className={estilos.spinner} aria-hidden="true" />Comprobando acceso…</div></TransportShell>;
  }
  if (!permitido) {
    return <TransportShell><div className={estilos.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></TransportShell>;
  }
  return null;
}

export function Aviso({ titulo, mensaje, tono = 'error' }: { titulo: string; mensaje: ReactNode; tono?: 'error' | 'nota' }) {
  return (
    <div className={tono === 'error' ? estilos.error : estilos.avisoNota} role={tono === 'error' ? 'alert' : 'note'}>
      <strong>{titulo}</strong>
      <p>{mensaje}</p>
    </div>
  );
}

export function Bloque({ titulo, detalle, acciones, children, clase }: { titulo: string; detalle?: ReactNode; acciones?: ReactNode; children: ReactNode; clase?: string }) {
  return (
    <section className={`${estilos.bloque} ${clase ?? ''}`}>
      <header>
        <div className={estilos.bloqueTitulo}>
          <h2>{titulo}</h2>
          {detalle ? <span>{detalle}</span> : null}
        </div>
        {acciones ? <div className={estilos.bloqueAcciones}>{acciones}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function SinDatos({ filas, texto = 'Sin envíos con estos filtros.' }: { filas: unknown[] | null | undefined; texto?: string }) {
  return <p className={estilos.vacio}>{filas ? texto : 'Cargando…'}</p>;
}

export function CampoFecha({ rotulo, valor, min, max, alCambiar }: { rotulo: string; valor: string; min?: string; max?: string; alCambiar: (v: string) => void }) {
  return (
    <label className={barra.campo}>
      <span className={barra.rotulo}>{rotulo}</span>
      <span className={`${barra.control} ${barra.controlActivo}`}>
        <input type="date" value={valor} min={min || undefined} max={max || undefined} onChange={(e) => { if (e.target.value) alCambiar(e.target.value); }} aria-label={rotulo} />
      </span>
    </label>
  );
}

/**
 * La cabecera fija de una vista: antetítulo, título, el periodo consultado y
 * la barra de filtros. `ocultar` quita filtros que no tienen sentido en la
 * vista (p. ej. el transportista en la que compara transportistas).
 */
export function CabeceraTransport({
  titulo, periodo, cargando, metadatos, consulta, ocultar = [], avisos,
}: {
  titulo: string;
  /** La frase del periodo («Envíos lanzados del … al …»). */
  periodo: ReactNode;
  cargando: boolean;
  metadatos: MetadatosTransport | null;
  /** La consulta tal como la ve la barra (el periodo sin desplazar). */
  consulta: FiltrosConsultaTransport;
  ocultar?: ClaveFiltroTransport[];
  avisos?: ReactNode;
}) {
  const { filtros, cambiar, cambiarValores, quitarFiltros } = useFiltrosTransport();
  const refresco = metadatos?.salud.ultimoRefresco?.endTime;
  const visibles = FILTROS_LISTA.filter((c) => !ocultar.includes(c));
  const hayFiltros = visibles.some((c) => consulta.valores[c]?.length);
  return (
    <CabeceraFija>
      <header className={estilos.cabecera}>
        <div>
          <span className={estilos.antetitulo}>Logística · Transportes</span>
          <h1>{titulo}</h1>
        </div>
        <div className={estilos.periodo}>
          <strong>{periodo}</strong>
          <span>
            {cargando ? <><RefreshCw size={13} className={estilos.girando} aria-hidden="true" /> Consultando… · </> : null}
            {refresco ? `Datos actualizados el ${fechaHora(refresco)}` : 'B2B y B2C · todos los transportistas'}
          </span>
        </div>
      </header>
      {avisos}
      <section className={barra.barra} aria-label="Filtros de transportes">
        <div className={barra.filaControles}>
          <label className={barra.campo}>
            <span className={barra.rotulo}>Periodo (lanzamiento)</span>
            <span className={`${barra.control} ${filtros.periodo !== 'ultimos2Meses' ? barra.controlActivo : ''}`}>
              <select
                value={filtros.periodo}
                onChange={(evento) => cambiar({ periodo: evento.target.value as PeriodoTransport, desde: consulta.desde, hasta: consulta.hasta })}
                aria-label="Periodo"
              >
                {PERIODOS.map((p) => <option key={p.valor} value={p.valor}>{p.etiqueta}</option>)}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </span>
          </label>
          {filtros.periodo === 'personalizado' ? (
            <>
              <CampoFecha rotulo="Desde" valor={consulta.desde} min={metadatos?.fechaMinima} max={consulta.hasta} alCambiar={(v) => cambiar({ desde: v })} />
              <CampoFecha rotulo="Hasta" valor={consulta.hasta} min={consulta.desde} alCambiar={(v) => cambiar({ hasta: v })} />
            </>
          ) : null}
          {visibles.map((clave) => {
            const opciones = metadatos?.opcionesFiltros[clave];
            if (!metadatos?.filtros[clave] || !opciones) return null;
            const textos = opciones.map((o) => (o === '' ? SIN_VALOR[clave] : clave === 'pais' ? `${o} · ${nombrePais(o)}` : o));
            const aTexto = new Map(opciones.map((o, i) => [o, textos[i]!]));
            const aValor = new Map(opciones.map((o, i) => [textos[i]!, o]));
            return (
              <SelectorMultiple
                key={clave}
                rotulo={ETIQUETAS_FILTRO[clave]}
                plural={PLURALES[clave]}
                opciones={textos}
                marcados={(filtros.valores[clave] ?? []).map((v) => aTexto.get(v) ?? v)}
                onChange={(marcados) => cambiarValores(clave, marcados.map((t) => aValor.get(t) ?? t))}
                buscar={opciones.length > 12}
              />
            );
          })}
          {hayFiltros ? (
            <button type="button" className={estilos.botonSecundario} onClick={quitarFiltros}>
              <X size={14} aria-hidden="true" /> Quitar filtros
            </button>
          ) : null}
        </div>
      </section>
    </CabeceraFija>
  );
}

/** «Envíos lanzados del 08/10/2026 al 08/12/2026». */
export function textoPeriodo(c: Pick<FiltrosConsultaTransport, 'desde' | 'hasta'>, que = 'Envíos lanzados'): string {
  return `${que} del ${fecha(c.desde)} al ${fecha(c.hasta)}`;
}

/**
 * El logo del transportista (los PNG del informe de Power BI) o, si no lo hay,
 * un sello con sus iniciales. Siempre con el nombre al lado o en `title`.
 */
export function LogoTransportista({ nombre, tamano = 'normal', conNombre = false }: { nombre: string | null | undefined; tamano?: 'pequeno' | 'normal' | 'grande'; conNombre?: boolean }) {
  const logo = logoDe(nombre);
  const texto = String(nombre ?? '').trim() || '(Sin transportista)';
  const clase = `${estilos.logo} ${estilos[`logo_${tamano}`] ?? ''}`;
  return (
    <span className={estilos.logoTransportista} title={texto}>
      <span className={clase}>
        {logo ? <img src={logo.src} alt={conNombre ? '' : logo.nombre} loading="lazy" /> : <span className={estilos.logoIniciales} aria-hidden={conNombre}>{inicialesTransportista(nombre)}</span>}
      </span>
      {conNombre ? <span className={estilos.logoNombre}>{texto}</span> : null}
    </span>
  );
}
