import {
  ArrowDown,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  RefreshCw,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SgiRetailShell, useSgiRetailPageAccess } from '../ReportShell';
import {
  cargarMetadatosDesempeno,
  consultarModelo,
  crearConsultaKpis,
  crearConsultaResumen,
  crearConsultaTendencia,
  claveDimension,
  nivelesB2CIniciales,
  opcionesNivelB2C,
  type CampoModelo,
  type FilaResultado,
  type FiltrosPanel,
  type MetadatosDesempeno,
} from '../sgiretailDashboard';
import estilos from './DesempenoVentasPage.module.css';

const FECHA_HASTA_INICIAL = '2026-12-05';
const FECHA_MINIMA_SELECTOR = '2023-01-01';
const CANALES_INICIALES = ['TIENDA', 'CORNER', 'ONLINE', 'OUTLET'];
const CAMPOS = [
  'VentaNeta',
  'Objetivo',
  'VentaAA',
  'VentasEvolucion',
  'Tickets',
  'TicketsEvolucion',
  'Cantidad',
  'TicketMedio',
  'TicketMedioEvolucion',
  'UPT',
  'UPTEvolucion',
  'Conversion',
  'VentasEvolucionAnio',
  'VentasEvolucionMes',
  'VentasEvolucionSem',
  'VentasEvolucionDia',
  'TicketMedioEvolucionAnio',
  'TicketMedioEvolucionMes',
  'TicketMedioEvolucionSem',
  'TicketMedioEvolucionDia',
  'UPTEvolucionAnio',
  'UPTEvolucionMes',
  'UPTEvolucionSem',
  'UPTEvolucionDia',
  'ConversionEvolucionAnio',
  'ConversionEvolucionMes',
  'ConversionEvolucionSem',
  'ConversionEvolucionDia',
] as const;

type CampoValor = (typeof CAMPOS)[number];
type FilaDatos = FilaResultado & Partial<Record<CampoValor, number | null>>;
type NivelTiempo = 'Año' | 'Trimestre' | 'Mes' | 'Semana' | 'Día';
type GrupoTabla = { clave: string; ruta: string; campo: CampoModelo; filas: FilaDatos[]; agregado: FilaDatos; hijos: GrupoTabla[] };

const FORMATO_NUMERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const FORMATO_DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const FORMATO_PORCENTAJE = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 2, useGrouping: false });
const FORMATO_PORCENTAJE_UN_DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
const FORMATO_FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

