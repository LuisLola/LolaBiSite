/*
 * Vista 360 de B2B (multimarca): todo lo de un artículo, un cliente, un agente
 * o un pedido en una pantalla. Lo vendido, lo entregado y facturado, lo
 * pendiente de servir y con qué se cubre (picking, stock asignado, tránsito,
 * faltas), lo que viene en camino, las compras al proveedor sin entrada y las
 * cancelaciones y devoluciones. Cada bloque pide a su modelo (B2BSalesOrder,
 * Plan de servicio, Stock, Compras) y falla por su cuenta.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { B2BShell } from '../B2B/B2BShell';
import { RUTAS_B2B } from '../B2B/accesoB2B';
import {
  useB2B,
  type FilaMotivo,
  type FiltrosVistaB2B,
  type LineaPedidoB2B,
  type MetadatosB2B,
  type Muestrario,
  type TipoMotivo,
} from '../B2B/clienteB2B';
import { useFiltrosB2B } from '../B2B/filtrosB2B';
import { usePlan, type ConsultaPlan, type FilaPlan, type ClaveFiltroPlan, type ValorPlan, type NivelPlan } from '../B2B/PlanServicio/clientePlan';
import { useFiltrosPlan } from '../B2B/PlanServicio/filtrosPlan';
import type { CampoModelo, FilaResultado } from '../SgiRetail/sgiretailDashboard';
import { useMetadatosStock } from '../Stock/ComunStock';
import { entero, euros, pct } from '../Stock/analisisStock';
import { useStock } from '../Stock/clienteStock';
import { useCliente360 } from './cliente360';
import { BloqueComprasModelo, BloqueStockModelo } from './BloquesModelo';
import {
  BarraApilada,
  Bloque,
  Cabecera360,
  Chip,
  Cifra,
  EnlaceInforme,
  EstadoPagina,
  FilaRanking,
  Foto,
  estilos360 as estilos,
  useAccesoAmbito,
  useCarga,
} from './Comun360';
import {
  codigoColorPlan,
  ETIQUETAS_TIPO,
  evolucion,
  fechaCorta,
  filtroModeloColor,
  leerSeleccion,
  llegadasTransito,
  partirModeloColor,
  primeros,
  ruta360,
  sumarDias,
  tramosPendiente,
  type Seleccion360,
  type Tipo360,
} from './vista360';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const T_SEASON: CampoModelo = { tabla: 'LOL_PBISEASON', columna: 'Name', etiqueta: 'Temporada' };

export function B2B360Page() {
  const { cargando, permitido } = useAccesoAmbito(RUTAS_B2B.map((r) => r.ruta));
  const [params] = useSearchParams();
  const seleccion = leerSeleccion(params, 'b2b');
  const b2b = useB2B();
  const [md, setMd] = useState<MetadatosB2B | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cargando || !permitido) return undefined;
    let vivo = true;
    void b2b.metadatos().then((m) => { if (vivo) setMd(m); }).catch((e: unknown) => {
      if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el modelo B2B.');
    });
    return () => { vivo = false; };
  }, [b2b, cargando, permitido]);

  if (cargando) return <B2BShell><EstadoPagina>Comprobando acceso…</EstadoPagina></B2BShell>;
  if (!permitido) return <B2BShell><EstadoPagina><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></EstadoPagina></B2BShell>;
  return (
    <B2BShell>
      <main className={estilos.pagina}>
        {!seleccion ? (
          <EstadoPagina>
            <h1>Vista 360 de B2B</h1>
            <p>Escribe arriba un artículo, un cliente, un agente o un número de pedido para ver todo lo relacionado: vendido, entregado, pendiente, en camino, compras y devoluciones.</p>
          </EstadoPagina>
        ) : error ? (
          <p className={estilos.error} role="alert">{error}</p>
        ) : !md ? (
          <EstadoPagina>Leyendo el modelo B2B…</EstadoPagina>
        ) : seleccion.tipo === 'pedido' ? (
          <Pedido360 key={seleccion.id} sel={seleccion} md={md} />
        ) : (
          <Entidad360 key={`${seleccion.tipo}-${seleccion.id}`} sel={seleccion} md={md} />
        )}
      </main>
    </B2BShell>
  );
}

// ------------------------------------------------------------------ filtros

/** Cómo se filtra la selección en cada modelo. */
interface Ambito360 {
  /** B2BSalesOrder: filtros por valor y por texto («contiene»). */
  valores: Array<{ campo: CampoModelo; valores: string[] }>;
  textos: Array<{ campo: CampoModelo; texto: string }>;
  padres: Array<{ campo: CampoModelo; valor: string | number }>;
  muestrario: Muestrario;
  /** Plan de servicio. */
  plan: Pick<ConsultaPlan, 'filtros' | 'padres' | 'muestrario'>;
}

