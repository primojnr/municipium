import { describe, expect, it } from 'vitest';
import { makeGround } from '../data/ground';
import { checkDraft } from './draft';
import { closestOnSegment, smoothPath } from './geometry';
import { occupancy } from './occupancy';
import { generateLots, insidePolygon, LOT_DEPTH, LOT_FRONT, type Lot, MIN_LOT_AREA, MIN_LOT_FRONT } from './lots';
import { Network } from './network';

/** Chão de teste: quadrado de 4 km, plano (ou inclinado para o sul), com água onde a função mandar. */
function flat(opts: { tilt?: number; water?: (x: number, z: number) => boolean } = {}) {
  const n = 201, half = 2000, step = (2 * half) / (n - 1);
  const heights = new Float32Array(n * n), water = new Uint8Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const x = -half + c * step, z = -half + r * step;
      heights[r * n + c] = 100 + (opts.tilt ?? 0) * z;
      water[r * n + c] = opts.water?.(x, z) ? 1 : 0;
    }
  return makeGround({ half, n, step, heights, sea: new Uint8Array(n * n), water });
}

describe('rede de ruas', () => {
  it('duas ruas que se cruzam viram quatro trechos com um nó no meio', () => {
    const net = new Network();
    net.addStreet([{ x: -100, z: 0 }, { x: 100, z: 0 }], 'rua');
    net.addStreet([{ x: 0, z: -100 }, { x: 0, z: 100 }], 'rua');
    expect(net.edges.size).toBe(4);
    const mid = net.nearestNode({ x: 0, z: 0 }, 0.5);
    expect(mid).not.toBeNull();
    expect(net.degree(mid!.id)).toBe(4);
  });

  it('rua que termina em cima de outra faz um entroncamento em T', () => {
    const net = new Network();
    net.addStreet([{ x: -100, z: 0 }, { x: 100, z: 0 }], 'rua');
    net.addStreet([{ x: 20, z: 0.4 }, { x: 20, z: 150 }], 'rua');
    const t = net.nearestNode({ x: 20, z: 0 }, 1);
    expect(t).not.toBeNull();
    expect(net.degree(t!.id)).toBe(3);
  });

  it('demolir a rua que cruzava junta de novo a outra', () => {
    const net = new Network();
    net.addStreet([{ x: -100, z: 0 }, { x: 100, z: 0 }], 'rua');
    const cross = net.addStreet([{ x: 0, z: -100 }, { x: 0, z: 100 }], 'avenida');
    net.removeStreet(cross);
    expect(net.edges.size).toBe(1);
    expect(net.nodes.size).toBe(2);
    expect(net.length()).toBeCloseTo(200, 6);
  });
});

/** Fração da área loteada que cai em dois lotes ao mesmo tempo (amostrada a cada metro). */
function overlap(lots: Lot[]): number {
  const xs = lots.flatMap((l) => l.pts.map((p) => p.x)), zs = lots.flatMap((l) => l.pts.map((p) => p.z));
  let any = 0, twice = 0;
  for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x += 1)
    for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z += 1) {
      const c = lots.filter((l) => insidePolygon({ x: x + 0.5, z: z + 0.5 }, l.pts)).length;
      if (c) any++;
      if (c > 1) twice++;
    }
  return any ? twice / any : 0;
}

/** Nenhum canto de lote dentro da caixa de rua. */
function clearOfStreets(net: Network, lots: Lot[]): boolean {
  return lots.every((l) => l.pts.every((p) => [...net.edges.values()].every((e) => closestOnSegment(p, net.node(e.a), net.node(e.b)).d >= net.width(e) / 2 - 1e-6)));
}

describe('loteamento', () => {
  it('uma rua reta vira lotes de frente e fundo variados, dentro da lei', () => {
    const net = new Network();
    net.addStreet([{ x: -120, z: 0 }, { x: 120, z: 0 }], 'rua');
    const lots = generateLots(net, flat(), 2000);
    expect(lots.length).toBeGreaterThan(2 * Math.floor(240 / LOT_FRONT.max));
    expect(lots.length).toBeLessThanOrEqual(2 * Math.ceil(240 / LOT_FRONT.min));
    expect(lots.every((l) => l.area >= MIN_LOT_AREA && l.front >= MIN_LOT_FRONT && l.depth <= LOT_DEPTH.max + 0.01)).toBe(true);
    // não são todos iguais
    expect(new Set(lots.map((l) => Math.round(l.front))).size).toBeGreaterThan(3);
    expect(new Set(lots.map((l) => Math.round(l.depth))).size).toBeGreaterThan(3);
    // a mesma rua dá sempre os mesmos lotes
    expect(generateLots(net, flat(), 2000).map((l) => l.area)).toEqual(lots.map((l) => l.area));
  });

  it('nenhum lote invade rua nem outro lote, mesmo no cruzamento', () => {
    const net = new Network();
    net.addStreet([{ x: -150, z: 0 }, { x: 150, z: 0 }], 'rua');
    net.addStreet([{ x: 0, z: -150 }, { x: 0, z: 150 }], 'avenida');
    const lots = generateLots(net, flat(), 2000);
    expect(lots.length).toBeGreaterThan(30);
    expect(clearOfStreets(net, lots)).toBe(true);
    expect(overlap(lots)).toBeLessThan(0.01);
  });

  it('entre ruas paralelas próximas, cada uma fica com metade do fundo', () => {
    const net = new Network();
    net.addStreet([{ x: -120, z: 0 }, { x: 120, z: 0 }], 'rua');
    net.addStreet([{ x: -120, z: 52 }, { x: 120, z: 52 }], 'rua');
    const lots = generateLots(net, flat(), 2000);
    const between = lots.filter((l) => l.pts.every((p) => p.z > 0 && p.z < 52));
    expect(between.length).toBeGreaterThan(0);
    expect(Math.max(...between.map((l) => l.depth))).toBeLessThan(21);
    expect(overlap(lots)).toBeLessThan(0.01);
  });

  it('não loteia água nem encosta acima de 30%', () => {
    const net = new Network();
    net.addStreet([{ x: -120, z: 0 }, { x: 120, z: 0 }], 'rua');
    expect(generateLots(net, flat({ water: (_x, z) => z > 0 }), 2000).every((l) => l.pts.every((p) => p.z < 1))).toBe(true);
    expect(generateLots(net, flat({ tilt: 0.4 }), 2000).length).toBe(0);
  });
});

