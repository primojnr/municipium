// Árvores da área jogável em recorte de papel: chapas 2D em pé que viram para a câmera, com contorno,
// e uma sombra redonda no chão. Muitas onde o OpenStreetMap marca mata, capões no campo, quase nada
// na roça. Quatro desenhos: copa redonda, pinheiro, álamo (alta e fina) e arbusto. Onde a cidade abre
// rua ou lote, as árvores somem.

import * as THREE from 'three';
import type { Ground } from '../data/ground';
import type { Layer } from '../data/place';
import { type Atmosphere, FOG_GLSL } from './atmosphere';

/** Espaçamento da grade de árvores (m) e o máximo de árvores. */
const SPACING = 8;
const MAX_TREES = 120000;
const VARIANTS = 4;
const enum Kind {
  Round = 0,
  Pine = 1,
  Poplar = 2,
  Bush = 3,
}

interface Tree {
  x: number;
  z: number;
  y: number;
  w: number;
  h: number;
  kind: Kind;
  tint: number;
}

/** Sorteio estável por posição: a mesma mata sempre nasce igual. */
function rand(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Ruído suave 0..1. */
function valueNoise(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z);
  const u = x - i, v = z - j;
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = rand(i, j, 11), b = rand(i + 1, j, 11), c = rand(i, j + 1, 11), d = rand(i + 1, j + 1, 11);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}

function pixels(c: HTMLCanvasElement): Uint8ClampedArray {
  return c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
}

/** Os quatro desenhos lado a lado, como recorte: contorno escuro, massa, luz de um lado. */
function drawAtlas(): HTMLCanvasElement {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S * VARIANTS;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const ink = '#1f2a1c';
  const blob = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  // cada desenho é feito três vezes: contorno (maior), massa e luz
  const layered = (ox: number, shape: (grow: number) => void, mass: string, light: string, lightShift: [number, number]) => {
    ctx.save();
    ctx.translate(ox, 0);
    ctx.fillStyle = ink;
    shape(5);
    ctx.fillStyle = mass;
    shape(0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, S, S);
    ctx.clip();
    ctx.translate(lightShift[0], lightShift[1]);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = light;
    shape(-10);
    ctx.restore();
    ctx.restore();
  };
  const trunk = (ox: number, x: number, top: number, w: number) => {
    ctx.fillStyle = ink;
    ctx.fillRect(ox + x - w / 2 - 3, top, w + 6, S - top);
    ctx.fillStyle = '#6b4f36';
    ctx.fillRect(ox + x - w / 2, top, w, S - top - 2);
  };
  // copa redonda: tronco e cinco bolas
  trunk(0, 128, 150, 16);
  layered(0, (g) => {
    for (const [x, y, r] of [[128, 92, 70], [78, 122, 48], [178, 122, 48], [104, 60, 46], [156, 64, 44]] as const) blob(x, y, r + g);
  }, '#4f7a35', '#6f9a45', [-12, -14]);
  // pinheiro: três triângulos empilhados
  trunk(S, 128, 205, 14);
  layered(S, (g) => {
    for (const [y, w, h] of [[150, 96, 80], [105, 74, 72], [62, 52, 64]] as const) {
      ctx.beginPath();
      ctx.moveTo(128, y - h - g * 1.4);
      ctx.lineTo(128 + w + g, y + 55 + g);
      ctx.lineTo(128 - w - g, y + 55 + g);
      ctx.closePath();
      ctx.fill();
    }
  }, '#2f5232', '#46704a', [-14, -6]);
  // álamo: alto e fino
  trunk(S * 2, 128, 200, 12);
  layered(S * 2, (g) => {
    ctx.beginPath();
    ctx.ellipse(128, 112, 44 + g, 104 + g, 0, 0, Math.PI * 2);
    ctx.fill();
  }, '#5c8238', '#7aa24c', [-10, -12]);
  // arbusto: moita baixa
  layered(S * 3, (g) => {
    for (const [x, y, r] of [[128, 190, 60], [74, 212, 40], [182, 212, 40], [128, 160, 40]] as const) blob(x, y, r + g);
    ctx.fillRect(40 - g, 210 - g, 176 + 2 * g, 46 + g);
  }, '#58793a', '#77984c', [-10, -10]);
  return c;
}

