// Pinta um bloco do globo no estilo de prancha: relevo sombreado no papel e, por cima, o mapa do
// OpenStreetMap (água, mata, área urbana, ruas, prédios, fronteiras e nomes) em traço de arquiteto.

import type { VectorTile, VectorTileFeature } from '@mapbox/vector-tile';
import { labelName } from '../data/vectorTiles';

/** Lado do bloco pintado, em pixels. */
export const TILE_PX = 512;
/** Escala de traço e letra: o bloco aparece na tela com uns 300 a 450 px. */
const K = TILE_PX / 330;
const EARTH = 6371000;
/** Classes de uso do solo que formam a mancha urbana. */
const URBAN = ['residential', 'commercial', 'industrial', 'retail', 'suburb', 'neighbourhood', 'quarter'];

const C = {
  water: '#b5d4de',
  coast: 'rgba(62, 120, 138, 0.85)',
  river: '#7fb0c0',
  wood: 'rgba(104, 140, 84, 0.17)',
  park: 'rgba(120, 160, 95, 0.13)',
  urban: 'rgba(150, 138, 120, 0.13)',
  road: 'rgba(60, 66, 63, ',
  border: 'rgba(90, 60, 60, 0.55)',
  ink: '#1e2624',
  muted: '#55615d',
  waterText: '#3a7183',
  halo: 'rgba(246, 247, 243, 0.92)',
};

