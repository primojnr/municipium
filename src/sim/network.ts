// Rede de ruas: nós (pontas e cruzamentos) e trechos retos entre eles. Cada trecho pertence a uma rua
// traçada pelo jogador. Uma rua nova que cruza outra parte as duas no cruzamento, e a ponta que cai
// em cima de uma rua existente vira um entroncamento.

import { closestOnSegment, dist, type Pt, segmentIntersection } from './geometry';

/** Tipos de via, do mais simples (vila) ao mais pesado (cidade). */
export type StreetKind = 'terra' | 'pedra' | 'rua' | 'avenida';
export const STREET_KINDS: StreetKind[] = ['terra', 'pedra', 'rua', 'avenida'];

/** Caixa da via em metros (pista + calçadas ou acostamento dos dois lados). */
export const STREET_WIDTH: Record<StreetKind, number> = { terra: 10, pedra: 12, rua: 12, avenida: 24 };
export const STREET_NAME: Record<StreetKind, string> = {
  terra: 'Rua de terra',
  pedra: 'Rua de paralelepípedo',
  rua: 'Rua de asfalto',
  avenida: 'Avenida',
};
/**
 * Seção da via (m, do eixo para fora): `road` = meia pista, `median` = meio canteiro,
 * `walk` = se tem calçada (senão, beira de grama e terra).
 * Terra: pista de 8 m e beiradas de 1 m. Paralelepípedo e asfalto: 2 faixas de 3,5 m e calçadas
 * de 2,5 m. Avenida: canteiro de 4 m, 2 faixas de 3,5 m por sentido e calçadas de 3 m.
 */
export const STREET_SECTION: Record<StreetKind, { median: number; road: number; walk: boolean }> = {
  terra: { median: 0, road: 4, walk: false },
  pedra: { median: 0, road: 3.5, walk: true },
  rua: { median: 0, road: 3.5, walk: true },
  avenida: { median: 2, road: 9, walk: true },
};
/** Raio das curvas que arredondam as quinas do traçado (m). */
export const CURVE_RADIUS: Record<StreetKind, number> = { terra: 25, pedra: 30, rua: 30, avenida: 60 };

export interface StreetNode extends Pt {
  id: number;
}
export interface Edge {
  id: number;
  a: number;
  b: number;
  street: number;
}
export interface Street {
  id: number;
  kind: StreetKind;
}

/** Distância (m) abaixo da qual dois pontos são o mesmo nó. */
const SAME = 1;

export class Network {
  readonly nodes = new Map<number, StreetNode>();
  readonly edges = new Map<number, Edge>();
  readonly streets = new Map<number, Street>();
  private next = 1;

  get empty(): boolean {
    return this.edges.size === 0;
  }

  node(id: number): StreetNode {
    return this.nodes.get(id)!;
  }

  width(e: Edge): number {
    return STREET_WIDTH[this.streets.get(e.street)!.kind];
  }

  degree(nodeId: number): number {
    let d = 0;
    for (const e of this.edges.values()) if (e.a === nodeId || e.b === nodeId) d++;
    return d;
  }

  /** Nó mais perto de p, até a distância r. */
  nearestNode(p: Pt, r: number): StreetNode | null {
    let best: StreetNode | null = null, bd = r;
    for (const n of this.nodes.values()) {
      const d = dist(n, p);
      if (d <= bd) {
        best = n;
        bd = d;
      }
    }
    return best;
  }

  /** Ponto mais perto de p sobre algum trecho, até a distância r. */
  nearestOnEdge(p: Pt, r: number): { edge: Edge; point: Pt; d: number } | null {
    let best: { edge: Edge; point: Pt; d: number } | null = null;
    for (const e of this.edges.values()) {
      const c = closestOnSegment(p, this.node(e.a), this.node(e.b));
      if (c.d <= r && (!best || c.d < best.d)) best = { edge: e, point: c.point, d: c.d };
    }
    return best;
  }

