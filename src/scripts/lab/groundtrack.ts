// Ground Track Studio: equirectangular canvas map with the real day/night terminator,
// SGP4 ground tracks (past + future), instrument swaths, pass prediction over an observer
// and a polar sky plot. All propagation runs in the browser (satellite.js).
import { propagate, gstime, eciToGeodetic, eciToEcf, ecfToLookAngles, degreesLat, degreesLong } from 'satellite.js';
import { loadSat, info, sunEcef, periodMin } from '../globe/sats';
import type { Sat } from '../globe/sats';
import { $, $$, setText, fitCanvas, fmtLat, fmtLon, utcHM, pad2, status, basePath, loadImage, getJSON, reduced, whenVisible } from './common';

const RE = 6371;
const D2R = Math.PI / 180;

interface Def {
  norad: number;
  label: string;
  group: string;
  /** instrument swath width (km) for Earth-observation payloads */
  swath?: number;
  instr?: string;
}

export const SATS: Def[] = [
  { norad: 25544, label: 'ISS', group: 'Crewed' },
  { norad: 48274, label: 'Tiangong', group: 'Crewed' },
  { norad: 20580, label: 'Hubble', group: 'Science' },
  { norad: 39634, label: 'Sentinel-1A', group: 'Copernicus', swath: 250, instr: 'C-SAR · IW mode' },
  { norad: 62261, label: 'Sentinel-1C', group: 'Copernicus', swath: 250, instr: 'C-SAR · IW mode' },
  { norad: 40697, label: 'Sentinel-2A', group: 'Copernicus', swath: 290, instr: 'MSI · 13 bands' },
  { norad: 42063, label: 'Sentinel-2B', group: 'Copernicus', swath: 290, instr: 'MSI · 13 bands' },
  { norad: 60989, label: 'Sentinel-2C', group: 'Copernicus', swath: 290, instr: 'MSI · 13 bands' },
  { norad: 49260, label: 'Landsat 9', group: 'Earth obs.', swath: 185, instr: 'OLI-2 · TIRS-2' },
  { norad: 25994, label: 'Terra', group: 'Earth obs.', swath: 2330, instr: 'MODIS' },
];

interface Pass {
  aos: Date;
  tca: Date;
  los: Date;
  maxEl: number;
  aosAz: number;
  losAz: number;
  visible: boolean;
  path: Array<[number, number]>; // az, el (deg)
}

const root = $('#studio');
if (root) whenVisible(root, () => init(root as HTMLElement), '600px');

