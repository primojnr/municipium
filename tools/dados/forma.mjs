// Forma da cidade pela grade estatística do Censo 2022 (IBGE): quadrados de 200 m na área urbana e de
// 1 km no resto, cada um com a população que mora nele. Dois números por município, sem olhar casa por
// casa:
// - distância até o centro: metade dos moradores mora a até X km da sede (mediana, em linha reta);
// - cidade contínua: parte dos moradores que mora na mancha densa e contínua em volta da sede (quadrados
//   de 200 m com 1.500 hab/km² ou mais, ligados entre si; uma folga de um quadrado vazio, como um rio, uma
//   avenida larga ou uma praça, não corta a mancha).
// A grade vem em blocos de 500 km (grade_idLC.zip, L = linha a partir do sul, C = coluna a partir do
// oeste) na projeção cônica de Albers do IBGE; o limite do município vem da malha municipal do IBGE.

import fs from 'node:fs';
import path from 'node:path';

const GRADE = 'https://geoftp.ibge.gov.br/recortes_para_fins_estatisticos/grade_estatistica/censo_2022/grade_estatistica/';
/** quadrado de 200 m com 1.500 hab/km² ou mais (0,04 km² × 1.500) */
const DENSO = 60;

/** Projeção de Albers do IBGE (SIRGAS 2000): devolve [leste, norte] em metros. */
export function albers(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, e = Math.sqrt(e2), r = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const q = (p) => {
    const s = Math.sin(p);
    return (1 - e2) * (s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s)));
  };
  const m1 = m(-2 * r), m2 = m(-22 * r), q1 = q(-2 * r), q2 = q(-22 * r), q0 = q(-12 * r);
  const n = (m1 * m1 - m2 * m2) / (q2 - q1), C = m1 * m1 + n * q1, rho0 = (a * Math.sqrt(C - n * q0)) / n;
  const rho = (a * Math.sqrt(C - n * q(lat * r))) / n, th = n * (lon + 54) * r;
  return [5e6 + rho * Math.sin(th), 1e7 + rho0 - rho * Math.cos(th)];
}

/** O inverso: [leste, norte] em metros na projeção de Albers do IBGE para [lat, lon]. */
export function albersInv(E, N) {
  const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, e = Math.sqrt(e2), r = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const q = (p) => {
    const s = Math.sin(p);
    return (1 - e2) * (s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s)));
  };
  const m1 = m(-2 * r), m2 = m(-22 * r), q1 = q(-2 * r), q2 = q(-22 * r), q0 = q(-12 * r);
  const n = (m1 * m1 - m2 * m2) / (q2 - q1), C = m1 * m1 + n * q1, rho0 = (a * Math.sqrt(C - n * q0)) / n;
  const x = E - 5e6, y = rho0 - (N - 1e7);
  // com os paralelos no sul, n e rho são negativos
  const sg = Math.sign(n), rho = sg * Math.hypot(x, y), th = Math.atan2(sg * x, sg * y);
  const qq = (C - (rho * rho * n * n) / (a * a)) / n;
  // latitude por iteração (converge em poucas voltas)
  let phi = Math.asin(qq / 2);
  for (let i = 0; i < 8; i++) {
    const s = Math.sin(phi), d = 1 - e2 * s * s;
    phi += ((d * d) / (2 * Math.cos(phi))) * (qq / (1 - e2) - s / d + (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s)));
  }
  return [phi / r, th / n / r - 54];
}

const bloco = (E, N) => `${Math.floor((N / 1000 - 7350) / 500)}${Math.floor((E / 1000 - 2800) / 500)}`;
const chave = (e, n) => e * 200000 + n; // e, n em unidades de 100 m

