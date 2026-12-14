import { describe, expect, it } from 'vitest';
import { notaIndicador, pontuar, ranking, type Medida } from './score';
import { CATEGORIAS, INDICADORES, selos, tabela, type Cidade } from './indicators';
import { distanciaKm } from './places';
import dados from '../data/cidades.json';

// Valores do "Painel geral" da planilha Cidades.xlsx do dono, na ordem das colunas F a N.
const CID = ['Maringá', 'Juiz de Fora', 'Montes Claros', 'Poços de Caldas', 'Uberlândia', 'Curitiba', 'Governador Valadares', 'São Paulo', 'Belo Horizonte'];
const LINHAS: [string, string, 'maior' | 'menor', number[]][] = [
  ['passagem', 'eco', 'menor', [0.0008, 0.000625, 0.0007666666667, 0.001166666667, 0.00075, 0.001, 0.0008166666667, 0.0008333333333, 0.0009583333333]],
  ['onibus', 'eco', 'menor', [0.0764, 0.1056566667, 0.01442666667, 0.044, 0.07622333333, 0.05591333333, 0.05083333333, 0.043415, 0.02583333333]],
  ['aviao', 'eco', 'menor', [0.1881666667, 0.08333333333, 0.1283333333, 0.0705, 0.2016666667, 0.1553333333, 0.08333333333, 0.0935, 0.05233333333]],
  ['aluguel', 'eco', 'menor', [0.25, 0.2, 0.2083333333, 0.2083333333, 0.25, 0.3166666667, 0.2, 0.4333333333, 0.4166666667]],
  ['cesta', 'eco', 'menor', [0.1, 0.09166666667, 0.1166666667, 0.1225, 0.125, 0.125, 0.1, 0.1266666667, 0.1116666667]],
  ['internet', 'eco', 'menor', [0.02, 0.01331666667, 0.009983333333, 0.0165, 0.01666666667, 0.01666666667, 0.01331666667, 0.01733333333, 0.025]],
  ['janela', 'demo', 'maior', [42, 41.4, 47, 32, 42, 41, 40, 40, 42]],
  ['densidade', 'demo', 'maior', [3471.669492, 5850.713547, 5635.15168, 4288.325, 2377.413333, 5374.90303, 5340.456639, 13066.38567, 7718.533333]],
  ['rua', 'demo', 'menor', [1.220533275, 1.422854759, 2.414059482, 2.011274798, 0.7010420289, 1.127574958, 1.642608823, 2.5, 3.886748778]],
  ['alfab', 'demo', 'maior', [0.99, 0.983, 0.984, 0.9776, 0.96, 0.976, 0.972, 0.97, 0.975]],
  ['ideb', 'demo', 'maior', [6.35, 4.8, 5.7, 5.5, 6.15, 5.65, 5.5, 5.3, 5.45]],
  ['centro', 'infra', 'maior', [0.04237288136, 0.04136504654, 0.02149367433, 0.0225, 0.008333333333, 0.009090909091, 0.02743841378, 0.02739726027, 0.01333333333]],
  ['parques', 'infra', 'maior', [0.2203389831, 0.02171664943, 0.006801795674, 0.025, 0.004, 0.1939393939, 0.02002803925, 0.03898840885, 0.02333333333]],
  ['zona', 'infra', 'menor', [1.732050808, 1.732050808, 2.449489743, 1, 1.732050808, 1, 2.236067977, 1.414213562, 1.732050808]],
  ['ar', 'infra', 'menor', [50, 17, 19, 36, 18, 50, 21, 72, 27]],
  ['esgoto', 'infra', 'maior', [0.98, 0.941, 0.934, 0.98, 0.98, 0.963, 0.928, 0.94, 0.96]],
  ['mortes', 'serv', 'menor', [18.5, 17.3, 10.6, 6.5, 10.5, 20.3, 22.9, 7.2, 17.4]],
  ['unimed', 'serv', 'maior', [1.940647908, 2.582348824, 0.6566241792, 2.168678913, 1.179152693, 2.776653335, 1.67261081, 0.06782258065, 2.050907772]],
  ['academias', 'serv', 'maior', [0.2367834554, 0.1502393224, 0.1762263422, 0.09910629442, 0.2692001391, 0.1127574958, 0.1087572052, 0.1209677419, 0.08637219506]],
  ['risco', 'serv', 'menor', [0.00001220533275, 0.2297777872, 0.02172653534, 0.005829782024, 0.01402084058, 0.005637874792, 0.005077836407, 0.05435483871, 0.1684257804]],
];
// Notas finais do Painel (linha 2).
const NOTAS = [710.0021844, 663.7104705, 621.4558367, 614.1529381, 607.5739602, 601.4078016, 585.5993959, 561.4415198, 558.2692306];

