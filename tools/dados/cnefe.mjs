// Comércio e serviços perto de casa pelo CNEFE 2022 (IBGE): o cadastro de todos os endereços que o Censo 2022
// visitou, cada um com a coordenada e a espécie (casa, comércio e serviço, escola, saúde, igreja…). Conta,
// para cada morador, quantos lugares que não são casa ficam a até 500 m (uns 6 a 7 minutos a pé), e tira a
// média pelos moradores: o "coisa acontecendo" perto de casa, a mistura de usos de Jane Jacobs. Os moradores
// vêm da grade do Censo (tools/dados/forma.mjs); os lugares do outro lado da divisa contam também.
//
// Um zip por município em ftp.ibge.gov.br (de 60 KB a 180 MB, o de São Paulo); cada um é lido aos poucos
// (sem caber inteiro na memória) e resumido em quadrados de 200 m, guardados em tools/dados/cache/cnefe/
// (o zip é apagado depois; para ler de novo, apague o resumo).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { albers } from './forma.mjs';

const BASE = 'https://ftp.ibge.gov.br/Cadastro_Nacional_de_Enderecos_para_Fins_Estatisticos/Censo_Demografico_2022/Arquivos_CNEFE/CSV/Municipio/';
/**
 * Espécies do CNEFE: 1 domicílio particular, 2 domicílio coletivo (hotel, asilo, presídio), 3 agropecuário,
 * 4 ensino, 5 saúde, 6 outras finalidades (comércio, serviço, escritório, indústria), 7 em construção, 8 religioso.
 * O resumo guarda, por quadrado: [casas, ensino, saúde, outras finalidades, religioso].
 */
const COLUNA = { 1: 0, 4: 1, 5: 2, 6: 3, 8: 4 };
/** Coordenada do próprio endereço (1 original, 2 ajustada no mesmo número, 3 estimada); 4 a 6 são da face, da localidade ou do setor. */
const NIVEL_ENDERECO = 3;
/**
 * "Tem perto de casa": quantos lugares de comércio ou serviço (espécie 6) contam como ter comércio perto. Com 1, 5
 * ou 10, as 956 cidades ficam na mesma ordem (simulado em 2026-12-14); 5 para um ponto isolado não contar.
 */
export const COMERCIO_PERTO = 5;

const chave = (e, n) => e * 200000 + n; // como em forma.mjs: e, n em unidades de 100 m, cantos em números pares

/** Lê um zip com um CSV dentro, linha por linha, sem pôr o arquivo inteiro na memória. */
async function porLinha(arquivo, fn) {
  const fd = fs.openSync(arquivo, 'r');
  const { size } = fs.fstatSync(fd);
  const tam = Math.min(size, 65557);
  const fim = Buffer.alloc(tam);
  fs.readSync(fd, fim, 0, tam, size - tam);
  let e = tam - 22;
  while (e >= 0 && fim.readUInt32LE(e) !== 0x06054b50) e--;
  const cdTam = fim.readUInt32LE(e + 12), cdOff = fim.readUInt32LE(e + 16);
  const cd = Buffer.alloc(cdTam);
  fs.readSync(fd, cd, 0, cdTam, cdOff);
  let p = 0, entrada = null;
  while (p < cdTam && !entrada) {
    const metodo = cd.readUInt16LE(p + 10), comp = cd.readUInt32LE(p + 20);
    const ln = cd.readUInt16LE(p + 28), lx = cd.readUInt16LE(p + 30), lc = cd.readUInt16LE(p + 32);
    const off = cd.readUInt32LE(p + 42);
    if (/\.csv$/i.test(cd.toString('latin1', p + 46, p + 46 + ln))) entrada = { metodo, comp, off };
    p += 46 + ln + lx + lc;
  }
  if (!entrada) throw new Error(`${arquivo}: sem CSV`);
  if (entrada.comp === 0xffffffff || entrada.off === 0xffffffff) throw new Error(`${arquivo}: zip64 não lido`);
  const lh = Buffer.alloc(30);
  fs.readSync(fd, lh, 0, 30, entrada.off);
  fs.closeSync(fd);
  const ini = entrada.off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  let stream = fs.createReadStream(arquivo, { start: ini, end: ini + entrada.comp - 1 });
  if (entrada.metodo === 8) stream = stream.pipe(zlib.createInflateRaw());
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const linha of rl) fn(linha);
}

