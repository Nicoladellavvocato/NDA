/**
 * Motion system for the cinematic layer.
 *
 * Hooks (all optional, any page):
 *   [data-split]          headline revealed char by char (value "hero" = plays on load, otherwise on scroll)
 *   [data-decode]         mono label "decodes" like telemetry when it enters the viewport
 *   [data-counter="110"]  number counts up (optional data-suffix, data-decimals)
 *   [data-rise]           element fades/rises in on scroll (data-rise="0.1" = extra delay)
 *   .chapter              full-bleed scene: media zoom/parallax + content stagger
 *   .chapter-rail         fixed index highlighting the chapter in view
 *   .cine-hero            hero copy drifts and fades as you scroll away
 * Also: Lenis smooth scroll, hide-on-scroll nav, in-page anchor scrolling.
 * Honours prefers-reduced-motion: everything is shown immediately, no smoothing.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

// ?shot=1 = QA "shot mode" (scripts/screenshot.ps1 -Full): no motion, everything visible.
const shot = new URLSearchParams(location.search).has('shot');
if (shot) document.documentElement.classList.add('shot');
const reduced = shot || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<T>(sel));

/* ------------------------------------------------------------------ */
/* Smooth scroll                                                       */
/* ------------------------------------------------------------------ */
let lenis: Lenis | null = null;
if (!reduced) {
  lenis = new Lenis({ duration: 1.15, easing: (t) => 1 - Math.pow(1 - t, 4), smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis!.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

// In-page anchors (#work, #contact…) go through Lenis so they glide.
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href*="#"]');
  if (!a || !lenis) return;
  const url = new URL(a.href, location.href);
  if (url.pathname !== location.pathname || !url.hash) return;
  const target = document.querySelector(decodeURIComponent(url.hash));
  if (!target) return;
  e.preventDefault();
  const el = target as HTMLElement;
  const goingUp = el.getBoundingClientRect().top < 0;
  lenis.scrollTo(el, { offset: goingUp ? -80 : 0, duration: a.classList.contains('skip') ? 0.6 : 1.4 });
  history.pushState(null, '', url.hash);
  // Move keyboard focus too (skip link, in-page navigation).
  if (!el.matches('a,button,input,select,textarea,[tabindex]')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
});

/* ------------------------------------------------------------------ */
/* Text splitting                                                      */
/* ------------------------------------------------------------------ */
function splitChars(el: HTMLElement): HTMLElement[] {
  if (el.dataset.splitDone) return $('.split-char', el);
  // Accessible label keeps line breaks as spaces (<br> would otherwise glue words together).
  const label = Array.from(el.childNodes).map((n) => (n.nodeName === 'BR' ? ' ' : n.textContent ?? '')).join('').replace(/\s+/g, ' ').trim();
  const chars: HTMLElement[] = [];

  // Preserve explicit lines (<br> or child .ln spans) and inline accents (<span class="accent">).
  const lines: Node[][] = [[]];
  el.childNodes.forEach((n) => {
    if (n.nodeName === 'BR') lines.push([]);
    else lines[lines.length - 1].push(n);
  });

  const frag = document.createDocumentFragment();
  lines.forEach((nodes) => {
    const line = document.createElement('span');
    line.className = 'split-line';
    nodes.forEach((node) => {
      const cls = node.nodeType === 1 ? (node as HTMLElement).className : '';
      const text = node.textContent ?? '';
      text.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) { line.appendChild(document.createTextNode(' ')); return; }
        const word = document.createElement('span');
        word.className = 'split-word' + (cls ? ' ' + cls : '');
        for (const ch of part) {
          const c = document.createElement('span');
          c.className = 'split-char';
          c.textContent = ch;
          word.appendChild(c);
          chars.push(c);
        }
        line.appendChild(word);
      });
    });
    frag.appendChild(line);
  });

  el.textContent = '';
  el.appendChild(frag);
  el.setAttribute('aria-label', label);
  $('.split-line', el).forEach((l) => l.setAttribute('aria-hidden', 'true'));
  el.dataset.splitDone = '1';
  return chars;
}

function revealChars(el: HTMLElement, opts: { immediate?: boolean; delay?: number } = {}) {
  const chars = splitChars(el);
  if (reduced) return;
  const tween: gsap.TweenVars = {
    yPercent: 115,
    rotate: 6,
    opacity: 0,
    duration: 1.1,
    ease: 'expo.out',
    stagger: { each: 0.022 },
    delay: opts.delay ?? 0,
  };
  if (!opts.immediate) tween.scrollTrigger = { trigger: el, start: 'top 88%', once: true };
  gsap.from(chars, tween);
}