describe('método da planilha', () => {
  const medidas: Medida[] = LINHAS.map(([id, categoria, direcao]) => ({ id, categoria, direcao }));
  const t: Record<string, Record<string, number>> = {};
  CID.forEach((c, j) => {
    t[c] = {};
    for (const [id, , , vs] of LINHAS) t[c][id] = vs[j];
  });

  it('reproduz as notas do Painel geral', () => {
    const r = pontuar(medidas, t, { metodo: 'planilha' });
    CID.forEach((c, j) => expect(r[c].final).toBeCloseTo(NOTAS[j], 4));
  });

  it('põe Maringá em primeiro, como na planilha', () => {
    expect(ranking(pontuar(medidas, t, { metodo: 'planilha' }))[0]).toBe('Maringá');
  });

  it('o piso evita que um valor quase zero achate os outros', () => {
    const m: Medida = { id: 'risco', categoria: 's', direcao: 'menor' };
    // sem piso: 5 pessoas contra 0,23 por habitante dá praticamente zero
    expect(notaIndicador(m, 0.2297777872, 0.00001220533275)).toBeLessThan(0.001);
    // com piso, a nota volta a ter escala
    const comPiso = { ...m, piso: 0.01 };
    expect(notaIndicador(comPiso, 0.02, 0.01)).toBeCloseTo(0.5);
    expect(notaIndicador(comPiso, 0.00001, 0.01)).toBe(1);
  });

  it('dado que falta não entra na média', () => {
    const r = pontuar(
      [{ id: 'a', categoria: 'x', direcao: 'maior' }, { id: 'b', categoria: 'x', direcao: 'maior' }],
      { A: { a: 10, b: 10 }, B: { a: 5, b: null } },
    );
    expect(r.A.final).toBeCloseTo(1000);
    expect(r.B.categorias.x).toBeCloseTo(0.5);
  });

  it('o que falta não infla o vizinho: a categoria pesa pela parte medida', () => {
    // B não tem b: a categoria x vale 1 pelo que existe, mas pesa metade na nota final
    const ms: Medida[] = [
      { id: 'a', categoria: 'x', direcao: 'maior' }, { id: 'b', categoria: 'x', direcao: 'maior' },
      { id: 'c', categoria: 'y', direcao: 'maior' },
    ];
    const r = pontuar(ms, { A: { a: 10, b: 10, c: 10 }, B: { a: 10, b: null, c: 2.5 } });
    expect(r.B.categorias.x).toBeCloseTo(1);
    expect(r.B.cobertura?.x).toBeCloseTo(0.5);
    expect(r.B.final).toBeCloseTo(1000 * 0.25 ** (1 / 1.5));
    // o método da planilha não faz isso: média comum, peso inteiro
    expect(pontuar(ms, { A: { a: 10, b: 10, c: 10 }, B: { a: 10, b: null, c: 2.5 } }, { metodo: 'planilha' }).B.final).toBeCloseTo(625);
  });

  it('peso zero tira a categoria e indicador desligado sai da conta', () => {
    const ms: Medida[] = [{ id: 'a', categoria: 'x', direcao: 'maior' }, { id: 'b', categoria: 'y', direcao: 'maior' }];
    const tb = { A: { a: 10, b: 1 }, B: { a: 5, b: 2 } };
    expect(pontuar(ms, tb, { pesos: { y: 0 } }).B.final).toBeCloseTo(500);
    expect(pontuar(ms, tb, { desligados: new Set(['a']) }).A.final).toBeCloseTo(500);
  });

  it('peso de indicador vira média ponderada dentro da categoria', () => {
    const ms: Medida[] = [{ id: 'a', categoria: 'x', direcao: 'maior' }, { id: 'b', categoria: 'x', direcao: 'maior' }];
    const tb = { A: { a: 10, b: 5 }, B: { a: 5, b: 10 } };
    // b com peso 3: B (melhor em b) passa na frente
    const r = pontuar(ms, tb, { pesosIndicador: { b: 3 } });
    // média geométrica ponderada: 1 com peso 1 e 0,5 com peso 3
    expect(r.A.categorias.x).toBeCloseTo(0.5 ** (3 / 4));
    expect(r.B.final!).toBeGreaterThan(r.A.final!);
    expect(pontuar(ms, tb, { pesosIndicador: { a: 0 } }).A.indicadores.a).toBeUndefined();
  });

  it('itens que dividem um peso contam juntos como um só', () => {
    // a1, a2 e a3 dizem a mesma coisa (um terço cada); b vale tanto quanto os três juntos
    const ms: Medida[] = [
      ...['a1', 'a2', 'a3'].map((id) => ({ id, categoria: 'x', direcao: 'maior' as const, fracao: 1 / 3 })),
      { id: 'b', categoria: 'x', direcao: 'maior' },
    ];
    const tb = { A: { a1: 10, a2: 10, a3: 10, b: 5 }, B: { a1: 5, a2: 5, a3: 5, b: 10 } };
    const r = pontuar(ms, tb);
    expect(r.A.categorias.x).toBeCloseTo(Math.SQRT1_2);
    expect(r.B.categorias.x).toBeCloseTo(Math.SQRT1_2);
    // o peso do questionário multiplica a fração
    expect(pontuar(ms, tb, { pesosIndicador: { a1: 3, a2: 3, a3: 3 } }).A.categorias.x).toBeCloseTo(0.5 ** (1 / 4));
  });

  it('dentro da categoria a média também é geométrica, com piso de 0,1 por item', () => {
    const ms: Medida[] = [{ id: 'a', categoria: 'x', direcao: 'maior' }, { id: 'b', categoria: 'x', direcao: 'maior' }];
    // A: 1 e 0,25; B: 0,625 e 0,625. Na média comum empatam; na geométrica, A fica com 0,5
    const tb = { A: { a: 8, b: 2 }, B: { a: 5, b: 5 }, R: { a: 8, b: 8 } };
    const r = pontuar(ms, tb);
    expect(r.A.categorias.x).toBeCloseTo(0.5);
    expect(r.B.categorias.x).toBeCloseTo(0.625);
    // o item zerado conta 0,1: a categoria fica em raiz de 0,1, e não em zero
    expect(pontuar(ms, { A: { a: 8, b: 0 }, R: { a: 8, b: 8 } }).A.categorias.x).toBeCloseTo(Math.sqrt(0.1));
    // o método da planilha segue com a média comum
    expect(pontuar(ms, tb, { metodo: 'planilha' }).A.categorias.x).toBeCloseTo(0.625);
  });
});

