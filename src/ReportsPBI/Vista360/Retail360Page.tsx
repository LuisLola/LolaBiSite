/*
 * Vista 360 de Retail: todo lo de un producto (referencia de modelo) o de una
 * tienda en una pantalla. Cada bloque pide lo suyo a su modelo (SgiRetail,
 * Stock, Compras): si uno falla, los demás siguen.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { SgiRetailShell } from '../SgiRetail/ReportShell';
import { useFiltrosRetail } from '../SgiRetail/filtrosRetail';
import {
  useSgiRetail,
  type CampoModelo,
  type FilaResultado,
  type FiltrosPanel,
  type MetadatosDesempeno,
} from '../SgiRetail/sgiretailDashboard';
import { useMetadatosStock } from '../Stock/ComunStock';
import { entero, euros, pct } from '../Stock/analisisStock';
import { useStock } from '../Stock/clienteStock';
import { BloqueComprasModelo, BloqueStockModelo } from './BloquesModelo';
import { useCliente360, type FichaModeloColor } from './cliente360';
import {
  Bloque,
  Cabecera360,
  Chip,
  Cifra,
  EnlaceInforme,
  EstadoPagina,
  Evol,
  FilaRanking,
  Foto,
  GraficoSemanas,
  estilos360 as estilos,
  useAccesoAmbito,
  useCarga,
} from './Comun360';
import {
  ETIQUETAS_TIPO,
  evolucion,
  fechaCorta,
  filtroModeloColor,
  leerSeleccion,
  numeroDeTexto,
  partirModeloColor,
  primeros,
  ruta360,
  semanasContraAnterior,
  sumarDias,
  type Seleccion360,
} from './vista360';

const RUTAS_RETAIL = ['/desempeno-ventas', '/catalogo-temporada', '/retail-movil'];
const PERIODOS = [
  { periodo: 'Año', titulo: 'Año hasta la fecha' },
  { periodo: 'Mes', titulo: 'Mes en curso' },
  { periodo: 'Semana', titulo: 'Semana en curso' },
] as const;
/** Semanas del gráfico de evolución. */
const DIAS_GRAFICO = 26 * 7;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function Retail360Page() {
  const { cargando, permitido } = useAccesoAmbito(RUTAS_RETAIL);
  const [params] = useSearchParams();
  const seleccion = leerSeleccion(params, 'retail');
  const retail = useSgiRetail();
  const [md, setMd] = useState<MetadatosDesempeno | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cargando || !permitido) return undefined;
    let vivo = true;
    void retail.metadatos().then((m) => { if (vivo) setMd(m); }).catch((e: unknown) => {
      if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el modelo de Retail.');
    });
    return () => { vivo = false; };
  }, [retail, cargando, permitido]);

  if (cargando) return <SgiRetailShell><EstadoPagina>Comprobando acceso…</EstadoPagina></SgiRetailShell>;
  if (!permitido) return <SgiRetailShell><EstadoPagina><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></EstadoPagina></SgiRetailShell>;
  return (
    <SgiRetailShell>
      <main className={estilos.pagina}>
        {!seleccion ? (
          <EstadoPagina>
            <h1>Vista 360 de Retail</h1>
            <p>Escribe arriba un producto (referencia o descripción) o una tienda para ver todo lo relacionado en una pantalla.</p>
          </EstadoPagina>
        ) : error ? (
          <p className={estilos.error} role="alert">{error}</p>
        ) : !md ? (
          <EstadoPagina>Leyendo el modelo de Retail…</EstadoPagina>
        ) : seleccion.tipo === 'tienda' ? (
          <Tienda360 key={seleccion.id} sel={seleccion} md={md} />
        ) : (
          <Modelo360 key={seleccion.id} sel={seleccion} md={md} />
        )}
      </main>
    </SgiRetailShell>
  );
}

// ------------------------------------------------------------------ comunes

function filtrosBase(md: MetadatosDesempeno, principal: CampoModelo, extra: Partial<FiltrosPanel>): FiltrosPanel {
  const hasta = md.fechaMaxima;
  return { desde: `${hasta.slice(0, 4)}-01-01`, hasta, categoria: 'Todas', principal, secundario: null, ...extra };
}

