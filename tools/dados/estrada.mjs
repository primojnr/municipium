// Tempo de estrada até os aeroportos e o tempo até um voo (desde 2026-12-07, a pedido do dono: "qual a melhor
// forma de medir a disponibilidade de acessos a uma cidade, é ter rodovia, é ter aeroporto, é o preço da
// passagem, é tempo de viagem?"). Antes a nota contava a distância em linha reta até o aeroporto, os destinos
// diretos dele (o tamanho do aeroporto: metade das cidades tinha até 4, contra 111 da referência) e uma porta que
// zerava tudo a partir de 120 km (27 cidades). Agora conta o tempo, que é o que a pessoa sente, e cai aos poucos.
//
// O tempo vem do OSRM, o roteador aberto sobre o mapa do OpenStreetMap (router.project-osrm.org, o servidor de
// demonstração: um pedido por cidade, no máximo um por segundo, com cache): carro, sem trânsito. Serve para
// comparar as cidades entre si, não para prometer a duração da viagem.
import fs from 'node:fs';
import path from 'node:path';

const OSRM = 'https://router.project-osrm.org/table/v1/driving/';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Minutos de estrada da cidade até cada alvo ({ id, lat, lon }), com cache por cidade na pasta. Devolve um Map
 * id → minutos (sem os alvos que o roteador não alcança), ou null se o roteador não respondeu.
 */
export async function minutosAte(cidade, alvos, pasta) {
  fs.mkdirSync(pasta, { recursive: true });
  const f = path.join(pasta, `${cidade.codigo}.json`);
  const mapa = (r) => new Map(r.alvos.map((id, i) => [id, r.min[i]]).filter(([, m]) => m != null));
  if (fs.existsSync(f)) {
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (alvos.every((a) => r.alvos.includes(a.id))) return mapa(r);
  }
  const coords = [cidade, ...alvos].map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    try {
      const res = await fetch(`${OSRM}${coords}?sources=0&annotations=duration,distance`, { headers: { 'User-Agent': 'municipium-dados' } });
      const j = await res.json();
      if (j.code !== 'Ok') throw new Error(j.code);
      const r = {
        alvos: alvos.map((a) => a.id),
        min: j.durations[0].slice(1).map((s) => (s == null ? null : s / 60)),
        km: j.distances[0].slice(1).map((m) => (m == null ? null : m / 1000)),
      };
      fs.writeFileSync(f, JSON.stringify(r));
      await espera(1100);
      return mapa(r);
    } catch {
      await espera(3000 * (tentativa + 1));
    }
  }
  return null;
}

/** Até uma hora de estrada, o aeroporto está perto: conta como uma hora. */
export const UMA_HORA = 60;
/** Voos por semana a partir dos quais o aeroporto tem voo todo dia. */
export const TODO_DIA = 7;

/**
 * O tempo até um voo por um aeroporto, em minutos: o tempo de estrada (até uma hora conta como uma hora)
 * dividido pela parte dos dias com voo. Com voo todo dia, é o tempo de estrada; com voo em metade dos dias, vale
 * o dobro: quatro voos por semana no aeroporto ao lado de casa (Vilhena) contam como 1h40.
 */
export const tempoAteVoo = (minutos, voosSemana) => Math.max(minutos, UMA_HORA) / Math.min(1, voosSemana / TODO_DIA);

/**
 * O aeroporto da cidade: o de menor tempo até um voo; no empate (todos a até uma hora, com voo todo dia), o de
 * mais voos. aeroportos: [{ id, voosSemana, ... }]; minutos: Map id → minutos de estrada.
 */
export function aeroportoDaCidade(minutos, aeroportos) {
  let melhor = null;
  for (const a of aeroportos) {
    const m = minutos.get(a.id);
    if (m == null) continue;
    const t = tempoAteVoo(m, a.voosSemana);
    if (!melhor || t < melhor.tempo - 1e-9 || (Math.abs(t - melhor.tempo) < 1e-9 && a.voosSemana > melhor.a.voosSemana)) {
      melhor = { a, minutos: m, tempo: t };
    }
  }
  return melhor;
}

/** Os aeroportos que valem a consulta de uma cidade: os mais perto em linha reta de cada tipo. */
export function candidatos(cidade, aeroportos, km) {
  const perto = (xs, n) => [...xs].sort((x, y) => km(cidade, x) - km(cidade, y)).slice(0, n);
  const todoDia = aeroportos.filter((a) => a.voosSemana >= TODO_DIA);
  const grandes = aeroportos.filter((a) => a.destinos >= 20);
  return [...new Map([...perto(aeroportos, 4), ...perto(todoDia, 5), ...perto(grandes, 3)].map((a) => [a.id, a])).values()];
}

/** Minutos em horas e minutos: 64 → "1h04", 32 → "32 min". */
export const horas = (min) => {
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
};
