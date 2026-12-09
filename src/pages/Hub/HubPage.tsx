/*
 * La portada del portal. Manda el catálogo propio de paneles React
 * (catalogo/catalogoReact.ts), agrupado por área. Cada panel es una tarjeta
 * con sus cifras clave al día (pages/Hub/indicadoresHome.ts): la portada ya
 * contesta, y la tarjeta lleva al detalle. Debajo, lo que aún vive en Power BI
 * (los informes incrustados del catálogo de SharePoint/Dataverse).
 *
 * Los paneles React no dependen del catálogo de Power BI: un fallo leyendo ese
 * catálogo solo afecta a su sección, y un fallo en las cifras de una tarjeta
 * solo a esa tarjeta.
 */
import { ArrowRight, Briefcase, Clock, Landmark, Plus, Presentation, Search, Sparkles, Store, Truck, Warehouse, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useConfiguracion } from '../../app/configuracion';
import { AREAS, CATALOGO_REACT, buscarEnCatalogo, entradasDeArea, puedeVerPanelReact, type AreaReact, type EntradaCatalogo } from '../../catalogo/catalogoReact';
import { iconoDe } from '../../catalogo/iconos';
import { useVisitasReact } from '../../catalogo/visitasReact';
import { useEstadoPaneles } from '../../data/estadoPaneles';
import { agruparPorInforme } from '../../domain/paneles';
import { urlDeSolicitud } from '../../domain/solicitudes';
import type { Departamento, GrupoInforme } from '../../domain/types';
import { useAcceso, useDepartamentosVisibles, usePanelesVisibles } from '../../hooks/useAcceso';
import { useRecientes } from '../../hooks/useRecientes';
import { AvisoDeError } from '../../ui/AvisoDeCarga';
import { Modal } from '../../ui/Modal';
import { useVisorPanel } from '../../ui/VisorPanel';
import { CommandPalette } from '../Buscador/CommandPalette';
import { usePlan } from '../../ReportsPBI/B2B/PlanServicio/clientePlan';
import { useB2B } from '../../ReportsPBI/B2B/clienteB2B';
import { useCompras } from '../../ReportsPBI/Compras/clienteCompras';
import { useFinanzas } from '../../ReportsPBI/Finanzas/clienteFinanzas';
import { useSgiRetail } from '../../ReportsPBI/SgiRetail/sgiretailDashboard';
import { useTransport } from '../../ReportsPBI/Transport/clienteTransport';
import { useStock } from '../../ReportsPBI/Stock/clienteStock';
import { INDICADORES, type ClientesHome, type Indicador, type ResumenTarjeta } from './indicadoresHome';
import estilos from './HubPage.module.css';

const ICONO_AREA: Record<AreaReact, LucideIcon> = {
  direccion: Presentation,
  retail: Store,
  b2b: Briefcase,
  logistica: Truck,
  compras: Warehouse,
  finanzas: Landmark,
};

function acento(color: string): CSSProperties {
  return { '--local-acento': `var(--${color})` } as CSSProperties;
}

function colorDeArea(id: AreaReact): string {
  return AREAS.find((a) => a.id === id)?.color ?? 'primario';
}

