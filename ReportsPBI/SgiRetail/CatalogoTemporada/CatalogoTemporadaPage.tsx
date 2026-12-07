import { CalendarDays, ChevronDown, ChevronRight, Image, PackageSearch, RefreshCw, Search } from 'lucide-react';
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
import estilos from './CatalogoTemporadaPage.module.css';

const INICIO = '2026-12-01';
const FIN = '2026-12-07';
const NUMERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

type Producto = {
  codigo: string;
  nombre: string;
  familia: string;
  categoria: string;
  tienda: string;
  tipoTienda: string;
  proveedor: string;
  precioLista: number | null;
  ventas: number;
  unidades: number;
  imagen: string;
  valoresNivel: string[];
};

type GrupoCatalogo = {
  nombre: string;
  clave: string;
  nivel: CampoModelo;
  profundidad: number;
  productos: Producto[];
  hijos: GrupoCatalogo[];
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

function eur(valor: number): string {
  return `${NUMERO.format(valor)} €`;
}

function fechaRefresco(valor: string | undefined): string {
  if (!valor) return 'Actualización del modelo no disponible';
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return 'Actualización del modelo no disponible';
  return `Actualizado ${FECHA.format(fecha)} a las ${new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(fecha)}`;
}

function importeProducto(producto: Producto): number {
  return producto.ventas;
}

export function CatalogoTemporadaPage() {
  const { cargando: cargandoPermisos, permitido } = useSgiRetailPageAccess('catalogo');
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [temporada, setTemporada] = useState('S26');
  const [niveles, setNiveles] = useState<[CampoModelo | null, CampoModelo | null, CampoModelo | null]>([null, null, null]);
  const [categoria, setCategoria] = useState('Todas');
  const [desde, setDesde] = useState(INICIO);
  const [hasta, setHasta] = useState(FIN);
  const [nivel, setNivel] = useState<NivelRetail>('Mes');
  const [busqueda, setBusqueda] = useState('');
  const [productos, setProductos] = useState<Producto[]>([]);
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
      setTemporada(resultado.temporadas.includes('S26') ? 'S26' : resultado.temporadas[0] ?? '');
      setActualizado(fechaRefresco(resultado.salud.ultimoRefresco?.endTime));
    }).catch((error: unknown) => {
      if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
    });
    return () => { vivo = false; };
  }, [cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !temporada || niveles.some((nivel) => nivel === null) || desde > hasta) return;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    setProductos([]);
    const espera = window.setTimeout(() => {
      const dimensiones = niveles.filter((nivel): nivel is CampoModelo => nivel !== null);
      const filtros = {
        desde, hasta, temporada, categoria,
        nivel1: dimensiones[0]!, nivel2: dimensiones[1] ?? null, nivel3: dimensiones[2] ?? null, limite: 300,
      };
      void consultarModelo(crearConsultaProductos(metadatos, filtros)).then(async (filas) => {
        const codigos = [...new Set(filas.map((fila) => texto(fila, 'ItemCode')).filter(Boolean))];
        let imagenes: FilaResultado[] = [];
        if (codigos.length) {
          try {
            imagenes = await consultarModelo(crearConsultaImagenes(codigos));
          } catch {
            // Una imagen ausente no impide mostrar el producto ni sus medidas.
            imagenes = [];
          }
        }
        if (secuencia.current !== id) return;
        const porCodigo = new Map(imagenes.map((fila) => [texto(fila, 'ItemCode'), texto(fila, 'Imagen')]));
        const resultado = filas.map((fila) => ({
          codigo: texto(fila, 'ItemCode'),
          nombre: texto(fila, 'Descripcion_modelo') || texto(fila, 'ItemCode'),
          familia: texto(fila, 'Nombre_familia'),
          categoria: texto(fila, 'Categoria'),
          tienda: texto(fila, 'NombreTienda'),
          tipoTienda: texto(fila, 'TipoTienda'),
          proveedor: texto(fila, 'Nombre_de_Proveedor'),
          precioLista: numero(fila, 'PVP_ESPANA_Y_PORTUGAL') || null,
          ventas: numero(fila, 'VentaNeta'),
          unidades: numero(fila, 'Cantidad'),
          imagen: porCodigo.get(texto(fila, 'ItemCode')) ?? '',
          valoresNivel: dimensiones.map((dimension) => texto(fila, dimension.columna)),
        } satisfies Producto));
        setProductos(resultado);
        setAbiertos(new Set());
        setCargandoDatos(false);
      }).catch((error: unknown) => {
        if (secuencia.current !== id) return;
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudo consultar el catálogo.');
        setCargandoDatos(false);
      });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [metadatos, temporada, desde, hasta, categoria, niveles]);

  const productosFiltrados = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase('es');
    return [...productos]
      .filter((producto) => !termino || `${producto.codigo} ${producto.nombre} ${producto.familia}`.toLocaleLowerCase('es').includes(termino))
      .sort((a, b) => b.ventas - a.ventas);
  }, [productos, busqueda]);

  const dimensionesActivas = niveles.filter((nivel): nivel is CampoModelo => nivel !== null);
  const grupos = useMemo(
    () => construirJerarquia(productosFiltrados, dimensionesActivas),
    [productosFiltrados, dimensionesActivas],
  );

  const cambiarDimension = (indice: number, valor: string) => {
    const opcion = opcionesNivelB2C(metadatos, niveles, indice).find((campo) => claveDimension(campo) === valor) ?? null;
    if (!opcion) return;
    setNiveles((actuales) => {
      const siguiente = [...actuales] as typeof actuales;
      siguiente[indice] = opcion;
      return siguiente;
    });
  };

  const cambiarNivel = useCallback((siguiente: NivelRetail) => {
    setNivel(siguiente);
    setDesde(inicioPeriodo(siguiente, hasta));
  }, [hasta]);

  const cambiarTemporada = (siguiente: string) => {
    const diferencia = diferenciaTemporadas(temporada, siguiente);
    setTemporada(siguiente);
    if (diferencia) {
      setDesde((fecha) => desplazarFechaAnios(fecha, diferencia));
      setHasta((fecha) => desplazarFechaAnios(fecha, diferencia));
    }
  };

  const alternar = (clave: string) => setAbiertos((actuales) => {
    const nuevo = new Set(actuales);
    if (nuevo.has(clave)) nuevo.delete(clave);
    else nuevo.add(clave);
    return nuevo;
  });

  const maxVenta = Math.max(1, ...productosFiltrados.map(importeProducto));
  const totalMostrado = productosFiltrados.reduce((suma, producto) => suma + producto.ventas, 0);
  const refresco = actualizado || fechaRefresco(metadatos?.salud.ultimoRefresco?.endTime);

  if (cargandoPermisos) return <SgiRetailShell><div className={estilos.estado}>Comprobando acceso al catálogo…</div></SgiRetailShell>;
  if (!permitido) return <SgiRetailShell><div className={estilos.estado}><h1>No tienes acceso a este catálogo</h1><Link to="/">Volver al portal</Link></div></SgiRetailShell>;

  return (
    <SgiRetailShell>
      <div className={estilos.pagina}>
        <header className={estilos.cabecera}>
          <div>
            <h1>Ranking de productos</h1>
            <p>{FECHA.format(new Date(`${desde}T00:00:00Z`))} a {FECHA.format(new Date(`${hasta}T00:00:00Z`))} · {refresco}</p>
          </div>
          <div className={estilos.niveles} role="group" aria-label="Periodo del catálogo">
            {(['Año', 'Trimestre', 'Mes', 'Semana', 'Día'] as const).map((opcion) => (
              <button key={opcion} type="button" className={nivel === opcion ? estilos.nivelActivo : ''} onClick={() => cambiarNivel(opcion)}>{opcion}</button>
            ))}
          </div>
        </header>

        {errorInicial ? <ErrorConsulta mensaje={errorInicial} inicio /> : null}
        {errorConsulta ? <ErrorConsulta mensaje={errorConsulta} /> : null}

        <section className={estilos.filtros} aria-label="Filtros del catálogo">
          <label className={estilos.control}>
            <span>Temporada</span>
            <span className={estilos.selectWrap}><select value={temporada} onChange={(evento) => cambiarTemporada(evento.target.value)}>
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

        <div className={estilos.resumen}>
          <div><strong>{NUMERO.format(productosFiltrados.length)}</strong><span>productos mostrados</span></div>
          <div><strong>{eur(totalMostrado)}</strong><span>ventas de los productos visibles</span></div>
          <label className={estilos.buscar}><Search size={16} aria-hidden="true" /><input value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} placeholder="Buscar producto o referencia" /></label>
        </div>

        <section className={estilos.catalogo} aria-label={`Productos de la temporada ${temporada}`}>
          {cargandoDatos ? <div className={estilos.cargando}><RefreshCw size={17} /> Cargando artículos de {temporada}…</div> : null}
          {!cargandoDatos && !productosFiltrados.length && !errorInicial && !errorConsulta ? (
            <div className={estilos.vacio}><PackageSearch size={30} /><strong>No hay productos para estos filtros</strong><span>Prueba otra temporada o amplía el periodo.</span></div>
          ) : null}
          {grupos.map((grupo) => (
            <GrupoCatalogo
              key={grupo.clave}
              grupo={grupo}
              abiertos={abiertos}
              alternar={alternar}
              maxVenta={maxVenta}
            />
          ))}
          {productos.length >= 300 ? <p className={estilos.limite}>Se muestran los 300 productos con más venta para estos filtros.</p> : null}
        </section>
      </div>
    </SgiRetailShell>
  );
}

