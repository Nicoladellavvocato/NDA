// Mission Control bento: launches, crew, near-Earth objects, space weather, EPIC and APOD.
import { $, $$, setText, status, getJSON, cachedJSON, fitCanvas, whenVisible, esc, pad2, utcHM, isoDay, loadImage, reduced } from './common';

const NASA_KEY = 'UQeK3Zk8RABYzUkUGsJiWN9rVZ4vjlVzz3plt5kx'; // same key as public/main.js
const root = $('#mission');
if (root) whenVisible(root, () => {
  launches();
  crew();
  weather();
  neo();
  epic();
  apod();
}, '500px');

const tile = (id: string) => document.getElementById(id);
const pill = (id: string) => tile(id)?.querySelector('[data-status]') ?? null;
const T = (id: string, k: string) => tile(id)?.querySelector(`[data-t="${k}"]`) ?? null;

/* ------------------------------------------------------------------ */
/* Launches (The Space Devs, Launch Library 2)                          */
/* ------------------------------------------------------------------ */
async function launches() {
  const el = tile('launch');
  if (!el) return;
  try {
    const d = await cachedJSON<any>('ll2', 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=6&hide_recent_previous=true', 15 * 60000);
    const list = (d.results ?? []).filter((l: any) => l.net);
    if (!list.length) throw new Error('empty');
    let sel = 0;
    const queue = $('.ln-queue', el)!;
    const show = (i: number) => {
      sel = i;
      const L = list[i];
      setText(T('launch', 'name'), L.mission?.name || L.name);
      setText(T('launch', 'rocket'), L.rocket?.configuration?.full_name || L.name.split('|')[0].trim());
      setText(T('launch', 'provider'), L.launch_service_provider?.name ?? '—');
      setText(T('launch', 'pad'), L.pad ? `${L.pad.name}${L.pad.location ? ' · ' + L.pad.location.name : ''}` : '—');
      setText(T('launch', 'orbit'), L.mission?.orbit?.name ?? '—');
      setText(T('launch', 'status'), L.status?.abbrev ?? '—');
      setText(T('launch', 'net'), new Date(L.net).toUTCString().replace('GMT', 'UTC'));
      const desc = L.mission?.description ?? '';
      setText(T('launch', 'desc'), desc.length > 260 ? desc.slice(0, 260) + '…' : desc);
      const bg = $<HTMLElement>('.ln-bg', el);
      if (bg) {
        bg.style.backgroundImage = L.image ? `url("${String(L.image).replace(/"/g, '')}")` : '';
        bg.classList.toggle('on', !!L.image);
      }
      $$('button', queue).forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    };
    queue.innerHTML = list
      .map((L: any, i: number) => {
        const t = new Date(L.net);
        return `<button type="button" aria-pressed="${i === 0}"><span>${t.toISOString().slice(5, 10)} · ${utcHM(t)}</span><b>${esc(L.mission?.name || L.name)}</b><i>${esc(L.launch_service_provider?.name ?? '')}</i></button>`;
      })
      .join('');
    $$('button', queue).forEach((b, i) => b.addEventListener('click', () => show(i)));
    show(0);
    const digits = $$('.ln-cd b', el);
    const tick = () => {
      const diff = new Date(list[sel].net).getTime() - Date.now();
      const s = Math.max(0, Math.floor(Math.abs(diff) / 1000));
      const parts = [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
      digits.forEach((dg, k) => {
        const v = pad2(parts[k]);
        if (dg.textContent !== v) {
          dg.textContent = v;
          if (!reduced) {
            dg.classList.remove('flip');
            void dg.offsetWidth;
            dg.classList.add('flip');
          }
        }
      });
      setText(T('launch', 'sign'), diff >= 0 ? 'T−' : 'T+');
      // ring: fraction of the last 7 days elapsed
      const ring = $<HTMLElement>('.ln-ring', el);
      if (ring) ring.style.setProperty('--p', String(Math.max(0, Math.min(1, 1 - diff / (7 * 86400000)))));
    };
    tick();
    setInterval(tick, 1000);
    status(pill('launch'), 'live');
  } catch {
    status(pill('launch'), 'lost');
    setText(T('launch', 'name'), 'Launch feed unavailable');
  }
}

/* ------------------------------------------------------------------ */
/* Crew                                                                 */
/* ------------------------------------------------------------------ */
async function crew() {
  const el = tile('crew');
  if (!el) return;
  try {
    const d = await cachedJSON<any>('crew', 'https://corquaid.github.io/international-space-station-APIs/JSON/people-in-space.json', 30 * 60000);
    const people: any[] = d.people ?? [];
    setText(T('crew', 'count'), String(d.number ?? people.length));
    const groups = new Map<string, any[]>();
    people.forEach((p) => {
      const station = p.iss ? 'ISS' : /shenzhou/i.test(p.spacecraft ?? '') ? 'Tiangong' : p.spacecraft || 'In orbit';
      if (!groups.has(station)) groups.set(station, []);
      groups.get(station)!.push(p);
    });
    const maxDays = Math.max(1, ...people.map((p) => p.days_in_space ?? 0));
    const host = $('.cr-groups', el)!;
    host.innerHTML = [...groups.entries()]
      .map(
        ([st, ps]) => `<div class="cr-group">
        <div class="cr-head"><b>${esc(st)}</b><span>${ps.length} aboard${st === 'ISS' && d.iss_expedition ? ` · Expedition ${d.iss_expedition}` : ''}</span></div>
        <ul>${ps
          .map(
            (p) => `<li>
            <span class="cr-av">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<i>${esc((p.name || '?').split(' ').map((w: string) => w[0]).join('').slice(0, 2))}</i></span>
            <span class="cr-who"><b>${esc(p.name)}</b><em>${esc(p.agency ?? '')} · ${esc(p.position ?? '')} · ${esc(p.spacecraft ?? '')}</em>
              <span class="cr-days" style="--d:${((p.days_in_space ?? 0) / maxDays).toFixed(3)}"><i></i>${p.days_in_space ?? '—'} d</span></span>
          </li>`,
          )
          .join('')}</ul></div>`,
      )
      .join('');
    // broken photos fall back to initials
    $$<HTMLImageElement>('.cr-av img', host).forEach((img) => img.addEventListener('error', () => img.remove()));
    status(pill('crew'), 'live');
  } catch {
    status(pill('crew'), 'lost');
  }
}

/* ------------------------------------------------------------------ */
/* Space weather (NOAA SWPC)                                            */
/* ------------------------------------------------------------------ */
async function weather() {
  const el = tile('weather');
  if (!el) return;
  try {
    const [kp, scales] = await Promise.all([
      getJSON<any[]>('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json'),
      getJSON<any>('https://services.swpc.noaa.gov/products/noaa-scales.json').catch(() => null),
    ]);
    // rows: [{time_tag, kp, observed: 'observed'|'estimated'|'predicted'}] (older format: arrays with a header row)
    const rows = (Array.isArray(kp[0]) ? kp.slice(1).map((r: any[]) => ({ time_tag: r[0], kp: Number(r[1]), observed: r[2] })) : kp).map((r: any) => ({
      t: new Date(String(r.time_tag).replace(' ', 'T') + (String(r.time_tag).endsWith('Z') ? '' : 'Z')),
      kp: Number(r.kp),
      kind: String(r.observed),
    }));
    const now = Date.now();
    const past = rows.filter((r: any) => r.kind !== 'predicted');
    const cur = past[past.length - 1];
    const peak = rows.filter((r: any) => r.kind === 'predicted').reduce((m: number, r: any) => Math.max(m, r.kp), 0);
    setText(T('weather', 'kp'), cur ? cur.kp.toFixed(1) : '—');
    const g = cur ? (cur.kp >= 9 ? 'G5' : cur.kp >= 8 ? 'G4' : cur.kp >= 7 ? 'G3' : cur.kp >= 6 ? 'G2' : cur.kp >= 5 ? 'G1' : null) : null;
    setText(T('weather', 'kpLabel'), g ? `Geomagnetic storm · ${g}` : cur && cur.kp >= 4 ? 'Active' : 'Quiet');
    setText(T('weather', 'peak'), `Peak forecast Kp ${peak.toFixed(1)} (3 days)`);
    const gauge = $<HTMLElement>('.sw-gauge', el);
    if (gauge && cur) gauge.style.setProperty('--v', String(cur.kp / 9));
    // bars
    const bars = $('.sw-bars', el)!;
    const recent = rows.filter((r: any) => r.t.getTime() > now - 3 * 86400000);
    bars.innerHTML = recent
      .map((r: any) => {
        const cls = r.kp >= 5 ? 'storm' : r.kp >= 4 ? 'active' : '';
        return `<i class="${cls} ${r.kind === 'predicted' ? 'fc' : ''}" style="--h:${(r.kp / 9).toFixed(3)}" title="${r.t.toISOString().slice(5, 16).replace('T', ' ')} UTC · Kp ${r.kp.toFixed(2)} · ${r.kind}"></i>`;
      })
      .join('');
    const nowIdx = recent.findIndex((r: any) => r.kind === 'predicted');
    bars.style.setProperty('--now', String(nowIdx < 0 ? 1 : nowIdx / recent.length));
    if (scales?.['0']) {
      const s = scales['0'];
      (['R', 'S', 'G'] as const).forEach((k) => {
        const v = Number(s[k]?.Scale ?? 0);
        const chip = $<HTMLElement>(`[data-scale="${k}"]`, el);
        if (chip) {
          chip.dataset.level = String(v);
          setText(chip.querySelector('b'), `${k}${v}`);
        }
      });
    }
    status(pill('weather'), 'live');
  } catch {
    status(pill('weather'), 'lost');
  }
  // solar wind speed, last 6 h (active spacecraft at L1)
  try {
    const sw = await getJSON<any[]>('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', { timeout: 20000 });
    const pts = sw
      .filter((r) => r.active && r.proton_speed != null)
      .map((r) => ({ t: new Date(r.time_tag + 'Z').getTime(), v: Number(r.proton_speed), n: Number(r.proton_density) }))
      .filter((r) => r.t > Date.now() - 6 * 3600000)
      .sort((a, b) => a.t - b.t);
    if (!pts.length) return;
    const last = pts[pts.length - 1];
    setText(T('weather', 'wind'), `${last.v.toFixed(0)} km/s`);
    setText(T('weather', 'dens'), isFinite(last.n) ? `${last.n.toFixed(1)} p/cm³` : '—');
    const c = $<HTMLCanvasElement>('canvas.sw-spark', el);
    if (c) {
      const draw = () => {
        const ctx = fitCanvas(c);
        const w = c.clientWidth, h = c.clientHeight;
        ctx.clearRect(0, 0, w, h);
        const lo = Math.min(...pts.map((p) => p.v)) - 10, hi = Math.max(...pts.map((p) => p.v)) + 10;
        const X = (t: number) => ((t - pts[0].t) / (last.t - pts[0].t || 1)) * w;
        const Y = (v: number) => h - ((v - lo) / (hi - lo)) * (h - 4) - 2;
        const grd = ctx.createLinearGradient(0, 0, 0, h);
        grd.addColorStop(0, 'rgba(0,174,157,.35)');
        grd.addColorStop(1, 'rgba(0,174,157,0)');
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p.v)) : ctx.moveTo(X(p.t), Y(p.v))));
        ctx.strokeStyle = '#00AE9D';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.fillStyle = grd;
        ctx.fill();
      };
      draw();
      new ResizeObserver(draw).observe(c);
    }
  } catch {
    /* sparkline is optional */
  }
}

