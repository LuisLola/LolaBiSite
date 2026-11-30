import type { GrupoSP } from '../domain/acceso';

export interface DepartamentoConfig {
  /** Dos letras. */
  iniciales: string;
  /**
   * Fondo del cuadrado de área. Cualquier color CSS válido, pero lo normal es
   * referenciar un token del tema (`var(--acento)`) para que el área siga a los
   * colores corporativos cuando cambien. Ver docs/marca.md.
   */
  color: string;
  /** Texto sobre ese fondo. El acento rosa exige texto oscuro. */
  colorTexto: string;
  descripcion?: string;
  responsable?: string;
  horaActualizacion?: string;
  /**
   * Grupo de SharePoint que da acceso al área. La pertenencia a
   * este grupo es lo único que decide qué ve cada persona.
   *
   * NO poner equipos aqui de relleno. Un area con equipo solo la ven sus
   * miembros (useAcceso.puedeVerDepartamento), asi que un nombre de grupo que
   * no exista en el tenant esconde el area a TODO el mundo: el portal sale con
   * 0 paneles y 0 departamentos, sin ningun error. Los equipos reales se
   * enlazan desde Administracion -> Accesos, que escribe en la lista
   * "Departamentos BI" y manda sobre esto.
   *
   * Para el modo local hay grupos de arranque en
   * src/data/local/DepartamentosLocalRepository.ts, que no viaja a la intranet.
   */
  grupo?: GrupoSP;
}

/**
 * Valores de arranque de cada departamento. Los departamentos NO son una tabla:
 * se derivan de los valores distintos de la columna "Departamento". Esto solo
 * les pone cara y los ata a su equipo y a su área de trabajo.
 *
 * Lo que se edite en Administración → Accesos manda sobre esto.
 *
 * Añadir un departamento nuevo a los datos no rompe nada: cae en
 * DEPARTAMENTO_NEUTRO hasta que alguien lo describa.
 */
export const DEPARTAMENTOS_CONFIG: Record<string, DepartamentoConfig> = {
  /*
   * Los de arriba son los departamentos del organigrama (tabla dig_departamento),
   * que es de donde salen con el origen Dataverse. Vienen en mayusculas porque
   * asi estan escritos ahi.
   */
  MULTIMARCA: {
    iniciales: 'MM',
    color: 'var(--azul)',
    colorTexto: 'var(--primario-texto)',
    descripcion:
      'Canal mayorista y multimarca: servicio de temporada, ranking de producto y plan de servicio B2B.',
    horaActualizacion: '08:30',
  },
  'RETAIL GENERAL': {
    iniciales: 'RG',
    color: 'var(--primario)',
    colorTexto: 'var(--primario-texto)',
    descripcion:
      'Venta en tienda propia: desempeño diario, ranking por temporada y comparativa entre temporadas.',
    horaActualizacion: '08:15',
  },
  'OPERACIONES Y SISTEMAS': {
    iniciales: 'OS',
    color: 'var(--acento)',
    colorTexto: 'var(--texto)',
    descripcion: 'Almacén y transporte: análisis de transportes y previsión de entradas y salidas.',
    horaActualizacion: '07:45',
  },

  /*
   * Los de abajo son los de la lista de SharePoint. Siguen aqui porque el web
   * part puede volver a ese origen con una propiedad; el dia que se retire la
   * lista, se borran.
   */
  'Retail-Online': {
    iniciales: 'RO',
    color: 'var(--primario)',
    colorTexto: 'var(--primario-texto)',
    descripcion:
      'Venta en tienda propia y canal online: desempeño diario, ranking por temporada y comparativa entre temporadas.',
    responsable: 'Dirección de Operaciones',
    horaActualizacion: '08:15',
  },
  Multimarca: {
    iniciales: 'MM',
    // --negativo es el rojo de ERROR: un departamento entero pintado con el
    // decia "algo va mal" cada vez que salia. --azul estaba declarado y sin
    // usar, y es el otro color de MARCA LC.
    color: 'var(--azul)',
    colorTexto: 'var(--primario-texto)',
    descripcion:
      'Canal mayorista y multimarca: servicio de temporada, ranking de producto y plan de servicio B2B.',
    responsable: 'Dirección Comercial',
    horaActualizacion: '08:30',
  },
  Logistica: {
    iniciales: 'LG',
    color: 'var(--acento)',
    colorTexto: 'var(--texto)',
    descripcion:
      'Almacén y transporte: análisis de transportes y previsión de entradas y salidas de almacén.',
    responsable: 'Dirección de Logística',
    horaActualizacion: '07:45',
  },
};

/** Estilo de reserva para cualquier departamento que aparezca sin configurar. */
export const DEPARTAMENTO_NEUTRO: DepartamentoConfig = {
  iniciales: '--',
  color: 'var(--papel)',
  colorTexto: 'var(--texto-secundario)',
};

/** Iniciales de 2 letras a partir del nombre, para departamentos sin config. */
export function inicialesDe(nombre: string): string {
  const limpio = nombre.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim();
  if (!limpio) return DEPARTAMENTO_NEUTRO.iniciales;
  const trozos = limpio.split(/[\s-]+/).filter(Boolean);
  if (trozos.length >= 2) {
    return (trozos[0]![0]! + trozos[1]![0]!).toUpperCase();
  }
  return limpio.slice(0, 2).toUpperCase();
}

export function configDepartamento(nombre: string): { config: DepartamentoConfig; huerfano: boolean } {
  const config = DEPARTAMENTOS_CONFIG[nombre];
  if (config) return { config, huerfano: false };
  return {
    config: { ...DEPARTAMENTO_NEUTRO, iniciales: inicialesDe(nombre) },
    huerfano: true,
  };
}

/** Slug estable para la ruta /departamento/:slug. */
export function slugDepartamento(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
