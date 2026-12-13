import { describe, expect, it } from 'vitest';
import dados from '../data/cidades.json';
import { cortesDe, cortesDoGrupo, cortesDoTopo, faixaNota, pontos, pontosFinal, posicoes } from './cores';
import { INDICADORES, tabela, type Cidade } from './indicators';
import { pontuar } from './score';

describe('cores pela distância do comum', () => {
  it('nota igual tem a mesma cor e os cortes seguem a média e o desvio', () => {
    const c = cortesDe([0.5, 0.6, 0.7, 0.8])!;
    // média 65, desvio ~11,2
    expect(c).toEqual([77, 65, 54]);
    expect(faixaNota(0.65, c)).toBe(1);
    expect(faixaNota(0.649, c)).toBe(2);
    expect(faixaNota(0.8, c)).toBe(0);
    expect(faixaNota(0.5, c)).toBe(3);
    expect(faixaNota(undefined, c)).toBeUndefined();
  });

  it('quem chega a 100 fica na faixa de cima mesmo quando quase todas chegam', () => {
    const c = cortesDe([1, 1, 1, 1, 0.4])!;
    expect(c[0]).toBeLessThanOrEqual(100);
    expect(faixaNota(1, c)).toBe(0);
  });

  it('a nota final corta a 10%, 20%, 30% e 40% abaixo da maior nota', () => {
    // a maior, 742,9, aparece como 74: 10% são 7 pontos (7,4), 20% são 15 (14,8), 30% são 22 (22,2) e 40% são 30 (29,6)
    const c = cortesDoTopo([742.9, 600, 400])!;
    expect(c).toEqual([67, 59, 52, 44]);
    expect(faixaNota(742.9, c, true)).toBe(0);
    expect(faixaNota(670, c, true)).toBe(0);
    expect(faixaNota(669.9, c, true)).toBe(1);
    expect(faixaNota(589.9, c, true)).toBe(2);
    expect(faixaNota(519.9, c, true)).toBe(3);
    expect(faixaNota(440, c, true)).toBe(3);
    expect(faixaNota(439.9, c, true)).toBe(4);
  });
  it('a nota aparece de 0 a 100, cortada para baixo', () => {
    expect(pontosFinal(778.9)).toBe(77);
    expect(pontosFinal(780)).toBe(78);
    expect(pontos(0.999)).toBe(99);
    expect(pontos(1)).toBe(100);
  });

  it('quem tem a mesma nota na tela divide a posição, e a seguinte pula', () => {
    const res = Object.fromEntries([['a', 783.7], ['b', 783.1], ['c', 781.6], ['d', 780], ['e', 778.2], ['f', 774.8], ['g', 768]]
      .map(([k, f]) => [k, { final: f as number, categorias: {}, indicadores: {} }]));
    expect(posicoes(['a', 'b', 'c', 'd', 'e', 'f', 'g'], res)).toEqual({ a: 1, b: 1, c: 1, d: 1, e: 5, f: 5, g: 7 });
  });

  it('em todas as cidades, toda categoria tem as quatro cores e nenhuma fica com quase tudo numa só', () => {
    const cidades = dados.cidades as unknown as Cidade[];
    const res = pontuar(INDICADORES, tabela(cidades, INDICADORES));
    const g = cortesDoGrupo(res);
    for (const [k, c] of Object.entries(g.categorias)) {
      const conta = [0, 0, 0, 0];
      for (const r of Object.values(res)) {
        const f = faixaNota(r.categorias[k], c);
        if (f !== undefined) conta[f]++;
      }
      const n = conta.reduce((s, x) => s + x, 0);
      expect(conta.every((x) => x > 0), k).toBe(true);
      expect(Math.max(...conta) / n, k).toBeLessThan(0.6);
    }
  });
});
