import { readFileSync, writeFileSync } from 'node:fs';

const cabecera = (origen) => `/*
 * GENERADO. No editar a mano.
 *
 * ${origen} en base64.
 *
 * Va como data: URI y no como import del empaquetador a propósito: el HTML de
 * las pantallas tiene que llevar la imagen y la fuente DENTRO (la Raspberry no
 * tiene sesión ni red del portal), y Vite y webpack resuelven los assets de
 * forma distinta (\`?inline\` es solo de Vite; SPFx devolvería una URL). Así
 * las dos cadenas dan exactamente lo mismo.
 *
 * Se regenera con: node scripts/generar-datauri.mjs
 */
`;

const salidas = [
  {
    entrada: 'src/ui/marca/leopardo.png',
    salida: 'src/ui/marca/leopardo.datauri.ts',
    mime: 'image/png',
    nombre: 'LEOPARDO_DATA_URI',
    descripcion: 'El leopardo de Lola Casademunt',
  },
  {
    entrada: 'src/ui/marca/logo-lola-casademunt.png',
    salida: 'src/ui/marca/logo.datauri.ts',
    mime: 'image/png',
    nombre: 'LOGO_DATA_URI',
    descripcion: 'El logo completo de Lola Casademunt',
  },
  {
    entrada: 'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
    salida: 'src/pages/Admin/Pantallas/fuenteManrope.ts',
    mime: 'font/woff2',
    nombre: 'FUENTE_MANROPE_DATA_URI',
    descripcion: 'Manrope Variable (latin), de @fontsource-variable/manrope',
  },
];

for (const s of salidas) {
  const base64 = readFileSync(s.entrada).toString('base64');
  const cuerpo = `${cabecera(s.descripcion)}
export const ${s.nombre} = 'data:${s.mime};base64,${base64}';
`;
  writeFileSync(s.salida, cuerpo);
  console.log(`${s.salida}  ${(cuerpo.length / 1024).toFixed(0)} KB`);
}
