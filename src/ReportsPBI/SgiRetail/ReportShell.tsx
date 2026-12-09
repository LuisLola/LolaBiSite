import { ArrowLeftRight, BarChart3, Home, PackageSearch, SlidersHorizontal, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { usePanelesVisibles } from '../../src/hooks/useAcceso';
import estilos from './ReportShell.module.css';

export type TipoPanelRetail = 'desempeno' | 'catalogo' | 'comparacion' | 'movil';

const PANELES = [
  {
    tipo: 'desempeno' as const,
    titulo: 'Desempeño de ventas',
    ruta: '/desempeno-ventas',
    alias: ['desempeno de ventas'],
    Icono: BarChart3,
  },
  {
    tipo: 'catalogo' as const,
    titulo: 'Catálogo por temporada',
    ruta: '/catalogo-temporada',
    alias: ['ranking por temporada', 'catalogo por temporada', 'catalogo de productos'],
    Icono: PackageSearch,
  },
  {
    tipo: 'comparacion' as const,
    titulo: 'Comparación de temporadas',
    ruta: '/comparacion-temporadas',
    alias: ['comparacion temporada seleccionada', 'comparacion entre temporadas'],
    Icono: ArrowLeftRight,
  },
  {
    tipo: 'movil' as const,
    titulo: 'Retail móvil',
    ruta: '/retail-movil',
    alias: ['desempeno de ventas'],
    Icono: Smartphone,
  },
];

function sinAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function useSgiRetailPageAccess(tipo: TipoPanelRetail) {
  const { paneles, cargando } = usePanelesVisibles();
  const configuracion = PANELES.find((panel) => panel.tipo === tipo)!;
  const panel = paneles.find((visible) => {
    const nombre = sinAcentos(visible.nombre);
    return configuracion.alias.some((alias) => nombre.includes(alias));
  });
  return { cargando, permitido: Boolean(panel), panel };
}

export function SgiRetailShell({
  children,
  filtros,
  filtrosActivos = 0,
}: {
  children: ReactNode;
  filtros?: ReactNode;
  filtrosActivos?: number;
}) {
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const botonFiltrosRef = useRef<HTMLButtonElement>(null);
  const menuFiltrosRef = useRef<HTMLElement>(null);
  const { paneles } = usePanelesVisibles();
  const visibles = PANELES.filter((configuracion) =>
    paneles.some((panel) => {
      const nombre = sinAcentos(panel.nombre);
      return configuracion.alias.some((alias) => nombre.includes(alias));
    }),
  );

  useEffect(() => {
    if (!filtrosAbiertos) return undefined;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const enfocarMenu = window.requestAnimationFrame(() => {
      menuFiltrosRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )?.focus();
    });
    const manejarTeclado = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        setFiltrosAbiertos(false);
        return;
      }
      if (evento.key !== 'Tab' || !menuFiltrosRef.current) return;
      const elementos = Array.from(menuFiltrosRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ));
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
    return () => {
      window.cancelAnimationFrame(enfocarMenu);
      window.removeEventListener('keydown', manejarTeclado);
      document.body.style.overflow = overflowAnterior;
      botonFiltrosRef.current?.focus();
    };
  }, [filtrosAbiertos]);

  return (
    <div className={`${estilos.raiz} portalBiRaiz`}>
      <aside className={estilos.lateral} aria-label="Navegación de Retail">
        <Link to="/" className={estilos.marca} aria-label="Volver al Portal BI">LC</Link>
        <Link to="/" className={estilos.botonMenu} aria-label="Volver al Portal BI" title="Volver al portal">
          <Home size={20} aria-hidden="true" />
        </Link>
        {filtros ? (
          <button
            ref={botonFiltrosRef}
            type="button"
            className={`${estilos.botonFiltros} ${filtrosAbiertos ? estilos.botonFiltrosActivo : ''}`}
            aria-label="Abrir filtros del panel"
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
      <div className={estilos.contenido}>{children}</div>
      {filtrosAbiertos && filtros ? (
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
                <h2 id="sgiretail-menu-filtros-titulo">Filtros</h2>
                <p>Desempeño de ventas</p>
              </div>
              <button type="button" className={estilos.cerrarFiltros} aria-label="Cerrar filtros" onClick={() => setFiltrosAbiertos(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <div className={estilos.menuFiltrosContenido}>{filtros}</div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
