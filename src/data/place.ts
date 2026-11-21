// O lugar em duas camadas: a área inicial (jogável, detalhada) e o horizonte em volta (mais grosso).
// A área jogável começa pequena e vai crescer com o jogo; o horizonte mostra os arredores desde já.
// Relevo: Terrarium. Água (mar, rios, lagos): mapa vetorial do OpenStreetMap. A altitude só
// decide o que é mar quando o mapa não carrega, porque perto da costa ela tem muito ruído.

import { LocalFrame, type LatLon } from './geo';
import { fetchElevation } from './terrarium';
import { fetchVectorTile, rangeForBounds, tilePointToLatLon } from './vectorTiles';
import { computeStats, type TerrainStats } from './stats';

export const GRID = 321;
/** Raio da área jogável no começo do jogo, em metros. */
export const START_RADIUS = 2500;
/** Metade do lado do quadrado do horizonte, em metros (50 km de lado). */
export const HORIZON_HALF = 25000;
/**
 * Até onde a cidade pode crescer, em metros (30 km de diâmetro, o tamanho de um município grande).
 * Proposta inicial; o jogo destrava a área aos poucos, da área inicial até aqui.
 */
export const MAX_RADIUS = 15000;
const MASK = 2048;

export interface Layer {
  /** Metade do lado do quadrado coberto, em metros. */
  half: number;
  n: number;
  step: number;
  /** Altitudes em metros, linha 0 ao norte, coluna 0 a oeste. */
  heights: Float32Array;
  /** 1 onde a água está no nível do mar: ali a malha fica chapada em zero. */
  sea: Uint8Array;
  /** 1 onde é água de qualquer tipo: mar, rio ou lago. */
  water: Uint8Array;
  /** Máscara da água (branco = água), norte no topo. */
  waterMask: HTMLCanvasElement;
  /** De onde veio a água: ainda só do relevo, do mapa do OpenStreetMap, ou o mapa falhou. */
  waterSource: 'relevo' | 'osm' | 'falhou';
  /** Cobertura do solo pelo OpenStreetMap (norte no topo): vermelho = mata, verde = campo, azul = rocha ou areia. */
  cover: HTMLCanvasElement | null;
  /** Lavouras: cada roça com a sua cor (transparente = não é lavoura). */
  fields: HTMLCanvasElement | null;
  /** Sentido da correnteza: vermelho e verde = direção (x leste, z sul), azul = tem rio. */
  rivers: HTMLCanvasElement | null;
  zoom: number;
  failed: number;
  tiles: number;
}

/**
 * Mar pelo relevo (só para o caso de o mapa não carregar): pontos com altitude ≤ 0 ligados à borda,
 * mais buracos fechados com mais de 10 m de fundo. Baixadas rasas isoladas continuam terra.
 */
export function floodSea(h: Float32Array, n: number): Uint8Array {
  const sea = new Uint8Array(n * n);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!sea[i] && h[i] <= 0) {
      sea[i] = 1;
      stack.push(i);
    }
  };
  for (let k = 0; k < n; k++) {
    push(k);
    push((n - 1) * n + k);
    push(k * n);
    push(k * n + n - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const r = Math.floor(i / n), c = i % n;
    if (r > 0) push(i - n);
    if (r < n - 1) push(i + n);
    if (c > 0) push(i - 1);
    if (c < n - 1) push(i + 1);
  }
  const seen = new Uint8Array(n * n);
  for (let s = 0; s < n * n; s++) {
    if (sea[s] || seen[s] || h[s] > 0) continue;
    const comp: number[] = [];
    let min = 0;
    const q = [s];
    seen[s] = 1;
    while (q.length) {
      const i = q.pop()!;
      comp.push(i);
      min = Math.min(min, h[i]);
      const r = Math.floor(i / n), c = i % n;
      for (const j of [r > 0 ? i - n : -1, r < n - 1 ? i + n : -1, c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1]) {
        if (j >= 0 && !seen[j] && !sea[j] && h[j] <= 0) {
          seen[j] = 1;
          q.push(j);
        }
      }
    }
    if (min < -10) for (const i of comp) sea[i] = 1;
  }
  return sea;
}

function blankMask(fill: string | null = '#000'): { mask: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const mask = document.createElement('canvas');
  mask.width = mask.height = MASK;
  const ctx = mask.getContext('2d', { willReadFrequently: true })!;
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, MASK, MASK);
  }
  return { mask, ctx };
}

