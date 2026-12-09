import { describe, expect, it } from 'vitest';
import { deltaPct, deltaPuntos, eurosHome, relativa, una } from './indicadoresHome';

describe('indicadores de la home', () => {
  it('formatea importes y deltas', () => {
    expect(eurosHome(39_182_251)).toBe('39,2 M€');
    expect(eurosHome(62_400)).toBe('62 k€');
    expect(eurosHome(null)).toBe('—');
    expect(deltaPct(0.039)).toEqual({ texto: '▲ 3,9 %', tono: 'bueno' });
    expect(deltaPct(0.1, true)?.tono).toBe('malo');
    expect(deltaPuntos(0.041, 0.07, true)).toEqual({ texto: '▼ 2,9 p. p.', tono: 'bueno' });
    expect(relativa(-80, -100)).toBeCloseTo(0.2);
  });

  it('comparte la petición y olvida los fallos', async () => {
    let n = 0;
    const pedir = () => Promise.resolve(++n);
    expect(await Promise.all([una('x', pedir), una('x', pedir)])).toEqual([1, 1]);
    await expect(una('y', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(await una('y', () => Promise.resolve('bien'))).toBe('bien');
  });
});
