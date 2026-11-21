// O globo: a Terra inteira em blocos que ficam mais detalhados conforme a câmera se aproxima,
// como num mapa da web. Enquanto o bloco detalhado não chega, aparece o pai dele, mais grosso,
// então a tela nunca fica vazia. Arrastar "pega" o chão; a roda aproxima no ponto do mouse.

import * as THREE from 'three';
import type { LatLon } from '../data/geo';
import { fetchElevationTile } from '../data/terrarium';
import { fetchVectorTile, VECTOR_MAX_ZOOM } from '../data/vectorTiles';
import { paintTile } from './tilePaint';

const EARTH_KM = 6371;
const FOV = 30;
const MIN_ALT = 0.0006; // em raios da Terra: uns 4 km
const MAX_ALT = 4;
const MIN_Z = 2;
const MAX_Z = 14;
/** Divide o bloco quando a aresta dele passa deste tamanho na tela (px). */
const SPLIT_PX = 400;
const MAX_LOADING = 6;
const MAX_CACHE = 260;
const UNIT_SPHERE = new THREE.Sphere(new THREE.Vector3(), 1);
const UP = new THREE.Vector3(0, 1, 0);
/** Inclinação do eixo da Terra, usada só na tela inicial. */
const TITLE_TILT = (23.4 * Math.PI) / 180;
const TITLE_ALT = 3.0;
const PICK_ALT = 3.3;
/** Altitude (km) em que o globo para ao marcar um ponto de longe: cabe o círculo de 30 km. */
const PICK_VIEW_KM = 110;

/**
 * Tela inicial: só o globo girando, inclinado, no canto; sem nomes, sem trocar de resolução,
 * sem mexer. Escolha: o globo no meio da área livre, e o jogador gira, aproxima e marca.
 */
export type GlobeMode = 'title' | 'pick';

