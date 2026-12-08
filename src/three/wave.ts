import * as THREE from 'three';
import { startLoop } from './shared';

/**
 * Home: a landscape of sound. A wide field of light points rolls like an audio wave toward
 * the horizon and ripples out from wherever the pointer is.
 */
export function mountWave(canvas: HTMLCanvasElement) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 2.1, 7);
  camera.lookAt(0, 0, -3);

  const COLS = 400;
  const ROWS = 170;
  const W = 32;
  const D = 27;
  const pos = new Float32Array(COLS * ROWS * 3);
  let k = 0;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      pos[k++] = (c / (COLS - 1) - 0.5) * W;
      pos[k++] = 0;
      pos[k++] = 8 - (r / (ROWS - 1)) * D; // starts under the camera: no visible near edge
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));

  const uniforms = {
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, -2) },
    uRipple: { value: 0 },
    uScale: { value: devicePixelRatio },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec2 uPointer; uniform float uRipple; uniform float uScale;
      varying float vH; varying float vFade;
      void main(){
        vec3 p = position;
        float t = uTime;
        // Layered waves rolling toward the viewer, like a spectrum in motion.
        float h = sin(p.x * 0.55 + t * 1.1) * 0.5
                + sin(p.x * 1.3 - p.z * 0.6 + t * 1.7) * 0.18
                + sin(p.z * 0.45 + t * 0.9) * 0.3;
        // Rings spreading from the pointer.
        float d = distance(p.xz, uPointer);
        h += sin(d * 3.2 - t * 6.0) * 0.45 * exp(-d * 0.45) * uRipple;
        p.y = h;
        vH = h;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFade = smoothstep(-24.0, -6.0, mv.z) * smoothstep(16.0, 11.0, abs(p.x)) * smoothstep(-0.8, -3.5, mv.z);
        gl_PointSize = min((2.6 + max(h, 0.0) * 2.6) * (6.0 / -mv.z), 7.0) * uScale;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vH; varying float vFade;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.1, length(c));
        vec3 low = vec3(0.35, 0.18, 0.55);
        vec3 mid = vec3(1.0, 0.37, 0.64);
        vec3 high = vec3(0.78, 1.0, 0.24);
        float k = clamp(vH * 0.9 + 0.45, 0.0, 1.0);
        vec3 col = k < 0.5 ? mix(low, mid, k * 2.0) : mix(mid, high, (k - 0.5) * 2.0);
        gl_FragColor = vec4(col * (0.8 + k * 1.1), a * vFade * (0.55 + k * 0.6));
      }`,
  });
  const field = new THREE.Points(geo, material);
  scene.add(field);

  const ray = new THREE.Raycaster();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  let lastMove = 0;
  let lastP = { x: 0, y: 0 };

  const loop = startLoop(
    canvas,
    (_dt, t) => {
      uniforms.uTime.value = t;
      const p = loop.pointer;
      if (p.x !== lastP.x || p.y !== lastP.y) {
        lastP = { ...p };
        lastMove = t;
      }
      ray.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
      if (ray.ray.intersectPlane(ground, hit)) uniforms.uPointer.value.lerp(new THREE.Vector2(hit.x, hit.z), 0.08);
      // Ripples while the pointer moves, fading out when it rests.
      const target = t - lastMove < 1.2 ? 1 : 0;
      uniforms.uRipple.value += (target - uniforms.uRipple.value) * 0.04;
      camera.position.x += (p.x * 0.6 - camera.position.x) * 0.03;
      camera.lookAt(0, 0, -3);
      loop.renderer.render(scene, camera);
    },
    (w, h) => {
      camera.aspect = w / h;
      camera.fov = w / h < 0.8 ? 68 : 50;
      camera.updateProjectionMatrix();
      if (loop.calm) {
        uniforms.uTime.value = 2.3;
        loop.renderer.render(scene, camera);
      }
    },
  );

  return () => {
    loop.dispose();
    geo.dispose();
    material.dispose();
  };
}