/** Canal da cobertura do solo para cada classe do OpenStreetMap (esquema OpenMapTiles). */
function coverColor(cls: string, sub: string): string | null {
  if (cls === 'wood' || sub === 'orchard') return '#ff0000';
  if (cls === 'rock' || cls === 'sand' || cls === 'ice') return '#0000ff';
  if (cls === 'grass' || cls === 'wetland') return '#00ff00';
  return null;
}

/** Cores de roça: trigo maduro, pasto plantado, soja, terra arada, milho, cana. */
const CROPS = ['#c9b46a', '#93ad55', '#7c9a45', '#a68a62', '#b7a95a', '#86a24c', '#bfa36e'];

/** Número estável de uma feição (o mesmo nos blocos vizinhos), para a roça não mudar de cor na emenda. */
function featureHash(id: number | undefined, i: number): number {
  let h = Math.imul((id ?? i) | 0, 2654435761);
  h ^= h >>> 15;
  return Math.abs(h);
}

interface TileFeature {
  extent: number;
  loadGeometry(): { x: number; y: number }[][];
}

/** Máscara com o mar do relevo, ampliado e suavizado a partir da grade. */
function seaMask(n: number, sea: Uint8Array): HTMLCanvasElement {
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const sctx = small.getContext('2d')!;
  const img = sctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = sea[i] ? 255 : 0;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);
  const { mask, ctx } = blankMask();
  // cada ponto da grade fica no centro do seu pixel ampliado: a grade vai de borda a borda
  const cell = MASK / (n - 1);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, -cell / 2, -cell / 2, cell * n, cell * n);
  return mask;
}

/** Água da grade a partir da máscara. */
function maskToGrid(mask: HTMLCanvasElement, n: number): Uint8Array {
  const px = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, MASK, MASK).data;
  const water = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    const my = Math.min(MASK - 1, Math.floor((r / (n - 1)) * MASK));
    for (let c = 0; c < n; c++) {
      const mx = Math.min(MASK - 1, Math.floor((c / (n - 1)) * MASK));
      water[r * n + c] = px[(my * MASK + mx) * 4] > 127 ? 1 : 0;
    }
  }
  return water;
}

/** Relevo de uma camada, com o mar provisório tirado da altitude. */
export async function loadRelief(center: LatLon, half: number, onProgress?: (d: number, t: number) => void): Promise<Layer> {
  const n = GRID;
  const elev = await fetchElevation(new LocalFrame(center), half, n, onProgress);
  if (elev.failed === elev.tiles) throw new Error('O relevo não carregou. Verifique a conexão.');
  const sea = floodSea(elev.heights, n);
  const waterMask = seaMask(n, sea);
  return {
    half, n, step: (2 * half) / (n - 1),
    heights: elev.heights, sea, water: maskToGrid(waterMask, n), waterMask, waterSource: 'relevo',
    cover: null, fields: null, rivers: null,
    zoom: elev.zoom, failed: elev.failed, tiles: elev.tiles,
  };
}

/** Largura de rios e córregos em metros, pela classe do OpenStreetMap. */
const WATERWAY_WIDTH: Record<string, number> = { river: 25, canal: 12, stream: 4, drain: 2, ditch: 2 };

/**
 * Água do mapa vetorial do OpenStreetMap: mar, lagos e rios largos como áreas; rios e córregos
 * como linhas. Zoom 14 na área detalhada (traz os córregos), zoom 11 no horizonte.
 */
