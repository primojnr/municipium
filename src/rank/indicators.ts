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

/** Um lugar que importa para o usuário (família, trabalho): entra como distância em Chegar. */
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
  /** nome curto do que falta, para o selo da cidade ("Sem ônibus urbano"); só quando fator é zero */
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
   * a porta: quando a cidade não tem a coisa medida (sem ônibus urbano, sem UTI, sem CAPS), o fator da nota
   * (0 = não tem, o item vale zero; entre 0 e 1 = tem, mas só em parte) e o porquê, para a dica; null se tem
   */
  porta?: (c: Cidade) => Porta | null;
  /** quando o item não se aplica à cidade (a colada não fica perto da metrópole: está dentro dela), o porquê;
   * o número aparece, mas fica fora da conta dela */
  fora?: (c: Cidade) => string | null;
}

/**
 * Grupos só para mostrar (a nota final continua a média das categorias). Desde 2026-12-06, a pedido do dono
 * ("queria que as categorias e os índices fossem ajustados e reposicionados de modo a transmitir realmente uma
 * cidade para as pessoas"), a nota segue o que uma pessoa faz na cidade, e não os temas das fontes (Bolso,
 * Pessoas, Cidade e Lugar, até então): a rua, o básico que a cidade garante e a proteção. Em 2026-12-07, com
 * Pagar no básico, Cuidar-se passou para a proteção (a saúde que cuida de quem adoece), três, quatro e três.
 * Desde 2026-12-08, quatro em cada grupo (ver CATEGORIAS).
 */
export const GRUPOS = [
  { id: 'rua', nome: 'A rua' },
  { id: 'basico', nome: 'O básico' },
  { id: 'protecao', nome: 'Proteção' },
] as const;
export type GrupoId = (typeof GRUPOS)[number]['id'];

/**
 * Cada categoria é uma coisa que a pessoa faz na cidade e responde uma pergunta do tipo "consigo fazer isso aqui,
 * hoje e daqui a 25 anos?".
 *
 * Doze desde 2026-12-08, a pedido do dono ("tá uma mistureira", "tem coisas que estão se perdendo bastante por
 * estar diluídas"). Medido nas 247, com que cada item anda junto: Chegar juntava o trajeto do dia a dia e a ligação
 * com o país, que andam ao contrário (nas pequenas o trabalho é perto e não há ônibus, nas grandes o contrário;
 * trabalho a até 30 minutos contra a pé, bicicleta ou coletivo, -0,75), e a nota dela tinha virado quase só o ponto
 * de ônibus; Estar a salvo juntava a violência e o desastre, que não têm nada a ver (desastre, área de risco e
 * terra baixa quase não mexiam na nota dela, que era quase só homicídios); Morar juntava a casa, a chuva (bueiro),
 * a seca (água) e a internet; Ganhar a vida juntava o trabalho e o caixa da prefeitura. Agora: Circular (o trajeto
 * e a forma da cidade) e Chegar (a cidade ligada ao país: o avião e a internet); Estar a salvo (o perigo de hoje:
 * violência, trânsito, área de risco e água que falta) e Resistir (o que pode dar problema mais adiante: o desastre
 * que já veio, o mar, a chuva que não escoa, a rede que perde água e a crise de caixa; a área de risco e a água
 * passaram para Estar a salvo no mesmo dia, a pedido do dono: "isso já é um problema hoje"); Morar só a casa; Trabalhar só o
 * trabalho. Em Andar, a calçada útil (a sem obstáculo, que já só conta quem tem calçada: em nenhuma das 247 ela
 * passa da parte com calçada) no lugar de sem calçada e calçada sem obstáculo, e a rampa passou a só informar,
 * decisões do dono. O id 'ligacao' é o da nova Chegar: 'chegar' era a antiga, que virou Circular (CATEGORIA_ANTIGA).
 */
export const CATEGORIAS = [
  { id: 'andar', peso: 1, nome: 'Andar', curto: 'Andar', grupo: 'rua', pergunta: 'Dá para andar a pé e de bicicleta, em calçada boa e na sombra?' },
  { id: 'circular', peso: 1, nome: 'Circular', curto: 'Circular', grupo: 'rua', pergunta: 'Chego aonde preciso no dia a dia sem gastar a vida no caminho?' },
  { id: 'encontrar', peso: 1, nome: 'Encontrar', curto: 'Encontrar', grupo: 'rua', pergunta: 'Tenho gente, comércio e o que fazer perto de casa, e a cidade é de todos?' },
  { id: 'ligacao', peso: 1, nome: 'Chegar', curto: 'Chegar', grupo: 'rua', pergunta: 'A cidade está ligada ao resto do país?' },
  { id: 'morar', peso: 1, nome: 'Morar', curto: 'Morar', grupo: 'basico', pergunta: 'Tenho casa digna?' },
  { id: 'pagar', peso: 1, nome: 'Pagar', curto: 'Pagar', grupo: 'basico', pergunta: 'Consigo pagar a casa, as contas e a comida?' },
  { id: 'trabalhar', peso: 1, nome: 'Trabalhar', curto: 'Trabalhar', grupo: 'basico', pergunta: 'Encontro trabalho com carteira, e o que ganho dá para viver?' },
  { id: 'aprender', peso: 1, nome: 'Aprender', curto: 'Aprender', grupo: 'basico', pergunta: 'A escola pública ensina bem, e há vaga para os pequenos?' },
  { id: 'cuidar', peso: 1, nome: 'Cuidar-se', curto: 'Cuidar-se', grupo: 'protecao', pergunta: 'Se eu ficar doente, sou atendido perto e bem?' },
  { id: 'salvo', peso: 1, nome: 'Estar a salvo', curto: 'Estar a salvo', grupo: 'protecao', pergunta: 'Hoje, estou a salvo da violência, do trânsito, da área de risco e da falta d’água?' },
  { id: 'resistir', peso: 1, nome: 'Resistir', curto: 'Resistir', grupo: 'protecao', pergunta: 'Se vier a enchente, a seca, o mar ou uma crise, a cidade aguenta?' },
  { id: 'respirar', peso: 1, nome: 'Respirar', curto: 'Respirar', grupo: 'protecao', pergunta: 'O ar é limpo e úmido o bastante, e o clima deixa viver bem?' },
] as const;
/**
 * Peso de base de cada categoria (o usuário e o questionário multiplicam por cima). Desde 2026-12-14, todas valem 1,
 * a pedido do dono: "não ficar forçando uma nota irreal". Cada pergunta vale o mesmo, e cada categoria pesa na nota
 * o quanto as cidades realmente diferem nela; se uma categoria fala pouco, o caminho é medir mais coisa nela, e não
 * inflar o peso. De 2026-12-06 a 2026-12-14 os pesos corrigiam isso: Encontrar 1,5 (os itens variam pouco, e com 1
 * quase não falavam), Chegar 0,5 (com 1, o avião pesava o dobro, e estar perto de cidade grande não devia ser mérito;
 * o dono mudou de ideia: "faz sentido que tenha seus méritos ter conexões"), Morar 0,75 (já é a que mais separa as
 * cidades), Trabalhar 0,75 (a que mais anda com a renda) e Respirar 0,75 (o clima é geografia). Com todas em 1, as
 * cidades andam 20 posições em média; Morar responde por um quarto do que separa as cidades, Andar por 16%, Chegar
 * por 15% e Encontrar por 9%, e a ligação da nota com a renda quase não muda (0,75 para 0,76).
 */
export const PESO_CATEGORIA: Record<string, number> = Object.fromEntries(CATEGORIAS.map((k) => [k.id, k.peso]));
/** 'info' = Para saber (o que não é de nenhuma categoria: população, idade) */
export type CategoriaId = (typeof CATEGORIAS)[number]['id'] | 'info';

/** Indicadores que mudaram de id: o peso e o liga/desliga guardados no navegador passam para o novo. */
export const INDICADOR_ANTIGO: Record<string, string> = {
  esgoto: 'semEsgoto', forafavela: 'emFavela', aguaRede: 'semAgua', semaperto: 'casaApertada', bueiro: 'semBueiro', ruaCompleta: 'semCalcada',
};

/**
 * Ids de categoria antigos para os novos, para pesos guardados no navegador. Só passa o que virou uma categoria
 * só; o que se dividiu (Custo de vida, Dia a dia, Região e conexões) ou saiu da nota vira null: o peso é esquecido.
 * Quem respondeu o questionário tem os pesos refeitos pelas respostas (src/ui/compare.ts).
 */
