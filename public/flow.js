// "How it works" scene: the five parties in a Tare trade, with packets of data (warm white) and
// HBAR (orange) moving between them. The scroll position picks the step; everything eases between steps.
import * as THREE from 'three';

const NODES = {
  agent:   { label: 'Your agent', sub: 'MCP or any x402 client', pos: [-3.5, -0.3, 0], r: 0.42 },
  ens:     { label: 'ENS', sub: 'tareagent.eth · Sepolia', pos: [-1.5, 2.2, -0.9], r: 0.34 },
  tare:    { label: 'Tare', sub: 'pay-per-quote agent', pos: [0.3, 0.05, 0.5], r: 0.62, hub: true },
  uniswap: { label: 'Uniswap', sub: 'Trading API · Ethereum', pos: [3.3, 1.6, -0.5], r: 0.4 },
  hedera:  { label: 'Hedera', sub: 'HBAR + HCS ledger', pos: [2.5, -2.0, 0.6], r: 0.42 },
};
const EDGES = [['agent', 'ens'], ['agent', 'tare'], ['tare', 'uniswap'], ['tare', 'hedera'], ['agent', 'hedera'], ['agent', 'uniswap'], ['tare', 'ens']];

// per step: which nodes light up, and which flows run as [from, to, 'data' | 'hbar']
export const STEPS = [
  { nodes: ['agent', 'ens'], flows: [['ens', 'agent', 'data']] },
  { nodes: ['agent', 'tare', 'hedera'], flows: [['agent', 'tare', 'data'], ['agent', 'hedera', 'hbar'], ['hedera', 'tare', 'hbar']] },
  { nodes: ['tare', 'uniswap', 'agent'], flows: [['tare', 'uniswap', 'data'], ['uniswap', 'tare', 'data'], ['tare', 'agent', 'data']] },
  { nodes: ['tare', 'hedera', 'agent'], flows: [['tare', 'hedera', 'data'], ['hedera', 'agent', 'data']] },
  { nodes: ['agent', 'uniswap', 'tare', 'hedera'], flows: [['agent', 'uniswap', 'data'], ['uniswap', 'tare', 'data'], ['hedera', 'agent', 'hbar'], ['tare', 'hedera', 'data']] },
  { nodes: ['tare', 'ens', 'hedera'], flows: [['tare', 'ens', 'data'], ['hedera', 'tare', 'data']] },
];

