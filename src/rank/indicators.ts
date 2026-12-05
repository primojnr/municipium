// Os indicadores do comparador: de onde vem cada número, para que lado é melhor e em que categoria entra.
// Tudo em taxa (por habitante, por renda, por área), nunca em número absoluto, para cidades de tamanhos
// diferentes poderem ser comparadas. Os dados brutos vêm de src/data/cidades.json (tools/dados/baixar.mjs).

import dados from '../data/cidades.json';
import type { Direcao, Medida } from './score';
import { distanciaKm } from './places';

export interface Dado {
  v: number | string;
  ano: string;
  fonte: string;
  obs?: string;
}

export interface Cidade {
  codigo: number;
  nome: string;
  uf: string;
  lat: number;
  lon: number;
  capital: boolean;
  /** mesorregião do IBGE */
  regiao?: number | null;
  /**
   * Arranjo populacional do IBGE (REGIC 2018) de que a cidade faz parte: municípios vizinhos que funcionam
   * como uma cidade só. O núcleo é o mais populoso; quem não é o núcleo está colada nele.
   */
  arranjo?: { nucleo: number; nome: string; uf: string; municipios: number };
  valores: Record<string, Dado>;
}

/** Um lugar que importa para o usuário (família, trabalho): entra como distância em Região e conexões. */
export interface Lugar {
  id: string;
  nome: string;
  lat: number;
  lon: number;
}

/** O fator da nota quando a cidade não tem a coisa medida, e o porquê (src/rank/score.ts). */
export interface Porta {
  fator: number;
  texto: string;
  /** nome curto do que falta, para o selo da cidade ("Sem aeroporto"); só quando fator é zero */
  selo?: string;
}

export interface Valor {
  v: number;
  ano: string;
  fonte: string;
  obs?: string;
}

export interface Indicador extends Medida {
  nome: string;
  unidade: string;
  casas: number;
  /** explicação curta, mostrada na dica */
  dica: string;
  /** nome como ponto forte, quando o nome sozinho soa mal ("Homicídios" em 1º = menos homicídios) */
  bom?: string;
  valor: (c: Cidade) => Valor | null;
  /** como o número aparece, quando não é só o número (a nota da CAPAG em letra, o saldo com sinal) */
  texto?: (v: number) => string;
  /**
   * a porta: quando a cidade não tem a coisa medida (sem aeroporto, sem ônibus urbano, sem UTI), o fator da nota
   * (0 = não tem, o item vale zero; entre 0 e 1 = tem, mas longe) e o porquê, para a dica; null se tem
   */
  porta?: (c: Cidade) => Porta | null;
  /** quando o item não se aplica à cidade (a colada não fica perto da metrópole: está dentro dela), o porquê;
   * o número aparece, mas fica fora da conta dela */
  fora?: (c: Cidade) => string | null;
}

/**
 * Grupos só para mostrar (a nota final continua a média das categorias): o bolso, as pessoas, a
 * cidade e o lugar.
 */
export const GRUPOS = [
  { id: 'bolso', nome: 'Bolso' },
  { id: 'pessoas', nome: 'Pessoas' },
  { id: 'cidade', nome: 'Cidade' },
  { id: 'lugar', nome: 'Lugar' },
] as const;
export type GrupoId = (typeof GRUPOS)[number]['id'];

/**
 * Cada categoria responde uma pergunta sobre a vida de quem mora na cidade (desde 2026-12-04, a pedido
 * do dono): sai da nota o que só mede riqueza, tamanho, turismo ou registro.
 */
export const CATEGORIAS = [
  { id: 'trabalho', nome: 'Trabalho e renda', curto: 'Trabalho', grupo: 'bolso', pergunta: 'Se eu precisar de trabalho aqui, encontro, com que proteção, e a economia da cidade se sustenta?' },
  { id: 'custo', nome: 'Custo de vida', curto: 'Custo', grupo: 'bolso', pergunta: 'Quanto custa uma vida comum aqui, em reais?' },
  { id: 'educacao', nome: 'Educação', curto: 'Educação', grupo: 'pessoas', pergunta: 'A escola pública daqui ensina bem, há vaga para os pequenos, e a cidade tem gente formada?' },
  { id: 'saude', nome: 'Saúde', curto: 'Saúde', grupo: 'pessoas', pergunta: 'Se eu ficar doente, sou atendido perto e bem?' },
  { id: 'seguranca', nome: 'Segurança', curto: 'Segurança', grupo: 'pessoas', pergunta: 'Ando tranquilo, e a minha casa está a salvo?' },
  { id: 'moradia', nome: 'Moradia', curto: 'Moradia', grupo: 'cidade', pergunta: 'A maioria mora com dignidade, ou só uma parte, e a água não falta?' },
  { id: 'diaadia', nome: 'Dia a dia e forma da cidade', curto: 'Dia a dia', grupo: 'cidade', pergunta: 'A vida comum cabe perto de casa?' },
  { id: 'cultura', nome: 'Cultura, lazer e vida em comum', curto: 'Cultura', grupo: 'cidade', pergunta: 'Tem o que fazer, e com quem, sem precisar gastar muito?' },
  { id: 'natureza', nome: 'Natureza e clima', curto: 'Natureza', grupo: 'lugar', pergunta: 'O lugar é agradável de viver, com o clima que eu gosto?' },
  { id: 'regiao', nome: 'Região e conexões', curto: 'Conexões', grupo: 'lugar', pergunta: 'Consigo sair e chegar com facilidade?' },
  // Daqui a 25 anos foi categoria em 2026-12-05 e saiu no mesmo dia, a pedido do dono ("dá para agregar em
  // outro lugar"): as contas da prefeitura e o petróleo foram para Trabalho e renda, a água para Moradia, e
  // o calor de 2050 só informa (separa pouco as cidades e repete o de hoje).
] as const;
/** 'info' = Para saber (o que não é de nenhuma categoria: população, idade) */
export type CategoriaId = (typeof CATEGORIAS)[number]['id'] | 'info';

/**
 * Ids antigos para os novos, para pesos guardados no navegador. As categorias que saíram da nota em
 * 2026-12-04 (Cidade que cresce e Turismo) viram null: o peso delas não tem para onde ir.
 */
/** Indicadores que mudaram de id: o peso e o liga/desliga guardados no navegador passam para o novo. */
export const INDICADOR_ANTIGO: Record<string, string> = {
  esgoto: 'semEsgoto', forafavela: 'emFavela', aguaRede: 'semAgua', semaperto: 'casaApertada', bueiro: 'semBueiro', ruaCompleta: 'semCalcada',
};

export const CATEGORIA_ANTIGA: Record<string, CategoriaId | null> = {
  conhecimento: 'educacao',
  vida: 'cultura',
  clima: 'natureza',
  acesso: 'regiao',
  dinamismo: null,
  crescimento: null,
  turismo: null,
  futuro: null,
};

/** Categorias de cada grupo, na ordem. */
export const categoriasDoGrupo = (g: GrupoId) => CATEGORIAS.filter((k) => k.grupo === g);

const n = (c: Cidade, id: string): Dado | null => {
  const d = c.valores[id];
  return d && typeof d.v === 'number' ? d : null;
};
/** valor bruto, como veio */
const bruto = (id: string) => (c: Cidade): Valor | null => {
  const d = n(c, id);
  return d ? { v: d.v as number, ano: d.ano, fonte: d.fonte, obs: d.obs } : null;
};

