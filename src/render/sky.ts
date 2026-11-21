// Céu: cúpula que acompanha a câmera, azul no alto, névoa no horizonte e um brilho em volta do sol.

import * as THREE from 'three';
import type { Atmosphere } from './atmosphere';

export function makeSky(atmo: Atmosphere): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmo },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 w = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uDay;
      uniform vec3 uZenith;
      uniform vec3 uFogColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uFogColor, uZenith, pow(smoothstep(0.0, 0.6, up), 0.7));
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.88, 0.7) * (pow(s, 60.0) * 0.6 + pow(s, 6.0) * 0.12) * uDay;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  // sempre em volta da câmera, dentro do alcance dela
  sky.onBeforeRender = (_r, _s, cam) => {
    sky.position.copy(cam.position);
    sky.scale.setScalar((cam as THREE.PerspectiveCamera).far * 0.9);
    sky.updateMatrixWorld();
  };
  return sky;
}
