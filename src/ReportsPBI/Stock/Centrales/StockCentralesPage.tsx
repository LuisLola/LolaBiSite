/*
 * Stock · almacenes centrales por departamento. La misma vista con tres
 * entradas (retail y online, multimarca, logística): cada una arranca con los
 * almacenes de su departamento (ver PERFILES en api/informes_stock.py).
 *
 *  · canal × sitio: físico, comprometido y disponible en RMT y DC, y lo que
 *    viene en los tránsitos;
 *  · las compras pendientes de llegar a esos almacenes, por mes (modelo Compras);
 *  · los modelos, talla a talla;
 *  · multimarca y logística: la cartera B2B sin servir frente a ese stock y a las compras (CarteraB2B).
 */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CabeceraFija } from '../../../ui/CabeceraFija';
import { useCompras } from '../../Compras/clienteCompras';
import { StockShell } from '../StockShell';
import {
  Cargando, Conmutador, FilaBarra, FiltrosProducto, Foto, Panel, Tarjeta,
  cambiarParametro, filtrosProducto, useConsulta, useMetadatosStock,
} from '../ComunStock';
import { COLUMNA_DIMENSION, useStock, type ConsultaStock, type OrdenTallas, type PerfilStock, type SitioStock } from '../clienteStock';
import { cociente, entero, euros, ordenarTemporadas, pct, unidadesCortas } from '../analisisStock';
import {
  PERFILES, almacenesDePerfil, disponibleDe, faltaDe, matrizCentral, modelosPorTalla, nombresCompras,
  type Cifras, type ModeloTallas,
} from '../centralesStock';
import estilos from '../Stock.module.css';
import { CarteraB2B } from './CarteraB2B';

export const RUTAS_CENTRALES: Record<PerfilStock, string> = {
  retail: '/stock/centrales/retail',
  b2b: '/stock/centrales/b2b',
  logistica: '/stock/centrales/logistica',
};

export function StockCentralesPage({ perfil }: { perfil: PerfilStock }) {
  return (
    <StockShell ruta={RUTAS_CENTRALES[perfil]}>
      <Contenido key={perfil} perfil={perfil} />
    </StockShell>
  );
}

const ORDENES: { id: OrdenTallas; etiqueta: string }[] = [
  { id: 'disponible', etiqueta: 'Más disponible' },
  { id: 'comprometido', etiqueta: 'Más comprometido' },
  { id: 'fisico', etiqueta: 'Más físico' },
];
const MES = new Intl.DateTimeFormat('es-ES', { month: 'short', year: '2-digit' });

