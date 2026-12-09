/*
 * «LC - Rankings Producto» (página RankingTemporadas del informe B2BSalesOrder).
 *
 * Sustituye al visual HTML de la medida 'HTML Catálogo B2B': los N modelo-color
 * que más venden (o más unidades, o mayor PVP) de cada grupo, con su foto.
 * Mismas reglas que la medida: importe bruto, sin pedidos anulados ni
 * incidencias, hasta la fecha de corte y de la temporada elegida.
 */
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Image, PackageSearch, RefreshCw, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SelectorModoRanking, useModoRanking } from '../../SgiRetail/Ranking/ModoRanking';
import { RankingComparadoB2B } from './RankingComparadoB2B';
import { Link } from 'react-router-dom';
import estilos from '../../SgiRetail/CatalogoTemporada/CatalogoTemporadaPage.module.css';
import { parsearFechaISO } from '../../SgiRetail/fechasRetail';
import { agruparProductos, clavesGrupos, numero, texto, type GrupoProductos, type Producto } from '../../SgiRetail/productosRetail';
import { etiquetaCampo, type CampoModelo, type FilaResultado } from '../../SgiRetail/sgiretailDashboard';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import { BarraFiltrosB2B } from '../BarraFiltrosB2B';
import { MAX_FILAS_RANKING_B2B, useB2B, type MetadatosB2B, type OrdenRanking } from '../clienteB2B';
import {
  ORDENES_RANKING,
  fechaCorte,
  filtrosModeloB2B,
  nivelesB2B,
  nombreTemporada,
  temporadaEfectiva,
  textoNiveles,
  useFiltrosB2B,
} from '../filtrosB2B';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const PRECIO = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

export type ProductoB2B = Producto & { marca: string };

function euros(valor: number): string {
  return `${ENTERO.format(valor)} €`;
}

/** Fila de `/api/informes/b2b/productos` → producto del ranking. */
export function aProductoB2B(fila: FilaResultado, niveles: CampoModelo[], indice: number): ProductoB2B {
  const codigo = texto(fila, 'Modelo-Color');
  return {
    codigo,
    nombre: texto(fila, 'Articulo') || codigo,
    familia: '',
    categoria: texto(fila, 'Tipo'),
    temporada: '',
    marca: texto(fila, 'Marca'),
    precioLista: numero(fila, 'PVP') || null,
    ventas: numero(fila, 'VentaNeta'),
    unidades: numero(fila, 'Cantidad'),
    puesto: numero(fila, 'Puesto') || indice + 1,
    imagen: texto(fila, 'Imagen'),
    valoresNivel: niveles.map((nivel) => texto(fila, nivel.columna).trim() || 'Sin valor'),
  };
}

function valorOrden(producto: ProductoB2B, orden: OrdenRanking): number {
  if (orden === 'unidades') return producto.unidades;
  if (orden === 'pvp') return producto.precioLista ?? 0;
  return producto.ventas;
}

/** Ranking único de una temporada o dos temporadas lado a lado (?modo=comparar). */
export function RankingProductosB2BPage() {
  const [modo] = useModoRanking();
  const selector = <SelectorModoRanking />;
  return modo === 'comparar' ? <RankingComparadoB2B selector={selector} /> : <RankingUnicoB2B selector={selector} />;
}

