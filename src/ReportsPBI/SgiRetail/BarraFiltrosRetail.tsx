/*
 * Controles de los filtros compartidos de Retail (ver filtrosRetail.ts).
 *
 *   · BarraFiltrosRetail: la barra de cada panel. Periodo, fecha, temporada,
 *     categoría, canales y desglose a la vista; los filtros en uso, como
 *     etiquetas que se quitan con un clic. Cada panel añade lo suyo en `extra`.
 *   · PanelFiltrosRetail: todos los filtros, en el panel lateral del shell.
 */
import { CalendarDays, Check, ChevronDown, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useId } from '../../hooks/reactCompat';
import {
  FILTROS_RETAIL_INICIALES,
  OPCIONES_TOP_N,
  PERIODOS_RETAIL,
  fechaHasta,
  filtrosActivos,
  nivelesActivos,
  useFiltrosRetail,
} from './filtrosRetail';
import { claveDimension, etiquetaCampo, opcionesNivelB2C, type MetadatosDesempeno } from './sgiretailDashboard';
import { useAbrirFiltrosRetail } from './contextoFiltros';
import estilos from './BarraFiltrosRetail.module.css';

interface OpcionesTemporada {
  /** Rótulo del selector («Temporada», «Temporada A»…). */
  etiqueta?: string;
  /** Sin opción «Todas»: el panel necesita una temporada concreta. */
  obligatoria?: boolean;
  /** Valor que se muestra cuando no hay ninguna elegida (solo si es obligatoria). */
  porDefecto?: string;
}

