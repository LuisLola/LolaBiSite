import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Image, PackageSearch, RefreshCw, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ComparacionTemporadasPage } from '../ComparacionTemporadas/ComparacionTemporadasPage';
import { SelectorModoRanking, useModoRanking } from '../Ranking/ModoRanking';
import { Link } from 'react-router-dom';
import { BarraFiltrosRetail } from '../BarraFiltrosRetail';
import { SgiRetailShell, useSgiRetailPageAccess } from '../ReportShell';
import { parsearFechaISO } from '../fechasRetail';
import { filtrosModelo, nivelesActivos, rangoFechas, textoDesglose, useFiltrosRetail } from '../filtrosRetail';
import {
  MAX_FILAS_CATALOGO,
  etiquetaCampo,
  type CampoModelo,
  type MetadatosDesempeno,
  useSgiRetail,
} from '../sgiretailDashboard';
import { aProducto, agruparProductos, clavesGrupos, texto, type GrupoProductos, type Producto } from '../productosRetail';
import estilos from './CatalogoTemporadaPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

type Grupo = GrupoProductos;

function euros(valor: number): string {
  return `${ENTERO.format(valor)} €`;
}

/**
 * Ranking de productos de Retail: el catálogo con foto de los más vendidos de
 * cada grupo, en una temporada (ranking único) o en dos lado a lado (comparar).
 */
export function CatalogoTemporadaPage() {
  const [modo] = useModoRanking();
  const selector = <SelectorModoRanking />;
  return modo === 'comparar' ? <ComparacionTemporadasPage selector={selector} /> : <RankingUnico selector={selector} />;
}

