/*
 * Contrato del tema: los tokens que se pueden cambiar y su valor de arranque.
 *
 * Las claves son EXACTAMENTE el nombre de la variable CSS sin "--". Por eso una
 * fila de la lista "Marca LC" es `primario` / `#6f263d` y el inyector solo tiene
 * que hacer `--${clave}: ${valor}`: no hay tabla de mapeo que mantener.
 *
 * Los tokens derivados (--primario-hover, --velo-modal, los --sobre-primario-*,
 * los tintes de chip) NO estan aqui a proposito: se calculan con color-mix() en
 * src/ui/tokens.global.css a partir de estos, asi que siguen a la marca solos.
 *
 * Los valores de aqui tienen que coincidir con el bloque BASE de tokens.global.css.
 * tema.test.ts lo comprueba.
 *
 * Este fichero lo compilan las dos cadenas (Vite y SPFx con TS 4.7): TypeScript
 * plano, sin imports de @microsoft/* y sin sintaxis posterior a 4.7.
 */

/**
 * Valor del token `logo` cuando no hay logo puesto. La barra superior lo mira
 * para decidir entre esa imagen y el logo propio del paquete (LogoLC).
 */
export const SIN_LOGO = 'none';

export const TOKENS = [
  // Marca
  'primario',
  'primario-texto',
  'primario-suave',
  'acento',
  'lila',
  'azul',
  'logo',
  // Estado
  'positivo',
  'negativo',
  'alerta',
  'aviso-texto',
  // Superficies
  'lienzo',
  'papel',
  'tarjeta',
  'borde-tarjeta',
  'divisor',
  'divisor-fuerte',
  'fila-alterna',
  // Texto
  'texto',
  'texto-secundario',
  'texto-terciario',
  // Forma
  'radio-tarjeta',
  'radio-boton',
  'radio-chip',
  'radio-expresivo',
  'radio-pildora',
  // Ritmo
  'espacio-1',
  'espacio-2',
  'espacio-3',
  'espacio-4',
  'espacio-5',
  'espacio-6',
  'espacio-7',
  // Tipografia y ancho
  'fuente',
  'ancho-maximo',
] as const;

export type TokenTema = (typeof TOKENS)[number];
export type Tema = Record<TokenTema, string>;

export const TEMA_DEFECTO: Tema = {
  primario: '#6f263d',
  'primario-texto': '#fff6ed',
  'primario-suave': '#ffd9e0',
  acento: '#dfa0c9',
  lila: '#b4b5df',
  azul: '#10069f',
  logo: SIN_LOGO,

  positivo: '#0f7a63',
  negativo: '#ba1c43',
  alerta: '#ff5948',
  'aviso-texto': '#8a4b00',

  lienzo: '#fff8f7',
  papel: '#f5e4e6',
  tarjeta: '#ffffff',
  'borde-tarjeta': '#e6d8db',
  divisor: '#f2e4e6',
  'divisor-fuerte': '#d6c2c5',
  'fila-alterna': '#fdf6f7',

  texto: '#22191b',
  'texto-secundario': '#5c4f52',
  'texto-terciario': '#6b5c5f',

  'radio-tarjeta': '8px',
  'radio-boton': '6px',
  'radio-chip': '4px',
  'radio-expresivo': '28px',
  'radio-pildora': '999px',

  'espacio-1': '4px',
  'espacio-2': '8px',
  'espacio-3': '12px',
  'espacio-4': '16px',
  'espacio-5': '24px',
  'espacio-6': '32px',
  'espacio-7': '48px',

  fuente: "'Roboto Flex Variable', 'Roboto Flex', 'Segoe UI', system-ui, sans-serif",
  'ancho-maximo': '1680px',
};

/**
 * Tema de partida. Lleva el juego completo de valores; los demas temas solo
 * declaran lo que cambian y heredan de aqui.
 */
export const TEMA_BASE = 'Base';

/** Lo que hay en la lista "Marca LC": varios temas y cual esta puesto. */
export interface Marca {
  /** Nombre del tema activo. Si no existe, se usa TEMA_BASE. */
  activo: string;
  /** Valores por tema. Cada tema declara solo lo que cambia. */
  temas: Record<string, Partial<Tema>>;
}

