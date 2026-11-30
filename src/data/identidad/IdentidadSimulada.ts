import type { GrupoSP, MiembroGrupo, Persona, UsuarioActual } from '../../domain/acceso';
import type { ProveedorIdentidad } from './ProveedorIdentidad';

const CLAVE = 'portal-bi:usuario-simulado:v2';

/**
 * Grupos de SharePoint de mentira, con la misma forma que los de verdad: id
 * numérico en texto, Title y descripción, sin correo. Los nombres coinciden con
 * los de departamentos.config.ts para que la simulación case.
 */
/** Los que se van creando desde Administracion durante la sesion. */
const CREADOS: GrupoSP[] = [];

const EQUIPOS: Record<string, GrupoSP> = {
  retail: {
    id: '11',
    nombre: 'BI-RetailOnline',
    descripcion: 'Grupo de Retail y Online (simulado)',
  },
  multimarca: {
    id: '12',
    nombre: 'BI-Multimarca',
    descripcion: 'Grupo de Multimarca (simulado)',
  },
  logistica: {
    id: '13',
    nombre: 'BI-Logistica',
    descripcion: 'Grupo de Logística (simulado)',
  },
};

const USUARIOS: UsuarioActual[] = [
  {
    id: 'bi',
    nombre: 'Equipo de BI',
    correo: 'bi@lolacasademunt.com',
    grupos: [EQUIPOS.retail!, EQUIPOS.multimarca!, EQUIPOS.logistica!],
    esAdministrador: true,
  },
  {
    id: 'retail',
    nombre: 'Persona de Retail-Online',
    correo: 'retail@lolacasademunt.com',
    grupos: [EQUIPOS.retail!],
    esAdministrador: false,
  },
  {
    id: 'multi-log',
    nombre: 'Persona de Multimarca y Logística',
    correo: 'comercial@lolacasademunt.com',
    grupos: [EQUIPOS.multimarca!, EQUIPOS.logistica!],
    esAdministrador: false,
  },
  {
    id: 'sin-equipos',
    nombre: 'Persona sin equipos de BI',
    correo: 'nuevo@lolacasademunt.com',
    grupos: [],
    esAdministrador: false,
  },
];

/** Miembros de mentira, solo para ver la pantalla de accesos con contenido. */
const MIEMBROS: Record<string, MiembroGrupo[]> = {
  '11': [
    { id: 'm1', nombre: 'Equipo de BI', correo: 'bi@lolacasademunt.com', rol: 'propietario' },
    { id: 'm2', nombre: 'Persona de Retail-Online', correo: 'retail@lolacasademunt.com', rol: 'miembro' },
  ],
  '12': [
    { id: 'm1', nombre: 'Equipo de BI', correo: 'bi@lolacasademunt.com', rol: 'propietario' },
    { id: 'm3', nombre: 'Persona de Multimarca y Logística', correo: 'comercial@lolacasademunt.com', rol: 'miembro' },
  ],
  '13': [
    { id: 'm1', nombre: 'Equipo de BI', correo: 'bi@lolacasademunt.com', rol: 'propietario' },
    { id: 'm3', nombre: 'Persona de Multimarca y Logística', correo: 'comercial@lolacasademunt.com', rol: 'miembro' },
  ],
};

/**
 * Directorio en local.
 *
 * Aqui NO se inventan personas. En local no hay forma de preguntarle a
 * Microsoft 365 quien trabaja en la empresa, y rellenar esto con nombres
 * plausibles solo sirve para que alguien acabe asignando un responsable que no
 * existe. La unica entrada es la persona que esta usando el portal, que si es
 * real, para poder probar que el selector guarda.
 *
 * Dentro de la intranet manda IdentidadSharePoint.buscarPersonas, que consulta
 * /users de Microsoft Graph y devuelve el directorio de verdad.
 */
const DIRECTORIO: Persona[] = [];

function leerGuardado(): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}

/**
 * Fase 1. Ni Graph, ni MSAL, ni red: usuarios y equipos de mentira para poder
 * ver el portal como lo vería cada persona. En fase 2 lo sustituye
 * IdentidadSharePoint con la misma interfaz.
 */
export class IdentidadSimulada implements ProveedorIdentidad {
  readonly nombre = 'Identidad simulada';

  private idActual: string;
  private escuchas = new Set<() => void>();

  constructor() {
    const guardado = leerGuardado();
    this.idActual = USUARIOS.some((u) => u.id === guardado) ? guardado! : USUARIOS[0]!.id;
  }

  async getUsuarioActual(): Promise<UsuarioActual> {
    return USUARIOS.find((u) => u.id === this.idActual) ?? USUARIOS[0]!;
  }

  /** En local no hay sitio donde crearlo: se queda en memoria hasta recargar. */
  async crearGrupo(nombre: string, descripcion?: string): Promise<GrupoSP> {
    const grupo: GrupoSP = { id: String(100 + CREADOS.length), nombre };
    if (descripcion) grupo.descripcion = descripcion;
    CREADOS.push(grupo);
    return grupo;
  }

  async buscarGrupos(consulta: string): Promise<GrupoSP[]> {
    const texto = consulta.trim().toLowerCase();
    const todos = [...Object.values(EQUIPOS), ...CREADOS];
    if (!texto) return todos;
    return todos.filter(
      (grupo) =>
        grupo.nombre.toLowerCase().includes(texto) || (grupo.correo ?? '').toLowerCase().includes(texto),
    );
  }

  async getMiembros(grupoId: string): Promise<MiembroGrupo[]> {
    return MIEMBROS[grupoId] ?? [];
  }

  async buscarPersonas(consulta: string): Promise<Persona[]> {
    const actual = await this.getUsuarioActual();
    const candidatos: Persona[] = actual.correo
      ? [{ id: actual.id, nombre: actual.nombre, correo: actual.correo }, ...DIRECTORIO]
      : DIRECTORIO;
    const texto = consulta.trim().toLowerCase();
    if (!texto) return candidatos;
    return candidatos.filter(
      (persona) =>
        persona.nombre.toLowerCase().includes(texto) ||
        (persona.correo ?? '').toLowerCase().includes(texto),
    );
  }

  usuariosDePrueba(): UsuarioActual[] {
    return USUARIOS;
  }

  cambiarUsuario(id: string): void {
    if (!USUARIOS.some((u) => u.id === id)) return;
    this.idActual = id;
    try {
      window.localStorage.setItem(CLAVE, id);
    } catch {
      // sin efecto
    }
    this.escuchas.forEach((escucha) => escucha());
  }

  alCambiar(escucha: () => void): () => void {
    this.escuchas.add(escucha);
    return () => this.escuchas.delete(escucha);
  }
}
