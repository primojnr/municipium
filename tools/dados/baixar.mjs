// Baixa os dados públicos das cidades da lista (tools/dados/cidades.json), das MAIORES cidades do
// Brasil pelo Censo 2022 e de todas as capitais, e grava src/data/cidades.json.
// Também grava public/municipios.json (todos os municípios, com coordenadas da sede) para a busca de lugares.
//
// Uso: node tools/dados/baixar.mjs
//
// Fontes (todas abertas, sem chave):
// - IBGE SIDRA (API de agregados v3): Censo 2022, Censo 2010, PIB dos Municípios, Cadastro Central de Empresas.
// - Cadastro Central de Empresas também dá os restaurantes, bares e cultura (vida urbana) e os organizadores de eventos (turismo).
// - Ministério do Turismo, Mapa do Turismo Brasileiro: visitas estimadas e empregos em hospedagem.
// - IBGE Cidades/Panorama (API de pesquisas v1): saneamento, arborização, área de risco, área urbanizada,
//   escolarização, internações por diarreia, população ocupada, mortalidade infantil, hierarquia urbana.
// - Ipeadata (Atlas da Violência): taxas de homicídios e de mortes no trânsito por 100 mil habitantes.
// - MIDR, Atlas Digital de Desastres (base do S2iD): reconhecimentos federais de desastre.
// - MapBiomas, Coleção 11: vegetação nativa por município. Natural Earth: linha de costa.
// - Open-Meteo: clima de dez anos (reanálise ERA5) e qualidade do ar (CAMS).
// - Coordenadas da sede: kelvins/municipios-brasileiros (derivado do IBGE).
// - INEP, Indicador Criança Alfabetizada: alunos do 2º ano alfabetizados, por município e por estado.
// - CNES e OSRM: UTI ao alcance, os leitos de UTI do SUS a até duas horas de estrada (tools/dados/uti.mjs).
// - IBGE (PNAD Contínua 2021, vitimização) e as polícias de SP, MG, RJ e RS: roubo (tools/dados/roubo.mjs).
// - FipeZAP: aluguel e venda por m²; onde ele não mede, os anúncios do Chaves na Mão pelo servidor MCP que o
//   próprio site abre aos agentes (tools/dados/chaves.mjs; com --chaves, pergunta o que falta no cache).

import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formaDasCidades } from './forma.mjs';
import { lugaresDasCidades, COMERCIO_PERTO } from './cnefe.mjs';
import { utiAoAlcance, LONGE_MIN } from './uti.mjs';
import { pracasPerto } from './vizinhanca.mjs';
import { terraBaixa } from './relevo.mjs';
import { ladeiraDasCidades, PLANO } from './ladeira.mjs';
import { setoresDeRisco, riscoPorCidade, avisoRisco } from './risco.mjs';
import { rouboPorCidade } from './roubo.mjs';
import { minutosAte, aeroportoDaCidade, candidatos, horas, TODO_DIA } from './estrada.mjs';
import { baixarChaves, precosChaves } from './chaves.mjs';
import { calorExtremo, avisoOnda, arSeco, avisoSeco } from './calor.mjs';
import { conferirSedes } from './sedes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/data/cidades.json');
const OUT_MUN = path.join(ROOT, 'public/municipios.json');
const LIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/dados/cidades.json'), 'utf8'));
/** Quantas das maiores cidades do Brasil entram além da lista. */
const MAIORES = 100;
const CACHE = path.join(ROOT, 'tools/dados/cache');

const UF = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Pedido à API de agregados do IBGE com muitas cidades: o endereço tem limite (uns 4.200 caracteres) e com as
 * 503 cidades passa dele (HTTP 500, desde 2026-12-12). Vai em lotes de 250, e as séries se juntam como se
 * fosse um pedido só (cada variável e cada combinação de categorias com as cidades de todos os lotes).
 */
const LOTE_IBGE = 250;
/**
 * Nas tabelas do IBGE o traço é zero ("dado numérico igual a zero não resultante de arredondamento"), e não falta
 * de dado: até 2026-12-12 o script o lia como "sem informação", e a cidade sem nenhuma rua com ciclovia (São
 * Lourenço, Santa Adélia, Barra do Piraí e 34 das novas) ficava fora da conta em vez de valer zero.
 */
function tracoEZero(j) {
  for (const v of Array.isArray(j) ? j : []) for (const r of v.resultados ?? []) for (const s of r.series ?? [])
    for (const k of Object.keys(s.serie ?? {})) if (s.serie[k] === '-') s.serie[k] = '0';
  return j;
}
async function get(url, kind = 'json', tries = 4) {
  const agregado = kind === 'json' && /\/api\/v3\/agregados\//.test(url);
  const m = agregado ? /localidades=N6%5B([\d,]+)%5D/.exec(url) : null;
  const codigos = m ? m[1].split(',') : [];
  if (codigos.length <= LOTE_IBGE) {
    const j = await get1(url, kind, tries);
    return agregado ? tracoEZero(j) : j;
  }
  const chave = (r) => r.classificacoes.map((c) => `${c.id}:${Object.keys(c.categoria).join(',')}`).join('|');
  let out = null;
  for (let i = 0; i < codigos.length; i += LOTE_IBGE) {
    const j = await get1(url.replace(m[0], `localidades=N6%5B${codigos.slice(i, i + LOTE_IBGE).join(',')}%5D`), kind, tries);
    if (!out) {
      out = j;
      continue;
    }
    for (const v of j) {
      const alvo = out.find((x) => x.id === v.id);
      if (!alvo) {
        out.push(v);
        continue;
      }
      for (const r of v.resultados) {
        const ra = alvo.resultados.find((x) => chave(x) === chave(r));
        if (ra) ra.series.push(...r.series);
        else alvo.resultados.push(r);
      }
    }
  }
  return tracoEZero(out);
}
async function get1(url, kind = 'json', tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'municipium-comparador' } });
      if (res.status === 429) {
        await sleep(5000 * (i + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return kind === 'json' ? await res.json() : await res.text();
    } catch (e) {
      if (i === tries - 1) throw new Error(`${url}: ${e.message}`);
      await sleep(1500 * (i + 1));
    }
  }
}
const log = (...a) => console.log(...a);
/** Resposta guardada em disco (clima e ar não mudam entre uma rodada e outra). */
async function cached(nome, url) {
  const f = path.join(CACHE, nome);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const j = await get(url);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(j));
  return j;
}
const num = (s) => (s === null || s === undefined || s === '-' || s === '...' || s === 'X' || s === '' ? null : Number(String(s).replace(',', '.')));
/** Número grande por extenso curto: 1,2 milhão, 340 mil, 8.500. */
/** Quantidade com o nome da coisa: 20,7 milhões de moradores, 340 mil moradores. */
const quantos = (v, coisa) => `${milhares(v)}${v >= 1e6 ? ' de' : ''} ${coisa}`;
const milhares = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${v >= 2e6 ? 'milhões' : 'milhão'}` : v >= 1e4 ? `${Math.round(v / 1e3)} mil` : Math.round(v).toLocaleString('pt-BR'));

// ---------------------------------------------------------------- municípios
log('Municípios e coordenadas…');
const csv = await get('https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv', 'text');
const rows = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
const municipios = rows.map((r) => ({ codigo: Number(r[0]), nome: r[1], uf: UF[Number(r[5])], lat: Number(r[2]), lon: Number(r[3]), capital: r[4] === '1' }));
fs.mkdirSync(path.dirname(OUT_MUN), { recursive: true });
// lista compacta: [código, nome, UF, lat, lon]
fs.writeFileSync(OUT_MUN, JSON.stringify(municipios.map((m) => [m.codigo, m.nome, m.uf, m.lat, m.lon])));
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const daLista = LIST.map((item) => {
  const [nome, uf] = item.split('/');
  const m = municipios.find((x) => norm(x.nome) === norm(nome) && x.uf === uf.trim());
  if (!m) throw new Error(`Município não encontrado: ${item}`);
  return m;
});
// as maiores do Brasil pela população do Censo 2022
log('As maiores cidades…');
const todas = await get('https://servicodados.ibge.gov.br/api/v3/agregados/4714/periodos/2022/variaveis/93?localidades=N6%5Ball%5D');
const maiores = todas[0].resultados[0].series
  .map((x) => ({ codigo: Number(x.localidade.id), pop: Number(x.serie['2022']) }))
  .sort((a, b) => b.pop - a.pop)
  .slice(0, MAIORES)
  .map((x) => municipios.find((m) => m.codigo === x.codigo))
  .filter(Boolean);
const popDe = new Map(todas[0].resultados[0].series.map((x) => [x.localidade.id, Number(x.serie['2022']) || 0]));

// ---------------------------------------------------------------- rede urbana (REGIC 2018) e arranjos populacionais
// O REGIC dá a cada município o nível na rede urbana (Metrópole, Capital Regional, Centro Subregional…) e diz
// se ele faz parte de um arranjo populacional: municípios vizinhos tão ligados (mancha urbana contínua, muita
// gente que mora num e trabalha no outro) que funcionam como uma cidade só. O arranjo inteiro tem um nível;
// o núcleo é o município mais populoso dele (Santos na Baixada Santista, Foz do Iguaçu no arranjo com o
// Paraguai). Vem do IBGE Cidades, indicador 87529, guardado em cache (apague para baixar de novo).
log('Rede urbana (REGIC)…');
const regic = await (async () => {
  const f = path.join(CACHE, 'regic-todos.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const out = {};
  const codes = municipios.map((m) => String(m.codigo).slice(0, 6));
  for (let i = 0; i < codes.length; i += 250) {
    const j = await get(`https://servicodados.ibge.gov.br/api/v1/pesquisas/indicadores/87529/resultados/${codes.slice(i, i + 250).join('%7C')}`);
    for (const x of j[0].res) {
      const anos = Object.keys(x.res).sort();
      out[x.localidade] = x.res[anos[anos.length - 1]];
    }
  }
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(out));
  return out;
})();
const arranjoDe = new Map(); // código → nome do arranjo
const membros = new Map(); // nome do arranjo → códigos dos municípios
const nivelDe = new Map(); // código → '1A', '2C', '3A'…
for (const m of municipios) {
  const s = regic[String(m.codigo).slice(0, 6)];
  if (!s) continue;
  nivelDe.set(m.codigo, /\((\w+)\)/.exec(s)?.[1]);
  const a = / - Município integrante do (Arranjo Populacional .+)$/.exec(s)?.[1];
  if (!a) continue;
  arranjoDe.set(m.codigo, a);
  (membros.get(a) ?? membros.set(a, []).get(a)).push(m.codigo);
}
const municipioDe = new Map(municipios.map((m) => [m.codigo, m]));
// O núcleo é a cidade que dá nome ao arranjo ("Arranjo Populacional de Vitória/ES"), desde 2026-12-05: pelo
// mais populoso, a Grande Vitória tinha Serra no centro e a capital como "colada". Arranjo com dois nomes
// ("de Petrolina/PE - Juazeiro/BA") ou nome que não bate com um município fica com o mais populoso.
const nucleoDe = new Map(); // nome do arranjo → código do núcleo
const nucleoMudou = [];
for (const [a, l] of membros) {
  const populoso = l.reduce((x, y) => ((popDe.get(String(y)) ?? 0) > (popDe.get(String(x)) ?? 0) ? y : x));
  const m = /^Arranjo Populacional de (.+)\/([A-Z]{2})$/.exec(a);
  const nomeado = m && !m[1].includes(' - ') ? l.find((c) => norm(municipioDe.get(c).nome) === norm(m[1]) && municipioDe.get(c).uf === m[2]) : undefined;
  nucleoDe.set(a, nomeado ?? populoso);
  if (nomeado && nomeado !== populoso) nucleoMudou.push(`${municipioDe.get(nomeado).nome} (no lugar de ${municipioDe.get(populoso).nome})`);
}
if (nucleoMudou.length) log(`  núcleo pelo nome do arranjo: ${nucleoMudou.join(', ')}`);
/** Os municípios da mancha urbana da cidade (o arranjo populacional dela) e o núcleo; cidade fora de arranjo é só ela. */
function mancha(codigo) {
  const a = arranjoDe.get(codigo);
  if (!a) return { membros: [codigo], nucleo: codigo, arranjo: null };
  return { membros: membros.get(a), nucleo: nucleoDe.get(a), arranjo: a };
}
// os polos: Metrópoles, Capitais Regionais, Centros Subregionais e Centros de Zona, A e B; de cada arranjo, só o
// núcleo (o Centro Subregional B entrou em 2026-12-12 e os Centros de Zona em 2026-12-13, a pedido do dono)
const POLOS = new Set(['1A', '1B', '1C', '2A', '2B', '2C', '3A', '3B', '4A', '4B']);
const polos = municipios
  .filter((m) => POLOS.has(nivelDe.get(m.codigo)) && mancha(m.codigo).nucleo === m.codigo)
  .sort((x, y) => (popDe.get(String(y.codigo)) ?? 0) - (popDe.get(String(x.codigo)) ?? 0));
// e os Centros Locais grandes (desde 2026-12-13, a pedido do dono, que deu por falta de Mariana): a cidade de 50 mil
// moradores ou mais, fora de arranjo, que o REGIC põe no último nível porque as vizinhas não vão a ela, vão a outra
// (Mariana a Ouro Preto e a Belo Horizonte; Cametá a Belém). Eram 55; a menor cidade do grupo, Chiapetta, tem 3.913
const LOCAL_GRANDE = 50000;
const locaisGrandes = municipios
  .filter((m) => nivelDe.get(m.codigo) === '5' && !arranjoDe.has(m.codigo) && (popDe.get(String(m.codigo)) ?? 0) >= LOCAL_GRANDE)
  .sort((x, y) => (popDe.get(String(y.codigo)) ?? 0) - (popDe.get(String(x.codigo)) ?? 0));

const escolhidas = [...daLista];
for (const m of maiores) if (!escolhidas.some((x) => x.codigo === m.codigo)) escolhidas.push(m);
// todas as capitais entram, mesmo as menores que as maiores do Brasil (Vitória, Palmas, Boa Vista…)
const capitais = municipios.filter((m) => m.capital).sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
for (const m of capitais) if (!escolhidas.some((x) => x.codigo === m.codigo)) escolhidas.push(m);
// e os polos da rede urbana (desde 2026-12-05, a pedido do dono: as cidades que comandam uma região)
for (const m of polos) if (!escolhidas.some((x) => x.codigo === m.codigo)) escolhidas.push(m);
for (const m of locaisGrandes) if (!escolhidas.some((x) => x.codigo === m.codigo)) escolhidas.push(m);
const cities = escolhidas.map((m) => {
  const mc = mancha(m.codigo);
  // arranjo: o núcleo e quantos municípios a mancha tem; a cidade que não é o núcleo é "colada" nele
  const arranjo = mc.arranjo ? { nucleo: mc.nucleo, nome: municipioDe.get(mc.nucleo).nome, uf: municipioDe.get(mc.nucleo).uf, municipios: mc.membros.length } : null;
  return { ...m, arranjo, valores: {} };
});
log(`  ${cities.length} cidades (${daLista.length} da lista, as ${MAIORES} maiores, as capitais, os ${polos.length} polos do REGIC e os ${locaisGrandes.length} Centros Locais de ${LOCAL_GRANDE / 1000} mil ou mais)`);
log(`  coladas numa maior: ${cities.filter((c) => c.arranjo && c.arranjo.nucleo !== c.codigo).length}`);
// a sede que não cai na cidade (Sapezal 62 km ao norte, Petrolândia na cidade que a represa cobriu): ver sedes.mjs
for (const m of await conferirSedes(cities, { unzip, cache: CACHE, log })) {
  const mun = municipioDe.get(m.cidade.codigo);
  mun.lat = m.cidade.lat;
  mun.lon = m.cidade.lon;
}
fs.writeFileSync(OUT_MUN, JSON.stringify(municipios.map((m) => [m.codigo, m.nome, m.uf, m.lat, m.lon])));
const byCode = new Map(cities.map((c) => [String(c.codigo), c]));
const set = (c, id, v, ano, fonte) => {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return;
  c.valores[id] = { v, ano: String(ano), fonte };
};

// ---------------------------------------------------------------- SIDRA
async function sidra(tabela, variaveis, periodo, campos, fonte) {
  const locs = cities.map((c) => c.codigo).join(',');
  const url = `https://servicodados.ibge.gov.br/api/v3/agregados/${tabela}/periodos/${periodo}/variaveis/${variaveis.join('|')}?localidades=N6%5B${locs}%5D`;
  const j = await get(url);
  for (const v of j) {
    const id = campos[v.id];
    if (!id) continue;
    for (const r of v.resultados) {
      for (const s of r.series) {
        const c = byCode.get(s.localidade.id);
        const anos = Object.keys(s.serie).sort();
        const ano = anos[anos.length - 1];
        if (c) set(c, id, num(s.serie[ano]), ano, fonte);
      }
    }
  }
}
log('IBGE SIDRA…');
await sidra(4714, [93, 6318, 614], -1, { 93: 'pop', 6318: 'area', 614: 'densidade' }, 'IBGE, Censo 2022');
await sidra(10097, [10613, 9175], -1, { 10613: 'idadeMediana', 9175: 'envelhecimento' }, 'IBGE, Censo 2022');
await sidra(10091, [2513], -1, { 2513: 'alfabetizacao' }, 'IBGE, Censo 2022');
await sidra(9509, [1606, 10143], -1, { 1606: 'salarioSM', 10143: 'salarioR' }, 'IBGE, Cadastro Central de Empresas');
await sidra(5938, [37], -1, { 37: 'pib' }, 'IBGE, PIB dos Municípios');
await sidra(202, [93], 2010, { 93: 'pop2010' }, 'IBGE, Censo 2010');
// o valor adicionado por setor sai com dois anos de atraso em relação ao PIB
await sidra(5938, [498, 513, 517, 6575, 525], 2021, { 498: 'vaTotal', 513: 'vaAgro', 517: 'vaInd', 6575: 'vaServ', 525: 'vaAdm' }, 'IBGE, PIB dos Municípios');
// água encanada e lixo coletado (Censo 2022, tabela 10099: as outras classificações no total)
{
  const TOTAIS = { 2037: 73829, 11558: 46292, 67: 10972, 2661: 32776, 1: 6795 };
  const pede = async (cl, cat) => {
    const q = Object.entries({ ...TOTAIS, [cl]: cat }).map(([k, v]) => `${k}%5B${v}%5D`).join('%7C');
    const j = await get(`https://servicodados.ibge.gov.br/api/v3/agregados/10099/periodos/2022/variaveis/1000381?localidades=N6%5B${cities.map((c) => c.codigo).join(',')}%5D&classificacao=${q}`);
    return j[0].resultados[0].series;
  };
  for (const s of await pede(2037, 73830)) {
    const c = byCode.get(s.localidade.id);
    if (c) set(c, 'aguaRede', num(s.serie['2022']), '2022', 'IBGE, Censo 2022');
  }
  for (const s of await pede(67, 73827)) {
    const c = byCode.get(s.localidade.id);
    if (c) set(c, 'lixoColetado', num(s.serie['2022']), '2022', 'IBGE, Censo 2022');
  }
}

/**
 * Consulta com classificações: devolve, por município, o valor de cada combinação de categorias.
 * `cl` é { classificação: [categorias] }; val(código, ...categorias) acha a combinação que tem todas.
 */
async function sidraC(tabela, variavel, cl, locs = cities.map((c) => c.codigo).join(','), periodo = -1) {
  const q = Object.entries(cl).map(([k, v]) => `${k}%5B${v.join(',')}%5D`).join('%7C');
  const url = `https://servicodados.ibge.gov.br/api/v3/agregados/${tabela}/periodos/${periodo}/variaveis/${variavel}?localidades=N6%5B${locs}%5D&classificacao=${q}`;
  const j = await get(url);
  const out = new Map();
  for (const v of j) {
    for (const r of v.resultados) {
      const cats = r.classificacoes.map((c) => Object.keys(c.categoria)[0]);
      for (const s of r.series) {
        const ano = Object.keys(s.serie).sort().pop();
        const m = out.get(s.localidade.id) ?? { ano, vals: [] };
        m.vals.push({ cats, v: num(s.serie[ano]) });
        out.set(s.localidade.id, m);
      }
    }
  }
  const val = (code, ...ids) => out.get(String(code))?.vals.find((x) => ids.every((i) => x.cats.includes(String(i))))?.v ?? null;
  return { val, codes: () => [...out.keys()] };
}
const pct = (a, b) => (a === null || b === null || !b ? null : (a / b) * 100);
const soma = (...xs) => (xs.some((x) => x === null) ? null : xs.reduce((s, x) => s + x, 0));
const CENSO = 'IBGE, Censo 2022';