describe('indicadores com os dados públicos', () => {
  const cidades = dados.cidades as unknown as Cidade[];

  it('quase toda cidade tem valor em cada indicador que dá nota', () => {
    // Brasília não tem eleição municipal, então fica sem comparecimento; a cesta do DIEESE só existe nas
    // capitais, o aluguel e a compra só onde o FipeZAP mede ou o Chaves na Mão tem anúncios bastantes (com as 503 cidades, desde 2026-12-12, faltam perto de três quartos e dois terços do grupo, e com as 956, desde 2026-12-13, 85% e 79%: as cidades menores têm poucos anúncios) e a água do SINISA (nas contas da casa) perde valores impossíveis e falta em algumas cidades (até 10% do grupo; com as 956, 13%: até 14%); a passagem só existe onde o aeroporto vende 300 assentos ou mais para os grandes centros (até 5%; com as 956, 49 cidades, 5,1%: até 6%); a CAPAG do Tesouro não sai para o DF nem para quem não mandou as contas a tempo (até 5%; com as 956, 6,5%: até 7%); as perdas de água do SINISA perdem os valores impossíveis (Belém e as vizinhas com 99,9%; até 8%; com as 956, 11,6%: até 13%); a área de risco só existe onde o IBGE e o Cemaden mapearam ou o Serviço Geológico fez o mapa novo (o de 2010 cobre perto de 40% do grupo; com as 956, desde 2026-12-13, só 30%: as cidades pequenas nunca foram mapeadas, e o do Serviço Geológico cobre 47%); o resto precisa estar completo
    const semMapa = cidades.filter((c) => c.valores.risco?.obs === 'Sem área de risco mapeada').length;
    const parciais: Record<string, number> = { custoCesta: cidades.filter((c) => !c.capital).length, custoAluguel: Math.ceil(cidades.length * 0.87), custoCompra: Math.ceil(cidades.length * 0.81), custoContas: Math.ceil(cidades.length * 0.14), capag: Math.ceil(cidades.length * 0.07), perdasAgua: Math.ceil(cidades.length * 0.13), forarisco: semMapa,
      // Eirunepé (AM): nenhuma estrada sai dela e o voo regular parou em maio de 2025 (ver o teste do avião)
      tempoVoo: 1,
      // a prefeitura que não manda a declaração de contas ao Tesouro há três anos fica sem royalties
      // (Caetité, BA, a última em 2022; com as 956, em 2026-12-13)
      royalties: Math.ceil(cidades.length * 0.01),
      // o INEP não tem o número da rede municipal de Mauá, Alegrete e Serro
      criancaAlfabetizada: 3 };
    expect(semMapa).toBeLessThan(cidades.length * 0.75);
    for (const i of INDICADORES.filter((x) => x.direcao !== 'info')) {
      // quem não tem a coisa medida (sem ônibus urbano) pode ficar sem o número, mas com a porta fechada
      const faltam = cidades.filter((c) => !i.valor(c) && i.porta?.(c)?.fator !== 0).map((c) => c.nome);
      expect(faltam.length, `${i.id}: ${faltam.join(', ')}`).toBeLessThanOrEqual(parciais[i.id] ?? 0);
    }
  });

  it('UTI ao alcance: o leito do polo conta para as vizinhas, e quem não tem UTI a duas horas vale zero', () => {
    const cidade = (nome: string) => cidades.find((c) => c.nome === nome)!;
    const codigo = (nome: string) => String(cidade(nome).codigo);
    const ind = (id: string) => INDICADORES.find((i) => i.id === id)!;
    const r = pontuar(INDICADORES, tabela(cidades, INDICADORES));
    const v = (nome: string) => ind('utiAlcance').valor(cidade(nome))!.v;
    // Santa Adélia não tem UTI, mas tem a de Catanduva e das vizinhas ao alcance
    expect(v('Santa Adélia')).toBeGreaterThan(10);
    // Minaçu (GO): nenhuma UTI do SUS a até duas horas de estrada; o número já é zero, sem porta
    expect(v('Minaçu')).toBe(0);
    expect(r[codigo('Minaçu')].indicadores.utiAlcance).toBe(0);
    // Carangola, polo de uma região pequena, não fica com os leitos só para os seus moradores (eram 112 por 100 mil)
    expect(v('Carangola')).toBeLessThan(v('Juiz de Fora'));
    // a UTI de hospital público conta, mesmo marcada como "não SUS" no cadastro (Cruzeiro do Sul, Tangará da Serra)
    expect(v('Cruzeiro do Sul')).toBeGreaterThan(5);
    expect(v('Tangará da Serra')).toBeGreaterThan(5);
    // desde 2026-12-14 nenhum item usa a porta: o ponto de ônibus e o CAPS só informam
    expect(INDICADORES.filter((i) => i.porta).map((i) => i.id)).toEqual([]);
    expect(cidades.flatMap((c) => selos(c))).toEqual([]);
    for (const id of ['distCentro', 'trabalhaAqui', 'pontoOnibus', 'uti', 'caps', 'emFavela', 'iptu', 'passagem', 'alfabetizacao', 'semBueiro', 'gentePerto', 'comercioPerto'])
      expect(ind(id).direcao, id).toBe('info');
  });

  it('o avião conta pelo tempo até um voo, que cai aos poucos e nunca zera', () => {
    const cidade = (nome: string) => cidades.find((c) => c.nome === nome)!;
    const codigo = (nome: string) => String(cidade(nome).codigo);
    const ind = (id: string) => INDICADORES.find((i) => i.id === id)!;
    const r = pontuar(INDICADORES, tabela(cidades, INDICADORES));
    const tempo = (nome: string) => ind('tempoVoo').valor(cidade(nome))!.v;
    // toda cidade tem o tempo, e ninguém fica sem aeroporto: Irecê, a 7 horas de Petrolina, vale pouco, mas não zero.
    // A exceção é Eirunepé (AM): nenhuma estrada sai dela, e o voo da Azul para Manaus parou em maio de 2025
    const semEstrada = new Set(['Eirunepé']);
    expect(cidades.filter((c) => !ind('tempoVoo').valor(c)).map((c) => c.nome)).toEqual(cidades.filter((c) => semEstrada.has(c.nome)).map((c) => c.nome));
    expect(tempo('Irecê')).toBeGreaterThan(5);
    expect(r[codigo('Irecê')].indicadores.tempoVoo).toBeGreaterThan(0.1);
    expect(r[codigo('Irecê')].indicadores.tempoVoo).toBeLessThan(0.2);
    expect(selos(cidade('Irecê')).map((x) => x.selo)).not.toContain('Sem aeroporto');
    // até uma hora conta igual: Campinas (Viracopos a 23 min) e Barueri (Guarulhos a 45 min) valem o mesmo
    expect(tempo('Campinas')).toBe(1);
    expect(r[codigo('Barueri')].indicadores.tempoVoo).toBe(1);
    // Sorocaba voa de Viracopos, a 1 hora de estrada: o mesmo aeroporto e a mesma passagem de Campinas
    expect(ind('passagem').valor(cidade('Sorocaba'))?.v).toBe(ind('passagem').valor(cidade('Campinas'))?.v);
    // Vilhena tem voo 4 vezes por semana no aeroporto dela: conta como 1h40, e não as 11 horas até Porto Velho
    expect(tempo('Vilhena')).toBeCloseTo(100 / 60, 1);
    // destinos diretos só informam (medem o tamanho do aeroporto, não o acesso)
    expect(ind('destinos').direcao).toBe('info');
    // quem quase não voa (peso zero nos itens do avião) não paga pela distância
    const semVoo = pontuar(INDICADORES, tabela(cidades, INDICADORES), { pesosIndicador: { tempoVoo: 0, passagem: 0 } });
    expect(semVoo[codigo('Irecê')].indicadores.tempoVoo).toBeUndefined();
  });

  it('a porta: zero vale nota zero sem número; o fator encolhe a nota; quem tem só em parte fica fora da referência', () => {
    const ms: Medida[] = [{ id: 'a', categoria: 'x', direcao: 'maior' }];
    const tb = { A: { a: 10 }, B: { a: 10, 'porta:a': 0.5 }, C: { a: null, 'porta:a': 0 }, D: { a: null }, E: { a: 100, 'porta:a': 0.5 } };
    const r = pontuar(ms, tb);
    // E (100, só em parte) não entra na referência: a referência é a de A, e B vale metade
    expect(r.A.indicadores.a).toBeCloseTo(1);
    expect(r.B.indicadores.a).toBeCloseTo(0.5);
    expect(r.C.indicadores.a).toBe(0);
    expect(r.D.indicadores.a).toBeUndefined();
    expect(r.E.indicadores.a).toBeCloseTo(0.5);
  });

  it('a cesta existe em toda capital e os custos em reais ficam em faixas plausíveis', () => {
    for (const c of cidades.filter((x) => x.capital)) expect(c.valores.cesta, c.nome).toBeTruthy();
    // reais por mês: nem de graça, nem impossível
    const faixa: Record<string, [number, number]> = {
      custoCesta: [400, 1500], custoAluguel: [600, 6000], custoCompra: [80, 1500], custoGasolina: [150, 400], custoContas: [150, 600],
    };
    for (const [id, [min, max]] of Object.entries(faixa)) {
      const i = INDICADORES.find((x) => x.id === id)!;
      for (const c of cidades) {
        const v = i.valor(c)?.v;
        if (v === undefined) continue;
        expect(v, `${id} em ${c.nome}`).toBeGreaterThan(min);
        expect(v, `${id} em ${c.nome}`).toBeLessThan(max);
      }
    }
  });

  it('o grupo inclui a lista do dono, as maiores do Brasil e todas as capitais', () => {
    expect(cidades.length).toBeGreaterThanOrEqual(50);
    for (const nome of ['Juiz de Fora', 'Maringá', 'Poços de Caldas', 'São Paulo', 'Manaus']) expect(cidades.some((c) => c.nome === nome), nome).toBe(true);
    // as 27 capitais, uma por estado e o Distrito Federal
    expect(new Set(cidades.filter((c) => c.capital).map((c) => c.uf)).size).toBe(27);
  });

  it('as notas ficam entre 0 e 1000 e cobrem todas as categorias', () => {
    const r = pontuar(INDICADORES, tabela(cidades, INDICADORES));
    // Pagar só onde há algum preço medido: sem o IPTU (fora da nota desde 2026-12-14), 107 das 956 cidades não têm
    // aluguel, compra, cesta nem as contas da casa (falta a água do SINISA), e Pagar fica fora da conta delas
    const todas = CATEGORIAS.map((k) => k.id).filter((k) => k !== 'pagar').sort();
    let semPagar = 0;
    for (const c of cidades) {
      const x = r[String(c.codigo)];
      expect(x.final).toBeGreaterThan(0);
      expect(x.final).toBeLessThanOrEqual(1000);
      const cats = Object.keys(x.categorias);
      expect(cats.filter((k) => k !== 'pagar').sort()).toEqual(todas);
      if (!cats.includes('pagar')) semPagar++;
    }
    expect(semPagar).toBeLessThanOrEqual(Math.ceil(cidades.length * 0.12));
  });

  it('distância em linha reta: São Paulo a Rio dá uns 360 km', () => {
    expect(distanciaKm({ lat: -23.55, lon: -46.63 }, { lat: -22.91, lon: -43.17 })).toBeGreaterThan(340);
    expect(distanciaKm({ lat: -23.55, lon: -46.63 }, { lat: -22.91, lon: -43.17 })).toBeLessThan(380);
  });
  it('a média geométrica puxa para baixo quem vai mal numa categoria', () => {
    const ms: Medida[] = [
      { id: 'a', categoria: 'x', direcao: 'maior' },
      { id: 'b', categoria: 'y', direcao: 'maior' },
    ];
    // A: 1 e 0,25; B: 0,625 e 0,625. Na média comum empatam; na geométrica, A fica abaixo
    const tb = { A: { a: 8, b: 2 }, B: { a: 5, b: 5 }, R: { a: 8, b: 8 } };
    const r = pontuar(ms, tb);
    expect(r.A.final!).toBeCloseTo(500);
    expect(r.B.final!).toBeCloseTo(625);
    const p = pontuar(ms, tb, { metodo: 'planilha' });
    expect(p.A.final!).toBeCloseTo(p.B.final!);
  });
});

