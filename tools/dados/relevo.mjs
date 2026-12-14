// Altitude do chão dos quadrados da grade do Censo, pelo FABDEM (desde 2026-12-07, a pedido do dono: o quanto a
// cidade está pronta para a subida do mar e as ressacas).
//
// O FABDEM (Universidade de Bristol, Hawker et al. 2022, versão 1.2) é o modelo de relevo Copernicus de 30 m com
// os prédios e as árvores tirados: mede o chão. O Copernicus puro mede o topo das coisas, e na orla de prédios
// o chão parece mais alto do que é: comparado ao FABDEM em 7 cidades, nenhuma conta com ele acertou todas
// (Santos com 83% dos moradores a até 5 m no FABDEM e de 40% a 72% no Copernicus, conforme a conta).
//
// Licença do FABDEM: CC BY-NC-SA 4.0 (uso sem fim comercial, com crédito, e o que sai dele com a mesma licença).
// Feito com o Copernicus WorldDEM-30 © DLR e.V. 2010-2014 e © Airbus Defence and Space GmbH 2014-2018, do
// programa Copernicus da União Europeia e da ESA.
//
// De onde vem: o servidor de Bristol entrega uns 7 KB por segundo (um bloco de 1° levaria uma hora). Os mesmos
// arquivos estão num espelho no Hugging Face (pavelzaitsau/fabdem-v12), rápido; cada bloco baixado de lá é
// conferido contra o diretório do zip oficial de Bristol (o código CRC32 e o tamanho de cada arquivo, lidos por
// faixa de bytes, em segundos): só fica o que é idêntico ao oficial.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fromArrayBuffer } from 'geotiff';
import { albersInv } from './forma.mjs';

const OFICIAL = 'https://data.bris.ac.uk/datasets/s5hqmjcdj8yo2ibzi9b4ew3sn/';
const ESPELHO = 'https://huggingface.co/datasets/pavelzaitsau/fabdem-v12/resolve/main/tiles/';
const H = { 'User-Agent': 'municipium-dados' };

const nm = (v, ns, d) => `${v < 0 ? ns[0] : ns[1]}${String(Math.abs(v)).padStart(d, '0')}`;
/** O zip de 10° (pasta no espelho) e o arquivo de 1° de um ponto. */
function nomes(lat, lon) {
  const la = Math.floor(lat), lo = Math.floor(lon);
  const b = Math.floor(la / 10) * 10, l = Math.floor(lo / 10) * 10;
  return {
    pasta: `${nm(b, 'SN', 2)}${nm(l, 'WE', 3)}-${nm(b + 10, 'SN', 2)}${nm(l + 10, 'WE', 3)}_FABDEM_V1-2`,
    arquivo: `${nm(la, 'SN', 2)}${nm(lo, 'WE', 3)}_FABDEM_V1-2.tif`,
  };
}

