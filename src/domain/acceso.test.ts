import { describe, expect, it } from 'vitest';
import { esElMismoGrupo, perteneceAGrupo, type GrupoSP, type UsuarioActual } from './acceso';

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