/* ------------------------------------------------------------------ */
/* Telemetry decode                                                    */
/* ------------------------------------------------------------------ */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%/<>-+=';
function decode(el: HTMLElement, delay = 0) {
  const final = el.textContent ?? '';
  if (reduced || !final.trim()) return;
  el.setAttribute('aria-label', final);
  const state = { p: 0 };
  el.style.visibility = 'hidden';
  gsap.to(state, {
    p: 1,
    duration: Math.min(1.4, 0.35 + final.length * 0.025),
    delay,
    ease: 'none',
    scrollTrigger: el.closest('.cine-hero') ? undefined : { trigger: el, start: 'top 92%', once: true },
    onStart: () => { el.style.visibility = ''; },
    onUpdate: () => {
      const n = Math.floor(state.p * final.length);
      let out = final.slice(0, n);
      for (let i = n; i < final.length; i++) {
        out += final[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
      el.textContent = out;
    },
    onComplete: () => { el.textContent = final; },
  });
}

/* ------------------------------------------------------------------ */
/* Counters                                                            */
/* ------------------------------------------------------------------ */
function counter(el: HTMLElement) {
  const target = parseFloat(el.dataset.counter ?? '0');
  const suffix = el.dataset.suffix ?? '';
  const decimals = parseInt(el.dataset.decimals ?? '0', 10);
  const fmt = (v: number) => v.toFixed(decimals) + suffix;
  if (reduced) { el.textContent = fmt(target); return; }
  const s = { v: 0 };
  el.textContent = fmt(0);
  gsap.to(s, {
    v: target,
    duration: 2.2,
    ease: 'power3.out',
    scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    onUpdate: () => { el.textContent = fmt(s.v); },
  });
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */
function init() {
  // Hero: title plays on load, copy drifts away on scroll.
  const heroTitle = document.querySelector<HTMLElement>('[data-split="hero"]');
  if (heroTitle) revealChars(heroTitle, { immediate: true, delay: 0.25 });

  $('[data-split]:not([data-split="hero"])').forEach((el) => revealChars(el));
  // Inner pages get the same headline treatment without extra markup.
  $('.proj-hero h1, .cine-head h2').forEach((el) => { if (!el.dataset.split) revealChars(el); });

  $('[data-decode]').forEach((el, i) => decode(el, el.closest('.cine-hero') ? 0.1 + i * 0.15 : 0));
  $('[data-counter]').forEach(counter);

  if (!reduced) {
    $('[data-rise]').forEach((el) => {
      gsap.from(el, {
        y: 40, opacity: 0, duration: 1.1, ease: 'expo.out',
        delay: parseFloat(el.dataset.rise || '0') || 0,
        scrollTrigger: { trigger: el, start: 'top 90%', once: true },
      });
    });

    const hero = document.querySelector<HTMLElement>('.cine-hero');
    if (hero) {
      const copy = hero.querySelector('.hero-copy');
      gsap.to(copy, {
        yPercent: -18, opacity: 0, ease: 'none',
        scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true },
      });
      gsap.from(hero.querySelectorAll('.lede, .cta-row, .hero-telemetry, .scroll-cue'), {
        y: 24, opacity: 0, duration: 1.2, ease: 'expo.out', stagger: 0.12, delay: 0.9,
      });
    }

    // Chapters: media zooms out and drifts, copy staggers in.
    $('.chapter').forEach((ch) => {
      const media = ch.querySelector('.chapter-media img, .chapter-media video');
      if (media) {
        gsap.fromTo(media, { scale: 1.22, yPercent: -4 }, {
          scale: 1.02, yPercent: 4, ease: 'none',
          scrollTrigger: { trigger: ch, start: 'top bottom', end: 'bottom top', scrub: true },
        });
      }
      const items = ch.querySelectorAll('.desig, .meta, p, .toolset, .cta, .scene-fig');
      gsap.from(items, {
        y: 36, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: 0.08,
        scrollTrigger: { trigger: ch, start: 'top 62%', once: true },
      });
    });
  }

  // Play chapter videos only while on screen.
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  const lite = !!conn?.saveData || window.matchMedia('(max-width: 700px)').matches;
  $<HTMLVideoElement>('.chapter-media video, .cine-hero video').forEach((v) => {
    // Phones and data-saver keep the poster: the background video is decoration.
    if (reduced || lite) { v.removeAttribute('autoplay'); v.pause(); return; }
    ScrollTrigger.create({
      trigger: v.closest('section') ?? v, start: 'top bottom', end: 'bottom top',
      onToggle: (self) => { self.isActive ? v.play().catch(() => {}) : v.pause(); },
    });
  });

  // Chapter rail.
  const rail = document.querySelector<HTMLElement>('.chapter-rail');
  if (rail) {
    const links = $<HTMLAnchorElement>('a', rail);
    links.forEach((a) => {
      const target = document.querySelector<HTMLElement>(a.getAttribute('href')!);
      if (!target) return;
      ScrollTrigger.create({
        trigger: target, start: 'top 55%', end: 'bottom 55%',
        onToggle: (self) => a.classList.toggle('on', self.isActive),
      });
    });
    const first = document.querySelector<HTMLElement>(links[0]?.getAttribute('href') ?? '');
    const last = document.querySelector<HTMLElement>(links[links.length - 1]?.getAttribute('href') ?? '');
    if (first && last) {
      ScrollTrigger.create({
        trigger: first, endTrigger: last, start: 'top 60%', end: 'bottom 40%',
        onToggle: (self) => rail.classList.toggle('on', self.isActive),
      });
    }
  }

  // Nav hides while scrolling down, returns on scroll up.
  const nav = document.querySelector<HTMLElement>('header.nav');
  if (nav && !reduced) {
    let last = window.scrollY;
    ScrollTrigger.create({
      start: 0, end: 'max',
      onUpdate: () => {
        const y = window.scrollY;
        const menuOpen = document.body.classList.contains('nav-open') || nav.querySelector('[aria-expanded="true"]');
        nav.classList.toggle('nav--hidden', y > 240 && y > last && !menuOpen);
        last = y;
      },
    });
  }

  // Images loading late change layout: refresh trigger positions once everything is in.
  window.addEventListener('load', () => ScrollTrigger.refresh());
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
  document.querySelectorAll('details').forEach((d) => d.addEventListener('toggle', () => ScrollTrigger.refresh()));
  // Back-to-top (legacy main.js) goes through Lenis when it is active.
  document.addEventListener('click', (e) => {
    if (lenis && (e.target as HTMLElement).closest('.totop')) { e.preventDefault(); e.stopImmediatePropagation(); lenis.scrollTo(0, { duration: 1.4 }); }
  }, true);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
