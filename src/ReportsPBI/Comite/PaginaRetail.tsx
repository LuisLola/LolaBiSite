/*
 * Comité · Ventas retail y online. Tres cuadros (acumulado año, mes y semana a
 * la fecha de corte) por tipo de tienda con objetivo y año anterior; a la
 * derecha los KPI de tienda con su línea mensual; debajo, marca y categoría.
 * Datos: `ventasComite` (periodo del modelo: año, mes o semana hasta la fecha;
 * año anterior por calendario en año y mes, semana comparable en semana),
 * `trafico` y `meses` de SgiRetail.
 */
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useSgiRetail, type CampoModelo, type MetadatosDesempeno } from '../SgiRetail/sgiretailDashboard';
import { useCarga, useComite, type FilaTrafico } from './clienteComite';
import {
  cuadroCanales,
  cuota,
  evolucion,
  fechaLarga,
  formato,
  inicioPeriodo,
  kpiDeMes,
  PERIODOS_COMITE,
  puntos,
  serieAnual,
  ventasPor,
  type ClaveKpi,
  type CuadroVentas,
  type FilaMes,
  type FilaVentas,
  type Num,
} from './comite';
import { Bloque, Estado, Evol, Leyenda, Mini } from './Piezas';
import estilos from './Comite.module.css';

function campo(md: MetadatosDesempeno, columna: string): CampoModelo | null {
  return (
    md.dimensiones.find((d) => d.columna === columna) ??
    Object.values(md.filtrosModelo).find((d) => d?.columna === columna) ??
    (md.categoria?.columna === columna ? md.categoria : null) ??
    null
  );
}

export function PaginaRetail({ fecha }: { fecha: string }) {
  const api = useSgiRetail();
  const comite = useComite();
  const md = useCarga(() => api.metadatos(), [api]);
  const m = md.datos;
  const anio = Number(fecha.slice(0, 4));

  const porPeriodo = (principal: string, secundario: string) =>
    m
      ? () => {
          const p = campo(m, principal);
          const s = campo(m, secundario);
          if (!p || !s) return Promise.reject(new Error(`El modelo SgiRetail no tiene ${principal} / ${secundario}`));
          return Promise.all(PERIODOS_COMITE.map((x) => comite.ventas(fecha, x.id, [p, s])));
        }
      : null;
  const canales = useCarga(porPeriodo('TipoTienda', 'NombreTienda'), [m, fecha]);
  const productos = useCarga(porPeriodo('GrupodeArt', 'Categoria'), [m, fecha]);
  const trafico = useCarga(() => Promise.all(PERIODOS_COMITE.map((x) => comite.trafico(fecha, x.id))), [comite, fecha]);
  const meses = useCarga(() => comite.meses(`${anio - 1}-01-01`, fecha), [comite, fecha]);

  return (
    <>
      {md.error ? <p className={estilos.error}>{md.error}</p> : null}
      <p className={estilos.nota}>
        Venta neta de tiendas, corners, outlet y online (con marketplaces). Año anterior: las mismas fechas del calendario en el año y el
        mes; en la semana, la semana comparable (mismos días de la semana, 364 días antes). Objetivo: el del modelo para el periodo.
      </p>
      <div className={estilos.rejillaRetail}>
        <div className={estilos.columna}>
          {PERIODOS_COMITE.map((p, i) => (
            <Bloque key={p.id} titulo={p.titulo} detalle={`${fechaLarga(inicioPeriodo(fecha, p.id))} – ${fechaLarga(fecha)}`}>
              <Estado cargando={canales.cargando || md.cargando} error={canales.error}>
                {canales.datos ? <TablaCanales cuadro={cuadroCanales(canales.datos[i] ?? [])} /> : null}
              </Estado>
            </Bloque>
          ))}
        </div>
        <aside className={estilos.columna} aria-label="Indicadores de tienda">
          <Leyenda actual={`${anio} por mes`} anterior={String(anio - 1)} />
          <Estado cargando={trafico.cargando} error={trafico.error}>
            {trafico.datos ? <Kpis trafico={trafico.datos} meses={meses.datos ?? []} anio={anio} /> : null}
          </Estado>
        </aside>
      </div>
      <Bloque titulo="Por marca y categoría" detalle="Peso sobre el total, venta neta y evolución frente al año anterior">
        <Estado cargando={productos.cargando || md.cargando} error={productos.error}>
          {productos.datos ? <TablaProductos periodos={productos.datos} /> : null}
        </Estado>
      </Bloque>
    </>
  );
}

