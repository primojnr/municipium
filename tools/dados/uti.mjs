// UTI ao alcance (desde 2026-12-14, a pedido do dono, na revisão do que é injusto por natureza). Antes a nota
// contava os leitos de UTI do SUS da própria mancha urbana por morador, e a cidade sem leito nenhum levava zero:
// 410 das 956 cidades, porque o SUS põe a UTI na cidade-polo de propósito, e o polo dividia os leitos da região
// só pelos moradores dele. Agora conta o que a pessoa tem ao alcance: os leitos de UTI do SUS a até duas horas de
// estrada, divididos por toda a gente que também conta com eles (a "área de captação flutuante em dois passos",
// o método de acesso a serviço de saúde mais usado). Até uma hora de estrada o leito conta inteiro; daí cai aos
// poucos até zero em duas horas.
//
// 1º passo: cada município com UTI do SUS divide os leitos pela gente a até duas horas dele (com o mesmo peso).
// 2º passo: a cidade soma a parte de todos os municípios com UTI a até duas horas dela (com o mesmo peso).
// Assim o leito de Juiz de Fora conta para as cidades em volta, e a cidade-polo não leva os leitos da região
// inteira só para os moradores dela.
//
// Leitos: o que o CNES dá como do SUS, e no hospital público toda a UTI que ele tem (baixar.mjs): o cadastro marca
// como "não SUS" a UTI de hospital público sem habilitação federal, e ela atende pelo SUS.
//
// O tempo vem do OSRM (router.project-osrm.org, o servidor de demonstração: carro, sem trânsito, no máximo um
// pedido por segundo, com cache), de cada município com UTI do SUS até os municípios a até RAIO km em linha reta.
// O tempo de ida vale para a volta. Sede a sede: serve para comparar as cidades, não para prometer a viagem.
import fs from 'node:fs';
import path from 'node:path';

const OSRM = 'https://router.project-osrm.org/table/v1/driving/';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** O servidor de demonstração aceita até 100 pontos por pedido: a origem e 99 destinos. */
const POR_PEDIDO = 99;
/** Até aqui o leito conta inteiro (minutos de estrada). */
export const PERTO_MIN = 60;
/** Daqui para a frente o leito não conta mais. */
export const LONGE_MIN = 120;
/** Peso do leito pelo tempo de estrada: 1 até uma hora, caindo em linha reta até zero em duas horas. */
export const pesoTempo = (min) => (min <= PERTO_MIN ? 1 : min >= LONGE_MIN ? 0 : (LONGE_MIN - min) / (LONGE_MIN - PERTO_MIN));

const km = (a, b) => {
  const kx = 111.32 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((a.lat - b.lat) * 110.57, (a.lon - b.lon) * kx);
};

/** Minutos de estrada da origem até cada destino, em pedidos de 99, com cache por origem. */
async function minutos(origem, destinos, pasta, log) {
  const f = path.join(pasta, `${origem.codigo}.json`);
  if (fs.existsSync(f)) {
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    const tem = new Set(r.alvos);
    if (destinos.every((d) => tem.has(d.codigo))) return new Map(r.alvos.map((c, i) => [c, r.min[i]]));
  }
  const alvos = [], min = [];
  for (let i = 0; i < destinos.length; i += POR_PEDIDO) {
    const lote = destinos.slice(i, i + POR_PEDIDO);
    const coords = [origem, ...lote].map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
    let ok = false;
    for (let tentativa = 0; tentativa < 5 && !ok; tentativa++) {
      try {
        const res = await fetch(`${OSRM}${coords}?sources=0&annotations=duration`, { headers: { 'User-Agent': 'municipium-dados' } });
        const j = await res.json();
        if (j.code !== 'Ok') throw new Error(j.code);
        lote.forEach((d, k) => {
          alvos.push(d.codigo);
          const s = j.durations[0][k + 1];
          min.push(s == null ? null : s / 60);
        });
        ok = true;
      } catch (e) {
        await espera(3000 * (tentativa + 1));
      }
      await espera(1100);
    }
    if (!ok) {
      log(`  UTI: o roteador não respondeu para ${origem.codigo}`);
      return null;
    }
  }
  fs.writeFileSync(f, JSON.stringify({ alvos, min }));
  return new Map(alvos.map((c, i) => [c, min[i]]));
}

/**
 * `municipios` = todos os municípios do país ({ codigo, lat, lon }, a sede); `popDe` = código → moradores;
 * `leitos` = código → leitos de UTI do SUS; `cidades` = códigos das cidades do grupo. Devolve Map código →
 * { porCemMil, maisPerto (minutos até o município com UTI do SUS mais perto), onde (o código dele), alcance
 * (municípios com UTI a até duas horas) }. A cidade com o roteador sem resposta para algum município com UTI fica de fora.
 */
export async function utiAoAlcance(municipios, popDe, leitos, cidades, { pasta, log, raio = 150 }) {
  fs.mkdirSync(pasta, { recursive: true });
  const comUti = municipios.filter((m) => (leitos.get(m.codigo) ?? 0) > 0);
  const tempos = new Map(); // município com UTI → Map(destino → minutos)
  let feitos = 0;
  for (const h of comUti) {
    const destinos = municipios.filter((m) => m.codigo !== h.codigo && km(h, m) <= raio);
    const t = await minutos(h, destinos, pasta, log);
    if (t) {
      t.set(h.codigo, 0);
      tempos.set(h.codigo, t);
    }
    if (++feitos % 50 === 0) log(`  UTI: ${feitos} de ${comUti.length} municípios com UTI do SUS`);
  }
  // 1º passo: leitos de cada município com UTI sobre a gente que conta com ele
  const razao = new Map();
  for (const [h, t] of tempos) {
    let gente = 0;
    for (const [m, min] of t) if (min != null) gente += pesoTempo(min) * (popDe.get(m) ?? 0);
    if (gente > 0) razao.set(h, leitos.get(h) / gente);
  }
  // 2º passo: cada cidade soma a parte dos municípios com UTI ao alcance
  const out = new Map();
  for (const c of cidades) {
    let soma = 0, maisPerto = Infinity, onde = null, alcance = 0;
    for (const [h, t] of tempos) {
      const min = t.get(c);
      if (min == null) continue;
      if (min < maisPerto) {
        maisPerto = min;
        onde = h;
      }
      const p = pesoTempo(min);
      if (p > 0 && razao.has(h)) {
        soma += p * razao.get(h);
        alcance++;
      }
    }
    out.set(c, { porCemMil: soma * 1e5, maisPerto: isFinite(maisPerto) ? maisPerto : null, onde, alcance });
  }
  if (tempos.size < comUti.length) log(`  UTI: ${comUti.length - tempos.size} municípios com UTI ficaram sem tempo de estrada`);
  return out;
}
