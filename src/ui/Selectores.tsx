import { useCallback } from 'react';
import { useRef } from 'react';
import { useAreas, useIdentidad } from '../data/ServiciosProvider';
import type { GrupoSP } from '../domain/acceso';
import { Buscable, type OpcionBuscable } from './Buscable';

/*
 * Nombres ya vistos, por correo. Se llena con cada busqueda y sirve para
 * pintar "María González" donde esta guardado "maria.gonzalez@…", sin una
 * llamada por fila.
 */
const NOMBRES_POR_CORREO = new Map<string, string>();

export interface SelectorPersonaProps {
  id?: string;
  /** Lo guardado: normalmente un correo. Puede ser texto antiguo. */
  valor: string;
  alCambiar: (valor: string) => void;
  marcador?: string;
}

/**
 * Elegir una persona del directorio de la empresa.
 *
 * Se guarda el CORREO, no el nombre. Un valor antiguo que no sea un correo
 * (por ejemplo «Dirección de Operaciones») se sigue enseñando tal cual: no se
 * borra nada de lo que ya hay, solo se pide una persona de verdad la proxima
 * vez que alguien lo toque.
 */
export function SelectorPersona({ id, valor, alCambiar, marcador = 'Sin asignar' }: SelectorPersonaProps) {
  const identidad = useIdentidad();

  const buscar = useCallback(
    async (consulta: string): Promise<OpcionBuscable[]> => {
      const personas = await identidad.buscarPersonas(consulta);
      return personas.map((persona) => {
        const clave = persona.correo ?? persona.nombre;
        NOMBRES_POR_CORREO.set(clave, persona.nombre);
        const opcion: OpcionBuscable = { clave, titulo: persona.nombre };
        if (persona.correo) opcion.subtitulo = persona.correo;
        return opcion;
      });
    },
    [identidad],
  );

  return (
    <Buscable
      id={id}
      valor={valor ? (NOMBRES_POR_CORREO.get(valor) ?? valor) : ''}
      marcador={marcador}
      claveElegida={valor}
      buscar={buscar}
      alElegir={(opcion) => alCambiar(opcion.clave)}
      alQuitar={() => alCambiar('')}
      marcadorBusqueda="Nombre o correo…"
      vacio="Nadie coincide. En local solo sale tu usuario; el directorio de la empresa lo trae Microsoft 365 dentro de la intranet."
    />
  );
}

export interface SelectorGrupoProps {
  id?: string;
  grupo: GrupoSP | undefined;
  alCambiar: (grupo: GrupoSP | undefined) => void;
  marcador?: string;
}

/**
 * Elegir un grupo de SharePoint del sitio del portal.
 *
 * Nunca texto libre: se guarda el id del grupo, que es lo unico que no cambia
 * si alguien lo renombra. Antes se escribia el nombre a mano y un renombrado
 * dejaba el departamento entero fuera del portal.
 */
export function SelectorGrupo({ id, grupo, alCambiar, marcador = 'Elige un grupo' }: SelectorGrupoProps) {
  const identidad = useIdentidad();
  // Lo ultimo que devolvio la busqueda, para recuperar el grupo entero al
  // elegir: el Buscable solo devuelve la clave.
  const ultimos = useRef<GrupoSP[]>([]);

  const buscar = useCallback(
    async (consulta: string): Promise<OpcionBuscable[]> => {
      const grupos = await identidad.buscarGrupos(consulta);
      ultimos.current = grupos;
      return grupos.map((encontrado) => {
        const opcion: OpcionBuscable = { clave: encontrado.id || encontrado.nombre, titulo: encontrado.nombre };
        if (encontrado.correo) opcion.subtitulo = encontrado.correo;
        return opcion;
      });
    },
    [identidad],
  );

  return (
    <Buscable
      id={id}
      valor={grupo?.nombre ?? ''}
      marcador={marcador}
      claveElegida={grupo?.id ?? grupo?.nombre}
      buscar={buscar}
      alElegir={(opcion) => {
        const elegido = ultimos.current.find((candidato) => (candidato.id || candidato.nombre) === opcion.clave);
        if (elegido) alCambiar(elegido);
      }}
      alQuitar={() => alCambiar(undefined)}
      marcadorBusqueda="Nombre del grupo…"
      vacio="Ningún grupo coincide. En local solo salen los tres simulados; los de verdad son los del sitio del portal."
    />
  );
}

export interface SelectorGrupoNombreProps {
  id?: string;
  valor: string;
  alCambiar: (nombre: string) => void;
  marcador?: string;
}

/**
 * Igual que SelectorGrupo pero guardando solo el NOMBRE del grupo.
 *
 * Es para el override por informe, que es un campo suelto de texto en la
 * lista y no tiene sitio donde guardar el id. Sigue siendo mejor que
 * escribirlo a mano: el nombre sale de la lista real, no de la memoria de
 * quien rellena. El enlace fuerte, por id, es el del departamento.
 */
export function SelectorGrupoNombre({
  id,
  valor,
  alCambiar,
  marcador = 'El del departamento',
}: SelectorGrupoNombreProps) {
  const identidad = useIdentidad();

  const buscar = useCallback(
    async (consulta: string): Promise<OpcionBuscable[]> => {
      const grupos = await identidad.buscarGrupos(consulta);
      return grupos.map((encontrado) => {
        const opcion: OpcionBuscable = { clave: encontrado.nombre, titulo: encontrado.nombre };
        if (encontrado.correo) opcion.subtitulo = encontrado.correo;
        return opcion;
      });
    },
    [identidad],
  );

  return (
    <Buscable
      id={id}
      valor={valor}
      marcador={marcador}
      claveElegida={valor}
      buscar={buscar}
      alElegir={(opcion) => alCambiar(opcion.clave)}
      alQuitar={() => alCambiar('')}
      marcadorBusqueda="Nombre del grupo…"
      vacio="Ningún grupo coincide."
    />
  );
}

export interface SelectorAreaProps {
  id?: string;
  /** El NOMBRE del area. Es lo que guarda Panel.area. */
  valor: string;
  alCambiar: (nombre: string) => void;
  invalido?: boolean;
}

/**
 * Elegir un area del organigrama (tabla dig_area).
 *
 * Nunca texto libre: el area tiene que existir, porque al guardar se traduce a
 * su enlace en Dataverse. Si no existe, el repositorio lo rechaza con un error
 * claro, pero es mejor no dejar escribirla.
 *
 * El subtitulo es el departamento del que cuelga: hay 45 areas y varias se
 * llaman parecido ("Comercial" de Retail y "Comerciales" de Multimarca).
 */
export function SelectorArea({ id, valor, alCambiar, invalido }: SelectorAreaProps) {
  const getAreas = useAreas();

  const buscar = useCallback(
    async (consulta: string): Promise<OpcionBuscable[]> => {
      if (!getAreas) return [];
      const texto = consulta.trim().toLowerCase();
      const areas = await getAreas();
      return areas
        .filter((a) => !texto || a.nombre.toLowerCase().indexOf(texto) >= 0)
        .map((a) => ({ clave: a.nombre, titulo: a.nombre, subtitulo: a.departamento }));
    },
    [getAreas],
  );

  return (
    <Buscable
      id={id}
      valor={valor}
      marcador="Elige el área"
      claveElegida={valor}
      buscar={buscar}
      alElegir={(opcion) => alCambiar(opcion.clave)}
      marcadorBusqueda="Nombre del área…"
      vacio="Ningún área coincide."
      invalido={invalido ?? false}
    />
  );
}
