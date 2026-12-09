import { BarChart3, Home, PackageSearch, SlidersHorizontal, Smartphone, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useAccesoReact, usePuedeAbrir } from '../../catalogo/useAccesoReact';
import type { TipoPanelRetail } from './accesoRetail';
import { AbrirFiltrosRetail } from './contextoFiltros';
import { PanelFiltrosRetail, useNumeroFiltrosRetail } from './BarraFiltrosRetail';
import type { MetadatosDesempeno } from './sgiretailDashboard';
import { Buscador360 } from '../Vista360/Buscador360';
import estilos from './ReportShell.module.css';
import { Leopardo } from '../../ui/MarcaLC';

export type { TipoPanelRetail } from './accesoRetail';

const PANELES: Array<{ tipo: TipoPanelRetail; titulo: string; ruta: string; Icono: typeof BarChart3 }> = [
  { tipo: 'desempeno', titulo: 'Desempeño de ventas', ruta: '/desempeno-ventas', Icono: BarChart3 },
  { tipo: 'catalogo', titulo: 'Ranking de producto', ruta: '/catalogo-temporada', Icono: PackageSearch },
  { tipo: 'movil', titulo: 'Retail móvil', ruta: '/retail-movil', Icono: Smartphone },
];

/** Acceso por el catálogo del portal (catalogo/catalogoReact.ts), no por el de Power BI. */
export function useSgiRetailPageAccess(tipo: TipoPanelRetail) {
  return useAccesoReact(PANELES.find((p) => p.tipo === tipo)?.ruta ?? '');
}

const ENFOCABLES = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Estado del cajón lateral de filtros: mientras está abierto bloquea el scroll
 * de la página, atrapa el foco dentro, se cierra con Escape y, al cerrarse,
 * devuelve el foco al botón que lo abrió. Lo usan los marcos de Retail y B2B.
 */
export function useCajonFiltros() {
  const [abierto, setAbierto] = useState(false);
  const abrir = useCallback(() => setAbierto(true), []);
  const botonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!abierto) return undefined;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const enfocarMenu = window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>(ENFOCABLES)?.focus();
    });
    const manejarTeclado = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        setAbierto(false);
        return;
      }
      if (evento.key !== 'Tab' || !menuRef.current) return;
      const elementos = Array.from(menuRef.current.querySelectorAll<HTMLElement>(ENFOCABLES));
      if (!elementos.length) {
        evento.preventDefault();
        return;
      }
      const primero = elementos[0]!;
      const ultimo = elementos[elementos.length - 1]!;
      if (evento.shiftKey && document.activeElement === primero) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primero.focus();
      }
    };
    window.addEventListener('keydown', manejarTeclado);
    const boton = botonRef.current;
    return () => {
      window.cancelAnimationFrame(enfocarMenu);
      window.removeEventListener('keydown', manejarTeclado);
      document.body.style.overflow = overflowAnterior;
      boton?.focus();
    };
  }, [abierto]);

  return { abierto, setAbierto, abrir, botonRef, menuRef };
}

/**
 * Marco común de los paneles de Retail. Con `metadatos` (aunque aún sea null)
 * muestra el botón y el panel lateral de filtros compartidos.
 */
export function SgiRetailShell({
  children,
  metadatos,
}: {
  children: ReactNode;
  metadatos?: MetadatosDesempeno | null;
}) {
  const conFiltros = metadatos !== undefined;
  const filtrosActivos = useNumeroFiltrosRetail(metadatos ?? null);
  const { abierto: filtrosAbiertos, setAbierto: setFiltrosAbiertos, abrir: abrirFiltros, botonRef: botonFiltrosRef, menuRef: menuFiltrosRef } = useCajonFiltros();
  const puedeAbrir = usePuedeAbrir();
  const visibles = PANELES.filter((configuracion) => puedeAbrir(configuracion.ruta));

  return (
    <div className={`${estilos.raiz} portalBiRaiz`}>
      <aside className={estilos.lateral} aria-label="Navegación de Retail">
        <Link to="/" className={estilos.marca} aria-label="Volver al Portal BI"><Leopardo className={estilos.marcaLeopardo} /></Link>
        <Link to="/" className={estilos.botonMenu} aria-label="Volver al Portal BI" title="Volver al portal">
          <Home size={20} aria-hidden="true" />
        </Link>
        {conFiltros ? (
          <button
            ref={botonFiltrosRef}
            type="button"
            className={`${estilos.botonFiltros} ${filtrosAbiertos ? estilos.botonFiltrosActivo : ''}`}
            aria-label="Abrir los filtros de Retail"
            aria-expanded={filtrosAbiertos}
            aria-controls="sgiretail-menu-filtros"
            title="Filtros"
            onClick={() => setFiltrosAbiertos((abierto) => !abierto)}
          >
            <SlidersHorizontal size={20} aria-hidden="true" />
            {filtrosActivos > 0 ? <span className={estilos.contadorFiltros}>{filtrosActivos}</span> : null}
          </button>
        ) : null}
        <nav className={estilos.navegacion} aria-label="Visualizaciones de Retail">
          {visibles.map(({ tipo, titulo, ruta, Icono }) => (
            <NavLink key={tipo} to={ruta} className={({ isActive }) => `${estilos.enlace} ${isActive ? estilos.enlaceActivo : ''}`} title={titulo} aria-label={titulo}>
              <Icono size={20} strokeWidth={1.8} aria-hidden="true" />
              <span>{titulo}</span>
            </NavLink>
          ))}
        </nav>
        <span className={estilos.lateralEtiqueta}>RETAIL</span>
      </aside>
      <div className={estilos.contenido}>
        <Buscador360 ambito="retail" />
        <AbrirFiltrosRetail.Provider value={conFiltros ? abrirFiltros : undefined}>{children}</AbrirFiltrosRetail.Provider>
      </div>
      {filtrosAbiertos && conFiltros ? (
        <>
          <button
            type="button"
            className={estilos.fondoFiltros}
            aria-label="Cerrar filtros"
            onClick={() => setFiltrosAbiertos(false)}
          />
          <aside
            ref={menuFiltrosRef}
            id="sgiretail-menu-filtros"
            className={estilos.menuFiltros}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sgiretail-menu-filtros-titulo"
          >
            <header className={estilos.menuFiltrosCabecera}>
              <div>
                <h2 id="sgiretail-menu-filtros-titulo">Filtros de Retail</h2>
                <p>Comunes a todos los paneles</p>
              </div>
              <button type="button" className={estilos.cerrarFiltros} aria-label="Cerrar filtros" onClick={() => setFiltrosAbiertos(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <div className={estilos.menuFiltrosContenido}><PanelFiltrosRetail metadatos={metadatos ?? null} /></div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
