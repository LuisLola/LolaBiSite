import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Tv,
  Upload,
  Users,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useConfiguracion } from '../../app/configuracion';
import { useRepositorio } from '../../data/ServiciosProvider';
import { useEstadoPaneles } from '../../data/estadoPaneles';
import { descargarExcel, filasDeFichero } from '../../data/excel/libroExcel';
import { filasAPaneles } from '../../data/excel/mapeo';
import { resumenAvisos } from '../../domain/calidad';
import { filtrarPorTexto, reordenarDepartamento, siguienteOrden } from '../../domain/paneles';
import { ESTADOS, type EstadoPanel, type Panel, type PanelInput } from '../../domain/types';
import { useDepartamentos, useMutacionesPanel, usePaneles } from '../../hooks/usePaneles';
import { Badge } from '../../ui/Badge';
import { BotonEnlace, Button } from '../../ui/Button';
import { Buscador, Campo, Input, Select } from '../../ui/Campos';
import { AvisoDeError } from '../../ui/AvisoDeCarga';
import { Card, CardCabecera, CardTitulo } from '../../ui/Card';
import { SectionLabel } from '../../ui/SectionLabel';
import { FilaVacia, Table, Td, Th } from '../../ui/Table';
import { cx } from '../../ui/cx';
import { useVisorPanel } from '../../ui/VisorPanel';
import { PanelFormModal } from './PanelFormModal';
import estilos from './AdminPage.module.css';

const COLUMNAS = 6;

/** Solo lo usa la tarjeta "Calidad de los datos"; la tabla ya no lleva columna de avisos. */
const GRAVEDAD_A_TONO = { alta: 'aviso', media: 'solicitar', baja: 'neutro' } as const;

/** Campos que se editan directamente sobre la fila. */
type CampoInline = 'nombre' | 'descripcion' | 'orden';

