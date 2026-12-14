// Questionário de estilo de vida: perguntas sobre o dia a dia da pessoa (como trabalha, quanto trajeto aceita,
// como quer se locomover, com quem mora, a saúde da casa, alugar ou comprar, o orçamento, se voa, o tempo
// livre, o clima, quanto tempo vai ficar e o que incomoda onde mora hoje) que viram pesos na nota. Algumas só aparecem quando fazem sentido (a escola, para quem tem filhos).
// Cada resposta multiplica o peso de categorias e indicadores (1 de início). O resultado fica entre
// 0 e 3, como os pesos da tabela. Nenhuma resposta inventa dado: só muda o que importa mais.

import type { Indicador } from './indicators';
import type { Resultado } from './score';

export interface Opcao {
  id: string;
  rotulo: string;
  /** multiplicadores de peso por categoria */
  cat?: Record<string, number>;
  /** multiplicadores de peso por indicador */
  ind?: Record<string, number>;
  /** ids de respostas que saíram e passaram para esta (guardadas no navegador) */
  antigos?: string[];
}

export interface Pergunta {
  id: string;
  titulo: string;
  /** dica: por que a pergunta importa */
  dica: string;
  /** quantas opções dá para marcar (1 = escolha única) */
  max: number;
  opcoes: Opcao[];
  /** só aparece quando faz sentido pelas respostas anteriores (ausente = sempre) */
  quando?: (r: Respostas) => boolean;
}

const marcou = (r: Respostas, pergunta: string, ...opcoes: string[]) => (r[pergunta] ?? []).some((x) => opcoes.includes(x));

/** O mercado de trabalho, dentro de Trabalhar. */
const TRABALHO = (m: number) => ({ renda: m, formalidade: m, nivelOcupacao: m });