function construirJerarquia(productos: Producto[], dimensiones: CampoModelo[]): GrupoCatalogo[] {
  type NodoTemporal = Omit<GrupoCatalogo, 'hijos'> & { hijos: Map<string, NodoTemporal> };
  const raices = new Map<string, NodoTemporal>();

  for (const producto of productos) {
    let nivelActual = raices;
    let ruta = '';
    dimensiones.forEach((dimension, indice) => {
      const nombre = producto.valoresNivel[indice]?.trim() || 'Sin valor';
      ruta += `/${claveDimension(dimension)}=${nombre}`;
      let nodo = nivelActual.get(nombre);
      if (!nodo) {
        nodo = {
          nombre,
          clave: ruta,
          nivel: dimension,
          profundidad: indice,
          productos: [],
          hijos: new Map(),
        };
        nivelActual.set(nombre, nodo);
      }
      nodo.productos.push(producto);
      nivelActual = nodo.hijos;
    });
  }

  const materializar = (nodos: Map<string, NodoTemporal>): GrupoCatalogo[] => [...nodos.values()].map((nodo) => ({
    ...nodo,
    hijos: materializar(nodo.hijos),
  }));
  return materializar(raices);
}

function GrupoCatalogo({
  grupo,
  abiertos,
  alternar,
  maxVenta,
}: {
  grupo: GrupoCatalogo;
  abiertos: Set<string>;
  alternar: (clave: string) => void;
  maxVenta: number;
}) {
  const contraido = abiertos.has(grupo.clave);
  const importe = grupo.productos.reduce((suma, producto) => suma + producto.ventas, 0);
  const refs = new Set(grupo.productos.map((producto) => producto.codigo)).size;
  const claseCabecera = grupo.profundidad === 0 ? estilos.cabeceraGrupo : estilos.cabeceraSubgrupo;

  return (
    <section className={grupo.profundidad === 0 ? estilos.grupo : estilos.subgrupo}>
      <button type="button" className={claseCabecera} onClick={() => alternar(grupo.clave)} aria-expanded={!contraido}>
        <span>{contraido ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
        <strong>{grupo.profundidad > 0 ? `${grupo.nivel.etiqueta}: ${grupo.nombre}` : grupo.nombre}</strong>
        {grupo.profundidad === 0 ? <small>{refs} ref.</small> : null}
        <b>{eur(importe)}</b>
      </button>
      {!contraido ? grupo.hijos.length ? grupo.hijos.map((hijo) => (
        <GrupoCatalogo key={hijo.clave} grupo={hijo} abiertos={abiertos} alternar={alternar} maxVenta={maxVenta} />
      )) : (
        <div className={estilos.productos}>
          {grupo.productos.map((producto, indice) => (
            <TarjetaProducto key={`${producto.codigo}-${producto.tienda}-${indice}`} producto={producto} puesto={indice + 1} maxVenta={maxVenta} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function TarjetaProducto({ producto, puesto, maxVenta }: { producto: Producto; puesto: number; maxVenta: number }) {
  const [imagenFallida, setImagenFallida] = useState(false);
  return (
    <article className={estilos.producto}>
      <div className={estilos.insignias}><span>{puesto}</span>{producto.categoria ? <small>{producto.categoria}</small> : null}</div>
      <div className={estilos.imagen}>
        {producto.imagen && !imagenFallida ? <img src={producto.imagen} alt={producto.nombre} loading="lazy" onError={() => setImagenFallida(true)} /> : <Image size={24} strokeWidth={1.5} aria-label="Imagen de producto no disponible" />}
      </div>
      <code>{producto.codigo}</code>
      <strong className={estilos.nombreProducto}>{producto.nombre}</strong>
      <span className={estilos.familia}>{producto.familia || producto.categoria}</span>
      <strong className={estilos.ventasProducto}>{eur(producto.ventas)}</strong>
      <div className={estilos.barraVenta}><span style={{ width: `${Math.min(100, (producto.ventas / maxVenta) * 100)}%` }} /></div>
      <div className={estilos.pieProducto}><span>{DECIMAL.format(producto.unidades)} uds</span><span>{producto.precioLista === null ? 'PVP —' : `PVP ${eur(producto.precioLista)}`}</span></div>
    </article>
  );
}

function ErrorConsulta({ mensaje, inicio = false }: { mensaje: string; inicio?: boolean }) {
  return (
    <div className={estilos.error} role="alert">
      <strong>{inicio ? 'No se pudo conectar al modelo SgiRetail.' : 'La consulta de catálogo ha fallado.'}</strong>
      <span>{mensaje}</span>
      {inicio ? <span>Inicia la API desde <code>api</code> con <code>func start</code> y comprueba la sesión de Azure CLI.</span> : null}
    </div>
  );
}
