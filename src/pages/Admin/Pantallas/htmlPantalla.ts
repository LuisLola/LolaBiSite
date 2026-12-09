/*
 * El HTML de una pantalla: UN fichero autónomo (CSS y JS vanilla en línea, la
 * fuente y el logo como data URI, los datos ya consultados dentro). No llama a
 * la API: la Raspberry no tiene sesión. Las fotos van por su URL del servidor
 * de imágenes interno; si una no carga, sale una tarjeta tipográfica.
 *
 * La vista previa del admin y el fichero descargado salen de esta misma
 * función, así que lo que se ve es lo que se exporta. Puro y con tests.
 */
import {
  ETIQUETA_FASE,
  diasAvisoDe,
  fasesVisibles,
  segundosDe,
  type Fase,
  type Pantalla,
} from './configPantallas';
import type { DatosPantalla, VistaPantalla } from './datosPantalla';
import { CSS_PANTALLA, JS_PANTALLA } from './runtimePantalla';

/** Favicon (monograma LC, 32 px) incrustado para que el fichero HTML sea autónomo. Origen: docs/favicon.png. */
const FAVICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAOjSURBVFhH7VZJKLVhFL5mykahEAsLU5IhMyFSiCKxEZJIGTYWFsiUTCEW5mGBSOYp00LmeZYVYmEhJSmUev7Oqft2fReff/P/m/vUm/ud837nPO95n3M+CvxnKKSGfw0NAQ0BDQFZAnt7e1hYWMDy8jKOj4+lbjXQ/q6uLlRXV6O9vR07OzvSLZ8gS8DOzg7m5ubQ09ODt7e31C0wMTEBd3d3KBQKtUX2mZkZ6SsMWQKOjo6Ijo6Gs7MzfH19pW5GZWWlSJaTk4OzszM8PDzg9PQUeXl5wtfc3Cx9VZ6Avb09/Pz8+BRfERgZGREJqOxfob6+XuxZWVn55JMl4ODggMDAQDg5OcHf3/+T7/X1FTY2NhzYw8ODbW9vb5ibm8PFxQXe39/FXvLTPi8vL5UIvyBAFSACyr+qmJ6eFicbHBxkW1NTE8rKyjA7O4vu7m58fHywvaGhQezd3d0VMWQJ0MljYmLg5uYGFxcXjI2NYXx8nEuZkJAggvb09KCurg61tbW4vLzE+fk5+vr6sLW1xXEODg44hqurK0ZHR0X8XxGIiIiAp6cnLC0t+Z5JTJQoKSkJkZGRiIqKQklJCdra2nB1dYWamhp+rqio4Kv4CbIEqAtIfHR3tra22NjYwMnJCZaWlrgaq6urXG6qyPz8PNuJwN3dHZ6enqTh1PAjgZeXF5iZmSE0NJS7gNbAwADfNw0n0sDw8DATWVtbQ29vL1paWlj1v8WPBEg4BgYGCAoK4vujoRQQEMDXQUJbXFzE0dERi4pI9Pf3c3IiKQVpID09HWlpaUxWCUGAJlV4eDien5/5eXJyEikpKVwBaiEioKWlhdTUVA5C911aWsqDp7y8HBkZGSzOoqIiHB4eigRK5ObmCsFub28LuyCwv78PU1NTxMXFobi4GImJiRzUxMQEYWFhvIgAnZQqo4S1tTX79PX1ufwkUvpuqILmhYWFhfwcIMXm5+ejoKAAU1NTqKqq4u9AcHAwQkJCuAsKCwu5va6vr3Fzc8MdQVWh4FZWVujo6FDTQFZW1t9Pwvv7e241Y2NjxMbGcrvp6upCW1sbRkZG/JsWVSkzMxOGhoacwMfHhytBiejrmZycLJLTkJLiWwKbm5ssNHqRqkCnVwZSXTQjsrOzORHphGzx8fFcRR0dHX4m0dJ4/grfEnh8fGQhtra28oSj3m5sbFRbpPihoSF0dnbi9vaW1U4jeH19nVuU/j/4Cd8S+FfQENAQ0BD4A/q27jU8FFimAAAAAElFTkSuQmCC';

/** Cada escena es un momento de la secuencia; una fase puede tener varias (podio: 3-2 y luego el 1). */
export type Escena = 'portada' | 'cuenta' | 'podio' | 'uno' | 'rejilla';

export interface Paso {
  /** Índice en `vistas` del fichero. */
  v: number;
  diapositiva: string;
  fase: Fase;
  escena: Escena;
  /** Puestos que enseña, de `desde` a `hasta` (ambos incluidos). */
  desde: number;
  hasta: number;
  ms: number;
  /** «2 · B2C Prenda · Cuenta atrás (10–4)», para el selector del admin. */
  etiqueta: string;
}

export type VistaFichero = VistaPantalla & { tituloTop: string };

export interface CargaPantalla {
  titulo: string;
  opciones: Pantalla['opciones'];
  diasAviso: number;
  generado: string;
  fechaDatos: string;
  /** Horas entre recargas suaves de la página (al acabar un ciclo). */
  recargaHoras: number;
  vistas: VistaFichero[];
  pasos: Paso[];
}

/** Tarjetas por página en la cuenta atrás: más no se leen a 4 m. */
export const MAX_CUENTA = 7;

