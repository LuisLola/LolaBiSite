import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useConfiguracion } from '../app/configuracion';
import { AREAS, CATALOGO_REACT, puedeVerPanelReact } from '../catalogo/catalogoReact';
import { useAcceso } from '../hooks/useAcceso';
import { CommandPalette } from '../pages/Buscador/CommandPalette';
import { Select } from '../ui/Campos';
import { cx } from '../ui/cx';
import { SIN_LOGO } from '../tema/tema';
import { useTema } from '../tema/TemaProvider';
import estilos from './Layout.module.css';
import { MenuSitio } from './MenuSitio';
import { LogoLC } from '../ui/MarcaLC';

function claseNav({ isActive }: { isActive: boolean }) {
  return cx(estilos.enlaceNav, isActive && estilos.enlaceNavActivo);
}

/** Dos iniciales del nombre, para el circulo de la barra. */
function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return '?';
  const primera = palabras[0]![0] ?? '';
  const ultima = palabras.length > 1 ? (palabras[palabras.length - 1]![0] ?? '') : '';
  return (primera + ultima).toUpperCase();
}

export function Layout() {
  const { titulo, mostrarAdministracion, origenDatos } = useConfiguracion();
  const { usuario, usuariosDePrueba, cambiarUsuario, esAdministrador } = useAcceso();
  const { tokens } = useTema();
  const logo = tokens.logo;
  const [buscadorAbierto, setBuscadorAbierto] = useState(false);
  const location = useLocation();
  // Una entrada por área del catálogo React: lleva a su primer panel visible.
  const areas = AREAS.map((area) => ({
    ...area,
    entradas: CATALOGO_REACT.filter((e) => e.area === area.id && puedeVerPanelReact(e, usuario)),
  })).filter((a) => a.entradas.length > 0);

  useEffect(() => {
    const alPulsar = (evento: KeyboardEvent) => {
      if ((evento.metaKey || evento.ctrlKey) && evento.key.toLowerCase() === 'k') {
        evento.preventDefault();
        setBuscadorAbierto(true);
      }
    };
    document.addEventListener('keydown', alPulsar);
    return () => document.removeEventListener('keydown', alPulsar);
  }, []);

  return (
    <div className={cx(estilos.raiz, 'portalBiRaiz')}>
      <header className={estilos.barra}>
        <div className={estilos.barraInterior}>
          <NavLink to="/" className={estilos.marca}>
            {logo === SIN_LOGO ? (
              <LogoLC className={estilos.logoPropio} />
            ) : (
              // El valor ya viene saneado a url("https://…") por sanearTema.
              <span
                className={estilos.logo}
                style={{ backgroundImage: logo }}
                role="img"
                aria-label="Lola Casademunt"
              />
            )}
            <span className={estilos.marcaNombre}>{titulo}</span>
          </NavLink>

          {/*
            Los dos nombres de administracion son los de las propias pantallas,
            no "Administración": el que entra sabe si viene a tocar informes o a
            mirar quien ve que, y no tiene que abrir un cajon para averiguarlo.
          */}
          <nav className={estilos.navegacion} aria-label="Secciones">
            <NavLink to="/" className={claseNav} end>
              Inicio
            </NavLink>
            {areas.map((area) => (
              <NavLink
                key={area.id}
                to={area.entradas[0]!.ruta}
                className={() => claseNav({ isActive: area.entradas.some((e) => location.pathname === e.ruta) })}
                title={area.lema}
              >
                {area.nombre}
              </NavLink>
            ))}
            {mostrarAdministracion && esAdministrador ? (
              <>
                <span className={estilos.separadorNav} aria-hidden="true" />
                <NavLink to="/admin" className={claseNav} end>
                  Informes
                </NavLink>
                <NavLink to="/admin/accesos" className={claseNav}>
                  Quién ve qué
                </NavLink>
              </>
            ) : null}
          </nav>

          <div className={estilos.derecha}>
            <button type="button" className={estilos.atajo} onClick={() => setBuscadorAbierto(true)} aria-label="Buscar un informe" title="Buscar un informe (Ctrl K)">
              <Search size={16} aria-hidden="true" />
              <span className={estilos.atajoTexto}>Buscar</span>
              <span className={estilos.atajoTecla}>Ctrl K</span>
            </button>

            {usuariosDePrueba.length > 0 ? (
              <div className={estilos.selectorUsuario}>
                <Select
                  aria-label="Ver el portal como"
                  value={usuario?.id ?? ''}
                  onChange={(evento) => cambiarUsuario(evento.target.value)}
                  title="Solo en local: cambia de usuario de prueba. En la intranet mandan los grupos de SharePoint reales."
                >
                  {usuariosDePrueba.map((candidato) => (
                    <option key={candidato.id} value={candidato.id}>
                      Ver como: {candidato.nombre}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}

            {usuario ? (
              <span className={estilos.usuario} title={usuario.nombre}>
                <span className={estilos.usuarioIniciales} aria-hidden="true">
                  {iniciales(usuario.nombre)}
                </span>
                <span className={estilos.usuarioNombre}>{usuario.nombre}</span>
              </span>
            ) : null}

            {esAdministrador ? <MenuSitio /> : null}
          </div>
        </div>
      </header>

      <main className={estilos.contenido}>
        <Outlet />
      </main>

      <footer className={estilos.pieSitio}>
        <span>Portal BI · Lola Casademunt · Origen de datos: {origenDatos}</span>
        <span>
          Los paneles del portal leen los modelos de Power BI a través de la API del portal.
        </span>
      </footer>

      {buscadorAbierto ? <CommandPalette alCerrar={() => setBuscadorAbierto(false)} /> : null}
    </div>
  );
}
