// Ruas e lotes sobre o terreno. Rua de terra com trilhas de roda; rua de paralelepípedo; rua de
// asfalto com meio-fio, calçada de concreto e pintura (linha
// amarela no meio da rua, faixas brancas na avenida, faixa de pedestre perto dos cruzamentos);
// avenida com canteiro gramado. Lote vago: chão limpo com a divisa marcada.
// Também desenha o traçado em andamento e o destaque da rua apontada.

import * as THREE from 'three';
import type { Ground } from '../data/ground';
import { dist, lerp, type Pt } from '../sim/geometry';
import type { Lot } from '../sim/lots';
import type { Network } from '../sim/network';
import { type Atmosphere, FOG_GLSL, NOISE_GLSL } from './atmosphere';
import { buildStreets } from './streetGeometry';

const LIFT = 0.25;
const STEP = 4;
const LOT_LINE = new THREE.Color('#f4f1e6');
const LOT_FILL = new THREE.Color('#a9a26c');
const SIGNAL = new THREE.Color('#ff5a36');
const BAD = new THREE.Color('#b3261e');
const INK = new THREE.Color('#1d2320');

function makeStreetMaterial(atmo: Atmosphere): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...atmo },
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -16,
    vertexShader: /* glsl */ `
      attribute vec4 aSec;
      attribute vec2 aZebra;
      varying vec4 vSec;
      varying vec2 vZebra;
      varying vec3 vW;
      varying vec3 vN;
      void main() {
        vSec = aSec;
        vZebra = aZebra;
        vN = normal;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uDay;
      uniform vec3 uZenith;
      varying vec4 vSec;
      varying vec2 vZebra;
      varying vec3 vW;
      varying vec3 vN;
      ${NOISE_GLSL}
      ${FOG_GLSL}

      vec3 asphalt(vec2 p) {
        float n = vnoise(p * 2.3) * 0.45 + vnoise(p * 0.21) * 0.55;
        return vec3(0.24, 0.25, 0.26) * (0.86 + 0.24 * n);
      }
      vec3 concrete(vec2 p, vec2 joint) {
        vec3 c = vec3(0.74, 0.73, 0.69) * (0.93 + 0.1 * vnoise(p * 1.4));
        vec2 f = abs(fract(joint / 2.0) - 0.5);
        return c * (min(f.x, f.y) < 0.025 ? 0.86 : 1.0);
      }
      vec3 dirt(vec2 p) {
        float n = vnoise(p * 0.35) * 0.6 + vnoise(p * 3.1) * 0.4;
        vec3 c = mix(vec3(0.56, 0.45, 0.32), vec3(0.66, 0.56, 0.42), n);
        // pedrisco
        c *= 0.92 + 0.16 * step(0.82, hash12(floor(p * 6.0)));
        return c;
      }
      // paralelepípedo: pedras em fiadas atravessadas na rua, cada uma com seu tom
      vec3 cobble(vec2 uv, vec2 p) {
        vec2 g = vec2(uv.x / 0.42, uv.y / 0.3);
        g.y += step(1.0, mod(floor(g.x), 2.0)) * 0.5;
        vec2 cell = floor(g), f = fract(g);
        float tone = hash12(cell + 7.0);
        vec3 c = mix(vec3(0.44, 0.42, 0.40), vec3(0.62, 0.58, 0.52), tone);
        float joint = smoothstep(0.0, 0.12, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
        vec3 near = c * mix(0.5, 1.05, joint);
        // de longe as juntas viram um tom só (sem cintilar)
        float far = smoothstep(0.12, 0.45, fwidth(g.x));
        return mix(near, vec3(0.5, 0.48, 0.45) * (0.9 + 0.2 * vnoise(p * 0.5)), far);
      }
      vec3 verge(vec2 p) {
        float n = vnoise(p * 0.9);
        return mix(vec3(0.42, 0.52, 0.27), vec3(0.58, 0.5, 0.36), smoothstep(0.35, 0.75, n)) * (0.9 + 0.2 * vnoise(p * 4.0));
      }
      vec3 curb() { return vec3(0.84, 0.83, 0.8); }

      void main() {
        int kind = int(vSec.w + 0.5);
        float cr = vSec.x, along = vSec.y, len = vSec.z;
        float ax = abs(cr);
        vec2 wp = vW.xz;
        vec3 col;
        if (kind == 3) col = concrete(wp, wp);
        else if (kind == 2) col = asphalt(wp);
        else if (kind == 6) col = dirt(wp);
        else if (kind == 7) col = cobble(wp, wp);
        else if (kind == 8) col = verge(wp);
        else if (kind == 4) {
          // rua de terra: pista abaulada com trilhas de roda, beirada de mato
          if (ax > 4.0) col = verge(wp);
          else {
            col = dirt(wp);
            float rut = smoothstep(0.6, 0.0, abs(ax - 1.9));
            col *= 1.0 - 0.16 * rut + 0.06 * smoothstep(0.8, 0.0, ax);
            col = mix(col, verge(wp), smoothstep(3.3, 4.0, ax) * 0.6);
          }
        } else if (kind == 5) {
          // rua de paralelepípedo: sem pintura, meio-fio e calçada
          if (ax > 3.68) col = concrete(wp, vec2(along, cr));
          else if (ax > 3.5) col = curb();
          else col = cobble(vec2(along, cr), wp) * (0.92 + 0.08 * smoothstep(0.0, 0.5, 3.5 - ax));
        } else {
          bool ave = kind == 1;
          float med = ave ? 2.0 : 0.0;
          float road = ave ? 9.0 : 3.5;
          if (ax > road + 0.18) {
            col = concrete(wp, vec2(along, cr));
          } else if (ax > road) {
            col = curb();
          } else if (ax < med - 0.18) {
            col = vec3(0.36, 0.5, 0.23) * (0.85 + 0.3 * vnoise(wp * 0.7));
          } else if (ax < med) {
            col = curb();
          } else {
            col = asphalt(wp);
            // sarjeta: um pouco mais escura junto do meio-fio
            col *= 0.9 + 0.1 * smoothstep(0.0, 0.5, road - ax);
            float paint = 0.0;
            vec3 paintCol = vec3(0.93, 0.92, 0.88);
            // faixa de pedestre antes do cruzamento (as linhas da pista param nela)
            float zs = vZebra.x * step(0.8, along) * step(along, 4.3);
            float ze = vZebra.y * step(0.8, len - along) * step(len - along, 4.3);
            if ((zs + ze) > 0.0) {
              if (ax > med + 0.3 && ax < road - 0.3 && fract(cr / 1.0) < 0.5) paint = 1.0;
            } else if (!ave) {
              // linha amarela tracejada no meio (mão dupla)
              if (ax < 0.08 && fract(along / 8.0) < 0.5) { paint = 1.0; paintCol = vec3(0.88, 0.72, 0.2); }
            } else {
              // divisão das duas faixas de cada lado e linha contínua junto do canteiro
              if (abs(ax - (med + 3.5)) < 0.07 && fract(along / 9.0) < 0.4) paint = 1.0;
              if (abs(ax - (med + 0.35)) < 0.06) { paint = 1.0; paintCol = vec3(0.88, 0.72, 0.2); }
            }
            col = mix(col, paintCol * (0.9 + 0.1 * vnoise(wp * 3.0)), paint * 0.92);
          }
        }
        vec3 n = normalize(vN);
        float sh = max(dot(n, uSun), 0.0);
        vec3 sunCol = mix(vec3(1.0, 0.72, 0.5), vec3(1.0, 0.96, 0.88), smoothstep(0.05, 0.35, uSun.y));
        col *= uZenith * 0.75 * (0.55 + 0.45 * n.y) + sunCol * 0.82 * sh;
        col = mix(col * vec3(0.2, 0.25, 0.42), col, uDay);
        gl_FragColor = vec4(applyFog(col, vW), 1.0);
      }`,
  });
}

