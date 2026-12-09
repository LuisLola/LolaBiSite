/*
 * El buscador de la cabecera de los paneles de Retail y B2B: se escribe un
 * producto, una tienda, un cliente, un agente o un pedido; salen candidatos
 * agrupados por tipo y al elegir uno se abre su vista 360.
 */
import { Building2, ImageOff, Loader2, ReceiptText, Search, Shirt, Store, UserRound, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useId } from '../../hooks/reactCompat';
import { useNavigate } from 'react-router-dom';
import { euros } from '../Stock/analisisStock';
import { useCliente360 } from './cliente360';
import {
  agruparSugerencias,
  aplanar,
  ETIQUETAS_TIPO,
  moverIndice,
  PLACEHOLDER_AMBITO,
  ruta360,
  textoBuscable,
  type Ambito,
  type Sugerencia,
  type Tipo360,
} from './vista360';
import estilos from './Buscador360.module.css';

const ICONOS: Record<Tipo360, typeof Shirt> = {
  modelo: Shirt,
  tienda: Store,
  cliente: Building2,
  agente: UserRound,
  pedido: ReceiptText,
};

const ESPERA_MS = 300;

type Estado =
  | { fase: 'vacio' }
  | { fase: 'cargando'; texto: string }
  | { fase: 'listo'; texto: string; sugerencias: Sugerencia[] }
  | { fase: 'error'; texto: string; mensaje: string };

function Miniatura({ s }: { s: Sugerencia }) {
  const [fallida, setFallida] = useState(false);
  const Icono = ICONOS[s.tipo];
  if (s.tipo === 'modelo') {
    return (
      <span className={estilos.miniatura}>
        {s.imagen && !fallida
          ? <img src={s.imagen} alt="" loading="lazy" onError={() => setFallida(true)} />
          : <ImageOff size={16} strokeWidth={1.5} aria-hidden="true" />}
      </span>
    );
  }
  return <span className={estilos.icono}><Icono size={16} strokeWidth={1.8} aria-hidden="true" /></span>;
}

export function Buscador360({ ambito }: { ambito: Ambito }) {
  const api = useCliente360();
  const navegar = useNavigate();
  const idLista = useId();
  const raizRef = useRef<HTMLDivElement>(null);
  const entradaRef = useRef<HTMLInputElement>(null);
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState<Estado>({ fase: 'vacio' });
  const [activo, setActivo] = useState(-1);

  // Pide con una pausa tras la última tecla; lo que llega tarde se descarta.
  useEffect(() => {
    const buscable = textoBuscable(texto);
    if (!buscable) {
      setEstado({ fase: 'vacio' });
      return undefined;
    }
    const control = new AbortController();
    const temporizador = window.setTimeout(() => {
      setEstado({ fase: 'cargando', texto: buscable });
      api.buscar(ambito, buscable, control.signal)
        .then((sugerencias) => { if (!control.signal.aborted) setEstado({ fase: 'listo', texto: buscable, sugerencias }); })
        .catch((e: unknown) => {
          if (control.signal.aborted) return;
          setEstado({ fase: 'error', texto: buscable, mensaje: e instanceof Error ? e.message : 'No se pudo buscar.' });
        });
    }, ESPERA_MS);
    return () => {
      window.clearTimeout(temporizador);
      control.abort();
    };
  }, [api, ambito, texto]);

  useEffect(() => setActivo(-1), [estado]);

  // Clic fuera: se cierra la lista (el texto se conserva).
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e: PointerEvent) => {
      if (raizRef.current && !raizRef.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto]);

  const grupos = useMemo(() => (estado.fase === 'listo' ? agruparSugerencias(estado.sugerencias, ambito) : []), [estado, ambito]);
  const lista = useMemo(() => aplanar(grupos), [grupos]);
  const mostrarLista = abierto && estado.fase !== 'vacio';

  const elegir = (s: Sugerencia) => {
    setAbierto(false);
    entradaRef.current?.blur();
    navegar(ruta360(ambito, { tipo: s.tipo, id: s.id, nombre: s.nombre, codigo: s.codigo, detalle: s.detalle }));
  };

  const teclas = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAbierto(true);
      setActivo((i) => moverIndice(i, lista.length, e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      const elegida = lista[activo] ?? (lista.length === 1 ? lista[0] : undefined);
      if (elegida) {
        e.preventDefault();
        elegir(elegida);
      }
    } else if (e.key === 'Escape') {
      if (abierto) setAbierto(false);
      else setTexto('');
    }
  };

  const idOpcion = (i: number) => `${idLista}-op-${i}`;
  let indice = -1;

  return (
    <div className={estilos.barra}>
      <div ref={raizRef} className={estilos.buscador}>
        <Search size={16} className={estilos.lupa} aria-hidden="true" />
        <input
          ref={entradaRef}
          type="search"
          className={estilos.entrada}
          value={texto}
          placeholder={PLACEHOLDER_AMBITO[ambito]}
          aria-label={`Vista 360: ${PLACEHOLDER_AMBITO[ambito].replace('…', '')}`}
          role="combobox"
          aria-expanded={mostrarLista}
          aria-controls={idLista}
          aria-autocomplete="list"
          aria-activedescendant={activo >= 0 ? idOpcion(activo) : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
          onFocus={() => setAbierto(true)}
          onKeyDown={teclas}
        />
        {estado.fase === 'cargando' ? <Loader2 size={16} className={estilos.girando} aria-label="Buscando" /> : null}
        {texto && estado.fase !== 'cargando' ? (
          <button type="button" className={estilos.limpiar} aria-label="Borrar la búsqueda" onClick={() => { setTexto(''); entradaRef.current?.focus(); }}>
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
        <span className={estilos.etiqueta360} aria-hidden="true">360</span>

        {mostrarLista ? (
          <div id={idLista} className={estilos.lista} role="listbox" aria-label="Resultados de la búsqueda">
            {estado.fase === 'cargando' ? <p className={estilos.mensaje}>Buscando «{estado.texto}»…</p> : null}
            {estado.fase === 'error' ? <p className={`${estilos.mensaje} ${estilos.mensajeError}`}>{estado.mensaje}</p> : null}
            {estado.fase === 'listo' && !lista.length ? <p className={estilos.mensaje}>Nada coincide con «{estado.texto}».</p> : null}
            {grupos.map((g) => (
              <div key={g.tipo} role="group" aria-label={g.etiqueta} className={estilos.grupo}>
                <p className={estilos.grupoTitulo}>{g.etiqueta}</p>
                {g.items.map((s) => {
                  indice += 1;
                  const i = indice;
                  return (
                    <div
                      key={`${s.tipo}-${s.id}`}
                      id={idOpcion(i)}
                      role="option"
                      aria-selected={i === activo}
                      className={`${estilos.opcion} ${i === activo ? estilos.opcionActiva : ''}`}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => elegir(s)}
                      onMouseEnter={() => setActivo(i)}
                    >
                      <Miniatura s={s} />
                      <span className={estilos.textos}>
                        <span className={estilos.nombre}>{s.nombre}</span>
                        <span className={estilos.detalle}>
                          {[s.codigo && s.codigo !== s.nombre ? s.codigo : null, s.detalle].filter(Boolean).join(' · ') || ETIQUETAS_TIPO[s.tipo].singular}
                        </span>
                      </span>
                      {s.ventas > 0 ? (
                        <span className={estilos.cifra} title={ambito === 'retail' ? 'Venta de los últimos 12 meses' : 'Pedido acumulado'}>{euros(s.ventas)}</span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
            {lista.length ? <p className={estilos.pie}>↑ ↓ para moverse · Intro abre la vista 360</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
