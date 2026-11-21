// Vento: traços finos correndo por cima do terreno na direção do vento, mais rápidos quanto mais forte.
// O tempo é acelerado (uns 100×) para dar para ver o movimento numa área de quilômetros.

import * as THREE from 'three';
import type { Layer } from '../data/place';

const COUNT = 900;
/** Metade do lado do quadrado onde os traços correm (m). */
const SPREAD = 5000;
const TIME_SCALE = 200;
const LIFE = 4; // segundos de tela

export class WindField {
  private readonly lines: THREE.LineSegments;
  private readonly pos = new Float32Array(COUNT * 6);
  private readonly col = new Float32Array(COUNT * 8);
  private readonly px = new Float32Array(COUNT);
  private readonly pz = new Float32Array(COUNT);
  private readonly age = new Float32Array(COUNT);
  private dir = new THREE.Vector2();
  private speed = 0;
  private last = 0;
  private ground: Layer[] = [];

  constructor(private readonly scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    this.lines = new THREE.LineSegments(geo, mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.renderOrder = 5;
    scene.add(this.lines);
    for (let i = 0; i < COUNT; i++) this.respawn(i, Math.random() * LIFE);
  }

  /** Camadas de onde vem a altura do chão: a detalhada primeiro, depois o horizonte. */
  setGround(...layers: (Layer | null)[]): void {
    this.ground = layers.filter((l): l is Layer => !!l);
  }

  set(fromDeg: number | null, kmh: number): void {
    this.lines.visible = fromDeg !== null && kmh > 0;
    if (fromDeg === null) return;
    // vai para o lado oposto de onde vem; norte é -z
    const to = ((fromDeg + 180) * Math.PI) / 180;
    this.dir.set(Math.sin(to), -Math.cos(to));
    this.speed = (kmh / 3.6) * TIME_SCALE;
    this.last = performance.now();
  }

  private respawn(i: number, age = 0): void {
    this.px[i] = (Math.random() * 2 - 1) * SPREAD;
    this.pz[i] = (Math.random() * 2 - 1) * SPREAD;
    this.age[i] = age;
  }

  /** Altura do chão (m) num ponto, interpolada na grade. */
  private heightAt(x: number, z: number): number {
    for (const l of this.ground) {
      const c = (x + l.half) / l.step, r = (z + l.half) / l.step;
      if (c < 0 || r < 0 || c > l.n - 1 || r > l.n - 1) continue;
      const c0 = Math.min(l.n - 2, Math.floor(c)), r0 = Math.min(l.n - 2, Math.floor(r));
      const fc = c - c0, fr = r - r0;
      const at = (rr: number, cc: number) => {
        const i = rr * l.n + cc;
        return l.sea[i] ? 0 : l.heights[i];
      };
      return (at(r0, c0) * (1 - fc) + at(r0, c0 + 1) * fc) * (1 - fr) + (at(r0 + 1, c0) * (1 - fc) + at(r0 + 1, c0 + 1) * fc) * fr;
    }
    return 0;
  }

  update(): void {
    if (!this.lines.visible) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const tail = Math.max(260, this.speed * 0.8);
    for (let i = 0; i < COUNT; i++) {
      this.age[i] += dt;
      this.px[i] += this.dir.x * this.speed * dt;
      this.pz[i] += this.dir.y * this.speed * dt;
      if (this.age[i] > LIFE || Math.abs(this.px[i]) > SPREAD || Math.abs(this.pz[i]) > SPREAD) this.respawn(i);
      const x = this.px[i], z = this.pz[i];
      const tx = x - this.dir.x * tail, tz = z - this.dir.y * tail;
      this.pos.set([x, this.heightAt(x, z) + 25, z, tx, this.heightAt(tx, tz) + 25, tz], i * 6);
      // nasce e some aos poucos
      const a = Math.sin((Math.min(this.age[i], LIFE) / LIFE) * Math.PI) * 0.9;
      this.col.set([0.12, 0.2, 0.26, a, 0.12, 0.2, 0.26, 0], i * 8);
    }
    const g = this.lines.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.lines);
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
  }
}
