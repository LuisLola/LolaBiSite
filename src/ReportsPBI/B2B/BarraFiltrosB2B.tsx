/*
 * Controles de los filtros compartidos de B2B (ver filtrosB2B.ts).
 *
 *   · BarraFiltrosB2B: temporada, fecha de corte, marca, categoría, desglose,
 *     orden y top a la vista; los filtros en uso como etiquetas que se quitan.
 *   · PanelFiltrosB2B: todos los filtros, en el cajón lateral del marco.
 */
import { CalendarDays, ChevronDown, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { CampoTexto, SelectorMultiple } from '../SgiRetail/BarraFiltrosRetail';
import estilos from '../SgiRetail/BarraFiltrosRetail.module.css';
import { claveDimension, etiquetaCampo, type CampoModelo } from '../SgiRetail/sgiretailDashboard';
import type { ClaveVista, MetadatosB2B } from './clienteB2B';
import { useAbrirFiltrosB2B } from './contextoB2B';
import {
  ETIQUETAS_FILTRO,
  OPCIONES_TOP_N_B2B,
  OPCIONES_MUESTRARIO,
  OPCIONES_TOTAL_LOOK,
  ORDENES_RANKING,
  fechaCorte,
  finDeMes,
  opcionesNivelVista,
  servicioHastaEfectivo,
  filtrosActivosB2B,
  nivelesB2B,
  nivelesDeVista,
  temporadaEfectiva,
  temporadaVista,
  useFiltrosB2B,
  type ClaveFiltroLista,
  type NivelesVista,
} from './filtrosB2B';

/** Filtros que van a la vista en la barra; el resto, en «Más filtros». */
const EN_BARRA: ClaveFiltroLista[] = ['marca', 'categoria'];

const PLURALES: Record<ClaveFiltroLista, string> = {
  agente: 'agentes',
  grupoCliente: 'grupos',
  pais: 'países',
  categoria: 'categorías',
  marca: 'marcas',
  familiaAgregada: 'familias',
  familia: 'familias',
  subfamilia: 'subfamilias',
  totalLook: 'valores',
};

/**
 * Sin `vista`: la barra del ranking (dos niveles, orden y top si `conRanking`).
 * Con `vista`: la de una página de medidas (tres niveles; sin «Todas» si la
 * vista exige temporada; sin fecha de corte si va con el mes de hoy).
 */
export function BarraFiltrosB2B({ metadatos, conRanking = false, vista, soloTemporada = false, temporadaLibre }: {
  metadatos: MetadatosB2B | null;
  conRanking?: boolean;
  vista?: ClaveVista;
  /** Páginas que comparan una temporada entera con su comparable: sin «Todas», sin fecha y sin desglose. */
  soloTemporada?: boolean;
  /**
   * Páginas por calendario (Facturado y abierto): la temporada es un filtro
   * opcional de la propia página (con «Todas», por defecto), no la compartida;
   * sin fecha de pedidos y sin desglose.
   */
  temporadaLibre?: { valor: string; alCambiar: (codigo: string) => void };
}) {
  const abrirMasFiltros = useAbrirFiltrosB2B();
  const { filtros, cambiar, quitarFiltros } = useFiltrosB2B();
  const activos = filtrosActivosB2B(filtros, metadatos);
  const ocultos = activos.filter((a) => !EN_BARRA.includes(a.id as ClaveFiltroLista)).length;
  const definicion = vista ? metadatos?.vistas?.[vista] : undefined;
  const elegida = vista ? temporadaVista(filtros, metadatos, vista) : temporadaEfectiva(filtros, metadatos);
  const temporada = temporadaLibre ? temporadaLibre.valor : soloTemporada && !elegida ? (metadatos?.temporadaActual ?? '') : elegida;
  const sinDesglose = soloTemporada || !!temporadaLibre;
  const conTodas = !!temporadaLibre || (!definicion?.temporadaObligatoria && !soloTemporada);
  const conFecha = !sinDesglose && (definicion?.conFecha ?? true);
  const opciones = definicion?.opciones ?? [];
  const conServicio = opciones.includes('servicioHasta');
  const conTotalLook = opciones.includes('totalLook');
  const hasta = fechaCorte(filtros, metadatos);
  const niveles: Array<CampoModelo | null> = vista
    ? [0, 1, 2].map((i) => nivelesDeVista(filtros, metadatos, vista)[i] ?? null)
    : nivelesB2B(filtros, metadatos);
  const indices = niveles.map((_, i) => i);

  const cambiarNivel = (indice: number, clave: string) => {
    const siguiente = niveles.map((n) => (n ? claveDimension(n) : null));
    siguiente[indice] = clave || null;
    // Sin repetidos: el nivel que coincide con uno de arriba se vacía.
    const limpios = siguiente.map((c, i) => (c && siguiente.slice(0, i).includes(c) ? null : c));
    if (vista) cambiar({ nivelesVista: { ...filtros.nivelesVista, [vista]: limpios as NivelesVista } });
    else cambiar({ niveles: limpios as [string | null, string | null] });
  };

  return (
    <section className={estilos.barra} aria-label="Filtros de B2B">
      <div className={estilos.filaControles}>
        <label className={estilos.campo}>
          <span className={estilos.rotulo}>Temporada</span>
          <span className={`${estilos.control} ${estilos.controlActivo}`}>
            <select
              value={temporada}
              onChange={(evento) => (temporadaLibre
                ? temporadaLibre.alCambiar(evento.target.value)
                : cambiar({ temporada: evento.target.value === metadatos?.temporadaActual ? null : evento.target.value }))}
              aria-label="Temporada"
            >
              {conTodas ? <option value="">Todas</option> : null}
              {(metadatos?.temporadas ?? []).map((t) => (
                <option key={t.codigo} value={t.codigo}>{t.codigo} · {t.nombre}</option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </label>

        {conFecha ? <label className={estilos.campo}>
          <span className={estilos.rotulo}>Pedidos hasta</span>
          <span className={`${estilos.control} ${filtros.hasta ? estilos.controlActivo : ''}`}>
            <CalendarDays size={15} aria-hidden="true" />
            <input
              type="date"
              value={hasta}
              min={metadatos?.fechaMinima || undefined}
              max={metadatos?.fechaMaxima || undefined}
              onChange={(evento) => cambiar({ hasta: evento.target.value === metadatos?.fechaMaxima ? '' : evento.target.value })}
            />
          </span>
        </label> : null}

        {conServicio ? (
          <label className={estilos.campo} title="La cartera cuya fecha fin de servicio llega hasta este día (por defecto, el fin del mes en curso)">
            <span className={estilos.rotulo}>Servicio hasta</span>
            <span className={`${estilos.control} ${filtros.servicioHasta ? estilos.controlActivo : ''}`}>
              <CalendarDays size={15} aria-hidden="true" />
              <input
                type="date"
                value={servicioHastaEfectivo(filtros)}
                onChange={(evento) => cambiar({ servicioHasta: evento.target.value === finDeMes() ? '' : evento.target.value })}
                aria-label="Servicio hasta"
              />
            </span>
          </label>
        ) : null}

        <FiltroMuestrario metadatos={metadatos} />

        {EN_BARRA.map((clave) => (
          <FiltroLista key={clave} clave={clave} metadatos={metadatos} />
        ))}

        {conTotalLook ? (
          <div className={estilos.campo}>
            <span className={estilos.rotulo}>Total Look</span>
            <div className={estilos.segmentos} role="group" aria-label="Total Look en la cartera">
              {OPCIONES_TOTAL_LOOK.map(({ valor, etiqueta }) => (
                <button
                  key={valor || 'todo'}
                  type="button"
                  aria-pressed={filtros.totalLook === valor}
                  className={filtros.totalLook === valor ? estilos.segmentoActivo : ''}
                  onClick={() => cambiar({ totalLook: valor })}
                >
                  {etiqueta}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {conRanking ? (
          <>
            <div className={estilos.campo}>
              <span className={estilos.rotulo}>Ordenar por</span>
              <div className={estilos.segmentos} role="group" aria-label="Ordenar el ranking por">
                {ORDENES_RANKING.map(({ valor, etiqueta }) => (
                  <button
                    key={valor}
                    type="button"
                    aria-pressed={filtros.orden === valor}
                    className={filtros.orden === valor ? estilos.segmentoActivo : ''}
                    onClick={() => cambiar({ orden: valor })}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>
            </div>
            <label className={estilos.campo}>
              <span className={estilos.rotulo}>Ranking por grupo</span>
              <span className={estilos.control}>
                <select value={filtros.topN} onChange={(evento) => cambiar({ topN: Number(evento.target.value) })} aria-label="Productos por grupo">
                  {OPCIONES_TOP_N_B2B.map((n) => <option key={n} value={n}>Top {n}</option>)}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </label>
          </>
        ) : null}

        {abrirMasFiltros ? (
          <button type="button" className={estilos.botonMas} onClick={abrirMasFiltros}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Más filtros
            {ocultos ? <span className={estilos.contador}>{ocultos}</span> : null}
          </button>
        ) : null}
      </div>

      <div className={estilos.filaDesglose}>
        {sinDesglose ? null : <div className={estilos.desglose} role="group" aria-label={vista ? 'Niveles de la tabla' : 'Agrupar el ranking'}>
          <span className={estilos.rotuloLinea}>{vista ? 'Desglosar por' : 'Agrupar por'}</span>
          {indices.map((indice) => (
            <span key={indice} className={estilos.nivel}>
              {indice > 0 ? <ChevronRight size={14} className={estilos.separador} aria-hidden="true" /> : null}
              <span className={estilos.numeroNivel} aria-hidden="true">{indice + 1}</span>
              <span className={estilos.controlNivel}>
                <select
                  aria-label={`Nivel ${indice + 1} de agrupación`}
                  value={niveles[indice] ? claveDimension(niveles[indice]!) : ''}
                  onChange={(evento) => cambiarNivel(indice, evento.target.value)}
                >
                  {indice > 0 ? <option value="">{indice === 1 ? 'Sin segundo nivel' : 'Sin tercer nivel'}</option> : null}
                  {opcionesNivel(metadatos, niveles, indice, vista).map((campo) => (
                    <option key={claveDimension(campo)} value={claveDimension(campo)}>{campo.etiqueta || etiquetaCampo(campo)}</option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </span>
            </span>
          ))}
        </div>}

        {activos.length ? (
          <div className={estilos.activos} aria-label="Filtros aplicados">
            {activos.map((activo) => (
              <button
                key={activo.id}
                type="button"
                className={estilos.etiqueta}
                onClick={() => cambiar(activo.quitar)}
                aria-label={`Quitar filtro ${activo.etiqueta}: ${activo.valor}`}
                title="Quitar filtro"
              >
                <span>{activo.etiqueta}:</span> <strong>{activo.valor}</strong>
                <X size={13} aria-hidden="true" />
              </button>
            ))}
            {activos.length > 1 ? <button type="button" className={estilos.limpiar} onClick={quitarFiltros}>Quitar todos</button> : null}
          </div>
        ) : (
          <span className={estilos.sinFiltros}>Sin filtros: todos los clientes, agentes y productos</span>
        )}
      </div>
    </section>
  );
}

/** Todos los filtros, para el cajón lateral. */
export function PanelFiltrosB2B({ metadatos }: { metadatos: MetadatosB2B | null }) {
  const { filtros, cambiar, quitarFiltros } = useFiltrosB2B();
  const campos = metadatos?.filtrosModelo;
  const hayFiltros = filtrosActivosB2B(filtros, metadatos).length > 0;
  return (
    <div className={estilos.panel}>
      <p className={estilos.ayudaPanel}>Se aplican a todos los paneles B2B y se mantienen al cambiar de uno a otro.</p>

      <fieldset className={estilos.grupo}>
        <legend>Cliente y agente</legend>
        <FiltroLista clave="agente" metadatos={metadatos} />
        {campos?.cliente ? (
          <CampoTexto rotulo="Cliente contiene" valor={filtros.cliente} onChange={(cliente) => cambiar({ cliente })} ejemplo="Razón social, p. ej. MODA" />
        ) : null}
        <FiltroLista clave="grupoCliente" metadatos={metadatos} />
        <FiltroLista clave="pais" metadatos={metadatos} />
        <FiltroMuestrario metadatos={metadatos} ancho />
      </fieldset>

      <fieldset className={estilos.grupo}>
        <legend>Producto</legend>
        <FiltroLista clave="marca" metadatos={metadatos} />
        <FiltroLista clave="categoria" metadatos={metadatos} />
        <FiltroLista clave="familiaAgregada" metadatos={metadatos} />
        <FiltroLista clave="familia" metadatos={metadatos} />
        <FiltroLista clave="subfamilia" metadatos={metadatos} />
        <FiltroLista clave="totalLook" metadatos={metadatos} />
        {campos?.modeloColor ? (
          <CampoTexto rotulo="Modelo / color contiene" valor={filtros.modeloColor} onChange={(modeloColor) => cambiar({ modeloColor })} ejemplo="p. ej. LF2601017" />
        ) : null}
      </fieldset>

      <button type="button" className={estilos.restablecer} onClick={quitarFiltros} disabled={!hayFiltros}>
        Quitar todos los filtros
      </button>
    </div>
  );
}

// ------------------------------------------------------------ piezas

/** Cada nivel ofrece todo menos los de arriba (si el 1 coincide con uno de abajo, ese se vacía). */
function opcionesNivel(md: MetadatosB2B | null, niveles: Array<CampoModelo | null>, indice: number, vista?: ClaveVista): CampoModelo[] {
  const opciones = opcionesNivelVista(md, vista, indice);
  const arriba = new Set(niveles.slice(0, indice).filter((n): n is CampoModelo => n !== null).map(claveDimension));
  return opciones.filter((campo) => !arriba.has(claveDimension(campo)));
}

function FiltroLista({ clave, metadatos, enLista = false }: { clave: ClaveFiltroLista; metadatos: MetadatosB2B | null; enLista?: boolean }) {
  const { filtros, cambiar } = useFiltrosB2B();
  if (!metadatos?.filtrosModelo[clave]) return null;
  const opciones = metadatos.opcionesFiltros[clave] ?? [];
  return (
    <SelectorMultiple
      rotulo={ETIQUETAS_FILTRO[clave]}
      plural={PLURALES[clave]}
      opciones={opciones}
      marcados={filtros.valores[clave] ?? []}
      onChange={(marcados) => cambiar({ valores: { ...filtros.valores, [clave]: marcados } })}
      enLista={enLista}
      buscar={opciones.length > 12}
    />
  );
}

/** Muestrario: entregas a agentes y almacenes de muestras (la regla, en el servidor). */
function FiltroMuestrario({ metadatos, ancho = false }: { metadatos: MetadatosB2B | null; ancho?: boolean }) {
  const { filtros, cambiar } = useFiltrosB2B();
  const regla = metadatos?.muestrario;
  const ayuda = regla
    ? `Muestrario = clientes del grupo «${regla.grupoCliente}» (entregas a agentes) y lo servido desde los almacenes ${regla.almacenes.join(' y ')}`
    : 'Entregas a agentes y almacenes de muestras';
  return (
    <label className={`${estilos.campo} ${ancho ? estilos.campoAncho : ''}`} title={ayuda}>
      <span className={estilos.rotulo}>Muestrario</span>
      <span className={`${estilos.control} ${filtros.muestrario !== 'sin' ? estilos.controlActivo : ''}`}>
        <select value={filtros.muestrario} onChange={(evento) => cambiar({ muestrario: evento.target.value as typeof filtros.muestrario })} aria-label="Muestrario">
          {OPCIONES_MUESTRARIO.map((o) => <option key={o.valor || 'con'} value={o.valor}>{o.etiqueta}</option>)}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </span>
    </label>
  );
}