function init(root: HTMLElement) {
  const canvas = $<HTMLCanvasElement>('canvas.gt-map', root)!;
  const sky = $<HTMLCanvasElement>('canvas.gt-sky', root);
  const pill = $('[data-status]', root);
  const chips = $('.gt-chips', root)!;
  const readout = $('.gt-cursor', root);
  const T = (k: string) => root.querySelector(`[data-t="${k}"]`);

  // ---- satellite chips ----
  let groupName = '';
  chips.innerHTML = SATS.map((s) => {
    const head = s.group !== groupName ? `<span class="gt-group">${(groupName = s.group)}</span>` : '';
    return `${head}<button type="button" class="chip" data-norad="${s.norad}" aria-pressed="false">${s.label}</button>`;
  }).join('');

  // ---- state ----
  const sats = new Map<number, Sat>();
  let selected = Number(new URLSearchParams(location.search).get('sat')) || 40697;
  if (!SATS.some((s) => s.norad === selected)) selected = 40697;
  let warp = 1; // simulated seconds per real second
  let simOffset = 0; // ms ahead of real time
  let lastReal = performance.now();
  let observer: { lat: number; lon: number; label: string } | null = { lat: 45.0628, lon: 7.6625, label: 'Turin' };
  let passes: Pass[] = [];
  let passesFor = '';
  let showSwath = true;
  let showTerm = true;
  let hover: { x: number; y: number } | null = null;

  const simNow = () => new Date(Date.now() + simOffset);

  // ---- base map textures + terminator mask ----
  const base = basePath() + 'textures/';
  let day: HTMLImageElement | null = null;
  let night: HTMLImageElement | null = null;
  Promise.all([loadImage(base + 'earth-day-2k.jpg'), loadImage(base + 'earth-night-2k.jpg')])
    .then(([d, n]) => {
      day = d;
      night = n;
      maskAt = 0;
    })
    .catch(() => {});

  const MW = 240, MH = 120;
  const mask = document.createElement('canvas');
  mask.width = MW;
  mask.height = MH;
  const mctx = mask.getContext('2d')!;
  const mimg = mctx.createImageData(MW, MH);
  let maskAt = 0;
  function buildMask(t: Date) {
    const s = sunEcef(t);
    for (let j = 0; j < MH; j++) {
      const lat = (90 - ((j + 0.5) / MH) * 180) * D2R;
      const cl = Math.cos(lat), sl = Math.sin(lat);
      for (let i = 0; i < MW; i++) {
        const lon = (((i + 0.5) / MW) * 360 - 180) * D2R;
        const dot = cl * Math.cos(lon) * s.x + cl * Math.sin(lon) * s.y + sl * s.z; // sin(sun elevation)
        // night factor: 0 in daylight, 1 below -12° (nautical twilight), smooth in between
        const f = Math.max(0, Math.min(1, (0.05 - dot) / 0.26));
        const k = (j * MW + i) * 4;
        mimg.data[k] = mimg.data[k + 1] = mimg.data[k + 2] = 0;
        mimg.data[k + 3] = Math.round(f * f * (3 - 2 * f) * 255);
      }
    }
    mctx.putImageData(mimg, 0, 0);
  }

  // offscreen composite of day + night, rebuilt when the mask changes or the canvas resizes
  const comp = document.createElement('canvas');
  let compKey = '';
  function composite(w: number, h: number, t: Date) {
    const key = `${w}x${h}`;
    if (!day) return null;
    if (Math.abs(t.getTime() - maskAt) > 60000 || key !== compKey) {
      buildMask(t);
      maskAt = t.getTime();
      compKey = key;
      comp.width = w;
      comp.height = h;
      const c = comp.getContext('2d')!;
      c.globalCompositeOperation = 'source-over';
      c.drawImage(day, 0, 0, w, h);
      // darken day side slightly so overlays read
      c.fillStyle = 'rgba(2,7,13,0.28)';
      c.fillRect(0, 0, w, h);
      if (showTerm && night) {
        const n = document.createElement('canvas');
        n.width = w;
        n.height = h;
        const nc = n.getContext('2d')!;
        nc.fillStyle = '#02070d';
        nc.fillRect(0, 0, w, h);
        nc.globalAlpha = 0.9;
        nc.drawImage(night, 0, 0, w, h);
        nc.globalAlpha = 1;
        nc.globalCompositeOperation = 'destination-in';
        nc.imageSmoothingEnabled = true;
        nc.drawImage(mask, 0, 0, w, h);
        c.drawImage(n, 0, 0);
      }
    }
    return comp;
  }

  // ---- satellites ----
  async function ensure(norad: number) {
    if (sats.has(norad)) return sats.get(norad)!;
    const s = await loadSat(norad);
    if (s) {
      const def = SATS.find((d) => d.norad === norad);
      if (def) s.name = def.label;
      sats.set(norad, s);
    }
    return s;
  }
  status(pill, 'wait');
  // Load the selected one first, then the rest in the background.
  ensure(selected).then(() => {
    select(selected);
    SATS.forEach((d, i) => setTimeout(() => ensure(d.norad), 150 * i));
  });

  function select(n: number) {
    selected = n;
    $$<HTMLButtonElement>('button[data-norad]', chips).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.norad) === n)));
    ensure(n).then((s) => {
      status(pill, s ? (s.source === 'live' ? 'live' : 'idle') : 'lost', s ? (s.source === 'live' ? 'Live TLE' : 'Fallback TLE') : 'No elements');
      passesFor = '';
      updatePasses();
    });
  }
  chips.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-norad]');
    if (b) select(Number(b.dataset.norad));
  });

  // ---- controls ----
  $$<HTMLButtonElement>('[data-warp]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const v = Number(b.dataset.warp);
      if (v === 1) simOffset = 0;
      warp = v;
      $$<HTMLButtonElement>('[data-warp]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }),
  );
  $('[data-toggle="swath"]', root)?.addEventListener('click', (e) => {
    showSwath = !showSwath;
    (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(showSwath));
  });
  $('[data-toggle="term"]', root)?.addEventListener('click', (e) => {
    showTerm = !showTerm;
    compKey = '';
    (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(showTerm));
  });

  const locBtn = $<HTMLButtonElement>('[data-locate]', root);
  locBtn?.addEventListener('click', () => {
    if (!navigator.geolocation) return;
    setText(locBtn, 'Locating…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setObserver(p.coords.latitude, p.coords.longitude, 'Your location');
        setText(locBtn, 'Use my location');
      },
      () => setText(locBtn, 'Location denied · click the map'),
      { maximumAge: 600000, timeout: 10000 },
    );
  });
  $$<HTMLButtonElement>('[data-observer]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const [la, lo] = b.dataset.observer!.split(',').map(Number);
      setObserver(la, lo, b.textContent || '');
    }),
  );

  function setObserver(lat: number, lon: number, label: string) {
    observer = { lat, lon, label };
    passesFor = '';
    updatePasses();
  }

  // click / hover on map
  const toLL = (ev: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    return { x, y, lon: (x / r.width) * 360 - 180, lat: 90 - (y / r.height) * 180 };
  };
  canvas.addEventListener('click', (ev) => {
    const p = toLL(ev);
    setObserver(p.lat, p.lon, `${fmtLat(p.lat, 1)} ${fmtLon(p.lon, 1)}`);
  });
  canvas.addEventListener('pointermove', (ev) => {
    const p = toLL(ev);
    hover = { x: p.x, y: p.y };
    setText(readout, `${fmtLat(p.lat)} · ${fmtLon(p.lon)} · click to set observer`);
  });
  canvas.addEventListener('pointerleave', () => {
    hover = null;
    setText(readout, 'Hover the map · click to place an observer');
  });

  // ---- geometry helpers ----
  function subpoint(s: Sat, t: Date) {
    const pv = propagate(s.rec, t);
    const p = pv.position;
    if (!p || typeof p === 'boolean') return null;
    const g = eciToGeodetic(p, gstime(t));
    return { lat: degreesLat(g.latitude), lon: degreesLong(g.longitude), alt: g.height, eci: p };
  }
  function sunlit(eci: { x: number; y: number; z: number }, t: Date) {
    const ecf = eciToEcf(eci, gstime(t));
    const s = sunEcef(t);
    const d = ecf.x * s.x + ecf.y * s.y + ecf.z * s.z;
    if (d > 0) return true;
    const px = ecf.x - d * s.x, py = ecf.y - d * s.y, pz = ecf.z - d * s.z;
    return Math.hypot(px, py, pz) > RE;
  }
  function destination(lat: number, lon: number, brg: number, distKm: number): [number, number] {
    const d = distKm / RE, la = lat * D2R, lo = lon * D2R, b = brg * D2R;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return [la2 / D2R, ((((lo2 / D2R) + 540) % 360) - 180)];
  }
  function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
    const la1 = a.lat * D2R, la2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R;
    return Math.atan2(Math.sin(dl) * Math.cos(la2), Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl)) / D2R;
  }

  // ---- pass prediction ----
  function updatePasses() {
    const s = sats.get(selected);
    const list = $('.gt-passes', root);
    if (!list) return;
    if (!observer) {
      list.innerHTML = `<li class="empty">Place an observer (button above or click the map) to predict passes.</li>`;
      drawSky();
      return;
    }
    if (!s) return;
    const key = `${selected}|${observer.lat.toFixed(2)}|${observer.lon.toFixed(2)}|${Math.floor(simNow().getTime() / 600000)}`;
    if (key === passesFor) return;
    passesFor = key;
    const gd = { latitude: observer.lat * D2R, longitude: observer.lon * D2R, height: 0.25 };
    const start = simNow().getTime() - 15 * 60000;
    const out: Pass[] = [];
    let cur: Pass | null = null;
    const step = 20000;
    for (let t = start; t < start + 36 * 3600000 && out.length < 6; t += step) {
      const d = new Date(t);
      const pv = propagate(s.rec, d);
      const p = pv.position;
      if (!p || typeof p === 'boolean') continue;
      const la = ecfToLookAngles(gd, eciToEcf(p, gstime(d)));
      const el = la.elevation / D2R, az = (la.azimuth / D2R + 360) % 360;
      if (el > 0) {
        if (!cur) cur = { aos: d, tca: d, los: d, maxEl: el, aosAz: az, losAz: az, visible: false, path: [] };
        cur.path.push([az, el]);
        if (el > cur.maxEl) {
          cur.maxEl = el;
          cur.tca = d;
        }
        cur.los = d;
        cur.losAz = az;
        if (!cur.visible && el > 10) {
          const sunEl = Math.asin(sunDotAt(observer.lat, observer.lon, d)) / D2R;
          if (sunEl < -6 && sunlit(p, d)) cur.visible = true;
        }
      } else if (cur) {
        if (cur.maxEl >= 10 && cur.los.getTime() > simNow().getTime()) out.push(cur);
        cur = null;
      }
    }
    passes = out;
    const compass = (a: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(a / 45) % 8];
    const dd = (d: Date) => `${d.toISOString().slice(5, 10)} ${utcHM(d)}`;
    list.innerHTML = out.length
      ? out
          .map(
            (p, i) => `<li class="${i === 0 ? 'next' : ''}">
          <span class="when"><b>${dd(p.aos)}</b> UTC</span>
          <span class="el"><i style="--e:${Math.min(1, p.maxEl / 90).toFixed(2)}"></i>${p.maxEl.toFixed(0)}°</span>
          <span class="dir">${compass(p.aosAz)} → ${compass(p.losAz)} · ${Math.round((p.los.getTime() - p.aos.getTime()) / 60000)} min</span>
          ${p.visible ? '<span class="vis" title="Satellite in sunlight, observer in darkness">Visible</span>' : ''}
        </li>`,
          )
          .join('')
      : `<li class="empty">No passes above 10° in the next 36 h from ${observer.label}.</li>`;
    setText(T('obs'), observer.label);
    drawSky();
  }
  function sunDotAt(lat: number, lon: number, t: Date) {
    const s = sunEcef(t);
    const la = lat * D2R, lo = lon * D2R;
    return Math.cos(la) * Math.cos(lo) * s.x + Math.cos(la) * Math.sin(lo) * s.y + Math.sin(la) * s.z;
  }

  // ---- polar sky plot of the next pass ----
  function drawSky(live?: { az: number; el: number } | null) {
    if (!sky) return;
    const ctx = fitCanvas(sky);
    const w = sky.clientWidth, h = sky.clientHeight, cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 16;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(167,180,194,.18)';
    ctx.lineWidth = 1;
    [0, 30, 60].forEach((e) => {
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1 - e / 90), 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(cx - R, cy);
    ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.stroke();
    ctx.fillStyle = 'rgba(167,180,194,.7)';
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy - R - 9);
    ctx.fillText('S', cx, cy + R + 9);
    ctx.fillText('E', cx + R + 9, cy);
    ctx.fillText('W', cx - R - 9, cy);
    const P = (az: number, el: number) => {
      const r = R * (1 - el / 90);
      return [cx + r * Math.sin(az * D2R), cy - r * Math.cos(az * D2R)];
    };
    const p = passes[0];
    if (p) {
      const grd = ctx.createLinearGradient(0, 0, w, h);
      grd.addColorStop(0, '#00A9CE');
      grd.addColorStop(1, '#00AE9D');
      ctx.strokeStyle = grd;
      ctx.lineWidth = 2;
      ctx.beginPath();
      p.path.forEach(([az, el], i) => {
        const [x, y] = P(az, el);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      const [ax, ay] = P(p.path[0][0], p.path[0][1]);
      ctx.fillStyle = '#00A9CE';
      ctx.beginPath();
      ctx.arc(ax, ay, 3, 0, Math.PI * 2);
      ctx.fill();
      setText(T('skyLabel'), `Next pass · max ${p.maxEl.toFixed(0)}° at ${utcHM(p.tca)} UTC`);
    } else setText(T('skyLabel'), observer ? 'No pass in the window' : 'No observer');
    if (live && live.el > 0) {
      const [x, y] = P(live.az, live.el);
      ctx.fillStyle = '#F5A623';
      ctx.shadowColor = '#F5A623';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  // ---- ISS cross-check: SGP4 vs wheretheiss.at live position ----
  async function crossCheck() {
    const iss = sats.get(25544) || (await ensure(25544));
    try {
      const d = await getJSON<{ latitude: number; longitude: number; altitude: number; timestamp: number }>(
        'https://api.wheretheiss.at/v1/satellites/25544',
        { cache: 'no-store', timeout: 8000 },
      );
      if (!iss) return;
      const sp = subpoint(iss, new Date(d.timestamp * 1000));
      if (!sp) return;
      const a = { lat: d.latitude * D2R, lon: d.longitude * D2R }, b = { lat: sp.lat * D2R, lon: sp.lon * D2R };
      const ground = 2 * RE * Math.asin(Math.sqrt(Math.sin((b.lat - a.lat) / 2) ** 2 + Math.cos(a.lat) * Math.cos(b.lat) * Math.sin((b.lon - a.lon) / 2) ** 2));
      setText(T('xLive'), `${fmtLat(d.latitude)} ${fmtLon(d.longitude)}`);
      setText(T('xModel'), `${fmtLat(sp.lat)} ${fmtLon(sp.lon)}`);
      setText(T('xRes'), `${ground.toFixed(1)} km`);
      setText(T('xAlt'), `${(sp.alt - d.altitude).toFixed(1)} km`);
      status($('[data-status="x"]', root), 'live');
    } catch {
      status($('[data-status="x"]', root), 'lost');
    }
  }
  crossCheck();
  setInterval(() => !document.hidden && crossCheck(), 10000);

  // ---- render loop ----
  let visible = true;
  new IntersectionObserver((e) => (visible = e[0].isIntersecting)).observe(canvas);
  let lastTrack = 0;
  let track: Array<{ lat: number; lon: number; t: number }> = [];
  let lastTele = 0;
  let lastSky = 0;

  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = now - lastReal;
    lastReal = now;
    if (warp !== 1) simOffset += dt * (warp - 1);
    if (!visible || document.hidden) return;
    const t = simNow();
    const ctx = fitCanvas(canvas);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const X = (lon: number) => ((lon + 180) / 360) * w;
    const Y = (lat: number) => ((90 - lat) / 180) * h;

    // background
    const bg = composite(canvas.width, canvas.height, t);
    ctx.clearRect(0, 0, w, h);
    if (bg) ctx.drawImage(bg, 0, 0, w, h);
    else {
      ctx.fillStyle = '#04121d';
      ctx.fillRect(0, 0, w, h);
    }
    // graticule
    ctx.strokeStyle = 'rgba(0,169,206,.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let lo = -150; lo <= 150; lo += 30) {
      ctx.moveTo(X(lo), 0);
      ctx.lineTo(X(lo), h);
    }
    for (let la = -60; la <= 60; la += 30) {
      ctx.moveTo(0, Y(la));
      ctx.lineTo(w, Y(la));
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,169,206,.22)';
    ctx.beginPath();
    ctx.moveTo(0, Y(0));
    ctx.lineTo(w, Y(0));
    ctx.stroke();

    // subsolar point
    const sun = sunEcef(t);
    const sx = X(sun.lon), sy = Y(sun.lat);
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 26);
    sg.addColorStop(0, 'rgba(245,166,35,.9)');
    sg.addColorStop(1, 'rgba(245,166,35,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, 26, 0, Math.PI * 2);
    ctx.fill();

    const s = sats.get(selected);
    const def = SATS.find((d) => d.norad === selected)!;

    // track (recomputed at most 10×/s)
    if (s && (now - lastTrack > 100 || !track.length)) {
      lastTrack = now;
      const per = periodMin(s) * 60000;
      track = [];
      const step = Math.max(20000, per / 240);
      for (let k = -per; k <= per * 1.6; k += step) {
        const sp = subpoint(s, new Date(t.getTime() + k));
        if (sp) track.push({ lat: sp.lat, lon: sp.lon, t: k });
      }
    }

    // swath band along the future track
    if (s && showSwath && def.swath && track.length) {
      ctx.fillStyle = 'rgba(0,174,157,.20)';
      ctx.strokeStyle = 'rgba(0,174,157,.45)';
      for (let i = 0; i < track.length - 1; i++) {
        const a = track[i], b = track[i + 1];
        if (a.t < 0 || Math.abs(a.lon - b.lon) > 90) continue;
        const brg = bearing(a, b);
        const h2 = def.swath / 2;
        const p1 = destination(a.lat, a.lon, brg - 90, h2), p2 = destination(a.lat, a.lon, brg + 90, h2);
        const p3 = destination(b.lat, b.lon, brg + 90, h2), p4 = destination(b.lat, b.lon, brg - 90, h2);
        const lons = [p1[1], p2[1], p3[1], p4[1]];
        if (Math.max(...lons) - Math.min(...lons) > 90) continue;
        ctx.beginPath();
        ctx.moveTo(X(p1[1]), Y(p1[0]));
        ctx.lineTo(X(p2[1]), Y(p2[0]));
        ctx.lineTo(X(p3[1]), Y(p3[0]));
        ctx.lineTo(X(p4[1]), Y(p4[0]));
        ctx.closePath();
        ctx.fill();
      }
    }

    // past (dim) and future (bright, dashed) track, split at the antimeridian
    const drawTrack = (future: boolean) => {
      ctx.beginPath();
      let prev: { lat: number; lon: number } | null = null;
      for (const p of track) {
        if (future ? p.t < 0 : p.t > 0) {
          prev = null;
          continue;
        }
        if (prev && Math.abs(p.lon - prev.lon) < 180) ctx.lineTo(X(p.lon), Y(p.lat));
        else ctx.moveTo(X(p.lon), Y(p.lat));
        prev = p;
      }
      ctx.stroke();
    };
    ctx.lineWidth = 1.5;
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(167,180,194,.45)';
    drawTrack(false);
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = '#00A9CE';
    ctx.lineWidth = 1.8;
    drawTrack(true);
    ctx.setLineDash([]);

    // other satellites
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'middle';
    sats.forEach((o) => {
      if (o.norad === selected) return;
      const sp = subpoint(o, t);
      if (!sp) return;
      const x = X(sp.lon), y = Y(sp.lat);
      ctx.fillStyle = 'rgba(189,239,255,.85)';
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(167,180,194,.75)';
      ctx.fillText(o.name.toUpperCase(), x + 6, y);
    });

    // selected satellite: visibility footprint + marker
    if (s) {
      const sp = subpoint(s, t);
      if (sp) {
        const lam = Math.acos(RE / (RE + sp.alt)) * RE; // ground radius of the horizon circle (km)
        ctx.strokeStyle = 'rgba(245,166,35,.55)';
        ctx.fillStyle = 'rgba(245,166,35,.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        let prevLon: number | null = null;
        for (let b = 0; b <= 360; b += 5) {
          const [la, lo] = destination(sp.lat, sp.lon, b, lam);
          if (prevLon !== null && Math.abs(lo - prevLon) > 180) ctx.moveTo(X(lo), Y(la));
          else if (b === 0) ctx.moveTo(X(lo), Y(la));
          else ctx.lineTo(X(lo), Y(la));
          prevLon = lo;
        }
        ctx.stroke();
        const x = X(sp.lon), y = Y(sp.lat);
        const pulse = reduced ? 0.5 : (now / 1400) % 1;
        ctx.strokeStyle = `rgba(245,166,35,${1 - pulse})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 5 + pulse * 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#F5A623';
        ctx.shadowColor = '#F5A623';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = '600 11px "IBM Plex Mono", monospace';
        ctx.fillText(s.name.toUpperCase(), x + 10, y - 12);

        if (now - lastTele > 250) {
          lastTele = now;
          const inf = info(s, t);
          if (inf) {
            setText(T('name'), s.name);
            setText(T('norad'), String(s.norad));
            setText(T('alt'), inf.altKm.toFixed(1));
            setText(T('spd'), inf.speedKmS.toFixed(3));
            setText(T('lat'), fmtLat(inf.lat));
            setText(T('lon'), fmtLon(inf.lon));
            setText(T('per'), `${inf.periodMin.toFixed(1)} min`);
            setText(T('inc'), `${inf.inclinationDeg.toFixed(2)}°`);
            setText(T('ill'), sunlit(sp.eci, t) ? 'Sunlit' : 'Eclipse');
            setText(T('instr'), def.instr ? `${def.instr} · ${def.swath} km swath` : '—');
            setText(T('epoch'), `${s.source === 'live' ? 'Live' : 'Fallback'} · epoch ${inf.tleEpoch.toISOString().slice(0, 16).replace('T', ' ')}`);
            const altBar = $<HTMLElement>('[data-t="altBar"]', root);
            if (altBar) altBar.style.setProperty('--v', String(Math.min(1, inf.altKm / 800)));
          }
          setText(T('sim'), `${t.toISOString().slice(0, 10)} ${utcHM(t)}:${pad2(t.getUTCSeconds())} UTC${warp !== 1 ? ` · ×${warp}` : ''}`);
        }
        // live look angles for the sky plot
        if (observer && now - lastSky > 500) {
          lastSky = now;
          updatePasses();
          const gd = { latitude: observer.lat * D2R, longitude: observer.lon * D2R, height: 0.25 };
          const la = ecfToLookAngles(gd, eciToEcf(sp.eci, gstime(t)));
          const el = la.elevation / D2R;
          drawSky({ az: (la.azimuth / D2R + 360) % 360, el });
          setText(T('look'), el > 0 ? `Above horizon · el ${el.toFixed(1)}°` : `Below horizon · el ${el.toFixed(0)}°`);
        }
      }
    }

    // observer
    if (observer) {
      const x = X(observer.lon), y = Y(observer.lat);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    // crosshair
    if (hover) {
      ctx.strokeStyle = 'rgba(255,255,255,.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hover.x, 0);
      ctx.lineTo(hover.x, h);
      ctx.moveTo(0, hover.y);
      ctx.lineTo(w, hover.y);
      ctx.stroke();
    }
  }
  requestAnimationFrame(frame);
  drawSky();
  updatePasses();
}