function Contenido({ perfil }: { perfil: PerfilStock }) {
  const datosPerfil = PERFILES[perfil];
  const api = useStock();
  const compras = useCompras();
  const { md, error: errorMd } = useMetadatosStock();
  const [params, setParams] = useSearchParams();
  const [orden, setOrden] = useState<OrdenTallas>(datosPerfil.ordenTallas);

  const sitio = (['RMT', 'DC'] as const).find((s) => s === params.get('sitio')) ?? '';
  const producto = useMemo(() => filtrosProducto(params), [params]);
  const almacenes = useMemo(() => (md ? almacenesDePerfil(md, perfil, sitio) : null), [md, perfil, sitio]);
  const consulta: ConsultaStock | null = useMemo(
    () => (almacenes ? { filtros: { ...producto, almacen: almacenes.length ? almacenes.map((a) => a.codigo) : ['(ninguno)'] } } : null),
    [almacenes, producto],
  );
  const clave = JSON.stringify(consulta);

  const porAlmacen = useConsulta(consulta ? () => api.agrupado(consulta, ['almacen']) : null, [api, clave]);
  const porTemporada = useConsulta(consulta ? () => api.agrupado(consulta, ['almacen', 'temporada']) : null, [api, clave]);
  const tallas = useConsulta(consulta ? () => api.tallas(consulta, orden, 24) : null, [api, clave, orden]);

  // Compras: el mismo conjunto de almacenes físicos, sin genéricos y con la temporada si la hay.
  const llegadas = useConsulta(
    almacenes
      ? async () => {
        const mdc = await compras.metadatos();
        const nombres = nombresCompras(almacenes, (mdc.opcionesFiltros.almacen ?? []).map((o) => o.valor));
        if (!nombres.length) return { nombres, meses: [] as MesCompras[], porAlmacen: [] as AlmacenCompras[] };
        const c = { filtros: { almacen: nombres, categoria: ['Prenda', 'Accesorio'], ...(producto.temporada ? { temporada: producto.temporada } : {}) } };
        const [meses, filas] = await Promise.all([compras.calendario(c, 'mes'), compras.agrupado(c, 'almacen')]);
        // «Sin entrada» = lo abierto (OpenQuantity), pero nunca más que pedido −
        // recibido: lo abierto no baja con la entrada en origen y se solaparía con
        // lo que ya va en tránsito; y pedido − recibido solo, contaría las líneas
        // cerradas sin completar.
        const sinEntrada = (abierto: unknown, pedido: unknown, recibido: unknown) =>
          Math.max(0, Math.min(Number(abierto ?? 0), Number(pedido ?? 0) - Number(recibido ?? 0)));
        const hoy = new Date().toISOString().slice(0, 10);
        return {
          nombres,
          meses: meses.map((m) => ({ inicio: m.inicio, pedidos: m.pedidos ?? 0, sinEntrada: sinEntrada(m.pendiente, m.unidades, m.recibidas), pasado: Boolean(m.inicio && m.inicio.slice(0, 10) < hoy.slice(0, 8) + '01') })),
          porAlmacen: filas.map((f) => ({
            nombre: String(f.NombreTienda ?? '').replace('Lola - ', ''),
            pedido: Number(f.unidades ?? 0),
            sinEntrada: sinEntrada(f.pendiente, f.unidades, f.recibidas),
            transito: Number(f.transito ?? 0),
          })),
        };
      }
      : null,
    [compras, almacenes, producto.temporada?.join()],
  );

  const matriz = useMemo(() => (md && porAlmacen.datos ? matrizCentral(porAlmacen.datos, md) : null), [md, porAlmacen.datos]);
  const modelos = useMemo(() => (md && tallas.datos ? modelosPorTalla(tallas.datos, md) : null), [md, tallas.datos]);
  const valor = useMemo(() => {
    if (!md || !porAlmacen.datos) return null;
    const fisicos = new Set(almacenes?.filter((a) => a.central?.clase === 'fisico').map((a) => a.codigo));
    return porAlmacen.datos.filter((f) => fisicos.has(String(f[COLUMNA_DIMENSION.almacen]))).reduce((t, f) => t + f.valor, 0);
  }, [md, porAlmacen.datos, almacenes]);

  const t = matriz?.total;
  const pendiente = llegadas.datos?.porAlmacen.reduce((s, a) => s + a.sinEntrada, 0) ?? null;
  const atrasado = llegadas.datos?.meses.filter((m) => m.pasado || !m.inicio).reduce((s, m) => s + m.sinEntrada, 0) ?? null;
  const errores = [errorMd, porAlmacen.error, porTemporada.error, tallas.error].filter(Boolean);
  const otros = (Object.keys(PERFILES) as PerfilStock[]).filter((p) => p !== perfil);

  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>{datosPerfil.antetitulo}</span>
            <h1>{datosPerfil.pregunta}</h1>
          </div>
          <p className={estilos.periodo}>
            <strong>Foto de ahora mismo</strong>
            <span>{almacenes ? `${almacenes.filter((a) => a.central?.clase === 'fisico').length} almacenes y sus tránsitos` : '…'}</span>
          </p>
        </header>
        <div className={estilos.barra}>
          <Conmutador
            etiqueta="Almacén"
            valor={sitio || 'todos'}
            alCambiar={(v) => cambiarParametro(params, setParams, 'sitio', v === 'todos' ? null : v)}
            opciones={[{ id: 'todos', etiqueta: 'RMT y DC' }, { id: 'RMT', etiqueta: 'RMT' }, { id: 'DC', etiqueta: 'DC' }]}
          />
          <FiltrosProducto md={md} params={params} setParams={setParams} />
        </div>
      </CabeceraFija>

      <p className={estilos.lectura}>{datosPerfil.lectura}</p>
      {errores.length ? <div className={estilos.error} role="alert">{errores[0]}</div> : null}

      <section className={estilos.tarjetas} aria-label="Totales">
        <Tarjeta principal etiqueta="Físico en almacén" valor={t ? unidadesCortas(t.total.fisico) : undefined} detalle={valor !== null ? `${euros(valor)} a PVP` : null} />
        <Tarjeta etiqueta="Disponible" valor={t ? unidadesCortas(disponibleDe(t.total)) : undefined} detalle={t ? `${pct(cociente(disponibleDe(t.total), t.total.fisico))} del físico` : null} titulo="Físico menos comprometido" />
        <Tarjeta
          etiqueta="Comprometido"
          valor={t ? unidadesCortas(t.total.comprometido) : undefined}
          detalle={t ? (faltaDe(t.total) ? `${unidadesCortas(faltaDe(t.total))} sin físico detrás` : 'todo con físico detrás') : null}
          titulo="Reservado para pedidos y traslados"
        />
        <Tarjeta etiqueta="En camino" valor={t ? unidadesCortas(t.enCamino.fisico) : undefined} detalle={t ? `${unidadesCortas(t.enCamino.comprometido)} ya comprometidas` : null} titulo="En los tránsitos a RMT y DC" />
        <Tarjeta
          etiqueta="Compras sin entrada"
          valor={llegadas.error ? '—' : pendiente !== null ? unidadesCortas(pendiente) : undefined}
          detalle={llegadas.error ? 'no se pudo leer compras' : atrasado ? `${unidadesCortas(atrasado)} de meses ya pasados` : pendiente !== null ? 'nada atrasado' : null}
          titulo="Pedido a proveedor abierto y aún sin entrada (sin genéricos). Lo que ya tiene entrada en origen y no ha llegado va en «En camino»."
        />
      </section>

      <Panel titulo="Por canal y almacén" subtitulo="Unidades. Disponible = físico − comprometido; «sin físico» es lo comprometido que espera a los tránsitos">
        {!matriz ? <Cargando /> : !matriz.filas.length ? <p className={estilos.vacio}>Sin stock con estos filtros.</p> : <TablaCanales matriz={matriz} />}
      </Panel>

      {perfil !== 'retail' && md && almacenes ? <CarteraB2B md={md} almacenes={almacenes} temporada={producto.temporada} /> : null}

      <div className={estilos.dosColumnas}>
        <Panel titulo="Compras que llegan" subtitulo={llegadas.datos?.nombres.length ? `Sin entrada, por mes de recepción prevista · ${llegadas.datos.nombres.map((x) => x.replace('Lola - ', '')).join(', ')}` : 'Pedidos a proveedor de estos almacenes'}>
          {llegadas.error ? <div className={estilos.error}>{llegadas.error}</div>
            : !llegadas.datos ? <Cargando /> : <Llegadas meses={llegadas.datos.meses} porAlmacen={llegadas.datos.porAlmacen} />}
        </Panel>
        <Panel titulo="De qué temporada" subtitulo="Físico en almacén y en camino, por temporada">
          {!porTemporada.datos || !md ? <Cargando /> : <Temporadas filas={porTemporada.datos} md={md} />}
        </Panel>
      </div>

      <Panel
        titulo="Modelo a modelo, talla a talla"
        subtitulo="Disponible por talla en cada almacén; debajo, lo que viene en camino"
        acciones={<Conmutador etiqueta="Ordenar" valor={orden} alCambiar={setOrden} opciones={ORDENES} />}
      >
        {!modelos ? <Cargando /> : !modelos.length ? <p className={estilos.vacio}>Nada con estos filtros.</p> : (
          <div className={estilos.rejillaTallas}>
            {modelos.map((m) => <ModeloConTallas key={`${m.Referencia_modelo}-${m.Codigo_de_color}`} modelo={m} />)}
          </div>
        )}
      </Panel>

      <p className={estilos.pie}>
        Stock físico de los almacenes centrales en la última carga del modelo, sin genéricos. Compras: pedidos a proveedor sin entrada, de prendas y accesorios,
        del modelo de Compras{producto.temporada ? ' (con la temporada elegida; marca y familia no se aplican a compras)' : ''}.
        Otras vistas: {otros.map((p, i) => <span key={p}>{i ? ' · ' : ''}<Link to={RUTAS_CENTRALES[p]}>{PERFILES[p].titulo}</Link></span>)} · <Link to="/stock/red">Stock en la red</Link>.
      </p>
    </div>
  );
}

