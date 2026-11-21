// Geometria plana em metros (x leste, z sul), usada pelas ruas e pelos lotes.

export interface Pt {
  x: number;
  z: number;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });

/** Ponto do segmento ab mais perto de p, com o parâmetro t em 0..1. */
export function closestOnSegment(p: Pt, a: Pt, b: Pt): { point: Pt; t: number; d: number } {
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
  const point = { x: a.x + dx * t, z: a.z + dz * t };
  return { point, t, d: dist(p, point) };
}

/** Cruzamento próprio de dois segmentos (fora das pontas): parâmetros t (em ab) e u (em cd). */
export function segmentIntersection(a: Pt, b: Pt, c: Pt, d: Pt, eps = 1e-9): { t: number; u: number; point: Pt } | null {
  const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < eps) return null;
  const qx = c.x - a.x, qz = c.z - a.z;
  const t = (qx * sz - qz * sx) / den;
  const u = (qx * rz - qz * rx) / den;
  if (t <= eps || t >= 1 - eps || u <= eps || u >= 1 - eps) return null;
  return { t, u, point: { x: a.x + rx * t, z: a.z + rz * t } };
}

/** Ponto dentro de um polígono convexo (vértices em qualquer sentido). */
export function insideConvex(p: Pt, poly: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const cr = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
    if (Math.abs(cr) < 1e-12) continue;
    const s = Math.sign(cr);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Distância entre um segmento e um polígono convexo (0 se encostam ou se cruzam). */
export function segmentPolygonDistance(a: Pt, b: Pt, poly: Pt[]): number {
  if (insideConvex(a, poly) || insideConvex(b, poly)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    if (segmentIntersection(a, b, p, q, 0)) return 0;
    best = Math.min(best, closestOnSegment(p, a, b).d, closestOnSegment(a, p, q).d, closestOnSegment(b, p, q).d);
  }
  return best;
}

/** Dois polígonos convexos se sobrepõem (teste dos eixos separadores), com folga para encostar. */
export function convexOverlap(p: Pt[], q: Pt[], slack = 0.05): boolean {
  for (const poly of [p, q]) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const nx = -(b.z - a.z), nz = b.x - a.x;
      const len = Math.hypot(nx, nz) || 1;
      let pMin = Infinity, pMax = -Infinity, qMin = Infinity, qMax = -Infinity;
      for (const v of p) {
        const s = (v.x * nx + v.z * nz) / len;
        pMin = Math.min(pMin, s);
        pMax = Math.max(pMax, s);
      }
      for (const v of q) {
        const s = (v.x * nx + v.z * nz) / len;
        qMin = Math.min(qMin, s);
        qMax = Math.max(qMax, s);
      }
      if (pMax <= qMin + slack || qMax <= pMin + slack) return false;
    }
  }
  return true;
}

export function polygonArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a.x * b.z - b.x * a.z;
  }
  return Math.abs(s) / 2;
}

/**
 * Caminho com as quinas arredondadas: em cada ponto intermediário entra um arco de raio `radius`
 * (menor se os trechos forem curtos). As pontas ficam onde estão. Pontos a cada `step` metros no arco.
 */
export function smoothPath(pts: Pt[], radius: number, step = 4): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = dist(a, b), l2 = dist(b, c);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const u1 = { x: (b.x - a.x) / l1, z: (b.z - a.z) / l1 }, u2 = { x: (c.x - b.x) / l2, z: (c.z - b.z) / l2 };
    const theta = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.z * u2.z)));
    if (theta < 0.02 || theta > Math.PI - 0.02) {
      out.push(b);
      continue;
    }
    // cada trecho do meio divide o comprimento entre as duas quinas; o primeiro e o último dão quase tudo
    const avail1 = i === 1 ? l1 * 0.9 : l1 / 2, avail2 = i === pts.length - 2 ? l2 * 0.9 : l2 / 2;
    const tan = Math.tan(theta / 2);
    const t = Math.min(radius * tan, avail1, avail2);
    const R = t / tan;
    const s = Math.sign(u1.x * u2.z - u1.z * u2.x);
    const t1 = { x: b.x - u1.x * t, z: b.z - u1.z * t };
    const cx = t1.x - u1.z * s * R, cz = t1.z + u1.x * s * R;
    const a0 = Math.atan2(t1.z - cz, t1.x - cx);
    const steps = Math.max(2, Math.ceil((R * theta) / step));
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + (s * theta * k) / steps;
      out.push({ x: cx + R * Math.cos(ang), z: cz + R * Math.sin(ang) });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Ângulo agudo entre duas direções (0 a 90°), em graus. */
export function crossingAngle(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const ux = b.x - a.x, uz = b.z - a.z, vx = d.x - c.x, vz = d.z - c.z;
  const cos = Math.abs(ux * vx + uz * vz) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1);
  return (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
}

/** Índice espacial de segmentos numa grade, para não comparar com a rede inteira. */
export class SegmentGrid<T extends { a: Pt; b: Pt }> {
  private readonly cells = new Map<string, T[]>();
  constructor(items: T[], private readonly cell = 32) {
    for (const it of items) {
      for (const k of this.keys(Math.min(it.a.x, it.b.x), Math.min(it.a.z, it.b.z), Math.max(it.a.x, it.b.x), Math.max(it.a.z, it.b.z))) {
        const l = this.cells.get(k);
        if (l) l.push(it);
        else this.cells.set(k, [it]);
      }
    }
  }
  private keys(x0: number, z0: number, x1: number, z1: number): string[] {
    const out: string[] = [];
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) out.push(`${i},${j}`);
    return out;
  }
  /** Segmentos que podem estar a até `pad` metros da caixa. */
  near(x0: number, z0: number, x1: number, z1: number, pad = 0): Set<T> {
    const out = new Set<T>();
    for (const k of this.keys(x0 - pad, z0 - pad, x1 + pad, z1 + pad)) for (const it of this.cells.get(k) ?? []) out.add(it);
    return out;
  }
}
