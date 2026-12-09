/*
 * La pantalla de la oficina EN VIVO: `#/pantalla?p=<código>[&cada=<minutos>]`.
 *
 * La abre la Raspberry dentro del portal, con una cuenta de Microsoft que ha
 * iniciado sesión una vez (la misma sesión que cualquier usuario del portal:
 * nada de claves en la Pi). Consulta el modelo semántico con esa sesión,
 * monta el mismo HTML que se descarga desde el admin (`htmlPantalla`) y lo
 * pinta a pantalla completa en un iframe. Cada `cada` minutos (60 por
 * defecto) vuelve a consultar; el HTML nuevo entra al empezar la siguiente
 * vuelta, para no cortar una diapositiva a medias.
 *
 * Si un refresco falla (sin red, sesión caducada), sigue el último HTML bueno
 * con un aviso discreto en una esquina, y se reintenta a los 5 minutos.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useConexionApi } from '../../../ReportsPBI/SgiRetail/sgiretailDashboard';
import { decodificarPantalla, duracionCiclo, type Pantalla } from './configPantallas';
import { crearConsultasPantalla, RECURSOS_PANTALLA } from './consultasPantalla';
import { cargarVista, fechaDatosDe, type DatosPantalla, type VistaPantalla } from './datosPantalla';
import { htmlPantalla } from './htmlPantalla';
import estilos from './PantallaEnVivoPage.module.css';

export const LIMITES_REFRESCO = { min: 15, max: 720, porDefecto: 60 };
const REINTENTO_MS = 5 * 60_000;

export function minutosRefresco(valor: string | null): number {
  const n = Math.round(Number(valor));
  if (!valor || !Number.isFinite(n)) return LIMITES_REFRESCO.porDefecto;
  return Math.min(LIMITES_REFRESCO.max, Math.max(LIMITES_REFRESCO.min, n));
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Consulta todas las diapositivas activas; basta con que salga una. */
async function construirHtml(pantalla: Pantalla, conexion: ReturnType<typeof useConexionApi>): Promise<{ html: string; fallidas: number }> {
  const red = crearConsultasPantalla(conexion);
  const activas = pantalla.diapositivas.filter((d) => d.activa);
  const resultados = await Promise.allSettled(activas.map((d) => cargarVista(pantalla, d, red)));
  const vistas: Record<string, VistaPantalla> = {};
  let primerError: unknown = null;
  resultados.forEach((r, i) => {
    if (r.status === 'fulfilled') vistas[activas[i]!.id] = { ...r.value, id: activas[i]!.id };
    else primerError ??= r.reason;
  });
  if (activas.length && !Object.keys(vistas).length) throw primerError ?? new Error('ninguna diapositiva tiene datos');
  const datos: DatosPantalla = {
    generado: new Date().toISOString(),
    fechaDatos: fechaDatosDe(Object.values(vistas)),
    vistas,
    recursos: RECURSOS_PANTALLA,
  };
  return { html: htmlPantalla(pantalla, datos), fallidas: activas.length - Object.keys(vistas).length };
}

export function PantallaEnVivoPage() {
  const [parametros] = useSearchParams();
  const codigo = parametros.get('p') ?? '';
  const cada = minutosRefresco(parametros.get('cada'));
  const lectura = useMemo<{ pantalla: Pantalla } | { error: string }>(() => {
    if (!codigo) return { error: 'Falta la pantalla en el enlace. Cópialo desde Administración → Pantallas de la oficina → «Copiar enlace en vivo».' };
    try {
      return { pantalla: decodificarPantalla(codigo) };
    } catch (error) {
      return { error: mensajeDe(error) };
    }
  }, [codigo]);
  const pantalla = 'pantalla' in lectura ? lectura.pantalla : null;
  const conexion = useConexionApi();

  const [html, setHtml] = useState<string | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const pendiente = useRef<string | null>(null);
  const tieneHtml = useRef(false);
  const marco = useRef<HTMLIFrameElement>(null);

  // El HTML nuevo entra al volver a la primera diapositiva (o, si el marco no
  // avisa, cuando ya debería haber dado la vuelta).
  useEffect(() => {
    const escuchar = (e: MessageEvent) => {
      if (e.source !== marco.current?.contentWindow) return;
      const m = e.data as { pantalla?: string; paso?: number };
      if (m?.pantalla === 'paso' && m.paso === 0 && pendiente.current) {
        setHtml(pendiente.current);
        pendiente.current = null;
      }
    };
    window.addEventListener('message', escuchar);
    return () => window.removeEventListener('message', escuchar);
  }, []);

  useEffect(() => {
    if (!pantalla) return undefined;
    let vivo = true;
    let temporizador: number | undefined;
    let forzar: number | undefined;
    const vuelta = (duracionCiclo(pantalla) + 30) * 1000;

    const refrescar = async () => {
      try {
        const { html: nuevo, fallidas } = await construirHtml(pantalla, conexion);
        if (!vivo) return;
        if (!tieneHtml.current) {
          tieneHtml.current = true;
          setHtml(nuevo);
        } else {
          pendiente.current = nuevo;
          window.clearTimeout(forzar);
          forzar = window.setTimeout(() => {
            if (pendiente.current) {
              setHtml(pendiente.current);
              pendiente.current = null;
            }
          }, vuelta);
        }
        setErrorInicial(null);
        setAviso(fallidas ? `${fallidas} diapositiva${fallidas === 1 ? '' : 's'} sin datos en el último refresco` : null);
        temporizador = window.setTimeout(() => void refrescar(), cada * 60_000);
      } catch (error) {
        if (!vivo) return;
        const texto = mensajeDe(error);
        if (tieneHtml.current) setAviso(`Sin datos nuevos: ${texto}`);
        else setErrorInicial(texto);
        temporizador = window.setTimeout(() => void refrescar(), REINTENTO_MS);
      }
    };
    void refrescar();
    return () => {
      vivo = false;
      window.clearTimeout(temporizador);
      window.clearTimeout(forzar);
    };
  }, [pantalla, conexion, cada]);

  if (!pantalla) {
    return (
      <div className={`${estilos.vivo} portalBiRaiz`}>
        <div className={estilos.mensaje}>
          <strong>No se puede abrir la pantalla</strong>
          <span>{'error' in lectura ? lectura.error : ''}</span>
        </div>
      </div>
    );
  }
  return (
    <div className={`${estilos.vivo} portalBiRaiz`}>
      {html ? (
        <iframe ref={marco} className={estilos.marco} title={`${pantalla.nombre} · en vivo`} srcDoc={html} sandbox="allow-scripts" />
      ) : (
        <div className={estilos.mensaje}>
          <strong>{pantalla.titulo}</strong>
          <span>
            {errorInicial
              ? `No se han podido leer los datos: ${errorInicial}. Se reintenta en 5 minutos.`
              : 'Consultando los rankings…'}
          </span>
        </div>
      )}
      {html && aviso ? <div className={estilos.aviso} role="status">{aviso}</div> : null}
    </div>
  );
}