/** Lê o .dbf da grade: quadrados de 200 m num mapa (canto em unidades de 100 m) e os de 1 km numa lista. */
function lerDbf(b) {
  const total = b.readUInt32LE(4), cab = b.readUInt16LE(8), tam = b.readUInt16LE(10);
  const campos = {};
  let pos = 1;
  for (let o = 32; b[o] !== 0x0d; o += 32) {
    const nome = b.toString('latin1', o, o + 11).replace(/\0.*/, '');
    campos[nome] = [pos, b[o + 16]];
    pos += b[o + 16];
  }
  const [pId, lId] = campos.ID_UNICO, [pPop, lPop] = campos.TOTAL;
  const m200 = new Map(), km = [];
  for (let i = 0; i < total; i++) {
    const o = cab + i * tam;
    const pop = Number(b.toString('latin1', o + pPop, o + pPop + lPop));
    if (!pop) continue;
    const id = b.toString('latin1', o + pId, o + pId + lId).trim();
    let x = /^200ME(\d+)N(\d+)$/.exec(id);
    if (x) {
      m200.set(chave(+x[1], +x[2]), pop);
      continue;
    }
    x = /^1KME(\d+)N(\d+)$/.exec(id);
    if (x) km.push({ x: +x[1] * 1000 + 500, y: +x[2] * 1000 + 500, pop });
  }
  return { m200, km };
}

/** Ponto dentro de um (multi)polígono já projetado: lista de anéis, regra par-ímpar. */
function dentro(x, y, aneis) {
  let ok = false;
  for (const a of aneis) {
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const [xi, yi] = a[i], [xj, yj] = a[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ok = !ok;
    }
  }
  return ok;
}

/**
 * Calcula a forma de cada cidade. `cidades` = [{codigo, lat, lon}]; devolve Map(codigo → {mediaKm,
 * continua, pop, celulas}). `unzip` e `get` são os do script principal; `cache` é a pasta da grade.
 */