export function AdminPage() {
  const repositorio = useRepositorio();
  const { departamentoPorDefecto } = useConfiguracion();
  const { data: paneles = [], isPending, error } = usePaneles();
  const { recargar } = useEstadoPaneles();
  const { contactoSoporte } = useConfiguracion();
  const { departamentos } = useDepartamentos();
  const { crear, actualizar, retirar, reemplazarTodo, restablecer, admiteImportar, admiteEscritura } =
    useMutacionesPanel();
  const { abrirPanel } = useVisorPanel();

  const [consulta, setConsulta] = useState('');
  const [filtroDepartamento, setFiltroDepartamento] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('');
  const [editando, setEditando] = useState<Panel | null>(null);
  const [parametros, setParametros] = useSearchParams();
  const [creando, setCreando] = useState(() => parametros.get('nuevo') === '1');
  const [mensaje, setMensaje] = useState<{ texto: string; error?: boolean } | null>(null);
  const entradaFichero = useRef<HTMLInputElement>(null);

  const filtrados = useMemo(() => {
    let lista = paneles;
    if (filtroDepartamento) lista = lista.filter((p) => p.departamento === filtroDepartamento);
    if (filtroEstado) lista = lista.filter((p) => p.estado === filtroEstado);
    return filtrarPorTexto(lista, consulta);
  }, [paneles, filtroDepartamento, filtroEstado, consulta]);

  const avisos = useMemo(() => resumenAvisos(paneles, departamentos), [paneles, departamentos]);

  /*
   * El aviso que sube a la franja de arriba: primero el mas grave, y entre los
   * de la misma gravedad, el que afecta a mas filas. Con nueve avisos en una
   * lista nadie sabe por cual empezar; con uno arriba, si.
   */
  const avisoPrincipal = useMemo(() => {
    const peso = { alta: 3, media: 2, baja: 1 } as const;
    return [...avisos].sort(
      (a, b) =>
        (peso[b.gravedad as keyof typeof peso] ?? 0) - (peso[a.gravedad as keyof typeof peso] ?? 0) ||
        b.total - a.total,
    )[0];
  }, [avisos]);
  const nombresDepartamento = useMemo(() => departamentos.map((d) => d.nombre), [departamentos]);

  /*
   * Toda escritura pasa por aqui. mutate() es dispara-y-olvida: el fallo se
   * guardaba en el estado del proveedor y esta pantalla no lo pintaba, asi que
   * un 403 de Dataverse o un area que no existe se veian como "Anadido X" y
   * luego la fila no estaba. Ahora el exito se cuenta cuando ha ocurrido.
   */
  const avisar = <T,>(promesa: Promise<T>, exito: string, fallo: string) => {
    void promesa.then(
      () => setMensaje({ texto: exito }),
      (error: unknown) => {
        const detalle = error instanceof Error ? error.message : String(error);
        setMensaje({ texto: `${fallo}: ${detalle}`, error: true });
      },
    );
  };

  const editarCampo = (panel: Panel, campo: CampoInline, valor: string) => {
    const cambios: Partial<PanelInput> =
      campo === 'orden' ? { orden: Number(valor) || 0 } : { [campo]: valor };
    avisar(
      actualizar.mutateAsync({ id: panel.id, cambios }),
      `Guardado «${panel.nombre}».`,
      `No se ha podido guardar «${panel.nombre}»`,
    );
  };

  /*
   * EN SERIE y con await. Antes salian dos escrituras sin esperar, cada una
   * disparando su propia recarga, y la lenta pisaba el resultado de la rapida.
   * El calculo de quien se mueve esta en reordenarDepartamento(), con su test.
   */
  const mover = async (panel: Panel, direccion: -1 | 1) => {
    try {
      for (const { id, orden } of reordenarDepartamento(paneles, panel, direccion)) {
        await actualizar.mutateAsync({ id, cambios: { orden } });
      }
    } catch (error) {
      setMensaje({ texto: `No se ha podido reordenar: ${String(error)}`, error: true });
    }
  };

  /*
   * La copia va al FINAL de su departamento (siguienteOrden), no a orden + 1:
   * ese +1 chocaba con el siguiente hermano y dejaba dos filas empatadas, que
   * es justo lo que rompia las flechas de subir y bajar.
   *
   * Y el mensaje de exito va DESPUES de que la escritura termine. Antes salia
   * antes de saber si habia ido bien y, como el fallo se perdia por el camino,
   * el unico sintoma era que no aparecia nada.
   */
  const duplicar = async (panel: Panel) => {
    try {
      await crear.mutateAsync({
        nombre: `${panel.nombre} (copia)`,
        urlPanel: panel.urlPanel,
        departamento: panel.departamento,
        // Con origen Dataverse es el area, no el departamento, lo que se
        // guarda: sin esto la copia naceria sin enlace y el POST fallaria.
        area: panel.area ?? '',
        pregunta: panel.pregunta ?? '',
        descripcion: panel.descripcion ?? '',
        grupoAcceso: panel.grupoAcceso ?? '',
        destacado: false,
        orden: siguienteOrden(paneles, panel.departamento),
        estado: 'En pruebas',
      });
      setMensaje({ texto: `Duplicado «${panel.nombre}» en estado En pruebas.` });
    } catch (error) {
      setMensaje({ texto: `No se ha podido duplicar: ${String(error)}`, error: true });
    }
  };

  const importar = async (fichero: File) => {
    try {
      const filas = await filasDeFichero(fichero);
      const { paneles: importados, filasVacias } = filasAPaneles(filas);
      if (importados.length === 0) {
        setMensaje({ texto: 'Ese fichero no tiene ninguna fila reconocible.', error: true });
        return;
      }
      await reemplazarTodo.mutateAsync(importados);
      setMensaje({
        texto: `Importados ${importados.length} paneles de ${fichero.name}${
          filasVacias > 0 ? ` (${filasVacias} filas vacías descartadas)` : ''
        }.`,
      });
    } catch (error) {
      setMensaje({ texto: `No se ha podido leer el fichero: ${String(error)}`, error: true });
    }
  };

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecera}>
        <div>
          <h1 className={estilos.titulo}>Los informes del portal</h1>
          <p className={estilos.subtitulo}>
            Una fila por pantalla de Power BI, en cualquier estado. Origen actual:{' '}
            <strong>{repositorio.nombre}</strong>.
            {admiteEscritura
              ? ' Lo que escribas aquí se ve en el portal al momento.'
              : ' Desde aquí solo se consulta: el catálogo se edita en la app de Informes.'}
          </p>
        </div>
        <div className={estilos.accionesCabecera}>
          <input
            ref={entradaFichero}
            type="file"
            accept=".xlsx,.xls,.csv"
            className={estilos.ficheroOculto}
            onChange={(evento) => {
              const fichero = evento.target.files?.[0];
              if (fichero) void importar(fichero);
              evento.target.value = '';
            }}
          />
          {admiteEscritura && admiteImportar ? (
            <Button variante="secundario" onClick={() => entradaFichero.current?.click()}>
              <Upload size={14} strokeWidth={1.75} />
              Importar Excel
            </Button>
          ) : null}
          <Button variante="secundario" onClick={() => void descargarExcel(paneles)}>
            <Download size={14} strokeWidth={1.75} />
            Exportar a Excel
          </Button>
          {admiteEscritura && repositorio.restablecer ? (
            <Button
              variante="fantasma"
              onClick={() => {
                void restablecer.mutateAsync().then(() =>
                  setMensaje({ texto: 'Cambios locales descartados: se ha vuelto al fichero del proyecto.' }),
                );
              }}
              title="Descarta lo guardado en este navegador y relee src/data/paneles.xlsx"
            >
              <RotateCcw size={14} strokeWidth={1.75} />
              Restablecer
            </Button>
          ) : null}
          <BotonEnlace a="/admin/accesos" variante="secundario">
            <Users size={16} strokeWidth={1.75} />
            Quién ve qué
          </BotonEnlace>
          <BotonEnlace a="/admin/pantallas" variante="secundario">
            <Tv size={16} strokeWidth={1.75} />
            Pantallas de la oficina
          </BotonEnlace>
          {admiteEscritura ? (
            <Button variante="primario" onClick={() => setCreando(true)}>
              <Plus size={16} strokeWidth={1.75} />
              Añadir un informe
            </Button>
          ) : null}
        </div>
      </header>

      {mensaje ? (
        <p className={cx(estilos.mensaje, mensaje.error && estilos.mensajeError)}>{mensaje.texto}</p>
      ) : null}

      {/* Si el origen no responde, la tabla vacia parece un catalogo vacio. */}
      {error && paneles.length === 0 ? (
        <AvisoDeError error={error} reintentar={() => void recargar()} contacto={contactoSoporte} />
      ) : null}

      {avisoPrincipal ? (
        <p className={estilos.franjaAviso}>
          <AlertTriangle className={estilos.franjaAvisoIcono} size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className={estilos.franjaAvisoTexto}>
            <strong>{avisoPrincipal.mensaje}</strong> Afecta a {avisoPrincipal.total}{' '}
            {avisoPrincipal.total === 1 ? 'fila' : 'filas'}.
          </span>
        </p>
      ) : null}

      <div className={estilos.barraFiltros}>
        <div className={estilos.filtroBuscador}>
          <Buscador
            etiquetaAccesible="Buscar en todas las pantallas"
            placeholder="Buscar por nombre, explicación o departamento…"
            value={consulta}
            onChange={(evento) => setConsulta(evento.target.value)}
          />
        </div>
        <Campo etiqueta="Departamento">
          {(id) => (
            <Select id={id} value={filtroDepartamento} onChange={(e) => setFiltroDepartamento(e.target.value)}>
              <option value="">Todos</option>
              {nombresDepartamento.map((nombre) => (
                <option key={nombre} value={nombre}>
                  {nombre}
                </option>
              ))}
            </Select>
          )}
        </Campo>
        <Campo etiqueta="Estado">
          {(id) => (
            <Select id={id} value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)}>
              <option value="">Todos</option>
              {ESTADOS.map((estado) => (
                <option key={estado} value={estado}>
                  {estado}
                </option>
              ))}
            </Select>
          )}
        </Campo>
        <span className={estilos.resumenFiltro}>
          {filtrados.length} de {paneles.length} pantallas
        </span>
      </div>

      {avisos.length > 0 ? (
        <Card compacta>
          <CardCabecera>
            <CardTitulo>Calidad de los datos</CardTitulo>
            <SectionLabel>{avisos.length} tipos de aviso</SectionLabel>
          </CardCabecera>
          <ul className={estilos.avisos}>
            {avisos.map((aviso) => (
              <li key={aviso.tipo} className={estilos.avisoFila}>
                <Badge tono={GRAVEDAD_A_TONO[aviso.gravedad as keyof typeof GRAVEDAD_A_TONO] ?? 'neutro'}>
                  {aviso.gravedad}
                </Badge>
                {aviso.mensaje}
                <span className={estilos.avisoTotal}>{aviso.total}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card sinRelleno compacta>
        <Table className={estilos.tablaAdmin}>
          <thead>
            <tr>
              <Th numerico estrecha>Orden</Th>
              <Th>Pantalla</Th>
              <Th>Departamento</Th>
              <Th>Qué se lee en el portal</Th>
              <Th estrecha>Estado</Th>
              <Th estrecha>Acciones</Th>
            </tr>
          </thead>
          <tbody>
            {isPending ? (
              <FilaVacia colSpan={COLUMNAS}>Cargando…</FilaVacia>
            ) : filtrados.length === 0 ? (
              <FilaVacia colSpan={COLUMNAS}>Ninguna pantalla coincide con los filtros.</FilaVacia>
            ) : (
              filtrados.map((panel) => {
                return (
                  <tr key={panel.id} className={cx(estilos.fila, panel.estado === 'Retirado' && estilos.filaRetirada)}>
                    <Td estrecha>
                      <Input
                        enLinea
                        disabled={!admiteEscritura}
                        type="number"
                        step={10}
                        min={0}
                        className={estilos.celdaOrden}
                        aria-label={`Orden de ${panel.nombre}`}
                        defaultValue={panel.orden}
                        onBlur={(evento) => {
                          if (Number(evento.target.value) !== panel.orden) {
                            editarCampo(panel, 'orden', evento.target.value);
                          }
                        }}
                      />
                    </Td>
                    <Td>
                      <span className={estilos.nombreCelda}>
                        <Input
                          enLinea
                          disabled={!admiteEscritura}
                          className={estilos.nombreTexto}
                          aria-label={`Nombre de ${panel.nombre}`}
                          defaultValue={panel.nombre}
                          onBlur={(evento) => {
                            if (evento.target.value !== panel.nombre) {
                              editarCampo(panel, 'nombre', evento.target.value);
                            }
                          }}
                        />
                        <span className={estilos.nombreMeta}>
                          {panel.reportId
                            ? `${panel.reportId.slice(0, 8)}… · ${panel.pageName || 'sin página'}`
                            : 'sin informe'}
                          {panel.destacado ? ' · destacado' : ''}
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <Select
                        enLinea
                        disabled={!admiteEscritura}
                        className={estilos.celdaDepartamento}
                        aria-label={`Departamento de ${panel.nombre}`}
                        value={panel.departamento}
                        onChange={(evento) =>
                          actualizar.mutate({ id: panel.id, cambios: { departamento: evento.target.value } })
                        }
                      >
                        {[...new Set([panel.departamento, ...nombresDepartamento])]
                          .filter(Boolean)
                          .map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                      </Select>
                    </Td>
                    <Td className={estilos.celdaTexto}>
                      <Input
                        enLinea
                        disabled={!admiteEscritura}
                        aria-label={`Descripción de ${panel.nombre}`}
                        placeholder="Sin descripción"
                        defaultValue={panel.descripcion ?? ''}
                        onBlur={(evento) => {
                          if (evento.target.value !== (panel.descripcion ?? '')) {
                            editarCampo(panel, 'descripcion', evento.target.value);
                          }
                        }}
                      />
                    </Td>
                    <Td estrecha>
                      <Select
                        enLinea
                        disabled={!admiteEscritura}
                        className={estilos.celdaEstado}
                        aria-label={`Estado de ${panel.nombre}`}
                        value={panel.estado}
                        onChange={(evento) =>
                          actualizar.mutate({
                            id: panel.id,
                            cambios: { estado: evento.target.value as EstadoPanel },
                          })
                        }
                      >
                        {ESTADOS.map((estado) => (
                          <option key={estado} value={estado}>
                            {estado}
                          </option>
                        ))}
                      </Select>
                    </Td>
                    <Td estrecha className={estilos.celdaAcciones}>
                      <span className={estilos.acciones}>
                        {admiteEscritura ? (
                          <>
                            <Button pequeno soloIcono variante="fantasma" title="Subir" onClick={() => mover(panel, -1)}>
                              <ArrowUp size={13} strokeWidth={1.75} />
                            </Button>
                            <Button pequeno soloIcono variante="fantasma" title="Bajar" onClick={() => mover(panel, 1)}>
                              <ArrowDown size={13} strokeWidth={1.75} />
                            </Button>
                            <Button pequeno soloIcono variante="fantasma" title="Editar" onClick={() => setEditando(panel)}>
                              <Pencil size={13} strokeWidth={1.75} />
                            </Button>
                            <Button pequeno soloIcono variante="fantasma" title="Duplicar" onClick={() => duplicar(panel)}>
                              <Copy size={13} strokeWidth={1.75} />
                            </Button>
                          </>
                        ) : null}
                        <Button
                          pequeno
                          soloIcono
                          variante="fantasma"
                          title="Ver incrustado"
                          aria-label={`Ver ${panel.nombre} incrustado`}
                          onClick={() => abrirPanel(panel)}
                        >
                          <Monitor size={13} strokeWidth={1.75} />
                        </Button>
                        {admiteEscritura ? (
                          <Button
                            pequeno
                            soloIcono
                            variante="fantasma"
                            title="Retirar (borrado lógico)"
                            disabled={panel.estado === 'Retirado'}
                            onClick={() =>
                              avisar(
                                retirar.mutateAsync(panel.id),
                                `«${panel.nombre}» pasa a Retirado. No se borra ninguna fila.`,
                                `No se ha podido retirar «${panel.nombre}»`,
                              )
                            }
                          >
                            <Trash2 size={13} strokeWidth={1.75} />
                          </Button>
                        ) : null}
                      </span>
                    </Td>
                  </tr>
                );
              })
            )}
          </tbody>
        </Table>
      </Card>

      <div className={estilos.pie}>
        <span>
          Retirar no borra nada: la fila se queda con Estado = «Retirado» y deja de salir en el portal.
        </span>
        <span>
          Exportar genera el Excel con las columnas del export original más las nuevas, listo para
          volver a subirlo a SharePoint.
        </span>
      </div>

      {creando ? (
        <PanelFormModal
          departamentos={nombresDepartamento}
          departamentoPorDefecto={departamentoPorDefecto ?? ''}
          guardando={crear.isPending}
          alCerrar={() => {
            setCreando(false);
            if (parametros.has('nuevo')) setParametros({}, { replace: true });
          }}
          alGuardar={(entrada) => {
            avisar(
              crear.mutateAsync(entrada),
              `Añadido «${entrada.nombre}».`,
              `No se ha podido añadir «${entrada.nombre}»`,
            );
            setCreando(false);
          }}
        />
      ) : null}

      {editando ? (
        <PanelFormModal
          panel={editando}
          departamentos={nombresDepartamento}
          guardando={actualizar.isPending}
          alCerrar={() => setEditando(null)}
          alGuardar={(entrada) => {
            avisar(
              actualizar.mutateAsync({ id: editando.id, cambios: entrada }),
              `Guardado «${entrada.nombre}».`,
              `No se ha podido guardar «${entrada.nombre}»`,
            );
            setEditando(null);
          }}
        />
      ) : null}
    </div>
  );
}
