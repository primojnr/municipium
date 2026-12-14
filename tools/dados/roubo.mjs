// Roubo: vítimas de roubo por mil moradores de 15 anos ou mais, por ano. Desde 2026-12-14, a pedido do dono:
// homicídio e trânsito medem a violência que mata, e faltava "alguma coisa que deixe o ambiente um pouco tenso, mas
// que não chegue num ponto de morte".
//
// Não há dado nacional de roubo por município. O Sinesp (Ministério da Justiça) só abre por município os crimes com
// morte e as tentativas; roubo e furto, só por estado. O seguro de carro da SUSEP (AUTOSEG) foi testado e recusado:
// mistura o carro levado com a peça furtada, e cada seguradora anota de um jeito (Varginha com 85 casos por mil
// carros, Pouso Alegre e Lavras com 8; Rondônia com 1 e indenização média de R$ 48 mil), parou em 2021 e junta num
// "município" só os estados de uma região tarifária. A internação por agressão no SUS também (Juiz de Fora com 26
// em três anos, Belo Horizonte com 5.990: é o jeito de cada hospital codificar).
//
// E o registro da polícia não compara estados: para cada vítima que a pesquisa do IBGE encontra, a polícia de
// Minas e a do Rio Grande do Sul registram um quarto de roubo (0,25 e 0,27), a de São Paulo e a do Rio, mais da
// metade (0,52 e 0,57). Por isso a conta tem dois andares:
//
// 1. O nível vem da PNAD Contínua 2021 (IBGE, módulo de vitimização, SIDRA 8502): pessoas de 15 anos ou mais
//    roubadas nos 12 meses, a mesma pergunta no país inteiro, que conta também quem não foi à polícia. A pesquisa
//    abre por estado, capital e região metropolitana; daí saem até três faixas por estado: a capital, o resto da
//    região metropolitana e o interior. A faixa com coeficiente de variação acima de 30% junta com a vizinha (Santa
//    Catarina, Mato Grosso e Tocantins ficam com o número do estado), e a faixa tirada por diferença com menos de 5
//    mil vítimas também (o IBGE dá o número em milhares). A RIDE de Teresina fica fora porque inclui Timon (MA).
// 2. Dentro da faixa, nos estados que publicam o roubo por município em planilha, a taxa da faixa é dividida pelos
//    roubos registrados por habitante, média de 2024 e 2025: São Paulo (SSP, roubo de veículo, de carga, a banco e
//    outros), Minas (Sejusp, roubo consumado), Rio (ISP, total de roubos) e Rio Grande do Sul (SSP, roubos). Na
//    mesma faixa a polícia é a mesma e registra do mesmo jeito. Os outros estados publicam só PDF ou o total do
//    estado (o Ceará, Fortaleza, região metropolitana e interior), e as cidades deles ficam com a média da faixa.
//
// Em São Paulo, a parte da capital nas vítimas bate nas duas contas (56% na pesquisa, 57% na polícia); em Minas, no
// Rio Grande do Sul e no Rio a polícia põe mais na capital (37% contra 27%, 46% contra 37%, 62% contra 45%), e por
// isso a capital é sempre faixa própria, pela pesquisa.

import fs from 'node:fs';
import path from 'node:path';

export const ANOS_POLICIA = [2024, 2025];
const UA = { 'User-Agent': 'municipium-dados' };
const UA_NAVEGADOR = { 'User-Agent': 'Mozilla/5.0 municipium-dados' };
const UFC = { RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53 };
const DO_UF = { RO: 'de Rondônia', AC: 'do Acre', AM: 'do Amazonas', RR: 'de Roraima', PA: 'do Pará', AP: 'do Amapá', TO: 'do Tocantins', MA: 'do Maranhão', PI: 'do Piauí', CE: 'do Ceará', RN: 'do Rio Grande do Norte', PB: 'da Paraíba', PE: 'de Pernambuco', AL: 'de Alagoas', SE: 'de Sergipe', BA: 'da Bahia', MG: 'de Minas Gerais', ES: 'do Espírito Santo', RJ: 'do Rio de Janeiro', SP: 'de São Paulo', PR: 'do Paraná', SC: 'de Santa Catarina', RS: 'do Rio Grande do Sul', MS: 'de Mato Grosso do Sul', MT: 'de Mato Grosso', GO: 'de Goiás', DF: 'do Distrito Federal' };
const NO_UF = Object.fromEntries(Object.entries(DO_UF).map(([u, t]) => [u, t.replace(/^do /, 'no ').replace(/^da /, 'na ').replace(/^de /, 'em ')]));
const POLICIA = {
  SP: 'Secretaria da Segurança Pública de São Paulo',
  MG: 'Secretaria de Justiça e Segurança Pública de Minas Gerais',
  RJ: 'Instituto de Segurança Pública do Rio de Janeiro',
  RS: 'Secretaria da Segurança Pública do Rio Grande do Sul',
};
const LIMITE_CV = 30; // %
const MINIMO_VITIMAS = 5; // mil, numa faixa tirada por diferença