/** Reparte `total` puestos en páginas de hasta MAX_CUENTA, lo más iguales posible. */
function paginas(desde: number, hasta: number): Array<[number, number]> {
  const total = hasta - desde + 1;
  if (total <= 0) return [];
  const n = Math.ceil(total / MAX_CUENTA);
  const salida: Array<[number, number]> = [];
  let fin = hasta;
  for (let i = 0; i < n; i += 1) {
    const tam = Math.ceil((fin - desde + 1) / (n - i));
    salida.push([fin - tam + 1, fin]);
    fin -= tam;
  }
  return salida;
}

/** La secuencia completa de la pantalla: qué escena, con qué puestos y cuánto dura. */
export function pasosPantalla(pantalla: Pantalla, datos: DatosPantalla): { vistas: VistaFichero[]; pasos: Paso[] } {
  const vistas: VistaFichero[] = [];
  const pasos: Paso[] = [];
  for (const d of pantalla.diapositivas) {
    const vista = datos.vistas[d.id];
    if (!d.activa || !vista || vista.productos.length === 0) continue;
    const n = Math.min(d.top, vista.productos.length);
    const fases = fasesVisibles(d, n);
    if (!fases.length) continue;
    const v = vistas.length;
    vistas.push({
      ...vista,
      productos: vista.productos.slice(0, n),
      tituloTop: `TOP ${n} ${vista.periodo.adjetivo.toUpperCase()}`,
    });
    const segundos = segundosDe(pantalla, d);
    const nombre = `${v + 1} · ${d.canal} ${vista.marcaTexto} ${vista.categoriaTexto} ${d.medida === 'importe' ? '€' : 'Ud.'}`;
    const paso = (fase: Fase, escena: Escena, desde: number, hasta: number, ms: number) =>
      pasos.push({
        v,
        diapositiva: d.id,
        fase,
        escena,
        desde,
        hasta,
        ms: Math.round(ms),
        etiqueta: `${nombre} · ${ETIQUETA_FASE[fase]}${
          escena === 'portada' ? '' : escena === 'uno' ? ' (nº 1)' : escena === 'rejilla' ? ` (1–${hasta})` : ` (${hasta}–${desde})`
        }`,
      });
    for (const fase of fases) {
      const ms = segundos[fase] * 1000;
      if (fase === 'portada') paso(fase, 'portada', 1, n, ms);
      if (fase === 'cuenta') {
        const trozos = paginas(4, n);
        for (const [desde, hasta] of trozos) paso(fase, 'cuenta', desde, hasta, ms / trozos.length);
      }
      if (fase === 'podio') {
        if (n >= 2) {
          paso(fase, 'podio', 2, Math.min(3, n), ms * 0.4);
          paso(fase, 'uno', 1, 1, ms * 0.6);
        } else {
          paso(fase, 'uno', 1, 1, ms);
        }
      }
      if (fase === 'rejilla') paso(fase, 'rejilla', 1, n, ms);
    }
  }
  return { vistas, pasos };
}

export function cargaPantalla(pantalla: Pantalla, datos: DatosPantalla): CargaPantalla {
  const { vistas, pasos } = pasosPantalla(pantalla, datos);
  return {
    titulo: pantalla.titulo,
    opciones: { ...pantalla.opciones },
    diasAviso: diasAvisoDe(pantalla),
    generado: datos.generado,
    fechaDatos: datos.fechaDatos,
    recargaHoras: 4,
    vistas,
    pasos,
  };
}

const DATA_URI = /^data:[\w.+/-]+;base64,[A-Za-z0-9+/=]+$/u;

/** Solo data: URI en base64: nada que pueda cerrar el `url("…")` del CSS. */
export function dataUriSegura(valor: string): string {
  return DATA_URI.test(valor) ? valor : '';
}

/** JSON dentro de <script>: sin «</script>» ni separadores de línea de JS. */
export function jsonEnScript(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/</gu, '\\u003c')
    .replace(/>/gu, '\\u003e')
    .replace(/&/gu, '\\u0026')
    .replace(new RegExp(String.fromCharCode(0x2028), 'gu'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'gu'), '\\u2029');
}

function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** El fichero completo. Mismo resultado para la vista previa y la descarga. */
export function htmlPantalla(pantalla: Pantalla, datos: DatosPantalla): string {
  const carga = cargaPantalla(pantalla, datos);
  const fuente = dataUriSegura(datos.recursos.fuente);
  const leo = dataUriSegura(datos.recursos.leopardo);
  const logo = dataUriSegura(datos.recursos.logotipo);
  const raiz = [
    leo ? `--img-leo:url("${leo}");` : '',
    logo ? `--img-logo:url("${logo}");` : '',
  ].join('');
  const fuenteCss = fuente
    ? `@font-face{font-family:'Manrope LC';src:url("${fuente}") format('woff2');font-weight:200 800;font-style:normal;font-display:block}`
    : '';
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Portal BI · pantallas">
<link rel="icon" type="image/png" href="${FAVICON}">
<title>${escaparHtml(`${pantalla.nombre} · ${pantalla.titulo}`)}</title>
<style>${fuenteCss}:root{${raiz}}</style>
<style>${CSS_PANTALLA}</style>
</head>
<body>
<div id="escena"></div>
<script type="application/json" id="datos-pantalla">${jsonEnScript(carga)}</script>
<script>${JS_PANTALLA}</script>
</body>
</html>
`;
}

/** «pantalla-cocina-2026-12-09.html». */
export function nombreFichero(pantalla: Pantalla, fecha: string): string {
  const base = pantalla.nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
  return `pantalla-${base || 'oficina'}-${fecha}.html`;
}
