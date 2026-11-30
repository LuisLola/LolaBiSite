import { AlertTriangle, ExternalLink, Eye, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { URL_SITIO_PORTAL } from '../../config/tenant.config';
import type { AjustesDepartamento } from '../../data/DepartamentoRepository';
import { useConfiguracion } from '../../app/configuracion';
import { useAjustesDepartamento } from '../../data/estadoDepartamentos';
import { useIdentidad } from '../../data/ServiciosProvider';
import {
  esElMismoGrupo,
  nombreDeGrupo,
  type GrupoSP,
  type MiembroGrupo,
} from '../../domain/acceso';
import { agruparPorInforme } from '../../domain/paneles';
import type { Departamento, GrupoInforme } from '../../domain/types';
import { useDepartamentos, useMutacionesPanel, usePaneles } from '../../hooks/usePaneles';
import { AreaAvatar } from '../../ui/AreaAvatar';
import { Badge } from '../../ui/Badge';
import { BotonEnlace, Button } from '../../ui/Button';
import { useTema } from '../../tema/TemaProvider';
import { Campo, Select } from '../../ui/Campos';
import { Card } from '../../ui/Card';
import { SelectorGrupo, SelectorGrupoNombre, SelectorPersona } from '../../ui/Selectores';
import { cx } from '../../ui/cx';
import estilos from './AccesosPage.module.css';

/**
 * Quién ve qué. Una pregunta por departamento y su consecuencia debajo.
 *
 * Todo lo demás —el identificador del área de trabajo, el responsable— vive
 * plegado: es cierto, hace falta, y no es lo que se viene a mirar aquí.
 */
export function AccesosPage() {
  const { departamentos, cargando } = useDepartamentos();
  const { ajustes, guardar, restablecer, admiteRestablecer } = useAjustesDepartamento();
  const { data: paneles } = usePaneles();

  const porNombre = useMemo(() => new Map(ajustes.map((a) => [a.nombre, a])), [ajustes]);

  /*
   * Los informes de cada area, agrupados: el override de acceso se decide por
   * informe, no por cada una de sus pantallas. Al guardar se escribe en todas
   * las pantallas del informe, que es como se comporta el filtro al mirar.
   */
  const informesPorArea = useMemo(() => {
    const mapa = new Map<string, GrupoInforme[]>();
    for (const departamento of departamentos) {
      mapa.set(
        departamento.nombre,
        agruparPorInforme(paneles.filter((panel) => panel.departamento === departamento.nombre)),
      );
    }
    return mapa;
  }, [departamentos, paneles]);

  if (cargando) {
    return (
      <div className={estilos.pagina}>
        <p className={estilos.subtitulo}>Cargando departamentos…</p>
      </div>
    );
  }

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecera}>
        <div>
          <h1 className={estilos.titulo}>Quién ve qué</h1>
          <p className={estilos.subtitulo}>
            Estás en el grupo del área, ves sus informes. No estás, no aparecen. Un área sin grupo
            no la ve nadie, y un informe con grupo propio solo lo ve ese grupo.
          </p>
        </div>
        <div className={estilos.acciones}>
          <BotonEnlace a="/admin" variante="secundario">
            Volver a los informes
          </BotonEnlace>
          {admiteRestablecer ? (
            <Button variante="fantasma" onClick={() => void restablecer()}>
              <RotateCcw size={16} strokeWidth={1.75} />
              Restablecer
            </Button>
          ) : null}
        </div>
      </header>

      <div className={estilos.rejilla}>
        {departamentos.map((departamento) => (
          <TarjetaArea
            key={departamento.id}
            departamento={departamento}
            ajustes={porNombre.get(departamento.nombre)}
            informes={informesPorArea.get(departamento.nombre) ?? []}
            guardar={guardar}
          />
        ))}
      </div>

      <Administradores />

      <TemaDelPortal />
    </div>
  );
}

/**
 * Quién entra en Administración: los miembros del grupo de SharePoint que dice
 * la propiedad del web part. Es la pregunta que llega cada vez que alguien
 * intenta añadir un informe y el portal no le deja.
 */
