// Material do terreno: chão de verdade em vez de prancha. Campo, mata, roça, rocha e solo exposto
// vêm da cobertura do OpenStreetMap e da declividade; a água corre no sentido do rio, com reflexo do
// céu, brilho do sol e espuma na margem. Escala sempre 1:1. O mesmo material serve à área jogável e
// ao horizonte, que se perde na névoa.

import * as THREE from 'three';
import { type Atmosphere, FOG_GLSL, NOISE_GLSL } from './atmosphere';

export interface TerrainUniforms {
  [name: string]: THREE.IUniform;
  /** Raio da área jogável: fora dela o terreno fica enevoado. */
  uRadius: THREE.IUniform<number>;
  /** Até onde a cidade pode crescer: linha tracejada. 0 = não desenha. */
  uMax: THREE.IUniform<number>;
  /** Furo quadrado no meio (onde a camada detalhada assume). 0 = sem furo. */
  uHole: THREE.IUniform<number>;
  /** Distância em que o horizonte some na névoa. 0 = não some. */
  uFade: THREE.IUniform<number>;
  /** Máscara da água e a mesma borrada (fundura aproximada e margem). */
  uMask: THREE.IUniform<THREE.Texture | null>;
  uMaskBlur: THREE.IUniform<THREE.Texture | null>;
  uCover: THREE.IUniform<THREE.Texture | null>;
  uFields: THREE.IUniform<THREE.Texture | null>;
  uRivers: THREE.IUniform<THREE.Texture | null>;
  /** Escoamento da chuva (0..1, logarítmico) e intensidade da chuva simulada (0 = sem chuva). */
  uFlow: THREE.IUniform<THREE.Texture | null>;
  uRain: THREE.IUniform<number>;
}

const black = () => {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
export const NO_TEXTURE = black();

/**
 * Textura de perto do chão, repetida: folhas de capim curtas em tons de cinza (é só um
 * multiplicador de claro e escuro), com touceiras e falhas. Desenhada uma vez, sem arquivo.
 */
let detail: THREE.CanvasTexture | null = null;
function grassDetail(): THREE.CanvasTexture {
  if (detail) return detail;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,128)';
  ctx.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // manchas largas (touceiras e falhas)
  for (let i = 0; i < 140; i++) {
    const x = rnd() * S, y = rnd() * S, r = 10 + rnd() * 40, v = 96 + rnd() * 70;
    for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
    }
  }
  // folhas: risquinhos inclinados, claros e escuros
  ctx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * S, y = rnd() * S, len = 3 + rnd() * 7, ang = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
    const v = rnd() < 0.5 ? 60 + rnd() * 50 : 170 + rnd() * 70;
    ctx.strokeStyle = `rgba(${v},${v},${v},0.7)`;
    ctx.lineWidth = 0.8 + rnd() * 1.2;
    for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.lineTo(x + dx + Math.cos(ang) * len, y + dy + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  detail = new THREE.CanvasTexture(c);
  detail.colorSpace = THREE.NoColorSpace;
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.anisotropy = 8;
  return detail;
}