function makeTreeMaterial(atmo: Atmosphere, atlas: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...atmo, uAtlas: { value: atlas } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aBase;
      attribute vec2 aSize;
      attribute vec2 aInfo;
      varying vec2 vUv;
      varying float vTint;
      varying vec3 vW;
      void main() {
        // chapa em pé que gira em volta do próprio eixo para encarar a câmera
        vec2 to = normalize(cameraPosition.xz - aBase.xz + vec2(1e-4));
        vec3 right = vec3(-to.y, 0.0, to.x);
        vec3 w = aBase + right * (uv.x - 0.5) * aSize.x + vec3(0.0, uv.y * aSize.y, 0.0);
        vUv = vec2((uv.x + aInfo.x) / ${VARIANTS}.0, uv.y);
        vTint = aInfo.y;
        vW = w;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform vec3 uSun;
      uniform float uDay;
      uniform vec3 uZenith;
      varying vec2 vUv;
      varying float vTint;
      varying vec3 vW;
      ${FOG_GLSL}
      void main() {
        vec4 t = texture2D(uAtlas, vUv);
        if (t.a < 0.5) discard;
        vec3 col = t.rgb * (0.82 + 0.36 * vTint);
        // tom de outono/seca em algumas árvores
        col = mix(col, col * vec3(1.18, 1.05, 0.7), smoothstep(0.85, 1.0, vTint) * 0.6);
        vec3 sunCol = mix(vec3(1.0, 0.72, 0.5), vec3(1.0, 0.96, 0.88), smoothstep(0.05, 0.35, uSun.y));
        col *= uZenith * 0.55 + sunCol * 0.62 * smoothstep(-0.05, 0.3, uSun.y);
        col = mix(col * vec3(0.2, 0.25, 0.42), col, uDay);
        gl_FragColor = vec4(applyFog(col, vW), 1.0);
      }`,
  });
}

function makeShadowMaterial(atmo: Atmosphere): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...atmo },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -6,
    vertexShader: /* glsl */ `
      attribute vec3 aBase;
      attribute vec2 aSize;
      varying vec2 vUv;
      uniform vec3 uSun;
      void main() {
        vUv = uv;
        // sombra deitada no chão, empurrada para o lado oposto ao sol
        vec2 away = -normalize(uSun.xz + vec2(1e-4)) * aSize.y * 0.25 * (1.0 - uSun.y);
        vec3 w = aBase + vec3((uv.x - 0.5) * aSize.x * 1.1 + away.x, 0.25, (uv.y - 0.5) * aSize.x * 1.1 + away.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDay;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.4, 1.0, d)) * 0.32 * uDay;
        if (a < 0.01) discard;
        gl_FragColor = vec4(0.06, 0.1, 0.05, a);
      }`,
  });
}

export class Forest {
  private readonly group = new THREE.Group();
  private readonly cards: THREE.Mesh;
  private readonly shadows: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly base = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TREES * 3), 3);
  private readonly size = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TREES * 2), 2);
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TREES * 2), 2);
  private readonly atlas: THREE.CanvasTexture;
  private trees: Tree[] = [];
  private builtFor: Layer | null = null;

  constructor(scene: THREE.Scene, atmo: Atmosphere) {
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0.5, 0.5, 0);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    this.geo.setAttribute('aBase', this.base);
    this.geo.setAttribute('aSize', this.size);
    this.geo.setAttribute('aInfo', this.info);
    this.geo.instanceCount = 0;
    this.atlas = new THREE.CanvasTexture(drawAtlas());
    this.atlas.colorSpace = THREE.NoColorSpace;
    this.atlas.anisotropy = 4;
    this.cards = new THREE.Mesh(this.geo, makeTreeMaterial(atmo, this.atlas));
    this.shadows = new THREE.Mesh(this.geo, makeShadowMaterial(atmo));
    this.shadows.renderOrder = 1;
    for (const m of [this.cards, this.shadows]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    scene.add(this.group);
  }

  /** Planta a mata da camada detalhada, dentro de um raio (m). Só refaz se a camada mudou. */
  build(layer: Layer, ground: Ground, radius: number, lat: number): void {
    if (this.builtFor === layer) return;
    this.builtFor = layer;
    this.trees = [];
    if (!layer.cover) {
      this.show(() => false);
      return;
    }
    const cover = pixels(layer.cover), fields = layer.fields ? pixels(layer.fields) : null;
    const size = layer.cover.width, half = layer.half;
    const at = (x: number, z: number) => {
      const px = Math.min(size - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * size)));
      const py = Math.min(size - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * size)));
      return (py * size + px) * 4;
    };
    const reach = Math.min(radius, half - SPACING);
    const cells = Math.ceil(reach / SPACING);
    const pineBase = Math.abs(lat) > 45 ? 0.3 : 0;
    for (let j = -cells; j <= cells; j++)
      for (let i = -cells; i <= cells; i++) {
        const x = (i + rand(i, j, 1)) * SPACING, z = (j + rand(i, j, 2)) * SPACING;
        if (Math.hypot(x, z) > reach) continue;
        const k = at(x, z);
        const wood = cover[k] / 255, rock = cover[k + 2] / 255;
        const crop = fields ? fields[k + 3] > 30 : false;
        // mata fechada; no campo, capões (manchas) e uma ou outra solta; na roça e na rocha quase nada
        const clump = Math.max(0, valueNoise(x / 140, z / 140) - 0.55) / 0.45;
        const open = crop ? 0.002 : rock > 0.5 ? 0.004 : 0.004 + 0.5 * clump * clump;
        if (rand(i, j, 3) > wood * 0.9 + (1 - wood) * open) continue;
        if (ground.waterAt(x, z) || ground.slopeAt(x, z) > 0.9) continue;
        const y = ground.heightAt(x, z);
        const r = rand(i, j, 4), s = 0.75 + rand(i, j, 5) * 0.5;
        const pine = r < Math.min(0.9, pineBase + THREE.MathUtils.clamp((y - 700) / 1100, 0, 0.7));
        const kind = pine ? Kind.Pine : r > 0.86 ? Kind.Bush : r > 0.74 ? Kind.Poplar : Kind.Round;
        const h = [11, 16, 15, 3.2][kind] * s * (wood > 0.5 ? 1.1 : 0.95);
        const w = h * [0.95, 0.55, 0.42, 1.8][kind];
        this.trees.push({ x, z, y, w, h, kind, tint: rand(i, j, 6) });
      }
    if (this.trees.length > MAX_TREES) {
      const keep = MAX_TREES / this.trees.length;
      this.trees = this.trees.filter((_t, n) => rand(n, 0, 8) < keep).slice(0, MAX_TREES);
    }
    this.show(() => false);
  }

  /** Mostra as árvores que não caem em lugar ocupado pela cidade. */
  show(blocked: (x: number, z: number) => boolean): void {
    const b = this.base.array as Float32Array, s = this.size.array as Float32Array, f = this.info.array as Float32Array;
    let n = 0;
    for (const t of this.trees) {
      if (blocked(t.x, t.z)) continue;
      b[n * 3] = t.x;
      b[n * 3 + 1] = t.y - 0.3;
      b[n * 3 + 2] = t.z;
      s[n * 2] = t.w;
      s[n * 2 + 1] = t.h;
      f[n * 2] = t.kind;
      f[n * 2 + 1] = t.tint;
      n++;
    }
    this.geo.instanceCount = n;
    for (const a of [this.base, this.size, this.info]) a.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    (this.cards.material as THREE.Material).dispose();
    (this.shadows.material as THREE.Material).dispose();
    this.atlas.dispose();
    this.group.parent?.remove(this.group);
  }
}
