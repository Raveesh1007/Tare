// Warm glow rising from the bottom of a section: one fullscreen shader quad, rendered at half
// resolution (it's a soft gradient anyway) and paused while off-screen.
import * as THREE from 'three';

const frag = /* glsl */`
precision highp float;
uniform float uTime, uRise, uIntensity, uMouse;
uniform vec2 uRes;
varying vec2 vUv;

// sin-free hash: stays smooth at large coordinates where sin() loses precision and shows blocks
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2((vUv.x - 0.5) * aspect, vUv.y);
  float t = uTime;
  // domain-warped noise drifting upward, like heat
  vec2 q = vec2(fbm(p * 1.6 + vec2(0.0, -t * 0.05)), fbm(p * 1.6 + vec2(5.2, -t * 0.04)));
  float n = fbm(p * 1.3 + q * 1.4 + vec2(t * 0.015, -t * 0.06));

  float cx = (uMouse - 0.5) * aspect * 0.25;
  float spread = 1.0 - smoothstep(0.0, aspect * 0.75, abs(p.x - cx));
  float h = vUv.y + (n - 0.5) * 0.28 - (spread - 0.5) * 0.12;
  float m = (1.0 - smoothstep(0.0, uRise, h)) * mix(0.45, 1.0, spread) * uIntensity;

  vec3 base = vec3(0.051);
  vec3 deep = vec3(0.30, 0.07, 0.035);
  vec3 mid  = vec3(0.62, 0.20, 0.05);
  vec3 hot  = vec3(0.88, 0.47, 0.12);
  vec3 col = mix(base, deep, smoothstep(0.02, 0.38, m));
  col = mix(col, mid, smoothstep(0.32, 0.72, m));
  col = mix(col, hot, smoothstep(0.70, 1.05, m));
  // dither to avoid banding in the dark gradient
  col += (hash(gl_FragCoord.xy + t) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

const vert = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function mountGlow(host, { rise = 0.7, intensity = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'glow';
  canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' }); }
  catch { return; } // no WebGL: the CSS gradient in .glow-host::before stays visible
  host.prepend(canvas);
  renderer.setPixelRatio(0.5);

  const uniforms = {
    uTime: { value: Math.random() * 100 }, uRise: { value: rise }, uIntensity: { value: intensity },
    uMouse: { value: 0.5 }, uRes: { value: new THREE.Vector2(1, 1) },
  };
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, depthTest: false })));
  const camera = new THREE.Camera();

  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    renderer.setSize(width, height, false);
    uniforms.uRes.value.set(width, height);
  };
  new ResizeObserver(resize).observe(host);
  resize();

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mouse = 0.5, visible = true, last = performance.now();
  addEventListener('pointermove', (e) => { mouse = e.clientX / innerWidth; }, { passive: true });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(host);

  const loop = (now) => {
    requestAnimationFrame(loop);
    if (!visible) { last = now; return; }
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (!still) uniforms.uTime.value += dt;
    uniforms.uMouse.value += (mouse - uniforms.uMouse.value) * Math.min(1, dt * 1.5);
    renderer.render(scene, camera);
  };
  requestAnimationFrame(loop);
}
