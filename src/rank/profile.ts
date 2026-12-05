// O perfil de uma cidade: onde ela se destaca e onde fica para trás no grupo comparado, para que lado
// pende a economia dela, e a leitura da região (mesorregião do IBGE) em comparação com o Brasil.
// Tudo sai dos números baixados; nada é escrito à mão sobre uma cidade ou região.

import type { Cidade, Indicador } from './indicators';
import type { Resultado } from './score';

/** Números de uma região (ou do Brasil), já em taxa. */
export interface ResumoRegiao {
  id?: number;
  nome?: string;
  uf?: string;
  municipios?: number;
  pop: number;
  pib: number;
  crescimento: number | null;
  pibHab: number | null;
  agro: number | null;
  industria: number | null;
  servicos: number | null;
  publico: number | null;
  superior: number | null;
  homicidios: number | null;
  anoPib?: string;
  /** ano do valor adicionado por setor (sai depois do PIB) */
  anoVa?: string;
}

export interface Posicao {
  indicador: Indicador;
  /** 1 = melhor do grupo */
  pos: number;
  de: number;
  /** quantas outras cidades têm a mesma nota (empate) */
  empates: number;
  v: number;
}

/** Posição da cidade em cada indicador que dá nota, contando só as cidades com dado. */
export function posicoes(code: string, cidades: Cidade[], indicadores: Indicador[], resultados: Record<string, Resultado>): Posicao[] {
  const out: Posicao[] = [];
  const c = cidades.find((x) => String(x.codigo) === code);
  if (!c) return out;
  for (const i of indicadores) {
    if (i.direcao === 'info') continue;
    const minha = resultados[code]?.indicadores[i.id];
    const v = i.valor(c);
    if (minha === undefined || !v) continue;
    let pos = 1, de = 0, empates = -1;
    for (const o of cidades) {
      const nota = resultados[String(o.codigo)]?.indicadores[i.id];
      if (nota === undefined) continue;
      de++;
      if (nota > minha + 1e-9) pos++;
      else if (nota > minha - 1e-9) empates++;
    }
    out.push({ indicador: i, pos, de, empates, v: v.v });
  }
  return out;
}

/**
 * Pontos fortes e fracos: os indicadores em que a cidade está entre as primeiras (ou últimas) do grupo.
 * Com muitas cidades, "entre as primeiras" é o primeiro décimo, no mínimo as 3 primeiras.
 */
export function destaques(lista: Posicao[], max = 4): { fortes: Posicao[]; fracos: Posicao[] } {
  const corte = (de: number) => Math.max(3, Math.ceil(de / 10));
  // empatado com muitas (como as cidades a menos de 100 km de um aeroporto) não é diferencial
  const fortes = lista.filter((p) => p.de >= 5 && p.pos + p.empates <= corte(p.de)).sort((a, b) => a.pos / a.de - b.pos / b.de).slice(0, max);
  const fracos = lista
    .filter((p) => p.de >= 5 && p.pos > p.de - corte(p.de) && p.empates < corte(p.de) && !fortes.includes(p))
    .sort((a, b) => b.pos / b.de - a.pos / a.de)
    .slice(0, max - 1);
  return { fortes, fracos };
}

/** Um fato da leitura: número, rótulo curto e a explicação (dica). */
export interface Fato {
  id: string;
  valor: string;
  rotulo: string;
  dica: string;
  /** para cima (bom) ou para baixo (desafio) */
  lado: 'potencial' | 'desafio';
}

const pct = (v: number, casas = 0) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: casas })}%`;
const sinal = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pct(Math.abs(v), 1)}`;
const mil = (v: number) => `R$ ${Math.round(v).toLocaleString('pt-BR')} mil`;

/** Setores da economia: participação no valor adicionado. */
const SETORES = [
  { id: 'agro', nome: 'Agropecuária', regional: 'Força do agro', limite: 1.4 },
  { id: 'industria', nome: 'Indústria', regional: 'Base industrial', limite: 1.25 },
  { id: 'servicos', nome: 'Comércio e serviços', regional: 'Comércio e serviços fortes', limite: 1.12 },
] as const;