const C = { dim: new THREE.Color('#3b3b3b'), wire: new THREE.Color('#6b6b6b'), hot: new THREE.Color('#f26b1d'), amber: new THREE.Color('#ffa24c'), data: new THREE.Color('#f4e4d2') };
const PER_FLOW = 5;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function mountFlow(stage) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
  catch { stage.classList.add('no-webgl'); return () => {}; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-hidden', 'true');
  stage.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const tex = glowTexture();
  const V = (p) => new THREE.Vector3(...p);

  // faint floor and dust for depth
  const grid = new THREE.PolarGridHelper(7, 24, 10, 96, 0x1f1f1f, 0x181818);
  grid.position.y = -3.2; scene.add(grid);
  const dustGeo = new THREE.BufferGeometry();
  const dust = new Float32Array(900);
  for (let i = 0; i < dust.length; i += 3) { dust[i] = (Math.random() - 0.5) * 18; dust[i + 1] = (Math.random() - 0.5) * 9; dust[i + 2] = (Math.random() - 0.5) * 10 - 2; }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const dustPts = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.035, color: 0x8a6a55, transparent: true, opacity: 0.5, depthWrite: false }));
  scene.add(dustPts);

  // nodes: a wireframe crystal, a solid core and a soft halo; Tare gets an orbit ring
  const nodes = {};
  for (const [id, n] of Object.entries(NODES)) {
    const g = new THREE.Group(); g.position.copy(V(n.pos));
    const geo = n.hub ? new THREE.OctahedronGeometry(n.r, 0) : new THREE.IcosahedronGeometry(n.r, 0);
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: C.wire.clone(), transparent: true }));
    const core = new THREE.Mesh(new THREE.SphereGeometry(n.r * 0.38, 24, 16), new THREE.MeshBasicMaterial({ color: C.dim.clone() }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: C.hot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(n.r * 6);
    g.add(halo, wire, core);
    let ring;
    if (n.hub) {
      ring = new THREE.Mesh(new THREE.TorusGeometry(n.r * 1.55, 0.008, 8, 128), new THREE.MeshBasicMaterial({ color: C.amber, transparent: true, opacity: 0.5 }));
      ring.rotation.x = Math.PI / 2.4; g.add(ring);
    }
    scene.add(g);
    const label = document.createElement('div');
    label.className = 'flabel';
    label.innerHTML = `<b>${n.label}</b><span>${n.sub}</span>`;
    stage.append(label);
    nodes[id] = { g, wire, core, halo, ring, label, r: n.r, w: 0.5, spin: 0.15 + Math.random() * 0.2 };
  }

  // edges: gentle arcs bowed toward the camera
  const curves = {}, edges = {};
  for (const [a, b] of EDGES) {
    const pa = V(NODES[a].pos), pb = V(NODES[b].pos);
    const mid = pa.clone().add(pb).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.35, 0.8));
    const curve = new THREE.QuadraticBezierCurve3(pa, mid, pb);
    curves[`${a}-${b}`] = curve;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(80)), new THREE.LineBasicMaterial({ color: C.dim.clone(), transparent: true, opacity: 0.6 }));
    scene.add(line);
    edges[`${a}-${b}`] = { line, w: 0.3 };
  }
  const curveFor = (from, to) => curves[`${from}-${to}`] ? [curves[`${from}-${to}`], false] : [curves[`${to}-${from}`], true];

  // every flow that any step uses, each with its own fade weight
  const flows = new Map();
  STEPS.forEach((s) => s.flows.forEach(([from, to, kind]) => flows.set(`${from}>${to}:${kind}`, { from, to, kind, w: 0 })));
  const flowList = [...flows.values()];
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(flowList.length * PER_FLOW * 3), pCol = new Float32Array(flowList.length * PER_FLOW * 3);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  scene.add(new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.55, map: tex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));

  let step = -1;
  const setStep = (i) => { step = i; };

  const size = () => {
    const { width, height } = stage.getBoundingClientRect();
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(size).observe(stage);
  size();

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pointer = new THREE.Vector2();
  addEventListener('pointermove', (e) => pointer.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5), { passive: true });
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);

  const look = new THREE.Vector3(), lookTarget = new THREE.Vector3(), tmp = new THREE.Vector3(), col = new THREE.Color();
  let t = 0, last = performance.now();

  const loop = (now) => {
    requestAnimationFrame(loop);
    if (!visible) { last = now; return; }
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (!still) t += dt;
    const ease = still ? 1 : Math.min(1, dt * 4);
    const s = STEPS[step];

    // nodes ease toward lit (1) / unlit (0.15), or a calm 0.55 for the overview before step 1
    lookTarget.set(0, 0, 0);
    let lit = 0;
    for (const [id, n] of Object.entries(nodes)) {
      const on = s ? s.nodes.includes(id) : true;
      n.w += ((s ? (on ? 1 : 0.15) : 0.55) - n.w) * ease;
      n.wire.material.color.copy(C.wire).lerp(C.amber, n.w);
      n.wire.material.opacity = 0.35 + n.w * 0.65;
      n.core.material.color.copy(C.dim).lerp(C.hot, n.w);
      n.halo.material.opacity = n.w * 0.55 * (0.85 + 0.15 * Math.sin(t * 2 + n.spin * 20));
      n.wire.rotation.y = n.core.rotation.y = t * n.spin;
      n.wire.rotation.x = t * n.spin * 0.6;
      if (n.ring) n.ring.rotation.z = t * 0.4;
      if (s && on) { lookTarget.add(n.g.position); lit++; }

      tmp.copy(n.g.position).project(camera);
      n.label.style.transform = `translate(-50%, 0) translate(${(tmp.x * 0.5 + 0.5) * stage.clientWidth}px, ${(-tmp.y * 0.5 + 0.5) * stage.clientHeight + 18 + n.r * 34}px)`;
      n.label.style.opacity = (0.3 + n.w * 0.7).toFixed(2);
    }
    if (lit) lookTarget.divideScalar(lit).multiplyScalar(0.35);

    // edges glow when a flow runs along them
    for (const [key, e] of Object.entries(edges)) {
      const [a, b] = key.split('-');
      const on = s ? s.flows.some(([f, to]) => (f === a && to === b) || (f === b && to === a)) : true;
      e.w += ((s ? (on ? 1 : 0.08) : 0.35) - e.w) * ease;
      e.line.material.color.copy(C.dim).lerp(C.hot, e.w);
      e.line.material.opacity = 0.25 + e.w * 0.75;
    }

    // packets: PER_FLOW evenly spaced dots per flow, fading in at the start and out at the end
    let k = 0;
    for (const f of flowList) {
      const on = s ? s.flows.some(([a, b, kind]) => a === f.from && b === f.to && kind === f.kind) : false;
      f.w += ((on ? 1 : 0) - f.w) * ease;
      const [curve, rev] = curveFor(f.from, f.to);
      const base = f.kind === 'hbar' ? C.amber : C.data;
      for (let i = 0; i < PER_FLOW; i++, k++) {
        const u = (t * (f.kind === 'hbar' ? 0.32 : 0.42) + i / PER_FLOW) % 1;
        curve.getPoint(rev ? 1 - u : u, tmp);
        pPos.set([tmp.x, tmp.y, tmp.z], k * 3);
        col.copy(base).multiplyScalar(f.w * Math.sin(Math.PI * u));
        pCol.set([col.r, col.g, col.b], k * 3);
      }
    }
    pGeo.attributes.position.needsUpdate = pGeo.attributes.color.needsUpdate = true;

    dustPts.rotation.y = t * 0.01;
    grid.rotation.y = -t * 0.02;

    // camera drifts toward what's lit, with a little pointer parallax; pulled back on tall screens
    look.lerp(lookTarget, ease * 0.5);
    const dist = 11.5 / Math.min(1, camera.aspect / 1.25);
    camera.position.set(look.x * 0.6 + pointer.x * 0.9, 0.6 + look.y * 0.4 - pointer.y * 0.6, dist);
    camera.lookAt(look);
    renderer.render(scene, camera);
  };
  requestAnimationFrame(loop);
  return setStep;
}
