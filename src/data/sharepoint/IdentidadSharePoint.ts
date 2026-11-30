/*
 * Fase 2. Lo compila la cadena de SPFx, no el build de Vite: esta excluido de
 * tsconfig.app.json porque la aplicacion local nunca lo importa.
 *
 * Quien ve que lo deciden los GRUPOS DE SHAREPOINT del sitio del portal, que
 * es como se gobierna el resto de la intranet. Antes salian de Microsoft Graph
 * (/me/memberOf, equipos de Teams): obligaba a dar de alta a la misma persona
 * en dos sitios, y el permiso que de verdad manda sobre el sitio no era
 * ninguno de los dos.
 *
 * Graph se queda SOLO para buscar personas del directorio (el responsable de
 * un area). Para eso no vale siteUsers: ahi solo aparece quien ya ha entrado
 * en el sitio alguna vez.
 */
import { spfi, SPFx, type SPFI } from '@pnp/sp';
import '@pnp/sp/webs';
import '@pnp/sp/site-groups/web';
import '@pnp/sp/site-users/web';
import '@pnp/sp/security';

import { GRUPO_ADMINISTRADORES, URL_SITIO_PORTAL } from '../../config/tenant.config';
import {
  esElMismoGrupo,
  type GrupoSP,
  type MiembroGrupo,
  type Persona,
  type UsuarioActual,
} from '../../domain/acceso';
import type { ProveedorIdentidad } from '../identidad/ProveedorIdentidad';

/**
 * Lo unico que hace falta del contexto de SPFx, tipado por su forma.
 *
 * No se importa WebPartContext de @microsoft/sp-webpart-base a proposito: ese
 * paquete solo existe en spfx/node_modules y no se resuelve desde /src, asi que
 * el import rompia la compilacion. De paso, esto vale igual para el contexto de
 * un web part y para el de una extension.
 */
export interface ContextoSpfxIdentidad {
  msGraphClientFactory: {
    getClient(version: string): Promise<PeticionGraphFactory>;
  };
  pageContext: {
    user: { loginName: string; displayName: string; email: string };
    /** Lo expone SPFx; se lee para el respaldo de administrador de sitio. */
    legacyPageContext?: { isSiteAdmin?: boolean };
  };
}

interface PeticionGraphFactory {
  api(ruta: string): PeticionGraph;
}

interface PeticionGraph {
  version(v: string): PeticionGraph;
  select(campos: string): PeticionGraph;
  filter(consulta: string): PeticionGraph;
  top(n: number): PeticionGraph;
  get<T>(): Promise<T>;
}

interface UsuarioGraph {
  id: string;
  displayName?: string;
  mail?: string;
  userPrincipalName?: string;
}

/** Un grupo del sitio, tal y como lo devuelve PnPjs. */
interface GrupoSitio {
  Id: number;
  Title: string;
  Description?: string;
}

/** Un usuario del sitio. */
interface UsuarioSitio {
  Id: number;
  Title: string;
  Email?: string;
  PrincipalType?: number;
}

/*
 * PrincipalType 1 = persona. Dentro de un grupo de SharePoint tambien puede
 * haber grupos anidados (4 = grupo de seguridad, 8 = grupo de SharePoint). Si
 * se cuentan como personas, "lo ven 3 personas" miente cuando una de las tres
 * es un grupo de doscientas. Mejor no contarlos que contarlos mal.
 */
const TIPO_PERSONA = 1;

/** RoleTypeKind del nivel de lectura. No esta traducido; el nombre si. */
const TIPO_LECTURA = 2;

function aGrupo(grupo: GrupoSitio): GrupoSP {
  const resultado: GrupoSP = { id: String(grupo.Id), nombre: grupo.Title };
  if (grupo.Description) resultado.descripcion = grupo.Description;
  return resultado;
}

function aMiembro(usuario: UsuarioSitio): MiembroGrupo {
  const miembro: MiembroGrupo = {
    id: String(usuario.Id),
    nombre: usuario.Title || usuario.Email || String(usuario.Id),
    // SharePoint no distingue propietario de miembro DENTRO de un grupo: el
    // propietario lo es del grupo entero. Todos entran como miembro.
    rol: 'miembro',
  };
  if (usuario.Email) miembro.correo = usuario.Email;
  return miembro;
}

export class IdentidadSharePoint implements ProveedorIdentidad {
  readonly nombre = 'Grupos de SharePoint';

  private readonly contexto: ContextoSpfxIdentidad;
  private readonly sp: SPFI;
  private readonly grupoAdministradores: string;
  private cache: Promise<UsuarioActual> | null = null;

  /**
   * urlSitio es obligatorio de facto, igual que en los repositorios: spfi() sin
   * argumento resuelve al web actual, asi que el boton de la barra del tenant
   * leeria los grupos del sitio en el que este el usuario y no los del portal.
   */
  constructor(
    // La interseccion, no un cast: el contexto de verdad cumple las dos partes
    // (lo que lee esta clase y lo que necesita SPFx()), asi que no hace falta
    // pasar por `unknown` y perder la comprobacion.
    contexto: ContextoSpfxIdentidad & Parameters<typeof SPFx>[0],
    grupoAdministradores: string = GRUPO_ADMINISTRADORES,
    urlSitio: string = URL_SITIO_PORTAL,
  ) {
    this.contexto = contexto;
    this.sp = spfi(urlSitio).using(SPFx(contexto));
    this.grupoAdministradores = grupoAdministradores;
  }