export function BarraFiltrosRetail({
  metadatos,
  temporada = {},
  extra,
  conTopN = false,
}: {
  metadatos: MetadatosDesempeno | null;
  temporada?: OpcionesTemporada;
  extra?: ReactNode;
  /** Paneles con fotos: tamaño del ranking por grupo. */
  conTopN?: boolean;
}) {
  const abrirMasFiltros = useAbrirFiltrosRetail();
  const { filtros, cambiar, restablecer } = useFiltrosRetail();
  const niveles = nivelesActivos(filtros, metadatos);
  const activos = filtrosActivos(filtros, metadatos);
  const hasta = fechaHasta(filtros, metadatos);
  const valorTemporada = filtros.temporada && metadatos?.temporadas.includes(filtros.temporada)
    ? filtros.temporada
    : temporada.obligatoria ? temporada.porDefecto ?? '' : '';
  const ocultos = activos.filter((activo) => !['temporada', 'categoria', 'canales'].includes(activo.id)).length;

  return (
    <section className={estilos.barra} aria-label="Filtros de Retail">
      <div className={estilos.filaControles}>
        <div className={estilos.campo}>
          <span className={estilos.rotulo}>Periodo</span>
          <div className={estilos.segmentos} role="group" aria-label="Periodo">
            {PERIODOS_RETAIL.map((periodo) => (
              <button
                key={periodo}
                type="button"
                aria-pressed={filtros.periodo === periodo}
                className={filtros.periodo === periodo ? estilos.segmentoActivo : ''}
                onClick={() => cambiar({ periodo })}
              >
                {periodo}
              </button>
            ))}
          </div>
        </div>

        <label className={estilos.campo}>
          <span className={estilos.rotulo}>Datos hasta</span>
          <span className={estilos.control}>
            <CalendarDays size={15} aria-hidden="true" />
            <input
              type="date"
              value={hasta}
              min={metadatos?.fechaMinima || undefined}
              max={metadatos?.fechaMaxima || undefined}
              onChange={(evento) => cambiar({ hasta: evento.target.value === metadatos?.fechaMaxima ? '' : evento.target.value })}
            />
          </span>
        </label>

        <Desplegable
          rotulo={temporada.etiqueta ?? 'Temporada'}
          valor={valorTemporada}
          onChange={(valor) => cambiar({ temporada: valor })}
          opciones={metadatos?.temporadas ?? []}
          todas={temporada.obligatoria ? undefined : 'Todas'}
        />
        <Desplegable
          rotulo="Categoría"
          valor={filtros.categoria === 'Todas' ? '' : filtros.categoria}
          onChange={(valor) => cambiar({ categoria: valor || 'Todas' })}
          opciones={metadatos?.categorias ?? []}
          todas="Todas"
        />
        <SelectorCanales metadatos={metadatos} />

        {extra}

        {conTopN ? (
          <label className={estilos.campo}>
            <span className={estilos.rotulo}>Ranking por grupo</span>
            <span className={estilos.control}>
              <select value={filtros.topN} onChange={(evento) => cambiar({ topN: Number(evento.target.value) })} aria-label="Productos por grupo">
                {OPCIONES_TOP_N.map((n) => <option key={n} value={n}>Top {n}</option>)}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </span>
          </label>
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
        <div className={estilos.desglose} role="group" aria-label="Desglose en tres niveles">
          <span className={estilos.rotuloLinea}>Desglose</span>
          {([0, 1, 2] as const).map((indice) => (
            <span key={indice} className={estilos.nivel}>
              {indice > 0 ? <ChevronRight size={14} className={estilos.separador} aria-hidden="true" /> : null}
              <span className={estilos.numeroNivel} aria-hidden="true">{indice + 1}</span>
              <span className={estilos.controlNivel}>
                <select
                  aria-label={`Nivel ${indice + 1} del desglose`}
                  value={niveles[indice] ? claveDimension(niveles[indice]!) : ''}
                  onChange={(evento) => {
                    const siguiente = [...filtros.niveles] as typeof filtros.niveles;
                    niveles.forEach((campo, i) => { siguiente[i] = campo ? claveDimension(campo) : null; });
                    siguiente[indice] = evento.target.value;
                    cambiar({ niveles: siguiente });
                  }}
                >
                  {opcionesNivelB2C(metadatos, niveles, indice).map((campo) => (
                    <option key={claveDimension(campo)} value={claveDimension(campo)}>{etiquetaCampo(campo)}</option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </span>
            </span>
          ))}
        </div>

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
            {activos.length > 1 ? (
              <button type="button" className={estilos.limpiar} onClick={restablecer}>Quitar todos</button>
            ) : null}
          </div>
        ) : (
          <span className={estilos.sinFiltros}>Sin filtros: todas las tiendas y productos</span>
        )}
      </div>
    </section>
  );
}

/** Todos los filtros, para el panel lateral. */
export function PanelFiltrosRetail({ metadatos }: { metadatos: MetadatosDesempeno | null }) {
  const { filtros, cambiar, restablecer } = useFiltrosRetail();
  const campos = metadatos?.filtrosModelo;
  const opciones = metadatos?.opcionesFiltros;
  return (
    <div className={estilos.panel}>
      <p className={estilos.ayudaPanel}>Se aplican a todos los paneles de Retail y se mantienen al cambiar de uno a otro.</p>

      <fieldset className={estilos.grupo}>
        <legend>Tiendas</legend>
        <SelectorCanales metadatos={metadatos} />
        {campos?.nombreTienda ? (
          <CampoTexto rotulo="Nombre de tienda contiene" valor={filtros.tienda} onChange={(tienda) => cambiar({ tienda })} ejemplo="p. ej. Valencia" />
        ) : null}
      </fieldset>

      <fieldset className={estilos.grupo}>
        <legend>Producto</legend>
        <Desplegable rotulo="Temporada" valor={filtros.temporada} onChange={(temporada) => cambiar({ temporada })} opciones={metadatos?.temporadas ?? []} todas="Todas" ancho />
        <Desplegable rotulo="Categoría" valor={filtros.categoria === 'Todas' ? '' : filtros.categoria} onChange={(valor) => cambiar({ categoria: valor || 'Todas' })} opciones={metadatos?.categorias ?? []} todas="Todas" ancho />
        {campos?.grupoArticulo ? (
          <Desplegable rotulo="Grupo de artículo" valor={filtros.grupoArticulo} onChange={(grupoArticulo) => cambiar({ grupoArticulo })} opciones={opciones?.gruposArticulo ?? []} todas="Todos" ancho />
        ) : null}
        {campos?.familia ? (
          <Desplegable rotulo="Familia" valor={filtros.familia} onChange={(familia) => cambiar({ familia })} opciones={opciones?.familias ?? []} todas="Todas" ancho />
        ) : null}
        {campos?.subfamilia ? (
          <Desplegable rotulo="Subfamilia" valor={filtros.subfamilia} onChange={(subfamilia) => cambiar({ subfamilia })} opciones={opciones?.subfamilias ?? []} todas="Todas" ancho />
        ) : null}
        {campos?.modeloColor ? (
          <CampoTexto rotulo="Modelo / color contiene" valor={filtros.modeloColor} onChange={(modeloColor) => cambiar({ modeloColor })} ejemplo="p. ej. LF2604024" />
        ) : null}
      </fieldset>

      <button
        type="button"
        className={estilos.restablecer}
        onClick={restablecer}
        disabled={JSON.stringify({ ...filtros, topN: 0 }) === JSON.stringify({ ...FILTROS_RETAIL_INICIALES, topN: 0 })}
      >
        Restablecer todos los filtros
      </button>
    </div>
  );
}

/** Número de filtros de datos en uso (para el contador del botón lateral). */
export function useNumeroFiltrosRetail(metadatos: MetadatosDesempeno | null): number {
  const { filtros } = useFiltrosRetail();
  return filtrosActivos(filtros, metadatos).length;
}

// ------------------------------------------------------------ piezas

export function Desplegable({
  rotulo,
  valor,
  onChange,
  opciones,
  todas,
  ancho = false,
}: {
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  opciones: string[];
  /** Texto de la opción «sin filtrar» (valor vacío). Sin él, no hay opción vacía. */
  todas?: string;
  ancho?: boolean;
}) {
  return (
    <label className={`${estilos.campo} ${ancho ? estilos.campoAncho : ''}`}>
      <span className={estilos.rotulo}>{rotulo}</span>
      <span className={`${estilos.control} ${valor ? estilos.controlActivo : ''}`}>
        <select value={valor} onChange={(evento) => onChange(evento.target.value)} aria-label={rotulo}>
          {todas !== undefined ? <option value="">{todas}</option> : null}
          {valor && !opciones.includes(valor) ? <option value={valor}>{valor}</option> : null}
          {opciones.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </span>
    </label>
  );
}

export function CampoTexto({ rotulo, valor, onChange, ejemplo }: { rotulo: string; valor: string; onChange: (valor: string) => void; ejemplo: string }) {
  // Se escribe en local y se aplica al dejar de teclear: cada filtro es una consulta al modelo.
  const [texto, setTexto] = useState(valor);
  useEffect(() => setTexto(valor), [valor]);
  useEffect(() => {
    if (texto === valor) return undefined;
    const espera = window.setTimeout(() => onChange(texto), 450);
    return () => window.clearTimeout(espera);
  }, [texto, valor, onChange]);
  return (
    <label className={`${estilos.campo} ${estilos.campoAncho}`}>
      <span className={estilos.rotulo}>{rotulo}</span>
      <span className={`${estilos.control} ${valor ? estilos.controlActivo : ''}`}>
        <input type="search" value={texto} placeholder={ejemplo} onChange={(evento) => setTexto(evento.target.value)} />
      </span>
    </label>
  );
}

function SelectorCanales({ metadatos, enLista = false }: { metadatos: MetadatosDesempeno | null; enLista?: boolean }) {
  const { filtros, cambiar } = useFiltrosRetail();
  return (
    <SelectorMultiple
      rotulo="Canal"
      rotuloLista="Canal / tipo de tienda"
      plural="canales"
      opciones={metadatos?.opcionesFiltros.canales ?? []}
      marcados={filtros.canales}
      onChange={(canales) => cambiar({ canales })}
      enLista={enLista}
    />
  );
}

/**
 * Varios valores de una lista: desplegable en la barra o lista en el panel
 * lateral. Ninguno marcado (o todos) = sin filtro, y se guarda como [].
 */
export function SelectorMultiple({
  rotulo,
  rotuloLista = rotulo,
  plural,
  opciones: todos,
  marcados: guardados,
  onChange,
  enLista = false,
  buscar = false,
}: {
  rotulo: string;
  rotuloLista?: string;
  /** «canales», «agentes»… para el resumen «3 agentes». */
  plural: string;
  opciones: string[];
  marcados: string[];
  onChange: (marcados: string[]) => void;
  enLista?: boolean;
  /** Caja de búsqueda sobre la lista, para listas largas. */
  buscar?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [termino, setTermino] = useState('');
  const raiz = useRef<HTMLDivElement>(null);
  const id = useId();
  const marcados = guardados.filter((valor) => todos.includes(valor));
  const sinFiltro = !marcados.length || marcados.length === todos.length;
  const resumen = sinFiltro ? 'Todos' : marcados.length === 1 ? marcados[0]! : `${marcados.length} ${plural}`;
  const filtro = termino.trim().toLocaleLowerCase('es');
  const mostrados = filtro ? todos.filter((valor) => valor.toLocaleLowerCase('es').includes(filtro)) : todos;

  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (evento: PointerEvent) => {
      if (!raiz.current?.contains(evento.target as Node)) setAbierto(false);
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        evento.stopPropagation();
        setAbierto(false);
      }
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla, true);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla, true);
    };
  }, [abierto]);

  const alternar = (valor: string) => {
    const base = sinFiltro ? [] : marcados;
    const siguiente = base.includes(valor) ? base.filter((c) => c !== valor) : [...base, valor];
    onChange(siguiente.length === todos.length ? [] : siguiente);
  };

  const lista = (
    <div className={estilos.listaCanales} role="group" aria-label={rotuloLista}>
      {buscar ? (
        <input
          type="search"
          className={estilos.buscarLista}
          value={termino}
          onChange={(evento) => setTermino(evento.target.value)}
          placeholder="Buscar…"
          aria-label={`Buscar en ${rotuloLista}`}
        />
      ) : null}
      {mostrados.map((valor) => {
        const marcado = !sinFiltro && marcados.includes(valor);
        return (
          <label key={valor} className={`${estilos.opcionCanal} ${marcado ? estilos.opcionMarcada : ''}`}>
            <input type="checkbox" checked={marcado} onChange={() => alternar(valor)} />
            <span className={estilos.casilla} aria-hidden="true">{marcado ? <Check size={12} /> : null}</span>
            {valor}
          </label>
        );
      })}
      {filtro && !mostrados.length ? <p className={estilos.ayudaCanales}>Ningún valor contiene «{termino.trim()}».</p> : null}
      <p className={estilos.ayudaCanales}>Sin ninguno marcado se incluyen todos.</p>
    </div>
  );

  if (enLista) {
    return (
      <div className={`${estilos.campo} ${estilos.campoAncho}`}>
        <span className={estilos.rotulo}>{rotuloLista}</span>
        {lista}
      </div>
    );
  }

  return (
    <div className={`${estilos.campo} ${estilos.selectorCanales}`} ref={raiz}>
      <span className={estilos.rotulo} id={`${id}-rotulo`}>{rotulo}</span>
      <button
        type="button"
        className={`${estilos.control} ${estilos.botonControl} ${sinFiltro ? '' : estilos.controlActivo}`}
        aria-expanded={abierto}
        aria-controls={`${id}-lista`}
        aria-labelledby={`${id}-rotulo ${id}-valor`}
        onClick={() => setAbierto((valor) => !valor)}
      >
        <span id={`${id}-valor`}>{resumen}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {abierto ? <div className={estilos.desplegableCanales} id={`${id}-lista`}>{lista}</div> : null}
    </div>
  );
}