function Celdas({ c, conFalta = true }: { c: Cifras | undefined; conFalta?: boolean }) {
  if (!c) return <><td className={estilos.suave}>—</td><td /><td className={estilos.separador} /></>;
  const falta = faltaDe(c);
  return (
    <>
      <td>{entero(c.fisico)}</td>
      <td>{entero(c.comprometido)}</td>
      <td className={`${estilos.fuerte} ${estilos.separador}`}>
        {entero(disponibleDe(c))}
        {conFalta && falta ? <span className={estilos.falta} title="Comprometido sin físico: espera a los tránsitos">{entero(falta)} sin físico</span> : null}
      </td>
    </>
  );
}

function TablaCanales({ matriz }: { matriz: ReturnType<typeof matrizCentral> }) {
  return (
    <div className={estilos.tablaBaja}>
      <table className={`${estilos.tabla} ${estilos.tablaCanales}`}>
        <thead>
          <tr className={estilos.grupoCabecera}>
            <th scope="col" />
            {matriz.sitios.map((s) => <th key={s} scope="colgroup" colSpan={3}>{s}</th>)}
            <th scope="colgroup" colSpan={2}>En camino</th>
            {matriz.hayDevoluciones ? <th scope="col" /> : null}
          </tr>
          <tr>
            <th scope="col">Canal</th>
            {matriz.sitios.map((s) => (
              <FragmentoCabecera key={s} />
            ))}
            <th scope="col">Unidades</th>
            <th scope="col" className={estilos.separador}>Comprometidas</th>
            {matriz.hayDevoluciones ? <th scope="col">Devoluciones</th> : null}
          </tr>
        </thead>
        <tbody>
          {matriz.filas.map((f) => (
            <tr key={f.canal}>
              <th scope="row">{f.nombre}</th>
              {matriz.sitios.map((s) => <Celdas key={s} c={f.sitios[s]} />)}
              <td>{f.enCamino.fisico ? entero(f.enCamino.fisico) : <span className={estilos.suave}>—</span>}</td>
              <td className={estilos.separador}>{f.enCamino.comprometido ? entero(f.enCamino.comprometido) : <span className={estilos.suave}>—</span>}</td>
              {matriz.hayDevoluciones ? <td>{f.devoluciones ? entero(f.devoluciones) : <span className={estilos.suave}>—</span>}</td> : null}
            </tr>
          ))}
        </tbody>
        {matriz.filas.length > 1 ? (
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {matriz.sitios.map((s) => <Celdas key={s} c={matriz.total.sitios[s]} />)}
              <td>{entero(matriz.total.enCamino.fisico)}</td>
              <td className={estilos.separador}>{entero(matriz.total.enCamino.comprometido)}</td>
              {matriz.hayDevoluciones ? <td>{entero(matriz.total.devoluciones)}</td> : null}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

function FragmentoCabecera() {
  return (
    <>
      <th scope="col">Físico</th>
      <th scope="col">Comprometido</th>
      <th scope="col" className={estilos.separador}>Disponible</th>
    </>
  );
}

type MesCompras = { inicio: string | null; pedidos: number; sinEntrada: number; pasado: boolean };
type AlmacenCompras = { nombre: string; pedido: number; sinEntrada: number; transito: number };

function Llegadas({ meses, porAlmacen }: { meses: MesCompras[]; porAlmacen: AlmacenCompras[] }) {
  const conPendiente = meses.filter((m) => m.sinEntrada > 0);
  if (!conPendiente.length) return <p className={estilos.vacio}>No hay compras sin entrada para estos almacenes.</p>;
  const sinFecha = conPendiente.filter((m) => !m.inicio).reduce((t, m) => t + m.sinEntrada, 0);
  const conFecha = conPendiente.filter((m) => m.inicio);
  const maximo = Math.max(...conFecha.map((m) => m.sinEntrada));
  return (
    <>
      <div className={estilos.barras}>
        {conFecha.map((m) => (
          <FilaBarra
            key={m.inicio}
            etiqueta={MES.format(new Date(m.inicio!))}
            valor={m.sinEntrada}
            maximo={maximo}
            parte={m.pasado ? 1 : null}
            cifra={entero(m.sinEntrada)}
            detalle={m.pasado ? 'atrasado' : `${entero(m.pedidos)} pedidos`}
            titulo={`${entero(m.sinEntrada)} uds sin entrada · ${entero(m.pedidos)} pedidos`}
          />
        ))}
      </div>
      <p className={estilos.lectura}>
        <i className={estilos.muestraParte} /> meses ya pasados (atrasado){sinFecha ? ` · ${entero(sinFecha)} uds sin fecha prevista` : ''}.
      </p>
      <table className={`${estilos.tabla} ${estilos.tablaCompacta}`}>
        <thead><tr><th scope="col">Almacén de destino</th><th scope="col">Pedido</th><th scope="col">Sin entrada</th><th scope="col" title="Con entrada en origen y aún no en el almacén">En tránsito</th></tr></thead>
        <tbody>
          {porAlmacen.filter((a) => a.sinEntrada || a.transito).map((a) => (
            <tr key={a.nombre}>
              <th scope="row">{a.nombre}</th>
              <td>{entero(a.pedido)}</td>
              <td className={estilos.fuerte}>{entero(a.sinEntrada)}</td>
              <td>{entero(a.transito)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Temporadas({ filas, md }: { filas: import('../clienteStock').FilaStock[]; md: import('../clienteStock').MetadatosStock }) {
  const indice = new Map(md.almacenes.map((a) => [a.codigo, a]));
  const porTemporada = new Map<string, { fisico: number; camino: number }>();
  for (const f of filas) {
    const clase = indice.get(String(f[COLUMNA_DIMENSION.almacen]))?.central?.clase;
    const tmp = String(f[COLUMNA_DIMENSION.temporada] ?? '');
    const s = porTemporada.get(tmp) ?? { fisico: 0, camino: 0 };
    if (clase === 'fisico') s.fisico += f.unidades;
    else if (clase === 'transito') s.camino += f.unidades;
    porTemporada.set(tmp, s);
  }
  const temporadas = ordenarTemporadas(porTemporada.keys()).filter((x) => {
    const s = porTemporada.get(x)!;
    return s.fisico || s.camino;
  });
  const maximo = Math.max(0, ...[...porTemporada.values()].map((s) => s.fisico + s.camino));
  return (
    <>
      <div className={estilos.barras}>
        {temporadas.map((tmp) => {
          const s = porTemporada.get(tmp)!;
          return (
            <FilaBarra
              key={tmp}
              etiqueta={<>{tmp || '(sin)'}{tmp === md.temporadaActual ? <span className={estilos.etiquetaVenta}>en curso</span> : null}</>}
              valor={s.fisico + s.camino}
              maximo={maximo}
              parte={cociente(s.fisico, s.fisico + s.camino)}
              cifra={unidadesCortas(s.fisico + s.camino)}
              detalle={s.camino ? `${unidadesCortas(s.camino)} en camino` : 'todo en almacén'}
              titulo={`${tmp}: ${entero(s.fisico)} en almacén · ${entero(s.camino)} en camino`}
            />
          );
        })}
      </div>
      <p className={estilos.lectura}><i className={estilos.muestraParte} /> en almacén <i className={estilos.muestraTotal} /> en camino</p>
    </>
  );
}

const SITIO_CORTO: Record<SitioStock, string> = { RMT: 'RMT', DC: 'DC', Cardedeu: 'Card.' };

function ModeloConTallas({ modelo: m }: { modelo: ModeloTallas }) {
  const nombre = m.descripcion || m.familia || m.Referencia_modelo;
  const conCompromiso = m.total.comprometido > 0;
  return (
    <article className={estilos.modeloTallas}>
      <Foto src={m.imagen} alt={`${nombre} ${m.descripcionColor ?? ''}`} />
      <div className={estilos.modeloTexto}>
        <h3 title={nombre}>{nombre}</h3>
        <span className={estilos.suave}>{m.Referencia_modelo} · {m.descripcionColor ?? m.Codigo_de_color} · {[m.temporada, m.familia, m.pvp ? `${m.pvp.toLocaleString('es-ES')} €` : null].filter(Boolean).join(' · ')}</span>
        <span className={estilos.modeloCifras}>
          <strong>{entero(disponibleDe(m.total))}</strong> disponibles de {entero(m.total.fisico)}
          {conCompromiso ? ` · ${entero(m.total.comprometido)} comprometidas` : ''}
          {m.enCamino ? ` · ${entero(m.enCamino)} en camino` : ''}
        </span>
        <table className={estilos.tablaTallas}>
          <thead>
            <tr><th scope="col" />{m.tallas.map((t) => <th key={t.talla} scope="col">{t.talla}</th>)}</tr>
          </thead>
          <tbody>
            {m.sitios.map((s) => (
              <tr key={s}>
                <th scope="row">{SITIO_CORTO[s]}</th>
                {m.tallas.map((t) => {
                  const c = t.sitios[s];
                  const d = c ? disponibleDe(c) : 0;
                  const falta = c ? faltaDe(c) : 0;
                  return (
                    <td key={t.talla} className={falta ? estilos.tallaCorta : d ? undefined : estilos.suave} title={c ? `${s} ${t.talla}: físico ${entero(c.fisico)}, comprometido ${entero(c.comprometido)}${falta ? `, faltan ${entero(falta)}` : ''}` : `Nada en ${s}`}>
                      {falta ? `−${entero(falta)}` : d ? entero(d) : '·'}
                    </td>
                  );
                })}
              </tr>
            ))}
            {m.enCamino ? (
              <tr className={estilos.filaCamino}>
                <th scope="row">Camino</th>
                {m.tallas.map((t) => <td key={t.talla} title={`En camino: ${entero(t.enCamino)}`}>{t.enCamino ? entero(t.enCamino) : '·'}</td>)}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </article>
  );
}
