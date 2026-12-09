/*
 * Stock · por tienda: qué tiene cada tienda, corner y outlet (cuánto, de qué
 * temporada, qué va de camino) y, en la ficha de una tienda, qué se le puede
 * mandar desde el almacén: las tallas que le faltan de lo que ya tiene y los
 * modelos con disponible que no tiene.
 */
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CabeceraFija } from '../../../ui/CabeceraFija';
import { StockShell } from '../StockShell';
import {
  Cargando, CifrasModelo, Conmutador, FilaBarra, FiltrosProducto, Panel, Selector, Tarjeta, TarjetaModelo,
  cambiarParametro, filtrosProducto, useConsulta, useMetadatosStock,
} from '../ComunStock';
import { COLUMNA_DIMENSION, useStock, type ConsultaStock, type GrupoStock, type MetadatosStock, type ReposicionAusente, type ReposicionTallas } from '../clienteStock';
import {
  ETIQUETA_EDAD, cociente, entero, euros, fichasTiendas, ordenarFichas, pct, tallas, unidadesCortas,
  type ColumnaTiendas, type Edad, type FichaTienda,
} from '../analisisStock';
import estilos from '../Stock.module.css';

const RUTA = '/stock/tiendas';
const TIPOS: { id: GrupoStock; etiqueta: string }[] = [
  { id: 'tiendas', etiqueta: 'Tiendas' },
  { id: 'corners', etiqueta: 'Corners' },
  { id: 'outlets', etiqueta: 'Outlets' },
];
const EDADES: Edad[] = ['proxima', 'actual', 'anterior', 'antigua', 'sin'];

export function StockTiendasPage() {
  return (
    <StockShell ruta={RUTA}>
      <Contenido />
    </StockShell>
  );
}

