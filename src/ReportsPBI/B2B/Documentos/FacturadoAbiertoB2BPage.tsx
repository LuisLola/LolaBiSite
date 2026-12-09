/*
 * Facturado y abierto: la facturación de multimarca por CALENDARIO (fecha de
 * documento), no por temporada. Ver api/informes_b2b_facturacion.py.
 *
 *   · tarjetas: neto del mes y del año a la fecha (contra las mismas fechas del
 *     año anterior), lo que aún puede facturarse este mes y el cierre posible,
 *     las facturas sin cobrar (y vencidas) y lo pendiente de servir;
 *   · el año completo mes a mes frente al anterior, con el mes en curso a medias
 *     y lo que falta por facturar encima;
 *   · la tabla por cliente, agente, país, temporada, marca o categoría, que se
 *     despliega hasta sus documentos; o directamente los documentos.
 *
 * La temporada es un filtro opcional de esta página (por defecto, todas).
 */
import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { claveDimension, type CampoModelo } from '../../SgiRetail/sgiretailDashboard';
import { formatear } from '../Analisis/formatoB2B';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import { BarraFiltrosB2B } from '../BarraFiltrosB2B';
import {
  useB2B,
  type DocumentoFacturacion,
  type FilaFacturacion,
  type FiltrosFacturacionB2B,
  type MesFacturacion,
  type MetadatosB2B,
  type ResumenFacturacion,
  type TipoDocFacturacion,
  type ValorNivel,
} from '../clienteB2B';
import { filtrosModeloB2B, useFiltrosB2B } from '../filtrosB2B';
import base from '../Motivos/MotivosB2BPage.module.css';
import estilos from './FacturadoAbiertoB2BPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';
import {
  MESES_CORTOS,
  cierrePosible,
  diasDesde,
  eurosCortos,
  evolucion,
  fechaCorta,
  hastaFacturacion,
  isoLocal,
  marcasEje,
  partes,
  pendienteTrasAno,
  porFacturarMes,
  serieAnual,
  suma,
  textoPeriodo,
  tramoMes,
  unAnoAntes,
  type MesAnual,
} from './facturacion';

/** Los niveles de la tabla, en este orden (por la etiqueta del modelo). */
const NIVELES = ['Cliente', 'Agente', 'País', 'Grupo cliente', 'Temporada', 'Marca', 'Categoría'];
const DOCUMENTO = 'documento';
const LIMITE_DOCS = 500;

const euros = (v: unknown) => formatear(v, 'euros').texto;
const entero = (v: unknown) => formatear(v, 'entero').texto;

function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

/** Estado de la página que sobrevive a cambiar de panel (sessionStorage). */
function usePropio(clave: string, inicial: string): [string, (v: string) => void] {
  const llave = `portalbi.b2b.facturacion.${clave}`;
  const [valor, setValor] = useState<string>(() => {
    try {
      return sessionStorage.getItem(llave) ?? inicial;
    } catch {
      return inicial;
    }
  });
  const cambiar = (v: string) => {
    setValor(v);
    try {
      sessionStorage.setItem(llave, v);
    } catch {
      /* sin almacenamiento: sólo en memoria */
    }
  };
  return [valor, cambiar];
}

