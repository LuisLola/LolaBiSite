import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AREAS, CATALOGO_REACT, buscarEnCatalogo, entradaPorRuta, puedeVerPanelReact } from './catalogoReact';
import { existeIcono } from './iconos';
import { anotarVisita } from './visitasReact';

const rutas = readFileSync(fileURLToPath(new URL('../app/Rutas.tsx', import.meta.url)), 'utf8');

describe('catálogo de paneles React', () => {
  it('ids y rutas únicos, área conocida e icono existente', () => {
    expect(new Set(CATALOGO_REACT.map((e) => e.id)).size).toBe(CATALOGO_REACT.length);
    expect(new Set(CATALOGO_REACT.map((e) => e.ruta)).size).toBe(CATALOGO_REACT.length);
    for (const e of CATALOGO_REACT) {
      expect(AREAS.some((a) => a.id === e.area), e.id).toBe(true);
      expect(existeIcono(e.icono), `${e.id}: ${e.icono}`).toBe(true);
    }
  });

  it('cada panel tiene su ruta en app/Rutas.tsx', () => {
    for (const e of CATALOGO_REACT) expect(rutas, e.ruta).toContain(`path="${e.ruta}"`);
  });

  it('hoy todos ven todo', () => {
    for (const e of CATALOGO_REACT) expect(puedeVerPanelReact(e, null)).toBe(true);
    expect(entradaPorRuta('/b2b/plan-servicio')?.id).toBe('b2b-plan');
    expect(entradaPorRuta('/no-existe')).toBeUndefined();
  });

  it('el buscador ignora acentos y busca en claves y área', () => {
    expect(buscarEnCatalogo('albaranes').map((e) => e.id)).toEqual(['compras-entradas']);
    expect(buscarEnCatalogo('MULTIMARCA servicio').map((e) => e.id)).toContain('b2b-servicio');
    expect(buscarEnCatalogo('logistica').map((e) => e.id)).toEqual(['logistica-transportes', 'logistica-tiempos', 'logistica-transportistas', 'logistica-stock-central']);
    expect(buscarEnCatalogo('').length).toBe(CATALOGO_REACT.length);
  });

  it('las visitas van primero, sin repetir y con tope', () => {
    expect(anotarVisita(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(anotarVisita(['1', '2', '3', '4', '5', '6'], '7')).toEqual(['7', '1', '2', '3', '4', '5']);
  });
});
