// Shared helpers for the Orbit Lab tools (live.html).

export const reduced =
  new URLSearchParams(location.search).has('shot') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<T>(sel));

export function setText(el: Element | null | undefined, v: string) {
  if (el && el.textContent !== v) el.textContent = v;
}

/** fetch() with a timeout; throws on HTTP errors. */
export async function getJSON<T = any>(url: string, opts: RequestInit & { timeout?: number } = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeout ?? 15000);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Cache a JSON response in sessionStorage for `ttl` ms (keeps rate-limited APIs happy across reloads). */
export async function cachedJSON<T = any>(key: string, url: string, ttl: number, opts?: RequestInit & { timeout?: number }): Promise<T> {
  try {
    const raw = sessionStorage.getItem('nda-' + key);
    if (raw) {
      const c = JSON.parse(raw);
      if (Date.now() - c.t < ttl) return c.d as T;
    }
  } catch {
    /* ignore */
  }
  const d = await getJSON<T>(url, opts);
  try {
    sessionStorage.setItem('nda-' + key, JSON.stringify({ t: Date.now(), d }));
  } catch {
    /* quota: ignore */
  }
  return d;
}

/** Load an image with CORS so its pixels can be read from a canvas. */
export function loadImage(src: string, timeout = 30000, cors = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const t = setTimeout(() => reject(new Error('timeout')), timeout);
    img.onload = () => {
      clearTimeout(t);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(t);
      reject(new Error('image failed'));
    };
    img.src = src;
  });
}

/** Run `fn` once, the first time `el` comes near the viewport (lazy tools: no requests until needed). */
export function whenVisible(el: Element | null, fn: () => void, margin = '400px') {
  if (!el) return;
  if (!('IntersectionObserver' in window) || new URLSearchParams(location.search).has('shot')) {
    fn();
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        fn();
      }
    },
    { rootMargin: margin },
  );
  io.observe(el);
}

/** Status pill: [data-status] element with a dot and a label. */
export function status(el: Element | null, state: 'wait' | 'live' | 'lost' | 'idle', label?: string) {
  if (!el) return;
  el.setAttribute('data-state', state);
  const t = el.querySelector('b');
  const text = label ?? (state === 'live' ? 'Live' : state === 'lost' ? 'Unavailable' : state === 'idle' ? 'Ready' : 'Acquiring');
  if (t) t.textContent = text;
  else el.textContent = text;
}

/** Canvas sized to its CSS box at device pixel ratio. Returns the 2D context scaled to CSS px. */
export function fitCanvas(c: HTMLCanvasElement, maxDpr = 2): CanvasRenderingContext2D {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
  const r = c.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr));
  const h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export const fmtLat = (v: number, d = 2) => `${Math.abs(v).toFixed(d)}°${v >= 0 ? 'N' : 'S'}`;
export const fmtLon = (v: number, d = 2) => `${Math.abs(v).toFixed(d)}°${v >= 0 ? 'E' : 'W'}`;
export const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');
export const utcHM = (d: Date) => `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function esc(s: unknown) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function basePath() {
  const b = import.meta.env.BASE_URL || '/';
  return b.endsWith('/') ? b : b + '/';
}

/** Linear colour ramp: stops = [[t, '#rrggbb'], ...], t in 0..1. Returns [r,g,b]. */
export function ramp(stops: Array<[number, string]>) {
  const rgb = stops.map(([t, hex]) => [t, parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const);
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < rgb.length - 2 && t > rgb[k + 1][0]) k++;
    const a = rgb[k];
    const b = rgb[k + 1];
    const f = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1)));
    lut[i * 3] = a[1] + (b[1] - a[1]) * f;
    lut[i * 3 + 1] = a[2] + (b[2] - a[2]) * f;
    lut[i * 3 + 2] = a[3] + (b[3] - a[3]) * f;
  }
  return lut;
}

export function cssGradient(stops: Array<[number, string]>) {
  return `linear-gradient(90deg, ${stops.map(([t, c]) => `${c} ${(t * 100).toFixed(0)}%`).join(', ')})`;
}