  getUsuarioActual(): Promise<UsuarioActual> {
    if (!this.cache) this.cache = this.cargarUsuario();
    return this.cache;
  }

  /** Los grupos del sitio del portal. Son pocos: se traen todos y se filtra aqui. */
  async buscarGrupos(consulta: string): Promise<GrupoSP[]> {
    const grupos: GrupoSitio[] = await this.sp.web.siteGroups
      .select('Id', 'Title', 'Description')
      .top(500)();
    const texto = consulta.trim().toLowerCase();
    return grupos
      .filter((grupo) => !texto || (grupo.Title ?? '').toLowerCase().indexOf(texto) >= 0)
      .map(aGrupo)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /**
   * Crea el grupo del sitio y le da LECTURA, en un solo paso.
   *
   * Sin el permiso, el grupo existe pero no sirve de nada: el portal lo
   * ofreceria en el desplegable y quien estuviera dentro seguiria sin entrar
   * al sitio. Por eso las dos cosas van juntas o no va ninguna.
   *
   * El nivel se busca por su TIPO (Reader), no por su nombre: el sitio esta en
   * espanol y ahi se llama "Leer".
   */
  async crearGrupo(nombre: string, descripcion?: string): Promise<GrupoSP> {
    // PnPjs v4 devuelve ya el grupo, no un {data}: `creado.data.Id` no existe.
    const creado = await this.sp.web.siteGroups.add({
      Title: nombre,
      Description: descripcion ?? '',
    });
    const id = creado.Id;

    const definiciones: Array<{ Id: number; RoleTypeKind: number }> =
      await this.sp.web.roleDefinitions.select('Id', 'RoleTypeKind')();
    const lectura = definiciones.find((definicion) => definicion.RoleTypeKind === TIPO_LECTURA);
    if (lectura) await this.sp.web.roleAssignments.add(id, lectura.Id);

    const grupo: GrupoSP = { id: String(id), nombre };
    if (descripcion) grupo.descripcion = descripcion;
    return grupo;
  }

  async getMiembros(grupoId: string): Promise<MiembroGrupo[]> {
    const numerico = Number(grupoId);
    // Un valor guardado antes del cambio puede ser un objectId de Entra, no un
    // numero. Sin esto, getById(NaN) tumba la pantalla de accesos entera.
    if (!Number.isFinite(numerico)) return [];

    const usuarios: UsuarioSitio[] = await this.sp.web.siteGroups
      .getById(numerico)
      .users.select('Id', 'Title', 'Email', 'PrincipalType')
      .top(999)();

    return usuarios
      .filter((usuario) => usuario.PrincipalType === undefined || usuario.PrincipalType === TIPO_PERSONA)
      .map(aMiembro)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /**
   * Personas del directorio, para asignar responsables. Esto si sigue yendo por
   * Graph: siteUsers solo trae a quien ya ha entrado en el sitio.
   *
   * Se filtra a cuentas con buzon (userType Member) y se ordena por nombre. Sin
   * consulta devuelve las primeras 50: suficiente para arrancar el selector,
   * que sigue buscando en cuanto se escribe.
   */
  async buscarPersonas(consulta: string): Promise<Persona[]> {
    const cliente = await this.contexto.msGraphClientFactory.getClient('3');
    // Las comillas simples se duplican: es como se escapan en un filtro OData.
    const texto = consulta.trim().replace(/'/g, "''");
    let peticion = cliente
      .api('/users')
      .version('v1.0')
      .select('id,displayName,mail,userPrincipalName')
      .top(50);
    peticion = texto
      ? peticion.filter(
          `startswith(displayName,'${texto}') or startswith(mail,'${texto}') or startswith(userPrincipalName,'${texto}')`,
        )
      : peticion.filter("userType eq 'Member'");
    const respuesta = await peticion.get<{ value: UsuarioGraph[] }>();
    return (respuesta.value ?? [])
      .map((usuario) => {
        const persona: Persona = {
          id: usuario.id,
          nombre: usuario.displayName ?? usuario.userPrincipalName ?? usuario.id,
        };
        const correo = usuario.mail ?? usuario.userPrincipalName;
        if (correo) persona.correo = correo;
        return persona;
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  private async cargarUsuario(): Promise<UsuarioActual> {
    const perfil = this.contexto.pageContext.user;
    let grupos: GrupoSP[] = [];

    try {
      const propios: GrupoSitio[] = await this.sp.web.currentUser.groups
        .select('Id', 'Title', 'Description')
        .top(500)();
      grupos = propios.map(aGrupo);
    } catch (error) {
      // Sin grupos no se enseña nada restringido: mejor esconder de mas que
      // enseñar de mas. Administracion lo avisa.
      console.error('[Portal BI] No se han podido leer los grupos de SharePoint del usuario', error);
    }

    // Respaldo por administrador del sitio: quien administra el sitio del
    // portal entra en Administracion aunque el grupo de administradores no
    // exista todavia. Sin esto, hasta que se cree el grupo, la pantalla de
    // administracion no la ve nadie y no hay forma de configurar nada.
    const esAdminDelSitio = this.contexto.pageContext.legacyPageContext?.isSiteAdmin === true;

    return {
      id: perfil.loginName,
      nombre: perfil.displayName,
      correo: perfil.email,
      grupos,
      esAdministrador:
        esAdminDelSitio || grupos.some((grupo) => esElMismoGrupo(grupo, this.grupoAdministradores)),
    };
  }
}