export async function addWater(layer: Layer, center: LatLon, zoom: number, signal?: AbortSignal): Promise<Layer> {
  const frame = new LocalFrame(center);
  const range = rangeForBounds(frame.bounds(layer.half), zoom);
  const jobs: Array<[number, number]> = [];
  for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) jobs.push([x, y]);
  const tiles = await Promise.all(
    jobs.map(([x, y]) => fetchVectorTile(zoom, x, y, signal).then((t) => ({ x, y, t }), () => ({ x, y, t: undefined }))),
  );
  if (tiles.every((t) => t.t === undefined)) throw new Error('O mapa do OpenStreetMap não carregou.');

  const { mask, ctx } = blankMask();
  const cover = blankMask().mask, fields = blankMask(null).mask, rivers = blankMask(null).mask;
  const cctx = cover.getContext('2d')!, fctx = fields.getContext('2d')!, rctx = rivers.getContext('2d')!;
  // cada classe no seu canal: somar não apaga a outra onde as duas se sobrepõem
  cctx.globalCompositeOperation = 'lighter';
  rctx.lineCap = rctx.lineJoin = 'round';
  const k = MASK / (2 * layer.half);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const { x, y, t } of tiles) {
    if (!t) continue;
    const toPx = (px: number, py: number, extent: number) => {
      const l = frame.toLocal(tilePointToLatLon(zoom, x, y, px, py, extent));
      return [(l.x + layer.half) * k, (l.z + layer.half) * k] as const;
    };
    const fillPolygon = (c: CanvasRenderingContext2D, f: TileFeature) => {
      c.beginPath();
      for (const ring of f.loadGeometry()) {
        ring.forEach((p, j) => {
          const [X, Y] = toPx(p.x, p.y, f.extent);
          if (j === 0) c.moveTo(X, Y);
          else c.lineTo(X, Y);
        });
        c.closePath();
      }
      c.fill('evenodd');
    };
    const land = t.layers.landcover;
    for (let i = 0; land && i < land.length; i++) {
      const f = land.feature(i);
      if (f.type !== 3) continue;
      const cls = String(f.properties.class ?? ''), sub = String(f.properties.subclass ?? '');
      if (cls === 'farmland' && sub !== 'orchard') {
        fctx.fillStyle = CROPS[featureHash(f.id, i) % CROPS.length];
        fillPolygon(fctx, f);
        continue;
      }
      const c = coverColor(cls, sub);
      if (!c) continue;
      cctx.fillStyle = c;
      fillPolygon(cctx, f);
    }
    const water = t.layers.water;
    for (let i = 0; water && i < water.length; i++) {
      const f = water.feature(i);
      if (f.type === 3) fillPolygon(ctx, f);
    }
    const ways = t.layers.waterway;
    for (let i = 0; ways && i < ways.length; i++) {
      const f = ways.feature(i);
      if (f.type !== 2) continue;
      const w = WATERWAY_WIDTH[String(f.properties.class)] ?? 3;
      ctx.lineWidth = Math.max(1.2, w * k);
      ctx.beginPath();
      for (const line of f.loadGeometry()) {
        line.forEach((p, j) => {
          const [X, Y] = toPx(p.x, p.y, f.extent);
          if (j === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        });
      }
      ctx.stroke();
      // correnteza: o OpenStreetMap desenha rios no sentido em que a água corre; a faixa é larga
      // para cobrir o leito inteiro (o desenho só vale onde a máscara diz que é água)
      rctx.lineWidth = Math.max(3, Math.max(w * 6, w >= 20 ? 160 : 40) * k);
      for (const line of f.loadGeometry()) {
        for (let j = 1; j < line.length; j++) {
          const [X0, Y0] = toPx(line[j - 1].x, line[j - 1].y, f.extent);
          const [X1, Y1] = toPx(line[j].x, line[j].y, f.extent);
          const len = Math.hypot(X1 - X0, Y1 - Y0);
          if (len < 1e-6) continue;
          const dx = (X1 - X0) / len, dz = (Y1 - Y0) / len;
          rctx.strokeStyle = `rgb(${Math.round(127.5 + 127.5 * dx)},${Math.round(127.5 + 127.5 * dz)},255)`;
          rctx.beginPath();
          rctx.moveTo(X0, Y0);
          rctx.lineTo(X1, Y1);
          rctx.stroke();
        }
      }
    }
  }
  const water = maskToGrid(mask, layer.n);
  // terra firme mais de 10 m abaixo do mar é falha do dado de relevo (perto da costa ele mistura
  // fundo do mar com chão): vira nível do mar
  const heights = layer.heights.slice();
  for (let i = 0; i < heights.length; i++) if (!water[i] && heights[i] < -10) heights[i] = 0;
  // água em terreno baixo fica chapada no nível do mar; lago de serra mantém a altitude do relevo
  const sea = new Uint8Array(water.length);
  for (let i = 0; i < water.length; i++) sea[i] = water[i] && heights[i] <= 5 ? 1 : 0;
  return { ...layer, heights, water, sea, waterMask: mask, waterSource: 'osm', cover, fields, rivers };
}

/** Leitura do terreno dentro do círculo inscrito na camada. */
export const readLayer = (l: Layer, radius?: number): TerrainStats => computeStats(l.heights, l.n, l.step, l.water, radius);

/** Altitude mínima e máxima da terra firme, para as cores e as curvas de nível. */
export function landRange(l: Layer): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < l.heights.length; i++) {
    if (l.water[i]) continue;
    min = Math.min(min, l.heights[i]);
    max = Math.max(max, l.heights[i]);
  }
  return Number.isFinite(min) ? { min: Math.max(0, min), max } : { min: 0, max: 1 };
}