function ambitoDe(sel: Seleccion360, md: MetadatosB2B): Ambito360 | string {
  const campos = md.filtrosModelo;
  const plan = (filtros: Partial<Record<ClaveFiltroPlan, ValorPlan[]>>, padres: Array<{ nivel: NivelPlan; valor: ValorPlan }>, muestrario: Muestrario) =>
    ({ filtros, padres, muestrario });
  switch (sel.tipo) {
    case 'modelo':
      if (!campos.modeloColor) return 'El modelo B2B no tiene el campo modelo / color.';
      return {
        valores: [], textos: [{ campo: campos.modeloColor, texto: filtroModeloColor(sel.id) }], padres: [], muestrario: 'sin',
        plan: plan({}, [{ nivel: 'modelo', valor: sel.id }], 'sin'),
      };
    case 'cliente':
      if (!campos.cliente) return 'El modelo B2B no tiene el campo cliente.';
      return {
        valores: [{ campo: campos.cliente, valores: [sel.id] }], textos: [], padres: [], muestrario: '',
        plan: plan({}, [{ nivel: 'cliente', valor: sel.id }], ''),
      };
    case 'agente':
      if (!campos.agente) return 'El modelo B2B no tiene el campo agente.';
      return {
        valores: [{ campo: campos.agente, valores: [sel.id] }], textos: [], padres: [], muestrario: 'sin',
        plan: plan({ representante: [sel.id] }, [], 'sin'),
      };
    case 'pedido': {
      const campo = md.dimensionesB2B[0].find((c) => c.columna === 'NumeroPedido');
      if (!campo || !/^\d+$/u.test(sel.id)) return 'No se puede filtrar por este pedido.';
      return {
        valores: [], textos: [], padres: [{ campo, valor: Number(sel.id) }], muestrario: '',
        plan: plan({}, [{ nivel: 'pedido', valor: Number(sel.id) }], ''),
      };
    }
    default:
      return 'Tipo de búsqueda no válido en B2B.';
  }
}

function vista(a: Ambito360, md: MetadatosB2B, extra: Partial<FiltrosVistaB2B> = {}): FiltrosVistaB2B {
  return {
    vista: 'servicio', hasta: md.fechaMaxima, temporada: '', agrupar: null,
    padres: a.padres, valores: a.valores, textos: a.textos, muestrario: a.muestrario, ...extra,
  };
}

function consultaPlan(a: Ambito360, medida: 'importe' | 'unidades'): ConsultaPlan {
  return { medida, entregaDesde: '', entregaHasta: '', buscar: '', ...a.plan };
}

// ------------------------------------------------------------- piezas B2B

/** Pedido → cancelado → servido → facturado, y lo que queda (servicio por temporada). */
function BloqueCiclo({ a, md, tipo }: { a: Ambito360; md: MetadatosB2B; tipo: Tipo360 }) {
  const b2b = useB2B();
  const clave = JSON.stringify(a);
  const carga = useCarga(() => b2b.totales(vista(a, md)), [b2b, clave]);
  return (
    <Bloque
      titulo="Vendido, entregado y facturado"
      fuente={`B2BSalesOrder · todas las temporadas hasta el ${fechaCorta(md.fechaMaxima)}${a.muestrario === 'sin' ? ' · sin muestrario' : ''}`}
      carga={carga}
      vacio={(t) => !num(t.original)}
      ancho="completo"
    >
      {(t) => {
        const final = num(t.final) ?? 0;
        const servido = num(t.servido) ?? 0;
        const facturado = num(t.facturado) ?? 0;
        return (
          <>
            <div className={estilos.cifras}>
              <Cifra etiqueta={tipo === 'modelo' ? 'Pedido por clientes' : 'Pedido original'} valor={euros(num(t.original))} destacada />
              <Cifra etiqueta="Cancelado" valor={euros(num(t.cancelado))} detalle={`${pct(Math.abs(num(t.canceladoPct) ?? 0))} del pedido`} />
              <Cifra etiqueta="Pedido final" valor={euros(final)} />
              <Cifra etiqueta="Entregado (servido)" valor={euros(servido)} detalle={`${pct(num(t.servidoPct))} servido`} />
              <Cifra etiqueta="Facturado" valor={euros(facturado)} detalle={`${euros(num(t.pendienteFacturar))} servido sin facturar`} />
              <Cifra etiqueta="Pendiente de servir" valor={euros(num(t.pendienteServir))} destacada />
              <Cifra etiqueta="Abonos y devol. abiertas" valor={euros(num(t.notasDevol))} detalle={num(t.solicitudes) ? `${euros(num(t.solicitudes))} en solicitudes` : undefined} />
            </div>
            <BarraApilada
              formato={euros}
              tramos={[
                { clave: 'facturado', etiqueta: 'Facturado', valor: Math.min(facturado, servido) },
                { clave: 'servido', etiqueta: 'Servido sin facturar', valor: Math.max(0, servido - facturado) },
                { clave: 'pendiente', etiqueta: 'Pendiente de servir', valor: Math.max(0, num(t.pendienteServir) ?? 0) },
                { clave: 'cancelado', etiqueta: 'Cancelado', valor: Math.abs(num(t.cancelado) ?? 0) },
              ]}
            />
          </>
        );
      }}
    </Bloque>
  );
}

