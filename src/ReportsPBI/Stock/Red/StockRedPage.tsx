/*
 * Stock · en la red: dónde está el stock de toda Lola ahora mismo (tiendas,
 * corners, online, almacenes, tránsitos…), de qué temporada es y qué familias
 * y modelos pesan más. Es una foto: el modelo no tiene fecha.
 */
import { Link, useSearchParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { CabeceraFija } from '../../../ui/CabeceraFija';
import { StockShell } from '../StockShell';
import {
  Cargando, CifrasModelo, Conmutador, FilaBarra, FiltrosProducto, Panel, Tarjeta, TarjetaModelo,
  cambiarParametro, filtrosProducto, useConsulta, useMetadatosStock,
} from '../ComunStock';
import { COLUMNA_DIMENSION, useStock, type ConsultaStock, type GrupoStock } from '../clienteStock';
import {
  ETIQUETA_EDAD, cociente, cruceTemporadaGrupo, disponible, edadTemporada, entero, euros, intensidad, pct, porGrupo, unidadesCortas,
} from '../analisisStock';
import estilos from '../Stock.module.css';

const RUTA = '/stock/red';
const VENTA: GrupoStock[] = ['tiendas', 'corners', 'outlets'];

export function StockRedPage() {
  return (
    <StockShell ruta={RUTA}>
      <Contenido />
    </StockShell>
  );
}

type Medida = 'unidades' | 'valor';

function Contenido() {
  const api = useStock();
  const { md, error: errorMd } = useMetadatosStock();
  const [params, setParams] = useSearchParams();
  const [abierto, setAbierto] = useState<GrupoStock | null>(null);
  const [medida, setMedida] = useState<Medida>('unidades');
  const [ordenModelos, setOrdenModelos] = useState<Medida>('unidades');

  const genericos = params.get('genericos') === '1';
  const consulta: ConsultaStock = useMemo(() => ({ filtros: filtrosProducto(params), genericos }), [params, genericos]);
  const clave = JSON.stringify(consulta);
  const listo = Boolean(md);

  const resumen = useConsulta(listo ? () => api.resumen(consulta) : null, [api, clave, listo]);
  const porAlmacen = useConsulta(listo ? () => api.agrupado(consulta, ['almacen']) : null, [api, clave, listo]);
  const porTemporada = useConsulta(listo ? () => api.agrupado(consulta, ['almacen', 'temporada']) : null, [api, clave, listo]);
  const familias = useConsulta(
    listo ? () => Promise.all([
      api.agrupado(consulta, ['familiaAgregada']),
      api.agrupado({ ...consulta, filtros: { ...consulta.filtros, grupo: VENTA } }, ['familiaAgregada']),
    ]) : null,
    [api, clave, listo],
  );
  const modelos = useConsulta(listo ? () => api.modelos(consulta, ordenModelos, 18) : null, [api, clave, listo, ordenModelos]);

  const grupos = useMemo(() => (md && porAlmacen.datos ? porGrupo(porAlmacen.datos, md) : null), [md, porAlmacen.datos]);
  const cruce = useMemo(() => (md && porTemporada.datos ? cruceTemporadaGrupo(porTemporada.datos, md) : null), [md, porTemporada.datos]);
  const r = resumen.datos;
  const total = grupos?.reduce((t, g) => t + g[medida], 0) ?? 0;
  const enVenta = grupos?.filter((g) => g.venta).reduce((t, g) => t + g.unidades, 0) ?? null;
  const errores = [errorMd, resumen.error, porAlmacen.error, porTemporada.error, familias.error, modelos.error].filter(Boolean);

  const filasFamilia = useMemo(() => {
    if (!familias.datos) return null;
    const [todo, venta] = familias.datos;
    const col = COLUMNA_DIMENSION.familiaAgregada;
    const enTienda = new Map(venta.map((f) => [String(f[col] ?? ''), f]));
    return todo
      .filter((f) => f.unidades > 0)
      .map((f) => ({ nombre: String(f[col] ?? '') || '(sin familia)', fila: f, tienda: enTienda.get(String(f[col] ?? '')) }))
      .sort((a, b) => b.fila[medida] - a.fila[medida]);
  }, [familias.datos, medida]);
  const maxFamilia = Math.max(0, ...(filasFamilia ?? []).map((f) => f.fila[medida]));

  return (
    <div className={estilos.contenido}>
      <CabeceraFija>
        <header className={estilos.cabecera}>
          <div>
            <span className={estilos.antetitulo}>Stock · toda la red</span>
            <h1>¿Dónde está el stock de Lola?</h1>
          </div>
          <p className={estilos.periodo}>
            <strong>Foto de ahora mismo</strong>
            <span>{md ? `Temporada en curso en tienda: ${md.temporadaActual}` : '…'}</span>
          </p>
        </header>
        <div className={estilos.barra}>
          <FiltrosProducto md={md} params={params} setParams={setParams} />
          <label className={estilos.casilla}>
            <input type="checkbox" checked={genericos} onChange={(e) => cambiarParametro(params, setParams, 'genericos', e.target.checked ? '1' : null)} />
            Con genéricos (bolsas, perchas…)
          </label>
          <span className={estilos.barraDerecha}>
            <Conmutador etiqueta="Medir en" valor={medida} alCambiar={setMedida} opciones={[{ id: 'unidades', etiqueta: 'Unidades' }, { id: 'valor', etiqueta: 'Valor PVP' }]} />
          </span>
        </div>
      </CabeceraFija>

      {errores.length ? <div className={estilos.error} role="alert">{errores[0]}</div> : null}

      <section className={estilos.tarjetas} aria-label="Totales">
        <Tarjeta principal etiqueta="Unidades en stock" valor={r ? unidadesCortas(r.unidades) : undefined} detalle={r ? `${entero(r.unidades)} uds en ${entero(r.almacenes)} ubicaciones` : null} />
        <Tarjeta etiqueta="Valor a PVP" valor={r ? euros(r.valor) : undefined} detalle={r ? `${euros(cociente(r.valor, r.unidades))} de media por unidad` : null} titulo="Unidades × PVP España y Portugal" />
        <Tarjeta etiqueta="Disponible" valor={r ? unidadesCortas(disponible(r)) : undefined} detalle={r ? `${pct(cociente(disponible(r), r.unidades))} sin comprometer` : null} titulo="Físico menos comprometido" />
        <Tarjeta etiqueta="Comprometido" valor={r ? unidadesCortas(r.comprometido) : undefined} detalle={r ? `solicitado ${unidadesCortas(r.solicitado)}` : null} />
        <Tarjeta etiqueta="En puntos de venta" valor={enVenta !== null && r ? pct(cociente(enVenta, r.unidades)) : undefined} detalle={enVenta !== null ? `${unidadesCortas(enVenta)} uds en tiendas, corners y outlets` : null} />
        <Tarjeta etiqueta="Modelos-color" valor={r ? entero(r.modelos) : undefined} detalle={r ? `${entero(r.skus)} SKU (talla)` : null} />
      </section>

      <div className={estilos.dosColumnas}>
        <Panel titulo="Dónde está" subtitulo={`${medida === 'unidades' ? 'Unidades' : 'Valor a PVP'} por tipo de ubicación · pulsa para ver los almacenes`}>
          {!grupos ? <Cargando /> : (
            <div className={estilos.barras}>
              {grupos.map((g) => (
                <div key={g.grupo}>
                  <FilaBarra
                    etiqueta={<>{g.nombre}{g.venta ? <span className={estilos.etiquetaVenta}>venta</span> : null}</>}
                    valor={g[medida]}
                    maximo={Math.max(...grupos.map((x) => x[medida]))}
                    cifra={medida === 'unidades' ? unidadesCortas(g.unidades) : euros(g.valor)}
                    detalle={pct(cociente(g[medida], total))}
                    alPulsar={() => setAbierto(abierto === g.grupo ? null : g.grupo)}
                    activa={abierto === g.grupo}
                    titulo={`${g.nombre}: ${entero(g.unidades)} uds · ${euros(g.valor)} · ${g.almacenes.length} ubicaciones`}
                  />
                  {abierto === g.grupo ? <ListaAlmacenes bloque={g} medida={medida} /> : null}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          titulo="Por familia"
          subtitulo={<><i className={estilos.muestraParte} /> en tiendas, corners y outlets <i className={estilos.muestraTotal} /> en el resto de la red</>}
        >
          {!filasFamilia ? <Cargando /> : (
            <div className={estilos.barras}>
              {filasFamilia.map((f) => (
                <FilaBarra
                  key={f.nombre}
                  etiqueta={f.nombre}
                  valor={f.fila[medida]}
                  maximo={maxFamilia}
                  parte={cociente(f.tienda?.[medida] ?? 0, f.fila[medida])}
                  cifra={medida === 'unidades' ? unidadesCortas(f.fila.unidades) : euros(f.fila.valor)}
                  detalle={`${pct(cociente(f.tienda?.[medida] ?? 0, f.fila[medida]))} en tienda`}
                  titulo={`${f.nombre}: ${entero(f.fila.unidades)} uds, ${entero(f.tienda?.unidades ?? 0)} en puntos de venta · ${entero(f.fila.modelos)} modelos-color`}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        titulo="De qué temporada es y dónde está"
        subtitulo={md ? `Unidades por temporada y ubicación. Más oscuro, más unidades. En curso: ${md.temporadaActual}` : undefined}
      >
        {!cruce || !md ? <Cargando /> : (
          <div className={estilos.tablaBaja}>
            <table className={`${estilos.tabla} ${estilos.cruce}`}>
              <thead>
                <tr>
                  <th scope="col">Temporada</th>
                  {cruce.grupos.map((g) => <th key={g.grupo} scope="col">{g.nombre}</th>)}
                  <th scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {cruce.temporadas.map((t) => {
                  const edad = edadTemporada(t, md.temporadaActual);
                  return (
                    <tr key={t}>
                      <th scope="row">
                        {t || '(sin)'}
                        {edad !== 'antigua' && edad !== 'sin' ? <span className={`${estilos.edad} ${estilos[`edad_${edad}`]}`}>{ETIQUETA_EDAD[edad]}</span> : null}
                      </th>
                      {cruce.grupos.map((g) => {
                        const v = cruce.celda(t, g.grupo);
                        const i = intensidad(v, cruce.maximo);
                        return (
                          <td key={g.grupo} className={estilos.celdaCalor} style={{ '--local-intensidad': `${Math.round(i * 100)}%` } as React.CSSProperties} data-oscura={i > 0.55 ? '' : undefined} title={`${t} en ${g.nombre}: ${entero(v)} uds`}>
                            {v ? unidadesCortas(v) : ''}
                          </td>
                        );
                      })}
                      <td className={estilos.celdaTotal}>{unidadesCortas(cruce.totalTemporada.get(t) ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {cruce && md ? <LecturaCruce cruce={cruce} actual={md.temporadaActual} /> : null}
      </Panel>

      <Panel
        titulo="Los modelos con más stock"
        subtitulo="Modelo-color en toda la red con los filtros de arriba"
        acciones={<Conmutador etiqueta="Ordenar por" valor={ordenModelos} alCambiar={setOrdenModelos} opciones={[{ id: 'unidades', etiqueta: 'Unidades' }, { id: 'valor', etiqueta: 'Valor' }]} />}
      >
        {!modelos.datos ? <Cargando /> : (
          <div className={estilos.rejillaModelos}>
            {modelos.datos.map((m) => (
              <TarjetaModelo key={`${m.Referencia_modelo}-${m.Codigo_de_color}`} modelo={m}>
                <CifrasModelo unidades={m.unidades} valor={m.valor} />
                <span className={estilos.suave}>en {m.almacenes} {m.almacenes === 1 ? 'ubicación' : 'ubicaciones'} · {m.skus} tallas</span>
              </TarjetaModelo>
            ))}
          </div>
        )}
      </Panel>

      <p className={estilos.pie}>
        Stock físico de cada almacén y SKU en el momento de la última carga del modelo. Valor = unidades × PVP de España y Portugal.
        Sin la categoría «Generico» (bolsas, perchas, etiquetas) salvo que se marque. Los tránsitos a tienda («…T») son la mercancía
        que va de camino a cada tienda. Para el detalle de cada tienda: <Link to="/stock/tiendas">Stock por tienda</Link>.
      </p>
    </div>
  );
}

function ListaAlmacenes({ bloque, medida }: { bloque: ReturnType<typeof porGrupo>[number]; medida: Medida }) {
  const [todos, setTodos] = useState(false);
  const visibles = todos ? bloque.almacenes : bloque.almacenes.slice(0, 12);
  return (
    <div className={estilos.desglose}>
      <table className={`${estilos.tabla} ${estilos.tablaCompacta}`}>
        <thead>
          <tr><th scope="col">Ubicación</th><th scope="col">Unidades</th><th scope="col">Valor PVP</th><th scope="col">Comprometido</th><th scope="col">Modelos</th></tr>
        </thead>
        <tbody>
          {visibles.map((f) => (
            <tr key={f.almacen.codigo}>
              <th scope="row" title={f.almacen.codigo}>
                {bloque.venta ? <Link to={`/stock/tiendas?tienda=${encodeURIComponent(f.almacen.codigo)}`}>{f.almacen.nombre}</Link> : f.almacen.nombre}
                <span className={estilos.codigo}>{f.almacen.codigo}</span>
              </th>
              <td className={medida === 'unidades' ? estilos.fuerte : undefined}>{entero(f.unidades)}</td>
              <td className={medida === 'valor' ? estilos.fuerte : undefined}>{euros(f.valor)}</td>
              <td>{entero(f.comprometido)}</td>
              <td>{entero(f.modelos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {bloque.almacenes.length > visibles.length ? (
        <button type="button" className={estilos.verMas} onClick={() => setTodos(true)}>Ver las {bloque.almacenes.length}</button>
      ) : null}
    </div>
  );
}

/** Una frase que lee el cruce: cuánto stock de temporadas pasadas queda en tienda. */
function LecturaCruce({ cruce, actual }: { cruce: ReturnType<typeof cruceTemporadaGrupo>; actual: string }) {
  // Sin outlets: allí lo antiguo es lo esperado.
  const enVenta = (t: string) => cruce.celda(t, 'tiendas') + cruce.celda(t, 'corners');
  const totalVenta = cruce.temporadas.reduce((s, t) => s + enVenta(t), 0);
  const antiguas = cruce.temporadas.filter((t) => edadTemporada(t, actual) === 'antigua');
  const viejo = antiguas.reduce((s, t) => s + enVenta(t), 0);
  if (!totalVenta) return null;
  return (
    <p className={estilos.lectura}>
      En tiendas y corners hay <strong>{unidadesCortas(viejo)} uds</strong> de dos temporadas atrás o más
      ({pct(cociente(viejo, totalVenta))} de lo que tienen; los outlets aparte){antiguas.length ? `: ${antiguas.slice(0, 4).join(', ')}${antiguas.length > 4 ? '…' : ''}` : ''}.
    </p>
  );
}
