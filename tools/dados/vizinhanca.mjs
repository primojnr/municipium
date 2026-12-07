// O que fica em volta de cada morador, pela grade estatística do Censo 2022 (quadrados com a população; ver
// forma.mjs):
// - praça perto: parte dos moradores a até 500 m em linha reta (uns 7 a 10 minutos a pé) de uma praça, um
//   parque ou um parquinho público desenhado no OpenStreetMap (leisure=park, leisure=playground ou
//   place=square; os de acesso privado ficam de fora). O OSM é desenhado por voluntários: onde falta
//   praça no mapa, falta no número.
// A terra baixa (perto do mar) saiu daqui em 2026-12-07 e foi para relevo.mjs, com o relevo sem os prédios.

import fs from 'node:fs';
import path from 'node:path';
import { albers } from './forma.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const RAIO = 500;

/** Praças, parques e parquinhos do município, do OpenStreetMap (guardados em cache). */
async function lugaresOsm(codigo, cache, log) {
  const f = path.join(cache, `${codigo}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const q = `[out:json][timeout:300];area["IBGE:GEOCODIGO"="${codigo}"]["admin_level"="8"]->.a;(nwr["leisure"~"^(park|playground)$"](area.a);nwr["place"="square"](area.a););out geom;`;
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(OVERPASS, {
        method: 'POST',
        headers: { 'User-Agent': 'municipium-comparador', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
      });
      if (res.status === 429 || res.status === 504) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      if (j.remark && /runtime error|timed out/i.test(j.remark)) throw new Error(j.remark);
      fs.writeFileSync(f, JSON.stringify(j.elements));
      await sleep(1500);
      return j.elements;
    } catch (e) {
      log(`    OSM ${codigo}: ${e.message}; nova tentativa`);
      await sleep(20000 * (i + 1));
    }
  }
  return null;
}

/** Pontos (na projeção, em metros) do contorno de cada lugar, um a cada 100 m no máximo. */
function pontos(elementos) {
  const out = [];
  const linha = (geo) => {
    let ant = null;
    for (const g of geo ?? []) {
      if (!g) continue;
      const p = albers(g.lat, g.lon);
      if (ant) {
        const d = Math.hypot(p[0] - ant[0], p[1] - ant[1]);
        for (let t = 100; t < d; t += 100) out.push([ant[0] + ((p[0] - ant[0]) * t) / d, ant[1] + ((p[1] - ant[1]) * t) / d]);
      }
      out.push(p);
      ant = p;
    }
  };
  for (const e of elementos) {
    if (/^(private|no)$/.test(e.tags?.access ?? '')) continue;
    if (e.type === 'node') out.push(albers(e.lat, e.lon));
    else if (e.type === 'way') linha(e.geometry);
    else if (e.type === 'relation') for (const m of e.members ?? []) if (m.type === 'way') linha(m.geometry);
  }
  return out;
}

/** Parte dos moradores (em %) a até 500 m de uma praça, um parque ou um parquinho. */
export async function pracasPerto(cidades, forma, { cache, log }) {
  fs.mkdirSync(cache, { recursive: true });
  const out = new Map();
  let i = 0;
  for (const c of cidades) {
    i++;
    const f = forma.get(c.codigo);
    if (!f?.celulas?.length) continue;
    const els = await lugaresOsm(c.codigo, cache, log);
    if (!els) continue;
    const ps = pontos(els);
    // grade de busca: baldes de 500 m
    const baldes = new Map();
    for (const [x, y] of ps) {
      const k = `${Math.floor(x / RAIO)},${Math.floor(y / RAIO)}`;
      (baldes.get(k) ?? baldes.set(k, []).get(k)).push([x, y]);
    }
    let perto = 0, total = 0;
    for (const q of f.celulas) {
      total += q.pop;
      const bx = Math.floor(q.x / RAIO), by = Math.floor(q.y / RAIO);
      let achou = false;
      for (let dx = -1; dx <= 1 && !achou; dx++)
        for (let dy = -1; dy <= 1 && !achou; dy++)
          for (const [x, y] of baldes.get(`${bx + dx},${by + dy}`) ?? [])
            if (Math.hypot(x - q.x, y - q.y) <= RAIO) {
              achou = true;
              break;
            }
      if (achou) perto += q.pop;
    }
    if (total) out.set(c.codigo, { pct: (perto / total) * 100, lugares: els.filter((e) => !/^(private|no)$/.test(e.tags?.access ?? '')).length });
    if (i % 25 === 0) log(`    praças: ${i} de ${cidades.length}`);
  }
  return out;
}
