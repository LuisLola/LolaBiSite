/*
 * Retail en el móvil. NO es la vista de escritorio encogida: es otra forma de
 * leer los mismos datos, pensada para el pulgar y para bajar de nivel.
 *
 * Tres niveles, siempre en este orden y siempre a la vista en la barra de
 * niveles:
 *
 *   1. Tipo de tienda   (TipoTienda)
 *   2. Tienda           (NombreTienda)
 *   3. A elegir         (las opciones del parámetro DimensionesB2C3 del modelo)
 *
 * Cada nivel pide al modelo su propio resumen con los filtros de los niveles de
 * arriba: los ratios (ticket medio, UPT, conversión) son los del modelo, no una
 * suma de filas hecha aquí. El nivel vive en la URL (?canal=&tienda=&campo=&item=),
 * así que el botón «atrás» del móvil sube un nivel en vez de salir del panel.
 */
import { ArrowDownRight, ArrowLeft, ArrowUpRight, ChevronDown, ChevronRight, Minus, RefreshCw, Store } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { inicioPeriodo, type NivelRetail } from '../fechasRetail';
import { useSgiRetailPageAccess } from '../ReportShell';
import {
  claveDimension,
  type CampoModelo,
  type FilaResultado,
  type FiltrosPanel,
  type MetadatosDesempeno,
  useSgiRetail,
} from '../sgiretailDashboard';
import estilos from './MovilRetailPage.module.css';
import { Leopardo } from '../../../ui/MarcaLC';

const PERIODOS: NivelRetail[] = ['Día', 'Semana', 'Mes', 'Año'];
const NUMERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const DOS_DECIMALES = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FECHA_CORTA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const FECHA_LARGA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const ACTUALIZADO = new Intl.DateTimeFormat('es-ES', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
});

interface EventoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface Fila {
  nombre: string;
  venta: number | null;
  ventaAA: number | null;
  evolucion: number | null;
  objetivo: number | null;
}

// ----------------------------------------------------------------- formato

