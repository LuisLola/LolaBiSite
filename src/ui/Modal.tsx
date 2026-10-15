import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import estilos from './Modal.module.css';
import { cx } from './cx';

/**
 * 'normal' son 720px y 'estrecho' 520px: un formulario.
 *
 * 'pantalla' es casi toda la ventana (3vh 3vw), para lo que lleva dentro un
 * iframe: un informe de Power BI o la app de gestion de proyectos. Es la misma
 * medida que ya usa PortalEnModal, que es como se abre la Work-App en la home
 * de la intranet.
 */
export type AnchoModal = 'normal' | 'estrecho' | 'pantalla';

export interface ModalProps {
  titulo: string;
  subtitulo?: string;
  ancho?: AnchoModal;
  alCerrar: () => void;
  pie?: ReactNode;
  children: ReactNode;
}

export function Modal({ titulo, subtitulo, ancho = 'normal', alCerrar, pie, children }: ModalProps) {
  const dialogo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') alCerrar();
    };
    document.addEventListener('keydown', alPulsar);
    dialogo.current?.focus();
    return () => document.removeEventListener('keydown', alPulsar);
  }, [alCerrar]);

  // Al body: dentro del web part el modal quedaria por debajo del cromo de
  // SharePoint. El envoltorio lleva portalBiTokens para no perder las variables
  // del tema; no pinta fondo porque no tiene tamano.
  return createPortal(
    <div className="portalBiTokens">
      <div
        className={estilos.fondo}
        role="presentation"
        onMouseDown={(evento) => {
          if (evento.target === evento.currentTarget) alCerrar();
        }}
      >
        <div
          className={cx(estilos.dialogo, ancho !== 'normal' && estilos[ancho])}
          role="dialog"
          aria-modal="true"
          aria-label={titulo}
          tabIndex={-1}
          ref={dialogo}
        >
          <div className={estilos.cabecera}>
            <div>
              <h2 className={estilos.titulo}>{titulo}</h2>
              {subtitulo ? <p className={estilos.subtitulo}>{subtitulo}</p> : null}
            </div>
            <button type="button" className={estilos.cerrar} onClick={alCerrar} aria-label="Cerrar">
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>
          {/*
            El envoltorio existe siempre, aunque solo haga algo en 'pantalla':
            ahi es quien estira el iframe hasta el pie. En los otros anchos es
            un div sin estilo y no cambia nada.
          */}
          <div className={estilos.cuerpo}>{children}</div>
          {pie ? <div className={estilos.pie}>{pie}</div> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
