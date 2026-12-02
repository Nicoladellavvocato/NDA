// Interactive cantilever plate: analytical mode shapes (Euler-Bernoulli bending, clamped-free torsion)
// animated at the natural frequencies of the Abaqus model in the thesis, with the embedded fibre and
// the two FBGs (93 mm, 319 mm from the root). Colour = longitudinal strain ε11 ∝ −∂²w/∂x².
import {
  WebGLRenderer, Scene, PerspectiveCamera, PlaneGeometry, Mesh, MeshBasicMaterial, DoubleSide, BufferAttribute,
  BoxGeometry, Color, BufferGeometry, Line, LineBasicMaterial, SphereGeometry, Group, GridHelper, Float32BufferAttribute,
} from 'three';

const L = 5, W = 1; // 500 mm × 100 mm (scene units: 1 = 100 mm)
const NX = 100, NZ = 20; // 5 mm elements: 2000 elements, 2121 nodes, as in the FEM mesh
const FBG = [0.93, 3.19]; // 93 mm, 319 mm from the root

interface Mode { n: number; label: string; f: number; kind: 'b' | 't'; k: number; sigma?: number }
const MODES: Mode[] = [
  { n: 1, label: '1st bending', f: 12.96, kind: 'b', k: 1.8751, sigma: 0.7341 },
  { n: 2, label: '1st torsion', f: 54.01, kind: 't', k: 1 },
  { n: 3, label: '2nd bending', f: 75.79, kind: 'b', k: 4.6941, sigma: 1.0185 },
  { n: 4, label: '2nd torsion', f: 168.3, kind: 't', k: 2 },
  { n: 5, label: '3rd bending', f: 193.27, kind: 'b', k: 7.8548, sigma: 0.9992 },
];

/** displacement and curvature of a mode at (x along span, z across width), both roughly unit-normalised */
function shape(m: Mode, x: number, z: number): [number, number] {
  const s = x / L;
  if (m.kind === 'b') {
    const b = m.k * s, sg = m.sigma!;
    const w = Math.cosh(b) - Math.cos(b) - sg * (Math.sinh(b) - Math.sin(b));
    const c = Math.cosh(b) + Math.cos(b) - sg * (Math.sinh(b) + Math.sin(b));
    return [w / 2, -(c / 2)]; // tip displacement of the normalised shape is ±2
  }
  const a = ((2 * m.k - 1) * Math.PI) / 2;
  const th = Math.sin(a * s); // twist angle
  const thpp = -a * a * Math.sin(a * s); // d²θ/ds²
  return [th * z * 1.6, -thpp * z * 0.6];
}

