// Geometria das ruas para desenhar: faixas assentadas no chão ao longo de cada linha de rua, cortadas
// antes dos cruzamentos; no cruzamento, um miolo de asfalto e as esquinas de calçada com o meio-fio
// arredondado; na ponta solta, um retorno. Só números (sem three), para dar para testar.

import type { Ground } from '../data/ground';
import { adjacency, pointAt, streetChains } from '../sim/chains';
import type { Pt } from '../sim/geometry';
import { type Network, STREET_SECTION, STREET_WIDTH, type StreetKind } from '../sim/network';

/**
 * Tipo de pedaço, lido pelo shader. Faixas ao longo da via: rua de asfalto, avenida, rua de terra,
 * rua de paralelepípedo. Pedaços lisos (cruzamento e retorno): asfalto, calçada, terra, pedra, beirada.
 */
export const PIECE = { rua: 0, avenida: 1, asfalto: 2, calcada: 3, terra: 4, pedra: 5, chaoTerra: 6, chaoPedra: 7, beira: 8 } as const;
const RIBBON: Record<StreetKind, number> = { rua: PIECE.rua, avenida: PIECE.avenida, terra: PIECE.terra, pedra: PIECE.pedra };
/** Piso do miolo do cruzamento: o da melhor via que chega nele. */
const RANK: Record<StreetKind, number> = { terra: 0, pedra: 1, rua: 2, avenida: 2 };
const FLOOR = [PIECE.chaoTerra, PIECE.chaoPedra, PIECE.asfalto];

export interface StreetBuffers {
  pos: number[];
  nor: number[];
  /** Por vértice: distância ao eixo (m), distância ao longo (m), comprimento da faixa, tipo de pedaço. */
  sec: number[];
  /** Por vértice: faixa de pedestre no começo e no fim (0 ou 1). */
  zebra: number[];
  idx: number[];
}

const LIFT = 0.25;
const STEP = 4;
/** Raio do meio-fio na esquina (m). */
const CURB_RADIUS: Record<StreetKind, number> = { terra: 4, pedra: 5, rua: 5, avenida: 8 };

const cross = (a: Pt, b: Pt) => a.x * b.z - a.z * b.x;
const add = (p: Pt, u: Pt, k: number): Pt => ({ x: p.x + u.x * k, z: p.z + u.z * k });
const left = (d: Pt): Pt => ({ x: -d.z, z: d.x });

/** Onde p + u·t encontra q + v·s (t, s), ou null se paralelas. */
function meet(p: Pt, u: Pt, q: Pt, v: Pt): { t: number; s: number } | null {
  const c = cross(u, v);
  if (Math.abs(c) < 1e-6) return null;
  const w = { x: q.x - p.x, z: q.z - p.z };
  return { t: cross(w, v) / c, s: cross(w, u) / c };
}

interface End {
  chain: number;
  start: boolean;
  /** Direção saindo do nó para dentro da rua. */
  d: Pt;
  hw: number;
  rw: number;
  kind: StreetKind;
  length: number;
  setback: number;
}

