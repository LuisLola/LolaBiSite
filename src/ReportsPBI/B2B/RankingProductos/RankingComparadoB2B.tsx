/*
 * El modo «Comparar temporadas» del ranking B2B: el mismo ranking de la
 * temporada elegida (A) y de su comparable (B, la del mismo tipo del año
 * anterior: S27 → S26), con los pedidos hasta la misma altura del año.
 */
import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import estilos from '../../SgiRetail/CatalogoTemporada/CatalogoTemporadaPage.module.css';
import comparacion from '../../SgiRetail/ComparacionTemporadas/ComparacionTemporadasPage.module.css';
import { ComparacionLadoALado } from '../../SgiRetail/ComparacionTemporadas/PanelesComparacion';
import { desplazarFechaAnios, diferenciaTemporadas, parsearFechaISO } from '../../SgiRetail/fechasRetail';
import type { CampoModelo } from '../../SgiRetail/sgiretailDashboard';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import { BarraFiltrosB2B } from '../BarraFiltrosB2B';
import { MAX_FILAS_RANKING_B2B, useB2B, type MetadatosB2B } from '../clienteB2B';
import { ORDENES_RANKING, fechaCorte, filtrosModeloB2B, nivelesB2B, temporadaEfectiva, textoNiveles, useFiltrosB2B } from '../filtrosB2B';
import { CabeceraFija } from '../../../ui/CabeceraFija';
import { aProductoB2B, type ProductoB2B } from './RankingProductosB2BPage';

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const euros = (v: number) => `${ENTERO.format(v)} €`;

/** La comparable de una temporada: la que dice el modelo o, si no, la misma letra un año antes. */
export function comparableB2B(md: MetadatosB2B, temporada: string): string {
  const propia = md.temporadas.find((t) => t.codigo === temporada)?.comparar;
  if (propia && md.temporadas.some((t) => t.codigo === propia)) return propia;
  const m = /^([A-Z]+)(\d+)$/u.exec(temporada);
  const misma = m ? `${m[1]}${String(Number(m[2]) - 1).padStart(m[2]!.length, '0')}` : '';
  return md.temporadas.some((t) => t.codigo === misma) ? misma : md.temporadas.find((t) => t.codigo !== temporada)?.codigo ?? '';
}

