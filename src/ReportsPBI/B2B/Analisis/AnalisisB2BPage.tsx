/*
 * Las páginas de medidas del informe B2BSalesOrder: Análisis temporada,
 * Análisis servicio por temporada, Previsión del mes e Incidencias y
 * devoluciones. Una sola página genérica: qué columnas, tarjetas y niveles
 * lleva cada una lo dice el servidor (`VISTAS` en `api/informes_b2b.py`), que
 * es también quien escribe el DAX con las medidas del modelo.
 *
 * La tabla es una matriz de hasta tres niveles. Cada nivel se pide al
 * desplegar su fila (con los valores de arriba como filtro), como hace la
 * matriz de Power BI: así un cliente con miles de pedidos no carga de golpe.
 */
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, FileText, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { parsearFechaISO } from '../../SgiRetail/fechasRetail';
import { claveDimension, type CampoModelo, type FilaResultado } from '../../SgiRetail/sgiretailDashboard';
import type { TipoPanelB2B } from '../accesoB2B';
import { B2BShell, useB2BPageAccess } from '../B2BShell';
import { BarraFiltrosB2B } from '../BarraFiltrosB2B';
import {
  MAX_FILAS_VISTA_B2B,
  useB2B,
  type ClaveVista,
  type ColumnaVistaB2B,
  type FiltrosVistaB2B,
  type MetadatosB2B,
  type ValorNivel,
} from '../clienteB2B';
import {
  fechaCorte,
  filtrosModeloB2B,
  nivelesDeVista,
  nombreTemporada,
  servicioHastaEfectivo,
  temporadaVista,
  textoNiveles,
  useFiltrosB2B,
} from '../filtrosB2B';
import estilos from './AnalisisB2BPage.module.css';
import { FichaPedidoB2B } from './FichaPedidoB2B';
import { formatear, valorOrdenable, type Celda } from './formatoB2B';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
const ENTERO = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });

/** Filas que se pintan de cada grupo antes de «Mostrar más». */
const PASO_FILAS = 200;

/** Qué explica cada página bajo la tabla (de dónde sale cada cifra). */
const NOTAS: Record<ClaveVista, string> = {
  temporada:
    'Pedidos B2B de la temporada hasta la fecha de corte, frente a la temporada anterior a la misma altura. «Sin reposición»: solo los pedidos hasta el inicio B2B de la anterior. Medidas del modelo B2BSalesOrder.',
  servicio:
    'Pedido original, cancelado y final; servido y facturado por la cadena de documentos (entrega → factura). Abonos y devoluciones abiertas, sobre los pedidos de la temporada elegida hasta la fecha de corte.',
  prevision:
    'Cartera con fecha fin de servicio hasta el día elegido (por defecto, el fin del mes en curso), como la matriz de Power BI con «Vence en el mes». Facturable = picking + asignada a stock + en tránsito. El cierre previsto suma lo facturado del mes, lo servido sin facturar y la cartera que vence; el adelanto es la cartera facturable que vence después del mes de cierre. Ojo: lo servido sin facturar es casi todo muestrario (las muestras a agentes no se facturan).',
  incidencias:
    'Importe cancelado por incidencia en pedidos de la temporada y su motivo; devoluciones y abonos sobre la venta. La evolución en rojo significa más cancelado que la temporada anterior.',
};

type Nodo = {
  /** Valores de cada nivel desde el primero hasta esta fila. */
  ruta: ValorNivel[];
  clave: string;
  nombre: string;
  fila: FilaResultado;
  /** Sin valor (en blanco) no se puede filtrar: no se despliega. */
  conValor: boolean;
};

type Rama =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'lista'; nodos: Nodo[]; truncada: boolean };

type Orden = { alias: string; descendente: boolean };

const RAIZ = '[]';

function claveRuta(ruta: ValorNivel[]): string {
  return JSON.stringify(ruta);
}

const FECHA_CORTA = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

