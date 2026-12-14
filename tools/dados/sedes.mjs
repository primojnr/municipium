// Confere a coordenada da sede de cada cidade do grupo (2026-12-13).
//
// A coordenada vem de kelvins/municipios-brasileiros, e em algumas cidades ela não cai na cidade: Sapezal (MT)
// fica 62 km ao norte, Petrolândia (PE) aponta a cidade velha, que a represa de Itaparica cobriu em 1988, e Juína,
// Palmas, Tefé e Laranjal do Jari ficam de 3 a 9 km fora. A sede entra na forma da cidade (distância até o centro,
// cidade contínua), no tempo até um voo e no clima. A base de Localidades 2022 do IBGE também erra (põe Porto
// Velho 100 km ao sul da cidade), então quem decide são os endereços do CNEFE 2022: conta-se quantos endereços há
// a até 1 km do ponto, contra o quadrado mais cheio do município (o centro, com mais endereços que não são casa a
// 1 km). Se o ponto do kelvins tem menos de 15% disso, ele não está na cidade: vale a sede do IBGE, se ela estiver
// melhor e passar dos 15%; se nenhuma das duas passar de 5%, vale o próprio centro do CNEFE (Machadinho D'Oeste).
import fs from 'node:fs';
import path from 'node:path';
import { albers, albersInv } from './forma.mjs';
import { resumo } from './cnefe.mjs';

const LOCALIDADES = 'https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/Localidades_UFs_shp.zip';
const NA_CIDADE = 0.15;
const PERDIDA = 0.05;

/** Lê as tabelas .dbf da base de Localidades 2022: Map(código do município → [lat, lon] da sede). */
async function sedesDoIbge(pasta, unzip) {
  const f = path.join(pasta, 'Localidades_UFs_shp.zip');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(pasta, { recursive: true });
    const res = await fetch(LOCALIDADES, { headers: { 'User-Agent': 'municipium-dados' } });
    if (!res.ok) throw new Error(`Localidades do IBGE: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  const out = new Map();
  for (const [nome, b] of Object.entries(unzip(fs.readFileSync(f)))) {
    if (!nome.endsWith('.dbf')) continue;
    const buf = Buffer.from(b);
    const n = buf.readUInt32LE(4), cab = buf.readUInt16LE(8), tam = buf.readUInt16LE(10);
    const campos = [];
    for (let o = 32; buf[o] !== 0x0d; o += 32) campos.push({ nome: buf.toString('latin1', o, o + 11).replace(/\0.*$/, ''), tam: buf[o + 16] });
    for (let i = 0; i < n; i++) {
      let o = cab + i * tam + 1;
      const r = {};
      for (const c of campos) {
        r[c.nome] = buf.toString('utf8', o, o + c.tam).trim();
        o += c.tam;
      }
      if (r.SCT_LOCALI === 'Sede Municipal') out.set(Number(r.CD_MUN), [Number(r.LAT_LOCALI), Number(r.LONG_LOCAL)]);
    }
  }
  return out;
}

const km = ([a, b], [c, d]) => {
  const t = Math.PI / 180;
  const h = Math.sin(((c - a) * t) / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin(((d - b) * t) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

/**
 * Corrige no lugar a lat e lon das cidades cuja sede não cai na cidade. `cidades` = [{codigo, nome, uf, lat,
 * lon}]. Devolve a lista do que mudou: {cidade, de, para, km, fonte}.
 */
export async function conferirSedes(cidades, { unzip, cache, log }) {
  const ibge = await sedesDoIbge(path.join(cache, 'localidades'), unzip);
  const mudou = [];
  for (const c of cidades) {
    const outra = ibge.get(c.codigo);
    // só olha quando as duas fontes discordam em mais de 1 km
    if (!outra || km([c.lat, c.lon], outra) < 1) continue;
    const quadros = await resumo(c.codigo, c.uf, path.join(cache, 'cnefe'), log);
    const total = new Map([...quadros].map(([k, v]) => [k, v.reduce((a, b) => a + b, 0)]));
    const lugares = new Map([...quadros].map(([k, v]) => [k, v[1] + v[2] + v[3] + v[4]]));
    // endereços a até 1 km (5 quadrados de 200 m para cada lado) do quadrado (e, n)
    const perto = (m, e, n) => {
      let s = 0;
      for (let de = -10; de <= 10; de += 2) for (let dn = -10; dn <= 10; dn += 2) s += m.get((e + de) * 200000 + n + dn) ?? 0;
      return s;
    };
    const quadrado = (lat, lon) => {
      const [x, y] = albers(lat, lon);
      return [2 * Math.floor((x - 100) / 200), 2 * Math.floor((y - 100) / 200)];
    };
    let centro = null, maisLugares = -1;
    for (const k of lugares.keys()) {
      const e = Math.floor(k / 200000), n = k % 200000;
      const s = perto(lugares, e, n);
      if (s > maisLugares) {
        maisLugares = s;
        centro = [e, n];
      }
    }
    if (!centro) continue;
    const cheio = perto(total, ...centro);
    const noKelvins = perto(total, ...quadrado(c.lat, c.lon)) / cheio;
    if (noKelvins >= NA_CIDADE) continue;
    const noIbge = perto(total, ...quadrado(...outra)) / cheio;
    let para = null, fonte = null;
    if (noIbge > noKelvins && noIbge >= NA_CIDADE) {
      para = outra;
      fonte = 'sede do IBGE, Localidades 2022';
    } else if (noKelvins < PERDIDA && noIbge < PERDIDA) {
      const [lat, lon] = albersInv(centro[0] * 100 + 100, centro[1] * 100 + 100);
      para = [Number(lat.toFixed(4)), Number(lon.toFixed(4))];
      fonte = 'centro dos endereços do CNEFE 2022';
    }
    if (!para) continue;
    const de = [c.lat, c.lon];
    c.lat = para[0];
    c.lon = para[1];
    mudou.push({ cidade: c, de, para, km: km(de, para), fonte });
  }
  if (mudou.length) log(`  sede corrigida: ${mudou.map((m) => `${m.cidade.nome}-${m.cidade.uf} (${m.km.toFixed(1)} km; ${m.fonte})`).join(', ')}`);
  return mudou;
}
