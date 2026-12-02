// Procedural F450-class quadcopter in X configuration (two props CW, two CCW) with pointer-driven
// attitude and three illustrative missions: hover, lawnmower survey, orbit inspection.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, BoxGeometry, CylinderGeometry,
  AmbientLight, DirectionalLight, PointLight, GridHelper, BufferGeometry, Line, LineBasicMaterial, LineDashedMaterial, Vector3,
  SphereGeometry, RingGeometry, DoubleSide, CircleGeometry,
} from 'three';

type MissionId = 'hover' | 'survey' | 'orbit';
interface Mission { id: MissionId; prompt: string; path: Vector3[]; loop: boolean; params: Array<[string, string]> }

function buildMissions(): Record<MissionId, Mission> {
  // survey: 60 × 40 m field, 8 m line spacing, 25 m AGL (scene: 1 unit = 10 m, altitude exaggerated down)
  const survey: Vector3[] = [];
  const W = 6, H = 4, step = 0.8, alt = 1.4;
  let row = 0;
  for (let z = -H / 2; z <= H / 2 + 1e-6; z += step, row++) {
    const xs = row % 2 ? [W / 2, -W / 2] : [-W / 2, W / 2];
    xs.forEach((x) => survey.push(new Vector3(x, alt, z)));
  }
  const orbit: Vector3[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    orbit.push(new Vector3(Math.cos(a) * 2.2, 1.2, Math.sin(a) * 2.2));
  }
  return {
    hover: { id: 'hover', prompt: 'Hold position at 10 m and wait.', path: [new Vector3(0, 1.2, 0)], loop: false, params: [['Waypoints', '1'], ['Altitude', '10 m AGL'], ['Speed', '0 m/s'], ['Action', 'loiter']] },
    survey: { id: 'survey', prompt: 'Survey the 60 × 40 m field at 25 m, 8 m line spacing.', path: survey, loop: true, params: [['Waypoints', String(survey.length)], ['Altitude', '25 m AGL'], ['Spacing', '8 m'], ['Track', `${(((survey.length / 2) * W + (survey.length / 2 - 1) * step) * 10).toFixed(0)} m`]] },
    orbit: { id: 'orbit', prompt: 'Circle the mast at 22 m radius, camera on the centre.', path: orbit, loop: true, params: [['Waypoints', '48 (arc)'], ['Altitude', '12 m AGL'], ['Radius', '22 m'], ['Heading', 'point of interest']] },
  };
}