function Contenido() {
  const api = useStock();
  const { md, error: errorMd } = useMetadatosStock();
  const [params, setParams] = useSearchParams();
  const [orden, setOrden] = useState<{ columna: ColumnaTiendas; asc: boolean }>({ columna: 'unidades', asc: false });

  const tipo = (TIPOS.find((t) => t.id === params.get('tipo'))?.id ?? '') as GrupoStock | '';
  const territorio = params.get('territorio') ?? '';
  const am = params.get('am') ?? '';
  const tienda = params.get('tienda') ?? '';

  const producto = useMemo(() => filtrosProducto(params), [params]);
  const consulta: ConsultaStock = useMemo(() => ({
    filtros: {
      ...producto,
      grupo: [...(tipo ? [tipo] : TIPOS.map((t) => t.id)), 'transitoTienda'],
      ...(territorio ? { territorio: [territorio] } : {}),
      ...(am ? { areaManager: [am] } : {}),
    },
  }), [producto, tipo, territorio, am]);
  const clave = JSON.stringify(consulta);
  const listo = Boolean(md);

  const datos = useConsulta(
    listo ? () => Promise.all([api.agrupado(consulta, ['almacen']), api.agrupado(consulta, ['almacen', 'temporada'])]) : null,
    [api, clave, listo],
  );

  const fichas = useMemo(() => {
    if (!md || !datos.datos) return null;
    const tipos = new Set<GrupoStock>(tipo ? [tipo] : TIPOS.map((t) => t.id));
    return fichasTiendas(datos.datos[0], datos.datos[1], md).filter((f) => tipos.has(f.almacen.grupo) && (f.unidades > 0 || f.enCamino > 0));
  }, [md, datos.datos, tipo]);
  const ordenadas = useMemo(() => (fichas ? ordenarFichas(fichas, orden.columna, orden.asc) : null), [fichas, orden]);
  const elegida = fichas?.find((f) => f.almacen.codigo === tienda) ?? null;
  const tot = useMemo(() => {
    if (!fichas) return null;
    const s = (k: 'unidades' | 'valor' | 'enCamino') => fichas.reduce((t, f) => t + f[k], 0);
    const conStock = fichas.filter((f) => f.unidades > 0);
    const edades = EDADES.reduce((o, e) => ({ ...o, [e]: fichas.reduce((t, f) => t + f.edades[e], 0) }), {} as Record<Edad, number>);
    const conEdad = EDADES.reduce((t, e) => t + edades[e], 0);
    return {
      unidades: s('unidades'), valor: s('valor'), enCamino: s('enCamino'), puntos: conStock.length,
      media: cociente(s('unidades'), conStock.length),
      pctActual: cociente(edades.actual + edades.proxima, conEdad),
      // Lo antiguo, sin los outlets: allí es lo esperado.
      pctAntigua: cociente(
        fichas.filter((f) => f.almacen.grupo !== 'outlets').reduce((t, f) => t + f.edades.antigua, 0),
        fichas.filter((f) => f.almacen.grupo !== 'outlets').reduce((t, f) => t + EDADES.reduce((u, e) => u + f.edades[e], 0), 0),
      ),
    };
  }, [fichas]);
  const maxUnidades = Math.max(0, ...(fichas ?? []).map((f) => f.unidades));

  const elegir = (codigo: string | null) => cambiarParametro(params, setParams, 'tienda', codigo);
  const ordenarPor = (columna: ColumnaTiendas) => setOrden((o) => ({ columna, asc: o.columna === columna ? !o.asc : columna === 'nombre' }));
  const errores = [errorMd, datos.error].filter(Boolean);

  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Stock · puntos de venta</span>
            <h1>¿Qué stock tiene cada tienda?</h1>
          </div>
          <p className={estilos.periodo}>
            <strong>Foto de ahora mismo</strong>
            <span>{md ? `Temporada en curso: ${md.temporadaActual}` : '…'}</span>
          </p>
        </header>
        <div className={estilos.barra}>
          <Conmutador
            etiqueta="Tipo de punto de venta"
            valor={tipo || 'todos'}
            alCambiar={(v) => cambiarParametro(params, setParams, 'tipo', v === 'todos' ? null : v)}
            opciones={[{ id: 'todos', etiqueta: 'Todos' }, ...TIPOS]}
          />
          <Selector etiqueta="Territorio" valor={territorio} opciones={md?.opcionesFiltros.territorio ?? []} todas="Todos" alCambiar={(v) => cambiarParametro(params, setParams, 'territorio', v)} />
          <Selector etiqueta="Area manager" valor={am} opciones={md?.opcionesFiltros.areaManager ?? []} todas="Todos" alCambiar={(v) => cambiarParametro(params, setParams, 'am', v)} />
          <FiltrosProducto md={md} params={params} setParams={setParams} />
        </div>
      </CabeceraFija>

      {errores.length ? <div className={estilos.error} role="alert">{errores[0]}</div> : null}

      <section className={estilos.tarjetas} aria-label="Totales de los puntos de venta">
        <Tarjeta principal etiqueta="Unidades en punto de venta" valor={tot ? unidadesCortas(tot.unidades) : undefined} detalle={tot ? `${entero(tot.unidades)} uds` : null} />
        <Tarjeta etiqueta="Valor a PVP" valor={tot ? euros(tot.valor) : undefined} />
        <Tarjeta etiqueta="Puntos de venta con stock" valor={tot ? entero(tot.puntos) : undefined} detalle={tot ? `${entero(tot.media)} uds de media` : null} />
        <Tarjeta etiqueta="De la temporada en curso" valor={tot ? pct(tot.pctActual) : undefined} detalle={md ? `${md.temporadaActual} y próximas` : null} />
        <Tarjeta etiqueta="De 2 temporadas atrás o más" valor={tot ? pct(tot.pctAntigua) : undefined} detalle="en tiendas y corners: candidato a outlet o traspaso" />
        <Tarjeta etiqueta="De camino a tienda" valor={tot ? unidadesCortas(tot.enCamino) : undefined} detalle="en los tránsitos de cada tienda" />
      </section>

      {elegida && md ? <FichaDeTienda key={elegida.almacen.codigo} ficha={elegida} md={md} producto={producto} alCerrar={() => elegir(null)} /> : null}
      {tienda && fichas && !elegida ? (
        <div className={estilos.aviso} role="note">
          {md?.almacenes.find((a) => a.codigo === tienda)?.nombre ?? tienda} no tiene stock con estos filtros.{' '}
          <button type="button" className={estilos.enlaceBoton} onClick={() => elegir(null)}>Quitar</button>
        </div>
      ) : null}

      <Panel
        titulo="Puntos de venta"
        subtitulo={<>Pulsa una tienda para ver su ficha y qué se le puede reponer. <Leyenda /></>}
      >
        {!ordenadas ? <Cargando /> : !ordenadas.length ? <p className={estilos.vacio}>Ningún punto de venta con stock con estos filtros.</p> : (
          <div className={estilos.tablaDesplazable}>
            <table className={estilos.tabla}>
              <thead>
                <tr>
                  <Cabecera columna="nombre" orden={orden} alPulsar={ordenarPor}>Punto de venta</Cabecera>
                  <th scope="col">Territorio · AM</th>
                  <Cabecera columna="unidades" orden={orden} alPulsar={ordenarPor}>Unidades</Cabecera>
                  <Cabecera columna="valor" orden={orden} alPulsar={ordenarPor}>Valor PVP</Cabecera>
                  <Cabecera columna="modelos" orden={orden} alPulsar={ordenarPor} titulo="Modelos-color distintos">Modelos</Cabecera>
                  <Cabecera columna="profundidad" orden={orden} alPulsar={ordenarPor} titulo="Unidades por modelo-color">Uds/modelo</Cabecera>
                  <Cabecera columna="pctActual" orden={orden} alPulsar={ordenarPor}>Edad del stock</Cabecera>
                  <Cabecera columna="pctAntigua" orden={orden} alPulsar={ordenarPor} titulo="Dos temporadas atrás o más">Antiguo</Cabecera>
                  <Cabecera columna="enCamino" orden={orden} alPulsar={ordenarPor}>De camino</Cabecera>
                </tr>
              </thead>
              <tbody>
                {ordenadas.map((f) => (
                  <tr key={f.almacen.codigo} className={f.almacen.codigo === tienda ? estilos.filaElegida : undefined}>
                    <th scope="row">
                      <button type="button" className={estilos.enlaceBoton} onClick={() => elegir(f.almacen.codigo)} title={`Ver la ficha de ${f.almacen.nombre}`}>
                        {f.almacen.nombre}
                      </button>
                      <span className={estilos.codigo}>{f.almacen.tipo ?? ''} {f.almacen.codigo}</span>
                    </th>
                    <td className={estilos.textoIzq}><span className={estilos.suave}>{[f.almacen.territorio, f.almacen.areaManager].filter(Boolean).join(' · ') || '—'}</span></td>
                    <td>
                      <span className={estilos.celdaBarra}>
                        <span className={estilos.miniBarra} style={{ width: `${maxUnidades ? (f.unidades / maxUnidades) * 100 : 0}%` }} />
                        <span>{entero(f.unidades)}</span>
                      </span>
                    </td>
                    <td>{euros(f.valor)}</td>
                    <td>{entero(f.modelos)}</td>
                    <td>{f.profundidad === null ? '—' : f.profundidad.toLocaleString('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</td>
                    <td><BarraEdades edades={f.edades} /></td>
                    <td className={f.almacen.grupo !== 'outlets' && (f.pctAntigua ?? 0) >= 0.25 ? estilos.destacado : undefined} title={f.almacen.grupo === 'outlets' ? 'En un outlet lo antiguo es lo esperado' : undefined}>{pct(f.pctAntigua)}</td>
                    <td>{f.enCamino ? entero(f.enCamino) : <span className={estilos.suave}>—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <p className={estilos.pie}>
        Stock físico de tiendas, corners y outlets en la última carga del modelo, sin genéricos. «De camino» es lo que hay en el almacén de tránsito de
        cada tienda. La edad compara la temporada del stock con la que está en curso en tienda. Para toda la red: <Link to="/stock/red">Stock en la red</Link>.
      </p>
    </div>
  );
}

function Cabecera({ columna, orden, alPulsar, children, titulo }: { columna: ColumnaTiendas; orden: { columna: ColumnaTiendas; asc: boolean }; alPulsar: (c: ColumnaTiendas) => void; children: React.ReactNode; titulo?: string }) {
  const activa = orden.columna === columna;
  return (
    <th scope="col" aria-sort={activa ? (orden.asc ? 'ascending' : 'descending') : 'none'} title={titulo}>
      <button type="button" className={estilos.ordenar} onClick={() => alPulsar(columna)}>
        {children}
        {activa ? (orden.asc ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : null}
      </button>
    </th>
  );
}

function Leyenda() {
  return (
    <span className={estilos.leyendaEdades}>
      {EDADES.filter((e) => e !== 'sin').map((e) => <span key={e}><i className={`${estilos.muestraEdad} ${estilos[`edad_${e}`]}`} /> {ETIQUETA_EDAD[e]}</span>)}
    </span>
  );
}

function BarraEdades({ edades, ancha = false }: { edades: Record<Edad, number>; ancha?: boolean }) {
  const total = EDADES.reduce((t, e) => t + edades[e], 0);
  if (!total) return <span className={estilos.suave}>—</span>;
  const texto = EDADES.filter((e) => edades[e]).map((e) => `${ETIQUETA_EDAD[e]}: ${entero(edades[e])} (${pct(edades[e] / total)})`).join(' · ');
  return (
    <span className={`${estilos.barraEdades} ${ancha ? estilos.barraEdadesAncha : ''}`} title={texto} role="img" aria-label={texto}>
      {EDADES.filter((e) => edades[e]).map((e) => <span key={e} className={`${estilos.trozoEdad} ${estilos[`edad_${e}`]}`} style={{ flexGrow: edades[e] }} />)}
    </span>
  );
}

// ------------------------------------------------------------------ ficha

type Reposicion = 'tallas' | 'ausentes';

function FichaDeTienda({ ficha, md, producto, alCerrar }: { ficha: FichaTienda; md: MetadatosStock; producto: ConsultaStock['filtros']; alCerrar: () => void }) {
  const api = useStock();
  const raiz = useRef<HTMLElement>(null);
  const [reposicion, setReposicion] = useState<Reposicion>('tallas');
  const codigo = ficha.almacen.codigo;
  const enTienda: ConsultaStock = useMemo(() => ({ filtros: { ...producto, almacen: [codigo] } }), [producto, codigo]);
  const soloProducto: ConsultaStock = useMemo(() => ({ filtros: producto }), [producto]);
  // Lo que no tiene, de la temporada en curso salvo que se elija otra: si no,
  // salen sobre todo cosas de la próxima, que aún no toca llevar a tienda.
  const deTemporada: ConsultaStock = useMemo(
    () => ({ filtros: producto.temporada?.length ? producto : { ...producto, temporada: [md.temporadaActual] } }),
    [producto, md.temporadaActual],
  );
  const clave = JSON.stringify(enTienda);

  useEffect(() => { raiz.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [codigo]);

  const familias = useConsulta(() => api.agrupado(enTienda, ['familiaAgregada']), [api, clave]);
  const modelos = useConsulta(() => api.modelos(enTienda, 'unidades', 10), [api, clave]);
  const repo = useConsulta<(ReposicionTallas | ReposicionAusente)[]>(
    () => (reposicion === 'tallas' ? api.reposicionTallas(codigo, soloProducto, 30) : api.reposicionAusentes(codigo, deTemporada, 30)),
    [api, clave, reposicion],
  );
  const col = COLUMNA_DIMENSION.familiaAgregada;
  const maxFamilia = Math.max(0, ...(familias.datos ?? []).map((f) => f.unidades));
  const a = ficha.almacen;
  const almacenes = md.reposicion.map((c) => md.almacenes.find((x) => x.codigo === c)?.nombre ?? c).join(' y ');

  return (
    <section ref={raiz} className={estilos.ficha} aria-label={`Ficha de ${a.nombre}`}>
      <header className={estilos.fichaCabecera}>
        <div>
          <span className={estilos.antetitulo}>{a.tipo ?? 'Punto de venta'} · {a.codigo}</span>
          <h2>{a.nombre}</h2>
          <span className={estilos.suave}>
            {[a.territorio, a.areaManager ? `AM ${a.areaManager}` : null, a.apertura ? `abierta desde ${new Date(`${a.apertura}T00:00:00`).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' })}` : null].filter(Boolean).join(' · ')}
          </span>
        </div>
        <button type="button" className={estilos.cerrar} onClick={alCerrar} aria-label="Cerrar la ficha"><X size={18} aria-hidden="true" /></button>
      </header>

      <div className={estilos.fichaCifras}>
        <Tarjeta etiqueta="Unidades" valor={entero(ficha.unidades)} detalle={euros(ficha.valor)} />
        <Tarjeta etiqueta="Modelos-color" valor={entero(ficha.modelos)} detalle={`${entero(ficha.skus)} SKU`} />
        <Tarjeta etiqueta="Uds por modelo" valor={ficha.profundidad === null ? '—' : ficha.profundidad.toLocaleString('es-ES', { maximumFractionDigits: 1 })} detalle="profundidad media" />
        <Tarjeta etiqueta="De camino" valor={entero(ficha.enCamino)} detalle="en su tránsito" />
        <div className={estilos.tarjeta}>
          <span className={estilos.tarjetaEtiqueta}>Edad del stock</span>
          <BarraEdades edades={ficha.edades} ancha />
          <span className={estilos.tarjetaDetalle}>{pct(ficha.pctActual)} en curso · {pct(ficha.pctAntigua)} antiguo</span>
        </div>
      </div>

      <div className={estilos.dosColumnas}>
        <Panel titulo="Por familia" subtitulo="Unidades en la tienda">
          {!familias.datos ? <Cargando /> : !familias.datos.length ? <p className={estilos.vacio}>Sin stock.</p> : (
            <div className={estilos.barras}>
              {familias.datos.map((f) => (
                <FilaBarra
                  key={String(f[col])}
                  etiqueta={String(f[col] ?? '') || '(sin familia)'}
                  valor={f.unidades}
                  maximo={maxFamilia}
                  cifra={entero(f.unidades)}
                  detalle={`${entero(f.modelos)} mod.`}
                  titulo={`${entero(f.unidades)} uds · ${euros(f.valor)} · ${entero(f.modelos)} modelos-color`}
                />
              ))}
            </div>
          )}
        </Panel>
        <Panel titulo="Lo que más tiene" subtitulo="Modelos-color con más unidades en la tienda">
          {!modelos.datos ? <Cargando /> : (
            <div className={estilos.rejillaModelos}>
              {modelos.datos.map((m) => (
                <TarjetaModelo key={`${m.Referencia_modelo}-${m.Codigo_de_color}`} modelo={m}>
                  <CifrasModelo unidades={m.unidades} valor={m.valor} />
                </TarjetaModelo>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        titulo="Qué se le puede mandar"
        subtitulo={`Con disponible (físico − comprometido) en ${almacenes || 'los almacenes de reposición'}`}
        acciones={(
          <Conmutador
            etiqueta="Reposición"
            valor={reposicion}
            alCambiar={setReposicion}
            opciones={[{ id: 'tallas', etiqueta: 'Completar tallas' }, { id: 'ausentes', etiqueta: 'Modelos que no tiene' }]}
          />
        )}
      >
        <p className={estilos.lectura}>
          {reposicion === 'tallas'
            ? 'Modelos que la tienda ya tiene pero no en todas las tallas, y el almacén sí: las tallas en color son las que faltan.'
            : `Modelos ${producto.temporada?.length ? `de ${producto.temporada.join(', ')}` : `de la temporada en curso (${md.temporadaActual})`} con disponible en el almacén que la tienda no tiene en ninguna talla, de más a menos disponible.`}
        </p>
        {repo.error ? <div className={estilos.error} role="alert">{repo.error}</div> : !repo.datos ? <Cargando /> : !repo.datos.length ? (
          <p className={estilos.vacio}>Nada que reponer con estos filtros.</p>
        ) : (
          <div className={estilos.rejillaModelos}>
            {repo.datos.map((m) => (
              <TarjetaModelo key={`${m.Referencia_modelo}-${m.Codigo_de_color}`} modelo={m}>
                {'tallasFaltan' in m ? (
                  <span className={estilos.tallas} aria-label={`Tiene ${m.tallasTiene}; faltan ${m.tallasFaltan}`}>
                    {tallas(m.tallasTiene).map((t) => <span key={`t-${t}`} className={estilos.talla}>{t}</span>)}
                    {tallas(m.tallasFaltan).map((t) => <span key={`f-${t}`} className={`${estilos.talla} ${estilos.tallaFalta}`} title="Falta en tienda; hay en almacén">{t}</span>)}
                  </span>
                ) : (
                  <span className={estilos.tallas} aria-label={`En almacén: ${m.tallasAlmacen}`}>
                    {tallas(m.tallasAlmacen).map((t) => <span key={t} className={`${estilos.talla} ${estilos.tallaFalta}`}>{t}</span>)}
                  </span>
                )}
                <span className={estilos.modeloCifras}><strong>{entero(m.disponible)}</strong> disponibles en almacén</span>
              </TarjetaModelo>
            ))}
          </div>
        )}
      </Panel>
    </section>
  );
}
