import { describe, expect, it } from 'vitest';
import { LocalFrame, parseLatLon, worldPixel } from './geo';
import { decodeTerrarium, emptyMosaic, putTile, sampleGrid, sampleMosaic, TILE } from './terrarium';
import { computeStats, judge, slopes } from './stats';

describe('geo', () => {
  it('ida e volta entre lat/lon e o plano local', () => {
    const f = new LocalFrame({ lat: -22.5, lon: -43.18 });
    const p = f.toLatLon(1234, -567);
    const back = f.toLocal(p);
    expect(back.x).toBeCloseTo(1234, 6);
    expect(back.z).toBeCloseTo(-567, 6);
    expect(p.lat).toBeGreaterThan(-22.5); // z negativo é norte
  });

  it('um grau de latitude tem uns 111 km', () => {
    const f = new LocalFrame({ lat: 0, lon: 0 });
    expect(Math.abs(f.toLocal({ lat: 1, lon: 0 }).z)).toBeGreaterThan(110000);
    expect(Math.abs(f.toLocal({ lat: 1, lon: 0 }).z)).toBeLessThan(111500);
  });

  it('pixel global do Web Mercator', () => {
    expect(worldPixel({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
    expect(worldPixel({ lat: 0, lon: 180 }, 1).x).toBeCloseTo(512);
  });

  it('lê coordenadas coladas do mapa', () => {
    expect(parseLatLon('-22.505, -43.178')).toEqual({ lat: -22.505, lon: -43.178 });
    expect(parseLatLon('48.85 2.35')).toEqual({ lat: 48.85, lon: 2.35 });
    expect(parseLatLon('abc')).toBeNull();
    expect(parseLatLon('95, 10')).toBeNull();
  });
});

describe('relevo Terrarium', () => {
  it('decodifica a altitude das cores', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(128, 100, 128)).toBe(100.5);
    expect(decodeTerrarium(127, 156, 0)).toBe(-100);
  });

  it('monta o mosaico e interpola', () => {
    const m = emptyMosaic({ zoom: 10, x0: 5, x1: 5, y0: 7, y1: 7 });
    const rgba = new Uint8Array(TILE * TILE * 4);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const i = (y * TILE + x) * 4;
      rgba[i] = 128; rgba[i + 1] = x; rgba[i + 2] = 0; // altitude = x metros
    }
    putTile(m, 5, 7, rgba);
    expect(sampleMosaic(m, 5 * TILE + 10.5, 7 * TILE + 3.5)).toBeCloseTo(10);
    expect(sampleMosaic(m, 5 * TILE + 11, 7 * TILE + 3.5)).toBeCloseTo(10.5);
  });

  it('a grade sai com o norte na linha 0', () => {
    const f = new LocalFrame({ lat: 10, lon: 10 });
    const zoom = 12;
    const c = worldPixel(f.center, zoom);
    const tx = Math.floor(c.x / TILE), ty = Math.floor(c.y / TILE);
    const m = emptyMosaic({ zoom, x0: tx - 1, x1: tx + 1, y0: ty - 1, y1: ty + 1 });
    for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) m.data[y * m.width + x] = -y; // mais alto ao norte
    const g = sampleGrid(m, f, 3000, 5);
    expect(g[0]).toBeGreaterThan(g[4 * 5]);
  });
});


describe('laudo do terreno', () => {
  it('declividade de um plano inclinado', () => {
    const n = 5, step = 10;
    const h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = c * 3; // 3 m a cada 10 m
    expect(slopes(h, n, step)[2 * n + 2]).toBeCloseTo(0.3);
  });

  it('planície seca e baixa é excelente', () => {
    const n = 21, h = new Float32Array(n * n).fill(50), w = new Uint8Array(n * n);
    w[10 * n + 10] = 1;
    const s = computeStats(h, n, 100, w);
    expect(s.verdict).toBe('excelente');
    expect(s.steep).toBe(0);
  });

  it('cume do Everest é inabitável', () => {
    expect(judge({ minAlt: 6000, maxAlt: 8849, meanAlt: 7200, water: 0, steep: 0.7, flat: 0.03 }).verdict).toBe('inabitavel');
  });
});
