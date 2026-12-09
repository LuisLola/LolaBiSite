/*
 * Del pedido a la entrega: el ciclo de servicio por tramos, con las fechas del
 * almacén (LOL_PBITIMEWHS) y las del transportista (LOL_TRANSPORT_TRACKING).
 * Sustituye a la página «Tiempos en almacén» del informe TransportsTracking
 * (pageName fd178000eb346b12e708). Ver `dax_ciclo` en api/informes_transport.py.
 *
 *   Pedido ─cartera─▶ Lanzado (20) ─preparación─▶ Preparado (40)
 *          ─espera─▶ Salida (recogida / tránsito) ─transporte─▶ Entregado
 *
 * Las medias de los tramos se suman (misma población: los cinco hitos en
 * orden), por eso la cadena va en medias; las tarjetas y tablas, en medianas,
 * que no las mueve la cola larga.
 */
import { ArrowRight, Info } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  useTransport,
  type FilaCiclo,
  type PorCiclo,
  type TramoCiclo,
} from '../clienteTransport';
import {
  HITOS_CICLO,
  MUESTRA_MINIMA,
  coberturaCiclo,
  cubosDe,
  horas,
  tramo,
  tramosDe,
  ventanaAlmacen,
  type TramoMedido,
} from '../cicloTransport';
import {
  Aviso,
  Bloque,
  CabeceraTransport,
  LogoTransportista,
  PuertaTransport,
  SinDatos,
  mensajeDe,
  textoPeriodo,
  useMetadatosTransport,
} from '../ComunTransport';
import { consultaTransport, textoValor, useFiltrosTransport } from '../filtrosTransport';
import { entero, fecha, mes, nombrePais, porcentaje } from '../formatoTransport';
import estilos from '../Transport.module.css';
import { TransportShell, useTransportPageAccess } from '../TransportShell';

type Agrupados = Partial<Record<PorCiclo, FilaCiclo[]>>;

const POR: PorCiclo[] = ['segmento', 'mes', 'transportista', 'origen'];

/** La columna con el nombre del grupo en cada `por`. */
const COLUMNA_POR: Record<PorCiclo, string> = {
  segmento: 'segmento',
  transportista: 'transportista_norm',
  origen: 'TipoOrigen',
  pais: 'pais_destino',
  mes: 'AñoMes',
};

function nombreGrupo(fila: FilaCiclo, por: PorCiclo): string | null {
  const v = fila[COLUMNA_POR[por]];
  return v === null || v === undefined || v === '' ? null : String(v);
}

