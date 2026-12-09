/*
 * Los últimos paneles React abiertos, para «Seguir donde lo dejaste» en la home.
 * Solo en este navegador (localStorage), como los recientes de Power BI.
 */
import { useEffect } from 'react';
import { useSyncExternalStore } from '../hooks/reactCompat';
import { useLocation } from 'react-router-dom';
import { CATALOGO_REACT, type EntradaCatalogo } from './catalogoReact';

const CLAVE = 'portalbi.visitasReact.v1';
const MAXIMO = 6;
const oyentes = new Set<() => void>();

function leer(): string[] {
  try {
    const crudo = JSON.parse(window.localStorage.getItem(CLAVE) ?? '[]') as unknown;
    return Array.isArray(crudo) ? crudo.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

let cache = typeof window === 'undefined' ? [] : leer();

/** Pone `id` el primero, sin repetir, y corta en MAXIMO. */
export function anotarVisita(lista: readonly string[], id: string): string[] {
  return [id, ...lista.filter((x) => x !== id)].slice(0, MAXIMO);
}

export function registrarVisita(id: string): void {
  if (cache[0] === id) return;
  cache = anotarVisita(cache, id);
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify(cache));
  } catch {
    // Sin almacenamiento (modo privado): se queda en memoria.
  }
  oyentes.forEach((o) => o());
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function useVisitasReact(): EntradaCatalogo[] {
  const ids = useSyncExternalStore(suscribir, () => cache, () => cache);
  return ids.map((id) => CATALOGO_REACT.find((e) => e.id === id)).filter((e): e is EntradaCatalogo => Boolean(e));
}

/** Se monta una vez junto a las rutas: anota cada panel del catálogo que se abre. */
export function RegistroVisitasReact() {
  const { pathname } = useLocation();
  useEffect(() => {
    const entrada = CATALOGO_REACT.find((e) => e.ruta === pathname);
    if (entrada) registrarVisita(entrada.id);
  }, [pathname]);
  return null;
}
