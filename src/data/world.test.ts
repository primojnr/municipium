import { describe, expect, it } from 'vitest';
import { floodSea } from './place';
import { pickNames } from './geocode';
import { labelName, rangeForBounds, tilePointToLatLon } from './vectorTiles';
import { worldPixel } from './geo';

describe('mar pelo relevo (reserva quando o mapa falha)', () => {
  it('só é mar o que está abaixo de zero e ligado à borda', () => {
    const n = 5;
    // coluna 0 é mar aberto; o ponto (2,3) é uma baixada isolada no meio da terra
    const h = new Float32Array(n * n).fill(10);
    for (let r = 0; r < n; r++) h[r * n] = -20;
    h[2 * n + 1] = -1; // braço de mar ligado à costa
    h[2 * n + 3] = -2; // baixada isolada
    const sea = floodSea(h, n);
    expect(sea[0]).toBe(1);
    expect(sea[2 * n + 1]).toBe(1);
    expect(sea[2 * n + 3]).toBe(0);
    expect(sea[2 * n + 2]).toBe(0);
  });

  it('buraco fechado e fundo vira água; raso continua terra', () => {
    const n = 7;
    const h = new Float32Array(n * n).fill(10);
    h[2 * n + 2] = -800; // falha do dado ou lagoa funda
    h[4 * n + 4] = -3; // mangue
    const sea = floodSea(h, n);
    expect(sea[2 * n + 2]).toBe(1);
    expect(sea[4 * n + 4]).toBe(0);
  });
});

describe('mapa vetorial', () => {
  it('o canto de um bloco volta para a latitude/longitude certa', () => {
    const z = 10;
    const p = { lat: -22.5, lon: -43.2 };
    const w = worldPixel(p, z);
    const x = Math.floor(w.x / 256), y = Math.floor(w.y / 256);
    const back = tilePointToLatLon(z, x, y, (w.x / 256 - x) * 4096, (w.y / 256 - y) * 4096, 4096);
    expect(back.lat).toBeCloseTo(p.lat, 6);
    expect(back.lon).toBeCloseTo(p.lon, 6);
  });

  it('os blocos cobrem a caixa pedida', () => {
    const r = rangeForBounds({ south: -22.6, west: -43.3, north: -22.4, east: -43.1 }, 12);
    expect(r.x1).toBeGreaterThanOrEqual(r.x0);
    expect(r.y1).toBeGreaterThanOrEqual(r.y0); // y cresce para o sul
    expect((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1)).toBeLessThan(16);
  });

  it('prefere o nome em português', () => {
    expect(labelName({ name: 'London', 'name:pt': 'Londres' })).toBe('Londres');
    expect(labelName({ name: 'Petrópolis' })).toBe('Petrópolis');
    expect(labelName({})).toBeNull();
  });
});

describe('nomes', () => {
  it('pega cidade, estado e país da resposta do Nominatim', () => {
    expect(pickNames({ address: { town: 'Petrópolis', state: 'Rio de Janeiro', country: 'Brasil' } })).toEqual({
      name: 'Petrópolis',
      region: 'Rio de Janeiro, Brasil',
    });
    expect(pickNames({})).toEqual({ name: null, region: null });
  });
});
