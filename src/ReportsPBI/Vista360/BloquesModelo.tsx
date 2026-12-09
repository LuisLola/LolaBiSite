/*
 * Bloques de un modelo que comparten la vista 360 de Retail y la de B2B: su
 * stock en toda la red (modelo Stock) y sus compras al proveedor (Compras).
 */
import type { FilaAbierta, ResumenCompras } from '../Compras/clienteCompras';
import { entero, euros, unidadesCortas } from '../Stock/analisisStock';
import type { MetadatosStock } from '../Stock/clienteStock';
import type { FichaModeloColor } from './cliente360';
import { BarraApilada, Bloque, Cifra, estilos360 as estilos, type Carga } from './Comun360';
import { fechaCorta, resumirStockModelo, type FilaStockModelo } from './vista360';

export function BloqueStockModelo({ referencia, mdStock, errorStock, carga, titulo = 'Stock en la red y en centrales' }: {
  referencia: string;
  mdStock: MetadatosStock | null;
  errorStock: string | null;
  carga: Carga<FilaStockModelo[]>;
  titulo?: string;
}) {
  const combinado: Carga<FilaStockModelo[]> = errorStock ? { datos: null, error: errorStock } : mdStock ? carga : { datos: null, error: null };
  return (
    <Bloque titulo={titulo} fuente="Stock · foto actual de todos los almacenes" carga={combinado} vacio={(f) => !f.length} ancho="doble">
      {(filas) => {
        const r = resumirStockModelo(filas, mdStock!);
        const tiendas = r.grupos.filter((g) => g.venta).flatMap((g) => g.almacenes).sort((a, b) => b.unidades - a.unidades);
        return (
          <>
            <div className={estilos.cifras}>
              <Cifra etiqueta="Total en la red" valor={`${entero(r.total)} uds`} destacada />
              <Cifra etiqueta="En tiendas" valor={`${entero(r.enTiendas)} uds`} detalle={`${tiendas.length} puntos de venta`} />
              <Cifra etiqueta="En centrales" valor={`${entero(r.centralFisico)} uds`} detalle={`${entero(r.centralLibre)} libres`} />
              <Cifra etiqueta="En camino" valor={`${entero(r.enCamino)} uds`} detalle="en tránsitos" />
            </div>
            <BarraApilada
              formato={(v) => `${unidadesCortas(v)} uds`}
              tramos={r.grupos.map((g) => ({
                clave: g.venta ? 'tiendas' : ['transito', 'transitoTienda'].includes(g.grupo) ? 'camino' : ['rmt', 'dc'].includes(g.grupo) ? 'centrales' : 'otros',
                etiqueta: g.nombre,
                valor: g.unidades,
              }))}
            />
            {r.porColor.length > 1 ? (
              <p className={estilos.nota}>Por color: {r.porColor.map((c) => `${c.nombre} ${entero(c.fisico)} uds (${entero(c.libreCentral)} libres en central)`).join(' · ')}</p>
            ) : null}
            {tiendas.length ? (
              <p className={estilos.nota}>
                Tiendas con más stock: {tiendas.slice(0, 6).map((t) => `${t.almacen.nombre} (${entero(t.unidades)})`).join(', ')}
                {tiendas.length > 6 ? ` y ${tiendas.length - 6} más` : ''}.
              </p>
            ) : null}
            <span className={estilos.nota}>Referencia {referencia}. Libre = físico − comprometido, almacén a almacén.</span>
          </>
        );
      }}
    </Bloque>
  );
}

export function BloqueComprasModelo({ carga, fichas }: {
  carga: Carga<[ResumenCompras | null, FilaAbierta[]]>;
  /** Para poner nombre a los colores (por código de color). */
  fichas?: Map<string, FichaModeloColor>;
}) {
  const color = (k: string | null | undefined) => {
    for (const f of fichas?.values() ?? []) if (f.codigoColor === k) return f.color ?? k;
    return k ?? '—';
  };
  return (
    <Bloque titulo="Compras al proveedor" fuente="Compras · pedidos de compra de la referencia" carga={carga}
      vacio={([resumen]) => !resumen || !resumen.unidades}>
      {([resumen, abiertas]) => (
        <>
          <div className={estilos.cifras}>
            <Cifra etiqueta="Pedido a proveedor" valor={`${entero(resumen!.unidades)} uds`} detalle={`${entero(resumen!.pedidos)} pedidos · ${euros(resumen!.importe)}`} destacada />
            <Cifra etiqueta="Recibido" valor={`${entero(resumen!.recibidas)} uds`} detalle={`${entero(resumen!.almacen)} ya en almacén`} />
            <Cifra etiqueta="En tránsito" valor={`${entero(resumen!.transito)} uds`} detalle="con entrada, sin llegar" />
            <Cifra etiqueta="Pendiente de entrada" valor={`${entero(resumen!.pendiente)} uds`} detalle={resumen!.atrasado ? `${entero(resumen!.atrasado)} con fecha pasada` : 'sin retrasos'} />
          </div>
          {abiertas.length ? (
            <div className={estilos.tablaMarco}>
              <table className={estilos.tabla}>
                <thead><tr><th>Color sin entrada</th><th>Uds</th><th>Llegada prevista</th></tr></thead>
                <tbody>
                  {abiertas.map((a) => (
                    <tr key={`${a.Referencia_modelo}-${a.Codigo_de_color}`}>
                      <td>{color(a.Codigo_de_color)}</td>
                      <td>{entero(a.sinEntrada)}</td>
                      <td>{a.previstaDesde ? `${fechaCorta(a.previstaDesde)}${a.previstaHasta && a.previstaHasta !== a.previstaDesde ? ` – ${fechaCorta(a.previstaHasta)}` : ''}` : 'sin fecha'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className={estilos.nota}>Nada pedido al proveedor sin entrada: lo pendiente ya está en tránsito o recibido.</p>}
          {resumen!.previstaHasta ? <p className={estilos.nota}>Recepción prevista de los pedidos: {fechaCorta(resumen!.previstaDesde)} – {fechaCorta(resumen!.previstaHasta)}.</p> : null}
        </>
      )}
    </Bloque>
  );
}
