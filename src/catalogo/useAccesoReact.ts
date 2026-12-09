/* Acceso a los paneles React: la regla de catalogoReact.ts aplicada a quien entra. */
import { useCallback } from 'react';
import { useAcceso } from '../hooks/useAcceso';
import { entradaPorRuta, puedeVerPanelReact } from './catalogoReact';

/** ¿Puede abrir el panel de esta ruta? Una ruta fuera del catálogo: no. */
export function useAccesoReact(ruta: string): { cargando: boolean; permitido: boolean } {
  const { usuario, cargando } = useAcceso();
  const entrada = entradaPorRuta(ruta);
  return { cargando, permitido: Boolean(entrada && puedeVerPanelReact(entrada, usuario)) };
}

/** Para menús: filtra rutas del catálogo que la persona puede abrir. */
export function usePuedeAbrir(): (ruta: string) => boolean {
  const { usuario } = useAcceso();
  return useCallback((ruta: string) => {
    const entrada = entradaPorRuta(ruta);
    return Boolean(entrada && puedeVerPanelReact(entrada, usuario));
  }, [usuario]);
}
