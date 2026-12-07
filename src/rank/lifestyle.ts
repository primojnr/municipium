// Questionário de estilo de vida: perguntas sobre o dia a dia da pessoa (como trabalha, o orçamento,
// alugar ou comprar, com quem mora, como se locomove, se viaja, o tempo livre, quanto tempo vai ficar)
// que viram pesos na nota. Algumas só aparecem quando fazem sentido (a escola, para quem tem filhos).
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

/** O mercado de trabalho, dentro de Ganhar a vida. */
const TRABALHO = (m: number) => ({ renda: m, formalidade: m, nivelOcupacao: m });

// Refeito em 2026-12-05, a pedido do dono, para cobrir o que a nota mede hoje: comprar ou alugar (e o
// IPTU), o orçamento, quem precisa de escola pública, o calor de 2050 para quem vai ficar muitos anos.
// Em 2026-12-06 passou para as nove categorias novas (o que a pessoa faz na cidade); como o Custo de vida se
// dividiu entre Morar e Ganhar a vida, o orçamento pesava os preços um a um. Desde 2026-12-07 o custo é a
// categoria Pagar, e o orçamento pesa a categoria inteira.
export const PERGUNTAS: Pergunta[] = [
  {
    id: 'trabalho', titulo: 'Como você trabalha?', max: 1,
    dica: 'Quem sai todo dia sente o trajeto. Quem trabalha de casa ou já parou traz a renda junto: o mercado de trabalho da cidade pesa menos e o preço das coisas pesa mais.',
    opcoes: [
      { id: 'presencial', rotulo: 'Presencial, todo dia', ind: { ate30: 3, distCentro: 2, trabalhaAqui: 2 } },
      { id: 'hibrido', rotulo: 'Alguns dias em casa', ind: { ate30: 2, internetRapida: 2 } },
      { id: 'remoto', rotulo: 'De casa, remoto', cat: { pagar: 2 }, ind: { ...TRABALHO(0), ate30: 0, trabalhaAqui: 0, internetRapida: 3 } },
      { id: 'buscando', rotulo: 'Procurando trabalho', cat: { ganhar: 2 }, ind: TRABALHO(2) },
      { id: 'parado', rotulo: 'Não trabalho mais', cat: { cuidar: 2, pagar: 2 }, ind: { ...TRABALHO(0), ate30: 0, trabalhaAqui: 0 } },
    ],
  },
  {
    id: 'area', titulo: 'Em que área?', max: 1,
    dica: 'O mercado de trabalho da cidade conta mais para quem depende dele.',
    quando: (r) => marcou(r, 'trabalho', 'presencial', 'hibrido', 'buscando'),
    opcoes: [
      { id: 'tecnologia', rotulo: 'Tecnologia, ciência ou finanças', ind: { renda: 2, internetRapida: 2, tempoVoo: 2 } },
      { id: 'profissional', rotulo: 'Saúde, educação ou serviço público', ind: { formalidade: 2 } },
      { id: 'negocio', rotulo: 'Comércio, serviços ou negócio próprio', ind: { renda: 2, nivelOcupacao: 2 } },
      { id: 'industria', rotulo: 'Indústria, agro ou construção', ind: { formalidade: 2, nivelOcupacao: 2 } },
      { id: 'nenhuma', rotulo: 'Outra' },
    ],
  },
  {
    id: 'orcamento', titulo: 'Como fica o orçamento?', max: 1,
    dica: 'Quanto mais apertado, mais pesam aluguel, compra, cesta, contas e IPTU, em reais.',
    opcoes: [
      { id: 'sobra', rotulo: 'Sobra no fim do mês' },
      { id: 'certo', rotulo: 'Dá certinho', cat: { pagar: 2 } },
      { id: 'aperta', rotulo: 'Aperta', cat: { pagar: 3 } },
    ],
  },
  {
    id: 'morar', titulo: 'Vai alugar ou comprar?', max: 1,
    dica: 'Quem aluga sente o aluguel; quem compra sente o preço do metro quadrado e o IPTU todo ano.',
    opcoes: [
      { id: 'alugar', rotulo: 'Alugar', ind: { custoAluguel: 2, custoCompra: 0 } },
      { id: 'comprar', rotulo: 'Comprar', ind: { custoCompra: 2, custoAluguel: 0, iptu: 2 } },
      { id: 'tenho', rotulo: 'Já tenho onde morar', ind: { custoAluguel: 0, custoCompra: 0, iptu: 2 } },
      { id: 'naosei', rotulo: 'Ainda não sei' },
    ],
  },
  {
    id: 'casa', titulo: 'Quem mora com você?', max: 1,
    dica: 'Com crianças, escola, creche, saúde e segurança pesam mais. Com alguém idoso, o hospital, o posto de saúde e a calçada em que dá para andar.',
    opcoes: [
      { id: 'so', rotulo: 'Moro só' },
      { id: 'casal', rotulo: 'Casal, sem filhos' },
      { id: 'escola', rotulo: 'Filhos na escola', cat: { aprender: 2, salvo: 2 }, ind: { creche: 0, pracaPerto: 2 } },
      { id: 'pequenos', rotulo: 'Filhos pequenos ou a caminho', cat: { cuidar: 2, aprender: 2 }, ind: { creche: 3, mortinf: 3, aps: 2, pracaPerto: 3, calcadaLivre: 2 } },
      { id: 'idosos', rotulo: 'Alguém idoso', cat: { cuidar: 3 }, ind: { leitos: 2, uti: 2, aps: 2, expectativaVida: 2, calcadaLivre: 2, rampa: 2 } },
    ],
  },
  {
    id: 'escola', titulo: 'Escola pública ou particular?', max: 1,
    dica: 'O IDEB mede a escola pública. Para quem vai pagar escola, ele pesa pouco e o custo pesa mais.',
    quando: (r) => marcou(r, 'casa', 'escola', 'pequenos'),
    opcoes: [
      { id: 'publica', rotulo: 'Pública', ind: { idebIniciais: 3, idebFinais: 3, idebMedio: 3 } },
      { id: 'particular', rotulo: 'Particular', cat: { pagar: 2 }, ind: { idebIniciais: 0, idebFinais: 0, idebMedio: 0 } },
      { id: 'naosei', rotulo: 'Ainda não sei', ind: { idebIniciais: 2, idebFinais: 2, idebMedio: 2 } },
    ],
  },
  {
    id: 'locomocao', titulo: 'Como você se locomove?', max: 1,
    dica: 'Sem carro, a forma da cidade decide o dia: tudo perto e junto, ou bairros soltos e longe.',
    opcoes: [
      { id: 'carro', rotulo: 'De carro', ind: { transito: 2, cidadeContinua: 0, pontoOnibus: 0 } },
      { id: 'coletivo', rotulo: 'Ônibus, metrô ou trem', ind: { cidadeContinua: 3, pontoOnibus: 3, distCentro: 2, ate30: 2, gentePerto: 2 } },
      { id: 'ativo', rotulo: 'A pé ou de bicicleta', ind: { distCentro: 3, cidadeContinua: 2, arvores: 2, semCalcada: 3, calcadaLivre: 3, ciclovia: 3, coletivoAtivo: 2, confortaveis: 2, pracaPerto: 2, comercioPerto: 3 } },
      { id: 'misto', rotulo: 'Um pouco de tudo' },
    ],
  },
  {
    id: 'viagem', titulo: 'Você viaja de avião?', max: 1,
    dica: 'Para quem voa sempre, um voo perto de casa e passagem barata economizam horas e dinheiro.',
    opcoes: [
      { id: 'nunca', rotulo: 'Quase nunca', ind: { tempoVoo: 0, passagem: 0 } },
      { id: 'ano', rotulo: 'Algumas vezes por ano', ind: { passagem: 2 } },
      { id: 'mes', rotulo: 'Todo mês', ind: { tempoVoo: 3, passagem: 3 } },
    ],
  },
  {
    id: 'perto', titulo: 'Precisa ficar perto de algum lugar?', max: 1,
    dica: 'Família, trabalho, uma cidade que você visita sempre. A distância até os lugares que você escolher entra na nota, em Chegar.',
    opcoes: [
      { id: 'sim', rotulo: 'Sim', cat: { chegar: 2 } },
      { id: 'nao', rotulo: 'Não' },
    ],
  },
  {
    id: 'livre', titulo: 'E no tempo livre?', max: 3,
    dica: 'Marque até três. O que você faz fora do trabalho diz que cidade vai te fazer bem.',
    opcoes: [
      { id: 'sair', rotulo: 'Sair, bares e cafés', cat: { encontrar: 2 }, ind: { cidadeContinua: 2, distCentro: 2, encontro: 3, comercioPerto: 2, gentePerto: 2 } },
      { id: 'cultura', rotulo: 'Shows, teatro e museus', cat: { encontrar: 2 }, ind: { cultura: 3, artes: 2 } },
      { id: 'esporte', rotulo: 'Esporte e exercício', ind: { artes: 2, arvores: 2, ciclovia: 2, confortaveis: 2, pm25: 2 } },
      { id: 'natureza', rotulo: 'Natureza e ar livre', cat: { respirar: 2 }, ind: { arvores: 3, pm25: 2, pracaPerto: 2 } },
      { id: 'casa', rotulo: 'Em casa, com calma', cat: { salvo: 2, morar: 2 } },
    ],
  },
  {
    id: 'clima', titulo: 'O que te incomoda no clima?', max: 1,
    dica: 'O clima é de todo dia: vale escolher bem.',
    opcoes: [
      // desde 2026-12-07 o clima conta num item só (dias confortáveis), e calor e frio viraram uma resposta;
      // quem tinha marcado "Frio" fica com ela (antigos)
      { id: 'calor', rotulo: 'Calor, frio ou abafado', cat: { respirar: 2 }, ind: { confortaveis: 3 }, antigos: ['frio'] },
      { id: 'ar', rotulo: 'Ar poluído', ind: { pm25: 3 } },
      { id: 'nada', rotulo: 'Tanto faz' },
    ],
  },
  {
    id: 'tempo', titulo: 'Quanto tempo pretende ficar?', max: 1,
    dica: 'Para quem vai ficar muitos anos, pesa o que vem pela frente: a água e a rede que a leva, as contas da prefeitura, a receita que pode acabar, o risco de desastre e a terra baixa perto do mar.',
    opcoes: [
      { id: 'pouco', rotulo: 'Uns poucos anos', ind: { capag: 0, royalties: 0 } },
      { id: 'muito', rotulo: 'Muitos anos', ind: { segurancaAgua: 3, perdasAgua: 2, capag: 3, royalties: 3, forarisco: 2, naoAtingidos: 2, foraTerraBaixa: 2 } },
      { id: 'naosei', rotulo: 'Não sei' },
    ],
  },
  {
    id: 'prioridade', titulo: 'O que mais pesa?', max: 2,
    dica: 'Marque até duas.',
    opcoes: [
      { id: 'seguranca', rotulo: 'Segurança', cat: { salvo: 3 }, ind: { homicidios: 2 } },
      { id: 'custo', rotulo: 'Custo de vida', cat: { pagar: 3 } },
      { id: 'perto', rotulo: 'Ter tudo perto', cat: { chegar: 3 } },
      { id: 'oportunidade', rotulo: 'Oportunidade de trabalho', cat: { ganhar: 2 }, ind: TRABALHO(2) },
      { id: 'saude', rotulo: 'Ser bem atendido na saúde', cat: { cuidar: 2 }, ind: { aps: 2, uti: 2 } },
      { id: 'educacao', rotulo: 'Boa educação', cat: { aprender: 3 } },
      { id: 'cuidada', rotulo: 'Cidade cuidada por igual', cat: { morar: 2 }, ind: { semCalcada: 2, semPavimento: 2, semEsgoto: 2, desigualdade: 3 } },
    ],
  },
];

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