log('Censo 2022: trabalho, formação, deslocamento e moradia…');
{
  const renda = await sidraC(10280, 13537, { 2: [6794], 11913: [96165] });
  const contrib = await sidraC(10264, 4090, { 526: [15349, 15350], 12064: [100971, 12631], 2: [6794], 86: [95251] });
  const nivel = await sidraC(10268, 675, { 2: [6794], 86: [95251], 58: [82072] });
  const secao = await sidraC(10262, 4090, { 11913: [96165], 11805: [95371, 12647, 12648, 12649, 12652] });
  const instr = await sidraC(10061, 2667, { 1568: [120704, 99713], 58: [108866], 2: [6794], 86: [95251] });
  const area = await sidraC(10064, 1920, { 2082: [78032, 77904, 77927, 77954], 58: [95253] });
  const migr = await sidraC(10160, 13435, { 2: [6794], 58: [95253] });
  const estr = await sidraC(10161, 13340, { 2: [6794], 2084: [77842] });
  const local = await sidraC(10329, 13373, { 469: [79176, 12168, 12188], 2: [6794], 386: [9680], 2087: [79177] });
  const meio = await sidraC(10332, 13377, { 2088: [79488, 79193, 79194, 79208, 79209, 79210, 79197], 1568: [120704], 86: [95251] });
  const tempo = await sidraC(10333, 13377, { 537: [31609, 19432, 79191, 79192], 1568: [120704], 58: [95253], 86: [95251] });
  const dom = await sidraC(9936, 381, { 2072: [77584, 77585], 63: [95826, 1055], 125: [2932, 3247] });
  const dorm = await sidraC(9933, 381, { 1975: [73086, 73090], 63: [95826], 125: [2932] });
  const fav = await sidraC(9900, 9612, { 2: [6794], 58: [95253] });
  // esgoto por tipo: adequado = rede geral ou pluvial (com ou sem fossa ligada a ela) e fossa séptica fora da
  // rede, como no Censo 2010 e no Plano Nacional de Saneamento. Até 2026-12-05 vinha do Panorama do IBGE, que no
  // Censo 2022 conta só a rede: São Miguel do Oeste, com 77% das casas em fossa séptica, aparecia com 90% "sem
  // esgoto adequado", e o Sul inteiro caía em Moradia. Corrigido a pedido do dono.
  const esg = await sidraC(6805, 381, { 11558: [46292, 46290, 72112, 72113, 92858, 72114, 72115, 92861] });
  for (const c of cities) {
    const k = c.codigo, pop = c.valores.pop?.v ?? null;
    set(c, 'rendaMediana', renda.val(k, 6794, 96165), 2022, CENSO);
    const ocup = contrib.val(k, 15349, 100971);
    set(c, 'formalidade', pct(contrib.val(k, 15350, 100971), ocup), 2022, CENSO);
    set(c, 'intelectuais', pct(contrib.val(k, 15349, 12631), ocup), 2022, CENSO);
    set(c, 'nivelOcupacao', nivel.val(k, 6794, 95251, 82072), 2022, CENSO);
    const tot = secao.val(k, 96165, 95371);
    set(c, 'conhecimento', pct(soma(secao.val(k, 12647), secao.val(k, 12648), secao.val(k, 12649)), tot), 2022, CENSO);
    set(c, 'artes', pct(secao.val(k, 12652), tot), 2022, CENSO);
    set(c, 'superior', pct(instr.val(k, 99713, 108866), instr.val(k, 120704, 108866)), 2022, CENSO);
    set(c, 'stem', pct(soma(area.val(k, 77904), area.val(k, 77927), area.val(k, 77954)), area.val(k, 78032)), 2022, CENSO);
    set(c, 'chegaram', pct(migr.val(k, 6794, 95253), pop), 2022, CENSO);
    const e = estr.val(k, 6794, 77842);
    set(c, 'estrangeiros', e === null || !pop ? null : (e / pop) * 100000, 2022, CENSO);
    const trab = local.val(k, 79176);
    set(c, 'emCasa', pct(local.val(k, 12168), trab), 2022, CENSO);
    set(c, 'outroMunicipio', pct(local.val(k, 12188), trab), 2022, CENSO);
    const fora = meio.val(k, 79488);
    set(c, 'coletivoAtivo', pct([79193, 79194, 79208, 79209, 79210].reduce((s, i) => s + (meio.val(k, i) ?? 0), 0), fora), 2022, CENSO);
    set(c, 'carro', pct(meio.val(k, 79197), fora), 2022, CENSO);
    set(c, 'longe', pct([19432, 79191, 79192].reduce((s, i) => s + (tempo.val(k, i) ?? 0), 0), tempo.val(k, 31609)), 2022, CENSO);
    const doms = dom.val(k, 77584, 95826, 2932);
    set(c, 'domicilios', doms, 2022, CENSO);
    set(c, 'internet', pct(dom.val(k, 77585, 95826, 2932), doms), 2022, CENSO);
    set(c, 'alugados', pct(dom.val(k, 77584, 1055, 2932), doms), 2022, CENSO);
    set(c, 'apartamentos', pct(dom.val(k, 77584, 95826, 3247), doms), 2022, CENSO);
    set(c, 'apertados', pct(dorm.val(k, 73090), dorm.val(k, 73086)), 2022, CENSO);
    // município sem favela mapeada não aparece na tabela: é zero, não falta de dado
    if (pop) set(c, 'favela', ((fav.val(k, 6794, 95253) ?? 0) / pop) * 100, 2022, CENSO);
    const totEsg = esg.val(k, 46292);
    set(c, 'esgoto', pct(soma(esg.val(k, 46290), esg.val(k, 72112)), totEsg), 2022, CENSO);
    if (c.valores.esgoto) {
      const p = (...ids) => pct(ids.reduce((s, i) => s + (esg.val(k, i) ?? 0), 0), totEsg).toFixed(1).replace('.', ',');
      c.valores.esgoto.obs = `Rede de esgoto ${p(46290)}%, fossa séptica ${p(72112)}%, fossa rudimentar ou buraco ${p(72113)}%, vala, rio ou outra forma ${p(92858, 72114, 72115)}%, sem banheiro ${p(92861)}%.`;
    }
  }
}

