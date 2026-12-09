import { createContext, useContext } from 'react';

/** Abre el cajón de filtros del marco B2B; undefined si la página no lo tiene. */
export const AbrirFiltrosB2B = createContext<(() => void) | undefined>(undefined);

export function useAbrirFiltrosB2B() {
  return useContext(AbrirFiltrosB2B);
}
