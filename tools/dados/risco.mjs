// Moradores em setor de risco alto ou muito alto, pela Setorização de Riscos Geológicos do Serviço Geológico do
// Brasil (SGB, antiga CPRM), desde 2026-12-07, a pedido do dono: o mapa de área de risco do IBGE e do Cemaden é de
// 2010 e cobre metade das 247. O SGB vai a campo desde 2011 e marca os setores de risco alto e muito alto
// (deslizamento, inundação, enxurrada, erosão, queda de blocos), com a estimativa de casas e de moradores em
// cada um; refaz o mapa de tempos em tempos (Canoas e Rio do Sul em 2025, depois das enchentes).
//
// Cobre 153 das 247 (1.602 municípios ao todo). Não cobre as capitais que mapeiam o próprio risco (Rio, São
// Paulo, Belo Horizonte, Salvador, Recife), nem Santos, Petrópolis e Blumenau: a cidade fora da setorização
// fica sem informação, e não com risco zero. A conta não é a mesma do mapa de 2010 (que contava o setor do
// Censo inteiro que encostava na área de risco): nas 105 que têm os dois, a correlação de postos é 0,49.
//
// Vem da camada pública do geoportal do SGB (ArcGIS, sem chave), só os atributos, sem o desenho dos setores.

import fs from 'node:fs';
import path from 'node:path';

const CAMADA = 'https://geoportal.sgb.gov.br/server/rest/services/gestaoterritorial/risco/MapServer/0/query';
const CAMPOS = 'objectid,uf,municipio,data_setor,tipolo_g1,grau_risco,num_domi,num_pess';
const GRAUS = new Set(['Alto', 'Muito alto']);

/** Todos os setores (atributos), guardados em cache por mês. */
export async function setoresDeRisco(cache, mes) {
  fs.mkdirSync(cache, { recursive: true });
  const f = path.join(cache, `sgb-setores-${mes}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const todos = [];
  for (let off = 0; ; off += 5000) {
    const url = `${CAMADA}?where=1%3D1&outFields=${CAMPOS}&returnGeometry=false&orderByFields=objectid&resultOffset=${off}&resultRecordCount=5000&f=json`;
    const j = await (await fetch(url, { headers: { 'User-Agent': 'municipium-dados' } })).json();
    if (j.error) throw new Error(`SGB: ${JSON.stringify(j.error).slice(0, 200)}`);
    todos.push(...j.features.map((x) => x.attributes));
    if (j.features.length < 5000) break;
  }
  fs.writeFileSync(f, JSON.stringify(todos));
  return todos;
}

const chave = (nome, uf) =>
  `${String(nome ?? '').replace(/\s*\([A-Z]{2}\)\s*$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-']/g, ' ').replace(/\s+/g, ' ').toLowerCase().trim()}|${uf}`;

const TIPO = { Deslizamento: 'deslizamento', Inundação: 'inundação', Enchente: 'inundação', Alagamento: 'inundação', Enxurrada: 'enxurrada', Erosão: 'erosão' };

/**
 * Por cidade: { pessoas, setores, ano (do mapeamento mais recente), tipos } dos setores de risco alto e muito
 * alto. cidades: [{ codigo, nome, uf }]. Devolve Map(codigo → resumo).
 */
export function riscoPorCidade(setores, cidades) {
  const porMun = new Map();
  for (const s of setores) {
    if (!GRAUS.has(s.grau_risco)) continue;
    const k = chave(s.municipio, s.uf);
    const m = porMun.get(k) ?? { pessoas: 0, setores: 0, ano: 0, tipos: {} };
    m.pessoas += s.num_pess ?? 0;
    m.setores++;
    const ano = Number(String(s.data_setor ?? '').slice(0, 4));
    if (ano > m.ano) m.ano = ano;
    const t = TIPO[s.tipolo_g1] ?? 'outros';
    m.tipos[t] = (m.tipos[t] ?? 0) + (s.num_pess ?? 0);
    porMun.set(k, m);
  }
  const out = new Map();
  for (const c of cidades) {
    const m = porMun.get(chave(c.nome, c.uf));
    if (m) out.set(c.codigo, m);
  }
  return out;
}

/** O aviso da dica: quantos setores, de que tipo e quando. */
export function avisoRisco(m, milhares) {
  const tipos = Object.entries(m.tipos)
    .map(([t, p]) => [t, Math.round((p / m.pessoas) * 100)])
    .filter(([, pct]) => pct >= 1)
    .sort((a, b) => b[1] - a[1])
    .map(([t, pct]) => `${t} ${pct}%`);
  return `${milhares(m.pessoas)} moradores em ${m.setores} setores, mapeados até ${m.ano}${tipos.length ? ` (${tipos.join(', ')})` : ''}.`;
}