// trajeto até 30 minutos, creche e rua completa (desde 2026-12-04)
log('Censo 2022: trajeto, creche e entorno…');
{
  // tempo habitual de casa ao trabalho: até 5 min, de 6 a 15 e de 15 a 30
  const tempo = await sidraC(10333, 13377, { 537: [31609, 19429, 79189, 79190], 1568: [120704], 58: [95253], 86: [95251] });
  // crianças de 0 a 3 anos na escola ou creche, sobre as crianças de 0 a 3 anos
  const creche = await sidraC(10057, 13282, { 11798: [95300], 58: [99749], 2: [6794], 86: [95251] });
  const bebes = await sidraC(9514, 93, { 2: [6794], 287: [6557, 6558, 6559, 6560], 286: [113635] });
  // entorno dos domicílios (setores urbanos pesquisados): via pavimentada, iluminação, calçada, ponto de ônibus
  // e bueiro (boca de lobo: por onde a chuva escoa); desde 2026-12-06, a pedido do dono (a cidade para as pessoas):
  // calçada sem obstáculo, rampa para cadeirante, via sinalizada para bicicleta e 3 ou mais árvores na face da quadra
  const entorno = await sidraC(9585, 9599, { 11275: [91176], 14: [200, 72246, 72254, 72266, 72258, 72250, 72271, 72274, 72262, 72280, 72281] });
  for (const c of cities) {
    const k = c.codigo;
    const ate30 = soma(tempo.val(k, 19429), tempo.val(k, 79189), tempo.val(k, 79190));
    set(c, 'ate30min', pct(ate30, tempo.val(k, 31609)), 2022, CENSO);
    const pequenos = soma(...[6557, 6558, 6559, 6560].map((i) => bebes.val(k, i)));
    set(c, 'creche', pct(creche.val(k, 95300), pequenos), 2022, CENSO);
    const dom = entorno.val(k, 200);
    const [pav, luz, calc, onibus] = [72246, 72254, 72266, 72258].map((i) => pct(entorno.val(k, i), dom));
    if (pav !== null && luz !== null && calc !== null) {
      set(c, 'ruaCompleta', (pav + luz + calc) / 3, 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
      c.valores.ruaCompleta.obs = `Pavimentada ${pav.toFixed(1).replace('.', ',')}%, com iluminação ${luz.toFixed(1).replace('.', ',')}%, com calçada ${calc.toFixed(1).replace('.', ',')}%.`;
    }
    // cada parte também sozinha: a nota olha a falta de calçada e de pavimento, uma a uma
    set(c, 'pavimentada', pav, 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'iluminacao', luz, 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'calcada', calc, 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'pontoOnibus', onibus, 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'bueiro', pct(entorno.val(k, 72250), dom), 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'calcadaLivre', pct(entorno.val(k, 72271), dom), 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'rampa', pct(entorno.val(k, 72274), dom), 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'ciclovia', pct(entorno.val(k, 72262), dom), 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
    set(c, 'arvores3', pct(soma(entorno.val(k, 72280), entorno.val(k, 72281)), dom), 2022, 'IBGE, Censo 2022 (entorno dos domicílios)');
  }
}

// ---------------------------------------------------------------- Panorama (IBGE Cidades)
const PANORAMA = {
  60029: ['arborizacao', 'IBGE, Censo 2022'],
  60045: ['escolarizacao', 'IBGE, Censo 2022'],
  93371: ['risco', 'IBGE e Cemaden, População em áreas de risco'],
  60032: ['diarreia', 'DataSUS, via IBGE Cidades'],
  60036: ['ocupada', 'IBGE, Cadastro Central de Empresas'],
  95335: ['areaUrbanizada', 'IBGE, Áreas Urbanizadas'],
  87529: ['hierarquia', 'IBGE, Regiões de Influência das Cidades'],
  30279: ['mortalidadeInfantil', 'DataSUS, via IBGE Cidades'],
  78187: ['idebIniciais', 'INEP, IDEB da rede pública, via IBGE Cidades'],
  78192: ['idebFinais', 'INEP, IDEB da rede pública, via IBGE Cidades'],
};
// Taxas de casos por ano (mortes de bebês, internações por diarreia): no IBGE o traço é zero, não falta de dado
// (São José do Ouro, sem morte de bebê em 2023, 2024 e 2025, ficava com os 41 por mil de 2022, o último ano com
// alguma), e na cidade pequena um ano sozinho vai de 0 a 60 por mil com dois ou três casos (Rio do Campo, 6 mil
// moradores). Vale a média dos últimos 5 anos publicados (2026-12-13, com as 901).
const TAXA_ANUAL = new Set(['mortalidadeInfantil', 'diarreia']);
const ANOS_TAXA = 5;
const series = new Map(); // id → [{c, res}]
log('IBGE Cidades…');
for (const c of cities) {
  const code6 = String(c.codigo).slice(0, 6);
  const j = await get(`https://servicodados.ibge.gov.br/api/v1/pesquisas/indicadores/${Object.keys(PANORAMA).join('%7C')}/resultados/${code6}`);
  for (const ind of j) {
    const [id, fonte] = PANORAMA[ind.id] ?? [];
    const res = ind.res?.[0]?.res ?? {};
    if (TAXA_ANUAL.has(id)) {
      (series.get(id) ?? series.set(id, []).get(id)).push({ c, res, fonte });
      continue;
    }
    const anos = Object.keys(res).filter((k) => res[k] !== null && res[k] !== '-' && res[k] !== '').sort();
    if (!id || !anos.length) continue;
    const ano = anos[anos.length - 1];
    const raw = res[ano];
    // o IBGE usa 99999999999993 para "não se aplica": na área de risco, é município sem área mapeada pelo Cemaden
    if (id !== 'hierarquia' && num(raw) >= 99999999999990) {
      if (id === 'risco') c.valores.risco = { v: 0, ano: String(ano), fonte, obs: 'Sem área de risco mapeada' };
      continue;
    }
    set(c, id, id === 'hierarquia' ? raw : num(raw), ano, fonte);
  }
}
for (const [id, lista] of series) {
  // o último ano publicado é o último com número em alguma cidade (na cidade sem caso, o ano todo é traço)
  const ultimo = Math.max(...lista.flatMap(({ res }) => Object.keys(res).filter((k) => Number.isFinite(num(res[k])) && res[k] !== '-').map(Number)));
  const anos = Array.from({ length: ANOS_TAXA }, (_, i) => String(ultimo - ANOS_TAXA + 1 + i));
  for (const { c, res, fonte } of lista) {
    const vs = anos.map((a) => (res[a] === '-' ? 0 : res[a] == null || res[a] === '' ? null : num(res[a]))).filter((v) => Number.isFinite(v));
    if (vs.length >= 3) set(c, id, vs.reduce((x, y) => x + y, 0) / vs.length, `${anos[0]}–${anos[anos.length - 1]}`, fonte);
  }
}

// ---------------------------------------------------------------- Ipeadata: homicídios
log('Ipeadata (homicídios)…');
// a API do Ipeadata às vezes fica fora do ar (HTTP 504): a resposta fica guardada em cache; para baixar
// de novo, apague tools/dados/cache/ipea-homicidios.json
// a rodada anterior (src/data/cidades.json) serve de reserva quando a API não responde
const ANTERIOR = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
let hom = { value: [] };
let homReserva = false;
try {
  hom = await cached('ipea-homicidios.json', "https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='AVIOL12_THOMIC')");
} catch (e) {
  if (!ANTERIOR) throw e;
  homReserva = true;
  log(`  Ipeadata fora do ar (${e.message.split(': ').pop()}): ficam os homicídios da rodada anterior`);
}
// a série municipal tem falhas: 2020 zerado e alguns anos com valores impossíveis (Belém com 7 mil
// por 100 mil em 2022). Ano que passa de 4 vezes a mediana do próprio município (e de 100) fica de fora.
const porMunicipio = new Map();
for (const x of hom.value) {
  if (x.NIVNOME !== 'Municípios' || x.VALVALOR === null) continue;
  const ano = Number(x.VALDATA.slice(0, 4));
  if (ano < 2015 || ano === 2020) continue;
  const l = porMunicipio.get(x.TERCODIGO) ?? [];
  l.push({ ano, v: x.VALVALOR });
  porMunicipio.set(x.TERCODIGO, l);
}
/** Média dos três últimos anos válidos de um município. */
function homicidios(codigo) {
  const l = (porMunicipio.get(String(codigo)) ?? []).sort((a, b) => a.ano - b.ano);
  if (!l.length) return null;
  const ord = l.map((x) => x.v).sort((a, b) => a - b);
  const med = ord[ord.length >> 1];
  const ok = l.filter((x) => x.v <= Math.max(100, med * 4)).slice(-3);
  if (!ok.length) return null;
  return { v: ok.reduce((s, x) => s + x.v, 0) / ok.length, ano: `${ok[0].ano}–${ok[ok.length - 1].ano}` };
}
for (const c of cities) {
  const h = homicidios(c.codigo);
  if (h) set(c, 'homicidios', h.v, h.ano, 'Ipea, Atlas da Violência (SIM/DataSUS)');
  else if (homReserva) {
    const a = ANTERIOR.cidades.find((x) => x.codigo === c.codigo)?.valores.homicidios;
    if (a) c.valores.homicidios = a;
  }
}

// ---------------------------------------------------------------- Ipeadata: mortes no trânsito
log('Ipeadata (trânsito)…');
// mesma série do Atlas da Violência (SIM/DataSUS), por município de residência. A série tem anos com
// queda impossível (Juiz de Fora com 1,98 por 100 mil em 2016 e 14,8 em 2017): ano abaixo de um quarto
// ou acima de 4 vezes a mediana do município (desde 2015) fica de fora
{
  let tr = null;
  try {
    tr = await cached('ipea-transito.json', "https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='AVIOL12_TACIDT')");
  } catch (e) {
    if (!ANTERIOR) throw e;
    log(`  Ipeadata fora do ar (${e.message.split(': ').pop()}): ficam as mortes no trânsito da rodada anterior`);
  }
  const por = new Map();
  for (const x of tr?.value ?? []) {
    if (x.NIVNOME !== 'Municípios' || x.VALVALOR === null || !byCode.has(x.TERCODIGO)) continue;
    const ano = Number(x.VALDATA.slice(0, 4));
    if (ano < 2015) continue;
    const l = por.get(x.TERCODIGO) ?? [];
    l.push({ ano, v: x.VALVALOR });
    por.set(x.TERCODIGO, l);
  }
  for (const c of cities) {
    const l = (por.get(String(c.codigo)) ?? []).sort((a, b) => a.ano - b.ano);
    if (!l.length) {
      const a = tr ? null : ANTERIOR?.cidades.find((x) => x.codigo === c.codigo)?.valores.mortesTransito;
      if (a) c.valores.mortesTransito = a;
      continue;
    }
    const ord = l.map((x) => x.v).sort((a, b) => a - b);
    const med = ord[ord.length >> 1];
    const ok = l.filter((x) => x.v >= med / 4 && x.v <= Math.max(60, med * 4)).slice(-3);
    if (!ok.length) continue;
    set(c, 'mortesTransito', ok.reduce((s, x) => s + x.v, 0) / ok.length, `${ok[0].ano}–${ok[ok.length - 1].ano}`, 'Ipea, Atlas da Violência (SIM/DataSUS)');
  }
}

// ---------------------------------------------------------------- leitos (CNES, OpenDataSUS)
log('Leitos (CNES)…');
{
  const ANO_LEITOS = 2024;
  const cache = path.join(ROOT, 'tools/dados/cache', `Leitos_${ANO_LEITOS}.csv`);
  if (!fs.existsSync(cache)) {
    const res = await fetch(`https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/Leitos_SUS/Leitos_${ANO_LEITOS}.csv`);
    if (!res.ok) throw new Error(`Leitos: HTTP ${res.status}`);
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, Buffer.from(await res.arrayBuffer()));
  }
  const text = new TextDecoder('latin1').decode(fs.readFileSync(cache));
  const lines = text.split(/\r?\n/);
  const head = lines[0].split(',').map((h) => h.replace(/"/g, ''));
  const iComp = head.indexOf('COMP'), iUf = head.indexOf('UF'), iMun = head.indexOf('MUNICIPIO');
  const iSus = head.indexOf('LEITOS_SUS'), iTot = head.indexOf('LEITOS_EXISTENTES'), iUti = head.indexOf('UTI_TOTAL_SUS');
  const iUtiT = head.indexOf('UTI_TOTAL_EXIST');
  // as linhas não têm vírgula dentro das aspas nas colunas que usamos? Por segurança, separa respeitando aspas.
  const split = (l) => {
    const out = [];
    let cur = '', q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const rowsL = lines.slice(1).filter(Boolean).map(split);
  // o CNES escreve o município sem apóstrofo ("SANTANA DO LIVRAMENTO") e, às vezes, com o nome antigo ("ITAPAGE",
  // que virou Itapajé): compara só as letras, e o nome antigo vale pelo novo (com as 503, em 2026-12-12)
  // MOJI MIRIM é Mogi Mirim (achado em 2026-12-14, com a UTI ao alcance, que lê o país inteiro)
  const NOME_ANTIGO_CNES = { itapage: 'itapaje', mojimirim: 'mogimirim' };
  const chaveCnes = (nome) => {
    const k = norm(nome).replace(/[^a-z]/g, '');
    return NOME_ANTIGO_CNES[k] ?? k;
  };
  // último mês do ano: retrato de dezembro
  const comp = rowsL.reduce((m, r) => (r[iComp] > m ? r[iComp] : m), '');
  const soma = new Map();
  for (const r of rowsL) {
    if (r[iComp] !== comp) continue;
    const k = `${chaveCnes(r[iMun])}/${r[iUf]}`;
    const s = soma.get(k) ?? { sus: 0, tot: 0, uti: 0, utiT: 0 };
    s.sus += Number(r[iSus]) || 0;
    s.tot += Number(r[iTot]) || 0;
    s.uti += Number(r[iUti]) || 0;
    s.utiT += Number(r[iUtiT]) || 0;
    soma.set(k, s);
  }
  const mes = `${comp.slice(4)}/${comp.slice(0, 4)}`;
  // leito atende a mancha urbana inteira: quem mora em São Gonçalo interna em Niterói, e os leitos do Rio
  // servem a Baixada. Na cidade que faz parte de um arranjo populacional, somam-se os leitos e os moradores
  // de todos os municípios do arranjo (desde 2026-12-05, a pedido do dono)
  const semLeito = [];
  for (const c of cities) {
    const mc = mancha(c.codigo);
    let sus = 0, tot = 0, uti = 0, utiT = 0, pop = 0, achou = false;
    for (const k of mc.membros) {
      const m = municipioDe.get(k);
      const s = m && soma.get(`${chaveCnes(m.nome)}/${m.uf}`);
      if (s) { sus += s.sus; tot += s.tot; uti += s.uti; utiT += s.utiT; achou = true; }
      pop += popDe.get(String(k)) ?? 0;
    }
    if (!pop) continue;
    // a cidade que não aparece no arquivo não tem leito nenhum no CNES (o arquivo traz todo estabelecimento
    // com leito): é zero, e não falta de dado, e a porta da UTI fecha. Com as 956, em 2026-12-13, nove
    // cidades, conferidas pelo código dos 402 estabelecimentos delas (Manduri e Corinto com a Santa Casa
    // desativada). Um nome que não bate também cai aqui: o registro lista quem ficou com zero
    if (!achou) semLeito.push(`${c.nome}/${c.uf}`);
    set(c, 'leitosSUS', (sus / pop) * 1000, mes, 'CNES/DataSUS, OpenDataSUS');
    set(c, 'leitosTotal', (tot / pop) * 1000, mes, 'CNES/DataSUS, OpenDataSUS');
    set(c, 'utiSUS', (uti / pop) * 100000, mes, 'CNES/DataSUS, OpenDataSUS');
    // todos os leitos de UTI, do SUS ou não: zero quer dizer que a cidade não tem UTI nenhuma (aí a UTI do SUS
    // fica sem informação, em src/rank/indicators.ts), e não que a UTI dela é só particular
    set(c, 'utiTotal', (utiT / pop) * 100000, mes, 'CNES/DataSUS, OpenDataSUS');
    if (mc.arranjo) {
      const obs = `Somados no arranjo populacional de ${municipioDe.get(mc.nucleo).nome} (${mc.membros.length} municípios, ${quantos(pop, 'moradores')}): a mancha urbana usa os mesmos hospitais.`;
      for (const id of ['leitosSUS', 'leitosTotal', 'utiSUS', 'utiTotal']) c.valores[id].obs = obs;
    } else if (!achou) {
      for (const id of ['leitosSUS', 'leitosTotal', 'utiSUS', 'utiTotal']) c.valores[id].obs = 'Nenhum leito de internação no CNES: quem precisa interna em outra cidade.';
    }
  }
  if (semLeito.length) log(`  sem leito nenhum no CNES (contam zero): ${semLeito.join(', ')}`);

  // UTI ao alcance (tools/dados/uti.mjs), desde 2026-12-14, a pedido do dono, na revisão do que é injusto por
  // natureza: os leitos de UTI do SUS a até duas horas de estrada, divididos por toda a gente que conta com eles.
  // Lê o país inteiro, não só as cidades do grupo: o leito do polo serve as vizinhas. No hospital público conta
  // toda a UTI que ele tem: o cadastro marca como "não SUS" a UTI de hospital público sem habilitação federal (o
  // Regional do Juruá, em Cruzeiro do Sul, tem 10 leitos e aparece com zero do SUS), e ela atende pelo SUS; no
  // privado e no filantrópico, só os leitos do SUS. Estabelecimento desativado fica de fora.
  log('UTI ao alcance (CNES e OSRM)…');
  const iNat = head.indexOf('NATUREZA_JURIDICA'), iDes = head.indexOf('MOTIVO_DESABILITACAO');
  const codigoCnes = new Map(municipios.map((m) => [`${chaveCnes(m.nome)}/${m.uf}`, m.codigo]));
  const utiMun = new Map();
  for (const r of rowsL) {
    if (r[iComp] !== comp || r[iDes]) continue;
    const n = r[iNat]?.startsWith('1') ? Math.max(Number(r[iUtiT]) || 0, Number(r[iUti]) || 0) : Number(r[iUti]) || 0;
    if (!n) continue;
    const k = codigoCnes.get(`${chaveCnes(r[iMun])}/${r[iUf]}`);
    if (k) utiMun.set(k, (utiMun.get(k) ?? 0) + n);
    else log(`  UTI: município do CNES sem código: ${r[iMun]}/${r[iUf]}`);
  }
  const popNum = new Map([...popDe].map(([k, v]) => [Number(k), v]));
  const alcance = await utiAoAlcance(municipios, popNum, utiMun, cities.map((c) => c.codigo), { pasta: path.join(CACHE, 'uti'), log });
  for (const c of cities) {
    const a = alcance.get(c.codigo);
    if (!a) continue;
    set(c, 'utiAlcance', a.porCemMil, mes, 'CNES/DataSUS, OpenDataSUS; estrada pelo OSRM sobre o OpenStreetMap');
    const proprios = utiMun.get(c.codigo) ?? 0;
    const onde = a.onde != null ? municipioDe.get(a.onde) : null;
    const outros = Math.max(0, a.alcance - 1); // fora a própria cidade ou a mais perto
    const em = outros ? ` Mais ${outros} ${outros === 1 ? 'município' : 'municípios'} com UTI do SUS a até duas horas de estrada.` : '';
    c.valores.utiAlcance.obs = proprios
      ? `${proprios.toLocaleString('pt-BR')} ${proprios === 1 ? 'leito' : 'leitos'} de UTI do SUS na própria cidade.${em}`
      : onde && a.maisPerto != null && a.maisPerto < LONGE_MIN
        ? `Sem UTI do SUS na cidade: a mais perto fica em ${onde.nome}, a ${Math.round(a.maisPerto)} minutos de estrada.${em}`
        : `Nenhuma UTI do SUS a até duas horas de estrada${onde ? `: a mais perto fica em ${onde.nome}` : ''}.`;
  }
}

// ---------------------------------------------------------------- TSE: comparecimento na eleição municipal
log('TSE (comparecimento 2024)…');
{
  const f = path.join(CACHE, 'detalhe_votacao_munzona_2024.zip');
  if (!fs.existsSync(f)) {
    const res = await fetch('https://cdn.tse.jus.br/estatistica/sead/odsele/detalhe_votacao_munzona/detalhe_votacao_munzona_2024.zip');
    if (!res.ok) throw new Error(`TSE: HTTP ${res.status}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  const arquivos = unzip(fs.readFileSync(f));
  const nome = Object.keys(arquivos).find((n) => /BRASIL\.csv$/i.test(n)) ?? Object.keys(arquivos).find((n) => n.endsWith('.csv'));
  const linhas = new TextDecoder('latin1').decode(arquivos[nome]).split(/\r?\n/).filter(Boolean);
  const cab = linhas[0].split(';').map((h) => h.replace(/"/g, ''));
  const ix = (k) => cab.indexOf(k);
  const iT = ix('NR_TURNO'), iUf = ix('SG_UF'), iM = ix('NM_MUNICIPIO'), iC = ix('DS_CARGO'), iA = ix('QT_APTOS'), iP = ix('QT_COMPARECIMENTO');
  const tot = new Map();
  for (const l of linhas.slice(1)) {
    const r = l.split(';').map((x) => x.replace(/"/g, ''));
    // primeiro turno, voto para prefeito: todo eleitor do município vota nele
    if (r[iT] !== '1' || norm(r[iC]) !== 'prefeito') continue;
    const k = `${norm(r[iM])}/${r[iUf]}`;
    const s = tot.get(k) ?? { aptos: 0, comp: 0 };
    s.aptos += Number(r[iA]) || 0;
    s.comp += Number(r[iP]) || 0;
    tot.set(k, s);
  }
  for (const c of cities) {
    const s = tot.get(`${norm(c.nome)}/${c.uf}`);
    if (s?.aptos) set(c, 'comparecimento', (s.comp / s.aptos) * 100, 2024, 'TSE, Estatísticas eleitorais (1º turno, prefeito)');
  }
}

/** Lê um .zip (só os arquivos comprimidos com deflate ou guardados sem compressão). */
function unzip(buf) {
  const out = {};
  // fim do diretório central
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const metodo = buf.readUInt16LE(p + 10), tam = buf.readUInt32LE(p + 20);
    const ln = buf.readUInt16LE(p + 28), lx = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const nomeArq = buf.toString('latin1', p + 46, p + 46 + ln);
    const ini = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const dado = buf.subarray(ini, ini + tam);
    out[nomeArq] = metodo === 8 ? zlib.inflateRawSync(dado) : dado;
    p += 46 + ln + lx + lc;
  }
  return out;
}

// ---------------------------------------------------------------- vida urbana: encontro e cultura (CEMPRE)
// Empresas ativas no Cadastro Central de Empresas do IBGE, por 10 mil habitantes: restaurantes, bares e
// cafés (CNAE 56.11) e cultura (atividades artísticas e de espetáculos, bibliotecas, museus e cinemas).
// Antes vinha do OpenStreetMap, que no Brasil é desenhado por voluntários e falta muito lugar (Juiz de Fora
// tinha 19 lugares de encontro a 2 km do centro); o cadastro conta toda empresa registrada.
log('Vida urbana (CEMPRE)…');
{
  const ENCONTRO = [117551]; // 56.11-2 restaurantes e outros estabelecimentos de alimentação e bebidas
  const CULTURA = [117839, 117846, 117847, 117572]; // 90, 91.01-5, 91.02-3, 59.14-6
  // associações: defesa de direitos sociais (94.30), cultura e arte (94.93), outras, como as de moradores
  // (94.99), e clubes sociais e esportivos (93.12); sem as religiosas, políticas, sindicais e patronais
  const ASSOCIACOES = [117869, 117873, 117874, 117855];
  // Desde 2026-12-05, a pedido do dono, duas correções na conta:
  // - por quem usa: as empresas contam sobre os moradores mais os empregos formais (pessoal ocupado do
  //   cadastro, IBGE Cidades), porque um polo de escritórios (Barueri tem mais empregos que moradores)
  //   parecia ter restaurante e cultura de sobra, quando eles servem a quem vem trabalhar;
  // - pela mancha: na cidade que faz parte de um arranjo populacional, somam-se as empresas, os moradores e
  //   os empregos de todos os municípios do arranjo: quem mora em Osasco janta e vai ao teatro em São Paulo.
  // Mais tarde no mesmo dia, também a pedido do dono, a mancha ficou só para o núcleo: a cidade colada conta
  // o que existe dentro da divisa dela. O dia a dia acontece perto de casa, e somar a metrópole fazia
  // Carapicuíba e Canoas parecerem cheias de restaurante e cultura que são da vizinha. Hospital, UTI e CAPS
  // continuam pela mancha: para uma internação, atravessar a divisa é normal.
  const todos = [...new Set(cities.flatMap((c) => mancha(c.codigo).membros))];
  const soma = new Map(); // código → { e, k, a, ano }
  for (let i = 0; i < todos.length; i += 150) {
    const locs = todos.slice(i, i + 150).join(',');
    const j = await get(`https://servicodados.ibge.gov.br/api/v3/agregados/9418/periodos/-1/variaveis/2585?localidades=N6%5B${locs}%5D&classificacao=12762%5B${[...ENCONTRO, ...CULTURA, ...ASSOCIACOES].join(',')}%5D`);
    for (const r of j[0].resultados) {
      const cat = Number(Object.keys(r.classificacoes[0].categoria)[0]);
      for (const s of r.series) {
        const ano = Object.keys(s.serie).sort().pop();
        // "-" é zero no cadastro
        const v = num(s.serie[ano]) ?? 0;
        const o = soma.get(s.localidade.id) ?? { e: 0, k: 0, a: 0, ano };
        if (ENCONTRO.includes(cat)) o.e += v;
        else if (ASSOCIACOES.includes(cat)) o.a += v;
        else o.k += v;
        soma.set(s.localidade.id, o);
      }
    }
  }
  // empregos formais de cada município: pessoal ocupado sobre a população, em % (IBGE Cidades, indicador 60036)
  const ocupadaDe = new Map();
  for (let i = 0; i < todos.length; i += 250) {
    const j = await get(`https://servicodados.ibge.gov.br/api/v1/pesquisas/indicadores/60036/resultados/${todos.slice(i, i + 250).map((k) => String(k).slice(0, 6)).join('%7C')}`);
    for (const x of j[0].res) {
      const anos = Object.keys(x.res).filter((a) => num(x.res[a]) !== null).sort();
      if (anos.length) ocupadaDe.set(x.localidade, num(x.res[anos[anos.length - 1]]));
    }
  }
  const fonte = 'IBGE, Cadastro Central de Empresas';
  for (const c of cities) {
    const mc = mancha(c.codigo);
    const colada = mc.arranjo && mc.nucleo !== c.codigo;
    const quem = colada ? [c.codigo] : mc.membros;
    let e = 0, k = 0, a = 0, mor = 0, emp = 0, ano = null;
    for (const m of quem) {
      const o = soma.get(String(m)), p = popDe.get(String(m)) ?? 0;
      if (o) { e += o.e; k += o.k; a += o.a; ano ??= o.ano; }
      mor += p;
      emp += (p * (ocupadaDe.get(String(m).slice(0, 6)) ?? 0)) / 100;
    }
    if (!ano || !mor) continue;
    const pessoas = mor + emp;
    const onde = colada
      ? `Contadas só dentro da divisa: a cidade é colada em ${municipioDe.get(mc.nucleo).nome}, e o que é de lá não conta como dela (há ${Math.round((emp / mor) * 100)} empregos formais para cada 100 moradores).`
      : mc.arranjo
      ? `Somadas no arranjo populacional de ${municipioDe.get(mc.nucleo).nome} (${mc.membros.length} municípios), sobre os ${quantos(mor, 'moradores')} e os ${quantos(emp, 'empregos formais')} dele.`
      : `Contadas sobre os moradores e os empregos da cidade: há ${Math.round((emp / mor) * 100)} empregos formais para cada 100 moradores.`;
    set(c, 'encontro', (e / pessoas) * 1e4, ano, fonte);
    c.valores.encontro.obs = `${e.toLocaleString('pt-BR')} empresas. ${onde}`;
    set(c, 'cultura', (k / pessoas) * 1e4, ano, fonte);
    c.valores.cultura.obs = `${k.toLocaleString('pt-BR')} empresas. ${onde}`;
    set(c, 'associacoes', (a / pessoas) * 1e4, ano, fonte);
    c.valores.associacoes.obs = `${a.toLocaleString('pt-BR')} associações e clubes. ${onde}`;
  }
}

// ---------------------------------------------------------------- turismo
const CABECALHOS_TURISMO = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'pt-BR,pt;q=0.9' };
// - Ministério do Turismo, Mapa do Turismo Brasileiro (a base da categorização dos municípios): visitas
//   estimadas de brasileiros e de estrangeiros por ano e empregos em hospedagem. Município fora do Mapa
//   (não aderiu ao programa) fica sem informação.
// - IBGE, Cadastro Central de Empresas: empresas que organizam feiras, congressos, exposições e festas
//   (CNAE 82.30), por 10 mil habitantes.
log('Turismo…');
try {
  const f = path.join(CACHE, 'turismo-mapa.json');
  if (!fs.existsSync(f)) {
    const res = await fetch('https://www.mapa.turismo.gov.br/mapa/rest/publico/regionalizacao/pesquisar', {
      method: 'POST',
      headers: { ...CABECALHOS_TURISMO, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ nuRegiao: null, nuUf: null, nuLocalidade: null, noRegiaoTuristica: null, colCluster: null }),
    });
    if (!res.ok) throw new Error(`Mapa do Turismo: HTTP ${res.status}`);
    // sem os contornos dos municípios, que são quase todo o tamanho da resposta
    const lista = (await res.json()).map(({ geoJson, ...x }) => x);
    fs.writeFileSync(f, JSON.stringify(lista));
  }
  const anos = await fetch('https://www.mapa.turismo.gov.br/mapa/rest/publico/regionalizacao/listar/anos-atualizacao', { headers: CABECALHOS_TURISMO })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  const ano = String(anos.sort().at(-1) ?? new Date().getUTCFullYear());
  const lista = JSON.parse(fs.readFileSync(f, 'utf8'));
  const inteiro = (s) => Number(String(s ?? '').replace(/\./g, ''));
  const CATEGORIA = { 1: 'Município turístico', 2: 'Município com oferta turística complementar', 3: 'Município de apoio ao turismo' };
  const porCodigo = new Map(lista.map((x) => [Number(x.nuMunicipioIbge), x]));
  const fonte = `Ministério do Turismo, Mapa do Turismo Brasileiro (categorização ${ano})`;
  let n = 0;
  for (const c of cities) {
    const x = porCodigo.get(c.codigo), pop = c.valores.pop?.v;
    if (!x || typeof pop !== 'number') continue;
    const onde = `${CATEGORIA[x.coCluster] ?? 'No Mapa do Turismo'}, região turística ${x.noRegiaoTuristica}`;
    set(c, 'visitasNacionais', inteiro(x.qtVisitaNacionalEstimada) / pop, ano, fonte);
    c.valores.visitasNacionais.obs = `${onde}; ${inteiro(x.qtVisitaNacionalEstimada).toLocaleString('pt-BR')} visitas por ano`;
    set(c, 'visitasEstrangeiras', (inteiro(x.qtVisitaInternacionalEstimada) / pop) * 1000, ano, fonte);
    c.valores.visitasEstrangeiras.obs = `${inteiro(x.qtVisitaInternacionalEstimada).toLocaleString('pt-BR')} visitas por ano`;
    set(c, 'empregosHospedagem', (inteiro(x.qtEmprego) / pop) * 1e4, ano, fonte);
    c.valores.empregosHospedagem.obs = `${inteiro(x.qtEmprego).toLocaleString('pt-BR')} empregos em ${inteiro(x.qtEstabelecimento).toLocaleString('pt-BR')} estabelecimentos`;
    n++;
  }
  const fora = cities.filter((c) => !porCodigo.has(c.codigo)).map((c) => c.nome);
  log(`  Mapa do Turismo ${ano}: ${n} cidades${fora.length ? `; fora do Mapa: ${fora.join(', ')}` : ''}`);
} catch (e) {
  log('  Mapa do Turismo falhou:', e.message);
}
{
  const locs = cities.map((c) => c.codigo).join(',');
  const j = await get(`https://servicodados.ibge.gov.br/api/v3/agregados/9418/periodos/-1/variaveis/2585?localidades=N6%5B${locs}%5D&classificacao=12762%5B117769%5D`);
  for (const s of j[0].resultados[0].series) {
    const c = byCode.get(s.localidade.id), pop = c?.valores.pop?.v;
    if (!c || typeof pop !== 'number') continue;
    const ano = Object.keys(s.serie).sort().pop();
    const v = num(s.serie[ano]) ?? 0;
    set(c, 'eventos', (v / pop) * 1e4, ano, 'IBGE, Cadastro Central de Empresas');
    c.valores.eventos.obs = `${v.toLocaleString('pt-BR')} empresas`;
  }
}

// ---------------------------------------------------------------- custo de vida
// Preços públicos, cada um da fonte oficial mais recente. A nota usa o custo sobre a renda da própria
// cidade (src/rank/indicators.ts); aqui só se guarda o preço como veio. Cidade sem o preço fica sem.
// - cesta básica: DIEESE (capitais)
// - aluguel e compra: FipeZAP, preço médio do m² anunciado para alugar e para vender (cidades do índice)
// - gasolina, etanol e botijão de gás: ANP, levantamento semanal por município
// - energia: ANEEL, tarifa residencial (B1) da distribuidora que atende o município, sem impostos
// - água: SINISA (Ministério das Cidades), tarifa média de água por m³
// - renda corrigida: renda mediana do Censo 2022 corrigida pelo IPCA até o mês mais recente
log('custo de vida…');
const NAVEGADOR = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const CABECALHOS = { 'User-Agent': NAVEGADOR, Accept: 'text/html,application/xhtml+xml,application/xml,*/*', 'Accept-Language': 'pt-BR,pt;q=0.9' };
const CACHE_CUSTO = path.join(CACHE, 'custo');
fs.mkdirSync(CACHE_CUSTO, { recursive: true });
const mesAtual = new Date().toISOString().slice(0, 7);
const mmaaaa = (ano, mes) => `${String(mes).padStart(2, '0')}/${ano}`;

/** Baixa um arquivo grande uma vez e guarda em disco com o nome dado. */
async function arquivo(nome, url, pasta = CACHE_CUSTO) {
  fs.mkdirSync(pasta, { recursive: true });
  const f = path.join(pasta, nome);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: CABECALHOS });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(f, buf);
      return buf;
    } catch (e) {
      if (i === 2) throw new Error(`${url}: ${e.message}`);
      await sleep(3000);
    }
  }
}

