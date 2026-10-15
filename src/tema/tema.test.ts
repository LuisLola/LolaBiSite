/*
 * Protege las tres invariantes del tema:
 *  1. TOKENS, TEMA_DEFECTO y el bloque BASE de tokens.global.css dicen lo mismo.
 *  2. Ningun CSS del portal escribe un color a mano ni usa un token inexistente.
 *  3. El merge de capas respeta el orden y el saneado no deja pasar basura.
 *
 * Lee los CSS con node:fs porque el entorno de vitest es node (sin DOM).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  resolverMarca,
  resolverTema,
  sanearTema,
  SIN_LOGO,
  TEMA_BASE,
  TEMA_DEFECTO,
  temasDisponibles,
  TOKENS,
  type Marca,
  type TokenTema,
} from './tema';

const RAIZ_SRC = join(__dirname, '..');
const RUTA_TOKENS = join(RAIZ_SRC, 'ui', 'tokens.global.css');

function cssDelPortal(directorio: string): string[] {
  const encontrados: string[] = [];
  for (const entrada of readdirSync(directorio)) {
    const ruta = join(directorio, entrada);
    if (statSync(ruta).isDirectory()) {
      encontrados.push(...cssDelPortal(ruta));
    } else if (entrada.endsWith('.css')) {
      encontrados.push(ruta);
    }
  }
  return encontrados;
}

const TODOS_LOS_CSS = cssDelPortal(RAIZ_SRC);
const CSS_TOKENS = readFileSync(RUTA_TOKENS, 'utf8');

/*
 * Declaraciones del fichero de tokens, separando base de derivadas.
 *
 * El corte es el marcador, no la forma del valor. Tiene que ser EL MISMO que
 * usa scripts/pnp/4-Publicar-Marca.ps1 (Leer-Tokens-Base), que es quien crea
 * una columna de la lista "Marca LC" por cada token base: si este test y aquel
 * script cortan en sitios distintos, la lista y el codigo divergen en silencio.
 *
 * Antes se consideraba derivado todo lo que llevara color-mix(). Funcionaba de
 * casualidad, porque hasta ahora todo lo de abajo del marcador era color-mix.
 * Los tokens tipograficos (--h1, --body-normal...) no lo son y habrian acabado
 * como catorce columnas de texto en la lista.
 */
const MARCADOR_DERIVADOS = '---------- DERIVADOS';

function declaracionesDeTokens(): { base: Map<string, string>; derivados: string[] } {
  const corte = CSS_TOKENS.indexOf(MARCADOR_DERIVADOS);
  if (corte < 0) throw new Error(`No se encuentra "${MARCADOR_DERIVADOS}" en ${RUTA_TOKENS}`);

  const leer = (texto: string): Map<string, string> => {
    const encontrados = new Map<string, string>();
    const patron = /^\s*--([a-z0-9-]+):\s*(.+?);\s*$/gim;
    let coincidencia = patron.exec(texto);
    while (coincidencia) {
      encontrados.set(coincidencia[1]!, coincidencia[2]!.trim());
      coincidencia = patron.exec(texto);
    }
    return encontrados;
  };

  return {
    base: leer(CSS_TOKENS.slice(0, corte)),
    derivados: [...leer(CSS_TOKENS.slice(corte)).keys()],
  };
}

describe('contrato del tema', () => {
  const { base, derivados } = declaracionesDeTokens();

  it('TEMA_DEFECTO tiene exactamente los tokens de TOKENS', () => {
    expect(Object.keys(TEMA_DEFECTO).sort()).toEqual([...TOKENS].sort());
  });

  it('los tokens base de tokens.global.css son exactamente TOKENS', () => {
    expect([...base.keys()].sort()).toEqual([...TOKENS].sort());
  });

  it('cada token base vale lo mismo en tokens.global.css y en TEMA_DEFECTO', () => {
    for (const token of TOKENS) {
      expect(base.get(token)?.toLowerCase(), `token ${token}`).toBe(TEMA_DEFECTO[token].toLowerCase());
    }
  });

  it('los derivados no son editables: ninguno esta en TOKENS', () => {
    expect(derivados.length).toBeGreaterThan(0);
    for (const derivado of derivados) {
      expect(TOKENS as readonly string[]).not.toContain(derivado);
    }
  });
});

