/*
 * Los recursos de marca van como data: URI porque el HTML de las pantallas
 * tiene que llevarlos dentro (la Raspberry no tiene sesión ni red del portal).
 * Si alguien los vuelve a convertir en un import del empaquetador, el HTML no
 * falla: `dataUriSegura` los descarta y la pantalla sale sin logo y sin fuente.
 * Este test es lo que hace ruido antes de que eso llegue a una tele.
 */
import { describe, expect, it } from 'vitest';
import { dataUriSegura } from '../../pages/Admin/Pantallas/htmlPantalla';
import { FUENTE_MANROPE_DATA_URI } from '../../pages/Admin/Pantallas/fuenteManrope';
import { LEOPARDO_DATA_URI } from './leopardo.datauri';
import { LOGO_DATA_URI } from './logo.datauri';

describe('recursos de marca embebidos', () => {
  const recursos = [
    ['leopardo', LEOPARDO_DATA_URI, 'data:image/png;base64,'],
    ['logo', LOGO_DATA_URI, 'data:image/png;base64,'],
    ['fuente Manrope', FUENTE_MANROPE_DATA_URI, 'data:font/woff2;base64,'],
  ] as const;

  it.each(recursos)('%s es un data: URI que el HTML de pantallas acepta', (_n, valor, prefijo) => {
    expect(valor.startsWith(prefijo)).toBe(true);
    expect(dataUriSegura(valor)).toBe(valor);
  });

  it.each(recursos)('%s trae contenido de verdad, no un marcador', (_n, valor) => {
    expect(valor.length).toBeGreaterThan(5000);
  });
});
