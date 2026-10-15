import type { Panel } from '../domain/types';
import { useVisorPanel } from '../ui/VisorPanel';
import estilos from './ListaPaneles.module.css';

export interface ListaPanelesProps {
  paneles: readonly Panel[];
  /** Texto cuando no hay nada que listar. */
  vacio?: string;
  /** Muestra el departamento a la derecha (para listas mezcladas). */
  mostrarDepartamento?: boolean;
}

/**
 * Lista compacta de paneles. Recibe solo lo que quien mira puede ver: el
 * filtrado por equipo se hace antes, en los hooks de acceso.
 */
export function ListaPaneles({
  paneles,
  vacio = 'Todavía no hay paneles aquí.',
  mostrarDepartamento,
}: ListaPanelesProps) {
  const { abrirPanel } = useVisorPanel();

  if (paneles.length === 0) return <p className={estilos.vacio}>{vacio}</p>;

  return (
    <ul className={estilos.lista}>
      {paneles.map((panel) => (
        <li key={panel.id} className={estilos.fila}>
          <button
            type="button"
            className={estilos.enlace}
            onClick={() => abrirPanel(panel)}
            title={panel.descripcion ?? panel.nombre}
          >
            {panel.nombre}
          </button>
          {mostrarDepartamento ? <span className={estilos.meta}>{panel.departamento}</span> : null}
        </li>
      ))}
    </ul>
  );
}
