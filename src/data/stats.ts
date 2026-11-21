// Leitura do terreno: números do lugar e o laudo que o jogo mostra antes da fundação.

export type Verdict = 'excelente' | 'bom' | 'medio' | 'dificil' | 'inabitavel';

export interface TerrainStats {
  minAlt: number;
  maxAlt: number;
  meanAlt: number;
  /** Fração da área (dentro do círculo) que é água. */
  water: number;
  /** Fração de terra firme com declividade de 30% ou mais (onde a Lei 6.766/79 proíbe lotear). */
  steep: number;
  /** Fração da área total que é terra firme com declividade abaixo de 15%. */
  flat: number;
  verdict: Verdict;
  title: string;
  notes: string[];
}

/** Declividade (desnível ÷ distância) em cada ponto da grade, por diferenças centrais. */
export function slopes(h: Float32Array, n: number, step: number): Float32Array {
  const out = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const l = h[r * n + Math.max(0, c - 1)], rr = h[r * n + Math.min(n - 1, c + 1)];
      const u = h[Math.max(0, r - 1) * n + c], d = h[Math.min(n - 1, r + 1) * n + c];
      const dx = (rr - l) / (step * (c === 0 || c === n - 1 ? 1 : 2));
      const dz = (d - u) / (step * (r === 0 || r === n - 1 ? 1 : 2));
      out[r * n + c] = Math.hypot(dx, dz);
    }
  }
  return out;
}

/** Números do terreno dentro do círculo de raio dado em volta do centro (por padrão, o inscrito na grade). */
export function computeStats(h: Float32Array, n: number, step: number, water: Uint8Array, radius?: number): TerrainStats {
  const sl = slopes(h, n, step);
  const half = ((n - 1) * step) / 2;
  const rr = (radius ?? half) ** 2;
  let count = 0, wet = 0, steep = 0, flat = 0, land = 0, sum = 0;
  let minAlt = Infinity, maxAlt = -Infinity;
  for (let r = 0; r < n; r++) {
    const z = -half + r * step;
    for (let c = 0; c < n; c++) {
      const x = -half + c * step;
      if (x * x + z * z > rr) continue;
      const i = r * n + c;
      count++;
      const a = h[i];
      if (water[i]) { wet++; continue; }
      land++;
      sum += a;
      minAlt = Math.min(minAlt, a);
      maxAlt = Math.max(maxAlt, a);
      if (sl[i] >= 0.3) steep++;
      else if (sl[i] < 0.15) flat++;
    }
  }
  const meanAlt = land ? sum / land : 0;
  if (!land) { minAlt = 0; maxAlt = 0; }
  const s: Omit<TerrainStats, 'verdict' | 'title' | 'notes'> = {
    minAlt, maxAlt, meanAlt,
    water: count ? wet / count : 0,
    steep: land ? steep / land : 0,
    flat: count ? flat / count : 0,
  };
  return { ...s, ...judge(s) };
}

/** Regras do laudo. Simples de propósito: cada aviso precisa ser explicável ao jogador. */
export function judge(s: Pick<TerrainStats, 'minAlt' | 'maxAlt' | 'meanAlt' | 'water' | 'steep' | 'flat'>): {
  verdict: Verdict; title: string; notes: string[];
} {
  const notes: string[] = [];
  if (s.meanAlt > 4500) notes.push('Ar rarefeito demais para morar');
  else if (s.meanAlt > 2500) notes.push('Ar rarefeito, frio, pouca lavoura');
  if (s.water > 0.85) notes.push('Quase tudo é água');
  else if (s.water > 0.4) notes.push('Muita água: pouco chão, bom porto');
  else if (s.water < 0.002) notes.push('Sem rio nem lago: falta água');
  if (s.steep > 0.4) notes.push('Morro demais: a lei não deixa lotear');
  else if (s.steep > 0.15) notes.push('Encostas com risco de deslizamento');

  let verdict: Verdict;
  if (s.meanAlt > 4500 || s.water > 0.9 || s.flat < 0.02) verdict = 'inabitavel';
  else if (s.meanAlt > 3000 || s.flat < 0.12 || s.steep > 0.45) verdict = 'dificil';
  else if (s.flat < 0.3 || s.steep > 0.2) verdict = 'medio';
  else if (s.flat < 0.55) verdict = 'bom';
  else verdict = 'excelente';
  const title: Record<Verdict, string> = {
    inabitavel: 'Inabitável',
    dificil: 'Difícil',
    medio: 'Médio',
    bom: 'Bom',
    excelente: 'Excelente',
  };
  return { verdict, title: title[verdict], notes };
}