export function HubPage() {
  const { urlSolicitudes, contactoSoporte } = useConfiguracion();
  const { usuario } = useAcceso();
  const { paneles, cargando } = usePanelesVisibles();
  const { departamentos } = useDepartamentosVisibles();
  const { paneles: recientes } = useRecientes();
  const visitas = useVisitasReact();
  const { abrirPanel } = useVisorPanel();
  const { error, recargar } = useEstadoPaneles();
  const [buscadorAbierto, setBuscadorAbierto] = useState(false);
  const [consulta, setConsulta] = useState('');
  const clientes = useClientesHome();

  const visibles = useMemo(() => CATALOGO_REACT.filter((e) => puedeVerPanelReact(e, usuario)), [usuario]);
  const encontrados = useMemo(() => buscarEnCatalogo(consulta, visibles), [consulta, visibles]);
  const informes = useMemo(() => agruparPorInforme(paneles), [paneles]);
  const porNombre = useMemo(() => new Map<string, Departamento>(departamentos.map((d) => [d.nombre, d])), [departamentos]);
  const buscando = consulta.trim().length > 0;
  const nombre = usuario?.nombre?.split(/\s+/u)[0];
  const nuevos = visibles.filter((e) => e.estado === 'pruebas');
  const atajos = visitas.length ? visitas.slice(0, 5) : nuevos.slice(0, 5);

  return (
    <div className={estilos.pagina}>
      <section className={estilos.entrada}>
        <div className={estilos.entradaTexto}>
          <span className={estilos.saludo}>{nombre ? `Hola, ${nombre}` : 'Portal BI'}</span>
          <h1 className={estilos.titular}>¿Qué quieres mirar hoy?</h1>
          <p className={estilos.cifras}>
            <strong>{visibles.length}</strong> paneles en {AREAS.filter((a) => entradasDeArea(a.id, visibles).length).length} áreas
            {nuevos.length ? <> · <strong>{nuevos.length}</strong> nuevos en pruebas</> : null}
            {' · '}
            <button type="button" className={estilos.enlace} onClick={() => setBuscadorAbierto(true)}>buscar también en Power BI</button>
          </p>
        </div>
        <label className={estilos.buscador}>
          <Search className={estilos.buscadorIcono} size={18} strokeWidth={2} aria-hidden="true" />
          <input
            type="search"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            placeholder="Busca un panel: ventas, servicio, balance, entradas…"
            aria-label="Buscar un panel"
          />
          {buscando ? (
            <button type="button" className={estilos.limpiar} onClick={() => setConsulta('')} aria-label="Borrar la búsqueda"><X size={16} aria-hidden="true" /></button>
          ) : null}
        </label>
      </section>

      {atajos.length && !buscando ? (
        <nav className={estilos.atajos} aria-label={visitas.length ? 'Seguir donde lo dejaste' : 'Novedades'}>
          <span className={estilos.atajosTitulo}>
            {visitas.length ? <><Clock size={14} aria-hidden="true" /> Seguir donde lo dejaste</> : <><Sparkles size={14} aria-hidden="true" /> Novedades</>}
          </span>
          {atajos.map((e) => {
            const Icono = iconoDe(e.icono);
            return (
              <Link key={e.id} to={e.ruta} className={estilos.atajo} style={acento(colorDeArea(e.area))}>
                <span className={estilos.atajoIcono}><Icono size={13} aria-hidden="true" /></span>
                {e.titulo}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {buscando ? (
        <section className={estilos.area} aria-live="polite">
          <header className={estilos.areaCabecera}>
            <div>
              <h2>{encontrados.length ? `${encontrados.length} ${encontrados.length === 1 ? 'panel' : 'paneles'} para «${consulta.trim()}»` : `Nada para «${consulta.trim()}»`}</h2>
              {!encontrados.length ? (
                <p>Prueba con otra palabra, o <button type="button" className={estilos.enlace} onClick={() => setBuscadorAbierto(true)}>busca en los informes de Power BI</button>.</p>
              ) : null}
            </div>
          </header>
          <div className={estilos.rejilla}>{encontrados.map((e) => <TarjetaPanel key={e.id} entrada={e} clientes={clientes} conArea />)}</div>
        </section>
      ) : (
        <>
          <div className={estilos.areas}>
            {AREAS.map((area) => {
              const entradas = entradasDeArea(area.id, visibles);
              if (!entradas.length) return null;
              const Icono = ICONO_AREA[area.id];
              return (
                <section
                  key={area.id}
                  id={`area-${area.id}`}
                  className={estilos.area}
                  style={{ ...acento(area.color), '--local-columnas': Math.min(entradas.length, 4) } as CSSProperties}
                  aria-labelledby={`titulo-${area.id}`}
                >
                  <header className={estilos.areaCabecera}>
                    <span className={estilos.areaIcono}><Icono size={19} strokeWidth={1.8} aria-hidden="true" /></span>
                    <div>
                      <h2 id={`titulo-${area.id}`}>{area.nombre}</h2>
                      <p>{area.lema}</p>
                    </div>
                    <span className={estilos.areaCuenta}>{entradas.length} {entradas.length === 1 ? 'panel' : 'paneles'}</span>
                  </header>
                  <div className={estilos.rejilla}>
                    {entradas.map((e) => <TarjetaPanel key={e.id} entrada={e} clientes={clientes} />)}
                  </div>
                </section>
              );
            })}
          </div>

          <section className={estilos.seccion}>
            <div className={estilos.seccionCabecera}>
              <div>
                <h2 className={estilos.seccionTitulo}>Informes en Power BI</h2>
                <p className={estilos.seccionNota}>Lo que todavía no está en el portal: se abre el informe de Power BI de siempre.</p>
              </div>
              {departamentos.length ? (
                <nav className={estilos.departamentos} aria-label="Por departamento">
                  {departamentos.map((d) => (
                    <Link key={d.id} className={estilos.departamento} to={`/departamento/${d.id}`}>
                      <span className={estilos.punto} style={{ background: d.color }} aria-hidden="true" />
                      {d.nombre}
                      <span className={estilos.departamentoCuenta}>{d.totalInformes}</span>
                    </Link>
                  ))}
                </nav>
              ) : null}
            </div>
            {error ? <AvisoDeError error={error} reintentar={() => void recargar()} contacto={contactoSoporte} /> : null}
            {cargando ? <p className={estilos.seccionNota}>Buscando lo que puedes ver…</p> : null}
            <ul className={estilos.informes}>
              {informes.map((informe) => (
                <FilaInforme key={informe.reportId} informe={informe} departamento={porNombre.get(informe.paneles[0]?.departamento ?? '')} />
              ))}
              {urlSolicitudes ? <FilaSolicitud url={urlSolicitudes} contacto={contactoSoporte} /> : null}
            </ul>
            {recientes.length > 0 ? (
              <div className={estilos.fila}>
                <span className={estilos.etiquetaFila}>Últimos abiertos en Power BI:</span>
                {recientes.map((panel) => (
                  <button key={panel.id} type="button" className={estilos.recientePBI} onClick={() => abrirPanel(panel)}>
                    <span className={estilos.punto} style={{ background: porNombre.get(panel.departamento)?.color ?? 'var(--primario)' }} aria-hidden="true" />
                    {panel.nombre}
                  </button>
                ))}
              </div>
            ) : null}
          </section>
        </>
      )}

      {buscadorAbierto ? <CommandPalette alCerrar={() => setBuscadorAbierto(false)} /> : null}
    </div>
  );
}

function useClientesHome(): ClientesHome {
  const retail = useSgiRetail();
  const b2b = useB2B();
  const plan = usePlan();
  const transport = useTransport();
  const compras = useCompras();
  const finanzas = useFinanzas();
  const stock = useStock();
  return useMemo(() => ({ retail, b2b, plan, transport, compras, finanzas, stock }), [retail, b2b, plan, transport, compras, finanzas, stock]);
}

type EstadoTarjeta = { cargando: true } | { cargando: false; resumen: ResumenTarjeta | null; error?: boolean };

function useResumen(id: string, clientes: ClientesHome): EstadoTarjeta {
  const [estado, setEstado] = useState<EstadoTarjeta>({ cargando: true });
  useEffect(() => {
    const cargar = INDICADORES[id];
    if (!cargar) {
      setEstado({ cargando: false, resumen: null });
      return undefined;
    }
    let vivo = true;
    setEstado({ cargando: true });
    cargar(clientes)
      .then((resumen) => { if (vivo) setEstado({ cargando: false, resumen }); })
      .catch((e: unknown) => {
        console.warn(`Cifras de la tarjeta «${id}»:`, e);
        if (vivo) setEstado({ cargando: false, resumen: null, error: true });
      });
    return () => { vivo = false; };
  }, [id, clientes]);
  return estado;
}

function Delta({ delta }: { delta: Indicador['delta'] }) {
  if (!delta) return null;
  const clase = delta.tono === 'bueno' ? estilos.bueno : delta.tono === 'malo' ? estilos.malo : estilos.neutro;
  return <span className={`${estilos.delta} ${clase}`}>{delta.texto}</span>;
}

/** Un panel: su pregunta y sus cifras clave de hoy; toda la tarjeta lleva al panel. */
function TarjetaPanel({ entrada, clientes, conArea = false }: { entrada: EntradaCatalogo; clientes: ClientesHome; conArea?: boolean }) {
  const Icono = iconoDe(entrada.icono);
  const area = AREAS.find((a) => a.id === entrada.area);
  const estado = useResumen(entrada.id, clientes);
  const resumen = estado.cargando ? null : estado.resumen;
  return (
    <Link to={entrada.ruta} className={estilos.tarjeta} style={acento(area?.color ?? 'primario')} title={entrada.descripcion} aria-busy={estado.cargando}>
      <div className={estilos.tarjetaCabecera}>
        <span className={estilos.tarjetaIcono}><Icono size={16} strokeWidth={1.9} aria-hidden="true" /></span>
        <span className={estilos.tarjetaTitulo}>
          <strong>
            {entrada.titulo}
            {entrada.estado === 'pruebas' ? <span className={estilos.nuevo}>Nuevo</span> : null}
            {conArea && area ? <span className={estilos.chipArea}>{area.nombre}</span> : null}
          </strong>
          <span>{entrada.pregunta}</span>
        </span>
        <ArrowRight className={estilos.tarjetaFlecha} size={16} aria-hidden="true" />
      </div>

      {estado.cargando ? (
        <>
          <div className={estilos.principal}>
            <span className={`${estilos.esqueleto}`} style={{ width: '40%' }} />
            <span className={`${estilos.esqueleto} ${estilos.esqueletoGrande}`} />
          </div>
          <div className={estilos.otros}>
            <span className={estilos.esqueleto} />
            <span className={estilos.esqueleto} />
          </div>
        </>
      ) : resumen ? (
        <>
          <div className={estilos.principal}>
            <span className={estilos.etiqueta}>{resumen.principal.etiqueta}</span>
            <span className={estilos.cifra}>
              <strong title={resumen.principal.valor}>{resumen.principal.valor}</strong>
              <Delta delta={resumen.principal.delta} />
            </span>
            {resumen.principal.detalle ? <span className={estilos.detalle}>{resumen.principal.detalle}</span> : null}
          </div>
          <div className={estilos.otros}>
            {resumen.otros.map((o) => (
              <span key={o.etiqueta} className={estilos.otro}>
                <span className={estilos.etiqueta}>{o.etiqueta}</span>
                <strong title={o.valor}>{o.valor}</strong>
                <Delta delta={o.delta} />
              </span>
            ))}
          </div>
          {resumen.contexto ? <span className={estilos.contexto}>{resumen.contexto}</span> : null}
        </>
      ) : (
        <p className={estilos.sinCifras}>{estado.error ? 'Ahora no se pueden leer sus cifras: abre el panel.' : entrada.descripcion}</p>
      )}
    </Link>
  );
}

function FilaInforme({ informe, departamento }: { informe: GrupoInforme; departamento?: Departamento }) {
  const { abrirPanel } = useVisorPanel();
  const primero = informe.paneles[0];
  if (!primero) return null;
  return (
    <li>
      <button type="button" className={estilos.informe} onClick={() => abrirPanel(primero)}>
        <span className={estilos.punto} style={{ background: departamento?.color ?? 'var(--primario)' }} aria-hidden="true" />
        <span className={estilos.informeTexto}>
          {informe.pregunta ?? informe.titulo}
          {departamento ? <small>{departamento.nombre}</small> : null}
        </span>
        <ArrowRight size={15} aria-hidden="true" />
      </button>
    </li>
  );
}

/** Pedir un informe que falta: se abre la app de solicitudes en un modal, sin salir del portal. */
function FilaSolicitud({ url, contacto }: { url: string; contacto: string }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <li>
      <button type="button" className={`${estilos.informe} ${estilos.solicitud}`} onClick={() => setAbierta(true)}>
        <span className={estilos.solicitudIcono} aria-hidden="true"><Plus size={14} /></span>
        <span className={estilos.informeTexto}>
          ¿Tu pregunta no está aquí?
          <small>Pide el informe que falta o avisa de un dato que no cuadra</small>
        </span>
        <ArrowRight size={15} aria-hidden="true" />
      </button>
      {abierta ? (
        <Modal
          titulo="Pedir un informe o avisar de un dato"
          subtitulo={`Se abre el alta de una solicitud. La recoge ${contacto}.`}
          ancho="pantalla"
          alCerrar={() => setAbierta(false)}
        >
          <iframe className={estilos.marco} src={urlDeSolicitud(url)} title="Gestión de proyectos" />
        </Modal>
      ) : null}
    </li>
  );
}