function ind(
  id: string,
  nome: string,
  categoria: CategoriaId,
  direcao: Direcao,
  unidade: string,
  casas: number,
  dica: string,
  valor: (c: Cidade) => Valor | null,
  piso?: number,
  fracao?: number,
): Indicador {
  return { id, nome, categoria, direcao, unidade, casas, dica, valor, piso, fracao };
}

/** 100 menos o valor: proporção ruim vira proporção boa, para não achatar quem tem quase zero */
const complemento = (id: string, total = 100) => (c: Cidade): Valor | null => {
  const d = n(c, id);
  return d ? { v: total - (d.v as number), ano: d.ano, fonte: d.fonte, obs: d.obs } : null;
};

/**
 * Renda de referência para ler os preços: a mediana do trabalho no Brasil (Censo 2022) corrigida pela
 * inflação, a mesma para todas as cidades. Dividir pela renda da própria cidade fazia a cidade rica
 * parecer barata; em reais, o preço conta igual para todo mundo. A nota não muda com a referência
 * (cada cidade é comparada com a mais barata); ela só serve para dizer quanto o preço pesa.
 */
const RENDA_BRASIL = (dados as unknown as { brasil?: { rendaHoje?: number; mesRenda?: string } }).brasil;

/** "Equivale a X% da renda mediana do Brasil", para a dica de um preço em reais. */
function pesoNaRenda(reais: number): string | undefined {
  const r = RENDA_BRASIL?.rendaHoje;
  if (!r) return undefined;
  return `Equivale a ${formatar((reais / r) * 100, 0)}% da renda mediana do trabalho no Brasil (R$ ${formatar(r, 0)} por mês, Censo 2022 corrigido pela inflação até ${RENDA_BRASIL?.mesRenda ?? 'hoje'}).`;
}

/** Custo de uma quantidade por mês, em reais. */
const emReais = (id: string, quantidade: number) => (c: Cidade): Valor | null => {
  const p = n(c, id);
  if (!p) return null;
  const v = (p.v as number) * quantidade;
  return { v, ano: p.ano, fonte: p.fonte, obs: [p.obs, pesoNaRenda(v)].filter(Boolean).join(' ') || undefined };
};

/** Aluguel e compra medem a mesma coisa (o preço de morar) e por isso dividem um peso só. */
const MORAR_JUNTOS = 'Aluguel e compra contam juntos como um item só, metade cada: sem isso, o preço da moradia contava duas vezes.';

/** Preço de 50 m² para comprar, em milhares de reais, com quantos meses da renda mediana do Brasil ele vale. */
function compra50(c: Cidade): Valor | null {
  const p = n(c, 'compraM2');
  if (!p) return null;
  const reais = (p.v as number) * 50;
  const r = RENDA_BRASIL?.rendaHoje;
  const meses = r ? `Equivale a ${formatar(reais / r, 0)} meses da renda mediana do trabalho no Brasil (R$ ${formatar(r, 0)} por mês).` : undefined;
  return { v: reais / 1000, ano: p.ano, fonte: p.fonte, obs: [p.obs, meses].filter(Boolean).join(' ') || undefined };
}

/** Luz (150 kWh), água (10 m³) e um botijão num mês, em reais; só quando há os três preços. */
function contasDaCasa(c: Cidade): Valor | null {
  const luz = n(c, 'energiaKwh'), agua = n(c, 'aguaM3'), gas = n(c, 'glp');
  if (!luz || !agua || !gas) return null;
  const v = (luz.v as number) * 150 + (agua.v as number) * 10 + (gas.v as number);
  const anos = [luz.ano, agua.ano, gas.ano].sort();
  return {
    v,
    ano: anos[anos.length - 1],
    fonte: `ANEEL, ${luz.ano}; SINISA, ${agua.ano}; ANP, ${gas.ano}`,
    obs: [luz.obs, agua.obs, gas.obs, pesoNaRenda(v)].filter(Boolean).join(' ') || undefined,
  };
}

/**
 * "Não sei" não é "não tenho" (desde 2026-12-05, a pedido do dono). O preço do m² que ninguém mediu fica sem
 * informação e fora da conta; a cidade sem ônibus urbano, sem aeroporto ou sem UTI não tem a coisa, e isso pesa:
 * os itens que dependem dela valem zero, e a tela mostra um selo. Quem tem a coisa e a tem mal (ônibus com ponto
 * em 2% das ruas) continua medido pelo número. O questionário pode tirar o peso (quem quase não voa).
 */
function comPorta(i: Indicador, porta: (c: Cidade) => Porta | null): Indicador {
  return { ...i, porta };
}
/**
 * A cidade colada (do arranjo populacional, sem ser o núcleo) não fica perto da metrópole: faz parte dela. Desde
 * 2026-12-05, a pedido do dono, o item fica fora da conta dela, para não premiar quem só está do lado de lá da
 * divisa (Carapicuíba, Canoas, Contagem); a cidade que fica a 50 km de uma metrópole continua ganhando.
 */
export const colada = (c: Cidade) => !!c.arranjo && c.arranjo.nucleo !== c.codigo;
function foraDaMetropole(c: Cidade): string | null {
  if (!colada(c) || n(c, 'metropoleKm')?.v !== 0) return null;
  return `Colada em ${c.arranjo!.nome}: a cidade faz parte da metrópole, não fica perto dela. O item fica fora da conta dela.`;
}

/** Até onde o aeroporto é da cidade: uma hora de estrada, mais ou menos (os mesmos raios de tools/dados/baixar.mjs). */
export const RAIO_AEROPORTO_KM = 60;
/** Daí até aqui, o aeroporto mais perto ainda conta, cada vez menos; mais longe, a cidade não tem aeroporto. */
export const ALCANCE_AEROPORTO_KM = 120;
const VALE_ZERO = 'o item vale zero na nota.';
function portaAeroporto(c: Cidade): Porta | null {
  const d = n(c, 'aeroportoKm')?.v as number | undefined;
  if (d === undefined || d <= RAIO_AEROPORTO_KM) return null;
  if (d >= ALCANCE_AEROPORTO_KM) {
    return {
      fator: 0,
      selo: 'Sem aeroporto',
      texto: `Não há aeroporto com voo regular a até ${ALCANCE_AEROPORTO_KM} km (o mais perto fica a ${formatar(d, 0)} km): sem aeroporto, os destinos com voo direto e a passagem valem zero na nota.`,
    };
  }
  const fator = (ALCANCE_AEROPORTO_KM - d) / (ALCANCE_AEROPORTO_KM - RAIO_AEROPORTO_KM);
  return {
    fator,
    texto: `O aeroporto mais perto com voo regular fica a ${formatar(d, 0)} km, mais de uma hora de estrada: a nota deste item vale ${formatar(fator * 100, 0)}% (inteira até ${RAIO_AEROPORTO_KM} km, zero a partir de ${ALCANCE_AEROPORTO_KM} km).`,
  };
}

/** Indicadores que já existem no código mas esperam o dado de quase todas as cidades para entrar. */
export const EM_ESPERA = new Set(['pracaPerto', 'terraBaixa']);
/** Um indicador que espera dado só entra com o número de 90% das cidades. */
const TODAS = (dados as unknown as { cidades: Cidade[] }).cidades;
const pronto = (id: string) => TODAS.filter((c) => c.valores[id]).length >= TODAS.length * 0.9;
const PRACAS_PRONTAS = pronto('pracaPerto');