// Refeito em 2026-12-05, a pedido do dono, para cobrir o que a nota mede hoje: comprar ou alugar (e o
// IPTU), o orçamento, quem precisa de escola pública, o calor de 2050 para quem vai ficar muitos anos.
// Desde 2026-12-07 o custo é a categoria Pagar, e o orçamento pesa a categoria inteira.
//
// Refeito de novo em 2026-12-08, a pedido do dono ("meio vago", "queria um questionário mais esperto"), junto com
// as doze categorias. Saíram as perguntas vagas: "em que área?" (puxava itens que nem estão na nota), "precisa
// ficar perto de algum lugar?" (o dono: "só de ter conexões já ajuda muito") e "o que mais pesa?" (abstrata).
// Entraram perguntas da vida concreta, que a pessoa sabe responder sem pensar em categoria: quanto tempo aceita
// gastar até o trabalho, se alguém da casa precisa de cuidado de saúde frequente, a troca entre casa mais barata
// e longe ou mais cara e perto, e, no fim, o que mais incomoda onde mora hoje. Todas as doze categorias são
// puxadas por alguma resposta, e cada resposta mostra, com os ícones das categorias, o que passa a pesar mais.
//
// Em 2026-12-14, com os itens injustos fora da nota (a distância até o centro, o trabalho na própria cidade, o
// ponto de ônibus, a passagem, o IPTU, o CAPS e a gente e o comércio perto de casa), as respostas que os puxavam
// passaram a puxar o que ficou no lugar: o tem perto de casa, a UTI ao alcance e a criança alfabetizada.
export const PERGUNTAS: Pergunta[] = [
  {
    id: 'trabalho', titulo: 'Como você trabalha?', max: 1,
    dica: 'Quem sai todo dia sente o trajeto. Quem trabalha de casa ou já parou traz a renda junto: o mercado de trabalho da cidade pesa menos, e o preço das coisas e a internet pesam mais.',
    opcoes: [
      { id: 'presencial', rotulo: 'Presencial, todo dia', ind: { ate30: 2 } },
      { id: 'hibrido', rotulo: 'Alguns dias em casa', ind: { internetRapida: 2 } },
      { id: 'remoto', rotulo: 'De casa, remoto', cat: { pagar: 2, ligacao: 2 }, ind: { ...TRABALHO(0), ate30: 0, internetRapida: 3 } },
      { id: 'buscando', rotulo: 'Procurando trabalho', cat: { trabalhar: 3 }, ind: TRABALHO(2) },
      { id: 'parado', rotulo: 'Aposentado ou não trabalho', cat: { cuidar: 2, pagar: 2 }, ind: { ...TRABALHO(0), ate30: 0 } },
    ],
  },
  {
    id: 'trajeto', titulo: 'Quanto tempo até o trabalho você aceita?', max: 1,
    dica: 'De porta a porta, num dia comum. Quem quer chegar rápido precisa de cidade compacta, com o trabalho e a casa perto.',
    quando: (r) => marcou(r, 'trabalho', 'presencial', 'hibrido', 'buscando'),
    opcoes: [
      { id: 'curto', rotulo: 'Até 15 minutos', cat: { circular: 2 }, ind: { ate30: 3, cidadeContinua: 2, temPerto: 2 } },
      { id: 'meia', rotulo: 'Até meia hora', ind: { ate30: 2 } },
      { id: 'longo', rotulo: 'Uma hora não me incomoda', ind: { ate30: 0 } },
    ],
  },
  {
    id: 'locomocao', titulo: 'Como você quer se locomover?', max: 1,
    dica: 'No dia a dia, como você gostaria de ir e vir. Sem carro, a forma da cidade decide o dia: tudo perto e junto, ou bairros soltos e longe.',
    opcoes: [
      { id: 'carro', rotulo: 'De carro', ind: { transito: 2, coletivoAtivo: 0 } },
      { id: 'coletivo', rotulo: 'Ônibus, metrô ou trem', cat: { circular: 2 }, ind: { cidadeContinua: 3, coletivoAtivo: 3 } },
      { id: 'ativo', rotulo: 'A pé ou de bicicleta', cat: { andar: 2 }, ind: { calcadaLivre: 3, ciclovia: 3, arvores: 2, ladeira: 3, cidadeContinua: 2, temPerto: 3, coletivoAtivo: 2, confortaveis: 2 } },
      { id: 'menoscarro', rotulo: 'Quero depender menos do carro', cat: { andar: 2, circular: 2 }, ind: { coletivoAtivo: 3, temPerto: 2 } },
      { id: 'misto', rotulo: 'Um pouco de tudo' },
    ],
  },
  {
    id: 'casa', titulo: 'Quem mora com você?', max: 2,
    dica: 'Com crianças pequenas pesam creche, posto de saúde e calçada para o carrinho; na escola, a escola e o trânsito. Com alguém idoso, o hospital, a calçada sem obstáculo, o calor e o ar seco.',
    opcoes: [
      { id: 'so', rotulo: 'Moro só' },
      { id: 'casal', rotulo: 'Com companheiro ou amigos' },
      { id: 'pequenos', rotulo: 'Filhos pequenos ou a caminho', cat: { cuidar: 2, aprender: 2 }, ind: { creche: 3, mortinf: 3, aps: 2, calcadaLivre: 2, ladeira: 2 } },
      { id: 'escola', rotulo: 'Filhos na escola', cat: { aprender: 2, salvo: 2 }, ind: { creche: 0, transito: 2 } },
      { id: 'idosos', rotulo: 'Alguém idoso', cat: { cuidar: 3 }, ind: { leitos: 2, utiAlcance: 2, aps: 2, expectativaVida: 2, calcadaLivre: 3, ladeira: 2, confortaveis: 2, arSeco: 2 } },
    ],
  },
  {
    id: 'escola', titulo: 'Escola pública ou particular?', max: 1,
    dica: 'O IDEB e a criança alfabetizada medem a escola pública. Para quem vai pagar escola, ele pesa pouco e o custo pesa mais.',
    quando: (r) => marcou(r, 'casa', 'escola', 'pequenos'),
    opcoes: [
      { id: 'publica', rotulo: 'Pública', ind: { idebIniciais: 3, idebFinais: 3, idebMedio: 3, criancaAlfabetizada: 3 } },
      { id: 'particular', rotulo: 'Particular', cat: { pagar: 2 }, ind: { idebIniciais: 0, idebFinais: 0, idebMedio: 0, criancaAlfabetizada: 0 } },
      { id: 'naosei', rotulo: 'Ainda não sei', ind: { idebIniciais: 2, idebFinais: 2, idebMedio: 2, criancaAlfabetizada: 2 } },
    ],
  },
  {
    id: 'saude', titulo: 'Alguém da casa precisa de cuidado de saúde?', max: 2,
    dica: 'O posto de saúde é o de todo dia; o hospital e a UTI ao alcance, o da doença séria. A saúde mental, no SUS, começa no posto.',
    opcoes: [
      { id: 'pouco', rotulo: 'Quase não usamos' },
      { id: 'rotina', rotulo: 'Consulta e exame com frequência', cat: { cuidar: 2 }, ind: { aps: 3, leitos: 2 } },
      { id: 'grave', rotulo: 'Tratamento sério ou doença crônica', cat: { cuidar: 3 }, ind: { utiAlcance: 3, leitos: 3 } },
      { id: 'mental', rotulo: 'Cuidado com a saúde mental', cat: { cuidar: 2 }, ind: { aps: 2 } },
    ],
  },
  {
    id: 'morar', titulo: 'Vai alugar ou comprar?', max: 1,
    dica: 'Quem aluga sente o aluguel; quem compra sente o preço do metro quadrado.',
    opcoes: [
      { id: 'alugar', rotulo: 'Alugar', ind: { custoAluguel: 2, custoCompra: 0 } },
      { id: 'comprar', rotulo: 'Comprar', ind: { custoCompra: 2, custoAluguel: 0 } },
      { id: 'tenho', rotulo: 'Já tenho onde morar', ind: { custoAluguel: 0, custoCompra: 0, custoContas: 2 } },
      { id: 'naosei', rotulo: 'Ainda não sei' },
    ],
  },
  {
    id: 'orcamento', titulo: 'Como fica o orçamento?', max: 1,
    dica: 'Quanto mais apertado, mais pesam aluguel, compra, cesta e contas da casa, em reais.',
    opcoes: [
      { id: 'sobra', rotulo: 'Sobra no fim do mês' },
      { id: 'certo', rotulo: 'Dá certinho', cat: { pagar: 2 } },
      { id: 'aperta', rotulo: 'Aperta', cat: { pagar: 3 } },
    ],
  },
  {
    id: 'troca', titulo: 'Casa mais barata ou tudo perto?', max: 1,
    dica: 'Quase sempre é uma troca: perto do centro, do comércio e do movimento, a casa custa mais.',
    opcoes: [
      { id: 'barata', rotulo: 'Mais barata, mesmo longe de tudo', cat: { pagar: 2 } },
      { id: 'perto', rotulo: 'Pago mais para ter tudo perto', cat: { circular: 2, encontrar: 2 }, ind: { temPerto: 3, ate30: 2 } },
      { id: 'depende', rotulo: 'Depende' },
    ],
  },
  {
    id: 'viagem', titulo: 'Você viaja de avião?', max: 1,
    dica: 'Para quem voa sempre, um voo perto de casa economiza horas a cada viagem.',
    opcoes: [
      { id: 'nunca', rotulo: 'Quase nunca', ind: { tempoVoo: 0 } },
      { id: 'ano', rotulo: 'Algumas vezes por ano', ind: { tempoVoo: 2 } },
      { id: 'mes', rotulo: 'Todo mês', cat: { ligacao: 2 }, ind: { tempoVoo: 3 } },
    ],
  },
  {
    id: 'livre', titulo: 'E no tempo livre?', max: 3,
    dica: 'O que você faz fora do trabalho diz que cidade vai te fazer bem.',
    opcoes: [
      { id: 'sair', rotulo: 'Sair, bares e cafés', cat: { encontrar: 2 }, ind: { encontro: 3, temPerto: 2, cidadeContinua: 2 } },
      { id: 'cultura', rotulo: 'Shows, teatro e museus', cat: { encontrar: 2 }, ind: { cultura: 3, artes: 3 } },
      { id: 'esporte', rotulo: 'Esporte e exercício', ind: { artes: 2, arvores: 2, ciclovia: 2, confortaveis: 2, pm25: 2 } },
      { id: 'natureza', rotulo: 'Natureza e ar livre', cat: { respirar: 2 }, ind: { arvores: 3, pm25: 2 } },
      { id: 'casa', rotulo: 'Em casa, com calma', cat: { salvo: 2, morar: 2 }, ind: { internetRapida: 2 } },
    ],
  },
  {
    id: 'clima', titulo: 'O que te incomoda no clima?', max: 1,
    dica: 'O clima é de todo dia: vale escolher bem.',
    opcoes: [
      // desde 2026-12-07 o clima conta num item só (dias confortáveis), e calor e frio viraram uma resposta;
      // quem tinha marcado "Frio" fica com ela (antigos)
      { id: 'calor', rotulo: 'Calor, frio ou abafado', cat: { respirar: 2 }, ind: { confortaveis: 3 }, antigos: ['frio'] },
      { id: 'ar', rotulo: 'Ar poluído ou seco', cat: { respirar: 2 }, ind: { pm25: 3, arSeco: 3 } },
      { id: 'nada', rotulo: 'Tanto faz' },
    ],
  },
  {
    id: 'tempo', titulo: 'Quanto tempo pretende ficar?', max: 1,
    dica: 'Para quem vai ficar muitos anos, pesa o que pode dar problema mais adiante: a enchente, o mar que sobe, a chuva que não escoa, a rede que perde água, as contas da prefeitura e a receita que pode acabar.',
    opcoes: [
      { id: 'pouco', rotulo: 'Uns poucos anos', ind: { capag: 0, royalties: 0 } },
      { id: 'muito', rotulo: 'Muitos anos', cat: { resistir: 3 } },
      { id: 'naosei', rotulo: 'Não sei' },
    ],
  },
  {
    id: 'incomoda', titulo: 'O que mais te incomoda hoje?', max: 2,
    dica: 'Na cidade onde você mora agora. O que pesa no dia a dia é o que você vai querer diferente na próxima.',
    opcoes: [
      { id: 'transito', rotulo: 'Trânsito e tempo perdido no caminho', cat: { circular: 3 }, ind: { ate30: 2 } },
      { id: 'violencia', rotulo: 'Violência', cat: { salvo: 3 }, ind: { homicidios: 2, roubo: 2 } },
      { id: 'custo', rotulo: 'O preço de tudo', cat: { pagar: 3 } },
      { id: 'parada', rotulo: 'Pouco para fazer, cidade parada', cat: { encontrar: 3 } },
      { id: 'rua', rotulo: 'Calçada ruim, rua sem árvore', cat: { andar: 3 } },
      { id: 'chuva', rotulo: 'Enchente, deslizamento ou falta d’água', cat: { resistir: 3 }, ind: { forarisco: 3, segurancaAgua: 3 } },
      { id: 'servicos', rotulo: 'Saúde ou escola pública ruim', cat: { cuidar: 2, aprender: 2 } },
      { id: 'emprego', rotulo: 'Pouco emprego', cat: { trabalhar: 3 }, ind: TRABALHO(2) },
      { id: 'longe', rotulo: 'Longe de tudo, difícil sair da cidade', cat: { ligacao: 3 } },
      { id: 'casa', rotulo: 'Bairro sem esgoto ou casa apertada', cat: { morar: 3 } },
    ],
  },
];