describe('cidade colada numa metrópole', () => {
  const cidades = dados.cidades as unknown as Cidade[];
  const t = tabela(cidades, INDICADORES);
  const achar = (nome: string) => cidades.find((c) => c.nome === nome)!;

  it('a área de risco nunca mapeada é "não sei", e a enchente conta pela gente atingida', () => {
    const risco = (nome: string) => t[String(achar(nome).codigo)].forarisco;
    // Maringá nunca foi mapeada, nem em 2010 nem pelo Serviço Geológico
    expect(risco('Maringá')).toBeNull();
    // Canoas não tinha mapa em 2010; o Serviço Geológico mapeou depois da enchente de 2024, que tirou mais da
    // metade de casa (essa conta pela gente atingida)
    expect(risco('Canoas')).toBeGreaterThan(90);
    expect(t[String(achar('Canoas').codigo)].naoAtingidos).toBeLessThan(60);
    // Juiz de Fora vale pelo mapa mais novo (Serviço Geológico, 2017: 9%), e não pelo de 2010 (um quarto)
    expect(risco('Juiz de Fora')).toBeCloseTo(90.7, 0);
    // Santos, que o Serviço Geológico não mapeia, fica com o de 2010
    expect(risco('Santos')).toBeGreaterThan(95);
  });

  it('o dia confortável não deixa a noite quente passar por noite sem frio', () => {
    const v = (nome: string, id: string) => t[String(achar(nome).codigo)][id] as number;
    // Teresina nunca tem noite fria, mas quase nunca tem dia confortável
    expect(v('Teresina', 'confortaveis')).toBeLessThan(10);
    expect(v('Juiz de Fora', 'confortaveis')).toBeGreaterThan(250);
    expect(v('Curitiba', 'confortaveis')).toBeLessThan(v('Juiz de Fora', 'confortaveis'));
  });

  it('a terra baixa pesa só perto do mar', () => {
    const fora = (nome: string) => t[String(achar(nome).codigo)].foraTerraBaixa as number;
    expect(fora('Santos')).toBeLessThan(20);
    expect(fora('Rio de Janeiro')).toBeGreaterThan(80);
    expect(fora('Maringá')).toBe(100);
    for (const c of cidades) expect(t[String(c.codigo)].foraTerraBaixa, c.nome).not.toBeNull();
  });

  it('gente e comércio perto de casa separam a cidade compacta da espalhada', () => {
    const v = (nome: string, id: string) => t[String(achar(nome).codigo)][id] as number;
    for (const c of cidades) {
      expect(t[String(c.codigo)].gentePerto, c.nome).toBeGreaterThan(500);
      // com as 901, as menores da colonização alemã de Santa Catarina, de casas soltas, ficam perto de 40 (Pomerode 37)
      expect(t[String(c.codigo)].comercioPerto, c.nome).toBeGreaterThan(30);
    }
    // Santos, contínua e vertical, contra Botucatu, de casas soltas
    expect(v('Santos', 'gentePerto')).toBeGreaterThan(3 * v('Botucatu', 'gentePerto'));
    expect(v('Santos', 'comercioPerto')).toBeGreaterThan(2 * v('Botucatu', 'comercioPerto'));
  });

  it('tem perto de casa conta se tem, e não quantos', () => {
    const v = (nome: string) => t[String(achar(nome).codigo)].temPerto as number;
    for (const c of cidades) expect(t[String(c.codigo)].temPerto, c.nome).toBeGreaterThan(10);
    // Pomerode, de casas soltas ao longo das estradas, contra São Lourenço, pequena e compacta
    expect(v('Pomerode')).toBeLessThan(30);
    expect(v('São Lourenço')).toBeGreaterThan(70);
    // a cidade pequena e compacta passa da grande e espalhada
    expect(v('São Lourenço')).toBeGreaterThan(v('Brasília'));
  });

  it('roubo: o nível é o da pesquisa do IBGE, e a polícia só divide dentro do estado', () => {
    const v = (nome: string) => t[String(achar(nome).codigo)].roubo as number;
    for (const c of cidades) expect(t[String(c.codigo)].roubo, c.nome).toBeGreaterThanOrEqual(0);
    // a capital é faixa própria, pela pesquisa
    expect(v('São Luís')).toBeGreaterThan(v('Belo Horizonte'));
    expect(v('Porto Alegre')).toBeGreaterThan(v('Curitiba'));
    // dentro do interior de São Paulo, pelo registro da polícia
    expect(v('Campinas')).toBeGreaterThan(v('Botucatu') * 5);
    // onde o estado não publica por município, a faixa inteira fica com o mesmo número
    expect(v('Sobral')).toBeCloseTo(v('Juazeiro do Norte'), 6);
    // item inteiro, e quem tem até 3 por mil conta como o melhor
    const i = INDICADORES.find((x) => x.id === 'roubo')!;
    expect([i.categoria, i.direcao, i.peso ?? 1, i.piso]).toEqual(['salvo', 'menor', 1, 3]);
  });

  it('ladeira: a inclinação do chão onde mora gente separa a serra da planície', () => {
    const v = (nome: string) => t[String(achar(nome).codigo)].ladeira as number;
    for (const c of cidades) expect(t[String(c.codigo)].ladeira, c.nome).toBeGreaterThan(0);
    // Juiz de Fora e Petrópolis na serra; Maringá no planalto; Santos e Pelotas planas
    expect(v('Petrópolis')).toBeGreaterThan(20);
    expect(v('Juiz de Fora')).toBeGreaterThan(10);
    expect(v('Maringá')).toBeLessThan(6);
    expect(v('Santos')).toBeLessThan(1);
    expect(v('Pelotas')).toBeLessThan(1);
    expect(v('Juiz de Fora')).toBeGreaterThan(v('Belo Horizonte'));
    // a parte no plano anda ao contrário da inclinação
    const plano = (nome: string) => achar(nome).valores.chaoPlano?.v as number;
    expect(plano('Pelotas')).toBeGreaterThan(plano('Juiz de Fora'));
    // item inteiro em Andar, e até 3% conta como plano
    const i = INDICADORES.find((x) => x.id === 'ladeira')!;
    expect([i.categoria, i.direcao, i.peso ?? 1, i.piso]).toEqual(['andar', 'menor', 1, 3]);
  });

  it('o núcleo do arranjo é a cidade que dá nome a ele (Vitória, não Serra)', () => {
    expect(achar('Vitória').arranjo?.nucleo).toBe(achar('Vitória').codigo);
  });
});