export const INDICADORES: Indicador[] = [
  // ================================================ BOLSO
  // ------------------------------------------------ trabalho e renda
  ind('renda', 'Renda mediana do trabalho', 'trabalho', 'maior', 'R$', 0,
    'Metade de quem trabalha ganha mais que isto por mês, somando todos os trabalhos, formais ou não. A mediana não é puxada pelos salários muito altos.',
    bruto('rendaMediana')),
  ind('formalidade', 'Trabalho com previdência', 'trabalho', 'maior', '%', 1,
    'Parte de quem trabalha que contribui para a previdência: carteira assinada, servidor, MEI ou autônomo que paga o INSS.',
    bruto('formalidade')),
  ind('nivelOcupacao', 'Adultos trabalhando', 'trabalho', 'maior', '%', 1,
    'Parte das pessoas de 14 anos ou mais que estavam trabalhando na semana do Censo.', bruto('nivelOcupacao')),
  ind('setoresConhecimento', 'Empregos em tecnologia e serviços avançados', 'trabalho', 'maior', '%', 1,
    'Parte de quem trabalha em informação e comunicação, finanças e atividades profissionais, científicas e técnicas: vaga para quem tem formação.',
    bruto('conhecimento')),
  { ...ind('capag', 'Contas da prefeitura', 'trabalho', 'maior', '', 0,
    'Capacidade de Pagamento (CAPAG) do Tesouro Nacional, de D a A+: olha a dívida, quanto do dinheiro que entra vai para o gasto do dia a dia e se há caixa para as contas de curto prazo. Prefeitura com as contas em dia consegue manter e investir nos próximos anos; a de nota C ou D tende a cortar. Na nota, D vale 1 e A+ vale 6.',
    bruto('capag')), texto: (v: number) => ['', 'D', 'C', 'B', 'B+', 'A', 'A+'][Math.round(v)] ?? '' },
  ind('royalties', 'Receita de petróleo e minério', 'trabalho', 'menor', '% da receita', 1,
    'Parte das receitas correntes da prefeitura que vem de royalties do petróleo e da compensação pela mineração (SICONFI). É dinheiro que depende do preço e de a produção continuar: quanto maior, mais a cidade sente quando ele cai ou acaba. Até 2% conta como igual.',
    bruto('royalties'), 2),
  // só informam
  // o salário formal saiu da nota em 2026-12-05, a pedido do dono: o Cadastro Central de Empresas conta o
  // emprego onde fica a empresa, não onde mora quem trabalha (os escritórios de Alphaville punham Barueri em 6º)
  ind('salario', 'Salário formal', 'trabalho', 'info', 'sal. mín.', 1,
    'Salário médio mensal dos empregos com carteira e do setor público, em salários mínimos (Cadastro Central de Empresas). Conta o emprego onde fica a empresa, não onde mora quem trabalha: num polo de escritórios entra o salário de quem vem de fora todo dia. Por isso fica fora da nota; a renda de quem mora conta pela renda mediana do Censo.', bruto('salarioSM')),
  ind('salarioR', 'Salário formal em reais', 'trabalho', 'info', 'R$', 0, 'Salário médio mensal dos trabalhadores formais.', bruto('salarioR')),
  ind('intelectuais', 'Profissões de conhecimento', 'trabalho', 'info', '%', 1,
    'Parte de quem trabalha em ocupações de nível superior: médicos, engenheiros, professores, programadores, advogados, cientistas.',
    bruto('intelectuais')),
  ind('pibhab', 'PIB por habitante', 'trabalho', 'info', 'R$ mil', 1,
    'Produto interno bruto do município dividido pela população do Censo 2022. Mede a produção, não a renda de quem mora.',
    (c) => {
      const p = n(c, 'pib'), pop = n(c, 'pop');
      return p && pop ? { v: (p.v as number) / (pop.v as number), ano: p.ano, fonte: p.fonte } : null;
    }),
  ind('populacao2022', 'População de 2022 sobre 2010', 'trabalho', 'info', '%', 1,
    'Tamanho da população no Censo 2022 em relação ao de 2010. Acima de 100%, a cidade cresceu; abaixo, encolheu. Crescer traz emprego, mas também preço e trânsito.',
    (c) => {
      const a = n(c, 'pop2010'), b = n(c, 'pop');
      return a && b ? { v: ((b.v as number) / (a.v as number)) * 100, ano: '2010–2022', fonte: 'IBGE, Censos' } : null;
    }),
  ind('chegaram', 'Moradores recém-chegados', 'trabalho', 'info', '%', 1,
    'Parte da população que morava em outro município cinco anos antes do Censo: mostra quanto a cidade atrai gente.',
    bruto('chegaram')),
  ind('emCasa', 'Trabalha em casa', 'trabalho', 'info', '%', 1,
    'Parte de quem trabalha que trabalha no próprio domicílio (remoto, autônomo ou negócio em casa).', bruto('emCasa')),

  // ------------------------------------------------ custo de vida
  ind('custoAluguel', 'Aluguel de 50 m²', 'custo', 'menor', 'R$/mês', 0,
    `O preço médio do metro quadrado anunciado para alugar (índice FipeZAP) vezes 50 m². É o preço pedido nos anúncios, não o de contratos antigos. Só nas cidades do índice. ${MORAR_JUNTOS}`,
    emReais('aluguelM2', 50), undefined, 1 / 2),
  ind('custoCompra', 'Comprar 50 m²', 'custo', 'menor', 'R$ mil', 0,
    `O preço médio do metro quadrado anunciado para vender (índice FipeZAP) vezes 50 m²: o preço de um apartamento ou casa pequena. Só nas cidades do índice. ${MORAR_JUNTOS}`,
    compra50),
  ind('custoCesta', 'Cesta básica', 'custo', 'menor', 'R$/mês', 0,
    'Uma cesta básica do mês (a ração essencial de um adulto que o DIEESE pesquisa). O DIEESE só pesquisa as capitais.',
    emReais('cesta', 1)),
  ind('custoContas', 'Contas da casa', 'custo', 'menor', 'R$/mês', 0,
    'A conta de um mês de uma casa média: 150 kWh de luz (tarifa residencial da distribuidora, sem impostos e sem bandeira), 10 m³ de água (tarifa média de quem atende a cidade, sem esgoto) e um botijão de 13 kg (preço médio da ANP). Só quando há os três preços.',
    contasDaCasa),
  ind('iptu', 'IPTU por habitante', 'custo', 'menor', 'R$/ano', 0,
    'O que a prefeitura arrecadou de IPTU no ano, dividido pela população (Tesouro Nacional, SICONFI). É o único número público por cidade; não é o carnê de uma família: inclui lojas, empresas e terrenos, e a cidade que cobra mal parece barata. Até R$ 250 por habitante conta como igual: abaixo disso (Macapá arrecada R$ 38), é mais cobrança fraca que imposto baixo.',
    bruto('iptu'), 250),
  // os preços como vieram, para ver de perto (não entram na nota)
  ind('custoGasolina', 'Gasolina, 40 litros', 'custo', 'info', 'R$/mês', 0,
    'Quarenta litros de gasolina comum por mês (perto de 400 km de carro), no preço médio dos postos que a ANP pesquisou. Fica fora da nota: o preço é quase igual no país e premiaria a vida de carro.',
    emReais('gasolina', 40)),
  ind('rendaHoje', 'Renda mediana hoje', 'custo', 'info', 'R$', 0,
    'Renda mediana do trabalho na cidade (Censo 2022) corrigida pelo IPCA até o mês indicado, para comparar com os preços.', bruto('rendaHoje')),
  ind('precoAluguel', 'Aluguel, m²', 'custo', 'info', 'R$/m²', 2, 'Preço médio pedido por metro quadrado nos anúncios de aluguel residencial (FipeZAP).', bruto('aluguelM2')),
  ind('precoCompra', 'Compra, m²', 'custo', 'info', 'R$/m²', 0, 'Preço médio pedido por metro quadrado nos anúncios de venda residencial (FipeZAP).', bruto('compraM2')),
  ind('precoGasolina', 'Gasolina, litro', 'custo', 'info', 'R$/L', 2, 'Gasolina comum, preço médio na bomba (ANP).', bruto('gasolina')),
  ind('precoEtanol', 'Etanol, litro', 'custo', 'info', 'R$/L', 2, 'Etanol hidratado, preço médio na bomba (ANP).', bruto('etanol')),
  ind('precoGas', 'Botijão de 13 kg', 'custo', 'info', 'R$', 2, 'Gás de cozinha, preço médio na revenda (ANP).', bruto('glp')),
  ind('precoEnergia', 'Luz, kWh', 'custo', 'info', 'R$/kWh', 2, 'Tarifa residencial da distribuidora, sem impostos (ANEEL).', bruto('energiaKwh')),
  ind('precoAgua', 'Água, m³', 'custo', 'info', 'R$/m³', 2, 'Tarifa média de água: o que a empresa recebe dos usuários dividido pelo volume faturado (SINISA).', bruto('aguaM3')),

  // ================================================ PESSOAS
  // ------------------------------------------------ educação
  ind('idebIniciais', 'IDEB, 1º ao 5º ano', 'educacao', 'maior', 'de 10', 1,
    'Nota do Índice de Desenvolvimento da Educação Básica nas escolas públicas do município: aprendizado medido na Prova Saeb e aprovação.',
    bruto('idebIniciais')),
  ind('idebFinais', 'IDEB, 6º ao 9º ano', 'educacao', 'maior', 'de 10', 1,
    'Nota do Índice de Desenvolvimento da Educação Básica nas escolas públicas do município, anos finais do fundamental.',
    bruto('idebFinais')),
  ind('creche', 'Crianças de 0 a 3 anos na creche', 'educacao', 'maior', '%', 1,
    'Parte das crianças de até 3 anos que frequentavam creche ou escola na data do Censo: se há vaga para os pequenos.',
    bruto('creche')),
  ind('superior', 'Adultos com faculdade', 'educacao', 'maior', '%', 1,
    'Pessoas de 25 anos ou mais com ensino superior completo (Censo 2022): quanta gente formada mora na cidade.', bruto('superior')),
  ind('idebMedio', 'IDEB, ensino médio', 'educacao', 'maior', 'de 10', 1,
    'Índice de Desenvolvimento da Educação Básica do ensino médio da rede pública (estadual, federal e municipal juntas), pelo INEP: junta a nota do SAEB e a aprovação. A maior parte das escolas de ensino médio é do estado, então reflete também a rede estadual.', bruto('idebMedio')),
  ind('alfabetizacao', 'Alfabetização', 'educacao', 'maior', '%', 1, 'Pessoas de 15 anos ou mais que sabem ler e escrever.', bruto('alfabetizacao')),
  ind('stem', 'Formados em exatas e tecnologia', 'educacao', 'info', '%', 1,
    'Entre quem tem faculdade, parte formada em ciências naturais, matemática, computação, engenharia e construção.', bruto('stem')),

  // ------------------------------------------------ saúde
  comPorta(ind('uti', 'UTI do SUS', 'saude', 'maior', 'por 100 mil', 1,
    'Leitos de UTI do SUS por 100 mil habitantes (CNES, dezembro): o socorro grave. Na cidade colada em outras (arranjo populacional do IBGE), somam-se os leitos e os moradores da mancha urbana inteira, que usa os mesmos hospitais. A cidade sem nenhum leito de UTI, nem particular, não tem UTI: o item vale zero.', bruto('utiSUS')),
    (c) => (n(c, 'utiTotal')?.v === 0 ? { fator: 0, selo: 'Sem UTI', texto: `A cidade não tem leito de UTI, nem do SUS nem particular (CNES): quem precisa vai a outra cidade. Sem UTI, ${VALE_ZERO}` } : null)),
  ind('mortinf', 'Mortalidade infantil', 'saude', 'menor', 'por mil', 1,
    'Mortes de menores de 1 ano por mil nascidos vivos: um resultado real do cuidado com a saúde. Até 5 conta como igual.', bruto('mortalidadeInfantil'), 5),
  ind('aps', 'Posto e saúde da família', 'saude', 'maior', '%', 1,
    'Cobertura potencial da atenção primária: quantas pessoas as equipes de saúde da família e de atenção primária do município conseguem atender, sobre a população (Ministério da Saúde). É o atendimento perto de casa.',
    bruto('aps')),
  ind('leitos', 'Leitos SUS', 'saude', 'maior', 'por mil', 2,
    'Leitos de internação do SUS por mil habitantes (CNES, dezembro). Na cidade colada em outras (arranjo populacional do IBGE), somam-se os leitos e os moradores da mancha urbana inteira: quem mora em São Gonçalo interna em Niterói. Hospitais também atendem a região em volta, então cidades-polo saem na frente.',
    bruto('leitosSUS')),
  ind('expectativaVida', 'Expectativa de vida', 'saude', 'maior', 'anos', 1,
    'Quantos anos, em média, vive quem nasce na cidade, pelo Atlas do Desenvolvimento Humano (PNUD, Ipea e FJP) com o Censo 2010. É o resumo de tudo o que faz viver mais, da saúde à violência; é de 2010 porque é o último por município (o IBGE calcula hoje só para os estados), e a confiança da nota leva isso em conta.',
    bruto('expectativaVida')),
  comPorta(ind('caps', 'Atenção psicossocial (CAPS)', 'saude', 'maior', 'por 100 mil', 2,
    'Centros de Atenção Psicossocial ativos (CNES) por 100 mil habitantes: o atendimento do SUS para sofrimento mental grave, álcool e drogas, sem internar. Na cidade colada em outras, conta a mancha urbana inteira. A cidade sem nenhum CAPS vale zero.',
    bruto('caps')),
    (c) => (n(c, 'caps')?.v === 0 ? { fator: 0, selo: 'Sem CAPS', texto: `A cidade não tem CAPS (CNES): quem precisa é atendido em outra cidade. Sem CAPS, ${VALE_ZERO}` } : null)),
  ind('suicidios', 'Suicídios', 'saude', 'info', 'por 100 mil', 1,
    'Mortes por suicídio de moradores por 100 mil habitantes (Atlas da Violência, com o SIM do DataSUS), média dos últimos anos com dado (sem 2020, que tem falhas). Parte dessas mortes é registrada como causa indeterminada, e onde isso acontece mais o número fica por baixo. Só informa.',
    bruto('suicidios')),
  ind('leitosTotal', 'Leitos, todos', 'saude', 'info', 'por mil', 2, 'Leitos de internação, SUS e particulares, por mil habitantes; na cidade colada em outras, da mancha urbana inteira.', bruto('leitosTotal')),

  // ------------------------------------------------ segurança
  ind('homicidios', 'Homicídios', 'seguranca', 'menor', 'por 100 mil', 1,
    'Taxa de homicídios por 100 mil habitantes, média dos três últimos anos com dado (sem 2020).',
    bruto('homicidios'), 5),
  ind('transito', 'Mortes no trânsito', 'seguranca', 'menor', 'por 100 mil', 1,
    'Mortes em acidentes de transporte de moradores do município por 100 mil habitantes, média dos três últimos anos com dado.',
    bruto('mortesTransito'), 5),
  ind('forarisco', 'Fora de área de risco', 'seguranca', 'maior', '%', 1,
    'Parte da população que não mora em área de risco de deslizamento ou enchente (2010).',
    (c) => {
      const r = n(c, 'risco'), pop = n(c, 'pop2010');
      return r && pop ? { v: 100 - ((r.v as number) / (pop.v as number)) * 100, ano: r.ano, fonte: r.fonte, obs: r.obs } : null;
    }),
  // só informam
  ind('emRisco', 'Moradores em área de risco', 'seguranca', 'info', '%', 1,
    'Parte da população que morava em área de risco de deslizamento, enchente ou enxurrada mapeada pelo Serviço Geológico e pelo Cemaden (IBGE, 2010). É o último levantamento nacional; o mesmo número, ao contrário, conta na nota.',
    (c) => {
      const r = n(c, 'risco'), pop = n(c, 'pop2010');
      return r && pop ? { v: ((r.v as number) / (pop.v as number)) * 100, ano: r.ano, fonte: r.fonte, obs: r.obs } : null;
    }),
  ind('desastres', 'Desastres reconhecidos', 'seguranca', 'info', 'em 10 anos', 0,
    'Vezes que o governo federal reconheceu situação de emergência ou calamidade pública no município em dez anos (chuva forte, enchente, deslizamento, seca, vendaval), pelo Atlas Digital de Desastres. Depende de a prefeitura pedir: cidades grandes pedem pouco. Doenças (a covid) ficam de fora.',
    bruto('desastres')),
  // só com o dado de quase todas (node tools/dados/baixar.mjs --terra-baixa)
  ...(pronto('terraBaixa') ? [ind('terraBaixa', 'Moradores em terra baixa', 'seguranca', 'info', '%', 1,
    'Nas cidades a até 30 km do mar, parte dos moradores a até 5 m de altitude, onde a subida do mar e as ressacas chegam primeiro (o nível médio do mar deve subir de 15 a 30 cm até 2050, conforme as emissões, pelo IPCC). Altitude do modelo Copernicus (90 m), que mede o topo de prédios e árvores: nos bairros densos o número fica por baixo. Longe do mar, zero.',
    bruto('terraBaixa'))] : []),

  // ================================================ CIDADE
  // ------------------------------------------------ moradia
  // Moradia mede o que falta, não o que existe (desde 2026-12-05, a pedido do dono): quase todas as
  // cidades passam de 90% em água, pavimento e casa sem aperto, e "valor ÷ máximo" dava 900 a quem tinha 90%
  // e 1000 a quem tinha 97%, escondendo a diferença. Contando a parte de fora, como nos homicídios, 23% das
  // casas sem calçada pesa de verdade contra 6%. O piso é o nível a partir do qual a cidade já é ótima.
  ind('semEsgoto', 'Sem esgoto adequado', 'moradia', 'menor', '%', 1,
    'Domicílios que não estão ligados à rede de esgoto nem têm fossa séptica: usam fossa rudimentar (buraco), vala, rio ou não têm banheiro (Censo 2022). A fossa séptica conta como adequada, como no Plano Nacional de Saneamento; o tipo de fossa é o que o morador declara. Até 5% conta como igual.', complemento('esgoto'), 5),
  ind('emFavela', 'Em favela', 'moradia', 'menor', '%', 1,
    'Parte da população que mora em favela ou comunidade urbana, como o IBGE delimita (Censo 2022). Até 2% conta como igual.', bruto('favela'), 2),
  ind('semCalcada', 'Sem calçada', 'moradia', 'menor', '%', 1,
    'Domicílios urbanos em rua sem calçada ou passeio (Censo 2022, entorno dos domicílios): servidões, ruas de terra, loteamentos sem acabamento. Até 5% conta como igual.',
    complemento('calcada'), 5),
  ind('semPavimento', 'Sem pavimento', 'moradia', 'menor', '%', 1,
    'Domicílios urbanos em rua sem pavimentação (Censo 2022, entorno dos domicílios). Até 2% conta como igual.', complemento('pavimentada'), 2),
  ind('semAgua', 'Sem água encanada', 'moradia', 'menor', '%', 1,
    'Domicílios sem água encanada até dentro de casa, da rede geral, de poço ou de nascente. Até 1% conta como igual.', complemento('aguaRede'), 1),
  ind('casaApertada', 'Casa apertada', 'moradia', 'menor', '%', 1,
    'Domicílios com mais de três moradores por quarto de dormir: a casa superlotada. Até 2% conta como igual.', bruto('apertados'), 2),
  ind('semBueiro', 'Sem bueiro', 'moradia', 'menor', '%', 1,
    'Domicílios urbanos sem bueiro ou boca de lobo na própria rua, por onde a chuva escoaria (Censo 2022, entorno dos domicílios). Até 15% conta como igual: nem toda rua precisa de um.',
    complemento('bueiro'), 15),
  ind('segurancaAgua', 'Segurança da água', 'moradia', 'maior', 'de 5', 0,
    'Índice de Segurança Hídrica do Abastecimento Urbano da ANA (Atlas Águas): se a água da torneira aguenta a seca e o crescimento. Junta o manancial (quanto aguenta seca e uso), o sistema produtor (se dá conta da demanda prevista até 2035) e a distribuição (perdas e cobertura). Não é sobre enchente. De 1 (mínima) a 5 (máxima): quanto maior, mais segura.',
    bruto('segurancaAgua')),
  // só informam
  ind('ruaCompleta', 'Rua completa', 'moradia', 'info', '%', 1,
    'Média de três partes dos domicílios urbanos: em rua pavimentada, com iluminação pública e com calçada (Censo 2022, entorno dos domicílios). Na nota entram a falta de calçada e de pavimento, uma a uma; a iluminação passa de 94% em todas e não separa ninguém.',
    bruto('ruaCompleta')),
  ind('lixo', 'Lixo coletado', 'moradia', 'info', '%', 1,
    'Domicílios com lixo coletado por serviço de limpeza, na porta ou em caçamba.', bruto('lixoColetado')),
  ind('apartamentos', 'Moram em apartamento', 'moradia', 'info', '%', 1, 'Domicílios que são apartamentos.', bruto('apartamentos')),
  ind('alugados', 'Casas alugadas', 'moradia', 'info', '%', 1, 'Domicílios alugados.', bruto('alugados')),

  // ------------------------------------------------ dia a dia e forma da cidade
  ind('ate30', 'Trabalho a até 30 minutos', 'diaadia', 'maior', '%', 1,
    'Parte de quem sai de casa para trabalhar que chega em até meia hora, por qualquer meio.', bruto('ate30min')),
  ind('distCentro', 'Distância até o centro', 'diaadia', 'menor', 'km', 1,
    'Metade dos moradores mora a até esta distância da sede do município, em linha reta, pelos quadrados de 200 m da grade do Censo 2022. Até 2 km conta como igual.',
    bruto('distCentro'), 2),
  ind('cidadeContinua', 'Mora na cidade contínua', 'diaadia', 'maior', '%', 0,
    'Parte dos moradores que mora na mancha densa e contínua em volta da sede (quadrados de 200 m com 1.500 hab/km² ou mais, ligados entre si) pela grade do Censo 2022. Baixa quando a cidade é feita de bairros soltos, longe uns dos outros.',
    bruto('cidadeContinua')),
  ind('trabalhaAqui', 'Trabalha na própria cidade', 'diaadia', 'maior', '%', 1,
    'Parte de quem trabalha que trabalha no próprio município. Baixa na cidade dormitório, de onde muita gente sai todo dia para trabalhar na vizinha.',
    complemento('outroMunicipio')),
  comPorta(ind('pontoOnibus', 'Ponto de ônibus na rua', 'diaadia', 'maior', '%', 1,
    'Domicílios urbanos com ponto de ônibus ou van na própria rua (Censo 2022, entorno). A cidade sem ônibus urbano vale zero: quando a prefeitura diz que não tem (MUNIC 2024) e o Censo achou ponto em menos de 3% das ruas.', bruto('pontoOnibus')),
    (c) => (n(c, 'onibusUrbano')?.v === 0 && ((n(c, 'pontoOnibus')?.v as number | undefined) ?? 0) < 3
      ? { fator: 0, selo: 'Sem ônibus urbano', texto: `A prefeitura informa que a cidade não tem ônibus urbano (IBGE, MUNIC 2024), e o Censo achou ponto de ônibus em menos de 3% das ruas: sem ônibus, ${VALE_ZERO}` }
      : null)),
  ind('internetRapida', 'Internet rápida em casa', 'diaadia', 'maior', '%', 1,
    'Acessos de banda larga fixa residenciais de 100 Mbps ou mais (Anatel, mês mais recente) para cada 100 domicílios do Censo 2022, até 100. É o que permite trabalhar ou estudar de casa.',
    bruto('internetRapida')),
  // só informam
  ind('perto', 'Trabalho a até 1 hora', 'diaadia', 'info', '%', 1,
    'Parte de quem sai de casa para trabalhar que chega em até uma hora.', complemento('longe')),
  ind('carro', 'Vai de carro', 'diaadia', 'info', '%', 1, 'Parte de quem sai de casa para trabalhar que vai de automóvel.', bruto('carro')),
  ind('coletivoAtivo', 'A pé, de bicicleta ou coletivo', 'diaadia', 'info', '%', 1,
    'Parte de quem sai de casa para trabalhar que vai a pé, de bicicleta, de ônibus, BRT, trem ou metrô. Fica fora da nota: é alto tanto onde tudo é perto quanto onde muita gente não tem carro e anda longe.',
    bruto('coletivoAtivo')),
  ind('densidade', 'Densidade urbana', 'diaadia', 'info', 'hab/km²', 0, 'Moradores por km² de área urbanizada.',
    (c) => {
      const pop = n(c, 'pop'), a = n(c, 'areaUrbanizada');
      return pop && a ? { v: (pop.v as number) / (a.v as number), ano: a.ano, fonte: 'IBGE, Censo 2022 e Áreas Urbanizadas' } : null;
    }),
  ind('internet', 'Internet em casa', 'diaadia', 'info', '%', 1, 'Domicílios com conexão à internet.', bruto('internet')),
  ind('comparecimento', 'Comparecimento às urnas', 'diaadia', 'info', '%', 1,
    'Eleitores que votaram no 1º turno da eleição municipal de 2024. Mistura envolvimento com a cidade, voto obrigatório e título não transferido.',
    bruto('comparecimento')),

  // ------------------------------------------------ cultura, lazer e vida em comum
  ind('cultura', 'Empresas de cultura', 'cultura', 'maior', 'por 10 mil pessoas', 2,
    'Empresas e organizações de cultura registradas no município (teatros, espetáculos e criação artística, bibliotecas, museus e cinemas) por 10 mil pessoas que moram ou trabalham na cidade: assim um polo de escritórios, cheio de gente de fora durante o dia, não parece ter cultura de sobra para quem mora. Na cidade colada em outras (arranjo populacional do IBGE, como Osasco e São Paulo), conta a mancha urbana inteira: quem mora numa usa o que há na vizinha.',
    bruto('cultura')),
  ind('encontro', 'Restaurantes, bares e cafés', 'cultura', 'maior', 'por 10 mil pessoas', 1,
    'Empresas de restaurantes, bares, lanchonetes e cafés registradas no município (CNAE 56.11) por 10 mil pessoas que moram ou trabalham na cidade: os restaurantes de um polo de escritórios servem a quem vem trabalhar, não só a quem mora. Na cidade colada em outras (arranjo populacional do IBGE, como Osasco e São Paulo), conta a mancha urbana inteira: quem mora numa usa o que há na vizinha. Anda com a renda e o turismo; ambulantes e informais ficam de fora.',
    bruto('encontro')),
  ind('artes', 'Gente em arte, cultura, esporte e lazer', 'cultura', 'maior', '%', 1,
    'Parte de quem trabalha que trabalha em arte, cultura, esporte e recreação, com ou sem carteira (Censo 2022): teatros, shows, museus, clubes, academias, estádios. Mede o tamanho do que acontece: um estádio grande ou um teatro cheio empregam mais gente que um campinho de bairro.',
    bruto('artes')),
  // a desigualdade estava em Trabalho e renda até 2026-12-05; mudou a pedido do dono: é sobre a vida em comum
  ind('desigualdade', 'Desigualdade de renda', 'cultura', 'menor', 'Gini', 2,
    'Índice de Gini da renda por pessoa da casa: 0 seria todos com a mesma renda, 1 um só com tudo. Estimado pelas faixas de renda do Censo 2022 (o IBGE só publica o Gini dos estados; a mesma conta, feita com os estados, acerta o oficial com diferença de até 0,015). Mede se a renda da cidade chega a todos ou fica com uma parte: cidade muito desigual se divide em bairros que não se encontram.',
    bruto('gini')),
  // só entra quando quase todas as cidades têm o número (node tools/dados/baixar.mjs --pracas): o servidor
  // do OpenStreetMap estava instável em 2026-12-05 e a primeira rodada leva horas
  ...(PRACAS_PRONTAS ? [ind('pracaPerto', 'Praça perto de casa', 'cultura', 'maior', '%', 0,
    'Parte dos moradores a até 500 m em linha reta (uns 7 a 10 minutos a pé) de uma praça, um parque ou um parquinho público, pelo mapa do OpenStreetMap e a grade do Censo 2022. É onde a vida do bairro acontece sem gastar. O OpenStreetMap é desenhado por voluntários: praça que falta no mapa falta no número.',
    bruto('pracaPerto'))] : []),
  // só informam
  ind('equipCultura', 'Equipamentos culturais públicos', 'cultura', 'info', 'por 100 mil', 2,
    'Bibliotecas públicas, museus, teatros ou salas de espetáculo e centros culturais mantidos pela prefeitura, por 100 mil habitantes, contados pela própria prefeitura na MUNIC 2021 do IBGE: o que é de todos, sem precisar pagar. Fica fora da nota: conta unidades, e uma biblioteca de bairro vale o mesmo que o Theatro Municipal; nas capitais, muito do que há é do estado, da União ou particular.',
    bruto('equipCultura')),
  ind('equipEsporte', 'Estádios e ginásios públicos', 'cultura', 'info', 'por 100 mil', 2,
    'Estádios e ginásios poliesportivos mantidos pela prefeitura, por 100 mil habitantes (MUNIC 2021). Fica fora da nota: um campinho de bairro conta o mesmo que o Maracanã, que nem é da prefeitura.', bruto('equipEsporte')),
  ind('associacoes', 'Associações e clubes', 'cultura', 'info', 'por 10 mil pessoas', 1,
    'Associações de moradores, de defesa de direitos, de cultura e arte e clubes sociais e esportivos registrados no município, por 10 mil pessoas que moram ou trabalham na cidade (Cadastro Central de Empresas). Sem as religiosas, políticas, sindicais e patronais. Fica fora da nota: as capitais saem na frente porque sediam as entidades do estado e do país.',
    bruto('associacoes')),
  // turismo: sai da nota e vira o aviso de cidade turística na tela da cidade
  ind('visitas', 'Visitantes do Brasil', 'cultura', 'info', 'por hab.', 2,
    'Visitas de turistas brasileiros por ano para cada morador, pela estimativa do Ministério do Turismo usada no Mapa do Turismo Brasileiro. Para quem mora, muito turismo é também preço de visitante e temporada cheia.',
    bruto('visitasNacionais')),
  ind('turistasEstrangeiros', 'Visitantes estrangeiros', 'cultura', 'info', 'por mil hab.', 0,
    'Visitas de turistas estrangeiros por ano para cada mil moradores, pela estimativa do Ministério do Turismo.',
    bruto('visitasEstrangeiras')),
  ind('hospedagem', 'Empregos em hospedagem', 'cultura', 'info', 'por 10 mil hab.', 1,
    'Empregos formais em hotéis, pousadas e similares para cada 10 mil moradores, pelo Mapa do Turismo Brasileiro.',
    bruto('empregosHospedagem')),
  ind('estrangeiros', 'Moradores vindos do exterior', 'cultura', 'info', 'por 100 mil', 0,
    'Pessoas que moravam fora do Brasil cinco anos antes do Censo, por 100 mil habitantes.', bruto('estrangeiros')),

  // ================================================ LUGAR
  // ------------------------------------------------ natureza e clima
  ind('semcalor', 'Dias sem calor forte', 'natureza', 'maior', 'dias/ano', 0,
    'Dias por ano com máxima abaixo de 32 °C, média dos anos indicados. O mesmo número por volta de 2050 está em Para saber.',
    complemento('diasCalor', 365.25)),
  ind('semfrio', 'Noites sem frio', 'natureza', 'maior', 'noites/ano', 0,
    'Noites por ano com mínima acima de 10 °C, média dos anos indicados.', complemento('noitesFrias', 365.25)),
  ind('semabafado', 'Dias sem abafamento', 'natureza', 'maior', 'dias/ano', 0,
    'Dias por ano sem o ar pesado e úmido em que o suor não seca: ponto de orvalho abaixo de 21 °C (o que o Weather Spark chama de "opressivo" começa aí), pela temperatura e a umidade médias de cada dia no ERA5, média dos anos indicados. É o desconforto que o termômetro sozinho não mostra.',
    complemento('diasAbafados', 365.25)),
  ind('pm25', 'Ar (PM2,5)', 'natureza', 'menor', 'µg/m³', 1,
    'Partículas finas no ar, média do ano (modelo CAMS). A OMS recomenda até 5.', bruto('pm25'), 5),
  ind('arborizacao', 'Ruas arborizadas', 'natureza', 'maior', '%', 1,
    'Domicílios em vias com árvores.', bruto('arborizacao')),
  // só informam
  ind('semcalor2050', 'Dias sem calor forte em 2050', 'natureza', 'info', 'dias/ano', 0,
    'Dias por ano com máxima abaixo de 32 °C por volta de 2050. Modelos climáticos de alta resolução (CMIP6, cenário de emissões altas) dizem quanto a máxima de cada mês sobe até 2048–2050; isso se soma às máximas observadas de hoje. É projeção, não previsão: mostra para onde a cidade vai se as emissões seguirem altas. Fica fora da nota: separa pouco as cidades e anda junto com o número de hoje, que conta.',
    complemento('diasCalor2050', 365.25)),
  ind('vegetacao', 'Vegetação nativa no município', 'natureza', 'info', '%', 1,
    'Parte da área de terra do município (sem rios e lagos) coberta por floresta, savana, campo, mangue ou banhado nativos, pelo mapeamento anual do MapBiomas. É o município inteiro, não o verde perto de quem mora: municípios grandes da Amazônia saem na frente.',
    bruto('vegetacaoNativa')),
  ind('tmedia', 'Temperatura média', 'natureza', 'info', '°C', 1, 'Média dos anos indicados.', bruto('tmedia')),
  ind('chuva', 'Chuva no ano', 'natureza', 'info', 'mm', 0, 'Média dos anos indicados.', bruto('chuva')),
  ind('umidade', 'Umidade do ar', 'natureza', 'info', '%', 0, 'Umidade relativa média dos anos indicados.', bruto('umidade')),
  ind('sol', 'Horas de sol', 'natureza', 'info', 'h/dia', 1, 'Horas de sol por dia, média do ano indicado, pelo modelo ERA5 (serve para comparar as cidades; o modelo costuma passar um pouco do que os instrumentos medem).', bruto('solHoras')),
  ind('encobertos', 'Dias encobertos', 'natureza', 'info', 'dias/ano', 0,
    'Dias por ano de céu fechado: sol em até um quinto do tempo entre o nascer e o pôr do sol, no ano indicado, pelo ERA5. O modelo costuma contar sol a mais, então o número real tende a ser maior; serve para comparar as cidades.',
    bruto('diasEncobertos')),
  ind('altitude', 'Altitude', 'natureza', 'info', 'm', 0, 'Altitude do ponto da sede do município no modelo de relevo Copernicus (90 m).', bruto('altitude')),
  ind('mar', 'Distância do litoral', 'natureza', 'info', 'km', 0,
    'Distância em linha reta da sede até a linha de costa do Natural Earth. Lagoas e baías abertas para o mar contam como litoral (Porto Alegre fica perto pela Lagoa dos Patos e o Guaíba; Belém, pela baía).',
    bruto('marKm')),

  // ------------------------------------------------ região e conexões
  ind('aeroporto', 'Aeroporto com voos', 'regiao', 'menor', 'km', 0,
    'Distância em linha reta até o aeroporto mais perto com voo regular (pelo menos dois por semana nos últimos 12 meses), a qualquer distância. Até 30 km conta como igual. Os três itens de avião (aeroporto, destinos e passagem) contam juntos como um só, um terço cada: sem isso, morar ao lado de uma metrópole contava quatro vezes.',
    bruto('aeroportoKm'), 30, 1 / 3),
  comPorta(ind('destinos', 'Destinos com voo direto', 'regiao', 'maior', 'cidades', 0,
    'Cidades com voo direto pelo menos uma vez por semana, saindo do aeroporto de referência: o de mais voos a até 60 km (perto de uma hora de estrada). Sem nenhum a essa distância, vale o mais perto, e a nota cai com a distância até zerar em 120 km: mais longe, a cidade não tem aeroporto e o item vale zero. Os três itens de avião (aeroporto, destinos e passagem) contam juntos como um só, um terço cada: sem isso, morar ao lado de uma metrópole contava quatro vezes.',
    bruto('destinosDiretos'), undefined, 1 / 3), portaAeroporto),
  comPorta(ind('passagem', 'Passagem para os grandes centros', 'regiao', 'menor', 'R$', 0,
    'Preço médio das passagens vendidas nos últimos 6 meses saindo do aeroporto de referência (o de mais voos a até 60 km; sem nenhum, o mais perto, e a nota cai com a distância até zerar em 120 km) para São Paulo, Rio ou Brasília (ida, com ou sem conexão), pesado pelos assentos. Sem informação quando o aeroporto vendeu poucas; sem aeroporto a até 120 km, vale zero. Os três itens de avião (aeroporto, destinos e passagem) contam juntos como um só, um terço cada: sem isso, morar ao lado de uma metrópole contava quatro vezes.',
    bruto('passagemCentros'), undefined, 1 / 3), portaAeroporto),
  { ...ind('metropole', 'Metrópole mais perto', 'regiao', 'menor', 'km', 0,
    'Distância em linha reta até a metrópole mais perto pelo REGIC do IBGE (São Paulo, Rio, Brasília, as capitais maiores e Campinas): onde estão os serviços raros, as sedes e os hospitais de referência. Até 100 km conta como igual. Na cidade colada numa metrópole, fica fora da conta: ela não fica perto da metrópole, faz parte dela.',
    bruto('metropoleKm'), 100), fora: foraDaMetropole },
  ind('gente', 'Gente a até 150 km', 'regiao', 'info', 'mi hab.', 1,
    'Moradores dos outros municípios com a sede a até 150 km (cerca de duas horas de estrada), sem contar a própria cidade. Fica fora da nota: põe no topo o subúrbio colado numa metrópole.',
    bruto('genteEmVolta')),
  ind('voos', 'Voos por semana', 'regiao', 'info', 'voos', 0,
    'Decolagens regulares por semana no aeroporto de referência (o de mais voos a até 60 km), média dos últimos 12 meses.', bruto('voosSemana')),
  ind('aeroportoIntl', 'Aeroporto internacional', 'regiao', 'info', 'km', 0,
    'Distância em linha reta até o aeroporto mais perto com voo internacional regular toda semana.',
    bruto('aeroportoIntlKm')),
  ind('autoestrada', 'Autoestrada', 'regiao', 'info', 'km', 0,
    'Distância em linha reta até a autoestrada mais perto (pista dupla sem cruzamento, como marcada no OpenStreetMap).',
    bruto('autoestradaKm')),
  ind('porto', 'Porto público', 'regiao', 'info', 'km', 0,
    'Distância em linha reta até o porto organizado (público) em operação mais perto, pela ANTAQ.',
    bruto('portoKm')),

  ind('pop', 'População', 'info', 'info', 'hab.', 0, 'Censo 2022.', bruto('pop')),
  ind('idade', 'Idade mediana', 'info', 'info', 'anos', 0, 'Metade da população tem menos que esta idade.', bruto('idadeMediana')),
  { ...ind('jovens', 'Saldo de jovens adultos', 'info', 'info', '%', 0,
    'Quantos moram na cidade com 30 a 39 anos em 2022 diante de quantos tinham de 18 a 27 anos em 2010 (a mesma geração, nos dois Censos). Positivo: chegaram mais do que foram embora; negativo: a cidade perdeu gente dessa idade. Cidade universitária perde parte dos estudantes depois de formados.',
    bruto('jovens')), texto: (v: number) => `${v > 0 ? '+' : ''}${formatar(v, 0)}` },
  ind('envelhecimento', 'Idosos por 100 crianças', 'info', 'info', 'idosos', 0,
    'Pessoas de 65 anos ou mais para cada 100 de até 14 anos (Censo 2022). Mais alto: a cidade vai precisar de mais cuidado, saúde e acessibilidade, e de menos vaga em escola.',
    bruto('envelhecimento')),
];

