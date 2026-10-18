import type { Departamento, Panel, PanelInput } from '../domain/types';

/** Un area del organigrama, para el selector del formulario. */
export interface AreaDisponible {
  /** Clave con la que se guarda. En Dataverse, el GUID de dig_area. */
  id: string;
  nombre: string;
  /** El departamento del que cuelga. Solo para enseñarlo al elegir. */
  departamento: string;
}

/**
 * Única puerta de acceso a los datos. Los componentes no saben si detrás hay un
 * Excel o una lista de SharePoint.
 */
export interface PanelRepository {
  getPaneles(): Promise<Panel[]>;
  getDepartamentos(): Promise<Departamento[]>;
  createPanel(p: PanelInput): Promise<Panel>;
  updatePanel(id: string, p: Partial<PanelInput>): Promise<Panel>;
  /** Borrado lógico: Estado = "Retirado". */
  deletePanel(id: string): Promise<void>;

  /** Etiqueta para la interfaz ("Excel local", "Lista de SharePoint"). */
  readonly nombre: string;
  /**
   * false cuando el catalogo se mantiene fuera del portal (Dataverse, que se
   * edita en su propia app). Administracion esconde entonces sus botones de
   * escritura en vez de ofrecerlos y fallar al pulsarlos.
   */
  readonly admiteEscritura: boolean;
  /** Fase 1: sustituye el conjunto entero (importar Excel). Opcional. */
  reemplazarTodo?(paneles: readonly Panel[]): Promise<Panel[]>;
  /** Fase 1: descarta los cambios locales y vuelve al fichero. Opcional. */
  restablecer?(): Promise<Panel[]>;
  /**
   * Areas entre las que elegir al dar de alta. Solo la tiene el origen que
   * guarda el area como enlace (Dataverse); con la lista de SharePoint el
   * formulario sigue pidiendo el departamento como texto.
   */
  getAreas?(): Promise<AreaDisponible[]>;
}

export type { Departamento, Panel, PanelInput };