function RankingUnico({ selector }: { selector: ReactNode }) {
  const { cargando: cargandoPermisos, permitido } = useSgiRetailPageAccess('catalogo');
  const api = useSgiRetail();
  const { filtros } = useFiltrosRetail();
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [productos, setProductos] = useState<Producto[]>([]);
  const [truncado, setTruncado] = useState(false);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [cerrados, setCerrados] = useState<Set<string>>(() => new Set());
  const secuencia = useRef(0);

  const niveles = useMemo(() => nivelesActivos(filtros, metadatos), [filtros, metadatos]);
  const dimensiones = useMemo(() => niveles.filter((nivel): nivel is CampoModelo => nivel !== null), [niveles]);
  const { desde, hasta } = rangoFechas(filtros, metadatos);
  const modelo = useMemo(() => filtrosModelo(filtros, metadatos), [filtros, metadatos]);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((resultado) => { if (vivo) setMetadatos(resultado); }).catch((error: unknown) => {
      if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !dimensiones.length || !hasta || desde > hasta) return undefined;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    const espera = window.setTimeout(() => {
      void api.productos({
        desde, hasta, ...modelo,
        nivel1: dimensiones[0]!, nivel2: dimensiones[1] ?? null, nivel3: dimensiones[2] ?? null,
        porGrupo: filtros.topN, limite: MAX_FILAS_CATALOGO,
      }).then(async (filas) => {
        const codigos = filas.map((fila) => texto(fila, 'ItemCode')).filter(Boolean);
        // Una imagen ausente no impide enseñar el producto ni sus cifras.
        const imagenes = await api.imagenes(codigos).catch(() => []);
        if (secuencia.current !== id) return;
        const porCodigo = new Map(imagenes.map((fila) => [texto(fila, 'ItemCode'), texto(fila, 'Imagen')]));
        setProductos(filas.map((fila, indice) => aProducto(fila, dimensiones, porCodigo, indice)));
        setTruncado(filas.length >= MAX_FILAS_CATALOGO);
        setCargandoDatos(false);
      }).catch((error: unknown) => {
        if (secuencia.current !== id) return;
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudo consultar el ranking.');
        setCargandoDatos(false);
      });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [api, metadatos, dimensiones, desde, hasta, modelo, filtros.topN]);

  const visibles = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase('es');
    return termino
      ? productos.filter((p) => `${p.codigo} ${p.nombre} ${p.familia}`.toLocaleLowerCase('es').includes(termino))
      : productos;
  }, [productos, busqueda]);
  const grupos = useMemo(() => agruparProductos(visibles, dimensiones), [visibles, dimensiones]);
  const todas = useMemo(() => clavesGrupos(grupos), [grupos]);
  const referencias = new Set(visibles.map((p) => p.codigo)).size;
  const totalVisible = visibles.reduce((suma, p) => suma + p.ventas, 0);
  const refresco = metadatos?.salud.ultimoRefresco?.endTime;

  const alternar = (clave: string) => setCerrados((actuales) => {
    const nuevo = new Set(actuales);
    if (nuevo.has(clave)) nuevo.delete(clave);
    else nuevo.add(clave);
    return nuevo;
  });

  if (cargandoPermisos) return <SgiRetailShell><div className={estilos.estado}>Comprobando acceso al ranking…</div></SgiRetailShell>;
  if (!permitido) return <SgiRetailShell><div className={estilos.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></SgiRetailShell>;

  return (
    <SgiRetailShell metadatos={metadatos}>
      <div className={estilos.pagina}>
        <CabeceraFija>
          <header className={estilos.cabecera}>
            <div>
              <span className={estilos.antetitulo}>Retail</span>
              <h1>Ranking de productos</h1>
            </div>
            {selector}
            <p className={estilos.periodo}>
              {hasta ? <strong>{FECHA.format(parsearFechaISO(desde))} – {FECHA.format(parsearFechaISO(hasta))}</strong> : 'Cargando periodo…'}
              <span>{refresco ? `Datos actualizados el ${FECHA_HORA.format(new Date(refresco))}` : 'Actualización del modelo no disponible'}</span>
            </p>
          </header>

          <BarraFiltrosRetail metadatos={metadatos} conTopN />
        </CabeceraFija>

        {errorInicial ? <Aviso titulo="No se pudo conectar al modelo SgiRetail" mensaje={errorInicial} /> : null}
        {errorConsulta ? <Aviso titulo="La consulta del ranking ha fallado" mensaje={errorConsulta} /> : null}

        <div className={estilos.resumen}>
          <div className={estilos.cifra}><strong>{ENTERO.format(referencias)}</strong><span>referencias en el ranking</span></div>
          <div className={estilos.cifra}><strong>{euros(totalVisible)}</strong><span>venta de los productos mostrados</span></div>
          <div className={estilos.cifra}><strong>Top {filtros.topN}</strong><span>más vendidos de cada {textoDesglose(niveles) || 'grupo'}</span></div>
          <div className={estilos.accionesResumen}>
            <label className={estilos.buscar}>
              <Search size={16} aria-hidden="true" />
              <input type="search" value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} placeholder="Buscar en el ranking: nombre o referencia" aria-label="Buscar en el ranking" />
            </label>
            {todas.length ? (
              <button type="button" className={estilos.botonSecundario} onClick={() => setCerrados(cerrados.size ? new Set() : new Set(grupos.map((g) => g.clave)))}>
                {cerrados.size ? <ChevronsUpDown size={15} aria-hidden="true" /> : <ChevronsDownUp size={15} aria-hidden="true" />}
                {cerrados.size ? 'Expandir todo' : 'Contraer todo'}
              </button>
            ) : null}
          </div>
        </div>

        <section className={`${estilos.catalogo} ${cargandoDatos && productos.length ? estilos.atenuado : ''}`} aria-label="Ranking de productos" aria-busy={cargandoDatos}>
          {cargandoDatos && !productos.length ? <div className={estilos.cargando}><RefreshCw size={17} aria-hidden="true" /> Cargando el ranking…</div> : null}
          {!cargandoDatos && !visibles.length && !errorInicial && !errorConsulta && metadatos ? (
            <div className={estilos.vacio}>
              <PackageSearch size={30} aria-hidden="true" />
              <strong>{busqueda ? `Ningún producto del ranking coincide con «${busqueda}»` : 'No hay ventas de productos para estos filtros'}</strong>
              <span>{busqueda ? 'Prueba con otra referencia o borra la búsqueda.' : 'Amplía el periodo o quita algún filtro.'}</span>
            </div>
          ) : null}
          {grupos.map((grupo) => (
            <GrupoVista key={grupo.clave} grupo={grupo} cerrados={cerrados} alternar={alternar} />
          ))}
          {truncado ? <p className={estilos.nota}>El ranking llega al máximo de {ENTERO.format(MAX_FILAS_CATALOGO)} productos: algunos grupos con menos venta pueden quedar fuera. Reduce el top o añade filtros.</p> : null}
        </section>
        <p className={estilos.nota}>Los importes de cada grupo suman solo los productos de su ranking, no toda la venta del grupo.</p>
      </div>
    </SgiRetailShell>
  );
}

