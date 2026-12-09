/*
 * Imports de imagen del código compartido (`src/compartido`).
 *
 * La cadena de SPFx los empaqueta de serie: el rig declara una regla
 * `asset/resource` para png/jpg/svg/woff2 (FILE_LOADER_EXTENSIONS en
 * @microsoft/spfx-heft-plugins), así que el import devuelve la URL del fichero
 * emitido, igual que en Vite. Lo único que falta es el tipo.
 *
 * Ojo: devuelve una URL, NO un data: URI. Lo que tenga que viajar dentro de un
 * fichero autónomo (el HTML de las pantallas) va por `*.datauri.ts`.
 */
declare module '*.png' {
  const url: string;
  export default url;
}
