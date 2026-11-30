/*
 * El bloque que sustituye al contenido cuando la lista no ha cargado o cuando
 * no hay nada que ensenar.
 *
 * Se escribe pensando en quien no sabe que hay una lista de SharePoint detras:
 * dice que ha pasado, si es culpa suya, y a quien avisar. El detalle tecnico
 * existe, pero plegado, porque a quien le sirve sabe abrirlo.
 */
import { AlertTriangle, Inbox, RotateCcw } from 'lucide-react';
import { Button } from './Button';
import { Card } from './Card';
import { esFalloDePermisos } from './estadoDeCarga';
import estilos from './AvisoDeCarga.module.css';

export interface AvisoDeCargaProps {
  /** El fallo de lectura, si lo hubo. */
  error?: Error | null;
  /** Vuelve a leer la lista. Solo se ofrece cuando hay error. */
  reintentar?: () => void;
  /** A quién escribir cuando el usuario no puede resolverlo solo. */
  contacto: string;
  /** Qué se esperaba encontrar, para el estado vacío: "informes", "áreas"… */
  queFalta?: string;
}

export function AvisoDeError({ error, reintentar, contacto }: AvisoDeCargaProps) {
  /*
   * Una denegacion no se cuenta como una caida. Decirle "no es cosa de tus
   * permisos" a quien no tiene acceso al origen le hace reintentar en bucle y
   * le esconde lo unico que resuelve: que le den de alta.
   */
  const sinPermiso = esFalloDePermisos(error);
  return (
    <Card className={estilos.aviso} role="alert">
      <AlertTriangle className={estilos.icono} size={28} strokeWidth={1.75} aria-hidden="true" />
      <div className={estilos.textos}>
        <h2 className={estilos.titulo}>
          {sinPermiso ? 'Todavía no tienes acceso al origen de los informes' : 'No hemos podido cargar los informes'}
        </h2>
        <p className={estilos.cuerpo}>
          {sinPermiso ? (
            <>
              Tu cuenta no tiene permiso sobre el origen de datos del portal, asi que la lista ni
              siquiera se puede leer. No se arregla reintentando: escribe a {contacto} y que te den
              acceso al entorno.
            </>
          ) : (
            <>
              No es cosa tuya ni de tus permisos: el portal no ha conseguido leer la lista. Vuelve a
              intentarlo y, si sigue igual, avisa a {contacto}.
            </>
          )}
        </p>
        {error ? (
          <details className={estilos.detalle}>
            <summary>Detalle técnico</summary>
            <p className={estilos.detalleTexto}>{error.message}</p>
          </details>
        ) : null}
      </div>
      {reintentar && !sinPermiso ? (
        <Button variante="primario" onClick={reintentar}>
          <RotateCcw size={16} strokeWidth={1.75} />
          Volver a intentarlo
        </Button>
      ) : null}
    </Card>
  );
}

export function AvisoDeVacio({ contacto, queFalta = 'informes' }: AvisoDeCargaProps) {
  return (
    <Card className={estilos.aviso}>
      <Inbox className={estilos.icono} size={28} strokeWidth={1.75} aria-hidden="true" />
      <div className={estilos.textos}>
        <h2 className={estilos.titulo}>Todavía no tienes ningún informe</h2>
        <p className={estilos.cuerpo}>
          Los {queFalta} se dan por grupo: aquí solo aparecen los de los grupos a los que
          perteneces. Si crees que deberías ver alguno, escribe a {contacto} y te damos acceso.
        </p>
      </div>
    </Card>
  );
}