function GrupoVista({ grupo, cerrados, alternar }: { grupo: Grupo; cerrados: Set<string>; alternar: (clave: string) => void }) {
  const cerrado = cerrados.has(grupo.clave);
  const importe = grupo.productos.reduce((suma, p) => suma + p.ventas, 0);
  const maximo = Math.max(1, ...grupo.productos.map((p) => p.ventas));
  const esHoja = !grupo.hijos.length;
  return (
    <section className={`${estilos.grupo} ${estilos[`nivel${grupo.profundidad + 1}`] ?? ''}`}>
      <button type="button" className={estilos.cabeceraGrupo} onClick={() => alternar(grupo.clave)} aria-expanded={!cerrado}>
        {cerrado ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        <span className={estilos.nivelGrupo}>{etiquetaCampo(grupo.nivel)}</span>
        <strong>{grupo.nombre}</strong>
        <small>{esHoja ? `${grupo.productos.length} ${grupo.productos.length === 1 ? 'producto' : 'productos'}` : `${grupo.hijos.length} ${grupo.hijos.length === 1 ? 'grupo' : 'grupos'}`}</small>
        <b>{euros(importe)}</b>
      </button>
      {!cerrado ? (
        esHoja ? (
          <div className={estilos.productos}>
            {grupo.productos.map((producto) => <TarjetaProducto key={`${producto.codigo}-${producto.puesto}`} producto={producto} maximo={maximo} />)}
          </div>
        ) : (
          <div className={estilos.hijos}>
            {grupo.hijos.map((hijo) => <GrupoVista key={hijo.clave} grupo={hijo} cerrados={cerrados} alternar={alternar} />)}
          </div>
        )
      ) : null}
    </section>
  );
}

function TarjetaProducto({ producto, maximo }: { producto: Producto; maximo: number }) {
  const [imagenFallida, setImagenFallida] = useState(false);
  return (
    <article className={estilos.producto}>
      <div className={estilos.imagen}>
        <span className={`${estilos.puesto} ${producto.puesto <= 3 ? estilos.podio : ''}`} aria-label={`Puesto ${producto.puesto}`}>{producto.puesto}</span>
        {producto.imagen && !imagenFallida
          ? <img src={producto.imagen} alt="" loading="lazy" onError={() => setImagenFallida(true)} />
          : <Image size={26} strokeWidth={1.4} aria-label="Sin imagen" />}
      </div>
      <div className={estilos.datosProducto}>
        <strong className={estilos.nombreProducto} title={producto.nombre}>{producto.nombre}</strong>
        <span className={estilos.referencia}>{producto.codigo}{producto.familia ? ` · ${producto.familia}` : ''}</span>
        <div className={estilos.ventasProducto}>
          <strong>{euros(producto.ventas)}</strong>
          <span>{ENTERO.format(producto.unidades)} uds</span>
        </div>
        <div className={estilos.barraVenta} aria-hidden="true"><span style={{ width: `${Math.max(2, (producto.ventas / maximo) * 100)}%` }} /></div>
        <span className={estilos.pvp}>{producto.precioLista === null ? 'PVP no disponible' : `PVP ${euros(producto.precioLista)}`}</span>
      </div>
    </article>
  );
}

function Aviso({ titulo, mensaje }: { titulo: string; mensaje: string }) {
  return (
    <div className={estilos.error} role="alert">
      <strong>{titulo}</strong>
      <span>{mensaje}</span>
    </div>
  );
}