/** Lo pendiente de servir y con qué se cubre (plan de servicio). */
function BloquePendiente({ a }: { a: Ambito360 }) {
  const plan = usePlan();
  const clave = JSON.stringify(a.plan);
  const carga = useCarga(
    () => Promise.all([plan.resumen(consultaPlan(a, 'importe')), plan.resumen(consultaPlan(a, 'unidades'))]),
    [plan, clave],
  );
  return (
    <Bloque titulo="Pendiente de servir: cómo se cubre" fuente="Plan de servicio · cartera pendiente hoy" carga={carga}
      vacio={([imp]) => !imp || !num(imp.pendiente)} ancho="doble">
      {([imp, uds]) => (
        <>
          <div className={estilos.cifras}>
            <Cifra etiqueta="Pendiente" valor={euros(num(imp!.pendiente))} detalle={`${entero(num(uds?.pendiente))} uds`} destacada />
            <Cifra etiqueta="Pedidos" valor={entero(num(imp!.pedidos))} detalle={`${entero(num(imp!.clientes))} clientes`} />
            <Cifra etiqueta="1ª quincena" valor={euros(num(imp!.q1))} detalle="cubierto a tiempo" />
            <Cifra etiqueta="2ª quincena" valor={euros(num(imp!.q2))} />
            <Cifra etiqueta="Más de 30 días" valor={euros(num(imp!.q30))} />
            <Cifra etiqueta="Retrasado" valor={euros(Math.max(0, num(imp!.retrasado) ?? 0))} detalle="tránsito sin fecha útil" />
          </div>
          <BarraApilada formato={(v) => `${entero(v)} uds`} tramos={tramosPendiente({
            picking: num(uds?.picking), asignado: num(uds?.asignado), transito: num(uds?.transito), faltas: num(uds?.faltas),
          })} />
        </>
      )}
    </Bloque>
  );
}

/** Cuándo llega lo que está en tránsito para la cartera. */
function BloqueLlegadas({ a }: { a: Ambito360 }) {
  const plan = usePlan();
  const clave = JSON.stringify(a.plan);
  const carga = useCarga(() => plan.agrupado(consultaPlan(a, 'unidades'), 'disponibilidad', 200), [plan, clave]);
  return (
    <Bloque titulo="En camino para la cartera" fuente="Plan de servicio · tránsito asignado por fecha de disponibilidad" carga={carga}
      vacio={(f) => !llegadasTransito(f, 'Fecha disponibilidad (línea del articulo)').length}>
      {(filas) => {
        const llegadas = llegadasTransito(filas, 'Fecha disponibilidad (línea del articulo)');
        const maximo = Math.max(...llegadas.map((l) => l.transito));
        return (
          <div className={estilos.lista}>
            {llegadas.slice(0, 10).map((l) => (
              <FilaRanking key={l.fecha ?? 'sin'} etiqueta={l.fecha ? fechaCorta(l.fecha) : 'Sin fecha'} detalle={`de ${entero(l.pendiente)} uds pendientes`}
                valor={l.transito} maximo={maximo} cifra={`${entero(l.transito)} uds`} />
            ))}
            {llegadas.length > 10 ? <p className={estilos.nota}>Y {llegadas.length - 10} fechas más.</p> : null}
          </div>
        );
      }}
    </Bloque>
  );
}