export function mountQuad(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.quad')!;
  const reduced = new URLSearchParams(location.search).has('shot') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return;
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new Scene();
  const camera = new PerspectiveCamera(36, 1, 0.05, 100);
  scene.add(new AmbientLight(0x6f8fa8, 1.2));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(4, 6, 3);
  scene.add(key);
  const rim = new PointLight(0x00a9ce, 18, 12);
  rim.position.set(-3, 2, -3);
  scene.add(rim);

  // ---------- airframe ----------
  const carbon = new MeshStandardMaterial({ color: 0x15181c, metalness: 0.35, roughness: 0.55 });
  const printed = new MeshStandardMaterial({ color: 0x0b2238, metalness: 0.1, roughness: 0.7 });
  const accent = new MeshStandardMaterial({ color: 0x00a9ce, emissive: 0x00a9ce, emissiveIntensity: 0.6 });
  const metal = new MeshStandardMaterial({ color: 0x9aa7b3, metalness: 0.9, roughness: 0.3 });
  const quad = new Group();
  const body = new Group();
  quad.add(body);
  const plateTop = new Mesh(new CylinderGeometry(0.42, 0.42, 0.03, 8), carbon);
  plateTop.position.y = 0.12;
  const plateBot = new Mesh(new CylinderGeometry(0.48, 0.48, 0.03, 8), carbon);
  plateBot.position.y = -0.02;
  const fc = new Mesh(new BoxGeometry(0.28, 0.08, 0.28), printed);
  fc.position.y = 0.19;
  const led = new Mesh(new BoxGeometry(0.06, 0.02, 0.02), accent);
  led.position.set(0, 0.24, 0.12);
  const battery = new Mesh(new BoxGeometry(0.22, 0.13, 0.55), new MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 }));
  battery.position.y = -0.11;
  body.add(plateTop, plateBot, fc, led, battery);
  // gps mast
  const mast = new Mesh(new CylinderGeometry(0.012, 0.012, 0.32), metal);
  mast.position.set(0, 0.36, -0.12);
  const gps = new Mesh(new CylinderGeometry(0.09, 0.09, 0.03, 20), printed);
  gps.position.set(0, 0.53, -0.12);
  body.add(mast, gps);

  const ARM = 1.0; // centre-to-motor (F450: 450 mm diagonal → 225 mm arm; scene scale 1 ≈ 22.5 cm)
  // motor order (X): front-right CCW, rear-left CCW, front-left CW, rear-right CW
  const motors = [
    { a: Math.PI / 4, ccw: true },
    { a: (5 * Math.PI) / 4, ccw: true },
    { a: (3 * Math.PI) / 4, ccw: false },
    { a: (7 * Math.PI) / 4, ccw: false },
  ];
  const props: Array<{ g: Group; dir: number; disc: Mesh }> = [];
  motors.forEach((m, i) => {
    const dx = Math.cos(m.a), dz = -Math.sin(m.a);
    const arm = new Mesh(new BoxGeometry(ARM, 0.05, 0.11), printed);
    arm.position.set((dx * ARM) / 2, 0.04, (dz * ARM) / 2);
    arm.rotation.y = m.a;
    body.add(arm);
    const motor = new Mesh(new CylinderGeometry(0.1, 0.11, 0.14, 20), metal);
    motor.position.set(dx * ARM, 0.13, dz * ARM);
    body.add(motor);
    // navigation light: amber at the front motors, cyan at the rear
    const nav = new Mesh(new SphereGeometry(0.035, 10, 8), new MeshBasicMaterial({ color: m.a < Math.PI ? 0xf5a623 : 0x00a9ce }));
    nav.position.set(dx * (ARM + 0.13), 0.05, dz * (ARM + 0.13));
    body.add(nav);
    void i;
    const pg = new Group();
    pg.position.set(dx * ARM, 0.22, dz * ARM);
    const col = m.ccw ? 0xf5a623 : 0x00a9ce;
    const blade = new MeshStandardMaterial({ color: 0xdfe8ef, roughness: 0.4, transparent: true, opacity: 0.92 });
    for (let k = 0; k < 2; k++) {
      const b = new Mesh(new BoxGeometry(0.62, 0.012, 0.07), blade);
      b.position.x = k ? -0.31 : 0.31;
      b.rotation.x = k ? -0.18 : 0.18;
      pg.add(b);
    }
    const hub = new Mesh(new CylinderGeometry(0.035, 0.035, 0.05, 12), new MeshBasicMaterial({ color: col }));
    pg.add(hub);
    body.add(pg);
    const disc = new Mesh(new CircleGeometry(0.64, 40), new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.08, side: DoubleSide }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.copy(pg.position);
    body.add(disc);
    props.push({ g: pg, dir: m.ccw ? 1 : -1, disc });
    // landing leg under each motor
    const leg = new Mesh(new CylinderGeometry(0.015, 0.015, 0.34), printed);
    leg.position.set(dx * ARM * 0.42, -0.16, dz * ARM * 0.42);
    body.add(leg);
  });
  quad.scale.setScalar(0.9);
  scene.add(quad);

  // ---------- ground + mission ----------
  const grid = new GridHelper(14, 28, 0x0e5b73, 0x0a2b3d);
  grid.position.y = 0;
  (grid.material as MeshBasicMaterial).transparent = true;
  (grid.material as MeshBasicMaterial).opacity = 0.6;
  scene.add(grid);
  const field = new Mesh(new RingGeometry(0, 1, 4, 1), new MeshBasicMaterial({ color: 0x00ae9d, transparent: true, opacity: 0.08, side: DoubleSide }));
  field.rotation.x = -Math.PI / 2;
  scene.add(field);
  const shadow = new Mesh(new CircleGeometry(0.8, 32), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.005;
  scene.add(shadow);
  const pathLine = new Line(new BufferGeometry(), new LineDashedMaterial({ color: 0x00a9ce, dashSize: 0.18, gapSize: 0.1, transparent: true, opacity: 0.9 }));
  scene.add(pathLine);
  const trail = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.9 }));
  scene.add(trail);
  const wpGroup = new Group();
  scene.add(wpGroup);
  const mastObj = new Mesh(new CylinderGeometry(0.05, 0.08, 1.6, 8), new MeshStandardMaterial({ color: 0x3b4b5a }));
  mastObj.position.y = 0.8;
  scene.add(mastObj);

  const missions = buildMissions();
  let mission = missions.hover;
  let s = 0; // distance along the path
  const trailPts: Vector3[] = [];
  const pos = new Vector3(0, 1.2, 0), vel = new Vector3();

  function setMission(id: MissionId) {
    mission = missions[id];
    s = 0;
    trailPts.length = 0;
    const pts = mission.path.length > 1 ? mission.path : [];
    pathLine.geometry.dispose();
    pathLine.geometry = new BufferGeometry().setFromPoints(pts);
    pathLine.computeLineDistances();
    wpGroup.clear();
    if (id === 'survey') {
      mission.path.forEach((p, i) => {
        const m = new Mesh(new SphereGeometry(0.05, 10, 8), new MeshBasicMaterial({ color: i === 0 ? 0xf5a623 : 0xbdefff }));
        m.position.copy(p);
        wpGroup.add(m);
        const stem = new Line(new BufferGeometry().setFromPoints([p, new Vector3(p.x, 0, p.z)]), new LineBasicMaterial({ color: 0x1b4a63, transparent: true, opacity: 0.6 }));
        wpGroup.add(stem);
      });
    }
    field.visible = id === 'survey';
    field.scale.set(4.6, 4.6, 1);
    field.rotation.z = Math.PI / 4;
    mastObj.visible = id === 'orbit';
    root.querySelectorAll('[data-mission]').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.mission === id)));
    const prompt = root.querySelector('[data-t="prompt"]');
    if (prompt) prompt.textContent = `“${mission.prompt}”`;
    const list = root.querySelector('[data-t="params"]');
    if (list) list.innerHTML = mission.params.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  }
  root.querySelectorAll<HTMLButtonElement>('[data-mission]').forEach((b) => b.addEventListener('click', () => setMission(b.dataset.mission as MissionId)));
  setMission('survey');

  // path sampling by arc length
  function sample(dist: number) {
    const P = mission.path;
    if (P.length === 1) return P[0].clone();
    let total = 0;
    const seg: number[] = [];
    for (let i = 0; i < P.length - 1; i++) {
      const d = P[i].distanceTo(P[i + 1]);
      seg.push(d);
      total += d;
    }
    let d = dist % total;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i]) return P[i].clone().lerp(P[i + 1], d / seg[i]);
      d -= seg[i];
    }
    return P[P.length - 1].clone();
  }

  // ---------- pointer attitude + camera ----------
  let px = 0, py = 0, yawCam = 0.7, pitchCam = 0.5;
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    px = ((e.clientX - r.left) / r.width - 0.5) * 2;
    py = ((e.clientY - r.top) / r.height - 0.5) * 2;
    if (drag) {
      yawCam -= (e.clientX - drag.x) * 0.008;
      pitchCam = Math.max(0.12, Math.min(1.2, pitchCam + (e.clientY - drag.y) * 0.006));
      drag = { x: e.clientX, y: e.clientY };
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  const up = () => (drag = null);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => {
    px = py = 0;
  });

  function resize() {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const readout = (k: string, v: string) => {
    const e = root.querySelector(`[data-t="${k}"]`);
    if (e && e.textContent !== v) e.textContent = v;
  };
  let last = performance.now(), t = 0, vis = false, raf = 0;
  const target = new Vector3();
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    // follow the mission
    const speed = mission.id === 'orbit' ? 1.0 : 1.3;
    s += dt * speed;
    target.copy(sample(s));
    if (mission.id === 'hover') target.y += Math.sin(t * 1.6) * 0.06;
    const prev = pos.clone();
    pos.lerp(target, 1 - Math.exp(-dt * 3.2));
    vel.copy(pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
    quad.position.copy(pos);
    // attitude: lean into the velocity (mission) + pointer
    const hv = new Vector3(vel.x, 0, vel.z);
    const yaw = mission.id === 'orbit' ? Math.atan2(pos.x, pos.z) : hv.length() > 0.05 ? Math.atan2(-hv.x, -hv.z) : quad.rotation.y;
    quad.rotation.order = 'YXZ';
    quad.rotation.y += Math.atan2(Math.sin(yaw - quad.rotation.y), Math.cos(yaw - quad.rotation.y)) * (1 - Math.exp(-dt * 3));
    const fwd = Math.min(0.26, hv.length() * 0.12);
    quad.rotation.x += ((-fwd + py * 0.22) - quad.rotation.x) * (1 - Math.exp(-dt * 5));
    quad.rotation.z += ((-px * 0.32) - quad.rotation.z) * (1 - Math.exp(-dt * 5));
    // props: CW and CCW
    props.forEach((p) => (p.g.rotation.y += p.dir * dt * (reduced ? 0 : 42)));
    shadow.position.set(pos.x, 0.005, pos.z);
    (shadow.material as MeshBasicMaterial).opacity = 0.5 - pos.y * 0.12;
    // trail
    trailPts.push(pos.clone());
    if (trailPts.length > 140) trailPts.shift();
    trail.geometry.dispose();
    trail.geometry = new BufferGeometry().setFromPoints(trailPts);
    // camera orbit
    if (!drag && !reduced) yawCam += dt * 0.05;
    const dist = mission.id === "survey" ? 10 : 8;
    camera.position.set(Math.sin(yawCam) * Math.cos(pitchCam) * dist, Math.sin(pitchCam) * dist + 0.6, Math.cos(yawCam) * Math.cos(pitchCam) * dist);
    camera.lookAt(0, 0.55, 0);
    readout('alt', `${(pos.y * 10 * (mission.id === 'survey' ? 25 / 14 : 10 / 12)).toFixed(1)} m`);
    readout('gs', `${(new Vector3(vel.x, 0, vel.z).length() * 10 * 0.6).toFixed(1)} m/s`);
    readout('att', `roll ${((quad.rotation.z * 180) / Math.PI).toFixed(0)}° · pitch ${((quad.rotation.x * 180) / Math.PI).toFixed(0)}°`);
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
  frame(performance.now());
}

document.querySelectorAll<HTMLElement>('[data-scene="quad"]').forEach(mountQuad);
