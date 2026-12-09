/*
 * Admin de las pantallas de la oficina (TV de la cocina, recepción…).
 *
 * Aquí se componen las pantallas, se consultan los rankings con la sesión del
 * admin y se descarga un HTML autónomo por pantalla para la Raspberry (que no
 * tiene sesión: el fichero no llama a la API). La vista previa es el mismo
 * HTML que se descarga (`htmlPantalla`), en un iframe.
 */
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  FileUp,
  GripVertical,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import fuenteManrope from '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?inline';
import leopardo from '../../../ui/marca/leopardo.png?inline';
import logotipo from '../../../ui/marca/logo-lola-casademunt.png?inline';
import { useB2B } from '../../../ReportsPBI/B2B/clienteB2B';
import { pedirApi, useConexionApi, useSgiRetail, type FilaResultado } from '../../../ReportsPBI/SgiRetail/sgiretailDashboard';
import { Badge } from '../../../ui/Badge';
import { BotonEnlace, Button } from '../../../ui/Button';
import { Card, CardCabecera, CardTitulo } from '../../../ui/Card';
import { Campo, Casilla, Input, Select } from '../../../ui/Campos';
import { SectionLabel } from '../../../ui/SectionLabel';
import { cx } from '../../../ui/cx';
import {
  CANALES,
  CATEGORIAS,
  CLAVE_ALMACEN,
  ETIQUETA_CANAL,
  ETIQUETA_CATEGORIA,
  ETIQUETA_FASE,
  ETIQUETA_MARCA,
  ETIQUETA_MEDIDA,
  ETIQUETA_OPCION,
  ETIQUETA_PERIODO,
  FASES,
  LIMITES_SEGUNDOS,
  LIMITES_TOP,
  MARCAS,
  MEDIDAS,
  OPCIONES,
  PERIODOS,
  PRESETS,
  diasAvisoDe,
  duplicarPantalla,
  duracionCiclo,
  duracionDiapositiva,
  etiquetaCorta,
  exportarConfig,
  formatoDuracion,
  leerConfig,
  mover,
  nuevaDiapositiva,
  nuevaPantalla,
  validarConfig,
  type Canal,
  type ConfigPantallas,
  type Diapositiva,
  type Fase,
  type Pantalla,
} from './configPantallas';
import { cargarVista, claveVista, fechaDatosDe, type ConsultasPantalla, type DatosPantalla, type VistaPantalla } from './datosPantalla';
import { htmlPantalla, nombreFichero, pasosPantalla } from './htmlPantalla';
import estilos from './PantallasPage.module.css';

type EstadoVista = { estado: 'cargando' } | { estado: 'ok'; vista: VistaPantalla } | { estado: 'error'; error: string };

const RECURSOS = { leopardo, logotipo, fuente: fuenteManrope };