describe('traçado', () => {
  it('mede comprimento e rampa e barra o que não pode', () => {
    const net = new Network();
    const g = flat({ tilt: 0.2 });
    const ok = checkDraft([{ x: 0, z: 0 }, { x: 200, z: 0 }], net, g, 2000);
    expect(ok.length).toBeCloseTo(200, 6);
    expect(ok.blocks).toEqual([]);
    const steep = checkDraft([{ x: 0, z: 0 }, { x: 0, z: 200 }], net, g, 2000);
    expect(steep.maxGrade).toBeCloseTo(0.2, 2);
    expect(steep.warnings.length).toBe(1);
    net.addStreet([{ x: 0, z: 0 }, { x: 200, z: 0 }], 'rua');
    expect(checkDraft([{ x: 500, z: 500 }, { x: 600, z: 500 }], net, g, 2000).blocks).toContain('Precisa sair de uma rua existente');
    expect(checkDraft([{ x: 100, z: 0 }, { x: 100, z: -100 }], net, g, 2000).blocks).toEqual([]);
    // cruzar uma rua no meio do caminho também liga com a rede
    expect(checkDraft([{ x: 50, z: -100 }, { x: 50, z: 100 }], net, g, 2000).blocks).toEqual([]);
  });
});

describe('curvas, ângulos e desenho', () => {
  it('arredonda a quina do traçado sem mexer nas pontas', () => {
    const pts = smoothPath([{ x: 0, z: 0 }, { x: 200, z: 0 }, { x: 200, z: 200 }], 30);
    expect(pts.length).toBeGreaterThan(5);
    expect(pts[0]).toEqual({ x: 0, z: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 200, z: 200 });
    // a quina (200, 0) ficou de fora: o arco passa a uns 12 m dela (R·(√2 − 1))
    const near = Math.min(...pts.map((p) => Math.hypot(p.x - 200, p.z)));
    expect(near).toBeGreaterThan(10);
    expect(near).toBeLessThan(14);
  });

  it('loteia ao longo da curva sem invadir a rua nem outro lote', () => {
    const net = new Network();
    net.addStreet(smoothPath([{ x: -150, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 250 }], 30), 'rua');
    const lots = generateLots(net, flat(), 2000);
    expect(lots.length).toBeGreaterThan(20);
    expect(clearOfStreets(net, lots)).toBe(true);
    expect(overlap(lots)).toBeLessThan(0.01);
  });

  it('não deixa uma rua encontrar outra num ângulo fechado demais', () => {
    const net = new Network();
    net.addStreet([{ x: -200, z: 0 }, { x: 200, z: 0 }], 'rua');
    const g = flat();
    const flatAngle = checkDraft([{ x: 0, z: 0 }, { x: 200, z: 50 }], net, g, 2000);
    expect(flatAngle.blocks.some((b) => b.startsWith('Encontro fechado'))).toBe(true);
    expect(checkDraft([{ x: 0, z: 0 }, { x: 60, z: 150 }], net, g, 2000).blocks).toEqual([]);
    expect(checkDraft([{ x: -100, z: -20 }, { x: 100, z: 20 }], net, g, 2000).blocks.some((b) => b.startsWith('Encontro fechado'))).toBe(true);
  });

  it('tira árvore de onde tem rua ou lote', () => {
    const net = new Network();
    net.addStreet([{ x: -120, z: 0 }, { x: 120, z: 0 }], 'rua');
    const lots = generateLots(net, flat(), 2000);
    const busy = occupancy(net, lots);
    expect(busy(0, 0)).toBe(true);
    expect(busy(0, 20)).toBe(true);
    expect(busy(0, 300)).toBe(false);
  });
});
