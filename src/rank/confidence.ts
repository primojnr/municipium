// Confiança da nota de uma cidade: quanto dos indicadores que dão nota têm dado para ela, e quão recente
// é cada dado. Indicador sem dado conta zero; com dado, conta pela idade do ano mais recente da fonte.
// Não muda a nota: só diz quanto dá para confiar nela.

import type { Cidade, Indicador } from './indicators';

/** Peso de um dado pela idade, em anos, até o ano corrente. */
export function pesoIdade(idade: number): number {
  if (idade <= 2) return 1;
  if (idade <= 4) return 0.8;
  if (idade <= 9) return 0.5;
  return 0.25;
}

/** O último ano de quatro dígitos num texto de período ("2022", "2019–2022", "12/2024"); null se não tem. */
export function anoDe(texto: string): number | null {
  const anos = texto.match(/\d{4}/g);
  return anos ? Number(anos[anos.length - 1]) : null;
}

export interface Confianca {
  /** de 0 a 1 */
  taxa: number;
  /** indicadores que dão nota */
  total: number;
  /** com dado para a cidade */
  comDado: number;
  /** com dado de até dois anos */
  recentes: number;
  /** sem dado para a cidade */
  faltam: Indicador[];
  /** com dado de dez anos ou mais */
  antigos: { indicador: Indicador; ano: number }[];
}

export function confianca(c: Cidade, indicadores: Indicador[], anoAtual = new Date().getFullYear()): Confianca {
  const lista = indicadores.filter((i) => i.direcao !== 'info');
  let soma = 0, comDado = 0, recentes = 0;
  const faltam: Indicador[] = [];
  const antigos: Confianca['antigos'] = [];
  for (const i of lista) {
    const v = i.valor(c);
    if (!v) {
      faltam.push(i);
      continue;
    }
    comDado++;
    // sem ano (distância calculada agora) conta como atual
    const ano = anoDe(v.ano);
    const idade = ano === null ? 0 : Math.max(0, anoAtual - ano);
    soma += pesoIdade(idade);
    if (idade <= 2) recentes++;
    if (ano !== null && idade >= 10) antigos.push({ indicador: i, ano });
  }
  return { taxa: lista.length ? soma / lista.length : 0, total: lista.length, comDado, recentes, faltam, antigos };
}

/** Texto da dica: o que entra na confiança e o que falta. */
export function explicarConfianca(k: Confianca): string {
  const linhas = [
    `${k.comDado} de ${k.total} indicadores têm dado para esta cidade; ${k.recentes} deles são de até dois anos atrás.`,
    'Cada dado conta pela idade: até 2 anos vale inteiro, 3 a 4 anos (como o Censo 2022) vale 80%, 5 a 9 anos 50%, 10 anos ou mais 25%. Sem dado conta zero.',
  ];
  if (k.faltam.length) linhas.push(`Sem informação: ${k.faltam.map((i) => i.nome).join(', ')}.`);
  if (k.antigos.length) linhas.push(`Dado antigo: ${k.antigos.map((a) => `${a.indicador.nome} (${a.ano})`).join(', ')}.`);
  return linhas.join('\n');
}
