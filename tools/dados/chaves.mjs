// Preço do metro quadrado pelos anúncios do Chaves na Mão (desde 2026-12-07, a pedido do dono: o FipeZAP mede
// o aluguel em 35 das 247 cidades e a compra em 50, e ele queria o preço em todas, inclusive o da parte barata e
// o da parte cara da cidade).
//
// Os termos de uso do Chaves na Mão proíbem robôs que raspam o site. O próprio site, porém, abre aos agentes de IA
// um servidor MCP sem chave (https://www.chavesnamao.com.br/.well-known/mcp/server-card.json), e o llms.txt dele
// pede que os agentes usem esse servidor para consultas amplas de anúncios e preços; o robots.txt diz
// ai-input=yes. É só por ele que este script pergunta, uma consulta por segundo no máximo (o limite é 60 por
// minuto), com cache: cada página de resultado é guardada em tools/dados/cache/chaves/ e não é pedida de novo.
//
// Para cada cidade: apartamentos à venda e para alugar, até 4 páginas de 15 (60 anúncios), na ordem do site.
// Com --casas, também casas (2 páginas). O "total" de anúncios que o servidor devolve não serve (São José do Rio
// Preto com 677 mil apartamentos à venda) e não é usado.
//
// Separar por número de quartos, como o FipeZAP, foi testado e piorou: o filtro do servidor é "N quartos ou mais",
// e só os de 2 quartos dos 60 anúncios são uns 26 por cidade, mais soltos (postos contra o FipeZAP de 0,78 para 0,65).
//
// Uso: node tools/dados/chaves.mjs [--casas] [--so=Santos,Recife]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(AQUI, 'cache', 'chaves');
const MCP = 'https://www.chavesnamao.com.br/api/mcp/';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const sem = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Páginas de 15 anúncios por tipo de imóvel. */
export const PAGINAS = { apartamento: 4, casa: 2 };
/** Área mínima que conta: abaixo disso o anúncio quase sempre traz a área errada ("10 m²", "20 m²"). */
export const AREA_MIN = 25;
/** Anúncios válidos para a cidade ter o preço; e para ter a parte barata e a parte cara (o quarto de baixo e o de cima). */
export const MIN_MEDIANA = 20;
export const MIN_QUARTOS = 40;
/** Faixas plausíveis do metro quadrado (fora disso é erro de digitação). */
const FAIXA = { venda: [800, 60000], aluguel: [5, 400] };
/**
 * Aluguel de um ano abaixo disso do preço de compra (por m²) não existe: é diária de temporada misturada com aluguel
 * por mês, nas cidades de praia (2026-12-12, com as 503: Torres e Capão da Canoa saíam com 0,7% e 0,9%, e anúncios
 * de R$ 220 por 50 m²; a mediana do grupo é perto de 7%, a terceira mais baixa, Itapema, 3,1%). O aluguel do Chaves
 * dessas cidades fica de fora.
 */
const RENDA_MINIMA = 0.02;
/**
 * Mediana do m² acima disso vezes o quarto de baixo: os anúncios misturam dois mercados, e a mediana não diz o
 * preço da cidade (2026-12-13, com as 901: em Porto Feliz, 26 dos 36 apartamentos à venda ficam num condomínio de
 * luxo na zona rural, de R$ 9 a 15 milhões, e a mediana saía R$ 34 mil o m², contra R$ 3,5 a 6 mil o resto; nas
 * outras 201 cidades a razão vai até 1,9, e o meio do grupo é 1,3). A cidade fica sem o preço.
 */
const MISTURA = 3;

let id = 1;
let ultimo = 0;

/** Nome do arquivo de cache de uma página. */
const arquivo = (cidade, transacao, tipo, p) => path.join(CACHE, `${cidade.codigo}_${transacao}_${tipo}_${p}.json`);