/* ------------------------------------------------------------------ */
/* Near-Earth objects: close-approach radar for the week ahead          */
/* ------------------------------------------------------------------ */
async function neo() {
  const el = tile('asteroids');
  if (!el) return;
  const start = new Date();
  const end = new Date(start.getTime() + 6 * 86400000);
  try {
    const d = await cachedJSON<any>(
      'neo-' + isoDay(start),
      `https://api.nasa.gov/neo/rest/v1/feed?start_date=${isoDay(start)}&end_date=${isoDay(end)}&api_key=${NASA_KEY}`,
      3 * 3600000,
      { timeout: 25000 },
    );
    const objs: any[] = Object.values(d.near_earth_objects ?? {}).flat() as any[];
    const list = objs
      .map((o) => {
        const ca = o.close_approach_data[0];
        return {
          name: String(o.name).replace(/[()]/g, ''),
          ld: parseFloat(ca.miss_distance.lunar),
          km: parseFloat(ca.miss_distance.kilometers),
          v: parseFloat(ca.relative_velocity.kilometers_per_second),
          dia: (o.estimated_diameter.meters.estimated_diameter_min + o.estimated_diameter.meters.estimated_diameter_max) / 2,
          t: ca.epoch_date_close_approach as number,
          haz: !!o.is_potentially_hazardous_asteroid,
          url: o.nasa_jpl_url as string,
        };
      })
      .sort((a, b) => a.ld - b.ld);
    setText(T('asteroids', 'count'), String(list.length));
    setText(T('asteroids', 'haz'), String(list.filter((o) => o.haz).length));
    const closest = list[0];
    setText(T('asteroids', 'closest'), closest ? `${closest.name} · ${closest.ld.toFixed(1)} LD` : '—');
    const ul = $('.neo-list', el)!;
    ul.innerHTML = list
      .slice(0, 5)
      .map(
        (o) => `<li class="${o.haz ? 'haz' : ''}"><a href="${esc(o.url)}" target="_blank" rel="noopener"><b>${esc(o.name)}</b><span>${new Date(o.t).toISOString().slice(5, 16).replace('T', ' ')} UTC · ~${o.dia.toFixed(0)} m · ${o.v.toFixed(1)} km/s</span></a><em>${o.ld.toFixed(1)} LD</em></li>`,
      )
      .join('');
    // radar
    const c = $<HTMLCanvasElement>('canvas.neo-radar', el)!;
    const tip = $<HTMLElement>('.neo-tip', el);
    const t0 = start.getTime() - (start.getTime() % 86400000);
    const span = 7 * 86400000;
    const maxLd = Math.max(80, ...list.map((o) => o.ld));
    const rOf = (ld: number, R: number) => (Math.log10(1 + ld) / Math.log10(1 + maxLd)) * R;
    let pts: Array<{ x: number; y: number; r: number; o: (typeof list)[0] }> = [];
    let sweep = 0;
    const draw = (now: number) => {
      const ctx = fitCanvas(c);
      const w = c.clientWidth, h = c.clientHeight, cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 18;
      ctx.clearRect(0, 0, w, h);
      // rings: 1, 10, 50 lunar distances
      ctx.font = '500 9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      [1, 10, 50].forEach((ld) => {
        const r = rOf(ld, R);
        ctx.strokeStyle = ld === 1 ? 'rgba(245,166,35,.45)' : 'rgba(0,169,206,.2)';
        ctx.setLineDash(ld === 1 ? [3, 3] : []);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(167,180,194,.6)';
        ctx.fillText(ld === 1 ? 'MOON 1 LD' : `${ld} LD`, cx + 4, cy - r - 4);
      });
      ctx.setLineDash([]);
      // day spokes
      ctx.strokeStyle = 'rgba(167,180,194,.08)';
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
        ctx.stroke();
      }
      // sweep = current time
      const nowA = ((Date.now() - t0) / span) * Math.PI * 2 - Math.PI / 2;
      if (!reduced) sweep = (now / 4000) % (Math.PI * 2);
      const sa = reduced ? nowA : nowA + Math.sin(sweep) * 0;
      const grad = ctx.createConicGradient ? ctx.createConicGradient(sa - 0.6, cx, cy) : null;
      if (grad) {
        grad.addColorStop(0, 'rgba(0,169,206,0)');
        grad.addColorStop(0.095, 'rgba(0,169,206,.22)');
        grad.addColorStop(0.096, 'rgba(0,169,206,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(0,169,206,.7)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(nowA) * R, cy + Math.sin(nowA) * R);
      ctx.stroke();
      // Earth
      const eg = ctx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, 8);
      eg.addColorStop(0, '#BDEFFF');
      eg.addColorStop(1, '#00A9CE');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      // objects
      pts = list.map((o) => {
        const a = ((o.t - t0) / span) * Math.PI * 2 - Math.PI / 2;
        const r = rOf(o.ld, R);
        return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, r: Math.max(2, Math.min(7, Math.sqrt(o.dia) / 3.5)), o };
      });
      pts.forEach((p) => {
        const past = p.o.t < Date.now();
        ctx.globalAlpha = past ? 0.35 : 1;
        ctx.fillStyle = p.o.haz ? '#F5A623' : '#BDEFFF';
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = p.o.haz ? 10 : 4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      });
      // day labels
      ctx.fillStyle = 'rgba(167,180,194,.55)';
      ctx.textAlign = 'center';
      for (let k = 0; k < 7; k++) {
        const a = ((k + 0.5) / 7) * Math.PI * 2 - Math.PI / 2;
        const day = new Date(t0 + k * 86400000);
        ctx.fillText(day.toUTCString().slice(0, 3).toUpperCase(), cx + Math.cos(a) * (R + 10), cy + Math.sin(a) * (R + 10) + 3);
      }
    };
    let raf = 0, vis = false;
    const loop = (t: number) => {
      draw(t);
      if (vis && !reduced) raf = requestAnimationFrame(loop);
    };
    new IntersectionObserver((e) => {
      vis = e[0].isIntersecting;
      cancelAnimationFrame(raf);
      if (vis) raf = requestAnimationFrame(loop);
    }).observe(c);
    draw(0);
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const hit = pts.find((p) => Math.hypot(p.x - x, p.y - y) < p.r + 5);
      if (tip) {
        tip.hidden = !hit;
        if (hit) {
          tip.style.left = `${hit.x}px`;
          tip.style.top = `${hit.y}px`;
          tip.innerHTML = `<b>${esc(hit.o.name)}</b>${hit.o.ld.toFixed(1)} LD · ${Math.round(hit.o.km).toLocaleString('en-US')} km<br>~${hit.o.dia.toFixed(0)} m · ${hit.o.v.toFixed(1)} km/s${hit.o.haz ? '<br><em>Potentially hazardous</em>' : ''}`;
        }
      }
    });
    c.addEventListener('pointerleave', () => tip && (tip.hidden = true));
    status(pill('asteroids'), 'live');
  } catch {
    status(pill('asteroids'), 'lost');
  }
}

