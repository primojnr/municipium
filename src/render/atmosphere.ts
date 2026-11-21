// Atmosfera compartilhada por tudo o que é desenhado com shader próprio: sol, dia ou noite, céu,
// névoa da distância e o relógio (para a água correr). Os valores de cor são os da tela (sRGB).

import * as THREE from 'three';

export interface Atmosphere {
  [name: string]: THREE.IUniform;
  /** Direção do sol (x leste, y cima, z sul). */
  uSun: THREE.IUniform<THREE.Vector3>;
  /** 1 de dia, 0 de noite. */
  uDay: THREE.IUniform<number>;
  /** Cor do céu no alto e da névoa no horizonte. */
  uZenith: THREE.IUniform<THREE.Vector3>;
  uFogColor: THREE.IUniform<THREE.Vector3>;
  uFogDensity: THREE.IUniform<number>;
  /** Segundos desde que a cena abriu. */
  uTime: THREE.IUniform<number>;
}

/** Luz padrão (de noroeste, alta). */
export const DEFAULT_SUN = new THREE.Vector3(-0.45, 0.78, -0.42).normalize();

const ZENITH_DAY = new THREE.Vector3(0.43, 0.62, 0.84);
const HAZE_DAY = new THREE.Vector3(0.80, 0.86, 0.89);
const ZENITH_NIGHT = new THREE.Vector3(0.03, 0.05, 0.11);
const HAZE_NIGHT = new THREE.Vector3(0.09, 0.12, 0.2);
const HAZE_DUSK = new THREE.Vector3(0.93, 0.66, 0.47);

export function makeAtmosphere(): Atmosphere {
  return {
    uSun: { value: DEFAULT_SUN.clone() },
    uDay: { value: 1 },
    uZenith: { value: ZENITH_DAY.clone() },
    uFogColor: { value: HAZE_DAY.clone() },
    uFogDensity: { value: 3.2e-5 },
    uTime: { value: 0 },
  };
}

/** Atualiza céu e névoa pela altura do sol. */
export function setDaylight(a: Atmosphere, sun: THREE.Vector3, day: number): void {
  a.uSun.value.copy(sun);
  a.uDay.value = day;
  // sol baixo: horizonte alaranjado
  const dusk = day * (1 - THREE.MathUtils.smoothstep(sun.y, 0.05, 0.3));
  a.uZenith.value.copy(ZENITH_NIGHT).lerp(ZENITH_DAY, day);
  a.uFogColor.value.copy(HAZE_NIGHT).lerp(HAZE_DAY, day).lerp(HAZE_DUSK, dusk * 0.7);
}

/** Ruído suave em coordenadas de mundo (sem seno, para não perder precisão longe da origem). */
export const NOISE_GLSL = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + 11.7;
      a *= 0.5;
    }
    return s / 0.9375;
  }
`;

/** Névoa da distância, igual à dos materiais prontos do three (exponencial ao quadrado). */
export const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  vec3 applyFog(vec3 c, vec3 w) {
    float d = length(cameraPosition - w) * uFogDensity;
    return mix(c, uFogColor, 1.0 - exp(-d * d));
  }
`;
