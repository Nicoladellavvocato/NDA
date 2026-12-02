// TLE retrieval (CelesTrak, cached) and SGP4 propagation with satellite.js.
import { twoline2satrec, propagate, gstime, eciToEcf, eciToGeodetic, degreesLat, degreesLong } from 'satellite.js';
import type { SatRec } from 'satellite.js';

export const EARTH_RADIUS_KM = 6371;

export interface SatInfo {
  norad: number;
  name: string;
  lat: number; // deg
  lon: number; // deg
  altKm: number;
  speedKmS: number;
  periodMin: number;
  inclinationDeg: number;
  tleEpoch: Date;
  /** 'live' = TLE fetched from CelesTrak (or cached copy), 'fallback' = embedded TLE */
  source: 'live' | 'fallback';
  time: Date;
}

export interface Sat {
  norad: number;
  name: string;
  rec: SatRec;
  source: 'live' | 'fallback';
}

const NAMES: Record<number, string> = {
  25544: 'ISS',
  20580: 'Hubble',
  40697: 'Sentinel-2A',
  39634: 'Sentinel-1A',
  48274: 'Tiangong',
  42063: 'Sentinel-2B',
  60989: 'Sentinel-2C',
  62261: 'Sentinel-1C',
  49260: 'Landsat 9',
  25994: 'Terra',
};

// Embedded fallback TLEs (CelesTrak / mirror, epoch 2026-12-01). Used only if every live fetch fails.
const FALLBACK: Record<number, [string, string]> = {
  62261: [
    '1 62261U 24235A   26336.26975593  .00000226  00000+0  57584-4 0  9991',
    '2 62261  98.1820 341.1766 0001258  89.8388 270.2956 14.59199037105921',
  ],
  60989: [
    '1 60989U 24157A   26335.16554845  .00000056  00000+0  38106-4 0  9990',
    '2 60989  98.5713  47.5569 0001058 110.2761 249.8536 14.30817873116866',
  ],
  42063: [
    '1 42063U 17013A   26335.89985159 -.00000010  00000+0  13008-4 0  9997',
    '2 42063  98.5696  48.2831 0001162  92.2053 267.9263 14.30816955508625',
  ],
  49260: [
    '1 49260U 21088A   26335.68206118  .00000163  00000+0  46215-4 0  9992',
    '2 49260  98.2109  43.6631 0001085  96.3118 263.8204 14.57103190275399',
  ],
  25994: [
    '1 25994U 99068A   26335.94193494  .00000227  00000+0  54952-4 0  9992',
    '2 25994  97.9241  18.6455 0003495  73.4184  49.3162 14.61207972434106',
  ],
  25544: [
    '1 25544U 98067A   26335.07125331  .00004085  00000+0  80422-4 0  9997',
    '2 25544  51.6310 194.2028 0007427  83.0568 277.1266 15.49666438597626',
  ],
  20580: [
    '1 20580U 90037B   26335.27715096  .00004724  00000+0  13907-3 0  9999',
    '2 20580  28.4751  17.0953 0002124 195.6720 164.3811 15.32466702814214',
  ],
  40697: [
    '1 40697U 15028A   26335.27749152 -.00000153  00000+0 -41785-4 0  9997',
    '2 40697  98.5650  47.6756 0001211  93.3525 266.7797 14.30820261597628',
  ],
  39634: [
    '1 39634U 14016A   26334.94040113  .00000756  00000+0  16377-3 0  9991',
    '2 39634  98.1583 339.8427 0001391  84.6957 275.4403 14.60955433674349',
  ],
  48274: [
    '1 48274U 21035A   26335.07921359  .00013920  00000+0  17161-3 0  9994',
    '2 48274  41.4710  27.7363 0009186 328.6159  31.4131 15.59880940319230',
  ],
};

const CACHE_TTL = 2 * 3600 * 1000; // CelesTrak updates GP data every ~2 h; don't hammer it.

function readCache(norad: number): { name: string; l1: string; l2: string } | null {
  try {
    const raw = localStorage.getItem('nda-tle-' + norad);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (Date.now() - c.t > CACHE_TTL) return null;
    return c;
  } catch {
    return null;
  }
}

function writeCache(norad: number, name: string, l1: string, l2: string) {
  try {
    localStorage.setItem('nda-tle-' + norad, JSON.stringify({ t: Date.now(), name, l1, l2 }));
  } catch {
    /* storage unavailable: ignore */
  }
}

function parseTle(text: string): { name: string; l1: string; l2: string } | null {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const i = lines.findIndex((l) => l.startsWith('1 '));
  if (i < 0 || !lines[i + 1] || !lines[i + 1].startsWith('2 ')) return null;
  return { name: (lines[i - 1] || '').trim(), l1: lines[i], l2: lines[i + 1] };
}

