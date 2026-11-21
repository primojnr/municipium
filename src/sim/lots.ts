// Loteamento orgânico: os lotes nascem do espaço que sobra ao longo das ruas, como em vila que cresce
// sozinha. Cada lado de rua é dividido em terrenos de frente e fundo sorteados; o fundo avança até
// onde o chão deixa (água, encosta forte, fim da área) e, entre duas ruas, cada uma fica com o lado
// mais perto dela. Por isso os lotes não são retângulos iguais: seguem a curva da rua e o espaço livre.
// Lei 6.766/79: lote mínimo de 125 m² com 5 m de frente; não se loteia encosta acima de 30%.

import type { Ground } from '../data/ground';
import { pointAt, streetChains } from './chains';
import { closestOnSegment, polygonArea, type Pt, SegmentGrid } from './geometry';
import { type Network, STREET_WIDTH } from './network';

export interface Lot {
  id: number;
  /** Contorno: a frente (na calçada) de uma ponta à outra e o fundo de volta. */
  pts: Pt[];
  /** A mesma frente e o fundo, ponto a ponto (o fundo[i] fica atrás da frente[i]). */
  frontLine: Pt[];
  backLine: Pt[];
  street: number;
  area: number;
  /** Testada (m) e fundo médio (m). */
  front: number;
  depth: number;
}

/** Frente e fundo sorteados para uma vila (lotes grandes; a cidade adensada vai pedir outros). */
export const LOT_FRONT = { min: 9, max: 22 };
export const LOT_DEPTH = { min: 22, max: 45 };
export const MIN_LOT_AREA = 125;
export const MIN_LOT_FRONT = 5;
export const MAX_LOT_SLOPE = 0.3;
/** Afastamento entre o lote e a caixa da rua (m). */
const CLEAR = 0.5;
/** Passo ao longo da frente e para dentro do lote (m). */
const SAMPLE = 2;
const MARCH = 1;
/** Fundo mínimo para valer como lote (m). */
const MIN_REACH = 8;
const MAX_HW = 12;

interface Seg {
  a: Pt;
  b: Pt;
  hw: number;
}

/** Sorteio repetível (o mesmo lado da mesma rua dá sempre os mesmos lotes). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateLots(net: Network, ground: Ground, radius: number): Lot[] {
  const lots: Lot[] = [];
  const segs = new SegmentGrid<Seg>([...net.edges.values()].map((e) => ({ a: net.node(e.a), b: net.node(e.b), hw: net.width(e) / 2 })));

  /** Folga até a caixa de rua mais próxima, olhando até look metros (m; negativo = dentro da rua). */
  const clearance = (p: Pt, look: number): number => {
    let best = Infinity;
    for (const s of segs.near(p.x, p.z, p.x, p.z, MAX_HW + look)) best = Math.min(best, closestOnSegment(p, s.a, s.b).d - s.hw);
    return best;
  };
  const usable = (p: Pt) => Math.hypot(p.x, p.z) <= radius && !ground.waterAt(p.x, p.z);

  for (const ch of streetChains(net)) {
    if (ch.length < MIN_LOT_FRONT) continue;
    const hw = STREET_WIDTH[net.streets.get(ch.street)!.kind] / 2;
    const off = hw + CLEAR;
    for (const side of [1, -1]) {
      const rand = rng(ch.street * 7919 + ch.nodes[0] * 104729 + (side > 0 ? 1 : 2));
      // amostras ao longo da frente: ponto, direção para dentro do lote e quanto dá para avançar
      const n = Math.max(1, Math.round(ch.length / SAMPLE));
      const samples: { f: Pt; nx: number; nz: number; reach: number }[] = [];
      for (let k = 0; k <= n; k++) {
        const s = (k / n) * ch.length;
        const a = pointAt(ch, Math.max(0, s - 1)).p, b = pointAt(ch, Math.min(ch.length, s + 1)).p;
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = (-(b.z - a.z) / l) * side, nz = ((b.x - a.x) / l) * side;
        const p = pointAt(ch, s).p;
        const f = { x: p.x + nx * off, z: p.z + nz * off };
        let reach = 0;
        if (usable(f) && clearance(f, 1) >= CLEAR - 0.05) {
          // avança enquanto o chão é bom e esta rua é a mais perto (a divisa com a rua vizinha fica no meio)
          for (let t = MARCH; t <= LOT_DEPTH.max; t += MARCH) {
            const q = { x: f.x + nx * t, z: f.z + nz * t };
            if (!usable(q) || ground.slopeAt(q.x, q.z) > MAX_LOT_SLOPE * 1.6) break;
            if (clearance(q, t + 1) < t + CLEAR - 0.3) break;
            reach = t;
          }
        }
        samples.push({ f, nx, nz, reach });
      }
      // trechos seguidos de amostras boas viram uma fila de lotes de frente sorteada
      let k = 0;
      while (k < samples.length) {
        if (samples[k].reach < MIN_REACH) {
          k++;
          continue;
        }
        let end = k;
        while (end + 1 < samples.length && samples[end + 1].reach >= MIN_REACH) end++;
        const step = ch.length / n;
        let i = k;
        while (i < end) {
          const left = (end - i) * step;
          let w = LOT_FRONT.min + rand() * (LOT_FRONT.max - LOT_FRONT.min);
          if (left - w < LOT_FRONT.min) w = left;
          const j = Math.min(end, i + Math.max(1, Math.round(w / step)));
          const depth = LOT_DEPTH.min + rand() * (LOT_DEPTH.max - LOT_DEPTH.min);
          const run = samples.slice(i, j + 1);
          const frontLine = run.map((r) => r.f);
          const backLine = run.map((r) => {
            const d = Math.min(depth, r.reach - 0.2);
            return { x: r.f.x + r.nx * d, z: r.f.z + r.nz * d };
          });
          i = j;
          const pts = [...frontLine, ...[...backLine].reverse()];
          const area = polygonArea(pts);
          const front = frontLength(frontLine);
          if (front < MIN_LOT_FRONT || area < MIN_LOT_AREA) continue;
          // encosta: a média do lote não pode passar de 30%
          let slope = 0;
          for (let m = 0; m < run.length; m++) {
            const c = { x: (frontLine[m].x + backLine[m].x) / 2, z: (frontLine[m].z + backLine[m].z) / 2 };
            slope += ground.slopeAt(c.x, c.z);
          }
          if (slope / run.length > MAX_LOT_SLOPE) continue;
          lots.push({ id: lots.length + 1, pts, frontLine, backLine, street: ch.street, area, front, depth: area / front });
        }
        k = end + 1;
      }
    }
  }
  return lots;
}

function frontLength(line: Pt[]): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
  return s;
}

/** Ponto dentro de um polígono qualquer (regra do cruzamento de raio). */
export function insidePolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
