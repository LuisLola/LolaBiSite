/**
 * El enlace con el que se abre la app de solicitudes, ya en la pantalla de alta.
 *
 * La app (WorkApp, `lc-helpdesk-hub`) no es una canvas app: es una Code App de
 * React con react-router, asi que NO hay `Param()`. Lo que lee de la URL es un
 * parametro propio, `lcpath`, con la ruta interna a la que ir.
 *
 * Dos detalles que no son evidentes y que rompen el enlace si se ignoran:
 *
 *  - `lcpath` va en la query del REPRODUCTOR (`apps.powerapps.com/play/...`),
 *    no en el hash. Un `#/nueva` no sobrevive al redirect del inicio de sesion
 *    y la persona acaba en el panel, no en el alta.
 *  - su valor NO va codificado, a proposito: puede llevar dentro su propio `?`
 *    (`/nueva?tipo=...`), y la app lo parte por su cuenta.
 *
 * Hoy solo se manda la ruta. Prerrellenar campos exige que el asistente de alta
 * los lea, y eso es cambio en el repo de la app, no aqui.
 */

/** Ruta del asistente de alta dentro de la app. */
export const RUTA_ALTA = '/nueva';

export function urlDeSolicitud(base: string): string {
  if (!base) return base;
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + `lcpath=${RUTA_ALTA}`;
}
