// Copernicus Atmosphere Monitoring Service (CAMS) forecast, sampled on a 10° global grid through
// Open-Meteo (CC BY 4.0), bilinearly interpolated and animated hour by hour on a canvas.
import { $, $$, setText, status, getJSON, fitCanvas, ramp, cssGradient, whenVisible, basePath, loadImage, fmtLat, fmtLon, reduced } from './common';

interface Variable {
  id: string;
  label: string;
  unit: string;
  max: number;
  /** what the quantity is, one line */
  note: string;
}
const VARS: Variable[] = [
  { id: 'pm2_5', label: 'PM2.5', unit: 'µg/m³', max: 100, note: 'Fine particulate matter at the surface (diameter < 2.5 µm).' },
  { id: 'nitrogen_dioxide', label: 'NO₂', unit: 'µg/m³', max: 60, note: 'Nitrogen dioxide at the surface: traffic, industry and shipping lanes.' },
  { id: 'aerosol_optical_depth', label: 'Aerosol optical depth', unit: '', max: 1.5, note: 'Column aerosol optical depth at 550 nm: how much sunlight the aerosol column removes.' },
  { id: 'dust', label: 'Desert dust', unit: 'µg/m³', max: 600, note: 'Mineral dust at the surface: Saharan and Asian dust outbreaks.' },
];
const STOPS: Array<[number, string]> = [
  [0, '#0b2a3c'], [0.18, '#0f6f7a'], [0.36, '#2fb38a'], [0.52, '#c3dd4f'], [0.66, '#fbd23c'], [0.8, '#f5862a'], [0.92, '#d7301f'], [1, '#7a0e3a'],
];
const LATS: number[] = [];
const LONS: number[] = [];
for (let la = 80; la >= -80; la -= 10) LATS.push(la);
for (let lo = -180; lo < 180; lo += 10) LONS.push(lo);

const root = $('#copernicus');
if (root) whenVisible(root, () => init(root as HTMLElement), '300px');

