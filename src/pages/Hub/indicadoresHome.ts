/*
 * Los indicadores de las tarjetas de la home: para cada panel del catálogo, la
 * consulta más barata que da sus cifras clave con los filtros de arranque del
 * propio panel, y cómo se leen.
 *
 * Las tarjetas de un mismo modelo comparten metadatos y, cuando piden lo mismo,
 * la misma petición (`una`): la home lanza unas quince consultas, cacheadas en
 * la API hasta el siguiente refresco del modelo. Un panel sin función aquí
 * sale sin cifras (solo su pregunta).
 */
import { FILTROS_PLAN_INICIALES, consultaPlan } from '../../ReportsPBI/B2B/PlanServicio/filtrosPlan';
import type { ClientePlan } from '../../ReportsPBI/B2B/PlanServicio/clientePlan';
import { FILTROS_B2B_INICIALES, fechaCorte, finDeMes, temporadaVista } from '../../ReportsPBI/B2B/filtrosB2B';
import type { ClienteB2B, FiltrosVistaB2B } from '../../ReportsPBI/B2B/clienteB2B';
import { MESES_CORTOS, hastaFacturacion, partes } from '../../ReportsPBI/B2B/Documentos/facturacion';
import { FILTROS_COMPRAS_INICIALES, consultaCompras } from '../../ReportsPBI/Compras/filtrosCompras';
import type { ClienteCompras } from '../../ReportsPBI/Compras/clienteCompras';
import type { ClienteFinanzas, FilaCuenta, MetadatosFinanzas } from '../../ReportsPBI/Finanzas/clienteFinanzas';
import { fechaComparar, montarBalance, buscar } from '../../ReportsPBI/Finanzas/balanceFinanzas';
import { margenesDe, montarCuenta, rangoPeriodo } from '../../ReportsPBI/Finanzas/cuentaFinanzas';
import { FILTROS_RETAIL_INICIALES, filtrosModelo, nivelesActivos, rangoFechas } from '../../ReportsPBI/SgiRetail/filtrosRetail';
import { desplazarFechaAnios, diferenciaTemporadas } from '../../ReportsPBI/SgiRetail/fechasRetail';
import { temporadaAnterior, type ClienteSgiRetail, type FilaResultado, type FiltrosPanel, type MetadatosDesempeno } from '../../ReportsPBI/SgiRetail/sgiretailDashboard';
import { FILTROS_TRANSPORT_INICIALES, consultaTransport } from '../../ReportsPBI/Transport/filtrosTransport';
import type { ClienteTransport } from '../../ReportsPBI/Transport/clienteTransport';
import { CRITERIOS, horas, nivelDe, tramo, ventanaAlmacen } from '../../ReportsPBI/Transport/cicloTransport';
import type { ClienteStock } from '../../ReportsPBI/Stock/clienteStock';
import { cociente, disponible, edadTemporada } from '../../ReportsPBI/Stock/analisisStock';
import { almacenesDePerfil, disponibleDe, faltaDe, matrizCentral } from '../../ReportsPBI/Stock/centralesStock';
import type { PerfilStock } from '../../ReportsPBI/Stock/clienteStock';

export type Tono = 'bueno' | 'malo' | null;
export type Indicador = { etiqueta: string; valor: string; delta?: { texto: string; tono: Tono }; detalle?: string };
export type ResumenTarjeta = { principal: Indicador; otros: Indicador[]; contexto?: string };

export type ClientesHome = {
  retail: ClienteSgiRetail;
  b2b: ClienteB2B;
  plan: ClientePlan;
  transport: ClienteTransport;
  compras: ClienteCompras;
  finanzas: ClienteFinanzas;
  stock: ClienteStock;
};

// ------------------------------------------------------------------ formato

const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const UNO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function eurosHome(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e6) return `${UNO.format(v / 1e6)} M€`;
  if (a >= 1e4) return `${ENTERO.format(v / 1e3)} k€`;
  return `${ENTERO.format(v)} €`;
}

export function enteroHome(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : ENTERO.format(v);
}

export function pctHome(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : `${UNO.format(v * 100)} %`;
}

/** Variación relativa como delta: «▲ 3,9 %». `alReves`: subir es malo. */
export function deltaPct(v: number | null | undefined, alReves = false): Indicador['delta'] {
  if (v === null || v === undefined || !Number.isFinite(v)) return undefined;
  const bueno = alReves ? v <= 0 : v >= 0;
  return { texto: `${v >= 0 ? '▲' : '▼'} ${UNO.format(Math.abs(v) * 100)} %`, tono: bueno ? 'bueno' : 'malo' };
}