/** Uma página de resultado; devolve { results: [[id, preço, área, cidade, bairro, quartos]] } ou null. */
async function pagina(cidade, transacao, tipo, p) {
  const f = arquivo(cidade, transacao, tipo, p);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const filters = { transaction: transacao, propertyType: tipo, city: cidade.nome, state: cidade.uf };
  for (let t = 0; t < 4; t++) {
    const falta = ultimo + 1000 - Date.now();
    if (falta > 0) await espera(falta);
    ultimo = Date.now();
    try {
      const r = await fetch(MCP, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': 'municipium-dados' },
        body: JSON.stringify({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'search_realty_listings', arguments: { filters, page: p } } }),
      });
      if (r.status === 429) throw new Error('429');
      const j = await r.json();
      const s = j.result?.structuredContent;
      if (!s) throw new Error(JSON.stringify(j).slice(0, 160));
      const out = {
        results: (s.results ?? []).map((x) => [x.id, x.priceBRL ?? null, x.areaM2 ?? null, x.location?.city ?? null, x.location?.neighborhood ?? null, x.bedrooms ?? null]),
      };
      fs.writeFileSync(f, JSON.stringify(out));
      return out;
    } catch (e) {
      console.log(`  erro ${cidade.nome} ${transacao} ${tipo} p${p}: ${String(e.message ?? e).slice(0, 100)}`);
      await espera(10000 * (t + 1));
    }
  }
  return null;
}

/** Os anúncios de um tipo numa cidade, sem repetidos e só da própria cidade. */
export function anuncios(cidade, transacao, tipo) {
  const vistos = new Set();
  const out = [];
  for (let p = 1; p <= PAGINAS[tipo]; p++) {
    const f = arquivo(cidade, transacao, tipo, p);
    if (!fs.existsSync(f)) break;
    for (const r of JSON.parse(fs.readFileSync(f, 'utf8')).results) {
      if (vistos.has(r[0]) || sem(r[3]) !== sem(cidade.nome)) continue;
      vistos.add(r[0]);
      out.push(r);
    }
  }
  return out;
}

const quantil = (s, q) => {
  const i = (s.length - 1) * q, a = Math.floor(i);
  return s[a] + (s[Math.ceil(i)] - s[a]) * (i - a);
};

/**
 * O metro quadrado de um tipo de imóvel numa cidade: mediana, o quarto de baixo (até quanto custa a parte mais
 * barata dos anúncios) e o de cima (a partir de quanto custa a parte mais cara), e quantos anúncios valeram.
 */
export function metroQuadrado(cidade, transacao, tipo) {
  const [lo, hi] = FAIXA[transacao];
  const v = anuncios(cidade, transacao, tipo)
    .filter(([, preco, area]) => preco > 0 && area >= AREA_MIN)
    .map(([, preco, area]) => preco / area)
    .filter((x) => x >= lo && x <= hi)
    .sort((a, b) => a - b);
  if (v.length >= MIN_MEDIANA && quantil(v, 0.5) > MISTURA * quantil(v, 0.25)) return { n: v.length, mediana: null, barata: null, cara: null, misturado: true };
  return {
    n: v.length,
    mediana: v.length >= MIN_MEDIANA ? quantil(v, 0.5) : null,
    barata: v.length >= MIN_QUARTOS ? quantil(v, 0.25) : null,
    cara: v.length >= MIN_QUARTOS ? quantil(v, 0.75) : null,
  };
}

