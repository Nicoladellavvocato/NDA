// Cinematic live Earth: day/night shading from the real subsolar point, atmosphere glow,
// starfield, and live satellites propagated in the browser (SGP4, satellite.js).
import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Group,
  Mesh,
  SphereGeometry,
  ShaderMaterial,
  TextureLoader,
  SRGBColorSpace,
  NoColorSpace,
  BufferGeometry,
  BufferAttribute,
  Float32BufferAttribute,
  Points,
  Line,
  LineBasicMaterial,
  CustomBlending,
  OneFactor,
  ZeroFactor,
  BackSide,
  Vector3,
  Color,
  Quaternion,
  ACESFilmicToneMapping,
  Texture,
} from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { earthVert, earthFrag, atmoVert, atmoFrag, pointsVert, markerFrag, starFrag } from './shaders';
import { loadSat, fallbackSat, ecef, info, sunEcef, periodMin, EARTH_RADIUS_KM } from './sats';
import type { Sat, SatInfo } from './sats';

export type { SatInfo } from './sats';

export interface GlobeOptions {
  variant: 'hero' | 'lab';
  /** NORAD catalogue numbers. Hero default: ISS only. Lab default: ISS, Hubble, Sentinel-2A, Sentinel-1A, Tiangong. */
  satellites?: number[];
  /** Drag/zoom/picking. Default: true for 'lab', false for 'hero' (hero only gets mouse parallax). */
  interactive?: boolean;
  /** Called when the user (or focus()) selects a satellite. */
  onSelect?(s: SatInfo): void;
  /** Called ~1×/s with fresh telemetry for the selected satellite (hero: the ISS). */
  onTelemetry?(s: SatInfo): void;
  /** Shift the globe horizontally by this fraction of the canvas width on landscape screens (e.g. 0.18 = right). */
  offsetX?: number;
  /** Element for HTML labels/fallback. Default: the canvas' parent. */
  overlay?: HTMLElement;
}

export interface GlobeHandle {
  /** 0..1, hero camera dolly/tilt as the page scrolls. Ignored with prefers-reduced-motion. */
  setScrollProgress(p: number): void;
  /** Select a satellite and turn the globe to face it. */
  focus(norad: number): void;
  dispose(): void;
}