export function mountPlate(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.plate')!;
  const scope = root.querySelector<HTMLCanvasElement>('canvas.scene-scope');
  const T = (k: string) => root.querySelector(`[data-t="${k}"]`);
  const set = (k: string, v: string) => {
    const e = T(k);
    if (e && e.textContent !== v) e.textContent = v;
  };
  const reduced = new URLSearchParams(location.search).has('shot') || matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    root.classList.add('no-webgl');
    return;
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 100);
  const pivot = new Group();
  scene.add(pivot);

  // plate
  const geo = new PlaneGeometry(L, W, NX, NZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(L / 2, 0, 0);
  const base = (geo.attributes.position.array as Float32Array).slice();
  const colors = new Float32Array(base.length);
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  const plate = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, transparent: true, opacity: 0.92 }));
  const wire = new Mesh(geo, new MeshBasicMaterial({ color: 0xbdefff, wireframe: true, transparent: true, opacity: 0.09 }));
  pivot.add(plate, wire);

  // clamp
  const clamp = new Mesh(new BoxGeometry(0.42, 0.5, W + 0.36), new MeshBasicMaterial({ color: 0x0b2238 }));
  clamp.position.set(-0.21, 0, 0);
  const clampEdge = new Mesh(new BoxGeometry(0.43, 0.51, W + 0.37), new MeshBasicMaterial({ color: 0x00a9ce, wireframe: true, transparent: true, opacity: 0.35 }));
  clampEdge.position.copy(clamp.position);
  pivot.add(clamp, clampEdge);

  // fibre along the mid-line + the two gratings
  const FN = 120;
  const fibreGeo = new BufferGeometry();
  fibreGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array((FN + 1 + 6) * 3), 3));
  const fibre = new Line(fibreGeo, new LineBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.85 }));
  pivot.add(fibre);
  const gratings = FBG.map(() => {
    const g = new Mesh(new SphereGeometry(0.055, 16, 12), new MeshBasicMaterial({ color: 0xffd28a }));
    const halo = new Mesh(new SphereGeometry(0.12, 16, 12), new MeshBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.25 }));
    g.add(halo);
    pivot.add(g);
    return g;
  });

  const grid = new GridHelper(12, 24, 0x0b4560, 0x08263a);
  grid.position.y = -1.3;
  (grid.material as MeshBasicMaterial).transparent = true;
  (grid.material as MeshBasicMaterial).opacity = 0.5;
  scene.add(grid);

  // diverging colour map for ε11: compression cyan ← white → tension amber
  const cNeg = new Color('#00A9CE'), cMid = new Color('#0f2a3d'), cPos = new Color('#F5A623'), tmp = new Color();
  const cmap = (v: number) => {
    const t = Math.max(-1, Math.min(1, v));
    return t < 0 ? tmp.copy(cMid).lerp(cNeg, -t) : tmp.copy(cMid).lerp(cPos, t);
  };

  // ---------- state ----------
  let modeIdx = 0;
  let amp = 0.5;
  let impactT = -1; // seconds since the last impact (simulated), <0 = steady mode
  const slow = (m: Mode) => m.f / 0.75; // each steady mode plays at 0.75 Hz
  const IMPACT_SLOW = 22; // impact response: common slow-motion factor so frequency ratios are preserved
  const zeta = [0.012, 0.015, 0.018, 0.02, 0.022];
  const excite = [1, 0.12, 0.28, 0.05, 0.11];
  const maxCurv = MODES.map((m) => {
    let mx = 0;
    for (let i = 0; i <= 200; i++) mx = Math.max(mx, Math.abs(shape(m, (i / 200) * L, m.kind === 't' ? W / 2 : 0)[1]));
    return mx || 1;
  });

  // camera orbit
  let yaw = -0.62, pitch = 0.42, dist = 7.6, auto = !reduced;
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY };
    auto = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    yaw -= (e.clientX - drag.x) * 0.008;
    pitch = Math.max(-0.1, Math.min(1.25, pitch + (e.clientY - drag.y) * 0.006));
    drag = { x: e.clientX, y: e.clientY };
  });
  const end = () => (drag = null);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  // controls
  const btns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  btns.forEach((b) =>
    b.addEventListener('click', () => {
      modeIdx = Number(b.dataset.mode);
      impactT = -1;
      btns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      root.querySelector('[data-impact]')?.setAttribute('aria-pressed', 'false');
    }),
  );
  root.querySelector<HTMLButtonElement>('[data-impact]')?.addEventListener('click', (e) => {
    impactT = 0;
    btns.forEach((x) => x.setAttribute('aria-pressed', 'false'));
    (e.currentTarget as HTMLElement).setAttribute('aria-pressed', 'true');
  });
  root.querySelector<HTMLInputElement>('input[type="range"]')?.addEventListener('input', (e) => {
    amp = Number((e.target as HTMLInputElement).value);
  });

  // ---------- simulation ----------
  const hist: Array<[number, number]> = [];
  function deform(tReal: number) {
    const pos = geo.attributes.position.array as Float32Array;
    // modal coordinates q_n(t)
    const q = MODES.map(() => 0);
    if (impactT >= 0) {
      const ts = impactT / IMPACT_SLOW;
      MODES.forEach((m, i) => {
        const w = 2 * Math.PI * m.f;
        q[i] = excite[i] * Math.exp(-zeta[i] * w * ts * 8) * Math.sin(w * ts);
      });
    } else {
      const m = MODES[modeIdx];
      q[modeIdx] = Math.sin(2 * Math.PI * (m.f / slow(m)) * tReal);
    }
    let maxE = 0;
    for (let k = 0; k < pos.length; k += 3) {
      const x = base[k], z = base[k + 2];
      let w = 0, e = 0;
      for (let i = 0; i < MODES.length; i++) {
        if (!q[i]) continue;
        const [d, c] = shape(MODES[i], x, z);
        w += q[i] * d;
        e += (q[i] * c) / maxCurv[i];
      }
      pos[k + 1] = w * amp * 0.95;
      const col = cmap(e * 1.4);
      colors[k] = col.r;
      colors[k + 1] = col.g;
      colors[k + 2] = col.b;
      maxE = Math.max(maxE, Math.abs(e));
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    // fibre & gratings (mid-line, slightly above the surface)
    const fp = fibreGeo.attributes.position.array as Float32Array;
    const yAt = (x: number) => {
      let w = 0;
      for (let i = 0; i < MODES.length; i++) if (q[i]) w += q[i] * shape(MODES[i], x, 0)[0];
      return w * amp * 0.95 + 0.012;
    };
    // pigtail leaving the root
    const lead = [[-0.9, 0.35], [-0.6, 0.2], [-0.4, 0.08], [-0.2, 0.03], [-0.05, 0.012], [0, 0.012]];
    lead.forEach(([x, y], i) => fp.set([x, y, 0], i * 3));
    for (let i = 0; i <= FN; i++) {
      const x = (i / FN) * L * 0.92;
      fp.set([x, yAt(x), 0], (i + 6) * 3);
    }
    fibreGeo.attributes.position.needsUpdate = true;
    const strains = FBG.map((x, gi) => {
      gratings[gi].position.set(x, yAt(x), 0);
      let e = 0;
      for (let i = 0; i < MODES.length; i++) if (q[i]) e += (q[i] * shape(MODES[i], x, 0)[1]) / maxCurv[i];
      return e;
    });
    hist.push([strains[0], strains[1]]);
    if (hist.length > 360) hist.shift();
    return strains;
  }

  function drawScope() {
    if (!scope) return;
    const dpr = Math.min(2, devicePixelRatio);
    const w = scope.clientWidth, h = scope.clientHeight;
    if (scope.width !== w * dpr) {
      scope.width = w * dpr;
      scope.height = h * dpr;
    }
    const c = scope.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(167,180,194,.15)';
    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w, h / 2);
    c.stroke();
    const sc = (h / 2 - 6) / Math.max(0.2, ...hist.map(([a, b]) => Math.max(Math.abs(a), Math.abs(b))));
    ['#00A9CE', '#F5A623'].forEach((col, j) => {
      c.strokeStyle = col;
      c.lineWidth = 1.4;
      c.beginPath();
      hist.forEach((p, i) => {
        const x = (i / 359) * w, y = h / 2 - p[j] * sc;
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      });
      c.stroke();
    });
    c.font = '500 9px "IBM Plex Mono", monospace';
    c.fillStyle = '#00A9CE';
    c.fillText('FBG 1 · 93 mm', 8, 12);
    c.fillStyle = '#F5A623';
    c.fillText('FBG 2 · 319 mm', 100, 12);
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.fov = camera.aspect < 1 ? 50 : 34;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  let last = performance.now(), t = 0, vis = false, raf = 0;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    if (impactT >= 0) {
      impactT += dt;
      if (impactT > 14) impactT = 0; // re-strike
    }
    if (auto) yaw += dt * 0.12;
    const tx = L * 0.4;
    camera.position.set(tx + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(tx, -0.15, 0);
    const s = deform(t);
    const m = MODES[modeIdx];
    if (impactT >= 0) {
      set('mode', 'Impact response');
      set('freq', 'all five modes');
      set('slow', `×${IMPACT_SLOW} slow motion`);
    } else {
      set('mode', `Mode ${m.n} · ${m.label}`);
      set('freq', `${m.f.toFixed(2)} Hz (FEM)`);
      set('slow', `×${slow(m).toFixed(0)} slow motion`);
    }
    set('g1', `${(s[0] >= 0 ? '+' : '')}${s[0].toFixed(2)}`);
    set('g2', `${(s[1] >= 0 ? '+' : '')}${s[1].toFixed(2)}`);
    drawScope();
    renderer.render(scene, camera);
    if (vis && !reduced) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver((e) => {
    vis = e[0].isIntersecting;
    cancelAnimationFrame(raf);
    if (vis) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }).observe(canvas);
  t = 0.33;
  frame(performance.now());
}

document.querySelectorAll<HTMLElement>('[data-scene="plate"]').forEach(mountPlate);