export async function formaDasCidades(cidades, { unzip, get, cache, log }) {
  fs.mkdirSync(cache, { recursive: true });
  const blocos = new Map();
  const lerBloco = async (id) => {
    if (blocos.has(id)) return blocos.get(id);
    const f = path.join(cache, `grade_id${id}.zip`);
    if (!fs.existsSync(f)) {
      log(`  baixando o bloco ${id} da grade…`);
      const res = await fetch(`${GRADE}grade_id${id}.zip`);
      if (res.status === 404) {
        blocos.set(id, null);
        return null;
      }
      if (!res.ok) throw new Error(`grade_id${id}.zip: HTTP ${res.status}`);
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
    }
    const arquivos = unzip(fs.readFileSync(f));
    const dbf = Object.entries(arquivos).find(([k]) => k.endsWith('.dbf'))?.[1];
    const d = dbf ? lerDbf(dbf) : null;
    blocos.set(id, d);
    return d;
  };

  const out = new Map();
  for (const c of cidades) {
    const malha = await get(`https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${c.codigo}?formato=application/vnd.geo%2Bjson&qualidade=maxima`);
    const geo = malha.features[0].geometry;
    const polis = geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates;
    const aneis = polis.flat().map((a) => a.map(([lon, lat]) => albers(lat, lon)));
    const xs = aneis.flat().map((p) => p[0]), ys = aneis.flat().map((p) => p[1]);
    // folga de 5 km em volta do município: a mancha contínua pode passar pelo vizinho
    const caixa = [Math.min(...xs) - 5000, Math.min(...ys) - 5000, Math.max(...xs) + 5000, Math.max(...ys) + 5000];
    const ids = new Set();
    for (let x = caixa[0]; x <= caixa[2] + 500000; x += 500000)
      for (let y = caixa[1]; y <= caixa[3] + 500000; y += 500000) ids.add(bloco(Math.min(x, caixa[2]), Math.min(y, caixa[3])));
    const lidos = (await Promise.all([...ids].map(lerBloco))).filter(Boolean);

    // os quadrados de 200 m da caixa (para a mancha) e os moradores do município com a distância à sede
    const [sx, sy] = albers(c.lat, c.lon);
    const denso = new Set();
    const todos = new Map(); // gente de cada quadrado de 200 m da caixa, do município e dos vizinhos
    const mun = []; // {k (só 200 m), pop, d}
    for (const b of lidos) {
      for (const [k, pop] of b.m200) {
        const e = Math.floor(k / 200000), n = k % 200000;
        const x = e * 100 + 100, y = n * 100 + 100;
        if (x < caixa[0] || x > caixa[2] || y < caixa[1] || y > caixa[3]) continue;
        todos.set(k, pop);
        if (pop >= DENSO) denso.add(k);
        if (dentro(x, y, aneis)) mun.push({ k, pop, d: Math.hypot(x - sx, y - sy), x, y, lado: 200 });
      }
      for (const q of b.km) {
        if (q.x < caixa[0] || q.x > caixa[2] || q.y < caixa[1] || q.y > caixa[3]) continue;
        if (dentro(q.x, q.y, aneis)) mun.push({ k: null, pop: q.pop, d: Math.hypot(q.x - sx, q.y - sy), x: q.x, y: q.y, lado: 1000 });
      }
    }
    const pop = mun.reduce((s, q) => s + q.pop, 0);
    if (!pop) continue;

    // mediana da distância, pesada pela população
    mun.sort((a, b) => a.d - b.d);
    let acc = 0, mediana = 0;
    for (const q of mun) {
      acc += q.pop;
      if (acc >= pop / 2) {
        mediana = q.d;
        break;
      }
    }

    // a mancha densa que contém a sede: começa no quadrado denso mais perto dela (até 1 km)
    const e0 = Math.floor((sx - 100) / 100), n0 = Math.floor((sy - 100) / 100);
    let semente = null, melhor = Infinity;
    for (let de = -12; de <= 12; de += 2)
      for (let dn = -12; dn <= 12; dn += 2) {
        // os cantos dos quadrados de 200 m caem em números pares de 100 m
        const e = (e0 - (e0 % 2)) + de, n = (n0 - (n0 % 2)) + dn, k = chave(e, n);
        const d = Math.hypot(de, dn);
        if (denso.has(k) && d < melhor && d <= 10) {
          melhor = d;
          semente = k;
        }
      }
    let continua = 0;
    if (semente !== null) {
      const visto = new Set([semente]);
      const fila = [semente];
      while (fila.length) {
        const k = fila.pop();
        const e = Math.floor(k / 200000), n = k % 200000;
        // vizinhos até dois quadrados de distância: um quadrado vazio no meio não corta a mancha
        for (let de = -4; de <= 4; de += 2)
          for (let dn = -4; dn <= 4; dn += 2) {
            const v = chave(e + de, n + dn);
            if (!visto.has(v) && denso.has(v)) {
              visto.add(v);
              fila.push(v);
            }
          }
      }
      continua = mun.reduce((s, q) => s + (q.k !== null && visto.has(q.k) ? q.pop : 0), 0) / pop;
    }
    // densidade que o morador sente: gente que mora a até R metros de casa (quadrados de 200 m cujo centro
    // fica no raio, dos dois lados da divisa), sobre a área desses quadrados; média e mediana pesadas pelos
    // moradores. Quem mora num quadrado de 1 km (fora da área urbana) sente a densidade do próprio quadrado.
    const vizinha = (raio) => {
      const passo = Math.floor(raio / 200);
      const offs = [];
      for (let i = -passo; i <= passo; i++) for (let j = -passo; j <= passo; j++) if ((i * i + j * j) * 40000 <= raio * raio) offs.push([2 * i, 2 * j]);
      const area = offs.length * 0.04;
      const vals = mun.map((q) => {
        if (q.k === null) return { d: q.pop, pop: q.pop };
        const e = Math.floor(q.k / 200000), n = q.k % 200000;
        let s = 0;
        for (const [de, dn] of offs) s += todos.get(chave(e + de, n + dn)) ?? 0;
        return { d: s / area, pop: q.pop };
      });
      const media = vals.reduce((s, v) => s + v.d * v.pop, 0) / pop;
      vals.sort((a, b) => a.d - b.d);
      let ac = 0, med = 0;
      for (const v of vals) if ((ac += v.pop) >= pop / 2) { med = v.d; break; }
      return { media, mediana: med };
    };
    const densidade500 = vizinha(500), densidade1000 = vizinha(1000);
    // os quadrados com gente (centro em metros na projeção, população e lado), para as praças e a altitude
    const celulas = mun.map(({ x, y, pop: p, lado }) => ({ x, y, pop: p, lado }));
    out.set(c.codigo, { medianaKm: mediana / 1000, continua: continua * 100, pop, celulas, densidade500, densidade1000 });
  }
  return out;
}