function RankingUnicoB2B({ selector }: { selector: ReactNode }) {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess('ranking');
  const api = useB2B();
  const { filtros } = useFiltrosB2B();
  const [metadatos, setMetadatos] = useState<MetadatosB2B | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [productos, setProductos] = useState<ProductoB2B[]>([]);
  const [truncado, setTruncado] = useState(false);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [cerrados, setCerrados] = useState<Set<string>>(() => new Set());
  const secuencia = useRef(0);

  const [nivel1, nivel2] = nivelesB2B(filtros, metadatos);
  const niveles = useMemo(
    () => [nivel1, nivel2].filter((nivel): nivel is CampoModelo => nivel !== null),
    // Por tabla y columna: `nivelesB2B` devuelve objetos del metadato, pero así
    // el efecto de consulta no depende de la identidad de nada.
    [nivel1?.tabla, nivel1?.columna, nivel2?.tabla, nivel2?.columna],
  );
  const temporada = temporadaEfectiva(filtros, metadatos);
  const hasta = fechaCorte(filtros, metadatos);
  const modelo = useMemo(() => filtrosModeloB2B(filtros, metadatos), [filtros, metadatos]);

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((resultado) => { if (vivo) setMetadatos(resultado); }).catch((error: unknown) => {
      if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo B2B.');
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !niveles.length || !hasta) return undefined;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    const espera = window.setTimeout(() => {
      void api.ranking({
        hasta, temporada, niveles, orden: filtros.orden, porGrupo: filtros.topN, limite: MAX_FILAS_RANKING_B2B, ...modelo,
        muestrario: filtros.muestrario,
      }).then((filas) => {
        if (secuencia.current !== id) return;
        setProductos(filas.map((fila, indice) => aProductoB2B(fila, niveles, indice)));
        setTruncado(filas.length >= MAX_FILAS_RANKING_B2B);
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
  }, [api, metadatos, niveles, hasta, temporada, modelo, filtros.orden, filtros.topN, filtros.muestrario]);

  const visibles = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase('es');
    return termino
      ? productos.filter((p) => `${p.codigo} ${p.nombre} ${p.marca}`.toLocaleLowerCase('es').includes(termino))
      : productos;
  }, [productos, busqueda]);
  const grupos = useMemo(() => agruparProductos(visibles, niveles), [visibles, niveles]);
  const todas = useMemo(() => clavesGrupos(grupos), [grupos]);
  const referencias = new Set(visibles.map((p) => p.codigo)).size;
  const totalVisible = visibles.reduce((suma, p) => suma + p.ventas, 0);
  const unidadesVisibles = visibles.reduce((suma, p) => suma + p.unidades, 0);
  const refresco = metadatos?.salud.ultimoRefresco?.endTime;
  const ordenTexto = ORDENES_RANKING.find((o) => o.valor === filtros.orden)?.etiqueta ?? 'Ventas (€)';

  const alternar = (clave: string) => setCerrados((actuales) => {
    const nuevo = new Set(actuales);
    if (nuevo.has(clave)) nuevo.delete(clave);
    else nuevo.add(clave);
    return nuevo;
  });

  if (cargandoPermisos) return <B2BShell><div className={estilos.estado}>Comprobando acceso al ranking…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={estilos.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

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
              {hasta
                ? <strong>{temporada ? `${temporada} · ${nombreTemporada(metadatos, temporada)}` : 'Todas las temporadas'} · pedidos hasta el {FECHA.format(parsearFechaISO(hasta))}</strong>
                : 'Cargando periodo…'}
              <span>{refresco ? `Datos actualizados el ${FECHA_HORA.format(new Date(refresco))}` : 'Actualización del modelo no disponible'}</span>
            </p>
          </header>

          <BarraFiltrosB2B metadatos={metadatos} conRanking />
        </CabeceraFija>

        {errorInicial ? <Aviso titulo="No se pudo conectar al modelo B2B" mensaje={errorInicial} /> : null}
        {errorConsulta ? <Aviso titulo="La consulta del ranking ha fallado" mensaje={errorConsulta} /> : null}

        <div className={estilos.resumen}>
          <div className={estilos.cifra}><strong>{ENTERO.format(referencias)}</strong><span>modelos-color en el ranking</span></div>
          <div className={estilos.cifra}><strong>{euros(totalVisible)}</strong><span>importe bruto de los mostrados</span></div>
          <div className={estilos.cifra}><strong>{ENTERO.format(unidadesVisibles)}</strong><span>unidades pedidas</span></div>
          <div className={estilos.cifra}><strong>Top {filtros.topN}</strong><span>por {ordenTexto.toLocaleLowerCase('es')} de cada {textoNiveles(niveles) || 'grupo'}</span></div>
          <div className={estilos.accionesResumen}>
            <label className={estilos.buscar}>
              <Search size={16} aria-hidden="true" />
              <input type="search" value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} placeholder="Buscar en el ranking: nombre, modelo o marca" aria-label="Buscar en el ranking" />
            </label>
            {todas.length ? (
              <button type="button" className={estilos.botonSecundario} onClick={() => setCerrados(cerrados.size ? new Set() : new Set(grupos.map((g) => g.clave)))}>
                {cerrados.size ? <ChevronsUpDown size={15} aria-hidden="true" /> : <ChevronsDownUp size={15} aria-hidden="true" />}
                {cerrados.size ? 'Expandir todo' : 'Contraer todo'}
              </button>
            ) : null}
          </div>
        </div>

        <section className={`${estilos.catalogo} ${cargandoDatos && productos.length ? estilos.atenuado : ''}`} aria-label="Ranking de productos B2B" aria-busy={cargandoDatos}>
          {cargandoDatos && !productos.length ? <div className={estilos.cargando}><RefreshCw size={17} aria-hidden="true" /> Cargando el ranking…</div> : null}
          {!cargandoDatos && !visibles.length && !errorInicial && !errorConsulta && metadatos ? (
            <div className={estilos.vacio}>
              <PackageSearch size={30} aria-hidden="true" />
              <strong>{busqueda ? `Ningún producto del ranking coincide con «${busqueda}»` : 'No hay pedidos para estos filtros'}</strong>
              <span>{busqueda ? 'Prueba con otro nombre o modelo, o borra la búsqueda.' : 'Elige otra temporada o quita algún filtro.'}</span>
            </div>
          ) : null}
          {grupos.map((grupo) => (
            <GrupoVista key={grupo.clave} grupo={grupo} cerrados={cerrados} alternar={alternar} orden={filtros.orden} />
          ))}
          {truncado ? <p className={estilos.nota}>El ranking llega al máximo de {ENTERO.format(MAX_FILAS_RANKING_B2B)} productos: los grupos con menos venta pueden quedar fuera. Reduce el top o añade filtros.</p> : null}
        </section>
        <p className={estilos.nota}>Importe bruto de pedidos B2B, sin pedidos anulados ni incidencias. Los importes de cada grupo suman solo los productos de su ranking.</p>
      </div>
    </B2BShell>
  );
}