/** Leitura da região comparada com o Brasil: potenciais e desafios, só quando a diferença é clara. */
export function leituraRegiao(r: ResumoRegiao, br: ResumoRegiao): Fato[] {
  const f: Fato[] = [];
  const ano = r.anoPib ? `, ${r.anoPib}` : '';
  const anoVa = r.anoVa ? `, ${r.anoVa}` : ano;
  if (r.crescimento !== null && br.crescimento !== null) {
    const dica = `População da região de 2010 a 2022: ${sinal(r.crescimento)}. Brasil: ${sinal(br.crescimento)}. Fonte: IBGE, Censos.`;
    if (r.crescimento >= br.crescimento * 1.5 && r.crescimento > 0)
      f.push({ id: 'cresce', valor: sinal(r.crescimento), rotulo: 'População crescendo', dica, lado: 'potencial' });
    else if (r.crescimento <= br.crescimento * 0.5)
      f.push({ id: 'cresce', valor: sinal(r.crescimento), rotulo: r.crescimento < 0 ? 'População encolhendo' : 'População quase parada', dica, lado: 'desafio' });
  }
  if (r.pibHab !== null && br.pibHab !== null) {
    const dica = `PIB por habitante da região: ${mil(r.pibHab)}. Brasil: ${mil(br.pibHab)}. Fonte: IBGE, PIB dos Municípios${ano}.`;
    if (r.pibHab >= br.pibHab * 1.2) f.push({ id: 'pib', valor: mil(r.pibHab), rotulo: 'Produção alta por habitante', dica, lado: 'potencial' });
    else if (r.pibHab <= br.pibHab * 0.8) f.push({ id: 'pib', valor: mil(r.pibHab), rotulo: 'Produção baixa por habitante', dica, lado: 'desafio' });
  }
  for (const s of SETORES) {
    const v = r[s.id], b = br[s.id];
    if (v === null || b === null || v < b * s.limite) continue;
    f.push({
      id: s.id, valor: pct(v), rotulo: s.regional, lado: 'potencial',
      dica: `${s.nome}: ${pct(v)} do valor produzido na região. Brasil: ${pct(b)}. Fonte: IBGE, PIB dos Municípios${anoVa}.`,
    });
  }
  if (r.publico !== null && br.publico !== null && r.publico >= br.publico * 1.3)
    f.push({
      id: 'publico', valor: pct(r.publico), rotulo: 'Dependência do setor público', lado: 'desafio',
      dica: `Administração, saúde e educação públicas: ${pct(r.publico)} do valor produzido na região. Brasil: ${pct(br.publico)}. Fonte: IBGE, PIB dos Municípios${anoVa}.`,
    });
  if (r.superior !== null && br.superior !== null) {
    const dica = `Adultos de 25 anos ou mais com faculdade na região: ${pct(r.superior, 1)}. Brasil: ${pct(br.superior, 1)}. Fonte: IBGE, Censo 2022.`;
    if (r.superior >= br.superior * 1.15) f.push({ id: 'superior', valor: pct(r.superior, 1), rotulo: 'Gente com faculdade', dica, lado: 'potencial' });
    else if (r.superior <= br.superior * 0.8) f.push({ id: 'superior', valor: pct(r.superior, 1), rotulo: 'Pouca gente com faculdade', dica, lado: 'desafio' });
  }
  if (r.homicidios !== null && br.homicidios !== null) {
    const v = r.homicidios.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    const dica = `Homicídios por 100 mil habitantes na região (último ano com dado de cada município): ${v}. Brasil: ${br.homicidios.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}. Fonte: Ipea, Atlas da Violência.`;
    if (r.homicidios <= br.homicidios * 0.7) f.push({ id: 'hom', valor: v, rotulo: 'Região mais segura', dica: `${dica}`, lado: 'potencial' });
    else if (r.homicidios >= br.homicidios * 1.3) f.push({ id: 'hom', valor: v, rotulo: 'Região mais violenta', dica, lado: 'desafio' });
  }
  return f;
}

/** Quanto da região a cidade concentra (população e economia). */
export function pesoNaRegiao(c: Cidade, r: ResumoRegiao): { pop: number; pib: number } | null {
  const pop = c.valores.pop?.v, pib = c.valores.pib?.v;
  if (typeof pop !== 'number' || typeof pib !== 'number' || !r.pop || !r.pib) return null;
  return { pop: (pop / r.pop) * 100, pib: (pib / r.pib) * 100 };
}

/** Para que lado pende a economia da cidade: setores com peso bem acima do Brasil. */
export function vocacao(c: Cidade, br: ResumoRegiao): Fato[] {
  const total = c.valores.vaTotal?.v;
  if (typeof total !== 'number' || !total) return [];
  const ids = { agro: 'vaAgro', industria: 'vaInd', servicos: 'vaServ' } as const;
  const ano = c.valores.vaTotal.ano;
  const out: Fato[] = [];
  for (const s of SETORES) {
    const v = c.valores[ids[s.id]]?.v, b = br[s.id];
    if (typeof v !== 'number' || b === null) continue;
    const p = (v / total) * 100;
    if (p < b * s.limite) continue;
    out.push({
      id: s.id, valor: pct(p), rotulo: s.nome, lado: 'potencial',
      dica: `${s.nome}: ${pct(p)} do valor produzido na cidade. Brasil: ${pct(b)}. Fonte: IBGE, PIB dos Municípios, ${ano}.`,
    });
  }
  return out;
}
