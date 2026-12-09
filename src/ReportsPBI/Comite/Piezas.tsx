/* Piezas comunes de las páginas del comité: evolución con signo, gráficas finas y estados. */
import type { ReactNode } from 'react';
import { conSigno, MESES_CORTOS, type Num, type Serie } from './comite';
import estilos from './Comite.module.css';

/**
 * Evolución con color, flecha y signo (nunca solo color). `alReves`: subir es
 * malo (deuda, días de cobro, cancelaciones).
 */
export function Evol({ valor, unidad = '%', alReves = false }: { valor: Num; unidad?: '%' | 'p.p.' | 'días'; alReves?: boolean }) {
  if (valor === null || !Number.isFinite(valor)) return <span className={estilos.suave}>—</span>;
  const redondo = Math.round((unidad === '%' ? valor * 100 : valor) * 10) / 10;
  if (redondo === 0) return <span className={estilos.neutro}>{conSigno(0, unidad)}</span>;
  const bien = alReves ? redondo < 0 : redondo > 0;
  return (
    <span className={bien ? estilos.bueno : estilos.malo}>
      <span aria-hidden="true">{redondo > 0 ? '▲' : '▼'} </span>
      {conSigno(valor, unidad)}
    </span>
  );
}

export function Bloque({ titulo, detalle, children }: { titulo: ReactNode; detalle?: ReactNode; children: ReactNode }) {
  return (
    <section className={estilos.bloque}>
      <h2>
        <span>{titulo}</span>
        {detalle ? <small>{detalle}</small> : null}
      </h2>
      {children}
    </section>
  );
}

export function Estado({ cargando, error, children }: { cargando: boolean; error: string | null; children?: ReactNode }) {
  if (error) return <p className={estilos.error} role="alert">{error}</p>;
  if (cargando) return <p className={estilos.cargando}>Cargando…</p>;
  return <>{children}</>;
}

function escala(series: Num[][]): [number, number] | null {
  const valores = series.flat().filter((v): v is number => v !== null && Number.isFinite(v));
  if (!valores.length) return null;
  let min = Math.min(...valores);
  let max = Math.max(...valores);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  return [min, max];
}

function camino(valores: Num[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let abierto = false;
  valores.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      abierto = false;
      return;
    }
    d += `${abierto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    abierto = true;
  });
  return d;
}

/** Minigráfica de 12 meses: año actual (línea) y anterior (discontinua), una sola escala. */
export function Mini({ serie, titulo }: { serie: Serie; titulo: string }) {
  const rango = escala([serie.actual, serie.anterior]);
  if (!rango) return <span />;
  const [min, max] = rango;
  const ancho = 120;
  const alto = 44;
  const x = (i: number) => (i / 11) * ancho;
  const y = (v: number) => alto - 3 - ((v - min) / (max - min)) * (alto - 6);
  return (
    <svg className={estilos.mini} viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={titulo}>
      <path className={estilos.lineaAnterior} d={camino(serie.anterior, x, y)} />
      <path className={estilos.lineaActual} d={camino(serie.actual, x, y)} />
    </svg>
  );
}

export function Leyenda({ actual, anterior }: { actual: string; anterior: string }) {
  return (
    <ul className={estilos.leyenda}>
      <li><span className={estilos.leyendaActual} aria-hidden="true" />{actual}</li>
      <li><span className={estilos.leyendaAnterior} aria-hidden="true" />{anterior}</li>
    </ul>
  );
}

/** Línea mensual con eje de meses y valores máximo y mínimo; una escala para las dos series. */
export function LineaMensual({ serie, titulo, formato }: { serie: Serie; titulo: string; formato: (v: number) => string }) {
  const rango = escala([serie.actual, serie.anterior]);
  if (!rango) return <p className={estilos.cargando}>Sin datos mensuales.</p>;
  const [min, max] = rango;
  const ancho = 300;
  const alto = 96;
  const izq = 46;
  const abajo = 14;
  const x = (i: number) => izq + (i / 11) * (ancho - izq - 4);
  const y = (v: number) => 4 + (1 - (v - min) / (max - min)) * (alto - abajo - 8);
  return (
    <svg className={estilos.grafica} viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={titulo}>
      <line className={estilos.ejeLinea} x1={izq} x2={ancho - 4} y1={y(max)} y2={y(max)} />
      <line className={estilos.ejeLinea} x1={izq} x2={ancho - 4} y1={y(min)} y2={y(min)} />
      <text className={estilos.ejeTexto} x={izq - 4} y={y(max) + 3} textAnchor="end">{formato(max)}</text>
      <text className={estilos.ejeTexto} x={izq - 4} y={y(min) + 3} textAnchor="end">{formato(min)}</text>
      {MESES_CORTOS.map((m, i) => (
        <text key={m} className={estilos.ejeTexto} x={x(i)} y={alto - 2} textAnchor="middle">{m.charAt(0).toUpperCase()}</text>
      ))}
      <path className={estilos.lineaAnterior} d={camino(serie.anterior, x, y)} />
      <path className={estilos.lineaActual} d={camino(serie.actual, x, y)} />
    </svg>
  );
}
