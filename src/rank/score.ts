// Nota por referência, o método da planilha do dono:
// em cada indicador, a referência vale 1. Quanto maior, melhor: valor / referência. Quanto menor, melhor:
// referência / valor. Quem passa da referência fica com 1 (a nota trava em 1000).
// A referência é a média das 10% melhores cidades do grupo naquele indicador, desde 2026-12-05, a pedido do
// dono: com a melhor sozinha, uma cidade que dispara (Porto Seguro em restaurantes, pelo turismo) achatava
// todas as outras. O dono comparou a média das 3 melhores e a das 10% e achou a das 10% mais realista,
// "menos idealizada": cada cidade é comparada com as boas, não com a melhor. Na planilha era a melhor.
// Nota da categoria = média dos seus indicadores; nota final = média geométrica das categorias × 1000.
// A geométrica (a do IDH desde 2010) entrou em 2026-12-05, a pedido do dono: na média comum, uma categoria
// muito baixa some entre as boas; na geométrica, ela puxa a nota para baixo de verdade. A média comum da
// planilha continua disponível (opção metodo: 'planilha') e é o que o teste confere contra o Painel.
// Pesos (categoria e indicador, 1 de início) transformam as médias em médias ponderadas: é assim que
// o questionário de estilo de vida dá mais importância ao que pesa no dia a dia de cada pessoa.
//
// Duas proteções que a planilha não tinha:
// - piso: em "quanto menor, melhor", valores abaixo do piso contam como o piso. Sem isso, uma cidade
//   com quase zero (5 pessoas em área de risco, 0,1 dia de calor) achata todas as outras perto de zero.
// - dado que falta não entra na média daquela cidade (nem como zero, nem como um).

export type Direcao = 'maior' | 'menor' | 'info';

export interface Medida {
  id: string;
  categoria: string;
  direcao: Direcao;
  piso?: number;
  /**
   * parte do peso dentro da categoria (1 de início): itens que dizem a mesma coisa dividem um peso só,
   * como aeroporto, destinos e passagem, que juntos são o acesso aéreo (um terço cada)
   */
  fracao?: number;
}

export interface Resultado {
  /** nota de 0 a 1 por indicador (só os que a cidade tem) */
  indicadores: Record<string, number>;
  /** nota de 0 a 1 por categoria (só as que têm algum indicador) */
  categorias: Record<string, number>;
  /** nota final de 0 a 1000 (null se nada entrou) */
  final: number | null;
}

export interface Opcoes {
  /** peso de cada categoria; ausente = 1, zero tira a categoria */
  pesos?: Record<string, number>;
  /** indicadores desligados */
  desligados?: Set<string>;
  /** peso de cada indicador dentro da categoria; ausente = 1, zero tira o indicador */
  pesosIndicador?: Record<string, number>;
  /** 'planilha': média comum das categorias e a melhor cidade como referência, como na planilha do dono */
  metodo?: 'planilha';
}

/** piso de cada categoria na média geométrica: uma categoria perto de zero não zera a cidade inteira */
const PISO_CATEGORIA = 0.02;

/** valores[cidade][indicador] */
export type Tabela = Record<string, Record<string, number | null | undefined>>;

const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** Parte do grupo cuja média vira a referência de cada indicador: as 10% melhores. */
export const PARTE_REFERENCIA = 0.1;

/**
 * A referência de cada indicador no grupo (já com o piso): a média da parte melhor das cidades que têm o
 * dado (pelo menos uma; parte 0 é a melhor sozinha, como na planilha). Nos de "quanto menor, melhor", a média
 * é a dos inversos (1 / valor), para valer a mesma conta: referência / valor é a média de quanto cada uma das
 * melhores é melhor.
 */
export function referencias(medidas: Medida[], tabela: Tabela, parte = PARTE_REFERENCIA): Record<string, number> {
  const ref: Record<string, number> = {};
  for (const m of medidas) {
    if (m.direcao === 'info') continue;
    const vs = Object.values(tabela).map((t) => t[m.id]).filter(ok);
    if (!vs.length) continue;
    const n = Math.max(1, Math.round(vs.length * parte));
    if (m.direcao === 'maior') {
      const topo = vs.map((v) => Math.max(0, v)).sort((a, b) => b - a).slice(0, n);
      ref[m.id] = topo.reduce((s, v) => s + v, 0) / n;
    } else {
      const xs = vs.map((v) => Math.max(v, m.piso ?? 0)).sort((a, b) => a - b).slice(0, n);
      // empate no zero, sem piso: zero é a referência (como antes)
      ref[m.id] = xs[0] <= 0 ? 0 : n / xs.reduce((s, x) => s + 1 / x, 0);
    }
  }
  return ref;
}

/** Nota de um valor diante da referência, de 0 a 1. */
export function notaIndicador(m: Medida, v: number, ref: number): number {
  if (m.direcao === 'maior') return ref > 0 ? Math.min(1, Math.max(0, v) / ref) : 0;
  const x = Math.max(v, m.piso ?? 0);
  if (x <= 0) return 1; // empate no zero, sem piso: os dois são a referência
  return Math.min(1, ref / x);
}

export function pontuar(medidas: Medida[], tabela: Tabela, op: Opcoes = {}): Record<string, Resultado> {
  const pesoInd = (m: Medida) => (op.pesosIndicador?.[m.id] ?? 1) * (m.fracao ?? 1);
  const ativas = medidas.filter((m) => m.direcao !== 'info' && !op.desligados?.has(m.id) && pesoInd(m) > 0);
  const planilha = op.metodo === 'planilha';
  const ref = referencias(ativas, tabela, planilha ? 0 : PARTE_REFERENCIA);
  const out: Record<string, Resultado> = {};
  for (const [cidade, vals] of Object.entries(tabela)) {
    const indicadores: Record<string, number> = {};
    const somas: Record<string, { s: number; n: number }> = {};
    for (const m of ativas) {
      const v = vals[m.id];
      if (!ok(v) || !(m.id in ref)) continue;
      const n = notaIndicador(m, v, ref[m.id]);
      indicadores[m.id] = n;
      const c = (somas[m.categoria] ??= { s: 0, n: 0 });
      const w = pesoInd(m);
      c.s += n * w;
      c.n += w;
    }
    const categorias: Record<string, number> = {};
    let s = 0, w = 0;
    for (const [cat, { s: soma, n }] of Object.entries(somas)) {
      categorias[cat] = soma / n;
      const peso = op.pesos?.[cat] ?? 1;
      // média comum (planilha) ou geométrica: soma dos logaritmos, pesados
      s += (planilha ? categorias[cat] : Math.log(Math.max(categorias[cat], PISO_CATEGORIA))) * peso;
      w += peso;
    }
    const media = w > 0 ? (planilha ? s / w : Math.exp(s / w)) : null;
    out[cidade] = { indicadores, categorias, final: media === null ? null : media * 1000 };
  }
  return out;
}

/** Cidades em ordem de nota (sem nota vão para o fim). */
export function ranking(res: Record<string, Resultado>): string[] {
  return Object.keys(res).sort((a, b) => (res[b].final ?? -1) - (res[a].final ?? -1));
}
