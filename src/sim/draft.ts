// Conferência de uma rua ainda em traçado: comprimento, rampa e o que impede a obra.

import type { Ground } from '../data/ground';
import { crossingAngle, dist, lerp, type Pt, segmentIntersection } from './geometry';
import type { Network } from './network';

/** Rampa a partir da qual a rua é desaconselhada e a partir da qual não dá para abrir. */
export const GRADE_WARN = 0.15;
export const GRADE_MAX = 0.3;
export const MIN_STREET = 30;
const STEP = 10;

export interface DraftCheck {
  length: number;
  /** Maior rampa medida em trechos de 20 m (fração). */
  maxGrade: number;
  /** Rampa de cada segmento do traçado, para pintar. */
  grades: number[];
  /** Segmentos que impedem a obra (rampa acima do limite ou água), para pintar de vermelho. */
  bad: boolean[];
  /** O que impede de construir (vazio = pode). */
  blocks: string[];
  warnings: string[];
}

export function checkDraft(points: Pt[], net: Network, ground: Ground, radius: number): DraftCheck {
  const blocks: string[] = [], warnings: string[] = [];
  const grades: number[] = [], bad: boolean[] = [];
  let length = 0, maxGrade = 0, wet = false;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1], b = points[k];
    const len = dist(a, b);
    length += len;
    const n = Math.max(1, Math.round(len / STEP));
    const hs: number[] = [];
    let segWet = false;
    for (let i = 0; i <= n; i++) {
      const p = lerp(a, b, i / n);
      hs.push(ground.heightAt(p.x, p.z));
      if (i > 0 && i < n && ground.waterAt(p.x, p.z)) segWet = true;
    }
    let g = 0;
    const span = Math.min(2, n);
    for (let i = span; i <= n; i++) g = Math.max(g, Math.abs(hs[i] - hs[i - span]) / ((len / n) * span));
    grades.push(g);
    bad.push(segWet || g > GRADE_MAX || Math.hypot(b.x, b.z) > radius);
    if (segWet) wet = true;
    maxGrade = Math.max(maxGrade, g);
  }
  if (points.some((p) => Math.hypot(p.x, p.z) > radius)) blocks.push('Sai da área do município');
  if (wet) blocks.push('Cruza água: ainda não há pontes');
  if (maxGrade > GRADE_MAX) blocks.push('Rampa acima de 30%');
  else if (maxGrade > GRADE_WARN) warnings.push('Rampa forte, acima de 15%');
  if (points.length >= 2 && length < MIN_STREET) blocks.push('Curta demais (mínimo de 30 m)');
  if (!net.empty && points.length >= 2 && !net.touches(points[0]) && !net.touches(points[points.length - 1]) && !crossesNetwork(points, net))
    blocks.push('Precisa sair de uma rua existente');
  if (points.length >= 2 && sharpestMeeting(points, net) < MIN_ANGLE) blocks.push(`Encontro fechado demais com outra rua (mínimo de ${MIN_ANGLE}°)`);
  return { length, maxGrade, grades, bad, blocks, warnings };
}

/** O traçado cruza alguma rua existente no meio do caminho? */
function crossesNetwork(points: Pt[], net: Network): boolean {
  for (let k = 1; k < points.length; k++)
    for (const e of net.edges.values()) if (segmentIntersection(points[k - 1], points[k], net.node(e.a), net.node(e.b))) return true;
  return false;
}

/** Menor ângulo em que uma rua pode encontrar ou cruzar outra (graus). */
export const MIN_ANGLE = 30;

/** Menor ângulo entre o traçado e as ruas que ele encontra (nas pontas) ou cruza (no meio), em graus. */
export function sharpestMeeting(points: Pt[], net: Network): number {
  let min = 180;
  const ends: [Pt, Pt][] = [
    [points[0], points[1]],
    [points[points.length - 1], points[points.length - 2]],
  ];
  for (const [p, next] of ends) {
    const node = net.nearestNode(p, 1);
    if (node) {
      // ângulo entre a rua nova e cada rua que sai do mesmo nó
      const ux = next.x - p.x, uz = next.z - p.z;
      for (const e of net.edges.values()) {
        if (e.a !== node.id && e.b !== node.id) continue;
        const o = net.node(e.a === node.id ? e.b : e.a);
        const vx = o.x - node.x, vz = o.z - node.z;
        const cos = (ux * vx + uz * vz) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1);
        min = Math.min(min, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
      }
      continue;
    }
    const on = net.nearestOnEdge(p, 1);
    if (on) min = Math.min(min, crossingAngle(p, next, net.node(on.edge.a), net.node(on.edge.b)));
  }
  for (let k = 1; k < points.length; k++)
    for (const e of net.edges.values()) {
      const a = net.node(e.a), b = net.node(e.b);
      if (segmentIntersection(points[k - 1], points[k], a, b)) min = Math.min(min, crossingAngle(points[k - 1], points[k], a, b));
    }
  return min;
}

/**
 * Para onde o clique vai: um nó da rede ou um ponto sobre uma rua (até r metros), o começo do próprio
 * traçado, ou o ponto do mouse mesmo.
 */
export function snapPoint(p: Pt, net: Network, r: number, draft: Pt[] = []): { p: Pt; snapped: boolean } {
  const n = net.nearestNode(p, r);
  if (n) return { p: { x: n.x, z: n.z }, snapped: true };
  const on = net.nearestOnEdge(p, r);
  if (on) return { p: on.point, snapped: true };
  for (const q of draft.slice(0, -1)) if (dist(q, p) <= r) return { p: q, snapped: true };
  return { p, snapped: false };
}