// ------------------------------------------------------------ canales

function TablaCanales({ cuadro }: { cuadro: CuadroVentas }) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const total = cuadro.total.venta;
  const alternar = (clave: string) =>
    setAbiertos((a) => {
      const n = new Set(a);
      if (n.has(clave)) n.delete(clave);
      else n.add(clave);
      return n;
    });
  const fila = (f: FilaVentas, clase?: string, cabecera?: React.ReactNode) => (
    <tr key={f.clave} className={clase}>
      <td>{cabecera ?? f.nombre}</td>
      <td>{formato.pct(cuota(f.venta, total))}</td>
      <td>{formato.euros(f.venta)}</td>
      <td className={estilos.inicioGrupo}>{formato.euros(f.objetivo)}</td>
      <td><Evol valor={evolucion(f.venta, f.objetivo)} /></td>
      <td className={estilos.inicioGrupo}>{formato.euros(f.anterior)}</td>
      <td><Evol valor={evolucion(f.venta, f.anterior)} /></td>
    </tr>
  );
  return (
    <div className={estilos.desplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr>
            <th scope="col">Canal</th>
            <th scope="col">% peso</th>
            <th scope="col">Venta neta</th>
            <th scope="col" className={estilos.inicioGrupo}>Objetivo</th>
            <th scope="col">Evol. vs objetivo</th>
            <th scope="col" className={estilos.inicioGrupo}>Venta año anterior</th>
            <th scope="col">Evol. %</th>
          </tr>
        </thead>
        <tbody>
          {fila(cuadro.total, estilos.filaTotal)}
          {cuadro.filas.map((f) => {
            if (!f.hijos.length) return fila(f);
            const abierto = abiertos.has(f.clave);
            return (
              <Fragment key={f.clave}>
                {fila(
                  f,
                  undefined,
                  <button type="button" className={estilos.desplegar} aria-expanded={abierto} onClick={() => alternar(f.clave)}>
                    {abierto ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                    {f.nombre}
                    <span className={estilos.suave}>({f.hijos.length})</span>
                  </button>,
                )}
                {abierto ? f.hijos.map((h) => fila(h, estilos.filaHija)) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------ KPI

type DefKpi = {
  clave: ClaveKpi;
  nombre: string;
  actual: keyof FilaTrafico;
  anterior: keyof FilaTrafico;
  ratio: boolean;
  ver: (v: Num) => string;
};

const KPIS: DefKpi[] = [
  { clave: 'ticketMedio', nombre: 'Ticket medio', actual: 'TicketMedio', anterior: 'TicketMedioAA', ratio: false, ver: (v) => (v === null ? '—' : `${formato.decimal(v, true)} €`) },
  { clave: 'upt', nombre: 'UPT', actual: 'UPT', anterior: 'UPTAA', ratio: false, ver: (v) => formato.decimal(v, true) },
  { clave: 'exterior', nombre: 'Tráfico exterior', actual: 'Exterior', anterior: 'ExteriorAA', ratio: false, ver: formato.entero },
  { clave: 'entradas', nombre: 'Entradas', actual: 'Entradas', anterior: 'EntradasAA', ratio: false, ver: formato.entero },
  { clave: 'atraccion', nombre: 'Ratio atracción', actual: 'Atraccion', anterior: 'AtraccionAA', ratio: true, ver: (v) => formato.pct(v) },
  { clave: 'conversion', nombre: 'Ratio conversión', actual: 'Conversion', anterior: 'ConversionAA', ratio: true, ver: (v) => formato.pct(v) },
];

function Kpis({ trafico, meses, anio }: { trafico: (FilaTrafico | null)[]; meses: FilaMes[]; anio: number }) {
  return (
    <>
      {KPIS.map((k) => {
        const valor = (i: number, c: keyof FilaTrafico) => trafico[i]?.[c] ?? null;
        const evol = (i: number) => (k.ratio ? puntos(valor(i, k.actual), valor(i, k.anterior)) : evolucion(valor(i, k.actual), valor(i, k.anterior)));
        const serie = serieAnual(meses, anio, (f) => kpiDeMes(f, k.clave));
        const sinDatos = trafico.every((t) => t?.[k.actual] === null || t?.[k.actual] === undefined);
        return (
          <div key={k.clave} className={estilos.kpi}>
            <span className={estilos.tarjetaEtiqueta}>{k.nombre}</span>
            <span />
            {sinDatos ? (
              <span className={estilos.kpiSinDatos}>No disponible: el modelo SgiRetail no tiene datos de contadores de tráfico.</span>
            ) : (
              <>
                <strong className={estilos.tarjetaValor}>{k.ver(valor(0, k.actual))}</strong>
                <Mini serie={serie} titulo={`${k.nombre} por mes, ${anio} frente a ${anio - 1}`} />
                <span className={estilos.tarjetaDetalle}>Año anterior {k.ver(valor(0, k.anterior))}</span>
                <div className={estilos.evoluciones}>
                  {PERIODOS_COMITE.map((p, i) => (
                    <span key={p.id}>
                      <small>{p.id === 'Año' ? 'Año' : p.id === 'Mes' ? 'Mes' : 'Semana'}</small>
                      <Evol valor={evol(i)} unidad={k.ratio ? 'p.p.' : '%'} />
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

// ------------------------------------------------------------ marca y categoría

function TablaProductos({ periodos }: { periodos: Record<string, unknown>[][] }) {
  const grupos = [
    { titulo: 'Marca', columna: 'GrupodeArt' },
    { titulo: 'Categoría', columna: 'Categoria' },
  ];
  const datos = periodos.map((filas) => ({
    total: filas.reduce<number>((t, f) => t + (typeof f.VentaNeta === 'number' ? f.VentaNeta : 0), 0),
    por: Object.fromEntries(grupos.map((g) => [g.columna, ventasPor(filas, g.columna)])),
  }));
  const nombres = (columna: string) => [...new Set(datos.flatMap((d) => (d.por[columna] ?? []).map((f) => f.nombre)))];
  return (
    <div className={estilos.desplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr className={estilos.grupoCabecera}>
            <th />
            {PERIODOS_COMITE.map((p) => (
              <th key={p.id} colSpan={3} className={estilos.inicioGrupo}>{p.titulo}</th>
            ))}
          </tr>
          <tr>
            <th scope="col" />
            {PERIODOS_COMITE.map((p) => (
              <Fragment key={p.id}>
                <th scope="col" className={estilos.inicioGrupo}>% peso</th>
                <th scope="col">Venta neta</th>
                <th scope="col">Evol. %</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <Fragment key={g.columna}>
              <tr className={estilos.filaTotal}>
                <td colSpan={1 + PERIODOS_COMITE.length * 3}>{g.titulo}</td>
              </tr>
              {nombres(g.columna).map((n) => (
                <tr key={n}>
                  <td>{n}</td>
                  {datos.map((d, i) => {
                    const f = (d.por[g.columna] ?? []).find((x) => x.nombre === n);
                    return (
                      <Fragment key={i}>
                        <td className={estilos.inicioGrupo}>{formato.pct(cuota(f?.venta ?? null, d.total))}</td>
                        <td>{formato.euros(f?.venta ?? null)}</td>
                        <td><Evol valor={evolucion(f?.venta ?? null, f?.anterior ?? null)} /></td>
                      </Fragment>
                    );
                  })}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
