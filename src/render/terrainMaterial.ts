// Material do terreno no estilo de prancha: papel, sombreado suave, curvas de nível e água chapada.
// Escala sempre 1:1 (sem exagero vertical). O mesmo material serve à área jogável e ao horizonte.

import * as THREE from 'three';

export interface TerrainUniforms {
  [name: string]: THREE.IUniform;
  uInterval: THREE.IUniform<number>;
  uMinAlt: THREE.IUniform<number>;
  uMaxAlt: THREE.IUniform<number>;
  /** Raio da área jogável: fora dela o terreno fica esmaecido. */
  uRadius: THREE.IUniform<number>;
  /** Até onde a cidade pode crescer: linha tracejada. 0 = não desenha. */
  uMax: THREE.IUniform<number>;
  /** Furo quadrado no meio (onde a camada detalhada assume). 0 = sem furo. */
  uHole: THREE.IUniform<number>;
  /** Distância em que o horizonte some no papel. 0 = não some. */
  uFade: THREE.IUniform<number>;
  uMask: THREE.IUniform<THREE.Texture | null>;
  uPaper: THREE.IUniform<THREE.Vector3>;
  /** Direção do sol (x leste, y cima, z sul), quanto de dia (1) ou noite (0) e força do sombreado. */
  uSun: THREE.IUniform<THREE.Vector3>;
  uDay: THREE.IUniform<number>;
  uShade: THREE.IUniform<number>;
  /** Escoamento da chuva (0..1, logarítmico) e intensidade da chuva simulada (0 = sem chuva). */
  uFlow: THREE.IUniform<THREE.Texture | null>;
  uRain: THREE.IUniform<number>;
}

/** Intervalo "redondo" entre curvas, para ter umas 40 linhas no desnível do lugar. */
export function contourInterval(range: number): number {
  const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  const target = Math.max(range, 1) / 40;
  return nice.find((v) => v >= target) ?? 500;
}

/** Luz padrão (de noroeste, alta), a mesma de antes da simulação de sol. */
export const DEFAULT_SUN = new THREE.Vector3(-0.55, 0.75, -0.35).normalize();
const NO_FLOW = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
NO_FLOW.needsUpdate = true;

export function makeTerrainMaterial(): THREE.ShaderMaterial & { uniforms: TerrainUniforms } {
  const uniforms: TerrainUniforms = {
    uInterval: { value: 10 },
    uMinAlt: { value: 0 },
    uMaxAlt: { value: 100 },
    uRadius: { value: 2500 },
    uMax: { value: 0 },
    uHole: { value: 0 },
    uFade: { value: 0 },
    uMask: { value: null },
    // valores crus (sem conversão de cor), iguais ao fundo da tela
    uPaper: { value: new THREE.Vector3(0xf3 / 255, 0xf4 / 255, 0xf1 / 255) },
    uSun: { value: DEFAULT_SUN.clone() },
    uDay: { value: 1 },
    uShade: { value: 0.24 },
    uFlow: { value: NO_FLOW },
    uRain: { value: 0 },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uInterval;
      uniform float uMinAlt;
      uniform float uMaxAlt;
      uniform float uRadius;
      uniform float uMax;
      uniform float uHole;
      uniform float uFade;
      uniform sampler2D uMask;
      uniform vec3 uPaper;
      uniform vec3 uSun;
      uniform float uDay;
      uniform float uShade;
      uniform sampler2D uFlow;
      uniform float uRain;
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vUv;

      float isoLine(float v, float widthPx) {
        float g = abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 1e-5);
        return 1.0 - min(g / widthPx, 1.0);
      }

      void main() {
        float edge = max(abs(vW.x), abs(vW.z));
        if (uHole > 0.0 && edge < uHole) discard;

        float e = vW.y;
        vec3 n = normalize(vN);
        float sh = clamp(dot(n, uSun), 0.0, 1.0);

        float r = length(vW.xz);
        float fw = max(fwidth(r), 1e-3);
        float outside = smoothstep(uRadius, uRadius + fw * 2.0, r);

        // terra: tom pela altitude, sombreado e curvas de nível (mais fracas fora da área jogável)
        float t = clamp((e - uMinAlt) / max(uMaxAlt - uMinAlt, 1.0), 0.0, 1.0);
        vec3 low = vec3(0.885, 0.93, 0.86);
        vec3 high = vec3(0.968, 0.966, 0.955);
        vec3 col = mix(low, high, smoothstep(0.0, 0.8, t)) * (1.0 - uShade + uShade * 1.1 * sh);
        vec3 ink = vec3(0.50, 0.56, 0.53);
        float strength = mix(1.0, 0.5, outside);
        col = mix(col, ink, isoLine(e / uInterval, 1.0) * 0.38 * strength);
        col = mix(col, ink * 0.8, isoLine(e / (uInterval * 5.0), 1.3) * 0.55 * strength);

        // água: só pela máscara (mar já suavizado + rios e lagos), chapada e sem curvas
        float wm = texture2D(uMask, vUv).r;
        float wet = smoothstep(0.5 - fwidth(wm), 0.5 + fwidth(wm), wm);
        col = mix(col, vec3(0.70, 0.84, 0.88), wet);
        float shore = 1.0 - min(abs(wm - 0.5) / max(fwidth(wm) * 1.2, 1e-4), 1.0);
        col = mix(col, vec3(0.30, 0.53, 0.60), shore * 0.8);

        // chuva: onde a água escorre vira enxurrada; quanto mais forte a chuva, mais caminhos enchem
        if (uRain > 0.0) {
          float fl = texture2D(uFlow, vUv).r;
          float th = 0.88 - 0.5 * sqrt(uRain);
          float flood = smoothstep(th, th + 0.12, fl) * (1.0 - outside);
          col *= 1.0 - 0.1 * uRain;
          col = mix(col, vec3(0.16, 0.45, 0.72), flood * 0.8);
        }
        // noite: tudo vai para um azul escuro
        col = mix(col * vec3(0.32, 0.38, 0.55), col, uDay);

        // fora da área jogável: esmaecido, com o contorno do município
        col = mix(col, mix(col, uPaper, 0.55), outside);
        float ring = 1.0 - min(abs(r - uRadius) / (fw * 1.2), 1.0);
        col = mix(col, vec3(0.13, 0.16, 0.15), ring * 0.9);
        if (uMax > 0.0) {
          // tracejado: uns 90 traços na volta
          float dash = step(0.45, fract(atan(vW.z, vW.x) / 6.2831853 * 90.0));
          float maxRing = 1.0 - min(abs(r - uMax) / (fw * 1.0), 1.0);
          col = mix(col, vec3(0.17, 0.21, 0.2), maxRing * dash * 0.75);
        }

        // horizonte: some no papel aos poucos
        if (uFade > 0.0) col = mix(col, uPaper, smoothstep(uFade * 0.66, uFade * 0.98, r));

        gl_FragColor = vec4(col, 1.0);
      }`,
  }) as THREE.ShaderMaterial & { uniforms: TerrainUniforms };
}
