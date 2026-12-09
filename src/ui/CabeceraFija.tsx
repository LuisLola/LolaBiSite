/*
 * Cabecera fija de los paneles: el título y la barra de filtros se quedan
 * arriba al desplazar. Cuando se pega, se compacta y lleva una sombra (lo
 * detecta un centinela de 1 px justo encima).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import estilos from './CabeceraFija.module.css';

export function CabeceraFija({ children }: { children: ReactNode }) {
  const centinela = useRef<HTMLDivElement>(null);
  const fija = useRef<HTMLDivElement>(null);
  const [pegada, setPegada] = useState(false);

  useEffect(() => {
    const nodo = centinela.current;
    if (!nodo || typeof IntersectionObserver === 'undefined') return undefined;
    const observador = new IntersectionObserver(([entrada]) => setPegada(!entrada!.isIntersecting), { threshold: 0 });
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  // Su alto, para que las tablas con scroll propio quepan enteras debajo
  // (max-height con --local-alto-cabecera-fija) y no se les esconda la cabecera.
  useEffect(() => {
    const nodo = fija.current;
    if (!nodo || typeof ResizeObserver === 'undefined') return undefined;
    const raiz = document.documentElement;
    const medir = () => raiz.style.setProperty('--local-alto-cabecera-fija', `${Math.ceil(nodo.getBoundingClientRect().height)}px`);
    const observador = new ResizeObserver(medir);
    observador.observe(nodo);
    medir();
    return () => {
      observador.disconnect();
      raiz.style.removeProperty('--local-alto-cabecera-fija');
    };
  }, []);

  return (
    <>
      <div ref={centinela} className={estilos.centinela} aria-hidden="true" />
      <div ref={fija} className={`${estilos.fija} ${pegada ? estilos.pegada : ''}`}>{children}</div>
    </>
  );
}