/** Indicador de distância até um lugar que o usuário marcou (piso de 30 km). */
export function indicadorLugar(l: Lugar): Indicador {
  return ind(`lugar:${l.id}`, `Até ${l.nome}`, 'regiao', 'menor', 'km', 0,
    `Distância em linha reta até ${l.nome}. Até 100 km (cerca de uma hora de estrada) conta como igual.`,
    (c) => ({ v: distanciaKm(c, l), ano: '', fonte: 'Linha reta entre as sedes' }), 100);
}

/** Núcleo do arranjo populacional em que a cidade está colada (Osasco: São Paulo); null se ela é o núcleo ou não tem arranjo. */
export function coladaEm(c: Cidade): string | null {
  return c.arranjo && c.arranjo.nucleo !== c.codigo ? c.arranjo.nome : null;
}

/** Texto de uma hierarquia urbana do REGIC, sem o arranjo populacional. */
export function hierarquia(c: Cidade): string | null {
  const d = c.valores.hierarquia;
  if (!d || typeof d.v !== 'string') return null;
  return d.v.split(' - ')[0].replace(/\s*\(.+\)$/, '');
}

/** O que a cidade não tem (sem aeroporto, sem ônibus urbano, sem UTI), um selo por coisa, com o porquê. */
export function selos(c: Cidade): { selo: string; texto: string }[] {
  const vistos = new Map<string, string>();
  for (const i of INDICADORES) {
    const p = i.porta?.(c);
    if (p?.selo && !vistos.has(p.selo)) vistos.set(p.selo, p.texto);
  }
  return [...vistos].map(([selo, texto]) => ({ selo, texto }));
}

