/*
 * La red de las pantallas: metadatos de cada modelo (fecha máxima, temporada)
 * y el informe `pantalla`, con la sesión de quien abre el portal.
 *
 * Lo comparten el admin (vista previa y descarga) y la pantalla en vivo
 * (`/pantalla`). Los metadatos se piden directos a la API, sin la caché de
 * sesión de los clientes de cada modelo: la pantalla en vivo está abierta
 * días y tiene que ver avanzar la fecha máxima. Cada red guarda los suyos el
 * tiempo que vive; la pantalla en vivo crea una red nueva en cada refresco.
 */
import { useMemo } from 'react';
import { FUENTE_MANROPE_DATA_URI as fuente } from './fuenteManrope';
import { LEOPARDO_DATA_URI as leopardo } from '../../../ui/marca/leopardo.datauri';
import { LOGO_DATA_URI as logotipo } from '../../../ui/marca/logo.datauri';
import type { MetadatosB2B } from '../../../ReportsPBI/B2B/clienteB2B';
import {
  pedirApi,
  useConexionApi,
  type ConexionSgiRetail,
  type FilaResultado,
  type MetadatosDesempeno,
} from '../../../ReportsPBI/SgiRetail/sgiretailDashboard';
import type { Canal } from './configPantallas';
import type { ConsultasPantalla, MetaCanal, RecursosPantalla } from './datosPantalla';

export const RECURSOS_PANTALLA: RecursosPantalla = { leopardo, logotipo, fuente };

const MODELO: Record<Canal, { ruta: string; nombre: string }> = {
  B2C: { ruta: 'sgiretail', nombre: 'SgiRetail' },
  B2B: { ruta: 'b2b', nombre: 'B2B' },
};

export function crearConsultasPantalla(conexion: ConexionSgiRetail): ConsultasPantalla {
  const metas = new Map<Canal, Promise<MetaCanal>>();
  return {
    meta(canal: Canal) {
      let meta = metas.get(canal);
      if (!meta) {
        const { ruta, nombre } = MODELO[canal];
        meta = pedirApi<MetadatosDesempeno | MetadatosB2B>(conexion, `/api/informes/${ruta}/metadatos`, undefined, nombre).then(
          (m) => ({ fechaMaxima: m.fechaMaxima, fechaMinima: m.fechaMinima, temporadaActual: m.temporadaActual }),
        );
        meta.catch(() => metas.delete(canal));
        metas.set(canal, meta);
      }
      return meta;
    },
    async ranking(canal: Canal, cuerpo: object) {
      const { ruta, nombre } = MODELO[canal];
      const respuesta = await pedirApi<{ valor?: FilaResultado[] }>(
        conexion,
        `/api/informes/${ruta}/pantalla`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) },
        nombre,
      );
      return respuesta.valor ?? [];
    },
  };
}

/** La red del admin: una por conexión, con sus metadatos mientras dure la página. */
export function useConsultasPantalla(): ConsultasPantalla {
  const conexion = useConexionApi();
  return useMemo(() => crearConsultasPantalla(conexion), [conexion]);
}