/**
 * O que uma resposta faz com a nota: as categorias que passam a pesar mais e as que pesam menos, pelo peso da
 * categoria ou de algum item dela (categoriaDe dá a categoria de um item). Aparece embaixo de cada resposta.
 */
export function efeito(o: Opcao, categoriaDe: (ind: string) => string | undefined): { mais: string[]; menos: string[] } {
  const mais = new Set<string>(), menos = new Set<string>();
  const marca = (k: string | undefined, v: number) => { if (k && v > 1) mais.add(k); else if (k && v < 1) menos.add(k); };
  for (const [k, v] of Object.entries(o.cat ?? {})) marca(k, v);
  for (const [id, v] of Object.entries(o.ind ?? {})) marca(categoriaDe(id), v);
  for (const k of mais) menos.delete(k);
  return { mais: [...mais], menos: [...menos] };
}

/** As perguntas que valem com estas respostas (as condicionais só quando fazem sentido). */
export const perguntasAtivas = (r: Respostas) => PERGUNTAS.filter((p) => !p.quando || p.quando(r));

/** Respostas: pergunta → opções marcadas. */
export type Respostas = Record<string, string[]>;

export interface PesosPerfil {
  pesos: Record<string, number>;
  pesosInd: Record<string, number>;
}

const PESO_MAX = 3;