describe('uso de los tokens en el CSS', () => {
  const declarados = new Set<string>([...declaracionesDeTokens().base.keys(), ...declaracionesDeTokens().derivados]);

  /*
   * Excepcion unica: --local-*. Son variables que pone el componente en un
   * style inline para pasarle un dato al CSS (el color del departamento de una
   * tarjeta, por ejemplo), no colores de marca. No estan en el tema a proposito
   * -- no se editan desde "Marca LC" -- y el prefijo es lo que las distingue de
   * un token mal escrito.
   */
  it('todo var(--x) apunta a un token declarado, salvo las --local-*', () => {
    for (const ruta of TODOS_LOS_CSS) {
      const contenido = readFileSync(ruta, 'utf8');
      const usados = contenido.match(/var\(--[a-z0-9-]+/gi) ?? [];
      for (const uso of usados) {
        const nombre = uso.replace('var(--', '');
        if (nombre.indexOf('local-') === 0) continue;
        expect(declarados, `${ruta} usa --${nombre}`).toContain(nombre);
      }
    }
  });

  it('ningun CSS salvo tokens.global.css escribe un color a mano', () => {
    const literal = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;
    for (const ruta of TODOS_LOS_CSS) {
      if (ruta === RUTA_TOKENS) continue;
      const lineas = readFileSync(ruta, 'utf8').split('\n');
      for (let i = 0; i < lineas.length; i++) {
        expect(literal.test(lineas[i]!), `${ruta}:${i + 1} -> ${lineas[i]!.trim()}`).toBe(false);
      }
    }
  });
});

describe('resolverTema', () => {
  it('sin capas devuelve los valores por defecto', () => {
    expect(resolverTema()).toEqual(TEMA_DEFECTO);
  });

  it('la ultima capa gana', () => {
    const tema = resolverTema({ primario: '#111111' }, { primario: '#222222' });
    expect(tema.primario).toBe('#222222');
  });

  it('una capa parcial solo cambia lo suyo', () => {
    const tema = resolverTema({ primario: '#123456' });
    expect(tema.primario).toBe('#123456');
    expect(tema.lienzo).toBe(TEMA_DEFECTO.lienzo);
  });

  it('el vacio significa "usa el valor de abajo"', () => {
    expect(resolverTema({ primario: '' }).primario).toBe(TEMA_DEFECTO.primario);
  });
});

describe('varios temas', () => {
  const marca: Marca = {
    activo: 'Multimarca',
    temas: {
      [TEMA_BASE]: { primario: '#111111', lienzo: '#eeeeee' },
      // Un tema declara solo lo que cambia: esto es lo que hace que crear uno
      // sean una o dos filas en la lista, no treinta.
      Multimarca: { primario: '#222222' },
    },
  };

  it('el tema activo se apila sobre Base, y Base sobre los valores del paquete', () => {
    const tema = resolverMarca(marca);
    expect(tema.primario).toBe('#222222');
    expect(tema.lienzo).toBe('#eeeeee');
    expect(tema.tarjeta).toBe(TEMA_DEFECTO.tarjeta);
  });

  it('se puede resolver un tema distinto del activo', () => {
    expect(resolverMarca(marca, TEMA_BASE).primario).toBe('#111111');
  });

  it('un tema que no existe cae en Base sin romper', () => {
    expect(resolverMarca(marca, 'NoExiste').primario).toBe('#111111');
  });

  it('sin marca devuelve los valores del paquete', () => {
    expect(resolverMarca()).toEqual(TEMA_DEFECTO);
  });

  it('Base va primero en la lista de temas y el resto alfabetico', () => {
    const varios: Marca = {
      activo: TEMA_BASE,
      temas: { Retail: {}, [TEMA_BASE]: {}, Logistica: {} },
    };
    expect(temasDisponibles(varios)).toEqual([TEMA_BASE, 'Logistica', 'Retail']);
  });
});

describe('sanearTema', () => {
  it('acepta color hexadecimal, funcion de color y var()', () => {
    expect(sanearTema({ primario: '#123456' }).primario).toBe('#123456');
    expect(sanearTema({ primario: 'rgb(10, 20, 30)' }).primario).toBe('rgb(10, 20, 30)');
    expect(sanearTema({ primario: 'var(--acento)' }).primario).toBe('var(--acento)');
  });

  it('acepta longitudes en los tokens de forma y ritmo', () => {
    expect(sanearTema({ 'radio-tarjeta': '0px' })['radio-tarjeta']).toBe('0px');
    expect(sanearTema({ 'ancho-maximo': '90%' })['ancho-maximo']).toBe('90%');
  });

  it('rechaza una inyeccion de CSS', () => {
    expect(sanearTema({ primario: 'red; } * { display: none' })).toEqual({});
  });

  it('rechaza una longitud donde se espera un color y al contrario', () => {
    expect(sanearTema({ primario: '16px' })).toEqual({});
    expect(sanearTema({ 'radio-boton': '#ffffff' })).toEqual({});
  });

  it('ignora claves que no son tokens', () => {
    expect(sanearTema({ 'no-existe': '#ffffff' })).toEqual({});
  });

  it('acepta el logo vacio y una imagen de SharePoint por https', () => {
    expect(sanearTema({ logo: SIN_LOGO }).logo).toBe(SIN_LOGO);
    const url = 'url("https://lolacasademunt.sharepoint.com/SiteAssets/logo-lola-monograma.png")';
    expect(sanearTema({ logo: url }).logo).toBe(url);
  });

  it('rechaza un logo que se escapa de la declaracion o no es https', () => {
    // El valor acaba en un background-image: sin esto, un administrador con
    // permiso de escritura en la lista podria inyectar CSS en todo el portal.
    expect(sanearTema({ logo: 'url("https://x.com/a.png"); } * { display: none' })).toEqual({});
    expect(sanearTema({ logo: 'url("javascript:alert(1)")' })).toEqual({});
    expect(sanearTema({ logo: 'url("http://x.com/a.png")' })).toEqual({});
    expect(sanearTema({ logo: 'https://x.com/a.png' })).toEqual({});
  });

  it('rechaza una fuente con caracteres de CSS', () => {
    expect(sanearTema({ fuente: 'Arial; } body { color: red' })).toEqual({});
    expect(sanearTema({ fuente: "'Montserrat', sans-serif" }).fuente).toBe("'Montserrat', sans-serif");
  });
});

describe('contraste de la marca por defecto', () => {
  // WCAG AA para texto normal. El script de PowerShell avisa de lo mismo al
  // publicar el tema nativo de SharePoint.
  function luminancia(hex: string): number {
    const canales = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lineales = canales.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lineales[0]! + 0.7152 * lineales[1]! + 0.0722 * lineales[2]!;
  }

  it('el texto sobre el color de marca supera 4.5:1', () => {
    const claro = luminancia(TEMA_DEFECTO['primario-texto']);
    const oscuro = luminancia(TEMA_DEFECTO.primario);
    const ratio = (Math.max(claro, oscuro) + 0.05) / (Math.min(claro, oscuro) + 0.05);
    expect(ratio).toBeGreaterThan(4.5);
  });

  it('TOKENS no tiene duplicados', () => {
    expect(new Set<TokenTema>(TOKENS).size).toBe(TOKENS.length);
  });
});