export function TiemposServicioPage() {
  const { cargando: cargandoPermisos, permitido } = useTransportPageAccess('tiempos');
  const api = useTransport();
  const { filtros } = useFiltrosTransport();
  const { metadatos, error: errorInicial } = useMetadatosTransport(!cargandoPermisos && permitido);
  const [total, setTotal] = useState<FilaCiclo | null>(null);
  const [agrupados, setAgrupados] = useState<Agrupados>({});
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [desdePedido, setDesdePedido] = useState(false);

  const pedida = useMemo(() => consultaTransport(filtros, metadatos), [filtros, metadatos]);
  const { consulta, desplazada } = useMemo(() => ventanaAlmacen(pedida, metadatos), [pedida, metadatos]);
  const firma = JSON.stringify(consulta);

  useEffect(() => {
    if (!metadatos?.ciclo) return undefined;
    let vivo = true;
    setCargando(true);
    setError(null);
    void Promise.all([api.ciclo(consulta), ...POR.map((p) => api.ciclo(consulta, p))])
      .then(([totales, ...grupos]) => {
        if (!vivo) return;
        setTotal(totales?.[0] ?? null);
        setAgrupados(Object.fromEntries(POR.map((p, i) => [p, grupos[i]])));
      })
      .catch((e: unknown) => { if (vivo) setError(mensajeDe(e, 'No se pudo medir el ciclo.')); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, metadatos, firma]);

  const puerta = PuertaTransport({ cargando: cargandoPermisos, permitido });
  if (puerta) return puerta;

  const segmentos = (agrupados.segmento ?? []).filter((f) => nombreGrupo(f, 'segmento'));
  const b2c = segmentos.find((f) => nombreGrupo(f, 'segmento') === 'B2C');
  const b2b = segmentos.find((f) => nombreGrupo(f, 'segmento') === 'B2B');

  return (
    <TransportShell>
      <main className={estilos.contenido}>
        <CabeceraTransport
          titulo="Del pedido a la entrega"
          periodo={textoPeriodo(consulta)}
          cargando={cargando}
          metadatos={metadatos}
          consulta={pedida}
          avisos={<>
            {errorInicial ? <Aviso titulo="No se pudo abrir el modelo de transportes" mensaje={errorInicial} /> : null}
            {metadatos && !metadatos.ciclo ? <Aviso titulo="Sin fechas de almacén" mensaje="El modelo no trae LOL_PBITIMEWHS con las fechas 20/40: no se puede medir el ciclo." /> : null}
            {desplazada ? (
              <Aviso
                tono="nota"
                titulo={`El almacén tiene datos hasta el ${fecha(metadatos?.fechaMaximaAlmacen)}`}
                mensaje={<>Para que el periodo tenga fechas de almacén se mide del {fecha(consulta.desde)} al {fecha(consulta.hasta)} (la misma duración que el periodo elegido, del {fecha(pedida.desde)} al {fecha(pedida.hasta)}). El seguimiento del transportista sí está al día.</>}
              />
            ) : null}
          </>}
        />

        {error ? <Aviso titulo="La consulta ha fallado" mensaje={error} /> : null}

        <Tarjetas total={total} b2c={b2c} b2b={b2b} />

        <Bloque
          titulo="La cadena, tramo a tramo"
          detalle={desdePedido ? 'Media de horas de cada tramo, del pedido a la entrega' : 'Media de horas de cada tramo, desde que el almacén recibe el picking'}
          acciones={
            <div className={estilos.conmutador} role="group" aria-label="Desde dónde se mide">
              <button type="button" aria-pressed={!desdePedido} onClick={() => setDesdePedido(false)}>Desde el almacén</button>
              <button type="button" aria-pressed={desdePedido} onClick={() => setDesdePedido(true)}>Desde el pedido</button>
            </div>
          }
        >
          <Cadena total={total} grupos={segmentos} desdePedido={desdePedido} />
        </Bloque>

        <div className={estilos.rejillaDos}>
          <Bloque titulo="¿Cuánto tarda desde que entra en almacén?" detalle="Envíos por días naturales de lanzado (20) a entregado">
            <Reparto total={total} />
          </Bloque>
          <Bloque titulo="Evolución por mes" detalle="Medianas por mes de lanzamiento">
            <TablaTramos filas={agrupados.mes} por="mes" orden={(a, b) => String(a.AñoMes ?? '').localeCompare(String(b.AñoMes ?? ''))} />
          </Bloque>
        </div>

        <div className={estilos.rejillaDos}>
          <Bloque
            titulo="Por transportista"
            detalle="Medianas: la espera a la recogida y el transporte dependen de él"
            acciones={<Link className={estilos.enlaceVista} to="/logistica/transportistas">Evaluación completa <ArrowRight size={14} aria-hidden="true" /></Link>}
          >
            <TablaTramos filas={agrupados.transportista} por="transportista" />
          </Bloque>
          <Bloque titulo="Por origen del picking" detalle="Pedido de cliente o reposición a tienda">
            <TablaTramos filas={agrupados.origen} por="origen" />
          </Bloque>
        </div>

        <p className={estilos.notaPie}>
          <Info size={14} aria-hidden="true" />
          <span>
            Hitos: el <b>pedido</b> es la fecha del documento de origen (sin hora); <b>lanzado</b> y <b>preparado</b> son los estados 20 y 40 del picking;
            la <b>salida</b> es la recogida (UPS) o la puesta en tránsito (TIPSA, SEUR); la <b>entrega</b>, la del transportista.
            El estado 60 no entra: se sella después de la recogida. Solo cuentan los envíos con los cinco hitos en orden;
            un tramo de almacén o transporte de más de 60 días se descarta como dato mal enlazado.
          </span>
        </p>
      </main>
    </TransportShell>
  );
}

// ---------------------------------------------------------------- tarjetas

function Tarjetas({ total, b2c, b2b }: { total: FilaCiclo | null; b2c?: FilaCiclo; b2b?: FilaCiclo }) {
  const servicio = tramo(total, 'servicio');
  const prep = tramo(total, 'preparacion');
  const espera = tramo(total, 'espera');
  const trans = tramo(total, 'transporte');
  const cob = coberturaCiclo(total);
  const tarjetas: Array<{ etiqueta: string; valor: string; detalle: string; ayuda: string; tramo?: TramoCiclo }> = [
    {
      etiqueta: 'Lanzado → entregado', valor: horas(servicio.mediana),
      detalle: `mediana · P90 ${horas(servicio.p90)}`,
      ayuda: 'Desde que el almacén recibe el picking (estado 20) hasta que el cliente lo tiene',
    },
    {
      etiqueta: 'Preparación', valor: horas(prep.mediana), tramo: 'preparacion',
      detalle: `mediana · P90 ${horas(prep.p90)}`,
      ayuda: 'Del estado 20 al 40: preparar y embalar',
    },
    {
      etiqueta: 'Espera a la recogida', valor: horas(espera.mediana), tramo: 'espera',
      detalle: `mediana · P90 ${horas(espera.p90)}`,
      ayuda: 'Del estado 40 a que el transportista se lo lleva (recogida o puesta en tránsito)',
    },
    {
      etiqueta: 'Transporte', valor: horas(trans.mediana), tramo: 'transporte',
      detalle: `mediana · P90 ${horas(trans.p90)}`,
      ayuda: 'De la salida a la entrega al cliente',
    },
    {
      etiqueta: 'Pedido → lanzado', valor: horas(tramo(b2c, 'cartera').mediana), tramo: 'cartera',
      detalle: `B2C, mediana · B2B ${horas(tramo(b2b, 'cartera').mediana)} (prepedidos)`,
      ayuda: 'Del pedido a que se lanza el picking. En B2B la mayoría son prepedidos de temporada: esperan semanas a propósito',
    },
    {
      etiqueta: 'Ciclo medido', valor: porcentaje(cob),
      detalle: `${entero(total?.completos)} de ${entero(total?.envios)} envíos`,
      ayuda: 'Envíos con los cinco hitos (pedido, 20, 40, salida, entrega) en orden. El resto: sin picking enlazado, aún sin entregar o con fechas incoherentes',
    },
  ];
  return (
    <section className={estilos.tarjetas} aria-label="Indicadores del ciclo">
      {tarjetas.map((t) => (
        <article key={t.etiqueta} className={estilos.tarjeta} title={t.ayuda}>
          <span className={estilos.tarjetaEtiqueta}>
            {t.tramo ? <i className={`${estilos.muestra} ${estilos[`tramo_${t.tramo}`]}`} aria-hidden="true" /> : null}
            {t.etiqueta}
          </span>
          <strong>{total ? t.valor : '…'}</strong>
          <span className={estilos.tarjetaDetalle}>{total ? t.detalle : ''}</span>
        </article>
      ))}
    </section>
  );
}

// ------------------------------------------------------------------ cadena

function Cadena({ total, grupos, desdePedido }: { total: FilaCiclo | null; grupos: FilaCiclo[]; desdePedido: boolean }) {
  if (!total) return <SinDatos filas={null} />;
  if (!total.completos) return <SinDatos filas={[]} texto="Ningún envío con el ciclo completo en este periodo." />;
  const filas = [
    { nombre: 'Todos', fila: total },
    ...grupos.map((f) => ({ nombre: textoValor('segmento', nombreGrupo(f, 'segmento')), fila: f })),
  ];
  const leyenda = tramosDe(total, desdePedido);
  const hitos = HITOS_CICLO.filter((h) => desdePedido || h.clave !== 'pedido');
  return (
    <div className={estilos.cadena}>
      <ol className={estilos.hitosCadena} aria-label="Hitos del ciclo">
        {hitos.map((h) => <li key={h.clave} title={h.detalle}>{h.etiqueta}</li>)}
      </ol>
      {filas.map(({ nombre, fila }) => (
        <FilaCadena key={nombre} nombre={nombre} tramos={tramosDe(fila, desdePedido)} completos={fila.completos ?? 0} />
      ))}
      <ul className={estilos.leyendaTramos}>
        {leyenda.map((t) => (
          <li key={t.clave}><i className={`${estilos.muestra} ${estilos[`tramo_${t.clave}`]}`} aria-hidden="true" />{t.etiqueta}</li>
        ))}
      </ul>
      {desdePedido ? (
        <p className={estilos.nota}>
          En B2B el pedido es casi siempre un prepedido de temporada: la cartera se mide en semanas y tapa el resto de la cadena. Para ver el almacén y el transporte, «Desde el almacén».
        </p>
      ) : null}
    </div>
  );
}

function FilaCadena({ nombre, tramos, completos }: { nombre: string; tramos: TramoMedido[]; completos: number }) {
  const [activo, setActivo] = useState<TramoCiclo | null>(null);
  const suma = tramos.reduce((s, t) => s + Math.max(t.media ?? 0, 0), 0);
  const pocos = completos < MUESTRA_MINIMA;
  return (
    <div className={estilos.filaCadena}>
      <div className={estilos.nombreCadena}>
        <strong>{nombre}</strong>
        <span>{entero(completos)} envíos</span>
      </div>
      <div className={estilos.pistaCadena} onMouseLeave={() => setActivo(null)} aria-label={`${nombre}: ${tramos.map((t) => `${t.etiqueta} ${horas(t.media)}`).join(', ')}`} role="img">
        {pocos ? <span className={estilos.vacio}>Pocos envíos para medir</span> : tramos.filter((t) => t.peso > 0).map((t) => (
          <span
            key={t.clave}
            className={`${estilos.trozoCadena} ${estilos[`tramo_${t.clave}`]}`}
            style={{ flexGrow: t.peso }}
            onMouseEnter={() => setActivo(t.clave)}
            onFocus={() => setActivo(t.clave)}
            onBlur={() => setActivo(null)}
            tabIndex={0}
          >
            {t.peso >= 0.12 ? <span className={estilos.textoTrozo}>{horas(t.media)}</span> : null}
            {activo === t.clave ? (
              <span className={estilos.tooltip} role="tooltip">
                <strong>{t.etiqueta}</strong>
                <span>Media<b>{horas(t.media)}</b></span>
                <span>Mediana<b>{horas(t.mediana)}</b></span>
                <span>P90<b>{horas(t.p90)}</b></span>
                <span>Parte del ciclo<b>{porcentaje(t.peso)}</b></span>
              </span>
            ) : null}
          </span>
        ))}
      </div>
      <div className={estilos.totalCadena}>{pocos ? '—' : horas(suma)}</div>
    </div>
  );
}

// ----------------------------------------------------------------- reparto

function Reparto({ total }: { total: FilaCiclo | null }) {
  const cubos = cubosDe(total);
  const n = cubos.reduce((s, c) => s + c.n, 0);
  if (!total || !n) return <SinDatos filas={total ? [] : null} />;
  const maximo = Math.max(...cubos.map((c) => c.parte));
  const en3 = cubos.slice(0, 3).reduce((s, c) => s + c.parte, 0);
  return (
    <>
      <div className={estilos.columnas}>
        {cubos.map((c, i) => (
          <div key={c.alias} className={estilos.columna} title={`${c.etiqueta}: ${entero(c.n)} envíos (${porcentaje(c.parte)})`}>
            <span className={estilos.valorColumna}>{porcentaje(c.parte)}</span>
            <div className={`${estilos.pila} ${estilos.pilaUnica} ${i >= 4 ? estilos.pilaLenta : ''}`} style={{ height: `${(c.parte / maximo) * 100}%` }} />
            <span className={estilos.ejeColumna}>{c.etiqueta}</span>
          </div>
        ))}
      </div>
      <p className={estilos.nota}>
        <b>{porcentaje(en3)}</b> llega en menos de 3 días desde que entra en almacén; {porcentaje(cubos[5]?.parte)} tarda más de 10. Sobre {entero(n)} envíos con el ciclo completo.
      </p>
    </>
  );
}

// ------------------------------------------------------------------ tablas

const COLUMNAS_TABLA: Array<{ clave: TramoCiclo; etiqueta: string }> = [
  { clave: 'preparacion', etiqueta: 'Preparación' },
  { clave: 'espera', etiqueta: 'Espera' },
  { clave: 'transporte', etiqueta: 'Transporte' },
  { clave: 'servicio', etiqueta: '20 → entrega' },
];

function TablaTramos({ filas, por, orden }: { filas: FilaCiclo[] | undefined; por: PorCiclo; orden?: (a: FilaCiclo, b: FilaCiclo) => number }) {
  const visibles = (filas ?? []).filter((f) => (f.completos ?? 0) > 0);
  if (!visibles.length) return <SinDatos filas={filas} />;
  const lista = [...visibles].sort(orden ?? ((a, b) => (b.completos ?? 0) - (a.completos ?? 0)));
  const maximo = Math.max(...lista.map((f) => tramo(f, 'servicio').mediana ?? 0), 1);
  const nombre = (f: FilaCiclo) => {
    const v = nombreGrupo(f, por);
    if (por === 'mes') return mes(v);
    if (por === 'transportista') return <LogoTransportista nombre={v} tamano="pequeno" conNombre />;
    if (por === 'pais') return nombrePais(v);
    return textoValor(por === 'origen' ? 'origen' : 'segmento', v);
  };
  return (
    <div className={estilos.tablaDesplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr>
            <th scope="col">{por === 'mes' ? 'Mes' : por === 'transportista' ? 'Transportista' : 'Origen'}</th>
            <th scope="col" title="Envíos con el ciclo completo">Envíos</th>
            {COLUMNAS_TABLA.map((c) => <th key={c.clave} scope="col">{c.etiqueta}</th>)}
          </tr>
        </thead>
        <tbody>
          {lista.map((f) => {
            const pocos = (f.completos ?? 0) < MUESTRA_MINIMA;
            const servicio = tramo(f, 'servicio');
            return (
              <tr key={String(nombreGrupo(f, por))} className={pocos ? estilos.filaPocos : ''} title={pocos ? 'Pocos envíos: tómalo con cautela' : undefined}>
                <th scope="row">{nombre(f)}</th>
                <td>{entero(f.completos)}</td>
                {COLUMNAS_TABLA.slice(0, 3).map((c) => <td key={c.clave}>{horas(tramo(f, c.clave).mediana)}</td>)}
                <td>
                  <span className={estilos.celdaBarra}>
                    <span className={estilos.miniBarra} aria-hidden="true"><span style={{ width: `${((servicio.mediana ?? 0) / maximo) * 100}%` }} /></span>
                    <span title={`P90 ${horas(servicio.p90)}`}>{horas(servicio.mediana)}</span>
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
