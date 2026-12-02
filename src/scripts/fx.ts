/**
 * Site-wide interaction layer (all pages, after motion.ts):
 *  - 3D tilt + glare on cards           (.fx-tilt, plus the card classes listed below)
 *  - magnetic call-to-action buttons    (.cta, .btn)
 *  - interactive starfield + orbits     (.proj-hero: inner-page heroes)
 *  - timeline trajectory progress       (.timeline: a glowing craft rides the line as you scroll)
 * Pointer effects only run on hover-capable devices; everything stops with prefers-reduced-motion.
 */
const shot = new URLSearchParams(location.search).has('shot');
const reduced = shot || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/* ------------------------------------------------------------------ */
/* 3D tilt + glare                                                      */
/* ------------------------------------------------------------------ */
const TILT = '.fx-tilt, .ecard, .stack-col, .spec, .tl-item.major .tl-card, .issue, .clink, .stat, .callout, .num';
function tilt() {
  if (reduced || !hover) return;
  document.querySelectorAll<HTMLElement>(TILT).forEach((el) => {
    el.classList.add('fx-tilt');
    // perspective lives on the parent, the card uses the independent `rotate` property,
    // so it never fights the transforms of the reveal / GSAP animations.
    if (el.parentElement) el.parentElement.style.perspective = '1100px';
    const glare = document.createElement('span');
    glare.className = 'fx-glare';
    glare.setAttribute('aria-hidden', 'true');
    el.appendChild(glare);
    const max = el.matches('.clink, .num, .stat') ? 4 : 7;
    let raf = 0;
    let tx = 0, ty = 0, gx = 50, gy = 50;
    const apply = () => {
      raf = 0;
      const ang = Math.hypot(tx, ty);
      // rotateX(ty) + rotateY(tx) as one axis-angle rotation
      el.style.rotate = ang < 0.01 ? '1 0 0 0deg' : `${(ty / ang).toFixed(3)} ${(tx / ang).toFixed(3)} 0 ${ang.toFixed(2)}deg`;
      el.style.setProperty('--gx', `${gx.toFixed(1)}%`);
      el.style.setProperty('--gy', `${gy.toFixed(1)}%`);
    };
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      tx = (px - 0.5) * 2 * max;
      ty = -(py - 0.5) * 2 * max;
      gx = px * 100;
      gy = py * 100;
      el.classList.add('fx-on');
      if (!raf) raf = requestAnimationFrame(apply);
    });
    el.addEventListener('pointerleave', () => {
      tx = ty = 0;
      el.classList.remove('fx-on');
      if (!raf) raf = requestAnimationFrame(apply);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Magnetic buttons                                                     */
/* ------------------------------------------------------------------ */
function magnetic() {
  if (reduced || !hover) return;
  document.querySelectorAll<HTMLElement>('.cta, .btn, .btn-go').forEach((el) => {
    el.classList.add('fx-mag');
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2);
      el.style.translate = `${(x * 0.22).toFixed(1)}px ${(y * 0.32).toFixed(1)}px`;
    });
    el.addEventListener('pointerleave', () => {
      el.style.translate = '0px 0px';
    });
  });
}

/* ------------------------------------------------------------------ */
/* Inner-page hero: depth starfield with orbit rings, follows the pointer */
/* ------------------------------------------------------------------ */
function starfield() {
  document.querySelectorAll<HTMLElement>('.proj-hero:not([data-no-field])').forEach((hero) => {
    const c = document.createElement('canvas');
    c.className = 'fx-field';
    c.setAttribute('aria-hidden', 'true');
    hero.prepend(c);
    const ctx = c.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = 0, h = 0;
    type Star = { x: number; y: number; z: number; tw: number };
    let stars: Star[] = [];
    const resize = () => {
      const r = hero.getBoundingClientRect();
      w = r.width;
      h = r.height;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(260, (w * h) / 5200));
      stars = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, z: Math.random() ** 2, tw: Math.random() * Math.PI * 2 }));
      if (reduced) draw(0);
    };
    let mx = 0, my = 0, sx = 0, sy = 0;
    const draw = (t: number) => {
      sx += (mx - sx) * 0.05;
      sy += (my - sy) * 0.05;
      ctx.clearRect(0, 0, w, h);
      // stars: nearer ones move more with the pointer
      for (const s of stars) {
        const par = 6 + s.z * 34;
        const x = s.x + sx * par, y = s.y + sy * par;
        const a = 0.25 + s.z * 0.6 + Math.sin(t / 900 + s.tw) * 0.15;
        ctx.fillStyle = `rgba(${s.z > 0.8 ? '245,214,160' : '200,235,255'},${Math.max(0, a)})`;
        const r = 0.4 + s.z * 1.3;
        ctx.fillRect(x - r / 2, y - r / 2, r, r);
      }
      // orbit rings around an off-screen planet at the right
      const cx = w * 0.86 + sx * 20, cy = h * 0.62 + sy * 14;
      for (let k = 0; k < 3; k++) {
        const rx = w * (0.32 + k * 0.13), ry = rx * (0.24 + k * 0.03);
        const rot = -0.32 + sy * 0.05;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.strokeStyle = `rgba(0,169,206,${0.16 - k * 0.04})`;
        ctx.lineWidth = 1;
        ctx.setLineDash(k === 1 ? [4, 6] : []);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        // a satellite on each ring
        const a = (t / (9000 + k * 5000)) * Math.PI * 2 + k * 2;
        const px = Math.cos(a) * rx, py = Math.sin(a) * ry;
        ctx.setLineDash([]);
        ctx.fillStyle = k === 0 ? '#F5A623' : '#BDEFFF';
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(px, py, k === 0 ? 2.6 : 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.restore();
      }
    };
    let raf = 0, vis = true;
    const loop = (t: number) => {
      draw(t);
      if (vis) raf = requestAnimationFrame(loop);
    };
    new ResizeObserver(resize).observe(hero);
    resize();
    if (reduced) return;
    window.addEventListener('pointermove', (e) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
    }, { passive: true });
    new IntersectionObserver((e) => {
      vis = e[0].isIntersecting;
      cancelAnimationFrame(raf);
      if (vis) raf = requestAnimationFrame(loop);
    }).observe(hero);
  });
}

/* ------------------------------------------------------------------ */
/* Timeline: progress line + a craft riding it                          */
/* ------------------------------------------------------------------ */
function timeline() {
  const tl = document.querySelector<HTMLElement>('.timeline');
  if (!tl) return;
  tl.classList.add('fx-traj');
  const craft = document.createElement('span');
  craft.className = 'fx-craft';
  craft.setAttribute('aria-hidden', 'true');
  tl.appendChild(craft);
  const items = Array.from(tl.querySelectorAll<HTMLElement>('.tl-item'));
  let queued = false;
  const update = () => {
    queued = false;
    const r = tl.getBoundingClientRect();
    const mark = window.innerHeight * 0.55;
    const p = Math.max(0, Math.min(1, (mark - r.top) / r.height));
    tl.style.setProperty('--p', p.toFixed(4));
    items.forEach((it) => it.classList.toggle('passed', it.getBoundingClientRect().top < mark));
  };
  const onScroll = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();
}

function init() {
  tilt();
  magnetic();
  starfield();
  timeline();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
