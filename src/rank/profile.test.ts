import { describe, expect, it } from 'vitest';
import dados from '../data/cidades.json';
import { INDICADORES, tabela, type Cidade } from './indicators';
import { destaques, leituraRegiao, pesoNaRegiao, posicoes, vocacao, type ResumoRegiao } from './profile';
import { pontuar } from './score';

const cidades = dados.cidades as unknown as Cidade[];
const brasil = (dados as unknown as { brasil: ResumoRegiao }).brasil;
const regioes = (dados as unknown as { regioes: Record<string, ResumoRegiao> }).regioes;
const resultados = pontuar(INDICADORES, tabela(cidades, INDICADORES));
const jf = cidades.find((c) => c.nome === 'Juiz de Fora')!;

describe('perfil da cidade', () => {
  it('posição 1 é a cidade com a melhor nota no indicador', () => {
    const p = posicoes(String(jf.codigo), cidades, INDICADORES, resultados);
    expect(p.length).toBeGreaterThan(20);
    for (const x of p) {
      expect(x.pos).toBeGreaterThanOrEqual(1);
      expect(x.pos).toBeLessThanOrEqual(x.de);
      if (resultados[String(jf.codigo)].indicadores[x.indicador.id] === 1) expect(x.pos).toBe(1);
    }
  });

  it('destaques: fortes no topo, fracos no fim, sem repetir', () => {
    const { fortes, fracos } = destaques(posicoes(String(jf.codigo), cidades, INDICADORES, resultados));
    for (const f of fortes) expect(f.pos).toBeLessThanOrEqual(Math.max(3, Math.ceil(f.de / 10)));
    for (const f of fracos) expect(f.pos).toBeGreaterThan(f.de - Math.max(3, Math.ceil(f.de / 10)));
    expect(fortes.some((f) => fracos.includes(f))).toBe(false);
  });

  it('Juiz de Fora fica na Zona da Mata, e a região tem números do Brasil para comparar', () => {
    const r = regioes[String(jf.regiao)];
    expect(r.nome).toBe('Zona da Mata');
    expect(brasil.homicidios!).toBeGreaterThan(10);
    expect(brasil.homicidios!).toBeLessThan(40);
    const peso = pesoNaRegiao(jf, r)!;
    expect(peso.pop).toBeGreaterThan(10);
    expect(peso.pop).toBeLessThan(50);
  });

  it('leitura da região só traz fatos com número e fonte', () => {
    for (const r of Object.values(regioes))
      for (const f of leituraRegiao(r, brasil)) {
        expect(f.valor).toMatch(/\d/);
        expect(f.dica).toMatch(/Fonte:/);
      }
  });

  it('setores do Brasil somam perto de 100% com impostos fora', () => {
    const s = brasil.agro! + brasil.industria! + brasil.servicos! + brasil.publico!;
    expect(s).toBeGreaterThan(98);
    expect(s).toBeLessThan(102);
    for (const c of cidades) for (const f of vocacao(c, brasil)) expect(f.dica).toMatch(/Brasil/);
  });
});