function numero(fila: FilaResultado | null | undefined, clave: string): number | null {
  const valor = fila?.[clave];
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function dinero(valor: number | null): string {
  if (valor === null) return '—';
  const absoluto = Math.abs(valor);
  if (absoluto >= 1_000_000) return `${DOS_DECIMALES.format(valor / 1_000_000)} M€`;
  if (absoluto >= 10_000) return `${DECIMAL.format(valor / 1_000)} mil €`;
  return `${NUMERO.format(valor)} €`;
}

function porcentaje(valor: number | null, decimales = 1): string {
  if (valor === null) return '—';
  const formato = decimales === 0 ? NUMERO : DECIMAL;
  return `${formato.format(valor * 100)} %`;
}

function conSigno(valor: number): string {
  const redondeado = Math.round(valor * 1000) / 10;
  return `${redondeado > 0 ? '+' : redondeado < 0 ? '−' : ''}${DECIMAL.format(Math.abs(redondeado))} %`;
}

/**
 * La conversión del modelo es tickets / entradas de tráfico. Con el tráfico
 * casi vacío (dic. 2026: 90 entradas en todo el año) sale 1.487, que pintado
 * como porcentaje es 148.721 %. Un ratio así no es un dato: es la ausencia de
 * él, y se enseña como tal.
 */
function conversionFiable(valor: number | null): number | null {
  return valor !== null && valor >= 0 && valor <= 1 ? valor : null;
}

function rango(desde: string, hasta: string): string {
  if (!hasta) return 'Cargando periodo…';
  const fin = FECHA_LARGA.format(new Date(`${hasta}T00:00:00Z`));
  return desde === hasta ? fin : `${FECHA_CORTA.format(new Date(`${desde}T00:00:00Z`))} – ${fin}`;
}

function aFila(fila: FilaResultado, columna: string): Fila {
  const nombre = fila[columna];
  const venta = numero(fila, 'VentaNeta');
  const ventaAA = numero(fila, 'VentaAA');
  return {
    nombre: typeof nombre === 'string' && nombre.trim() ? nombre : 'Sin valor',
    venta,
    ventaAA,
    evolucion: numero(fila, 'VentasEvolucion') ?? (venta !== null && ventaAA ? venta / ventaAA - 1 : null),
    objetivo: numero(fila, 'Objetivo'),
  };
}

/** Campos elegibles para el tercer nivel: el parámetro del modelo, sin repetir los dos fijos. */
function opcionesTercerNivel(metadatos: MetadatosDesempeno | null): CampoModelo[] {
  const fijos = new Set(['TipoTienda', 'NombreTienda']);
  return (metadatos?.dimensionesB2C[2] ?? []).filter((campo) => !(campo.tabla === 'LOL_PBITIENDAS' && fijos.has(campo.columna)));
}

/** Nombre legible del campo: el parámetro trae nombres de columna («Descripcion_familia_agregada»). */
function etiquetaCampo(campo: CampoModelo): string {
  const legibles: Record<string, string> = {
    Categoria: 'Categoría',
    Descripcion_familia_agregada: 'Familia',
    Nombre_familia: 'Familia detallada',
    Subfamilia: 'Subfamilia',
    GrupodeArt: 'Grupo de artículo',
    ResponsableTienda: 'Responsable',
    AreaManager: 'Area manager',
    Territorio: 'Territorio',
    MesTexto: 'Mes',
    NombreSemana: 'Semana',
    NombreDíaCorto: 'Día de la semana',
    Año: 'Año',
  };
  return legibles[campo.columna] ?? campo.etiqueta.replace(/_/gu, ' ');
}

/** «Lola - LC VALENCIA Jorge Juan» → «VALENCIA Jorge Juan»: en móvil el prefijo común solo resta. */
function nombreCorto(nombre: string | null): string | null {
  return nombre ? nombre.replace(/^Lola\s*-\s*(LC\s+)?/iu, '') || nombre : nombre;
}

// ------------------------------------------------------------------- página

export function MovilRetailPage() {
  const { cargando: cargandoPermiso, permitido } = useSgiRetailPageAccess('movil');
  const api = useSgiRetail();
  const [parametros, setParametros] = useSearchParams();
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [periodo, setPeriodo] = useState<NivelRetail>('Día');
  const [hasta, setHasta] = useState('');
  const [filas, setFilas] = useState<Fila[]>([]);
  const [kpis, setKpis] = useState<FilaResultado | null>(null);
  const [cargandoLista, setCargandoLista] = useState(false);
  const [cargandoKpis, setCargandoKpis] = useState(false);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [eventoInstalacion, setEventoInstalacion] = useState<EventoInstalacion | null>(null);
  const secuenciaLista = useRef(0);
  const secuenciaKpis = useRef(0);

  const canal = parametros.get('canal');
  const tienda = canal ? parametros.get('tienda') : null;
  const item = tienda ? parametros.get('item') : null;
  const nivel = tienda ? 2 : canal ? 1 : 0;
  const desde = useMemo(() => (hasta ? inicioPeriodo(periodo, hasta) : ''), [periodo, hasta]);

  const campoCanal = metadatos?.filtrosModelo.canal ?? null;
  const campoTienda = metadatos?.filtrosModelo.nombreTienda ?? null;
  const opciones3 = useMemo(() => opcionesTercerNivel(metadatos), [metadatos]);
  const campo3 = useMemo(() => {
    const pedido = parametros.get('campo');
    return opciones3.find((campo) => campo.columna === pedido)
      ?? opciones3.find((campo) => campo.columna === 'Categoria')
      ?? opciones3[0]
      ?? null;
  }, [opciones3, parametros]);
  const campoLista = [campoCanal, campoTienda, campo3][nivel] ?? null;

  useEffect(() => {
    const capturar = (evento: Event) => {
      evento.preventDefault();
      setEventoInstalacion(evento as EventoInstalacion);
    };
    window.addEventListener('beforeinstallprompt', capturar);
    return () => window.removeEventListener('beforeinstallprompt', capturar);
  }, []);

  useEffect(() => {
    if (cargandoPermiso || !permitido) return;
    let vigente = true;
    void api.metadatos()
      .then((resultado) => {
        if (!vigente) return;
        setMetadatos(resultado);
        setHasta((actual) => actual || resultado.fechaMaxima);
      })
      .catch((error: unknown) => {
        if (vigente) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
      });
    return () => { vigente = false; };
  }, [api, cargandoPermiso, permitido]);

  /** Filtros de los niveles por encima del que se lista (y, para los KPI, el elemento elegido). */
  const filtrosPadre = useCallback((incluirItem: boolean): FiltrosPanel['dimensionesFiltradas'] => {
    const filtros: NonNullable<FiltrosPanel['dimensionesFiltradas']> = [];
    if (canal && campoCanal) filtros.push({ campo: campoCanal, valor: canal });
    if (tienda && campoTienda) filtros.push({ campo: campoTienda, valor: tienda });
    if (incluirItem && item && campo3) filtros.push({ campo: campo3, valor: item });
    return filtros;
  }, [canal, tienda, item, campoCanal, campoTienda, campo3]);

  useEffect(() => {
    if (!metadatos || !campoLista || !hasta || desde > hasta) return;
    const id = ++secuenciaLista.current;
    setCargandoLista(true);
    setErrorConsulta(null);
    void api.resumen({
      desde, hasta, periodo, categoria: 'Todas',
      principal: campoLista, secundario: null,
      dimensionesFiltradas: filtrosPadre(false),
    })
      .then((resultado) => {
        if (secuenciaLista.current !== id) return;
        setFilas(resultado.map((fila) => aFila(fila, campoLista.columna)).sort((a, b) => (b.venta ?? 0) - (a.venta ?? 0)));
        setCargandoLista(false);
      })
      .catch((error: unknown) => {
        if (secuenciaLista.current !== id) return;
        setFilas([]);
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudo consultar este nivel.');
        setCargandoLista(false);
      });
    return () => { if (secuenciaLista.current === id) secuenciaLista.current += 1; };
  }, [api, metadatos, campoLista, desde, hasta, periodo, filtrosPadre]);

  useEffect(() => {
    if (!metadatos || !campoCanal || !hasta || desde > hasta) return;
    const id = ++secuenciaKpis.current;
    setCargandoKpis(true);
    void api.kpis({
      desde, hasta, periodo, categoria: 'Todas',
      principal: campoCanal, secundario: null,
      dimensionesFiltradas: filtrosPadre(true),
    })
      .then((resultado) => {
        if (secuenciaKpis.current !== id) return;
        setKpis(resultado[0] ?? null);
        setCargandoKpis(false);
      })
      .catch((error: unknown) => {
        if (secuenciaKpis.current !== id) return;
        setKpis(null);
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudieron consultar los indicadores.');
        setCargandoKpis(false);
      });
    return () => { if (secuenciaKpis.current === id) secuenciaKpis.current += 1; };
  }, [api, metadatos, campoCanal, desde, hasta, periodo, filtrosPadre]);

  // ------------------------------------------------------------ navegación

  /** Bajar de nivel apila historial; cambiar de campo o de elemento lo sustituye. */
  const navegar = useCallback((cambios: Record<string, string | null>, apilar: boolean) => {
    const siguiente = new URLSearchParams(parametros);
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor === null) siguiente.delete(clave);
      else siguiente.set(clave, valor);
    }
    setParametros(siguiente, { replace: !apilar });
  }, [parametros, setParametros]);

  const irANivel = (destino: 0 | 1) => {
    if (destino === 0) navegar({ canal: null, tienda: null, item: null }, true);
    else navegar({ tienda: null, item: null }, true);
  };

  const tocarFila = (nombre: string) => {
    if (nivel === 0) navegar({ canal: nombre, tienda: null, item: null }, true);
    else if (nivel === 1) navegar({ tienda: nombre, item: null }, true);
    else navegar({ item: item === nombre ? null : nombre }, false);
  };

  const subir = () => {
    if (nivel === 2 && item) navegar({ item: null }, false);
    else if (nivel === 2) irANivel(1);
    else irANivel(0);
  };

  const instalar = async () => {
    if (!eventoInstalacion) return;
    await eventoInstalacion.prompt();
    await eventoInstalacion.userChoice;
    setEventoInstalacion(null);
  };

  // ---------------------------------------------------------------- vista

  if (cargandoPermiso) {
    return <div className={`${estilos.raiz} ${estilos.estado} portalBiRaiz`}><span className={estilos.spinner} />Comprobando acceso a Retail…</div>;
  }
  if (!permitido) {
    return (
      <div className={`${estilos.raiz} ${estilos.estado} portalBiRaiz`}>
        <h1>Acceso no disponible</h1>
        <p>Tu usuario no tiene acceso al panel de desempeño de Retail.</p>
        <Link to="/">Volver al portal</Link>
      </div>
    );
  }

  const venta = numero(kpis, 'VentaNeta');
  const objetivo = numero(kpis, 'Objetivo');
  const ventaAA = numero(kpis, 'VentaAA');
  const evolucion = numero(kpis, 'VentasEvolucion') ?? (venta !== null && ventaAA ? venta / ventaAA - 1 : null);
  const avanceObjetivo = venta !== null && objetivo ? venta / objetivo : null;
  const conversion = conversionFiable(numero(kpis, 'Conversion'));
  const ambito = item ?? nombreCorto(tienda) ?? canal ?? 'Total Retail';
  const totalLista = filas.reduce((suma, fila) => suma + Math.max(0, fila.venta ?? 0), 0);
  const maximoLista = Math.max(1, ...filas.map((fila) => fila.venta ?? 0));
  const refresco = metadatos?.salud.ultimoRefresco?.endTime;
  const tituloLista = nivel === 0
    ? 'Por tipo de tienda'
    : nivel === 1
      ? `Tiendas · ${canal}`
      : `${campo3 ? etiquetaCampo(campo3) : 'Detalle'} · ${nombreCorto(tienda)}`;

  return (
    <div className={`${estilos.raiz} portalBiRaiz`}>
      <main className={estilos.app}>
        <header className={estilos.cabecera}>
          {nivel > 0 || item ? (
            <button type="button" className={estilos.botonIcono} onClick={subir} aria-label="Subir un nivel">
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          ) : (
            <Link to="/desempeno-ventas" className={estilos.marca} aria-label="Abrir el panel completo de desempeño"><Leopardo className={estilos.marcaLeopardo} /></Link>
          )}
          <div className={estilos.cabeceraTexto}>
            <strong>Retail</strong>
            <span>{rango(desde, hasta)}</span>
          </div>
          {eventoInstalacion ? (
            <button type="button" className={estilos.instalar} onClick={() => void instalar()}>Instalar</button>
          ) : <span className={estilos.botonIcono} aria-hidden="true" />}
        </header>

        <nav className={estilos.niveles} aria-label="Niveles de detalle">
          <Paso
            numero={1}
            etiqueta="Tipo tienda"
            valor={canal ?? 'Todos'}
            estado={nivel === 0 ? 'actual' : 'hecho'}
            onClick={nivel > 0 ? () => irANivel(0) : undefined}
          />
          <ChevronRight className={estilos.separadorPaso} size={14} aria-hidden="true" />
          <Paso
            numero={2}
            etiqueta="Tienda"
            valor={nombreCorto(tienda) ?? (canal ? 'Todas' : '—')}
            estado={nivel === 1 ? 'actual' : nivel > 1 ? 'hecho' : 'pendiente'}
            onClick={nivel > 1 ? () => irANivel(1) : undefined}
          />
          <ChevronRight className={estilos.separadorPaso} size={14} aria-hidden="true" />
          <div className={`${estilos.paso} ${nivel === 2 ? estilos.pasoActual : estilos.pasoPendiente} ${estilos.pasoSelector}`} aria-current={nivel === 2 ? 'step' : undefined}>
            <span className={estilos.pasoNumero}>3</span>
            <label className={estilos.pasoTexto}>
              <span className={estilos.pasoEtiqueta}>Nivel 3 <ChevronDown size={11} aria-hidden="true" /></span>
              <select
                aria-label="Campo del tercer nivel"
                value={campo3 ? claveDimension(campo3) : ''}
                onChange={(evento) => {
                  const elegido = opciones3.find((campo) => claveDimension(campo) === evento.target.value);
                  if (elegido) navegar({ campo: elegido.columna, item: null }, false);
                }}
              >
                {opciones3.map((campo) => (
                  <option key={claveDimension(campo)} value={claveDimension(campo)}>{etiquetaCampo(campo)}</option>
                ))}
              </select>
            </label>
          </div>
        </nav>

        <div className={estilos.cuerpo}>
          <section className={estilos.controles} aria-label="Periodo">
            <div className={estilos.segmentos} role="group" aria-label="Agrupar periodo">
              {PERIODOS.map((opcion) => (
                <button key={opcion} type="button" aria-pressed={periodo === opcion} className={periodo === opcion ? estilos.segmentoActivo : ''} onClick={() => setPeriodo(opcion)}>
                  {opcion}
                </button>
              ))}
            </div>
            <label className={estilos.fecha}>
              <input
                type="date"
                aria-label="Datos hasta"
                value={hasta}
                min={metadatos?.fechaMinima || undefined}
                max={metadatos?.fechaMaxima || undefined}
                onChange={(evento) => evento.target.value && setHasta(evento.target.value)}
              />
            </label>
          </section>

          <section className={estilos.hero} aria-live="polite" aria-busy={cargandoKpis}>
            <div className={estilos.heroCabecera}>
              <span className={estilos.heroAmbito}>{ambito}</span>
              {item && campo3 ? <span className={estilos.heroFiltro}>{etiquetaCampo(campo3)}</span> : null}
            </div>
            <span className={estilos.heroEtiqueta}>Venta neta con IVA</span>
            <strong className={`${estilos.heroCifra} ${cargandoKpis ? estilos.atenuado : ''}`}>{dinero(venta)}</strong>
            <div className={estilos.heroComparativas}>
              <div>
                <span>vs año anterior</span>
                <Variacion valor={evolucion} sobreOscuro />
                <small>{dinero(ventaAA)}</small>
              </div>
              <div>
                <span>Objetivo</span>
                <strong>{avanceObjetivo === null ? '—' : porcentaje(avanceObjetivo, 0)}</strong>
                <small>{dinero(objetivo)}</small>
              </div>
            </div>
            {avanceObjetivo !== null ? (
              <div
                className={estilos.medidor}
                role="meter"
                aria-label="Avance sobre el objetivo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Math.min(avanceObjetivo, 1) * 100)}
              >
                <span style={{ width: `${Math.min(avanceObjetivo, 1) * 100}%` }} />
              </div>
            ) : null}
          </section>

          <section className={estilos.indicadores} aria-label="Indicadores del periodo">
            <Indicador titulo="Ticket medio" valor={dinero(numero(kpis, 'TicketMedio'))} evolucion={numero(kpis, 'TicketMedioEvolucion')} cargando={cargandoKpis} />
            <Indicador titulo="UPT" valor={numero(kpis, 'UPT') === null ? '—' : DOS_DECIMALES.format(numero(kpis, 'UPT')!)} evolucion={numero(kpis, 'UPTEvolucion')} cargando={cargandoKpis} />
            <Indicador titulo="Tickets" valor={numero(kpis, 'Tickets') === null ? '—' : NUMERO.format(numero(kpis, 'Tickets')!)} evolucion={numero(kpis, 'TicketsEvolucion')} cargando={cargandoKpis} />
            <Indicador
              titulo="Conversión"
              valor={conversion === null ? '—' : porcentaje(conversion)}
              nota={conversion === null ? 'Sin datos de tráfico' : undefined}
              cargando={cargandoKpis}
            />
          </section>

          {errorInicial || errorConsulta ? (
            <div className={estilos.error} role="alert">
              <strong>{errorInicial ? 'No se pudo conectar al modelo SgiRetail' : 'No se pudo actualizar este nivel'}</strong>
              <p>{errorInicial ?? errorConsulta}</p>
            </div>
          ) : null}

          <section className={estilos.lista} aria-labelledby="titulo-lista">
            <div className={estilos.listaCabecera}>
              <div>
                <span className={estilos.listaNivel}>Nivel {nivel + 1} de 3</span>
                <h2 id="titulo-lista">{tituloLista}</h2>
              </div>
              {cargandoLista
                ? <span className={estilos.actualizando}><RefreshCw size={13} aria-hidden="true" /> Actualizando</span>
                : <span className={estilos.listaCuenta}>{filas.length} · por venta</span>}
            </div>
            {nivel === 2 ? (
              <p className={estilos.listaAyuda}>{item ? `Indicadores filtrados por «${item}». Tócalo otra vez para quitar el filtro.` : 'Toca una fila para ver sus indicadores arriba.'}</p>
            ) : null}

            <ol className={`${estilos.filas} ${cargandoLista ? estilos.atenuado : ''}`}>
              {filas.map((fila) => {
                const cuota = totalLista && fila.venta !== null && fila.venta > 0 ? fila.venta / totalLista : null;
                const seleccionada = nivel === 2 && item === fila.nombre;
                return (
                  <li key={fila.nombre}>
                    <button
                      type="button"
                      className={`${estilos.fila} ${seleccionada ? estilos.filaSeleccionada : ''}`}
                      aria-pressed={nivel === 2 ? seleccionada : undefined}
                      onClick={() => tocarFila(fila.nombre)}
                    >
                      <span className={estilos.filaNombre}>
                        {nivel === 1 ? <Store size={14} aria-hidden="true" /> : null}
                        <span>{nivel === 1 ? nombreCorto(fila.nombre) : fila.nombre}</span>
                      </span>
                      <span className={estilos.filaVenta}>{dinero(fila.venta)}</span>
                      <span className={estilos.barra} aria-hidden="true">
                        <span style={{ width: `${Math.max(0, (fila.venta ?? 0) / maximoLista) * 100}%` }} />
                      </span>
                      <span className={estilos.filaDatos}>
                        <span>{cuota === null ? (fila.venta !== null && fila.venta < 0 ? 'Más devoluciones que ventas' : 'Sin ventas') : `${porcentaje(cuota)} del total`}</span>
                        <Variacion valor={fila.evolucion} compacta />
                      </span>
                      {nivel < 2 ? <ChevronRight className={estilos.filaFlecha} size={18} aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ol>
            {!cargandoLista && !filas.length && !errorConsulta && !errorInicial ? (
              <p className={estilos.vacio}>No hay ventas en este nivel para el periodo elegido.</p>
            ) : null}
          </section>

          <footer className={estilos.pie}>
            <span>{refresco ? `Datos actualizados ${ACTUALIZADO.format(new Date(refresco))}` : 'Actualización del modelo no disponible'}</span>
            <Link to="/desempeno-ventas">Panel completo</Link>
            {!eventoInstalacion ? (
              <details>
                <summary>Añadir a la pantalla de inicio</summary>
                <p>iPhone: en Safari, Compartir → «Añadir a pantalla de inicio». Android: menú del navegador → «Instalar aplicación».</p>
              </details>
            ) : null}
          </footer>
        </div>
      </main>
    </div>
  );
}

// ------------------------------------------------------------ componentes

function Paso({
  numero: posicion,
  etiqueta,
  valor,
  estado,
  onClick,
}: {
  numero: number;
  etiqueta: string;
  valor: string;
  estado: 'hecho' | 'actual' | 'pendiente';
  onClick?: () => void;
}) {
  const clase = `${estilos.paso} ${estado === 'actual' ? estilos.pasoActual : estado === 'hecho' ? estilos.pasoHecho : estilos.pasoPendiente}`;
  const contenido = (
    <>
      <span className={estilos.pasoNumero}>{posicion}</span>
      <span className={estilos.pasoTexto}>
        <span className={estilos.pasoEtiqueta}>{etiqueta}</span>
        <span className={estilos.pasoValor}>{valor}</span>
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className={clase} onClick={onClick} aria-label={`Volver a ${etiqueta}: ${valor}`}>{contenido}</button>
  ) : (
    <div className={clase} aria-current={estado === 'actual' ? 'step' : undefined}>{contenido}</div>
  );
}

function Variacion({ valor, compacta = false, sobreOscuro = false }: { valor: number | null; compacta?: boolean; sobreOscuro?: boolean }) {
  const clase = [
    estilos.variacion,
    compacta ? estilos.variacionCompacta : '',
    sobreOscuro ? estilos.variacionOscuro : '',
    valor === null ? estilos.neutra : valor >= 0 ? estilos.sube : estilos.baja,
  ].join(' ');
  if (valor === null) {
    return <span className={clase} aria-label="Sin comparativa"><Minus size={12} aria-hidden="true" />—</span>;
  }
  const Icono = valor >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={clase} aria-label={`${conSigno(valor)} frente al año anterior`}>
      <Icono size={compacta ? 12 : 14} aria-hidden="true" />
      {conSigno(valor)}
    </span>
  );
}

function Indicador({
  titulo,
  valor,
  evolucion = null,
  nota,
  cargando,
}: {
  titulo: string;
  valor: string;
  evolucion?: number | null;
  nota?: string;
  cargando: boolean;
}) {
  return (
    <article className={`${estilos.indicador} ${cargando ? estilos.atenuado : ''}`}>
      <span className={estilos.indicadorTitulo}>{titulo}</span>
      <strong>{valor}</strong>
      {nota ? <small className={estilos.indicadorNota}>{nota}</small> : <Variacion valor={evolucion} compacta />}
    </article>
  );
}