function init(root: HTMLElement) {
  const canvas = $<HTMLCanvasElement>('canvas.aq-map', root)!;
  const pill = $('[data-status]', root);
  const slider = $<HTMLInputElement>('input[type="range"]', root)!;
  const play = $<HTMLButtonElement>('[data-play]', root);
  const T = (k: string) => root.querySelector(`[data-t="${k}"]`);
  const lut = ramp(STOPS);
  const legend = $<HTMLElement>('.aq-legend i', root);
  if (legend) legend.style.backgroundImage = cssGradient(STOPS);

  let v = VARS[0];
  const cache = new Map<string, { times: string[]; grid: Float32Array[] }>(); // grid[hour][row*cols+col]
  let hour = 0;
  let data: { times: string[]; grid: Float32Array[] } | null = null;
  let hover: { lat: number; lon: number } | null = null;

  // dark basemap
  let base: HTMLImageElement | null = null;
  loadImage(basePath() + 'textures/earth-day-2k.jpg').then((i) => {
    base = i;
    draw();
  }).catch(() => {});

  const chips = $('.aq-vars', root)!;
  chips.innerHTML = VARS.map((x, i) => `<button type="button" class="chip" data-var="${i}" aria-pressed="${i === 0}">${x.label}</button>`).join('');
  chips.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-var]');
    if (!b) return;
    v = VARS[Number(b.dataset.var)];
    $$('[data-var]', chips).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    load();
  });

  async function load() {
    setText(T('note'), v.note);
    setText(T('lo'), '0');
    setText(T('hi'), `${v.max}${v.unit ? ' ' + v.unit : ''}+`);
    if (!cache.has(v.id)) {
      // session cache (1 h): the 612-point grid counts as many API calls, so reuse it across reloads
      try {
        const raw = sessionStorage.getItem('nda-cams-' + v.id);
        if (raw) {
          const c = JSON.parse(raw);
          if (Date.now() - c.t < 3600e3) cache.set(v.id, { times: c.times, grid: c.grid.map((g: (number | null)[]) => Float32Array.from(g, (x) => (x == null ? NaN : x))) });
        }
      } catch {
        /* ignore */
      }
    }
    if (cache.has(v.id)) {
      data = cache.get(v.id)!;
      setup();
      status(pill, 'live', 'CAMS forecast');
      return;
    }
    status(pill, 'wait', 'Loading');
    root.classList.add('is-rendering');
    const lat: number[] = [], lon: number[] = [];
    LATS.forEach((la) => LONS.forEach((lo) => {
      lat.push(la);
      lon.push(lo);
    }));
    try {
      const arr = await getJSON<any[]>(
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.join(',')}&longitude=${lon.join(',')}&hourly=${v.id}&forecast_days=2&timezone=GMT&domains=cams_global`,
        { timeout: 30000 },
      );
      const list = Array.isArray(arr) ? arr : [arr];
      const times: string[] = list[0].hourly.time;
      const grid = times.map((_, h) => {
        const g = new Float32Array(LATS.length * LONS.length).fill(NaN);
        list.forEach((loc, k) => {
          const val = loc?.hourly?.[v.id]?.[h];
          if (val != null) g[k] = val;
        });
        return g;
      });
      data = { times, grid };
      cache.set(v.id, data);
      try {
        sessionStorage.setItem('nda-cams-' + v.id, JSON.stringify({ t: Date.now(), times, grid: grid.map((g) => Array.from(g, (x) => (Number.isNaN(x) ? null : Math.round(x * 100) / 100))) }));
      } catch {
        /* quota: ignore */
      }
      setup();
      status(pill, 'live', 'CAMS forecast');
    } catch (err) {
      status(pill, 'lost', String(err).includes('429') ? 'Busy · retry in a minute' : 'Unavailable');
    } finally {
      root.classList.remove('is-rendering');
    }
  }

  function setup() {
    if (!data) return;
    slider.max = String(data.times.length - 1);
    // start at the current UTC hour
    const nowIso = new Date().toISOString().slice(0, 13);
    const i = data.times.findIndex((t) => t.startsWith(nowIso));
    if (!slider.dataset.touched) hour = Math.max(0, i);
    slider.value = String(hour);
    draw();
  }
  slider.addEventListener('input', () => {
    hour = Number(slider.value);
    slider.dataset.touched = '1';
    draw();
  });

  let timer = 0;
  play?.addEventListener('click', () => {
    if (timer) {
      clearInterval(timer);
      timer = 0;
      play.setAttribute('aria-pressed', 'false');
      setText(play, 'Play');
      return;
    }
    play.setAttribute('aria-pressed', 'true');
    setText(play, 'Pause');
    timer = window.setInterval(() => {
      if (!data) return;
      hour = (hour + 1) % data.times.length;
      slider.value = String(hour);
      draw();
    }, reduced ? 900 : 260);
  });

  function sample(g: Float32Array, lat: number, lon: number) {
    const fy = Math.max(0, Math.min(LATS.length - 1.0001, (80 - lat) / 10));
    let fx = (lon + 180) / 10;
    fx = ((fx % LONS.length) + LONS.length) % LONS.length;
    const y0 = Math.floor(fy), x0 = Math.floor(fx), ty = fy - y0, tx = fx - x0;
    const x1 = (x0 + 1) % LONS.length, y1 = Math.min(LATS.length - 1, y0 + 1);
    const C = LONS.length;
    const a = g[y0 * C + x0], b = g[y0 * C + x1], c = g[y1 * C + x0], d = g[y1 * C + x1];
    const vals = [a, b, c, d];
    if (vals.some((q) => q !== q)) {
      const ok = vals.filter((q) => q === q);
      return ok.length ? ok.reduce((s, q) => s + q, 0) / ok.length : NaN;
    }
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  }

  const field = document.createElement('canvas');
  const FW = 360, FH = 180;
  field.width = FW;
  field.height = FH;
  const fctx = field.getContext('2d')!;
  const fimg = fctx.createImageData(FW, FH);

  function draw() {
    const ctx = fitCanvas(canvas);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.fillStyle = '#02070d';
    ctx.fillRect(0, 0, w, h);
    if (base) {
      ctx.globalAlpha = 0.55;
      ctx.filter = 'grayscale(1) brightness(.55) contrast(1.2)';
      ctx.drawImage(base, 0, 0, w, h);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
    }
    if (!data) return;
    const g = data.grid[hour];
    let maxV = -Infinity, maxAt = { lat: 0, lon: 0 }, sum = 0, n = 0;
    for (let j = 0; j < FH; j++) {
      const lat = 90 - (j + 0.5);
      for (let i = 0; i < FW; i++) {
        const lon = i + 0.5 - 180;
        const val = Math.abs(lat) > 85 ? NaN : sample(g, lat, lon);
        const k = (j * FW + i) * 4;
        if (val !== val) {
          fimg.data[k + 3] = 0;
          continue;
        }
        const t = Math.max(0, Math.min(1, Math.sqrt(Math.max(0, val) / v.max)));
        const q = Math.round(t * 255);
        fimg.data[k] = lut[q * 3];
        fimg.data[k + 1] = lut[q * 3 + 1];
        fimg.data[k + 2] = lut[q * 3 + 2];
        fimg.data[k + 3] = 80 + t * 150;
        if (val > maxV) {
          maxV = val;
          maxAt = { lat, lon };
        }
        sum += val * Math.cos((lat * Math.PI) / 180);
        n += Math.cos((lat * Math.PI) / 180);
      }
    }
    fctx.putImageData(fimg, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(field, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(field, 0, 0, w, h);
    ctx.globalAlpha = 1;

    // grid sample points (where the data really is)
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    LATS.forEach((la) => LONS.forEach((lo) => {
      ctx.fillRect(((lo + 180) / 360) * w - 0.75, ((90 - la) / 180) * h - 0.75, 1.5, 1.5);
    }));
    // hotspot
    const hx = ((maxAt.lon + 180) / 360) * w, hy = ((90 - maxAt.lat) / 180) * h;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(hx, hy, 9, 0, Math.PI * 2);
    ctx.stroke();
    // hover
    if (hover) {
      const x = ((hover.lon + 180) / 360) * w, y = ((90 - hover.lat) / 180) * h;
      ctx.strokeStyle = 'rgba(255,255,255,.3)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      const val = sample(g, hover.lat, hover.lon);
      setText(T('probe'), `${fmtLat(hover.lat, 1)} ${fmtLon(hover.lon, 1)} · ${val === val ? fmtV(val) : 'no data'}`);
    }
    const t = data.times[hour];
    setText(T('time'), `${t.replace('T', ' ')} UTC`);
    const nowIso = new Date().toISOString().slice(0, 13);
    const rel = Math.round((new Date(t + ':00Z').getTime() - new Date(nowIso + ':00:00Z').getTime()) / 3600000);
    setText(T('rel'), rel === 0 ? 'now' : rel > 0 ? `forecast +${rel} h` : `${rel} h`);
    setText(T('max'), `${fmtV(maxV)} · ${fmtLat(maxAt.lat, 0)} ${fmtLon(maxAt.lon, 0)}`);
    setText(T('mean'), fmtV(sum / (n || 1)));
  }
  const fmtV = (x: number) => (v.max < 5 ? x.toFixed(2) : x.toFixed(0)) + (v.unit ? ' ' + v.unit : '');

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    hover = { lon: ((e.clientX - r.left) / r.width) * 360 - 180, lat: 90 - ((e.clientY - r.top) / r.height) * 180 };
    draw();
  });
  canvas.addEventListener('pointerleave', () => {
    hover = null;
    setText(T('probe'), 'Hover the map for a reading');
    draw();
  });
  new ResizeObserver(() => draw()).observe(canvas);

  $('[data-csv]', root)?.addEventListener('click', () => {
    if (!data) return;
    const g = data.grid[hour];
    let csv = `latitude,longitude,${v.id}${v.unit ? '_' + v.unit.replace(/[^a-z0-9]/gi, '') : ''},time_utc\n`;
    LATS.forEach((la, j) => LONS.forEach((lo, i) => {
      const x = g[j * LONS.length + i];
      csv += `${la},${lo},${x === x ? x : ''},${data!.times[hour]}\n`;
    }));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `cams-${v.id}-${data.times[hour].replace(':', '')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  load();
}
