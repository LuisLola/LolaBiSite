import { describe, expect, it } from 'vitest';
import { urlDeSolicitud } from './solicitudes';

const APP =
  'https://apps.powerapps.com/play/e/eda9ebe4/app/74987a06?hideNavBar=true';

describe('urlDeSolicitud', () => {
  it('se engancha a la query que ya trae el reproductor', () => {
    expect(urlDeSolicitud(APP)).toBe(APP + '&lcpath=/nueva');
  });

  it('abre la query cuando la base no tiene ninguna', () => {
    expect(urlDeSolicitud('https://app.example.com/x')).toBe(
      'https://app.example.com/x?lcpath=/nueva',
    );
  });

  it('la ruta viaja SIN codificar: la app parte el valor por su cuenta', () => {
    expect(urlDeSolicitud(APP)).toContain('lcpath=/nueva');
    expect(urlDeSolicitud(APP)).not.toContain('%2F');
  });

  it('no va en el hash: ahi no sobrevive al inicio de sesion', () => {
    expect(urlDeSolicitud(APP)).not.toContain('#');
  });

  it('sin app configurada no se inventa un enlace', () => {
    expect(urlDeSolicitud('')).toBe('');
  });
});
