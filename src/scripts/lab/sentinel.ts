// Sentinel Explorer: pick an area on a Sentinel-2 cloudless basemap, find real Sentinel-2 L2A and
// Sentinel-1 RTC acquisitions (Microsoft Planetary Computer STAC), render them through the public
// tiler and compute spectral indices / SAR products pixel by pixel in the browser.
import { $, $$, setText, status, loadImage, getJSON, fitCanvas, ramp, cssGradient, whenVisible, isoDay, fmtLat, fmtLon } from './common';

const STAC = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const TILER = 'https://planetarycomputer.microsoft.com/api/data/v1/item/bbox';
const TILE = (z: number, x: number, y: number) =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/${z}/${y}/${x}.jpg`;
const OUT = 720; // rendered product size (px)

type Mode = 's2' | 's1';
interface Product {
  id: string;
  label: string;
  kind: 'rgb' | 'index' | 'sar';
  /** query string for the tiler (without collection/item) */
  q: (it: Item) => string;
  /** for index/SAR products: decode a grey value 0..255 to a physical value */
  range?: [number, number];
  stops?: Array<[number, string]>;
  unit?: string;
  classify?: { label: string; test: (v: number) => boolean };
  hint: string;
}
interface Item {
  id: string;
  date: Date;
  cloud?: number;
  platform: string;
  orbit?: number;
  orbitState?: string;
  tile?: string;
  baseline?: number;
  geom: number[][][]; // polygons (outer rings)
}

const OFF = (it: Item) => (it.baseline && it.baseline >= 4 ? 1000 : 0); // L2A BOA offset since baseline 04.00
const idx = (a: string, b: string) => (it: Item) => {
  const o = OFF(it);
  return `expression=(${a}_b1-${b}_b1)/(${a}_b1%2B${b}_b1-${2 * o})&rescale=-1,1&nodata=0`;
};

const PRODUCTS: Record<Mode, Product[]> = {
  s2: [
    { id: 'tc', label: 'True colour', kind: 'rgb', q: () => 'assets=visual&asset_bidx=visual%7C1,2,3&nodata=0', hint: 'Bands 4-3-2 (red, green, blue) at 10 m, as the eye would see it.' },
    { id: 'fc', label: 'False colour NIR', kind: 'rgb', q: (it) => `assets=B08&assets=B04&assets=B03&rescale=${OFF(it)},${OFF(it) + 4500}&color_formula=Gamma+RGB+1.3&nodata=0`, hint: 'Bands 8-4-3: healthy vegetation reflects strongly in the near infrared and shows red.' },
    { id: 'swir', label: 'SWIR composite', kind: 'rgb', q: (it) => `assets=B12&assets=B8A&assets=B04&rescale=${OFF(it)},${OFF(it) + 4500}&color_formula=Gamma+RGB+1.3&nodata=0`, hint: 'Bands 12-8A-4: separates bare soil, burn scars, rock and moisture.' },
    {
      id: 'ndvi', label: 'NDVI', kind: 'index', q: idx('B08', 'B04'), range: [-1, 1], unit: '',
      stops: [[0, '#13202d'], [0.45, '#6f6658'], [0.52, '#c9b77c'], [0.62, '#9cc35a'], [0.78, '#2f9e44'], [1, '#0b4d1a']],
      classify: { label: 'dense vegetation (NDVI > 0.5)', test: (v) => v > 0.5 },
      hint: '(NIR − Red) / (NIR + Red), bands 8 and 4. Vegetation vigour; water and built-up areas go negative or near zero.',
    },
    {
      id: 'ndwi', label: 'NDWI', kind: 'index', q: idx('B03', 'B08'), range: [-1, 1], unit: '',
      stops: [[0, '#3b2f1e'], [0.42, '#7a6a55'], [0.5, '#c8d6df'], [0.6, '#4fb3d9'], [1, '#00314a']],
      classify: { label: 'open water (NDWI > 0)', test: (v) => v > 0 },
      hint: '(Green − NIR) / (Green + NIR), bands 3 and 8 (McFeeters). Positive values mark open water.',
    },
    {
      id: 'ndmi', label: 'NDMI', kind: 'index', q: idx('B8A', 'B11'), range: [-1, 1], unit: '',
      stops: [[0, '#7a3b12'], [0.4, '#e0c27a'], [0.5, '#e6eedb'], [0.65, '#4fb3a8'], [1, '#0a2f6b']],
      classify: { label: 'moist canopy (NDMI > 0.2)', test: (v) => v > 0.2 },
      hint: '(NIR − SWIR1) / (NIR + SWIR1), bands 8A and 11. Water content of vegetation; drought stress drives it down.',
    },
  ],
  s1: [
    {
      id: 'vv', label: 'VV backscatter', kind: 'sar', q: () => 'expression=10*log10(vv_b1)&rescale=-25,5&nodata=0', range: [-25, 5], unit: 'dB',
      stops: [[0, '#000000'], [1, '#ffffff']],
      classify: { label: 'likely open water (VV < −18 dB)', test: (v) => v < -18 },
      hint: 'C-band radar, terrain-corrected γ⁰ in dB. Sees through cloud and at night; calm water is dark, cities bright.',
    },
    {
      id: 'vh', label: 'VH backscatter', kind: 'sar', q: () => 'expression=10*log10(vh_b1)&rescale=-32,-2&nodata=0', range: [-32, -2], unit: 'dB',
      stops: [[0, '#000000'], [1, '#ffffff']],
      classify: { label: 'volume scattering (VH > −17 dB)', test: (v) => v > -17 },
      hint: 'Cross-polarised return: sensitive to volume scattering in vegetation canopies.',
    },
    { id: 'rgb', label: 'Dual-pol composite', kind: 'rgb', q: () => '', hint: 'R = VV, G = VH, B = VV − VH (dB), built pixel by pixel from the two polarisations.' },
    { id: 'water', label: 'Water mask', kind: 'rgb', q: () => '', hint: 'Threshold on VV (< −18 dB) after a 3×3 mean filter: a first-cut open-water / flood map.' },
    { id: 'change', label: 'Change detection', kind: 'rgb', q: () => '', hint: 'VV log-ratio between this pass and an earlier one on the same relative orbit. Cyan = backscatter drop (new water, flooding), amber = rise.' },
  ],
};

const PRESETS = [
  { label: 'Turin', lat: 45.0628, lon: 7.6625, z: 12.6, mode: 's2' as Mode, product: 'ndvi' },
  { label: 'Kakhovka breach · Jun 2023', lat: 46.62, lon: 32.78, z: 10.8, mode: 's1' as Mode, product: 'change', date: '2023-06-10', note: 'Kakhovka dam breach, 6 June 2023: the flood downstream, the case study of cascAId.' },
  { label: 'Venice lagoon', lat: 45.43, lon: 12.34, z: 11.5, mode: 's2' as Mode, product: 'ndwi' },
  { label: 'Mount Etna', lat: 37.75, lon: 15.0, z: 11.3, mode: 's2' as Mode, product: 'swir' },
  { label: 'Po delta', lat: 44.95, lon: 12.42, z: 11.2, mode: 's2' as Mode, product: 'fc' },
  { label: 'Kourou spaceport', lat: 5.235, lon: -52.775, z: 12, mode: 's1' as Mode, product: 'rgb' },
  { label: 'Ferrol', lat: 43.48, lon: -8.235, z: 12.2, mode: 's2' as Mode, product: 'tc' },
];

const root = $('#sentinel');
if (root) whenVisible(root, () => init(root as HTMLElement), '500px');

function init(root: HTMLElement) {
  const mapC = $<HTMLCanvasElement>('canvas.eo-map', root)!;
  const view = $<HTMLCanvasElement>('canvas.eo-view', root)!;
  const hist = $<HTMLCanvasElement>('canvas.eo-hist', root);
  const pill = $('[data-status]', root);
  const T = (k: string) => root.querySelector(`[data-t="${k}"]`);
  const timeline = $('.eo-timeline', root)!;
  const prodBar = $('.eo-products', root)!;
  const dateIn = $<HTMLInputElement>('input[type="date"]', root);
  const goBtn = $<HTMLButtonElement>('[data-go]', root);

  // ---------------- state ----------------
  let mode: Mode = 's2';
  let product = 'ndvi';
  let center = { lat: PRESETS[0].lat, lon: PRESETS[0].lon };
  let zoom = PRESETS[0].z;
  let items: Item[] = [];
  let current: Item | null = null;
  let reference: Item | null = null;
  let searchSeq = 0;
  let renderSeq = 0;
  let aoi = { w: 0, s: 0, e: 0, n: 0, km: 0 };
  let resultAoi = aoi;

  // ---------------- presets ----------------
  const presetBar = $('.eo-presets', root)!;
  presetBar.innerHTML = PRESETS.map((p, i) => `<button type="button" class="chip" data-preset="${i}">${p.label}</button>`).join('');
  presetBar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-preset]');
    if (!b) return;
    const p = PRESETS[Number(b.dataset.preset)];
    center = { lat: p.lat, lon: p.lon };
    zoom = p.z;
    if (dateIn) dateIn.value = p.date ?? '';
    setMode(p.mode, p.product, false);
    setText(T('note'), p.note ?? '');
    $$('[data-preset]', presetBar).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    paintMap(); // synchronously: the search needs the new AOI
    search();
  });

  // ---------------- mode + products ----------------
  $$<HTMLButtonElement>('button[data-mode]', root).forEach((b) =>
    b.addEventListener('click', () => {
      setMode(b.dataset.mode as Mode, undefined, true);
    }),
  );
  function setMode(m: Mode, p?: string, doSearch = true) {
    const changed = m !== mode;
    mode = m;
    product = p ?? PRODUCTS[m][m === 's2' ? 3 : 0].id;
    $$<HTMLButtonElement>('button[data-mode]', root).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
    prodBar.innerHTML = PRODUCTS[m]
      .map((x) => `<button type="button" class="chip" data-product="${x.id}" aria-pressed="${x.id === product}">${x.label}</button>`)
      .join('');
    setText(T('mission'), m === 's2' ? 'Sentinel-2 · MSI L2A' : 'Sentinel-1 · C-SAR RTC');
    root.dataset.mode = m;
    if (changed) {
      // a scene of the other mission cannot be rendered with this one's products
      current = null;
      reference = null;
      lastFrame = leftFrame = null;
      values = null;
      items = [];
      timeline.innerHTML = '<span class="eo-loading">—</span>';
      drawView();
      drawMap();
      if (doSearch) search();
    } else if (current) render();
  }
  prodBar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-product]');
    if (!b) return;
    product = b.dataset.product!;
    $$('[data-product]', prodBar).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  });
  goBtn?.addEventListener('click', () => search());
  dateIn?.addEventListener('change', () => search());

  // ---------------- slippy map (Web Mercator, EOX Sentinel-2 cloudless tiles) ----------------
  const tiles = new Map<string, HTMLImageElement | 'loading' | 'error'>();
  const merc = (lat: number, lon: number, z: number) => {
    const s = 256 * 2 ** z;
    const x = ((lon + 180) / 360) * s;
    const sl = Math.sin((lat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sl) / (1 - sl)) / (4 * Math.PI)) * s;
    return { x, y };
  };
  const unmerc = (x: number, y: number, z: number) => {
    const s = 256 * 2 ** z;
    const lon = (x / s) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / s;
    const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
    return { lat, lon };
  };
  let mapRaf = 0;
  function drawMap() {
    if (mapRaf) return;
    mapRaf = requestAnimationFrame(() => {
      mapRaf = 0;
      paintMap();
    });
  }
  function paintMap() {
    const ctx = fitCanvas(mapC);
    const w = mapC.clientWidth, h = mapC.clientHeight;
    const zi = Math.max(1, Math.min(14, Math.floor(zoom)));
    const scale = 2 ** (zoom - zi);
    const c = merc(center.lat, center.lon, zi);
    const ts = 256 * scale;
    const x0 = c.x * scale - w / 2, y0 = c.y * scale - h / 2;
    ctx.fillStyle = '#03101a';
    ctx.fillRect(0, 0, w, h);
    const n = 2 ** zi;
    for (let tx = Math.floor(x0 / ts); tx <= Math.floor((x0 + w) / ts); tx++) {
      for (let ty = Math.floor(y0 / ts); ty <= Math.floor((y0 + h) / ts); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        const key = `${zi}/${wx}/${ty}`;
        let t = tiles.get(key);
        if (!t) {
          tiles.set(key, 'loading');
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            tiles.set(key, img);
            drawMap();
          };
          img.onerror = () => tiles.set(key, 'error');
          img.src = TILE(zi, wx, ty);
          t = 'loading';
        }
        const dx = tx * ts - x0, dy = ty * ts - y0;
        if (t instanceof HTMLImageElement) ctx.drawImage(t, dx, dy, ts + 0.5, ts + 0.5);
        else {
          // parent tile as placeholder while loading
          const pk = `${zi - 1}/${wx >> 1}/${ty >> 1}`;
          const p = tiles.get(pk);
          if (p instanceof HTMLImageElement) ctx.drawImage(p, (wx & 1) * 128, (ty & 1) * 128, 128, 128, dx, dy, ts + 0.5, ts + 0.5);
        }
      }
    }
    // drape the last rendered product on the map
    if (lastFrame && resultAoi.km) {
      const a = merc(resultAoi.n, resultAoi.w, zi), b = merc(resultAoi.s, resultAoi.e, zi);
      ctx.globalAlpha = 0.85;
      ctx.drawImage(lastFrame, a.x * scale - x0, a.y * scale - y0, (b.x - a.x) * scale, (b.y - a.y) * scale);
      ctx.globalAlpha = 1;
    }
    // AOI reticle
    const S = Math.min(w, h) * 0.6;
    const rx = (w - S) / 2, ry = (h - S) / 2;
    ctx.fillStyle = 'rgba(2,7,13,.38)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(rx + S, ry, -S, S);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(0,169,206,.9)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 0.5, ry + 0.5, S, S);
    ctx.strokeStyle = '#F5A623';
    ctx.lineWidth = 2;
    const L = 14;
    [[rx, ry, 1, 1], [rx + S, ry, -1, 1], [rx, ry + S, 1, -1], [rx + S, ry + S, -1, -1]].forEach(([x, y, sx, sy]) => {
      ctx.beginPath();
      ctx.moveTo(x + sx * L, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * L);
      ctx.stroke();
    });
    // AOI bbox
    const tl = unmerc((x0 + rx) / scale, (y0 + ry) / scale, zi), br = unmerc((x0 + rx + S) / scale, (y0 + ry + S) / scale, zi);
    const mpp = (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / 2 ** zoom;
    aoi = { w: tl.lon, n: tl.lat, e: br.lon, s: br.lat, km: (S * mpp) / 1000 };
    ctx.fillStyle = 'rgba(2,7,13,.75)';
    ctx.fillRect(rx, ry + S + 6, 190, 20);
    ctx.fillStyle = aoi.km > 60 || aoi.km < 2 ? '#F5A623' : '#BDEFFF';
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(`AOI ${aoi.km.toFixed(1)} × ${aoi.km.toFixed(1)} km`, rx + 8, ry + S + 16);
    setText(T('aoi'), `${fmtLat(center.lat, 3)} · ${fmtLon(center.lon, 3)} · ${aoi.km.toFixed(1)} km`);
    const tooBig = aoi.km > 60, tooSmall = aoi.km < 2;
    if (goBtn) {
      goBtn.disabled = tooBig || tooSmall;
      setText(goBtn, tooBig ? 'Zoom in to analyse' : tooSmall ? 'Zoom out to analyse' : 'Search this area');
    }
  }

  // drag / wheel / pinch
  const pts = new Map<number, { x: number; y: number }>();
  let pinch0 = 0, zoom0 = 0, moved = false;
  mapC.addEventListener('pointerdown', (e) => {
    mapC.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
      zoom0 = zoom;
    }
  });
  mapC.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      zoom = clampZ(zoom0 + Math.log2(Math.hypot(a.x - b.x, a.y - b.y) / (pinch0 || 1)));
    } else {
      const zi = Math.floor(zoom), sc = 2 ** (zoom - zi);
      const c = merc(center.lat, center.lon, zi);
      center = unmerc(c.x - dx / sc, c.y - dy / sc, zi);
    }
    if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
    drawMap();
  });
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (moved && pts.size === 0) {
      clearPresetPress();
      scheduleSearch();
    }
  };
  mapC.addEventListener('pointerup', up);
  mapC.addEventListener('pointercancel', up);
  mapC.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = mapC.getBoundingClientRect();
      const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
      const zi = Math.floor(zoom), sc = 2 ** (zoom - zi);
      const c = merc(center.lat, center.lon, zi);
      const under = unmerc(c.x + mx / sc, c.y + my / sc, zi);
      zoom = clampZ(zoom - e.deltaY * 0.0022);
      const zi2 = Math.floor(zoom), sc2 = 2 ** (zoom - zi2);
      const u = merc(under.lat, under.lon, zi2);
      center = unmerc(u.x - mx / sc2, u.y - my / sc2, zi2);
      drawMap();
      clearPresetPress();
      scheduleSearch();
    },
    { passive: false },
  );
  $$<HTMLButtonElement>('[data-zoom]', root).forEach((b) =>
    b.addEventListener('click', () => {
      zoom = clampZ(zoom + Number(b.dataset.zoom));
      drawMap();
      scheduleSearch();
    }),
  );
  const clampZ = (z: number) => Math.max(3, Math.min(14.5, z));
  const clearPresetPress = () => $$('[data-preset]', presetBar).forEach((x) => x.setAttribute('aria-pressed', 'false'));
  let searchTimer = 0;
  function scheduleSearch() {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(search, 900);
  }
  new ResizeObserver(() => drawMap()).observe(mapC);

  // ---------------- STAC search ----------------
  function contains(it: Item) {
    const corners = [[aoi.w, aoi.n], [aoi.e, aoi.n], [aoi.e, aoi.s], [aoi.w, aoi.s]];
    return corners.every(([x, y]) => it.geom.some((ring) => pip(x, y, ring)));
  }
  function pip(x: number, y: number, ring: number[][]) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  async function search() {
    if (aoi.km > 60 || aoi.km < 2) return;
    const seq = ++searchSeq;
    status(pill, 'wait', 'Searching');
    timeline.innerHTML = '<span class="eo-loading">Querying the catalogue…</span>';
    const end = dateIn?.value ? new Date(dateIn.value + 'T23:59:59Z') : new Date();
    const days = mode === 's2' ? 150 : 75;
    const start = new Date(end.getTime() - days * 86400000);
    const poly = [[[aoi.w, aoi.s], [aoi.e, aoi.s], [aoi.e, aoi.n], [aoi.w, aoi.n], [aoi.w, aoi.s]]];
    const body: Record<string, unknown> = {
      collections: [mode === 's2' ? 'sentinel-2-l2a' : 'sentinel-1-rtc'],
      intersects: { type: 'Polygon', coordinates: poly },
      datetime: `${start.toISOString()}/${end.toISOString()}`,
      limit: 100,
      sortby: [{ field: 'datetime', direction: 'desc' }],
    };
    if (mode === 's2') body.query = { 'eo:cloud_cover': { lt: 60 } };
    try {
      const d = await getJSON<any>(STAC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 20000 });
      if (seq !== searchSeq) return;
      const seen = new Map<string, Item>();
      for (const f of d.features ?? []) {
        const p = f.properties;
        const g = f.geometry;
        const rings: number[][][] = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((c: number[][][]) => c[0]) : [];
        const it: Item = {
          id: f.id,
          date: new Date(p.datetime),
          cloud: p['eo:cloud_cover'],
          platform: String(p.platform || '').replace(/^sentinel/i, 'Sentinel').toUpperCase(),
          orbit: p['sat:relative_orbit'],
          orbitState: p['sat:orbit_state'],
          tile: p['s2:mgrs_tile'],
          baseline: p['s2:processing_baseline'] ? parseFloat(p['s2:processing_baseline']) : undefined,
          geom: rings,
        };
        if (!contains(it)) continue;
        // reprocessed duplicates: keep the newest processing baseline per acquisition + tile
        const key = `${it.date.toISOString().slice(0, 16)}|${it.tile ?? it.orbit}`;
        const prev = seen.get(key);
        if (!prev || (it.baseline ?? 0) > (prev.baseline ?? 0)) seen.set(key, it);
      }
      items = [...seen.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
      drawTimeline(start, end);
      if (!items.length) {
        status(pill, 'idle', 'No scenes');
        setText(T('scene'), 'No acquisition fully covers this area in the window. Try a nearby area or another date.');
        return;
      }
      // best default: most recent with low cloud (S2), most recent (S1)
      const pick = mode === 's2' ? items.find((i) => (i.cloud ?? 100) < 15) ?? items.slice().sort((a, b) => (a.cloud ?? 100) - (b.cloud ?? 100))[0] : items[0];
      choose(pick);
    } catch {
      if (seq !== searchSeq) return;
      status(pill, 'lost', 'Catalogue offline');
      timeline.innerHTML = '<span class="eo-loading">The STAC catalogue did not answer. Retry in a moment.</span>';
    }
  }

  function drawTimeline(start: Date, end: Date) {
    const span = end.getTime() - start.getTime();
    timeline.innerHTML =
      `<span class="eo-tl-axis"><i>${isoDay(start)}</i><i>${items.length} scene${items.length === 1 ? '' : 's'}</i><i>${isoDay(end)}</i></span>` +
      items
        .map((it, i) => {
          const x = ((it.date.getTime() - start.getTime()) / span) * 100;
          const hgt = mode === 's2' ? Math.max(12, 100 - (it.cloud ?? 0)) : 70;
          const label = `${isoDay(it.date)} · ${it.platform}${it.cloud != null ? ` · ${it.cloud.toFixed(0)}% cloud` : ''}${it.orbit ? ` · orbit ${it.orbit}` : ''}`;
          return `<button type="button" class="eo-tick" data-i="${i}" style="left:${x.toFixed(2)}%;--h:${(hgt / 100).toFixed(2)}" title="${label}" aria-label="${label}"></button>`;
        })
        .join('');
  }
  timeline.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.eo-tick');
    if (b) choose(items[Number(b.dataset.i)]);
  });

  function choose(it: Item) {
    current = it;
    $$('.eo-tick', timeline).forEach((b) => b.classList.toggle('on', items[Number((b as HTMLElement).dataset.i)] === it));
    // change detection reference: same relative orbit, at least 10 days earlier
    reference =
      items.find((r) => r !== it && r.date < it.date && it.date.getTime() - r.date.getTime() > 10 * 86400000 && r.orbit === it.orbit) ??
      items.find((r) => r !== it && r.date < it.date && it.date.getTime() - r.date.getTime() > 10 * 86400000) ??
      null;
    setText(
      T('scene'),
      `${it.platform} · ${it.date.toISOString().slice(0, 16).replace('T', ' ')} UTC` +
        (it.cloud != null ? ` · cloud ${it.cloud.toFixed(1)}%` : '') +
        (it.tile ? ` · tile ${it.tile}` : '') +
        (it.orbit ? ` · rel. orbit ${it.orbit} ${it.orbitState ?? ''}` : ''),
    );
    render();
  }

  // ---------------- rendering ----------------
  const url = (it: Item, q: string) =>
    `${TILER}/${aoiStr(resultAoi)}/${OUT}x${OUT}.png?collection=${mode === 's2' ? 'sentinel-2-l2a' : 'sentinel-1-rtc'}&item=${encodeURIComponent(it.id)}&${q}`;
  const aoiStr = (a: typeof aoi) => [a.w, a.s, a.e, a.n].map((v) => v.toFixed(5)).join(',');
  const pix = new Map<string, ImageData>();
  async function pixels(u: string) {
    if (pix.has(u)) return pix.get(u)!;
    const img = await loadImage(u, 45000);
    const c = document.createElement('canvas');
    c.width = OUT;
    c.height = OUT;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, 0, 0, OUT, OUT);
    const d = x.getImageData(0, 0, OUT, OUT);
    if (pix.size > 24) pix.delete(pix.keys().next().value!);
    pix.set(u, d);
    return d;
  }

  let leftFrame: HTMLCanvasElement | null = null; // reference view on the left of the swipe
  let lastFrame: HTMLCanvasElement | null = null; // product view
  let values: Float32Array | null = null; // physical values for hover readout
  let valueUnit = '';
  let split = 0.5;

  async function render() {
    if (!current) return;
    const it = current;
    const seq = ++renderSeq;
    const prod = PRODUCTS[mode].find((p) => p.id === product) ?? PRODUCTS[mode][0];
    resultAoi = { ...aoi };
    status(pill, 'wait', 'Rendering');
    root.classList.add('is-rendering');
    setText(T('hint'), prod.hint);
    setText(T('product'), prod.label);
    try {
      let left: ImageData, out: ImageData;
      values = null;
      valueUnit = prod.unit ?? '';
      const stats = $('.eo-stats', root)!;
      if (mode === 's2') {
        left = await pixels(url(it, PRODUCTS.s2[0].q(it)));
        if (prod.kind === 'rgb') out = prod.id === 'tc' ? left : await pixels(url(it, prod.q(it)));
        else {
          const g = await pixels(url(it, prod.q(it)));
          ({ out, values } = colourise(g, prod));
        }
      } else {
        const vvP = PRODUCTS.s1[0], vhP = PRODUCTS.s1[1];
        const vv = await pixels(url(it, vvP.q(it)));
        left = vv;
        if (prod.id === 'vv' || prod.id === 'vh') {
          const g = prod.id === 'vv' ? vv : await pixels(url(it, vhP.q(it)));
          ({ out, values } = colourise(g, prod));
        } else if (prod.id === 'rgb') {
          const vh = await pixels(url(it, vhP.q(it)));
          out = dualPol(vv, vh, vvP, vhP);
        } else if (prod.id === 'water') {
          ({ out, values } = waterMask(vv, vvP));
          valueUnit = 'dB';
        } else {
          if (!reference) throw new Error('no reference');
          const ref = await pixels(url(reference, vvP.q(reference)));
          left = ref;
          ({ out, values } = change(ref, vv, vvP));
          valueUnit = 'dB Δ';
        }
      }
      if (seq !== renderSeq) return;
      leftFrame = toCanvas(left);
      lastFrame = toCanvas(out);
      drawView();
      drawMap();
      renderStats(prod, out, stats);
      status(pill, 'live', 'Rendered');
      setText(T('leftLabel'), mode === 's2' ? 'True colour' : prod.id === 'change' && reference ? `Before · ${isoDay(reference.date)}` : 'VV dB');
      setText(T('rightLabel'), prod.id === 'change' ? `After · ${isoDay(it.date)}` : prod.label);
    } catch (err) {
      if (seq !== renderSeq) return;
      status(pill, 'lost', (err as Error).message === 'no reference' ? 'No earlier pass' : 'Render failed');
      if ((err as Error).message === 'no reference') setText(T('hint'), 'Change detection needs an earlier pass in the window. Pick a later date or a longer period.');
    } finally {
      if (seq === renderSeq) root.classList.remove('is-rendering');
    }
  }

  function toCanvas(d: ImageData) {
    const c = document.createElement('canvas');
    c.width = d.width;
    c.height = d.height;
    c.getContext('2d')!.putImageData(d, 0, 0);
    return c;
  }

  function colourise(g: ImageData, p: Product) {
    const lut = ramp(p.stops!);
    const [lo, hi] = p.range!;
    const out = new ImageData(OUT, OUT);
    const vals = new Float32Array(OUT * OUT).fill(NaN);
    for (let i = 0, k = 0; i < vals.length; i++, k += 4) {
      if (g.data[k + 3] < 128) continue;
      const v = g.data[k];
      vals[i] = lo + (v / 255) * (hi - lo);
      out.data[k] = lut[v * 3];
      out.data[k + 1] = lut[v * 3 + 1];
      out.data[k + 2] = lut[v * 3 + 2];
      out.data[k + 3] = 255;
    }
    return { out, values: vals };
  }
  const dB = (g: ImageData, k: number, p: Product) => p.range![0] + (g.data[k] / 255) * (p.range![1] - p.range![0]);

  function dualPol(vv: ImageData, vh: ImageData, pv: Product, ph: Product) {
    const out = new ImageData(OUT, OUT);
    for (let k = 0; k < out.data.length; k += 4) {
      if (vv.data[k + 3] < 128) continue;
      const a = dB(vv, k, pv), b = dB(vh, k, ph);
      out.data[k] = ((a + 22) / 22) * 255;
      out.data[k + 1] = ((b + 28) / 22) * 255;
      out.data[k + 2] = ((a - b - 2) / 14) * 255;
      out.data[k + 3] = 255;
    }
    return out;
  }

  function smooth(vv: ImageData, p: Product) {
    const v = new Float32Array(OUT * OUT).fill(NaN);
    for (let i = 0; i < v.length; i++) if (vv.data[i * 4 + 3] >= 128) v[i] = dB(vv, i * 4, p);
    const s = new Float32Array(v.length).fill(NaN);
    for (let y = 1; y < OUT - 1; y++)
      for (let x = 1; x < OUT - 1; x++) {
        let sum = 0, n = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const q = v[(y + j) * OUT + x + i];
            if (q === q) {
              sum += q;
              n++;
            }
          }
        if (n) s[y * OUT + x] = sum / n;
      }
    return s;
  }

  function waterMask(vv: ImageData, p: Product) {
    const s = smooth(vv, p);
    const out = new ImageData(OUT, OUT);
    for (let i = 0, k = 0; i < s.length; i++, k += 4) {
      const v = s[i];
      if (v !== v) continue;
      if (v < -18) {
        out.data[k] = 0;
        out.data[k + 1] = 169;
        out.data[k + 2] = 206;
      } else {
        const g = Math.max(0, Math.min(255, ((v + 25) / 30) * 200));
        out.data[k] = out.data[k + 1] = out.data[k + 2] = g;
      }
      out.data[k + 3] = 255;
    }
    return { out, values: s };
  }

  function change(before: ImageData, after: ImageData, p: Product) {
    const a = smooth(before, p), b = smooth(after, p);
    const out = new ImageData(OUT, OUT);
    const d = new Float32Array(a.length).fill(NaN);
    for (let i = 0, k = 0; i < a.length; i++, k += 4) {
      if (a[i] !== a[i] || b[i] !== b[i]) continue;
      const delta = b[i] - a[i];
      d[i] = delta;
      const base = Math.max(0, Math.min(255, ((b[i] + 25) / 30) * 150));
      if (delta < -3) {
        const f = Math.min(1, (-delta - 3) / 6);
        out.data[k] = base * (1 - f);
        out.data[k + 1] = base * (1 - f) + 190 * f;
        out.data[k + 2] = base * (1 - f) + 230 * f;
      } else if (delta > 3) {
        const f = Math.min(1, (delta - 3) / 6);
        out.data[k] = base * (1 - f) + 245 * f;
        out.data[k + 1] = base * (1 - f) + 166 * f;
        out.data[k + 2] = base * (1 - f) + 35 * f;
      } else {
        out.data[k] = out.data[k + 1] = out.data[k + 2] = base;
      }
      out.data[k + 3] = 255;
    }
    return { out, values: d };
  }

  function renderStats(p: Product, out: ImageData, el: Element) {
    const pxKm = resultAoi.km / OUT;
    const pxArea = pxKm * pxKm;
    let html = '';
    const legend = $<HTMLElement>('.eo-legend', root);
    if (values && (p.kind === 'index' || p.kind === 'sar' || p.id === 'water' || p.id === 'change')) {
      let n = 0, sum = 0, sum2 = 0, cls = 0, lo = Infinity, hi = -Infinity;
      const test =
        p.id === 'water' ? (v: number) => v < -18 : p.id === 'change' ? (v: number) => v < -3 : p.classify?.test;
      for (const v of values) {
        if (v !== v) continue;
        n++;
        sum += v;
        sum2 += v * v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
        if (test?.(v)) cls++;
      }
      const mean = sum / (n || 1), sd = Math.sqrt(Math.max(0, sum2 / (n || 1) - mean * mean));
      const u = valueUnit ? ' ' + valueUnit : '';
      const lbl = p.id === 'water' ? 'open water (VV < −18 dB)' : p.id === 'change' ? 'backscatter drop > 3 dB' : p.classify?.label ?? '';
      html += `<div><dt>Mean</dt><dd>${mean.toFixed(p.kind === 'index' ? 3 : 1)}${u}</dd></div>`;
      html += `<div><dt>Std. dev.</dt><dd>${sd.toFixed(p.kind === 'index' ? 3 : 1)}${u}</dd></div>`;
      if (lbl) html += `<div class="wide"><dt>${lbl}</dt><dd><b>${((cls / (n || 1)) * 100).toFixed(1)}%</b> · ${(cls * pxArea).toFixed(2)} km²</dd></div>`;
      if (p.id === 'change') {
        let up = 0;
        for (const v of values) if (v > 3) up++;
        html += `<div class="wide"><dt>Backscatter rise &gt; 3 dB</dt><dd>${((up / (n || 1)) * 100).toFixed(1)}% · ${(up * pxArea).toFixed(2)} km²</dd></div>`;
        if (reference) html += `<div class="wide"><dt>Reference pass</dt><dd>${isoDay(reference.date)} · ${reference.platform} · orbit ${reference.orbit ?? '—'}</dd></div>`;
      }
      drawHist(values, p);
      if (legend) {
        if (p.stops) {
          legend.style.backgroundImage = cssGradient(p.stops);
          legend.dataset.lo = `${p.range![0]}${valueUnit ? ' ' + valueUnit : ''}`;
          legend.dataset.hi = `${p.range![1]}${valueUnit ? ' ' + valueUnit : ''}`;
        } else if (p.id === 'change') {
          legend.style.backgroundImage = 'linear-gradient(90deg,#00bee6,#3a4651 40%,#3a4651 60%,#f5a623)';
          legend.dataset.lo = '−9 dB';
          legend.dataset.hi = '+9 dB';
        } else {
          legend.style.backgroundImage = 'linear-gradient(90deg,#000,#c8c8c8 70%,#00A9CE 70%)';
          legend.dataset.lo = 'land';
          legend.dataset.hi = 'water';
        }
        legend.hidden = false;
      }
    } else {
      if (hist) fitCanvas(hist).clearRect(0, 0, hist.clientWidth, hist.clientHeight);
      if (legend) legend.hidden = true;
    }
    html += `<div class="wide"><dt>Ground sampling</dt><dd>${(pxKm * 1000).toFixed(0)} m / px rendered · ${(resultAoi.km * resultAoi.km).toFixed(0)} km² area</dd></div>`;
    el.innerHTML = html;
  }

  function drawHist(vals: Float32Array, p: Product) {
    if (!hist) return;
    const ctx = fitCanvas(hist);
    const w = hist.clientWidth, h = hist.clientHeight;
    ctx.clearRect(0, 0, w, h);
    const [lo, hi] = p.id === 'change' ? [-12, 12] : p.range ?? [-25, 5];
    const B = 60, bins = new Array(B).fill(0);
    for (const v of vals) {
      if (v !== v) continue;
      const b = Math.floor(((v - lo) / (hi - lo)) * B);
      if (b >= 0 && b < B) bins[b]++;
    }
    const max = Math.max(...bins) || 1;
    const lut = p.stops ? ramp(p.stops) : null;
    for (let i = 0; i < B; i++) {
      const bh = (bins[i] / max) * (h - 4);
      const t = Math.round((i / (B - 1)) * 255);
      ctx.fillStyle = lut ? `rgb(${lut[t * 3]},${lut[t * 3 + 1]},${lut[t * 3 + 2]})` : '#00A9CE';
      ctx.fillRect((i / B) * w + 0.5, h - bh, w / B - 1, bh);
    }
  }

  // ---------------- swipe viewer ----------------
  function drawView() {
    const ctx = fitCanvas(view);
    const w = view.clientWidth, h = view.clientHeight;
    ctx.fillStyle = '#03101a';
    ctx.fillRect(0, 0, w, h);
    if (!lastFrame || !leftFrame) return;
    const sx = w * split;
    ctx.drawImage(lastFrame, 0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, sx, h);
    ctx.clip();
    ctx.drawImage(leftFrame, 0, 0, w, h);
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.fillRect(sx - 1, 0, 2, h);
    ctx.fillStyle = 'rgba(2,7,13,.8)';
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(sx, h / 2, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('‹ ›', sx, h / 2 + 1);
    const handle = $<HTMLElement>('.eo-swipe', root);
    if (handle) handle.style.setProperty('--x', String(split));
  }
  const viewWrap = view.parentElement!;
  let dragging = false;
  const setSplit = (e: PointerEvent) => {
    const r = view.getBoundingClientRect();
    split = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    drawView();
  };
  view.addEventListener('pointerdown', (e) => {
    dragging = true;
    view.setPointerCapture(e.pointerId);
    setSplit(e);
  });
  view.addEventListener('pointermove', (e) => {
    if (dragging) setSplit(e);
    const r = view.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * OUT), y = Math.floor(((e.clientY - r.top) / r.height) * OUT);
    const lon = resultAoi.w + ((x + 0.5) / OUT) * (resultAoi.e - resultAoi.w);
    const lat = resultAoi.n - ((y + 0.5) / OUT) * (resultAoi.n - resultAoi.s);
    const v = values?.[y * OUT + x];
    setText(T('probe'), `${fmtLat(lat, 4)} ${fmtLon(lon, 4)}${v !== undefined && v === v ? ` · ${v.toFixed(valueUnit ? 1 : 3)}${valueUnit ? ' ' + valueUnit : ''}` : ''}`);
  });
  view.addEventListener('pointerup', () => (dragging = false));
  view.addEventListener('pointercancel', () => (dragging = false));
  view.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      split = Math.max(0, Math.min(1, split + (e.key === 'ArrowLeft' ? -0.05 : 0.05)));
      drawView();
      e.preventDefault();
    }
  });
  new ResizeObserver(() => drawView()).observe(viewWrap);

  $('[data-save]', root)?.addEventListener('click', () => {
    if (!lastFrame || !current) return;
    const a = document.createElement('a');
    a.download = `${mode}-${product}-${isoDay(current.date)}.png`;
    a.href = lastFrame.toDataURL('image/png');
    a.click();
  });

  // ---------------- go ----------------
  setMode('s2', 'ndvi', false);
  $$('[data-preset]', presetBar)[0]?.setAttribute('aria-pressed', 'true');
  paintMap();
  search();
}