  /** Trecho cuja caixa contém p (para apontar a rua debaixo do mouse). */
  edgeAt(p: Pt, extra = 0): Edge | null {
    let best: Edge | null = null, bd = Infinity;
    for (const e of this.edges.values()) {
      const c = closestOnSegment(p, this.node(e.a), this.node(e.b));
      if (c.d <= this.width(e) / 2 + extra && c.d < bd) {
        best = e;
        bd = c.d;
      }
    }
    return best;
  }

  /** O ponto já liga com a rede (cai num nó ou em cima de um trecho)? */
  touches(p: Pt): boolean {
    return !!this.nearestNode(p, SAME) || !!this.nearestOnEdge(p, SAME);
  }

  /** Comprimento total, em metros. */
  length(street?: number): number {
    let s = 0;
    for (const e of this.edges.values()) if (street === undefined || e.street === street) s += dist(this.node(e.a), this.node(e.b));
    return s;
  }

  private addNode(p: Pt): number {
    const id = this.next++;
    this.nodes.set(id, { id, x: p.x, z: p.z });
    return id;
  }

  private addEdge(a: number, b: number, street: number): void {
    if (a === b) return;
    for (const e of this.edges.values()) if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return;
    const id = this.next++;
    this.edges.set(id, { id, a, b, street });
  }

  /** Parte o trecho num ponto dele e devolve o nó novo. */
  private split(e: Edge, p: Pt): number {
    const a = this.node(e.a), b = this.node(e.b);
    if (dist(a, p) < SAME) return a.id;
    if (dist(b, p) < SAME) return b.id;
    const w = this.addNode(p);
    this.edges.delete(e.id);
    this.addEdge(e.a, w, e.street);
    this.addEdge(w, e.b, e.street);
    return w;
  }

  /** Nó para um ponto do traçado: reaproveita nó perto, ou parte o trecho que está embaixo. */
  private resolve(p: Pt): number {
    const n = this.nearestNode(p, SAME);
    if (n) return n.id;
    const on = this.nearestOnEdge(p, SAME);
    if (on) return this.split(on.edge, on.point);
    return this.addNode(p);
  }

  /** Acrescenta uma rua pelo traçado (pontos em ordem). Devolve o número da rua. */
  addStreet(points: Pt[], kind: StreetKind): number {
    const street = this.next++;
    this.streets.set(street, { id: street, kind });
    let u = this.resolve(points[0]);
    for (let k = 1; k < points.length; k++) {
      const v = this.resolve(points[k]);
      const A = this.node(u), B = this.node(v);
      // cruzamentos com o que já existe (inclusive trechos anteriores desta mesma rua)
      const hits: { t: number; e: Edge; point: Pt }[] = [];
      for (const e of this.edges.values()) {
        if (e.a === u || e.b === u || e.a === v || e.b === v) continue;
        const x = segmentIntersection(A, B, this.node(e.a), this.node(e.b));
        if (x) hits.push({ t: x.t, e, point: x.point });
      }
      hits.sort((p, q) => p.t - q.t);
      let from = u;
      for (const h of hits) {
        const w = this.split(h.e, h.point);
        this.addEdge(from, w, street);
        from = w;
      }
      this.addEdge(from, v, street);
      u = v;
    }
    return street;
  }

  /** Tira uma rua inteira; nós soltos somem e trechos partidos por ela voltam a ser um só. */
  removeStreet(id: number): void {
    for (const e of [...this.edges.values()]) if (e.street === id) this.edges.delete(e.id);
    this.streets.delete(id);
    for (const n of [...this.nodes.values()]) {
      const inc = [...this.edges.values()].filter((e) => e.a === n.id || e.b === n.id);
      if (inc.length === 0) {
        this.nodes.delete(n.id);
        continue;
      }
      if (inc.length === 2 && inc[0].street === inc[1].street) {
        const p = this.node(inc[0].a === n.id ? inc[0].b : inc[0].a);
        const q = this.node(inc[1].a === n.id ? inc[1].b : inc[1].a);
        // só junta se os dois trechos estão alinhados (era um trecho só antes do cruzamento)
        if (closestOnSegment(n, p, q).d < 0.05) {
          this.edges.delete(inc[0].id);
          this.edges.delete(inc[1].id);
          this.nodes.delete(n.id);
          this.addEdge(p.id, q.id, inc[0].street);
        }
      }
    }
  }
}
