// Contorno do Brasil e divisas do mapa (regiões do país, estados e mesorregiões), TUDO da mesma malha: a de
// mesorregiões do IBGE em TopoJSON, onde cada trecho de fronteira existe uma vez só e é dividido pelas duas
// vizinhas. Assim o contorno, as regiões, os estados e as mesorregiões batem ponto a ponto. (A primeira
// versão baixava uma malha para cada nível, cada uma simplificada de um jeito, e as linhas não se casavam.)
// Cada trecho entra num grupo só, o do nível mais alto que ele separa. De cada área guarda o lugar do nome
// (o centro do pedaço maior) e a largura dele, para o mapa saber se o nome cabe.
// Uso: node tools/dados/divisas.mjs (grava src/data/brasil.json e src/data/divisas.json)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const API = 'https://servicodados.ibge.gov.br/api';

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const topo = await json(`${API}/v3/malhas/paises/BR?formato=application/json&qualidade=minima&intrarregiao=mesorregiao`);
const { scale, translate } = topo.transform;
const tres = (v) => Math.round(v * 1000) / 1000;
// no TopoJSON cada ponto é a diferença para o anterior
const arcos = topo.arcs.map((arco) => {
  let x = 0, y = 0;
  return arco.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [tres(x * scale[0] + translate[0]), tres(y * scale[1] + translate[1])];
  });
});

/** As mesorregiões, cada uma com o código e os trechos que a cercam (índice negativo = trecho ao contrário). */
const mesos = Object.values(topo.objects)[0].geometries.map((g) => ({
  cod: String(g.properties.codarea),
  trechos: (g.type === 'Polygon' ? [g.arcs] : g.arcs).flat(2),
}));
const indice = (a) => (a < 0 ? ~a : a);

const donos = arcos.map(() => []);
for (const m of mesos) for (const a of m.trechos) donos[indice(a)].push(m.cod);

// o primeiro algarismo do código é a região do país; os dois primeiros, o estado
const linhas = { regioes: [], estados: [], mesos: [] };
donos.forEach(([a, b], i) => {
  if (!b) return; // beira do país: é o contorno
  const grupo = a[0] !== b[0] ? 'regioes' : a.slice(0, 2) !== b.slice(0, 2) ? 'estados' : 'mesos';
  linhas[grupo].push(arcos[i]);
});

/** Centro (pela área) de um anel. */
function centro(anel) {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < anel.length - 1; i++) {
    const f = anel[i][0] * anel[i + 1][1] - anel[i + 1][0] * anel[i][1];
    a += f;
    x += (anel[i][0] + anel[i + 1][0]) * f;
    y += (anel[i][1] + anel[i + 1][1]) * f;
  }
  return { area: Math.abs(a / 2), lon: x / (3 * a), lat: y / (3 * a) };
}

/** Os anéis que cercam um conjunto de mesorregiões (os trechos de dentro do conjunto somem), do maior ao menor. */
function contornos(parte) {
  const vezes = new Map();
  for (const m of parte) for (const a of m.trechos) vezes.set(indice(a), (vezes.get(indice(a)) ?? 0) + 1);
  const soltos = [...vezes].filter(([, n]) => n === 1).map(([i]) => arcos[i]);
  const chave = (p) => p.join(',');
  const aneis = [];
  while (soltos.length) {
    let anel = [...soltos.pop()];
    while (chave(anel[0]) !== chave(anel.at(-1))) {
      const fim = chave(anel.at(-1));
      const j = soltos.findIndex((s) => chave(s[0]) === fim || chave(s.at(-1)) === fim);
      if (j < 0) break;
      const [s] = soltos.splice(j, 1);
      anel = anel.concat((chave(s[0]) === fim ? s : [...s].reverse()).slice(1));
    }
    aneis.push(anel);
  }
  return aneis.map((anel) => ({ anel, ...centro(anel) })).sort((a, b) => b.area - a.area);
}

function rotulo(parte, nome) {
  const [maior] = contornos(parte);
  const lons = maior.anel.map((p) => p[0]);
  return { nome, lon: tres(maior.lon), lat: tres(maior.lat), largura: tres(Math.max(...lons) - Math.min(...lons)) };
}

const nomes = async (tipo, campo) => new Map((await json(`${API}/v1/localidades/${tipo}`)).map((x) => [String(x.id), x[campo]]));
const siglas = await nomes('estados', 'sigla');
const nomesMeso = await nomes('mesorregioes', 'nome');

const divisas = {
  fonte: 'IBGE, malha de mesorregiões (qualidade mínima)',
  linhas,
  estados: [...siglas].map(([cod, sigla]) => rotulo(mesos.filter((m) => m.cod.startsWith(cod)), sigla)),
  mesos: mesos.map((m) => rotulo([m], nomesMeso.get(m.cod))),
};
// do país, só o pedaço maior (as ilhas ficam de fora)
const anel = contornos(mesos)[0].anel;
fs.writeFileSync(path.join(ROOT, 'src/data/divisas.json'), JSON.stringify(divisas));
fs.writeFileSync(path.join(ROOT, 'src/data/brasil.json'), JSON.stringify({ fonte: 'IBGE, malha de mesorregiões (qualidade mínima)', anel }));
console.log(`contorno: ${anel.length} pontos; trechos: ${linhas.regioes.length} de região, ${linhas.estados.length} de estado, ${linhas.mesos.length} de mesorregião`);