const pastas = new Map(); // pasta do estado → Map(código → nome do zip)
async function nomeDoZip(codigo, uf) {
  const pasta = `${String(codigo).slice(0, 2)}_${uf}`;
  if (!pastas.has(pasta)) {
    // o servidor do IBGE às vezes fecha a conexão no meio (2026-12-13): tenta de novo antes de desistir
    let html = null;
    for (let i = 0; html === null; i++) {
      try {
        const res = await fetch(`${BASE}${pasta}/`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        html = await res.text();
      } catch (e) {
        if (i === 3) throw new Error(`CNEFE ${pasta}: ${e.message}`);
        await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
      }
    }
    pastas.set(pasta, new Map([...html.matchAll(/href="((\d{7})_[^"]+\.zip)"/g)].map((m) => [Number(m[2]), m[1]])));
  }
  const nome = pastas.get(pasta).get(Number(codigo));
  return nome ? `${BASE}${pasta}/${nome}` : null;
}

/** Os endereços de um município resumidos em quadrados de 200 m: Map(chave → [casas, ensino, saúde, outras, religioso]). */
export async function resumo(codigo, uf, cache, log) {
  const f = path.join(cache, `${codigo}.json`);
  if (fs.existsSync(f)) return new Map(Object.entries(JSON.parse(fs.readFileSync(f, 'utf8'))).map(([k, v]) => [Number(k), v]));
  const url = await nomeDoZip(codigo, uf);
  if (!url) {
    log(`  CNEFE: sem arquivo para ${codigo}`);
    return new Map();
  }
  const zip = path.join(cache, `${codigo}.zip`);
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
      break;
    } catch (e) {
      if (i === 3) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  const out = new Map();
  let cab = null, iLat, iLon, iNivel, iEsp;
  await porLinha(zip, (linha) => {
    const r = linha.split(';');
    if (!cab) {
      cab = r;
      [iLat, iLon, iNivel, iEsp] = ['LATITUDE', 'LONGITUDE', 'NV_GEO_COORD', 'COD_ESPECIE'].map((n) => cab.indexOf(n));
      return;
    }
    const col = COLUNA[r[iEsp]];
    if (col === undefined || !(Number(r[iNivel]) <= NIVEL_ENDERECO)) return;
    const lat = Number(r[iLat]), lon = Number(r[iLon]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0) return;
    const [x, y] = albers(lat, lon);
    const k = chave(2 * Math.floor(x / 200), 2 * Math.floor(y / 200));
    const v = out.get(k) ?? out.set(k, [0, 0, 0, 0, 0]).get(k);
    v[col]++;
  });
  fs.writeFileSync(f, JSON.stringify(Object.fromEntries(out)));
  fs.unlinkSync(zip);
  return out;
}

/**
 * Lugares perto de casa de cada cidade. `cidades` = [{codigo, uf}]; `vizinhos(codigo)` = [{codigo, uf}] dos
 * municípios cujos lugares também contam (a mancha urbana e os de sede perto); `celulasDe(codigo)` = os
 * quadrados com gente da grade (forma.mjs). Devolve Map(código → {lugares, porTipo, mistura, perto}): lugares = média,
 * pelos moradores, dos que não são casa a até 500 m; mistura = parte deles entre todos os endereços a até 500 m;
 * perto = parte dos moradores (%) com escola, com saúde, com comércio (COMERCIO_PERTO lugares) e com os três
 * (tudo) a até 500 m.
 */
export async function lugaresDasCidades(cidades, { vizinhos, celulasDe, cache, log, raio = 500 }) {
  fs.mkdirSync(cache, { recursive: true });
  const resumos = new Map();
  const ler = async (codigo, uf) => {
    if (!resumos.has(codigo)) resumos.set(codigo, await resumo(codigo, uf, cache, log));
    return resumos.get(codigo);
  };
  const passo = Math.floor(raio / 200);
  const offs = [];
  for (let i = -passo; i <= passo; i++) for (let j = -passo; j <= passo; j++) if ((i * i + j * j) * 40000 <= raio * raio) offs.push([2 * i, 2 * j]);

  const out = new Map();
  let feitas = 0;
  for (const c of cidades) {
    const celulas = celulasDe(c.codigo);
    if (!celulas?.length) continue;
    // os lugares da cidade e dos vizinhos num mapa só (o quadrado da divisa soma os dois lados)
    const lugares = new Map();
    for (const v of [{ codigo: c.codigo, uf: c.uf }, ...vizinhos(c.codigo)]) {
      for (const [k, q] of await ler(v.codigo, v.uf)) {
        const t = lugares.get(k);
        if (t) for (let i = 0; i < 5; i++) t[i] += q[i];
        else lugares.set(k, [...q]);
      }
    }
    let pop = 0, soma = 0, somaMistura = 0;
    const tipos = [0, 0, 0, 0];
    // "tem perto de casa" (desde 2026-12-14, a pedido do dono, na revisão do que é injusto por natureza): moradores
    // com escola, saúde e comércio a até 500 m, contados pela presença e não pela quantidade. Contar quantos lugares
    // há perto (o comércio perto de casa) e quanta gente (a densidade) punha as cidades grandes na frente só pelo
    // tamanho: de 24 a 94 pontos entre as de menos de 30 mil moradores e as de mais de 1 milhão
    const perto = { escola: 0, saude: 0, comercio: 0, tudo: 0 };
    for (const q of celulas) {
      const e = 2 * Math.floor((q.x - 100) / 200), n = 2 * Math.floor((q.y - 100) / 200);
      const s = [0, 0, 0, 0, 0];
      for (const [de, dn] of offs) {
        const t = lugares.get(chave(e + de, n + dn));
        if (t) for (let i = 0; i < 5; i++) s[i] += t[i];
      }
      const naoCasa = s[1] + s[2] + s[3] + s[4];
      pop += q.pop;
      soma += naoCasa * q.pop;
      for (let i = 0; i < 4; i++) tipos[i] += s[i + 1] * q.pop;
      if (naoCasa + s[0] > 0) somaMistura += (naoCasa / (naoCasa + s[0])) * q.pop;
      const escola = s[1] > 0, saude = s[2] > 0;
      if (escola) perto.escola += q.pop;
      if (saude) perto.saude += q.pop;
      const comercio = s[3] >= COMERCIO_PERTO;
      if (comercio) perto.comercio += q.pop;
      if (escola && saude && comercio) perto.tudo += q.pop;
    }
    if (!pop) continue;
    out.set(c.codigo, {
      lugares: soma / pop,
      porTipo: { ensino: tipos[0] / pop, saude: tipos[1] / pop, outras: tipos[2] / pop, religioso: tipos[3] / pop },
      mistura: (somaMistura / pop) * 100,
      perto: Object.fromEntries(Object.entries(perto).map(([k, x]) => [k, (x / pop) * 100])),
    });
    if (++feitas % 20 === 0) log(`  CNEFE: ${feitas} cidades`);
  }
  return out;
}
