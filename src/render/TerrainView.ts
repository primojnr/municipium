// Vista do jogo: câmera de maquete (ortográfica), a área jogável detalhada e o horizonte em volta.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { landRange, MAX_RADIUS, type Layer } from '../data/place';
import type { SurveyState } from '../data/survey';
import { dilate, flowAccumulation, flowBytes } from '../data/flow';
import { contourInterval, DEFAULT_SUN, makeTerrainMaterial } from './terrainMaterial';
import { WindField } from './wind';

const PAPER = new THREE.Color('#F3F4F1');

type Material = ReturnType<typeof makeTerrainMaterial>;

/** Um recorte de terreno: malha, material e a camada de dados de onde saiu. */
class Slab {
  readonly material: Material = makeTerrainMaterial();
  mesh: THREE.Mesh | null = null;
  layer: Layer | null = null;

  constructor(private readonly scene: THREE.Scene, front: boolean) {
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
    const prevMask = this.layer?.waterMask;
    this.layer = layer;
    if (!sameShape) this.build(layer);
    if (layer.waterMask !== prevMask) {
      const u = this.material.uniforms;
      u.uMask.value?.dispose();
      const tex = new THREE.CanvasTexture(layer.waterMask);
      tex.colorSpace = THREE.NoColorSpace;
      tex.anisotropy = 4;
      u.uMask.value = tex;
    }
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
    this.material.uniforms.uMask.value?.dispose();
    this.material.dispose();
  }
}

export class TerrainView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
  private readonly controls: OrbitControls;
  private readonly resizeObs: ResizeObserver;
  private readonly detail: Slab;
  private readonly horizon: Slab;
  private frame = 0;
  private viewSize = 6000;
  private radius = 2500;
  private centerAlt = 0;
  private readonly wind: WindField;
  private flowFor: Layer | null = null;
  private flowTex: THREE.DataTexture | null = null;
  private framed = false;
  private inset = 0;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(PAPER);
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.horizon = new Slab(this.scene, false);
    this.detail = new Slab(this.scene, true);
    this.wind = new WindField(this.scene);
    if (import.meta.env.DEV) (window as unknown as { __terrain: TerrainView }).__terrain = this;

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 1.3;
    this.controls.zoomToCursor = true;

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      this.controls.update();
      this.wind.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  /** Mostra o lugar. Pode ser chamado de novo quando rios e lagos chegam; só troca o que mudou. */
  show(s: SurveyState, startRadius: number): void {
    if (!s.detail || !s.horizon) return;
    this.radius = startRadius;
    this.detail.set(s.detail);
    this.updateFlow(s.detail);
    this.wind.setGround(s.detail, s.horizon);
    this.horizon.set(s.horizon);

    const range = landRange(s.horizon);
    const local = landRange(s.detail);
    const interval = contourInterval(local.max - local.min);
    for (const slab of [this.detail, this.horizon]) {
      const u = slab.material.uniforms;
      u.uRadius.value = startRadius;
      u.uMax.value = MAX_RADIUS;
      u.uMinAlt.value = range.min;
      u.uMaxAlt.value = range.max;
      u.uInterval.value = interval;
    }
    // o horizonte some por baixo da área detalhada (com uma pequena sobreposição para não abrir fresta)
    this.horizon.material.uniforms.uHole.value = s.detail.half - s.detail.step * 2;
    this.horizon.material.uniforms.uFade.value = s.horizon.half;

    const c = Math.floor(s.detail.n / 2);
    this.centerAlt = s.detail.sea[c * s.detail.n + c] ? 0 : s.detail.heights[c * s.detail.n + c];
    this.controls.minZoom = (startRadius * 2.6) / (s.horizon.half * 2.4);
    this.controls.maxZoom = 30;
    const far = s.horizon.half * 6;
    this.camera.near = -far;
    this.camera.far = far;
    if (!this.framed) {
      this.framed = true;
      this.resetCamera();
    }
  }

  resetCamera(): void {
    const r = this.radius;
    const mid = this.centerAlt;
    this.viewSize = r * 2.6;
    this.controls.target.set(0, mid, 0);
    const yaw = Math.PI * 0.2, pitch = 0.75, dist = r * 6;
    this.camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, mid + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    this.camera.zoom = 1;
    this.resize();
    this.controls.update();
  }

  /** Sol simulado: direção (x leste, y cima, z sul) ou null para a luz padrão da prancha. */
  setSun(dir: [number, number, number] | null): void {
    const v = dir ? new THREE.Vector3(...dir) : DEFAULT_SUN.clone();
    // de dia: luz do sol; perto do horizonte o céu ainda clareia um pouco; de noite, azul escuro
    const day = dir ? THREE.MathUtils.smoothstep(dir[1], -0.12, 0.08) : 1;
    if (v.y < 0.02) v.y = 0.02;
    for (const slab of [this.detail, this.horizon]) {
      const u = slab.material.uniforms;
      u.uSun.value.copy(v.normalize());
      u.uDay.value = day;
      u.uShade.value = dir ? 0.4 : 0.24;
    }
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

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.detail.dispose();
    this.wind.dispose();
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
    const aspect = w / h;
    const vs = aspect < 1 ? this.viewSize / aspect : this.viewSize;
    // o quadro anda para a esquerda metade da coluna: o alvo cai no meio da área livre
    const shift = w > 700 ? ((this.inset / 2) * vs * aspect) / w : 0;
    this.camera.top = vs / 2;
    this.camera.bottom = -vs / 2;
    this.camera.left = (-vs * aspect) / 2 - shift;
    this.camera.right = (vs * aspect) / 2 - shift;
    this.camera.updateProjectionMatrix();
  }
}