/* ------------------------------------------------------------------ */
/* DSCOVR EPIC: the day's images played as a rotation flipbook          */
/* ------------------------------------------------------------------ */
async function epic() {
  const el = tile('epic');
  if (!el) return;
  try {
    const arr = await cachedJSON<any[]>('epic', 'https://epic.gsfc.nasa.gov/api/natural', 3 * 3600000);
    if (!arr?.length) throw new Error('empty');
    const frames = arr.slice(-16).map((e) => {
      const [y, m, d] = e.date.split(' ')[0].split('-');
      return { src: `https://epic.gsfc.nasa.gov/archive/natural/${y}/${m}/${d}/jpg/${e.image}.jpg`, date: e.date as string, lat: e.centroid_coordinates?.lat, lon: e.centroid_coordinates?.lon };
    });
    const stage = $('.ep-stage', el)!;
    const range = $<HTMLInputElement>('input[type="range"]', el);
    const imgs: HTMLImageElement[] = [];
    let i = frames.length - 1;
    const show = (k: number) => {
      i = k;
      imgs.forEach((im, j) => im.classList.toggle('on', j === k));
      const f = frames[k];
      setText(T('epic', 'date'), `${f.date} UTC`);
      setText(T('epic', 'centre'), f.lat != null ? `centre ${Math.abs(f.lat).toFixed(1)}°${f.lat >= 0 ? 'N' : 'S'} ${Math.abs(f.lon).toFixed(1)}°${f.lon >= 0 ? 'E' : 'W'}` : '');
      if (range) range.value = String(k);
    };
    // load the latest first, the rest progressively
    const first = await loadImage(frames[i].src, 30000, false);
    first.alt = `Earth from DSCOVR EPIC, ${frames[i].date} UTC`;
    stage.innerHTML = '';
    frames.forEach((f, k) => {
      const im = k === i ? first : new Image();
      if (k !== i) {
        im.alt = '';
        im.loading = 'lazy';
        im.decoding = 'async';
        im.src = f.src;
      }
      stage.appendChild(im);
      imgs.push(im);
    });
    if (range) {
      range.max = String(frames.length - 1);
      range.addEventListener('input', () => {
        stop();
        show(Number(range.value));
      });
    }
    show(i);
    let timer = 0;
    const playBtn = $<HTMLButtonElement>('[data-play]', el);
    const stop = () => {
      clearInterval(timer);
      timer = 0;
      playBtn?.setAttribute('aria-pressed', 'false');
    };
    const start = () => {
      playBtn?.setAttribute('aria-pressed', 'true');
      timer = window.setInterval(() => show((i + 1) % frames.length), 700);
    };
    playBtn?.addEventListener('click', () => (timer ? stop() : start()));
    if (!reduced) {
      new IntersectionObserver((e) => (e[0].isIntersecting ? !timer && start() : stop())).observe(stage);
    }
    setText(T('epic', 'n'), `${frames.length} frames`);
    status(pill('epic'), 'live');
  } catch {
    status(pill('epic'), 'lost');
  }
}