/** Diferencia en puntos: «▲ 1,2 p. p.». */
export function deltaPuntos(actual: number | null, anterior: number | null, alReves = false): Indicador['delta'] {
  if (actual === null || anterior === null) return undefined;
  const d = actual - anterior;
  const bueno = alReves ? d <= 0 : d >= 0;
  return { texto: `${d >= 0 ? '▲' : '▼'} ${UNO.format(Math.abs(d) * 100)} p. p.`, tono: bueno ? 'bueno' : 'malo' };
}

export function relativa(actual: number | null | undefined, anterior: number | null | undefined): number | null {
  if (actual === null || actual === undefined || !anterior) return null;
  return (actual - anterior) / Math.abs(anterior);
}

function fechaCorta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a?.slice(2)}`;
}

/** Envíos con seguimiento válido sobre todos, sumando transportistas. */
function relativaSeguimiento(filas: Array<{ envios: number | null; operativos: number | null }>): number | null {
  const envios = filas.reduce((s, f) => s + (f.envios ?? 0), 0);
  return envios ? filas.reduce((s, f) => s + (f.operativos ?? 0), 0) / envios : null;
}

function abs(v: number | null): number | null {
  return v === null ? null : Math.abs(v);
}

function num(fila: Record<string, unknown> | null | undefined, clave: string): number | null {
  const v = fila?.[clave];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// ------------------------------------------------------------- caché corta

const VIGENCIA_MS = 5 * 60_000;
const cache = new Map<string, { hasta: number; promesa: Promise<unknown> }>();

/** Una sola petición por clave durante unos minutos (y si falla, se olvida). */
export function una<T>(clave: string, pedir: () => Promise<T>): Promise<T> {
  const ahora = Date.now();
  const hit = cache.get(clave);
  if (hit && hit.hasta > ahora) return hit.promesa as Promise<T>;
  const promesa = pedir().catch((e: unknown) => {
    cache.delete(clave);
    throw e;
  });
  cache.set(clave, { hasta: ahora + VIGENCIA_MS, promesa });
  return promesa;
}

export function olvidarIndicadores(): void {
  cache.clear();
}

// ------------------------------------------------------------------ retail

const mdRetail = (c: ClientesHome) => una('retail:md', () => c.retail.metadatos());

function consultaRetail(md: MetadatosDesempeno, extra: Partial<FiltrosPanel> = {}): FiltrosPanel | null {
  const [principal, secundario, terciario] = nivelesActivos(FILTROS_RETAIL_INICIALES, md);
  if (!principal) return null;
  return {
    ...rangoFechas(FILTROS_RETAIL_INICIALES, md),
    periodo: FILTROS_RETAIL_INICIALES.periodo,
    principal,
    secundario,
    terciario,
    ...filtrosModelo(FILTROS_RETAIL_INICIALES, md),
    ...extra,
  };
}

async function kpisRetail(c: ClientesHome, clave: string, consulta: FiltrosPanel | null): Promise<FilaResultado | null> {
  if (!consulta) throw new Error('sin niveles en el modelo de retail');
  return (await una(`retail:kpis:${clave}:${JSON.stringify(consulta)}`, () => c.retail.kpis(consulta)))[0] ?? null;
}

// --------------------------------------------------------------------- b2b

const mdB2B = (c: ClientesHome) => una('b2b:md', () => c.b2b.metadatos());

async function totalesB2B(c: ClientesHome, vista: FiltrosVistaB2B['vista']) {
  const md = await mdB2B(c);
  const f: FiltrosVistaB2B = {
    vista,
    temporada: temporadaVista(FILTROS_B2B_INICIALES, md, vista),
    hasta: fechaCorte(FILTROS_B2B_INICIALES, md),
    agrupar: null,
    padres: [],
    valores: [],
    textos: [],
    muestrario: 'sin',
    ...(vista === 'prevision' ? { servicioHasta: finDeMes() } : {}),
  };
  return { md, f, fila: await una(`b2b:totales:${vista}`, () => c.b2b.totales(f)) };
}

const baseB2B = async (c: ClientesHome) => {
  const md = await mdB2B(c);
  return { md, base: { temporada: md.temporadaActual, valores: [], textos: [], muestrario: 'sin' as const } };
};

// ---------------------------------------------------------------- finanzas

const mdFinanzas = (c: ClientesHome) => una('fin:md', () => c.finanzas.metadatos());

async function pygAnio(c: ClientesHome): Promise<{ md: MetadatosFinanzas; filas: FilaCuenta[] }> {
  const md = await mdFinanzas(c);
  const rango = rangoPeriodo('anio', md.fechaMaxima);
  const filas = await una('fin:pyg:anio', () => c.finanzas.secciones({ estado: 'pyg', ...rango, filtros: {} }));
  return { md, filas };
}

// ------------------------------------------------------------- por panel

const mdStock = (c: ClientesHome) => una('stock:md', () => c.stock.metadatos());

async function stockCentral(c: ClientesHome, perfil: PerfilStock): Promise<ResumenTarjeta> {
  const md = await mdStock(c);
  const almacen = almacenesDePerfil(md, perfil).map((a) => a.codigo);
  const filas = await una(`stock:central:${perfil}`, () => c.stock.agrupado({ filtros: { almacen } }, ['almacen']));
  const t = matrizCentral(filas, md).total;
  const falta = faltaDe(t.total);
  return {
    principal: { etiqueta: 'Disponible en almacén', valor: enteroHome(disponibleDe(t.total)) },
    otros: [
      { etiqueta: 'Comprometido', valor: enteroHome(t.total.comprometido), detalle: falta ? `${enteroHome(falta)} sin físico` : undefined },
      { etiqueta: 'En camino', valor: enteroHome(t.enCamino.fisico) },
    ],
    contexto: 'RMT y DC · foto actual',
  };
}

export const INDICADORES: Record<string, (c: ClientesHome) => Promise<ResumenTarjeta>> = {
  'retail-desempeno': async (c) => {
    const md = await mdRetail(c);
    const k = await kpisRetail(c, 'anio', consultaRetail(md));
    const venta = num(k, 'VentaNeta');
    const objetivo = num(k, 'Objetivo');
    return {
      principal: { etiqueta: 'Venta neta del año', valor: eurosHome(venta), delta: deltaPct(num(k, 'VentasEvolucionAnio') ?? num(k, 'VentasEvolucion')) },
      otros: [
        { etiqueta: 'Objetivo cumplido', valor: objetivo && venta !== null ? pctHome(venta / objetivo) : '—' },
        { etiqueta: 'Ticket medio', valor: eurosHome(num(k, 'TicketMedio')), delta: deltaPct(num(k, 'TicketMedioEvolucionAnio')) },
      ],
      contexto: `1 ene – ${fechaCorta(md.fechaMaxima)}`,
    };
  },
  'retail-movil': async (c) => {
    const md = await mdRetail(c);
    const canal = md.filtrosModelo.canal;
    if (!canal) throw new Error('sin canal');
    const consulta: FiltrosPanel = { desde: md.fechaMaxima, hasta: md.fechaMaxima, periodo: 'Día', categoria: 'Todas', principal: canal, secundario: null, dimensionesFiltradas: [] };
    const k = await kpisRetail(c, 'dia', consulta);
    const venta = num(k, 'VentaNeta');
    const aa = num(k, 'VentaAA');
    const objetivo = num(k, 'Objetivo');
    return {
      principal: { etiqueta: 'Venta del día', valor: eurosHome(venta), delta: deltaPct(num(k, 'VentasEvolucion') ?? relativa(venta, aa)) },
      otros: [
        { etiqueta: 'Tickets', valor: enteroHome(num(k, 'Tickets')) },
        { etiqueta: 'Objetivo del día', valor: objetivo && venta !== null ? pctHome(venta / objetivo) : '—' },
      ],
      contexto: fechaCorta(md.fechaMaxima),
    };
  },
  // Ranking de productos: la temporada en curso frente a la anterior en el mismo tramo del año.
  'retail-catalogo': async (c) => {
    const md = await mdRetail(c);
    const a = md.temporadaActual || md.temporadas[0] || '';
    const b = temporadaAnterior(md.temporadas, a);
    const base = consultaRetail(md, { temporada: a });
    const salto = diferenciaTemporadas(a, b);
    const otra = base ? { ...base, temporada: b, desde: desplazarFechaAnios(base.desde, salto), hasta: desplazarFechaAnios(base.hasta, salto) } : null;
    const [ka, kb] = await Promise.all([kpisRetail(c, `temp:${a}`, base), kpisRetail(c, `temp:${b}:desplazada`, otra)]);
    return {
      principal: { etiqueta: `Venta de ${a}`, valor: eurosHome(num(ka, 'VentaNeta')), delta: deltaPct(relativa(num(ka, 'VentaNeta'), num(kb, 'VentaNeta'))) },
      otros: [
        { etiqueta: 'Unidades', valor: enteroHome(num(ka, 'Cantidad')), delta: deltaPct(relativa(num(ka, 'Cantidad'), num(kb, 'Cantidad'))) },
        { etiqueta: `Venta de ${b}`, valor: eurosHome(num(kb, 'VentaNeta')), detalle: 'mismo tramo del año' },
      ],
      contexto: `${a} frente a ${b} · hasta ${fechaCorta(md.fechaMaxima)}`,
    };
  },

  'b2b-temporada': async (c) => {
    const { f, fila } = await totalesB2B(c, 'temporada');
    return {
      principal: { etiqueta: 'Pedido de la campaña', valor: eurosHome(num(fila, 'ventas')), delta: deltaPct(num(fila, 'evolPct')) },
      otros: [
        { etiqueta: 'Campaña anterior', valor: eurosHome(num(fila, 'anterior')) },
        { etiqueta: 'Diferencia', valor: eurosHome(num(fila, 'evol')) },
      ],
      contexto: `Temporada ${f.temporada}`,
    };
  },
  'b2b-servicio': async (c) => {
    const { f, fila } = await totalesB2B(c, 'servicio');
    return {
      principal: { etiqueta: 'Pedido final', valor: eurosHome(num(fila, 'final')) },
      otros: [
        { etiqueta: 'Cancelado', valor: pctHome(abs(num(fila, 'canceladoPct'))), delta: num(fila, 'canceladoPct') !== null ? { texto: eurosHome(abs(num(fila, 'cancelado'))), tono: null } : undefined },
        { etiqueta: 'Pedido original', valor: eurosHome(num(fila, 'original')) },
      ],
      contexto: `Temporada ${f.temporada}`,
    };
  },
  'b2b-prevision': async (c) => {
    const { fila } = await totalesB2B(c, 'prevision');
    const mes = fila.t_mes;
    return {
      principal: { etiqueta: 'Cierre previsto del mes', valor: eurosHome(num(fila, 't_cierre')) },
      otros: [
        { etiqueta: 'Facturado', valor: eurosHome(num(fila, 't_facturadoMes')) },
        { etiqueta: 'Avance', valor: pctHome(num(fila, 't_avance')) },
      ],
      contexto: typeof mes === 'string' && mes ? mes : 'Mes en curso',
    };
  },
  'b2b-documentos': async (c) => {
    // Por calendario: el neto del mes en curso frente a las mismas fechas del año anterior y lo abierto hoy.
    const md = await mdB2B(c);
    const hasta = hastaFacturacion('', md.fechaMaxima);
    const r = await una('b2b:facturacion', () => c.b2b.resumenFacturacion({ hasta, temporada: '', valores: [], textos: [], muestrario: 'sin' }));
    const { mes, dia } = partes(hasta);
    return {
      principal: { etiqueta: 'Facturado neto del mes', valor: eurosHome(num(r, 'netoMes')), delta: deltaPct(relativa(num(r, 'netoMes'), num(r, 'netoMesAnt'))) },
      otros: [
        { etiqueta: 'Sin cobrar', valor: eurosHome(num(r, 'abiertas')) },
        { etiqueta: 'Vencido', valor: eurosHome(num(r, 'vencidas')), delta: num(r, 'vencidas') ? { texto: 'por cobrar', tono: 'malo' } : undefined },
      ],
      contexto: `Mes en curso · a ${dia} ${MESES_CORTOS[mes - 1] ?? ''}`,
    };
  },
  'b2b-motivos': async (c) => {
    const { md, base } = await baseB2B(c);
    const [cn, dv] = await Promise.all([
      una('b2b:motivos:c', () => c.b2b.totalMotivos({ ...base, tipo: 'cancelacion' })),
      una('b2b:motivos:d', () => c.b2b.totalMotivos({ ...base, tipo: 'devolucion' })),
    ]);
    const pedido = cn?.pedido ?? dv?.pedido ?? null;
    const pedidoAnt = cn?.pedidoComparada ?? dv?.pedidoComparada ?? null;
    // Cancelado y devuelto llegan en negativo (restan del pedido): aquí, en positivo.
    const cuota = (v: number | null | undefined, p: number | null) => (v !== null && v !== undefined && p ? Math.abs(v / p) : null);
    return {
      principal: { etiqueta: 'Cancelado', valor: pctHome(cuota(cn?.actual, pedido)), delta: deltaPuntos(cuota(cn?.actual, pedido), cuota(cn?.comparada, pedidoAnt), true), detalle: `${eurosHome(abs(cn?.actual ?? null))} del pedido` },
      otros: [
        { etiqueta: 'Devuelto', valor: pctHome(cuota(dv?.actual, pedido)), delta: deltaPuntos(cuota(dv?.actual, pedido), cuota(dv?.comparada, pedidoAnt), true) },
        { etiqueta: 'Abonos', valor: enteroHome(dv?.documentos) },
      ],
      contexto: `Temporada ${md.temporadaActual} · sobre el pedido`,
    };
  },
  'b2b-ranking': async (c) => {
    const md = await mdB2B(c);
    const filas = await una('b2b:ranking:top', () => c.b2b.ranking({
      hasta: fechaCorte(FILTROS_B2B_INICIALES, md),
      temporada: md.temporadaActual,
      niveles: [],
      orden: 'ventas',
      porGrupo: 3,
      limite: 3,
      valores: [],
      textos: [],
      muestrario: 'sin',
    }));
    const nombre = (f: FilaResultado | undefined) => String(f?.Articulo || f?.['Modelo-Color'] || '—');
    const [uno, dos, tres] = filas;
    return {
      principal: { etiqueta: 'El más pedido', valor: nombre(uno), detalle: `${eurosHome(num(uno, 'VentaNeta'))} · ${enteroHome(num(uno, 'Cantidad'))} uds` },
      otros: [
        { etiqueta: '2.º', valor: nombre(dos) },
        { etiqueta: '3.º', valor: nombre(tres) },
      ],
      contexto: `Temporada ${md.temporadaActual}`,
    };
  },
  'b2b-plan': async (c) => {
    const md = await una('plan:md', () => c.plan.metadatos());
    const r = await una('plan:resumen', () => c.plan.resumen({ ...consultaPlan(FILTROS_PLAN_INICIALES, md), medida: 'importe' }));
    const p = r?.pendiente ?? null;
    const parte = (v: number | null | undefined) => (v !== null && v !== undefined && p ? v / p : null);
    return {
      principal: { etiqueta: 'Pendiente de entregar', valor: eurosHome(p) },
      otros: [
        { etiqueta: 'Cubre la 1.ª quincena', valor: pctHome(parte(r?.q1)) },
        { etiqueta: 'Sin stock (faltas)', valor: pctHome(parte(r?.faltas)), delta: r?.faltas ? { texto: eurosHome(r.faltas), tono: 'malo' } : undefined },
      ],
      contexto: `Temporada ${md.temporadaActual}`,
    };
  },

  'logistica-transportes': async (c) => {
    const md = await una('transport:md', () => c.transport.metadatos());
    const r = await una('transport:resumen', () => c.transport.resumen(consultaTransport(FILTROS_TRANSPORT_INICIALES, md)));
    return {
      principal: { etiqueta: 'Entregados a tiempo', valor: pctHome(r?.pctATiempo) },
      otros: [
        { etiqueta: 'Envíos', valor: enteroHome(r?.envios) },
        { etiqueta: 'Con incidencia', valor: pctHome(r?.tasaIncidencias), delta: r?.incidencias ? { texto: `${enteroHome(r.incidencias)} envíos`, tono: null } : undefined },
      ],
      contexto: 'Últimos dos meses',
    };
  },

  'logistica-tiempos': async (c) => {
    const md = await una('transport:md', () => c.transport.metadatos());
    const { consulta } = ventanaAlmacen(consultaTransport(FILTROS_TRANSPORT_INICIALES, md), md);
    const fila = (await una('transport:ciclo', () => c.transport.ciclo(consulta)))[0] ?? null;
    const servicio = tramo(fila, 'servicio');
    return {
      principal: { etiqueta: 'Del almacén al cliente', valor: horas(servicio.mediana), detalle: `mediana · P90 ${horas(servicio.p90)}` },
      otros: [
        { etiqueta: 'Preparación', valor: horas(tramo(fila, 'preparacion').mediana) },
        { etiqueta: 'Espera a la recogida', valor: horas(tramo(fila, 'espera').mediana) },
      ],
      contexto: `Almacén hasta el ${fechaCorta(consulta.hasta)}`,
    };
  },

  'logistica-transportistas': async (c) => {
    const md = await una('transport:md', () => c.transport.metadatos());
    const { transportista: _fuera, ...valores } = consultaTransport(FILTROS_TRANSPORT_INICIALES, md).valores;
    const filas = await una('transport:transportistas', () => c.transport.transportistas({ ...consultaTransport(FILTROS_TRANSPORT_INICIALES, md), valores }));
    const lista = [...filas].filter((f) => f.transportista_norm).sort((a, b) => (b.envios ?? 0) - (a.envios ?? 0));
    const puntualidad = CRITERIOS.find((k) => k.clave === 'puntualidad')!;
    const peor = lista
      .filter((f) => nivelDe(puntualidad, f) !== 'sinDatos')
      .sort((a, b) => (a.pctATiempo ?? 1) - (b.pctATiempo ?? 1))[0];
    const principal = lista[0];
    return {
      principal: {
        etiqueta: `${principal?.transportista_norm ?? 'Principal'} a tiempo`,
        valor: pctHome(principal?.pctATiempo),
        detalle: principal ? `${enteroHome(principal.envios)} envíos` : undefined,
      },
      otros: [
        {
          etiqueta: peor && peor !== principal ? `${peor.transportista_norm} a tiempo` : 'Transportistas',
          valor: peor && peor !== principal ? pctHome(peor.pctATiempo) : enteroHome(lista.length),
          delta: peor && peor !== principal && (peor.pctATiempo ?? 1) < 0.9 ? { texto: 'bajo objetivo', tono: 'malo' } : undefined,
        },
        { etiqueta: 'Con seguimiento', valor: pctHome(relativaSeguimiento(lista)) },
      ],
      contexto: 'Últimos dos meses',
    };
  },

  'compras-pedidos': async (c) => {
    const md = await una('compras:md', () => c.compras.metadatos());
    const r = await una('compras:resumen', () => c.compras.resumen(consultaCompras(FILTROS_COMPRAS_INICIALES, md)));
    return {
      principal: { etiqueta: 'Unidades pendientes', valor: enteroHome(r?.pendiente), detalle: r?.unidades ? `${pctHome((r.pendiente ?? 0) / r.unidades)} de lo pedido` : undefined },
      otros: [
        { etiqueta: 'Llegan tarde', valor: enteroHome(r?.atrasado), delta: r?.atrasado ? { texto: `${enteroHome(r.lineasAtrasadas)} líneas`, tono: 'malo' } : undefined },
        { etiqueta: 'Pedidos abiertos', valor: enteroHome(r?.pedidosAbiertos) },
      ],
      contexto: `Temporada ${md.temporadaActual}`,
    };
  },
  'compras-entradas': async (c) => {
    const md = await una('compras:md', () => c.compras.metadatos());
    const r = await una('compras:resumen', () => c.compras.resumen(consultaCompras(FILTROS_COMPRAS_INICIALES, md)));
    return {
      principal: { etiqueta: 'Unidades en tránsito', valor: enteroHome(r?.transito), detalle: `${enteroHome(r?.pedidosEnTransito)} pedidos` },
      otros: [
        { etiqueta: 'Ya en almacén', valor: enteroHome(r?.almacen) },
        { etiqueta: 'Pedidos sin cajas', valor: enteroHome(r?.pedidosSinCajas), delta: r?.pedidosSinCajas ? { texto: 'sin packing', tono: 'malo' } : undefined },
      ],
      contexto: `Temporada ${md.temporadaActual}`,
    };
  },

  'finanzas-resultados': async (c) => {
    const { md, filas } = await pygAnio(c);
    const cuenta = montarCuenta(md.estados.pyg, filas);
    const cn = cuenta.base;
    const a = cuenta.subtotales.A;
    return {
      principal: { etiqueta: 'Cifra de negocios', valor: eurosHome(cn?.actual), delta: deltaPct(relativa(cn?.actual, cn?.anterior)) },
      otros: [
        { etiqueta: 'Resultado de explotación', valor: eurosHome(a?.actual), delta: deltaPct(relativa(a?.actual, a?.anterior)) },
        { etiqueta: 'Resultado del ejercicio', valor: eurosHome(cuenta.subtotales.D?.actual) },
      ],
      contexto: `1 ene – ${fechaCorta(md.fechaMaxima)}`,
    };
  },
  'finanzas-margenes': async (c) => {
    const { md, filas } = await pygAnio(c);
    const cuenta = montarCuenta(md.estados.pyg, filas);
    const act = margenesDe(cuenta, 'actual');
    const ant = margenesDe(cuenta, 'anterior');
    return {
      principal: { etiqueta: 'Margen bruto', valor: pctHome(act.mb), delta: deltaPuntos(act.mb, ant.mb) },
      otros: [
        { etiqueta: 'Margen operativo', valor: pctHome(act.mo), delta: deltaPuntos(act.mo, ant.mo) },
        { etiqueta: 'Antes de impuestos', valor: pctHome(act.mn), delta: deltaPuntos(act.mn, ant.mn) },
      ],
      contexto: `1 ene – ${fechaCorta(md.fechaMaxima)}`,
    };
  },
  'finanzas-balance': async (c) => {
    const md = await mdFinanzas(c);
    const comparar = fechaComparar('cierre', md.fechaMaxima);
    const filas = await una('fin:balance', () => c.finanzas.balance('balance', md.fechaMaxima, comparar));
    const [a, b] = montarBalance('balance', filas).lados;
    const caja = buscar(buscar(a.grupos, 'activo corriente')?.lineas ?? [], 'efectivo');
    const deudas = b.grupos.flatMap((g) => g.lineas).filter((l) => /^[IVX]+\.\s*deudas/iu.test(l.nombre));
    const deuda = (k: 'actual' | 'anterior') => deudas.reduce((t, l) => t + (l[k] ?? 0), 0) - (caja?.[k] ?? 0);
    const ac = buscar(a.grupos, 'activo corriente');
    const pc = buscar(b.grupos, 'pasivo corriente');
    const pn = buscar(b.grupos, 'patrimonio neto');
    return {
      principal: { etiqueta: 'Deuda financiera neta', valor: eurosHome(deuda('actual')), delta: deltaPct(relativa(deuda('actual'), deuda('anterior')), true) },
      otros: [
        { etiqueta: 'Fondo de maniobra', valor: eurosHome(ac && pc ? ac.actual - pc.actual : null) },
        { etiqueta: 'Patrimonio neto', valor: eurosHome(pn?.actual), delta: deltaPct(relativa(pn?.actual, pn?.anterior)) },
      ],
      contexto: `A ${fechaCorta(md.fechaMaxima)} vs cierre`,
    };
  },

  'compras-stock-red': async (c) => {
    const r = await una('stock:resumen', () => c.stock.resumen({ filtros: {} }));
    return {
      principal: { etiqueta: 'Unidades en stock', valor: enteroHome(r?.unidades) },
      otros: [
        { etiqueta: 'Valor a PVP', valor: eurosHome(r?.valor) },
        { etiqueta: 'Disponible', valor: pctHome(r ? cociente(disponible(r), r.unidades) : null), detalle: 'sin comprometer' },
      ],
      contexto: 'Foto actual · sin genéricos',
    };
  },
  'retail-stock-central': (c) => stockCentral(c, 'retail'),
  'b2b-stock-central': (c) => stockCentral(c, 'b2b'),
  'logistica-stock-central': (c) => stockCentral(c, 'logistica'),
  'retail-stock-tiendas': async (c) => {
    const md = await mdStock(c);
    const venta = { filtros: { grupo: ['tiendas', 'corners', 'outlets'] } };
    const [porTemporada, camino] = await Promise.all([
      c.stock.agrupado(venta, ['temporada']),
      c.stock.resumen({ filtros: { grupo: ['transitoTienda'] } }),
    ]);
    const total = porTemporada.reduce((t, f) => t + f.unidades, 0);
    const enCurso = porTemporada
      .filter((f) => ['actual', 'proxima'].includes(edadTemporada(String(f.temporada ?? ''), md.temporadaActual)))
      .reduce((t, f) => t + f.unidades, 0);
    return {
      principal: { etiqueta: 'Unidades en tienda', valor: enteroHome(total) },
      otros: [
        { etiqueta: 'De la temporada en curso', valor: pctHome(cociente(enCurso, total)) },
        { etiqueta: 'De camino a tienda', valor: enteroHome(camino?.unidades) },
      ],
      contexto: `Tiendas, corners y outlets · ${md.temporadaActual}`,
    };
  },
};
