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
};

// Embedded fallback TLEs (CelesTrak, epoch 2026-12-01). Used only if the live fetch fails.
const FALLBACK: Record<number, [string, string]> = {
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

/** Fetch one TLE; resolves to a live Sat, or the embedded fallback, or null. */
export async function loadSat(norad: number, signal?: AbortSignal): Promise<Sat | null> {
  const cached = readCache(norad);
  if (cached) {
    return { norad, name: NAMES[norad] || cached.name || String(norad), rec: twoline2satrec(cached.l1, cached.l2), source: 'live' };
  }
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    signal?.addEventListener('abort', () => ctl.abort());
    const res = await fetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${norad}&FORMAT=TLE`, { signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const t = parseTle(await res.text());
    if (!t) throw new Error('bad TLE');
    const rec = twoline2satrec(t.l1, t.l2);
    if (rec.error) throw new Error('satrec error');
    writeCache(norad, t.name, t.l1, t.l2);
    return { norad, name: NAMES[norad] || titleCase(t.name) || String(norad), rec, source: 'live' };
  } catch {
    return fallbackSat(norad);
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