interface Ribbon {
  pos: number[];
  idx: number[];
}

/** Faixa assentada no chão ao longo de um segmento, com largura w. */
function addBand(r: Ribbon, g: Ground, a: Pt, b: Pt, w: number, lift: number): void {
  const len = dist(a, b);
  if (len < 1e-3) return;
  const n = Math.max(1, Math.ceil(len / STEP));
  const nx = (-(b.z - a.z) / len) * (w / 2), nz = ((b.x - a.x) / len) * (w / 2);
  const base = r.pos.length / 3;
  for (let i = 0; i <= n; i++) {
    const p = lerp(a, b, i / n);
    for (const s of [1, -1]) {
      const x = p.x + nx * s, z = p.z + nz * s;
      r.pos.push(x, g.heightAt(x, z) + lift, z);
    }
  }
  for (let i = 0; i < n; i++) {
    const k = base + i * 2;
    r.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
}

/** Disco assentado no chão. */
function addDisc(r: Ribbon, g: Ground, c: Pt, radius: number, lift: number): void {
  const base = r.pos.length / 3;
  const seg = 20;
  r.pos.push(c.x, g.heightAt(c.x, c.z) + lift, c.z);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const x = c.x + Math.cos(a) * radius, z = c.z + Math.sin(a) * radius;
    r.pos.push(x, g.heightAt(x, z) + lift, z);
  }
  for (let i = 0; i < seg; i++) r.idx.push(base, base + 1 + ((i + 1) % seg), base + 1 + i);
}

function meshOf(r: Ribbon, color: THREE.Color, order: number, opacity = 1): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(r.pos, 3));
  geo.setIndex(r.idx);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: opacity < 1, opacity, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = order;
  return m;
}

function lineOf(pos: number[], color: THREE.Color, order: number, opacity: number): THREE.LineSegments {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  l.renderOrder = order;
  return l;
}

/** Linha assentada no chão (sequência de pontos fechada ou não). */
function drapedLine(pos: number[], g: Ground, pts: Pt[], closed: boolean, lift: number): void {
  const list = closed ? [...pts, pts[0]] : pts;
  for (let k = 1; k < list.length; k++) {
    const a = list[k - 1], b = list[k];
    const n = Math.max(1, Math.ceil(dist(a, b) / STEP));
    for (let i = 0; i < n; i++) {
      const p = lerp(a, b, i / n), q = lerp(a, b, (i + 1) / n);
      pos.push(p.x, g.heightAt(p.x, p.z) + lift, p.z, q.x, g.heightAt(q.x, q.z) + lift, q.z);
    }
  }
}

