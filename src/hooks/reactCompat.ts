/*
 * React 17 y React 18 con la misma interfaz.
 *
 * La aplicación de Vite corre con React 18; dentro de SPFx corre con React 17,
 * que no trae `useSyncExternalStore` ni `useId`. No es solo cuestión de tipos:
 * en ejecución no existen. Aquí se elige la implementación UNA vez, al cargar
 * el módulo, así que el hook que ve React es siempre el mismo y no se rompe el
 * orden de los hooks.
 *
 * Donde React las trae, se usan las suyas: la aplicación de Vite no cambia de
 * comportamiento (la de React 18 además protege del «tearing» en renderizado
 * concurrente, cosa que un sustituto con useState no puede hacer).
 */
import * as React from 'react';
import { useEffect, useState } from 'react';

type Suscribir = (alCambiar: () => void) => () => void;

/* @types/react de SPFx es la 17 y no declara estos hooks. */
const nativo = React as unknown as {
  useSyncExternalStore?: <T>(s: Suscribir, obtener: () => T, obtenerServidor?: () => T) => T;
  useId?: () => string;
};

/** Sustituto para React 17. Basta con estas tiendas: el snapshot es estable. */
function suscripcionConEstado<T>(suscribir: Suscribir, obtener: () => T): T {
  const [valor, setValor] = useState(obtener);
  useEffect(() => {
    const avisar = () => setValor(obtener());
    // Entre el primer render y la suscripción la tienda pudo cambiar.
    avisar();
    return suscribir(avisar);
  }, [suscribir, obtener]);
  return valor;
}

/**
 * Misma firma que la de React 18 (el tercer argumento, el snapshot de
 * servidor, se acepta y se ignora: aquí no hay renderizado en servidor).
 */
export const useSyncExternalStore: <T>(
  suscribir: Suscribir,
  obtener: () => T,
  obtenerServidor?: () => T,
) => T = nativo.useSyncExternalStore ?? suscripcionConEstado;

let contadorIds = 0;

/** Sustituto para React 17: un id estable por instancia, único en la página. */
function idConEstado(): string {
  const [id] = useState(() => {
    contadorIds += 1;
    return `:lc${contadorIds}:`;
  });
  return id;
}

export const useId: () => string = nativo.useId ?? idConEstado;