/** Junta as respostas em pesos: multiplica, arredonda e limita de 0 a 3. Só guarda o que não é 1. */
/** Respostas guardadas com ids que saíram passam para a opção que ficou no lugar (o "Frio" foi para o clima). */
export function atualizarRespostas(r: Respostas): Respostas {
  const out: Respostas = {};
  for (const [pid, ids] of Object.entries(r)) {
    const p = PERGUNTAS.find((x) => x.id === pid);
    const novo = (id: string) => p?.opcoes.find((o) => o.antigos?.includes(id))?.id ?? id;
    out[pid] = [...new Set((ids ?? []).map(novo))];
  }
  return out;
}

export function pesosDoPerfil(resp: Respostas): PesosPerfil {
  const r = atualizarRespostas(resp);
  const cat: Record<string, number> = {}, ind: Record<string, number> = {};
  for (const p of perguntasAtivas(r)) {
    for (const id of r[p.id] ?? []) {
      const o = p.opcoes.find((x) => x.id === id);
      if (!o) continue;
      for (const [k, v] of Object.entries(o.cat ?? {})) cat[k] = (cat[k] ?? 1) * v;
      for (const [k, v] of Object.entries(o.ind ?? {})) ind[k] = (ind[k] ?? 1) * v;
    }
  }
  const limpa = (o: Record<string, number>) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.min(PESO_MAX, Math.max(0, Math.round(v)))]).filter(([, v]) => v !== 1));
  return { pesos: limpa(cat), pesosInd: limpa(ind) };
}