function descargar(nombre: string, contenido: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** La red de las pantallas: metadatos (fecha máxima, temporada) y el informe `pantalla`. */
function useConsultasPantalla(): ConsultasPantalla {
  const conexion = useConexionApi();
  const retail = useSgiRetail();
  const b2b = useB2B();
  return useMemo<ConsultasPantalla>(
    () => ({
      async meta(canal: Canal) {
        if (canal === 'B2C') {
          const m = await retail.metadatos();
          return { fechaMaxima: m.fechaMaxima, fechaMinima: m.fechaMinima, temporadaActual: m.temporadaActual };
        }
        const m = await b2b.metadatos();
        return { fechaMaxima: m.fechaMaxima, fechaMinima: m.fechaMinima, temporadaActual: m.temporadaActual };
      },
      async ranking(canal: Canal, cuerpo: object) {
        const respuesta = await pedirApi<{ valor?: FilaResultado[] }>(
          conexion,
          `/api/informes/${canal === 'B2C' ? 'sgiretail' : 'b2b'}/pantalla`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
          canal === 'B2C' ? 'SgiRetail' : 'B2B',
        );
        return respuesta.valor ?? [];
      },
    }),
    [conexion, retail, b2b],
  );
}

export function PantallasPage() {
  const [config, setConfig] = useState<ConfigPantallas>(() => leerConfig(window.localStorage));
  const [idActiva, setIdActiva] = useState(() => config.pantallas[0]!.id);
  const [renombrando, setRenombrando] = useState(false);
  const [mensaje, setMensaje] = useState<{ texto: string; error?: boolean } | null>(null);
  const [vistas, setVistas] = useState<Record<string, EstadoVista>>({});
  const [generado, setGenerado] = useState(() => new Date().toISOString());
  const red = useConsultasPantalla();
  const entradaJson = useRef<HTMLInputElement>(null);

  const pantalla = config.pantallas.find((p) => p.id === idActiva) ?? config.pantallas[0]!;

  useEffect(() => {
    try {
      window.localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(config));
    } catch {
      /* sin almacén (modo privado): se trabaja en memoria */
    }
  }, [config]);

  // ------------------------------------------------------------ edición
  const cambiarPantalla = useCallback((cambios: Partial<Pantalla>) => {
    setConfig((c) => ({ ...c, pantallas: c.pantallas.map((p) => (p.id === pantalla.id ? { ...p, ...cambios } : p)) }));
  }, [pantalla.id]);
  const cambiarDiapositivas = (f: (lista: Diapositiva[]) => Diapositiva[]) => cambiarPantalla({ diapositivas: f(pantalla.diapositivas) });
  const cambiarDiapositiva = (id: string, cambios: Partial<Diapositiva>) =>
    cambiarDiapositivas((lista) => lista.map((d) => (d.id === id ? { ...d, ...cambios } : d)));

  const crearPantalla = () => {
    const nombres = config.pantallas.map((p) => p.nombre);
    let nombre = 'Nueva pantalla';
    for (let n = 2; nombres.includes(nombre); n += 1) nombre = `Nueva pantalla ${n}`;
    const nueva = nuevaPantalla(nombre);
    setConfig((c) => ({ ...c, pantallas: [...c.pantallas, nueva] }));
    setIdActiva(nueva.id);
    setRenombrando(true);
  };
  const duplicar = () => {
    const copia = duplicarPantalla(pantalla, config.pantallas.map((p) => p.nombre));
    setConfig((c) => ({ ...c, pantallas: [...c.pantallas, copia] }));
    setIdActiva(copia.id);
  };
  const borrar = () => {
    if (config.pantallas.length <= 1) return;
    if (!window.confirm(`¿Borrar la pantalla «${pantalla.nombre}» y sus ${pantalla.diapositivas.length} diapositivas?`)) return;
    const resto = config.pantallas.filter((p) => p.id !== pantalla.id);
    setConfig((c) => ({ ...c, pantallas: resto }));
    setIdActiva(resto[0]!.id);
  };

  const importar = async (fichero: File) => {
    try {
      const nueva = validarConfig(JSON.parse(await fichero.text()));
      setConfig(nueva);
      setIdActiva(nueva.pantallas[0]!.id);
      setMensaje({ texto: `Importadas ${nueva.pantallas.length} pantallas de ${fichero.name}.` });
    } catch (error) {
      setMensaje({ texto: `No se ha podido importar: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  };

  // --------------------------------------------------------------- datos
  const cargar = useCallback(
    (forzar: boolean) => {
      const pendientes = pantalla.diapositivas.filter((d) => d.activa && (forzar || !vistas[claveVista(pantalla, d)]));
      if (!pendientes.length) return;
      const claves = new Map(pendientes.map((d) => [claveVista(pantalla, d), d]));
      setVistas((v) => ({ ...v, ...Object.fromEntries([...claves.keys()].map((k) => [k, { estado: 'cargando' } as EstadoVista])) }));
      setGenerado(new Date().toISOString());
      for (const [clave, d] of claves) {
        cargarVista(pantalla, d, red).then(
          (vista) => setVistas((v) => ({ ...v, [clave]: { estado: 'ok', vista } })),
          (error: unknown) => setVistas((v) => ({ ...v, [clave]: { estado: 'error', error: error instanceof Error ? error.message : String(error) } })),
        );
      }
    },
    [pantalla, vistas, red],
  );
  useEffect(() => cargar(false), [cargar]);

  const datos = useMemo<DatosPantalla>(() => {
    const porId: Record<string, VistaPantalla> = {};
    for (const d of pantalla.diapositivas) {
      const e = vistas[claveVista(pantalla, d)];
      if (e?.estado === 'ok') porId[d.id] = { ...e.vista, id: d.id };
    }
    return { generado, fechaDatos: fechaDatosDe(Object.values(porId)), vistas: porId, recursos: RECURSOS };
  }, [pantalla, vistas, generado]);

  const html = useMemo(() => htmlPantalla(pantalla, datos), [pantalla, datos]);
  const { pasos } = useMemo(() => pasosPantalla(pantalla, datos), [pantalla, datos]);
  const cargando = pantalla.diapositivas.some((d) => d.activa && vistas[claveVista(pantalla, d)]?.estado === 'cargando');

  // ------------------------------------------------------- vista previa
  const marco = useRef<HTMLIFrameElement>(null);
  const [paso, setPaso] = useState(0);
  const [pausado, setPausado] = useState(false);
  const estadoPrevia = useRef({ paso: 0, pausado: false });
  estadoPrevia.current = { paso, pausado };
  useEffect(() => {
    const escuchar = (e: MessageEvent) => {
      if (e.source !== marco.current?.contentWindow) return;
      const m = e.data as { pantalla?: string; paso?: number; pausado?: boolean };
      if (m?.pantalla === 'paso' && typeof m.paso === 'number') {
        setPaso(m.paso);
        setPausado(Boolean(m.pausado));
      }
    };
    window.addEventListener('message', escuchar);
    return () => window.removeEventListener('message', escuchar);
  }, []);
  const enviar = (mensajePrevia: object) => marco.current?.contentWindow?.postMessage(mensajePrevia, '*');
  // Al regenerar el HTML (cambio de configuración o datos) se vuelve a la escena que se revisaba.
  const alCargarMarco = () => {
    const { paso: ultimo, pausado: enPausa } = estadoPrevia.current;
    if (enPausa) enviar({ pantalla: 'pausa' });
    if (ultimo > 0) enviar({ pantalla: 'ir', paso: Math.min(ultimo, Math.max(0, pasos.length - 1)) });
  };

  const descargarHtml = () => {
    descargar(nombreFichero(pantalla, hoyISO()), html, 'text/html;charset=utf-8');
    setMensaje({ texto: `Descargado el HTML de «${pantalla.nombre}». Cópialo a la Raspberry (ver docs/pantallas-raspberry.md).` });
  };

  // --------------------------------------------------------- arrastrar
  const arrastrando = useRef<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);

  const ciclo = duracionCiclo(pantalla);
  const activas = pantalla.diapositivas.filter((d) => d.activa).length;

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecera}>
        <div>
          <h1 className={estilos.titulo}>Pantallas de la oficina</h1>
          <p className={estilos.subtitulo}>
            Rankings animados para las teles de la oficina. Cada pantalla se descarga como un único HTML que se
            copia a su Raspberry: lleva los datos dentro y no necesita sesión. Regenera el fichero cuando cambie la semana.
          </p>
        </div>
        <div className={estilos.acciones}>
          <input
            ref={entradaJson}
            type="file"
            accept=".json,application/json"
            className={estilos.oculto}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importar(f);
              e.target.value = '';
            }}
          />
          <Button variante="secundario" onClick={() => entradaJson.current?.click()}>
            <FileUp size={14} strokeWidth={1.75} /> Importar JSON
          </Button>
          <Button variante="secundario" onClick={() => descargar(`pantallas-${hoyISO()}.json`, exportarConfig(config), 'application/json')}>
            <FileDown size={14} strokeWidth={1.75} /> Exportar JSON
          </Button>
          <BotonEnlace a="/admin" variante="fantasma">Volver a los informes</BotonEnlace>
        </div>
      </header>

      {mensaje ? <p className={cx(estilos.mensaje, mensaje.error && estilos.mensajeError)}>{mensaje.texto}</p> : null}

      <nav className={estilos.pestanas} aria-label="Pantallas">
        {config.pantallas.map((p) => (
          <button
            key={p.id}
            type="button"
            className={cx(estilos.pestana, p.id === pantalla.id && estilos.pestanaActiva)}
            onClick={() => { setIdActiva(p.id); setRenombrando(false); }}
            aria-current={p.id === pantalla.id ? 'page' : undefined}
          >
            <span className={estilos.pestanaNombre}>{p.nombre}</span>
            <span className={estilos.pestanaMeta}>
              {p.diapositivas.filter((d) => d.activa).length} diap. · {formatoDuracion(duracionCiclo(p))}
            </span>
          </button>
        ))}
        <Button variante="fantasma" onClick={crearPantalla}>
          <Plus size={14} strokeWidth={1.75} /> Nueva pantalla
        </Button>
      </nav>

      <div className={estilos.rejilla}>
        <div className={estilos.columna}>
          <Card compacta>
            <CardCabecera>
              <CardTitulo>
                {renombrando ? (
                  <Input
                    autoFocus
                    aria-label="Nombre de la pantalla"
                    defaultValue={pantalla.nombre}
                    onBlur={(e) => { cambiarPantalla({ nombre: e.target.value.trim() || pantalla.nombre }); setRenombrando(false); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  />
                ) : (
                  pantalla.nombre
                )}
              </CardTitulo>
              <span className={estilos.accionesPequenas}>
                <Button pequeno soloIcono variante="fantasma" title="Renombrar" onClick={() => setRenombrando(true)}>
                  <Pencil size={13} strokeWidth={1.75} />
                </Button>
                <Button pequeno soloIcono variante="fantasma" title="Duplicar pantalla" onClick={duplicar}>
                  <Copy size={13} strokeWidth={1.75} />
                </Button>
                <Button pequeno soloIcono variante="fantasma" title="Borrar pantalla" disabled={config.pantallas.length <= 1} onClick={borrar}>
                  <Trash2 size={13} strokeWidth={1.75} />
                </Button>
              </span>
            </CardCabecera>
            <div className={estilos.campos}>
              <Campo etiqueta="Firma de la portada">
                {(id) => <Input id={id} value={pantalla.titulo} maxLength={80} onChange={(e) => cambiarPantalla({ titulo: e.target.value })} />}
              </Campo>
              <Campo etiqueta="Periodo por defecto">
                {(id) => (
                  <Select id={id} value={pantalla.periodo} onChange={(e) => cambiarPantalla({ periodo: e.target.value as Pantalla['periodo'] })}>
                    {PERIODOS.map((p) => <option key={p} value={p}>{ETIQUETA_PERIODO[p]}</option>)}
                  </Select>
                )}
              </Campo>
              <Campo etiqueta="Avisar si los datos tienen más de" ayuda={`días (0 = según el periodo: ahora ${diasAvisoDe({ ...pantalla, diasAviso: 0 })})`}>
                {(id) => (
                  <Input id={id} type="number" min={0} max={365} value={pantalla.diasAviso}
                    onChange={(e) => cambiarPantalla({ diasAviso: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })} />
                )}
              </Campo>
            </div>
            <SectionLabel>Segundos por fase (generales)</SectionLabel>
            <div className={estilos.segundos}>
              {FASES.map((fase) => (
                <Campo key={fase} etiqueta={ETIQUETA_FASE[fase]}>
                  {(id) => (
                    <Input id={id} type="number" min={LIMITES_SEGUNDOS.min} max={LIMITES_SEGUNDOS.max} value={pantalla.segundos[fase]}
                      onChange={(e) => cambiarPantalla({ segundos: { ...pantalla.segundos, [fase]: limitarSegundos(e.target.value) } })} />
                  )}
                </Campo>
              ))}
            </div>
            <SectionLabel>Elementos</SectionLabel>
            <div className={estilos.casillas}>
              {OPCIONES.map((o) => (
                <Casilla key={o} etiqueta={ETIQUETA_OPCION[o]} checked={pantalla.opciones[o]}
                  onChange={(e) => cambiarPantalla({ opciones: { ...pantalla.opciones, [o]: e.target.checked } })} />
              ))}
            </div>
            <p className={estilos.ciclo}>
              Un ciclo dura <strong>{formatoDuracion(ciclo)}</strong> · {activas} de {pantalla.diapositivas.length} diapositivas activas
            </p>
          </Card>

          <Card compacta>
            <CardCabecera>
              <CardTitulo>Diapositivas</CardTitulo>
              <Button pequeno variante="secundario" onClick={() => cambiarDiapositivas((l) => [...l, nuevaDiapositiva()])}>
                <Plus size={13} strokeWidth={1.75} /> Añadir
              </Button>
            </CardCabecera>
            <div className={estilos.presets}>
              <span className={estilos.presetsEtiqueta}>Como en BI2GO:</span>
              {PRESETS.map((p) => (
                <button key={p.etiqueta} type="button" className={estilos.preset}
                  onClick={() => cambiarDiapositivas((l) => [...l, nuevaDiapositiva(p.valores)])}>
                  {p.etiqueta}
                </button>
              ))}
            </div>
            <ol className={estilos.lista}>
              {pantalla.diapositivas.map((d, i) => {
                const e = vistas[claveVista(pantalla, d)];
                return (
                  <li
                    key={d.id}
                    className={cx(estilos.diapositiva, !d.activa && estilos.inactiva, sobre === i && estilos.sobre)}
                    draggable
                    onDragStart={(ev) => { arrastrando.current = i; ev.dataTransfer.effectAllowed = 'move'; }}
                    onDragOver={(ev) => { ev.preventDefault(); setSobre(i); }}
                    onDragLeave={() => setSobre((s) => (s === i ? null : s))}
                    onDrop={(ev) => {
                      ev.preventDefault();
                      if (arrastrando.current !== null) cambiarDiapositivas((l) => mover(l, arrastrando.current!, i));
                      arrastrando.current = null;
                      setSobre(null);
                    }}
                    onDragEnd={() => { arrastrando.current = null; setSobre(null); }}
                  >
                    <div className={estilos.diapoCabecera}>
                      <GripVertical size={16} strokeWidth={1.75} className={estilos.asa} aria-hidden="true" />
                      <label className={estilos.interruptor}>
                        <input type="checkbox" role="switch" checked={d.activa} aria-label={`Activar diapositiva ${i + 1}`}
                          onChange={(ev) => cambiarDiapositiva(d.id, { activa: ev.target.checked })} />
                        <span />
                      </label>
                      <strong className={estilos.diapoNombre}>{i + 1}. {etiquetaCorta(d)}</strong>
                      <EstadoDatos estado={e} activa={d.activa} />
                      <span className={estilos.duracion}>{formatoDuracion(duracionDiapositiva(pantalla, d))}</span>
                      <span className={estilos.accionesPequenas}>
                        <Button pequeno soloIcono variante="fantasma" title="Subir" disabled={i === 0}
                          onClick={() => cambiarDiapositivas((l) => mover(l, i, i - 1))}><ArrowUp size={13} strokeWidth={1.75} /></Button>
                        <Button pequeno soloIcono variante="fantasma" title="Bajar" disabled={i === pantalla.diapositivas.length - 1}
                          onClick={() => cambiarDiapositivas((l) => mover(l, i, i + 1))}><ArrowDown size={13} strokeWidth={1.75} /></Button>
                        <Button pequeno soloIcono variante="fantasma" title="Duplicar"
                          onClick={() => cambiarDiapositivas((l) => [...l.slice(0, i + 1), { ...d, id: nuevaDiapositiva().id }, ...l.slice(i + 1)])}>
                          <Copy size={13} strokeWidth={1.75} /></Button>
                        <Button pequeno soloIcono variante="fantasma" title="Quitar"
                          onClick={() => cambiarDiapositivas((l) => l.filter((x) => x.id !== d.id))}><Trash2 size={13} strokeWidth={1.75} /></Button>
                      </span>
                    </div>
                    <div className={estilos.diapoCampos}>
                      <Selector etiqueta="Canal" valor={d.canal} opciones={CANALES} textos={ETIQUETA_CANAL}
                        alCambiar={(canal) => cambiarDiapositiva(d.id, { canal })} />
                      <Selector etiqueta="Marca" valor={d.marca} opciones={MARCAS} textos={ETIQUETA_MARCA}
                        alCambiar={(marca) => cambiarDiapositiva(d.id, { marca })} />
                      <Selector etiqueta="Categoría" valor={d.categoria} opciones={CATEGORIAS} textos={ETIQUETA_CATEGORIA}
                        alCambiar={(categoria) => cambiarDiapositiva(d.id, { categoria })} />
                      <Selector etiqueta="Medida" valor={d.medida} opciones={MEDIDAS} textos={ETIQUETA_MEDIDA}
                        alCambiar={(medida) => cambiarDiapositiva(d.id, { medida })} />
                      <Selector etiqueta="Periodo" valor={d.periodo} opciones={['', ...PERIODOS] as const}
                        textos={{ '': `Pantalla (${ETIQUETA_PERIODO[pantalla.periodo].toLowerCase()})`, ...ETIQUETA_PERIODO }}
                        alCambiar={(periodo) => cambiarDiapositiva(d.id, { periodo })} />
                      <Campo etiqueta="Top">
                        {(id) => (
                          <Input id={id} type="number" min={LIMITES_TOP.min} max={LIMITES_TOP.max} value={d.top} className={estilos.numeroCorto}
                            onChange={(ev) => cambiarDiapositiva(d.id, { top: Math.max(LIMITES_TOP.min, Math.min(LIMITES_TOP.max, Number(ev.target.value) || 10)) })} />
                        )}
                      </Campo>
                    </div>
                    <div className={estilos.fases}>
                      {FASES.map((fase) => (
                        <div key={fase} className={cx(estilos.fase, !d.fases[fase] && estilos.faseApagada)}>
                          <Casilla etiqueta={ETIQUETA_FASE[fase]} checked={d.fases[fase]}
                            onChange={(ev) => cambiarDiapositiva(d.id, { fases: { ...d.fases, [fase]: ev.target.checked } })} />
                          <Input
                            type="number"
                            className={estilos.numeroCorto}
                            aria-label={`Segundos de ${ETIQUETA_FASE[fase]} en la diapositiva ${i + 1}`}
                            min={LIMITES_SEGUNDOS.min}
                            max={LIMITES_SEGUNDOS.max}
                            placeholder={String(pantalla.segundos[fase])}
                            value={d.segundos[fase] ?? ''}
                            disabled={!d.fases[fase]}
                            onChange={(ev) => cambiarDiapositiva(d.id, { segundos: segundosDiapositiva(d, fase, ev.target.value) })}
                          />
                          <span className={estilos.unidad}>s</span>
                        </div>
                      ))}
                    </div>
                    {e?.estado === 'error' ? <p className={estilos.errorDiapo}>{e.error}</p> : null}
                  </li>
                );
              })}
            </ol>
            {pantalla.diapositivas.length === 0 ? <p className={estilos.vacio}>Sin diapositivas: añade una o usa un preset.</p> : null}
          </Card>
        </div>

        <div className={estilos.columnaPrevia}>
          <Card compacta className={estilos.tarjetaPrevia}>
            <CardCabecera>
              <CardTitulo>Vista previa</CardTitulo>
              <span className={estilos.accionesPequenas}>
                <Button pequeno variante="secundario" onClick={() => cargar(true)} disabled={cargando} title="Vuelve a consultar los rankings">
                  <RefreshCw size={13} strokeWidth={1.75} className={cx(cargando && estilos.girando)} /> {cargando ? 'Consultando…' : 'Actualizar datos'}
                </Button>
                <Button pequeno variante="primario" onClick={descargarHtml} disabled={cargando || pasos.length === 0}>
                  <Download size={13} strokeWidth={1.75} /> Descargar HTML
                </Button>
              </span>
            </CardCabecera>
            <div className={estilos.marco}>
              <iframe ref={marco} title={`Vista previa de ${pantalla.nombre}`} srcDoc={html} sandbox="allow-scripts" onLoad={alCargarMarco} />
            </div>
            <div className={estilos.controles}>
              <Button pequeno soloIcono variante="secundario" title="Escena anterior" disabled={!pasos.length}
                onClick={() => enviar({ pantalla: 'ir', paso: paso - 1 })}><ChevronLeft size={14} strokeWidth={1.75} /></Button>
              <Button pequeno soloIcono variante="secundario" title={pausado ? 'Reproducir' : 'Pausa'} disabled={!pasos.length}
                onClick={() => enviar({ pantalla: pausado ? 'seguir' : 'pausa' })}>
                {pausado ? <Play size={14} strokeWidth={1.75} /> : <Pause size={14} strokeWidth={1.75} />}
              </Button>
              <Button pequeno soloIcono variante="secundario" title="Escena siguiente" disabled={!pasos.length}
                onClick={() => enviar({ pantalla: 'ir', paso: paso + 1 })}><ChevronRight size={14} strokeWidth={1.75} /></Button>
              <Select enLinea aria-label="Ir a una escena" className={estilos.selectorPaso} value={Math.min(paso, Math.max(0, pasos.length - 1))}
                onChange={(ev) => enviar({ pantalla: 'ir', paso: Number(ev.target.value) })} disabled={!pasos.length}>
                {pasos.map((p, i) => <option key={i} value={i}>{p.etiqueta} · {Math.round(p.ms / 100) / 10} s</option>)}
              </Select>
              <span className={estilos.pasoTexto}>{pasos.length ? `${paso + 1} / ${pasos.length}` : 'sin escenas'}</span>
            </div>
            <p className={estilos.notaPrevia}>
              {datos.fechaDatos ? <>Datos hasta el <strong>{datos.fechaDatos.split('-').reverse().join('/')}</strong>, consultados con tu sesión. </> : null}
              Las fotos salen del servidor de imágenes interno: la Raspberry tiene que estar en la red de la oficina.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function limitarSegundos(valor: string): number {
  return Math.max(LIMITES_SEGUNDOS.min, Math.min(LIMITES_SEGUNDOS.max, Math.round(Number(valor) || LIMITES_SEGUNDOS.min)));
}

/** Vacío = vuelve al valor general de la pantalla. */
function segundosDiapositiva(d: Diapositiva, fase: Fase, valor: string): Diapositiva['segundos'] {
  const resto = { ...d.segundos };
  delete resto[fase];
  return valor.trim() === '' ? resto : { ...resto, [fase]: limitarSegundos(valor) };
}

function Selector<T extends string>({ etiqueta, valor, opciones, textos, alCambiar }: {
  etiqueta: string;
  valor: T;
  opciones: readonly T[];
  textos: Record<T, string>;
  alCambiar: (valor: T) => void;
}) {
  return (
    <Campo etiqueta={etiqueta}>
      {(id) => (
        <Select id={id} value={valor} onChange={(e) => alCambiar(e.target.value as T)}>
          {opciones.map((o) => <option key={o} value={o}>{textos[o]}</option>)}
        </Select>
      )}
    </Campo>
  );
}

function EstadoDatos({ estado, activa }: { estado: EstadoVista | undefined; activa: boolean }) {
  if (!activa) return <Badge tono="retirado">desactivada</Badge>;
  if (!estado || estado.estado === 'cargando') return <Badge tono="neutro">consultando…</Badge>;
  if (estado.estado === 'error') return <Badge tono="aviso">sin datos</Badge>;
  const v = estado.vista;
  return v.productos.length
    ? <Badge tono="tienes">{v.productos.length} productos · {v.periodo.titulo.toLowerCase()}</Badge>
    : <Badge tono="aviso">vacía: se salta</Badge>;
}
