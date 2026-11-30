import { normalizar } from './paneles';

/**
 * Grupo de SharePoint del sitio del portal.
 *
 * Es como se ha gobernado siempre el resto de la intranet, asi que el portal
 * usa lo mismo. Antes aqui habia equipos de Teams (grupos de M365 via Graph):
 * obligaba a mantener dos sitios donde dar de alta a la misma persona, y el
 * que mandaba en SharePoint no era ninguno de los dos.
 *
 * Los grupos son POR SITIO: estos son los de URL_SITIO_PORTAL. El id es el
 * numero que les da SharePoint, unico dentro de ese sitio.
 */
export interface GrupoSP {
  /** Id numerico del grupo dentro del sitio, en texto. La clave de verdad. */
  id: string;
  /** Title del grupo. Lo que se ve y lo que se escribe en GrupoAcceso. */
  nombre: string;
  /** Direccion del grupo, si esta habilitado para correo. Casi nunca. */
  correo?: string;
  descripcion?: string;
}

/**
 * Una persona del directorio de la empresa.
 *
 * Donde se guarda una persona (el responsable de un informe o de un area) se
 * guarda su CORREO, no su nombre: el correo no cambia cuando alguien se casa,
 * se le corrige una tilde o pasa a llamarse "Maria J." en el directorio. El
 * nombre se resuelve al pintar.
 */
export interface Persona {
  id: string;
  nombre: string;
  correo?: string;
}

export type RolMiembro = 'propietario' | 'miembro';

export interface MiembroGrupo extends Persona {
  rol: RolMiembro;
}

export interface UsuarioActual {
  id: string;
  nombre: string;
  correo?: string;
  /** Grupos del sitio del portal a los que pertenece. Es lo que decide que ve. */
  grupos: GrupoSP[];
  /** Puede entrar en administracion. */
  esAdministrador: boolean;
}

/** Referencia a un grupo: el objeto entero, o un id / correo / nombre suelto. */
export type ReferenciaGrupo = GrupoSP | string | undefined;

function clavesDeGrupo(grupo: GrupoSP): string[] {
  return [grupo.id, grupo.correo, grupo.nombre].filter(Boolean).map((v) => normalizar(String(v)));
}

function clavesDeReferencia(referencia: ReferenciaGrupo): string[] {
  if (!referencia) return [];
  if (typeof referencia === 'string') return [normalizar(referencia)];
  return clavesDeGrupo(referencia);
}

/**
 * Compara por id, correo o nombre. La comparacion laxa es lo que hace que el
 * override por informe (GrupoAcceso, una columna de texto suelta) y los equipos
 * de Teams guardados antes del cambio sigan resolviendo contra un grupo de
 * SharePoint que se llame igual.
 */
export function esElMismoGrupo(a: ReferenciaGrupo, b: ReferenciaGrupo): boolean {
  const clavesA = clavesDeReferencia(a);
  const clavesB = clavesDeReferencia(b);
  if (clavesA.length === 0 || clavesB.length === 0) return false;
  return clavesA.some((clave) => clave.length > 0 && clavesB.includes(clave));
}

/** true si el usuario pertenece al grupo indicado. */
export function perteneceAGrupo(usuario: UsuarioActual, referencia: ReferenciaGrupo): boolean {
  if (!referencia) return false;
  return usuario.grupos.some((grupo) => esElMismoGrupo(grupo, referencia));
}

/**
 * Si el usuario ve un area.
 *
 * CERRADO POR DEFECTO: un area sin grupo asignado no la ve nadie que no sea
 * administrador. Antes se veia, para que el portal no pareciera roto mientras
 * no hubiera nada configurado; con gente real dentro eso es una fuga: basta
 * olvidar el grupo de un area para que sus informes salgan a toda la empresa.
 * Lo que falta por configurar se ve en Administracion -> Quien ve que, y quien
 * no tiene acceso ve el aviso de "todavia no tienes ningun informe".
 */
export function puedeVerDepartamento(
  usuario: UsuarioActual | null | undefined,
  departamento: { grupo?: GrupoSP } | undefined,
): boolean {
  if (!usuario) return false;
  if (usuario.esAdministrador) return true;
  if (!departamento?.grupo) return false;
  return perteneceAGrupo(usuario, departamento.grupo);
}

/**
 * Si el usuario ve un informe.
 *
 * GrupoAcceso, cuando esta relleno, MANDA sobre el grupo del area: es el
 * override para un informe mas restringido que su area (nominas, margenes).
 * Sin el, decide el area; un informe sin area no lo ve nadie, por lo mismo que
 * un area sin grupo.
 */
export function puedeVerPanel(
  usuario: UsuarioActual | null | undefined,
  panel: { grupoAcceso?: string },
  departamento: { grupo?: GrupoSP } | undefined,
): boolean {
  if (!usuario) return false;
  if (usuario.esAdministrador) return true;
  if (panel.grupoAcceso?.trim()) return perteneceAGrupo(usuario, panel.grupoAcceso);
  return puedeVerDepartamento(usuario, departamento);
}

/**
 * El nombre del grupo que le toca a un departamento: "OPERACIONES Y SISTEMAS"
 * -> "BI-OperacionesSistemas".
 *
 * Lo decide una regla y no la persona que lo crea, para que los grupos no
 * acaben llamandose de cinco formas distintas segun quien los fuera creando.
 * Se caen las palabras de enlace, que no dicen nada en un nombre de grupo.
 */
const ENLACES = new Set(['y', 'e', 'de', 'del', 'la', 'el', 'los', 'las']);

export function nombreDeGrupo(departamento: string): string {
  const palabras = departamento
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .filter((palabra) => !ENLACES.has(palabra.toLowerCase()))
    .map((palabra) => palabra[0]!.toUpperCase() + palabra.slice(1).toLowerCase());

  return 'BI-' + palabras.join('');
}
