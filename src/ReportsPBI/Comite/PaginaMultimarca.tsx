/*
 * Comité · Ventas multimarca. La temporada a la fecha de corte contra su
 * presupuesto y contra la temporada con la que se compara (a la misma fecha y
 * completa), la venta orgánica (pedidos iniciales, sin reposición) y el
 * desglose por marca y categoría. Sin muestrario (agentes y almacenes de
 * muestras), como el resto de paneles B2B.
 * Datos: vista `temporada` de B2B (totales y tabla) y `organica`.
 */
import { Fragment } from 'react';
import { useB2B, type FiltrosVistaB2B, type MetadatosB2B } from '../B2B/clienteB2B';
import type { CampoModelo } from '../SgiRetail/sgiretailDashboard';
import { useCarga, useComite, type FilaOrganica } from './clienteComite';
import { cuota, evolucion, fechaLarga, formato, numero, type Num } from './comite';
import { Bloque, Estado, Evol } from './Piezas';
import estilos from './Comite.module.css';

export function useTemporadaB2B(): { md: MetadatosB2B | null; error: string | null } {
  const api = useB2B();
  const md = useCarga(() => api.metadatos(), [api]);
  return { md: md.datos, error: md.error };
}

function vista(temporada: string, hasta: string, agrupar: CampoModelo | null): FiltrosVistaB2B {
  return { vista: 'temporada', hasta, temporada, agrupar, padres: [], valores: [], textos: [], muestrario: 'sin' };
}

export function PaginaMultimarca({ fecha, temporada, md }: { fecha: string; temporada: string; md: MetadatosB2B }) {
  const api = useB2B();
  const comite = useComite();
  const info = md.temporadas.find((t) => t.codigo === temporada);
  const comparada = md.temporadas.find((t) => t.codigo === (info?.comparar ?? ''));
  const marca = md.filtrosModelo.marca;
  const categoria = md.filtrosModelo.categoria;

  const totales = useCarga(
    () => Promise.all([api.totales(vista(temporada, fecha, null)), comite.organica(temporada, fecha, null)]),
    [api, comite, temporada, fecha],
  );
  const desglose = useCarga(
    () =>
      Promise.all(
        [marca, categoria].map((c) =>
          c ? Promise.all([api.tabla(vista(temporada, fecha, c)), comite.organica(temporada, fecha, c)]) : Promise.resolve(null),
        ),
      ),
    [api, comite, temporada, fecha, marca, categoria],
  );

  const t = totales.datos?.[0] ?? null;
  const o = totales.datos?.[1]?.[0] ?? null;
  const ventas = numero(t?.ventas);
  const anterior = numero(t?.anterior);
  const anteriorTotal = numero(t?.anteriorTotal);
  const ppto = info?.presupuesto ?? null;
  const pptoAnt = comparada?.presupuesto ?? null;
  const ant = info?.comparar ?? 'anterior';

  return (
    <>
      <p className={estilos.nota}>
        Temporada {temporada} ({info?.nombre ?? ''}) a {fechaLarga(fecha)} contra {ant}. Venta bruta de pedidos (como la vista «Análisis
        temporada»), sin muestrario.
      </p>
      <Estado cargando={totales.cargando} error={totales.error}>
        <Bloque titulo="Venta total" detalle={`${temporada} contra ${ant}`}>
          <div className={estilos.tarjetas}>
            <Tarjeta principal etiqueta={`Venta bruta ${temporada}`} valor={formato.euros(ventas)} detalle={<>vs presupuesto <Evol valor={evolucion(ventas, ppto)} /></>} />
            <Tarjeta etiqueta={`Presupuesto ${temporada}`} valor={formato.euros(ppto)} detalle={`${formato.pct(cuota(ventas, ppto))} conseguido`} />
            <Tarjeta etiqueta={`${ant} a la misma fecha`} valor={formato.euros(anterior)} detalle={<>Var. {temporada} vs {ant} <Evol valor={evolucion(ventas, anterior)} /></>} />
            <Tarjeta etiqueta={`${ant} total`} valor={formato.euros(anteriorTotal)} detalle={`${formato.pct(cuota(ventas, anteriorTotal), 0)} realizado de ${ant}`} />
            <Tarjeta etiqueta={`Presupuesto ${ant}`} valor={formato.euros(pptoAnt)} detalle={`${ant} total vs presupuesto: ${formato.pct(cuota(anteriorTotal, pptoAnt), 0)}`} />
          </div>
        </Bloque>
        <Bloque titulo="Orgánica" detalle="Pedidos iniciales: sin reposición">
          <div className={estilos.tarjetas}>
            <Tarjeta principal etiqueta={`Venta bruta orgánica ${temporada}`} valor={formato.euros(numero(o?.organica))} detalle={`${formato.pct(cuota(numero(o?.organica), ventas), 0)} de la venta ${temporada}`} />
            <Tarjeta etiqueta={`${ant} total iniciales`} valor={formato.euros(numero(o?.anteriorIniciales))} detalle={<>Var. % <Evol valor={evolucion(numero(o?.organica), numero(o?.anteriorIniciales))} /></>} />
            <Tarjeta etiqueta={`${ant} total`} valor={formato.euros(numero(o?.anteriorTotal))} detalle={`${formato.pct(cuota(numero(o?.organica), numero(o?.anteriorTotal)), 0)} realizado de ${ant} total`} />
          </div>
        </Bloque>
      </Estado>
      <div className={estilos.dosColumnas}>
        {[
          { titulo: 'Por marca', campo: marca },
          { titulo: 'Por categoría', campo: categoria },
        ].map((g, i) => (
          <Bloque key={g.titulo} titulo={g.titulo} detalle={`${temporada} vs ${ant}`}>
            <Estado cargando={desglose.cargando} error={desglose.error}>
              {desglose.datos?.[i] && g.campo ? (
                <TablaDesglose campo={g.campo} vistaFilas={desglose.datos[i]![0]} organica={desglose.datos[i]![1]} temporada={temporada} anterior={ant} />
              ) : (
                <p className={estilos.cargando}>El modelo B2B no tiene este campo.</p>
              )}
            </Estado>
          </Bloque>
        ))}
      </div>
    </>
  );
}

