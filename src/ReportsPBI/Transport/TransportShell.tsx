import { Home, Medal, Timer, Truck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAccesoReact, usePuedeAbrir } from '../../catalogo/useAccesoReact';
import estilos from '../SgiRetail/ReportShell.module.css';
import { RUTAS_TRANSPORT, type TipoPanelTransport } from './accesoTransport';
import { Leopardo } from '../../ui/MarcaLC';

const ICONOS: Record<TipoPanelTransport, typeof Truck> = {
  seguimiento: Truck,
  tiempos: Timer,
  transportistas: Medal,
};

/** Acceso por el catálogo del portal (catalogo/catalogoReact.ts), no por el de Power BI. */
export function useTransportPageAccess(tipo: TipoPanelTransport) {
  return useAccesoReact(RUTAS_TRANSPORT.find((r) => r.tipo === tipo)?.ruta ?? '');
}

/** Marco de los paneles de logística: la navegación entre sus vistas. */
export function TransportShell({ children }: { children: ReactNode }) {
  const puedeAbrir = usePuedeAbrir();
  const visibles = RUTAS_TRANSPORT.filter((r) => puedeAbrir(r.ruta));

  return (
    <div className={`${estilos.raiz} portalBiRaiz`}>
      <aside className={estilos.lateral} aria-label="Navegación de logística">
        <Link to="/" className={estilos.marca} aria-label="Volver al Portal BI"><Leopardo className={estilos.marcaLeopardo} /></Link>
        <Link to="/" className={estilos.botonMenu} aria-label="Volver al Portal BI" title="Volver al portal">
          <Home size={20} aria-hidden="true" />
        </Link>
        <nav className={estilos.navegacion} aria-label="Visualizaciones de logística">
          {visibles.map(({ tipo, titulo, ruta }) => {
            const Icono = ICONOS[tipo];
            return (
              <NavLink key={tipo} to={ruta} className={({ isActive }) => `${estilos.enlace} ${isActive ? estilos.enlaceActivo : ''}`} title={titulo} aria-label={titulo}>
                <Icono size={20} strokeWidth={1.8} aria-hidden="true" />
                <span>{titulo}</span>
              </NavLink>
            );
          })}
        </nav>
        <span className={estilos.lateralEtiqueta}>Logística</span>
      </aside>
      <div className={estilos.contenido}>{children}</div>
    </div>
  );
}
