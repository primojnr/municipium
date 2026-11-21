// Trechos contínuos de rua: da rede de pedacinhos retos (as curvas são muitos pedaços curtos) para
// linhas inteiras entre um cruzamento e outro. Servem ao loteamento ao longo de curvas e ao desenho.

import type { Pt } from './geometry';
import type { Edge, Network } from './network';

export interface Chain {
  /** Nós em ordem, do começo ao fim. */
  nodes: number[];
  /** Trechos da rede que formam a linha. */
  edges: number[];
  pts: Pt[];
  street: number;
  /** Comprimento acumulado em cada ponto. */
  cum: number[];
  length: number;
}

/** Trechos de cada nó. */
export function adjacency(net: Network): Map<number, Edge[]> {
  const adj = new Map<number, Edge[]>();
  for (const e of net.edges.values())
    for (const id of [e.a, e.b]) {
      const l = adj.get(id);
      if (l) l.push(e);
      else adj.set(id, [e]);
    }
  return adj;
}

/** Linhas inteiras de rua: param em cruzamento, em ponta solta e onde muda a rua. */
export function streetChains(net: Network, adj = adjacency(net)): Chain[] {
  const passes = (id: number) => {
    const inc = adj.get(id) ?? [];
    return inc.length === 2 && inc[0].street === inc[1].street;
  };
  const used = new Set<number>();
  const chains: Chain[] = [];
  const walk = (start: number, first: Edge) => {
    const nodes = [start], edges: number[] = [];
    let e = first, at = start;
    for (;;) {
      used.add(e.id);
      edges.push(e.id);
      at = e.a === at ? e.b : e.a;
      nodes.push(at);
      if (!passes(at) || at === start) break;
      const next = adj.get(at)!.find((x) => x.id !== e.id)!;
      if (used.has(next.id)) break;
      e = next;
    }
    const pts = nodes.map((id) => {
      const n = net.node(id);
      return { x: n.x, z: n.z };
    });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    chains.push({ nodes, edges, pts, street: first.street, cum, length: cum[cum.length - 1] });
  };
  for (const [id, inc] of adj) if (!passes(id)) for (const e of inc) if (!used.has(e.id)) walk(id, e);
  // anéis fechados sem cruzamento nenhum
  for (const e of net.edges.values()) if (!used.has(e.id)) walk(e.a, e);
  return chains;
}

/** Ponto e direção a uma distância s ao longo do trecho. */
export function pointAt(c: Chain, s: number): { p: Pt; dir: Pt } {
  const t = Math.max(0, Math.min(c.length, s));
  let i = 1;
  while (i < c.pts.length - 1 && c.cum[i] < t) i++;
  const a = c.pts[i - 1], b = c.pts[i];
  const seg = c.cum[i] - c.cum[i - 1] || 1;
  const u = (t - c.cum[i - 1]) / seg;
  return { p: { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u }, dir: { x: (b.x - a.x) / seg, z: (b.z - a.z) / seg } };
}