/** Venta, unidades y evolución de Año, Mes y Semana en curso. */
function BloqueVentas({ md, filtro, conObjetivo }: { md: MetadatosDesempeno; filtro: Partial<FiltrosPanel>; conObjetivo: boolean }) {
  const retail = useSgiRetail();
  const clave = JSON.stringify(filtro);
  const principal = md.filtrosModelo.modeloColor ?? md.dimensiones[0]!;
  const carga = useCarga(
    () => Promise.all(PERIODOS.map((p) => retail.kpis(filtrosBase(md, principal, { ...filtro, periodo: p.periodo })).then((f) => f[0] ?? {}))),
    [retail, clave, md.fechaMaxima],
  );
  return (
    <Bloque titulo="Ventas por periodo" fuente={`SgiRetail · hasta el ${fechaCorta(md.fechaMaxima)}`} carga={carga} ancho="completo">
      {(filas) => (
        <div className={estilos.periodos}>
          {filas.map((f, i) => {
            const venta = num(f.VentaNeta);
            const objetivo = num(f.Objetivo);
            return (
              <article key={PERIODOS[i]!.periodo} className={estilos.periodo}>
                <h3>{PERIODOS[i]!.titulo}</h3>
                <span className={estilos.periodoValor}>{euros(venta)}</span>
                <Evol valor={num(f.VentasEvolucion) ?? evolucion(venta, num(f.VentaAA))} sufijo="vs año anterior" />
                <dl className={estilos.periodoFilas}>
                  <dt>Año anterior</dt><dd>{euros(num(f.VentaAA))}</dd>
                  <dt>Unidades</dt><dd>{entero(num(f.Cantidad))}</dd>
                  <dt>Tickets</dt><dd>{entero(num(f.Tickets))}</dd>
                  {conObjetivo ? (<><dt>Objetivo</dt><dd>{euros(objetivo)}{venta !== null && objetivo ? ` · ${pct(venta / objetivo)}` : ''}</dd></>) : null}
                  {conObjetivo ? (<><dt>Ticket medio</dt><dd>{euros(num(f.TicketMedio))} <Evol valor={num(f.TicketMedioEvolucion)} /></dd></>) : null}
                  {conObjetivo ? (<><dt>UPT</dt><dd>{num(f.UPT)?.toLocaleString('es-ES', { maximumFractionDigits: 2 }) ?? '—'} <Evol valor={num(f.UPTEvolucion)} /></dd></>) : null}
                  {conObjetivo ? (<><dt>Conversión</dt><dd>{pct(num(f.Conversion))}</dd></>) : null}
                  {conObjetivo && f.Atraccion !== undefined ? (<><dt>Atracción</dt><dd>{pct(num(f.Atraccion))}</dd></>) : null}
                </dl>
              </article>
            );
          })}
        </div>
      )}
    </Bloque>
  );
}

/** Venta semanal de los últimos seis meses contra la del año anterior. */
function BloqueEvolucion({ md, filtro }: { md: MetadatosDesempeno; filtro: Partial<FiltrosPanel> }) {
  const retail = useSgiRetail();
  const clave = JSON.stringify(filtro);
  const hasta = md.fechaMaxima;
  const desde = sumarDias(hasta, -DIAS_GRAFICO + 1);
  const principal = md.filtrosModelo.modeloColor ?? md.dimensiones[0]!;
  const carga = useCarga(async () => {
    const [actual, anterior] = await Promise.all([
      retail.tendencia(filtrosBase(md, principal, { ...filtro, desde, hasta })),
      retail.tendencia(filtrosBase(md, principal, { ...filtro, desde: sumarDias(desde, -364), hasta: sumarDias(hasta, -364) })),
    ]);
    return semanasContraAnterior(actual, anterior, desde, hasta);
  }, [retail, clave, hasta]);
  return (
    <Bloque titulo="Evolución semanal" fuente="SgiRetail · últimas 26 semanas contra las mismas del año anterior" carga={carga} ancho="doble"
      vacio={(p) => p.every((x) => !x.actual && !x.anterior)}>
      {(puntos) => <GraficoSemanas puntos={puntos} formato={euros} />}
    </Bloque>
  );
}

// ------------------------------------------------------------------- modelo

