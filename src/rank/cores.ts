// A cor de uma nota. A nota final pinta pela distância até a maior nota do grupo (até 3%, 10% e 25% abaixo
// dela, e o resto); categorias e indicadores, por quanto estão acima ou abaixo da média (desde
// 2026-12-05, a pedido do dono). Antes eram outras duas regras: a nota final pintava pela posição (as 10 primeiras e
// os terços), e a 10ª e a 11ª, com 748,1 e 748,0, ficavam de cores diferentes; as categorias e os
// indicadores pintavam por cortes fixos (850, 720, 580), e como cada categoria tem o seu rigor, Cultura
// ficava quase toda laranja e Natureza quase nenhuma.
// Nas categorias e indicadores a régua é a média do grupo e o desvio padrão (o quanto as notas costumam se afastar
// dela). Quatro faixas: muito acima da média (média + 1 desvio ou mais), acima da média, abaixo da média (até
// a média − 1 desvio) e muito abaixo da média. Cada categoria e cada indicador tem os seus cortes, e eles se mexem quando
// as notas sobem ou descem; nota igual tem sempre a mesma cor.
// Na nota final a média foi recusada pelo dono (uma cidade 17% abaixo da primeira ainda saía verde), e as
// porcentagens de cidades também: o que ele quer é porcentagem da nota máxima, e não posição.
// Os cortes são em pontos inteiros (de 0 a 1000) e a nota é arredondada antes de comparar, para a cor bater
// com o número que aparece na tela.

import type { Resultado } from './score';

/** Os cortes, em pontos (de 0 a 1000), do maior para o menor: três, quatro faixas. */
export type Cortes = number[];

/** Cortes de uma lista de notas de 0 a 1 (ou de 0 a 1000 com `escala` 1). */
export function cortesDe(notas: number[], escala = 1000): Cortes | undefined {
  const vs = notas.filter((v) => Number.isFinite(v)).map((v) => v * escala);
  if (vs.length < 2) return undefined;
  const m = vs.reduce((s, v) => s + v, 0) / vs.length;
  const dp = Math.sqrt(vs.reduce((s, v) => s + (v - m) ** 2, 0) / vs.length);
  // quem chega a 1000 (passou da referência) está sempre na faixa de cima
  return [Math.min(Math.ceil(m + dp), 1000), Math.min(Math.ceil(m), 1000), Math.ceil(m - dp)];
}

/** Quanto abaixo da maior nota cada faixa da nota final ainda vai. */
export const ABAIXO_DO_TOPO = [0.03, 0.1, 0.25] as const;

/** Cortes da nota final (já de 0 a 1000): a maior nota menos 3%, 10% e 25% dela. */
export function cortesDoTopo(notas: number[]): Cortes | undefined {
  const vs = notas.filter((v) => Number.isFinite(v));
  if (!vs.length) return undefined;
  const topo = Math.round(Math.max(...vs));
  // em inteiros, para a conta não errar por arredondamento do computador
  return ABAIXO_DO_TOPO.map((p) => Math.ceil((topo * Math.round(100 - p * 100)) / 100));
}

/** Faixa de uma nota de 0 a 1: 0 = a de cima, a última é a de quem não alcança nenhum corte; undefined sem nota ou sem cortes. */
export function faixaNota(nota: number | null | undefined, c: Cortes | undefined, escala = 1000): number | undefined {
  if (nota === null || nota === undefined || !c) return undefined;
  const p = Math.round(nota * escala);
  const i = c.findIndex((corte) => p >= corte);
  return i < 0 ? c.length : i;
}

export interface CortesGrupo {
  /** nota final (já de 0 a 1000) */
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
