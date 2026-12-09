import { CalendarClock, CalendarRange, CalendarCheck, Home, Medal, ReceiptText, PieChart, SlidersHorizontal, TriangleAlert, Truck, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAccesoReact, usePuedeAbrir } from '../../catalogo/useAccesoReact';
import { useCajonFiltros } from '../SgiRetail/ReportShell';
import estilos from '../SgiRetail/ReportShell.module.css';
import { RUTAS_B2B, type TipoPanelB2B } from './accesoB2B';
import { PanelFiltrosB2B } from './BarraFiltrosB2B';
import type { MetadatosB2B } from './clienteB2B';
import { AbrirFiltrosB2B } from './contextoB2B';
import { filtrosActivosB2B, useFiltrosB2B } from './filtrosB2B';
import { Buscador360 } from '../Vista360/Buscador360';
import { Leopardo } from '../../ui/MarcaLC';

const ICONOS: Record<TipoPanelB2B, typeof Medal> = {
  ranking: Medal,
  analisis: CalendarRange,
  servicio: Truck,
  prevision: CalendarClock,
  incidencias: TriangleAlert,
  motivos: PieChart,
  documentos: ReceiptText,
  planServicio: CalendarCheck,
};

/** Vistas B2B ya migradas, en el orden del menú. */
const PANELES = RUTAS_B2B.map((r) => ({ ...r, Icono: ICONOS[r.tipo] }));

/** Acceso por el catálogo del portal (catalogo/catalogoReact.ts), no por el de Power BI. */
export function useB2BPageAccess(tipo: TipoPanelB2B) {
  return useAccesoReact(RUTAS_B2B.find((r) => r.tipo === tipo)?.ruta ?? '');
}

/** Marco común de los paneles B2B: navegación y cajón de filtros compartidos. */
export function B2BShell({ children, metadatos }: { children: ReactNode; metadatos?: MetadatosB2B | null }) {
  const conFiltros = metadatos !== undefined;
  const { filtros } = useFiltrosB2B();
  const activos = filtrosActivosB2B(filtros, metadatos ?? null).length;
  const { abierto, setAbierto, abrir, botonRef, menuRef } = useCajonFiltros();
  const puedeAbrir = usePuedeAbrir();
  const visibles = PANELES.filter((p) => puedeAbrir(p.ruta));

  return (
    <div className={`${estilos.raiz} portalBiRaiz`}>
      <aside className={estilos.lateral} aria-label="Navegación de B2B">
        <Link to="/" className={estilos.marca} aria-label="Volver al Portal BI"><Leopardo className={estilos.marcaLeopardo} /></Link>
        <Link to="/" className={estilos.botonMenu} aria-label="Volver al Portal BI" title="Volver al portal">
          <Home size={20} aria-hidden="true" />
        </Link>
        {conFiltros ? (
          <button
            ref={botonRef}
            type="button"
            className={`${estilos.botonFiltros} ${abierto ? estilos.botonFiltrosActivo : ''}`}
            aria-label="Abrir los filtros de B2B"
            aria-expanded={abierto}
            aria-controls="b2b-menu-filtros"
            title="Filtros"
            onClick={() => setAbierto((valor) => !valor)}
          >
            <SlidersHorizontal size={20} aria-hidden="true" />
            {activos > 0 ? <span className={estilos.contadorFiltros}>{activos}</span> : null}
          </button>
        ) : null}
        <nav className={estilos.navegacion} aria-label="Visualizaciones de B2B">
          {visibles.map(({ tipo, titulo, ruta, Icono }) => (
            <NavLink key={tipo} to={ruta} className={({ isActive }) => `${estilos.enlace} ${isActive ? estilos.enlaceActivo : ''}`} title={titulo} aria-label={titulo}>
              <Icono size={20} strokeWidth={1.8} aria-hidden="true" />
              <span>{titulo}</span>
            </NavLink>
          ))}
        </nav>
        <span className={estilos.lateralEtiqueta}>B2B</span>
      </aside>
      <div className={estilos.contenido}>
        <Buscador360 ambito="b2b" />
        <AbrirFiltrosB2B.Provider value={conFiltros ? abrir : undefined}>{children}</AbrirFiltrosB2B.Provider>
      </div>
      {abierto && conFiltros ? (
        <>
          <button type="button" className={estilos.fondoFiltros} aria-label="Cerrar filtros" onClick={() => setAbierto(false)} />
          <aside
            ref={menuRef}
            id="b2b-menu-filtros"
            className={estilos.menuFiltros}
            role="dialog"
            aria-modal="true"
            aria-labelledby="b2b-menu-filtros-titulo"
          >
            <header className={estilos.menuFiltrosCabecera}>
              <div>
                <h2 id="b2b-menu-filtros-titulo">Filtros de B2B</h2>
                <p>Comunes a todos los paneles B2B</p>
              </div>
              <button type="button" className={estilos.cerrarFiltros} aria-label="Cerrar filtros" onClick={() => setAbierto(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <div className={estilos.menuFiltrosContenido}><PanelFiltrosB2B metadatos={metadatos ?? null} /></div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