const entidades = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Lê uma planilha .xlsx: devolve uma função que dá as linhas de uma aba ({A: valor, B: valor…}). */
function xlsx(buf) {
  const f = unzip(buf);
  const txt = (k) => (f[k] ? f[k].toString('utf8') : '');
  const ss = [...txt('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    entidades([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join('')));
  const rels = Object.fromEntries([...txt('xl/_rels/workbook.xml.rels').matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const abas = Object.fromEntries([...txt('xl/workbook.xml').matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)]
    .map((m) => [entidades(m[1]), 'xl/' + rels[m[2]].replace(/^\/?xl\//, '')]));
  const linhas = (nome) => {
    if (!abas[nome]) return [];
    return [...txt(abas[nome]).matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
      const o = {};
      for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tipo = /t="(\w+)"/.exec(c[2])?.[1];
        const v = /<v>([^<]*)<\/v>/.exec(c[3] ?? '')?.[1];
        o[c[1]] = tipo === 's' ? ss[+v] : tipo === 'inlineStr' ? entidades(/<t[^>]*>([^<]*)/.exec(c[3] ?? '')?.[1] ?? '') : v;
      }
      return o;
    });
  };
  return { abas: Object.keys(abas), linhas };
}
/** data do Excel (dias desde 30/12/1899) */
const dataExcel = (n) => new Date(Date.UTC(1899, 11, 30) + n * 86400000);
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

// ---------------------------------------------------------------- atenção primária (Ministério da Saúde)
// Cobertura potencial da APS (e-Gestor): quantas pessoas as equipes de saúde da família e de atenção
// primária do município podem atender, sobre a população. Passa de 100% onde há mais equipe que gente;
// aqui fica limitada a 100.
log('Atenção primária (e-Gestor)…');
try {
  const agora = new Date();
  let lista = null, comp = null;
  for (let i = 1; i <= 6 && !lista?.length; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    comp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    try {
      lista = await get(`https://relatorioaps-prd.saude.gov.br/cobertura/aps?unidadeGeografica=MUNICIPIO&nuCompInicio=${comp}&nuCompFim=${comp}`);
    } catch {
      lista = null;
    }
  }
  // o site do Ministério às vezes fica fora do ar (em 2026-12-05 nem abria a conexão): a última resposta boa
  // fica em cache/aps-reserva.json e vale quando ele não responde
  const RESERVA = path.join(CACHE, 'aps-reserva.json');
  if (lista?.length) fs.writeFileSync(RESERVA, JSON.stringify({ comp, lista: lista.map(({ coMunicipioIbge, qtCobertura }) => ({ coMunicipioIbge, qtCobertura })) }));
  else if (fs.existsSync(RESERVA)) {
    ({ comp, lista } = JSON.parse(fs.readFileSync(RESERVA, 'utf8')));
    log(`  atenção primária fora do ar: vale a última resposta guardada (${comp})`);
  }
  const porCodigo = new Map((lista ?? []).map((x) => [String(x.coMunicipioIbge), x]));
  for (const c of cities) {
    const x = porCodigo.get(String(c.codigo).slice(0, 6));
    if (!x || typeof x.qtCobertura !== 'number') continue;
    set(c, 'aps', Math.min(100, x.qtCobertura), mmaaaa(comp.slice(0, 4), comp.slice(4)), 'Ministério da Saúde, e-Gestor (cobertura potencial da APS)');
    if (x.qtCobertura > 100) c.valores.aps.obs = `A capacidade das equipes passa da população (${x.qtCobertura.toFixed(0)}%).`;
  }
} catch (e) {
  log(`  atenção primária fora do ar: ${e.message}`);
}

// ---------------------------------------------------------------- equipamentos culturais (MUNIC 2021)
// Bibliotecas públicas, museus, teatros ou salas de espetáculo e centros culturais mantidos pela
// prefeitura, contados pela própria prefeitura na Pesquisa de Informações Básicas Municipais de 2021 (a
// última com o bloco de cultura). Estádios e ginásios da prefeitura só informam.
log('MUNIC 2021 (equipamentos culturais)…');
{
  const f = path.join(CACHE, 'munic', 'munic2021.xlsx');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) {
    const res = await fetch('https://ftp.ibge.gov.br/Perfil_Municipios/2021/Base_de_Dados/Base_MUNIC_2021_20240425.xlsx');
    if (!res.ok) throw new Error(`MUNIC 2021: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  const planilha = xlsx(fs.readFileSync(f));
  const linhas = planilha.linhas('Cultura');
  const cab = linhas[0];
  const col = (nome) => Object.keys(cab).find((k) => String(cab[k]).toLowerCase() === nome.toLowerCase());
  const cods = { cod: col('CodMun'), bib: col('Mcul39011'), mus: col('Mcul39021'), tea: col('Mcul39031'), cen: col('Mcul39041'), est: col('Mcul39061') };
  const qtd = (v) => (v === undefined || v === null || v === '-' || v === '' ? 0 : Number(v) || 0);
  const porCodigo = new Map(linhas.slice(1).map((r) => [String(r[cods.cod]).slice(0, 6), r]));
  const FONTE = 'IBGE, Pesquisa de Informações Básicas Municipais (MUNIC)';
  for (const c of cities) {
    const r = porCodigo.get(String(c.codigo).slice(0, 6)), pop = c.valores.pop?.v;
    if (!r || typeof pop !== 'number') continue;
    const [bib, mus, tea, cen] = [cods.bib, cods.mus, cods.tea, cods.cen].map((k) => qtd(r[k]));
    const total = bib + mus + tea + cen;
    set(c, 'equipCultura', (total / pop) * 1e5, 2021, FONTE);
    c.valores.equipCultura.obs = `Da prefeitura: bibliotecas ${bib}, museus ${mus}, teatros ou salas de espetáculo ${tea}, centros culturais ${cen}.`;
    set(c, 'equipEsporte', (qtd(r[cods.est]) / pop) * 1e5, 2021, FONTE);
    c.valores.equipEsporte.obs = `Estádios ou ginásios da prefeitura: ${qtd(r[cods.est])}.`;
  }
}

// ---------------------------------------------------------------- ônibus urbano (MUNIC 2024)
// Se a cidade tem ônibus urbano, pela própria prefeitura (pergunta "Transporte coletivo por ônibus
// intramunicipal - existência", MTRA19): 1 tem, 0 não tem; quem recusou ou não informou fica sem o dado.
// Serve para tirar da conta o ponto de ônibus na rua de quem não tem ônibus (src/rank/indicators.ts), desde
// 2026-12-05, a pedido do dono: Patos e Bacabal ficavam com nota quase zero num item que não existe lá.
log('MUNIC 2024 (ônibus urbano)…');
{
  const f = path.join(CACHE, 'munic', 'munic2024.xlsx');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) {
    const res = await fetch('https://ftp.ibge.gov.br/Perfil_Municipios/2024/Base_de_Dados/Base_MUNIC_2024_20251107.xlsx');
    if (!res.ok) throw new Error(`MUNIC 2024: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  const linhas = xlsx(fs.readFileSync(f)).linhas('Transporte e mobilidade urbana');
  const cab = linhas[0];
  const col = (nome) => Object.keys(cab).find((k) => String(cab[k]).toLowerCase() === nome.toLowerCase());
  const cCod = col('Cod Munic'), cOnibus = col('Mtra19');
  const porCodigo = new Map(linhas.slice(1).map((r) => [String(r[cCod]).slice(0, 6), r]));
  for (const c of cities) {
    const v = porCodigo.get(String(c.codigo).slice(0, 6))?.[cOnibus];
    if (v === 'Sim' || v === 'Não') set(c, 'onibusUrbano', v === 'Sim' ? 1 : 0, 2024, 'IBGE, Pesquisa de Informações Básicas Municipais (MUNIC)');
  }
}

// ---------------------------------------------------------------- forma da cidade (grade do Censo 2022)
// distância mediana dos moradores até a sede e parte deles na mancha densa e contínua (tools/dados/forma.mjs);
// os blocos da grade (de 1 a 40 MB cada) ficam em tools/dados/cache/grade/
log('Forma da cidade (grade estatística do Censo 2022)…');
// os quadrados com gente de cada cidade servem depois para as praças e a altitude
let FORMA = new Map();
{
  const forma = (FORMA = await formaDasCidades(cities, { unzip, get, cache: path.join(CACHE, 'grade'), log }));
  const FONTE = 'IBGE, Grade Estatística do Censo 2022';
  for (const c of cities) {
    const f = forma.get(c.codigo);
    if (!f) continue;
    set(c, 'distCentro', f.medianaKm, 2022, FONTE);
    set(c, 'cidadeContinua', f.continua, 2022, FONTE);
    // gente a até 500 m de casa, por km², na média dos moradores (conta quem mora do outro lado da divisa)
    set(c, 'gentePerto', f.densidade500.media, 2022, FONTE);
  }
}

// Comércio e serviços perto de casa (CNEFE 2022, tools/dados/cnefe.mjs): lugares que não são casa (comércio,
// serviço, escola, saúde, igreja) a até 500 m dos moradores, na média deles. Contam também os lugares dos
// municípios do mesmo arranjo populacional e dos de sede a até 20 km: a divisa é uma rua. Entrou em 2026-12-07,
// a pedido do dono, junto com a densidade: a cidade pulsante tem gente perto e coisa acontecendo perto.
log('Comércio e serviços perto de casa (CNEFE)…');
{
  const vizinhos = (codigo) => {
    const eu = municipioDe.get(codigo);
    const set = new Set(mancha(codigo).membros);
    const kx = 111.32 * Math.cos((eu.lat * Math.PI) / 180);
    for (const m of municipios) if (Math.hypot((m.lat - eu.lat) * 110.57, (m.lon - eu.lon) * kx) <= 20) set.add(m.codigo);
    set.delete(codigo);
    return [...set].map((x) => ({ codigo: x, uf: municipioDe.get(x).uf }));
  };
  const lugares = await lugaresDasCidades(cities, { vizinhos, celulasDe: (x) => FORMA.get(x)?.celulas, cache: path.join(CACHE, 'cnefe'), log });
  for (const c of cities) {
    const l = lugares.get(c.codigo);
    if (l) set(c, 'comercioPerto', l.lugares, 2022, 'IBGE, CNEFE e Grade Estatística do Censo 2022');
    // tem perto de casa (desde 2026-12-14): escola, saúde e comércio a até 500 m, pela presença (cnefe.mjs)
    if (l?.perto) {
      set(c, 'temPerto', l.perto.tudo, 2022, 'IBGE, CNEFE e Grade Estatística do Censo 2022');
      const p = (x) => Math.round(l.perto[x]);
      c.valores.temPerto.obs = `A até 500 m de casa: escola para ${p('escola')}% dos moradores, serviço de saúde para ${p('saude')}% e ${COMERCIO_PERTO} lugares de comércio ou serviço para ${p('comercio')}%.`;
    }
  }
}

// IPTU (Tesouro Nacional, SICONFI): o que a prefeitura arrecadou de IPTU no ano, pela Declaração de Contas
// Anuais (anexo I-C, receitas brutas realizadas), dividido pela população. Não é o que uma família paga:
// inclui lojas, empresas e terrenos, e a cidade que cobra mal parece barata. Por isso só informa.
// O Distrito Federal declara como estado (ente 53). Vale o ano mais recente com a declaração entregue.
log('IPTU (SICONFI)…');
{
  const CACHE_IPTU = path.join(CACHE, 'iptu');
  fs.mkdirSync(CACHE_IPTU, { recursive: true });
  const ano0 = new Date().getFullYear() - 1;
  let n = 0;
  for (const c of cities) {
    const pop = c.valores.pop?.v;
    if (typeof pop !== 'number') continue;
    const entes = c.uf === 'DF' ? ['53'] : [String(c.codigo)];
    let achou = false;
    for (const ano of [ano0, ano0 - 1, ano0 - 2]) {
      for (const ente of entes) {
        const arq = path.join(CACHE_IPTU, `${ente}-${ano}.json`);
        let j;
        if (fs.existsSync(arq)) j = JSON.parse(fs.readFileSync(arq, 'utf8'));
        else {
          try {
            j = await get(`https://apidatalake.tesouro.gov.br/ords/siconfi/tt/dca?an_exercicio=${ano}&no_anexo=DCA-Anexo%20I-C&id_ente=${ente}`);
          } catch (e) {
            log(`  IPTU ${c.nome} ${ano}: ${e.message}`);
            continue;
          }
          // só guarda o ano que já tem declaração (o vazio pode chegar depois)
          if (j.items?.length) fs.writeFileSync(arq, JSON.stringify(j));
        }
        const linha = j.items?.find((x) => x.coluna === 'Receitas Brutas Realizadas' && /^1.1.1.2.50.0.0 /.test(x.conta));
        if (!linha) continue;
        set(c, 'iptu', linha.valor / pop, ano, 'Tesouro Nacional, SICONFI (Declaração de Contas Anuais)');
        c.valores.iptu.obs = `R$ ${Math.round(linha.valor / 1e6).toLocaleString('pt-BR')} milhões arrecadados no ano.`;
        // dependência de petróleo e minério: as compensações financeiras (royalties do petróleo, CFEM do
        // minério) que a prefeitura recebe da União e do estado, sobre as receitas correntes, na mesma declaração
        const conta = (re) => j.items.find((x) => x.coluna === 'Receitas Brutas Realizadas' && re.test(x.conta))?.valor ?? 0;
        const correntes = conta(/^1\.0\.0\.0\.00\.0\.0 /);
        if (correntes > 0) {
          const roy = conta(/^1\.7\.1\.2\.00\.0\.0 /) + conta(/^1\.7\.2\.2\.00\.0\.0 /);
          set(c, 'royalties', (roy / correntes) * 100, ano, 'Tesouro Nacional, SICONFI (Declaração de Contas Anuais)');
          c.valores.royalties.obs = `R$ ${Math.round(roy / 1e6).toLocaleString('pt-BR')} milhões de royalties e compensações no ano, de R$ ${Math.round(correntes / 1e6).toLocaleString('pt-BR')} milhões de receitas correntes.`;
        }
        achou = true;
        n++;
        break;
      }
      if (achou) break;
    }
  }
  log(`  IPTU: ${n} cidades`);
}

// ---------------------------------------------------------------- futuro, saúde e vida em comum (desde 2026-12-05)
// Itens pedidos pelo dono ao perguntar o que faltava para falar de viver na cidade, de estar presente e
// de pensar no futuro. Arquivos grandes em tools/dados/cache/novos/.
const CACHE_NOVOS = path.join(CACHE, 'novos');
fs.mkdirSync(CACHE_NOVOS, { recursive: true });

// Contas da prefeitura: a Capacidade de Pagamento (CAPAG) do Tesouro Nacional, de D a A+, pela dívida, pelo
// gasto corrente sobre a receita e pelo caixa diante das contas a pagar. A planilha mais recente do
// conjunto "capag-municipios" do Tesouro Transparente; a aba "Prévia da CAPAG" traz a nota em vigor.
log('Contas da prefeitura (CAPAG, Tesouro Nacional)…');
try {
  const pac = await get('https://www.tesourotransparente.gov.br/ckan/api/3/action/package_show?id=capag-municipios');
  const rec = pac.result.resources.filter((r) => /capag munic/i.test(r.name) && /\.xlsx$/i.test(r.url)).at(-1);
  const posicao = /(\d{2}\/\d{2}\/\d{4})/.exec(rec.name)?.[1] ?? rec.name;
  const planilha = xlsx(await arquivo(`capag-${posicao.replace(/\//g, '-')}.xlsx`, rec.url, CACHE_NOVOS));
  const NOTA = { 'A+': 6, A: 5, 'B+': 4, B: 3, C: 2, D: 1 };
  const aba = planilha.abas.find((a) => /pr[ée]via/i.test(a)) ?? planilha.abas[0];
  const m = new Map(planilha.linhas(aba).filter((r) => /^\d{7}$/.test(String(r.A))).map((r) => [Number(r.A), r]));
  const p = (v) => `${Math.round(Number(v) * 100)}%`;
  let n = 0;
  for (const c of cities) {
    const r = m.get(c.codigo);
    const nota = r && NOTA[String(r.D).trim()];
    if (!nota) continue;
    set(c, 'capag', nota, posicao.slice(-4), 'Tesouro Nacional, CAPAG dos municípios');
    const partes = [`Nota ${String(r.D).trim()} (de D a A+), posição de ${posicao}.`];
    if (Number.isFinite(Number(r.E))) partes.push(`Dívida: ${p(r.E)} da receita corrente líquida.`);
    if (Number.isFinite(Number(r.G))) partes.push(`Gasto corrente: ${p(r.G)} da receita corrente.`);
    if (Number.isFinite(Number(r.I))) partes.push(`Contas a pagar de curto prazo: ${p(r.I)} do dinheiro em caixa.`);
    c.valores.capag.obs = partes.join(' ');
    n++;
  }
  log(`  CAPAG: ${n} cidades (${posicao})`);
} catch (e) {
  log(`  CAPAG falhou: ${e.message}`);
}

// Expectativa de vida ao nascer: Atlas do Desenvolvimento Humano (PNUD, Ipea e FJP) pelo Censo 2010, via
// Ipeadata. É a última por município: o IBGE só calcula para os estados.
log('Expectativa de vida (Atlas DH, 2010)…');
try {
  const ev = await cached('ipea-espvida.json', "https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='ADH_ESPVIDA')");
  const m = new Map(ev.value.filter((x) => x.NIVNOME === 'Municípios' && x.VALDATA.startsWith('2010')).map((x) => [Number(x.TERCODIGO), x.VALVALOR]));
  for (const c of cities) if (m.has(c.codigo)) set(c, 'expectativaVida', m.get(c.codigo), 2010, 'Atlas do Desenvolvimento Humano (PNUD, Ipea, FJP), via Ipeadata');
} catch (e) {
  log(`  expectativa de vida falhou: ${e.message}`);
}

// Suicídios por 100 mil habitantes (Atlas da Violência, SIM/DataSUS, via Ipeadata), média dos últimos anos.
// A série tem as mesmas falhas da de homicídios: 2020 sai zerado em muitas cidades, e ano abaixo de um
// quarto ou acima de 4 vezes a mediana do município fica de fora.
log('Suicídios (Atlas da Violência)…');
try {
  const su = await cached('ipea-suicidio.json', "https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='AVIOL12_TSUICID')");
  const porMun = new Map();
  for (const x of su.value) {
    if (x.NIVNOME !== 'Municípios' || x.VALVALOR === null) continue;
    (porMun.get(Number(x.TERCODIGO)) ?? porMun.set(Number(x.TERCODIGO), []).get(Number(x.TERCODIGO))).push([Number(x.VALDATA.slice(0, 4)), x.VALVALOR]);
  }
  let ultimo = 0;
  for (const anos of porMun.values()) for (const [a] of anos) if (a > ultimo) ultimo = a;
  for (const c of cities) {
    const anos = (porMun.get(c.codigo) ?? []).filter(([a]) => a > ultimo - 5 && a !== 2020);
    if (!anos.length) continue;
    const vs = anos.map(([, v]) => v).sort((a, b) => a - b);
    const med = vs[Math.floor(vs.length / 2)];
    const bons = anos.filter(([, v]) => med <= 0 || (v >= med / 4 && v <= med * 4));
    if (!bons.length) continue;
    set(c, 'suicidios', bons.reduce((s, [, v]) => s + v, 0) / bons.length, `${bons[0][0]}–${bons.at(-1)[0]}`, 'Atlas da Violência (SIM/DataSUS), via Ipeadata');
    c.valores.suicidios.obs = `Média de ${bons.map(([a]) => a).join(', ').replace(/, (\d+)$/, ' e $1')}.`;
  }
} catch (e) {
  log(`  suicídios falhou: ${e.message}`);
}

// CAPS: Centros de Atenção Psicossocial ativos no Cadastro Nacional de Estabelecimentos de Saúde (tipo 70),
// por 100 mil habitantes; como os leitos, na mancha urbana inteira (o CAPS do vizinho atende a mancha).
log('CAPS (CNES)…');
try {
  const zip = await arquivo(`cnes-estabelecimentos-${mesAtual}.zip`, 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/CNES/cnes_estabelecimentos_csv.zip', CACHE_NOVOS);
  const csv = Object.values(unzip(zip))[0].toString('latin1');
  const separa = (l) => {
    const out = [];
    let cur = '', q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === ';' && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const linhas = csv.split(/\r?\n/);
  const cab = separa(linhas[0]);
  const iMun = cab.indexOf('CO_IBGE'), iTipo = cab.indexOf('TP_UNIDADE'), iDes = cab.indexOf('CO_MOTIVO_DESAB');
  const caps = new Map(); // código de 6 dígitos → quantos
  for (let i = 1; i < linhas.length; i++) {
    if (!linhas[i].includes('70')) continue;
    const r = separa(linhas[i]);
    if (r[iTipo] !== '70' || r[iDes]) continue;
    caps.set(r[iMun], (caps.get(r[iMun]) ?? 0) + 1);
  }
  const ANO_CNES = mesAtual.slice(0, 4);
  for (const c of cities) {
    const mc = mancha(c.codigo);
    let n = 0, pop = 0;
    for (const k of mc.membros) {
      n += caps.get(String(k).slice(0, 6)) ?? 0;
      pop += popDe.get(String(k)) ?? 0;
    }
    if (!pop) continue;
    set(c, 'caps', (n / pop) * 100000, ANO_CNES, 'CNES/DataSUS, OpenDataSUS');
    c.valores.caps.obs = mc.arranjo
      ? `${n} CAPS no arranjo populacional de ${municipioDe.get(mc.nucleo).nome} (${mc.membros.length} municípios, ${quantos(pop, 'moradores')}).`
      : `${n} ${n === 1 ? 'CAPS' : 'CAPS'} na cidade.`;
  }
} catch (e) {
  log(`  CAPS falhou: ${e.message}`);
}

// IDEB do ensino médio da rede pública (estadual, federal e municipal juntas), pelo INEP: a planilha de
// municípios da divulgação mais recente (sai a cada dois anos)
log('IDEB do ensino médio (INEP)…');
try {
  let planilha = null, anoIdeb = null;
  for (let ano = new Date().getFullYear() - 1; ano >= 2023 && !planilha; ano--) {
    if (ano % 2 === 0) continue;
    try {
      const zip = await arquivo(`ideb-em-${ano}.zip`, `https://download.inep.gov.br/ideb/resultados/divulgacao_ensino_medio_municipios_${ano}.zip`, CACHE_NOVOS);
      const arq = Object.entries(unzip(zip)).find(([k]) => k.endsWith('.xlsx'));
      if (arq) { planilha = xlsx(arq[1]); anoIdeb = ano; }
    } catch { /* a divulgação deste ano ainda não saiu */ }
  }
  const linhas = planilha.linhas(planilha.abas[0]);
  const cab = linhas.find((r) => r.A === 'SG_UF');
  // a coluna do IDEB de cada ano: VL_OBSERVADO_AAAA
  const colunas = Object.entries(cab).filter(([, v]) => /^VL_OBSERVADO_\d{4}$/.test(v)).map(([k, v]) => [k, v.slice(-4)]).sort((a, b) => b[1] - a[1]);
  let n = 0;
  for (const r of linhas) {
    if (r.D !== 'Pública') continue;
    const c = byCode.get(String(r.B));
    if (!c) continue;
    for (const [col, ano] of colunas) {
      const v = Number(r[col]);
      if (r[col] !== undefined && r[col] !== '-' && Number.isFinite(v)) {
        set(c, 'idebMedio', v, ano, 'INEP, IDEB do ensino médio');
        n++;
        break;
      }
    }
  }
  log(`  IDEB do ensino médio: ${n} cidades (divulgação de ${anoIdeb})`);
} catch (e) {
  log(`  IDEB do ensino médio falhou: ${e.message}`);
}

// Criança alfabetizada (INEP, Indicador Criança Alfabetizada), desde 2026-12-14, a pedido do dono, na revisão do que
// é injusto por natureza: no lugar da alfabetização dos adultos do Censo, que mede a escola de décadas atrás e anda
// com a idade da população (o Nordeste, onde os mais velhos estudaram menos, saía atrás por isso). É a parte dos
// alunos do 2º ano da rede municipal que chegam ao nível de alfabetizado na avaliação do estado, ligada ao Saeb.
// Vale a média dos anos com número (de 2023 a 2025): na cidade pequena, poucas crianças por ano fazem o número
// pular. O DF não tem rede municipal: Brasília fica com a rede pública do DF, da planilha dos estados.
log('Criança alfabetizada (INEP)…');
try {
  const ICA = 'https://download.inep.gov.br/avaliacao_da_alfabetizacao/resultados/';
  // as colunas de cada ano: PC_ALUNO_ALFABETIZADO_AAAA, na segunda linha do cabeçalho
  const colunas = (linhas) => Object.entries(linhas.find((r) => r.A === 'ANO'))
    .filter(([, v]) => /^PC_ALUNO_ALFABETIZADO_\d{4}$/.test(v)).map(([k, v]) => [k, v.slice(-4)]).sort((a, b) => a[1] - b[1]);
  const anos = (r, cols) => cols.filter(([k]) => r[k] != null && r[k] !== '' && Number.isFinite(Number(r[k]))).map(([k, ano]) => ({ v: Number(r[k]), ano }));
  const guardar = (c, vs, fonte, obs) => {
    if (!vs.length) return false;
    const ano = vs.length > 1 ? `${vs[0].ano}–${vs[vs.length - 1].ano}` : vs[0].ano;
    set(c, 'criancaAlfabetizada', vs.reduce((s, x) => s + x.v, 0) / vs.length, ano, fonte);
    c.valores.criancaAlfabetizada.obs = [`${vs.map((x) => `${x.ano}: ${x.v}%`).join('; ')}.`, obs].filter(Boolean).join(' ');
    return true;
  };
  const mun = xlsx(await arquivo('ica-municipios-2025.xlsx', `${ICA}resultados_e_metas_municipios_2025_3.xlsx`, CACHE_NOVOS));
  const lm = mun.linhas(mun.abas[0]);
  const cm = colunas(lm);
  let n = 0;
  for (const r of lm) {
    const c = r.F === 'MUNICIPAL' && byCode.get(String(r.D));
    if (c && guardar(c, anos(r, cm), 'INEP, Indicador Criança Alfabetizada, rede municipal')) n++;
  }
  const uf = xlsx(await arquivo('ica-ufs-2025.xlsx', `${ICA}resultados_e_metas_ufs_2025_v3.xlsx`, CACHE_NOVOS));
  const lu = uf.linhas(uf.abas[0]);
  const df = lu.find((r) => r.C === 'DF' && r.E === 'PÚBLICA');
  for (const c of cities) {
    if (c.uf === 'DF' && df) guardar(c, anos(df, colunas(lu)), 'INEP, Indicador Criança Alfabetizada, rede pública do DF', 'O Distrito Federal não tem rede municipal: é a rede pública dele.');
  }
  log(`  criança alfabetizada: ${n} cidades e o DF`);
} catch (e) {
  log(`  criança alfabetizada falhou: ${e.message}`);
}

// Desigualdade de renda: índice de Gini da renda por pessoa da casa, estimado pelas faixas de renda do
// Censo 2022 (tabela 10296: moradores por faixa, em salários mínimos) e pela renda média (tabela 10295).
// O IBGE só publica o Gini para os estados; esta conta, feita com os estados, dá o Gini oficial com
// diferença de até 0,015. Dentro de cada faixa, todos ganham o meio da faixa; a de cima (mais de 20
// salários) fica com o que falta para fechar a média, no mínimo 25 salários.
log('Desigualdade (Censo 2022)…');
try {
  const FAIXAS = [9692, 9681, 9682, 9683, 9684, 9685, 9686, 9687, 9688, 9689, 9690];
  const MEIO = [0, 0.125, 0.375, 0.75, 1.5, 2.5, 4, 7.5, 12.5, 17.5, null];
  const SM_2022 = 1212;
  const faixas = await sidraC(10296, 13604, { 2: [6794], 86: [95251], 386: FAIXAS });
  const media = await sidraC(10295, 13431, { 2: [6794], 86: [95251], 58: [95253] });
  for (const c of cities) {
    const ps = FAIXAS.map((f) => faixas.val(c.codigo, f) ?? 0);
    const tot = ps.reduce((a, b) => a + b, 0), mu = (media.val(c.codigo) ?? 0) / SM_2022;
    if (!tot || !mu) continue;
    let topo = (mu * tot - ps.slice(0, 10).reduce((s, p, i) => s + p * MEIO[i], 0)) / (ps[10] || 1);
    if (!(topo > 25)) topo = 25;
    const xs = [...MEIO.slice(0, 10), topo];
    const massa = ps.reduce((s, p, i) => s + p * xs[i], 0);
    let L = 0, area = 0;
    for (let i = 0; i < xs.length; i++) {
      const L2 = L + (ps[i] * xs[i]) / massa;
      area += (ps[i] / tot) * (L + L2);
      L = L2;
    }
    set(c, 'gini', 1 - area, 2022, 'IBGE, Censo 2022 (estimado pelas faixas de renda)');
    const pobres = ((ps[0] + ps[1] + ps[2]) / tot) * 100;
    c.valores.gini.obs = `${pobres.toFixed(0)}% dos moradores vivem com até meio salário mínimo por pessoa; ${((ps[9] + ps[10] + ps[8]) / tot * 100).toFixed(1).replace('.', ',')}% com mais de 10.`;
  }
} catch (e) {
  log(`  desigualdade falhou: ${e.message}`);
}

// Jovens adultos: quem tinha de 18 a 27 anos em 2010 tem de 30 a 39 em 2022. Comparar os dois Censos diz se
// a cidade ganhou ou perdeu gente dessa geração (morrem poucos nessa idade: a diferença é quase toda quem
// chegou e quem foi embora). Positivo: chegaram mais do que saíram.
log('Jovens adultos (Censos 2010 e 2022)…');
try {
  const ANTES = [6575, 6576, 6577, 6578, 6579, 6580, 6581, 6582, 6656, 6657]; // 18 a 27 anos
  const DEPOIS = [6583, 6584, 6585, 6586, 6587, 6588, 6589, 6590, 6591, 6592]; // 30 a 39 anos
  const em2010 = await sidraC(1378, 93, { 1: [0], 2: [0], 287: ANTES, 455: [0] }, undefined, 2010);
  const em2022 = await sidraC(9514, 93, { 2: [6794], 287: DEPOIS, 286: [113635] });
  for (const c of cities) {
    const a = soma(...ANTES.map((i) => em2010.val(c.codigo, i)));
    const d = soma(...DEPOIS.map((i) => em2022.val(c.codigo, i)));
    if (!a || d === null) continue;
    set(c, 'jovens', (d / a - 1) * 100, 2022, 'IBGE, Censos 2010 e 2022');
    c.valores.jovens.obs = `${quantos(a, 'pessoas')} de 18 a 27 anos em 2010; ${quantos(d, 'pessoas')} de 30 a 39 anos em 2022.`;
  }
} catch (e) {
  log(`  jovens adultos falhou: ${e.message}`);
}

// Internet rápida em casa: acessos de banda larga fixa de pessoas físicas com 100 Mbps ou mais (Anatel,
// dados abertos, mês mais recente), sobre os domicílios do Censo 2022, até 100%. O arquivo da Anatel tem
// mais de 1 GB com todos os anos; só se baixa o pedaço do ano mais recente (pedido por faixa de bytes).
log('Internet rápida (Anatel)…');
try {
  const URL_BLF = 'https://www.anatel.gov.br/dadosabertos/paineis_de_dados/acessos/acessos_banda_larga_fixa.zip';
  const faixa = async (ini, fim) => {
    const r = await fetch(URL_BLF, { headers: { ...CABECALHOS, Range: `bytes=${ini}-${fim}` } });
    if (r.status !== 206) throw new Error(`HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  };
  const tam = Number((await fetch(URL_BLF, { method: 'HEAD', headers: CABECALHOS })).headers.get('content-length'));
  const fimZip = await faixa(tam - 200000, tam - 1);
  let e = fimZip.length - 22;
  while (e >= 0 && fimZip.readUInt32LE(e) !== 0x06054b50) e--;
  const nArq = fimZip.readUInt16LE(e + 10);
  let p = fimZip.readUInt32LE(e + 16) - (tam - 200000);
  const arquivos = [];
  for (let i = 0; i < nArq; i++) {
    const comp = fimZip.readUInt32LE(p + 20), ln = fimZip.readUInt16LE(p + 28), lx = fimZip.readUInt16LE(p + 30), lc = fimZip.readUInt16LE(p + 32);
    arquivos.push({ nome: fimZip.toString('latin1', p + 46, p + 46 + ln), comp, off: fimZip.readUInt32LE(p + 42) });
    p += 46 + ln + lx + lc;
  }
  // o arquivo "_Colunas" do ano mais recente: uma linha por prestadora, município e velocidade, um mês por coluna
  const alvo = arquivos.filter((a) => /^Acessos_Banda_Larga_Fixa_\d{4}_Colunas\.csv$/.test(a.nome)).sort((a, b) => a.nome.localeCompare(b.nome)).at(-1);
  const cacheArq = path.join(CACHE_NOVOS, `anatel-${alvo.nome}-${mesAtual}.deflate`);
  let bruto;
  if (fs.existsSync(cacheArq)) bruto = fs.readFileSync(cacheArq);
  else {
    const b = await faixa(alvo.off, alvo.off + alvo.comp + 1000);
    const ini = 30 + b.readUInt16LE(26) + b.readUInt16LE(28);
    bruto = b.subarray(ini, ini + alvo.comp);
    fs.writeFileSync(cacheArq, bruto);
  }
  const txt = zlib.inflateRawSync(bruto).toString('utf8');
  const linhas = txt.split(/\r?\n/);
  const cab = linhas[0].replace(/^﻿/, '').split(';');
  const iVel = cab.indexOf('Velocidade'), iPes = cab.indexOf('Tipo de Pessoa'), iMun = cab.indexOf('Código IBGE Município');
  const meses = cab.map((h, i) => [h, i]).filter(([h]) => /^\d{4}-\d{2}$/.test(h));
  // o mês mais recente que já tem dados
  const total = new Map(meses.map(([h]) => [h, 0]));
  const partes = linhas.slice(1).map((l) => l.split(';')).filter((r) => r.length >= cab.length);
  for (const r of partes) for (const [h, i] of meses) total.set(h, total.get(h) + (Number(r[i]) || 0));
  const [mes, iMes] = meses.filter(([h]) => total.get(h) > 0).at(-1);
  const casa = new Map(); // município → [rápidos, todos]
  for (const r of partes) {
    if (r[iPes] !== 'Pessoa Física') continue;
    const n = Number(r[iMes]) || 0;
    if (!n) continue;
    const v = Number(r[iVel].replace(',', '.'));
    const m = casa.get(r[iMun]) ?? [0, 0];
    if (v >= 100) m[0] += n;
    m[1] += n;
    casa.set(r[iMun], m);
  }
  const [aa, mm] = mes.split('-');
  for (const c of cities) {
    const m = casa.get(String(c.codigo)), doms = c.valores.domicilios?.v;
    if (!m || typeof doms !== 'number' || !doms) continue;
    set(c, 'internetRapida', Math.min(100, (m[0] / doms) * 100), mmaaaa(aa, mm), 'Anatel, acessos de banda larga fixa');
    c.valores.internetRapida.obs = `${milhares(m[1])} acessos residenciais para ${milhares(doms)} domicílios; ${Math.round((m[0] / m[1]) * 100)}% deles de 100 Mbps ou mais.`;
  }
} catch (e) {
  log(`  internet rápida falhou: ${e.message}`);
}

// renda de hoje: a mediana do Censo (julho de 2022) corrigida pelo IPCA
const ipcaDe = async (p) => (await get(`https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/${p}/variaveis/2266?localidades=N1%5Ball%5D`))[0].resultados[0].series[0].serie;
const serieIpca = { ...(await ipcaDe('202207')), ...(await ipcaDe('-1')) };
const mesIpca = Object.keys(serieIpca).sort().at(-1);
const fatorIpca = Number(serieIpca[mesIpca]) / Number(serieIpca['202207']);
log(`  IPCA de 07/2022 a ${mesIpca.slice(4)}/${mesIpca.slice(0, 4)}: ×${fatorIpca.toFixed(3)}`);
for (const c of cities) {
  const r = c.valores.rendaMediana?.v;
  if (typeof r === 'number') {
    set(c, 'rendaHoje', r * fatorIpca, mmaaaa(mesIpca.slice(0, 4), mesIpca.slice(4)), 'IBGE, Censo 2022 (renda mediana) corrigida pelo IPCA');
  }
}
// a mesma renda para o Brasil: a referência para ler os preços em reais (igual para todas as cidades)
const rendaBrasil = num((await get('https://servicodados.ibge.gov.br/api/v3/agregados/10280/periodos/-1/variaveis/13537?localidades=N1%5Ball%5D&classificacao=2%5B6794%5D%7C11913%5B96165%5D'))[0].resultados[0].series[0].serie['2022']);
const RENDA_BRASIL = rendaBrasil ? { rendaHoje: rendaBrasil * fatorIpca, mesRenda: mmaaaa(mesIpca.slice(0, 4), mesIpca.slice(4)) } : {};

// cesta básica (DIEESE): o mês mais recente com preço, até seis meses para trás
try {
  const pagina = await fetch('https://www.dieese.org.br/cesta/', { headers: CABECALHOS });
  const cookie = (pagina.headers.getSetCookie?.() ?? []).map((s) => s.split(';')[0]).join('; ');
  const precos = new Map();
  const d0 = new Date();
  for (let k = 0; k < 6 && precos.size < 27; k++) {
    const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - k, 1));
    const ano = d.getUTCFullYear(), mes = d.getUTCMonth() + 1;
    const res = await fetch('https://www.dieese.org.br/cesta/data', {
      method: 'POST',
      headers: { ...CABECALHOS, Cookie: cookie, Referer: 'https://www.dieese.org.br/cesta/', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `farinha=true&data=${mes}${ano}&tipoDado=5&cidades=0&produtos=1`,
    });
    const html = await res.text();
    for (const m of html.matchAll(/<tr>\s*<td>([^<]+)<\/td>\s*<td>([^<]+)<\/td>\s*<\/tr>/g)) {
      const nome = norm(m[1]), v = num(m[2].trim().replace(/\./g, ''));
      if (v !== null && !precos.has(nome)) precos.set(nome, { v, ano: mmaaaa(ano, mes) });
    }
  }
  for (const c of cities) {
    const p = c.capital ? precos.get(norm(c.nome)) : undefined;
    if (p) set(c, 'cesta', p.v, p.ano, 'DIEESE, Pesquisa Nacional da Cesta Básica de Alimentos');
  }
  log(`  cesta básica: ${precos.size} capitais`);
} catch (e) {
  log('  cesta básica falhou:', e.message);
}

// aluguel e compra (FipeZAP): uma aba por cidade; coluna B = data, AL = locação e R = venda, preço médio do m²
// (total); cada um na data mais recente que tiver
try {
  const fipe = xlsx(await arquivo(`fipezap-${mesAtual}.xlsx`, 'https://downloads.fipe.org.br/indices/fipezap/fipezap-serieshistoricas.xlsx'));
  const porNome = new Map(fipe.abas.map((a) => [norm(a), a]));
  let n = 0, nc = 0;
  for (const c of cities) {
    const aba = porNome.get(norm(c.nome));
    if (!aba) continue;
    const linhas = fipe.linhas(aba).filter((r) => Number.isFinite(num(r.B)));
    const ult = linhas.filter((r) => Number.isFinite(num(r.AL))).at(-1);
    if (ult) {
      const d = dataExcel(num(ult.B));
      set(c, 'aluguelM2', num(ult.AL), mmaaaa(d.getUTCFullYear(), d.getUTCMonth() + 1), 'FipeZAP (Fipe), preço médio de anúncios de aluguel residencial');
      n++;
    }
    const venda = linhas.filter((r) => Number.isFinite(num(r.R))).at(-1);
    if (venda) {
      const d = dataExcel(num(venda.B));
      set(c, 'compraM2', num(venda.R), mmaaaa(d.getUTCFullYear(), d.getUTCMonth() + 1), 'FipeZAP (Fipe), preço médio de anúncios de venda residencial');
      nc++;
    }
  }
  log(`  aluguel: ${n} cidades; compra: ${nc} cidades`);
} catch (e) {
  log('  aluguel falhou:', e.message);
}

// aluguel e compra onde o FipeZAP não mede: mediana do m² dos apartamentos anunciados no Chaves na Mão, corrigida
// pela diferença para o FipeZAP nas cidades que os dois medem; também a parte barata e a parte cara (só informam).
// O cache fica em tools/dados/cache/chaves/; com --chaves, o script pergunta ao servidor o que falta (umas 2.100
// consultas, hora e meia na primeira vez)
try {
  if (process.argv.includes('--chaves')) await baixarChaves(cities);
  const r = precosChaves(cities, set);
  for (const [id, x] of Object.entries(r)) {
    log(`  ${id} pelo Chaves na Mão: ${x.novas} cidades (${x.faixas} com parte barata e cara); comparadas com o FipeZAP: ${x.comparadas}, fator ${x.fator?.toFixed(3) ?? '-'}${x.temporada?.length ? `; fora, com diária de temporada: ${x.temporada.join(', ')}` : ''}${x.misturados?.length ? `; fora, com dois mercados nos anúncios: ${x.misturados.join(', ')}` : ''}`);
  }
} catch (e) {
  log('  Chaves na Mão falhou:', e.message);
}

// combustíveis e gás (ANP): a planilha da semana mais recente, aba MUNICIPIOS
const ESTADO = {
  AC: 'ACRE', AL: 'ALAGOAS', AP: 'AMAPA', AM: 'AMAZONAS', BA: 'BAHIA', CE: 'CEARA', DF: 'DISTRITO FEDERAL', ES: 'ESPIRITO SANTO',
  GO: 'GOIAS', MA: 'MARANHAO', MT: 'MATO GROSSO', MS: 'MATO GROSSO DO SUL', MG: 'MINAS GERAIS', PA: 'PARA', PB: 'PARAIBA',
  PR: 'PARANA', PE: 'PERNAMBUCO', PI: 'PIAUI', RJ: 'RIO DE JANEIRO', RN: 'RIO GRANDE DO NORTE', RS: 'RIO GRANDE DO SUL',
  RO: 'RONDONIA', RR: 'RORAIMA', SC: 'SANTA CATARINA', SP: 'SAO PAULO', SE: 'SERGIPE', TO: 'TOCANTINS',
};
try {
  const lista = await fetch('https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/levantamento-de-precos-de-combustiveis-ultimas-semanas-pesquisadas', { headers: CABECALHOS }).then((r) => r.text());
  const links = [...new Set([...lista.matchAll(/href="([^"]*resumo_semanal_lpc[^"]*\.xlsx)"/gi)].map((m) => m[1]))];
  // a semana está no nome do arquivo: a mais recente tem a maior data final
  const fimDe = (u) => (/(\d{4})[_-](\d{2})[_-](\d{2})\.xlsx$/i.exec(u) ?? []).slice(1).join('');
  // a pesquisa muda de municípios de uma semana para outra: vale a semana mais recente em que a cidade
  // aparece, olhando as últimas quatro
  const semanas = links.sort((a, b) => fimDe(b).localeCompare(fimDe(a))).slice(0, 4);
  if (!semanas.length) throw new Error('nenhuma planilha semanal na página');
  const PRODUTO = { 'GASOLINA COMUM': 'gasolina', 'ETANOL HIDRATADO': 'etanol', GLP: 'glp' };
  for (const url of semanas) {
    const linhas = xlsx(await arquivo(path.basename(url), url)).linhas('MUNICIPIOS');
    for (const c of cities) {
      for (const r of linhas) {
        if (r.C !== ESTADO[c.uf] || r.D !== semAcento(c.nome) || !PRODUTO[r.E] || !Number.isFinite(num(r.H))) continue;
        if (c.valores[PRODUTO[r.E]]) continue;
        const d = dataExcel(num(r.B));
        set(c, PRODUTO[r.E], num(r.H), mmaaaa(d.getUTCFullYear(), d.getUTCMonth() + 1), `ANP, Levantamento de Preços de Combustíveis (${r.F} postos ou revendas)`);
      }
    }
  }
  // botijão de cidade que a ANP não pesquisa (Rio do Sul, Joaçaba…): vale a média do estado na semana mais
  // recente, que a própria ANP publica (aba ESTADOS). O preço do gás muda pouco dentro de um estado
  {
    const est = xlsx(await arquivo(path.basename(semanas[0]), semanas[0])).linhas('ESTADOS');
    let n = 0;
    for (const c of cities) {
      if (c.valores.glp) continue;
      const r = est.find((x) => x.D === ESTADO[c.uf] && x.E === 'GLP' && Number.isFinite(num(x.H)));
      if (!r) continue;
      const d = dataExcel(num(r.B));
      set(c, 'glp', num(r.H), mmaaaa(d.getUTCFullYear(), d.getUTCMonth() + 1), `ANP, Levantamento de Preços de Combustíveis (média do estado: a ANP não pesquisa a cidade)`);
      n++;
    }
    if (n) log(`  botijão pela média do estado: ${n} cidades`);
  }
  log(`  combustíveis e gás: ${cities.filter((c) => c.valores.gasolina || c.valores.glp).length} cidades (${semanas.length} semanas)`);
} catch (e) {
  log('  combustíveis falharam:', e.message);
}

// energia (ANEEL): o município é atendido pela distribuidora com mais unidades consumidoras nele (dados
// comerciais do INDGER); a tarifa é a residencial convencional em vigor, TUSD + TE, sem impostos
try {
  const csvLinhas = (buf) => buf.toString('utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(';').map((s) => s.replace(/"/g, '')));
  const ind = csvLinhas(await arquivo(`aneel-indger-${mesAtual}.csv`, 'https://dadosabertos.aneel.gov.br/dataset/7cacb2c4-b165-4591-a793-9ed20d1f167d/resource/fd10c9d4-cb76-4020-a322-e79afb13eaf7/download/indger-dados-comerciais.csv'));
  const h = ind[0], iC = h.indexOf('NumCNPJ'), iS = h.indexOf('SigAgente'), iD = h.indexOf('DatReferenciaInformada'), iM = h.indexOf('CodMunicipioIBGE'), iU = h.indexOf('QtdUCAtiva');
  const quem = new Map();
  for (const r of ind.slice(1)) {
    if (!byCode.has(r[iM])) continue;
    const u = Number(r[iU]) || 0, q = quem.get(r[iM]);
    if (!q || r[iD] > q.d || (r[iD] === q.d && u > q.u)) quem.set(r[iM], { cnpj: r[iC], sig: r[iS], d: r[iD], u });
  }
  const tar = csvLinhas(await arquivo(`aneel-tarifas-${mesAtual}.csv`, 'https://dadosabertos.aneel.gov.br/dataset/5a583f3e-1646-4f67-bf0f-69db4203e89e/resource/fcf2906c-7c32-4b9b-a637-054e7a5234f4/download/tarifas-homologadas-distribuidoras-energia-eletrica.csv'));
  const H = tar[0], ix = (k) => H.indexOf(k);
  const hojeIso = new Date().toISOString().slice(0, 10);
  const vigente = new Map();
  for (const r of tar.slice(1)) {
    if (r.length < H.length) continue;
    if (r[ix('DscBaseTarifaria')] !== 'Tarifa de Aplicação' || r[ix('DscSubGrupo')] !== 'B1' || r[ix('DscModalidadeTarifaria')] !== 'Convencional') continue;
    if (r[ix('DscClasse')] !== 'Residencial' || r[ix('DscSubClasse')] !== 'Residencial' || r[ix('DscDetalhe')] !== 'Não se aplica') continue;
    if (r[ix('DscUnidadeTerciaria')] !== 'MWh') continue;
    const ini = r[ix('DatInicioVigencia')];
    if (ini > hojeIso) continue;
    const k = r[ix('NumCNPJDistribuidora')];
    if (vigente.has(k) && vigente.get(k).ini > ini) continue;
    vigente.set(k, { v: (num(r[ix('VlrTUSD')]) + num(r[ix('VlrTE')])) / 1000, ini, nome: r[ix('SigAgente')] });
  }
  let n = 0;
  for (const c of cities) {
    const q = quem.get(String(c.codigo));
    const t = q && vigente.get(q.cnpj);
    if (!t) continue;
    const [a, m] = t.ini.split('-');
    set(c, 'energiaKwh', t.v, mmaaaa(a, m), `ANEEL, tarifa residencial da ${t.nome}, sem impostos`);
    n++;
  }
  log(`  energia: ${n} cidades`);
} catch (e) {
  log('  energia falhou:', e.message);
}

// água (SINISA): tarifa média = receita direta de água sobre o volume faturado (indicador IFA1001)
try {
  const pag = await fetch('https://www.gov.br/cidades/pt-br/acesso-a-informacao/acoes-e-programas/saneamento/sinisa/resultados-sinisa', { headers: CABECALHOS }).then((r) => r.text());
  const zips = [...new Set([...pag.matchAll(/href="([^"]*SINISA_Resultados_Ref(\d{4})\.zip)"/gi)].map((m) => m[1]))].sort();
  const url = zips.at(-1);
  if (!url) throw new Error('nenhum pacote de resultados na página');
  const ano = /Ref(\d{4})/.exec(url)[1];
  const pacote = unzip(await arquivo(path.basename(url), url));
  const nome = Object.keys(pacote).find((k) => /AGUA_Indicadores_Base Municipal/i.test(k));
  if (!nome) throw new Error('planilha de indicadores de água não encontrada');
  const linhas = xlsx(pacote[nome]).linhas('Administrativo e Financeiro');
  const cab = linhas.find((r) => Object.values(r).includes('IFA1001'));
  const col = Object.keys(cab).find((k) => cab[k] === 'IFA1001');
  // a base tem valores impossíveis onde a concessão mudou no meio do ano (Nova Iguaçu negativo, Belford
  // Roxo com 22 R$/m³): fica de fora o que sai da faixa de 0,3 a 2,5 vezes a mediana de todos os municípios
  const validos = linhas.filter((r) => /^\d{7}$/.test(String(r.A))).map((r) => num(r[col])).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  const mediana = validos[Math.floor(validos.length / 2)];
  let n = 0;
  const fora = [];
  for (const r of linhas) {
    const c = byCode.get(String(r.A));
    const v = num(r[col]);
    if (!c || !Number.isFinite(v)) continue;
    if (v < 0.3 * mediana || v > 2.5 * mediana) {
      fora.push(`${c.nome} ${v}`);
      continue;
    }
    set(c, 'aguaM3', v, ano, `SINISA (Ministério das Cidades), tarifa média de água${r.I ? ` (${r.I})` : ''}`);
    n++;
  }
  log(`  água: ${n} cidades (SINISA ${ano}, mediana ${mediana} R$/m³)${fora.length ? `; fora da faixa: ${fora.join(', ')}` : ''}`);
  // perdas na distribuição (indicador IAG2013): a parte da água que sai da estação de tratamento e não chega
  // a ser consumida (vazamento, ligação clandestina, medidor errado). Desde 2026-12-06, a pedido do dono: diz se a
  // rede aguenta os próximos anos. Abaixo de 5% ou acima de 80% é erro de medição (a base tem zeros e 95%).
  const operacao = xlsx(pacote[nome]).linhas('Estruturais e Operacionais');
  const cabP = operacao.find((r) => Object.values(r).includes('IAG2013'));
  const colP = cabP && Object.keys(cabP).find((k) => cabP[k] === 'IAG2013');
  if (!colP) throw new Error('coluna IAG2013 (perdas) não encontrada');
  let np = 0;
  const foraP = [];
  for (const r of operacao) {
    const c = byCode.get(String(r.A));
    const v = num(r[colP]);
    if (!c || v === null || !Number.isFinite(v)) continue;
    if (v < 5 || v > 80) {
      foraP.push(`${c.nome} ${v}`);
      continue;
    }
    set(c, 'perdasAgua', v, ano, `SINISA (Ministério das Cidades), perdas na distribuição${r.I ? ` (${r.I})` : ''}`);
    np++;
  }
  log(`  perdas de água: ${np} cidades${foraP.length ? `; fora da faixa: ${foraP.join(', ')}` : ''}`);
} catch (e) {
  log('  água falhou:', e.message);
}

// ---------------------------------------------------------------- acesso
// Como se sai da cidade e se chega nela, tudo de fonte pública:
// - aeroportos (ANAC): voos regulares dos últimos 12 meses (Dados Estatísticos do Transporte Aéreo) e a
//   posição de cada aeroporto (lista de aeródromos públicos). Aeroporto de referência da cidade = o de menor
//   tempo até um voo (tempo de estrada pelo OSRM, em tools/dados/estrada.mjs, dividido pela parte dos dias com
//   voo), desde 2026-12-07. A distância em linha reta até o mais perto continua, só para informar.
// - passagem (ANAC, tarifas aéreas domésticas): média do que foi vendido nos últimos 6 meses saindo do
//   aeroporto de referência para São Paulo, Rio ou Brasília, pesada pelos assentos.
// - portos (ANTAQ): portos organizados (públicos) em operação.
// - rodovias (OpenStreetMap): autoestrada (pista dupla sem cruzamento) mais perto. Contar rodovias
//   principais em volta ficou de fora: cada estado classifica as estradas de um jeito no OSM (São Paulo dava
//   15, Poços de Caldas 0).
// - metrópole mais perto (REGIC 2018) e quantas pessoas moram a até 150 km (Censo 2022), fora a própria.
log('acesso…');
const CACHE_ACESSO = path.join(CACHE, 'acesso');
fs.mkdirSync(CACHE_ACESSO, { recursive: true });
const ANAC = 'https://sistemas.anac.gov.br/dadosabertos';
/** Arquivo grande baixado uma vez para o cache do acesso. */
async function arquivoAcesso(nome, url) {
  const f = path.join(CACHE_ACESSO, nome);
  if (!fs.existsSync(f)) {
    const res = await fetch(url, { headers: CABECALHOS });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  return f;
}
/** Distância em km entre dois pontos (grande círculo). */
const km = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const lerLinhas = async function* (f) {
  const rl = (await import('node:readline')).createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity });
  for await (const l of rl) yield l;
};

// aeroportos com voo regular (ANAC)
const aeroportos = new Map(); // OACI → { oaci, nome, cidade, lat, lon, voos, intl, destinos: Map }
let periodoVoos = '';
try {
  const fAer = await arquivoAcesso('AerodromosPublicos.csv', `${ANAC}/Aerodromos/Aer%C3%B3dromos%20P%C3%BAblicos/Lista%20de%20aer%C3%B3dromos%20p%C3%BAblicos/AerodromosPublicos.csv`);
  const pos = new Map();
  for (const l of fs.readFileSync(fAer, 'latin1').split(/\r?\n/)) {
    const r = l.split(';');
    if (!/^[A-Z0-9]{4}$/.test(r[0])) continue;
    const lat = Number(r[7]), lon = Number(r[8]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pos.set(r[0], { lat, lon, nome: r[2], cidade: r[5] });
  }
  const fVoos = await arquivoAcesso('Dados_Estatisticos.csv', `${ANAC}/Voos%20e%20opera%C3%A7%C3%B5es%20a%C3%A9reas/Dados%20Estat%C3%ADsticos%20do%20Transporte%20A%C3%A9reo/Dados_Estatisticos.csv`);
  // primeiro junta por mês (só os anos recentes), depois fica com os 12 meses mais recentes
  const anoMin = new Date().getUTCFullYear() - 2;
  const porMes = new Map(); // aaaamm → [origem, destino, internacional, decolagens][]
  let cab = null;
  for await (const l of lerLinhas(fVoos)) {
    if (!cab) {
      if (l.includes('EMPRESA_SIGLA')) cab = l.replace(/^\uFEFF/, '').split(';').map((x) => x.replace(/"/g, ''));
      continue;
    }
    const r = l.split(';').map((x) => x.replace(/"/g, ''));
    const o = Object.fromEntries(cab.map((k, i) => [k, r[i]]));
    if (Number(o.ANO) < anoMin || o.GRUPO_DE_VOO !== 'REGULAR' || o.AEROPORTO_DE_ORIGEM_PAIS !== 'BRASIL') continue;
    const dec = Number(o.DECOLAGENS);
    if (!(dec > 0)) continue;
    const mes = Number(o.ANO) * 100 + Number(o.MES);
    if (!porMes.has(mes)) porMes.set(mes, []);
    porMes.get(mes).push([o.AEROPORTO_DE_ORIGEM_SIGLA, o.AEROPORTO_DE_DESTINO_SIGLA, o.NATUREZA === 'INTERNACIONAL', dec]);
  }
  const meses = [...porMes.keys()].sort((a, b) => a - b).slice(-12);
  const fmt = (m) => `${String(m % 100).padStart(2, '0')}/${Math.floor(m / 100)}`;
  periodoVoos = `${fmt(meses[0])} a ${fmt(meses.at(-1))}`;
  for (const m of meses) for (const [o, d, intl, dec] of porMes.get(m)) {
    const p = pos.get(o);
    if (!p) continue;
    const a = aeroportos.get(o) ?? { oaci: o, ...p, voos: 0, intl: 0, destinos: new Map() };
    a.voos += dec;
    if (intl) a.intl += dec;
    a.destinos.set(d, (a.destinos.get(d) ?? 0) + dec);
    aeroportos.set(o, a);
  }
  log(`  ${aeroportos.size} aeroportos com voo regular (${periodoVoos})`);
} catch (e) {
  log('  aeroportos falharam:', e.message);
}
// com voo regular: pelo menos 2 decolagens por semana no ano; destino direto: pelo menos 1 voo por semana
const comVoo = [...aeroportos.values()].filter((a) => a.voos >= 104);
const internacionais = comVoo.filter((a) => a.intl >= 52);
const FONTE_VOOS = 'ANAC, Dados Estatísticos do Transporte Aéreo (voos regulares)';
const FONTE_TEMPO_VOO = 'ANAC (voos regulares) e OSRM sobre o OpenStreetMap (tempo de estrada)';
// O aeroporto de referência da cidade é o de menor tempo até um voo (tools/dados/estrada.mjs): tempo de estrada,
// em que até uma hora conta igual, dividido pela parte dos dias com voo. Dele saem os destinos, os voos por semana
// e a passagem. Desde 2026-12-07; antes era o de mais voos a até 60 km em linha reta, e sem nenhum a até 120 km
// a cidade ficava sem aeroporto e os itens do avião valiam zero.
const referencia = new Map(); // código da cidade → aeroporto
const CACHE_ESTRADA = path.join(CACHE, 'estrada');
const paraTempo = comVoo.map((a) => ({ id: a.oaci, lat: a.lat, lon: a.lon, voosSemana: a.voos / 52, destinos: [...a.destinos.values()].filter((v) => v >= 52).length, a }));
let semTempo = 0;
const nomeA = (a) => `${a.nome} (${a.oaci}), em ${a.cidade}`;
for (const c of cities) {
  if (!comVoo.length) break;
  const perto = comVoo.map((a) => ({ a, d: km(c, a) })).sort((x, y) => x.d - y.d);
  set(c, 'aeroportoKm', perto[0].d, periodoVoos, FONTE_VOOS);
  c.valores.aeroportoKm && (c.valores.aeroportoKm.obs = nomeA(perto[0].a));
  const alvos = candidatos(c, paraTempo, km);
  const minutos = await minutosAte(c, alvos, CACHE_ESTRADA);
  const ref = minutos && aeroportoDaCidade(minutos, alvos);
  if (!ref) {
    semTempo++;
    continue;
  }
  referencia.set(c.codigo, ref.a.a);
  set(c, 'tempoVoo', ref.tempo / 60, periodoVoos, FONTE_TEMPO_VOO);
  const devagar = ref.a.voosSemana < TODO_DIA ? `; com voo em menos dias, conta como ${horas(ref.tempo)}` : '';
  c.valores.tempoVoo.obs = `${nomeA(ref.a.a)}: ${horas(ref.minutos)} de estrada, ${formatoBR(ref.a.voosSemana)} voos por semana${devagar}`;
  set(c, 'destinosDiretos', ref.a.destinos, periodoVoos, FONTE_VOOS);
  c.valores.destinosDiretos.obs = `${nomeA(ref.a.a)}, ${formatoBR(ref.a.voosSemana)} voos por semana, a ${horas(ref.minutos)} de estrada`;
  set(c, 'voosSemana', ref.a.voosSemana, periodoVoos, FONTE_VOOS);
  c.valores.voosSemana.obs = nomeA(ref.a.a);
}
if (semTempo) log(`  tempo até um voo: o roteador não respondeu para ${semTempo} cidades`);
for (const c of cities) {
  if (!comVoo.length) break;
  if (internacionais.length) {
    const i = internacionais.map((a) => ({ a, d: km(c, a) })).sort((x, y) => x.d - y.d)[0];
    set(c, 'aeroportoIntlKm', i.d, periodoVoos, `${FONTE_VOOS}, com voo internacional toda semana`);
    c.valores.aeroportoIntlKm.obs = nomeA(i.a);
  }
}
function formatoBR(v) { return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 }); }

// passagem até os grandes centros (ANAC, tarifas aéreas domésticas)
try {
  const CENTROS = new Set(['SBGR', 'SBSP', 'SBKP', 'SBRJ', 'SBGL', 'SBBR']);
  const ano = new Date().getUTCFullYear();
  const lista = [];
  for (const a of [ano - 1, ano]) {
    const res = await fetch(`https://sas.anac.gov.br/sas/tarifadomestica/${a}/`, { headers: CABECALHOS });
    if (!res.ok) continue;
    for (const m of (await res.text()).matchAll(/HREF="([^"]*\/(\d{6})[^"\/]*\.csv)"/gi)) lista.push({ mes: m[2], url: `https://sas.anac.gov.br${m[1]}` });
  }
  const ultimos = lista.sort((a, b) => a.mes.localeCompare(b.mes)).slice(-6);
  const refs = new Set([...referencia.values()].map((a) => a.oaci));
  const soma = new Map(); // oaci → [R$ × assentos, assentos]
  for (const { mes, url } of ultimos) {
    const f = await arquivoAcesso(`tarifa-${mes}.csv`, url);
    for await (const l of lerLinhas(f)) {
      const r = l.split(';');
      if (!refs.has(r[3]) || !CENTROS.has(r[4])) continue;
      const t = Number(String(r[5]).replace(',', '.')), n = Number(r[6]);
      if (!(t > 0) || !(n > 0)) continue;
      const s = soma.get(r[3]) ?? [0, 0];
      s[0] += t * n;
      s[1] += n;
      soma.set(r[3], s);
    }
  }
  const mm = (m) => `${m.slice(4)}/${m.slice(0, 4)}`;
  const periodo = `${mm(ultimos[0].mes)} a ${mm(ultimos.at(-1).mes)}`;
  let n = 0;
  for (const c of cities) {
    const a = referencia.get(c.codigo);
    const s = a && soma.get(a.oaci);
    // poucos assentos vendidos não dão uma média confiável
    if (!s || s[1] < 300) continue;
    set(c, 'passagemCentros', s[0] / s[1], periodo, 'ANAC, Tarifas aéreas domésticas');
    c.valores.passagemCentros.obs = `Saindo de ${a.nome} (${a.oaci}); ${formatoBR(s[1])} assentos vendidos`;
    n++;
  }
  log(`  passagem até SP, Rio ou Brasília: ${n} cidades (${periodo})`);
} catch (e) {
  log('  passagens falharam:', e.message);
}

// portos organizados (ANTAQ)
try {
  const zip = unzip(fs.readFileSync(await arquivoAcesso('instalacoes.zip', 'https://www.gov.br/antaq/pt-br/central-de-conteudos/Instalaesporturias06052025.zip/@@download/file')));
  const nome = Object.keys(zip).find((k) => /Portos\.xlsx$/i.test(k));
  const linhas = xlsx(zip[nome]).linhas('portos');
  const grau = (s) => Number(String(s ?? '').replace(/[^\d.-]/g, ''));
  const portos = linhas
    .filter((r) => r.E === 'Porto Organizado' && /opera/i.test(r.I ?? '') && !/inoperante/i.test(r.I ?? ''))
    .map((r) => {
      // a planilha traz os acentos quebrados: o nome sai do código IBGE do município (6 dígitos, sem o verificador)
      const m = municipios.find((x) => Math.floor(x.codigo / 10) === Number(String(r.U ?? '').slice(2)));
      return { nome: m?.nome ?? String(r.V ?? '').trim(), uf: m?.uf ?? r.X, lat: grau(r.AB), lon: grau(r.AC) };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.lat !== 0);
  for (const c of cities) {
    const p = portos.map((x) => ({ x, d: km(c, x) })).sort((a, b) => a.d - b.d)[0];
    if (!p) continue;
    set(c, 'portoKm', p.d, '2025', 'ANTAQ, instalações portuárias (portos organizados em operação)');
    c.valores.portoKm.obs = `Porto organizado em ${p.x.nome}/${p.x.uf}`;
  }
  log(`  ${portos.length} portos organizados`);
} catch (e) {
  log('  portos falharam:', e.message);
}

// metrópole mais perto (REGIC) e gente em volta (Censo 2022)
{
  // a hierarquia vem como "Metrópole (1C) - Município integrante do Arranjo Populacional de Curitiba/PR":
  // núcleo é a cidade que dá nome ao arranjo (ou que não está em arranjo); quem é do arranjo está na metrópole
  const hier = (c) => String(c.valores.hierarquia?.v ?? '');
  const arranjo = (c) => /Arranjo Populacional d[eo] (.+)\/([A-Z]{2})/.exec(hier(c));
  const ehMetropole = (c) => /^(Grande )?Metrópole/.test(hier(c));
  const nucleos = cities.filter((c) => ehMetropole(c) && (!arranjo(c) || norm(arranjo(c)[1]) === norm(c.nome)));
  for (const c of cities) {
    const fonte = 'IBGE, Regiões de Influência das Cidades (REGIC)';
    if (ehMetropole(c)) {
      set(c, 'metropoleKm', 0, '2018', fonte);
      const a = arranjo(c);
      c.valores.metropoleKm.obs = a && norm(a[1]) !== norm(c.nome) ? `Faz parte da metrópole de ${a[1]}/${a[2]}` : 'A própria cidade é metrópole';
      continue;
    }
    const m = nucleos.map((x) => ({ x, d: km(c, x) })).sort((a, b) => a.d - b.d)[0];
    if (!m) continue;
    set(c, 'metropoleKm', m.d, '2018', fonte);
    c.valores.metropoleKm.obs = `${m.x.nome}/${m.x.uf}`;
  }
  const popDe = new Map(todas[0].resultados[0].series.map((s) => [Number(s.localidade.id), Number(s.serie['2022'])]));
  for (const c of cities) {
    let soma = 0;
    for (const m of municipios) if (m.codigo !== c.codigo && km(c, m) <= 150) soma += popDe.get(m.codigo) ?? 0;
    set(c, 'genteEmVolta', soma / 1e6, '2022', 'IBGE, Censo 2022 (municípios com a sede a até 150 km)');
  }
}

// rodovias (OpenStreetMap, blocos do OpenFreeMap)
try {
  const { PbfReader } = await import('pbf');
  const { VectorTile } = await import('@mapbox/vector-tile');
  const tpl = (await get('https://tiles.openfreemap.org/planet')).tiles[0];
  const bloco = async (z, x, y) => {
    const f = path.join(CACHE, 'osm', `${z}-${x}-${y}.pbf`);
    if (!fs.existsSync(f)) {
      const res = await fetch(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      if (!res.ok) return null;
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
    }
    return new VectorTile(new PbfReader(new Uint8Array(fs.readFileSync(f))));
  };
  const xy = (lat, lon, z) => {
    const n = 2 ** z, r = (lat * Math.PI) / 180;
    return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
  };
  /** Menor distância (km) da sede até as linhas de um bloco que passam no filtro. */
  const linhas = function* (t, camada, z, x, y, filtro) {
    const l = t?.layers[camada];
    if (!l) return;
    for (let i = 0; i < l.length; i++) {
      const ft = l.feature(i);
      if (!filtro(ft.properties)) continue;
      const g = ft.toGeoJSON(x, y, z).geometry;
      const partes = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const p of partes) yield { props: ft.properties, coords: p };
    }
  };
  const distLinha = (c, coords) => {
    // plano local em km em volta da sede
    const kx = 111.32 * Math.cos((c.lat * Math.PI) / 180), ky = 110.57;
    let best = Infinity;
    for (let i = 1; i < coords.length; i++) {
      const ax = (coords[i - 1][0] - c.lon) * kx, ay = (coords[i - 1][1] - c.lat) * ky;
      const bx = (coords[i][0] - c.lon) * kx, by = (coords[i][1] - c.lat) * ky;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  };
  const hoje = new Date().toISOString().slice(0, 7).split('-').reverse().join('/');
  const FONTE_OSM = '© colaboradores do OpenStreetMap, via OpenFreeMap';
  for (const c of cities) {
    // autoestrada mais perto: blocos de zoom 7 (cerca de 300 km), em anéis até achar
    const [x7, y7] = xy(c.lat, c.lon, 7);
    let best = Infinity;
    for (let k = 1; k <= 4 && best === Infinity; k++) {
      for (let x = x7 - k; x <= x7 + k; x++) for (let y = y7 - k; y <= y7 + k; y++) {
        if (k > 1 && Math.abs(x - x7) < k && Math.abs(y - y7) < k) continue;
        const t = await bloco(7, x, y);
        for (const { coords } of linhas(t, 'transportation', 7, x, y, (p) => p.class === 'motorway')) best = Math.min(best, distLinha(c, coords));
      }
    }
    if (best < Infinity) set(c, 'autoestradaKm', best, hoje, FONTE_OSM);
  }
  log('  rodovias: ok');
} catch (e) {
  log('  rodovias falharam:', e.message);
}

// ---------------------------------------------------------------- desastres, vegetação e litoral
// Desastres: Atlas Digital de Desastres no Brasil (Sedec/MIDR), a base completa dos registros feitos no
// S2iD. Conta só o que o governo federal reconheceu (situação de emergência ou calamidade) com o evento
// nos últimos dez anos; doenças infecciosas (a covid) ficam de fora, porque não são do lugar.
log('Desastres (Atlas Digital, S2iD)…');
const CACHE_LUGAR = path.join(CACHE, 'desastres');
fs.mkdirSync(CACHE_LUGAR, { recursive: true });
{
  const f = path.join(CACHE_LUGAR, 'atlas.csv');
  if (!fs.existsSync(f)) {
    // a página de downloads diz o nome do arquivo da versão atual
    const pag = await (await fetch('https://atlasdigital.mdr.gov.br/paginas/downloads.xhtml', { headers: CABECALHOS })).text();
    const nome = pag.match(/href="(\/arquivos\/[^"]+Consolidado\.csv)"/)?.[1];
    if (!nome) throw new Error('Atlas Digital de Desastres: arquivo da base não encontrado na página de downloads');
    const res = await fetch('https://atlasdigital.mdr.gov.br' + nome, { headers: CABECALHOS });
    if (!res.ok) throw new Error(`Atlas Digital de Desastres: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  // CSV com ; e textos entre aspas que têm quebras de linha
  const s = fs.readFileSync(f, 'latin1');
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (aspas) {
      if (ch === '"') { if (s[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === ';') { linha.push(campo); campo = ''; }
    else if (ch === '\n') { linha.push(campo.replace(/\r$/, '')); linhas.push(linha); linha = []; campo = ''; }
    else campo += ch;
  }
  const cab = linhas[0];
  const col = (n) => cab.indexOf(n);
  const iStatus = col('Status'), iMun = col('Cod_IBGE_Mun'), iData = col('Data_Evento'), iTipo = col('descricao_tipologia');
  const anos = linhas.slice(1).map((l) => Number(l[iData]?.slice(-4))).filter((a) => a > 1990);
  const ultimo = Math.max(...anos), primeiro = ultimo - 9;
  const conta = new Map();
  for (const l of linhas.slice(1)) {
    if (l.length !== cab.length || l[iStatus] !== 'Reconhecido' || /Doen/.test(l[iTipo])) continue;
    const ano = Number(l[iData].slice(-4));
    if (ano < primeiro || ano > ultimo) continue;
    conta.set(l[iMun], (conta.get(l[iMun]) ?? 0) + 1);
  }
  for (const c of cities) set(c, 'desastres', conta.get(String(c.codigo)) ?? 0, `${primeiro}–${ultimo}`, 'MIDR, Atlas Digital de Desastres (S2iD)');
  log(`  ${primeiro}–${ultimo}: ${[...conta.values()].reduce((a, b) => a + b, 0)} reconhecimentos no Brasil`);

  // Gente atingida (desde 2026-12-06, a pedido do dono: "a casa do vizinho pode desabar"): mortos, desabrigados e
  // desalojados nos registros dos mesmos dez anos, reconhecidos ou só registrados (a prefeitura conta o estrago
  // mesmo quando não pede ajuda federal: o afundamento de Maceió), sobre a população de 2022. Fica de fora o que
  // não tira ninguém de casa (seca, calor, frio, granizo, doença). Quem é atingido duas vezes conta duas vezes; por
  // isso o número pode passar de 100%. Vale para todas as cidades; o mapa de área de risco de 2010 só tem metade.
  const iMortos = col('DH_MORTOS'), iDesab = col('DH_DESABRIGADOS'), iDesal = col('DH_DESALOJADOS');
  const qtd = (v) => {
    const x = Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(x) ? x : 0;
  };
  const gente = new Map();
  for (const l of linhas.slice(1)) {
    if (l.length !== cab.length || /Doen|Estiagem|Seca|Onda de Calor|Frio|Geada|Granizo/i.test(l[iTipo])) continue;
    const ano = Number(l[iData].slice(-4));
    if (ano < primeiro || ano > ultimo) continue;
    gente.set(l[iMun], (gente.get(l[iMun]) ?? 0) + qtd(l[iMortos]) + qtd(l[iDesab]) + qtd(l[iDesal]));
  }
  for (const c of cities) {
    const pop = c.valores.pop?.v;
    if (pop) set(c, 'atingidos', ((gente.get(String(c.codigo)) ?? 0) / pop) * 100, `${primeiro}–${ultimo}`, 'MIDR, Atlas Digital de Desastres (S2iD); IBGE, Censo 2022');
  }
  log(`  gente atingida: ${cities.filter((c) => gente.get(String(c.codigo))).length} cidades com alguém fora de casa`);
}

// Roubo: vítimas por mil moradores de 15 anos ou mais, pela pesquisa de vitimização do IBGE (2021), dividida entre as
// cidades pelo registro da polícia onde o estado publica o roubo por município (ver roubo.mjs; desde 2026-12-14)
log('Roubo (IBGE e polícias estaduais)…');
try {
  const roubo = await rouboPorCidade(cities, { cache: CACHE, xlsx, log });
  for (const c of cities) {
    const r = roubo.get(c.codigo);
    if (!r) continue;
    set(c, 'roubo', r.v, r.ano, r.fonte);
    c.valores.roubo.obs = r.obs;
  }
  log(`  roubo: ${roubo.size} cidades`);
} catch (e) {
  log('  roubo falhou:', e.message);
  for (const c of cities) {
    const d = ANTERIOR?.cidades?.find((x) => x.codigo === c.codigo)?.valores?.roubo;
    if (d) c.valores.roubo = d;
  }
}

// Moradores em setor de risco alto ou muito alto, pela setorização do Serviço Geológico do Brasil (ver risco.mjs);
// a cidade que o SGB não mapeou fica sem informação
log('Setores de risco (Serviço Geológico do Brasil)…');
try {
  const sgb = riscoPorCidade(await setoresDeRisco(CACHE, mesAtual), cities);
  for (const c of cities) {
    const m = sgb.get(c.codigo), pop = c.valores.pop?.v;
    if (!m || !pop) continue;
    set(c, 'riscoSgb', (m.pessoas / pop) * 100, m.ano, 'Serviço Geológico do Brasil, Setorização de Riscos Geológicos (risco alto e muito alto); IBGE, Censo 2022');
    c.valores.riscoSgb.obs = avisoRisco(m, milhares);
  }
  log(`  setores de risco: ${sgb.size} cidades mapeadas`);
} catch (e) {
  log('  setores de risco falharam:', e.message);
  for (const c of cities) {
    const d = ANTERIOR?.cidades?.find((x) => x.codigo === c.codigo)?.valores?.riscoSgb;
    if (d) c.valores.riscoSgb = d;
  }
}

// Vegetação nativa: MapBiomas, Coleção 11, área de cada classe por município. Floresta e formações
// naturais não florestais (savana, campo, mangue, banhado) sobre a área de terra (sem água e sem o que
// não foi observado), no último ano da coleção. O arquivo (cerca de 80 MB) vem do Google Drive do MapBiomas.
log('Vegetação nativa (MapBiomas)…');
{
  const f = path.join(CACHE, 'mapbiomas', 'cobertura.xlsx');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const pag = await (await fetch('https://brasil.mapbiomas.org/estatisticas/', { headers: CABECALHOS })).text();
    // o link do arquivo de municípios vem logo depois do título "Biomas, Estados e Municípios | Cobertura"
    const i = pag.search(/Estados e Munic[ií]pios \| Cobertura/);
    const id = i >= 0 ? pag.slice(i).match(/drive\.google\.com\/uc\?id=([\w-]+)/)?.[1] : null;
    if (!id) throw new Error('MapBiomas: link da tabela de municípios não encontrado');
    const res = await fetch(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, { headers: CABECALHOS });
    if (!res.ok) throw new Error(`MapBiomas: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  // o zip traz outro xlsx dentro
  let pasta = unzip(fs.readFileSync(f));
  const interno = Object.keys(pasta).find((k) => k.endsWith('.xlsx'));
  if (interno) pasta = unzip(pasta[interno]);
  const ss = [...pasta['xl/sharedStrings.xml'].toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    entidades([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join('')));
  const rels = Object.fromEntries([...pasta['xl/_rels/workbook.xml.rels'].toString('utf8').matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const rid = pasta['xl/workbook.xml'].toString('utf8').match(/<sheet [^>]*name="COVERAGE[^"]*"[^>]*r:id="([^"]+)"/)[1];
  const folha = pasta['xl/' + rels[rid].replace(/^\/?xl\//, '')].toString('utf8');
  const celulas = (r) => {
    const o = {};
    for (const c of r.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = /<v>([^<]*)<\/v>/.exec(c[3] ?? '')?.[1];
      o[c[1]] = /t="s"/.test(c[2]) ? ss[+v] : v;
    }
    return o;
  };
  const cab = celulas(folha.match(/<row [^>]*>([\s\S]*?)<\/row>/)[1]);
  const colDe = (nome) => Object.keys(cab).find((k) => cab[k] === nome);
  const anoCols = Object.keys(cab).filter((k) => /^y\d{4}$/.test(cab[k]));
  const colAno = anoCols.sort((a, b) => cab[a].localeCompare(cab[b])).at(-1);
  const ano = cab[colAno].slice(1);
  const cGeo = colDe('geocode'), cN1 = colDe('class_level_1');
  const area = new Map(); // código → { nativa, terra }
  for (const r of folha.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
    const o = celulas(r[1]);
    const cod = o[cGeo];
    if (!byCode.has(cod)) continue;
    const ha = Number(o[colAno] ?? 0), n1 = o[cN1] ?? '';
    const a = area.get(cod) ?? { nativa: 0, terra: 0 };
    if (!/^[56]\./.test(n1)) a.terra += ha; // 5 água, 6 não observado
    if (/^[12]\./.test(n1)) a.nativa += ha; // 1 floresta, 2 formação natural não florestal
    area.set(cod, a);
  }
  for (const c of cities) {
    const a = area.get(String(c.codigo));
    if (a && a.terra > 0) set(c, 'vegetacaoNativa', (a.nativa / a.terra) * 100, ano, 'MapBiomas, Coleção 11');
  }
  log(`  ${area.size} cidades, ano ${ano}`);
}

// Distância do litoral: linha de costa do Natural Earth (escala 1:10 milhões), em linha reta.
log('Litoral (Natural Earth)…');
{
  const costa = await cached('costa-ne10m.json', 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_coastline.geojson');
  // só os trechos perto do Brasil, para ir rápido
  const linhas = [];
  for (const ft of costa.features) {
    const ls = ft.geometry.type === 'LineString' ? [ft.geometry.coordinates] : ft.geometry.coordinates;
    for (const l of ls) if (l.some(([x, y]) => x > -80 && x < -25 && y > -40 && y < 12)) linhas.push(l);
  }
  const r = Math.PI / 180;
  for (const c of cities) {
    // plano local em km em volta da sede
    const kx = 111.32 * Math.cos(c.lat * r), ky = 110.57;
    let melhor = Infinity;
    for (const l of linhas) {
      for (let i = 1; i < l.length; i++) {
        const ax = (l[i - 1][0] - c.lon) * kx, ay = (l[i - 1][1] - c.lat) * ky;
        const bx = (l[i][0] - c.lon) * kx, by = (l[i][1] - c.lat) * ky;
        const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy;
        const t = d2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / d2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < melhor) melhor = d;
      }
    }
    set(c, 'marKm', melhor, '', 'Natural Earth, linha de costa 1:10 mi');
  }
}

// ---------------------------------------------------------------- praça perto e terra baixa (tools/dados/vizinhanca.mjs)
// praça, parque ou parquinho a até 500 m (OpenStreetMap, uma consulta por cidade, guardada em cache: a
// primeira rodada leva umas duas horas) e moradores a até 5 m de altitude nas cidades a até 30 km do mar
// Só com --pracas: o servidor da Overpass andou instável (502 em série) e a primeira rodada leva horas.
// Sem a opção, a cidade fica com o número da rodada anterior, se houver.
if (process.argv.includes('--pracas')) {
  log('Praças perto de casa (OpenStreetMap)…');
  const pracas = await pracasPerto(cities, FORMA, { cache: path.join(CACHE, 'pracas'), log });
  for (const c of cities) {
    const p = pracas.get(c.codigo);
    if (!p) continue;
    set(c, 'pracaPerto', p.pct, new Date().getFullYear(), '© colaboradores do OpenStreetMap; IBGE, Grade Estatística do Censo 2022');
    c.valores.pracaPerto.obs = `${milhares(p.lugares)} praças, parques e parquinhos desenhados no mapa.`;
  }
  log(`  praças: ${pracas.size} cidades`);
} else {
  for (const c of cities) {
    const d = ANTERIOR?.cidades?.find((x) => x.codigo === c.codigo)?.valores?.pracaPerto;
    if (d) c.valores.pracaPerto = d;
  }
}
const FONTE_TERRA_BAIXA = 'FABDEM 1.2 (Universidade de Bristol, CC BY-NC-SA 4.0, sobre o Copernicus WorldDEM-30 © DLR e Airbus); IBGE, Grade Estatística do Censo 2022';
// Terra baixa: nas cidades a até 30 km do mar, a parte dos moradores com o chão a até 5 m de altitude, pelo
// relevo sem prédios (FABDEM; tools/dados/relevo.mjs). Só com --terra-baixa: a primeira vez baixa uns 1,5 GB de
// blocos de relevo (ficam em tools/dados/cache/relevo/); sem a opção, fica o número da rodada anterior
if (process.argv.includes('--terra-baixa')) {
  log('Terra baixa perto do mar (FABDEM)…');
  const perto = cities.filter((c) => typeof c.valores.marKm?.v === 'number' && c.valores.marKm.v <= 30);
  const baixa = await terraBaixa(perto, FORMA, { cache: path.join(CACHE, 'relevo'), log });
  for (const c of cities) {
    const b = baixa.get(c.codigo);
    if (b) {
      set(c, 'terraBaixa', b.pct, 2022, FONTE_TERRA_BAIXA);
      c.valores.terraBaixa.obs = b.pessoas ? `${milhares(b.pessoas)} moradores em terra baixa.` : 'Nenhum morador em terra baixa.';
    } else if (typeof c.valores.marKm?.v === 'number' && c.valores.marKm.v > 30) {
      // longe do mar, a subida do mar não chega: zero de verdade, não falta de dado
      set(c, 'terraBaixa', 0, 2022, 'Natural Earth, linha de costa');
      c.valores.terraBaixa.obs = `A sede fica a ${Math.round(c.valores.marKm.v)} km do mar.`;
    }
  }
  log(`  terra baixa: ${baixa.size} cidades perto do mar`);
} else {
  for (const c of cities) {
    const d = ANTERIOR?.cidades?.find((x) => x.codigo === c.codigo)?.valores?.terraBaixa;
    if (d) c.valores.terraBaixa = d;
  }
}

// Ladeira: a inclinação do chão onde mora gente, pelo mesmo relevo sem prédios (tools/dados/ladeira.mjs; desde
// 2026-12-14). Só com --ladeira: a primeira vez baixa uns 430 blocos de relevo além dos da terra baixa (perto de
// 10 GB, uma hora; o resultado de cada cidade fica em tools/dados/cache/ladeira/); sem a opção, fica o número da
// rodada anterior
if (process.argv.includes('--ladeira')) {
  log('Ladeira (FABDEM)…');
  const lad = await ladeiraDasCidades(cities, FORMA, { cache: path.join(CACHE, 'ladeira'), cacheRelevo: path.join(CACHE, 'relevo'), log });
  const pct = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  for (const c of cities) {
    const l = lad.get(c.codigo);
    if (!l) continue;
    set(c, 'ladeira', l.inclinacao, 2022, FONTE_TERRA_BAIXA);
    c.valores.ladeira.obs = `${pct(l.plano)}% dos moradores vivem em chão com até ${PLANO}% de inclinação.`;
    set(c, 'chaoPlano', l.plano, 2022, FONTE_TERRA_BAIXA);
  }
  log(`  ladeira: ${lad.size} cidades`);
} else {
  for (const c of cities) {
    const d = ANTERIOR?.cidades?.find((x) => x.codigo === c.codigo)?.valores;
    if (d?.ladeira) c.valores.ladeira = d.ladeira;
    if (d?.chaoPlano) c.valores.chaoPlano = d.chaoPlano;
  }
}

// ---------------------------------------------------------------- regiões (mesorregiões do IBGE)
// Cada cidade pertence a uma mesorregião (Zona da Mata, Triângulo Mineiro…). Os números da região somam
// todos os municípios dela; os do Brasil, todos os municípios do país, para comparar.
log('Regiões…');
const regioes = {};
const brasil = { pop: 0, pop2010: 0, pib: 0, va: { total: 0, agro: 0, ind: 0, serv: 0, adm: 0 }, adultos: 0, superior: 0, homPop: 0, homSoma: 0 };
{
  const locs = await get('https://servicodados.ibge.gov.br/api/v1/localidades/municipios');
  const meso = new Map(locs.map((m) => [String(m.id), m.microrregiao?.mesorregiao ?? m['regiao-imediata']?.['regiao-intermediaria']]));
  const SIDRA = 'https://servicodados.ibge.gov.br/api/v3/agregados';
  const serie = async (url) => {
    const j = await get(url);
    const m = new Map();
    for (const v of j) for (const r of v.resultados) for (const s of r.series) {
      const ano = Object.keys(s.serie).sort().pop();
      const o = m.get(s.localidade.id) ?? { ano };
      o[v.id] = num(s.serie[ano]);
      m.set(s.localidade.id, o);
    }
    return m;
  };
  const pop10 = await serie(`${SIDRA}/202/periodos/2010/variaveis/93?localidades=N6%5Ball%5D`);
  const pib = await serie(`${SIDRA}/5938/periodos/-1/variaveis/37?localidades=N6%5Ball%5D`);
  const va = await serie(`${SIDRA}/5938/periodos/2021/variaveis/498%7C513%7C517%7C6575%7C525?localidades=N6%5Ball%5D`);
  const instr = await sidraC(10061, 2667, { 1568: [120704, 99713], 58: [108866], 2: [6794], 86: [95251] }, 'all');
  let anoPib = '';
  for (const s of todas[0].resultados[0].series) {
    const id = s.localidade.id;
    const mr = meso.get(id);
    if (!mr) continue;
    const reg = (regioes[mr.id] ??= { id: mr.id, nome: mr.nome, uf: mr.UF?.sigla, municipios: 0, pop: 0, pop2010: 0, pib: 0, va: { total: 0, agro: 0, ind: 0, serv: 0, adm: 0 }, adultos: 0, superior: 0, homPop: 0, homSoma: 0 });
    const p = num(s.serie['2022']) ?? 0;
    const p10 = pop10.get(id)?.[93] ?? 0;
    const e = { ...(pib.get(id) ?? {}), ...(va.get(id) ?? {}), ano: pib.get(id)?.ano };
    if (e.ano) anoPib = e.ano;
    const h = homicidios(id);
    for (const alvo of [reg, brasil]) {
      alvo.pop += p;
      alvo.pop2010 += p10;
      alvo.pib += e[37] ?? 0;
      alvo.va.total += e[498] ?? 0;
      alvo.va.agro += e[513] ?? 0;
      alvo.va.ind += e[517] ?? 0;
      alvo.va.serv += e[6575] ?? 0;
      alvo.va.adm += e[525] ?? 0;
      alvo.adultos += instr.val(id, 120704) ?? 0;
      alvo.superior += instr.val(id, 99713) ?? 0;
      if (h) { alvo.homPop += p; alvo.homSoma += h.v * p; }
    }
    reg.municipios++;
  }
  for (const c of cities) c.regiao = meso.get(String(c.codigo))?.id ?? null;
  brasil.anoPib = anoPib;
  for (const r of Object.values(regioes)) r.anoPib = anoPib;
  brasil.anoVa = '2021';
  for (const r of Object.values(regioes)) r.anoVa = '2021';
}
/** Números da região prontos para a tela (taxas, nunca absolutos soltos). */
const resumo = (r) => ({
  ...(r.id ? { id: r.id, nome: r.nome, uf: r.uf, municipios: r.municipios } : {}),
  pop: r.pop,
  pib: r.pib,
  crescimento: r.pop2010 ? (r.pop / r.pop2010 - 1) * 100 : null,
  pibHab: r.pop ? r.pib / r.pop : null,
  agro: r.va.total ? (r.va.agro / r.va.total) * 100 : null,
  industria: r.va.total ? (r.va.ind / r.va.total) * 100 : null,
  servicos: r.va.total ? (r.va.serv / r.va.total) * 100 : null,
  publico: r.va.total ? (r.va.adm / r.va.total) * 100 : null,
  superior: r.adultos ? (r.superior / r.adultos) * 100 : null,
  homicidios: r.homPop ? r.homSoma / r.homPop : null,
  anoPib: r.anoPib,
  anoVa: r.anoVa,
});

// ---------------------------------------------------------------- segurança da água (ANA, Atlas Águas)
// Índice de Segurança Hídrica do Abastecimento Urbano (ISH-U) do Atlas Águas 2021: junta o manancial
// (quanto ele aguenta seca e uso), o sistema produtor (se dá conta da demanda prevista até 2035) e a
// distribuição (perdas e cobertura). Classe de mínima a máxima; aqui de 1 a 5, quanto maior, mais segura.
log('Segurança da água (ANA)…');
try {
  const CLASSE = { 'Mínima': 1, Baixa: 2, 'Média': 3, Alta: 4, 'Máxima': 5 };
  const url = 'https://metadados.snirh.gov.br/geonetwork/srv/api/records/d77a2d01-0578-4c71-a57e-87f5c565aacf/attachments/AtlasAguas_Indicadores_SegurancaHidrica.xlsx';
  const linhas = xlsx(await arquivo('ana-atlas-aguas-ish.xlsx', url)).linhas('Indicadores_ISH_metadados');
  const m = new Map(linhas.map((r) => [Number(r.A), r]));
  let n = 0;
  for (const c of cities) {
    const r = m.get(c.codigo);
    const v = r && CLASSE[String(r.N).trim()];
    if (!v) continue;
    set(c, 'segurancaAgua', v, '2021', 'ANA, Atlas Águas');
    const minus = (x) => String(x ?? '').trim().toLowerCase();
    c.valores.segurancaAgua.obs = `Classe ${minus(r.N)}. Manancial: ${minus(r.F).replace(/^manancial /, '')}; sistema produtor até 2035: ${minus(r.G)}; distribuição: eficiência ${minus(r.M)}.`;
    n++;
  }
  log(`  segurança da água: ${n} cidades`);
} catch (e) {
  log(`  ANA falhou: ${e.message}`);
}

// ---------------------------------------------------------------- gravar (parcial: antes do clima, que é o mais lento)
function gravar() {
  const usadas = new Set(cities.map((c) => String(c.regiao)));
  const out = {
    gerado: new Date().toISOString().slice(0, 10),
    brasil: { ...(homReserva ? { ...resumo(brasil), homicidios: ANTERIOR.brasil?.homicidios ?? null } : resumo(brasil)), ...RENDA_BRASIL },
    regioes: Object.fromEntries(Object.values(regioes).filter((r) => usadas.has(String(r.id))).map((r) => {
      const o = resumo(r);
      if (homReserva) o.homicidios = ANTERIOR.regioes?.[r.id]?.homicidios ?? null;
      return [r.id, o];
    })),
    cidades: cities.map(({ codigo, nome, uf, lat, lon, capital, regiao, arranjo, valores }) => ({ codigo, nome, uf, lat, lon, capital, regiao, ...(arranjo ? { arranjo } : {}), valores })),
  };
  escreverComCalma(OUT, JSON.stringify(out, null, 1));
  return out;
}
/**
 * No Windows, gravar o arquivo enquanto outro programa o lê (o servidor do app, um teste) às vezes falha com
 * "UNKNOWN" (2026-12-12: derrubou a rodada no meio do clima). Grava num arquivo ao lado e troca; se falhar,
 * espera um pouco e tenta de novo.
 */
function escreverComCalma(arquivo, texto) {
  for (let i = 1; ; i++) {
    try {
      fs.writeFileSync(arquivo + '.novo', texto);
      fs.renameSync(arquivo + '.novo', arquivo);
      return;
    } catch (e) {
      if (i >= 8) throw e;
      log(`  não consegui gravar ${path.basename(arquivo)} (${e.code}); de novo em ${i * 2} s`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 2000);
    }
  }
}
gravar();
log('  gravado (sem clima novo ainda)');

// ---------------------------------------------------------------- Open-Meteo: clima e ar
// A reanálise de muitos anos pesa na cota gratuita do Open-Meteo (cada 2 semanas de dados conta como uma
// chamada; 10 mil por dia). Com 59 cidades, três anos cabem numa rodada; as respostas ficam em cache.
const LAST = new Date().getUTCFullYear() - 1;
const ANOS_CLIMA = 3;
const FIRST = LAST - ANOS_CLIMA + 1;
/**
 * Um pedido ao Open-Meteo, com cache. A cota é de 600 chamadas por minuto, 5 mil por hora e 10 mil por
 * dia (duas semanas de dado contam uma chamada): no limite do minuto, espera; no da hora ou do dia, para de
 * pedir nesta rodada e devolve null (o que já veio fica em cache; rodar o script de novo depois completa).
 */
let semCotaMeteo = false;
async function meteo(nome, url) {
  const arq = path.join(CACHE, nome);
  if (fs.existsSync(arq)) return JSON.parse(fs.readFileSync(arq, 'utf8'));
  if (semCotaMeteo) return null;
  for (let i = 0; i < 10; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'municipium-comparador' } });
    const txt = await res.text();
    if (res.ok) {
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(arq, txt);
      return JSON.parse(txt);
    }
    // limite da hora: espera 10 minutos e tenta de novo; o do dia para a rodada
    if (res.status === 429 && /hourly/i.test(txt) && i < 9) {
      gravar(); // o que já veio fica visível no app durante a espera
      await sleep(10 * 60 * 1000);
      continue;
    }
    if (res.status === 429 && /hourly|daily/i.test(txt)) {
      log('    cota do Open-Meteo acabou: o que falta fica para a próxima rodada');
      semCotaMeteo = true;
      return null;
    }
    if (res.status !== 429) throw new Error(`${url}: HTTP ${res.status}`);
    await sleep(60 * 1000); // limite por minuto
  }
  return null;
}
/** ERA5, calor de 2050, sol e ar: tudo o que vem do Open-Meteo. Pode rodar de novo (o que veio fica em cache). */
async function climaEAr() {
log('Clima (ERA5)…');
// o clima das que já estão em cache sai logo; grava a cada 25 cidades para o app não ficar sem clima
let feitas = 0;
for (const c of cities) {
  if (++feitas % 25 === 0) gravar();
  const url = 'https://archive-api.open-meteo.com/v1/archive' +
    `?latitude=${c.lat.toFixed(4)}&longitude=${c.lon.toFixed(4)}&start_date=${FIRST}-01-01&end_date=${LAST}-12-31` +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,relative_humidity_2m_mean&timezone=America%2FSao_Paulo';
  const j = await meteo(`clima-${c.codigo}-${FIRST}-${LAST}.json`, url);
  if (!j) continue;
  const d = j.daily;
  const n = d.time.length, years = n / 365.25;
  let hot = 0, cold = 0, rain = 0, sum = 0, cnt = 0, hum = 0, humN = 0, abafado = 0, abafN = 0, confortavel = 0;
  for (let i = 0; i < n; i++) {
    const tx = d.temperature_2m_max[i], tn = d.temperature_2m_min[i];
    if (tx !== null && tx >= 32) hot++;
    if (tn !== null && tn <= 10) cold++;
    if (d.precipitation_sum[i] !== null) rain += d.precipitation_sum[i];
    if (tx !== null && tn !== null) { sum += (tx + tn) / 2; cnt++; }
    if (d.relative_humidity_2m_mean?.[i] != null) { hum += d.relative_humidity_2m_mean[i]; humN++; }
    // dia abafado: ponto de orvalho de 21 °C ou mais (o "opressivo" do Weather Spark), pela temperatura
    // média do dia e a umidade média (fórmula de Magnus)
    const ur = d.relative_humidity_2m_mean?.[i];
    if (tx !== null && tn !== null && ur != null && ur > 0) {
      const t = (tx + tn) / 2, g = Math.log(ur / 100) + (17.62 * t) / (243.12 + t);
      const orvalho = (243.12 * g) / (17.62 - g);
      if (orvalho >= 21) abafado++;
      // dia confortável (desde 2026-12-07, a pedido do dono: noite sem frio não diz nada se a noite é quente):
      // máxima de 18 °C a menos de 32 °C, mínima acima de 10 °C e abaixo de 24 °C, e o ar sem abafamento
      if (tx < 32 && tx >= 18 && tn > 10 && tn < 24 && orvalho < 21) confortavel++;
      abafN++;
    }
  }
  const ano = `${FIRST}–${LAST}`, fonte = 'ERA5 via Open-Meteo';
  set(c, 'diasCalor', hot / years, ano, fonte);
  set(c, 'noitesFrias', cold / years, ano, fonte);
  set(c, 'chuva', rain / years, ano, fonte);
  set(c, 'tmedia', sum / cnt, ano, fonte);
  if (humN) set(c, 'umidade', hum / humN, ano, fonte);
  if (abafN) set(c, 'diasAbafados', (abafado / abafN) * 365, ano, fonte);
  if (abafN) set(c, 'diasConfortaveis', (confortavel / abafN) * 365, ano, fonte);
  // calor extremo (35 °C) e ondas de calor (3 dias seguidos ou mais), só informam
  const ce = calorExtremo(d.time, d.temperature_2m_max);
  set(c, 'diasCalorExtremo', ce.dias, ano, fonte);
  set(c, 'ondasCalor', ce.ondas, ano, fonte);
  const aviso = avisoOnda(ce);
  if (aviso) c.valores.ondasCalor.obs = aviso;
  // ar seco: umidade abaixo de 30% na hora mais quente (desde 2026-12-08, em Respirar)
  if (d.relative_humidity_2m_mean) {
    const as = arSeco(d.time, d.temperature_2m_max, d.temperature_2m_min, d.relative_humidity_2m_mean);
    if (as) {
      set(c, 'diasArSeco', as.dias, ano, fonte);
      const avisoAr = avisoSeco(as);
      if (avisoAr) c.valores.diasArSeco.obs = avisoAr;
    }
  }
  // altitude do ponto da sede no modelo de relevo que o Open-Meteo usa (Copernicus, 90 m)
  if (typeof j.elevation === 'number') set(c, 'altitude', j.elevation, '', 'Copernicus DEM via Open-Meteo');
  await sleep(400);
}
// a qualidade do ar vem logo depois do clima, antes do calor de 2050 e do sol, que só informam: quando a
// cota acaba no meio (as cidades novas), o que dá nota chega primeiro
log('Qualidade do ar (CAMS)…');
for (const c of cities) {
  const url = 'https://air-quality-api.open-meteo.com/v1/air-quality' +
    `?latitude=${c.lat.toFixed(4)}&longitude=${c.lon.toFixed(4)}&hourly=pm2_5&start_date=${LAST}-01-01&end_date=${LAST}-12-31`;
  const j = await meteo(`ar-${c.codigo}-${LAST}.json`, url);
  if (!j) continue;
  const v = j.hourly.pm2_5.filter((x) => x !== null);
  if (v.length) set(c, 'pm25', v.reduce((s, x) => s + x, 0) / v.length, String(LAST), 'CAMS via Open-Meteo');
  await sleep(400);
}
// ---------------------------------------------------------------- calor por volta de 2050
// Modelos climáticos de alta resolução do CMIP6 (HighResMIP, cenário de emissões altas), pelo Open-Meteo.
// Modelo tem erro próprio de temperatura, então não se usa o número dele direto: mede-se quanto a máxima
// de cada mês sobe entre 2022–2024 e 2048–2050 no modelo e soma-se isso às máximas observadas (ERA5,
// os mesmos anos de "dias sem calor forte"); contam-se os dias que passam de 32 °C. É o método do "delta".
// Um modelo só, o MRI japonês (grade de 20 km, o mais detalhado), desde 2026-12-05: com 247 cidades, dois
// modelos levavam uns seis dias de cota e o dono pediu algo mais simples (eram MRI e EC-Earth, em média).
// Cota: ~160 chamadas por ponto (6 anos); o limite diário do Open-Meteo é 10 mil: o que faltar fica para a
// próxima rodada (as respostas ficam em cache).
log('Calor por volta de 2050 (CMIP6)…');
{
  const MODELOS = ['MRI_AGCM3_2_S'];
  const JANELAS = [[2022, 2024], [2048, 2050]];
  const clima = meteo;
  /** máxima média de cada mês (1 a 12) numa série diária */
  const porMes = (d) => {
    const s = Array(13).fill(0), n = Array(13).fill(0);
    d.time.forEach((t, i) => {
      const v = d.temperature_2m_max[i];
      if (v === null) return;
      const m = Number(t.slice(5, 7));
      s[m] += v;
      n[m]++;
    });
    return s.map((x, m) => (n[m] ? x / n[m] : null));
  };
  // o quanto a máxima sobe até 2050 muda pouco de uma cidade para a vizinha: a cidade a menos de 75 km de um
  // ponto já pedido usa o mais perto deles (Niterói usa o do Rio, Contagem o de Belo Horizonte). Os pontos que
  // já estão em cache valem primeiro, para não pedir de novo o que já veio
  const RAIO = 75;
  const dist = (p, c) => Math.hypot((p.lat - c.lat) * 111, (p.lon - c.lon) * 111 * Math.cos((c.lat * Math.PI) / 180));
  const emCache = (c) => MODELOS.every((m) => JANELAS.every(([i, f]) => fs.existsSync(path.join(CACHE, `cmip6-${m}-${c.codigo}-${i}-${f}.json`))));
  const ponto = new Map(); // código → cidade cujo ponto vale
  const pedidos = cities.filter(emCache);
  for (const p of pedidos) ponto.set(p.codigo, p);
  for (const c of cities) {
    if (ponto.has(c.codigo)) continue;
    const perto = pedidos.map((p) => [p, dist(p, c)]).filter(([, d]) => d < RAIO).sort((a, b) => a[1] - b[1])[0]?.[0];
    if (perto) ponto.set(c.codigo, perto);
    else {
      pedidos.push(c);
      ponto.set(c.codigo, c);
    }
  }
  log(`  ${pedidos.length} pontos para ${cities.length} cidades (${pedidos.filter((p) => !emCache(p)).length} a baixar)`);
  // um modelo de cada vez para todos os pontos; a cidade só ganha o número quando todos os modelos cobrem o ponto
  // dela, para nenhuma ficar com um modelo e outras com dois
  const deltas = new Map(); // código do ponto → [delta por mês de cada modelo]
  for (const m of MODELOS) {
    const deste = new Map();
    for (const c of pedidos) {
      const [a, b] = await Promise.all(JANELAS.map(([i, f]) => clima(`cmip6-${m}-${c.codigo}-${i}-${f}.json`,
        `https://climate-api.open-meteo.com/v1/climate?latitude=${c.lat.toFixed(4)}&longitude=${c.lon.toFixed(4)}&start_date=${i}-01-01&end_date=${f}-12-31&models=${m}&daily=temperature_2m_max`)));
      if (!a || !b) continue;
      const ma = porMes(a.daily), mb = porMes(b.daily);
      deste.set(c.codigo, ma.map((x, k) => (x !== null && mb[k] !== null ? mb[k] - x : null)));
    }
    if (deste.size < pedidos.length) log(`    ${m}: ${deste.size} de ${pedidos.length} pontos (o resto na próxima rodada)`);
    for (const [k, d] of deste) (deltas.get(k) ?? deltas.set(k, []).get(k)).push(d);
  }
  let n = 0;
  for (const c of cities) {
    const ds = deltas.get(ponto.get(c.codigo).codigo);
    const arqEra = path.join(CACHE, `clima-${c.codigo}-${FIRST}-${LAST}.json`);
    const era = fs.existsSync(arqEra) ? JSON.parse(fs.readFileSync(arqEra, 'utf8')) : null;
    // só com todos os modelos no ponto: todas as cidades com número saem do mesmo jeito
    if (ds?.length !== MODELOS.length || !era) continue;
    const media = (k) => {
      const v = ds.map((d) => d[k]).filter((x) => x !== null);
      return v.length ? v.reduce((p, q) => p + q, 0) / v.length : 0;
    };
    const d = era.daily;
    let quente = 0;
    d.time.forEach((t, i) => {
      const tx = d.temperature_2m_max[i];
      if (tx !== null && tx + media(Number(t.slice(5, 7))) >= 32) quente++;
    });
    const anos = d.time.length / 365.25;
    const aquecimento = [...Array(12).keys()].reduce((p, k) => p + media(k + 1), 0) / 12;
    set(c, 'diasCalor2050', quente / anos, '2048–2050', `CMIP6 HighResMIP via Open-Meteo (modelo MRI-AGCM3.2-S) sobre ERA5`);
    const p = ponto.get(c.codigo);
    const onde = p.codigo === c.codigo ? '' : ` Aquecimento do ponto de ${p.nome}, a ${Math.round(dist(p, c))} km.`;
    c.valores.diasCalor2050.obs = `A máxima do dia sobe em média ${aquecimento.toFixed(1).replace('.', ',')} °C no modelo; hoje são ${Math.round(c.valores.diasCalor?.v ?? 0)} dias de calor forte por ano.${onde}`;
    n++;
  }
  log(`  calor por volta de 2050: ${n} cidades`);
}

log('Horas de sol (ERA5)…');
for (const c of cities) {
  const url = 'https://archive-api.open-meteo.com/v1/archive' +
    `?latitude=${c.lat.toFixed(4)}&longitude=${c.lon.toFixed(4)}&start_date=${LAST}-01-01&end_date=${LAST}-12-31` +
    '&daily=sunshine_duration&timezone=America%2FSao_Paulo';
  const j = await meteo(`sol-${c.codigo}-${LAST}.json`, url);
  const v = j?.daily.sunshine_duration.filter((x) => x !== null) ?? [];
  if (v.length) set(c, 'solHoras', v.reduce((a, b) => a + b, 0) / v.length / 3600, String(LAST), 'ERA5 via Open-Meteo');
  // dia encoberto: sol em até um quinto do tempo entre o nascer e o pôr do sol (pela latitude e o dia do ano)
  if (j) {
    const lat = (c.lat * Math.PI) / 180;
    let enc = 0, m = 0;
    j.daily.time.forEach((t, i) => {
      const sol = j.daily.sunshine_duration[i];
      if (sol === null) return;
      const dia = (Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)) - Date.UTC(+t.slice(0, 4), 0, 1)) / 864e5 + 1;
      const dec = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + dia)) / 365);
      const h = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(dec))));
      const claro = ((2 * h) / ((15 * Math.PI) / 180)) * 3600;
      if (sol <= 0.2 * claro) enc++;
      m++;
    });
    if (m) set(c, 'diasEncobertos', (enc / m) * 365, String(LAST), 'ERA5 via Open-Meteo');
  }
  await sleep(400);
}
}

// ---------------------------------------------------------------- gravar
// Com --esperar-cota, quando a cota do dia acaba o script grava o que tem, espera algumas horas e continua,
// até completar (com 250 cidades, o clima leva uns cinco dias de cota)
const ESPERAR = process.argv.includes('--esperar-cota');
// primeiro só com o que já está em cache (sem pedir nada): o app fica logo com o clima das cidades de antes
semCotaMeteo = true;
await climaEAr();
gravar();
log('  gravado com o clima que já estava em cache');
let out;
for (;;) {
  semCotaMeteo = false;
  await climaEAr();
  out = gravar();
  if (!semCotaMeteo || !ESPERAR) break;
  log(`  ${new Date().toLocaleString('pt-BR')}: gravado; esperando 3 horas pela cota do Open-Meteo`);
  await sleep(3 * 3600 * 1000);
}
log(`Pronto: ${cities.length} cidades em ${path.relative(ROOT, OUT)}`);
const ESPERADOS = ['pop', 'rendaMediana', 'salarioSM', 'formalidade', 'superior', 'idebIniciais', 'chegaram', 'longe', 'internet', 'esgoto', 'favela', 'homicidios', 'leitosSUS', 'comparecimento', 'encontro', 'diasCalor', 'pm25', 'ate30min', 'creche', 'ruaCompleta', 'bueiro', 'aps', 'equipCultura', 'distCentro', 'cidadeContinua'];
for (const c of out.cidades) {
  const faltam = ESPERADOS.filter((k) => !(k in c.valores));
  log(`  ${c.nome}/${c.uf}: ${Object.keys(c.valores).length} dados${faltam.length ? ` · faltam: ${faltam.join(', ')}` : ''}`);
}