const C_CYAN = new Color('#00A9CE');
const C_TEAL = new Color('#00AE9D');
const C_AMBER = new Color('#F5A623');
const C_ICE = new Color('#BDEFFF');
// Additive light that leaves the canvas alpha untouched, so glows composite over the page background.
const ADD = { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const;
const LAB_DEFAULT = [25544, 20580, 40697, 39634, 48274];

export function texturesBase(): string {
  const b = import.meta.env.BASE_URL || '/';
  return (b.endsWith('/') ? b : b + '/') + 'textures/';
}

/** Earth-fixed (x: lon 0, y: lon 90E, z: north), any unit → three.js object space (y up). */
function toScene(x: number, y: number, z: number, out = new Vector3()) {
  return out.set(x, z, -y);
}

function latLonToScene(latDeg: number, lonDeg: number, r = 1, out = new Vector3()) {
  const la = (latDeg * Math.PI) / 180;
  const lo = (lonDeg * Math.PI) / 180;
  return toScene(Math.cos(la) * Math.cos(lo) * r, Math.cos(la) * Math.sin(lo) * r, Math.sin(la) * r, out);
}

/** Yaw/pitch that bring a point (object space) to face the camera (+Z). */
function facing(p: Vector3) {
  const r = p.length() || 1;
  return { yaw: -Math.atan2(p.x, p.z), pitch: Math.asin(Math.max(-1, Math.min(1, p.y / r))) };
}

function wrapPi(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function showFallback(canvas: HTMLCanvasElement, overlay: HTMLElement): GlobeHandle {
  canvas.style.display = 'none';
  const div = document.createElement('div');
  div.className = 'nda-globe__fallback';
  div.setAttribute('role', 'img');
  div.setAttribute('aria-label', 'Earth (static image: WebGL is not available)');
  div.style.backgroundImage = `url("${texturesBase()}earth-day-2k.jpg")`;
  overlay.appendChild(div);
  overlay.closest('.nda-globe')?.classList.add('is-ready', 'is-fallback');
  return { setScrollProgress() {}, focus() {}, dispose: () => div.remove() };
}

export function mountGlobe(canvas: HTMLCanvasElement, opts: GlobeOptions): GlobeHandle {
  const variant = opts.variant;
  const isLab = variant === 'lab';
  const interactive = opts.interactive ?? isLab;
  const overlay = opts.overlay ?? (canvas.parentElement as HTMLElement);
  const root = (canvas.closest('.nda-globe') as HTMLElement) || overlay;
  const norads = (opts.satellites && opts.satellites.length ? opts.satellites : isLab ? LAB_DEFAULT : [25544]).slice(0, 24);

  if (!webglAvailable()) return showFallback(canvas, overlay);

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return showFallback(canvas, overlay);
  }

  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceMQ.matches;

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(isLab ? 32 : 30, 1, 0.05, 200);
  const tilt = new Group(); // pitch
  const spin = new Group(); // yaw
  scene.add(tilt);
  tilt.add(spin);

  // ---------- Earth ----------
  const loader = new TextureLoader();
  const blank = new Texture();
  const sunObj = new Vector3(1, 0, 0);
  const camObj = new Vector3();
  const rimLinear = C_CYAN.clone().lerp(C_TEAL, 0.25);
  const earthMat = new ShaderMaterial({
    vertexShader: earthVert,
    fragmentShader: earthFrag,
    uniforms: {
      uDay: { value: blank },
      uNight: { value: blank },
      uWater: { value: blank },
      uSun: { value: sunObj },
      uCam: { value: camObj },
      uRim: { value: rimLinear },
    },
  });
  const earthGeo = new SphereGeometry(1, 128, 64);
  const earth = new Mesh(earthGeo, earthMat);
  spin.add(earth);

  const SHELL = 1.08;
  const atmoMat = new ShaderMaterial({
    vertexShader: atmoVert,
    fragmentShader: atmoFrag,
    uniforms: {
      uSun: { value: sunObj },
      uRim: { value: rimLinear.clone().multiplyScalar(0.9) },
      uRimHot: { value: C_ICE.clone() },
      uLimb: { value: Math.sqrt(1 - 1 / (SHELL * SHELL)) },
    },
    side: BackSide,
    transparent: true,
    depthWrite: false,
    ...ADD,
  });
  const atmoGeo = new SphereGeometry(SHELL, 96, 48);
  const atmo = new Mesh(atmoGeo, atmoMat);
  spin.add(atmo);

  // ---------- Stars ----------
  const STARS = 2200;
  const sPos = new Float32Array(STARS * 3);
  const sCol = new Float32Array(STARS * 3);
  const sSize = new Float32Array(STARS);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < STARS; i++) {
    const u = rnd() * 2 - 1;
    const th = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    sPos.set([s * Math.cos(th) * 60, u * 60, s * Math.sin(th) * 60], i * 3);
    const b = Math.pow(rnd(), 3.2) * 0.75 + 0.04;
    const warm = rnd();
    sCol.set([b * (0.75 + 0.2 * warm), b * (0.85 + 0.1 * warm), b], i * 3);
    sSize[i] = 1.0 + Math.pow(rnd(), 4) * 2.2;
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new Float32BufferAttribute(sPos, 3));
  starGeo.setAttribute('aColor', new Float32BufferAttribute(sCol, 3));
  starGeo.setAttribute('aSize', new Float32BufferAttribute(sSize, 1));
  starGeo.setAttribute('aSel', new Float32BufferAttribute(new Float32Array(STARS), 1));
  const dprU = { value: renderer.getPixelRatio() };
  const starMat = new ShaderMaterial({
    vertexShader: pointsVert,
    fragmentShader: starFrag,
    uniforms: { uDpr: dprU },
    transparent: true,
    depthWrite: false,
    ...ADD,
  });
  const stars = new Points(starGeo, starMat);
  spin.add(stars);

  // ---------- Satellites ----------
  interface Track {
    norad: number;
    sat: Sat | null;
    pos: Vector3; // object space (Earth radii)
    world: Vector3;
    visible: boolean;
    info: SatInfo | null;
    ring: Line2;
    ringGeo: LineGeometry;
    tag: HTMLButtonElement | HTMLDivElement;
    tagMeta: HTMLElement;
  }

  const lineMats: LineMaterial[] = [];
  function lineMat(width: number) {
    const m = new LineMaterial({ linewidth: width, vertexColors: true, transparent: true, depthWrite: false, ...ADD });
    m.toneMapped = false;
    lineMats.push(m);
    return m;
  }

  const ringMatSel = lineMat(2.0);
  const ringMatDim = lineMat(1.0);
  const tracks: Track[] = norads.map((norad) => {
    const ringGeo = new LineGeometry();
    ringGeo.setPositions([0, 0, 0, 0, 0, 0]);
    ringGeo.setColors([0, 0, 0, 0, 0, 0]);
    const ring = new Line2(ringGeo, ringMatDim);
    ring.visible = false;
    spin.add(ring);
    const tag = document.createElement(interactive ? 'button' : 'div') as HTMLButtonElement | HTMLDivElement;
    tag.className = 'nda-globe__tag';
    if (interactive) (tag as HTMLButtonElement).type = 'button';
    tag.innerHTML = '<span class="nda-globe__dot"></span><span class="nda-globe__name"></span><span class="nda-globe__meta"></span>';
    (tag.querySelector('.nda-globe__name') as HTMLElement).textContent = String(norad);
    tag.style.visibility = 'hidden';
    overlay.appendChild(tag);
    return {
      norad,
      sat: null,
      pos: new Vector3(),
      world: new Vector3(),
      visible: false,
      info: null,
      ring,
      ringGeo,
      tag,
      tagMeta: tag.querySelector('.nda-globe__meta') as HTMLElement,
    };
  });

  const N = tracks.length;
  const mPos = new Float32Array(N * 3);
  const mCol = new Float32Array(N * 3);
  const mSize = new Float32Array(N);
  const mSel = new Float32Array(N);
  const markerGeo = new BufferGeometry();
  const mPosAttr = new BufferAttribute(mPos, 3);
  const mColAttr = new BufferAttribute(mCol, 3);
  const mSizeAttr = new BufferAttribute(mSize, 1);
  const mSelAttr = new BufferAttribute(mSel, 1);
  markerGeo.setAttribute('position', mPosAttr);
  markerGeo.setAttribute('aColor', mColAttr);
  markerGeo.setAttribute('aSize', mSizeAttr);
  markerGeo.setAttribute('aSel', mSelAttr);
  const timeU = { value: 0 };
  const markerMat = new ShaderMaterial({
    vertexShader: pointsVert,
    fragmentShader: markerFrag,
    uniforms: { uDpr: dprU, uTime: timeU },
    transparent: true,
    depthWrite: false,
    ...ADD,
  });
  const markers = new Points(markerGeo, markerMat);
  markers.frustumCulled = false;
  markers.renderOrder = 3;
  spin.add(markers);

  // Ground track (±1 orbit) and footprint of the selected satellite.
  const trackGeo = new LineGeometry();
  trackGeo.setPositions([0, 0, 0, 0, 0, 0]);
  trackGeo.setColors([0, 0, 0, 0, 0, 0]);
  const groundTrack = new Line2(trackGeo, lineMat(1.2));
  groundTrack.visible = false;
  spin.add(groundTrack);

  const footGeo = new LineGeometry();
  footGeo.setPositions([0, 0, 0, 0, 0, 0]);
  const footMat = lineMat(1.2);
  const footprint = new Line2(footGeo, footMat);
  footprint.visible = false;
  spin.add(footprint);
  let footAlt = -1;

  const nadirGeo = new BufferGeometry();
  const nadirPos = new BufferAttribute(new Float32Array(6), 3);
  nadirGeo.setAttribute('position', nadirPos);
  const nadirMat = new LineBasicMaterial({ color: C_AMBER.clone().multiplyScalar(0.55), transparent: true, depthWrite: false, ...ADD });
  nadirMat.toneMapped = false;
  const nadir = new Line(nadirGeo, nadirMat);
  nadir.frustumCulled = false;
  nadir.visible = false;
  spin.add(nadir);

  let selected = 0; // index into tracks
  let hovered = -1;

  function setColors(geo: LineGeometry, n: number, f: (t: number) => Color) {
    const arr: number[] = [];
    for (let i = 0; i < n; i++) {
      const c = f(i / (n - 1));
      arr.push(c.r, c.g, c.b);
    }
    geo.setColors(arr);
  }

  /** Trail ring: one orbital period ending at the satellite, inertial orbit frozen in today's Earth frame. */
  function buildRing(t: Track, now: Date) {
    if (!t.sat) return;
    const T = periodMin(t.sat) * 60000;
    const n = 180;
    const pts: number[] = [];
    const v = new Vector3();
    for (let i = 0; i < n; i++) {
      const d = new Date(now.getTime() - T + (T * i) / (n - 1));
      const p = ecef(t.sat, d, now);
      if (!p) return;
      toScene(p.x / EARTH_RADIUS_KM, p.y / EARTH_RADIUS_KM, p.z / EARTH_RADIUS_KM, v);
      pts.push(v.x, v.y, v.z);
    }
    t.ringGeo.setPositions(pts);
    const isSel = tracks[selected] === t;
    const base = isSel ? C_TEAL : C_CYAN;
    const tmp = new Color();
    setColors(t.ringGeo, n, (k) => tmp.copy(base).multiplyScalar(isSel ? 0.12 + 0.95 * Math.pow(k, 1.6) : 0.05 + 0.22 * k));
    t.ring.material = isSel ? ringMatSel : ringMatDim;
    t.ring.computeLineDistances();
    t.ring.visible = true;
  }

  /** Ground track for ±1 orbit around now, on the surface. */
  function buildGroundTrack(now: Date) {
    const t = tracks[selected];
    if (!t?.sat) return;
    const T = periodMin(t.sat) * 60000;
    const n = 360;
    const pts: number[] = [];
    const v = new Vector3();
    for (let i = 0; i < n; i++) {
      const d = new Date(now.getTime() - T + (2 * T * i) / (n - 1));
      const p = ecef(t.sat, d);
      if (!p) return;
      toScene(p.x, p.y, p.z, v).normalize().multiplyScalar(1.0025);
      pts.push(v.x, v.y, v.z);
    }
    trackGeo.setPositions(pts);
    const tmp = new Color();
    setColors(trackGeo, n, (k) => {
      // past: dim; future: brighter, fading towards +1 orbit
      const a = k < 0.5 ? 0.05 + 0.18 * (k / 0.5) : 0.4 - 0.32 * ((k - 0.5) / 0.5);
      return tmp.copy(C_TEAL).multiplyScalar(a);
    });
    groundTrack.computeLineDistances();
    groundTrack.visible = true;
  }

  function buildFootprint(altKm: number) {
    // Visibility circle (horizon) around +Y; oriented each frame with a quaternion.
    const a = Math.acos(1 / (1 + altKm / EARTH_RADIUS_KM));
    const n = 96;
    const pts: number[] = [];
    const r = 1.003;
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2;
      pts.push(Math.sin(a) * Math.cos(th) * r, Math.cos(a) * r, Math.sin(a) * Math.sin(th) * r);
    }
    footGeo.setPositions(pts);
    const tmp = new Color();
    setColors(footGeo, n + 1, () => tmp.copy(C_AMBER).multiplyScalar(0.32));
    footprint.computeLineDistances();
    footAlt = altKm;
  }

  // ---------- Camera / interaction state ----------
  let yaw = 0;
  let pitch = 0.3;
  let yawVel = 0;
  let pitchVel = 0;
  let dist = isLab ? 3.5 : 4.4;
  let distTarget = dist;
  let focusTarget: { yaw: number; pitch: number } | null = null;
  let lastInteract = -1e9;
  let scrollP = 0;
  let scrollPS = 0;
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };

  // Initial view: evening side of the terminator (lights visible), mid latitudes.
  const sun0 = sunEcef(new Date());
  {
    const f = facing(latLonToScene(isLab ? 20 : 22, sun0.lon + 62));
    yaw = f.yaw;
    pitch = f.pitch;
  }

  let w = 1;
  let h = 1;
  function resize() {
    const r = root.getBoundingClientRect();
    w = Math.max(1, Math.round(r.width));
    h = Math.max(1, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    dprU.value = dpr;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const off = opts.offsetX && w / h > 1.2 ? opts.offsetX : 0;
    if (off) camera.setViewOffset(w, h, -off * w, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    for (const m of lineMats) m.resolution.set(w, h);
  }

  function portraitBoost() {
    const a = w / h;
    return a < 1 ? 1 / Math.max(0.55, a) : 1;
  }

  // Pointer handling (lab / interactive)
  const pointers = new Map<number, { x: number; y: number }>();
  let downX = 0;
  let downY = 0;
  let downT = 0;
  let pinchD = 0;
  let lastMoveT = 0;

  function onDown(e: PointerEvent) {
    if ((e.target as HTMLElement).closest?.('.nda-globe__tag')) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downX = e.clientX;
    downY = e.clientY;
    downT = performance.now();
    lastMoveT = downT;
    focusTarget = null;
    yawVel = pitchVel = 0;
    lastInteract = performance.now();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchD = Math.hypot(a.x - b.x, a.y - b.y);
    }
    root.classList.add('is-dragging');
  }

  function onMove(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') updateHover(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveT) / 1000;
    lastMoveT = now;
    lastInteract = now;
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchD > 0) distTarget = clampDist(distTarget * (pinchD / d));
      pinchD = d;
      return;
    }
    const k = (2.2 / h) * (dist - 1) * 0.55;
    const dyaw = dx * k;
    const dpitch = dy * k;
    yaw += dyaw;
    pitch = clampPitch(pitch + dpitch);
    yawVel = yawVel * 0.6 + (dyaw / dt) * 0.4;
    pitchVel = pitchVel * 0.6 + (dpitch / dt) * 0.4;
  }

  function onUp(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchD = 0;
    if (pointers.size === 0) root.classList.remove('is-dragging');
    if (performance.now() - lastMoveT > 80) yawVel = pitchVel = 0;
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (moved < 6 && performance.now() - downT < 500) {
      const i = pick(e.clientX, e.clientY);
      if (i >= 0) select(i, true);
    }
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    distTarget = clampDist(distTarget * Math.exp(e.deltaY * 0.0012));
    lastInteract = performance.now();
  }

  function clampDist(d: number) {
    return Math.max(1.55, Math.min(7, d));
  }
  function clampPitch(p: number) {
    return Math.max(-1.25, Math.min(1.25, p));
  }

  function onWinMove(e: PointerEvent) {
    parallax.tx = (e.clientX / window.innerWidth) * 2 - 1;
    parallax.ty = (e.clientY / window.innerHeight) * 2 - 1;
  }

  const ndc = new Vector3();
  function screenOf(world: Vector3) {
    ndc.copy(world).project(camera);
    return { x: (ndc.x * 0.5 + 0.5) * w, y: (-ndc.y * 0.5 + 0.5) * h, front: ndc.z < 1 };
  }

  function occluded(world: Vector3) {
    // Ray camera → point hits the unit sphere first?
    const c = camera.position;
    const dx = world.x - c.x, dy = world.y - c.y, dz = world.z - c.z;
    const a = dx * dx + dy * dy + dz * dz;
    const b = 2 * (c.x * dx + c.y * dy + c.z * dz);
    const cc = c.x * c.x + c.y * c.y + c.z * c.z - 1;
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return false;
    const t1 = (-b - Math.sqrt(disc)) / (2 * a);
    return t1 > 0 && t1 < 1;
  }

  function pick(cx: number, cy: number) {
    const r = canvas.getBoundingClientRect();
    const x = cx - r.left;
    const y = cy - r.top;
    let best = -1;
    let bd = 22;
    tracks.forEach((t, i) => {
      if (!t.sat || !t.visible) return;
      const s = screenOf(t.world);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  function updateHover(cx: number, cy: number) {
    const i = pick(cx, cy);
    if (i !== hovered) {
      hovered = i;
      canvas.style.cursor = i >= 0 ? 'pointer' : '';
    }
  }

  function select(i: number, turn: boolean) {
    if (i < 0 || i >= tracks.length) return;
    const prev = selected;
    selected = i;
    const now = new Date();
    if (prev !== i && tracks[prev]) buildRing(tracks[prev], now);
    buildRing(tracks[i], now);
    buildGroundTrack(now);
    footAlt = -1;
    const t = tracks[i];
    if (turn && t.sat) {
      const f = facing(t.pos);
      focusTarget = { yaw: yaw + wrapPi(f.yaw - yaw), pitch: clampPitch(f.pitch * 0.85) };
    }
    const inf = t.sat ? info(t.sat, now) : null;
    if (inf) {
      t.info = inf;
      opts.onSelect?.(inf);
      opts.onTelemetry?.(inf);
    }
    tracks.forEach((tt, k) => tt.tag.classList.toggle('is-selected', k === i));
  }

  // ---------- Loop ----------
  let raf = 0;
  let running = false;
  let ready = false;
  let inView = true;
  let disposed = false;
  let lastT = 0;
  let firstFrame = true;
  let lastRing = 0;
  let lastTrack = 0;
  let lastTele = 0;
  let lastSun = 0;
  const quat = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const tmpV = new Vector3();
  const startT = performance.now();

  function updateSun(now: Date) {
    const s = sunEcef(now);
    toScene(s.x, s.y, s.z, sunObj).normalize();
  }

  function frame(tms: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, lastT ? (tms - lastT) / 1000 : 0.016);
    lastT = tms;
    const nowMs = Date.now();
    const now = new Date(nowMs);
    timeU.value = reduced ? 0.35 : (tms - startT) / 1000;

    if (nowMs - lastSun > 30000) {
      updateSun(now);
      lastSun = nowMs;
    }

    // --- rotation ---
    const dragging = pointers.size > 0;
    if (!dragging) {
      const damp = Math.exp(-dt * 2.6);
      yaw += yawVel * dt;
      pitch = clampPitch(pitch + pitchVel * dt);
      yawVel *= damp;
      pitchVel *= damp;
      if (focusTarget) {
        const k = 1 - Math.exp(-dt * 2.8);
        yaw += (focusTarget.yaw - yaw) * k;
        pitch += (focusTarget.pitch - pitch) * k;
        if (Math.abs(focusTarget.yaw - yaw) < 0.002 && Math.abs(focusTarget.pitch - pitch) < 0.002) focusTarget = null;
      } else if (!reduced) {
        const idle = performance.now() - lastInteract > 6000;
        if (idle) yaw += dt * (isLab ? 0.025 : 0.035);
      }
    }
    spin.rotation.y = yaw;
    tilt.rotation.x = pitch;

    // --- camera ---
    dist += (distTarget - dist) * (1 - Math.exp(-dt * 6));
    // First frame (e.g. page restored mid-scroll): start at the current progress instead of easing in.
    if (firstFrame) scrollPS = scrollP;
    firstFrame = false;
    scrollPS += (scrollP - scrollPS) * (1 - Math.exp(-dt * 5));
    const sp = reduced ? 0 : scrollPS;
    const e = sp * sp * (3 - 2 * sp);
    if (!reduced && !isLab) {
      parallax.x += (parallax.tx - parallax.x) * (1 - Math.exp(-dt * 2.5));
      parallax.y += (parallax.ty - parallax.y) * (1 - Math.exp(-dt * 2.5));
    }
    const boost = portraitBoost();
    const d = (isLab ? dist : dist - 2.1 * e) * boost;
    // Hero: as the user scrolls, dolly in and raise the aim so the Earth sinks into a horizon.
    const lift = isLab ? 0 : 0.92 * e;
    const px = isLab ? 0 : parallax.x * 0.12;
    const py = isLab ? 0 : -parallax.y * 0.08;
    camera.position.set(px * d * 0.3, py * d * 0.3 + lift * 0.35, d);
    camera.lookAt(0, lift, 0);
    camera.rotation.z = isLab ? 0 : -0.06 * e;
    camera.updateMatrixWorld();

    spin.updateMatrixWorld(true);
    camObj.copy(camera.position);
    spin.worldToLocal(camObj);

    // --- satellites ---
    for (let i = 0; i < N; i++) {
      const t = tracks[i];
      let ok = false;
      if (t.sat) {
        const p = ecef(t.sat, now);
        if (p) {
          toScene(p.x / EARTH_RADIUS_KM, p.y / EARTH_RADIUS_KM, p.z / EARTH_RADIUS_KM, t.pos);
          ok = true;
        }
      }
      const isSel = i === selected;
      const isHov = i === hovered;
      if (ok) {
        mPos.set([t.pos.x, t.pos.y, t.pos.z], i * 3);
        const c = isSel ? C_AMBER : isHov ? C_ICE : C_CYAN;
        const k = isSel ? 1.0 : 0.85;
        mCol.set([c.r * k, c.g * k, c.b * k], i * 3);
        mSize[i] = isSel ? (isLab ? 42 : 46) : isHov ? 30 : 22;
        mSel[i] = isSel ? 1 : 0;
        t.world.copy(t.pos).applyMatrix4(spin.matrixWorld);
        t.visible = !occluded(t.world);
      } else {
        mSize[i] = 0;
        t.visible = false;
      }
    }
    mPosAttr.needsUpdate = mColAttr.needsUpdate = mSizeAttr.needsUpdate = mSelAttr.needsUpdate = true;

    const sel = tracks[selected];
    if (sel?.sat) {
      if (nowMs - lastRing > 4000) {
        for (const t of tracks) buildRing(t, now);
        lastRing = nowMs;
      }
      if (nowMs - lastTrack > 15000) {
        buildGroundTrack(now);
        lastTrack = nowMs;
      }
      if (nowMs - lastTele > 1000) {
        for (const t of tracks) if (t.sat) t.info = info(t.sat, now);
        if (sel.info) {
          opts.onTelemetry?.(sel.info);
          if (footAlt < 0 || Math.abs(sel.info.altKm - footAlt) > 5) buildFootprint(sel.info.altKm);
        }
        lastTele = nowMs;
      }
      tmpV.copy(sel.pos).normalize();
      quat.setFromUnitVectors(up, tmpV);
      footprint.quaternion.copy(quat);
      footprint.visible = footAlt > 0;
      const np = nadirPos.array as Float32Array;
      np.set([tmpV.x * 1.002, tmpV.y * 1.002, tmpV.z * 1.002, sel.pos.x, sel.pos.y, sel.pos.z]);
      nadirPos.needsUpdate = true;
      nadir.visible = true;
    }

    // --- labels ---
    for (let i = 0; i < N; i++) {
      const t = tracks[i];
      const show = t.sat && t.visible && (isLab || i === selected);
      if (!show) {
        t.tag.style.visibility = 'hidden';
        continue;
      }
      const s = screenOf(t.world);
      t.tag.style.visibility = 'visible';
      t.tag.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0)`;
      const active = i === selected || i === hovered;
      t.tag.classList.toggle('is-active', active);
      t.tag.classList.toggle('is-hover', i === hovered);
      if (active && t.info) {
        t.tagMeta.textContent = `${Math.round(t.info.altKm)} km · ${t.info.speedKmS.toFixed(2)} km/s`;
      }
    }

    renderer.render(scene, camera);
  }

  function updateRunning() {
    const should = ready && inView && !document.hidden && !disposed;
    if (should && !running) {
      running = true;
      lastT = 0;
      raf = requestAnimationFrame(frame);
    } else if (!should && running) {
      running = false;
      cancelAnimationFrame(raf);
    }
  }

  // ---------- Load textures ----------
  const base = texturesBase();
  const textures: Texture[] = [];
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function loadTex(name: string, srgb: boolean) {
    return new Promise<Texture>((res, rej) => {
      loader.load(
        base + name,
        (t) => {
          t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
          t.anisotropy = maxAniso;
          textures.push(t);
          res(t);
        },
        undefined,
        rej,
      );
    });
  }

  // 4K only where it shows: large screens with dense pixels. Phones/tablets get the 2K map (~250 KB vs ~1 MB).
  const big = Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio || 1, 2) > 2200;
  const dayP = loadTex(big ? 'earth-day-4k.jpg' : 'earth-day-2k.jpg', true);
  Promise.all([dayP, loadTex('earth-night-2k.jpg', true), loadTex('earth-water-2k.jpg', false)])
    .then(([day, night, water]) => {
      if (disposed) return;
      earthMat.uniforms.uDay.value = day;
      earthMat.uniforms.uNight.value = night;
      earthMat.uniforms.uWater.value = water;
      updateSun(new Date());
      ready = true;
      resize();
      updateRunning();
      requestAnimationFrame(() => root.classList.add('is-ready'));
    })
    .catch(() => {
      if (disposed) return;
      // Textures missing: degrade to the static image (or nothing) instead of a black ball.
      dispose();
      showFallback(canvas, overlay);
    });

  // ---------- Load satellites ----------
  const abort = new AbortController();
  tracks.forEach((t, i) => {
    // Show the embedded TLE immediately; swap to live data as soon as it arrives.
    t.sat = fallbackSat(t.norad);
    applyName(t);
    loadSat(t.norad, abort.signal).then((s) => {
      if (disposed || !s) return;
      t.sat = s;
      applyName(t);
      const now = new Date();
      buildRing(t, now);
      if (i === selected) {
        buildGroundTrack(now);
        t.info = info(s, now);
        if (t.info) opts.onTelemetry?.(t.info);
      }
    });
  });
  function applyName(t: Track) {
    (t.tag.querySelector('.nda-globe__name') as HTMLElement).textContent = t.sat ? t.sat.name : String(t.norad);
    t.tag.setAttribute('aria-label', `${t.sat ? t.sat.name : t.norad}: select`);
  }
  {
    const now = new Date();
    tracks.forEach((t) => buildRing(t, now));
    buildGroundTrack(now);
    const first = tracks[0];
    if (first?.sat) {
      first.info = info(first.sat, now);
      if (isLab) {
        // Start facing the selected satellite.
        const p = ecef(first.sat, now);
        if (p) {
          const f = facing(toScene(p.x, p.y, p.z, new Vector3()));
          yaw = f.yaw;
          pitch = clampPitch(f.pitch * 0.85);
        }
      }
      tracks[0].tag.classList.add('is-selected');
      if (first.info) {
        opts.onSelect?.(first.info);
        opts.onTelemetry?.(first.info);
      }
    }
  }
  if (interactive) {
    tracks.forEach((t, i) => t.tag.addEventListener('click', () => select(i, true)));
  }

  // ---------- Listeners ----------
  resize();
  const ro = new ResizeObserver(() => resize());
  ro.observe(root);
  const io = new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting;
    updateRunning();
  });
  io.observe(root);
  const onVis = () => updateRunning();
  document.addEventListener('visibilitychange', onVis);
  const onReduce = () => (reduced = reduceMQ.matches);
  reduceMQ.addEventListener?.('change', onReduce);

  if (interactive) {
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', () => {
      if (!pointers.size) hovered = -1;
    });
    if (isLab) canvas.addEventListener('wheel', onWheel, { passive: false });
  } else {
    canvas.style.pointerEvents = 'none';
  }
  if (!isLab) window.addEventListener('pointermove', onWinMove, { passive: true });

  const onCtxLost = (e: Event) => {
    e.preventDefault();
    running = false;
    cancelAnimationFrame(raf);
  };
  const onCtxRestored = () => updateRunning();
  canvas.addEventListener('webglcontextlost', onCtxLost);
  canvas.addEventListener('webglcontextrestored', onCtxRestored);

  function dispose() {
    if (disposed) return;
    disposed = true;
    running = false;
    cancelAnimationFrame(raf);
    abort.abort();
    ro.disconnect();
    io.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    reduceMQ.removeEventListener?.('change', onReduce);
    window.removeEventListener('pointermove', onWinMove);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('webglcontextlost', onCtxLost);
    canvas.removeEventListener('webglcontextrestored', onCtxRestored);
    for (const t of tracks) {
      t.ringGeo.dispose();
      t.tag.remove();
    }
    [earthGeo, atmoGeo, starGeo, markerGeo, trackGeo, footGeo, nadirGeo].forEach((g) => g.dispose());
    [earthMat, atmoMat, starMat, markerMat, nadirMat, ...lineMats].forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    root.classList.remove('is-ready');
  }

  return {
    setScrollProgress(p: number) {
      scrollP = Math.max(0, Math.min(1, p || 0));
    },
    focus(norad: number) {
      const i = tracks.findIndex((t) => t.norad === norad);
      if (i >= 0) select(i, true);
    },
    dispose,
  };
}