function Administradores() {
  const { grupoAdministradores } = useConfiguracion();
  const identidad = useIdentidad();
  const [miembros, setMiembros] = useState<MiembroGrupo[] | null>(null);
  const [existe, setExiste] = useState(true);

  useEffect(() => {
    let vivo = true;
    void identidad
      .buscarGrupos(grupoAdministradores)
      .then(async (grupos) => {
        const grupo = grupos.find((g) => esElMismoGrupo(g, grupoAdministradores));
        if (!vivo) return;
        if (!grupo) {
          setExiste(false);
          return;
        }
        const lista = await identidad.getMiembros(grupo.id);
        if (vivo) setMiembros(lista);
      })
      .catch(() => {
        if (vivo) setMiembros([]);
      });
    return () => {
      vivo = false;
    };
  }, [identidad, grupoAdministradores]);

  return (
    <Card className={estilos.tema}>
      <div>
        <h2 className={estilos.temaTitulo}>Quién entra en Administración</h2>
        <p className={estilos.subtitulo}>
          Los miembros de <strong>{grupoAdministradores}</strong>. Son los únicos que añaden y
          editan informes, y los únicos que lo ven todo sin filtrar.
        </p>
      </div>
      {!existe ? (
        <p className={estilos.avisoLinea}>
          <AlertTriangle className={estilos.avisoIcono} size={17} strokeWidth={1.75} aria-hidden="true" />
          El grupo «{grupoAdministradores}» no existe en este sitio. Mientras no exista, solo entra
          quien administre el sitio.
        </p>
      ) : miembros === null ? (
        <p className={estilos.subtitulo}>Cargando…</p>
      ) : (
        <ul className={estilos.miembros}>
          {miembros.map((miembro) => (
            <li key={miembro.id} className={estilos.miembro}>
              {miembro.nombre}
              <span className={estilos.miembroCorreo}>{miembro.correo}</span>
            </li>
          ))}
        </ul>
      )}
      <a
        className={estilos.ayudaGrupo}
        href={`${URL_SITIO_PORTAL}/_layouts/15/user.aspx`}
        target="_blank"
        rel="noreferrer"
      >
        Añadir o quitar gente en los permisos del sitio
        <ExternalLink size={13} strokeWidth={1.75} />
      </a>
    </Card>
  );
}

/**
 * El tema del portal. Es un dato compartido, no una preferencia del navegador:
 * lo que se elige aqui lo ve todo el mundo.
 */
function TemaDelPortal() {
  const { temas, activo, puedeCambiar, guardando, cambiar } = useTema();
  const [mensaje, setMensaje] = useState('');

  if (!puedeCambiar) return null;

  return (
    <Card className={estilos.tema}>
      <div>
        <h2 className={estilos.temaTitulo}>Colores del portal</h2>
        <p className={estilos.subtitulo}>
          Lo que elijas aquí lo ve todo el mundo. Los temas son filas de la lista{' '}
          <strong>Marca LC</strong>.
        </p>
      </div>
      <div className={estilos.temaControles}>
        <Campo etiqueta="Tema activo">
          {(id) => (
            <Select
              id={id}
              value={activo}
              disabled={guardando}
              onChange={(evento) => {
                const elegido = evento.target.value;
                void cambiar(elegido).then(
                  () => setMensaje(`Tema «${elegido}» aplicado para todos.`),
                  (error: unknown) => {
                    console.error('[Portal BI] No se ha podido guardar el tema', error);
                    setMensaje('No se ha podido guardar: ¿tienes permiso de escritura en Marca LC?');
                  },
                );
              }}
            >
              {temas.map((tema) => (
                <option key={tema} value={tema}>
                  {tema}
                </option>
              ))}
            </Select>
          )}
        </Campo>
        {mensaje ? <p className={estilos.nota}>{mensaje}</p> : null}
      </div>
    </Card>
  );
}

interface TarjetaAreaProps {
  departamento: Departamento;
  ajustes: AjustesDepartamento | undefined;
  informes: GrupoInforme[];
  guardar: (ajustes: AjustesDepartamento) => Promise<void>;
}

