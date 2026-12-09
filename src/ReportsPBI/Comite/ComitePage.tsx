/*
 * Comité de dirección (/comite): el informe de comité que antes vivía en Power
 * BI, con valores de todos los modelos. Cinco páginas con una fecha de corte
 * común; página, fecha y temporada viajan en la URL (?pagina=&fecha=&temporada=)
 * para poder compartir el enlace tal cual.
 */
import { Briefcase, Calculator, Home, Landmark, RotateCcw, Store, type LucideIcon } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import shell from '../SgiRetail/ReportShell.module.css';
import { fechaCortePorDefecto, fechaLarga } from './comite';
import { PaginaCancelaciones } from './PaginaCancelaciones';
import { PaginaComprobaciones, PaginaFinanzas } from './PaginaFinanzas';
import { PaginaMultimarca, useTemporadaB2B } from './PaginaMultimarca';
import { PaginaRetail } from './PaginaRetail';
import estilos from './Comite.module.css';
import { Leopardo } from '../../ui/MarcaLC';

type ClavePagina = 'retail' | 'multimarca' | 'cancelaciones' | 'finanzas' | 'comprobaciones';

const PAGINAS: { clave: ClavePagina; titulo: string; corto: string; icono: LucideIcon }[] = [
  { clave: 'retail', titulo: 'Ventas retail y online', corto: 'Retail y online', icono: Store },
  { clave: 'multimarca', titulo: 'Ventas multimarca', corto: 'Multimarca', icono: Briefcase },
  { clave: 'cancelaciones', titulo: 'Cancelaciones y devoluciones multimarca', corto: 'Cancelaciones', icono: RotateCcw },
  { clave: 'finanzas', titulo: 'Performance finanzas', corto: 'Finanzas', icono: Landmark },
  { clave: 'comprobaciones', titulo: 'Comprobaciones', corto: 'Comprobaciones', icono: Calculator },
];

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/u;

export function ComitePage() {
  const [params, setParams] = useSearchParams();
  const pagina = PAGINAS.find((p) => p.clave === params.get('pagina')) ?? PAGINAS[0]!;
  const fechaParam = params.get('fecha') ?? '';
  const fecha = FECHA_ISO.test(fechaParam) ? fechaParam : fechaCortePorDefecto();
  const { md: mdB2B, error: errorB2B } = useTemporadaB2B();
  const temporadaParam = params.get('temporada') ?? '';
  const temporada = mdB2B?.temporadas.some((t) => t.codigo === temporadaParam) ? temporadaParam : (mdB2B?.temporadaActual ?? '');
  const comparada = mdB2B?.temporadas.find((t) => t.codigo === temporada)?.comparar ?? null;
  const usaTemporada = pagina.clave === 'multimarca' || pagina.clave === 'cancelaciones';

  const cambiar = (clave: string, valor: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set(clave, valor);
        return n;
      },
      { replace: clave !== 'pagina' },
    );
  const enlace = (clave: ClavePagina) => {
    const n = new URLSearchParams(params);
    n.set('pagina', clave);
    return `/comite?${n.toString()}`;
  };

  return (
    <div className={`${shell.raiz} portalBiRaiz`}>
      <aside className={shell.lateral} aria-label="Navegación del comité">
        <Link to="/" className={shell.marca} aria-label="Volver al Portal BI"><Leopardo className={shell.marcaLeopardo} /></Link>
        <Link to="/" className={shell.botonMenu} aria-label="Volver al Portal BI" title="Volver al portal">
          <Home size={20} aria-hidden="true" />
        </Link>
        <nav className={shell.navegacion} aria-label="Páginas del comité">
          {PAGINAS.map((p) => {
            const Icono = p.icono;
            return (
              <Link
                key={p.clave}
                to={enlace(p.clave)}
                className={`${shell.enlace} ${p.clave === pagina.clave ? shell.enlaceActivo : ''}`}
                title={p.titulo}
                aria-label={p.titulo}
                aria-current={p.clave === pagina.clave ? 'page' : undefined}
              >
                <Icono size={20} strokeWidth={1.8} aria-hidden="true" />
                <span>{p.titulo}</span>
              </Link>
            );
          })}
        </nav>
        <span className={shell.lateralEtiqueta}>Comité</span>
      </aside>
      <div className={shell.contenido}>
        <main className={estilos.contenido}>
          <header className={estilos.cabecera}>
            <div className={estilos.cabeceraFila}>
              <div>
                <span className={estilos.antetitulo}>Comité de dirección</span>
                <h1>{pagina.titulo}</h1>
              </div>
              <div className={estilos.fechaCorte}>
                {usaTemporada && mdB2B ? (
                  <label>
                    Temporada{' '}
                    <select className={estilos.selector} value={temporada} onChange={(e) => cambiar('temporada', e.target.value)}>
                      {mdB2B.temporadas.slice(0, 8).map((t) => (
                        <option key={t.codigo} value={t.codigo}>{t.codigo}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <span>
                  a <strong>{fechaLarga(fecha)}</strong>
                </span>
                <input
                  type="date"
                  aria-label="Fecha de corte"
                  value={fecha}
                  max={fechaCortePorDefecto(new Date(Date.now() + 86_400_000))}
                  onChange={(e) => FECHA_ISO.test(e.target.value) && cambiar('fecha', e.target.value)}
                />
              </div>
            </div>
            <nav className={estilos.pestanas} aria-label="Páginas del comité">
              {PAGINAS.map((p) => (
                <Link key={p.clave} to={enlace(p.clave)} className={`${estilos.pestana} ${p.clave === pagina.clave ? estilos.pestanaActiva : ''}`} aria-current={p.clave === pagina.clave ? 'page' : undefined}>
                  {p.corto}
                </Link>
              ))}
            </nav>
          </header>
          {pagina.clave === 'retail' ? <PaginaRetail key={fecha} fecha={fecha} /> : null}
          {usaTemporada && errorB2B ? <p className={estilos.error}>{errorB2B}</p> : null}
          {usaTemporada && !mdB2B && !errorB2B ? <p className={estilos.cargando}>Cargando…</p> : null}
          {pagina.clave === 'multimarca' && mdB2B && temporada ? <PaginaMultimarca fecha={fecha} temporada={temporada} md={mdB2B} /> : null}
          {pagina.clave === 'cancelaciones' && mdB2B && temporada ? <PaginaCancelaciones temporada={temporada} comparada={comparada} /> : null}
          {pagina.clave === 'finanzas' ? <PaginaFinanzas fecha={fecha} /> : null}
          {pagina.clave === 'comprobaciones' ? <PaginaComprobaciones fecha={fecha} /> : null}
        </main>
      </div>
    </div>
  );
}
