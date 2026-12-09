/* Piezas comunes de las vistas de Finanzas. */
import type { ReactNode } from 'react';
import type { MetadatosFinanzas } from './clienteFinanzas';
import { eurosCortos, fecha, pct, variacion } from './cuentaFinanzas';
import estilos from './Finanzas.module.css';

/** ▲ 3,9 % en verde si sube, ▼ en rojo si baja (`alReves`: subir es malo, p. ej. la deuda). */
export function Delta({ actual, anterior, alReves = false, vacio = 'sin comparación' }: { actual: number | null; anterior: number | null; alReves?: boolean; vacio?: string }) {
  const v = variacion(actual, anterior);
  if (v === null) return <span className={estilos.suave}>{vacio}</span>;
  const bien = alReves ? v <= 0 : v >= 0;
  return (
    <span className={bien ? estilos.bueno : estilos.malo}>
      {v >= 0 ? '▲' : '▼'} {pct(Math.abs(v))}
    </span>
  );
}

export function Tarjeta({
  etiqueta,
  valor,
  anterior,
  detalle,
  principal = false,
  alReves = false,
  titulo,
}: {
  etiqueta: string;
  valor: number | null | undefined;
  anterior?: number | null;
  detalle?: ReactNode;
  principal?: boolean;
  alReves?: boolean;
  titulo?: string;
}) {
  const cargando = valor === undefined;
  return (
    <div className={`${estilos.tarjeta} ${principal ? estilos.tarjetaPrincipal : ''}`} title={titulo}>
      <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
      <strong className={!principal && (valor ?? 0) < 0 ? estilos.negativoValor : undefined}>{cargando ? '…' : eurosCortos(valor)}</strong>
      {!cargando && anterior !== undefined ? (
        <span className={estilos.tarjetaDetalle}>
          <Delta actual={valor ?? null} anterior={anterior ?? null} alReves={alReves} /> <span className={estilos.suave}>vs {eurosCortos(anterior)}</span>
        </span>
      ) : null}
      {!cargando && detalle ? <span className={estilos.tarjetaDetalle}>{detalle}</span> : null}
    </div>
  );
}

export function haceDias(iso: string): number {
  return Math.floor((Date.now() - new Date(`${iso.slice(0, 10)}T00:00:00`).getTime()) / 86_400_000);
}

/** Aviso si el último apunte tiene más de un mes. */
export function AvisoDatos({ md }: { md: MetadatosFinanzas | null }) {
  if (!md) return null;
  const dias = haceDias(md.fechaMaxima);
  if (dias <= 31) return null;
  return (
    <div className={estilos.aviso} role="note">
      Los apuntes llegan hasta el <strong>{fecha(md.fechaMaxima)}</strong> (hace {dias} días): lo posterior aún no está en el modelo.
    </div>
  );
}
