import type { GrupoSP, MiembroGrupo, Persona, UsuarioActual } from '../../domain/acceso';

/**
 * De donde sale la identidad y los grupos del usuario.
 *
 * Fase 1: IdentidadSimulada, sin red.
 * Fase 2: IdentidadSharePoint, con los grupos del sitio del portal.
 *
 * Ningun componente sabe cual de las dos esta puesta.
 */
export interface ProveedorIdentidad {
  readonly nombre: string;
  /** Quien esta mirando y a que grupos pertenece. */
  getUsuarioActual(): Promise<UsuarioActual>;
  /** Administracion: buscar los grupos del sitio del portal. */
  buscarGrupos(consulta: string): Promise<GrupoSP[]>;
  /** Administracion: quien esta dentro de un grupo. */
  getMiembros(grupoId: string): Promise<MiembroGrupo[]>;
  /**
   * Administracion: buscar personas del directorio para asignar responsables.
   * Con la consulta vacia devuelve un primer listado con el que arrancar.
   */
  buscarPersonas(consulta: string): Promise<Persona[]>;

  /** Fase 1: lista de usuarios de prueba. Vacio o ausente en produccion. */
  usuariosDePrueba?(): UsuarioActual[];
  /** Fase 1: cambiar de usuario de prueba. */
  cambiarUsuario?(id: string): void;
  /** Fase 1: avisa cuando cambia el usuario de prueba. */
  alCambiar?(escucha: () => void): () => void;
}
