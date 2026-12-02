// Orbit Lab hero (3D globe telemetry), UTC clock and the sticky section nav.
import { $$, setText, fmtLat, fmtLon, pad2 } from './common';

type Sat = { norad: number; name: string; lat: number; lon: number; altKm: number; speedKmS: number; periodMin: number; inclinationDeg: number; tleEpoch: string | Date; source: 'live' | 'fallback' };
const globe = document.querySelector<HTMLElement>('.lab-globe [data-globe]');
const set = (id: string, v: string) => setText(document.getElementById(id), v);
const buttons = $$<HTMLButtonElement>('.lab-picker [data-focus]');

function show(s: Sat) {
  set('tName', s.name);
  set('tNorad', String(s.norad));
  set('tAlt', `${s.altKm.toFixed(0)} km`);
  set('tSpd', `${s.speedKmS.toFixed(2)} km/s`);
  set('tPer', `${s.periodMin.toFixed(1)} min`);
  set('tInc', `${s.inclinationDeg.toFixed(1)}°`);
  set('tPos', `${fmtLat(s.lat)} · ${fmtLon(s.lon)}`);
  const epoch = new Date(s.tleEpoch).toISOString().slice(0, 10);
  set('tSrc', `${s.source === 'live' ? 'CelesTrak, live' : 'Embedded fallback'} · epoch ${epoch}`);
  buttons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.focus) === s.norad)));
}
document.addEventListener('globe:telemetry', (e) => show((e as CustomEvent<Sat>).detail));
document.addEventListener('globe:select', (e) => {
  const s = (e as CustomEvent<Sat>).detail;
  show(s);
  set('tAnnounce', `Tracking ${s.name}, altitude ${s.altKm.toFixed(0)} kilometres`);
});
buttons.forEach((b) =>
  b.addEventListener('click', () => globe?.dispatchEvent(new CustomEvent('globe:focus', { detail: Number(b.dataset.focus) }))),
);

// UTC clock
const clock = document.getElementById('labUtc');
const tick = () => {
  const d = new Date();
  setText(clock, `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`);
};
tick();
setInterval(tick, 1000);

// Sticky sub-nav: highlight the section in view, show a "stuck" state once past the hero.
const nav = document.querySelector<HTMLElement>('.lab-subnav');
const links = $$<HTMLAnchorElement>('.lab-subnav a[data-spy]');
if (nav && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        links.forEach((a) => a.classList.toggle('on', a.dataset.spy === en.target.id));
      });
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  links.forEach((a) => {
    const s = document.getElementById(a.dataset.spy!);
    if (s) io.observe(s);
  });
  const hero = document.getElementById('lab');
  if (hero) new IntersectionObserver((e) => nav.classList.toggle('stuck', !e[0].isIntersecting), { rootMargin: '-80px 0px 0px 0px' }).observe(hero);
}