/** A pergunta foi respondida (pelo menos uma opção). */
export const respondida = (r: Respostas, p: Pergunta) => (r[p.id]?.length ?? 0) > 0;

/**
 * Por que uma cidade combina: os indicadores que a pessoa pediu para pesar mais (peso acima de 1,
 * no indicador ou na categoria) em que a cidade está no terço de cima do grupo. Sem perfil, os
 * indicadores em que ela está mais bem colocada.
 */
export function motivos(
  code: string,
  resultados: Record<string, Resultado>,
  indicadores: Indicador[],
  pp: PesosPerfil,
  max = 3,
): { indicador: Indicador; pos: number; de: number }[] {
  const r = resultados[code];
  if (!r) return [];
  const peso = (i: Indicador) => (pp.pesosInd[i.id] ?? 1) * (pp.pesos[i.categoria] ?? 1);
  const lista = indicadores
    .filter((i) => i.direcao !== 'info' && r.indicadores[i.id] !== undefined && peso(i) > 0)
    .map((i) => {
      const minha = r.indicadores[i.id];
      let pos = 1, de = 0;
      for (const o of Object.values(resultados)) {
        const n = o.indicadores[i.id];
        if (n === undefined) continue;
        de++;
        if (n > minha + 1e-9) pos++;
      }
      return { indicador: i, pos, de, w: peso(i), q: 1 - (pos - 1) / Math.max(1, de) };
    });
  const enfatizados = lista.filter((x) => x.w > 1 && x.pos <= Math.ceil(x.de / 3));
  const base = enfatizados.length ? enfatizados : lista;
  return base
    .sort((a, b) => b.w * b.q - a.w * a.q || a.pos - b.pos)
    .slice(0, max)
    .map(({ indicador, pos, de }) => ({ indicador, pos, de }));
}
