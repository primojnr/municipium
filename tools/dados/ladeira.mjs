// Ladeira: o quanto o chão da cidade é inclinado para andar a pé e de bicicleta. Desde 2026-12-14, a pedido do dono:
// em Juiz de Fora "um dos grandes impedimentos é a quantidade absurda de ladeira", e quem mora entre a cidade alta e
// a baixa "não tem muita saída se não for descer ou subir"; outras cidades são planas e fáceis de atravessar.
//
// Não há dado nacional pronto: só Belo Horizonte publica a declividade rua por rua, e São Paulo um mapa de relevo.
// A conta usa o chão do FABDEM (o relevo de 30 m sem prédios e árvores, o mesmo da terra baixa; ver relevo.mjs)
// nos quadrados de 200 m da grade do Censo 2022 onde mora gente (forma.mjs): é por eles que passam as ruas. A
// inclinação de cada quadrado é a do plano que melhor passa pelos pontos do chão dentro dele, um a cada 30 m (o
// plano de 200 m apaga o erro de 1 a 2 m de cada ponto). Por cidade:
// - inclinação mediana: metade dos moradores vive em chão mais inclinado que isso (vale na nota);
// - chão plano: parte dos moradores em quadrado com até 5% de inclinação (só informa).
// Testada e recusada no mesmo dia: a subida no caminho até o centro, em linha reta (passa por cima do morro que a
// rua contorna: o Rio caía 38 posições e Niterói 64) e pelo caminho mais fácil por dentro da cidade (diluía a
// ladeira no caminho todo: Juiz de Fora e Maringá quase iguais). E o dono não quis medir pelo centro: "nem sempre
// privilegiar o centro é alguma coisa".

import fs from 'node:fs';
import path from 'node:path';
import { fromArrayBuffer } from 'geotiff';
import { albersInv } from './forma.mjs';
import { bloco } from './relevo.mjs';

export const PLANO = 5; // %: a rampa que a bicicleta e o carrinho sobem sem sofrer

/** Lê o chão do FABDEM numa caixa [lon0, lat0, lon1, lat1]; devolve (lat, lon) → metros, ou null. */
async function leitor(caixa, cacheRelevo, log) {
  const js = [];
  for (let la = Math.floor(caixa[1]); la <= Math.floor(caixa[3]); la++)
    for (let lo = Math.floor(caixa[0]); lo <= Math.floor(caixa[2]); lo++) {
      const b = await bloco(la + 0.5, lo + 0.5, cacheRelevo, log);
      if (!b) continue;
      const img = await (await fromArrayBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))).getImage();
      const bb = img.getBoundingBox(), w = img.getWidth(), h = img.getHeight();
      const px = (lon) => Math.round(((lon - bb[0]) / (bb[2] - bb[0])) * w);
      const py = (lat) => Math.round(((bb[3] - lat) / (bb[3] - bb[1])) * h);
      const win = [Math.max(0, px(caixa[0])), Math.max(0, py(caixa[3])), Math.min(w, px(caixa[2])), Math.min(h, py(caixa[1]))];
      if (win[2] <= win[0] || win[3] <= win[1]) continue;
      const [r] = await img.readRasters({ window: win });
      js.push({ bb, w, h, win, r });
    }
  return (lat, lon) => {
    for (const j of js) {
      const x = Math.floor(((lon - j.bb[0]) / (j.bb[2] - j.bb[0])) * j.w) - j.win[0];
      const y = Math.floor(((j.bb[3] - lat) / (j.bb[3] - j.bb[1])) * j.h) - j.win[1];
      const ww = j.win[2] - j.win[0], hh = j.win[3] - j.win[1];
      if (x >= 0 && y >= 0 && x < ww && y < hh) {
        const v = j.r[y * ww + x];
        return v > -100 ? v : null; // -9999 = sem dado (mar)
      }
    }
    return null;
  };
}

/** Valor em que se chega à parte q do peso, em pares [valor, peso]. */
function quantil(pares, q) {
  const s = [...pares].sort((a, b) => a[0] - b[0]);
  const tot = s.reduce((t, p) => t + p[1], 0);
  let acc = 0;
  for (const [v, w] of s) {
    acc += w;
    if (acc >= q * tot) return v;
  }
  return s.at(-1)?.[0] ?? null;
}

/** As medidas de uma cidade. celulas: [{ x, y, lado, pop }] (Albers). */
export async function medirLadeira(celulas, { cacheRelevo, log = () => {} }) {
  const cel = celulas.filter((q) => q.lado === 200 && q.pop > 0);
  if (!cel.length) return null;
  const pts = cel.map((q) => albersInv(q.x, q.y));
  const caixa = [
    Math.min(...pts.map((p) => p[1])) - 0.01, Math.min(...pts.map((p) => p[0])) - 0.01,
    Math.max(...pts.map((p) => p[1])) + 0.01, Math.max(...pts.map((p) => p[0])) + 0.01,
  ];
  const z = await leitor(caixa, cacheRelevo, log);
  const incl = [];
  for (const q of cel) {
    const zs = [];
    let soma = 0;
    for (let dx = -90; dx <= 90; dx += 30)
      for (let dy = -90; dy <= 90; dy += 30) {
        const [la, lo] = albersInv(q.x + dx, q.y + dy);
        const v = z(la, lo);
        if (v == null) continue;
        zs.push([dx, dy, v]);
        soma += v;
      }
    if (zs.length < 30) continue; // quadrado quase todo na água
    const m = soma / zs.length;
    let sxz = 0, syz = 0, sxx = 0, syy = 0;
    for (const [dx, dy, v] of zs) {
      sxz += dx * (v - m);
      syz += dy * (v - m);
      sxx += dx * dx;
      syy += dy * dy;
    }
    incl.push([Math.hypot(sxz / sxx, syz / syy) * 100, q.pop]);
  }
  if (!incl.length) return null;
  const pop = incl.reduce((t, p) => t + p[1], 0);
  return {
    inclinacao: quantil(incl, 0.5),
    plano: (incl.filter((p) => p[0] <= PLANO).reduce((t, p) => t + p[1], 0) / pop) * 100,
    moradores: pop,
  };
}

/**
 * Ladeira de cada cidade: Map(codigo → { inclinacao, plano, moradores }). O resultado de cada uma fica em cache
 * (ladeira-codigo.json) e só é refeito quando a grade da cidade muda. Na primeira vez baixa os blocos do FABDEM que
 * faltam: para as 956 cidades, 530 blocos de 1 grau (12 GB; uns 430 além dos da terra baixa), em perto de uma hora.
 */
export async function ladeiraDasCidades(cidades, forma, { cache, cacheRelevo, log = () => {} }) {
  fs.mkdirSync(cache, { recursive: true });
  const out = new Map();
  let i = 0;
  for (const c of cidades) {
    i++;
    const f = forma.get(c.codigo);
    if (!f?.celulas?.length) continue;
    const arq = path.join(cache, `ladeira-${c.codigo}.json`);
    let r = fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : null;
    if (!r || r.celulas !== f.celulas.length || r.inclinacao == null) {
      r = { celulas: f.celulas.length, ...(await medirLadeira(f.celulas, { cacheRelevo, log })) };
      fs.writeFileSync(arq, JSON.stringify(r));
    }
    if (r.inclinacao != null) out.set(c.codigo, { inclinacao: r.inclinacao, plano: r.plano, moradores: r.moradores });
    if (i % 100 === 0) log(`    ladeira: ${i} de ${cidades.length}`);
  }
  return out;
}