/** O diretório do zip oficial: nome do arquivo → { crc, tamanho }. Guardado em cache. */
async function diretorioOficial(pasta, cache) {
  const f = path.join(cache, `${pasta}.dir.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const url = `${OFICIAL}${pasta}.zip`;
  const head = await fetch(url, { method: 'HEAD', headers: H });
  if (head.status === 404) return {};
  const tam = Number(head.headers.get('content-length'));
  // o diretório fica no fim do zip: uns 70 bytes por arquivo, até 100 arquivos
  const ini = Math.max(0, tam - 65536);
  const fim = Buffer.from(await (await fetch(url, { headers: { ...H, Range: `bytes=${ini}-${tam - 1}` } })).arrayBuffer());
  let e = fim.length - 22;
  while (e >= 0 && fim.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error(`${pasta}: fim do zip não encontrado`);
  const n = fim.readUInt16LE(e + 10), cdOff = fim.readUInt32LE(e + 16);
  const cd = fim.subarray(cdOff - ini);
  const out = {};
  let p = 0;
  for (let i = 0; i < n; i++) {
    const crc = cd.readUInt32LE(p + 16), tamanho = cd.readUInt32LE(p + 24);
    const ln = cd.readUInt16LE(p + 28), lx = cd.readUInt16LE(p + 30), lc = cd.readUInt16LE(p + 32);
    out[path.basename(cd.toString('latin1', p + 46, p + 46 + ln))] = { crc, tamanho };
    p += 46 + ln + lx + lc;
  }
  fs.writeFileSync(f, JSON.stringify(out));
  return out;
}

/** O bloco de 1° do FABDEM que contém o ponto (Buffer), ou null onde não há terra. Conferido contra o oficial. */
export async function bloco(lat, lon, cache, log) {
  const { pasta, arquivo } = nomes(lat, lon);
  const f = path.join(cache, arquivo);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  const dir = await diretorioOficial(pasta, cache);
  const of = dir[arquivo];
  if (!of) return null; // só mar: o FABDEM não tem o bloco
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(`${ESPELHO}${pasta}/${arquivo}`, { headers: H });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length !== of.tamanho || (zlib.crc32(b) >>> 0) !== of.crc) throw new Error('diferente do arquivo oficial');
      fs.writeFileSync(f, b);
      return b;
    } catch (e) {
      log(`    relevo ${arquivo}: ${e.message}; nova tentativa`);
      await new Promise((r) => setTimeout(r, 5000 * (t + 1)));
    }
  }
  throw new Error(`relevo ${arquivo}: não baixou`);
}

const mediana = (v) => {
  v.sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/**
 * Altitude do chão de cada quadrado (mediana dos pontos do FABDEM dentro dele, um a cada 30 m), na ordem dos
 * quadrados; null onde não há dado. celulas: [{ x, y, lado }] na projeção de Albers (forma.mjs).
 */
export async function altitudes(celulas, { cache, log }) {
  fs.mkdirSync(cache, { recursive: true });
  const pts = celulas.map((q) => albersInv(q.x, q.y));
  const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1]);
  const caixa = [Math.min(...lons) - 0.02, Math.min(...lats) - 0.02, Math.max(...lons) + 0.02, Math.max(...lats) + 0.02];
  // lê, de cada bloco que a caixa toca, só a janela da caixa
  const janelas = [];
  for (let la = Math.floor(caixa[1]); la <= Math.floor(caixa[3]); la++)
    for (let lo = Math.floor(caixa[0]); lo <= Math.floor(caixa[2]); lo++) {
      const b = await bloco(la + 0.5, lo + 0.5, cache, log);
      if (!b) continue;
      const img = await (await fromArrayBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))).getImage();
      const bb = img.getBoundingBox(), w = img.getWidth(), h = img.getHeight();
      const px = (lon) => Math.round(((lon - bb[0]) / (bb[2] - bb[0])) * w);
      const py = (lat) => Math.round(((bb[3] - lat) / (bb[3] - bb[1])) * h);
      const win = [Math.max(0, px(caixa[0])), Math.max(0, py(caixa[3])), Math.min(w, px(caixa[2])), Math.min(h, py(caixa[1]))];
      if (win[2] <= win[0] || win[3] <= win[1]) continue;
      const [r] = await img.readRasters({ window: win });
      janelas.push({ bb, w, h, win, r });
    }
  const valor = (lat, lon) => {
    for (const j of janelas) {
      const x = Math.floor(((lon - j.bb[0]) / (j.bb[2] - j.bb[0])) * j.w) - j.win[0];
      const y = Math.floor(((j.bb[3] - lat) / (j.bb[3] - j.bb[1])) * j.h) - j.win[1];
      const ww = j.win[2] - j.win[0], hh = j.win[3] - j.win[1];
      if (x >= 0 && y >= 0 && x < ww && y < hh) return j.r[y * ww + x];
    }
    return null;
  };
  return celulas.map((q) => {
    const meio = q.lado / 2, v = [];
    for (let dx = -meio + 15; dx < meio; dx += 30)
      for (let dy = -meio + 15; dy < meio; dy += 30) {
        const [lat, lon] = albersInv(q.x + dx, q.y + dy);
        const a = valor(lat, lon);
        if (a != null && a > -100) v.push(a); // -9999 = sem dado
      }
    return v.length ? Math.round(mediana(v) * 10) / 10 : null;
  });
}

/**
 * Terra baixa: parte dos moradores (em %) em quadrado com o chão a até `limite` metros. Devolve Map(codigo →
 * { pct, pessoas }). As altitudes de cada cidade ficam em cache (alt-codigo.json).
 */
export async function terraBaixa(cidades, forma, { cache, log, limite = 5 }) {
  fs.mkdirSync(cache, { recursive: true });
  const out = new Map();
  let i = 0;
  for (const c of cidades) {
    i++;
    const f = forma.get(c.codigo);
    if (!f?.celulas?.length) continue;
    const arq = path.join(cache, `alt-${c.codigo}.json`);
    let alt = fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : null;
    if (!alt || alt.length !== f.celulas.length) {
      alt = await altitudes(f.celulas, { cache, log });
      fs.writeFileSync(arq, JSON.stringify(alt));
    }
    let baixo = 0, total = 0;
    f.celulas.forEach((q, k) => {
      if (alt[k] == null) return;
      total += q.pop;
      if (alt[k] <= limite) baixo += q.pop;
    });
    if (total) out.set(c.codigo, { pct: (baixo / total) * 100, pessoas: baixo });
    log(`    terra baixa ${i}/${cidades.length} ${c.nome}: ${total ? ((baixo / total) * 100).toFixed(1) : '-'}%`);
  }
  return out;
}