export function buildStreets(net: Network, g: Ground): StreetBuffers {
  const out: StreetBuffers = { pos: [], nor: [], sec: [], zebra: [], idx: [] };
  const adj = adjacency(net);
  const chains = streetChains(net, adj);
  const normal = (x: number, z: number) => {
    const dx = g.heightAt(x + 2, z) - g.heightAt(x - 2, z), dz = g.heightAt(x, z + 2) - g.heightAt(x, z - 2);
    const l = Math.hypot(dx, 4, dz);
    return [-dx / l, 4 / l, -dz / l];
  };
  const vertex = (p: Pt, lift: number, sec: [number, number, number, number], zebra: [number, number]) => {
    out.pos.push(p.x, g.heightAt(p.x, p.z) + lift, p.z);
    out.nor.push(...normal(p.x, p.z));
    out.sec.push(...sec);
    out.zebra.push(...zebra);
    return out.pos.length / 3 - 1;
  };

  // pontas de cada linha, agrupadas por nó
  const ends = new Map<number, End[]>();
  chains.forEach((c, i) => {
    const kind = net.streets.get(c.street)!.kind;
    const look = Math.min(6, c.length / 2);
    for (const start of [true, false]) {
      const node = start ? c.nodes[0] : c.nodes[c.nodes.length - 1];
      const p = start ? c.pts[0] : c.pts[c.pts.length - 1];
      const q = pointAt(c, start ? look : c.length - look).p;
      const l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const e: End = { chain: i, start, d: { x: (q.x - p.x) / l, z: (q.z - p.z) / l }, hw: STREET_WIDTH[kind] / 2, rw: STREET_SECTION[kind].road, kind, length: c.length, setback: 0 };
      const list = ends.get(node);
      if (list) list.push(e);
      else ends.set(node, [e]);
    }
  });

  // recuo de cada ponta no cruzamento: o bastante para a esquina de calçada e o meio-fio arredondado
  for (const [id, list] of ends) {
    if (list.length < 2) continue;
    const J = net.node(id);
    list.sort((a, b) => Math.atan2(a.d.z, a.d.x) - Math.atan2(b.d.z, b.d.x));
    for (let k = 0; k < list.length; k++) {
      const a = list[k], b = list[(k + 1) % list.length];
      const ang = (Math.atan2(cross(a.d, b.d), a.d.x * b.d.x + a.d.z * b.d.z) + 2 * Math.PI) % (2 * Math.PI);
      if (ang <= 0.05 || ang >= Math.PI - 0.05) continue;
      const La = left(a.d), Lb = left(b.d);
      const outer = meet(add(J, La, a.hw), a.d, add(J, Lb, -b.hw), b.d);
      const curb = meet(add(J, La, a.rw), a.d, add(J, Lb, -b.rw), b.d);
      if (!outer || !curb) continue;
      const fillet = Math.min(CURB_RADIUS[a.kind], CURB_RADIUS[b.kind]) / Math.tan(ang / 2);
      a.setback = Math.max(a.setback, outer.t, curb.t + fillet);
      b.setback = Math.max(b.setback, outer.s, curb.s + fillet);
    }
    for (const e of list) e.setback = Math.min(e.setback + 0.3, e.length * 0.45);
  }
  const setbackOf = (chain: number, start: boolean) => {
    const c = chains[chain];
    const list = ends.get(start ? c.nodes[0] : c.nodes[c.nodes.length - 1]) ?? [];
    return list.find((e) => e.chain === chain && e.start === start)?.setback ?? 0;
  };

  // faixas ao longo das linhas
  chains.forEach((c, i) => {
    const kind = net.streets.get(c.street)!.kind;
    const hw = STREET_WIDTH[kind] / 2, sec = STREET_SECTION[kind];
    const s0 = setbackOf(i, true), s1 = c.length - setbackOf(i, false);
    if (s1 - s0 < 0.5) return;
    // faixa de pedestre só no asfalto, perto de cruzamento
    const paved = kind === 'rua' || kind === 'avenida';
    const zebra: [number, number] = [
      paved && (adj.get(c.nodes[0])?.length ?? 0) >= 3 ? 1 : 0,
      paved && (adj.get(c.nodes[c.nodes.length - 1])?.length ?? 0) >= 3 ? 1 : 0,
    ];
    // pontos ao longo: os da linha (curvas) e um a cada STEP metros (para assentar no chão)
    const ss = new Set<number>([s0, s1]);
    for (let s = s0 + STEP; s < s1; s += STEP) ss.add(s);
    for (const v of c.cum) if (v > s0 && v < s1) ss.add(v);
    const list = [...ss].sort((a, b) => a - b);
    const offs = [...new Set([-hw, -sec.road, -sec.median, 0, sec.median, sec.road, hw])].sort((a, b) => a - b);
    const piece = RIBBON[kind];
    const len = s1 - s0;
    const base = out.pos.length / 3;
    for (const s of list) {
      // normal média em volta do ponto, para a largura não variar na curva
      const before = pointAt(c, Math.max(0, s - 1)).p, after = pointAt(c, Math.min(c.length, s + 1)).p;
      const l = Math.hypot(after.x - before.x, after.z - before.z) || 1;
      const n = left({ x: (after.x - before.x) / l, z: (after.z - before.z) / l });
      const p = pointAt(c, s).p;
      for (const o of offs) vertex(add(p, n, o), LIFT, [o, s - s0, len, piece], zebra);
    }
    const cols = offs.length;
    for (let r = 0; r < list.length - 1; r++)
      for (let k = 0; k < cols - 1; k++) {
        const v = base + r * cols + k;
        out.idx.push(v, v + cols, v + 1, v + 1, v + cols, v + cols + 1);
      }
  });

  // cruzamentos e pontas soltas
  for (const [id, list] of ends) {
    const J = net.node(id);
    const flat = (p: Pt, piece: number) => vertex(p, LIFT, [0, 0, 0, piece], [0, 0]);
    if (list.length === 1) {
      // retorno: meio círculo de asfalto com calçada em volta
      const e = list[0];
      const n = left(e.d);
      const floor = FLOOR[RANK[e.kind]], side = STREET_SECTION[e.kind].walk ? PIECE.calcada : PIECE.beira;
      const center = flat(J, floor);
      const ring: number[] = [];
      const steps = 12;
      for (let k = 0; k <= steps; k++) {
        const a = (k / steps) * Math.PI;
        const dir = { x: n.x * Math.cos(a) - e.d.x * Math.sin(a), z: n.z * Math.cos(a) - e.d.z * Math.sin(a) };
        ring.push(flat(add(J, dir, e.rw), floor));
      }
      for (let k = 0; k < steps; k++) out.idx.push(center, ring[k + 1], ring[k]);
      const inner: number[] = [], outer: number[] = [];
      for (let k = 0; k <= steps; k++) {
        const a = (k / steps) * Math.PI;
        const dir = { x: n.x * Math.cos(a) - e.d.x * Math.sin(a), z: n.z * Math.cos(a) - e.d.z * Math.sin(a) };
        inner.push(flat(add(J, dir, e.rw), side));
        outer.push(flat(add(J, dir, e.hw), side));
      }
      for (let k = 0; k < steps; k++) out.idx.push(inner[k], inner[k + 1], outer[k], outer[k], inner[k + 1], outer[k + 1]);
      continue;
    }
    // miolo (leque a partir do nó) e esquinas de calçada
    const rim: Pt[] = [];
    const floor = FLOOR[Math.max(...list.map((e) => RANK[e.kind]))];
    for (let k = 0; k < list.length; k++) {
      const a = list[k], b = list[(k + 1) % list.length];
      const La = left(a.d), Lb = left(b.d);
      const aC = add(add(J, a.d, a.setback), La, a.rw), aO = add(add(J, a.d, a.setback), La, a.hw);
      const bC = add(add(J, b.d, b.setback), Lb, -b.rw), bO = add(add(J, b.d, b.setback), Lb, -b.hw);
      rim.push(add(add(J, a.d, a.setback), La, -a.rw), aC);
      const ang = (Math.atan2(cross(a.d, b.d), a.d.x * b.d.x + a.d.z * b.d.z) + 2 * Math.PI) % (2 * Math.PI);
      const convex = ang > 0.05 && ang < Math.PI - 0.05;
      const curbCorner = convex ? meet(add(J, La, a.rw), a.d, add(J, Lb, -b.rw), b.d) : null;
      const outerCorner = convex ? meet(add(J, La, a.hw), a.d, add(J, Lb, -b.hw), b.d) : null;
      const pc = curbCorner ? add(add(J, La, a.rw), a.d, curbCorner.t) : null;
      const po = outerCorner ? add(add(J, La, a.hw), a.d, outerCorner.t) : null;
      const steps = convex ? 10 : 2;
      // meio-fio: curva da ponta de uma rua até a da outra
      const curbAt = (t: number): Pt => {
        if (!pc) return { x: aC.x + (bC.x - aC.x) * t, z: aC.z + (bC.z - aC.z) * t };
        const u = 1 - t;
        return { x: u * u * aC.x + 2 * u * t * pc.x + t * t * bC.x, z: u * u * aC.z + 2 * u * t * pc.z + t * t * bC.z };
      };
      // borda de fora da calçada: até a quina e dali para a outra rua
      const path = po ? [aO, po, bO] : [aO, bO];
      const plen: number[] = [0];
      for (let i = 1; i < path.length; i++) plen.push(plen[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
      const outerAt = (t: number): Pt => {
        const s = t * plen[plen.length - 1];
        let i = 1;
        while (i < path.length - 1 && plen[i] < s) i++;
        const u = (s - plen[i - 1]) / (plen[i] - plen[i - 1] || 1);
        return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * u, z: path[i - 1].z + (path[i].z - path[i - 1].z) * u };
      };
      const inner: number[] = [], outerV: number[] = [];
      const side = STREET_SECTION[a.kind].walk || STREET_SECTION[b.kind].walk ? PIECE.calcada : PIECE.beira;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const c = curbAt(t);
        if (i > 0 && i < steps) rim.push(c);
        inner.push(flat(c, side));
        outerV.push(flat(outerAt(t), side));
      }
      for (let i = 0; i < steps; i++) out.idx.push(inner[i], outerV[i], inner[i + 1], inner[i + 1], outerV[i], outerV[i + 1]);
    }
    const center = flat(J, floor);
    const ids = rim.map((p) => flat(p, floor));
    for (let k = 0; k < ids.length; k++) out.idx.push(center, ids[k], ids[(k + 1) % ids.length]);
  }
  return out;
}
