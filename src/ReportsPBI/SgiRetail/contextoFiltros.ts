import { createContext, useContext } from 'react';

/** Abre el panel lateral de filtros del shell. Sin shell con filtros, undefined. */
export const AbrirFiltrosRetail = createContext<(() => void) | undefined>(undefined);

export function useAbrirFiltrosRetail() {
  return useContext(AbrirFiltrosRetail);
}
