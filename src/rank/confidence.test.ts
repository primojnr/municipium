import { describe, expect, it } from 'vitest';
import dados from '../data/cidades.json';
import { anoDe, confianca, pesoIdade } from './confidence';
import { INDICADORES, type Cidade, type Indicador } from './indicators';

const ind = (id: string, ano: string | null): Indicador => ({
  id, nome: id, categoria: 'trabalho', direcao: 'maior', unidade: '', casas: 0, dica: '',
  valor: () => (ano === null ? null : { v: 1, ano, fonte: 'teste' }),
});
const cidade = { codigo: 1, nome: 'X', uf: 'MG', lat: 0, lon: 0, capital: false, valores: {} } as Cidade;

describe('confiança', () => {
  it('lê o último ano de cada formato de período', () => {
    expect(anoDe('2022')).toBe(2022);
    expect(anoDe('2019–2022')).toBe(2022);
    expect(anoDe('12/2024')).toBe(2024);
    expect(anoDe('')).toBeNull();
  });

  it('pesa pela idade e conta zero quando falta', () => {
    expect(pesoIdade(0)).toBe(1);
    expect(pesoIdade(4)).toBe(0.8);
    expect(pesoIdade(12)).toBe(0.25);
    const k = confianca(cidade, [ind('a', '2026'), ind('b', '2022'), ind('c', null), ind('d', '2010')], 2026);
    expect(k.taxa).toBeCloseTo((1 + 0.8 + 0 + 0.25) / 4);
    expect(k.comDado).toBe(3);
    expect(k.recentes).toBe(1);
    expect(k.faltam.map((i) => i.id)).toEqual(['c']);
    expect(k.antigos.map((a) => a.indicador.id)).toEqual(['d']);
  });

  it('indicador só de informação não entra', () => {
    const info = { ...ind('i', null), direcao: 'info' as const };
    expect(confianca(cidade, [ind('a', '2026'), info], 2026).taxa).toBe(1);
  });

  it('nas cidades reais, capital com cesta e aluguel confia mais que cidade sem eles', () => {
    const cs = dados.cidades as unknown as Cidade[];
    const sp = confianca(cs.find((c) => c.nome === 'São Paulo')!, INDICADORES, 2026);
    const pc = confianca(cs.find((c) => c.nome === 'Poços de Caldas')!, INDICADORES, 2026);
    expect(sp.taxa).toBeGreaterThan(pc.taxa);
    expect(pc.faltam.map((i) => i.id)).toEqual(expect.arrayContaining(['custoCesta', 'custoAluguel']));
    for (const c of cs) {
      const k = confianca(c, INDICADORES, 2026);
      expect(k.taxa, c.nome).toBeGreaterThan(0.5);
      expect(k.taxa, c.nome).toBeLessThanOrEqual(1);
    }
  });
});