function aNumero(fila: FilaDatos | undefined, clave: CampoValor): number | null {
  const valor = fila?.[clave];
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function formatoDinero(valor: number | null, compacto = false): string {
  if (valor === null) return '—';
  if (compacto && Math.abs(valor) >= 1_000_000) return `€ ${FORMATO_DECIMAL.format(valor / 1_000_000)} M`;
  return `€ ${FORMATO_NUMERO.format(valor)}`;
}

function formatoPorcentaje(valor: number | null, decimales: 1 | 2 = 2): string {
  if (valor === null) return '—';
  const formato = decimales === 1 ? FORMATO_PORCENTAJE_UN_DECIMAL : FORMATO_PORCENTAJE;
  return `${formato.format(valor * 100)}%`;
}

function formatoCambio(valor: number | null): string {
  if (valor === null) return '—';
  const porcentaje = valor * 100;
  return `${porcentaje > 0 ? '+' : ''}${FORMATO_NUMERO.format(porcentaje)}%`;
}

function formatoUnidades(valor: number | null): string {
  if (valor === null) return '—';
  return FORMATO_DECIMAL.format(valor);
}

function claveCampo(campo: CampoModelo): string {
  return campo.columna;
}

function fechaValida(valor: string): Date {
  const [ano, mes, dia] = valor.split('-').map(Number);
  return new Date(Date.UTC(ano || 2026, (mes || 1) - 1, dia || 1));
}

function fechaIso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

function inicioPeriodo(nivel: NivelTiempo, fin: string): string {
  const fecha = fechaValida(fin);
  const ano = fecha.getUTCFullYear();
  if (nivel === 'Año') return `${ano}-01-01`;
  if (nivel === 'Trimestre') {
    const mesInicio = Math.floor(fecha.getUTCMonth() / 3) * 3;
    return fechaIso(new Date(Date.UTC(ano, mesInicio, 1)));
  }
  if (nivel === 'Mes') return fechaIso(new Date(Date.UTC(ano, fecha.getUTCMonth(), 1)));
  if (nivel === 'Día') return fechaIso(fecha);
  const lunes = new Date(fecha);
  const diasDesdeLunes = (lunes.getUTCDay() + 6) % 7;
  lunes.setUTCDate(lunes.getUTCDate() - diasDesdeLunes);
  return fechaIso(lunes);
}

function construirGruposTabla(
  filas: FilaDatos[],
  campos: CampoModelo[],
  resúmenes: FilaDatos[][],
  profundidad = 0,
  prefijo: string[] = [],
): GrupoTabla[] {
  const campo = campos[profundidad];
  if (!campo) return [];
  const porValor = new Map<string, FilaDatos[]>();
  for (const fila of filas) {
    const valor = String(fila[claveCampo(campo)] ?? 'Sin valor');
    const grupo = porValor.get(valor) ?? [];
    grupo.push(fila);
    porValor.set(valor, grupo);
  }
  const resumenNivel = resúmenes[profundidad] ?? filas;
  return [...porValor.entries()]
    .map(([clave, grupoFilas]) => {
      const valoresRuta = [...prefijo, clave];
      const agregado = resumenNivel.find((fila) => campos
        .slice(0, profundidad + 1)
        .every((dimension, indice) => String(fila[claveCampo(dimension)] ?? 'Sin valor') === valoresRuta[indice]))
        ?? agregarFilas(grupoFilas);
      const hijos = profundidad + 1 < campos.length
        ? construirGruposTabla(grupoFilas, campos, resúmenes, profundidad + 1, valoresRuta)
        : [];
      return {
        clave,
        ruta: [...valoresRuta].join('¦'),
        campo,
        filas: grupoFilas,
        agregado,
        hijos,
      };
    })
    .sort((a, b) => a.clave.localeCompare(b.clave, 'es'));
}

function sumar(filas: FilaDatos[], campo: CampoValor): number | null {
  const valores = filas.map((fila) => aNumero(fila, campo)).filter((valor): valor is number => valor !== null);
  return valores.length ? valores.reduce((total, valor) => total + valor, 0) : null;
}

function agregarFilas(filas: FilaDatos[]): FilaDatos {
  const agregado: FilaDatos = {};
  const aditivos: CampoValor[] = ['VentaNeta', 'Objetivo', 'VentaAA', 'Tickets', 'Cantidad'];
  for (const campo of aditivos) agregado[campo] = sumar(filas, campo);
  const venta = aNumero(agregado, 'VentaNeta');
  const objetivo = aNumero(agregado, 'Objetivo');
  const ventaAA = aNumero(agregado, 'VentaAA');
  const tickets = aNumero(agregado, 'Tickets');
  const cantidad = aNumero(agregado, 'Cantidad');
  agregado.VentasEvolucion = venta !== null && ventaAA ? venta / ventaAA - 1 : null;
  agregado.TicketMedio = venta !== null && tickets ? venta / tickets : null;
  agregado.UPT = cantidad !== null && tickets ? cantidad / tickets : null;
  agregado.TicketsEvolucion = promedioPonderado(filas, 'TicketsEvolucion', 'Tickets');
  agregado.TicketMedioEvolucion = promedioPonderado(filas, 'TicketMedioEvolucion', 'VentaNeta');
  agregado.UPTEvolucion = promedioPonderado(filas, 'UPTEvolucion', 'Tickets');
  agregado.Conversion = null;
  agregado.VentaNeta = venta;
  agregado.Objetivo = objetivo;
  agregado.VentaAA = ventaAA;
  return agregado;
}

function promedioPonderado(filas: FilaDatos[], campo: CampoValor, peso: CampoValor): number | null {
  const datos = filas
    .map((fila) => ({ valor: aNumero(fila, campo), peso: aNumero(fila, peso) }))
    .filter((dato): dato is { valor: number; peso: number } => dato.valor !== null && dato.peso !== null);
  const sumaPesos = datos.reduce((suma, dato) => suma + dato.peso, 0);
  return sumaPesos ? datos.reduce((suma, dato) => suma + dato.valor * dato.peso, 0) / sumaPesos : null;
}

function porcentajeObjetivo(fila: FilaDatos): number | null {
  const ventas = aNumero(fila, 'VentaNeta');
  const objetivo = aNumero(fila, 'Objetivo');
  return ventas !== null && objetivo ? ventas / objetivo - 1 : null;
}

function datosFila(fila: FilaResultado): FilaDatos {
  const resultado: FilaDatos = { ...fila };
  for (const campo of CAMPOS) {
    const valor = fila[campo];
    resultado[campo] = typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  }
  return resultado;
}

function fechaRefresco(valor: string | undefined): string | null {
  if (!valor) return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  return `${FORMATO_FECHA.format(fecha)} a las ${new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  }).format(fecha)}`;
}

function GraficaMini({ valores }: { valores: number[] }) {
  if (valores.length < 2) return null;
  const puntos = valores.slice(-56);
  const minimo = Math.min(...puntos);
  const rango = Math.max(...puntos) - minimo || 1;
  const coordenadas = puntos.map((valor, indice) => {
    const x = (indice / (puntos.length - 1)) * 100;
    const y = 28 - ((valor - minimo) / rango) * 22;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg className={estilos.graficaMini} viewBox="0 0 100 32" role="img" aria-label="Tendencia diaria de ventas">
      <polyline points={coordenadas.join(' ')} />
    </svg>
  );
}

export function DesempenoVentasPage() {
  const { cargando: cargandoPermisos, permitido: panelAccesible } = useSgiRetailPageAccess('desempeno');
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [principal, setPrincipal] = useState<CampoModelo | null>(null);
  const [secundario, setSecundario] = useState<CampoModelo | null>(null);
  const [terciario, setTerciario] = useState<CampoModelo | null>(null);
  const [categoria, setCategoria] = useState('Todas');
  const [canalesSeleccionados, setCanalesSeleccionados] = useState<string[]>(CANALES_INICIALES);
  const [grupoArticulo, setGrupoArticulo] = useState('Todos');
  const [familia, setFamilia] = useState('Todas');
  const [subfamilia, setSubfamilia] = useState('Todas');
  const [nombreTienda, setNombreTienda] = useState('');
  const [modeloColor, setModeloColor] = useState('');
  const [nivelTiempo, setNivelTiempo] = useState<NivelTiempo>('Año');
  const [hasta, setHasta] = useState(FECHA_HASTA_INICIAL);
  const desde = useMemo(() => inicioPeriodo(nivelTiempo, hasta), [nivelTiempo, hasta]);
  const [kpis, setKpis] = useState<FilaDatos | null>(null);
  const [filas, setFilas] = useState<FilaDatos[]>([]);
  const [filasPrincipal, setFilasPrincipal] = useState<FilaDatos[]>([]);
  const [filasSecundario, setFilasSecundario] = useState<FilaDatos[]>([]);
  const [tendencia, setTendencia] = useState<number[]>([]);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [actualizadoA, setActualizadoA] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const secuencia = useRef(0);

  const niveles = [principal, secundario, terciario];
  const opcionesCanales = metadatos?.opcionesFiltros.canales.length
    ? metadatos.opcionesFiltros.canales
    : CANALES_INICIALES;
  const campoCanalPanel = metadatos?.filtrosModelo.canal ?? null;
  const filtroActivo = useMemo<FiltrosPanel | null>(() => {
    if (!principal || desde > hasta) return null;
    // La vista de escritorio recibida muestra los cuatro canales de tienda;
    // Marketplace se mantiene disponible en las vistas de catálogo y móvil.
    const dimensionesFiltradas: NonNullable<FiltrosPanel['dimensionesFiltradas']> = [];
    if (campoCanalPanel && canalesSeleccionados.length > 0 && canalesSeleccionados.length < opcionesCanales.length) {
      dimensionesFiltradas.push({ campo: campoCanalPanel, valor: canalesSeleccionados });
    }
    if (metadatos?.filtrosModelo.grupoArticulo && grupoArticulo !== 'Todos') {
      dimensionesFiltradas.push({ campo: metadatos.filtrosModelo.grupoArticulo, valor: grupoArticulo });
    }
    if (metadatos?.filtrosModelo.familia && familia !== 'Todas') {
      dimensionesFiltradas.push({ campo: metadatos.filtrosModelo.familia, valor: familia });
    }
    if (metadatos?.filtrosModelo.subfamilia && subfamilia !== 'Todas') {
      dimensionesFiltradas.push({ campo: metadatos.filtrosModelo.subfamilia, valor: subfamilia });
    }
    const dimensionesTexto = [
      nombreTienda && metadatos?.filtrosModelo.nombreTienda
        ? { campo: metadatos.filtrosModelo.nombreTienda, valor: nombreTienda }
        : null,
      modeloColor && metadatos?.filtrosModelo.modeloColor
        ? { campo: metadatos.filtrosModelo.modeloColor, valor: modeloColor }
        : null,
    ].filter((filtro): filtro is { campo: CampoModelo; valor: string } => filtro !== null);
    return {
      desde,
      hasta,
      categoria,
      principal,
      secundario,
      terciario,
      periodo: nivelTiempo,
      dimensionesFiltradas,
      dimensionesTexto,
    };
  }, [
    desde,
    hasta,
    categoria,
    principal,
    secundario,
    terciario,
    nivelTiempo,
    campoCanalPanel,
    canalesSeleccionados,
    opcionesCanales,
    metadatos,
    grupoArticulo,
    familia,
    subfamilia,
    nombreTienda,
    modeloColor,
  ]);

  useEffect(() => {
    if (cargandoPermisos || !panelAccesible) return;
    let vivo = true;
    void cargarMetadatosDesempeno()
      .then((resultado) => {
        if (!vivo) return;
        setMetadatos(resultado);
        const [nivel1, nivel2, nivel3] = nivelesB2CIniciales(resultado);
        setPrincipal(nivel1);
        setSecundario(nivel2);
        setTerciario(nivel3);
        setActualizadoA(fechaRefresco(resultado.salud.ultimoRefresco?.endTime));
      })
      .catch((error: unknown) => {
        if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
      });
    return () => {
      vivo = false;
    };
  }, [cargandoPermisos, panelAccesible]);

  useEffect(() => {
    if (!metadatos || !filtroActivo) return;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    setFilas([]);
    setFilasPrincipal([]);
    setFilasSecundario([]);
    setKpis(null);
    setTendencia([]);
    const espera = window.setTimeout(() => {
      const resumen = consultarModelo(crearConsultaResumen(metadatos, filtroActivo)).then((resultado) => resultado.map(datosFila));
      const periodo = consultarModelo(crearConsultaKpis(metadatos, filtroActivo)).then((resultado) => datosFila(resultado[0] ?? {}));
      const linea = consultarModelo(crearConsultaTendencia(metadatos, filtroActivo));
      const resumenSecundario = filtroActivo.secundario
        ? consultarModelo(crearConsultaResumen(metadatos, { ...filtroActivo, terciario: null })).then((resultado) => resultado.map(datosFila))
        : Promise.resolve(null);
      const resumenPrincipal = consultarModelo(crearConsultaResumen(metadatos, { ...filtroActivo, secundario: null, terciario: null }))
        .then((resultado) => resultado.map(datosFila));

      void Promise.allSettled([resumen, periodo, linea, resumenSecundario, resumenPrincipal]).then(([resumenRes, kpiRes, lineaRes, secundarioRes, principalRes]) => {
        if (secuencia.current !== id) return;
        if (resumenRes.status === 'rejected' || kpiRes.status === 'rejected' || secundarioRes.status === 'rejected' || principalRes.status === 'rejected') {
          const fallo = resumenRes.status === 'rejected'
            ? resumenRes.reason
            : kpiRes.status === 'rejected'
              ? kpiRes.reason
              : secundarioRes.status === 'rejected'
                ? secundarioRes.reason
                : (principalRes as PromiseRejectedResult).reason;
          setErrorConsulta(fallo instanceof Error ? fallo.message : 'Power BI no pudo ejecutar la consulta.');
          setCargandoDatos(false);
          return;
        }
        setFilas(resumenRes.value);
        setFilasSecundario(secundarioRes.status === 'fulfilled' ? secundarioRes.value ?? [] : []);
        setFilasPrincipal(principalRes.status === 'fulfilled' ? principalRes.value ?? [] : []);
        setKpis(kpiRes.value);
        if (lineaRes.status === 'fulfilled') {
          const claveFecha = metadatos.fecha.columna;
          const puntos = lineaRes.value
            .map((fila) => ({
              fecha: String(fila[claveFecha] ?? fila.Fecha ?? ''),
              venta: typeof fila.VentaNeta === 'number' ? fila.VentaNeta : null,
            }))
            .filter((fila): fila is { fecha: string; venta: number } => Boolean(fila.fecha) && fila.venta !== null)
            .sort((a, b) => a.fecha.localeCompare(b.fecha));
          setTendencia(puntos.map((fila) => fila.venta));
        } else {
          setTendencia([]);
        }
        setAbiertos(new Set());
        setCargandoDatos(false);
      });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [metadatos, filtroActivo]);

  const total = kpis ?? agregarFilas(filas);
  const ventaTotal = aNumero(total, 'VentaNeta');
  const ticketMedioTotal = aNumero(total, 'TicketMedio');
  const uptTotal = aNumero(total, 'UPT');
  const conversionTotal = aNumero(total, 'Conversion');

  const grupos = useMemo<GrupoTabla[]>(() => {
    const campos = niveles.filter((campo): campo is CampoModelo => campo !== null);
    if (!campos.length) return [];
    return construirGruposTabla(filas, campos, [filasPrincipal, filasSecundario, filas]);
  }, [filas, filasPrincipal, filasSecundario, principal, secundario, terciario]);

  const totalFilas = kpis ?? agregarFilas(filas);
  const ventaFilas = aNumero(kpis ?? totalFilas, 'VentaNeta');
  const ventaAAFilas = aNumero(kpis ?? totalFilas, 'VentaAA');
  const refresco = actualizadoA ?? fechaRefresco(metadatos?.salud.ultimoRefresco?.endTime);

  const cambiarNivel = useCallback((nivel: NivelTiempo) => {
    setNivelTiempo(nivel);
  }, []);

  const cambiarDimension = (indice: number, valor: string) => {
    const seleccionada = opcionesNivelB2C(metadatos, niveles, indice)
      .find((campo) => claveDimension(campo) === valor) ?? null;
    if (!seleccionada) return;
    if (indice === 0) setPrincipal(seleccionada);
    else if (indice === 1) setSecundario(seleccionada);
    else setTerciario(seleccionada);
  };

  const alternarCanal = (canal: string) => {
    setCanalesSeleccionados((actuales) => actuales.includes(canal)
      ? actuales.filter((valor) => valor !== canal)
      : [...actuales, canal]);
  };

  const restablecerFiltros = () => {
    setCategoria('Todas');
    setCanalesSeleccionados(CANALES_INICIALES);
    setGrupoArticulo('Todos');
    setFamilia('Todas');
    setSubfamilia('Todas');
    setNombreTienda('');
    setModeloColor('');
    setNivelTiempo('A\u00f1o');
    setHasta(FECHA_HASTA_INICIAL);
    if (metadatos) {
      const [nivel1, nivel2, nivel3] = nivelesB2CIniciales(metadatos);
      setPrincipal(nivel1);
      setSecundario(nivel2);
      setTerciario(nivel3);
    }
  };

  const filtrosActivos = [
    nivelTiempo !== 'A\u00f1o',
    hasta !== FECHA_HASTA_INICIAL,
    categoria !== 'Todas',
    canalesSeleccionados.join('|') !== CANALES_INICIALES.join('|'),
    grupoArticulo !== 'Todos',
    familia !== 'Todas',
    subfamilia !== 'Todas',
    Boolean(nombreTienda.trim()),
    Boolean(modeloColor.trim()),
  ].filter(Boolean).length;

  const menuFiltros = (
    <div className={estilos.formularioFiltros}>
      <section className={estilos.grupoMenu} aria-labelledby="filtro-periodo-titulo">
        <h3 id="filtro-periodo-titulo">Periodo</h3>
        <div className={estilos.segmentosMenu} role="group" aria-label="Periodo temporal">
          {(['A\u00f1o', 'Trimestre', 'Mes', 'Semana', 'D\u00eda'] as const).map((nivel) => (
            <button
              key={nivel}
              type="button"
              className={nivelTiempo === nivel ? estilos.segmentoActivo : ''}
              aria-pressed={nivelTiempo === nivel}
              onClick={() => cambiarNivel(nivel)}
            >
              {nivel}
            </button>
          ))}
        </div>
        <div className={estilos.fechasMenu}>
          <label className={estilos.campoMenu}>
            <span>Desde</span>
            <span className={estilos.fechaCampo}>
              <input type="date" value={FECHA_MINIMA_SELECTOR} disabled aria-label="Fecha mínima del modelo" />
              <CalendarDays size={14} aria-hidden="true" />
            </span>
          </label>
          <label className={estilos.campoMenu}>
            <span>Hasta</span>
            <span className={estilos.fechaCampo}>
              <input aria-label="Fecha hasta" type="date" value={hasta} min={FECHA_MINIMA_SELECTOR} onChange={(evento) => setHasta(evento.target.value)} />
              <CalendarDays size={14} aria-hidden="true" />
            </span>
          </label>
        </div>
      </section>

      <section className={estilos.grupoMenu} aria-labelledby="filtro-desgloses-titulo">
        <h3 id="filtro-desgloses-titulo">Desgloses de la tabla</h3>
        {([0, 1, 2] as const).map((indice) => (
          <label className={estilos.selector} key={indice}>
            <span>{['Desglose principal', 'Desglose secundario', 'Tercer nivel'][indice]}</span>
            <span className={estilos.selectorControl}>
              <select
                aria-label={`Dimensión B2C ${indice + 1}`}
                value={niveles[indice] ? claveDimension(niveles[indice]!) : ''}
                onChange={(evento) => cambiarDimension(indice, evento.target.value)}
              >
                {opcionesNivelB2C(metadatos, niveles, indice).map((campo) => (
                  <option key={claveDimension(campo)} value={claveDimension(campo)}>{campo.etiqueta}</option>
                ))}
              </select><ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
        ))}
      </section>

      <section className={estilos.grupoMenu} aria-labelledby="filtro-canales-titulo">
        <h3 id="filtro-canales-titulo">Canal / tipo de tienda</h3>
        <p className={estilos.ayudaFiltro}>Sin selección, se incluyen todos los canales.</p>
        <div className={estilos.listaCanales}>
          {opcionesCanales.map((canal) => (
            <label className={estilos.opcionCanal} key={canal}>
              <input type="checkbox" checked={canalesSeleccionados.includes(canal)} onChange={() => alternarCanal(canal)} />
              <span>{canal}</span>
            </label>
          ))}
        </div>
        {metadatos?.filtrosModelo.nombreTienda ? (
          <label className={estilos.campoTextoMenu}>
            <span>Buscar tienda</span>
            <input type="search" value={nombreTienda} onChange={(evento) => setNombreTienda(evento.target.value)} placeholder="Nombre de tienda" />
          </label>
        ) : null}
      </section>

      <section className={estilos.grupoMenu} aria-labelledby="filtro-productos-titulo">
        <h3 id="filtro-productos-titulo">Producto</h3>
        <SelectorMenu titulo="Categoría" valor={categoria} onChange={setCategoria} valorTodas="Todas" opciones={metadatos?.categorias ?? []} />
        {metadatos?.filtrosModelo.grupoArticulo ? (
          <SelectorMenu titulo="Grupo de artículo" valor={grupoArticulo} onChange={setGrupoArticulo} valorTodas="Todos" opciones={metadatos.opcionesFiltros.gruposArticulo} />
        ) : null}
        {metadatos?.filtrosModelo.familia ? (
          <SelectorMenu titulo="Familia" valor={familia} onChange={setFamilia} valorTodas="Todas" opciones={metadatos.opcionesFiltros.familias} />
        ) : null}
        {metadatos?.filtrosModelo.subfamilia ? (
          <SelectorMenu titulo="Subfamilia" valor={subfamilia} onChange={setSubfamilia} valorTodas="Todas" opciones={metadatos.opcionesFiltros.subfamilias} />
        ) : null}
        {metadatos?.filtrosModelo.modeloColor ? (
          <label className={estilos.campoTextoMenu}>
            <span>Buscar modelo / color</span>
            <input type="search" value={modeloColor} onChange={(evento) => setModeloColor(evento.target.value)} placeholder="Modelo o color" />
          </label>
        ) : null}
      </section>

      <button type="button" className={estilos.restablecerFiltros} onClick={restablecerFiltros}>Restablecer filtros</button>
    </div>
  );

  const alternarGrupo = (clave: string) => {
    setAbiertos((actuales) => {
      const siguiente = new Set(actuales);
      if (siguiente.has(clave)) siguiente.delete(clave);
      else siguiente.add(clave);
      return siguiente;
    });
  };

  const mostrarFila = (nombre: string, fila: FilaDatos, shareAA?: number | null) => {
    const venta = aNumero(fila, 'VentaNeta');
    const ventaAA = aNumero(fila, 'VentaAA');
    const participacion = venta !== null && ventaFilas ? venta / ventaFilas : null;
    const participacionAA = ventaAA !== null && ventaAAFilas ? ventaAA / ventaAAFilas : null;
    const desvShare = participacion !== null && participacionAA !== null ? participacion - participacionAA : null;
    const evolucionVenta = venta !== null && ventaAA ? venta / ventaAA - 1 : aNumero(fila, 'VentasEvolucion');
    const valores: (string | number | null)[] = [
      nombre,
      shareAA === 1 ? '100%' : formatoPorcentaje(participacion),
      formatoDinero(venta),
      formatoDinero(aNumero(fila, 'Objetivo')),
      formatoPorcentaje(porcentajeObjetivo(fila)),
      formatoDinero(ventaAA),
      formatoPorcentaje(evolucionVenta),
      formatoPorcentaje(desvShare),
      desvShare === null ? '—' : `${desvShare >= 0 ? '+' : ''}${FORMATO_DECIMAL.format(desvShare * 100)}p`,
      aNumero(fila, 'Tickets') === null ? '—' : FORMATO_NUMERO.format(aNumero(fila, 'Tickets')!),
      formatoPorcentaje(aNumero(fila, 'TicketsEvolucion')),
      formatoDinero(aNumero(fila, 'TicketMedio')),
      formatoPorcentaje(aNumero(fila, 'TicketMedioEvolucion')),
      formatoUnidades(aNumero(fila, 'UPT')),
      formatoPorcentaje(aNumero(fila, 'UPTEvolucion')),
    ];
    const signos = [null, participacion, null, null, porcentajeObjetivo(fila), null, evolucionVenta, desvShare, desvShare, null, aNumero(fila, 'TicketsEvolucion'), null, aNumero(fila, 'TicketMedioEvolucion'), null, aNumero(fila, 'UPTEvolucion')];
    return valores.map((valor, indice) => (
      <td
        key={`${nombre}-${indice}`}
        className={[
          indice >= 2 ? estilos.numeroCelda : '',
          typeof signos[indice] === 'number' ? (signos[indice]! >= 0 ? estilos.valorPositivo : estilos.valorNegativo) : '',
        ].filter(Boolean).join(' ')}
      >
        {valor}
      </td>
    ));
  };

  if (cargandoPermisos) {
    return <SgiRetailShell><div className={estilos.estado}><span className={estilos.spinner} />Comprobando acceso al panel…</div></SgiRetailShell>;
  }
  if (!panelAccesible) {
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
    <SgiRetailShell filtros={menuFiltros} filtrosActivos={filtrosActivos}>
      <div className={estilos.contenido}>
        <header className={estilos.cabecera}>
          <div className={estilos.tituloGrupo}>
            <h1>DESEMPEÑO DE VENTAS</h1>
            <p>
              {FORMATO_FECHA.format(fechaValida(desde))} a {FORMATO_FECHA.format(fechaValida(hasta))}
              <span> · </span>
              {refresco ? `Actualizado ${refresco}` : 'Actualización del modelo no disponible'}
            </p>
          </div>
          <div className={estilos.filtrosFecha}>
            <label htmlFor="fecha-desde">Visualizar datos hasta:</label>
            <div className={estilos.fechas}>
              <span className={estilos.fechaCampo}>
                <input id="fecha-desde" type="date" value={FECHA_MINIMA_SELECTOR} max={hasta} disabled aria-label="Fecha mínima del selector" />
                <CalendarDays size={14} aria-hidden="true" />
              </span>
              <span className={estilos.fechaCampo}>
                <input aria-label="Fecha hasta" type="date" value={hasta} min={FECHA_MINIMA_SELECTOR} onChange={(evento) => setHasta(evento.target.value)} />
                <CalendarDays size={14} aria-hidden="true" />
              </span>
            </div>
            <div className={estilos.segmentos} role="group" aria-label="Periodo temporal">
              {(['Año', 'Trimestre', 'Mes', 'Semana', 'Día'] as const).map((nivel) => (
                <button key={nivel} type="button" className={nivelTiempo === nivel ? estilos.segmentoActivo : ''} onClick={() => cambiarNivel(nivel)}>
                  {nivel}
                </button>
              ))}
            </div>
          </div>
        </header>

        {errorInicial ? (
          <div className={estilos.error} role="alert">
            <strong>No se pudo conectar al modelo semántico SgiRetail.</strong>
            <p>{errorInicial}</p>
            <p>Inicia la API de desarrollo desde la carpeta <code>api</code> con <code>func start</code>, y comprueba que <code>az login</code> tenga acceso al área de trabajo.</p>
          </div>
        ) : null}
        {errorConsulta ? (
          <div className={estilos.error} role="alert">
            <strong>La consulta del modelo ha fallado.</strong>
            <p>{errorConsulta}</p>
          </div>
        ) : null}

        <section className={estilos.resumen} aria-labelledby="titulo-resumen">
          <div className={estilos.tituloSeccion}>
            <h2 id="titulo-resumen">Resumen del periodo</h2>
            {cargandoDatos ? <span className={estilos.actualizando}><RefreshCw size={14} /> Actualizando</span> : null}
          </div>
          <div className={estilos.tarjetasKpi}>
            <article className={estilos.tarjetaKpi}>
              <div className={estilos.kpiCabecera}>
                <strong>{formatoDinero(ventaTotal, true)}</strong>
                <GraficaMini valores={tendencia} />
              </div>
              <span className={estilos.kpiEtiqueta}>Venta neta con IVA</span>
              <div className={estilos.chips}>
                <Chip valor={aNumero(total, 'VentasEvolucionAnio')} etiqueta="Año" />
                <Chip valor={aNumero(total, 'VentasEvolucionMes')} etiqueta="Mes" />
                <Chip valor={aNumero(total, 'VentasEvolucionSem')} etiqueta="Semana" />
                <Chip valor={aNumero(total, 'VentasEvolucionDia')} etiqueta="Día" />
              </div>
            </article>
            <article className={estilos.tarjetaKpi}>
              <div className={estilos.kpiCabecera}><strong>{formatoDinero(ticketMedioTotal)}</strong></div>
              <span className={estilos.kpiEtiqueta}>Ticket medio</span>
              <div className={estilos.chips}>
                <Chip valor={aNumero(total, 'TicketMedioEvolucionAnio')} etiqueta="Año" />
                <Chip valor={aNumero(total, 'TicketMedioEvolucionMes')} etiqueta="Mes" />
                <Chip valor={aNumero(total, 'TicketMedioEvolucionSem')} etiqueta="Semana" />
                <Chip valor={aNumero(total, 'TicketMedioEvolucionDia')} etiqueta="Día" />
              </div>
            </article>
            <article className={estilos.tarjetaKpi}>
              <div className={estilos.kpiCabecera}><strong>{formatoUnidades(uptTotal)}</strong></div>
              <span className={estilos.kpiEtiqueta}>UPT</span>
              <div className={estilos.chips}>
                <Chip valor={aNumero(total, 'UPTEvolucionAnio')} etiqueta="Año" />
                <Chip valor={aNumero(total, 'UPTEvolucionMes')} etiqueta="Mes" />
                <Chip valor={aNumero(total, 'UPTEvolucionSem')} etiqueta="Semana" />
                <Chip valor={aNumero(total, 'UPTEvolucionDia')} etiqueta="Día" />
              </div>
            </article>
            <article className={estilos.tarjetaKpi}>
              <div className={estilos.kpiCabecera}><strong>{formatoPorcentaje(conversionTotal, 1)}</strong></div>
              <span className={estilos.kpiEtiqueta}>% conversión</span>
              <div className={estilos.chips}>
                <Chip valor={aNumero(total, 'ConversionEvolucionAnio')} etiqueta="Año" />
                <Chip valor={aNumero(total, 'ConversionEvolucionMes')} etiqueta="Mes" />
                <Chip valor={aNumero(total, 'ConversionEvolucionSem')} etiqueta="Semana" />
                <Chip valor={aNumero(total, 'ConversionEvolucionDia')} etiqueta="Día" />
              </div>
            </article>
          </div>
        </section>

        <section className={estilos.filtrosPanel} aria-label="Desgloses y categoría">
          <strong className={estilos.filtrosTitulo}>DESEMPEÑO POR</strong>
          {([0, 1, 2] as const).map((indice) => (
            <label className={estilos.selector} key={indice}>
              <span>{`Dimensión ${indice + 1}`}</span>
              <span className={estilos.selectorControl}>
                <select
                  aria-label={`Dimensión B2C ${indice + 1}`}
                  value={niveles[indice] ? claveDimension(niveles[indice]!) : ''}
                  onChange={(evento) => cambiarDimension(indice, evento.target.value)}
                >
                  {opcionesNivelB2C(metadatos, niveles, indice).map((campo) => (
                    <option key={claveDimension(campo)} value={claveDimension(campo)}>{campo.etiqueta}</option>
                  ))}
                </select><ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
          ))}
          <label className={estilos.selector}>
            <span>Categoría</span>
            <span className={estilos.selectorControl}>
              <select aria-label="Categoría" value={categoria} onChange={(evento) => setCategoria(evento.target.value)}>
                <option value="Todas">Todas</option>
                {metadatos?.categorias.map((valor) => <option key={valor} value={valor}>{valor}</option>)}
              </select><ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
        </section>

        <section className={estilos.seccionTabla} aria-label="Desglose de desempeño de ventas">
          <div className={estilos.tablaDesplazable}>
            <table>
              <thead>
                <tr>
                  <th>{principal?.etiqueta ?? 'Dimensión 1'} / {secundario?.etiqueta ?? 'Dimensión 2'} / {terciario?.etiqueta ?? 'Dimensión 3'}</th>
                  <th>%</th>
                  <th>Venta neta <ArrowDown size={12} aria-label="orden descendente" /></th>
                  <th>Objetivo</th>
                  <th>vs Obj %</th>
                  <th>Venta AA</th>
                  <th>Evol % AA</th>
                  <th>% Dev</th>
                  <th>Dev vs AA</th>
                  <th>Tickets</th>
                  <th>Tickets Evol %</th>
                  <th>Ticket medio</th>
                  <th>TM Evol %</th>
                  <th>UPT</th>
                  <th>UPT Evol %</th>
                </tr>
              </thead>
              <tbody>
                {grupos.map((grupo) => (
                  <FilaGrupoTabla
                    key={grupo.ruta}
                    grupo={grupo}
                    profundidad={0}
                    abiertos={abiertos}
                    alternar={alternarGrupo}
                    renderFila={mostrarFila}
                  />
                ))}
                {filas.length ? (
                  <tr className={estilos.filaTotal}>
                    {mostrarFila('Total', totalFilas, 1)}
                  </tr>
                ) : !cargandoDatos && !errorInicial && !errorConsulta ? (
                  <tr><td className={estilos.vacio} colSpan={15}>El modelo no devolvió filas para este periodo y estos filtros.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <footer className={estilos.pieTabla}>
            <span><CircleHelp size={15} /> Las comparativas aparecen cuando existen medidas en el modelo semántico.</span>
            <span>{filas.length ? `${grupos.length} ${principal?.etiqueta.toLowerCase() ?? 'filas'}` : 'Esperando datos del modelo'}</span>
          </footer>
        </section>

        <Link to="/" className={estilos.volver}>Volver al Portal BI <ChevronRight size={15} /></Link>
      </div>
    </SgiRetailShell>
  );
}

function SelectorMenu({
  titulo,
  valor,
  onChange,
  valorTodas,
  opciones,
}: {
  titulo: string;
  valor: string;
  onChange: (valor: string) => void;
  valorTodas: string;
  opciones: string[];
}) {
  return (
    <label className={estilos.selector}>
      <span>{titulo}</span>
      <span className={estilos.selectorControl}>
        <select aria-label={titulo} value={valor} onChange={(evento) => onChange(evento.target.value)}>
          <option value={valorTodas}>{valorTodas}</option>
          {opciones.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
        </select><ChevronDown size={16} aria-hidden="true" />
      </span>
    </label>
  );
}

function Chip({ valor, etiqueta }: { valor: number | null; etiqueta: string }) {
  if (valor === null) return <span className={estilos.chipNeutro} title={`${etiqueta}: medida no disponible`} aria-label={`${etiqueta}: medida no disponible`}>—</span>;
  const positivo = valor >= 0;
  return (
    <span className={positivo ? estilos.chipPositivo : estilos.chipNegativo} title={etiqueta} aria-label={`${etiqueta}: ${formatoCambio(valor)}`}>
      {positivo ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
      {formatoCambio(valor)}
    </span>
  );
}

function FilaGrupoTabla({
  grupo,
  profundidad,
  abiertos,
  alternar,
  renderFila,
}: {
  grupo: GrupoTabla;
  profundidad: number;
  abiertos: Set<string>;
  alternar: (clave: string) => void;
  renderFila: (nombre: string, fila: FilaDatos, shareAA?: number | null) => ReactNode[];
}) {
  const expandido = abiertos.has(grupo.ruta);
  const celdas = renderFila('', grupo.agregado);
  return (
    <Fragment>
      <tr className={profundidad === 0 ? estilos.filaGrupo : estilos.filaDetalle}>
        <td>
          <span className={estilos.indentado} style={{ paddingLeft: `${profundidad * 24}px` }}>
            {grupo.hijos.length ? (
              <button type="button" className={estilos.botonExpandir} onClick={() => alternar(grupo.ruta)} aria-expanded={expandido} aria-label={`${expandido ? 'Contraer' : 'Expandir'} ${grupo.clave}`}>
                {expandido ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
            ) : <span className={estilos.botonExpandir} aria-hidden="true" />}
            {profundidad > 0 ? `${grupo.campo.etiqueta}: ` : null}{grupo.clave}
          </span>
        </td>
        {celdas.slice(1)}
      </tr>
      {expandido ? grupo.hijos.map((hijo) => (
        <FilaGrupoTabla key={hijo.ruta} grupo={hijo} profundidad={profundidad + 1} abiertos={abiertos} alternar={alternar} renderFila={renderFila} />
      )) : null}
    </Fragment>
  );
}