/* ------------------------------------------------------------------ */
/* NASA APOD                                                            */
/* ------------------------------------------------------------------ */
async function apod() {
  const el = tile('apod');
  if (!el) return;
  try {
    const d = await cachedJSON<any>('apod-' + isoDay(new Date()), `https://api.nasa.gov/planetary/apod?api_key=${NASA_KEY}`, 6 * 3600000, { timeout: 20000 });
    const img = $<HTMLImageElement>('img', el);
    if (img && d.media_type === 'image') {
      img.src = d.url;
      img.alt = d.title || 'Astronomy Picture of the Day';
      img.hidden = false;
    }
    setText(T('apod', 'title'), d.title ?? '—');
    setText(T('apod', 'date'), d.date ?? '');
    const ex = d.explanation ?? '';
    setText(T('apod', 'text'), ex.length > 300 ? ex.slice(0, 300) + '…' : ex);
    const a = $<HTMLAnchorElement>('[data-t="link"]', el);
    if (a) a.href = (d.media_type === 'image' ? d.hdurl || d.url : d.url) || 'https://apod.nasa.gov/apod/astropix.html';
    status(pill('apod'), 'live');
  } catch {
    status(pill('apod'), 'lost');
    setText(T('apod', 'title'), 'NASA APOD is not answering right now');
    setText(T('apod', 'text'), 'The public API is slow or rate-limited at the moment. Today’s picture is always on apod.nasa.gov.');
  }
}
