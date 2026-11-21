import { describe, expect, it } from 'vitest';
import { makeGround } from '../data/ground';
import { Network } from '../sim/network';
import { buildStreets } from './streetGeometry';

const n = 101, half = 1000, step = (2 * half) / (n - 1);
const ground = makeGround({ half, n, step, heights: new Float32Array(n * n).fill(50), sea: new Uint8Array(n * n), water: new Uint8Array(n * n) });

describe('desenho das ruas', () => {
  it('desenha cruzamento, entroncamento e retorno sem buraco nem número inválido', () => {
    const net = new Network();
    net.addStreet([{ x: -150, z: 0 }, { x: 150, z: 0 }], 'avenida');
    net.addStreet([{ x: 0, z: -150 }, { x: 0, z: 150 }], 'rua');
    net.addStreet([{ x: 80, z: 0 }, { x: 80, z: 120 }], 'rua');
    const b = buildStreets(net, ground);
    const count = b.pos.length / 3;
    expect(count).toBeGreaterThan(100);
    expect(b.idx.length % 3).toBe(0);
    expect(b.idx.every((i) => i >= 0 && i < count)).toBe(true);
    expect([...b.pos, ...b.nor, ...b.sec, ...b.zebra].every(Number.isFinite)).toBe(true);
    expect(b.sec.length / 4).toBe(count);
  });
});