export interface TileInput {
  z: number;
  x: number;
  y: number;
  /** Altitudes 256×256 deste bloco, ou null se o relevo falhou. */
  elev: Float32Array | null;
  /** Bloco vetorial e o zoom/posição dele (pode ser o pai, quando o zoom passa de 14). */
  vt: { tile: VectorTile; z: number; x: number; y: number } | null;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Relevo 256×256: papel tingido pela altitude e sombreado de noroeste. Sem mapa, o mar vem da altitude. */
function paintRelief(input: TileInput, waterFromElev: boolean): HTMLCanvasElement {
  const N = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const d = img.data;
  const e = input.elev;
  const world = 2 ** input.z * N;
  const lx = -0.55, ly = 0.75, lz = -0.35, ll = Math.hypot(lx, ly, lz);
  for (let j = 0; j < N; j++) {
    const yn = (input.y * N + j + 0.5) / world;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * yn)));
    const pm = (2 * Math.PI * EARTH * Math.cos(lat)) / world;
    // quando cada pixel cobre quilômetros o sombreado precisa de força, senão some
    const boost = Math.min(30, Math.max(1, Math.sqrt(pm) / 4));
    const up = Math.max(0, j - 1), dn = Math.min(N - 1, j + 1);
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const o = k * 4;
      let r = 0.93, g = 0.945, b = 0.92;
      const h = e ? e[k] : 100;
      if (e && waterFromElev && h <= 0) {
        r = 0.71; g = 0.83; b = 0.87;
      } else if (e) {
        const l = Math.max(e[j * N + Math.max(0, i - 1)], 0), rr = Math.max(e[j * N + Math.min(N - 1, i + 1)], 0);
        const u = Math.max(e[up * N + i], 0), dd = Math.max(e[dn * N + i], 0);
        const dx = ((rr - l) / (2 * pm)) * boost, dz = ((dd - u) / (2 * pm)) * boost;
        const nl = Math.hypot(dx, 1, dz);
        const sh = Math.max(0, (-dx * lx + ly - dz * lz) / (nl * ll));
        const t1 = smooth(0, 1800, h), t2 = smooth(1800, 4500, h);
        r = mix(mix(0.885, 0.95, t1), 0.985, t2);
        g = mix(mix(0.93, 0.945, t1), 0.98, t2);
        b = mix(mix(0.86, 0.915, t1), 0.975, t2);
        const s = 0.8 + 0.25 * sh;
        r *= s; g *= s; b *= s;
      }
      d[o] = Math.min(255, r * 255);
      d[o + 1] = Math.min(255, g * 255);
      d[o + 2] = Math.min(255, b * 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

type Pt = { x: number; y: number };

export function paintTile(input: TileInput): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(paintRelief(input, !input.vt), 0, 0, TILE_PX, TILE_PX);
  if (!input.vt) return canvas;

  const { tile, z: vz, x: vx, y: vy } = input.vt;
  const scale = 2 ** (input.z - vz);
  const ox = input.x - vx * scale, oy = input.y - vy * scale;
  const z = input.z;
  const project = (p: Pt, extent: number): [number, number] => [
    ((p.x / extent) * scale - ox) * TILE_PX,
    ((p.y / extent) * scale - oy) * TILE_PX,
  ];
  const path = (f: VectorTileFeature, close: boolean) => {
    ctx.beginPath();
    for (const ring of f.loadGeometry()) {
      ring.forEach((p, j) => {
        const [X, Y] = project(p, f.extent);
        if (j === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      });
      if (close) ctx.closePath();
    }
  };
  const each = (layer: string, fn: (f: VectorTileFeature) => void) => {
    const l = tile.layers[layer];
    for (let i = 0; l && i < l.length; i++) fn(l.feature(i));
  };
  ctx.lineCap = ctx.lineJoin = 'round';

  // cobertura do solo: mata e parques chapados, área urbana em cinza quente
  each('landcover', (f) => {
    if (f.type !== 3) return;
    const cls = String(f.properties.class);
    if (cls !== 'wood' && cls !== 'forest') return;
    ctx.fillStyle = C.wood;
    path(f, true);
    ctx.fill('evenodd');
  });
  each('park', (f) => {
    if (f.type !== 3) return;
    ctx.fillStyle = C.park;
    path(f, true);
    ctx.fill('evenodd');
  });
  if (z >= 8) {
    each('landuse', (f) => {
      if (f.type !== 3) return;
      const cls = String(f.properties.class);
      if (!URBAN.includes(cls)) return;
      ctx.fillStyle = C.urban;
      path(f, true);
      ctx.fill('evenodd');
    });
  }

  // água: mar, lagos e rios largos como área; costa em tinta
  each('water', (f) => {
    if (f.type !== 3) return;
    ctx.fillStyle = C.water;
    path(f, true);
    ctx.fill('evenodd');
    ctx.strokeStyle = C.coast;
    ctx.lineWidth = 0.7 * K;
    ctx.stroke();
  });
  each('waterway', (f) => {
    if (f.type !== 2) return;
    const cls = String(f.properties.class);
    const major = cls === 'river' || cls === 'canal';
    if (!major && z < 12) return;
    ctx.strokeStyle = C.river;
    ctx.lineWidth = (major ? Math.min(3, 0.9 + (z - 8) * 0.25) : 0.6) * K;
    path(f, false);
    ctx.stroke();
  });

  // Estradas, não ruas: o globo é para escolher o lugar, não para ler a cidade que já existe.
  // Estradas comuns e principais somem dentro da mancha urbana; rodovias atravessam tudo.
  const roads = document.createElement('canvas');
  roads.width = roads.height = TILE_PX;
  const rctx = roads.getContext('2d')!;
  rctx.lineCap = rctx.lineJoin = 'round';
  const roadPath = (f: VectorTileFeature) => {
    rctx.beginPath();
    for (const line of f.loadGeometry()) {
      line.forEach((p, j) => {
        const [X, Y] = project(p, f.extent);
        if (j === 0) rctx.moveTo(X, Y);
        else rctx.lineTo(X, Y);
      });
    }
  };
  const roadClasses: Array<{ classes: string[]; minZ: number; w: number; a: number }> = [
    { classes: ['secondary'], minZ: 8, w: 0.7, a: 0.4 },
    { classes: ['primary'], minZ: 6, w: 0.95, a: 0.5 },
  ];
  for (const r of roadClasses) {
    if (z < r.minZ) continue;
    rctx.strokeStyle = `${C.road}${r.a})`;
    rctx.lineWidth = r.w * K;
    each('transportation', (f) => {
      if (f.type !== 2 || !r.classes.includes(String(f.properties.class))) return;
      roadPath(f);
      rctx.stroke();
    });
  }
  rctx.globalCompositeOperation = 'destination-out';
  rctx.fillStyle = '#000';
  each('landuse', (f) => {
    if (f.type !== 3 || !URBAN.includes(String(f.properties.class))) return;
    rctx.beginPath();
    for (const ring of f.loadGeometry()) {
      ring.forEach((p, j) => {
        const [X, Y] = project(p, f.extent);
        if (j === 0) rctx.moveTo(X, Y);
        else rctx.lineTo(X, Y);
      });
      rctx.closePath();
    }
    rctx.fill('evenodd');
  });
  ctx.drawImage(roads, 0, 0);
  if (z >= 5) {
    ctx.strokeStyle = `${C.road}0.6)`;
    ctx.lineWidth = 1.2 * K;
    each('transportation', (f) => {
      if (f.type !== 2 || !['motorway', 'trunk'].includes(String(f.properties.class))) return;
      path(f, false);
      ctx.stroke();
    });
  }

  // fronteiras de país e de estado, tracejadas
  if (z >= 4) each('boundary', (f) => {
    if (f.type !== 2 || f.properties.maritime === 1) return;
    const level = Number(f.properties.admin_level);
    if (level === 2) {
      ctx.setLineDash([4 * K, 2.5 * K]);
      ctx.lineWidth = 0.9 * K;
    } else if (level === 4 && z >= 4) {
      ctx.setLineDash([2 * K, 2 * K]);
      ctx.lineWidth = 0.55 * K;
    } else return;
    ctx.strokeStyle = C.border;
    path(f, false);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  // de longe o globo fica sem nomes: eles aparecem quando o jogador aproxima
  if (z >= 5) drawLabels(ctx, input, project, each);
  return canvas;
}

interface Label {
  text: string;
  x: number;
  y: number;
  font: string;
  color: string;
  priority: number;
  dot: boolean;
  upper: boolean;
}

/** Nomes de lugares, de água e de picos, com halo de papel e sem sobreposição dentro do bloco. */
function drawLabels(
  ctx: CanvasRenderingContext2D,
  input: TileInput,
  project: (p: Pt, extent: number) => [number, number],
  each: (layer: string, fn: (f: VectorTileFeature) => void) => void,
): void {
  const z = input.z;
  const labels: Label[] = [];
  const font = (weight: number, size: number, italic = false) =>
    `${italic ? 'italic ' : ''}${weight} ${Math.round(size * K)}px "Public Sans", "Segoe UI", system-ui, sans-serif`;
  const first = (f: VectorTileFeature) => {
    const g = f.loadGeometry();
    return g[0]?.[0] ? project(g[0][0], f.extent) : null;
  };

  each('place', (f) => {
    const name = labelName(f.properties);
    const p = first(f);
    if (!name || !p) return;
    const cls = String(f.properties.class);
    const rank = Number(f.properties.rank ?? 10);
    const capital = Number(f.properties.capital ?? 0);
    let l: Omit<Label, 'text' | 'x' | 'y'> | null = null;
    if (cls === 'country' && z <= 6) l = { font: font(700, 11.5), color: C.muted, priority: 1000 - rank, dot: false, upper: true };
    else if (cls === 'state' && z >= 4 && z <= 8) l = { font: font(600, 9.5), color: C.muted, priority: 600 - rank, dot: false, upper: true };
    else if (cls === 'city') l = { font: font(700, z >= 10 ? 13.5 : 12), color: C.ink, priority: 900 - rank * 10 + (capital ? 50 : 0), dot: z < 11, upper: false };
    else if (cls === 'town' && z >= 7) l = { font: font(600, 11.5), color: C.ink, priority: 500 - rank, dot: z < 12, upper: false };
    else if (cls === 'village' && z >= 10) l = { font: font(500, 10.5), color: C.ink, priority: 300 - rank, dot: z < 13, upper: false };
    else if (cls === 'hamlet' && z >= 12)
      l = { font: font(500, 10), color: C.muted, priority: 200 - rank, dot: true, upper: false };
    if (l) labels.push({ ...l, text: name, x: p[0], y: p[1] });
  });
  each('water_name', (f) => {
    const name = labelName(f.properties);
    const p = first(f);
    if (!name || !p) return;
    const cls = String(f.properties.class);
    if (cls === 'ocean' || (cls === 'sea' && z >= 3) || (cls === 'lake' && z >= 9 && z <= 11) || (cls === 'bay' && z >= 9)) {
      labels.push({ text: name, x: p[0], y: p[1], font: font(500, cls === 'ocean' ? 12 : 10.5, true), color: C.waterText, priority: 400, dot: false, upper: false });
    }
  });
  if (z >= 11) {
    each('mountain_peak', (f) => {
      const name = labelName(f.properties);
      const p = first(f);
      const ele = Number(f.properties.ele);
      // só morro de verdade: picos com pelo menos 300 m (ou sem altitude conhecida, de perto)
      if (!name || !p || (Number.isFinite(ele) ? ele < 300 : z < 13)) return;
      const text = Number.isFinite(ele) ? `▲ ${name} · ${Math.round(ele).toLocaleString('pt-BR')} m` : `▲ ${name}`;
      labels.push({ text, x: p[0], y: p[1], font: font(500, 9.5), color: C.muted, priority: 100 + (ele || 0) / 100, dot: false, upper: false });
    });
  }

  labels.sort((a, b) => b.priority - a.priority);
  const placed: Array<[number, number, number, number]> = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const l of labels) {
    ctx.font = l.font;
    const text = l.upper ? l.text.toUpperCase() : l.text;
    const w = ctx.measureText(text).width;
    const h = parseFloat(l.font.match(/(\d+)px/)?.[1] ?? '12');
    // só o lugar que cai dentro deste bloco (o vizinho cuida do resto), e o nome inteiro cabe nele:
    // empurra o texto para dentro em vez de cortar na emenda entre blocos
    if (l.x < 0 || l.x >= TILE_PX || l.y < 0 || l.y >= TILE_PX) continue;
    const pad = 3 * K;
    let tx = l.x;
    tx = Math.max(w / 2 + pad, Math.min(TILE_PX - w / 2 - pad, tx));
    let ty = l.dot ? l.y - h * 0.85 : l.y;
    ty = Math.max(h / 2 + pad, Math.min(TILE_PX - h / 2 - pad, ty));
    const box: [number, number, number, number] = [tx - w / 2 - 3, ty - h / 2 - 2, tx + w / 2 + 3, ty + h / 2 + 2];
    if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    placed.push(box);
    if (l.dot) {
      ctx.beginPath();
      ctx.arc(l.x, l.y, 2.2 * K, 0, Math.PI * 2);
      ctx.fillStyle = C.ink;
      ctx.strokeStyle = C.halo;
      ctx.lineWidth = 1.5 * K;
      ctx.stroke();
      ctx.fill();
    }
    ctx.strokeStyle = C.halo;
    ctx.lineWidth = 3 * K;
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = l.color;
    ctx.fillText(text, tx, ty);
  }
}
