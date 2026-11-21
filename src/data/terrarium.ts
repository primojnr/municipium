// Relevo real: blocos "Terrarium" do conjunto aberto Terrain Tiles (AWS), que reúne SRTM, GMTED,
// ETOPO1 e outras fontes, inclusive o fundo do mar. Cada pixel guarda a altitude nas cores RGB.

import { LocalFrame, metersPerPixel, worldPixel } from './geo';

export const terrariumUrl = (z: number, x: number, y: number) =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

export const TILE = 256;
const MAX_TILES = 64;

/** Altitude em metros a partir das cores de um pixel Terrarium. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Mosaico de blocos colados, em pixels globais a partir de (originX, originY). */
export interface Mosaic {
  zoom: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  data: Float32Array;
}

export interface TileRange {
  zoom: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Escolhe o zoom cujo pixel tem mais ou menos o tamanho da célula da grade, sem passar de 64 blocos. */
export function planTiles(frame: LocalFrame, half: number, cellMeters: number): TileRange {
  const lat = frame.center.lat;
  let zoom = Math.round(Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180)) / (cellMeters / 1.5)));
  zoom = Math.max(6, Math.min(14, zoom));
  for (;;) {
    const r = rangeAt(frame, half, zoom);
    const count = (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
    if (count <= MAX_TILES || zoom <= 6) return r;
    zoom--;
  }
}

function rangeAt(frame: LocalFrame, half: number, zoom: number): TileRange {
  const b = frame.bounds(half);
  const nw = worldPixel({ lat: b.north, lon: b.west }, zoom);
  const se = worldPixel({ lat: b.south, lon: b.east }, zoom);
  return {
    zoom,
    x0: Math.floor(nw.x / TILE) - 0,
    x1: Math.floor(se.x / TILE),
    y0: Math.floor(nw.y / TILE),
    y1: Math.floor(se.y / TILE),
  };
}

export function emptyMosaic(r: TileRange): Mosaic {
  const width = (r.x1 - r.x0 + 1) * TILE;
  const height = (r.y1 - r.y0 + 1) * TILE;
  return { zoom: r.zoom, originX: r.x0 * TILE, originY: r.y0 * TILE, width, height, data: new Float32Array(width * height) };
}

/** Copia um bloco decodificado (RGBA 256×256) para o mosaico. */
export function putTile(m: Mosaic, tileX: number, tileY: number, rgba: Uint8ClampedArray | Uint8Array): void {
  const ox = tileX * TILE - m.originX;
  const oy = tileY * TILE - m.originY;
  for (let y = 0; y < TILE; y++) {
    const row = (oy + y) * m.width + ox;
    for (let x = 0; x < TILE; x++) {
      const i = (y * TILE + x) * 4;
      m.data[row + x] = decodeTerrarium(rgba[i], rgba[i + 1], rgba[i + 2]);
    }
  }
}

/** Altitude interpolada num ponto em pixels globais. */
export function sampleMosaic(m: Mosaic, px: number, py: number): number {
  const x = Math.min(m.width - 1.001, Math.max(0, px - m.originX - 0.5));
  const y = Math.min(m.height - 1.001, Math.max(0, py - m.originY - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const i = y0 * m.width + x0;
  const a = m.data[i], b = m.data[i + 1], c = m.data[i + m.width], d = m.data[i + m.width + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/**
 * Grade de altitudes N×N cobrindo o quadrado de lado 2·half em volta do centro.
 * Linha 0 é o norte (z = -half), coluna 0 é o oeste (x = -half).
 */
export function sampleGrid(m: Mosaic, frame: LocalFrame, half: number, n: number): Float32Array {
  const out = new Float32Array(n * n);
  const step = (2 * half) / (n - 1);
  for (let row = 0; row < n; row++) {
    const z = -half + row * step;
    for (let col = 0; col < n; col++) {
      const p = worldPixel(frame.toLatLon(-half + col * step, z), m.zoom);
      out[row * n + col] = sampleMosaic(m, p.x, p.y);
    }
  }
  return out;
}

async function decodePng(blob: Blob): Promise<Uint8ClampedArray> {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(TILE, TILE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, TILE, TILE).data;
}

/** Um bloco de relevo (256×256 altitudes, linha 0 ao norte). Zoom máximo do Terrarium: 15. */
export async function fetchElevationTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<Float32Array> {
  const res = await fetch(terrariumUrl(z, x, y), { signal });
  if (!res.ok) throw new Error(`Relevo respondeu ${res.status}`);
  const rgba = await decodePng(await res.blob());
  const out = new Float32Array(TILE * TILE);
  for (let i = 0; i < out.length; i++) out[i] = decodeTerrarium(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return out;
}

export interface ElevationResult {
  heights: Float32Array;
  zoom: number;
  tiles: number;
  failed: number;
  pixelMeters: number;
}

/** Baixa os blocos de relevo e monta a grade de altitudes. */
export async function fetchElevation(
  frame: LocalFrame,
  half: number,
  n: number,
  onProgress?: (done: number, total: number) => void,
): Promise<ElevationResult> {
  const range = planTiles(frame, half, (2 * half) / (n - 1));
  const mosaic = emptyMosaic(range);
  const { tiles, failed } = await fetchTilesInto(range, mosaic, onProgress);
  return {
    heights: sampleGrid(mosaic, frame, half, n),
    zoom: range.zoom,
    tiles,
    failed,
    pixelMeters: metersPerPixel(frame.center.lat, range.zoom),
  };
}

/** Baixa todos os blocos de uma faixa para dentro do mosaico, oito de cada vez. */
export async function fetchTilesInto(
  range: TileRange,
  mosaic: Mosaic,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ tiles: number; failed: number }> {
  const side = 2 ** range.zoom;
  const jobs: Array<[number, number]> = [];
  for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) jobs.push([x, y]);
  const total = jobs.length;
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (;;) {
      if (signal?.aborted) return;
      const job = jobs.shift();
      if (!job) return;
      const [x, y] = job;
      try {
        if (y < 0 || y >= side) throw new Error('fora do mapa');
        // x pode passar da linha de 180°: dá a volta no mundo
        const res = await fetch(terrariumUrl(range.zoom, ((x % side) + side) % side, y), { signal });
        if (!res.ok) throw new Error(String(res.status));
        putTile(mosaic, x, y, await decodePng(await res.blob()));
      } catch {
        failed++;
      }
      done++;
      onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, total) }, worker));
  return { tiles: total, failed };
}
