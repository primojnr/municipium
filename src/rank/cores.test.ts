import { describe, expect, it } from 'vitest';
import dados from '../data/cidades.json';
import { cortesDe, cortesDoGrupo, cortesDoTopo, faixaNota } from './cores';
import { INDICADORES, tabela, type Cidade } from './indicators';
import { pontuar } from './score';

describe('cores pela distância do comum', () => {
  it('nota igual tem a mesma cor e os cortes seguem a média e o desvio', () => {
    const c = cortesDe([0.5, 0.6, 0.7, 0.8])!;
    // média 650, desvio ~112
    expect(c).toEqual([762, 650, 539]);
    expect(faixaNota(0.65, c)).toBe(1);
    expect(faixaNota(0.649, c)).toBe(2);
    expect(faixaNota(0.8, c)).toBe(0);
    expect(faixaNota(0.5, c)).toBe(3);
    expect(faixaNota(undefined, c)).toBeUndefined();
  });

  it('quem chega a 1000 fica na faixa de cima mesmo quando quase todas chegam', () => {
    const c = cortesDe([1, 1, 1, 1, 0.4])!;
    expect(c[0]).toBeLessThanOrEqual(1000);
    expect(faixaNota(1, c)).toBe(0);
  });

  it('a nota final corta a 3%, 10% e 25% abaixo da maior nota', () => {
    const c = cortesDoTopo([783.4, 700, 500])!;
    expect(c).toEqual([760, 705, 588]);
    expect(faixaNota(760, c, 1)).toBe(0);
    expect(faixaNota(705, c, 1)).toBe(1);
    expect(faixaNota(704, c, 1)).toBe(2);
    expect(faixaNota(587, c, 1)).toBe(3);
  });

  it('nas 247 cidades, toda categoria tem as quatro cores e nenhuma fica com quase tudo numa só', () => {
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