/** Ponto da esfera unitária para uma latitude/longitude (longitude 0 em +z, leste em +x). */
export function toVec(p: LatLon): THREE.Vector3 {
  const lat = (p.lat * Math.PI) / 180, lon = (p.lon * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
}

export function toLatLon(v: THREE.Vector3): LatLon {
  const n = v.clone().normalize();
  return { lat: (Math.asin(n.y) * 180) / Math.PI, lon: (Math.atan2(n.x, n.z) * 180) / Math.PI };
}

const tileLon = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
const tileLat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

interface Tile {
  key: string;
  z: number;
  x: number;
  y: number;
  center: THREE.Vector3;
  radius: number;
  state: 'idle' | 'loading' | 'ready' | 'failed';
  failedAt: number;
  mesh: THREE.Mesh | null;
  used: number;
}

export class GlobeView {
  onPick: ((p: LatLon) => void) | null = null;
  onStatus: ((msg: string | null) => void) | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.0001, 20);
  private readonly resizeObs: ResizeObserver;
  private readonly pinEl: HTMLDivElement;
  private readonly ray = new THREE.Raycaster();
  private readonly frustum = new THREE.Frustum();
  private readonly outline: THREE.Mesh;
  private readonly tiles = new Map<string, Tile>();
  private readonly rings = new THREE.Group();
  private loading = 0;
  private frameNo = 0;
  private frame = 0;
  private dir = new THREE.Vector3(0, 0, 1);
  private dirGoal = new THREE.Vector3(0, 0, 1);
  private alt = 3.3;
  private altGoal = 3.3;
  private fly: { from: THREE.Vector3; to: THREE.Vector3; alt0: number; alt1: number; t0: number } | null = null;
  private drag: { grab: THREE.Vector3 | null; x: number; y: number; moved: number } | null = null;
  private pin: THREE.Vector3 | null = null;
  private mode: GlobeMode = 'title';
  private active = true;
  private disposed = false;
  private inset = 0;
  private rootsReady = false;
  /** Centro do globo na tela, em pixels (atual e alvo), e inclinação do eixo (rad). */
  private center = { x: 0, y: 0 };
  private tilt = TITLE_TILT;
  private centerSet = false;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    host.appendChild(this.renderer.domElement);
    // o globo só aparece quando a versão inteira (grossa) chegou: nada de pedaços trocando de resolução
    Object.assign(this.renderer.domElement.style, {
      display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'default',
      opacity: '0', transition: 'opacity 0.9s ease',
    });

    // fundo da esfera (aparece só nos polos e enquanto os blocos chegam) e contorno em tinta
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.9995, 96, 48), new THREE.MeshBasicMaterial({ color: 0xe6e9e3 }));
    base.renderOrder = 0;
    this.scene.add(base);
    this.outline = new THREE.Mesh(
      new THREE.SphereGeometry(1, 96, 48),
      new THREE.MeshBasicMaterial({ color: 0x2c3532, side: THREE.BackSide, depthWrite: false }),
    );
    this.outline.renderOrder = -1;
    this.scene.add(this.outline);
    this.rings.renderOrder = 1000;
    this.scene.add(this.rings);

    this.dir.copy(toVec({ lat: 12, lon: -30 }));
    this.dirGoal.copy(this.dir);
    this.alt = this.altGoal = TITLE_ALT;

    this.pinEl = document.createElement('div');
    this.pinEl.className = 'globe-pin';
    this.pinEl.style.display = 'none';
    host.appendChild(this.pinEl);

    const el = this.renderer.domElement;
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    this.onStatus?.('Carregando o globo…');
    this.loop();
    if (import.meta.env.DEV) (window as unknown as { __globe: GlobeView }).__globe = this;
  }

  /**
   * Troca entre a tela inicial e a escolha do lugar, com animação: o globo sai do canto,
   * endireita o eixo e se centraliza na área livre à direita do painel (insetLeft, em px).
   */
  setMode(mode: GlobeMode, insetLeft = 0): void {
    const changed = mode !== this.mode;
    this.mode = mode;
    this.inset = insetLeft;
    this.renderer.domElement.style.cursor = mode === 'pick' ? 'grab' : 'default';
    this.drag = null;
    if (changed) {
      const to = mode === 'title' ? GlobeView.clampLatTo(this.dir, 12) : this.dir.clone();
      this.fly = { from: this.dir.clone(), to, alt0: this.alt, alt1: mode === 'title' ? TITLE_ALT : PICK_ALT, t0: performance.now() };
    }
    this.resize();
  }

  /** Mesma longitude, outra latitude. */
  private static clampLatTo(v: THREE.Vector3, latDeg: number): THREE.Vector3 {
    return toVec({ lat: latDeg, lon: toLatLon(v).lon });
  }

  /** Pausa o desenho quando o globo não está na tela (durante o jogo). */
  setActive(on: boolean): void {
    this.active = on;
  }

  /** Marca o lugar escolhido: área inicial (vermelho) e até onde a cidade pode crescer (tracejado). Raios em metros. */
  setPin(p: LatLon | null, startRadius = 0, maxRadius = 0): void {
    for (const c of [...this.rings.children]) {
      this.rings.remove(c);
      (c as THREE.Mesh).geometry.dispose();
      ((c as THREE.Mesh).material as THREE.Material).dispose();
    }
    if (!p) {
      this.pin = null;
      this.pinEl.style.display = 'none';
      return;
    }
    this.pin = toVec(p);
    this.rings.position.copy(this.pin);
    this.rings.add(this.disc(startRadius, 0xff5a36), this.ring(startRadius, 0xff5a36, false), this.ring(maxRadius, 0xe0472a, true));
  }

  /** Voa até um ponto, terminando na altitude dada (em km). */
  flyTo(p: LatLon, altKm: number): void {
    this.fly = { from: this.dir.clone(), to: toVec(p), alt0: this.alt, alt1: Math.max(MIN_ALT, altKm / EARTH_KM), t0: performance.now() };
  }

  /** Leva o ponto marcado ao centro; se a câmera está longe, aproxima até caber a área de expansão. */
  focus(p: LatLon): void {
    this.flyTo(p, Math.min(this.alt * EARTH_KM, PICK_VIEW_KM));
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObs.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('wheel', this.onWheel);
    el.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    for (const t of this.tiles.values()) this.dropMesh(t);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.renderer.dispose();
    el.remove();
    this.pinEl.remove();
  }

  /** Área inicial pintada de leve. */
  private disc(radiusM: number, color: number): THREE.Mesh {
    const pts = this.circle(radiusM);
    const pos = [0, 0, 0];
    for (const p of pts) pos.push(p.x, p.y, p.z);
    const idx: number[] = [];
    for (let i = 0; i < pts.length; i++) idx.push(0, i + 1, ((i + 1) % pts.length) + 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthTest: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 999;
    return mesh;
  }

  /** Círculo no chão, em volta do marcador (coordenadas relativas ao marcador, para não tremer). */
  private ring(radiusM: number, color: number, dashed: boolean): THREE.LineLoop {
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(this.circle(radiusM)),
      dashed
        ? new THREE.LineDashedMaterial({ color, depthTest: false, transparent: true, opacity: 0.95, dashSize: 0.00014, gapSize: 0.00008 })
        : new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 }),
    );
    if (dashed) line.computeLineDistances();
    line.renderOrder = 1000;
    return line;
  }

  /** Pontos de um círculo no chão em volta do marcador, relativos a ele. */
  private circle(radiusM: number): THREE.Vector3[] {
    const pin = this.pin!;
    const east = new THREE.Vector3().crossVectors(UP, pin).normalize();
    if (east.lengthSq() < 1e-9) east.set(1, 0, 0);
    const north = new THREE.Vector3().crossVectors(pin, east).normalize();
    const ang = radiusM / 1000 / EARTH_KM;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      const p = pin.clone().multiplyScalar(Math.cos(ang))
        .addScaledVector(east, Math.sin(ang) * Math.cos(a))
        .addScaledVector(north, Math.sin(ang) * Math.sin(a));
      pts.push(p.sub(pin));
    }
    return pts;
  }

  // ——— câmera ———

  private hit(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    return this.ray.ray.intersectSphere(UNIT_SPHERE, new THREE.Vector3());
  }

  private placeCamera(): void {
    this.camera.position.copy(this.dir).multiplyScalar(1 + this.alt);
    // eixo inclinado: o "para cima" da câmera gira em volta da direção de olhar
    this.camera.up.copy(UP).applyAxisAngle(this.dir, -this.tilt);
    this.camera.lookAt(0, 0, 0);
    this.camera.near = Math.max(0.00003, this.alt * 0.3);
    this.camera.far = 1 + this.alt + 1.2;
    this.camera.updateProjectionMatrix();
    // desloca a imagem para o centro do globo cair em this.center (em vez do meio da tela)
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const m = this.camera.projectionMatrix.elements;
    m[8] -= (this.center.x / w) * 2 - 1;
    m[9] -= 1 - (this.center.y / h) * 2;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camera.updateMatrixWorld();
  }

  /** Onde o centro do globo fica na tela em cada modo. */
  private centerFor(): { x: number; y: number } {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (this.mode === 'title') {
      // canto direito, um pouco para baixo, cortado pela borda
      return w > 700 ? { x: w - 0.4 * h, y: 0.62 * h } : { x: w * 0.62, y: h * 0.62 };
    }
    const inset = w > 700 ? this.inset : 0;
    return { x: (inset + w) / 2, y: h / 2 };
  }

  /** Gira um vetor de direção em direção a outro, por uma fração do ângulo (negativa afasta). */
  private static turn(from: THREE.Vector3, to: THREE.Vector3, frac: number): THREE.Vector3 {
    const axis = new THREE.Vector3().crossVectors(from, to);
    if (axis.lengthSq() < 1e-14) return from.clone();
    const angle = from.angleTo(to) * frac;
    return from.clone().applyAxisAngle(axis.normalize(), angle).normalize();
  }

  private static clampLat(v: THREE.Vector3): THREE.Vector3 {
    const max = Math.sin((84 * Math.PI) / 180);
    if (Math.abs(v.y) > max) {
      const s = Math.sqrt((1 - max * max) / Math.max(1e-9, v.x * v.x + v.z * v.z));
      v.set(v.x * s, Math.sign(v.y) * max, v.z * s);
    }
    return v.normalize();
  }

  private readonly onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.mode !== 'pick') return;
    this.fly = null;
    const f = Math.exp(Math.max(-200, Math.min(200, e.deltaY)) * 0.0018);
    const next = Math.min(MAX_ALT, Math.max(MIN_ALT, this.altGoal * f));
    const ratio = next / this.altGoal;
    const h = this.hit(e.clientX, e.clientY);
    // aproxima no ponto do mouse: o chão debaixo do cursor fica (quase) parado
    if (h && ratio !== 1) this.dirGoal = GlobeView.clampLat(GlobeView.turn(this.dirGoal, h, 1 - ratio));
    this.altGoal = next;
  };

  private readonly onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.mode !== 'pick') return;
    this.fly = null;
    this.dirGoal.copy(this.dir);
    this.altGoal = this.alt;
    this.drag = { grab: this.hit(e.clientX, e.clientY), x: e.clientX, y: e.clientY, moved: 0 };
    this.renderer.domElement.style.cursor = 'grabbing';
  };

  private readonly onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    d.moved += Math.hypot(e.clientX - d.x, e.clientY - d.y);
    const px = e.clientX - d.x, py = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    const now = this.hit(e.clientX, e.clientY);
    if (d.grab && now) {
      // gira o mundo para o ponto agarrado voltar para baixo do cursor
      const q = new THREE.Quaternion().setFromUnitVectors(now.clone().normalize(), d.grab.clone().normalize());
      this.dir.applyQuaternion(q);
    } else {
      // fora do globo: gira pelo deslocamento do mouse
      const k = (this.alt * 1.2) / Math.max(1, this.host.clientHeight);
      const east = new THREE.Vector3().crossVectors(UP, this.dir).normalize();
      this.dir.applyAxisAngle(UP, -px * k * 2).applyAxisAngle(east, -py * k * 2);
    }
    GlobeView.clampLat(this.dir);
    this.dirGoal.copy(this.dir);
    this.placeCamera();
  };

  private readonly onUp = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.renderer.domElement.style.cursor = 'grab';
    if (d.moved > 5 || e.target !== this.renderer.domElement) return;
    const h = this.hit(e.clientX, e.clientY);
    if (!h) return;
    const p = toLatLon(h);
    if (Math.abs(p.lat) > 84) return; // fora da cobertura do relevo
    this.onPick?.(p);
  };

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.active) return;
    const now = performance.now();
    // posição na tela e inclinação deslizam até o alvo do modo
    const goal = this.centerFor();
    if (!this.centerSet) {
      this.center = { ...goal };
      this.centerSet = true;
    }
    this.center.x += (goal.x - this.center.x) * 0.07;
    this.center.y += (goal.y - this.center.y) * 0.07;
    this.tilt += ((this.mode === 'title' ? TITLE_TILT : 0) - this.tilt) * 0.07;
    if (this.fly) {
      const t = Math.min(1, (now - this.fly.t0) / 1600);
      const k = t * t * (3 - 2 * t);
      const angle = this.fly.from.angleTo(this.fly.to);
      const lift = Math.sin(Math.PI * k) * Math.min(1.2, angle * 0.6);
      this.alt = Math.exp(Math.log(this.fly.alt0) * (1 - k) + Math.log(this.fly.alt1) * k) + lift * Math.max(0, 1 - this.fly.alt1);
      this.dir = GlobeView.turn(this.fly.from, this.fly.to, k);
      if (t >= 1) {
        this.alt = this.fly.alt1;
        this.dir.copy(this.fly.to);
        this.fly = null;
      }
      this.altGoal = this.alt;
      this.dirGoal.copy(this.dir);
    } else if (!this.drag) {
      const spin = this.mode === 'title';
      if (spin) this.dirGoal.applyAxisAngle(UP, 0.0016);
      this.alt += (this.altGoal - this.alt) * 0.2;
      this.dir = GlobeView.turn(this.dir, this.dirGoal, 0.2);
      if (spin) this.dir.copy(this.dirGoal);
    }
    this.placeCamera();
    this.updateTiles();
    this.placePin();
    // contorno com uns 1,5 px de espessura em qualquer distância
    const px = (2 * Math.tan(((FOV / 2) * Math.PI) / 180) * this.alt) / Math.max(1, this.host.clientHeight);
    this.outline.scale.setScalar(1 + px * 1.5);
    this.renderer.render(this.scene, this.camera);
  };

  private placePin(): void {
    if (!this.pin) return;
    const visible = this.mode === 'pick' && this.pin.dot(this.camera.position) > 1;
    this.rings.visible = visible;
    if (!visible) {
      this.pinEl.style.display = 'none';
      return;
    }
    const p = this.pin.clone().project(this.camera);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.pinEl.style.display = 'block';
    this.pinEl.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
  }

  // ——— blocos ———

  private tile(z: number, x: number, y: number): Tile {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) {
      const corners = [
        toVec({ lat: tileLat(y, z), lon: tileLon(x, z) }),
        toVec({ lat: tileLat(y, z), lon: tileLon(x + 1, z) }),
        toVec({ lat: tileLat(y + 1, z), lon: tileLon(x, z) }),
        toVec({ lat: tileLat(y + 1, z), lon: tileLon(x + 1, z) }),
        toVec({ lat: tileLat(y + 0.5, z), lon: tileLon(x, z) }),
        toVec({ lat: tileLat(y + 0.5, z), lon: tileLon(x + 1, z) }),
        toVec({ lat: tileLat(y, z), lon: tileLon(x + 0.5, z) }),
        toVec({ lat: tileLat(y + 1, z), lon: tileLon(x + 0.5, z) }),
      ];
      const center = toVec({ lat: tileLat(y + 0.5, z), lon: tileLon(x + 0.5, z) });
      const radius = Math.max(...corners.map((c) => c.distanceTo(center))) * 1.05;
      t = { key, z, x, y, center, radius, state: 'idle', failedAt: 0, mesh: null, used: 0 };
      this.tiles.set(key, t);
    }
    return t;
  }

  private updateTiles(): void {
    this.frameNo++;
    const cam = this.camera.position;
    const camLen = cam.length();
    const horizon = Math.acos(Math.min(1, 1 / camLen));
    const camDir = cam.clone().normalize();
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const pxPerUnit = this.host.clientHeight / (2 * Math.tan(((FOV / 2) * Math.PI) / 180));
    const wanted: Tile[] = [];
    const sphere = new THREE.Sphere();

    const visit = (z: number, x: number, y: number) => {
      const t = this.tile(z, x, y);
      if (camDir.angleTo(t.center) - t.radius > horizon + 0.02) return;
      sphere.set(t.center, t.radius);
      if (!this.frustum.intersectsSphere(sphere)) return;
      const dist = Math.max(cam.distanceTo(t.center) - t.radius, this.alt * 0.5);
      const edgePx = ((t.radius * 2) / 1.41 / dist) * pxPerUnit;
      // na tela inicial o globo fica na versão grossa, que já está toda carregada
      if (edgePx > SPLIT_PX && z < (this.mode === 'title' ? MIN_Z : MAX_Z)) {
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) visit(z + 1, x * 2 + dx, y * 2 + dy);
      } else wanted.push(t);
    };
    const n = 2 ** MIN_Z;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) visit(MIN_Z, x, y);

    // o que desenhar: o bloco pronto ou, enquanto não chega, o ancestral pronto mais próximo
    const draw = new Set<Tile>();
    const need = new Set<Tile>();
    // a Terra inteira na versão grossa vem primeiro, antes de mostrar o globo
    if (!this.rootsReady) {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const r = this.tile(MIN_Z, x, y);
        if (r.state !== 'ready') need.add(r);
      }
    }
    for (const t of wanted) {
      let a: Tile | null = t;
      for (let z = t.z; z >= MIN_Z; z--) {
        const anc = this.tile(z, t.x >> (t.z - z), t.y >> (t.z - z));
        if (anc.state !== 'ready') need.add(anc);
        // ancestral grosso demais vira borrão gigante (com nomes enormes): melhor o fundo liso
        if (anc.state === 'ready' && a && t.z - z <= 4) {
          draw.add(anc);
          a = null;
        }
      }
    }
    for (const t of this.tiles.values()) {
      if (t.mesh) t.mesh.visible = draw.has(t);
      if (draw.has(t)) t.used = this.frameNo;
    }

    // baixar: primeiro os grossos (para ter algo na tela), depois os perto do centro
    const now = performance.now();
    const queue = [...need].filter((t) => t.state === 'idle' || (t.state === 'failed' && now - t.failedAt > 15000));
    queue.sort((a, b) => a.z - b.z || camDir.angleTo(a.center) - camDir.angleTo(b.center));
    for (const t of queue) {
      if (this.loading >= (this.rootsReady ? MAX_LOADING : 16)) break;
      void this.load(t);
    }

    // o globo aparece (com um esmaecer) quando a Terra inteira chegou na versão grossa
    if (!this.rootsReady) {
      if (this.frameNo === 2) this.onStatus?.('Carregando o globo…');
      let all = true;
      for (let y = 0; y < n && all; y++) for (let x = 0; x < n && all; x++) all = this.tile(MIN_Z, x, y).state === 'ready';
      if (all) {
        this.rootsReady = true;
        this.renderer.domElement.style.opacity = '1';
        this.onStatus?.(null);
      }
    }
    this.evict(draw);
  }

  private async load(t: Tile): Promise<void> {
    t.state = 'loading';
    this.loading++;
    try {
      const vz = Math.min(t.z, VECTOR_MAX_ZOOM);
      const vx = t.x >> (t.z - vz), vy = t.y >> (t.z - vz);
      const [elev, vt] = await Promise.allSettled([fetchElevationTile(t.z, t.x, t.y), fetchVectorTile(vz, vx, vy)]);
      if (this.disposed) return;
      if (elev.status === 'rejected' && vt.status === 'rejected') throw new Error('bloco falhou');
      const canvas = paintTile({
        z: t.z, x: t.x, y: t.y,
        elev: elev.status === 'fulfilled' ? elev.value : null,
        vt: vt.status === 'fulfilled' && vt.value ? { tile: vt.value, z: vz, x: vx, y: vy } : null,
      });
      this.makeMesh(t, canvas);
      t.state = 'ready';
    } catch {
      t.state = 'failed';
      t.failedAt = performance.now();
    } finally {
      this.loading--;
    }
  }

  /** Malha do bloco em coordenadas relativas ao centro dele (precisão boa mesmo bem perto do chão). */
  private makeMesh(t: Tile, canvas: HTMLCanvasElement): void {
    const seg = t.z <= 4 ? 32 : 16;
    const pos = new Float32Array((seg + 1) * (seg + 1) * 3);
    const uv = new Float32Array((seg + 1) * (seg + 1) * 2);
    let p = 0, q = 0;
    for (let j = 0; j <= seg; j++) {
      const lat = tileLat(t.y + j / seg, t.z);
      for (let i = 0; i <= seg; i++) {
        const v = toVec({ lat, lon: tileLon(t.x + i / seg, t.z) }).sub(t.center);
        pos[p++] = v.x; pos[p++] = v.y; pos[p++] = v.z;
        uv[q++] = i / seg; uv[q++] = 1 - j / seg;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * (seg + 1) + i, b = a + seg + 1, c = b + 1, d = a + 1;
        idx.push(a, b, c, a, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    // sem teste de profundidade: os blocos estão todos na mesma esfera e o mais detalhado vem por cima
    const mat = new THREE.MeshBasicMaterial({ map: tex, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(t.center);
    mesh.renderOrder = 10 + t.z;
    mesh.visible = false;
    this.scene.add(mesh);
    t.mesh = mesh;
  }

  private dropMesh(t: Tile): void {
    if (!t.mesh) return;
    this.scene.remove(t.mesh);
    t.mesh.geometry.dispose();
    const m = t.mesh.material as THREE.MeshBasicMaterial;
    m.map?.dispose();
    m.dispose();
    t.mesh = null;
  }

  /** Joga fora os blocos que não aparecem há mais tempo quando a memória enche. */
  private evict(draw: Set<Tile>): void {
    const ready = [...this.tiles.values()].filter((t) => t.state === 'ready' && t.z > MIN_Z && !draw.has(t));
    const total = ready.length + draw.size;
    if (total <= MAX_CACHE) return;
    ready.sort((a, b) => a.used - b.used);
    for (const t of ready.slice(0, total - MAX_CACHE + 20)) {
      this.dropMesh(t);
      t.state = 'idle';
    }
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.placeCamera();
  }
}