export function fallbackSat(norad: number): Sat | null {
  const f = FALLBACK[norad];
  if (!f) return null;
  return { norad, name: NAMES[norad] || String(norad), rec: twoline2satrec(f[0], f[1]), source: 'fallback' };
}

const inflight = new Map<number, Promise<Sat | null>>();

/** Fetch one TLE; resolves to a live Sat, or the embedded fallback, or null. Concurrent calls share one request. */
export function loadSat(norad: number, signal?: AbortSignal): Promise<Sat | null> {
  let p = inflight.get(norad);
  if (!p) {
    p = fetchSat(norad, signal).finally(() => setTimeout(() => inflight.delete(norad), 1000));
    inflight.set(norad, p);
  }
  // each caller gets its own object (callers may rename it)
  return p.then((s) => (s ? { ...s } : s));
}

async function fetchSat(norad: number, signal?: AbortSignal): Promise<Sat | null> {
  const cached = readCache(norad);
  if (cached) {
    return { norad, name: NAMES[norad] || cached.name || String(norad), rec: twoline2satrec(cached.l1, cached.l2), source: 'live' };
  }
  // Primary: CelesTrak. Secondary: a public TLE mirror (same GP data) if CelesTrak is slow or blocked.
  const sources: Array<() => Promise<{ name: string; l1: string; l2: string } | null>> = [
    async () => parseTle(await (await timedFetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${norad}&FORMAT=TLE`, 7000, signal)).text()),
    async () => {
      const d = await (await timedFetch(`https://tle.ivanstanojevic.me/api/tle/${norad}`, 6000, signal)).json();
      return d && d.line1 && d.line2 ? { name: d.name || '', l1: d.line1, l2: d.line2 } : null;
    },
  ];
  for (const get of sources) {
    try {
      const t = await get();
      if (!t) continue;
      const rec = twoline2satrec(t.l1, t.l2);
      if (rec.error) continue;
      writeCache(norad, t.name, t.l1, t.l2);
      return { norad, name: NAMES[norad] || titleCase(t.name) || String(norad), rec, source: 'live' };
    } catch {
      /* try the next source */
    }
  }
  return fallbackSat(norad);
}

async function timedFetch(url: string, ms: number, signal?: AbortSignal): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  signal?.addEventListener('abort', () => ctl.abort());
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function titleCase(s: string) {
  return s.replace(/\w\S*/g, (w) => w[0] + w.slice(1).toLowerCase());
}

/** Orbital period in minutes (rec.no is mean motion in rad/min). */
export function periodMin(sat: Sat) {
  return (2 * Math.PI) / sat.rec.no;
}

/**
 * ECEF position (km) of the satellite at `date`, optionally rotated with the GMST of `frameDate`
 * (pass the current time to freeze the inertial orbit into today's Earth-fixed frame).
 */
export function ecef(sat: Sat, date: Date, frameDate: Date = date): { x: number; y: number; z: number } | null {
  const pv = propagate(sat.rec, date);
  const p = pv.position;
  if (!p || typeof p === 'boolean') return null;
  return eciToEcf(p, gstime(frameDate));
}

export function info(sat: Sat, date: Date): SatInfo | null {
  const pv = propagate(sat.rec, date);
  const p = pv.position;
  const v = pv.velocity;
  if (!p || typeof p === 'boolean' || !v || typeof v === 'boolean') return null;
  const geo = eciToGeodetic(p, gstime(date));
  const epoch = new Date((sat.rec.jdsatepoch - 2440587.5) * 86400000);
  return {
    norad: sat.norad,
    name: sat.name,
    lat: degreesLat(geo.latitude),
    lon: degreesLong(geo.longitude),
    altKm: geo.height,
    speedKmS: Math.hypot(v.x, v.y, v.z),
    periodMin: periodMin(sat),
    inclinationDeg: (sat.rec.inclo * 180) / Math.PI,
    tleEpoch: epoch,
    source: sat.source,
    time: date,
  };
}

/** Unit vector (ECEF) towards the Sun, from a low-precision solar ephemeris (~0.01 deg). */
export function sunEcef(date: Date): { x: number; y: number; z: number; lat: number; lon: number } {
  const d = date.getTime() / 86400000 - 10957.5; // days since J2000.0
  const rad = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = gstime(date);
  // Subsolar longitude = RA - GMST
  let lon = ra - gmst;
  lon = Math.atan2(Math.sin(lon), Math.cos(lon));
  return {
    x: Math.cos(dec) * Math.cos(lon),
    y: Math.cos(dec) * Math.sin(lon),
    z: Math.sin(dec),
    lat: dec / rad,
    lon: lon / rad,
  };
}