/** Tabela de valores (cidade → indicador → número, e o fator da porta) pronta para a nota. */
export function tabela(cidades: Cidade[], indicadores: Indicador[]) {
  const t: Record<string, Record<string, number | null>> = {};
  for (const c of cidades) {
    t[String(c.codigo)] = {};
    for (const i of indicadores) {
      // o item que não se aplica à cidade fica fora da conta dela (a colada e a metrópole)
      t[String(c.codigo)][i.id] = i.fora?.(c) ? null : (i.valor(c)?.v ?? null);
      // a porta (src/rank/score.ts): o fator da nota de quem não tem a coisa ou a tem longe
      const p = i.porta?.(c);
      if (p) t[String(c.codigo)]['porta:' + i.id] = p.fator;
    }
  }
  return t;
}

/** O valor de um indicador como aparece na tela: o texto próprio dele ou o número com as casas. */
export const mostrar = (i: Pick<Indicador, 'casas' | 'texto'>, v: number) => (i.texto ? i.texto(v) : formatar(v, i.casas));

/** Número no formato brasileiro, com as casas do indicador. */
export function formatar(v: number, casas: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

/** Nomes como ponto forte, para os "quanto menor, melhor". */
const BONS: Record<string, string> = {
  mortinf: 'Baixa mortalidade infantil',
  homicidios: 'Poucos homicídios',
  pm25: 'Ar mais limpo',
  aeroporto: 'Aeroporto perto',
  passagem: 'Passagem barata para os grandes centros',
  metropole: 'Metrópole perto',
  custoCesta: 'Cesta básica mais barata',
  custoAluguel: 'Aluguel mais barato',
  semEsgoto: 'Esgoto em quase todas as casas',
  emFavela: 'Pouca gente em favela',
  semCalcada: 'Calçada em quase todas as ruas',
  semPavimento: 'Rua pavimentada em quase toda a cidade',
  semAgua: 'Água encanada em quase todas as casas',
  casaApertada: 'Poucas casas superlotadas',
  semBueiro: 'Bueiro em quase todas as ruas',
  custoCompra: 'Imóvel mais barato para comprar',
  iptu: 'IPTU mais baixo',
  custoContas: 'Contas da casa mais baratas',
  transito: 'Poucas mortes no trânsito',
  distCentro: 'Moradores perto do centro',
  semcalor2050: 'Pouco calor forte mesmo em 2050',
  semabafado: 'Poucos dias abafados',
  desigualdade: 'Renda menos desigual',
  capag: 'Contas da prefeitura em dia',
  segurancaAgua: 'Água garantida',
  royalties: 'Pouca dependência de petróleo e minério',
};
for (const i of INDICADORES) if (BONS[i.id]) i.bom = BONS[i.id];

/** Nome do indicador quando ele aparece como ponto forte. */
export const nomeBom = (i: Indicador) => i.bom ?? (i.id.startsWith('lugar:') ? `Perto de ${i.nome.replace(/^Até /, '')}` : i.nome);