export class CityLayer {
  private readonly group = new THREE.Group();
  private readonly streets = new THREE.Group();
  private readonly lots = new THREE.Group();
  private readonly overlay = new THREE.Group();
  private readonly streetMaterial: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, atmo: Atmosphere) {
    this.streetMaterial = makeStreetMaterial(atmo);
    this.group.add(this.lots, this.streets, this.overlay);
    scene.add(this.group);
  }

  private static clear(g: THREE.Group, keep?: THREE.Material): void {
    for (const o of [...g.children]) {
      g.remove(o);
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      if (m.material !== keep) (m.material as THREE.Material).dispose();
    }
  }

  /** Redesenha ruas e lotes. */
  setCity(net: Network, lots: Lot[], g: Ground): void {
    CityLayer.clear(this.streets, this.streetMaterial);
    CityLayer.clear(this.lots);
    if (!net.empty) {
      const b = buildStreets(net, g);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      geo.setAttribute('aSec', new THREE.Float32BufferAttribute(b.sec, 4));
      geo.setAttribute('aZebra', new THREE.Float32BufferAttribute(b.zebra, 2));
      geo.setIndex(b.idx);
      const mesh = new THREE.Mesh(geo, this.streetMaterial);
      mesh.renderOrder = 4;
      this.streets.add(mesh);
    }

    if (!lots.length) return;
    // lote vago: chão roçado, assentado no chão em quadradinhos (2 × 4) para não afundar em encosta
    const fill: Ribbon = { pos: [], idx: [] };
    const line: number[] = [];
    for (const l of lots) {
      // faixa da frente ao fundo, em fileiras, assentada no chão
      const rows = 4;
      const base = fill.pos.length / 3;
      const cols = l.frontLine.length;
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i < cols; i++) {
          const p = lerp(l.frontLine[i], l.backLine[i], j / rows);
          fill.pos.push(p.x, g.heightAt(p.x, p.z) + 0.12, p.z);
        }
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols - 1; i++) {
          const k = base + j * cols + i;
          fill.idx.push(k, k + cols, k + 1, k + 1, k + cols, k + cols + 1);
        }
      drapedLine(line, g, l.pts, true, 0.2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(fill.pos, 3));
    geo.setIndex(fill.idx);
    geo.computeVertexNormals();
    const fm = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ color: LOT_FILL, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
    );
    fm.renderOrder = 2;
    this.lots.add(fm, lineOf(line, LOT_LINE, 3, 0.75));
  }

  /**
   * Desenho por cima: o traçado em andamento (com a cor de cada segmento: ok, forte ou proibido),
   * o ponto onde o próximo clique vai cair e a rua apontada para demolir.
   */
  setOverlay(
    g: Ground,
    draft: { pts: Pt[]; width: number; bad: boolean[] } | null,
    cursor: { p: Pt; snapped: boolean; r: number } | null,
    highlight: { a: Pt; b: Pt; width: number }[] | null,
  ): void {
    CityLayer.clear(this.overlay);
    if (draft && draft.pts.length >= 2) {
      const ok: Ribbon = { pos: [], idx: [] }, bad: Ribbon = { pos: [], idx: [] };
      for (let k = 1; k < draft.pts.length; k++) {
        const r = draft.bad[k - 1] ? bad : ok;
        addBand(r, g, draft.pts[k - 1], draft.pts[k], draft.width, LIFT + 0.3);
        addDisc(r, g, draft.pts[k], draft.width / 2, LIFT + 0.3);
      }
      addDisc(draft.bad[0] ? bad : ok, g, draft.pts[0], draft.width / 2, LIFT + 0.3);
      const axis: number[] = [];
      drapedLine(axis, g, draft.pts, false, LIFT + 0.5);
      this.overlay.add(lineOf(axis, SIGNAL, 9, 1));
      if (ok.idx.length) this.overlay.add(meshOf(ok, SIGNAL, 8, 0.45));
      if (bad.idx.length) this.overlay.add(meshOf(bad, BAD, 8, 0.6));
    }
    if (highlight?.length) {
      const r: Ribbon = { pos: [], idx: [] };
      for (const h of highlight) addBand(r, g, h.a, h.b, h.width + 2, LIFT + 0.3);
      this.overlay.add(meshOf(r, BAD, 8, 0.5));
    }
    if (cursor) {
      const r: Ribbon = { pos: [], idx: [] };
      addDisc(r, g, cursor.p, cursor.r, LIFT + 0.6);
      this.overlay.add(meshOf(r, cursor.snapped ? INK : SIGNAL, 9, 0.85));
    }
  }

  dispose(): void {
    for (const g of [this.streets, this.lots, this.overlay]) CityLayer.clear(g, this.streetMaterial);
    this.streetMaterial.dispose();
    this.group.parent?.remove(this.group);
  }
}