/** Nombre de la fila: las fechas («2026-12-15T00:00:00») en dd/mm/aaaa. */
export function nombreDeValor(valor: ValorNivel): string {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}(T00:00:00)?$/u.test(valor)) {
    return FECHA_CORTA.format(new Date(`${valor.slice(0, 10)}T00:00:00Z`));
  }
  return String(valor);
}

function valorDeNivel(fila: FilaResultado, campo: CampoModelo): ValorNivel | null {
  const valor = fila[campo.columna];
  if (typeof valor === 'number') return valor;
  if (typeof valor === 'string' && valor.trim()) return valor;
  return null;
}

/** El nivel de pedido abre la ficha del pedido. */
export function esNivelPedido(campo: CampoModelo | undefined): boolean {
  return Boolean(campo && campo.tabla === 'PedidosB2B' && campo.columna === 'NumeroPedido');
}

function mensajeDe(error: unknown, defecto: string): string {
  return error instanceof Error ? error.message : defecto;
}

export function AnalisisB2BPage({ vista, tipo }: { vista: ClaveVista; tipo: TipoPanelB2B }) {
  const { cargando: cargandoPermisos, permitido } = useB2BPageAccess(tipo);
  const api = useB2B();
  const { filtros } = useFiltrosB2B();
  const [metadatos, setMetadatos] = useState<MetadatosB2B | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [totales, setTotales] = useState<FilaResultado | null>(null);
  const [errorTotales, setErrorTotales] = useState<string | null>(null);
  const [ramas, setRamas] = useState<Map<string, Rama>>(() => new Map());
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const [visibles, setVisibles] = useState<Map<string, number>>(() => new Map());
  const [orden, setOrden] = useState<Orden | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [fichaPedido, setFichaPedido] = useState<ValorNivel | null>(null);
  const cerrarFicha = useCallback(() => setFichaPedido(null), []);

  const definicion = metadatos?.vistas?.[vista] ?? null;
  const temporada = temporadaVista(filtros, metadatos, vista);
  const hasta = fechaCorte(filtros, metadatos);
  const niveles = nivelesDeVista(filtros, metadatos, vista);
  const modelo = useMemo(() => filtrosModeloB2B(filtros, metadatos), [filtros, metadatos]);
  const columnas = definicion?.columnas ?? [];
  const opcionesVista = definicion?.opciones ?? [];
  const servicioHasta = opcionesVista.includes('servicioHasta') ? servicioHastaEfectivo(filtros) : '';
  const totalLook = opcionesVista.includes('totalLook') ? filtros.totalLook : '';
  const muestrario = filtros.muestrario;
  const ordenEfectivo: Orden = orden ?? { alias: columnas[0]?.alias ?? '', descendente: true };

  // Todo lo que cambia la consulta, en una cadena: si cambia, se empieza de cero.
  const firma = JSON.stringify([vista, temporada, hasta, niveles.map(claveDimension), modelo, muestrario, servicioHasta, totalLook]);
  const contexto = useRef({ firma, niveles, base: null as Omit<FiltrosVistaB2B, 'agrupar' | 'padres'> | null });
  contexto.current = {
    firma,
    niveles,
    base: definicion && hasta
      ? { vista, temporada, hasta, ...modelo, muestrario, ...(servicioHasta ? { servicioHasta } : {}), ...(totalLook ? { totalLook } : {}) }
      : null,
  };

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((resultado) => { if (vivo) setMetadatos(resultado); }).catch((error: unknown) => {
      if (vivo) setErrorInicial(mensajeDe(error, 'No se pudo leer el modelo B2B.'));
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  /** Pide las filas que cuelgan de `ruta` (la raíz: el primer nivel). */
  const cargarRama = useCallback((ruta: ValorNivel[]) => {
    const { firma: firmaPedida, niveles: nivelesPedidos, base } = contexto.current;
    const nivel = nivelesPedidos[ruta.length];
    if (!base || !nivel) return;
    const clave = claveRuta(ruta);
    setRamas((actuales) => new Map(actuales).set(clave, { estado: 'cargando' }));
    void api.tabla({
      ...base,
      agrupar: nivel,
      padres: ruta.map((valor, indice) => ({ campo: nivelesPedidos[indice]!, valor })),
    }).then((filas) => {
      if (contexto.current.firma !== firmaPedida) return;
      const nodos = filas.map((fila): Nodo => {
        const valor = valorDeNivel(fila, nivel);
        const rutaHija = [...ruta, valor ?? ''];
        return {
          ruta: rutaHija,
          clave: claveRuta(rutaHija),
          nombre: valor === null ? '(En blanco)' : nombreDeValor(valor),
          fila,
          conValor: valor !== null,
        };
      });
      setRamas((actuales) => new Map(actuales).set(clave, { estado: 'lista', nodos, truncada: filas.length >= MAX_FILAS_VISTA_B2B }));
    }).catch((error: unknown) => {
      if (contexto.current.firma !== firmaPedida) return;
      setRamas((actuales) => new Map(actuales).set(clave, { estado: 'error', mensaje: mensajeDe(error, 'No se pudo consultar el modelo.') }));
    });
  }, [api]);

  // Filtros nuevos: fuera lo desplegado, y a por el primer nivel y los totales.
  useEffect(() => {
    setRamas(new Map());
    setAbiertos(new Set());
    setVisibles(new Map());
    const { base } = contexto.current;
    if (!base) return undefined;
    setRamas(new Map([[RAIZ, { estado: 'cargando' }]]));
    setTotales(null);
    setErrorTotales(null);
    const espera = window.setTimeout(() => {
      cargarRama([]);
      void api.totales({ ...base, agrupar: null, padres: [] }).then((fila) => {
        if (contexto.current.firma === firma) setTotales(fila);
      }).catch((error: unknown) => {
        if (contexto.current.firma === firma) setErrorTotales(mensajeDe(error, 'No se pudieron calcular los totales.'));
      });
    }, 180);
    return () => window.clearTimeout(espera);
    // `firma` resume todo lo que cambia la consulta; `definicion` llega con los metadatos.
  }, [api, cargarRama, firma, definicion]);

  const alternar = (nodo: Nodo) => {
    const abierto = abiertos.has(nodo.clave);
    setAbiertos((actuales) => {
      const nuevo = new Set(actuales);
      if (abierto) nuevo.delete(nodo.clave);
      else nuevo.add(nodo.clave);
      return nuevo;
    });
    const rama = ramas.get(nodo.clave);
    if (!abierto && (!rama || rama.estado === 'error')) cargarRama(nodo.ruta);
  };

  const ordenar = (alias: string) => setOrden((actual) => {
    const vigente = actual ?? ordenEfectivo;
    if (vigente.alias === alias) return { alias, descendente: !vigente.descendente };
    return { alias, descendente: alias !== '' };
  });

  const ordenados = useCallback((nodos: Nodo[]) => {
    const { alias, descendente } = ordenEfectivo;
    const copia = [...nodos];
    if (!alias) {
      copia.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }) * (descendente ? -1 : 1));
      return copia;
    }
    copia.sort((a, b) => {
      const va = valorOrdenable(a.fila[alias]);
      const vb = valorOrdenable(b.fila[alias]);
      if (va === null && vb === null) return a.nombre.localeCompare(b.nombre, 'es', { numeric: true });
      if (va === null) return 1;
      if (vb === null) return -1;
      return descendente ? vb - va : va - vb;
    });
    return copia;
  }, [ordenEfectivo]);

  const raiz = ramas.get(RAIZ);
  const termino = busqueda.trim().toLocaleLowerCase('es');
  const refresco = metadatos?.salud.ultimoRefresco?.endTime;
  const tarjetas = definicion?.tarjetas.length
    ? definicion.tarjetas.map((t) => ({ ...t, valor: totales?.[`t_${t.alias}`] }))
    : columnas.slice(0, 4).map((c) => ({ ...c, valor: totales?.[c.alias] }));

  if (cargandoPermisos) return <B2BShell><div className={estilos.estado}><span className={estilos.spinner} aria-hidden="true" />Comprobando acceso…</div></B2BShell>;
  if (!permitido) return <B2BShell><div className={estilos.estado}><h1>No tienes acceso a este panel</h1><Link to="/">Volver al portal</Link></div></B2BShell>;

  const filasCuerpo: JSX.Element[] = [];
  const pintarRama = (ruta: ValorNivel[], profundidad: number) => {
    const clave = claveRuta(ruta);
    const rama = ramas.get(clave);
    const sangria = { paddingLeft: `calc(var(--espacio-3) + ${profundidad * 22}px)` };
    if (!rama || rama.estado === 'cargando') {
      if (profundidad > 0) {
        filasCuerpo.push(
          <tr key={`${clave}-cargando`} className={estilos[`filaNivel${profundidad + 1}`]}>
            <th scope="row" style={sangria}><span className={estilos.cargandoFila}><RefreshCw size={13} aria-hidden="true" /> Cargando…</span></th>
            <td colSpan={columnas.length} />
          </tr>,
        );
      }
      return;
    }
    if (rama.estado === 'error') {
      filasCuerpo.push(
        <tr key={`${clave}-error`}>
          <td colSpan={columnas.length + 1} className={estilos.errorFila} style={sangria}>
            {rama.mensaje} <button type="button" className={estilos.enlaceBoton} onClick={() => cargarRama(ruta)}>Reintentar</button>
          </td>
        </tr>,
      );
      return;
    }
    const nodos = ordenados(profundidad === 0 && termino ? rama.nodos.filter((n) => n.nombre.toLocaleLowerCase('es').includes(termino)) : rama.nodos);
    if (!nodos.length) {
      filasCuerpo.push(
        <tr key={`${clave}-vacio`}>
          <td colSpan={columnas.length + 1} className={estilos.vacio}>
            {profundidad === 0 && termino ? `Nada coincide con «${busqueda.trim()}»` : 'Sin datos para estos filtros'}
          </td>
        </tr>,
      );
      return;
    }
    const tope = visibles.get(clave) ?? PASO_FILAS;
    const nivelHijo = niveles[profundidad + 1];
    const nivelPedido = esNivelPedido(niveles[profundidad]);
    for (const nodo of nodos.slice(0, tope)) {
      const desplegable = Boolean(nivelHijo) && nodo.conValor;
      const abierto = desplegable && abiertos.has(nodo.clave);
      filasCuerpo.push(
        <tr key={nodo.clave} className={estilos[`filaNivel${profundidad + 1}`]}>
          <th scope="row" style={sangria}>
            <span className={estilos.nombreFila}>
              {desplegable ? (
                <button
                  type="button"
                  className={estilos.botonExpandir}
                  onClick={() => alternar(nodo)}
                  aria-expanded={abierto}
                  aria-label={`${abierto ? 'Contraer' : 'Desplegar'} ${nodo.nombre}`}
                >
                  {abierto ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                </button>
              ) : <span className={estilos.botonExpandir} aria-hidden="true" />}
              <span className={estilos.textoFila} title={nodo.nombre}>{nodo.nombre}</span>
              {nivelPedido && nodo.conValor ? (
                <button type="button" className={estilos.botonFicha} onClick={() => setFichaPedido(nodo.ruta[nodo.ruta.length - 1] ?? null)} aria-label={`Ver la ficha del pedido ${nodo.nombre}`}>
                  <FileText size={13} aria-hidden="true" /> Ficha
                </button>
              ) : null}
            </span>
          </th>
          {columnas.map((columna) => <CeldaValor key={columna.alias} columna={columna} valor={nodo.fila[columna.alias]} />)}
        </tr>,
      );
      if (abierto) pintarRama(nodo.ruta, profundidad + 1);
    }
    if (nodos.length > tope) {
      filasCuerpo.push(
        <tr key={`${clave}-mas`}>
          <td colSpan={columnas.length + 1} className={estilos.filaMas} style={sangria}>
            Mostrando {ENTERO.format(tope)} de {ENTERO.format(nodos.length)}.{' '}
            <button type="button" className={estilos.enlaceBoton} onClick={() => setVisibles((v) => new Map(v).set(clave, tope + PASO_FILAS))}>
              Mostrar {ENTERO.format(Math.min(PASO_FILAS, nodos.length - tope))} más
            </button>
          </td>
        </tr>,
      );
    }
    if (rama.truncada) {
      filasCuerpo.push(
        <tr key={`${clave}-truncada`}>
          <td colSpan={columnas.length + 1} className={estilos.filaMas} style={sangria}>
            Solo las {ENTERO.format(MAX_FILAS_VISTA_B2B)} filas con más importe: añade filtros para ver el resto.
          </td>
        </tr>,
      );
    }
  };
  if (definicion) pintarRama([], 0);

  const titulo = definicion?.titulo ?? '';
  const nivelesTexto = textoNiveles(niveles);
  const cargandoRaiz = !raiz || raiz.estado === 'cargando';

  return (
    <B2BShell metadatos={metadatos}>
      <div className={estilos.contenido}>
        <CabeceraFija>
          <header className={estilos.cabecera}>
            <div>
              <span className={estilos.antetitulo}>B2B · Multimarca</span>
              <h1>{titulo || 'Cargando…'}</h1>
            </div>
            <p className={estilos.periodo}>
              {hasta && definicion ? (
                <strong>
                  {temporada ? `${temporada} · ${nombreTemporada(metadatos, temporada)}` : 'Todas las temporadas'}
                  {definicion.conFecha ? ` · pedidos hasta el ${FECHA.format(parsearFechaISO(hasta))}` : ''}
                  {servicioHasta ? ` · servicio hasta el ${FECHA.format(parsearFechaISO(servicioHasta))}` : ''}
                  {muestrario === 'sin' ? ' · sin muestrario' : muestrario === 'solo' ? ' · solo muestrario' : ''}
                </strong>
              ) : <strong>Cargando periodo…</strong>}
              <span className={estilos.refresco}>{refresco ? `Datos actualizados el ${FECHA_HORA.format(new Date(refresco))}` : 'Actualización del modelo no disponible'}</span>
            </p>
          </header>

          <BarraFiltrosB2B metadatos={metadatos} vista={vista} />
        </CabeceraFija>

        {errorInicial ? <Aviso titulo="No se pudo conectar al modelo B2B" mensaje={errorInicial} /> : null}
        {metadatos && !definicion ? <Aviso titulo="El servidor no conoce esta vista" mensaje="Actualiza la API (api/informes_b2b.py) a la versión con vistas de medidas." /> : null}
        {errorTotales ? <Aviso titulo="Los totales han fallado" mensaje={errorTotales} /> : null}
        {raiz?.estado === 'error' ? <Aviso titulo="La consulta de la tabla ha fallado" mensaje={raiz.mensaje} /> : null}

        {definicion ? (
          <section className={estilos.tarjetas} aria-label="Totales" aria-busy={!totales}>
            {tarjetas.map((t) => {
              const celda = totales ? formatear(t.valor, t.formato) : null;
              return (
                <div key={t.alias} className={estilos.tarjeta}>
                  <span className={estilos.tarjetaEtiqueta}>{t.etiqueta}</span>
                  <strong className={celda?.tono ? estilos[celda.tono] : ''}>{celda ? celda.texto : '…'}</strong>
                  {!t.disponible ? <small className={estilos.noDisponible}>Medida no publicada en el modelo</small> : null}
                </div>
              );
            })}
          </section>
        ) : null}

        {definicion ? (
          <section className={estilos.seccionTabla} aria-label={titulo}>
            <div className={estilos.cabeceraTabla}>
              <div>
                <h2>Detalle</h2>
                <span>{nivelesTexto ? `por ${nivelesTexto}` : ''}{raiz?.estado === 'lista' ? ` · ${ENTERO.format(raiz.nodos.length)} ${raiz.nodos.length === 1 ? 'fila' : 'filas'}` : ''}</span>
                {cargandoRaiz && definicion ? <span className={estilos.actualizando}><RefreshCw size={13} aria-hidden="true" /> Consultando…</span> : null}
              </div>
              <div className={estilos.accionesTabla}>
                <label className={estilos.buscar}>
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="search"
                    value={busqueda}
                    onChange={(evento) => setBusqueda(evento.target.value)}
                    placeholder={`Buscar ${niveles[0]?.etiqueta?.toLocaleLowerCase('es') ?? ''}`.trim()}
                    aria-label={`Buscar en ${niveles[0]?.etiqueta ?? 'el primer nivel'}`}
                  />
                </label>
                {abiertos.size ? (
                  <button type="button" className={estilos.botonSecundario} onClick={() => setAbiertos(new Set())}>
                    <ChevronsDownUp size={15} aria-hidden="true" /> Contraer todo
                  </button>
                ) : null}
              </div>
            </div>
            <div className={estilos.tablaDesplazable}>
              <table>
                <thead>
                  <tr>
                    <th scope="col" className={estilos.thNombre} aria-sort={ordenEfectivo.alias === '' ? (ordenEfectivo.descendente ? 'descending' : 'ascending') : 'none'}>
                      <button type="button" className={estilos.botonOrden} onClick={() => ordenar('')}>
                        {nivelesTexto || 'Nivel'}
                        <IconoOrden activo={ordenEfectivo.alias === ''} descendente={ordenEfectivo.descendente} />
                      </button>
                    </th>
                    {columnas.map((c) => (
                      <th
                        key={c.alias}
                        scope="col"
                        aria-sort={ordenEfectivo.alias === c.alias ? (ordenEfectivo.descendente ? 'descending' : 'ascending') : 'none'}
                        title={c.disponible ? undefined : 'Esta medida no está publicada en el modelo'}
                      >
                        <button type="button" className={estilos.botonOrden} onClick={() => ordenar(c.alias)}>
                          {c.etiqueta}
                          <IconoOrden activo={ordenEfectivo.alias === c.alias} descendente={ordenEfectivo.descendente} />
                        </button>
                      </th>
                    ))}
                  </tr>
                  <tr className={estilos.filaTotal}>
                    <th scope="row">Total</th>
                    {columnas.map((c) => <CeldaValor key={c.alias} columna={c} valor={totales?.[c.alias]} pendiente={!totales} />)}
                  </tr>
                </thead>
                <tbody>
                  {cargandoRaiz ? (
                    <tr><td colSpan={columnas.length + 1} className={estilos.vacio}><span className={estilos.spinner} aria-hidden="true" /> Cargando…</td></tr>
                  ) : filasCuerpo}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <p className={estilos.nota}>{NOTAS[vista]}</p>
        {fichaPedido !== null ? <FichaPedidoB2B pedido={fichaPedido} alCerrar={cerrarFicha} /> : null}
      </div>
    </B2BShell>
  );
}

function CeldaValor({ columna, valor, pendiente = false }: { columna: ColumnaVistaB2B; valor: unknown; pendiente?: boolean }) {
  const celda: Celda = pendiente ? { texto: '…', tono: 'neutro' } : formatear(valor, columna.formato);
  return <td className={celda.tono ? estilos[celda.tono] : undefined}>{celda.texto}</td>;
}

function IconoOrden({ activo, descendente }: { activo: boolean; descendente: boolean }) {
  if (!activo) return <span className={estilos.iconoOrden} aria-hidden="true" />;
  return descendente
    ? <ArrowDown size={13} className={estilos.iconoOrden} aria-hidden="true" />
    : <ArrowUp size={13} className={estilos.iconoOrden} aria-hidden="true" />;
}

function Aviso({ titulo, mensaje }: { titulo: string; mensaje: string }) {
  return (
    <div className={estilos.error} role="alert">
      <strong>{titulo}</strong>
      <p>{mensaje}</p>
    </div>
  );
}
