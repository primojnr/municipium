// Vista do terreno: câmera em perspectiva que chega perto do chão, céu, névoa da distância, sol,
// mata e água correndo. A área jogável é detalhada; o horizonte em volta se perde na névoa.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { landRange, MAX_RADIUS, type Layer } from '../data/place';
import type { SurveyState } from '../data/survey';
import { dilate, flowAccumulation, flowBytes } from '../data/flow';
import { DEFAULT_SUN, makeAtmosphere, setDaylight, type Atmosphere } from './atmosphere';
import { makeTerrainMaterial, NO_TEXTURE } from './terrainMaterial';
import { makeSky } from './sky';
import { Forest } from './forest';
import { WindField } from './wind';
import { CityLayer } from './cityLayer';
import { makeGround, type Ground } from '../data/ground';
import type { Pt } from '../sim/geometry';

type Material = ReturnType<typeof makeTerrainMaterial>;

const FOV = 38;

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A máscara da água borrada: perto de 0,5 na margem, perto de 1 no meio de rio largo ou lago. */
function blurred(mask: HTMLCanvasElement, px: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.filter = `blur(${px}px)`;
  ctx.drawImage(mask, 0, 0, 1024, 1024);
  return c;
}

/** Um recorte de terreno: malha, material e a camada de dados de onde saiu. */
class Slab {
  readonly material: Material;
  mesh: THREE.Mesh | null = null;
  layer: Layer | null = null;
  private textures: THREE.Texture[] = [];

  constructor(private readonly scene: THREE.Scene, atmo: Atmosphere, front: boolean) {
    this.material = makeTerrainMaterial(atmo);
    if (front) {
      // a área detalhada ganha da camada de trás onde as duas se sobrepõem
      this.material.polygonOffset = true;
      this.material.polygonOffsetFactor = -2;
      this.material.polygonOffsetUnits = -8;
    }
  }

  set(layer: Layer): void {
    if (this.layer === layer) return;
    const sameShape = this.layer?.heights === layer.heights;
    this.layer = layer;
    if (!sameShape) this.build(layer);
    for (const t of this.textures) t.dispose();
    this.textures = [];
    const u = this.material.uniforms;
    const tex = (c: HTMLCanvasElement | null) => {
      if (!c) return NO_TEXTURE;
      const t = canvasTexture(c);
      this.textures.push(t);
      return t;
    };
    u.uMask.value = tex(layer.waterMask);
    // borrão de uns 25 m (no horizonte o pixel é maior, então o borrão fica no mínimo)
    u.uMaskBlur.value = tex(blurred(layer.waterMask, Math.max(1.5, Math.min(10, (25 / (2 * layer.half)) * 1024))));
    u.uCover.value = tex(layer.cover);
    u.uFields.value = tex(layer.fields);
    u.uRivers.value = tex(layer.rivers);
  }

