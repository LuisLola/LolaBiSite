/*
 * Finanzas · Márgenes: la cifra de negocios y los márgenes de la PyG legal
 * (bruto = (CN + aprovisionamientos) / CN, operativo = A / CN, antes de
 * impuestos = C / CN) de cada canal, centro de coste o sucursal, contra las
 * mismas fechas del año anterior. Sustituye la página «PyG Tarjetas».
 */
import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CabeceraFija } from '../../ui/CabeceraFija';
import { FinanzasShell, useFinanzasPageAccess } from './FinanzasShell';
import { AvisoDatos, Delta } from './FinanzasComun';
import { COLUMNA_POR, useFinanzas, type FilaCuenta, type MetadatosFinanzas } from './clienteFinanzas';
import { PERIODOS, cuentasPor, eurosCortos, fecha, margenesDe, mensajeDe, montarCuenta, pct, rangoPeriodo, type Periodo } from './cuentaFinanzas';
import estilos from './Finanzas.module.css';

const RUTA = '/finanzas/margenes';
type Dimension = 'canal' | 'centro' | 'sucursal';
const DIMENSIONES: { id: Dimension; etiqueta: string }[] = [
  { id: 'canal', etiqueta: 'Canal' },
  { id: 'centro', etiqueta: 'Centro de coste' },
  { id: 'sucursal', etiqueta: 'Sucursal' },
];
const MAX_TARJETAS = 24;

export function MargenesPage() {
  const acceso = useFinanzasPageAccess(RUTA);
  return (
    <FinanzasShell>
      {acceso.cargando ? <p className={estilos.cargando}>Comprobando acceso…</p> : null}
      {!acceso.cargando && !acceso.permitido ? <div className={estilos.error}>No tienes acceso a este panel.</div> : null}
      {!acceso.cargando && acceso.permitido ? <Contenido /> : null}
    </FinanzasShell>
  );
}