function Tarjeta({ etiqueta, valor, detalle, principal = false }: { etiqueta: string; valor: string; detalle?: React.ReactNode; principal?: boolean }) {
  return (
    <div className={`${estilos.tarjeta} ${principal ? estilos.tarjetaPrincipal : ''}`}>
      <span className={estilos.tarjetaEtiqueta}>{etiqueta}</span>
      <strong className={estilos.tarjetaValor}>{valor}</strong>
      {detalle ? <span className={estilos.tarjetaDetalle}>{detalle}</span> : null}
    </div>
  );
}

function TablaDesglose({
  campo,
  vistaFilas,
  organica,
  temporada,
  anterior,
}: {
  campo: CampoModelo;
  vistaFilas: Record<string, unknown>[];
  organica: FilaOrganica[];
  temporada: string;
  anterior: string;
}) {
  const nombres = [...new Set([...vistaFilas, ...organica].map((f) => String(f[campo.columna] ?? '')))].filter(Boolean);
  const filas = nombres
    .map((n) => {
      const v = vistaFilas.find((f) => String(f[campo.columna]) === n);
      const o = organica.find((f) => String(f[campo.columna]) === n);
      return {
        n,
        ventas: numero(v?.ventas) as Num,
        anterior: numero(v?.anterior) as Num,
        organica: numero(o?.organica) as Num,
        iniciales: numero(o?.anteriorIniciales) as Num,
      };
    })
    .filter((f) => Math.abs(f.ventas ?? 0) >= 1 || Math.abs(f.anterior ?? 0) >= 1)
    .sort((a, b) => (b.ventas ?? 0) - (a.ventas ?? 0));
  return (
    <div className={estilos.desplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr className={estilos.grupoCabecera}>
            <th />
            <th colSpan={3} className={estilos.inicioGrupo}>Venta total</th>
            <th colSpan={3} className={estilos.inicioGrupo}>Orgánica</th>
          </tr>
          <tr>
            <th scope="col">{campo.etiqueta}</th>
            <th scope="col" className={estilos.inicioGrupo}>{temporada}</th>
            <th scope="col">{anterior} a la fecha</th>
            <th scope="col">Var. %</th>
            <th scope="col" className={estilos.inicioGrupo}>{temporada}</th>
            <th scope="col">{anterior} iniciales</th>
            <th scope="col">Var. %</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <Fragment key={f.n}>
              <tr>
                <td>{f.n}</td>
                <td className={estilos.inicioGrupo}>{formato.euros(f.ventas)}</td>
                <td>{formato.euros(f.anterior)}</td>
                <td><Evol valor={evolucion(f.ventas, f.anterior)} /></td>
                <td className={estilos.inicioGrupo}>{formato.euros(f.organica)}</td>
                <td>{formato.euros(f.iniciales)}</td>
                <td><Evol valor={evolucion(f.organica, f.iniciales)} /></td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