const norm = (s) => String(s ?? '').replace(/^SANT'ANA/i, 'SANTANA').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (v, casas = 1) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

async function baixar(url, headers = UA) {
  for (let t = 0; ; t++) {
    try {
      const r = await fetch(url, { headers });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (t >= 3) throw e;
      await dorme(3000);
    }
  }
}
async function guardado(dir, nome, fazer) {
  const f = path.join(dir, nome);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const v = await fazer();
  fs.writeFileSync(f, JSON.stringify(v));
  return v;
}
async function arquivo(dir, nome, url, headers) {
  const f = path.join(dir, nome);
  if (!fs.existsSync(f)) fs.writeFileSync(f, await baixar(url, headers));
  return fs.readFileSync(f);
}
const json = async (url, headers) => JSON.parse((await baixar(url, headers)).toString('utf8'));

/** PNAD 2021: mil vítimas e coeficiente de variação, por estado (N3), capital (N6) e região metropolitana (N7). */
async function pesquisa(dir) {
  return guardado(dir, 'pnad-8502.json', async () => {
    const j = await json('https://servicodados.ibge.gov.br/api/v3/agregados/8502/periodos/2021/variaveis/12452%7C12453?localidades=N3%5Ball%5D%7CN6%5Ball%5D%7CN7%5Ball%5D');
    const o = {};
    for (const v of j) for (const r of v.resultados) for (const x of r.series) {
      const k = `${x.localidade.nivel.id}:${x.localidade.id}`;
      (o[k] ??= { nome: x.localidade.nome })[v.id === '12452' ? 'n' : 'cv'] = Number(Object.values(x.serie)[0]);
    }
    return o;
  });
}

/** Censo 2022: população total e de 15 anos ou mais de todos os municípios, e quem está em cada região metropolitana. */
async function populacao(dir, rms) {
  return guardado(dir, 'populacao.json', async () => {
    const CL = 'classificacao=2%5B6794%5D%7C287%5B100362,93070,93084,93085%5D%7C286%5B113635%5D';
    const pop = {};
    for (const uf of Object.values(UFC)) {
      const j = await json(`https://servicodados.ibge.gov.br/api/v3/agregados/9514/periodos/2022/variaveis/93?localidades=N6%5BN3%5B${uf}%5D%5D&${CL}`);
      for (const r of j[0].resultados) {
        const id = Object.keys(r.classificacoes.find((c) => c.id === '287').categoria)[0];
        for (const x of r.series) (pop[x.localidade.id] ??= {})[id] = Number(x.serie['2022']);
      }
    }
    const out = {};
    for (const [c, o] of Object.entries(pop)) out[c] = { pop: o[100362], p15: o[100362] - o[93070] - o[93084] - o[93085] };
    const rm = {};
    for (const k of rms) {
      const id = k.split(':')[1];
      const j = await json(`https://servicodados.ibge.gov.br/api/v3/agregados/9514/periodos/2022/variaveis/93?localidades=N6%5BN7%5B${id}%5D%5D&classificacao=2%5B6794%5D%7C287%5B100362%5D%7C286%5B113635%5D`);
      rm[k] = j[0].resultados[0].series.map((x) => x.localidade.id);
    }
    return { pop: out, rm };
  });
}

/** Roubos registrados por município (código IBGE → média por ano), nos estados que publicam planilha. */
async function policia(dir, cidades, xlsx) {
  const nomes = await guardado(dir, 'municipios-ibge.json', async () => Object.fromEntries((await json('https://servicodados.ibge.gov.br/api/v1/localidades/municipios')).map((m) => [String(m.id), m.nome])));
  const porNome = (uf) => new Map(Object.entries(nomes).filter(([c]) => c.startsWith(String(UFC[uf]))).map(([c, n]) => [norm(n), c]));
  const media = (porAno) => Object.fromEntries(Object.entries(porAno).map(([c, a]) => [c, ANOS_POLICIA.reduce((s, y) => s + (a[y] ?? 0), 0) / ANOS_POLICIA.length]));
  const res = {};

  // Minas: crimes violentos da Sejusp (dados.mg.gov.br), um CSV por ano, com o código do município (6 dígitos)
  res.MG = await guardado(dir, `mg-${ANOS_POLICIA.join('-')}.json`, async () => {
    const pac = await json('https://dados.mg.gov.br/api/3/action/package_show?id=crimes-violentos', UA_NAVEGADOR);
    const seis = new Map(Object.keys(nomes).filter((c) => c.startsWith('31')).map((c) => [c.slice(0, 6), c]));
    const a = {};
    for (const ano of ANOS_POLICIA) {
      const r = pac.result.resources.find((x) => x.name.trim() === `Crimes Violentos ${ano}`);
      if (!r) throw new Error(`Sejusp sem o ano ${ano}`);
      for (const l of (await baixar(r.url, UA_NAVEGADOR)).toString('utf8').split(/\r?\n/).slice(1)) {
        const f = l.split(';');
        if (norm(f[1]) !== 'ROUBO CONSUMADO') continue;
        const c = seis.get(f[3]);
        if (c) (a[c] ??= {})[ano] = (a[c][ano] ?? 0) + (Number(f[0]) || 0);
      }
    }
    return media(a);
  });

  // Rio: base mensal por município do ISP, com o código do IBGE
  res.RJ = await guardado(dir, `rj-${ANOS_POLICIA.join('-')}.json`, async () => {
    const L = (await baixar('https://www.ispdados.rj.gov.br/Arquivos/BaseMunicipioMensal.csv', UA_NAVEGADOR)).toString('latin1').split(/\r?\n/);
    const cab = L[0].split(';').map((x) => x.replace(/"/g, ''));
    const iC = cab.indexOf('fmun_cod'), iA = cab.indexOf('ano'), iR = cab.indexOf('total_roubos');
    const a = {};
    for (const l of L.slice(1)) {
      const f = l.split(';').map((x) => x.replace(/"/g, ''));
      const ano = Number(f[iA]);
      if (!ANOS_POLICIA.includes(ano)) continue;
      (a[f[iC]] ??= {})[ano] = (a[f[iC]][ano] ?? 0) + (Number(f[iR]) || 0);
    }
    return media(a);
  });

  // Rio Grande do Sul: indicadores criminais da SSP, uma planilha por ano (fato consumado), pelo nome do município
  res.RS = await guardado(dir, `rs-${ANOS_POLICIA.join('-')}.json`, async () => {
    const pagina = (await baixar('https://ssp.rs.gov.br/indicadores-criminais', UA_NAVEGADOR)).toString('utf8');
    const nome = porNome('RS');
    const a = {};
    for (const ano of ANOS_POLICIA) {
      const href = [...pagina.matchAll(/href="([^"]+\.xlsx)"/g)].map((m) => m[1]).find((h) => new RegExp(`municipios?-ano-${ano}|por-municipio-${ano}`).test(h));
      if (!href) throw new Error(`SSP-RS sem a planilha de ${ano}`);
      const p = xlsx(await arquivo(dir, `rs-${ano}.xlsx`, href.startsWith('http') ? href : 'https://ssp.rs.gov.br' + href, UA_NAVEGADOR));
      const L = p.linhas(String(ano));
      const cab = L.find((l) => /Munic/.test(l.A ?? ''));
      const col = Object.keys(cab).find((k) => /^\s*Roubos\s*$/.test(cab[k]));
      for (const l of L.slice(L.indexOf(cab) + 1)) {
        const c = nome.get(norm(l.A));
        if (c) (a[c] ??= {})[ano] = Number(l[col]) || 0;
      }
    }
    return media(a);
  });

  // São Paulo: a consulta mensal do site da SSP, por município e pelas regiões da capital e da Grande São Paulo
  {
    const f = path.join(dir, `sp-${ANOS_POLICIA.join('-')}.json`);
    const sp = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { mun: {}, faixas: null };
    const base = 'https://www.ssp.sp.gov.br/v1/';
    const roubos = async (ano, tipo, id) => {
      const j = await json(`${base}OcorrenciasMensais/RecuperaDadosMensaisAgrupados?ano=${ano}&grupoDelito=6&tipoGrupo=${encodeURIComponent(tipo)}&idGrupo=${id}`, UA_NAVEGADOR);
      await dorme(1000);
      return (j.data?.[0]?.listaDados ?? []).filter((x) => /^ROUBO/.test(x.delito.delito) && !/SEGUIDO DE MORTE|LATROC/.test(x.delito.delito)).reduce((s, x) => s + x.total, 0);
    };
    const porAno = async (tipo, id) => { const a = {}; for (const ano of ANOS_POLICIA) a[ano] = await roubos(ano, tipo, id); return a; };
    const m = (a) => ANOS_POLICIA.reduce((s, y) => s + a[y], 0) / ANOS_POLICIA.length;
    if (!sp.faixas) {
      // região 1 = a capital; 2 = Grande São Paulo sem a capital; o interior é o resto do estado
      const est = m(await porAno('ESTADO', 0)), capital = m(await porAno('REGIÃO', 1)), rm = m(await porAno('REGIÃO', 2));
      sp.faixas = { capital, rm, interior: est - capital - rm };
    }
    const faltam = cidades.filter((c) => c.uf === 'SP' && sp.mun[String(c.codigo)] == null);
    if (faltam.length) {
      const muns = new Map((await json(base + 'Municipios/RecuperaMunicipios', UA_NAVEGADOR)).data.map((x) => [norm(x.nome), x.codMunicipio]));
      for (const c of faltam) {
        const id = muns.get(norm(c.nome));
        if (id) sp.mun[String(c.codigo)] = m(await porAno('MUNICÍPIO', id));
      }
    }
    fs.writeFileSync(f, JSON.stringify(sp));
    res.SP = { ...sp.mun, _faixas: sp.faixas };
  }
  return res;
}

/**
 * Por cidade: { v, ano, fonte, obs }. cidades: [{ codigo, nome, uf }]. xlsx: o leitor de planilha de baixar.mjs.
 * São Paulo pede cada cidade do grupo, dois anos, uma consulta por segundo: uns 5 minutos na primeira vez.
 */
export async function rouboPorCidade(cidades, { cache, xlsx, log = () => {} }) {
  const dir = path.join(cache, 'roubo');
  fs.mkdirSync(dir, { recursive: true });
  const vit = await pesquisa(dir);
  const rms = Object.keys(vit).filter((k) => k.startsWith('N7:'));
  const { pop, rm } = await populacao(dir, rms);
  const pol = await policia(dir, cidades, xlsx);
  const soma = (cods, f) => cods.reduce((s, c) => s + (pop[c]?.[f] ?? 0), 0);
  const nomeCidade = new Map(cidades.map((c) => [String(c.codigo), c.nome]));

  const faixas = {};
  for (const [uf, cod] of Object.entries(UFC)) {
    const todos = Object.keys(pop).filter((c) => c.startsWith(String(cod)));
    const est = vit[`N3:${cod}`];
    const capK = Object.keys(vit).find((k) => k.startsWith(`N6:${cod}`));
    const cap = vit[capK], capC = capK?.slice(3);
    const rmK = rms.find((k) => rm[k]?.includes(capC));
    const rmV = rmK && vit[rmK];
    const faixa = (tipo, cods, n) => ({ tipo, cods, n, taxa: (n * 1e6) / soma(cods, 'p15') });
    let fx;
    if (todos.length === 1) fx = [faixa('estado', todos, est.n)];
    else if (rmV && rmV.cv <= LIMITE_CV && cap.cv <= LIMITE_CV) {
      fx = [faixa('capital', [capC], cap.n), faixa('rm', rm[rmK].filter((c) => c !== capC), rmV.n - cap.n), faixa('interior', todos.filter((c) => !rm[rmK].includes(c)), est.n - rmV.n)];
      if (fx[1].n < MINIMO_VITIMAS || fx[2].n < MINIMO_VITIMAS) fx = [fx[0], faixa('foraCapital', [...fx[1].cods, ...fx[2].cods], fx[1].n + fx[2].n)];
    } else if (rmV && rmV.cv <= LIMITE_CV) fx = [faixa('rmToda', rm[rmK], rmV.n), faixa('interior', todos.filter((c) => !rm[rmK].includes(c)), est.n - rmV.n)];
    else if (cap && cap.cv <= LIMITE_CV) fx = [faixa('capital', [capC], cap.n), faixa('foraCapital', todos.filter((c) => c !== capC), est.n - cap.n)];
    else fx = [faixa('estado', todos, est.n)];
    // o que sobra fora da capital com menos de 5 mil vítimas fica com o número do estado
    if (fx.length === 2 && fx[1].n < MINIMO_VITIMAS) fx[1] = { ...fx[1], tipo: 'estado', taxa: (est.n * 1e6) / soma(todos, 'p15') };
    if (fx[0].tipo === 'rmToda' && fx[1].n < MINIMO_VITIMAS) fx = [faixa('estado', todos, est.n)];
    const capNome = nomeCidade.get(capC) ?? cap?.nome?.replace(/ - [A-Z]{2}$/, '');
    for (const f of fx) {
      f.nome = {
        capital: `em ${capNome}`,
        rm: `no resto da região metropolitana de ${capNome}`,
        rmToda: `na região metropolitana de ${capNome}`,
        interior: `no interior ${DO_UF[uf]}`,
        foraCapital: `${NO_UF[uf]} fora de ${capNome}`,
        estado: `no estado ${DO_UF[uf]}`,
      }[f.tipo];
    }
    faixas[uf] = fx;
  }

  const out = new Map();
  for (const c of cidades) {
    const cod = String(c.codigo);
    const f = faixas[c.uf].find((x) => x.cods.includes(cod));
    if (!f) continue;
    const p = pol[c.uf];
    if (p && f.cods.length > 1 && p[cod] != null) {
      const totF = p._faixas?.[f.tipo] ?? f.cods.reduce((s, k) => s + (p[k] ?? 0), 0);
      const pcF = totF / soma(f.cods, 'pop'), pcC = p[cod] / pop[cod].pop;
      out.set(c.codigo, {
        v: f.taxa * (pcC / pcF),
        ano: '2021',
        fonte: `IBGE, PNAD Contínua 2021 (vitimização); ${POLICIA[c.uf]}, ${ANOS_POLICIA.join(' e ')}`,
        obs: `O IBGE estima ${fmt(f.taxa)} vítimas de roubo por mil ${f.nome} (2021). A polícia ${DO_UF[c.uf]} registrou na cidade ${fmt(p[cod], 0)} roubos por ano (média de ${ANOS_POLICIA.join(' e ')}), ${fmt(pcC * 1e5, 0)} por 100 mil habitantes, contra ${fmt(pcF * 1e5, 0)} ${f.nome}: o número da cidade é o do IBGE nessa proporção.`,
      });
    } else {
      out.set(c.codigo, {
        v: f.taxa,
        ano: '2021',
        fonte: 'IBGE, PNAD Contínua 2021 (vitimização)',
        obs: f.tipo === 'capital' || (f.tipo === 'estado' && f.cods.length === 1)
          ? `Número da própria cidade na pesquisa de vitimização do IBGE (2021).`
          : `É a média ${f.nome.replace(/^(no|na|em) /, (x) => ({ 'no ': 'do ', 'na ': 'da ', 'em ': 'de ' })[x])} na pesquisa de vitimização do IBGE (2021): ${p ? 'a cidade não aparece na planilha da polícia' : 'o estado não publica o roubo por município em planilha'}, e as cidades da mesma faixa ficam com o mesmo número.`,
      });
    }
  }
  return out;
}