function GrupoVista({ grupo, cerrados, alternar, orden }: {
  grupo: GrupoProductos<ProductoB2B>;
  cerrados: Set<string>;
  alternar: (clave: string) => void;
  orden: OrdenRanking;
}) {
  const cerrado = cerrados.has(grupo.clave);
  const importe = grupo.productos.reduce((suma, p) => suma + p.ventas, 0);
  const maximo = Math.max(1, ...grupo.productos.map((p) => valorOrden(p, orden)));
  const esHoja = !grupo.hijos.length;
  return (
    <section className={`${estilos.grupo} ${estilos[`nivel${grupo.profundidad + 1}`] ?? ''}`}>
      <button type="button" className={estilos.cabeceraGrupo} onClick={() => alternar(grupo.clave)} aria-expanded={!cerrado}>
        {cerrado ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        <span className={estilos.nivelGrupo}>{grupo.nivel.etiqueta || etiquetaCampo(grupo.nivel)}</span>
        <strong>{grupo.nombre}</strong>
        <small>{esHoja ? `${grupo.productos.length} ${grupo.productos.length === 1 ? 'producto' : 'productos'}` : `${grupo.hijos.length} ${grupo.hijos.length === 1 ? 'grupo' : 'grupos'}`}</small>
        <b>{euros(importe)}</b>
      </button>
      {!cerrado ? (
        esHoja ? (
          <div className={estilos.productos}>
            {grupo.productos.map((producto) => (
              <TarjetaProducto key={`${producto.codigo}-${producto.puesto}`} producto={producto} maximo={maximo} orden={orden} />
            ))}
          </div>
        ) : (
          <div className={estilos.hijos}>
            {grupo.hijos.map((hijo) => <GrupoVista key={hijo.clave} grupo={hijo} cerrados={cerrados} alternar={alternar} orden={orden} />)}
          </div>
        )
      ) : null}
    </section>
  );
}

function TarjetaProducto({ producto, maximo, orden }: { producto: ProductoB2B; maximo: number; orden: OrdenRanking }) {
  const [imagenFallida, setImagenFallida] = useState(false);
  const pvp = producto.precioLista === null ? 'PVP no disponible' : `PVP ${PRECIO.format(producto.precioLista)} €`;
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
        <span className={estilos.referencia}>{producto.codigo}{producto.marca ? ` · ${producto.marca}` : ''}</span>
        <div className={estilos.ventasProducto}>
          <strong>{orden === 'unidades' ? `${ENTERO.format(producto.unidades)} uds` : euros(producto.ventas)}</strong>
          <span>{orden === 'unidades' ? euros(producto.ventas) : `${ENTERO.format(producto.unidades)} uds`}</span>
        </div>
        <div className={estilos.barraVenta} aria-hidden="true"><span style={{ width: `${Math.max(2, (valorOrden(producto, orden) / maximo) * 100)}%` }} /></div>
        <span className={estilos.pvp}>{orden === 'pvp' ? <strong>{pvp}</strong> : pvp}</span>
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
