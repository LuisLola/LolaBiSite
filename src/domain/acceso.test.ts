import { describe, expect, it } from 'vitest';
import {
  esElMismoGrupo,
  perteneceAGrupo,
  puedeVerDepartamento,
  puedeVerPanel,
  type GrupoSP,
  type UsuarioActual,
} from './acceso';

const GRUPO_RETAIL: GrupoSP = {
  id: '11',
  nombre: 'BI-RetailOnline',
  correo: 'bi-retailonline@lolacasademunt.com',
};

const USUARIO: UsuarioActual = {
  id: 'u1',
  nombre: 'Persona de Retail-Online',
  grupos: [GRUPO_RETAIL],
  esAdministrador: false,
};

describe('esElMismoGrupo', () => {
  it('empareja por id del grupo', () => {
    expect(esElMismoGrupo(GRUPO_RETAIL, GRUPO_RETAIL.id)).toBe(true);
  });

  it('empareja por correo y por nombre: es lo que salva el override por informe', () => {
    expect(esElMismoGrupo(GRUPO_RETAIL, 'bi-retailonline@lolacasademunt.com')).toBe(true);
    expect(esElMismoGrupo(GRUPO_RETAIL, 'bi-retailonline')).toBe(true);
    expect(esElMismoGrupo(GRUPO_RETAIL, 'BI-RETAILONLINE')).toBe(true);
  });

  it('no empareja grupos distintos', () => {
    expect(esElMismoGrupo(GRUPO_RETAIL, 'BI-Multimarca')).toBe(false);
  });

  it('nada empareja con vacío', () => {
    expect(esElMismoGrupo(GRUPO_RETAIL, '')).toBe(false);
    expect(esElMismoGrupo(GRUPO_RETAIL, undefined)).toBe(false);
    expect(esElMismoGrupo(undefined, undefined)).toBe(false);
  });
});

describe('perteneceAGrupo', () => {
  it('deja pasar al miembro del equipo', () => {
    expect(perteneceAGrupo(USUARIO, GRUPO_RETAIL)).toBe(true);
    expect(perteneceAGrupo(USUARIO, 'BI-RetailOnline')).toBe(true);
  });

  it('no deja pasar a quien no está', () => {
    expect(perteneceAGrupo(USUARIO, 'BI-Logistica')).toBe(false);
  });

  it('sin equipos no pertenece a nada', () => {
    expect(perteneceAGrupo({ ...USUARIO, grupos: [] }, GRUPO_RETAIL)).toBe(false);
  });
});

const RETAIL = { grupo: GRUPO_RETAIL };
const LOGISTICA = { grupo: { id: '12', nombre: 'BI-Logistica' } };
const SIN_GRUPO = {};
const ADMIN: UsuarioActual = { ...USUARIO, esAdministrador: true };

describe('puedeVerDepartamento', () => {
  it('ve el area de su grupo', () => {
    expect(puedeVerDepartamento(USUARIO, RETAIL)).toBe(true);
  });

  it('no ve el area de otro grupo', () => {
    expect(puedeVerDepartamento(USUARIO, LOGISTICA)).toBe(false);
  });

  it('un area sin grupo no la ve nadie: cerrado por defecto', () => {
    expect(puedeVerDepartamento(USUARIO, SIN_GRUPO)).toBe(false);
    expect(puedeVerDepartamento(USUARIO, undefined)).toBe(false);
  });

  it('el administrador lo ve todo, tambien lo que no esta configurado', () => {
    expect(puedeVerDepartamento(ADMIN, LOGISTICA)).toBe(true);
    expect(puedeVerDepartamento(ADMIN, SIN_GRUPO)).toBe(true);
  });

  it('sin usuario no se ve nada', () => {
    expect(puedeVerDepartamento(null, RETAIL)).toBe(false);
  });
});

describe('puedeVerPanel', () => {
  it('hereda el grupo de su area', () => {
    expect(puedeVerPanel(USUARIO, {}, RETAIL)).toBe(true);
    expect(puedeVerPanel(USUARIO, {}, LOGISTICA)).toBe(false);
  });

  it('GrupoAcceso manda sobre el area: restringe dentro de la propia area', () => {
    expect(puedeVerPanel(USUARIO, { grupoAcceso: 'BI-Direccion' }, RETAIL)).toBe(false);
  });

  it('GrupoAcceso tambien abre a quien no esta en el area', () => {
    expect(puedeVerPanel(USUARIO, { grupoAcceso: 'BI-RetailOnline' }, LOGISTICA)).toBe(true);
  });

  it('un informe sin area no lo ve nadie', () => {
    expect(puedeVerPanel(USUARIO, {}, undefined)).toBe(false);
    expect(puedeVerPanel(USUARIO, { grupoAcceso: '   ' }, undefined)).toBe(false);
  });

  it('el administrador ve tambien el informe sin area', () => {
    expect(puedeVerPanel(ADMIN, {}, undefined)).toBe(true);
  });
});
