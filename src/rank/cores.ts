// A nota que aparece na tela e a cor dela. Desde 2026-12-05, a pedido do dono, a nota aparece de 0 a 100,
// cortada para baixo (77,8 vira 77): de 0 a 1000 parecia haver diferença onde não há (as quatro primeiras
// cabiam em 4 pontos). Quem tem a mesma nota na tela divide a posição: quatro cidades com 78 são todas
// 1ª, e a seguinte, com 77, é a 5ª. A conta por dentro não muda (de 0 a 1); só o que se mostra.
//
// A nota final pinta pela distância até a maior nota do grupo (até 10%, 20%, 30% e 40% abaixo dela, e o resto,
// desde 2026-12-07, a pedido do dono, para ficar mais justo; antes eram até 3%, 10% e 25%, e o resto);
// categorias e indicadores, por quanto estão acima ou abaixo da média (desde 2026-12-05, a pedido do dono).
// Antes eram outras duas regras: a nota final pintava pela posição (as 10 primeiras e os terços), e a 10ª e
// a 11ª, com 748,1 e 748,0, ficavam de cores diferentes; as categorias e os indicadores pintavam por cortes
// fixos (850, 720, 580), e como cada categoria tem o seu rigor, Cultura ficava quase toda laranja e Natureza
// quase nenhuma.
// Nas categorias e indicadores a régua é a média do grupo e o desvio padrão (o quanto as notas costumam se
// afastar dela). Quatro faixas: muito acima da média (média + 1 desvio ou mais), acima da média, abaixo da
// média (até a média − 1 desvio) e muito abaixo da média. Cada categoria e cada indicador tem os seus cortes,
// e eles se mexem quando as notas sobem ou descem; nota igual tem sempre a mesma cor.
// Na nota final a média foi recusada pelo dono (uma cidade 17% abaixo da primeira ainda saía verde), e as
// porcentagens de cidades também: o que ele quer é porcentagem da nota máxima, e não posição.
// Os cortes são em pontos inteiros da tela (de 0 a 100), e a nota é comparada já cortada, para a cor bater
// com o número que aparece.

import type { Resultado } from './score';

/** Os cortes, em pontos da tela (de 0 a 100), do maior para o menor: com três cortes, quatro faixas (categorias e
 * indicadores); com quatro, cinco (a nota final). */
export type Cortes = number[];

/** Pontos na tela de uma nota de 0 a 1 (categoria, indicador): de 0 a 100, cortado para baixo. */
export const pontos = (v: number) => Math.floor(v * 100 + 1e-9);
/** Pontos na tela da nota final (que o motor dá de 0 a 1000). */
export const pontosFinal = (v: number) => Math.floor(v / 10 + 1e-9);

/** Cortes de uma lista de notas de 0 a 1. */
export function cortesDe(notas: number[]): Cortes | undefined {
  const vs = notas.filter((v) => Number.isFinite(v)).map((v) => v * 100);
  if (vs.length < 2) return undefined;
  const m = vs.reduce((s, v) => s + v, 0) / vs.length;
  const dp = Math.sqrt(vs.reduce((s, v) => s + (v - m) ** 2, 0) / vs.length);
  // quem chega a 100 (passou da referência) está sempre na faixa de cima
  return [Math.min(Math.ceil(m + dp), 100), Math.min(Math.ceil(m), 100), Math.ceil(m - dp)];
}

/** Quanto abaixo da maior nota cada faixa da nota final ainda vai. */
export const ABAIXO_DO_TOPO = [0.1, 0.2, 0.3, 0.4] as const;

/**
 * Cortes da nota final (que chega de 0 a 1000), em pontos da tela: a maior nota menos 10%, 20%, 30% e 40% dela,
 * arredondados. Com a maior em 74: 67, 59, 52 e 44 (10% de 74 é 7,4, que vira 7).
 */
export function cortesDoTopo(notas: number[]): Cortes | undefined {
  const vs = notas.filter((v) => Number.isFinite(v));
  if (!vs.length) return undefined;
  const topo = pontosFinal(Math.max(...vs));
  // em inteiros, para a conta não errar por arredondamento do computador
  return ABAIXO_DO_TOPO.map((p) => topo - Math.round((topo * Math.round(p * 100)) / 100));
}

/** Faixa de uma nota de 0 a 1 (`final`: a nota final, de 0 a 1000): 0 = a de cima, a última é a de quem não alcança nenhum corte; undefined sem nota ou sem cortes. */
export function faixaNota(nota: number | null | undefined, c: Cortes | undefined, final = false): number | undefined {
  if (nota === null || nota === undefined || !c) return undefined;
  const p = final ? pontosFinal(nota) : pontos(nota);
  const i = c.findIndex((corte) => p >= corte);
  return i < 0 ? c.length : i;
}

/**
 * Posição de cada cidade, dividida por quem tem a mesma nota na tela: a posição é 1 mais quantas têm nota
 * maior. A ordem da lista continua a da conta de verdade (quem está à frente por décimos fica em cima).
 */
export function posicoes(ordem: string[], res: Record<string, Resultado>): Record<string, number> {
  const out: Record<string, number> = {};
  let antes: number | null = null;
  ordem.forEach((code, i) => {
    const f = res[code]?.final;
    const p = f === null || f === undefined ? null : pontosFinal(f);
    out[code] = p !== null && p === antes ? out[ordem[i - 1]] : i + 1;
    antes = p;
  });
  return out;
}

export interface CortesGrupo {
  /** nota final, em pontos da tela */
  final?: Cortes;
  categorias: Record<string, Cortes | undefined>;
  indicadores: Record<string, Cortes | undefined>;
}

/** Os cortes da nota final, de cada categoria e de cada indicador, a partir das notas do grupo. */
export function cortesDoGrupo(res: Record<string, Resultado>): CortesGrupo {
  const rs = Object.values(res);
  const juntar = (pegar: (r: Resultado) => Record<string, number>) => {
    const por: Record<string, number[]> = {};
    for (const r of rs) for (const [k, v] of Object.entries(pegar(r))) (por[k] ??= []).push(v);
    return Object.fromEntries(Object.entries(por).map(([k, vs]) => [k, cortesDe(vs)]));
  };
  return {
    final: cortesDoTopo(rs.map((r) => r.final).filter((v): v is number => v !== null)),
    categorias: juntar((r) => r.categorias),
    indicadores: juntar((r) => r.indicadores),
  };
}
