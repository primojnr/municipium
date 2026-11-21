// O que a cidade já ocupa no chão: caixa das ruas e lotes. Serve para tirar árvores de onde a
// cidade chegou (e, mais adiante, para saber onde ainda há mata ou campo livre).

import { closestOnSegment, type Pt, SegmentGrid } from './geometry';
import { insidePolygon, type Lot } from './lots';
import type { Network } from './network';

const CELL = 32;

/** Função que diz se um ponto cai em rua (com folga `pad`, em metros) ou dentro de um lote. */
export function occupancy(net: Network, lots: Lot[], pad = 2): (x: number, z: number) => boolean {
  const segs = new SegmentGrid([...net.edges.values()].map((e) => ({ a: net.node(e.a), b: net.node(e.b), r: net.width(e) / 2 + pad })), CELL);
  const lotGrid = new Map<string, Lot[]>();
  for (const l of lots) {
    const xs = l.pts.map((p) => p.x), zs = l.pts.map((p) => p.z);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++)
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
        const k = `${i},${j}`;
        const list = lotGrid.get(k);
        if (list) list.push(l);
        else lotGrid.set(k, [l]);
      }
  }
  return (x, z) => {
    const p: Pt = { x, z };
    for (const s of segs.near(x, z, x, z, 12 + pad)) if (closestOnSegment(p, s.a, s.b).d < s.r) return true;
    for (const l of lotGrid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) if (insidePolygon(p, l.pts)) return true;
    return false;
  };
}
