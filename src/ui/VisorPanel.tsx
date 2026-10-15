/*
 * El informe se abre AQUI DENTRO, no en una pestaña nueva.
 *
 * Antes cada sitio que enseñaba un panel (portada, area, tabla, buscador,
 * administracion) escribia su propio <a target="_blank">. Cinco sitios, cinco
 * formas de salir del portal. Ahora todos llaman a abrirPanel() y el modal es
 * uno solo.
 *
 * La ruta /panel/:id sigue existiendo: es el enlace que se pega en un correo.
 */
import { ArrowUpRight } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { urlDirectaEfectiva, urlIframe } from '../domain/panelUrls';
import type { Panel } from '../domain/types';
import { useRecientes } from '../hooks/useRecientes';
import { Modal } from './Modal';
import estilos from './VisorPanel.module.css';

interface Visor {
  /** Abre el informe en el modal y lo apunta en "los ultimos que has abierto". */
  abrirPanel: (panel: Panel) => void;
}

const Contexto = createContext<Visor | null>(null);

export function VisorPanelProvider({ children }: { children: ReactNode }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const { registrar } = useRecientes();

  const abrirPanel = useCallback(
    (elegido: Panel) => {
      registrar(elegido.id);
      setPanel(elegido);
    },
    [registrar],
  );

  const valor = useMemo<Visor>(() => ({ abrirPanel }), [abrirPanel]);

  return (
    <Contexto.Provider value={valor}>
      {children}
      {panel ? (
        <Modal
          titulo={panel.nombre}
          subtitulo={panel.descripcion ?? panel.departamento}
          ancho="pantalla"
          alCerrar={() => setPanel(null)}
          pie={
            /*
             * La salida de emergencia. La incrustacion pide inicio de sesion de
             * Microsoft y a veces el marco sale en blanco: sin este enlace, el
             * informe se vuelve inalcanzable desde el portal.
             */
            <>
              <span className={estilos.nota}>
                Si el marco sale en blanco, es que la incrustación pide iniciar sesión.
              </span>
              <a
                className={estilos.enlace}
                href={urlDirectaEfectiva(panel)}
                target="_blank"
                rel="noreferrer"
              >
                Abrir en Power BI
                <ArrowUpRight size={14} strokeWidth={1.75} />
              </a>
            </>
          }
        >
          <iframe className={estilos.marco} title={panel.nombre} src={urlIframe(panel)} allowFullScreen />
        </Modal>
      ) : null}
    </Contexto.Provider>
  );
}

export function useVisorPanel(): Visor {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error('Falta <VisorPanelProvider> por encima de este componente');
  return contexto;
}