export function makeTerrainMaterial(atmo: Atmosphere): THREE.ShaderMaterial & { uniforms: TerrainUniforms & Atmosphere } {
  const own: TerrainUniforms = {
    uRadius: { value: 2500 },
    uMax: { value: 0 },
    uHole: { value: 0 },
    uFade: { value: 0 },
    uMask: { value: NO_TEXTURE },
    uMaskBlur: { value: NO_TEXTURE },
    uCover: { value: NO_TEXTURE },
    uFields: { value: NO_TEXTURE },
    uRivers: { value: NO_TEXTURE },
    uFlow: { value: NO_TEXTURE },
    uRain: { value: 0 },
    uDetail: { value: grassDetail() },
  };
  return new THREE.ShaderMaterial({
    // a atmosfera é o mesmo objeto em todos os materiais: mudar o sol muda tudo junto
    uniforms: { ...own, ...atmo },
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
      uniform float uRadius;
      uniform float uMax;
      uniform float uHole;
      uniform float uFade;
      uniform sampler2D uMask;
      uniform sampler2D uMaskBlur;
      uniform sampler2D uCover;
      uniform sampler2D uFields;
      uniform sampler2D uRivers;
      uniform sampler2D uFlow;
      uniform sampler2D uDetail;
      uniform float uRain;
      uniform vec3 uSun;
      uniform float uDay;
      uniform vec3 uZenith;
      uniform float uTime;
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vUv;
      ${NOISE_GLSL}
      ${FOG_GLSL}

      void main() {
        float edge = max(abs(vW.x), abs(vW.z));
        if (uHole > 0.0 && edge < uHole) discard;

        vec3 n = normalize(vN);
        vec2 wp = vW.xz;
        float r = length(wp);
        float fw = max(fwidth(r), 1e-3);
        float outside = smoothstep(uRadius, uRadius + fw * 2.0, r);
        float big = fbm(wp / 420.0);
        float mid = fbm(wp / 55.0 + 17.0);
        float fine = vnoise(wp / 3.5);

        // campo: verde que seca em manchas
        vec3 lush = vec3(0.40, 0.54, 0.25);
        vec3 dry = vec3(0.64, 0.63, 0.38);
        vec3 col = mix(lush, dry, smoothstep(0.38, 0.78, big * 0.75 + mid * 0.45 - 0.1));
        col *= 0.9 + 0.18 * fine;
        // de perto: capim em duas escalas (a textura some sozinha de longe, pela média dos mipmaps)
        float d0 = texture2D(uDetail, wp / 1.8).r, d1 = texture2D(uDetail, wp / 6.0 + 0.21).r, d2 = texture2D(uDetail, wp / 23.0 + 0.37).r;
        float grain = (d0 - 0.5) * 0.5 + (d1 - 0.5) * 0.7 + (d2 - 0.5) * 0.45;
        col *= 1.0 + grain;
        // touceiras mais secas e mais verdes
        col = mix(col, col * vec3(1.12, 1.06, 0.78), smoothstep(0.55, 0.75, d2) * 0.5);
        col = mix(col, col * vec3(0.85, 1.05, 0.85), smoothstep(0.45, 0.25, d1) * 0.4);

        vec3 cv = texture2D(uCover, vUv).rgb;
        vec4 fd4 = texture2D(uFields, vUv);
        vec3 fd = fd4.rgb;
        // chão de mata, escuro (as árvores vêm por cima na área jogável)
        vec3 wood = vec3(0.20, 0.32, 0.15) * (0.85 + 0.3 * mid);
        col = mix(col, wood, smoothstep(0.25, 0.85, cv.r));
        // roça: a cor de cada uma e as fileiras, cada roça numa direção
        float field = fd4.a * (1.0 - cv.r);
        float ang = (fd.r * 7.0 + fd.g * 13.0) * 6.2831;
        float rows = 0.5 + 0.5 * sin(dot(wp, vec2(cos(ang), sin(ang))) * 6.2831 / 3.2);
        col = mix(col, fd * (0.9 + 0.14 * rows) * (0.95 + 0.1 * fine), field);
        // rocha e areia
        vec3 rock = vec3(0.60, 0.58, 0.54) * (0.82 + 0.3 * mid);
        col = mix(col, rock, smoothstep(0.25, 0.85, cv.b));
        // encosta: solo exposto e, mais em pé, rocha
        float slope = 1.0 - n.y;
        vec3 soil = vec3(0.55, 0.44, 0.31) * (0.9 + 0.2 * fine);
        col = mix(col, soil, smoothstep(0.16, 0.3, slope + (mid - 0.5) * 0.1) * 0.7);
        col = mix(col, rock, smoothstep(0.36, 0.52, slope));
        // altitude: rocha e neve no alto das serras
        float e = vW.y;
        col = mix(col, rock, smoothstep(2300.0, 2900.0, e + mid * 250.0));
        col = mix(col, vec3(0.95, 0.96, 0.98), smoothstep(3200.0, 3600.0, e + mid * 300.0) * smoothstep(0.6, 0.3, slope));

        // margem: barranco de terra e areia junto da água
        float wm = texture2D(uMask, vUv).r;
        float depth = texture2D(uMaskBlur, vUv).r;
        float wet = smoothstep(0.5 - fwidth(wm), 0.5 + fwidth(wm), wm);
        col = mix(col, vec3(0.62, 0.56, 0.43) * (0.9 + 0.2 * fine), smoothstep(0.12, 0.4, depth) * (1.0 - wet) * 0.75);

        // luz: céu por cima, sol de lado
        float sh = max(dot(n, uSun), 0.0);
        vec3 sunCol = mix(vec3(1.0, 0.72, 0.5), vec3(1.0, 0.96, 0.88), smoothstep(0.05, 0.35, uSun.y));
        vec3 land = col * (uZenith * 0.75 * (0.55 + 0.45 * n.y) + sunCol * 0.82 * sh);

        // água: corre no sentido do rio; lago e mar só ondulam com o vento
        vec4 rv = texture2D(uRivers, vUv);
        vec2 flow = (rv.rg * 2.0 - 1.0) * rv.a;
        vec2 f = dot(flow, flow) > 0.01 ? flow * 1.8 : vec2(0.25, 0.15);
        float period = 5.0;
        float ph0 = fract(uTime / period), ph1 = fract(uTime / period + 0.5);
        float w0 = 1.0 - abs(1.0 - 2.0 * ph0);
        float rip0 = fbm((wp - f * ph0 * period) / 6.0);
        float rip1 = fbm((wp - f * ph1 * period) / 6.0 + 5.3);
        float ripple = rip0 * w0 + rip1 * (1.0 - w0);
        float slow = vnoise((wp + uTime * vec2(0.6, 0.4)) / 23.0);
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
        vec3 shallow = vec3(0.31, 0.50, 0.47), deepC = vec3(0.12, 0.29, 0.36);
        vec3 water = mix(shallow, deepC, smoothstep(0.55, 0.95, depth));
        water *= 0.82 + 0.32 * ripple + 0.08 * slow;
        water = mix(water, uFogColor, 0.15 + fres * 0.55);
        // brilho do sol: pontinhos nas cristas
        float glint = pow(clamp((ripple - 0.55) * 2.6, 0.0, 1.0), 3.0) * smoothstep(0.0, 0.2, uSun.y);
        water += sunCol * glint * 0.5;
        // espuma na beira e onde a correnteza é forte
        float foam = smoothstep(0.66, 0.52, depth) * smoothstep(0.5, 0.72, ripple);
        water = mix(water, vec3(0.9, 0.93, 0.92), foam * (0.35 + 0.3 * rv.a));
        water *= 0.35 + 0.65 * uDay;

        col = mix(land, water, wet);

        // chuva: onde a água escorre vira enxurrada; quanto mais forte a chuva, mais caminhos enchem
        if (uRain > 0.0) {
          float fl = texture2D(uFlow, vUv).r;
          float th = 0.88 - 0.5 * sqrt(uRain);
          float flood = smoothstep(th, th + 0.12, fl) * (1.0 - outside);
          col *= 1.0 - 0.25 * uRain;
          col = mix(col, vec3(0.42, 0.36, 0.26), flood * 0.85);
        }
        // noite: azul escuro
        col = mix(col * vec3(0.2, 0.25, 0.42), col, uDay);

        // fora da área jogável: enevoado, com o contorno do município
        col = mix(col, mix(col, uFogColor, 0.35), outside);
        float ring = 1.0 - min(abs(r - uRadius) / (fw * 1.5), 1.0);
        col = mix(col, vec3(1.0, 0.98, 0.94), ring * 0.75);
        if (uMax > 0.0) {
          float dash = step(0.45, fract(atan(vW.z, vW.x) / 6.2831853 * 90.0));
          float maxRing = 1.0 - min(abs(r - uMax) / (fw * 1.2), 1.0);
          col = mix(col, vec3(1.0), maxRing * dash * 0.6);
        }

        // horizonte: some na névoa perto da borda
        if (uFade > 0.0) col = mix(col, uFogColor, smoothstep(uFade * 0.7, uFade * 0.98, edge));
        gl_FragColor = vec4(applyFog(col, vW), 1.0);
      }`,
  }) as THREE.ShaderMaterial & { uniforms: TerrainUniforms & Atmosphere };
}
