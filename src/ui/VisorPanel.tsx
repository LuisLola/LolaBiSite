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
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { urlIframe } from '../domain/panelUrls';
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
          /*
           * Sin pie y sin enlace a Power BI: los informes se ven aqui dentro y
           * solo aqui. Si el marco sale en blanco es que falta iniciar sesion
           * de Microsoft, y eso lo pide el propio iframe; mandar a la gente a
           * Power BI no lo arregla, solo la saca del portal.
           */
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