export function RankingComparadoB2B({ selector }: { selector: ReactNode }) {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess('ranking');
  const api = useB2B();
  const { filtros } = useFiltrosB2B();
  const [metadatos, setMetadatos] = useState<MetadatosB2B | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegidaB, setElegidaB] = useState('');
  const [filasA, setFilasA] = useState<ProductoB2B[]>([]);
  const [filasB, setFilasB] = useState<ProductoB2B[]>([]);
  const [cargando, setCargando] = useState(false);
  const secuencia = useRef(0);

  const [nivel1, nivel2] = nivelesB2B(filtros, metadatos);
  const niveles = useMemo(
    () => [nivel1, nivel2].filter((nivel): nivel is CampoModelo => nivel !== null),
    [nivel1?.tabla, nivel1?.columna, nivel2?.tabla, nivel2?.columna],
  );
  // Comparar exige una temporada: con «Todas», la actual.
  const temporadaA = temporadaEfectiva(filtros, metadatos) || metadatos?.temporadaActual || '';
  const temporadaB = metadatos
    ? (elegidaB && elegidaB !== temporadaA && metadatos.temporadas.some((t) => t.codigo === elegidaB) ? elegidaB : comparableB2B(metadatos, temporadaA))
    : '';
  const hastaA = fechaCorte(filtros, metadatos);
  const hastaB = hastaA && temporadaB ? desplazarFechaAnios(hastaA, diferenciaTemporadas(temporadaA, temporadaB)) : '';
  const modelo = useMemo(() => filtrosModeloB2B(filtros, metadatos), [filtros, metadatos]);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((m) => { if (vivo) setMetadatos(m); }).catch((e: unknown) => {
      if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el modelo B2B.');
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !niveles.length || !hastaA || !temporadaA || !temporadaB) return undefined;
    const id = ++secuencia.current;
    setCargando(true);
    setError(null);
    const comun = { niveles, orden: filtros.orden, porGrupo: filtros.topN, limite: MAX_FILAS_RANKING_B2B, ...modelo, muestrario: filtros.muestrario };
    const espera = window.setTimeout(() => {
      void Promise.all([
        api.ranking({ ...comun, hasta: hastaA, temporada: temporadaA }),
        api.ranking({ ...comun, hasta: hastaB, temporada: temporadaB }),
      ]).then(([a, b]) => {
        if (secuencia.current !== id) return;
        setFilasA(a.map((f, i) => aProductoB2B(f, niveles, i)));
        setFilasB(b.map((f, i) => aProductoB2B(f, niveles, i)));
        setCargando(false);
      }).catch((e: unknown) => {
        if (secuencia.current !== id) return;
        setError(e instanceof Error ? e.message : 'No se pudo consultar la comparativa.');
        setCargando(false);
      });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [api, metadatos, niveles, modelo, filtros.orden, filtros.topN, filtros.muestrario, temporadaA, temporadaB, hastaA, hastaB]);

  if (cargandoPermisos) return <B2BShell><div className={estilos.estado}>Comprobando acceso al ranking…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={estilos.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

  const porUnidades = filtros.orden === 'unidades';
  const ordenTexto = ORDENES_RANKING.find((o) => o.valor === filtros.orden)?.etiqueta ?? 'Ventas (€)';
  return (
    <B2BShell metadatos={metadatos}>
      <div className={estilos.pagina}>
        <CabeceraFija>
          <header className={estilos.cabecera}>
            <div>
              <span className={estilos.antetitulo}>B2B · Multimarca</span>
              <h1>Rankings de producto</h1>
            </div>
            {selector}
            <p className={estilos.periodo}>
              <strong>{temporadaA && temporadaB ? `${temporadaA} frente a ${temporadaB}` : 'Cargando temporadas…'}</strong>
              <span>{hastaA ? `Pedidos hasta el ${FECHA.format(parsearFechaISO(hastaA))} y la misma altura en ${temporadaB}` : ''}</span>
            </p>
          </header>
          <BarraFiltrosB2B metadatos={metadatos} conRanking />
        </CabeceraFija>

        {error ? <div className={estilos.error} role="alert"><strong>La consulta de la comparativa ha fallado</strong><span>{error}</span></div> : null}

        <div className={estilos.resumen}>
          <label className={comparacion.campoB}>
            <span>Comparar {temporadaA} con</span>
            <span className={comparacion.controlB}>
              <select value={temporadaB} onChange={(e) => setElegidaB(e.target.value)} aria-label="Temporada B">
                {metadatos?.temporadas.filter((t) => t.codigo !== temporadaA).map((t) => <option key={t.codigo} value={t.codigo}>{t.codigo} · {t.nombre}</option>)}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </span>
          </label>
          <div className={estilos.cifra}><strong>Top {filtros.topN}</strong><span>por {ordenTexto.toLocaleLowerCase('es')} de cada {textoNiveles(niveles) || 'grupo'}</span></div>
        </div>

        <ComparacionLadoALado
          a={{ temporada: temporadaA, periodo: hastaA ? `hasta el ${FECHA.format(parsearFechaISO(hastaA))}` : '', productos: filasA }}
          b={{ temporada: temporadaB, periodo: hastaB ? `hasta el ${FECHA.format(parsearFechaISO(hastaB))}` : '', productos: filasB }}
          dimensiones={niveles}
          cargando={cargando}
          lectura={{
            cifra: (p) => (porUnidades
              ? { principal: `${ENTERO.format(p.unidades)} uds`, secundaria: euros(p.ventas) }
              : { principal: euros(p.ventas), secundaria: `${ENTERO.format(p.unidades)} uds` }),
            detalle: (p) => `${p.codigo}${p.marca ? ` · ${p.marca}` : ''}`,
            ...(porUnidades ? { valor: (p: ProductoB2B) => p.unidades, formatoValor: (v: number) => `${ENTERO.format(v)} uds` } : {}),
          }}
        />
        <p className={estilos.nota}>
          Importe bruto de pedidos B2B, sin anulados ni incidencias. B se mide hasta la misma altura del año que A. Los importes de cada grupo suman solo los productos de su ranking.
        </p>
      </div>
    </B2BShell>
  );
}
