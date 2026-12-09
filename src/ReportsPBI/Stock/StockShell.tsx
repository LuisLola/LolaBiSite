/* Marco de las vistas de Stock: la navegación entre ellas, sacada del catálogo (modelo «stock»). */
import { Home } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { CATALOGO_REACT } from '../../catalogo/catalogoReact';
import { iconoDe } from '../../catalogo/iconos';
import { useAccesoReact, usePuedeAbrir } from '../../catalogo/useAccesoReact';
import estilos from '../SgiRetail/ReportShell.module.css';
import propios from './Stock.module.css';
import { Leopardo } from '../../ui/MarcaLC';

const VISTAS = CATALOGO_REACT.filter((e) => e.modelo === 'stock');

export function StockShell({ ruta, children }: { ruta: string; children: ReactNode }) {
  const acceso = useAccesoReact(ruta);
  const puedeAbrir = usePuedeAbrir();
  const visibles = VISTAS.filter((v) => puedeAbrir(v.ruta));

  return (
    <div className={`${estilos.raiz} portalBiRaiz`}>
      <aside className={estilos.lateral} aria-label="Navegación de stock">
        <Link to="/" className={estilos.marca} aria-label="Volver al Portal BI"><Leopardo className={estilos.marcaLeopardo} /></Link>
        <Link to="/" className={estilos.botonMenu} aria-label="Volver al Portal BI" title="Volver al portal">
          <Home size={20} aria-hidden="true" />
        </Link>
        <nav className={estilos.navegacion} aria-label="Visualizaciones de stock">
          {visibles.map((v) => {
            const Icono = iconoDe(v.icono);
            return (
              <NavLink key={v.id} to={v.ruta} className={({ isActive }) => `${estilos.enlace} ${isActive ? estilos.enlaceActivo : ''}`} title={v.titulo} aria-label={v.titulo}>
                <Icono size={20} strokeWidth={1.8} aria-hidden="true" />
                <span>{v.titulo}</span>
              </NavLink>
            );
          })}
        </nav>
        <span className={estilos.lateralEtiqueta}>Stock</span>
      </aside>
      <div className={estilos.contenido}>
        {acceso.cargando ? <p className={propios.cargando}>Comprobando acceso…</p> : null}
        {!acceso.cargando && !acceso.permitido ? <div className={propios.error}>No tienes acceso a este panel.</div> : null}
        {!acceso.cargando && acceso.permitido ? children : null}
      </div>
    </div>
  );
}
