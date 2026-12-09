import { CalendarDays, ChevronDown, ChevronRight, Image, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { SgiRetailShell, useSgiRetailPageAccess } from '../ReportShell';
import {
  cargarMetadatosDesempeno,
  consultarModelo,
  crearConsultaImagenes,
  crearConsultaProductos,
  claveDimension,
  type FilaResultado,
  type CampoModelo,
  type MetadatosDesempeno,
  nivelesB2CIniciales,
  opcionesNivelB2C,
} from '../sgiretailDashboard';
import { desplazarFechaAnios, diferenciaTemporadas, inicioPeriodo, type NivelRetail } from '../fechasRetail';
import estilos from './ComparacionTemporadasPage.module.css';

const INICIO = '2026-12-01';
const FIN = '2026-12-07';
const NUMERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

type ProductoComparacion = {
  codigo: string;
  nombre: string;
  familia: string;
  categoria: string;
  tienda: string;
  tipoTienda: string;
  ventas: number;
  unidades: number;
  imagen: string;
  valoresNivel: string[];
};

type GrupoComparacion = {
  nombre: string;
  clave: string;
  profundidad: number;
  nivel: CampoModelo;
  productos: ProductoComparacion[];
  hijos: GrupoComparacion[];
};

function texto(fila: FilaResultado, campo: string): string {
  const valor = fila[campo];
  return typeof valor === 'string' ? valor : '';
}

function numero(fila: FilaResultado, campo: string): number {
  const valor = fila[campo];
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (typeof valor === 'string') return Number.parseFloat(valor) || 0;
  return 0;
}

function euro(valor: number): string {
  return `${NUMERO.format(valor)} €`;
}

function fechaRefresco(valor: string | undefined): string {
  if (!valor) return 'Actualización del modelo no disponible';
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return 'Actualización del modelo no disponible';
  return `Actualizado ${FECHA.format(fecha)} a las ${new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(fecha)}`;
}

export function ComparacionTemporadasPage() {
  const { cargando: cargandoPermisos, permitido } = useSgiRetailPageAccess('comparacion');
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [temporadaA, setTemporadaA] = useState('S26');
  const [temporadaB, setTemporadaB] = useState('S25');
  const [niveles, setNiveles] = useState<[CampoModelo | null, CampoModelo | null, CampoModelo | null]>([null, null, null]);
  const [categoria, setCategoria] = useState('Todas');
  const [desde, setDesde] = useState(INICIO);
  const [hasta, setHasta] = useState(FIN);
  const [nivel, setNivel] = useState<NivelRetail>('Mes');
  const [filasA, setFilasA] = useState<ProductoComparacion[]>([]);
  const [filasB, setFilasB] = useState<ProductoComparacion[]>([]);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const [actualizado, setActualizado] = useState('');
  const secuencia = useRef(0);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return;
    let vivo = true;
    void cargarMetadatosDesempeno().then((resultado) => {
      if (!vivo) return;
      setMetadatos(resultado);
      setNiveles(nivelesB2CIniciales(resultado));
      const lista = resultado.temporadas;
      const principal = lista.includes('S26') ? 'S26' : lista[0] ?? '';
      const secundaria = lista.includes('S25') ? 'S25' : lista.find((temporada) => temporada !== principal) ?? principal;
      setTemporadaA(principal);
      setTemporadaB(secundaria);
      setActualizado(fechaRefresco(resultado.salud.ultimoRefresco?.endTime));
    }).catch((error: unknown) => {
      if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
    });
    return () => { vivo = false; };
  }, [cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !temporadaA || !temporadaB || niveles.some((nivel) => nivel === null) || desde > hasta) return;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    setFilasA([]);
    setFilasB([]);
    const desplazamientoB = diferenciaTemporadas(temporadaA, temporadaB);
    const desdeB = desplazarFechaAnios(desde, desplazamientoB);
    const hastaB = desplazarFechaAnios(hasta, desplazamientoB);
    const dimensiones = niveles.filter((nivel): nivel is CampoModelo => nivel !== null);
    const filtrosA = { desde, hasta, temporada: temporadaA, categoria, nivel1: dimensiones[0]!, nivel2: dimensiones[1]!, nivel3: dimensiones[2]!, limite: 150 };
    const filtrosB = { desde: desdeB, hasta: hastaB, temporada: temporadaB, categoria, nivel1: dimensiones[0]!, nivel2: dimensiones[1]!, nivel3: dimensiones[2]!, limite: 150 };
    const espera = window.setTimeout(() => {
      void Promise.all([
        consultarModelo(crearConsultaProductos(metadatos, filtrosA)),
        consultarModelo(crearConsultaProductos(metadatos, filtrosB)),
      ]).then(async ([resultadoA, resultadoB]) => {
        const codigos = [...new Set([...resultadoA, ...resultadoB].map((fila) => texto(fila, 'ItemCode')).filter(Boolean))];
        let imagenes: FilaResultado[] = [];
        if (codigos.length) {
          try {
            imagenes = await consultarModelo(crearConsultaImagenes(codigos));
          } catch {
            imagenes = [];
          }
        }
        if (secuencia.current !== id) return;
        const porCodigo = new Map(imagenes.map((fila) => [texto(fila, 'ItemCode'), texto(fila, 'Imagen')]));
        const normalizarFila = (fila: FilaResultado): ProductoComparacion => ({
          codigo: texto(fila, 'ItemCode'),
          nombre: texto(fila, 'Descripcion_modelo') || texto(fila, 'ItemCode'),
          familia: texto(fila, 'Nombre_familia'),
          categoria: texto(fila, 'Categoria'),
          tienda: texto(fila, 'NombreTienda'),
          tipoTienda: texto(fila, 'TipoTienda'),
          ventas: numero(fila, 'VentaNeta'),
          unidades: numero(fila, 'Cantidad'),
          imagen: porCodigo.get(texto(fila, 'ItemCode')) ?? '',
          valoresNivel: dimensiones.map((dimension) => texto(fila, dimension.columna)),
        });
        setFilasA(resultadoA.map(normalizarFila).sort((a, b) => b.ventas - a.ventas));
        setFilasB(resultadoB.map(normalizarFila).sort((a, b) => b.ventas - a.ventas));
        setAbiertos(new Set());
        setCargandoDatos(false);
      }).catch((error: unknown) => {
        if (secuencia.current !== id) return;
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudo consultar la comparativa.');
        setCargandoDatos(false);
      });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [metadatos, temporadaA, temporadaB, desde, hasta, categoria, niveles]);

  const cambiarNivel = useCallback((siguiente: NivelRetail) => {
    setNivel(siguiente);
    setDesde(inicioPeriodo(siguiente, hasta));
  }, [hasta]);

  const cambiarTemporadaA = (siguiente: string) => {
    const desplazamiento = diferenciaTemporadas(temporadaA, siguiente);
    setTemporadaA(siguiente);
    if (desplazamiento) {
      setDesde((fecha) => desplazarFechaAnios(fecha, desplazamiento));
      setHasta((fecha) => desplazarFechaAnios(fecha, desplazamiento));
    }
  };

  const alternar = (clave: string) => setAbiertos((actuales) => {
    const nuevo = new Set(actuales);
    if (nuevo.has(clave)) nuevo.delete(clave);
    else nuevo.add(clave);
    return nuevo;
  });

  const refresco = actualizado || fechaRefresco(metadatos?.salud.ultimoRefresco?.endTime);
  const dimensionesActivas = niveles.filter((nivel): nivel is CampoModelo => nivel !== null);
  const gruposA = useMemo(() => construirJerarquia(filasA, dimensionesActivas), [filasA, dimensionesActivas]);
  const gruposB = useMemo(() => construirJerarquia(filasB, dimensionesActivas), [filasB, dimensionesActivas]);

  const cambiarDimension = (indice: number, valor: string) => {
    const opcion = opcionesNivelB2C(metadatos, niveles, indice).find((campo) => claveDimension(campo) === valor) ?? null;
    if (!opcion) return;
    setNiveles((actuales) => {
      const siguiente = [...actuales] as typeof actuales;
      siguiente[indice] = opcion;
      return siguiente;
    });
  };

  if (cargandoPermisos) return <SgiRetailShell><div className={estilos.estado}>Comprobando acceso a la comparativa…</div></SgiRetailShell>;
  if (!permitido) return <SgiRetailShell><div className={estilos.estado}><h1>No tienes acceso a esta comparativa</h1><Link to="/">Volver al portal</Link></div></SgiRetailShell>;

  return (
    <SgiRetailShell>
      <div className={estilos.pagina}>
        <header className={estilos.cabecera}>
          <div>
            <h1>Comparación entre temporadas</h1>
            <p>{FECHA.format(new Date(`${desde}T00:00:00Z`))} a {FECHA.format(new Date(`${hasta}T00:00:00Z`))} · {refresco}</p>
          </div>
          <div className={estilos.niveles} role="group" aria-label="Periodo de comparación">
            {(['Año', 'Trimestre', 'Mes', 'Semana', 'Día'] as const).map((opcion) => (
              <button key={opcion} type="button" className={nivel === opcion ? estilos.nivelActivo : ''} onClick={() => cambiarNivel(opcion)}>{opcion}</button>
            ))}
          </div>
        </header>

        {errorInicial ? <ErrorComparacion mensaje={errorInicial} inicio /> : null}
        {errorConsulta ? <ErrorComparacion mensaje={errorConsulta} /> : null}

        <section className={estilos.filtros} aria-label="Filtros de temporadas">
          <label className={estilos.control}>
            <span>Temporada A</span>
            <span className={estilos.selectWrap}><select value={temporadaA} onChange={(evento) => cambiarTemporadaA(evento.target.value)}>
              {metadatos?.temporadas.map((valor) => <option key={valor} value={valor}>{valor}</option>)}
            </select><ChevronDown size={16} aria-hidden="true" /></span>
          </label>
          <label className={estilos.control}>
            <span>Temporada B</span>
            <span className={estilos.selectWrap}><select value={temporadaB} onChange={(evento) => setTemporadaB(evento.target.value)}>
              {metadatos?.temporadas.map((valor) => <option key={valor} value={valor}>{valor}</option>)}
            </select><ChevronDown size={16} aria-hidden="true" /></span>
          </label>
          {([0, 1, 2] as const).map((indice) => (
            <label className={estilos.control} key={indice}>
              <span>{`Dimensión ${indice + 1}`}</span>
              <span className={estilos.selectWrap}><select
                aria-label={`Dimensión B2C ${indice + 1}`}
                value={niveles[indice] ? claveDimension(niveles[indice]!) : ''}
                onChange={(evento) => cambiarDimension(indice, evento.target.value)}
              >
                {opcionesNivelB2C(metadatos, niveles, indice).map((campo) => (
                  <option key={claveDimension(campo)} value={claveDimension(campo)}>{campo.etiqueta}</option>
                ))}
              </select><ChevronDown size={16} aria-hidden="true" /></span>
            </label>
          ))}
          <label className={estilos.control}>
            <span>Categoría</span>
            <span className={estilos.selectWrap}><select value={categoria} onChange={(evento) => setCategoria(evento.target.value)}>
              <option value="Todas">Todas</option>{metadatos?.categorias.map((valor) => <option key={valor} value={valor}>{valor}</option>)}
            </select><ChevronDown size={16} aria-hidden="true" /></span>
          </label>
          <div className={estilos.fechas}>
            <strong>Visualizar datos hasta:</strong>
            <label><span>Desde</span><CalendarDays size={14} aria-hidden="true" /><input aria-label="Fecha desde" type="date" value={desde} max={hasta} onChange={(evento) => setDesde(evento.target.value)} /></label>
            <label><span>Hasta</span><CalendarDays size={14} aria-hidden="true" /><input aria-label="Fecha hasta" type="date" value={hasta} min={desde} onChange={(evento) => setHasta(evento.target.value)} /></label>
          </div>
        </section>

        {cargandoDatos ? <div className={estilos.cargando}><RefreshCw size={17} /> Consultando las dos temporadas…</div> : null}
        {!cargandoDatos && !filasA.length && !filasB.length && !errorInicial && !errorConsulta ? (
          <div className={estilos.vacio}>El modelo no devolvió ventas para estas fechas y temporadas.</div>
        ) : null}
        <div className={estilos.comparacion}>
          <PanelTemporada
            temporada={temporadaA}
            grupos={gruposA}
            abierto={abiertos}
            prefijo="A"
            alternar={alternar}
          />
          <PanelTemporada
            temporada={temporadaB}
            grupos={gruposB}
            abierto={abiertos}
            prefijo="B"
            alternar={alternar}
          />
        </div>
        <p className={estilos.nota}>La temporada B usa el mismo intervalo de calendario desplazado según la diferencia entre las temporadas seleccionadas. Los importes de cada panel suman los productos incluidos en el ranking.</p>
      </div>
    </SgiRetailShell>
  );
}

function construirJerarquia(productos: ProductoComparacion[], dimensiones: CampoModelo[]): GrupoComparacion[] {
  type NodoTemporal = Omit<GrupoComparacion, 'hijos'> & { hijos: Map<string, NodoTemporal> };
  const raices = new Map<string, NodoTemporal>();
  for (const producto of productos) {
    let nivelActual = raices;
    let ruta = '';
    producto.valoresNivel.forEach((valor, indice) => {
      const dimension = dimensiones[indice];
      if (!dimension) return;
      const nombre = valor.trim() || 'Sin valor';
      ruta += `/${claveDimension(dimension)}=${nombre}`;
      let nodo = nivelActual.get(nombre);
      if (!nodo) {
        nodo = { nombre, clave: ruta, profundidad: indice, nivel: dimension, productos: [], hijos: new Map() };
        nivelActual.set(nombre, nodo);
      }
      nodo.productos.push(producto);
      nivelActual = nodo.hijos;
    });
  }
  const materializar = (nodos: Map<string, NodoTemporal>): GrupoComparacion[] => [...nodos.values()].map((nodo) => ({
    ...nodo,
    hijos: materializar(nodo.hijos),
  }));
  return materializar(raices);
}

function PanelTemporada({
  temporada,
  grupos,
  abierto,
  prefijo,
  alternar,
}: {
  temporada: string;
  grupos: GrupoComparacion[];
  abierto: Set<string>;
  prefijo: string;
  alternar: (clave: string) => void;
}) {
  const todos = [...new Map(grupos.flatMap((grupo) => grupo.productos).map((producto) => [`${producto.codigo}|${producto.tienda}|${producto.valoresNivel.join('|')}`, producto])).values()];
  const total = todos.reduce((suma, producto) => suma + producto.ventas, 0);
  return (
    <section className={estilos.panelTemporada} aria-label={`Temporada ${temporada}`}>
      <header className={estilos.cabeceraPanel}><strong>{temporada}</strong><span>{euro(total)}</span></header>
      <div className={estilos.listaPanel}>
        {!todos.length ? <div className={estilos.panelVacio}>Sin resultados para {temporada}.</div> : null}
        {grupos.map((grupo) => (
          <GrupoComparacionVista key={grupo.clave} grupo={grupo} abierto={abierto} prefijo={prefijo} alternar={alternar} />
        ))}
      </div>
      <footer className={estilos.piePanel}>Ventas de {NUMERO.format(todos.length)} registros de producto/tienda</footer>
    </section>
  );
}

function GrupoComparacionVista({
  grupo,
  abierto,
  prefijo,
  alternar,
}: {
  grupo: GrupoComparacion;
  abierto: Set<string>;
  prefijo: string;
  alternar: (clave: string) => void;
}) {
  const clave = `${prefijo}:${grupo.clave}`;
  const contraido = abierto.has(clave);
  const importe = grupo.productos.reduce((suma, producto) => suma + producto.ventas, 0);
  const claseCabecera = grupo.profundidad === 0 ? estilos.cabeceraGrupo : estilos.cabeceraSubgrupo;
  return (
    <section className={grupo.profundidad === 0 ? estilos.grupo : estilos.subgrupo}>
      <button type="button" className={claseCabecera} aria-expanded={!contraido} onClick={() => alternar(clave)}>
        <span>{contraido ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
        <strong>{grupo.profundidad > 0 ? `${grupo.nivel.etiqueta}: ${grupo.nombre}` : grupo.nombre}</strong><b>{euro(importe)}</b>
      </button>
      {!contraido ? grupo.hijos.length ? grupo.hijos.map((hijo) => (
        <GrupoComparacionVista key={hijo.clave} grupo={hijo} abierto={abierto} prefijo={prefijo} alternar={alternar} />
      )) : (
        <div className={estilos.productos}>
          {grupo.productos.map((producto, indice) => <FilaProducto key={`${producto.codigo}-${producto.tienda}-${indice}`} producto={producto} puesto={indice + 1} />)}
        </div>
      ) : null}
    </section>
  );
}

function FilaProducto({ producto, puesto }: { producto: ProductoComparacion; puesto: number }) {
  const [imagenFallida, setImagenFallida] = useState(false);
  return (
    <article className={estilos.producto}>
      <span className={estilos.puesto}>{puesto}</span>
      <div className={estilos.imagen}>
        {producto.imagen && !imagenFallida ? <img src={producto.imagen} alt={producto.nombre} loading="lazy" onError={() => setImagenFallida(true)} /> : <Image size={20} aria-label="Imagen de producto no disponible" />}
      </div>
      <div className={estilos.detalleProducto}>
        <strong title={producto.nombre}>{producto.nombre}</strong>
        <span><code>{producto.codigo}</code>{producto.familia ? ` · ${producto.familia}` : ''}</span>
      </div>
      <b className={estilos.importe}>{euro(producto.ventas)}</b>
      <span className={estilos.unidades}>{NUMERO.format(producto.unidades)}</span>
    </article>
  );
}

function ErrorComparacion({ mensaje, inicio = false }: { mensaje: string; inicio?: boolean }) {
  return (
    <div className={estilos.error} role="alert">
      <strong>{inicio ? 'No se pudo conectar al modelo SgiRetail.' : 'La consulta de temporada ha fallado.'}</strong>
      <span>{mensaje}</span>
      {inicio ? <span>Inicia la API desde <code>api</code> con <code>func start</code> y comprueba la sesión de Azure CLI.</span> : null}
    </div>
  );
}
