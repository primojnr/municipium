// Clima do lugar: dez anos de dados diários (reanálise ERA5, via Open-Meteo, sem chave),
// resumidos em médias de cada mês. A busca é rápida (uns 130 kB); o resumo é função pura.

import type { LatLon } from './geo';

export interface MonthClimate {
  /** Médias das máximas e das mínimas diárias, em °C. */
  tmax: number;
  tmin: number;
  /** Chuva média do mês, em mm. */
  rain: number;
  /** Dias com pelo menos 1 mm de chuva, em média. */
  rainDays: number;
  /** Maior chuva de um dia no mês, na média dos anos (mm): a chuva forte típica. */
  heavyRain: number;
  /** Vento médio (km/h) e de onde ele vem mais (graus, 0 = norte, 90 = leste). */
  wind: number;
  windFrom: number;
}

export interface Climate {
  months: MonthClimate[];
  /** Média do ano, chuva do ano (mm), vento predominante do ano. */
  tmean: number;
  rain: number;
  wind: number;
  windFrom: number;
  /** Fração dos dias em que o vento vem de cada um dos 8 rumos (N, NE, L, SE, S, SO, O, NO). */
  rose: number[];
  years: number;
}

export interface DailySeries {
  time: string[];
  tmax: (number | null)[];
  tmin: (number | null)[];
  rain: (number | null)[];
  wind: (number | null)[];
  windDir: (number | null)[];
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const deg = (r: number) => ((r * 180) / Math.PI + 360) % 360;

/** Direção média ponderada pela velocidade (média de vetores, não de ângulos). */
function meanDirection(dirs: number[], speeds: number[]): number {
  let x = 0, y = 0;
  dirs.forEach((d, i) => {
    const r = (d * Math.PI) / 180;
    x += Math.sin(r) * speeds[i];
    y += Math.cos(r) * speeds[i];
  });
  return deg(Math.atan2(x, y));
}

export function summarizeClimate(d: DailySeries): Climate {
  const byMonth = Array.from({ length: 12 }, () => ({
    tmax: [] as number[], tmin: [] as number[], wind: [] as number[], dir: [] as number[], dirSpeed: [] as number[],
    rainByYear: new Map<number, number>(), maxByYear: new Map<number, number>(), wetByYear: new Map<number, number>(),
  }));
  const rose = new Array(8).fill(0);
  let roseN = 0;
  const years = new Set<number>();
  d.time.forEach((t, i) => {
    const year = Number(t.slice(0, 4));
    const m = byMonth[Number(t.slice(5, 7)) - 1];
    years.add(year);
    const tx = d.tmax[i], tn = d.tmin[i], r = d.rain[i], w = d.wind[i], wd = d.windDir[i];
    if (tx != null) m.tmax.push(tx);
    if (tn != null) m.tmin.push(tn);
    if (r != null) {
      m.rainByYear.set(year, (m.rainByYear.get(year) ?? 0) + r);
      m.maxByYear.set(year, Math.max(m.maxByYear.get(year) ?? 0, r));
      m.wetByYear.set(year, (m.wetByYear.get(year) ?? 0) + (r >= 1 ? 1 : 0));
    }
    if (w != null) m.wind.push(w);
    if (wd != null && w != null) {
      m.dir.push(wd);
      m.dirSpeed.push(w);
      rose[Math.round(wd / 45) % 8]++;
      roseN++;
    }
  });
  const months: MonthClimate[] = byMonth.map((m) => ({
    tmax: mean(m.tmax),
    tmin: mean(m.tmin),
    rain: mean([...m.rainByYear.values()]),
    rainDays: mean([...m.wetByYear.values()]),
    heavyRain: mean([...m.maxByYear.values()]),
    wind: mean(m.wind),
    windFrom: meanDirection(m.dir, m.dirSpeed),
  }));
  const allDirs = byMonth.flatMap((m) => m.dir), allSpeeds = byMonth.flatMap((m) => m.dirSpeed);
  return {
    months,
    tmean: mean(months.map((m) => (m.tmax + m.tmin) / 2)),
    rain: months.reduce((a, m) => a + m.rain, 0),
    wind: mean(months.map((m) => m.wind)),
    windFrom: meanDirection(allDirs, allSpeeds),
    rose: rose.map((c) => (roseN ? c / roseN : 0)),
    years: years.size,
  };
}

/**
 * Anos completos do clima da tela da cidade: os mesmos três da nota. Dez anos pesavam 3 vezes mais na
 * cota gratuita do Open-Meteo e demoravam a chegar a cada cidade aberta.
 */
export const CLIMATE_YEARS = 3;
/** Clima já lido nesta visita, por ponto (voltar a uma cidade não pede de novo). */
const memo = new Map<string, Promise<Climate>>();

export function fetchClimate(p: LatLon, signal?: AbortSignal): Promise<Climate> {
  const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
  let c = memo.get(key);
  if (!c) {
    c = loadClimate(p, signal);
    memo.set(key, c);
    c.catch(() => memo.delete(key));
  }
  return c;
}

async function loadClimate(p: LatLon, signal?: AbortSignal): Promise<Climate> {
  const last = new Date().getUTCFullYear() - 1;
  const url =
    'https://archive-api.open-meteo.com/v1/archive' +
    `?latitude=${p.lat.toFixed(4)}&longitude=${p.lon.toFixed(4)}` +
    `&start_date=${last - CLIMATE_YEARS + 1}-01-01&end_date=${last}-12-31` +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_mean,wind_direction_10m_dominant&timezone=GMT';
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('O clima não carregou.');
  const j = (await res.json()) as { daily: Record<string, (number | null)[] | string[]> };
  const dd = j.daily;
  return summarizeClimate({
    time: dd.time as string[],
    tmax: dd.temperature_2m_max as (number | null)[],
    tmin: dd.temperature_2m_min as (number | null)[],
    rain: dd.precipitation_sum as (number | null)[],
    wind: dd.wind_speed_10m_mean as (number | null)[],
    windDir: dd.wind_direction_10m_dominant as (number | null)[],
  });
}

/** Rumo em palavras curtas, a partir dos graus de onde o vento vem. */
export function compass(degrees: number): string {
  return ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(degrees / 45) % 8];
}