function Contenido() {
  const api = useFinanzas();
  const [params, setParams] = useSearchParams();
  const [md, setMd] = useState<MetadatosFinanzas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filas, setFilas] = useState<FilaCuenta[] | null>(null);
  const [todas, setTodas] = useState(false);

  const dimension: Dimension = (['centro', 'sucursal'] as const).find((d) => d === params.get('por')) ?? 'canal';
  const periodo = (PERIODOS.find((p) => p.id === params.get('periodo'))?.id ?? 'anio') as Exclude<Periodo, 'libre'>;
  const cambiar = (c: { por?: Dimension; periodo?: Periodo }) => {
    const nuevo = new URLSearchParams(params);
    if (c.por) (c.por === 'canal' ? nuevo.delete('por') : nuevo.set('por', c.por));
    if (c.periodo) (c.periodo === 'anio' ? nuevo.delete('periodo') : nuevo.set('periodo', c.periodo));
    setParams(nuevo, { replace: true });
  };

  useEffect(() => {
    let vivo = true;
    void api.metadatos().then((m) => { if (vivo) setMd(m); }).catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo leer el modelo de finanzas.')); });
    return () => { vivo = false; };
  }, [api]);

  const rango = md ? rangoPeriodo(periodo, md.fechaMaxima) : null;
  useEffect(() => {
    if (!rango) return undefined;
    let vivo = true;
    setFilas(null);
    setError(null);
    setTodas(false);
    void api.secciones({ estado: 'pyg', ...rango, filtros: {} }, dimension)
      .then((f) => { if (vivo) setFilas(f); })
      .catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo consultar.')); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, dimension, rango?.desde, rango?.hasta]);

  const estado = md?.estados.pyg ?? null;
  const total = useMemo(() => (estado && filas ? montarCuenta(estado, filas) : null), [estado, filas]);
  const grupos = useMemo(() => {
    if (!estado || !filas) return null;
    const nombres = new Map((md?.opcionesFiltros[dimension] ?? []).map((o) => [o.valor, o.nombre]));
    const columna = COLUMNA_POR[dimension];
    return [...cuentasPor(estado, filas, (f) => String(f[columna] ?? ''))]
      .map(([codigo, c]) => ({
        codigo,
        nombre: !codigo ? 'Sin asignar' : dimension === 'sucursal' ? `Sucursal ${codigo}` : nombres.get(codigo) || codigo,
        actual: margenesDe(c, 'actual'),
        anterior: margenesDe(c, 'anterior'),
      }))
      .sort((a, b) => (b.actual.cn ?? -Infinity) - (a.actual.cn ?? -Infinity));
  }, [estado, filas, md, dimension]);

  const visibles = grupos && !todas ? grupos.slice(0, MAX_TARJETAS) : grupos;
  const t = total ? { actual: margenesDe(total, 'actual'), anterior: margenesDe(total, 'anterior') } : null;

  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Finanzas · márgenes</span>
            <h1>¿Dónde ganamos más margen?</h1>
          </div>
          <p className={estilos.periodo}>
            <strong>{rango ? `${fecha(rango.desde)} – ${fecha(rango.hasta)}` : '…'}</strong>
            <span>PyG legal frente a las mismas fechas del año anterior</span>
          </p>
        </header>
        <div className={estilos.barra}>
          <div className={estilos.segmentado} role="group" aria-label="Ver por">
            {DIMENSIONES.map((d) => (
              <button key={d.id} type="button" aria-pressed={dimension === d.id} className={dimension === d.id ? estilos.segmentoActivo : ''} onClick={() => cambiar({ por: d.id })}>
                {d.etiqueta}
              </button>
            ))}
          </div>
          <div className={estilos.periodos} role="group" aria-label="Periodo">
            {PERIODOS.map((p) => (
              <button key={p.id} type="button" aria-pressed={periodo === p.id} className={`${estilos.chip} ${periodo === p.id ? estilos.chipActivo : ''}`} onClick={() => cambiar({ periodo: p.id })}>
                {p.etiqueta}
              </button>
            ))}
          </div>
        </div>
      </CabeceraFija>

      {error ? <div className={estilos.error} role="alert">{error}</div> : null}
      <AvisoDatos md={md} />

      <section className={estilos.tarjetas} aria-label="Total de la empresa">
        <div className={`${estilos.tarjeta} ${estilos.tarjetaPrincipal}`}>
          <span className={estilos.tarjetaEtiqueta}>Cifra de negocios</span>
          <strong>{t ? eurosCortos(t.actual.cn) : '…'}</strong>
          {t ? <span className={estilos.tarjetaDetalle}><Delta actual={t.actual.cn} anterior={t.anterior.cn} /> <span className={estilos.suave}>vs {eurosCortos(t.anterior.cn)}</span></span> : null}
        </div>
        {(['mb', 'mo', 'mn'] as const).map((k) => (
          <div key={k} className={estilos.tarjeta}>
            <span className={estilos.tarjetaEtiqueta}>{ETIQUETAS[k]}</span>
            <strong>{t ? pct(t.actual[k]) : '…'}</strong>
            {t ? <span className={estilos.tarjetaDetalle}><Puntos actual={t.actual[k]} anterior={t.anterior[k]} /> <span className={estilos.suave}>vs {pct(t.anterior[k])}</span></span> : null}
          </div>
        ))}
      </section>

      <section aria-label={`Márgenes por ${dimension}`}>
        <div className={estilos.leyenda}>
          <span><i className={estilos.muestraActual} /> Periodo</span>
          <span><i className={estilos.marcaAnterior} /> Año anterior</span>
        </div>
        {!visibles ? (
          <p className={estilos.cargando}><RefreshCw size={14} className={estilos.girando} aria-hidden="true" /> Consultando…</p>
        ) : (
          <div className={estilos.rejillaMargenes}>
            {visibles.map((g) => (
              <article key={g.codigo || '—'} className={estilos.tarjetaMargen}>
                <header>
                  <h3 title={g.codigo}>{g.nombre}</h3>
                  {dimension !== 'sucursal' && g.codigo && g.nombre !== g.codigo ? <span className={estilos.suave}>{g.codigo}</span> : null}
                </header>
                <div className={estilos.margenCifra}>
                  <strong>{eurosCortos(g.actual.cn)}</strong>
                  <Delta actual={g.actual.cn} anterior={g.anterior.cn} vacio="nuevo" />
                </div>
                <span className={estilos.tarjetaDetalle}>
                  cifra de negocios · {t?.actual.cn && g.actual.cn ? `${pct(g.actual.cn / t.actual.cn)} del total` : '—'}
                </span>
                {(['mb', 'mo', 'mn'] as const).map((k) => <BarraMargen key={k} etiqueta={ETIQUETAS_CORTAS[k]} actual={g.actual[k]} anterior={g.anterior[k]} />)}
              </article>
            ))}
          </div>
        )}
        {grupos && grupos.length > MAX_TARJETAS && !todas ? (
          <button type="button" className={estilos.verMas} onClick={() => setTodas(true)}>Ver los {grupos.length}</button>
        ) : null}
      </section>
      <p className={estilos.pie}>
        Márgenes sobre la cifra de negocios de cada {dimension === 'canal' ? 'canal' : dimension === 'centro' ? 'centro' : 'sucursal'}: bruto = (cifra de negocios + aprovisionamientos), operativo = resultado de explotación, a. i. = resultado antes de impuestos. Sin márgenes donde la cifra de negocios no llega a 1.000 €.
      </p>
    </div>
  );
}

const ETIQUETAS = { mb: 'Margen bruto', mo: 'Margen operativo', mn: 'Margen antes de impuestos' } as const;
const ETIQUETAS_CORTAS = { mb: 'Bruto', mo: 'Operativo', mn: 'Antes imp.' } as const;

function Puntos({ actual, anterior }: { actual: number | null; anterior: number | null }) {
  if (actual === null || anterior === null) return <span className={estilos.suave}>—</span>;
  const d = (actual - anterior) * 100;
  return <span className={d >= 0 ? estilos.bueno : estilos.malo}>{d >= 0 ? '▲' : '▼'} {Math.abs(d).toLocaleString('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} p. p.</span>;
}

function BarraMargen({ etiqueta, actual, anterior }: { etiqueta: string; actual: number | null; anterior: number | null }) {
  const ancho = (v: number | null) => `${Math.max(0, Math.min(1, v ?? 0)) * 100}%`;
  return (
    <div className={estilos.barraMargen}>
      <span className={estilos.barraMargenEtiqueta}>{etiqueta}</span>
      <span className={estilos.barraMargenPista} title={`Periodo ${pct(actual)} · año anterior ${pct(anterior)}`}>
        <span className={(actual ?? 0) < 0 ? estilos.barraMargenNegativa : estilos.barraMargenValor} style={{ width: ancho(actual === null ? null : Math.abs(actual)) }} />
        {anterior !== null ? <span className={estilos.barraMargenMarca} style={{ left: ancho(anterior) }} /> : null}
      </span>
      <span className={`${estilos.barraMargenPct} ${(actual ?? 0) < 0 ? estilos.malo : ''}`}>{pct(actual)}</span>
      <span className={estilos.barraMargenDelta}><Puntos actual={actual} anterior={anterior} /></span>
    </div>
  );
}
