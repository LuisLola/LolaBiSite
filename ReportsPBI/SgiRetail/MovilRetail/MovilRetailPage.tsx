import { ArrowLeft, CalendarDays, ChevronRight, RefreshCw, Store } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  cargarMetadatosDesempeno,
  consultarModelo,
  crearConsultaKpis,
  crearConsultaResumen,
  type CampoModelo,
  type FilaResultado,
  type FiltrosPanel,
  type MetadatosDesempeno,
} from '../sgiretailDashboard';
import { inicioPeriodo, type NivelRetail } from '../fechasRetail';
import { useSgiRetailPageAccess } from '../ReportShell';
import estilos from './MovilRetailPage.module.css';

const FECHA_INICIAL = '2026-12-05';
const NIVELES: NivelRetail[] = ['Día', 'Semana', 'Mes'];
const NUMERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const PORCENTAJE_CERO_DECIMALES = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: false });
const PORCENTAJE_UN_DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
const PORCENTAJE_DOS_DECIMALES = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 2, useGrouping: false });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

type FilaMovil = FilaResultado & {
  VentaNeta?: number | null;
  Objetivo?: number | null;
  VentaAA?: number | null;
  VentasEvolucion?: number | null;
  Tickets?: number | null;
  TicketMedio?: number | null;
  UPT?: number | null;
  Conversion?: number | null;
  Atraccion?: number | null;
};

type GrupoMovil = { nombre: string; filas: FilaMovil[]; agregado: FilaMovil };

interface EventoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function valor(fila: FilaResultado | null | undefined, clave: string): number | null {
  const numero = fila?.[clave];
  if (typeof numero === 'number' && Number.isFinite(numero)) return numero;
  if (typeof numero === 'string' && numero.trim()) {
    const convertido = Number(numero);
    return Number.isFinite(convertido) ? convertido : null;
  }
  return null;
}

function texto(fila: FilaResultado, clave: string): string {
  const dato = fila[clave];
  return typeof dato === 'string' && dato.trim() ? dato : 'Sin nombre';
}

function dinero(cantidad: number | null | undefined): string {
  if (cantidad == null || !Number.isFinite(cantidad)) return '—';
  if (Math.abs(cantidad) >= 1_000_000) return `${DECIMAL.format(cantidad / 1_000_000)} M €`;
  if (Math.abs(cantidad) >= 10_000) return `${DECIMAL.format(cantidad / 1_000)} mil €`;
  return `${NUMERO.format(cantidad)} €`;
}

function porcentaje(cantidad: number | null | undefined, decimales: 0 | 1 | 2 = 2): string {
  if (cantidad == null || !Number.isFinite(cantidad)) return '—';
  const formato = decimales === 0
    ? PORCENTAJE_CERO_DECIMALES
    : decimales === 1
      ? PORCENTAJE_UN_DECIMAL
      : PORCENTAJE_DOS_DECIMALES;
  return `${formato.format(cantidad * 100)}%`;
}

function cambioTexto(cantidad: number | null | undefined): string {
  if (cantidad == null || !Number.isFinite(cantidad)) return 'Sin comparativa disponible';
  const valorCambio = cantidad * 100;
  return `${valorCambio >= 0 ? '+' : '−'}${NUMERO.format(Math.abs(Math.round(valorCambio)))}% frente al año anterior`;
}

function agregar(filas: FilaMovil[]): FilaMovil {
  const sumar = (campo: string) => {
    const valores = filas.map((fila) => valor(fila, campo)).filter((dato): dato is number => dato !== null);
    return valores.length ? valores.reduce((total, dato) => total + dato, 0) : null;
  };
  const venta = sumar('VentaNeta');
  const ventaAA = sumar('VentaAA');
  const tickets = sumar('Tickets');
  const cantidad = sumar('Cantidad');
  return {
    VentaNeta: venta,
    Objetivo: sumar('Objetivo'),
    VentaAA: ventaAA,
    VentasEvolucion: venta !== null && ventaAA ? venta / ventaAA - 1 : null,
    Tickets: tickets,
    TicketMedio: venta !== null && tickets ? venta / tickets : null,
    UPT: cantidad !== null && tickets ? cantidad / tickets : null,
  };
}