function Modelo360({ sel, md }: { sel: Seleccion360; md: MetadatosDesempeno }) {
  const api = useCliente360();
  const retail = useSgiRetail();
  const navegar = useNavigate();
  const { cambiar } = useFiltrosRetail();
  const { md: mdStock, error: errorStock } = useMetadatosStock();
  const referencia = sel.id;
  const campoModelo = md.filtrosModelo.modeloColor;
  const filtro = useMemo<Partial<FiltrosPanel>>(
    () => ({ dimensionesTexto: campoModelo ? [{ campo: campoModelo, valor: filtroModeloColor(referencia) }] : [] }),
    [campoModelo, referencia],
  );

  const ficha = useCarga(() => api.fichaModelo(referencia), [api, referencia]);
  const tiendas = useCarga(
    md.filtrosModelo.nombreTienda
      ? () => retail.resumen(filtrosBase(md, md.filtrosModelo.nombreTienda!, { ...filtro, periodo: 'Año' }))
      : null,
    [retail, referencia],
  );
  const colores = useCarga(
    campoModelo ? () => retail.resumen(filtrosBase(md, campoModelo, { ...filtro, periodo: 'Año' })) : null,
    [retail, referencia],
  );
  const stock = useCarga(() => api.stockModelo(referencia), [api, referencia]);
  const compras = useCarga(() => Promise.all([api.comprasModelo(referencia), api.comprasAbiertasModelo(referencia)]), [api, referencia]);

  const primera = ficha.datos?.[0];
  const titulo = primera?.descripcion ?? sel.nombre ?? referencia;
  const pvp = numeroDeTexto(primera?.pvp);
  const porColor = useMemo(() => new Map((ficha.datos ?? []).map((f) => [f['Modelo-Color'], f])), [ficha.datos]);

  return (
    <>
      <Cabecera360
        ambito="Retail"
        tipo={ETIQUETAS_TIPO.modelo.singular}
        foto={<Foto src={primera?.imagen} alt={titulo} grande />}
        titulo={titulo}
        subtitulo={<>Referencia <strong>{referencia}</strong>{ficha.datos ? ` · ${ficha.datos.length} ${ficha.datos.length === 1 ? 'color' : 'colores'}` : ''}</>}
        chips={primera ? (
          <>
            {primera.temporada ? <Chip>Temporada <strong>{primera.temporada}</strong></Chip> : null}
            {primera.familia ? <Chip>{primera.familia}{primera.subfamilia && primera.subfamilia !== primera.familia ? ` · ${primera.subfamilia}` : ''}</Chip> : null}
            {primera.categoria ? <Chip>{primera.categoria}</Chip> : null}
            {primera.marca ? <Chip>{primera.marca}</Chip> : null}
            {pvp ? <Chip>PVP <strong>{pvp.toLocaleString('es-ES')} €</strong></Chip> : null}
            {primera.tallas ? <Chip>{primera.tallas} tallas</Chip> : null}
            {primera.proveedor ? <Chip titulo="Proveedor">{primera.proveedor}</Chip> : null}
          </>
        ) : ficha.error ? <span className={estilos.nota}>{ficha.error}</span> : null}
        enlaces={(
          <>
            <EnlaceInforme a="/desempeno-ventas" alAbrir={() => cambiar({ modeloColor: filtroModeloColor(referencia) })}>Desempeño de ventas del modelo</EnlaceInforme>
            <EnlaceInforme a="/catalogo-temporada" alAbrir={() => cambiar({ modeloColor: filtroModeloColor(referencia), ...(primera?.temporada ? { temporada: primera.temporada } : {}) })}>Ranking de producto</EnlaceInforme>
            <EnlaceInforme a="/stock/red">Stock de la red</EnlaceInforme>
          </>
        )}
      />

      <div className={estilos.rejilla}>
        <BloqueVentas md={md} filtro={filtro} conObjetivo={false} />
        <BloqueEvolucion md={md} filtro={filtro} />

        <Bloque titulo="Por color · año en curso" fuente="SgiRetail" carga={colores} vacio={(f) => !f.length}>
          {(filas) => (
            <div className={estilos.tablaMarco}>
              <table className={estilos.tabla}>
                <thead><tr><th>Color</th><th>Venta</th><th>Evol.</th><th>Uds</th></tr></thead>
                <tbody>
                  {primeros(filas, (f) => num(f.VentaNeta), 20).map((f) => {
                    const mc = String(f['Modelo-Color'] ?? '');
                    const datos = porColor.get(mc);
                    return (
                      <tr key={mc}>
                        <td>
                          <span className={estilos.celdaModelo}>
                            <Foto src={datos?.imagen} alt={datos?.color ?? mc} />
                            <span className={estilos.celdaTexto}><strong>{datos?.color ?? partirModeloColor(mc).color}</strong><span>{mc}</span></span>
                          </span>
                        </td>
                        <td>{euros(num(f.VentaNeta))}</td>
                        <td><Evol valor={num(f.VentasEvolucion)} /></td>
                        <td>{entero(num(f.Cantidad))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Bloque>

        <Bloque titulo="Dónde se vende más · año en curso" fuente="SgiRetail · por tienda" carga={tiendas} vacio={(f) => !f.some((x) => num(x.VentaNeta))}>
          {(filas) => {
            const top = primeros(filas.filter((f) => num(f.VentaNeta)), (f) => num(f.VentaNeta), 10);
            const total = filas.reduce((s, f) => s + (num(f.VentaNeta) ?? 0), 0);
            const maximo = num(top[0]?.VentaNeta) ?? 0;
            return (
              <div className={estilos.lista}>
                {top.map((f) => {
                  const nombre = String(f.NombreTienda ?? '');
                  return (
                    <FilaRanking
                      key={nombre}
                      etiqueta={nombre.replace(/^Lola - /u, '')}
                      detalle={`${entero(num(f.Cantidad))} uds · ${total ? pct((num(f.VentaNeta) ?? 0) / total) : '—'} del total`}
                      valor={num(f.VentaNeta) ?? 0}
                      maximo={maximo}
                      cifra={euros(num(f.VentaNeta))}
                      extra={<Evol valor={num(f.VentasEvolucion)} />}
                      alPulsar={() => navegar(ruta360('retail', { tipo: 'tienda', id: nombre }))}
                    />
                  );
                })}
                <p className={estilos.nota}>{filas.filter((f) => num(f.VentaNeta)).length} tiendas con venta. Pulsa una para abrir su vista 360.</p>
              </div>
            );
          }}
        </Bloque>

        <BloqueStockModelo referencia={referencia} mdStock={mdStock} errorStock={errorStock} carga={stock} />
        <BloqueComprasModelo carga={compras} fichas={porColor} />
      </div>
    </>
  );
}

// ------------------------------------------------------------------- tienda

function Tienda360({ sel, md }: { sel: Seleccion360; md: MetadatosDesempeno }) {
  const api = useCliente360();
  const retail = useSgiRetail();
  const stockApi = useStock();
  const navegar = useNavigate();
  const { cambiar } = useFiltrosRetail();
  const { md: mdStock, error: errorStock } = useMetadatosStock();
  const nombre = sel.id;
  const campoTienda = md.filtrosModelo.nombreTienda;
  const filtro = useMemo<Partial<FiltrosPanel>>(
    () => ({ dimensionesFiltradas: campoTienda ? [{ campo: campoTienda, valor: nombre }] : [] }),
    [campoTienda, nombre],
  );
  const almacen = useMemo(() => {
    if (!mdStock) return null;
    const corto = nombre.replace(/^Lola - /u, '').trim().toLowerCase();
    return mdStock.almacenes.find((a) => a.codigo === sel.codigo) ?? mdStock.almacenes.find((a) => a.nombre.toLowerCase() === corto) ?? null;
  }, [mdStock, nombre, sel.codigo]);
  const transito = mdStock?.almacenes.find((a) => almacen && a.tiendaDe === almacen.codigo) ?? null;

  const top = useCarga<{ filas: FilaResultado[]; fichas: FichaModeloColor[] }>(
    md.filtrosModelo.modeloColor
      ? async () => {
        const filas = primeros(
          (await retail.resumen(filtrosBase(md, md.filtrosModelo.modeloColor!, { ...filtro, periodo: 'Mes' }))).filter((f) => num(f.VentaNeta)),
          (f) => num(f.VentaNeta),
          12,
        );
        const fichas = await api.fichaModelosColor(filas.map((f) => String(f['Modelo-Color'] ?? ''))).catch(() => []);
        return { filas, fichas };
      }
      : null,
    [retail, api, nombre],
  );
  const stock = useCarga(
    almacen
      ? () => Promise.all([
        stockApi.resumen({ filtros: { almacen: [almacen.codigo] } }),
        transito ? stockApi.resumen({ filtros: { almacen: [transito.codigo] } }) : Promise.resolve(null),
        stockApi.modelos({ filtros: { almacen: [almacen.codigo] } }, 'unidades', 8),
      ])
      : null,
    [stockApi, almacen?.codigo, transito?.codigo],
  );
  const stockCarga = errorStock
    ? { datos: null, error: errorStock }
    : mdStock && !almacen
      ? { datos: null, error: 'Esta tienda no está en el modelo de stock.' }
      : stock;

  return (
    <>
      <Cabecera360
        ambito="Retail"
        tipo={ETIQUETAS_TIPO.tienda.singular}
        titulo={nombre.replace(/^Lola - /u, '')}
        subtitulo={<>{[sel.codigo ?? almacen?.codigo, sel.detalle].filter(Boolean).join(' · ')}</>}
        chips={almacen ? (
          <>
            {almacen.tipo ? <Chip>{almacen.tipo}</Chip> : null}
            {almacen.territorio ? <Chip>Territorio <strong>{almacen.territorio}</strong></Chip> : null}
            {almacen.areaManager ? <Chip>Area manager <strong>{almacen.areaManager}</strong></Chip> : null}
            {almacen.apertura ? <Chip>Abierta el {fechaCorta(almacen.apertura)}</Chip> : null}
            {almacen.cierre ? <Chip>Cerrada el {fechaCorta(almacen.cierre)}</Chip> : null}
          </>
        ) : null}
        enlaces={(
          <>
            <EnlaceInforme a="/desempeno-ventas" alAbrir={() => cambiar({ tienda: nombre })}>Desempeño de ventas de la tienda</EnlaceInforme>
            <EnlaceInforme a="/catalogo-temporada" alAbrir={() => cambiar({ tienda: nombre })}>Ranking de producto en la tienda</EnlaceInforme>
            {almacen ? <EnlaceInforme a={`/stock/tiendas?tienda=${encodeURIComponent(almacen.codigo)}`}>Stock de la tienda</EnlaceInforme> : null}
          </>
        )}
      />

      <div className={estilos.rejilla}>
        <BloqueVentas md={md} filtro={filtro} conObjetivo />
        <BloqueEvolucion md={md} filtro={filtro} />

        <Bloque titulo="Stock de la tienda" fuente="Stock · foto actual" carga={stockCarga}>
          {([resumen, camino, modelos]) => (
            <>
              <div className={estilos.cifras}>
                <Cifra etiqueta="Unidades" valor={entero(resumen?.unidades)} detalle={euros(resumen?.valor)} destacada />
                <Cifra etiqueta="Modelos" valor={entero(resumen?.modelos)} detalle={`${entero(resumen?.skus)} SKU`} />
                <Cifra etiqueta="En camino" valor={entero(camino?.unidades ?? 0)} detalle="en su tránsito" />
              </div>
              {modelos.length ? <p className={estilos.nota}>Con más stock: {modelos.slice(0, 5).map((m) => `${m.descripcion ?? m.Referencia_modelo} ${m.descripcionColor ?? ''} (${entero(m.unidades)})`).join(', ')}.</p> : null}
            </>
          )}
        </Bloque>

        <Bloque titulo="Lo más vendido · mes en curso" fuente="SgiRetail · por modelo-color" carga={top} vacio={(d) => !d.filas.length} ancho="completo">
          {({ filas, fichas }) => {
            const porMc = new Map(fichas.map((f) => [f['Modelo-Color'], f]));
            return (
              <div className={estilos.modelos}>
                {filas.map((f) => {
                  const mc = String(f['Modelo-Color'] ?? '');
                  const ficha = porMc.get(mc);
                  const { referencia } = partirModeloColor(mc);
                  return (
                    <button key={mc} type="button" className={estilos.modelo} onClick={() => navegar(ruta360('retail', { tipo: 'modelo', id: referencia, nombre: ficha?.descripcion }))}>
                      <Foto src={ficha?.imagen} alt={ficha?.descripcion ?? mc} />
                      <strong>{ficha?.descripcion ?? mc}</strong>
                      <span className={estilos.suave}>{ficha?.color ?? mc}</span>
                      <span>{euros(num(f.VentaNeta))} · {entero(num(f.Cantidad))} uds <Evol valor={num(f.VentasEvolucion)} /></span>
                    </button>
                  );
                })}
              </div>
            );
          }}
        </Bloque>
      </div>
    </>
  );
}