function TarjetaArea({ departamento, ajustes, informes, guardar }: TarjetaAreaProps) {
  const identidad = useIdentidad();
  const [miembros, setMiembros] = useState<MiembroGrupo[] | null>(null);
  const [verLista, setVerLista] = useState(false);
  const [creando, setCreando] = useState(false);
  const [falloAlCrear, setFalloAlCrear] = useState('');
  const grupo = departamento.grupo;
  const grupoId = grupo?.id ?? '';

  /*
   * "Enlazado solo por el nombre": tiene equipo escrito pero sin objectId. El
   * portal lo empareja comparando texto, asi que un renombrado en SharePoint deja
   * el departamento fuera sin avisar. Se arregla volviendo a elegirlo.
   */
  const soloPorNombre = Boolean(grupo && !grupoId);
  const abierto = !grupo;

  useEffect(() => {
    let vivo = true;
    if (!grupoId) {
      setMiembros(null);
      return;
    }
    void identidad.getMiembros(grupoId).then((lista) => {
      if (vivo) setMiembros(lista);
    });
    return () => {
      vivo = false;
    };
  }, [identidad, grupoId]);

  const guardarCampo = useCallback(
    (cambios: Partial<AjustesDepartamento>) => {
      void guardar({ ...ajustes, nombre: departamento.nombre, ...cambios });
    },
    [guardar, ajustes, departamento.nombre],
  );

  return (
    <Card className={estilos.tarjeta}>
      <div className={estilos.encabezado}>
        <AreaAvatar
          iniciales={departamento.iniciales}
          color={departamento.color}
          colorTexto={departamento.colorTexto}
          huerfano={departamento.huerfano}
        />
        <div className={estilos.encabezadoTextos}>
          <div className={estilos.nombre}>{departamento.nombre}</div>
          <div className={estilos.conteo}>
            {departamento.totalInformes} {departamento.totalInformes === 1 ? 'informe' : 'informes'} ·{' '}
            {departamento.totalPaneles} {departamento.totalPaneles === 1 ? 'pantalla' : 'pantallas'}
          </div>
        </div>
        {abierto ? (
          <Badge tono="aviso">Sin grupo: no lo ve nadie</Badge>
        ) : soloPorNombre ? (
          <Badge tono="pruebas">Enlace frágil</Badge>
        ) : (
          <Badge tono="activo">Bien configurado</Badge>
        )}
      </div>

      {soloPorNombre ? (
        <p className={estilos.avisoLinea}>
          <AlertTriangle className={estilos.avisoIcono} size={17} strokeWidth={1.75} aria-hidden="true" />
          Guardado solo por el nombre: si alguien renombra el grupo, estos informes desaparecen.
          Vuelve a elegirlo abajo.
        </p>
      ) : null}

      {/* La pregunta. Es lo único que hay que entender de esta pantalla. */}
      <fieldset className={estilos.pregunta}>
        <legend className={estilos.preguntaTitulo}>¿Quién puede ver estos informes?</legend>

        <div className={estilos.equipo}>
          <span className={estilos.etiquetaEquipo}>Grupo de SharePoint</span>

          {/*
            Sin esto habia que salir a los permisos del sitio, crear el grupo
            con el nombre correcto, volver y elegirlo. Cuatro pasos y un nombre
            que adivinar, para la unica cosa que hay que hacer en esta pantalla.
          */}
          {abierto ? (
            <div className={estilos.crear}>
              <Button
                variante="secundario"
                pequeno
                disabled={creando}
                onClick={() => {
                  setFalloAlCrear('');
                  setCreando(true);
                  const nombre = nombreDeGrupo(departamento.nombre);
                  void identidad
                    .crearGrupo?.(nombre, `Ve los informes de ${departamento.nombre} en el Portal BI.`)
                    .then((grupo) => guardarCampo({ grupo }))
                    .catch((error: unknown) => {
                      const detalle = error instanceof Error ? error.message : String(error);
                      setFalloAlCrear(
                        detalle.indexOf('403') >= 0 || /denied|permission/i.test(detalle)
                          ? 'SharePoint no te deja crear grupos: hace falta ser propietario del sitio, ' +
                            'no basta con Edición. Pídeselo a quien administre el sitio.'
                          : `No se ha podido crear: ${detalle}`,
                      );
                    })
                    .finally(() => setCreando(false));
                }}
              >
                <Plus size={15} strokeWidth={1.75} />
                {creando ? 'Creando…' : `Crear «${nombreDeGrupo(departamento.nombre)}»`}
              </Button>
              <span className={estilos.crearNota}>
                Lo crea vacío y con permiso de lectura, y lo deja elegido. Luego metes a la gente.
              </span>
            </div>
          ) : null}

          {falloAlCrear ? <p className={estilos.avisoLinea}>{falloAlCrear}</p> : null}
          <SelectorGrupo
            grupo={grupo}
            alCambiar={(elegido) => guardarCampo({ grupo: elegido })}
            marcador="Elige el grupo que lo verá"
          />
          {/*
            Aquí solo se ELIGE. Los grupos se crean en SharePoint, y sin este
            enlace nadie sabe dónde: la lista sale corta y parece un error del
            portal en vez de un grupo que falta.
          */}
          <a
            className={estilos.ayudaGrupo}
            href={`${URL_SITIO_PORTAL}/_layouts/15/user.aspx`}
            target="_blank"
            rel="noreferrer"
          >
            ¿No está el grupo? Se crea en los permisos del sitio
            <ExternalLink size={13} strokeWidth={1.75} />
          </a>
        </div>
      </fieldset>

      {/* La consecuencia, en personas. */}
      <div className={estilos.consecuencia}>
        <span className={estilos.consecuenciaEtiqueta}>Lo ven ahora mismo</span>
        {abierto ? (
          <span className={estilos.consecuenciaTexto}>
            Solo los administradores, porque no hay grupo elegido.
          </span>
        ) : soloPorNombre ? (
          <span className={estilos.consecuenciaTexto}>
            No podemos contarlas hasta que el grupo esté bien enlazado.
          </span>
        ) : miembros === null ? (
          <span className={estilos.consecuenciaTexto}>Contando…</span>
        ) : (
          <>
            <span className={estilos.caras}>
              {miembros.slice(0, 3).map((miembro) => (
                <span key={miembro.id} className={estilos.cara} title={miembro.nombre}>
                  {iniciales(miembro.nombre)}
                </span>
              ))}
              {miembros.length > 3 ? (
                <span className={cx(estilos.cara, estilos.caraResto)}>+{miembros.length - 3}</span>
              ) : null}
            </span>
            <strong className={estilos.consecuenciaCifra}>
              {miembros.length} {miembros.length === 1 ? 'persona' : 'personas'}
            </strong>
            <Button variante="fantasma" pequeno onClick={() => setVerLista((previo) => !previo)}>
              <Eye size={16} strokeWidth={1.75} />
              {verLista ? 'Ocultar la lista' : 'Ver la lista'}
            </Button>
          </>
        )}
      </div>

      {verLista && miembros && miembros.length > 0 ? (
        <ul className={estilos.miembros}>
          {miembros.map((miembro) => (
            <li key={miembro.id} className={estilos.miembro}>
              {miembro.nombre}
              <span className={estilos.miembroCorreo}>{miembro.correo}</span>
              {miembro.rol === 'propietario' ? <Badge>Propietario</Badge> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <AccesoPorInforme informes={informes} grupoArea={grupo} />

      {/* Cierto, necesario, y no es lo que se viene a mirar aquí. */}
      <details className={estilos.detalles}>
        <summary className={estilos.detallesTitulo}>Más ajustes de este departamento</summary>
        <div className={estilos.detallesCuerpo}>
          <Campo etiqueta="Responsable del área" ayuda="A quién preguntar por estos informes.">
            {(id) => (
              <SelectorPersona
                id={id}
                valor={departamento.responsable ?? ''}
                alCambiar={(valor) => guardarCampo({ responsable: valor })}
              />
            )}
          </Campo>
        </div>
      </details>
    </Card>
  );
}

/**
 * Excepciones por informe. El grupo del área es la regla; aquí se rompe para
 * un informe suelto que tiene que ver menos gente (márgenes, nóminas) o más.
 *
 * Se guarda en TODAS las pantallas del informe: el filtro mira panel a panel,
 * así que dejar una sin el grupo la deja a la vista de toda el área.
 */
function AccesoPorInforme({ informes, grupoArea }: { informes: GrupoInforme[]; grupoArea?: GrupoSP }) {
  const { actualizar, admiteEscritura } = useMutacionesPanel();
  if (informes.length === 0) return null;

  const conGrupoPropio = informes.filter((informe) =>
    informe.paneles.some((panel) => panel.grupoAcceso?.trim()),
  ).length;

  const aplicar = (informe: GrupoInforme, nombreGrupo: string) => {
    for (const panel of informe.paneles) {
      if ((panel.grupoAcceso ?? '') !== nombreGrupo) {
        actualizar.mutate({ id: panel.id, cambios: { grupoAcceso: nombreGrupo } });
      }
    }
  };

  return (
    <details className={estilos.detalles}>
      <summary className={estilos.detallesTitulo}>
        Acceso por informe ({conGrupoPropio} de {informes.length} con grupo propio)
      </summary>
      <div className={estilos.detallesCuerpo}>
        <ul className={estilos.informes}>
          {informes.map((informe) => {
            const propio = informe.paneles.find((panel) => panel.grupoAcceso?.trim())?.grupoAcceso ?? '';
            const desigual = informe.paneles.some(
              (panel) => (panel.grupoAcceso ?? '') !== (informe.paneles[0]?.grupoAcceso ?? ''),
            );
            return (
              <li key={informe.reportId || informe.titulo} className={estilos.informe}>
                <span className={estilos.informeTitulo}>{informe.titulo}</span>
                <SelectorGrupoNombre
                  valor={propio}
                  alCambiar={(nombre) => aplicar(informe, nombre)}
                  marcador={grupoArea ? `El del área (${grupoArea.nombre})` : 'El del área'}
                />
                {desigual ? (
                  <span className={estilos.informeAviso}>
                    Sus pantallas tenían grupos distintos. Elige uno y quedan todas igual.
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
        {!admiteEscritura ? (
          <p className={estilos.nota}>Este origen no admite escribir: el cambio no se guardaría.</p>
        ) : null}
      </div>
    </details>
  );
}

/** Dos iniciales, para los círculos de quién lo ve. */
function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return '?';
  const primera = palabras[0]![0] ?? '';
  const ultima = palabras.length > 1 ? (palabras[palabras.length - 1]![0] ?? '') : '';
  return (primera + ultima).toUpperCase();
}
