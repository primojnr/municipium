import { describe, expect, it } from 'vitest';
import dados from '../data/cidades.json';
import { CATEGORIAS, EM_ESPERA, INDICADORES, tabela, type Cidade } from './indicators';
import { efeito, motivos, PERGUNTAS, perguntasAtivas, pesosDoPerfil } from './lifestyle';
import { pontuar, ranking } from './score';

const cidades = dados.cidades as unknown as Cidade[];

describe('questionário de estilo de vida', () => {
  it('toda opção mexe só em categorias e indicadores que existem', () => {
    const cats = new Set(CATEGORIAS.map((c) => c.id as string));
    // os que esperam dado (praça perto) valem também: o peso fica pronto para quando entrarem
    const inds = new Set([...INDICADORES.map((i) => i.id), ...EM_ESPERA]);
    for (const p of PERGUNTAS)
      for (const o of p.opcoes) {
        for (const k of Object.keys(o.cat ?? {})) expect(cats.has(k), `${p.id}/${o.id}: ${k}`).toBe(true);
        for (const k of Object.keys(o.ind ?? {})) expect(inds.has(k), `${p.id}/${o.id}: ${k}`).toBe(true);
      }
  });

  it('toda categoria tem alguma resposta que a faz pesar mais', () => {
    const categoriaDe = (id: string) => INDICADORES.find((i) => i.id === id)?.categoria;
    const puxadas = new Set(PERGUNTAS.flatMap((p) => p.opcoes.flatMap((o) => efeito(o, categoriaDe).mais)));
    for (const k of CATEGORIAS) expect(puxadas.has(k.id), k.id).toBe(true);
  });

  it('o efeito de uma resposta diz o que pesa mais e o que pesa menos', () => {
    const categoriaDe = (id: string) => INDICADORES.find((i) => i.id === id)?.categoria;
    const remoto = PERGUNTAS.find((p) => p.id === 'trabalho')!.opcoes.find((o) => o.id === 'remoto')!;
    const e = efeito(remoto, categoriaDe);
    expect(e.mais).toEqual(expect.arrayContaining(['pagar', 'ligacao']));
    expect(e.menos).toEqual(expect.arrayContaining(['trabalhar', 'circular']));
    expect(e.mais).not.toContain('trabalhar');
  });

  it('pesos multiplicam, arredondam e ficam entre 0 e 3', () => {
    const pp = pesosDoPerfil({ trabalho: ['remoto'], locomocao: ['coletivo'], viagem: ['mes'], livre: ['cultura', 'sair'] });
    expect(pp.pesosInd.ate30).toBe(0); // remoto zera, mesmo andando de ônibus
    expect(pp.pesosInd.tempoVoo).toBe(3);
    expect(pp.pesos.encontrar).toBe(3); // sair e cultura: 2 × 2 = 4, limitado a 3
    expect(pp.pesosInd.renda).toBe(0); // a renda vem junto
    expect(pp.pesos.pagar).toBe(2); // e o custo de vida pesa mais
    expect(pp.pesosInd.cidadeContinua).toBe(3); // 3 × 2 = 6, limitado a 3
    expect(pesosDoPerfil({})).toEqual({ pesos: {}, pesosInd: {} });
    // quem tinha marcado "Frio" (antes de 2026-12-07) fica com a resposta do clima que ficou no lugar
    expect(pesosDoPerfil({ clima: ['frio'] })).toEqual(pesosDoPerfil({ clima: ['calor'] }));
    expect(pesosDoPerfil({ clima: ['calor'] }).pesosInd.confortaveis).toBe(3);
  });

  it('perfis diferentes mudam as cidades do topo', () => {
    const t = tabela(cidades, INDICADORES);
    const topo = (r: Parameters<typeof pesosDoPerfil>[0]) => {
      const pp = pesosDoPerfil(r);
      // as cinco primeiras: cidades fortes em quase tudo (Porto Alegre, Florianópolis, Vitória) ficam no alto nos dois perfis
      return ranking(pontuar(INDICADORES, t, { pesos: pp.pesos, pesosIndicador: pp.pesosInd })).slice(0, 5).join();
    };
    const frio = topo({ clima: ['calor'], livre: ['natureza'], viagem: ['nunca'] });
    const cultura = topo({ livre: ['sair', 'cultura'], viagem: ['mes'], locomocao: ['coletivo'] });
    expect(frio).not.toBe(cultura);
  });

  it('motivos vêm dos indicadores enfatizados em que a cidade vai bem', () => {
    const pp = pesosDoPerfil({ viagem: ['mes'], livre: ['cultura'] });
    const res = pontuar(INDICADORES, tabela(cidades, INDICADORES), { pesos: pp.pesos, pesosIndicador: pp.pesosInd });
    const sp = cidades.find((c) => c.nome === 'São Paulo')!;
    const m = motivos(String(sp.codigo), res, INDICADORES, pp);
    expect(m.length).toBeGreaterThan(0);
    expect(m.map((x) => x.indicador.id).some((id) => ['tempoVoo', 'passagem', 'equipCultura', 'cultura'].includes(id))).toBe(true);
  });
});

describe('perguntas que dependem das anteriores', () => {
  it('o trajeto só aparece para quem sai de casa para trabalhar', () => {
    expect(perguntasAtivas({ trabalho: ['remoto'] }).some((p) => p.id === 'trajeto')).toBe(false);
    expect(perguntasAtivas({ trabalho: ['presencial'] }).some((p) => p.id === 'trajeto')).toBe(true);
    expect(pesosDoPerfil({ trabalho: ['presencial'], trajeto: ['curto'] }).pesos.circular).toBe(2);
    expect(pesosDoPerfil({ trabalho: ['parado'], trajeto: ['curto'] }).pesos.circular).toBeUndefined();
  });

  it('a escola só aparece para quem tem filhos, e a resposta dela só vale então', () => {
    expect(perguntasAtivas({ casa: ['so'] }).some((p) => p.id === 'escola')).toBe(false);
    expect(perguntasAtivas({ casa: ['escola'] }).some((p) => p.id === 'escola')).toBe(true);
    // resposta guardada de antes, mas a pessoa mudou para "moro só": não conta
    expect(pesosDoPerfil({ casa: ['so'], escola: ['publica'] }).pesosInd.idebIniciais).toBeUndefined();
    expect(pesosDoPerfil({ casa: ['escola'], escola: ['publica'] }).pesosInd.idebIniciais).toBe(3);
  });
});