export const CATEGORIA_ANTIGA: Record<string, CategoriaId | null> = {
  // as doze de 2026-12-08: a antiga Chegar era quase toda o trajeto, que virou Circular
  chegar: 'circular',
  ganhar: 'trabalhar',
  trabalho: 'trabalhar',
  educacao: 'aprender',
  saude: 'cuidar',
  seguranca: 'salvo',
  moradia: 'morar',
  cultura: 'encontrar',
  natureza: 'respirar',
  conhecimento: 'aprender',
  vida: 'encontrar',
  clima: 'respirar',
  custo: 'pagar',
  diaadia: null,
  regiao: null,
  acesso: null,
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

/** Aluguel e compra são as duas formas de pagar a casa, o maior gasto da família: um item inteiro cada. */
/** De onde vem o preço da casa (desde 2026-12-07; antes, só o FipeZAP, em 35 cidades no aluguel e 50 na compra). */
const PRECO_CASA = 'Onde o índice FipeZAP mede, é o dele; nas outras, é a mediana do metro quadrado de até 60 apartamentos anunciados no Chaves na Mão, corrigida pela diferença para o FipeZAP nas cidades que os dois medem. É o preço pedido nos anúncios, não o de contratos antigos. Nas cidades com poucos anúncios (mais no Norte e no Nordeste e nas pequenas do interior) não há preço.';
/** A parte barata e a parte cara do metro quadrado, que só informam. */
const PARTE_CASA = 'Pelos anúncios de apartamentos do Chaves na Mão, corrigidos pela diferença para o FipeZAP. Não é um bairro: é a parte dos anúncios, onde quer que estejam. Só onde o preço vem do Chaves na Mão e há 40 anúncios ou mais; onde o preço é o do FipeZAP, o quarto do Chaves pode sair abaixo da mediana do índice, e os dois se contradiriam.';
const MORAR_JUNTOS = 'Aluguel e compra são as duas formas de pagar a casa, o maior gasto da família: cada um vale um item inteiro, e juntos pesam o dobro das contas da casa, do IPTU ou da cesta.';
/** A segurança da água e as perdas na rede respondem a mesma pergunta (a água falta?) e dividem um peso só. */
/** Os dois IDEB do fundamental medem a mesma escola, e por isso dividem um peso só. */
const FUNDAMENTAL_JUNTO = 'Os dois IDEB do fundamental contam juntos como um item só, metade cada.';

/**
 * A área de risco só onde houve mapa: o IBGE e o Cemaden mapearam 872 municípios em 2010, e o que ficou fora vem
 * como zero com o aviso "Sem área de risco mapeada" (tools/dados/baixar.mjs). Zero ali é "não sei", não "não tem".
 */
const riscoMapeado = (c: Cidade): Dado | null => {
  const r = n(c, 'risco');
  return r && r.obs !== 'Sem área de risco mapeada' ? r : null;
};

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
 * informação e fora da conta; a cidade sem ônibus urbano ou sem UTI não tem a coisa, e isso pesa: os itens que
 * dependem dela valem zero, e a tela mostra um selo. Quem tem a coisa e a tem mal (ônibus com ponto em 2% das
 * ruas) continua medido pelo número. O aeroporto foi porta até 2026-12-07 (zerava tudo a partir de 120 km em
 * linha reta); agora conta o tempo até um voo, que cai aos poucos e nunca zera.
 *
 * Desde 2026-12-14 nenhum item usa a porta (o campo `porta` do indicador, que score.ts continua lendo): o ponto
 * de ônibus e o CAPS saíram da nota, e a UTI virou a UTI ao alcance, em que a cidade sem leito a até duas horas
 * de estrada já vale zero pelo próprio número. Para pôr uma porta num item: `{ ...ind(...), porta: (c) => ... }`.
 */
/** A cidade colada: do arranjo populacional do IBGE, sem ser o núcleo dele (Osasco, Canoas, Contagem). */
export const colada = (c: Cidade) => !!c.arranjo && c.arranjo.nucleo !== c.codigo;

/**
 * Os itens injustos por natureza (2026-12-14, a pedido do dono: "quais informações podem ser injustas… para não
 * favorecer cidades muito específicas"): os que dependem do tamanho, da idade ou da região da cidade, e não de ela
 * estar preparada para quem mora. Saíram da nota e só informam; três foram trocados por medidas justas (UTI ao
 * alcance, criança alfabetizada, tem perto de casa).
 */
const INJUSTO = 'Fica fora da nota desde 2026-12-14:';

/** Indicadores que já existem no código mas esperam o dado de quase todas as cidades para entrar. */
export const EM_ESPERA = new Set(['pracaPerto']);
/** Um indicador que espera dado só entra com o número de 90% das cidades. */
const TODAS = (dados as unknown as { cidades: Cidade[] }).cidades;
const pronto = (id: string) => TODAS.filter((c) => c.valores[id]).length >= TODAS.length * 0.9;
const PRACAS_PRONTAS = pronto('pracaPerto');

export const INDICADORES: Indicador[] = [
  // ================================================ A RUA
  // ------------------------------------------------ andar, a rua de quem anda
  // a calçada útil (desde 2026-12-08, a pedido do dono) junta a sem calçada e a calçada sem obstáculo: a sem
  // obstáculo já só conta quem tem calçada, e a rua sem calçada entra nela como falta
  ind('calcadaLivre', 'Calçada útil', 'andar', 'maior', '%', 1,
    'Domicílios urbanos em rua com calçada e sem obstáculo nela (degrau, buraco, poste, rampa de garagem, entulho), pelo entorno do Censo 2022: a calçada em que dá para andar, empurrar um carrinho ou ir de cadeira de rodas. A rua sem calçada nenhuma conta como falta aqui também; a parte sem calçada está em Para saber.',
    bruto('calcadaLivre')),
  ind('ciclovia', 'Ciclovia ou ciclofaixa na rua', 'andar', 'maior', '%', 1,
    'Domicílios urbanos em rua com via sinalizada para bicicleta (Censo 2022, entorno).',
    bruto('ciclovia')),
  ind('arvores', 'Rua com árvores de verdade', 'andar', 'maior', '%', 1,
    'Domicílios urbanos em rua com 3 árvores ou mais na face da quadra (Censo 2022, entorno): sombra que dá para andar embaixo, e não uma árvore solta.',
    bruto('arvores3')),
  ind('semPavimento', 'Sem pavimento', 'andar', 'menor', '%', 1,
    'Domicílios urbanos em rua sem pavimentação (Censo 2022, entorno dos domicílios). Até 2% conta como igual.', complemento('pavimentada'), 2),
  // desde 2026-12-14, a pedido do dono: em Juiz de Fora a ladeira é "um dos grandes impedimentos" de andar e pedalar.
  // A inclinação mediana (e não a parte no plano nem a subida até o centro) foi escolha dele; ver tools/dados/ladeira.mjs
  ind('ladeira', 'Ladeira', 'andar', 'menor', '%', 1,
    'Inclinação do chão onde mora gente, pela mediana dos moradores: metade vive em chão mais inclinado que isso. É por ali que passam as ruas, e onde a cidade é ladeira, ir a pé, de bicicleta, de cadeira de rodas ou empurrando um carrinho é subir e descer. Para comparar: a norma de acessibilidade (NBR 9050) aceita rampa de até 8,33%. Medida em cada quadrado de 200 m da grade do Censo 2022 onde mora gente, pelo FABDEM (o relevo de 30 m sem os prédios e as árvores): é a inclinação do terreno, e a rua que sobe na diagonal sai mais suave que ele. Até 3% conta como igual. A parte dos moradores em chão quase plano está em Para saber.',
    bruto('ladeira'), 3),
  // só informam
  ind('semCalcada', 'Sem calçada', 'andar', 'info', '%', 1,
    'Domicílios urbanos em rua sem calçada ou passeio (Censo 2022, entorno dos domicílios): servidões, ruas de terra, loteamentos sem acabamento. Na nota, entra na calçada útil.',
    complemento('calcada'), 5),
  // a rampa saiu da nota em 2026-12-08, a pedido do dono: anda junto com a calçada útil (0,68)
  ind('rampa', 'Rampa para cadeirante', 'andar', 'info', '%', 1,
    'Domicílios urbanos em rua com rampa para cadeirante na calçada (Censo 2022, entorno): a cidade para quem anda devagar, de cadeira, de muleta ou com criança pequena. Fica fora da nota: anda junto com a calçada útil, que já conta a calçada em que dá para ir de cadeira de rodas.',
    bruto('rampa')),
  ind('ruaCompleta', 'Rua completa', 'andar', 'info', '%', 1,
    'Média de três partes dos domicílios urbanos: em rua pavimentada, com iluminação pública e com calçada (Censo 2022, entorno dos domicílios). Na nota entram a calçada útil e a falta de pavimento; a iluminação passa de 94% em todas e não separa ninguém.',
    bruto('ruaCompleta')),
  ind('arborizacao', 'Ruas com alguma árvore', 'andar', 'info', '%', 1,
    'Domicílios em vias com pelo menos uma árvore. Na nota conta a rua com 3 árvores ou mais.', bruto('arborizacao')),
  ind('chaoPlano', 'Mora em chão plano', 'andar', 'info', '%', 0,
    'Parte dos moradores em quadrado de 200 m da grade do Censo 2022 com o chão a até 5% de inclinação, pelo FABDEM: a rampa que a bicicleta e o carrinho sobem sem sofrer. Na nota conta a inclinação mediana (Ladeira).',
    bruto('chaoPlano')),
  // ------------------------------------------------ circular, o trajeto e a forma da cidade
  ind('ate30', 'Trabalho a até 30 minutos', 'circular', 'maior', '%', 1,
    'Parte de quem sai de casa para trabalhar que chega em até meia hora, por qualquer meio.', bruto('ate30min')),
  ind('cidadeContinua', 'Mora na cidade contínua', 'circular', 'maior', '%', 0,
    'Parte dos moradores que mora na mancha densa e contínua em volta da sede (quadrados de 200 m com 1.500 hab/km² ou mais, ligados entre si) pela grade do Censo 2022. Baixa quando a cidade é feita de bairros soltos, longe uns dos outros.',
    bruto('cidadeContinua')),
  ind('coletivoAtivo', 'A pé, de bicicleta ou coletivo', 'circular', 'maior', '%', 1,
    'Parte de quem sai de casa para trabalhar que vai a pé, de bicicleta, de ônibus, BRT, trem ou metrô: a cidade que não depende do carro. Sozinho seria ambíguo (alto também onde muita gente não tem carro e anda longe); por isso conta junto com o trabalho a até 30 minutos, que pesa contra o trajeto longo.',
    bruto('coletivoAtivo')),
  // só informam
  ind('distCentro', 'Distância até o centro', 'circular', 'info', 'km', 1,
    `Metade dos moradores mora a até esta distância da sede do município, em linha reta, pelos quadrados de 200 m da grade do Censo 2022. ${INJUSTO} cresce com o tamanho da cidade (mediana de 1,3 km nas de menos de 30 mil moradores, 7,2 km nas de mais de 1 milhão), e a cidade grande tem subcentros: quem mora longe da sede não precisa ir até ela. O que a pessoa sente está no tempo até o trabalho.`,
    bruto('distCentro')),
  ind('trabalhaAqui', 'Trabalha na própria cidade', 'circular', 'info', '%', 1,
    `Parte de quem trabalha que trabalha no próprio município. Baixa na cidade dormitório, de onde muita gente sai todo dia para trabalhar na vizinha. ${INJUSTO} depende do tamanho do município e de onde passa a divisa (Brasília, um município do tamanho de uma região, sai com quase todos), e não do trajeto, que está no tempo até o trabalho.`,
    complemento('outroMunicipio')),
  ind('pontoOnibus', 'Ponto de ônibus na rua', 'circular', 'info', '%', 1,
    `Domicílios urbanos com ponto de ônibus ou van na própria rua (Censo 2022, entorno). ${INJUSTO} a cidade pequena, em que tudo fica perto e se anda a pé, não precisa de ônibus urbano (362 das 956 não têm), e a nota a punia por isso. Quem vai de ônibus, a pé ou de bicicleta conta em "A pé, de bicicleta ou coletivo".`,
    bruto('pontoOnibus')),
  ind('perto', 'Trabalho a até 1 hora', 'circular', 'info', '%', 1,
    'Parte de quem sai de casa para trabalhar que chega em até uma hora.', complemento('longe')),
  ind('carro', 'Vai de carro', 'circular', 'info', '%', 1, 'Parte de quem sai de casa para trabalhar que vai de automóvel.', bruto('carro')),
  // ------------------------------------------------ chegar, a cidade ligada ao país: o avião e a internet
  // desde 2026-12-08, cada um um item inteiro (até então, o tempo e a passagem dividiam um peso dentro da antiga Chegar)
  ind('tempoVoo', 'Tempo até um voo', 'ligacao', 'menor', 'h', 1,
    `Horas de estrada de carro, sem trânsito, até o aeroporto que dá o menor tempo até um voo (OSRM, sobre o mapa do OpenStreetMap). Até 1 hora conta como igual, e a nota cai aos poucos: 2 horas valem metade, 4 horas um quarto. O aeroporto com voo em menos de 7 dias por semana conta como mais longe, na proporção: com voo em metade dos dias, vale o dobro do tempo.`,
    bruto('tempoVoo'), 1),
  // a internet rápida (em Morar até 2026-12-08): a cidade ligada ao mundo, para trabalhar e estudar de longe
  ind('internetRapida', 'Internet rápida em casa', 'ligacao', 'maior', '%', 1,
    'Acessos de banda larga fixa residenciais de 100 Mbps ou mais (Anatel, mês mais recente) para cada 100 domicílios do Censo 2022, até 100. É o que permite trabalhar ou estudar de casa, e liga ao mundo a cidade longe dos grandes centros.',
    bruto('internetRapida')),
  // só informam
  ind('passagem', 'Passagem para os grandes centros', 'ligacao', 'info', 'R$', 0,
    `Preço médio das passagens vendidas nos últimos 6 meses para São Paulo, Rio ou Brasília (ida, com ou sem conexão), pesado pelos assentos, saindo do aeroporto do tempo até um voo. Sem informação quando o aeroporto vendeu poucas. ${INJUSTO} mede a distância até São Paulo, o Rio e Brasília, e não o acesso ao avião, que conta no tempo até um voo.`,
    bruto('passagemCentros')),
  // a metrópole saiu da nota em 2026-12-06, a pedido do dono: estar perto dela não diz se a cidade está preparada
  // para quem mora; a ligação com o resto do país fica no avião
  ind('metropole', 'Metrópole mais perto', 'ligacao', 'info', 'km', 0,
    'Distância em linha reta até a metrópole mais perto pelo REGIC do IBGE (São Paulo, Rio, Brasília, as capitais maiores e Campinas): onde estão os serviços raros, as sedes e os hospitais de referência. Na cidade colada numa metrópole, é zero: ela faz parte dela. Fica fora da nota: estar perto de uma metrópole não diz se a cidade está preparada para quem mora.',
    bruto('metropoleKm')),
  ind('gente', 'Gente a até 150 km', 'ligacao', 'info', 'mi hab.', 1,
    'Moradores dos outros municípios com a sede a até 150 km (cerca de duas horas de estrada), sem contar a própria cidade. Fica fora da nota: põe no topo o subúrbio colado numa metrópole.',
    bruto('genteEmVolta')),
  ind('destinos', 'Destinos com voo direto', 'ligacao', 'info', 'cidades', 0,
    'Cidades com voo direto pelo menos uma vez por semana, saindo do aeroporto do tempo até um voo. Fica fora da nota desde 2026-12-07: mede o tamanho do aeroporto, e não o acesso (de um aeroporto com voo todo dia, chega-se ao país inteiro com uma conexão).',
    bruto('destinosDiretos')),
  ind('aeroporto', 'Aeroporto com voos', 'ligacao', 'info', 'km', 0,
    'Distância em linha reta até o aeroporto mais perto com voo regular (pelo menos dois por semana nos últimos 12 meses). Na nota conta o tempo até um voo, pela estrada.',
    bruto('aeroportoKm')),
  ind('voos', 'Voos por semana', 'ligacao', 'info', 'voos', 0,
    'Decolagens regulares por semana no aeroporto do tempo até um voo, média dos últimos 12 meses.', bruto('voosSemana')),
  ind('aeroportoIntl', 'Aeroporto internacional', 'ligacao', 'info', 'km', 0,
    'Distância em linha reta até o aeroporto mais perto com voo internacional regular toda semana.',
    bruto('aeroportoIntlKm')),
  ind('autoestrada', 'Autoestrada', 'ligacao', 'info', 'km', 0,
    'Distância em linha reta até a autoestrada mais perto (pista dupla sem cruzamento, como marcada no OpenStreetMap).',
    bruto('autoestradaKm')),
  ind('porto', 'Porto público', 'ligacao', 'info', 'km', 0,
    'Distância em linha reta até o porto organizado (público) em operação mais perto, pela ANTAQ.',
    bruto('portoKm')),
  ind('internet', 'Internet em casa', 'ligacao', 'info', '%', 1, 'Domicílios com conexão à internet.', bruto('internet')),
  ind('custoGasolina', 'Gasolina, 40 litros', 'pagar', 'info', 'R$/mês', 0,
    'Quarenta litros de gasolina comum por mês (perto de 400 km de carro), no preço médio dos postos que a ANP pesquisou. Fica fora da nota: o preço é quase igual no país e premiaria a vida de carro.',
    emReais('gasolina', 40)),
  ind('precoGasolina', 'Gasolina, litro', 'pagar', 'info', 'R$/L', 2, 'Gasolina comum, preço médio na bomba (ANP).', bruto('gasolina')),
  ind('precoEtanol', 'Etanol, litro', 'pagar', 'info', 'R$/L', 2, 'Etanol hidratado, preço médio na bomba (ANP).', bruto('etanol')),
  // ------------------------------------------------ encontrar, a vida em comum
  ind('encontro', 'Restaurantes, bares e cafés', 'encontrar', 'maior', 'por 10 mil pessoas', 1,
    'Empresas de restaurantes, bares, lanchonetes e cafés registradas no município (CNAE 56.11) por 10 mil pessoas que moram ou trabalham na cidade: os restaurantes de um polo de escritórios servem a quem vem trabalhar, não só a quem mora. Na cidade colada em outras (arranjo populacional do IBGE, como Osasco e São Paulo), conta a mancha urbana inteira: quem mora numa usa o que há na vizinha. Anda com a renda e o turismo; ambulantes e informais ficam de fora.',
    bruto('encontro')),
  ind('cultura', 'Empresas de cultura', 'encontrar', 'maior', 'por 10 mil pessoas', 2,
    'Empresas e organizações de cultura registradas no município (teatros, espetáculos e criação artística, bibliotecas, museus e cinemas) por 10 mil pessoas que moram ou trabalham na cidade: assim um polo de escritórios, cheio de gente de fora durante o dia, não parece ter cultura de sobra para quem mora. Na cidade colada em outras (arranjo populacional do IBGE, como Osasco e São Paulo), conta a mancha urbana inteira: quem mora numa usa o que há na vizinha.',
    bruto('cultura')),
  ind('artes', 'Gente em arte, cultura, esporte e lazer', 'encontrar', 'maior', '%', 1,
    'Parte de quem trabalha que trabalha em arte, cultura, esporte e recreação, com ou sem carteira (Censo 2022): teatros, shows, museus, clubes, academias, estádios. Mede o tamanho do que acontece: um estádio grande ou um teatro cheio empregam mais gente que um campinho de bairro.',
    bruto('artes')),
  // tem perto de casa (desde 2026-12-14, a pedido do dono, no lugar da gente e do comércio perto de casa): se há
  // escola, saúde e comércio a uma caminhada, e não quantos. Contar quantos lugares e quanta gente há perto punha a
  // cidade grande na frente só pelo tamanho (de 24 a 94 pontos entre as de menos de 30 mil moradores e as de mais de
  // 1 milhão); pela presença, a mediana vai de 55% a 80%
  ind('temPerto', 'Tem perto de casa', 'encontrar', 'maior', '%', 0,
    'Parte dos moradores com escola, serviço de saúde (posto, clínica ou consultório) e pelo menos 5 lugares de comércio ou serviço a até 500 m de casa (uns 6 a 7 minutos a pé), contando também o que fica do outro lado da divisa. Sai do cadastro de endereços do Censo 2022 (CNEFE), que traz cada endereço com a coordenada e o tipo, e da grade do Censo. Conta se tem, e não quantos: o bairro onde se resolve a vida a pé, seja numa cidade pequena e compacta, seja numa grande.',
    bruto('temPerto')),
  // a densidade e o comércio perto de casa entraram em 2026-12-07, a pedido do dono (a nota punha no topo cidades
  // pequenas e espalhadas, "quase como se fosse um condomínio"), e saíram em 2026-12-14, trocados pelo tem perto
  ind('gentePerto', 'Gente perto de casa', 'encontrar', 'info', 'hab/km²', 0,
    `Quanta gente mora a até 500 m de casa (uns 6 a 7 minutos a pé), por km², na média dos moradores: a densidade que a pessoa sente no bairro, contando também quem mora do outro lado da divisa. Sai da grade do Censo 2022 (quadrados de 200 m). ${INJUSTO} cresce com o tamanho da cidade; na nota conta o tem perto de casa.`,
    bruto('gentePerto')),
  ind('comercioPerto', 'Comércio e serviços perto de casa', 'encontrar', 'info', 'lugares', 0,
    `Quantos lugares que não são casa (lojas, bares, escritórios, oficinas, escolas, postos de saúde, igrejas) ficam a até 500 m de casa (uns 6 a 7 minutos a pé), na média dos moradores, contando também os do outro lado da divisa. Sai do cadastro de endereços do Censo 2022 (CNEFE), que traz cada endereço com a coordenada e o tipo. É a mistura de usos: o bairro onde se resolve a vida a pé e a rua tem movimento o dia todo, e não só a casa. Conta o endereço, não o tamanho: um prédio de salas comerciais vale um. ${INJUSTO} cresce com o tamanho da cidade; na nota conta o tem perto de casa.`,
    bruto('comercioPerto')),
  // a desigualdade estava em Trabalho e renda até 2026-12-05; mudou a pedido do dono: é sobre a vida em comum
  ind('desigualdade', 'Desigualdade de renda', 'encontrar', 'menor', 'Gini', 2,
    'Índice de Gini da renda por pessoa da casa: 0 seria todos com a mesma renda, 1 um só com tudo. Estimado pelas faixas de renda do Censo 2022 (o IBGE só publica o Gini dos estados; a mesma conta, feita com os estados, acerta o oficial com diferença de até 0,015). Mede se a renda da cidade chega a todos ou fica com uma parte: cidade muito desigual se divide em bairros que não se encontram.',
    bruto('gini')),
  ...(PRACAS_PRONTAS ? [ind('pracaPerto', 'Praça perto de casa', 'encontrar', 'maior', '%', 0,
    'Parte dos moradores a até 500 m em linha reta (uns 7 a 10 minutos a pé) de uma praça, um parque ou um parquinho público, pelo mapa do OpenStreetMap e a grade do Censo 2022. É onde a vida do bairro acontece sem gastar. O OpenStreetMap é desenhado por voluntários: praça que falta no mapa falta no número.',
    bruto('pracaPerto'))] : []),
  // só informam
  ind('equipCultura', 'Equipamentos culturais públicos', 'encontrar', 'info', 'por 100 mil', 2,
    'Bibliotecas públicas, museus, teatros ou salas de espetáculo e centros culturais mantidos pela prefeitura, por 100 mil habitantes, contados pela própria prefeitura na MUNIC 2021 do IBGE: o que é de todos, sem precisar pagar. Fica fora da nota: conta unidades, e uma biblioteca de bairro vale o mesmo que o Theatro Municipal; nas capitais, muito do que há é do estado, da União ou particular.',
    bruto('equipCultura')),
  ind('equipEsporte', 'Estádios e ginásios públicos', 'encontrar', 'info', 'por 100 mil', 2,
    'Estádios e ginásios poliesportivos mantidos pela prefeitura, por 100 mil habitantes (MUNIC 2021). Fica fora da nota: um campinho de bairro conta o mesmo que o Maracanã, que nem é da prefeitura.', bruto('equipEsporte')),
  ind('associacoes', 'Associações e clubes', 'encontrar', 'info', 'por 10 mil pessoas', 1,
    'Associações de moradores, de defesa de direitos, de cultura e arte e clubes sociais e esportivos registrados no município, por 10 mil pessoas que moram ou trabalham na cidade (Cadastro Central de Empresas). Sem as religiosas, políticas, sindicais e patronais. Fica fora da nota: as capitais saem na frente porque sediam as entidades do estado e do país.',
    bruto('associacoes')),
  ind('comparecimento', 'Comparecimento às urnas', 'encontrar', 'info', '%', 1,
    'Eleitores que votaram no 1º turno da eleição municipal de 2024. Mistura envolvimento com a cidade, voto obrigatório e título não transferido; é mais alto nas cidades mais pobres, e por isso fica fora da nota.',
    bruto('comparecimento')),
  // turismo: sai da nota e vira o aviso de cidade turística na tela da cidade
  ind('visitas', 'Visitantes do Brasil', 'encontrar', 'info', 'por hab.', 2,
    'Visitas de turistas brasileiros por ano para cada morador, pela estimativa do Ministério do Turismo usada no Mapa do Turismo Brasileiro. Para quem mora, muito turismo é também preço de visitante e temporada cheia.',
    bruto('visitasNacionais')),
  ind('turistasEstrangeiros', 'Visitantes estrangeiros', 'encontrar', 'info', 'por mil hab.', 0,
    'Visitas de turistas estrangeiros por ano para cada mil moradores, pela estimativa do Ministério do Turismo.',
    bruto('visitasEstrangeiras')),
  ind('hospedagem', 'Empregos em hospedagem', 'encontrar', 'info', 'por 10 mil hab.', 1,
    'Empregos formais em hotéis, pousadas e similares para cada 10 mil moradores, pelo Mapa do Turismo Brasileiro.',
    bruto('empregosHospedagem')),
  ind('estrangeiros', 'Moradores vindos do exterior', 'encontrar', 'info', 'por 100 mil', 0,
    'Pessoas que moravam fora do Brasil cinco anos antes do Censo, por 100 mil habitantes.', bruto('estrangeiros')),

  // ================================================ O BÁSICO GARANTIDO
  // ------------------------------------------------ morar, a casa (a internet foi para Chegar, o bueiro e a água para Resistir)
  // a casa (e a rua, em Andar) mede o que falta, não o que existe (desde 2026-12-05, a pedido do dono): quase
  // todas passam de 90% em água e pavimento, e "valor ÷ referência" dava 900 a quem tinha 90% e 1000 a quem tinha
  // 97%; contando a parte de fora, como nos homicídios, 23% sem calçada pesa de verdade contra 6%. O piso é o
  // nível a partir do qual a cidade já é ótima.
  ind('semEsgoto', 'Sem esgoto adequado', 'morar', 'menor', '%', 1,
    'Domicílios que não estão ligados à rede de esgoto nem têm fossa séptica: usam fossa rudimentar (buraco), vala, rio ou não têm banheiro (Censo 2022). A fossa séptica conta como adequada, como no Plano Nacional de Saneamento; o tipo de fossa é o que o morador declara. Até 5% conta como igual.', complemento('esgoto'), 5),
  ind('semAgua', 'Sem água encanada', 'morar', 'menor', '%', 1,
    'Domicílios sem água encanada até dentro de casa, da rede geral, de poço ou de nascente. Até 1% conta como igual.', complemento('aguaRede'), 1),
  ind('casaApertada', 'Casa apertada', 'morar', 'menor', '%', 1,
    'Domicílios com mais de três moradores por quarto de dormir: a casa superlotada. Até 2% conta como igual.', bruto('apertados'), 2),
  // só informam
  ind('emFavela', 'Em favela', 'morar', 'info', '%', 1,
    `Parte da população que mora em favela ou comunidade urbana, como o IBGE delimita (Censo 2022). ${INJUSTO} o IBGE só delimita favela em cidade grande (zero em 239 das 249 de menos de 30 mil moradores), e a casa precária da cidade pequena ficava de fora. O que falta na casa conta no esgoto, na água encanada e na casa apertada, em toda cidade.`,
    bruto('favela')),
  ind('lixo', 'Lixo coletado', 'morar', 'info', '%', 1,
    'Domicílios com lixo coletado por serviço de limpeza, na porta ou em caçamba.', bruto('lixoColetado')),
  ind('apartamentos', 'Moram em apartamento', 'morar', 'info', '%', 1, 'Domicílios que são apartamentos.', bruto('apartamentos')),
  ind('alugados', 'Casas alugadas', 'morar', 'info', '%', 1, 'Domicílios alugados.', bruto('alugados')),
  // ------------------------------------------------ pagar, quanto custa viver na cidade
  // categoria própria desde 2026-12-07, a pedido do dono: dentro de Morar, com 11 itens, o custo se diluía
  // (cada item valia 1% da nota) e o preço da casa de Santos sumia entre o esgoto e a água
  ind('custoAluguel', 'Aluguel de 50 m²', 'pagar', 'menor', 'R$/mês', 0,
    `O preço do metro quadrado anunciado para alugar vezes 50 m². ${PRECO_CASA} ${MORAR_JUNTOS}`,
    emReais('aluguelM2', 50)),
  ind('custoCompra', 'Comprar 50 m²', 'pagar', 'menor', 'R$ mil', 0,
    `O preço do metro quadrado anunciado para vender vezes 50 m²: o preço de um apartamento ou casa pequena. ${PRECO_CASA} ${MORAR_JUNTOS}`,
    compra50),
  ind('custoContas', 'Contas da casa', 'pagar', 'menor', 'R$/mês', 0,
    'A conta de um mês de uma casa média: 150 kWh de luz (tarifa residencial da distribuidora, sem impostos e sem bandeira), 10 m³ de água (tarifa média de quem atende a cidade, sem esgoto) e um botijão de 13 kg (preço médio da ANP). Só quando há os três preços.',
    contasDaCasa),
  ind('custoCesta', 'Cesta básica', 'pagar', 'menor', 'R$/mês', 0,
    'Uma cesta básica do mês (a ração essencial de um adulto que o DIEESE pesquisa). O DIEESE só pesquisa as capitais.',
    emReais('cesta', 1)),
  // só informam
  ind('iptu', 'IPTU por habitante', 'pagar', 'info', 'R$/ano', 0,
    `O que a prefeitura arrecadou de IPTU no ano, dividido pela população (Tesouro Nacional, SICONFI). Não é o carnê de uma família: inclui lojas, empresas e terrenos, e a cidade que cobra mal parece barata. ${INJUSTO} anda com a renda da cidade (correlação de postos de 0,78 com a renda mediana: a cidade rica arrecada mais por habitante, e a que cobra mal parece barata), e não com o preço de morar nela.`,
    bruto('iptu')),
  ind('precoAluguel', 'Aluguel, m²', 'pagar', 'info', 'R$/m²', 2, `Preço pedido por metro quadrado nos anúncios de aluguel residencial. ${PRECO_CASA}`, bruto('aluguelM2')),
  ind('aluguelBarato', 'Aluguel barato, m²', 'pagar', 'info', 'R$/m²', 2, `Um quarto dos apartamentos anunciados para alugar custa até este valor por metro quadrado. ${PARTE_CASA}`, bruto('aluguelM2Barata')),
  ind('aluguelCaro', 'Aluguel caro, m²', 'pagar', 'info', 'R$/m²', 2, `Um quarto dos apartamentos anunciados para alugar custa este valor por metro quadrado ou mais. ${PARTE_CASA}`, bruto('aluguelM2Cara')),
  ind('precoCompra', 'Compra, m²', 'pagar', 'info', 'R$/m²', 0, `Preço pedido por metro quadrado nos anúncios de venda residencial. ${PRECO_CASA}`, bruto('compraM2')),
  ind('compraBarata', 'Compra barata, m²', 'pagar', 'info', 'R$/m²', 0, `Um quarto dos apartamentos anunciados para vender custa até este valor por metro quadrado. ${PARTE_CASA}`, bruto('compraM2Barata')),
  ind('compraCara', 'Compra cara, m²', 'pagar', 'info', 'R$/m²', 0, `Um quarto dos apartamentos anunciados para vender custa este valor por metro quadrado ou mais. ${PARTE_CASA}`, bruto('compraM2Cara')),
  ind('precoGas', 'Botijão de 13 kg', 'pagar', 'info', 'R$', 2, 'Gás de cozinha, preço médio na revenda (ANP).', bruto('glp')),
  ind('precoEnergia', 'Luz, kWh', 'pagar', 'info', 'R$/kWh', 2, 'Tarifa residencial da distribuidora, sem impostos (ANEEL).', bruto('energiaKwh')),
  ind('precoAgua', 'Água, m³', 'pagar', 'info', 'R$/m³', 2, 'Tarifa média de água: o que a empresa recebe dos usuários dividido pelo volume faturado (SINISA).', bruto('aguaM3')),
  // ------------------------------------------------ trabalhar (Ganhar a vida até 2026-12-08; as contas da prefeitura foram para Resistir)
  ind('renda', 'Renda mediana do trabalho', 'trabalhar', 'maior', 'R$', 0,
    'Metade de quem trabalha ganha mais que isto por mês, somando todos os trabalhos, formais ou não. A mediana não é puxada pelos salários muito altos.',
    bruto('rendaMediana')),
  ind('formalidade', 'Trabalho com previdência', 'trabalhar', 'maior', '%', 1,
    'Parte de quem trabalha que contribui para a previdência: carteira assinada, servidor, MEI ou autônomo que paga o INSS.',
    bruto('formalidade')),
  ind('nivelOcupacao', 'Adultos trabalhando', 'trabalhar', 'maior', '%', 1,
    'Parte das pessoas de 14 anos ou mais que estavam trabalhando na semana do Censo.', bruto('nivelOcupacao')),
  // só informam
  ind('rendaHoje', 'Renda mediana hoje', 'trabalhar', 'info', 'R$', 0,
    'Renda mediana do trabalho na cidade (Censo 2022) corrigida pelo IPCA até o mês indicado, para comparar com os preços.', bruto('rendaHoje')),
  // o salário formal saiu da nota em 2026-12-05, a pedido do dono: o Cadastro Central de Empresas conta o
  // emprego onde fica a empresa, não onde mora quem trabalha (os escritórios de Alphaville punham Barueri em 6º)
  ind('salario', 'Salário formal', 'trabalhar', 'info', 'sal. mín.', 1,
    'Salário médio mensal dos empregos com carteira e do setor público, em salários mínimos (Cadastro Central de Empresas). Conta o emprego onde fica a empresa, não onde mora quem trabalha: num polo de escritórios entra o salário de quem vem de fora todo dia. Por isso fica fora da nota; a renda de quem mora conta pela renda mediana do Censo.', bruto('salarioSM')),
  ind('salarioR', 'Salário formal em reais', 'trabalhar', 'info', 'R$', 0, 'Salário médio mensal dos trabalhadores formais.', bruto('salarioR')),
  ind('setoresConhecimento', 'Empregos em tecnologia e serviços avançados', 'trabalhar', 'info', '%', 1,
    'Parte de quem trabalha em informação e comunicação, finanças e atividades profissionais, científicas e técnicas: vaga para quem tem formação. Fica fora da nota desde 2026-12-06: mede o lugar da cidade na economia, não a vida de quem mora.',
    bruto('conhecimento')),
  ind('intelectuais', 'Profissões de conhecimento', 'trabalhar', 'info', '%', 1,
    'Parte de quem trabalha em ocupações de nível superior: médicos, engenheiros, professores, programadores, advogados, cientistas.',
    bruto('intelectuais')),
  ind('pibhab', 'PIB por habitante', 'trabalhar', 'info', 'R$ mil', 1,
    'Produto interno bruto do município dividido pela população do Censo 2022. Mede a produção, não a renda de quem mora.',
    (c) => {
      const p = n(c, 'pib'), pop = n(c, 'pop');
      return p && pop ? { v: (p.v as number) / (pop.v as number), ano: p.ano, fonte: p.fonte } : null;
    }),
  ind('populacao2022', 'População de 2022 sobre 2010', 'trabalhar', 'info', '%', 1,
    'Tamanho da população no Censo 2022 em relação ao de 2010. Acima de 100%, a cidade cresceu; abaixo, encolheu. Crescer traz emprego, mas também preço e trânsito.',
    (c) => {
      const a = n(c, 'pop2010'), b = n(c, 'pop');
      return a && b ? { v: ((b.v as number) / (a.v as number)) * 100, ano: '2010–2022', fonte: 'IBGE, Censos' } : null;
    }),
  ind('chegaram', 'Moradores recém-chegados', 'trabalhar', 'info', '%', 1,
    'Parte da população que morava em outro município cinco anos antes do Censo: mostra quanto a cidade atrai gente.',
    bruto('chegaram')),
  ind('emCasa', 'Trabalha em casa', 'trabalhar', 'info', '%', 1,
    'Parte de quem trabalha que trabalha no próprio domicílio (remoto, autônomo ou negócio em casa).', bruto('emCasa')),
  // ------------------------------------------------ aprender
  ind('creche', 'Crianças de 0 a 3 anos na creche', 'aprender', 'maior', '%', 1,
    'Parte das crianças de até 3 anos que frequentavam creche ou escola na data do Censo: se há vaga para os pequenos.',
    bruto('creche')),
  ind('idebIniciais', 'IDEB, 1º ao 5º ano', 'aprender', 'maior', 'de 10', 1,
    `Nota do Índice de Desenvolvimento da Educação Básica nas escolas públicas do município: aprendizado medido na Prova Saeb e aprovação. ${FUNDAMENTAL_JUNTO}`,
    bruto('idebIniciais'), undefined, 1 / 2),
  ind('idebFinais', 'IDEB, 6º ao 9º ano', 'aprender', 'maior', 'de 10', 1,
    `Nota do Índice de Desenvolvimento da Educação Básica nas escolas públicas do município, anos finais do fundamental. ${FUNDAMENTAL_JUNTO}`,
    bruto('idebFinais'), undefined, 1 / 2),
  ind('idebMedio', 'IDEB, ensino médio', 'aprender', 'maior', 'de 10', 1,
    'Índice de Desenvolvimento da Educação Básica do ensino médio da rede pública (estadual, federal e municipal juntas), pelo INEP: junta a nota do SAEB e a aprovação. A maior parte das escolas de ensino médio é do estado, então reflete também a rede estadual.', bruto('idebMedio')),
  // criança alfabetizada (desde 2026-12-14, a pedido do dono, no lugar da alfabetização dos adultos)
  ind('criancaAlfabetizada', 'Criança alfabetizada', 'aprender', 'maior', '%', 0,
    'Parte dos alunos do 2º ano das escolas municipais que sabem ler e escrever como se espera na idade (Indicador Criança Alfabetizada do INEP, pela avaliação de cada estado, ligada ao Saeb). Média dos anos com número, de 2023 a 2025: na cidade pequena, poucas crianças por ano fazem o número pular. É a escola de hoje: a alfabetização dos adultos mede a de décadas atrás.',
    bruto('criancaAlfabetizada')),
  // só informam
  ind('alfabetizacao', 'Alfabetização', 'aprender', 'info', '%', 1,
    `Pessoas de 15 anos ou mais que sabem ler e escrever (Censo 2022). ${INJUSTO} mede a escola de décadas atrás e anda com a idade e a região (os mais velhos do Nordeste estudaram menos); a escola de hoje conta na criança alfabetizada.`,
    bruto('alfabetizacao')),
  ind('superior', 'Adultos com faculdade', 'aprender', 'info', '%', 1,
    'Pessoas de 25 anos ou mais com ensino superior completo (Censo 2022): quanta gente formada mora na cidade. Fica fora da nota desde 2026-12-06: diz quem mora na cidade, não o que ela oferece, e anda junto com a renda.', bruto('superior')),
  ind('stem', 'Formados em exatas e tecnologia', 'aprender', 'info', '%', 1,
    'Entre quem tem faculdade, parte formada em ciências naturais, matemática, computação, engenharia e construção.', bruto('stem')),
  // ================================================ PROTEÇÃO
  // ------------------------------------------------ cuidar-se, a saúde
  ind('aps', 'Posto e saúde da família', 'cuidar', 'maior', '%', 1,
    'Cobertura potencial da atenção primária: quantas pessoas as equipes de saúde da família e de atenção primária do município conseguem atender, sobre a população (Ministério da Saúde). É o atendimento perto de casa.',
    bruto('aps')),
  ind('mortinf', 'Mortalidade infantil', 'cuidar', 'menor', 'por mil', 1,
    'Mortes de menores de 1 ano por mil nascidos vivos: um resultado real do cuidado com a saúde. Até 5 conta como igual.', bruto('mortalidadeInfantil'), 5),
  // a UTI ao alcance (desde 2026-12-14, a pedido do dono, no lugar da UTI do SUS na própria mancha urbana)
  ind('utiAlcance', 'UTI ao alcance', 'cuidar', 'maior', 'por 100 mil', 1,
    'Leitos de UTI do SUS a até duas horas de estrada, por 100 mil pessoas que contam com eles: o socorro grave. Cada hospital divide os leitos por toda a gente a até duas horas dele, e a cidade soma a parte de todos os que alcança; até uma hora de estrada o leito conta inteiro, e daí cai aos poucos até zero em duas horas. Assim o leito do polo conta para as cidades em volta, e o polo não fica com os leitos da região só para os seus moradores. No hospital público conta toda a UTI dele, que atende pelo SUS. Leitos do CNES (dezembro); tempo de estrada de carro, sem trânsito, de sede a sede (OSRM, sobre o mapa do OpenStreetMap).',
    bruto('utiAlcance')),
  ind('leitos', 'Leitos SUS', 'cuidar', 'maior', 'por mil', 2,
    'Leitos de internação do SUS por mil habitantes (CNES, dezembro). Na cidade colada em outras (arranjo populacional do IBGE), somam-se os leitos e os moradores da mancha urbana inteira: quem mora em São Gonçalo interna em Niterói. Hospitais também atendem a região em volta, então cidades-polo saem na frente.',
    bruto('leitosSUS')),
  ind('expectativaVida', 'Expectativa de vida', 'cuidar', 'maior', 'anos', 1,
    'Quantos anos, em média, vive quem nasce na cidade, pelo Atlas do Desenvolvimento Humano (PNUD, Ipea e FJP) com o Censo 2010. É o resumo de tudo o que faz viver mais, da saúde à violência; é de 2010 porque é o último por município (o IBGE calcula hoje só para os estados), e a confiança da nota leva isso em conta.',
    bruto('expectativaVida')),
  // só informam
  ind('uti', 'UTI do SUS na cidade', 'cuidar', 'info', 'por 100 mil', 1,
    `Leitos de UTI do SUS na própria cidade por 100 mil habitantes (CNES, dezembro). Na cidade colada em outras (arranjo populacional do IBGE), somam-se os leitos e os moradores da mancha urbana inteira. ${INJUSTO} o SUS põe a UTI na cidade-polo de propósito, para atender a região: o polo saía com os leitos de todos, e a cidade em volta, com zero. Na nota conta a UTI ao alcance.`,
    bruto('utiSUS')),
  ind('caps', 'Atenção psicossocial (CAPS)', 'cuidar', 'info', 'por 100 mil', 2,
    `Centros de Atenção Psicossocial ativos (CNES) por 100 mil habitantes: o atendimento do SUS para sofrimento mental grave, álcool e drogas, sem internar. Na cidade colada em outras, conta a mancha urbana inteira. ${INJUSTO} o CAPS só é previsto a partir de 15 mil moradores, e conta unidades: a cidade pequena com um CAPS saía muito na frente da grande.`,
    bruto('caps')),
  ind('suicidios', 'Suicídios', 'cuidar', 'info', 'por 100 mil', 1,
    'Mortes por suicídio de moradores por 100 mil habitantes (Atlas da Violência, com o SIM do DataSUS), média dos últimos anos com dado (sem 2020, que tem falhas). Parte dessas mortes é registrada como causa indeterminada, e onde isso acontece mais o número fica por baixo. Só informa.',
    bruto('suicidios')),
  ind('leitosTotal', 'Leitos, todos', 'cuidar', 'info', 'por mil', 2, 'Leitos de internação, SUS e particulares, por mil habitantes; na cidade colada em outras, da mancha urbana inteira.', bruto('leitosTotal')),

  // ------------------------------------------------ estar a salvo, o perigo de hoje: a violência, o trânsito, a casa em
  // área de risco e a água que falta (a área de risco e a água vieram de Resistir em 2026-12-08, a pedido do dono:
  // "o estar a salvo olha, isso já é um problema hoje")
  ind('homicidios', 'Homicídios', 'salvo', 'menor', 'por 100 mil', 1,
    'Taxa de homicídios por 100 mil habitantes, média dos três últimos anos com dado (sem 2020).',
    bruto('homicidios'), 5),
  ind('transito', 'Mortes no trânsito', 'salvo', 'menor', 'por 100 mil', 1,
    'Mortes em acidentes de transporte de moradores do município por 100 mil habitantes, média dos três últimos anos com dado.',
    bruto('mortesTransito'), 5),
  // a violência que não mata, desde 2026-12-14, a pedido do dono ("alguma coisa que deixe o ambiente um pouco tenso,
  // mas que não chegue num ponto de morte"); a conta está em tools/dados/roubo.mjs. Item inteiro, decisão do dono
  // (a recomendação era meio item, porque na maioria das cidades o número é a média de uma faixa do estado)
  ind('roubo', 'Roubo', 'salvo', 'menor', 'por mil', 1,
    'Vítimas de roubo (o que é levado com violência ou ameaça) por mil moradores de 15 anos ou mais, por ano. O nível vem da pesquisa de vitimização do IBGE (PNAD Contínua 2021), que faz a mesma pergunta no país todo e conta também quem não foi à polícia, por estado, separando a capital, o resto da região metropolitana e o interior. Em São Paulo, Minas, Rio e Rio Grande do Sul, que publicam o roubo por município, a faixa é dividida entre as cidades pelos roubos que a polícia registrou em 2024 e 2025; nos outros estados, as cidades da mesma faixa ficam com o mesmo número. O registro da polícia sozinho não compara estados: para cada vítima que a pesquisa encontra, a polícia de Minas registra um quarto de roubo, e a do Rio, mais da metade. Até 3 por mil conta como o melhor.',
    bruto('roubo'), 3),
  // desde 2026-12-07, a pedido do dono, pelo mapa mais novo que a cidade tem: o do Serviço Geológico, que vai a
  // campo e refaz depois dos desastres; onde ele não mapeou, o de 2010
  ind('forarisco', 'Fora de área de risco', 'salvo', 'maior', '%', 1,
    'Parte dos moradores que não mora em área de risco de deslizamento, inundação ou enxurrada, pelo mapa mais novo que a cidade tem: o do Serviço Geológico do Brasil (setores de risco alto e muito alto marcados em campo e refeitos depois dos desastres, sobre a população de 2022) e, onde ele não mapeou (Rio, São Paulo, Belo Horizonte, Salvador, Recife, Santos), o do IBGE e do Cemaden de 2010. As duas contas não são iguais: a de 2010 contava o setor do Censo inteiro que encostava na área de risco e costuma dar mais gente (nas cidades com os dois mapas, perto de 1,6 vez). A cidade que nunca foi mapeada fica sem informação, e não com 100%.',
    (c) => {
      const s = n(c, 'riscoSgb');
      if (s) return { v: Math.max(0, 100 - (s.v as number)), ano: s.ano, fonte: s.fonte, obs: s.obs };
      const r = riscoMapeado(c), pop = n(c, 'pop2010');
      return r && pop ? { v: 100 - ((r.v as number) / (pop.v as number)) * 100, ano: r.ano, fonte: r.fonte, obs: r.obs } : null;
    }),
  // a água que falta (em Morar até 2026-12-08 e em Resistir no mesmo dia, dividindo um item com as perdas)
  ind('segurancaAgua', 'Segurança da água', 'salvo', 'maior', 'de 5', 0,
    `Índice de Segurança Hídrica do Abastecimento Urbano da ANA (Atlas Águas): se a água da torneira aguenta a seca e o crescimento. Junta o manancial (quanto aguenta seca e uso), o sistema produtor (se dá conta da demanda prevista até 2035) e a distribuição (perdas e cobertura). Não é sobre enchente. De 1 (mínima) a 5 (máxima): quanto maior, mais segura.`,
    bruto('segurancaAgua')),
  // só informam
  ind('emRisco', 'Moradores em área de risco', 'salvo', 'info', '%', 1,
    'Parte da população que morava em área de risco de deslizamento, enchente ou enxurrada mapeada pelo Serviço Geológico e pelo Cemaden (IBGE, 2010). É o último levantamento nacional; o mesmo número, ao contrário, conta na nota onde o Serviço Geológico não fez mapa mais novo. A cidade que nunca foi mapeada fica sem informação.',
    (c) => {
      const r = riscoMapeado(c), pop = n(c, 'pop2010');
      return r && pop ? { v: ((r.v as number) / (pop.v as number)) * 100, ano: r.ano, fonte: r.fonte, obs: r.obs } : null;
    }),
  // o mapa de risco do Serviço Geológico, mais novo que o de 2010 (desde 2026-12-07, a pedido do dono: a cidade
  // pronta para o que vem, não só para o que já aconteceu)
  ind('riscoSgb', 'Moradores em risco alto', 'salvo', 'info', '%', 1,
    'Parte dos moradores em setores de risco alto ou muito alto de deslizamento, inundação, enxurrada ou erosão que o Serviço Geológico do Brasil marcou em campo, sobre a população de 2022. O ano é o do mapeamento mais recente da cidade; o SGB refaz o mapa depois dos desastres. Não mapeia as capitais que fazem o próprio mapa (Rio, São Paulo, Belo Horizonte, Salvador, Recife) nem Santos, Petrópolis e Blumenau: essas ficam sem informação. A conta não é a mesma do mapa de 2010, que contava todo o setor do Censo que encostava na área de risco. O mesmo número, ao contrário, conta na nota.',
    bruto('riscoSgb')),
  // ------------------------------------------------ resistir, o que pode dar problema mais adiante: o desastre que já
  // veio, o mar, a chuva que não escoa, a rede que perde água e a crise de caixa ("será que dá margem para se ter
  // problemas no futuro?", o dono, 2026-12-08)
  // desde 2026-12-06, a pedido do dono ("pensa em viver em uma cidade que a qualquer momento a casa do seu vizinho
  // ou até mesmo a sua pode desabar"): a gente atingida vale para todas; o mapa de risco, só onde houve mapa
  ind('naoAtingidos', 'Não atingidos por desastre', 'resistir', 'maior', '%', 1,
    'Parte dos moradores que não morreu nem precisou sair de casa por desastre nos últimos dez anos (enchente, deslizamento, enxurrada, vendaval), pelos registros das prefeituras no Atlas Digital de Desastres (MIDR), sobre a população de 2022. Quem foi atingido duas vezes conta duas vezes. Vale para todas as cidades; o mapa de área de risco só existe para dois terços delas.',
    (c) => {
      const d = n(c, 'atingidos');
      return d ? { v: Math.max(0, 100 - (d.v as number)), ano: d.ano, fonte: d.fonte } : null;
    }),
  // desde 2026-12-07, a pedido do dono (Santos plana e colada no mar): a cidade pronta para a subida do mar
  ind('foraTerraBaixa', 'Fora da terra baixa', 'resistir', 'maior', '%', 1,
    'Nas cidades a até 30 km do mar (ou de lagoa ligada a ele, como a dos Patos e o Guaíba), parte dos moradores que vive com o chão a mais de 5 m acima do nível do mar; quem mora abaixo disso é onde a subida do mar, as ressacas e as cheias chegam primeiro (o nível médio do mar deve subir de 15 a 30 cm até 2050, conforme as emissões, pelo IPCC). Altitude do chão pelo FABDEM, o relevo de 30 m sem os prédios e as árvores, que erra uns 2 m para cima ou para baixo e não vê dique, comporta nem drenagem: serve para comparar as cidades, não para dizer a altura de uma rua. Longe do mar, 100%.',
    (c) => {
      const t = n(c, 'terraBaixa');
      return t ? { v: Math.max(0, 100 - (t.v as number)), ano: t.ano, fonte: t.fonte, obs: t.obs } : null;
    }),
  // a rede que perde água (em Morar até 2026-12-08): a primeira a faltar na seca
  ind('perdasAgua', 'Água perdida na rede', 'resistir', 'menor', '%', 1,
    `Parte da água tratada que sai para a rede e não chega a ser consumida: vazamento, ligação clandestina, medidor errado (SINISA, Ministério das Cidades). A rede que perde muito é a primeira a faltar na seca e custa mais para crescer. Até 10% conta como igual. Abaixo de 5% ou acima de 80% é erro de medição e fica sem informação (Belém e as vizinhas declararam 99,9%).`,
    bruto('perdasAgua'), 10),
  // a crise de caixa (em Ganhar a vida até 2026-12-08): a prefeitura que tem como reagir, e a receita que não
  // depende do petróleo e do minério
  { ...ind('capag', 'Contas da prefeitura', 'resistir', 'maior', '', 0,
    'Capacidade de Pagamento (CAPAG) do Tesouro Nacional, de D a A+: olha a dívida, quanto do dinheiro que entra vai para o gasto do dia a dia e se há caixa para as contas de curto prazo. Prefeitura com as contas em dia consegue manter e investir nos próximos anos; a de nota C ou D tende a cortar. Na nota, D vale 1 e A+ vale 6.',
    bruto('capag')), texto: (v: number) => ['', 'D', 'C', 'B', 'B+', 'A', 'A+'][Math.round(v)] ?? '' },
  ind('royalties', 'Receita de petróleo e minério', 'resistir', 'menor', '% da receita', 1,
    'Parte das receitas correntes da prefeitura que vem de royalties do petróleo e da compensação pela mineração (SICONFI). É dinheiro que depende do preço e de a produção continuar: quanto maior, mais a cidade sente quando ele cai ou acaba. Até 2% conta como igual.',
    bruto('royalties'), 2),
  // só informam
  ind('semBueiro', 'Sem bueiro', 'resistir', 'info', '%', 1,
    `Domicílios urbanos sem bueiro ou boca de lobo na própria rua, por onde a chuva escoaria (Censo 2022, entorno dos domicílios). ${INJUSTO} onde chove pouco não ter bueiro não é defeito (nas 130 cidades com menos de 800 mm de chuva por ano, a mediana é 8% das casas com bueiro); a enchente que de fato veio conta em "Não atingidos por desastre".`,
    complemento('bueiro')),
  ind('desastres', 'Desastres reconhecidos', 'resistir', 'info', 'em 10 anos', 0,
    'Vezes que o governo federal reconheceu situação de emergência ou calamidade pública no município em dez anos (chuva forte, enchente, deslizamento, seca, vendaval), pelo Atlas Digital de Desastres. Depende de a prefeitura pedir: cidades grandes pedem pouco. Doenças (a covid) ficam de fora.',
    bruto('desastres')),
  // ------------------------------------------------ respirar, o ar e o clima
  ind('pm25', 'Ar (PM2,5)', 'respirar', 'menor', 'µg/m³', 1,
    'Partículas finas no ar, média do ano (modelo CAMS). A OMS recomenda até 5.', bruto('pm25'), 5),
  // desde 2026-12-07, a pedido do dono, no lugar de dias sem calor, noites sem frio e dias sem abafamento, que
  // contavam cada um por si: a noite sem frio de Teresina valia nota cheia, e ela é quente o ano todo
  ind('confortaveis', 'Dias confortáveis', 'respirar', 'maior', 'dias/ano', 0,
    'Dias por ano em que o clima não incomoda de dia nem de noite: máxima de 18 °C a menos de 32 °C (nem calor forte nem dia gelado), mínima acima de 10 °C e abaixo de 24 °C (nem noite fria nem noite quente) e o ar sem abafamento (ponto de orvalho abaixo de 21 °C, onde o Weather Spark começa a chamar de "opressivo"). Pelo ERA5, que vê a região em quadrados de uns 25 km e só tem a umidade média do dia: serve para comparar as cidades, não um bairro. O que falta em cada parte (calor, frio, abafamento) está em Para saber.',
    bruto('diasConfortaveis')),
  // desde 2026-12-08, a pedido do dono, que achava Respirar vazio: o ar seco não anda junto com a poluição nem com
  // os dias confortáveis (correlação de postos 0,07 e 0,18). Até 30 dias conta igual: o mês seco é comum em boa
  // parte do país; com 10, Goiânia saía de 31º para 74º e 12 cidades andavam 20 posições ou mais
  ind('arSeco', 'Dias de ar seco', 'respirar', 'menor', 'dias/ano', 0,
    'Dias por ano em que a umidade do ar fica abaixo de 30% na hora mais quente, quando a Defesa Civil começa a dar alerta: o ar seco irrita os olhos, o nariz e a garganta e piora a asma e a bronquite. Pelo ERA5, que só tem a umidade média do dia: a umidade da tarde sai do ponto de orvalho do dia contra a máxima, e como o ar costuma secar mais à tarde na seca, o número tende a ficar abaixo do real. Até 30 dias por ano conta como igual.',
    bruto('diasArSeco'), 30),
  // só informam: as partes dos dias confortáveis
  ind('semcalor', 'Dias sem calor forte', 'respirar', 'info', 'dias/ano', 0,
    'Dias por ano com máxima abaixo de 32 °C, média dos anos indicados. Entra na nota dentro dos dias confortáveis. O mesmo número por volta de 2050 está logo abaixo.',
    complemento('diasCalor', 365.25)),
  ind('semfrio', 'Noites sem frio', 'respirar', 'info', 'noites/ano', 0,
    'Noites por ano com mínima acima de 10 °C, média dos anos indicados. Entra na nota dentro dos dias confortáveis.', complemento('noitesFrias', 365.25)),
  ind('semabafado', 'Dias sem abafamento', 'respirar', 'info', 'dias/ano', 0,
    'Dias por ano sem o ar pesado e úmido em que o suor não seca: ponto de orvalho abaixo de 21 °C (o que o Weather Spark chama de "opressivo" começa aí), pela temperatura e a umidade médias de cada dia no ERA5, média dos anos indicados. É o desconforto que o termômetro sozinho não mostra. Entra na nota dentro dos dias confortáveis.',
    complemento('diasAbafados', 365.25)),
  ind('semcalor2050', 'Dias sem calor forte em 2050', 'respirar', 'info', 'dias/ano', 0,
    'Dias por ano com máxima abaixo de 32 °C por volta de 2050. Modelos climáticos de alta resolução (CMIP6, cenário de emissões altas) dizem quanto a máxima de cada mês sobe até 2048–2050; isso se soma às máximas observadas de hoje. É projeção, não previsão: mostra para onde a cidade vai se as emissões seguirem altas. Fica fora da nota: separa pouco as cidades e anda junto com o número de hoje.',
    complemento('diasCalor2050', 365.25)),
  // desde 2026-12-07, a pedido do dono: o calor forte que dura. Só informam: andam quase juntos com os dias acima
  // de 32 °C (correlação de postos 0,92), que contam dentro dos dias confortáveis
  ind('calorExtremo', 'Dias acima de 35 °C', 'respirar', 'info', 'dias/ano', 0,
    'Dias por ano com máxima de 35 °C ou mais, média dos anos indicados (ERA5, que vê a região em quadrados de uns 25 km e costuma ficar um pouco abaixo do termômetro da cidade).',
    bruto('diasCalorExtremo')),
  ind('ondasCalor', 'Ondas de calor', 'respirar', 'info', 'por ano', 1,
    'Vezes por ano em que a máxima ficou em 35 °C ou mais por 3 dias seguidos ou mais, média dos anos indicados (ERA5). Nas cidades quentes o ano todo, uma "onda" pode durar meses: a dica diz a mais longa.',
    bruto('ondasCalor')),
  ind('vegetacao', 'Vegetação nativa no município', 'respirar', 'info', '%', 1,
    'Parte da área de terra do município (sem rios e lagos) coberta por floresta, savana, campo, mangue ou banhado nativos, pelo mapeamento anual do MapBiomas. É o município inteiro, não o verde perto de quem mora: municípios grandes da Amazônia saem na frente.',
    bruto('vegetacaoNativa')),
  ind('tmedia', 'Temperatura média', 'respirar', 'info', '°C', 1, 'Média dos anos indicados.', bruto('tmedia')),
  ind('chuva', 'Chuva no ano', 'respirar', 'info', 'mm', 0, 'Média dos anos indicados.', bruto('chuva')),
  ind('umidade', 'Umidade do ar', 'respirar', 'info', '%', 0, 'Umidade relativa média dos anos indicados.', bruto('umidade')),
  ind('sol', 'Horas de sol', 'respirar', 'info', 'h/dia', 1, 'Horas de sol por dia, média do ano indicado, pelo modelo ERA5 (serve para comparar as cidades; o modelo costuma passar um pouco do que os instrumentos medem).', bruto('solHoras')),
  ind('encobertos', 'Dias encobertos', 'respirar', 'info', 'dias/ano', 0,
    'Dias por ano de céu fechado: sol em até um quinto do tempo entre o nascer e o pôr do sol, no ano indicado, pelo ERA5. O modelo costuma contar sol a mais, então o número real tende a ser maior; serve para comparar as cidades.',
    bruto('diasEncobertos')),
  ind('altitude', 'Altitude', 'respirar', 'info', 'm', 0, 'Altitude do ponto da sede do município no modelo de relevo Copernicus (90 m).', bruto('altitude')),
  ind('mar', 'Distância do litoral', 'respirar', 'info', 'km', 0,
    'Distância em linha reta da sede até a linha de costa do Natural Earth. Lagoas e baías abertas para o mar contam como litoral (Porto Alegre fica perto pela Lagoa dos Patos e o Guaíba; Belém, pela baía).',
    bruto('marKm')),

  ind('pop', 'População', 'info', 'info', 'hab.', 0, 'Censo 2022.', bruto('pop')),
  ind('idade', 'Idade mediana', 'info', 'info', 'anos', 0, 'Metade da população tem menos que esta idade.', bruto('idadeMediana')),
  { ...ind('jovens', 'Saldo de jovens adultos', 'info', 'info', '%', 0,
    'Quantos moram na cidade com 30 a 39 anos em 2022 diante de quantos tinham de 18 a 27 anos em 2010 (a mesma geração, nos dois Censos). Positivo: chegaram mais do que foram embora; negativo: a cidade perdeu gente dessa idade. Cidade universitária perde parte dos estudantes depois de formados.',
    bruto('jovens')), texto: (v: number) => `${v > 0 ? '+' : ''}${formatar(v, 0)}` },
  ind('envelhecimento', 'Idosos por 100 crianças', 'info', 'info', 'idosos', 0,
    'Pessoas de 65 anos ou mais para cada 100 de até 14 anos (Censo 2022). Mais alto: a cidade vai precisar de mais cuidado, saúde e acessibilidade, e de menos vaga em escola.',
    bruto('envelhecimento')),
];

/**
 * Indicador de distância até um lugar que o usuário marcou (piso de 100 km). Entra em Chegar com peso 2: quem
 * marcou um lugar precisa dele, e ali ele divide a categoria com o trajeto, a forma da cidade e o avião.
 */
export function indicadorLugar(l: Lugar): Indicador {
  return {
    ...ind(`lugar:${l.id}`, `Até ${l.nome}`, 'ligacao', 'menor', 'km', 0,
      `Distância em linha reta até ${l.nome}. Até 100 km (cerca de uma hora de estrada) conta como igual.`,
      (c) => ({ v: distanciaKm(c, l), ano: '', fonte: 'Linha reta entre as sedes' }), 100),
    peso: 2,
  };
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
      // o item que não se aplica à cidade fica fora da conta dela (campo fora do indicador)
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
  roubo: 'Pouco roubo',
  pm25: 'Ar mais limpo',
  tempoVoo: 'Voo perto de casa',
  passagem: 'Passagem barata para os grandes centros',
  metropole: 'Metrópole perto',
  custoCesta: 'Cesta básica mais barata',
  custoAluguel: 'Aluguel mais barato',
  semEsgoto: 'Esgoto em quase todas as casas',
  emFavela: 'Pouca gente em favela',
  semCalcada: 'Calçada em quase todas as ruas',
  semPavimento: 'Rua pavimentada em quase toda a cidade',
  ladeira: 'Cidade plana',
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
  perdasAgua: 'Rede de água que perde pouco',
  naoAtingidos: 'Pouca gente atingida por desastre',
  foraTerraBaixa: 'Pouca gente em terra baixa',
  arSeco: 'Pouco ar seco',
};
for (const i of INDICADORES) if (BONS[i.id]) i.bom = BONS[i.id];

/**
 * Peso de base dos indicadores dentro da categoria (1 de início). Como o das categorias, corrige distorção: o
 * que a cidade preparada para as pessoas pede já está na escolha e no lugar de cada item.
 */
const PESO_INDICADOR: Record<string, number> = {};
for (const i of INDICADORES) if (PESO_INDICADOR[i.id]) i.peso = PESO_INDICADOR[i.id];

/** Nome do indicador quando ele aparece como ponto forte. */
export const nomeBom = (i: Indicador) => i.bom ?? (i.id.startsWith('lugar:') ? `Perto de ${i.nome.replace(/^Até /, '')}` : i.nome);