  private build(layer: Layer): void {
    this.disposeMesh();
    const size = layer.step * (layer.n - 1);
    const geo = new THREE.PlaneGeometry(size, size, layer.n - 1, layer.n - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    // escala 1:1; o mar fica chapado no nível zero
    // (a terra não desce abaixo de −10 m: buracos mais fundos são falha do dado de relevo)
    for (let i = 0; i < pos.count; i++) pos.setY(i, layer.sea[i] ? 0 : Math.max(layer.heights[i], -10));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.mesh = new THREE.Mesh(geo, this.material);
    this.scene.add(this.mesh);
  }

  private disposeMesh(): void {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
  }

  dispose(): void {
    this.disposeMesh();
    for (const t of this.textures) t.dispose();
    this.material.dispose();
  }
}

export class TerrainView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 100000);
  private readonly controls: OrbitControls;
  private readonly resizeObs: ResizeObserver;
  readonly atmo: Atmosphere = makeAtmosphere();
  private readonly hemi = new THREE.HemisphereLight('#c9dcf0', '#5d6b45', 1.6);
  private readonly sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  private readonly detail: Slab;
  private readonly horizon: Slab;
  private readonly clock = new THREE.Clock();
  private frame = 0;
  private radius = 2500;
  private centerAlt = 0;
  private lat = 0;
  private readonly wind: WindField;
  readonly forest: Forest;
  readonly city: CityLayer;
  /** Chão da área detalhada (null até o terreno chegar). */
  ground: Ground | null = null;
  private groundFor: Layer | null = null;
  private down: { x: number; y: number } | null = null;
  /** Clique (sem arrastar), movimento e duplo clique sobre o chão da área detalhada. */
  onGroundClick: ((p: Pt) => void) | null = null;
  onGroundMove: ((p: Pt | null) => void) | null = null;
  onGroundDouble: (() => void) | null = null;
  private flowFor: Layer | null = null;
  private flowTex: THREE.DataTexture | null = null;
  private framed = false;
  private inset = 0;
  /** Distância inicial da câmera, em raios da área inicial (menor = mais perto). */
  startDistance = 2.4;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.scene.fog = new THREE.FogExp2(0xffffff, this.atmo.uFogDensity.value);
    this.scene.add(makeSky(this.atmo), this.hemi, this.sun, this.sun.target);
    this.horizon = new Slab(this.scene, this.atmo, false);
    this.detail = new Slab(this.scene, this.atmo, true);
    this.forest = new Forest(this.scene, this.atmo);
    this.wind = new WindField(this.scene);
    this.city = new CityLayer(this.scene, this.atmo);
    this.setSun(null);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerleave', this.onLeave);
    el.addEventListener('dblclick', this.onDbl);
    if (import.meta.env.DEV) (window as unknown as { __terrain: TerrainView }).__terrain = this;

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 1.42;
    this.controls.minDistance = 25;
    this.controls.screenSpacePanning = false;
    this.controls.zoomToCursor = true;

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    let last = performance.now();
    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      const now = performance.now();
      this.walk(Math.min(0.1, (now - last) / 1000));
      last = now;
      this.controls.update();
      this.keepInBounds();
      this.atmo.uTime.value = this.clock.getElapsedTime();
      this.wind.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  /** Mostra o lugar. Pode ser chamado de novo quando rios e lagos chegam; só troca o que mudou. */
  show(s: SurveyState, startRadius: number): void {
    if (!s.detail || !s.horizon) return;
    this.radius = startRadius;
    this.lat = s.center.lat;
    this.detail.set(s.detail);
    this.updateFlow(s.detail);
    this.wind.setGround(s.detail, s.horizon);
    if (this.groundFor !== s.detail) {
      this.groundFor = s.detail;
      this.ground = makeGround(s.detail);
    }
    this.forest.build(s.detail, this.ground!, startRadius + 400, this.lat);
    this.horizon.set(s.horizon);

    for (const slab of [this.detail, this.horizon]) {
      const u = slab.material.uniforms;
      u.uRadius.value = startRadius;
      u.uMax.value = MAX_RADIUS;
    }
    // o horizonte some por baixo da área detalhada (com uma pequena sobreposição para não abrir fresta)
    this.horizon.material.uniforms.uHole.value = s.detail.half - s.detail.step * 2;
    this.horizon.material.uniforms.uFade.value = s.horizon.half;

    const c = Math.floor(s.detail.n / 2);
    this.centerAlt = s.detail.sea[c * s.detail.n + c] ? 0 : s.detail.heights[c * s.detail.n + c];
    this.controls.maxDistance = s.horizon.half * 0.5;
    if (!this.framed) {
      this.framed = true;
      this.resetCamera();
    }
  }

  resetCamera(): void {
    const mid = this.centerAlt;
    this.controls.target.set(0, mid, 0);
    const yaw = Math.PI * 0.2, pitch = 0.62, dist = this.radius * this.startDistance;
    this.camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, mid + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    this.controls.update();
  }

  /** O alvo não sai da área detalhada e a câmera não entra no chão; o plano de corte acompanha a distância. */
  private keepInBounds(): void {
    const t = this.controls.target, g = this.ground;
    const lim = this.radius * 1.15;
    const r = Math.hypot(t.x, t.z);
    if (r > lim) {
      const k = lim / r, dx = t.x * (k - 1), dz = t.z * (k - 1);
      t.x += dx;
      t.z += dz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }
    if (g) {
      const p = this.camera.position;
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) < g.half) {
        const floor = g.heightAt(p.x, p.z) + 6;
        if (p.y < floor) p.y = floor;
      }
      if (Math.max(Math.abs(t.x), Math.abs(t.z)) < g.half) t.y += (g.heightAt(t.x, t.z) - t.y) * 0.1;
    }
    const d = this.camera.position.distanceTo(t);
    const near = Math.max(0.5, d * 0.004);
    if (Math.abs(near - this.camera.near) > near * 0.05) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Sol simulado: direção (x leste, y cima, z sul) ou null para a luz padrão. */
  setSun(dir: [number, number, number] | null): void {
    const v = dir ? new THREE.Vector3(...dir) : DEFAULT_SUN.clone();
    // de dia: luz do sol; perto do horizonte o céu ainda clareia um pouco; de noite, azul escuro
    const day = dir ? THREE.MathUtils.smoothstep(dir[1], -0.12, 0.08) : 1;
    if (v.y < 0.02) v.y = 0.02;
    v.normalize();
    setDaylight(this.atmo, v, day);
    const f = this.atmo.uFogColor.value;
    (this.scene.fog as THREE.FogExp2).color.setRGB(f.x, f.y, f.z, THREE.SRGBColorSpace);
    this.renderer.setClearColor(new THREE.Color().setRGB(f.x, f.y, f.z, THREE.SRGBColorSpace));
    this.sun.position.copy(v).multiplyScalar(1000);
    this.sun.intensity = 2.6 * day * THREE.MathUtils.smoothstep(v.y, 0.0, 0.25);
    this.sun.color.set(v.y < 0.25 ? '#ffc58f' : '#fff1dc');
    this.hemi.intensity = 0.25 + 1.35 * day;
  }

  /** Chuva simulada, 0 (nenhuma) a 1 (extrema). */
  setRain(f: number): void {
    for (const slab of [this.detail, this.horizon]) slab.material.uniforms.uRain.value = f;
  }

  /** Vento: de onde vem (graus, 0 = norte) e velocidade (km/h); null esconde. */
  setWind(fromDeg: number | null, kmh = 0): void {
    this.wind.set(fromDeg, kmh);
  }

  /** Caminhos da enxurrada na área detalhada (calculados uma vez por camada). */
  private updateFlow(layer: Layer): void {
    if (this.flowFor === layer) return;
    this.flowFor = layer;
    const n = layer.n;
    const bytes = dilate(flowBytes(flowAccumulation(layer.heights, layer.water, n), layer.water), n, 1);
    // textura com o norte em cima (v = 1), como a máscara de água
    const flipped = new Uint8Array(n * n);
    for (let r = 0; r < n; r++) flipped.set(bytes.subarray(r * n, r * n + n), (n - 1 - r) * n);
    this.flowTex?.dispose();
    const tex = new THREE.DataTexture(flipped, n, n, THREE.RedFormat, THREE.UnsignedByteType);
    tex.unpackAlignment = 1;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.flowTex = tex;
    this.detail.material.uniforms.uFlow.value = tex;
  }

  /** Metros por pixel na tela, no ponto do chão indicado (ou no centro da vista). */
  metersPerPixel(at?: Pt | null): number {
    const h = Math.max(1, this.host.clientHeight);
    const target = at && this.ground ? new THREE.Vector3(at.x, this.ground.heightAt(at.x, at.z), at.z) : this.controls.target;
    const d = this.camera.position.distanceTo(target);
    return (2 * d * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / h;
  }

  /** Muda o cursor do mouse sobre o terreno. */
  setCursor(c: string): void {
    this.renderer.domElement.style.cursor = c;
  }

  /** Ponto do chão da área detalhada debaixo do mouse: anda pelo raio até cruzar o terreno. */
  pickGround(clientX: number, clientY: number): Pt | null {
    const g = this.ground;
    if (!g) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const { origin: o, direction: d } = ray.ray;
    if (d.y > -1e-4) return null;
    const range = landRange(this.groundFor!);
    const t0 = Math.max(0, (range.max + 20 - o.y) / d.y), t1 = (Math.min(0, range.min) - 20 - o.y) / d.y;
    const horiz = Math.hypot(d.x, d.z) || 1e-6;
    const dt = Math.max(0.5, Math.min((t1 - t0) / 4, 3 / horiz));
    const above = (t: number) => o.y + d.y * t - g.heightAt(o.x + d.x * t, o.z + d.z * t);
    let prev = t0;
    for (let t = t0 + dt; t <= t1 + dt; t += dt) {
      if (above(t) <= 0) {
        let lo = prev, hi = t;
        for (let i = 0; i < 18; i++) {
          const mid = (lo + hi) / 2;
          if (above(mid) > 0) lo = mid;
          else hi = mid;
        }
        const x = o.x + d.x * hi, z = o.z + d.z * hi;
        return Math.max(Math.abs(x), Math.abs(z)) <= g.half ? { x, z } : null;
      }
      prev = t;
    }
    return null;
  }

  /** Teclas de andar seguradas agora. */
  private readonly held = new Set<string>();
  private static readonly WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (!TerrainView.WALK_KEYS.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    this.held.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  };
  private readonly onKeyUp = (e: KeyboardEvent) => this.held.delete(e.code);
  private readonly onBlur = () => this.held.clear();

  /**
   * Anda pelo terreno com WASD ou setas (para onde a câmera olha), gira com Q e E; Shift corre.
   * A velocidade acompanha a distância: de perto anda devagar, de longe cobre quilômetros.
   */
  private walk(dt: number): void {
    const k = this.held;
    if (!k.size) return;
    const ahead = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const turn = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    const cam = this.camera.position, t = this.controls.target;
    if (ahead || side) {
      const fx = t.x - cam.x, fz = t.z - cam.z;
      const l = Math.hypot(fx, fz) || 1;
      const speed = Math.max(40, cam.distanceTo(t) * 0.9) * (k.has('ShiftLeft') || k.has('ShiftRight') ? 3 : 1) * dt;
      const dx = ((fx / l) * ahead - (fz / l) * side) * speed, dz = ((fz / l) * ahead + (fx / l) * side) * speed;
      t.x += dx;
      t.z += dz;
      cam.x += dx;
      cam.z += dz;
    }
    if (turn) {
      const a = turn * 1.4 * dt, ox = cam.x - t.x, oz = cam.z - t.z;
      cam.x = t.x + ox * Math.cos(a) - oz * Math.sin(a);
      cam.z = t.z + ox * Math.sin(a) + oz * Math.cos(a);
    }
  }

  private readonly onDown = (e: PointerEvent) => {
    this.down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
  };

  private readonly onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
    const p = this.pickGround(e.clientX, e.clientY);
    if (p) this.onGroundClick?.(p);
  };

  private readonly onMove = (e: PointerEvent) => {
    if (e.buttons) return;
    this.onGroundMove?.(this.pickGround(e.clientX, e.clientY));
  };

  private readonly onLeave = () => this.onGroundMove?.(null);

  private readonly onDbl = () => this.onGroundDouble?.();

  dispose(): void {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.detail.dispose();
    this.wind.dispose();
    this.forest.dispose();
    this.city.dispose();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerleave', this.onLeave);
    el.removeEventListener('dblclick', this.onDbl);
    this.flowTex?.dispose();
    this.horizon.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Centraliza a cidade na área livre à direita da coluna de comando (px a partir da esquerda). */
  setInsetLeft(px: number): void {
    this.inset = px;
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    // a tela é o pedaço da esquerda de um quadro mais largo (tela + coluna): o alvo cai no meio
    // da área livre
    const inset = w > 700 ? this.inset : 0;
    const full = w + inset;
    this.camera.aspect = full / h;
    if (inset > 0) this.camera.setViewOffset(full, h, 0, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }
}
