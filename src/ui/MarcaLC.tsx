/* Marca Lola Casademunt: el leopardo solo (barras estrechas) y el logo completo. */
import type { CSSProperties } from 'react';
import leopardo from './marca/leopardo.png';
import logo from './marca/logo-lola-casademunt.png';
import estilos from './MarcaLC.module.css';

type Props = { className?: string };

export function Leopardo({ className }: Props) {
  return (
    <span
      className={`${estilos.marca} ${estilos.leopardo} ${className ?? ''}`}
      style={{ '--local-marca': `url("${leopardo}")` } as CSSProperties}
      aria-hidden="true"
    />
  );
}

export function LogoLC({ className }: Props) {
  return (
    <span
      className={`${estilos.marca} ${estilos.logo} ${className ?? ''}`}
      style={{ '--local-marca': `url("${logo}")` } as CSSProperties}
      aria-hidden="true"
    />
  );
}