export const MARCA_VACIA: Marca = { activo: TEMA_BASE, temas: {} };

/**
 * De donde salen los temas. En la intranet lo implementa MarcaRepository contra
 * la lista de SharePoint; en local no se pasa y manda TEMA_DEFECTO.
 */
export interface ServicioMarca {
  leer(): Promise<Marca>;
  guardarTemaActivo(tema: string): Promise<void>;
}

/**
 * Aplana la marca a un tema concreto: valores del paquete, encima el tema base
 * y encima el activo. Asi un tema de departamento puede ser una sola fila.
 */
export function resolverMarca(marca: Marca = MARCA_VACIA, tema: string = marca.activo): Tema {
  const capas = [marca.temas[TEMA_BASE]];
  if (tema !== TEMA_BASE) capas.push(marca.temas[tema]);
  return resolverTema(...capas);
}

/** Temas disponibles, con Base siempre primero. */
export function temasDisponibles(marca: Marca): string[] {
  const nombres = Object.keys(marca.temas).filter((nombre) => nombre !== TEMA_BASE);
  nombres.sort((a, b) => a.localeCompare(b, 'es'));
  return [TEMA_BASE, ...nombres];
}

const ES_TOKEN = new Set<string>(TOKENS as readonly string[]);

const LONGITUD = /^-?\d+(\.\d+)?(px|rem|em|%|vw|vh|ch)$/;
const COLOR_HEX = /^#[0-9a-f]{3,8}$/i;
const COLOR_FUNCION = /^(rgb|rgba|hsl|hsla)\(\s*[\d\s.,%/]+\)$/i;
const COLOR_VAR = /^var\(--[a-z0-9-]+\)$/i;
const FUENTE = /^[\w\s',-]+$/;
/*
 * El logo es lo unico del tema que apunta fuera: acaba en un background-image,
 * asi que se exige la forma completa url("https://…") y solo caracteres validos
 * de URL. Sin parentesis, comillas ni punto y coma dentro no hay forma de que
 * el valor se escape de la declaracion. Se acepta ademas SIN_LOGO.
 */
const LOGO = /^url\("https:\/\/[a-z0-9.-]+\/[a-z0-9._~%/-]*"\)$/i;

/**
 * Un valor del tema acaba dentro de un <style>: es una frontera de confianza.
 * Cualquier cosa que no encaje con su forma esperada se descarta y manda la capa
 * de abajo. `red; } * { display: none` no pasa de aqui.
 */
export function sanearTema(bruto: Readonly<Record<string, unknown>>): Partial<Tema> {
  const limpio: Partial<Tema> = {};

  for (const clave of Object.keys(bruto)) {
    if (!ES_TOKEN.has(clave)) continue;

    const valor = String(bruto[clave] ?? '').trim();
    // Las columnas de SharePoint devuelven '' cuando estan en blanco: eso
    // significa "usa el valor de abajo", no "pinta de vacio".
    if (!valor) continue;

    const valido =
      clave === 'fuente'
        ? FUENTE.test(valor)
        : clave === 'logo'
          ? valor === SIN_LOGO || LOGO.test(valor)
          : clave.indexOf('radio-') === 0 || clave.indexOf('espacio-') === 0 || clave.indexOf('ancho-') === 0
            ? LONGITUD.test(valor)
            : COLOR_HEX.test(valor) || COLOR_FUNCION.test(valor) || COLOR_VAR.test(valor);

    if (!valido) {
      console.warn(`[Portal BI] Valor de tema descartado: ${clave} = "${valor}"`);
      continue;
    }
    limpio[clave as TokenTema] = valor;
  }

  return limpio;
}

/**
 * Combina las capas del tema, de menor a mayor prioridad. Funcion pura y sin
 * DOM: se puede probar en node.
 */
export function resolverTema(...capas: ReadonlyArray<Readonly<Record<string, unknown>> | undefined>): Tema {
  let tema: Tema = { ...TEMA_DEFECTO };
  for (const capa of capas) {
    if (!capa) continue;
    tema = { ...tema, ...sanearTema(capa) };
  }
  return tema;
}
