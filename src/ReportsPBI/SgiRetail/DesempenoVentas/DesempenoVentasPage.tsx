import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Minus, RefreshCw } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { BarraFiltrosRetail } from '../BarraFiltrosRetail';
import { SgiRetailShell, useSgiRetailPageAccess } from '../ReportShell';
import { parsearFechaISO } from '../fechasRetail';
import { filtrosModelo, nivelesActivos, rangoFechas, textoDesglose, useFiltrosRetail } from '../filtrosRetail';
import {
  etiquetaCampo,
  type CampoModelo,
  type FilaResultado,
  type FiltrosPanel,
  type MetadatosDesempeno,
  useSgiRetail,
} from '../sgiretailDashboard';
import estilos from './DesempenoVentasPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const CAMPOS = [
  'VentaNeta', 'Objetivo', 'VentaAA', 'VentasEvolucion', 'Tickets', 'TicketsEvolucion', 'Cantidad',
  'TicketMedio', 'TicketMedioEvolucion', 'UPT', 'UPTEvolucion', 'Conversion',
  'VentasEvolucionAnio', 'VentasEvolucionMes', 'VentasEvolucionSem', 'VentasEvolucionDia',
  'TicketMedioEvolucionAnio', 'TicketMedioEvolucionMes', 'TicketMedioEvolucionSem', 'TicketMedioEvolucionDia',
  'UPTEvolucionAnio', 'UPTEvolucionMes', 'UPTEvolucionSem', 'UPTEvolucionDia',
  'ConversionEvolucionAnio', 'ConversionEvolucionMes', 'ConversionEvolucionSem', 'ConversionEvolucionDia',
] as const;

type CampoValor = (typeof CAMPOS)[number];
type FilaDatos = FilaResultado & Partial<Record<CampoValor, number | null>>;
type GrupoTabla = { clave: string; ruta: string; campo: CampoModelo; agregado: FilaDatos; hijos: GrupoTabla[] };

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const DOS_DECIMALES = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
});
const COLUMNAS = 14;

// ------------------------------------------------------------- formato