function fechaPeriodo(desde: string, hasta: string): string {
  const primero = FECHA.format(new Date(`${desde}T00:00:00Z`));
  const ultimo = FECHA.format(new Date(`${hasta}T00:00:00Z`));
  return desde === hasta ? primero : `${primero} – ${ultimo}`;
}

function buscarDimension(metadatos: MetadatosDesempeno, columna: string): CampoModelo | null {
  return metadatos.dimensiones.find((dimension) => dimension.columna === columna) ?? null;
}

export function MovilRetailPage() {
  const { cargando: cargandoPermiso, permitido } = useSgiRetailPageAccess('desempeno');
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [dimensionCanal, setDimensionCanal] = useState<CampoModelo | null>(null);
  const [dimensionTienda, setDimensionTienda] = useState<CampoModelo | null>(null);
  const [filas, setFilas] = useState<FilaMovil[]>([]);
  const [kpis, setKpis] = useState<FilaMovil | null>(null);
  const [nivel, setNivel] = useState<NivelRetail>('Día');
  const [hasta, setHasta] = useState(FECHA_INICIAL);
  const [canal, setCanal] = useState<string | null>(null);
  const [tienda, setTienda] = useState<string | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [cargandoResumen, setCargandoResumen] = useState(false);
  const [cargandoKpis, setCargandoKpis] = useState(false);
  const [actualizado, setActualizado] = useState<string | null>(null);
  const [eventoInstalacion, setEventoInstalacion] = useState<EventoInstalacion | null>(null);
  const secuenciaResumen = useRef(0);
  const secuenciaKpis = useRef(0);
  const desde = useMemo(() => inicioPeriodo(nivel, hasta), [nivel, hasta]);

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
    void cargarMetadatosDesempeno()
      .then((resultado) => {
        if (!vigente) return;
        const canalReal = buscarDimension(resultado, 'TipoTienda');
        const tiendaReal = buscarDimension(resultado, 'NombreTienda');
        setMetadatos(resultado);
        setDimensionCanal(canalReal ?? tiendaReal);
        setDimensionTienda(tiendaReal && tiendaReal.columna !== canalReal?.columna ? tiendaReal : null);
        setActualizado(resultado.salud.ultimoRefresco?.endTime ?? null);
      })
      .catch((error: unknown) => {
        if (vigente) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
      });
    return () => { vigente = false; };
  }, [cargandoPermiso, permitido]);

  useEffect(() => {
    if (!metadatos || !dimensionCanal || desde > hasta) return;
    const id = ++secuenciaResumen.current;
    const filtros: FiltrosPanel = {
      desde,
      hasta,
      periodo: nivel,
      categoria: 'Todas',
      principal: dimensionCanal,
      secundario: dimensionTienda,
    };
    setCargandoResumen(true);
    setErrorConsulta(null);
    void consultarModelo(crearConsultaResumen(metadatos, filtros))
      .then((resultado) => {
        if (secuenciaResumen.current !== id) return;
        setFilas(resultado as FilaMovil[]);
        setCargandoResumen(false);
      })
      .catch((error: unknown) => {
        if (secuenciaResumen.current !== id) return;
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudo consultar el resumen de tiendas.');
        setCargandoResumen(false);
      });
    return () => { if (secuenciaResumen.current === id) secuenciaResumen.current += 1; };
  }, [metadatos, dimensionCanal, dimensionTienda, desde, hasta, nivel]);

  const filtrosKpis = useMemo<FiltrosPanel | null>(() => {
    if (!metadatos || !dimensionCanal) return null;
    const dimensionesFiltradas: Array<{ campo: CampoModelo; valor: string }> = [];
    if (canal) dimensionesFiltradas.push({ campo: dimensionCanal, valor: canal });
    if (tienda && dimensionTienda) dimensionesFiltradas.push({ campo: dimensionTienda, valor: tienda });
    return {
      desde,
      hasta,
      periodo: nivel,
      categoria: 'Todas',
      principal: dimensionCanal,
      secundario: null,
      dimensionesFiltradas,
    };
  }, [metadatos, dimensionCanal, dimensionTienda, desde, hasta, nivel, canal, tienda]);

  useEffect(() => {
    if (!metadatos || !filtrosKpis) return;
    const id = ++secuenciaKpis.current;
    setCargandoKpis(true);
    void consultarModelo(crearConsultaKpis(metadatos, filtrosKpis))
      .then((resultado) => {
        if (secuenciaKpis.current !== id) return;
        setKpis((resultado[0] as FilaMovil | undefined) ?? null);
        setCargandoKpis(false);
      })
      .catch((error: unknown) => {
        if (secuenciaKpis.current !== id) return;
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudieron consultar los indicadores.');
        setCargandoKpis(false);
      });
    return () => { if (secuenciaKpis.current === id) secuenciaKpis.current += 1; };
  }, [metadatos, filtrosKpis]);

  const grupos = useMemo<GrupoMovil[]>(() => {
    if (!dimensionCanal) return [];
    const gruposPorNombre = new Map<string, FilaMovil[]>();
    for (const fila of filas) {
      const nombre = texto(fila, dimensionCanal.columna);
      const grupo = gruposPorNombre.get(nombre) ?? [];
      grupo.push(fila);
      gruposPorNombre.set(nombre, grupo);
    }
    return [...gruposPorNombre.entries()]
      .map(([nombre, filasCanal]) => ({ nombre, filas: filasCanal, agregado: agregar(filasCanal) }))
      .sort((a, b) => (valor(b.agregado, 'VentaNeta') ?? 0) - (valor(a.agregado, 'VentaNeta') ?? 0));
  }, [filas, dimensionCanal]);

  const grupoSeleccionado = grupos.find((grupo) => grupo.nombre === canal) ?? null;
  const tiendas = useMemo<GrupoMovil[]>(() => {
    if (!grupoSeleccionado || !dimensionTienda) return [];
    const tiendasPorNombre = new Map<string, FilaMovil[]>();
    for (const fila of grupoSeleccionado.filas) {
      const nombre = texto(fila, dimensionTienda.columna);
      const grupo = tiendasPorNombre.get(nombre) ?? [];
      grupo.push(fila);
      tiendasPorNombre.set(nombre, grupo);
    }
    return [...tiendasPorNombre.entries()]
      .map(([nombre, filasTienda]) => ({ nombre, filas: filasTienda, agregado: agregar(filasTienda) }))
      .sort((a, b) => (valor(b.agregado, 'VentaNeta') ?? 0) - (valor(a.agregado, 'VentaNeta') ?? 0));
  }, [grupoSeleccionado, dimensionTienda]);

  const totalVentas = valor(kpis, 'VentaNeta');
  const actualizacion = actualizado
    ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(actualizado))
    : 'Actualización del modelo no disponible';

  const cambiarNivel = useCallback((siguiente: NivelRetail) => setNivel(siguiente), []);
  const volverAtras = () => {
    if (tienda) setTienda(null);
    else setCanal(null);
  };
  const instalar = async () => {
    if (!eventoInstalacion) return;
    await eventoInstalacion.prompt();
    await eventoInstalacion.userChoice;
    setEventoInstalacion(null);
  };

  if (cargandoPermiso) return <div className={`${estilos.raiz} ${estilos.estado} portalBiRaiz`}><span className={estilos.spinner} />Comprobando acceso a Retail…</div>;
  if (!permitido) return <div className={`${estilos.raiz} ${estilos.estado} portalBiRaiz`}><h1>Acceso no disponible</h1><p>Tu usuario no tiene acceso al panel de desempeño de SgiRetail.</p><Link to="/">Volver al portal</Link></div>;

  const datos = (kpis ?? {}) as FilaMovil;
  const objetivo = valor(datos, 'Objetivo');
  const ventaAA = valor(datos, 'VentaAA');
  const evolucion = valor(datos, 'VentasEvolucion') ?? (ventaAA && totalVentas !== null ? totalVentas / ventaAA - 1 : null);
  const desviacionObjetivo = totalVentas !== null && objetivo ? totalVentas / objetivo - 1 : null;
  const nombreSeleccion = tienda ?? canal;

  return (
    <div className={`${estilos.raiz} ${canal === null ? estilos.homeCompacta : ''} portalBiRaiz`}>
      <main className={estilos.dispositivo}>
        <header className={estilos.cabecera}>
          <Link to="/desempeno-ventas" className={estilos.marca} aria-label="Volver al panel de desempeño">LC</Link>
          {nombreSeleccion ? (
            <button type="button" className={estilos.volver} onClick={volverAtras} aria-label="Volver al nivel anterior"><ArrowLeft size={22} /></button>
          ) : <span className={estilos.espaciador} />}
          <h1>LOLA CASADEMUNT</h1>
          {eventoInstalacion ? <button type="button" className={estilos.instalar} onClick={() => void instalar()}>Instalar</button> : <span className={estilos.espaciador} />}
        </header>

        <div className={estilos.cuerpo}>
          <section className={estilos.controles} aria-label="Periodo de consulta">
            <label className={estilos.selectorNivel}>
              <span className={estilos.soloLectores}>Agrupar periodo</span>
              <select value={nivel} onChange={(evento) => cambiarNivel(evento.target.value as NivelRetail)}>
                {NIVELES.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
              </select>
              <ChevronRight className={estilos.chevronSelector} size={16} aria-hidden="true" />
            </label>
            <label className={estilos.fechaControl}>
              <span className={estilos.soloLectores}>Fecha hasta</span>
              <input type="date" value={hasta} onChange={(evento) => setHasta(evento.target.value)} aria-label="Fecha hasta" />
              <CalendarDays size={15} aria-hidden="true" />
            </label>
          </section>

          <div className={`${estilos.hero} ${nombreSeleccion ? estilos.heroCanal : ''}`}>
            <div className={estilos.heroMeta}>
              <span>VENTA NETA · {nombreSeleccion ? nombreSeleccion.toUpperCase() : 'TOTAL'}</span>
              <span>{fechaPeriodo(desde, hasta)}</span>
            </div>
            <strong className={estilos.ventaHero}>{cargandoKpis ? 'Consultando…' : dinero(totalVentas)}</strong>
            <div className={estilos.comparativas}>
              <div><span>Objetivo</span><strong>{dinero(objetivo)}</strong><small>{desviacionObjetivo === null ? '—' : `${desviacionObjetivo >= 0 ? '+' : ''}${porcentaje(desviacionObjetivo)} frente al objetivo`}</small></div>
              <div><span>Año anterior</span><strong className={evolucion !== null && evolucion < 0 ? estilos.negativo : estilos.positivo}>{cambioTexto(evolucion)}</strong><small>{dinero(ventaAA)} mismo periodo</small></div>
            </div>
          </div>

          <section className={estilos.indicadores} aria-label="Indicadores del periodo">
            <Indicador titulo="Ticket medio" valor={dinero(valor(datos, 'TicketMedio'))} />
            <Indicador titulo="UPT" valor={valor(datos, 'UPT') === null ? '—' : DECIMAL.format(valor(datos, 'UPT')!)} />
            <Indicador titulo="Conversión" valor={porcentaje(valor(datos, 'Conversion'), 1)} />
            <Indicador titulo="Atracción" valor={porcentaje(valor(datos, 'Atraccion'), 1)} />
          </section>

          {errorInicial || errorConsulta ? (
            <div className={estilos.error} role="alert">
              <strong>{errorInicial ? 'No se pudo conectar al modelo SgiRetail.' : 'No se pudo actualizar este periodo.'}</strong>
              <p>{errorInicial ?? errorConsulta}</p>
              {errorInicial ? <Link to="/desempeno-ventas">Abrir diagnóstico del panel</Link> : null}
            </div>
          ) : null}

          {canal === null ? (
            <section className={estilos.listaSeccion} aria-labelledby="titulo-canales">
              <div className={estilos.tituloLista}>
                <h2 id="titulo-canales">POR CANAL</h2>
                {cargandoResumen ? <EstadoCarga cargando /> : <span className={estilos.actualizadoCorto}>{actualizacion}</span>}
              </div>
              <div className={estilos.listaCanales}>
                {grupos.map((grupo) => {
                  const evolucionCanal = valor(grupo.agregado, 'VentasEvolucion');
                  const ventaCanal = valor(grupo.agregado, 'VentaNeta') ?? 0;
                  const participacionCanal = totalVentas ? ventaCanal / totalVentas : 0;
                  return (
                    <button key={grupo.nombre} type="button" className={estilos.tarjetaCanal} onClick={() => { setCanal(grupo.nombre); setTienda(null); }}>
                      <div className={estilos.encabezadoTarjeta}>
                        <strong>{grupo.nombre}<span className={estilos.iconoCanal}>{grupo.nombre.toLowerCase().includes('online') ? ' ◉' : ' ▤'}</span></strong>
                        <span>{porcentaje(participacionCanal, 0)}</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </div>
                      <div className={estilos.resumenCanal}>
                        <strong className={estilos.ventaCanal}>{dinero(ventaCanal)}<small>Ventas</small></strong>
                        <span className={estilos.datoCanal}><small>Objetivo</small><strong>{dinero(valor(grupo.agregado, 'Objetivo'))}</strong></span>
                        <span className={estilos.datoCanal}><small>Año ant.</small><strong className={evolucionCanal !== null && evolucionCanal < 0 ? estilos.negativo : estilos.positivo}>{porcentaje(evolucionCanal, 0)}</strong></span>
                      </div>
                      <span className={estilos.barraParticipacion} aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, participacionCanal * 100))}%` }} /></span>
                    </button>
                  );
                })}
              </div>
              {!cargandoResumen && grupos.length === 0 ? <p className={estilos.vacio}>No hay ventas para este periodo.</p> : null}
            </section>
          ) : tienda === null ? (
            <section className={estilos.listaSeccion} aria-labelledby="titulo-tiendas">
              <div className={estilos.tituloLista}><h2 id="titulo-tiendas">{dimensionTienda ? `POR TIENDA · ${canal}` : canal.toUpperCase()}</h2><EstadoCarga cargando={cargandoResumen} /></div>
              {tiendas.map((item) => (
                <button key={item.nombre} type="button" className={estilos.tarjetaTienda} onClick={() => setTienda(item.nombre)}>
                  <span className={estilos.iconoTienda}><Store size={17} aria-hidden="true" /></span>
                  <span className={estilos.nombreTienda}>{item.nombre}<small>Nombre de tienda</small></span>
                  <span className={estilos.ventaTienda}>{dinero(valor(item.agregado, 'VentaNeta'))}<small>Ventas</small></span>
                  <ChevronRight className={estilos.chevronTienda} size={18} aria-hidden="true" />
                </button>
              ))}
              {!cargandoResumen && tiendas.length === 0 ? <p className={estilos.vacio}>No hay tiendas para este canal en las fechas elegidas.</p> : null}
            </section>
          ) : (
            <section className={estilos.detalleTienda} aria-labelledby="titulo-detalle-tienda">
              <div className={estilos.tituloLista}><h2 id="titulo-detalle-tienda">RESUMEN DE TIENDA</h2><EstadoCarga cargando={cargandoKpis} /></div>
              <article className={estilos.tarjetaDetalle}>
                <div><span>{canal}</span><strong>{tienda}</strong></div>
                <div className={estilos.detallePrincipal}><span>Ventas del periodo</span><strong>{dinero(totalVentas)}</strong></div>
                <div className={estilos.detalleSecundario}><span>Objetivo</span><strong>{dinero(objetivo)}</strong></div>
                <div className={estilos.detalleSecundario}><span>Año anterior</span><strong className={evolucion !== null && evolucion < 0 ? estilos.negativo : estilos.positivo}>{cambioTexto(evolucion)}</strong></div>
              </article>
              <p className={estilos.rangoDetalle}>{fechaPeriodo(desde, hasta)}</p>
            </section>
          )}

          <footer className={`${estilos.piePagina} ${canal === null ? estilos.pieCompacto : ''}`}>
            <span>ACTUALIZADO · {actualizacion}</span>
            <Link to="/desempeno-ventas">Panel completo</Link>
            {!eventoInstalacion ? <details><summary>Añadir al inicio del móvil</summary><p>En iPhone: abre Compartir en Safari y toca «Añadir a pantalla de inicio». En Android: abre el menú del navegador y elige «Instalar aplicación» o «Añadir a pantalla de inicio».</p></details> : null}
          </footer>
        </div>
      </main>
    </div>
  );
}

function Indicador({ titulo, valor: contenido }: { titulo: string; valor: string }) {
  return <article className={estilos.indicador}><span>{titulo}</span><strong>{contenido}</strong></article>;
}

function EstadoCarga({ cargando }: { cargando: boolean }) {
  return cargando ? <span className={estilos.actualizando}><RefreshCw size={13} aria-hidden="true" /> Actualizando</span> : null;
}
