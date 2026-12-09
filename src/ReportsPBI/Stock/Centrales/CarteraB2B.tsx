/*
 * Cartera multimarca: los pedidos B2B sin servir (modelo Plan de Servicio)
 * frente al stock de los almacenes del departamento (Stock) y lo pedido a
 * proveedor sin entrada (Compras). Solo en las vistas de multimarca y
 * logística. El cruce está en ../carteraB2B.ts.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { usePlan, type ConsultaPlan } from '../../B2B/PlanServicio/clientePlan';
import { useCompras } from '../../Compras/clienteCompras';
import { Cargando, Foto, Panel, Tarjeta, useConsulta } from '../ComunStock';
import { useStock, type AlmacenStock, type MetadatosStock } from '../clienteStock';
import { cociente, entero, pct, unidadesCortas } from '../analisisStock';
import {
  calendarioCartera, cruzarCobertura, modelosCartera, sumarReparto,
  type CalendarioCartera, type CoberturaModelo, type Reparto, type Veredicto,
} from '../carteraB2B';
import { nombresCompras } from '../centralesStock';
import estilos from '../Stock.module.css';

const MAX_PARES = 200;
const DIA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fechaCorta = (iso: string | null | undefined) => (iso ? DIA.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)) : '—');

const TRAMOS: { clave: keyof Reparto; etiqueta: string; clase: string | undefined; ayuda: string }[] = [
  { clave: 'libre', etiqueta: 'Con stock libre aquí', clase: estilos.tramoLibre, ayuda: 'Físico sin comprometer en estos almacenes: se puede asignar ya' },
  { clave: 'camino', etiqueta: 'Con lo que viene en camino', clase: estilos.tramoCamino, ayuda: 'En los tránsitos a estos almacenes y aún sin comprometer con pedidos' },
  { clave: 'traspaso', etiqueta: 'Con traspaso', clase: estilos.tramoTraspaso, ayuda: 'Libre en otros almacenes centrales (retail, online…)' },
  { clave: 'compra', etiqueta: 'Con compra sin entrada', clase: estilos.tramoCompra, ayuda: 'Pedido a proveedor que aún no ha salido' },
  { clave: 'sinCubrir', etiqueta: 'Sin cubrir', clase: estilos.tramoSinCubrir, ayuda: 'Ni stock, ni traspaso, ni compra abierta' },
];

const VEREDICTOS: Record<Veredicto, { texto: string; clase: string | undefined }> = {
  cubierto: { texto: 'Cubierto', clase: estilos.veredictoBien },
  libre: { texto: 'Asignable ya', clase: estilos.veredictoBien },
  camino: { texto: 'En camino', clase: estilos.veredictoAviso },
  traspaso: { texto: 'Traspaso', clase: estilos.veredictoAviso },
  compra: { texto: 'Llega', clase: estilos.veredictoAviso },
  sinCubrir: { texto: 'Sin cubrir', clase: estilos.veredictoMal },
};

export function CarteraB2B({ md, almacenes, temporada }: { md: MetadatosStock; almacenes: AlmacenStock[]; temporada: string[] | undefined }) {
  const plan = usePlan();
  const compras = useCompras();
  const stock = useStock();
  const [verTodos, setVerTodos] = useState(false);

  const fisicos = useMemo(() => almacenes.filter((a) => a.central?.clase === 'fisico').map((a) => a.codigo), [almacenes]);
  const deStock = useMemo(() => almacenes.filter((a) => a.central?.clase !== 'devoluciones').map((a) => a.codigo), [almacenes]);
  const otros = useMemo(() => {
    const propios = new Set(fisicos);
    return md.almacenes.filter((a) => a.central?.clase === 'fisico' && !propios.has(a.codigo)).map((a) => a.codigo);
  }, [md, fisicos]);
  const clave = JSON.stringify([fisicos, temporada]);

  // La consulta del plan: los pedidos servidos desde estos almacenes, sin muestrario ni genéricos (temporada «000»).
  const consulta = useConsulta(async () => {
    const mdp = await plan.metadatos();
    const opcionesAlmacen = new Set((mdp.opcionesFiltros.almacen ?? []).map((o) => String(o.valor)));
    const almacen = fisicos.filter((c) => opcionesAlmacen.has(c));
    const temporadas = temporada?.length
      ? temporada
      : (mdp.opcionesFiltros.temporada ?? []).map((o) => String(o.valor)).filter((v) => v && v !== '000');
    const c: ConsultaPlan = {
      medida: 'unidades',
      filtros: { almacen: almacen.length ? almacen : ['(ninguno)'], temporada: temporadas },
      muestrario: 'sin', entregaDesde: '', entregaHasta: '', buscar: '',
    };
    return { c, almacen };
  }, [plan, clave]);

  const cartera = useConsulta(consulta.datos ? async () => {
    const c = consulta.datos!.c;
    const [resumen, porModelo, disponibilidad] = await Promise.all([
      plan.resumen(c), plan.agrupado(c, 'modeloColor', 500), plan.agrupado(c, 'disponibilidad', 500),
    ]);
    return { resumen, modelos: modelosCartera(porModelo), disponibilidad };
  } : null, [plan, consulta.datos]);

  const abiertas = useConsulta(async () => {
    const mdc = await compras.metadatos();
    const nombres = nombresCompras(almacenes, (mdc.opcionesFiltros.almacen ?? []).map((o) => o.valor));
    if (!nombres.length) return { porModelo: [], porSemana: [] };
    const c = { filtros: { almacen: nombres, categoria: ['Prenda', 'Accesorio'], ...(temporada?.length ? { temporada } : {}) } };
    const [porModelo, porSemana] = await Promise.all([compras.abiertas(c, 'modeloColor'), compras.abiertas(c, 'semana', 200)]);
    return { porModelo, porSemana };
  }, [compras, clave]);

  const pares = useMemo(
    () => (cartera.datos ? [...cartera.datos.modelos].sort((a, b) => b.faltas - a.faltas).filter((m) => m.faltas > 0).slice(0, MAX_PARES) : null),
    [cartera.datos],
  );
  const cobertura = useConsulta(
    pares ? () => stock.cobertura(pares.map((m) => [m.r, m.k] as [string, string]), deStock, otros) : null,
    [stock, pares, deStock.join(), otros.join()],
  );

  const cruce = useMemo(
    () => (pares && cobertura.datos && abiertas.datos ? cruzarCobertura(pares, cobertura.datos, abiertas.datos.porModelo) : null),
    [pares, cobertura.datos, abiertas.datos],
  );
  const reparto = useMemo(() => (cruce ? sumarReparto(cruce) : null), [cruce]);
  const calendario = useMemo(
    () => (cartera.datos && abiertas.datos ? calendarioCartera(cartera.datos.disponibilidad, abiertas.datos.porSemana, new Date().toISOString().slice(0, 10)) : null),
    [cartera.datos, abiertas.datos],
  );

  const r = cartera.datos?.resumen ?? null;
  const error = consulta.error ?? cartera.error;
  const sinAlmacen = consulta.datos && !consulta.datos.almacen.length;
  const transitoPasado = calendario?.atrasado.transito ?? 0;

  return (
    <Panel
      titulo="Cartera multimarca: cómo y cuándo se sirve"
      subtitulo={consulta.datos?.almacen.length
        ? `Pedidos B2B sin servir desde ${consulta.datos.almacen.join(', ')} · unidades, sin muestrario ni genéricos`
        : 'Pedidos B2B sin servir'}
      acciones={<Link className={estilos.enlaceBoton} to="/b2b/plan-servicio">Plan de servicio →</Link>}
    >
      {error ? <div className={estilos.error} role="alert">{error}</div>
        : sinAlmacen ? <p className={estilos.vacio}>Ningún pedido B2B se sirve desde estos almacenes.</p>
          : (
            <div className={estilos.cartera}>
              <section className={estilos.tarjetas} aria-label="Cartera">
                <Tarjeta principal etiqueta="Pendiente de servir" valor={r ? unidadesCortas(r.pendiente) : undefined} detalle={r ? `${entero(r.pedidos)} pedidos · ${entero(r.clientes)} clientes` : null} />
                <Tarjeta etiqueta="En picking" valor={r ? unidadesCortas(r.picking) : undefined} detalle={r ? `${pct(cociente(r.picking, r.pendiente))} del pendiente` : null} titulo="Ya en preparación" />
                <Tarjeta etiqueta="Asignado en almacén" valor={r ? unidadesCortas(r.asignado) : undefined} detalle={r ? `${pct(cociente(r.asignado, r.pendiente))} del pendiente` : null} titulo="Con stock físico reservado, pendiente de preparar" />
                <Tarjeta
                  etiqueta="En tránsito"
                  valor={r ? unidadesCortas(r.transito) : undefined}
                  detalle={r && calendario ? (transitoPasado ? `${unidadesCortas(transitoPasado)} con fecha ya pasada` : 'todo con fecha por venir') : null}
                  titulo="Asignado a mercancía que viene en camino; disponible en la fecha de la línea"
                />
                <Tarjeta
                  etiqueta="Faltas"
                  valor={r ? unidadesCortas(r.faltas) : undefined}
                  detalle={r ? `${pct(cociente(r.faltas, r.pendiente))} sin stock ni tránsito` : null}
                  titulo="Pendiente que no tiene ni stock ni tránsito asignado"
                />
              </section>

              <div className={estilos.dosColumnas}>
                <div>
                  <h3 className={estilos.subtituloCartera}>¿Con qué se cubren las faltas?</h3>
                  {!reparto ? (cobertura.error || abiertas.error ? <div className={estilos.error}>{cobertura.error ?? abiertas.error}</div> : <Cargando />)
                    : !reparto.faltas ? <p className={estilos.vacio}>No hay faltas: todo lo pendiente tiene stock o tránsito.</p>
                      : <RepartoFaltas reparto={reparto} total={r?.faltas ?? reparto.faltas} modelos={cruce!.length} />}
                </div>
                <div>
                  <h3 className={estilos.subtituloCartera}>¿Cuándo llega?</h3>
                  {abiertas.error ? <div className={estilos.error}>{abiertas.error}</div> : !calendario ? <Cargando /> : <Calendario cal={calendario} />}
                </div>
              </div>

              <h3 className={estilos.subtituloCartera}>Modelos con más faltas</h3>
              {!cruce ? <Cargando /> : !cruce.length ? <p className={estilos.vacio}>Ningún modelo con faltas.</p> : (
                <>
                  <TablaCobertura modelos={verTodos ? cruce : cruce.slice(0, 25)} />
                  {cruce.length > 25 ? (
                    <button type="button" className={estilos.enlaceBoton} onClick={() => setVerTodos((v) => !v)}>
                      {verTodos ? 'Ver solo los 25 primeros' : `Ver los ${cruce.length} modelos con faltas`}
                    </button>
                  ) : null}
                </>
              )}
              <p className={estilos.lectura}>
                Las faltas se cubren por este orden: lo libre (físico − comprometido) en estos almacenes, lo que viene en sus tránsitos sin comprometer
                (que aún no se ha asignado a los pedidos), lo libre en los demás almacenes centrales,
                y lo pedido a proveedor sin entrada. Lo libre se mira por modelo-color, no talla a talla: es la mejor de las hipótesis.
                Si una compra no tiene color («000»), se reparte entre los colores del modelo.
              </p>
            </div>
          )}
    </Panel>
  );
}

function RepartoFaltas({ reparto, total, modelos }: { reparto: Reparto & { faltas: number }; total: number; modelos: number }) {
  return (
    <>
      <div className={estilos.repartoBarra} role="img" aria-label={TRAMOS.map((t) => `${t.etiqueta}: ${entero(reparto[t.clave])}`).join(', ')}>
        {TRAMOS.filter((t) => reparto[t.clave] > 0).map((t) => (
          <span key={t.clave} className={`${estilos.repartoTramo} ${t.clase}`} style={{ flexGrow: reparto[t.clave] }} title={`${t.etiqueta}: ${entero(reparto[t.clave])} uds`} />
        ))}
      </div>
      <table className={`${estilos.tabla} ${estilos.tablaCompacta}`}>
        <tbody>
          {TRAMOS.map((t) => (
            <tr key={t.clave} title={t.ayuda}>
              <th scope="row"><i className={`${estilos.muestraTramo} ${t.clase}`} />{t.etiqueta}</th>
              <td className={estilos.fuerte}>{entero(reparto[t.clave])}</td>
              <td className={estilos.suave}>{pct(cociente(reparto[t.clave], reparto.faltas))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={estilos.lectura}>
        De los {entero(modelos)} modelos-color con más faltas ({pct(cociente(reparto.faltas, total))} de todas las faltas).
      </p>
    </>
  );
}

function Calendario({ cal }: { cal: CalendarioCartera }) {
  const filas: { clave: string; etiqueta: string; transito: number; compras: number; nota?: string }[] = [
    ...(cal.atrasado.transito || cal.atrasado.compras ? [{ clave: 'atrasado', etiqueta: 'Fecha pasada', ...cal.atrasado, nota: 'debía estar ya' }] : []),
    ...cal.semanas.map((s) => ({ clave: s.semana, etiqueta: `Sem. ${fechaCorta(s.semana)}`, transito: s.transito, compras: s.compras })),
    ...(cal.despues.transito || cal.despues.compras ? [{ clave: 'despues', etiqueta: 'Más adelante', ...cal.despues }] : []),
    ...(cal.sinFecha.transito || cal.sinFecha.compras ? [{ clave: 'sinFecha', etiqueta: 'Sin fecha', ...cal.sinFecha }] : []),
  ];
  if (!filas.length) return <p className={estilos.vacio}>Nada en tránsito ni compras sin entrada.</p>;
  // Lo atrasado puede ser mucho más que cualquier semana: no marca la escala (su barra se corta).
  const escala = filas.filter((f) => f.clave !== 'atrasado');
  const maximo = Math.max(1, ...(escala.length ? escala : filas).map((f) => Math.max(f.transito, f.compras)));
  const ancho = (v: number) => `${Math.min(100, (v / maximo) * 100)}%`;
  const cortada = filas.some((f) => f.clave === 'atrasado' && Math.max(f.transito, f.compras) > maximo);
  return (
    <>
      <p className={estilos.leyendaCartera}>
        <span><i className={`${estilos.muestraTramo} ${estilos.serieTransito}`} />Tránsito ya asignado a pedidos (fecha de disponibilidad)</span>
        <span><i className={`${estilos.muestraTramo} ${estilos.serieCompras}`} />Compras sin entrada (recepción prevista)</span>
      </p>
      <div className={estilos.calendarioCartera}>
        {filas.map((f) => (
          <div key={f.clave} className={`${estilos.semanaCartera} ${f.clave === 'atrasado' ? estilos.semanaAtrasada : ''}`} title={`${f.etiqueta}: ${entero(f.transito)} uds en tránsito · ${entero(f.compras)} uds de compras sin entrada`}>
            <span className={estilos.barraEtiqueta}>{f.etiqueta}</span>
            <span className={estilos.parBarras}>
              <span className={`${estilos.barraSerie} ${estilos.serieTransito}`} style={{ width: ancho(f.transito) }} />
              <span className={`${estilos.barraSerie} ${estilos.serieCompras}`} style={{ width: ancho(f.compras) }} />
            </span>
            <span className={estilos.parCifras}>
              <span>{f.transito ? entero(f.transito) : '·'}</span>
              <span>{f.compras ? entero(f.compras) : '·'}</span>
            </span>
          </div>
        ))}
      </div>
      {cortada ? <p className={estilos.lectura}>La barra de «Fecha pasada» está cortada: es mucho mayor que cualquier semana.</p> : null}
    </>
  );
}

function TablaCobertura({ modelos }: { modelos: CoberturaModelo[] }) {
  return (
    <div className={estilos.tablaBaja}>
      <table className={`${estilos.tabla} ${estilos.tablaCobertura}`}>
        <thead>
          <tr>
            <th scope="col">Modelo</th>
            <th scope="col" title="Pendiente de servir · pedidos">Pendiente</th>
            <th scope="col" title="En picking o con stock reservado">Asignado</th>
            <th scope="col">Tránsito</th>
            <th scope="col">Faltas</th>
            <th scope="col" title="Físico − comprometido en estos almacenes">Libre aquí</th>
            <th scope="col" title="En los tránsitos a estos almacenes y aún sin comprometer">Camino sin asignar</th>
            <th scope="col" title="Libre en los demás almacenes centrales">Libre en otros</th>
            <th scope="col" title="Pedido a proveedor sin entrada · recepción prevista">Compra sin entrada</th>
            <th scope="col">Cómo se cubre</th>
          </tr>
        </thead>
        <tbody>
          {modelos.map((m) => {
            const s = m.stock;
            const nombre = s?.descripcion || s?.familia || m.r;
            const v = VEREDICTOS[m.veredicto];
            return (
              <tr key={`${m.r}-${m.k}`}>
                <th scope="row">
                  <span className={estilos.celdaModelo}>
                    <Foto src={s?.imagen} alt={`${nombre} ${m.color}`} />
                    <span>
                      <strong title={nombre}>{nombre}</strong>
                      <span className={estilos.suave}>{m.r} · {s?.descripcionColor ?? m.color ?? m.k}{s?.temporada ? ` · ${s.temporada}` : ''}</span>
                    </span>
                  </span>
                </th>
                <td>{entero(m.pendiente)}<span className={estilos.subcifra}>{entero(m.pedidos)} ped.</span></td>
                <td>{m.picking + m.asignado ? entero(m.picking + m.asignado) : <span className={estilos.suave}>—</span>}</td>
                <td>{m.transito ? entero(m.transito) : <span className={estilos.suave}>—</span>}</td>
                <td className={`${estilos.fuerte} ${estilos.cifraFalta}`}>{entero(m.faltas)}</td>
                <td>{s?.libre ? entero(s.libre) : <span className={estilos.suave}>—</span>}</td>
                <td>{s?.caminoLibre ? entero(s.caminoLibre) : <span className={estilos.suave}>—</span>}</td>
                <td>{s?.libreOtros ? entero(s.libreOtros) : <span className={estilos.suave}>—</span>}</td>
                <td>
                  {m.compra?.unidades ? (
                    <>
                      {entero(m.compra.unidades)}
                      <span className={estilos.subcifra}>
                        {m.compra.deModelo ? 'del modelo · ' : ''}{fechaCorta(m.compra.desde)}{m.compra.hasta && m.compra.hasta !== m.compra.desde ? `–${fechaCorta(m.compra.hasta)}` : ''}
                      </span>
                    </>
                  ) : <span className={estilos.suave}>—</span>}
                </td>
                <td>
                  <span className={`${estilos.veredicto} ${v.clase}`}>
                    {m.veredicto === 'compra' ? `${v.texto} ${fechaCorta(m.compra?.desde)}` : m.veredicto === 'sinCubrir' ? `${v.texto} ${entero(m.reparto.sinCubrir)}` : v.texto}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