/** O mês em que a página 1 de uma cidade foi baixada, em MM/AAAA. */
function mesDaColeta(cidade, transacao) {
  const d = fs.statSync(arquivo(cidade, transacao, 'apartamento', 1)).mtime;
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** Cidades que o FipeZAP e o Chaves medem, no mínimo, para corrigir a diferença entre os dois. */
const MIN_COMPARADAS = 10;

/**
 * O preço do Chaves na Mão nas cidades que o FipeZAP não mede (desde 2026-12-07, a pedido do dono). Roda depois do
 * FipeZAP: onde ele já pôs aluguelM2 ou compraM2, fica o dele. O Chaves é corrigido pela diferença mediana para o
 * FipeZAP nas cidades que os dois medem (o aluguel dele sai uns 13% acima; a compra, quase igual). Grava também a
 * parte barata e a parte cara (o quarto de baixo e o de cima do m², com 40 anúncios ou mais) só nessas cidades: onde
 * o preço é o do FipeZAP, o quarto do Chaves pode sair abaixo da mediana do índice (no Rio, o Chaves tem anúncio na
 * Barra, no Recreio e em Campo Grande) e os dois números se contradiriam.
 * set(cidade, id, valor, ano, fonte) é o de baixar.mjs. Devolve, por item, quantas cidades comparou, o fator e
 * quantas ganharam o preço.
 */
export function precosChaves(cidades, set) {
  const resumo = {};
  for (const [tr, id] of [['venda', 'compraM2'], ['aluguel', 'aluguelM2']]) {
    const m2 = new Map(cidades.map((c) => [c, metroQuadrado(c, tr, 'apartamento')]));
    const razoes = cidades
      .filter((c) => c.valores[id] && m2.get(c).mediana)
      .map((c) => m2.get(c).mediana / c.valores[id].v)
      .sort((a, b) => a - b);
    if (razoes.length < MIN_COMPARADAS) {
      resumo[id] = { comparadas: razoes.length, fator: null, novas: 0, faixas: 0 };
      continue;
    }
    const fator = quantil(razoes, 0.5);
    const pct = Math.round((fator - 1) * 100);
    const diferenca = pct === 0 ? 'sai igual ao do FipeZAP' : `sai ${Math.abs(pct)}% ${pct > 0 ? 'acima' : 'abaixo'} do FipeZAP`;
    const obs = `O FipeZAP não mede esta cidade. Nas ${razoes.length} cidades que os dois medem, o m² do Chaves na Mão ${diferenca}, e o número foi corrigido por isso.`;
    const verbo = tr === 'venda' ? 'vender' : 'alugar';
    const casas = tr === 'venda' ? 0 : 2;
    const r = (x) => Math.round((x / fator) * 10 ** casas) / 10 ** casas;
    let novas = 0, faixas = 0;
    const temporada = [], misturados = [];
    for (const c of cidades) {
      const q = m2.get(c);
      if (!c.valores[id] && q.misturado) misturados.push(c.nome);
      if (c.valores[id] || q.mediana == null) continue;
      if (tr === 'aluguel' && c.valores.compraM2 && (r(q.mediana) * 12) / c.valores.compraM2.v < RENDA_MINIMA) {
        temporada.push(c.nome);
        continue;
      }
      const ano = mesDaColeta(c, tr);
      set(c, id, r(q.mediana), ano, `Chaves na Mão, mediana do m² de ${q.n} apartamentos anunciados para ${verbo}`);
      c.valores[id].obs = obs;
      novas++;
      if (q.barata == null) continue;
      const fonte = `Chaves na Mão, ${q.n} apartamentos anunciados para ${verbo}`;
      set(c, `${id}Barata`, r(q.barata), ano, fonte);
      set(c, `${id}Cara`, r(q.cara), ano, fonte);
      c.valores[`${id}Barata`].obs = c.valores[`${id}Cara`].obs = obs;
      faixas++;
    }
    resumo[id] = { comparadas: razoes.length, fator, novas, faixas, temporada, misturados };
  }
  return resumo;
}

/** Pergunta ao servidor tudo o que ainda falta no cache. */
export async function baixarChaves(cidades, { casas = false } = {}) {
  fs.mkdirSync(CACHE, { recursive: true });
  const tipos = casas ? ['apartamento', 'casa'] : ['apartamento'];
  let k = 0;
  for (const c of cidades) {
    k++;
    const linha = [];
    for (const tipo of tipos) for (const tr of ['venda', 'aluguel']) {
      let n = 0;
      for (let p = 1; p <= PAGINAS[tipo]; p++) {
        const r = await pagina(c, tr, tipo, p);
        if (!r) break;
        const daCidade = r.results.filter((x) => sem(x[3]) === sem(c.nome)).length;
        n += daCidade;
        // página incompleta ou já com anúncios de outra cidade: não há mais o que buscar
        if (r.results.length < 15 || daCidade < r.results.length) break;
      }
      linha.push(`${tr[0]}${tipo[0]} ${n}`);
    }
    console.log(`${k}/${cidades.length} ${c.nome}-${c.uf}: ${linha.join(', ')}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dados = JSON.parse(fs.readFileSync(path.join(AQUI, '..', '..', 'src', 'data', 'cidades.json'), 'utf8'));
  const so = process.argv.find((a) => a.startsWith('--so='))?.slice(5).split(',').map(sem);
  const cidades = dados.cidades.filter((c) => !so || so.includes(sem(c.nome)));
  await baixarChaves(cidades, { casas: process.argv.includes('--casas') });
  console.log('fim');
}