function aNumero(fila: FilaDatos | null | undefined, clave: CampoValor): number | null {
  const valor = fila?.[clave];
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function dinero(valor: number | null): string {
  return valor === null ? '—' : `${ENTERO.format(valor)} €`;
}

function dineroCompacto(valor: number | null): string {
  if (valor === null) return '—';
  if (Math.abs(valor) >= 1_000_000) return `${DOS_DECIMALES.format(valor / 1_000_000)} M€`;
  if (Math.abs(valor) >= 10_000) return `${DECIMAL.format(valor / 1_000)} mil €`;
  return dinero(valor);
}

function porcentaje(valor: number | null): string {
  return valor === null ? '—' : `${DECIMAL.format(valor * 100)} %`;
}

/** Variación con signo explícito: +16,0 % / −2,5 %. */
function variacion(valor: number | null, unidad = '%'): string {
  if (valor === null) return '—';
  const redondeado = Math.round(valor * 1000) / 10;
  const signo = redondeado > 0 ? '+' : redondeado < 0 ? '−' : '';
  return `${signo}${DECIMAL.format(Math.abs(redondeado))} ${unidad}`;
}

/**
 * La conversión es tickets / entradas. Con el tráfico casi vacío en el modelo
 * sale por encima del 100 %: eso no es un dato, es la falta de él.
 */
function conversionFiable(valor: number | null): number | null {
  return valor !== null && valor >= 0 && valor <= 1 ? valor : null;
}

function fechaCorta(valor: string): string {
  return FECHA.format(parsearFechaISO(valor));
}

function datosFila(fila: FilaResultado): FilaDatos {
  const resultado: FilaDatos = { ...fila };
  for (const campo of CAMPOS) {
    const valor = fila[campo];
    resultado[campo] = typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  }
  return resultado;
}

// -------------------------------------------------------------- tabla

function valorDe(fila: FilaDatos, campo: CampoModelo): string {
  const valor = fila[campo.columna];
  return valor === null || valor === undefined || valor === '' ? 'Sin valor' : String(valor);
}

/**
 * Árbol de la tabla. Cada nivel usa las filas que el modelo agregó a ese nivel
 * (resúmenes[n]): los ratios de un grupo son los del modelo, no una suma aquí.
 */
function construirGrupos(campos: CampoModelo[], resumenes: FilaDatos[][], profundidad = 0, prefijo: string[] = []): GrupoTabla[] {
  const campo = campos[profundidad];
  const filas = resumenes[profundidad];
  if (!campo || !filas) return [];
  return filas
    .filter((fila) => prefijo.every((valor, indice) => valorDe(fila, campos[indice]!) === valor))
    .map((fila) => {
      const ruta = [...prefijo, valorDe(fila, campo)];
      return {
        clave: valorDe(fila, campo),
        ruta: ruta.join('¦'),
        campo,
        agregado: fila,
        hijos: construirGrupos(campos, resumenes, profundidad + 1, ruta),
      };
    })
    .sort((a, b) => (aNumero(b.agregado, 'VentaNeta') ?? -Infinity) - (aNumero(a.agregado, 'VentaNeta') ?? -Infinity));
}

function rutasExpandibles(grupos: GrupoTabla[]): string[] {
  return grupos.flatMap((grupo) => (grupo.hijos.length ? [grupo.ruta, ...rutasExpandibles(grupo.hijos)] : []));
}

// ------------------------------------------------------------- página

export function DesempenoVentasPage() {
  const { cargando: cargandoPermisos, permitido } = useSgiRetailPageAccess('desempeno');
  const api = useSgiRetail();
  const { filtros } = useFiltrosRetail();
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [kpis, setKpis] = useState<FilaDatos | null>(null);
  const [resumenes, setResumenes] = useState<FilaDatos[][]>([]);
  const [tendencia, setTendencia] = useState<number[]>([]);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const secuencia = useRef(0);

  const niveles = useMemo(() => nivelesActivos(filtros, metadatos), [filtros, metadatos]);
  const { desde, hasta } = rangoFechas(filtros, metadatos);

  const consulta = useMemo<FiltrosPanel | null>(() => {
    const [principal, secundario, terciario] = niveles;
    if (!metadatos || !principal || !hasta || desde > hasta) return null;
    return { desde, hasta, periodo: filtros.periodo, principal, secundario, terciario, ...filtrosModelo(filtros, metadatos) };
  }, [metadatos, niveles, desde, hasta, filtros]);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos()
      .then((resultado) => { if (vivo) setMetadatos(resultado); })
      .catch((error: unknown) => {
        if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
      });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !consulta) return undefined;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    const espera = window.setTimeout(() => {
      // Un resumen por nivel: cada nivel trae sus propios totales del modelo.
      const porNivel = [
        api.resumen({ ...consulta, secundario: null, terciario: null }),
        consulta.secundario ? api.resumen({ ...consulta, terciario: null }) : Promise.resolve([]),
        consulta.secundario && consulta.terciario ? api.resumen(consulta) : Promise.resolve([]),
      ];
      void Promise.all([Promise.all(porNivel), api.kpis(consulta), api.tendencia(consulta).catch(() => [])])
        .then(([filasNivel, filasKpi, filasTendencia]) => {
          if (secuencia.current !== id) return;
          setResumenes(filasNivel.map((filas) => filas.map(datosFila)));
          setKpis(datosFila(filasKpi[0] ?? {}));
          const claveFecha = metadatos.fecha.columna;
          setTendencia(filasTendencia
            .map((fila) => ({ fecha: String(fila[claveFecha] ?? fila.Fecha ?? ''), venta: fila.VentaNeta }))
            .filter((punto): punto is { fecha: string; venta: number } => Boolean(punto.fecha) && typeof punto.venta === 'number')
            .sort((a, b) => a.fecha.localeCompare(b.fecha))
            .map((punto) => punto.venta));
          setCargandoDatos(false);
        })
        .catch((error: unknown) => {
          if (secuencia.current !== id) return;
          setErrorConsulta(error instanceof Error ? error.message : 'Power BI no pudo ejecutar la consulta.');
          setCargandoDatos(false);
        });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [api, metadatos, consulta]);

  const campos = useMemo(() => niveles.filter((campo): campo is CampoModelo => campo !== null), [niveles]);
  const grupos = useMemo(() => construirGrupos(campos, resumenes), [campos, resumenes]);
  const expandibles = useMemo(() => rutasExpandibles(grupos), [grupos]);
  const todoAbierto = expandibles.length > 0 && expandibles.every((ruta) => abiertos.has(ruta));

  const ventaTotal = aNumero(kpis, 'VentaNeta');
  const ventaAATotal = aNumero(kpis, 'VentaAA');
  const objetivoTotal = aNumero(kpis, 'Objetivo');
  const conversion = conversionFiable(aNumero(kpis, 'Conversion'));
  const refresco = metadatos?.salud.ultimoRefresco?.endTime;

  const alternar = (ruta: string) => setAbiertos((actuales) => {
    const siguiente = new Set(actuales);
    if (siguiente.has(ruta)) siguiente.delete(ruta);
    else siguiente.add(ruta);
    return siguiente;
  });

  const celdas = (fila: FilaDatos) => {
    const venta = aNumero(fila, 'VentaNeta');
    const ventaAA = aNumero(fila, 'VentaAA');
    const objetivo = aNumero(fila, 'Objetivo');
    const cuota = venta !== null && ventaTotal ? venta / ventaTotal : null;
    const cuotaAA = ventaAA !== null && ventaAATotal ? ventaAA / ventaAATotal : null;
    const difCuota = cuota !== null && cuotaAA !== null ? cuota - cuotaAA : null;
    const evolucion = venta !== null && ventaAA ? venta / ventaAA - 1 : aNumero(fila, 'VentasEvolucion');
    const vsObjetivo = venta !== null && objetivo ? venta / objetivo - 1 : null;
    const uptValor = aNumero(fila, 'UPT');
    const tickets = aNumero(fila, 'Tickets');
    return (
      <>
        <td className={estilos.inicioGrupo}>{porcentaje(cuota)}</td>
        <td className={estilos.fuerte}>{dinero(venta)}</td>
        <td className={estilos.inicioGrupo}>{dinero(objetivo)}</td>
        <td><Delta valor={vsObjetivo} /></td>
        <td className={estilos.inicioGrupo}>{dinero(ventaAA)}</td>
        <td><Delta valor={evolucion} /></td>
        <td><Delta valor={difCuota} unidad="p.p." /></td>
        <td className={estilos.inicioGrupo}>{tickets === null ? '—' : ENTERO.format(tickets)}</td>
        <td><Delta valor={aNumero(fila, 'TicketsEvolucion')} /></td>
        <td className={estilos.inicioGrupo}>{dinero(aNumero(fila, 'TicketMedio'))}</td>
        <td><Delta valor={aNumero(fila, 'TicketMedioEvolucion')} /></td>
        <td className={estilos.inicioGrupo}>{uptValor === null ? '—' : DOS_DECIMALES.format(uptValor)}</td>
        <td><Delta valor={aNumero(fila, 'UPTEvolucion')} /></td>
      </>
    );
  };

  if (cargandoPermisos) {
    return <SgiRetailShell><div className={estilos.estado}><span className={estilos.spinner} />Comprobando acceso al panel…</div></SgiRetailShell>;
  }
  if (!permitido) {
    return (
      <SgiRetailShell>
        <div className={estilos.estado}>
          <h1>No tienes acceso a este panel</h1>
          <p>El acceso se controla con los permisos del portal y del modelo semántico.</p>
          <Link to="/">Volver al portal</Link>
        </div>
      </SgiRetailShell>
    );
  }

  return (
    <SgiRetailShell metadatos={metadatos}>
      <div className={estilos.contenido}>
        <CabeceraFija>
          <header className={estilos.cabecera}>
            <div>
              <span className={estilos.antetitulo}>Retail</span>
              <h1>Desempeño de ventas</h1>
            </div>
            <p className={estilos.periodo}>
              {hasta ? <><strong>{fechaCorta(desde)} – {fechaCorta(hasta)}</strong><span>{filtros.periodo === 'Año' ? 'Año hasta la fecha' : `${filtros.periodo} hasta la fecha`}</span></> : 'Cargando periodo…'}
              <span className={estilos.refresco}>{refresco ? `Datos actualizados el ${FECHA_HORA.format(new Date(refresco))}` : 'Actualización del modelo no disponible'}</span>
            </p>
          </header>

          <BarraFiltrosRetail metadatos={metadatos} />
        </CabeceraFija>

        {errorInicial ? (
          <div className={estilos.error} role="alert">
            <strong>No se pudo conectar al modelo semántico SgiRetail</strong>
            <p>{errorInicial}</p>
          </div>
        ) : null}
        {errorConsulta ? (
          <div className={estilos.error} role="alert">
            <strong>La consulta al modelo ha fallado</strong>
            <p>{errorConsulta}</p>
          </div>
        ) : null}

        <section aria-labelledby="titulo-resumen" aria-busy={cargandoDatos}>
          <div className={estilos.tituloSeccion}>
            <h2 id="titulo-resumen">Resumen del periodo</h2>
            {cargandoDatos ? <span className={estilos.actualizando}><RefreshCw size={14} aria-hidden="true" /> Actualizando</span> : null}
          </div>
          <div className={`${estilos.tarjetasKpi} ${cargandoDatos ? estilos.atenuado : ''}`}>
            <article className={`${estilos.tarjetaKpi} ${estilos.tarjetaPrincipal}`}>
              <span className={estilos.kpiEtiqueta}>Venta neta con IVA</span>
              <div className={estilos.kpiCabecera}>
                <strong>{dineroCompacto(ventaTotal)}</strong>
                <GraficaMini valores={tendencia} />
              </div>
              <span className={estilos.kpiDetalle}>
                {objetivoTotal && ventaTotal !== null
                  ? <>Objetivo {dineroCompacto(objetivoTotal)} · <b>{porcentaje(ventaTotal / objetivoTotal)}</b> cumplido</>
                  : 'Sin objetivo para este periodo'}
              </span>
              <Evoluciones fila={kpis} prefijo="VentasEvolucion" />
            </article>
            <article className={estilos.tarjetaKpi}>
              <span className={estilos.kpiEtiqueta}>Ticket medio</span>
              <div className={estilos.kpiCabecera}><strong>{dinero(aNumero(kpis, 'TicketMedio'))}</strong></div>
              <span className={estilos.kpiDetalle}>{aNumero(kpis, 'Tickets') === null ? '—' : `${ENTERO.format(aNumero(kpis, 'Tickets')!)} tickets`}</span>
              <Evoluciones fila={kpis} prefijo="TicketMedioEvolucion" />
            </article>
            <article className={estilos.tarjetaKpi}>
              <span className={estilos.kpiEtiqueta}>Unidades por ticket</span>
              <div className={estilos.kpiCabecera}><strong>{aNumero(kpis, 'UPT') === null ? '—' : DOS_DECIMALES.format(aNumero(kpis, 'UPT')!)}</strong></div>
              <span className={estilos.kpiDetalle}>{aNumero(kpis, 'Cantidad') === null ? '—' : `${ENTERO.format(aNumero(kpis, 'Cantidad')!)} unidades`}</span>
              <Evoluciones fila={kpis} prefijo="UPTEvolucion" />
            </article>
            <article className={estilos.tarjetaKpi}>
              <span className={estilos.kpiEtiqueta}>Conversión</span>
              <div className={estilos.kpiCabecera}><strong>{porcentaje(conversion)}</strong></div>
              {conversion === null && kpis ? (
                <span className={estilos.kpiAviso}>Sin datos de tráfico fiables: el modelo apenas tiene entradas registradas para este periodo.</span>
              ) : (
                <>
                  <span className={estilos.kpiDetalle}>Tickets sobre entradas a tienda</span>
                  <Evoluciones fila={kpis} prefijo="ConversionEvolucion" />
                </>
              )}
            </article>
          </div>
        </section>

        <section className={estilos.seccionTabla} aria-labelledby="titulo-tabla">
          <div className={estilos.cabeceraTabla}>
            <div>
              <h2 id="titulo-tabla">Desglose</h2>
              <span>{textoDesglose(niveles)}</span>
            </div>
            {expandibles.length ? (
              <button
                type="button"
                className={estilos.botonSecundario}
                onClick={() => setAbiertos(todoAbierto ? new Set() : new Set(expandibles))}
              >
                {todoAbierto ? <ChevronsDownUp size={15} aria-hidden="true" /> : <ChevronsUpDown size={15} aria-hidden="true" />}
                {todoAbierto ? 'Contraer todo' : 'Expandir todo'}
              </button>
            ) : null}
          </div>
          <div className={`${estilos.tablaDesplazable} ${cargandoDatos ? estilos.atenuado : ''}`}>
            <table>
              <colgroup>
                <col className={estilos.colNombre} />
              </colgroup>
              <thead>
                <tr className={estilos.filaGrupos}>
                  <th rowSpan={2} scope="col" className={estilos.thNombre}>{etiquetaCampo(niveles[0]) || 'Desglose'}</th>
                  <th colSpan={2} scope="colgroup">Venta</th>
                  <th colSpan={2} scope="colgroup">Objetivo</th>
                  <th colSpan={3} scope="colgroup">Año anterior</th>
                  <th colSpan={2} scope="colgroup">Tickets</th>
                  <th colSpan={2} scope="colgroup">Ticket medio</th>
                  <th colSpan={2} scope="colgroup">UPT</th>
                </tr>
                <tr>
                  <th scope="col" title="Peso sobre la venta total del periodo" className={estilos.inicioGrupo}>Cuota</th>
                  <th scope="col" aria-sort="descending">Venta neta</th>
                  <th scope="col" className={estilos.inicioGrupo}>Objetivo</th>
                  <th scope="col" title="Venta sobre objetivo">vs obj.</th>
                  <th scope="col" className={estilos.inicioGrupo}>Venta AA</th>
                  <th scope="col" title="Evolución de la venta frente al año anterior">Evol.</th>
                  <th scope="col" title="Diferencia de cuota frente al año anterior, en puntos">Δ cuota</th>
                  <th scope="col" className={estilos.inicioGrupo}>Tickets</th>
                  <th scope="col" title="Evolución frente al año anterior">Evol.</th>
                  <th scope="col" className={estilos.inicioGrupo}>Importe</th>
                  <th scope="col" title="Evolución frente al año anterior">Evol.</th>
                  <th scope="col" className={estilos.inicioGrupo}>Unidades</th>
                  <th scope="col" title="Evolución frente al año anterior">Evol.</th>
                </tr>
              </thead>
              <tbody>
                {grupos.map((grupo) => (
                  <FilaGrupo key={grupo.ruta} grupo={grupo} profundidad={0} abiertos={abiertos} alternar={alternar} celdas={celdas} />
                ))}
                {grupos.length && kpis ? (
                  <tr className={estilos.filaTotal}>
                    <th scope="row">Total</th>
                    {celdas(kpis)}
                  </tr>
                ) : !cargandoDatos && !errorInicial && !errorConsulta && metadatos ? (
                  <tr><td className={estilos.vacio} colSpan={COLUMNAS}>No hay ventas para este periodo y estos filtros.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <footer className={estilos.pieTabla}>
            <span><b>AA</b>: mismo periodo del año anterior. <b>Cuota</b>: peso sobre la venta total. <b>Δ cuota</b>: puntos ganados o perdidos frente a la cuota del año anterior.</span>
            <span>{grupos.length ? `${grupos.length} ${grupos.length === 1 ? 'fila' : 'filas'} en el primer nivel` : ''}</span>
          </footer>
        </section>
      </div>
    </SgiRetailShell>
  );
}

// ------------------------------------------------------------ piezas

function GraficaMini({ valores }: { valores: number[] }) {
  if (valores.length < 2) return null;
  const puntos = valores.slice(-56);
  const minimo = Math.min(...puntos);
  const rango = Math.max(...puntos) - minimo || 1;
  const coordenadas = puntos.map((valor, indice) => {
    const x = (indice / (puntos.length - 1)) * 100;
    const y = 28 - ((valor - minimo) / rango) * 24;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const ultimo = coordenadas[coordenadas.length - 1]!.split(',');
  return (
    <svg className={estilos.graficaMini} viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={`Venta diaria de los últimos ${puntos.length} días`}>
      <title>{`Venta diaria, últimos ${puntos.length} días`}</title>
      <polyline points={coordenadas.join(' ')} vectorEffect="non-scaling-stroke" />
      <circle cx={ultimo[0]} cy={ultimo[1]} r="2" />
    </svg>
  );
}

const ETIQUETAS_EVOLUCION = [
  ['Anio', 'Año'],
  ['Mes', 'Mes'],
  ['Sem', 'Sem.'],
  ['Dia', 'Día'],
] as const;

/** Evolución frente al año anterior del acumulado de año, mes, semana y día. */
function Evoluciones({ fila, prefijo }: { fila: FilaDatos | null; prefijo: 'VentasEvolucion' | 'TicketMedioEvolucion' | 'UPTEvolucion' | 'ConversionEvolucion' }) {
  return (
    <div className={estilos.evoluciones}>
      <span className={estilos.evolucionesTitulo}>vs año anterior</span>
      <div className={estilos.chips}>
        {ETIQUETAS_EVOLUCION.map(([sufijo, etiqueta]) => {
          const valor = aNumero(fila, `${prefijo}${sufijo}` as CampoValor);
          const clase = valor === null ? estilos.chipNeutro : valor >= 0 ? estilos.chipPositivo : estilos.chipNegativo;
          const Icono = valor === null ? Minus : valor >= 0 ? ArrowUpRight : ArrowDownRight;
          return (
            <span key={sufijo} className={`${estilos.chip} ${clase}`} title={`${etiqueta}: ${variacion(valor)} frente al año anterior`}>
              <span className={estilos.chipEtiqueta}>{etiqueta}</span>
              <Icono size={12} aria-hidden="true" />
              {variacion(valor)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Delta({ valor, unidad = '%' }: { valor: number | null; unidad?: string }) {
  const clase = valor === null || Math.abs(valor) < 0.0005 ? estilos.neutro : valor > 0 ? estilos.positivo : estilos.negativo;
  return <span className={clase}>{variacion(valor, unidad)}</span>;
}

function FilaGrupo({
  grupo,
  profundidad,
  abiertos,
  alternar,
  celdas,
}: {
  grupo: GrupoTabla;
  profundidad: number;
  abiertos: Set<string>;
  alternar: (ruta: string) => void;
  celdas: (fila: FilaDatos) => ReactElement;
}) {
  const expandido = abiertos.has(grupo.ruta);
  return (
    <Fragment>
      <tr className={profundidad === 0 ? estilos.filaNivel1 : profundidad === 1 ? estilos.filaNivel2 : estilos.filaNivel3}>
        <th scope="row">
          <span className={estilos.nombreFila} style={{ paddingLeft: `${profundidad * 20}px` }}>
            {grupo.hijos.length ? (
              <button
                type="button"
                className={estilos.botonExpandir}
                onClick={() => alternar(grupo.ruta)}
                aria-expanded={expandido}
                aria-label={`${expandido ? 'Contraer' : 'Expandir'} ${grupo.clave}`}
              >
                {expandido ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
              </button>
            ) : <span className={estilos.botonExpandir} aria-hidden="true" />}
            <span className={estilos.textoFila} title={`${etiquetaCampo(grupo.campo)}: ${grupo.clave}`}>{grupo.clave}</span>
          </span>
        </th>
        {celdas(grupo.agregado)}
      </tr>
      {expandido ? grupo.hijos.map((hijo) => (
        <FilaGrupo key={hijo.ruta} grupo={hijo} profundidad={profundidad + 1} abiertos={abiertos} alternar={alternar} celdas={celdas} />
      )) : null}
    </Fragment>
  );
}
