/*
 * Comité · Cancelaciones y devoluciones multimarca, temporada contra su
 * comparable, por motivo: importe, % del total y % sobre el pedido neto.
 * Datos: informe `motivos` de B2B (el mismo del panel «Cancelaciones y
 * devoluciones»): temporada completa, sin fecha de corte, sin muestrario.
 */
import { useB2B, type FilaMotivo, type TipoMotivo } from '../B2B/clienteB2B';
import { useCarga } from './clienteComite';
import { cuota, formato, numero, puntos } from './comite';
import { Bloque, Estado, Evol } from './Piezas';
import estilos from './Comite.module.css';

const TIPOS: { tipo: TipoMotivo; titulo: string }[] = [
  { tipo: 'cancelacion', titulo: 'Cancelaciones por motivo' },
  { tipo: 'devolucion', titulo: 'Devoluciones por motivo' },
];

export function PaginaCancelaciones({ temporada, comparada }: { temporada: string; comparada: string | null }) {
  const api = useB2B();
  const datos = useCarga(
    () =>
      Promise.all(
        TIPOS.map(async ({ tipo }) => {
          const base = { tipo, temporada, valores: [], textos: [], muestrario: 'sin' as const };
          const [filas, total] = await Promise.all([api.motivos(base), api.totalMotivos(base)]);
          return { filas, total };
        }),
      ),
    [api, temporada],
  );
  return (
    <>
      <p className={estilos.nota}>
        Temporada {temporada} completa contra {comparada ?? 'la anterior'}, importes netos sin muestrario. % s/ pedido = importe / pedido neto vivo
        de la temporada (sin anulados ni incidencias). La fecha de corte no se aplica: como en Bi2Go, se mira la temporada entera.
      </p>
      <Estado cargando={datos.cargando} error={datos.error}>
        <div className={estilos.pila}>
          {TIPOS.map((t, i) => {
            const d = datos.datos?.[i];
            return (
              <Bloque key={t.tipo} titulo={t.titulo} detalle={`${temporada} vs ${comparada ?? '—'}`}>
                {d ? <TablaMotivos filas={d.filas} total={d.total} temporada={temporada} comparada={comparada} /> : null}
              </Bloque>
            );
          })}
        </div>
      </Estado>
    </>
  );
}

function TablaMotivos({ filas, total, temporada, comparada }: { filas: FilaMotivo[]; total: FilaMotivo | null; temporada: string; comparada: string | null }) {
  const totA = numero(total?.actual);
  const totC = numero(total?.comparada);
  const pedA = numero(total?.pedido);
  const pedC = numero(total?.pedidoComparada);
  // Importes netos negativos: se enseñan en positivo (lo cancelado o devuelto).
  const abs = (v: unknown) => (numero(v) === null ? null : Math.abs(numero(v)!));
  const orden = [...filas].sort((a, b) => (abs(b.actual) ?? 0) - (abs(a.actual) ?? 0));
  const fila = (nombre: string, actual: unknown, comp: unknown, clase?: string) => (
    <tr key={nombre} className={clase}>
      <td>{nombre}</td>
      <td className={estilos.inicioGrupo}>{formato.euros(abs(actual))}</td>
      <td>{formato.pct(cuota(abs(actual), abs(totA)))}</td>
      <td>{formato.pct(cuota(abs(actual), pedA), 2)}</td>
      <td className={estilos.inicioGrupo}>{formato.euros(abs(comp))}</td>
      <td>{formato.pct(cuota(abs(comp), abs(totC)))}</td>
      <td>{formato.pct(cuota(abs(comp), pedC), 2)}</td>
      <td className={estilos.inicioGrupo}>
        <Evol valor={puntos(cuota(abs(actual), pedA), cuota(abs(comp), pedC))} unidad="p.p." alReves />
      </td>
    </tr>
  );
  return (
    <div className={estilos.desplazable}>
      <table className={estilos.tabla}>
        <thead>
          <tr className={estilos.grupoCabecera}>
            <th />
            <th colSpan={3} className={estilos.inicioGrupo}>{temporada}</th>
            <th colSpan={3} className={estilos.inicioGrupo}>{comparada ?? 'Comparable'}</th>
            <th className={estilos.inicioGrupo} />
          </tr>
          <tr>
            <th scope="col">Motivo</th>
            <th scope="col" className={estilos.inicioGrupo}>Importe</th>
            <th scope="col">% total</th>
            <th scope="col">% s/ pedido</th>
            <th scope="col" className={estilos.inicioGrupo}>Importe</th>
            <th scope="col">% total</th>
            <th scope="col">% s/ pedido</th>
            <th scope="col" className={estilos.inicioGrupo}>Dif. s/ pedido</th>
          </tr>
        </thead>
        <tbody>
          {orden.map((f) => fila(String(f.motivo ?? 'Sin motivo'), f.actual, f.comparada))}
          {fila('Total', total?.actual, total?.comparada, estilos.filaTotal)}
        </tbody>
      </table>
      <p className={estilos.nota}>
        Pedido neto {temporada}: {formato.euros(pedA)} · {comparada}: {formato.euros(pedC)}
      </p>
    </div>
  );
}
