// O chão da área detalhada como função: altura, declividade e água em qualquer ponto (x, z) em metros.
// A altura segue exatamente os triângulos da malha desenhada, para ruas e lotes assentarem no terreno.

import type { Layer } from './place';
import { slopes } from './stats';

export type GroundLayer = Pick<Layer, 'half' | 'n' | 'step' | 'heights' | 'sea' | 'water'>;

export interface Ground {
  /** Metade do lado do quadrado coberto. */
  readonly half: number;
  heightAt(x: number, z: number): number;
  /** Declividade (desnível ÷ distância) no ponto da grade mais próximo. */
  slopeAt(x: number, z: number): number;
  waterAt(x: number, z: number): boolean;
}

export function makeGround(l: GroundLayer): Ground {
  const n = l.n;
  // as mesmas alturas da malha: mar chapado em zero, nada abaixo de −10 m
  const h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) h[i] = l.sea[i] ? 0 : Math.max(l.heights[i], -10);
  const sl = slopes(h, n, l.step);
  const cell = (x: number, z: number) => {
    const c = Math.round((x + l.half) / l.step), r = Math.round((z + l.half) / l.step);
    return Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, c));
  };
  return {
    half: l.half,
    heightAt(x, z) {
      const fx = Math.min(n - 1 - 1e-6, Math.max(0, (x + l.half) / l.step));
      const fz = Math.min(n - 1 - 1e-6, Math.max(0, (z + l.half) / l.step));
      const c = Math.floor(fx), r = Math.floor(fz);
      const u = fx - c, v = fz - r;
      const a = h[r * n + c], b = h[(r + 1) * n + c], cc = h[(r + 1) * n + c + 1], d = h[r * n + c + 1];
      // triângulos da PlaneGeometry: (a, b, d) e (b, c, d)
      return u + v <= 1 ? a + (d - a) * u + (b - a) * v : cc + (b - cc) * (1 - u) + (d - cc) * (1 - v);
    },
    slopeAt: (x, z) => sl[cell(x, z)],
    waterAt: (x, z) => l.water[cell(x, z)] === 1,
  };
}