/** Los pedidos con más pendiente, con su cliente y fechas. */
function BloquePedidosPendientes({ a }: { a: Ambito360 }) {
  const plan = usePlan();
  const navegar = useNavigate();
  const clave = JSON.stringify(a.plan);
  const carga = useCarga(() => plan.agrupado(consultaPlan(a, 'importe'), 'pedido', 15), [plan, clave]);
  return (
    <Bloque titulo="Pedidos con pendiente" fuente="Plan de servicio · los 15 con más pendiente" carga={carga} vacio={(f) => !f.length} ancho="doble">
      {(filas) => (
        <div className={estilos.tablaMarco}>
          <table className={estilos.tabla}>
            <thead><tr><th>Pedido · cliente</th><th>Entrega</th><th>Fin servicio</th><th>Pendiente</th><th>Picking</th><th>Asignado</th><th>Tránsito</th><th>Faltas</th></tr></thead>
            <tbody>
              {filas.map((f: FilaPlan) => {
                const pedido = String(f['Nº Pedido Ventas'] ?? '');
                return (
                  <tr key={pedido}>
                    <td>
                      <button type="button" className={estilos.enlace} onClick={() => navegar(ruta360('b2b', { tipo: 'pedido', id: pedido, nombre: `Pedido ${pedido}`, detalle: String(f.CardName ?? '') }))}>{pedido}</button>
                      {' '}<span className={estilos.suave}>{String(f.CardName ?? '')}</span>
                    </td>
                    <td>{fechaCorta(f['Fecha Entrega pedido venta'])}</td>
                    <td>{fechaCorta(f['Fecha Fin pedido venta'])}</td>
                    <td><strong>{euros(num(f.pendiente))}</strong></td>
                    <td>{euros(num(f.picking))}</td>
                    <td>{euros(num(f.asignado))}</td>
                    <td>{euros(num(f.transito))}</td>
                    <td>{euros(Math.max(0, num(f.faltas) ?? 0))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Bloque>
  );
}

/** Una fila por temporada: pedido, servido, pendiente, facturado. */
function BloqueTemporadas({ a, md }: { a: Ambito360; md: MetadatosB2B }) {
  const b2b = useB2B();
  const clave = JSON.stringify(a);
  const carga = useCarga(() => b2b.tabla(vista(a, md, { agrupar: T_SEASON })), [b2b, clave]);
  const orden = new Map(md.temporadas.map((t, i) => [t.nombre, i]));
  return (
    <Bloque titulo="Por temporada" fuente="B2BSalesOrder · servicio por temporada" carga={carga} vacio={(f) => !f.some((x) => num(x.original))} ancho="doble">
      {(filas) => (
        <div className={estilos.tablaMarco}>
          <table className={estilos.tabla}>
            <thead><tr><th>Temporada</th><th>Pedido final</th><th>Cancelado</th><th>Servido</th><th>% servido</th><th>Pendiente</th><th>Facturado</th><th>Abonos abiertos</th></tr></thead>
            <tbody>
              {[...filas].filter((f) => num(f.original))
                .sort((x, y) => (orden.get(String(x.Name)) ?? 99) - (orden.get(String(y.Name)) ?? 99))
                .slice(0, 8)
                .map((f) => (
                  <tr key={String(f.Name)}>
                    <td>{String(f.Name ?? '—')}</td>
                    <td><strong>{euros(num(f.final))}</strong></td>
                    <td>{euros(num(f.cancelado))}</td>
                    <td>{euros(num(f.servido))}</td>
                    <td>{pct(num(f.servidoPct))}</td>
                    <td>{euros(num(f.pendienteServir))}</td>
                    <td>{euros(num(f.facturado))}</td>
                    <td>{euros(num(f.notasDevol))}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </Bloque>
  );
}

/** Los clientes o agentes con más pedido (servicio por temporada agrupado). */
function BloqueTop({ a, md, campo, titulo, tipo }: { a: Ambito360; md: MetadatosB2B; campo: CampoModelo | null; titulo: string; tipo: 'cliente' | 'agente' }) {
  const b2b = useB2B();
  const navegar = useNavigate();
  const clave = JSON.stringify(a);
  const carga = useCarga(campo ? () => b2b.tabla(vista(a, md, { agrupar: campo })) : null, [b2b, clave, campo?.columna]);
  return (
    <Bloque titulo={titulo} fuente="B2BSalesOrder · pedido final, todas las temporadas" carga={campo ? carga : { datos: null, error: 'El modelo no tiene este campo.' }}
      vacio={(f) => !f.some((x) => num(x.final))}>
      {(filas) => {
        const top = primeros(filas.filter((f) => num(f.final)), (f) => num(f.final), 10);
        const maximo = num(top[0]?.final) ?? 0;
        return (
          <div className={estilos.lista}>
            {top.map((f) => {
              const nombre = String(f[campo!.columna] ?? '');
              return (
                <FilaRanking key={nombre} etiqueta={nombre} detalle={`servido ${pct(num(f.servidoPct))} · pendiente ${euros(num(f.pendienteServir))}`}
                  valor={num(f.final) ?? 0} maximo={maximo} cifra={euros(num(f.final))}
                  alPulsar={() => navegar(ruta360('b2b', { tipo, id: nombre }))} />
              );
            })}
            <p className={estilos.nota}>{filas.filter((f) => num(f.final)).length} en total. Pulsa uno para abrir su vista 360.</p>
          </div>
        );
      }}
    </Bloque>
  );
}

/** Los artículos más pedidos (ranking de producto), últimos 12 meses. */
function BloqueArticulos({ a, md }: { a: Ambito360; md: MetadatosB2B }) {
  const b2b = useB2B();
  const navegar = useNavigate();
  const clave = JSON.stringify(a);
  const desde = sumarDias(md.fechaMaxima, -364);
  const carga = useCarga(() => b2b.ranking({
    hasta: md.fechaMaxima, desde, temporada: '', niveles: [], orden: 'ventas', porGrupo: 12, limite: 12,
    valores: a.valores, textos: a.textos, muestrario: a.muestrario,
  }), [b2b, clave]);
  return (
    <Bloque titulo="Artículos más pedidos · últimos 12 meses" fuente="B2BSalesOrder · por modelo-color" carga={carga} vacio={(f) => !f.length} ancho="completo">
      {(filas) => (
        <div className={estilos.modelos}>
          {primeros(filas, (f) => num(f.VentaNeta), 12).map((f) => {
            const mc = String(f['Modelo-Color'] ?? '');
            const { referencia } = partirModeloColor(mc);
            return (
              <button key={mc} type="button" className={estilos.modelo} onClick={() => navegar(ruta360('b2b', { tipo: 'modelo', id: referencia, nombre: String(f.Articulo ?? '') || null }))}>
                <Foto src={typeof f.Imagen === 'string' ? f.Imagen : null} alt={String(f.Articulo ?? mc)} />
                <strong>{String(f.Articulo ?? mc)}</strong>
                <span className={estilos.suave}>{mc}</span>
                <span>{euros(num(f.VentaNeta))} · {entero(num(f.Cantidad))} uds</span>
              </button>
            );
          })}
        </div>
      )}
    </Bloque>
  );
}

/** Cancelaciones y devoluciones por motivo, la temporada contra su comparable. */
function BloqueMotivos({ a, md, temporada }: { a: Ambito360; md: MetadatosB2B; temporada: string }) {
  const b2b = useB2B();
  const clave = JSON.stringify(a);
  const pedir = (tipo: TipoMotivo) => {
    const f = { tipo, temporada, valores: a.valores, textos: a.textos, muestrario: a.muestrario, padres: a.padres };
    return Promise.all([b2b.totalMotivos(f), b2b.motivos(f)]);
  };
  const carga = useCarga(temporada ? () => Promise.all([pedir('cancelacion'), pedir('devolucion')]) : null, [b2b, clave, temporada]);
  const t = md.temporadas.find((x) => x.codigo === temporada);
  const comparada = t?.comparar ?? t?.anterior ?? null;
  const lado = (titulo: string, [total, motivos]: [FilaMotivo | null, FilaMotivo[]]) => {
    const actual = Math.abs(num(total?.actual) ?? 0);
    const antes = Math.abs(num(total?.comparada) ?? 0);
    const pedido = num(total?.pedido);
    const top = primeros(motivos.filter((m) => num(m.actual)), (m) => Math.abs(num(m.actual) ?? 0), 5);
    const maximo = Math.abs(num(top[0]?.actual) ?? 0);
    return (
      <div className={estilos.lista}>
        <Cifra etiqueta={titulo} valor={euros(actual)} detalle={`${pedido ? `${pct(actual / Math.abs(pedido))} del pedido · ` : ''}${comparada ?? 'anterior'}: ${euros(antes)}`} evol={evolucion(actual, antes)} inverso />
        {top.map((m) => (
          <FilaRanking key={String(m.motivo)} etiqueta={String(m.motivo ?? 'Sin motivo')} valor={Math.abs(num(m.actual) ?? 0)} maximo={maximo}
            cifra={euros(Math.abs(num(m.actual) ?? 0))} detalle={`${entero(num(m.documentos))} documentos`} />
        ))}
        {!top.length ? <p className={estilos.nota}>Ninguna en {temporada}.</p> : null}
      </div>
    );
  };
  return (
    <Bloque titulo={`Cancelaciones y devoluciones · ${temporada || '—'}`} fuente={`B2BSalesOrder · ${temporada} contra ${comparada ?? 'su comparable'}`} carga={temporada ? carga : { datos: null, error: 'Sin temporada para comparar.' }} ancho="doble">
      {([cancel, devol]) => (
        <div className={estilos.periodos}>
          {lado('Cancelado', cancel)}
          {lado('Devuelto (abonos)', devol)}
        </div>
      )}
    </Bloque>
  );
}

/**
 * El artículo por color: pedido, pendiente de servir, stock libre en los
 * centrales de multimarca, en camino y compras al proveedor sin entrada.
 */
function BloqueColores({ referencia, a, md }: { referencia: string; a: Ambito360; md: MetadatosB2B }) {
  const b2b = useB2B();
  const plan = usePlan();
  const stock = useStock();
  const api = useCliente360();
  const { md: mdStock, error: errorStock } = useMetadatosStock();
  const listo = Boolean(mdStock);
  const carga = useCarga(async () => {
    const colores = await b2b.ranking({
      hasta: md.fechaMaxima, temporada: '', niveles: [], orden: 'ventas', porGrupo: 100, limite: 100,
      valores: [], textos: a.textos, muestrario: a.muestrario,
    });
    const pares = colores.map((f) => partirModeloColor(String(f['Modelo-Color'] ?? ''))).filter((p) => p.color).map((p) => [p.referencia, p.color] as [string, string]);
    const perfil = mdStock!.perfiles.find((p) => p.clave === 'b2b');
    const todos = mdStock!.perfiles.find((p) => p.clave === 'logistica')?.almacenes ?? [];
    const propios = perfil?.almacenes ?? [];
    const otros = todos.filter((c) => !propios.includes(c) && c.endsWith('L'));
    const [pendiente, cobertura, abiertas] = await Promise.all([
      plan.agrupado(consultaPlan(a, 'unidades'), 'modeloColor', 100).catch(() => null),
      pares.length && propios.length ? stock.cobertura(pares.slice(0, 200), propios, otros).catch(() => null) : Promise.resolve([]),
      api.comprasAbiertasModelo(referencia).catch(() => null),
    ]);
    return { colores, pendiente, cobertura, abiertas, canales: perfil?.canales ?? [] };
  }, [b2b, plan, stock, api, referencia, listo]);
  const combinada = errorStock ? { datos: null, error: errorStock } : listo ? carga : { datos: null, error: null };
  return (
    <Bloque titulo="Por color: vendido, pendiente, stock y en camino" fuente="B2BSalesOrder · Plan de servicio · Stock (centrales multimarca) · Compras" carga={combinada}
      vacio={(d) => !d.colores.length} ancho="completo">
      {({ colores, pendiente, cobertura, abiertas }) => {
        const pend = new Map((pendiente ?? []).map((f) => [codigoColorPlan(String(f.Color ?? '')), f]));
        const cob = new Map((cobertura ?? []).map((f) => [f.k, f]));
        const abi = new Map((abiertas ?? []).map((f) => [f.Codigo_de_color ?? '', f]));
        return (
          <>
            <div className={estilos.tablaMarco}>
              <table className={estilos.tabla}>
                <thead>
                  <tr>
                    <th>Color</th><th>Pedido</th><th>Uds pedidas</th><th>Pendiente uds</th><th>Faltas</th>
                    <th>Libre central</th><th>Comprometido</th><th>En camino</th><th>Camino libre</th><th>Libre otros canales</th><th>Compra sin entrada</th>
                  </tr>
                </thead>
                <tbody>
                  {colores.map((f: FilaResultado) => {
                    const mc = String(f['Modelo-Color'] ?? '');
                    const { color } = partirModeloColor(mc);
                    const p = pend.get(color);
                    const c = cob.get(color);
                    const o = abi.get(color);
                    return (
                      <tr key={mc}>
                        <td>
                          <span className={estilos.celdaModelo}>
                            <Foto src={typeof f.Imagen === 'string' ? f.Imagen : null} alt={mc} />
                            <span className={estilos.celdaTexto}><strong>{c?.descripcionColor ?? color}</strong><span>{mc}</span></span>
                          </span>
                        </td>
                        <td>{euros(num(f.VentaNeta))}</td>
                        <td>{entero(num(f.Cantidad))}</td>
                        <td><strong>{p ? entero(num(p.pendiente)) : '—'}</strong></td>
                        <td>{p ? entero(Math.max(0, num(p.faltas) ?? 0)) : '—'}</td>
                        <td>{c ? entero(c.libre) : '—'}</td>
                        <td>{c ? entero(c.comprometido) : '—'}</td>
                        <td>{c ? entero(c.enCamino) : '—'}</td>
                        <td>{c ? entero(c.caminoLibre) : '—'}</td>
                        <td>{c ? entero(c.libreOtros) : '—'}</td>
                        <td>{o ? <>{entero(o.sinEntrada)} <span className={estilos.suave}>{o.previstaDesde ? fechaCorta(o.previstaDesde) : 'sin fecha'}</span></> : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className={estilos.nota}>
              Stock de los almacenes centrales de multimarca (B2B, Palacio de Hierro, Cimaco): libre = físico − comprometido;
              en camino = en sus tránsitos; «libre otros canales» = lo libre en el resto de centrales (traspasable).
              {pendiente === null ? ' No se pudo leer el plan de servicio.' : ''}{cobertura === null ? ' No se pudo leer el stock.' : ''}{abiertas === null ? ' No se pudieron leer las compras.' : ''}
            </p>
          </>
        );
      }}
    </Bloque>
  );
}

// ----------------------------------------------------------- artículo, etc.

function Entidad360({ sel, md }: { sel: Seleccion360; md: MetadatosB2B }) {
  const ambito = useMemo(() => ambitoDe(sel, md), [sel, md]);
  const api = useCliente360();
  const { cambiar, filtros } = useFiltrosB2B();
  const { cambiar: cambiarPlan, cambiarValores: cambiarValoresPlan } = useFiltrosPlan();
  const { md: mdStock, error: errorStock } = useMetadatosStock();
  const esModelo = sel.tipo === 'modelo';
  const ficha = useCarga(esModelo ? () => api.fichaModelo(sel.id) : null, [api, sel.id]);
  const stock = useCarga(esModelo ? () => api.stockModelo(sel.id) : null, [api, sel.id]);
  const compras = useCarga(esModelo ? () => Promise.all([api.comprasModelo(sel.id), api.comprasAbiertasModelo(sel.id)]) : null, [api, sel.id]);
  const porColor = useMemo(() => new Map((ficha.datos ?? []).map((f) => [f['Modelo-Color'], f])), [ficha.datos]);

  if (typeof ambito === 'string') return <p className={estilos.error} role="alert">{ambito}</p>;
  const primera = ficha.datos?.[0];
  // Temporada para cancelaciones y devoluciones: la del artículo; si no, la actual.
  const temporadaDetalle = sel.detalle?.split('·')[0]?.trim() ?? '';
  const temporada = (esModelo && (primera?.temporada || temporadaDetalle)) || md.temporadaActual;
  const temporadaValida = md.temporadas.some((t) => t.codigo === temporada) ? temporada : md.temporadaActual;
  const titulo = esModelo ? (primera?.descripcion ?? sel.nombre ?? sel.id) : (sel.nombre ?? sel.id);
  const conTemporada = esModelo && md.temporadas.some((t) => t.codigo === temporada) ? { temporada } : {};

  const enlaces = sel.tipo === 'modelo' ? (
    <>
      <EnlaceInforme a="/b2b/servicio" alAbrir={() => cambiar({ modeloColor: filtroModeloColor(sel.id), ...conTemporada })}>Servicio por temporada</EnlaceInforme>
      <EnlaceInforme a="/b2b/ranking-productos" alAbrir={() => cambiar({ modeloColor: filtroModeloColor(sel.id), ...conTemporada })}>Ranking de producto</EnlaceInforme>
      <EnlaceInforme a="/b2b/plan-servicio?vista=material" alAbrir={() => cambiarPlan({ buscar: sel.id, temporada: '' })}>Plan de servicio y material</EnlaceInforme>
      <EnlaceInforme a="/b2b/cancelaciones-devoluciones" alAbrir={() => cambiar({ modeloColor: filtroModeloColor(sel.id), ...conTemporada })}>Cancelaciones y devoluciones</EnlaceInforme>
      <EnlaceInforme a="/stock/centrales/b2b">Stock y compras multimarca</EnlaceInforme>
    </>
  ) : sel.tipo === 'cliente' ? (
    <>
      <EnlaceInforme a="/b2b/servicio" alAbrir={() => cambiar({ cliente: sel.id })}>Servicio por temporada</EnlaceInforme>
      <EnlaceInforme a="/b2b/facturado-abierto" alAbrir={() => cambiar({ cliente: sel.id })}>Facturado y abierto</EnlaceInforme>
      <EnlaceInforme a="/b2b/plan-servicio" alAbrir={() => cambiarPlan({ buscar: sel.codigo ?? sel.id, temporada: '' })}>Plan de servicio</EnlaceInforme>
      <EnlaceInforme a="/b2b/cancelaciones-devoluciones" alAbrir={() => cambiar({ cliente: sel.id })}>Cancelaciones y devoluciones</EnlaceInforme>
    </>
  ) : (
    <>
      <EnlaceInforme a="/b2b/analisis-temporada" alAbrir={() => cambiar({ valores: { ...filtros.valores, agente: [sel.id] } })}>Análisis temporada</EnlaceInforme>
      <EnlaceInforme a="/b2b/servicio" alAbrir={() => cambiar({ valores: { ...filtros.valores, agente: [sel.id] } })}>Servicio por temporada</EnlaceInforme>
      <EnlaceInforme a="/b2b/plan-servicio" alAbrir={() => { cambiarPlan({ temporada: '' }); cambiarValoresPlan('representante', [sel.id]); }}>Plan de servicio</EnlaceInforme>
    </>
  );

  return (
    <>
      <Cabecera360
        ambito="B2B · Multimarca"
        tipo={ETIQUETAS_TIPO[sel.tipo].singular}
        foto={esModelo ? <Foto src={primera?.imagen} alt={titulo} grande /> : undefined}
        titulo={titulo}
        subtitulo={esModelo
          ? <>Referencia <strong>{sel.id}</strong>{ficha.datos ? ` · ${ficha.datos.length} ${ficha.datos.length === 1 ? 'color' : 'colores'}` : ''}</>
          : [sel.codigo, sel.detalle].filter(Boolean).join(' · ') || undefined}
        chips={esModelo && primera ? (
          <>
            {primera.temporada ? <Chip>Temporada <strong>{primera.temporada}</strong></Chip> : null}
            {primera.familia ? <Chip>{primera.familia}</Chip> : null}
            {primera.categoria ? <Chip>{primera.categoria}</Chip> : null}
            {primera.marca ? <Chip>{primera.marca}</Chip> : null}
            {primera.proveedor ? <Chip titulo="Proveedor">{primera.proveedor}</Chip> : null}
          </>
        ) : null}
        enlaces={enlaces}
      />

      <div className={estilos.rejilla}>
        <BloqueCiclo a={ambito} md={md} tipo={sel.tipo} />
        <BloquePendiente a={ambito} />
        <BloqueLlegadas a={ambito} />
        {esModelo ? <BloqueColores referencia={sel.id} a={ambito} md={md} /> : null}
        <BloquePedidosPendientes a={ambito} />
        {esModelo ? <BloqueComprasModelo carga={compras} fichas={porColor} /> : null}
        <BloqueTemporadas a={ambito} md={md} />
        {sel.tipo !== 'cliente' ? <BloqueTop a={ambito} md={md} campo={md.filtrosModelo.cliente} titulo={sel.tipo === 'agente' ? 'Sus clientes' : 'Clientes que más lo piden'} tipo="cliente" /> : null}
        {sel.tipo !== 'agente' ? <BloqueTop a={ambito} md={md} campo={md.filtrosModelo.agente} titulo={sel.tipo === 'cliente' ? 'Agente' : 'Agentes que más lo venden'} tipo="agente" /> : null}
        <BloqueMotivos a={ambito} md={md} temporada={temporadaValida} />
        {esModelo ? <BloqueStockModelo referencia={sel.id} mdStock={mdStock} errorStock={errorStock} carga={stock} titulo="Stock en toda la red" /> : <BloqueArticulos a={ambito} md={md} />}
      </div>
    </>
  );
}

// ------------------------------------------------------------------- pedido

function Pedido360({ sel, md }: { sel: Seleccion360; md: MetadatosB2B }) {
  const b2b = useB2B();
  const navegar = useNavigate();
  const { cambiar: cambiarPlan } = useFiltrosPlan();
  const ambito = useMemo(() => ambitoDe(sel, md), [sel, md]);
  const lineas = useCarga(() => b2b.lineasPedido(sel.id), [b2b, sel.id]);
  if (typeof ambito === 'string') return <p className={estilos.error} role="alert">{ambito}</p>;
  const cabecera = lineas.datos?.[0];
  return (
    <>
      <Cabecera360
        ambito="B2B · Multimarca"
        tipo={ETIQUETAS_TIPO.pedido.singular}
        titulo={`Pedido ${sel.id}`}
        subtitulo={cabecera ? <>
          <button type="button" className={estilos.enlace} onClick={() => navegar(ruta360('b2b', { tipo: 'cliente', id: cabecera.cliente ?? '', codigo: cabecera.codigoCliente }))}>{cabecera.cliente}</button>
          {` · ${cabecera.codigoCliente ?? ''}`}
        </> : sel.detalle}
        chips={cabecera ? (
          <>
            <Chip>Temporada <strong>{cabecera.temporada}</strong></Chip>
            <Chip>Fecha <strong>{fechaCorta(cabecera.fecha)}</strong></Chip>
            <Chip>Entrega <strong>{fechaCorta(cabecera.entrega)}</strong></Chip>
            <Chip>{cabecera.estadoPedido === 'O' ? 'Abierto' : cabecera.estadoPedido === 'C' ? 'Cerrado' : cabecera.estadoPedido}</Chip>
            {cabecera.almacen ? <Chip>Almacén {cabecera.almacen}</Chip> : null}
          </>
        ) : null}
        enlaces={<EnlaceInforme a="/b2b/plan-servicio" alAbrir={() => cambiarPlan({ buscar: sel.id, temporada: '' })}>Plan de servicio del pedido</EnlaceInforme>}
      />
      <div className={estilos.rejilla}>
        <BloqueCiclo a={ambito} md={md} tipo="pedido" />
        <BloquePendiente a={ambito} />
        <BloqueLlegadas a={ambito} />
        <Bloque titulo="Líneas del pedido" fuente="B2BSalesOrder · con su estado en el plan de servicio" carga={lineas} vacio={(l) => !l.length} ancho="completo">
          {(filas: LineaPedidoB2B[]) => (
            <div className={estilos.tablaMarco}>
              <table className={estilos.tabla}>
                <thead><tr><th>Artículo</th><th>Color · talla</th><th>Uds</th><th>Pendiente</th><th>Picking</th><th>Asignado</th><th>Tránsito</th><th>Disponible</th><th>Importe</th><th>Estado</th></tr></thead>
                <tbody>
                  {filas.map((l) => (
                    <tr key={l.linea}>
                      <td>
                        <button type="button" className={estilos.enlace} onClick={() => l.modelo && navegar(ruta360('b2b', { tipo: 'modelo', id: l.modelo, nombre: l.descripcion }))}>{l.modelo}</button>
                        {' '}<span className={estilos.suave}>{l.descripcion}</span>
                      </td>
                      <td>{[l.color, l.talla].filter(Boolean).join(' · ')}</td>
                      <td>{entero(l.unidades)}</td>
                      <td><strong>{entero(l.pendiente)}</strong></td>
                      <td>{entero(l.picking)}</td>
                      <td>{entero(l.asignado)}</td>
                      <td>{entero(l.transito)}</td>
                      <td>{l.transito ? fechaCorta(l.disponible) : '—'}</td>
                      <td>{euros(l.importe)}</td>
                      <td>{l.anulada === 'Y' ? 'Anulada' : l.incidencia === 'Y' ? 'Incidencia' : l.estadoLinea === 'C' ? 'Cerrada' : 'Abierta'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>{filas.length} líneas</td><td />
                    <td>{entero(filas.reduce((s, l) => s + (l.unidades ?? 0), 0))}</td>
                    <td>{entero(filas.reduce((s, l) => s + (l.pendiente ?? 0), 0))}</td>
                    <td>{entero(filas.reduce((s, l) => s + (l.picking ?? 0), 0))}</td>
                    <td>{entero(filas.reduce((s, l) => s + (l.asignado ?? 0), 0))}</td>
                    <td>{entero(filas.reduce((s, l) => s + (l.transito ?? 0), 0))}</td>
                    <td />
                    <td>{euros(filas.reduce((s, l) => s + (l.importe ?? 0), 0))}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Bloque>
      </div>
    </>
  );
}

