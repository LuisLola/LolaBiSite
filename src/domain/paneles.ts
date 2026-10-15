import { NOMBRES_INFORME } from '../config/workspaces.config';
import type { GrupoInforme, Panel } from './types';
import { workspaceDeInforme } from './panelUrls';

/** destacado desc, luego orden asc, luego nombre. */
export function ordenarPaneles(paneles: readonly Panel[]): Panel[] {
  return [...paneles].sort((a, b) => {
    if (a.destacado !== b.destacado) return a.destacado ? -1 : 1;
    if (a.orden !== b.orden) return a.orden - b.orden;
    return a.nombre.localeCompare(b.nombre, 'es');
  });
}

/** Los que se ven en el portal de consulta. */
export function soloActivos(paneles: readonly Panel[]): Panel[] {
  return paneles.filter((p) => p.estado === 'Activo');
}

/**
 * Prefijo común de una lista de títulos, cortado en el último separador
 * razonable. ["LC - Ranking por Temporada", "LC - Análisis Temporada"] -> "LC".
 */
export function prefijoComun(titulos: readonly string[]): string {
  if (titulos.length === 0) return '';
  const primero = titulos[0]!;
  if (titulos.length === 1) return primero;
  let corte = 0;
  while (corte < primero.length) {
    const caracter = primero[corte]!;
    if (!titulos.every((t) => t[corte] === caracter)) break;
    corte += 1;
  }
  const comun = primero.slice(0, corte);
  const limpio = comun.replace(/[\s\-–—:·,/]+$/u, '').trim();
  return limpio;
}

/** Título legible del informe: config > prefijo común > primer título. */
export function tituloInforme(reportId: string, paneles: readonly Panel[]): string {
  const deConfig = NOMBRES_INFORME[reportId];
  if (deConfig) return deConfig;
  const prefijo = prefijoComun(paneles.map((p) => p.nombre));
  if (prefijo.length >= 4) return prefijo;
  return paneles[0]?.nombre ?? reportId;
}

/**
 * Agrupa por reportId: nueve filas son en realidad cinco informes.
 * Los grupos salen en el orden del primer panel de cada uno.
 */
export function agruparPorInforme(paneles: readonly Panel[]): GrupoInforme[] {
  const ordenados = ordenarPaneles(paneles);
  const mapa = new Map<string, Panel[]>();
  for (const panel of ordenados) {
    const clave = panel.reportId || `sin-informe:${panel.id}`;
    const lista = mapa.get(clave);
    if (lista) lista.push(panel);
    else mapa.set(clave, [panel]);
  }
  return [...mapa.entries()].map(([reportId, grupo]) => {
    const informe: GrupoInforme = {
      reportId,
      titulo: tituloInforme(reportId, grupo),
      paneles: grupo,
    };
    // Basta con que una de las paginas del informe traiga la pregunta escrita.
    const pregunta = grupo.map((p) => p.pregunta?.trim()).find(Boolean);
    if (pregunta) informe.pregunta = pregunta;
    const ws = workspaceDeInforme(reportId);
    if (ws) informe.workspaceId = ws;
    return informe;
  });
}

/** Texto normalizado (sin acentos, minúsculas) para buscar. */
export function normalizar(texto: string | undefined | null): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Buscador global: nombre, descripción, departamento y área de trabajo. */
export function filtrarPorTexto(paneles: readonly Panel[], consulta: string): Panel[] {
  const terminos = normalizar(consulta).split(/\s+/).filter(Boolean);
  if (terminos.length === 0) return [...paneles];
  return paneles.filter((panel) => {
    const heno = normalizar(
      [panel.nombre, panel.descripcion, panel.departamento, panel.areaTrabajo]
        .filter(Boolean)
        .join(' '),
    );
    return terminos.every((t) => heno.includes(t));
  });
}

/** Siguiente valor de orden dentro de un departamento. */
export function siguienteOrden(paneles: readonly Panel[], departamento: string): number {
  const delDepartamento = paneles.filter((p) => p.departamento === departamento);
  if (delDepartamento.length === 0) return 10;
  return Math.max(...delDepartamento.map((p) => p.orden || 0)) + 10;
}

/**
 * Sube o baja un panel una posicion dentro de su departamento y devuelve SOLO
 * las filas cuyo orden cambia, ya renumeradas de 10 en 10.
 *
 * Renumera el departamento entero en vez de intercambiar los dos valores. El
 * intercambio daba por hecho que los ordenes son distintos, y no tienen por
 * que: la columna Orden de SharePoint nace a 0 (scripts/pnp/PortalBI.Comun.ps1)
 * y un duplicado antiguo se creaba con orden + 1, que choca con su vecino. Con
 * dos filas empatadas, intercambiar no movia nada. Renumerar cura el empate de
 * paso, y devolver solo lo que cambia evita escribir filas que ya estan bien.
 *
 * En el borde (ya es el primero, o ya es el ultimo) devuelve lista vacia.
 */
export function reordenarDepartamento(
  paneles: readonly Panel[],
  panel: Panel,
  direccion: -1 | 1,
): { id: string; orden: number }[] {
  // Por la columna Orden, que es lo que mueven las flechas. Ojo: en el portal
  // un panel "destacado" sale el primero igualmente (ver ordenarPaneles).
  const hermanos = paneles
    .filter((p) => p.departamento === panel.departamento)
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'));

  const desde = hermanos.findIndex((p) => p.id === panel.id);
  const hasta = desde + direccion;
  if (desde < 0 || hasta < 0 || hasta >= hermanos.length) return [];

  hermanos.splice(hasta, 0, ...hermanos.splice(desde, 1));

  return hermanos
    .map((fila, indice) => ({ id: fila.id, orden: (indice + 1) * 10, anterior: fila.orden }))
    .filter((fila) => fila.orden !== fila.anterior)
    .map(({ id, orden }) => ({ id, orden }));
}
