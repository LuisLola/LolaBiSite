/**
 * Treemap «squarified» (Bruls, Huizing y van Wijk): reparte un rectángulo en
 * rectángulos de área proporcional al valor, lo más cuadrados posible. Puro,
 * para poder probarlo.
 */
export interface Caja {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

export function treemap(valores: number[], ancho: number, alto: number): Caja[] {
  const total = valores.reduce((s, v) => s + Math.max(0, v), 0);
  const cajas: Caja[] = valores.map(() => ({ x: 0, y: 0, ancho: 0, alto: 0 }));
  if (total <= 0 || ancho <= 0 || alto <= 0) return cajas;
  const escala = (ancho * alto) / total;
  const orden = valores
    .map((v, i) => ({ i, area: Math.max(0, v) * escala }))
    .filter((e) => e.area > 0)
    .sort((a, b) => b.area - a.area);

  let libre: Caja = { x: 0, y: 0, ancho, alto };
  let fila: typeof orden = [];

  const peor = (elementos: typeof orden, lado: number) => {
    const suma = elementos.reduce((s, e) => s + e.area, 0);
    const max = Math.max(...elementos.map((e) => e.area));
    const min = Math.min(...elementos.map((e) => e.area));
    return Math.max((lado * lado * max) / (suma * suma), (suma * suma) / (lado * lado * min));
  };

  const colocar = (elementos: typeof orden) => {
    const suma = elementos.reduce((s, e) => s + e.area, 0);
    if (libre.ancho >= libre.alto) {
      // Columna a la izquierda.
      const anchoFila = suma / libre.alto;
      let y = libre.y;
      for (const e of elementos) {
        const h = e.area / anchoFila;
        cajas[e.i] = { x: libre.x, y, ancho: anchoFila, alto: h };
        y += h;
      }
      libre = { x: libre.x + anchoFila, y: libre.y, ancho: libre.ancho - anchoFila, alto: libre.alto };
    } else {
      // Fila arriba.
      const altoFila = suma / libre.ancho;
      let x = libre.x;
      for (const e of elementos) {
        const w = e.area / altoFila;
        cajas[e.i] = { x, y: libre.y, ancho: w, alto: altoFila };
        x += w;
      }
      libre = { x: libre.x, y: libre.y + altoFila, ancho: libre.ancho, alto: libre.alto - altoFila };
    }
  };

  for (const e of orden) {
    const lado = Math.min(libre.ancho, libre.alto);
    if (!fila.length || peor([...fila, e], lado) <= peor(fila, lado)) {
      fila.push(e);
    } else {
      colocar(fila);
      fila = [e];
    }
  }
  if (fila.length) colocar(fila);
  return cajas;
}