export function FacturadoAbiertoB2BPage() {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess('documentos');
  const api = useB2B();
  const { filtros } = useFiltrosB2B();
  const [metadatos, setMetadatos] = useState<MetadatosB2B | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [temporada, setTemporada] = usePropio('temporada', '');
  const [hastaElegido, setHastaElegido] = usePropio('hasta', '');
  const [claveNivel, setClaveNivel] = usePropio('nivel', '');
  const [resumen, setResumen] = useState<ResumenFacturacion | null | undefined>(undefined);
  const [meses, setMeses] = useState<MesFacturacion[] | null>(null);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((r) => { if (vivo) setMetadatos(r); }).catch((e: unknown) => {
      if (vivo) setErrorInicial(mensajeDe(e, 'No se pudo leer el modelo B2B.'));
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  const temporadaValida = temporada && metadatos?.temporadas.some((t) => t.codigo === temporada) ? temporada : '';
  const hasta = metadatos ? hastaFacturacion(hastaElegido, metadatos.fechaMaxima) : '';
  const modelo = useMemo(() => filtrosModeloB2B(filtros, metadatos), [filtros, metadatos]);
  const opcionesNivel = useMemo(() => {
    const todas = metadatos?.dimensionesB2B[0] ?? [];
    return NIVELES.map((e) => todas.find((c) => c.etiqueta === e)).filter((c): c is CampoModelo => !!c);
  }, [metadatos]);
  const nivel = claveNivel === DOCUMENTO
    ? null
    : opcionesNivel.find((c) => claveDimension(c) === claveNivel) ?? opcionesNivel[0] ?? null;
  const consulta = useMemo<FiltrosFacturacionB2B | null>(
    () => (metadatos && hasta ? { hasta, temporada: temporadaValida, ...modelo, muestrario: filtros.muestrario } : null),
    [metadatos, hasta, temporadaValida, modelo, filtros.muestrario],
  );
  const firma = JSON.stringify(consulta);

  const [errorResumen, setErrorResumen] = useState<string | null>(null);
  useEffect(() => {
    if (!consulta) return undefined;
    let vivo = true;
    setResumen(undefined);
    setMeses(null);
    setErrorResumen(null);
    void api.resumenFacturacion(consulta).then((r) => { if (vivo) setResumen(r); }).catch((e: unknown) => {
      if (vivo) { setResumen(null); setErrorResumen(mensajeDe(e, 'No se pudo consultar el modelo.')); }
    });
    void api.mesesFacturacion(consulta).then((r) => { if (vivo) setMeses(r); }).catch(() => { if (vivo) setMeses([]); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  if (cargandoPermisos) return <B2BShell><div className={base.estado}><span className={base.spinner} aria-hidden="true" />Comprobando acceso…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={base.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

  const hoy = isoLocal(new Date());
  const maximo = metadatos?.fechaMaxima && metadatos.fechaMaxima < hoy ? metadatos.fechaMaxima : hoy;

  return (
    <B2BShell metadatos={metadatos}>
      <main className={base.contenido}>
        <CabeceraFija>
          <header className={base.cabecera}>
            <div>
              <span className={base.antetitulo}>B2B · Multimarca</span>
              <h1>Facturado y abierto</h1>
            </div>
            <div className={`${base.periodo} ${estilos.periodo}`}>
              <strong>{hasta ? textoPeriodo(hasta) : '—'}</strong>
              <span>Por fecha de documento · importes netos{temporadaValida ? ` · temporada ${temporadaValida}` : ' · todas las temporadas'}</span>
              <label className={estilos.corte}>
                <CalendarDays size={14} aria-hidden="true" />
                <span>Fecha de corte</span>
                <input
                  type="date"
                  value={hasta}
                  min={metadatos?.fechaMinima || undefined}
                  max={maximo}
                  onChange={(e) => setHastaElegido(e.target.value && e.target.value < maximo ? e.target.value : '')}
                  aria-label="Fecha de corte"
                />
              </label>
            </div>
          </header>

          <BarraFiltrosB2B metadatos={metadatos} temporadaLibre={{ valor: temporadaValida, alCambiar: setTemporada }} />
        </CabeceraFija>

        {errorInicial ? <div className={base.error} role="alert"><strong>No se pudo abrir el modelo B2B</strong><p>{errorInicial}</p></div> : null}
        {errorResumen ? <div className={base.error} role="alert"><strong>La consulta ha fallado</strong><p>{errorResumen}</p></div> : null}

        {consulta ? (
          <>
            <Tarjetas r={resumen} hasta={hasta} />
            <AnoCompleto filas={meses} resumen={resumen} hasta={hasta} />
            <TablaNiveles
              consulta={consulta}
              resumen={resumen ?? null}
              hasta={hasta}
              nivel={nivel}
              opciones={opcionesNivel}
              alCambiarNivel={setClaveNivel}
            />
            <p className={base.nota}>
              Todo va por fecha de documento: facturado = facturas emitidas; abonado = notas de crédito; neto = facturado − abonado. El mes
              va del día 1 a la fecha de corte y se compara con las mismas fechas de un año antes; el año, del 1 de enero a la fecha de corte.
              Lo abierto es todo lo que está abierto hoy, de cualquier fecha y temporada: «sin cobrar», las facturas que SAP tiene abiertas
              (se cierran al cobrarse enteras) y «vencido», las que ya pasaron su vencimiento; «servido sin facturar», las líneas de albarán
              abiertas que vienen de un pedido B2B; «pendiente de servir», las líneas de pedido abiertas, por su fecha de entrega
              (atrasado = antes del día 1 de este mes). «Por facturar este mes» suma lo servido sin facturar y lo pendiente con entrega este
              mes; lo atrasado va aparte.
            </p>
          </>
        ) : null}
      </main>
    </B2BShell>
  );
}

/* ------------------------------------------------------------- tarjetas */

type Delta = { texto: string; tono: string | null; nota?: string };

function deltaEvol(actual: number | null | undefined, anterior: number | null | undefined, nota: string): Delta {
  const c = formatear(evolucion(actual, anterior), 'evolPorcentaje');
  return { texto: c.texto, tono: c.tono, nota };
}

function Tarjetas({ r, hasta }: { r: ResumenFacturacion | null | undefined; hasta: string }) {
  const cargando = r === undefined;
  const { ano, mes } = partes(hasta);
  const anterior = unAnoAntes(hasta);
  const nombreMes = MESES_CORTOS[mes - 1] ?? '';
  const porFacturar = porFacturarMes(r);
  const tarjetas: Array<{ clave: string; etiqueta: string; valor: string; lineas: Array<string | null>; delta?: Delta | null; aviso?: Delta | null; clase?: string }> = [
    {
      clave: 'mes',
      etiqueta: `Facturado neto · ${nombreMes} ${ano}`,
      valor: euros(r?.netoMes),
      lineas: [`${entero(r?.facturasMes)} facturas · ${entero(r?.abonosMes)} abonos (${euros(r?.abonadoMes)})`],
      delta: r ? deltaEvol(r.netoMes, r.netoMesAnt, `vs ${euros(r.netoMesAnt)} (${tramoMes(anterior)})`) : null,
    },
    {
      clave: 'ano',
      etiqueta: `Facturado neto · año ${ano}`,
      valor: euros(r?.netoAno),
      lineas: [`1 ene – ${partes(hasta).dia} ${nombreMes} · facturado ${euros(r?.facturadoAno)} · abonado ${euros(r?.abonadoAno)}`],
      delta: r ? deltaEvol(r.netoAno, r.netoAnoAnt, `vs ${euros(r.netoAnoAnt)} a la misma fecha de ${ano - 1}`) : null,
    },
    {
      clave: 'porFacturar',
      etiqueta: `Por facturar · ${nombreMes}`,
      valor: euros(porFacturar),
      lineas: [
        `servido sin facturar ${euros(r?.servidoSinFacturar)} (${entero(r?.albaranesSinFacturar)} albaranes)`,
        `por servir con entrega en ${nombreMes} ${euros(r?.pendienteMes)}`,
        `atrasado, aparte: ${euros(r?.pendienteAtrasado)}`,
      ],
      delta: r ? { texto: euros(cierrePosible(r)), tono: null, nota: 'cierre posible del mes (neto + por facturar)' } : null,
      clase: estilos.tarjetaPorFacturar,
    },
    {
      clave: 'abiertas',
      etiqueta: 'Facturas sin cobrar',
      valor: euros(r?.abiertas),
      lineas: [`${entero(r?.facturasAbiertas)} facturas abiertas hoy`],
      aviso: r ? { texto: euros(r.vencidas), tono: (r.vencidas ?? 0) > 0 ? 'negativo' : null, nota: `vencido · ${entero(r.facturasVencidas)} facturas` } : null,
      clase: (r?.vencidas ?? 0) > 0 ? estilos.tarjetaAviso : undefined,
    },
    {
      clave: 'pendiente',
      etiqueta: 'Pendiente de servir',
      valor: euros(r?.pendienteServir),
      lineas: [
        `atrasado ${euros(r?.pendienteAtrasado)}`,
        `entrega en ${nombreMes} ${euros(r?.pendienteMes)}`,
        `después ${euros(r?.pendienteDespues)}`,
      ],
    },
  ];
  return (
    <section className={estilos.tarjetas} aria-label="Resumen">
      {tarjetas.map((t) => (
        <article key={t.clave} className={`${base.tarjeta} ${t.clase ?? ''}`}>
          <span className={base.tarjetaEtiqueta}>{t.etiqueta}</span>
          <strong>{cargando ? '…' : t.valor}</strong>
          {cargando ? null : t.lineas.map((l) => (l ? <span key={l} className={base.tarjetaDetalle}>{l}</span> : null))}
          {!cargando && t.delta ? (
            <span className={`${base.delta} ${t.delta.tono ? base[t.delta.tono] : ''}`}>
              {t.delta.texto}
              {t.delta.nota ? <em> {t.delta.nota}</em> : null}
            </span>
          ) : null}
          {!cargando && t.aviso ? (
            <span className={`${base.delta} ${t.aviso.tono ? base[t.aviso.tono] : ''}`}>
              {t.aviso.texto}
              {t.aviso.nota ? <em> {t.aviso.nota}</em> : null}
            </span>
          ) : null}
        </article>
      ))}
    </section>
  );
}

/* ---------------------------------------------------------- año completo */

function AnoCompleto({ filas, resumen, hasta }: { filas: MesFacturacion[] | null; resumen: ResumenFacturacion | null | undefined; hasta: string }) {
  const [activo, setActivo] = useState<number | null>(null);
  const { ano, mes: mesHasta, dia } = partes(hasta);
  const serie = useMemo(() => (filas ? serieAnual(filas, hasta, resumen) : []), [filas, hasta, resumen]);
  const maximo = Math.max(1, ...serie.flatMap((m) => [m.anterior ?? 0, (m.actual ?? 0) + (m.porFacturar ?? 0)]));
  const marcas = marcasEje(maximo);
  const tope = marcas[marcas.length - 1] ?? maximo;
  const alto = (v: number | null) => `${(Math.max(0, v ?? 0) / tope) * 100}%`;
  const acumulado = suma(serie.map((m) => m.actual));
  const acumuladoAnt = resumen?.netoAnoAnt ?? null;
  const anoAnterior = suma(serie.map((m) => m.anterior));
  const trasAno = filas ? pendienteTrasAno(filas, hasta) : 0;
  const elegido = serie.find((m) => m.mes === activo) ?? null;

  return (
    <section className={`${base.panel} ${estilos.ano}`}>
      <header className={estilos.anoCabecera}>
        <div>
          <h2 className={estilos.titulo}>Facturación neta por mes · {ano} frente a {ano - 1}</h2>
          <span className={estilos.subtitulo}>
            Por fecha de documento. {MESES_CORTOS[mesHasta - 1]} {ano} va a día {dia}; encima, en trama, lo que aún puede facturarse este mes
            y, en los meses que vienen, lo pendiente de servir con entrega en ese mes.
          </span>
        </div>
        <ul className={estilos.leyenda} aria-label="Series">
          <li><span className={`${estilos.muestra} ${estilos.serieActual}`} aria-hidden="true" />{ano}</li>
          <li><span className={`${estilos.muestra} ${estilos.serieAnterior}`} aria-hidden="true" />{ano - 1}</li>
          <li><span className={`${estilos.muestra} ${estilos.seriePorFacturar}`} aria-hidden="true" />Por facturar / por servir</li>
        </ul>
      </header>
      {filas === null ? <div className={estilos.vacio}>Consultando…</div> : (
        <>
          <div className={estilos.grafica}>
            <div className={estilos.eje} aria-hidden="true">
              {marcas.map((m) => (
                <span key={m} style={{ bottom: `${(m / tope) * 100}%` }}>{eurosCortos(m)}</span>
              ))}
            </div>
            <div className={estilos.lienzo}>
              {marcas.map((m) => <span key={m} className={estilos.rejilla} style={{ bottom: `${(m / tope) * 100}%` }} aria-hidden="true" />)}
              <div className={estilos.columnas} role="list">
                {serie.map((m) => (
                  <div
                    key={m.mes}
                    role="listitem"
                    tabIndex={0}
                    className={`${estilos.mes} ${activo === m.mes ? estilos.mesActivo : ''} ${m.parcial ? estilos.mesParcial : ''}`}
                    onMouseEnter={() => setActivo(m.mes)}
                    onFocus={() => setActivo(m.mes)}
                    onMouseLeave={() => setActivo(null)}
                    onBlur={() => setActivo(null)}
                    aria-label={textoMes(m, ano)}
                  >
                    <div className={estilos.parBarras}>
                      <span className={`${estilos.columna} ${estilos.serieAnterior}`} style={{ height: alto(m.anterior) }} />
                      <span className={estilos.pila}>
                        {m.porFacturar ? <span className={`${estilos.columna} ${estilos.seriePorFacturar}`} style={{ height: alto(m.porFacturar) }} /> : null}
                        {m.actual !== null ? <span className={`${estilos.columna} ${estilos.serieActual} ${m.porFacturar ? estilos.sinRadio : ''}`} style={{ height: alto(m.actual) }} /> : null}
                      </span>
                    </div>
                    {activo === m.mes ? <Tooltip m={m} ano={ano} /> : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className={estilos.mesesNombres} aria-hidden="true">
            <span />
            {serie.map((m) => (
              <span key={m.mes} className={m.parcial ? estilos.nombreParcial : ''}>
                {MESES_CORTOS[m.mes - 1]}{m.parcial ? ` · a ${dia}` : ''}
              </span>
            ))}
          </div>
          <p className={estilos.acumulado} aria-live="polite">
            {elegido ? textoMes(elegido, ano) : (
              <>
                Acumulado {ano} a {dia} {MESES_CORTOS[mesHasta - 1]}: <strong>{euros(acumulado)}</strong>
                {' '}({formatear(evolucion(acumulado, acumuladoAnt), 'evolPorcentaje').texto} frente a {euros(acumuladoAnt)} en {ano - 1} a la misma fecha)
                {' · '}{ano - 1} completo: {euros(anoAnterior)}
                {trasAno > 0 ? <> · pendiente de servir con entrega después de {ano}: {euros(trasAno)}</> : null}
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}

function textoMes(m: MesAnual, ano: number): string {
  const nombre = MESES_CORTOS[m.mes - 1];
  const comparable = m.parcial ? m.anteriorTramo : m.anterior;
  const partesTexto = [
    `${nombre} ${ano}${m.parcial ? ' (en curso)' : ''}: ${m.futuro ? '—' : euros(m.actual)}`,
    m.parcial ? `${ano - 1} mismas fechas: ${euros(m.anteriorTramo)} (mes completo ${euros(m.anterior)})` : `${nombre} ${ano - 1}: ${euros(m.anterior)}`,
  ];
  if (!m.futuro && m.actual !== null && comparable) partesTexto.push(`evol. ${formatear(evolucion(m.actual, comparable), 'evolPorcentaje').texto}`);
  if (m.porFacturar) partesTexto.push(`${m.parcial ? 'por facturar' : 'por servir con entrega este mes'}: ${euros(m.porFacturar)}`);
  return partesTexto.join(' · ');
}

function Tooltip({ m, ano }: { m: MesAnual; ano: number }) {
  const lado = m.mes <= 2 ? estilos.tooltipIzq : m.mes >= 11 ? estilos.tooltipDer : '';
  const nombre = MESES_CORTOS[m.mes - 1];
  const evol = !m.futuro && m.actual !== null ? formatear(evolucion(m.actual, m.parcial ? m.anteriorTramo : m.anterior), 'evolPorcentaje') : null;
  return (
    <div className={`${estilos.tooltip} ${lado}`} role="tooltip">
      <strong>{nombre} {ano}{m.parcial ? ' · en curso' : m.futuro ? ' · por venir' : ''}</strong>
      <span><i className={`${estilos.muestra} ${estilos.serieActual}`} />{ano}: {m.futuro ? '—' : euros(m.actual)}</span>
      {m.parcial ? (
        <>
          <span><i className={`${estilos.muestra} ${estilos.serieAnterior}`} />{ano - 1}, mismas fechas: {euros(m.anteriorTramo)}</span>
          <span className={estilos.tooltipSuave}>{ano - 1}, mes completo: {euros(m.anterior)}</span>
        </>
      ) : <span><i className={`${estilos.muestra} ${estilos.serieAnterior}`} />{ano - 1}: {euros(m.anterior)}</span>}
      {evol ? <span className={evol.tono ? base[evol.tono] : ''}>evol. {evol.texto}{m.parcial ? ' (mismas fechas)' : ''}</span> : null}
      {m.porFacturar ? <span><i className={`${estilos.muestra} ${estilos.seriePorFacturar}`} />{m.parcial ? 'por facturar' : 'por servir'}: {euros(m.porFacturar)}</span> : null}
      {m.parcial ? <span>cierre posible: {euros((m.actual ?? 0) + (m.porFacturar ?? 0))}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------- la tabla */

type Orden = { columna: string; desc: boolean };

const METRICAS = new Set(['netoMes', 'netoMesAnt', 'netoAno', 'netoAnoAnt', 'abiertas', 'vencidas', 'servidoSinFacturar', 'pendienteServir', 'pendienteAtrasado', 'pendienteMes']);

type Columna = { clave: string; etiqueta: string; titulo?: string; formato: 'euros' | 'evol'; grupo: 'mes' | 'ano' | 'abierto' };

const COLUMNAS: Columna[] = [
  { clave: 'netoMes', etiqueta: 'Neto', formato: 'euros', grupo: 'mes' },
  { clave: 'netoMesAnt', etiqueta: 'Año ant.', titulo: 'Mismas fechas un año antes', formato: 'euros', grupo: 'mes' },
  { clave: 'evolMes', etiqueta: 'Evol.', formato: 'evol', grupo: 'mes' },
  { clave: 'netoAno', etiqueta: 'Neto', formato: 'euros', grupo: 'ano' },
  { clave: 'netoAnoAnt', etiqueta: 'Año ant.', titulo: 'Del 1 de enero a la misma fecha, un año antes', formato: 'euros', grupo: 'ano' },
  { clave: 'evolAno', etiqueta: 'Evol.', formato: 'evol', grupo: 'ano' },
  { clave: 'abiertas', etiqueta: 'Sin cobrar', titulo: 'Facturas abiertas hoy', formato: 'euros', grupo: 'abierto' },
  { clave: 'vencidas', etiqueta: 'Vencido', titulo: 'Facturas abiertas con el vencimiento pasado', formato: 'euros', grupo: 'abierto' },
  { clave: 'servidoSinFacturar', etiqueta: 'Sin facturar', titulo: 'Albaranes B2B abiertos', formato: 'euros', grupo: 'abierto' },
  { clave: 'pendienteServir', etiqueta: 'Por servir', titulo: 'Líneas de pedido abiertas', formato: 'euros', grupo: 'abierto' },
  { clave: 'pendienteAtrasado', etiqueta: 'Atrasado', titulo: 'Por servir con la entrega antes del día 1 de este mes', formato: 'euros', grupo: 'abierto' },
];

function valorColumna(f: FilaFacturacion | ResumenFacturacion, clave: string): number | null {
  if (clave === 'evolMes') return evolucion(f.netoMes as number | null, f.netoMesAnt as number | null);
  if (clave === 'evolAno') return evolucion(f.netoAno as number | null, f.netoAnoAnt as number | null);
  const v = f[clave];
  return typeof v === 'number' ? v : null;
}

function Celda({ fila, columna }: { fila: FilaFacturacion | ResumenFacturacion; columna: Columna }) {
  const v = valorColumna(fila, columna.clave);
  const clases = [columna.clave === 'netoMes' || columna.clave === 'netoAno' || columna.clave === 'abiertas' ? base.separadorCol : ''];
  let texto = euros(v);
  if (columna.formato === 'evol') {
    const c = formatear(v, 'evolPorcentaje');
    texto = c.texto;
    clases.push(c.tono === 'positivo' ? base.positivo : c.tono === 'negativo' ? base.negativo : '');
  } else if ((columna.clave === 'vencidas' || columna.clave === 'pendienteAtrasado') && (v ?? 0) > 0.5) {
    clases.push(estilos.celdaVencida);
  } else if (columna.clave.endsWith('Ant')) {
    clases.push(base.suave);
  }
  return <td className={clases.filter(Boolean).join(' ')}>{texto}</td>;
}

function TablaNiveles({ consulta, resumen, hasta, nivel, opciones, alCambiarNivel }: {
  consulta: FiltrosFacturacionB2B;
  resumen: ResumenFacturacion | null;
  hasta: string;
  nivel: CampoModelo | null;
  opciones: CampoModelo[];
  alCambiarNivel: (clave: string) => void;
}) {
  const api = useB2B();
  const [filas, setFilas] = useState<FilaFacturacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orden, setOrden] = useState<Orden>({ columna: 'netoAno', desc: true });
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const firma = JSON.stringify([consulta, nivel ? claveDimension(nivel) : null]);
  const { ano, mes } = partes(hasta);

  useEffect(() => {
    if (!nivel) return undefined;
    let vivo = true;
    setFilas(null);
    setError(null);
    setAbiertos(new Set());
    void api.nivelesFacturacion(consulta, nivel).then((r) => { if (vivo) setFilas(r); }).catch((e: unknown) => {
      if (vivo) { setFilas([]); setError(mensajeDe(e, 'No se pudo consultar el modelo.')); }
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const columnaNombre = filas?.[0] ? Object.keys(filas[0]).find((k) => !METRICAS.has(k)) ?? '' : '';
  const ordenadas = useMemo(() => {
    if (!filas) return [];
    const signo = orden.desc ? -1 : 1;
    return [...filas].sort((a, b) => {
      if (orden.columna === 'nombre') return signo * String(a[columnaNombre] ?? '').localeCompare(String(b[columnaNombre] ?? ''), 'es');
      const va = valorColumna(a, orden.columna);
      const vb = valorColumna(b, orden.columna);
      if (va === null) return 1;
      if (vb === null) return -1;
      return signo * (va - vb);
    });
  }, [filas, orden, columnaNombre]);

  const alternar = (nombre: string) => {
    setAbiertos((s) => {
      const n = new Set(s);
      if (n.has(nombre)) n.delete(nombre);
      else n.add(nombre);
      return n;
    });
  };

  const cabecera = (clave: string, etiqueta: string, titulo?: string) => {
    const activa = orden.columna === clave;
    return (
      <button type="button" className={estilos.botonOrden} title={titulo} onClick={() => setOrden((o) => ({ columna: clave, desc: o.columna === clave ? !o.desc : true }))}>
        {etiqueta}
        {activa ? (orden.desc ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" />) : null}
      </button>
    );
  };

  const selector = (
    <div className={estilos.segmentos} role="group" aria-label="Ver por">
      {opciones.map((c) => (
        <button key={claveDimension(c)} type="button" aria-pressed={nivel !== null && claveDimension(c) === claveDimension(nivel)} onClick={() => alCambiarNivel(claveDimension(c))}>
          {c.etiqueta}
        </button>
      ))}
      <button type="button" aria-pressed={nivel === null} onClick={() => alCambiarNivel(DOCUMENTO)}>Documento</button>
    </div>
  );

  if (!nivel) {
    return (
      <section className={base.panel}>
        <header className={`${base.panelCabecera} ${estilos.tablaCabecera}`}>
          <div>
            <h2>Por documento</h2>
            <span>Facturas y abonos del mes, facturas sin cobrar y albaranes sin facturar, con los filtros de arriba</span>
          </div>
          {selector}
        </header>
        <PanelDocumentos consulta={consulta} totales={totalesDeResumen(resumen)} hasta={hasta} conCliente />
      </section>
    );
  }

  const nColumnas = COLUMNAS.length + 1;
  return (
    <section className={base.panel}>
      <header className={`${base.panelCabecera} ${estilos.tablaCabecera}`}>
        <div>
          <h2>Por {nivel.etiqueta.toLowerCase()}</h2>
          <span>Ordenado por el neto del año. Despliega una fila para ver sus documentos.</span>
        </div>
        {selector}
      </header>
      {error ? <div className={base.error} role="alert"><strong>La consulta ha fallado</strong><p>{error}</p></div> : null}
      <div className={`${base.tablaDesplazable} ${estilos.tablaAlta}`}>
        <table className={`${base.tabla} ${estilos.tabla}`}>
          <thead>
            <tr className={base.grupos}>
              <th scope="col" />
              <th scope="colgroup" colSpan={3} className={base.separadorCol}>Mes · {tramoMes(hasta)}</th>
              <th scope="colgroup" colSpan={3} className={base.separadorCol}>Año · 1 ene a {partes(hasta).dia} {MESES_CORTOS[mes - 1]} {ano}</th>
              <th scope="colgroup" colSpan={5} className={base.separadorCol}>Abierto hoy</th>
            </tr>
            <tr>
              <th scope="col">{cabecera('nombre', nivel.etiqueta)}</th>
              {COLUMNAS.map((c) => (
                <th key={c.clave} scope="col" className={c.clave === 'netoMes' || c.clave === 'netoAno' || c.clave === 'abiertas' ? base.separadorCol : ''}>
                  {cabecera(c.clave, c.etiqueta, c.titulo)}
                </th>
              ))}
            </tr>
            <tr className={base.total}>
              <th scope="row">Total{filas ? <span className={estilos.cuenta}> · {entero(filas.length)}{filas.length >= 500 ? '+' : ''}</span> : null}</th>
              {resumen ? COLUMNAS.map((c) => <Celda key={c.clave} fila={resumen} columna={c} />) : <td colSpan={COLUMNAS.length} />}
            </tr>
          </thead>
          <tbody>
            {filas === null ? (
              <tr><td colSpan={nColumnas} className={base.suave}><span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Consultando…</span></td></tr>
            ) : !filas.length ? (
              <tr><td colSpan={nColumnas} className={base.suave}>Sin datos con estos filtros.</td></tr>
            ) : ordenadas.map((f) => {
              const valor = (f[columnaNombre] ?? null) as ValorNivel | null;
              const nombre = valor === null || valor === '' ? '(En blanco)' : String(valor);
              const abierto = abiertos.has(nombre);
              return (
                <Fragment key={nombre}>
                  <tr className={base.nivel0}>
                    <th scope="row">
                      <button type="button" onClick={() => alternar(nombre)} aria-expanded={abierto} title={nombre} disabled={valor === null}>
                        {abierto ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                        <span>{nombre}</span>
                      </button>
                    </th>
                    {COLUMNAS.map((c) => <Celda key={c.clave} fila={f} columna={c} />)}
                  </tr>
                  {abierto && valor !== null ? (
                    <tr className={estilos.filaDocs}>
                      <td colSpan={nColumnas}>
                        <PanelDocumentos
                          consulta={{ ...consulta, padres: [{ campo: nivel, valor }] }}
                          totales={totalesDeFila(f)}
                          hasta={hasta}
                          conCliente={nivel.etiqueta !== 'Cliente'}
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------- documentos */

const PESTANAS: Array<{ tipo: TipoDocFacturacion; etiqueta: (mes: string) => string }> = [
  { tipo: 'mes', etiqueta: (mes) => `Facturas y abonos de ${mes}` },
  { tipo: 'abiertas', etiqueta: () => 'Facturas sin cobrar' },
  { tipo: 'albaranes', etiqueta: () => 'Albaranes sin facturar' },
];

const CLASE_ESTADO: Record<string, string> = {
  Abierta: 'estadoAbierta',
  Abierto: 'estadoAbierta',
  'Sin facturar': 'estadoAbierta',
  Vencida: 'estadoVencida',
  Cobrada: 'estadoCerrada',
  Cerrado: 'estadoCerrada',
};

type EstadoDocs = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'ok'; filas: DocumentoFacturacion[] };

/** Lo que ya se sabe de la selección (resumen de la página o fila de la tabla): manda sobre la suma de la lista, que se corta en 500. */
interface TotalesDocs {
  mes?: { n: number | null; importe: number | null };
  abiertas?: { n: number | null; importe: number | null; vencidas: number | null; nVencidas: number | null };
  albaranes?: { n: number | null; importe: number | null };
}

function totalesDeResumen(r: ResumenFacturacion | null): TotalesDocs | undefined {
  if (!r) return undefined;
  return {
    mes: { n: (r.facturasMes ?? 0) + (r.abonosMes ?? 0), importe: r.netoMes },
    abiertas: { n: r.facturasAbiertas, importe: r.abiertas, vencidas: r.vencidas, nVencidas: r.facturasVencidas },
    albaranes: { n: r.albaranesSinFacturar, importe: r.servidoSinFacturar },
  };
}

function totalesDeFila(f: FilaFacturacion): TotalesDocs {
  return {
    mes: { n: null, importe: f.netoMes },
    abiertas: { n: null, importe: f.abiertas, vencidas: f.vencidas, nVencidas: null },
    albaranes: { n: null, importe: f.servidoSinFacturar },
  };
}

type OrdenDocs = { columna: 'fecha' | 'vencimiento' | 'importe' | 'documento' | 'cliente'; desc: boolean };
const ORDEN_INICIAL: Record<TipoDocFacturacion, OrdenDocs> = {
  mes: { columna: 'fecha', desc: true },
  abiertas: { columna: 'vencimiento', desc: false },
  albaranes: { columna: 'fecha', desc: true },
};

/** Las tres pestañas de documentos de una selección (toda la página o una fila de la tabla). */
function PanelDocumentos({ consulta, totales, hasta, conCliente }: {
  consulta: FiltrosFacturacionB2B;
  totales: TotalesDocs | undefined;
  hasta: string;
  conCliente: boolean;
}) {
  const api = useB2B();
  const [tipo, setTipo] = useState<TipoDocFacturacion>('mes');
  const [elegida, setElegida] = useState(false);
  const [orden, setOrden] = useState<OrdenDocs>(ORDEN_INICIAL.mes);
  const [docs, setDocs] = useState<Partial<Record<TipoDocFacturacion, EstadoDocs>>>({});
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    let vivo = true;
    setDocs({ mes: { estado: 'cargando' }, abiertas: { estado: 'cargando' }, albaranes: { estado: 'cargando' } });
    for (const { tipo: t } of PESTANAS) {
      void api.documentosFacturacion(consulta, t, LIMITE_DOCS).then((filas) => {
        if (vivo) setDocs((d) => ({ ...d, [t]: { estado: 'ok', filas } }));
      }).catch((e: unknown) => {
        if (vivo) setDocs((d) => ({ ...d, [t]: { estado: 'error', mensaje: mensajeDe(e, 'No se pudo consultar.') } }));
      });
    }
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);

  const elegir = (t: TipoDocFacturacion, porUsuario: boolean) => {
    setTipo(t);
    setOrden(ORDEN_INICIAL[t]);
    if (porUsuario) setElegida(true);
  };

  // Si nadie ha elegido pestaña y la primera llega vacía, a la primera con documentos.
  useEffect(() => {
    if (elegida) return;
    const listas = PESTANAS.map((p) => docs[p.tipo]);
    if (listas.some((e) => !e || e.estado === 'cargando')) return;
    const actual = docs[tipo];
    if (actual?.estado === 'ok' && actual.filas.length) return;
    const primera = PESTANAS.find((p) => { const e = docs[p.tipo]; return e?.estado === 'ok' && e.filas.length > 0; });
    if (primera && primera.tipo !== tipo) elegir(primera.tipo, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, elegida]);

  const nombreMes = MESES_CORTOS[partes(hasta).mes - 1] ?? '';
  const actual = docs[tipo];
  const filas = useMemo(() => {
    const lista = actual?.estado === 'ok' ? actual.filas : [];
    const signo = orden.desc ? -1 : 1;
    return [...lista].sort((a, b) => {
      const va = orden.columna === 'importe' ? a.importe ?? 0 : String(a[orden.columna] ?? '');
      const vb = orden.columna === 'importe' ? b.importe ?? 0 : String(b[orden.columna] ?? '');
      return signo * (typeof va === 'number' ? va - (vb as number) : va.localeCompare(vb as string, 'es'));
    });
  }, [actual, orden]);
  const sumaImporte = (lista: DocumentoFacturacion[]) => lista.reduce((a, f) => a + (f.importe ?? 0), 0);
  const hoy = new Date();
  const totalTipo = totales?.[tipo]?.n ?? null;

  const cabecera = (columna: OrdenDocs['columna'], etiqueta: string, num = false) => (
    <th scope="col" className={num ? estilos.num : ''}>
      <button type="button" className={estilos.botonOrden} onClick={() => setOrden((o) => ({ columna, desc: o.columna === columna ? !o.desc : columna !== 'cliente' }))}>
        {etiqueta}
        {orden.columna === columna ? (orden.desc ? <ArrowDown size={11} aria-hidden="true" /> : <ArrowUp size={11} aria-hidden="true" />) : null}
      </button>
    </th>
  );

  return (
    <div className={estilos.documentos}>
      <div className={estilos.pestanas} role="tablist" aria-label="Documentos">
        {PESTANAS.map((p) => {
          const e = docs[p.tipo];
          const lista = e?.estado === 'ok' ? e.filas : null;
          const t = totales?.[p.tipo];
          const cortada = !!lista && lista.length >= LIMITE_DOCS;
          const n = t?.n ?? (lista ? lista.length : null);
          const importe = t?.importe ?? (lista ? sumaImporte(lista) : null);
          const ab = p.tipo === 'abiertas' ? totales?.abiertas : undefined;
          const nVencidas = ab?.nVencidas ?? (lista && !cortada ? lista.filter((d) => d.estado === 'Vencida').length : null);
          const vencidas = ab?.vencidas ?? (lista && !cortada ? sumaImporte(lista.filter((d) => d.estado === 'Vencida')) : null);
          return (
            <button key={p.tipo} type="button" role="tab" aria-selected={tipo === p.tipo} className={tipo === p.tipo ? estilos.pestanaActiva : ''} onClick={() => elegir(p.tipo, true)}>
              <span>{p.etiqueta(nombreMes)}</span>
              <em>
                {e?.estado === 'error' ? 'error' : n === null && !lista ? '…' : `${n === null ? '' : `${entero(n)}${cortada && t?.n == null ? '+' : ''} · `}${euros(importe)}`}
                {p.tipo === 'abiertas' && (vencidas ?? 0) > 0.5 ? <b> · vencido {euros(vencidas)}{nVencidas ? ` (${entero(nVencidas)})` : ''}</b> : null}
              </em>
            </button>
          );
        })}
      </div>
      {actual?.estado === 'cargando' || !actual ? <span className={base.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Cargando documentos…</span>
        : actual.estado === 'error' ? <span className={base.errorFila}>{actual.mensaje}</span>
        : !filas.length ? <span className={base.suave}>Sin documentos.</span>
        : (
          <>
            {filas.length >= LIMITE_DOCS ? (
              <span className={base.suave}>
                Se muestran {entero(LIMITE_DOCS)}{totalTipo ? ` de ${entero(totalTipo)}` : ''}
                {tipo === 'abiertas' ? ': las de mayor importe' : ': los más recientes'}. Filtra por cliente o despliega una fila para verlos todos.
              </span>
            ) : null}
            <div className={estilos.docsDesplazable}>
              <table className={estilos.tablaDocs}>
                <thead>
                  <tr>
                    <th scope="col">Tipo</th>
                    {cabecera('documento', 'Nº')}
                    {conCliente ? cabecera('cliente', 'Cliente') : null}
                    {cabecera('fecha', 'Fecha')}
                    {cabecera('vencimiento', 'Vencimiento')}
                    <th scope="col">Estado</th>
                    {tipo === 'abiertas' ? <th scope="col" className={estilos.num}>Días vencida</th> : null}
                    <th scope="col" className={estilos.num}>Líneas</th>
                    {cabecera('importe', 'Importe', true)}
                  </tr>
                </thead>
                <tbody>
                  {filas.map((d) => {
                    const dias = d.estado === 'Vencida' ? diasDesde(d.vencimiento, hoy) : null;
                    return (
                      <tr key={`${d.tipo}-${d.documento}`} className={d.estado === 'Vencida' ? estilos.filaVencida : ''}>
                        <td>{d.tipo}</td>
                        <td className={estilos.numeroDoc}>{d.documento}</td>
                        {conCliente ? <td className={estilos.cliente} title={d.cliente ?? ''}>{d.cliente ?? '—'}</td> : null}
                        <td>{fechaCorta(d.fecha)}</td>
                        <td>{d.tipo === 'Abono' ? '—' : fechaCorta(d.vencimiento)}</td>
                        <td><span className={`${estilos.estado} ${estilos[CLASE_ESTADO[d.estado] ?? 'estadoCerrada']}`}>{d.estado}</span></td>
                        {tipo === 'abiertas' ? <td className={`${estilos.num} ${dias ? estilos.celdaVencida : ''}`}>{dias ? entero(dias) : '—'}</td> : null}
                        <td className={estilos.num}>{entero(d.lineas)}</td>
                        <td className={estilos.num}>{euros(d.importe)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
    </div>
  );
}
