// Toy dependency-cascade network for the cascAId page: fail a node, scrub or play six hours and
// watch the failure travel through power → water → telecom → health with fixed backup times.
// A hand-built illustration of the idea, not the hackathon model or its data.

type Kind = 'power' | 'water' | 'telecom' | 'health' | 'treat';
interface Node { id: string; label: string; kind: Kind; x: number; y: number; deps: string[]; backup: number /* h */ }

const NODES: Node[] = [
  { id: 'S1', label: 'Substation North', kind: 'power', x: 0.2, y: 0.22, deps: [], backup: 0 },
  { id: 'S2', label: 'Substation River', kind: 'power', x: 0.47, y: 0.55, deps: [], backup: 0 },
  { id: 'S3', label: 'Substation East', kind: 'power', x: 0.8, y: 0.3, deps: [], backup: 0 },
  { id: 'P1', label: 'Pumping station 1', kind: 'water', x: 0.33, y: 0.4, deps: ['S1'], backup: 0 },
  { id: 'P2', label: 'Pumping station 2', kind: 'water', x: 0.58, y: 0.74, deps: ['S2'], backup: 0 },
  { id: 'P3', label: 'Pumping station 3', kind: 'water', x: 0.66, y: 0.42, deps: ['S2', 'S3'], backup: 0 },
  { id: 'WT', label: 'Water treatment', kind: 'treat', x: 0.42, y: 0.8, deps: ['S2'], backup: 1 },
  { id: 'R1', label: 'Reservoir tower', kind: 'water', x: 0.5, y: 0.3, deps: ['P1', 'P3'], backup: 2.5 },
  { id: 'T1', label: 'Mobile mast A', kind: 'telecom', x: 0.27, y: 0.66, deps: ['S2'], backup: 3 },
  { id: 'T2', label: 'Mobile mast B', kind: 'telecom', x: 0.74, y: 0.62, deps: ['S2'], backup: 4 },
  { id: 'T3', label: 'Mobile mast C', kind: 'telecom', x: 0.86, y: 0.12, deps: ['S3'], backup: 4 },
  { id: 'H1', label: 'Hospital', kind: 'health', x: 0.6, y: 0.18, deps: ['R1', 'S3'], backup: 1.5 },
  { id: 'H2', label: 'Clinic', kind: 'health', x: 0.17, y: 0.82, deps: ['WT', 'T1'], backup: 1 },
  { id: 'H3', label: 'Dialysis centre', kind: 'health', x: 0.85, y: 0.8, deps: ['P2', 'T2'], backup: 0.5 },
];
const COL: Record<Kind, string> = { power: '#F5A623', water: '#00A9CE', treat: '#4FB3D9', telecom: '#BDEFFF', health: '#ffffff' };
const NAME: Record<Kind, string> = { power: 'power', water: 'water', treat: 'water', telecom: 'telecom', health: 'health' };

export function mountCascade(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.cascade')!;
  const range = root.querySelector<HTMLInputElement>('input[type="range"]');
  const playBtn = root.querySelector<HTMLButtonElement>('[data-play]');
  const log = root.querySelector('[data-t="log"]');
  const reduced = new URLSearchParams(location.search).has('shot') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const byId = new Map(NODES.map((n) => [n.id, n]));
  let seeds = new Set<string>(['S2']); // default: the riverside substation floods
  let fail = new Map<string, number>(); // node → failure time (h)
  let tNow = 0;
  let hoverId: string | null = null;

  // failure time = min over dependencies (a node goes down when ANY supply is lost, after its own backup)
  function solve() {
    fail = new Map();
    seeds.forEach((s) => fail.set(s, 0));
    for (let it = 0; it < 20; it++) {
      let changed = false;
      for (const n of NODES) {
        if (seeds.has(n.id)) continue;
        // multiple-feed nodes (P3, R1, H1) survive unless every feed of the same kind is down
        const groups = new Map<string, number[]>();
        n.deps.forEach((d) => {
          const k = NAME[byId.get(d)!.kind];
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k)!.push(fail.has(d) ? fail.get(d)! : Infinity);
        });
        let t = Infinity;
        groups.forEach((times) => (t = Math.min(t, Math.max(...times))));
        if (t < Infinity) {
          const ft = t + n.backup;
          if (!fail.has(n.id) || ft < fail.get(n.id)!) {
            fail.set(n.id, ft);
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
    renderLog();
  }

  function renderLog() {
    if (!log) return;
    const ev = [...fail.entries()].sort((a, b) => a[1] - b[1]);
    log.innerHTML = ev
      .map(([id, t]) => {
        const n = byId.get(id)!;
        const hh = Math.floor(t), mm = Math.round((t - hh) * 60);
        const why = seeds.has(id) ? 'lost (flooded)' : n.backup ? `backup exhausted (${n.backup} h)` : 'no backup';
        return `<li class="${t <= tNow ? 'down' : ''}" style="--c:${COL[n.kind]}"><b>T+${hh}:${String(mm).padStart(2, '0')}</b><span>${n.label}</span><i>${why}</i></li>`;
      })
      .join('');
  }

  const size = () => {
    const dpr = Math.min(2, devicePixelRatio);
    const r = canvas.getBoundingClientRect();
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    const c = canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, w: r.width, h: r.height };
  };
  let ctx = size();
  new ResizeObserver(() => {
    ctx = size();
    draw(performance.now());
  }).observe(canvas);

  function draw(now: number) {
    const { c, w, h } = ctx;
    const X = (n: Node) => n.x * w, Y = (n: Node) => n.y * h;
    c.clearRect(0, 0, w, h);
    // river + flood extent
    c.save();
    c.fillStyle = 'rgba(0,169,206,.10)';
    c.strokeStyle = 'rgba(0,169,206,.35)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, h * 0.58);
    c.bezierCurveTo(w * 0.25, h * 0.48, w * 0.4, h * 0.66, w * 0.55, h * 0.6);
    c.bezierCurveTo(w * 0.72, h * 0.54, w * 0.82, h * 0.68, w, h * 0.6);
    c.lineTo(w, h * 0.68);
    c.bezierCurveTo(w * 0.8, h * 0.76, w * 0.7, h * 0.62, w * 0.55, h * 0.68);
    c.bezierCurveTo(w * 0.4, h * 0.74, w * 0.25, h * 0.56, 0, h * 0.66);
    c.closePath();
    c.fill();
    c.stroke();
    if (seeds.has('S2')) {
      const fr = Math.min(1, tNow / 2 + 0.4);
      const g = c.createRadialGradient(X(byId.get('S2')!), Y(byId.get('S2')!), 0, X(byId.get('S2')!), Y(byId.get('S2')!), w * 0.22 * fr);
      g.addColorStop(0, 'rgba(0,169,206,.22)');
      g.addColorStop(1, 'rgba(0,169,206,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
    c.restore();
    c.font = '500 9px "IBM Plex Mono", monospace';
    c.fillStyle = 'rgba(0,169,206,.6)';
    c.fillText('RIVER · FLOOD EXTENT', w * 0.04, h * 0.62);

    // edges (supply flows dep → node)
    NODES.forEach((n) =>
      n.deps.forEach((d) => {
        const a = byId.get(d)!;
        const down = fail.has(d) && fail.get(d)! <= tNow;
        c.strokeStyle = down ? 'rgba(226,85,47,.55)' : hexA(COL[a.kind], 0.35);
        c.lineWidth = down ? 1.6 : 1.2;
        c.setLineDash(down ? [3, 4] : []);
        c.beginPath();
        c.moveTo(X(a), Y(a));
        c.lineTo(X(n), Y(n));
        c.stroke();
        c.setLineDash([]);
        if (!down && !reduced) {
          // flowing pulse
          const k = ((now / 1600 + (a.x + n.y) * 3) % 1);
          c.fillStyle = hexA(COL[a.kind], 0.9);
          c.beginPath();
          c.arc(X(a) + (X(n) - X(a)) * k, Y(a) + (Y(n) - Y(a)) * k, 1.8, 0, Math.PI * 2);
          c.fill();
        }
      }),
    );

    // nodes
    NODES.forEach((n) => {
      const x = X(n), y = Y(n);
      const ft = fail.get(n.id);
      const down = ft !== undefined && ft <= tNow;
      const soon = ft !== undefined && !down && ft - tNow < 1.5;
      const r = n.kind === 'health' ? 11 : 9;
      if (down) {
        const pulse = reduced ? 0.5 : ((now - (ft ?? 0) * 1000) / 1400) % 1;
        c.strokeStyle = `rgba(226,85,47,${0.6 * (1 - pulse)})`;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, r + 4 + pulse * 14, 0, Math.PI * 2);
        c.stroke();
      }
      c.fillStyle = down ? '#3a0f08' : '#02070D';
      c.strokeStyle = down ? '#E2552F' : soon ? '#F5A623' : COL[n.kind];
      c.lineWidth = n.id === hoverId ? 2.6 : 1.6;
      c.beginPath();
      if (n.kind === 'power') c.rect(x - r, y - r, r * 2, r * 2);
      else if (n.kind === 'telecom') {
        c.moveTo(x, y - r - 1);
        c.lineTo(x + r, y + r - 1);
        c.lineTo(x - r, y + r - 1);
        c.closePath();
      } else c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      // glyph
      c.fillStyle = down ? '#E2552F' : COL[n.kind];
      c.font = '600 9px "IBM Plex Mono", monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(n.kind === 'health' ? '+' : n.id, x, y + (n.kind === 'telecom' ? 2 : 0.5));
      c.textAlign = 'left';
      c.fillStyle = down ? 'rgba(226,85,47,.9)' : 'rgba(167,180,194,.85)';
      c.font = '500 9.5px "IBM Plex Mono", monospace';
      // labels to the left for nodes near the right edge
      const left = n.x > 0.7 || n.id === 'R1';
      c.textAlign = left ? 'right' : 'left';
      const lx = left ? x - r - 6 : x + r + 6;
      if (w > 420 || n.id === hoverId) c.fillText(n.label.toUpperCase(), lx, y - 1);
      if (soon && ft !== undefined) {
        c.fillStyle = '#F5A623';
        c.fillText(`T−${((ft - tNow) * 60).toFixed(0)} min`, lx, y + 11);
      }
      c.textAlign = 'left';
    });

    const down = [...fail.values()].filter((t) => t <= tNow).length;
    set('t', `T+${Math.floor(tNow)}:${String(Math.round((tNow % 1) * 60) % 60).padStart(2, '0')}`);
    set('down', `${down} / ${NODES.length}`);
    (['power', 'water', 'telecom', 'health'] as const).forEach((k) => {
      const all = NODES.filter((n) => NAME[n.kind] === k);
      const dn = all.filter((n) => fail.has(n.id) && fail.get(n.id)! <= tNow).length;
      set(k, `${all.length - dn}/${all.length}`);
    });
  }
  const set = (k: string, v: string) => {
    const e = root.querySelector(`[data-t="${k}"]`);
    if (e && e.textContent !== v) e.textContent = v;
  };
  const hexA = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

  // interaction: click a node to toggle it as an initial failure
  const hit = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    return NODES.find((n) => Math.hypot((n.x - x) * r.width, (n.y - y) * r.height) < 16) ?? null;
  };
  canvas.addEventListener('pointermove', (e) => {
    const n = hit(e);
    hoverId = n?.id ?? null;
    canvas.style.cursor = n ? 'pointer' : 'default';
  });
  canvas.addEventListener('click', (e) => {
    const n = hit(e as PointerEvent);
    if (!n) return;
    if (seeds.has(n.id)) seeds.delete(n.id);
    else seeds.add(n.id);
    solve();
    tNow = 0;
    if (range) range.value = '0';
    if (!playing) toggle();
  });
  root.querySelector('[data-reset]')?.addEventListener('click', () => {
    seeds = new Set(['S2']);
    solve();
    tNow = 0;
    if (range) range.value = '0';
  });

  range?.addEventListener('input', () => {
    tNow = Number(range.value);
    if (playing) toggle();
    renderLog();
  });
  let playing = false;
  function toggle() {
    playing = !playing;
    playBtn?.setAttribute('aria-pressed', String(playing));
    if (playBtn) playBtn.textContent = playing ? 'Pause' : 'Play 6 h';
    if (playing && tNow >= 6) tNow = 0;
  }
  playBtn?.addEventListener('click', toggle);

  let last = performance.now(), vis = false, raf = 0, lastLog = -1;
  function frame(now: number) {
    const dt = (now - last) / 1000;
    last = now;
    if (playing) {
      tNow = Math.min(6, tNow + dt * 0.6); // 6 h in 10 s
      if (range) range.value = String(tNow);
      if (tNow >= 6) toggle();
    }
    if (Math.floor(tNow * 4) !== lastLog) {
      lastLog = Math.floor(tNow * 4);
      renderLog();
    }
    draw(now);
    if (vis) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver((e) => {
    vis = e[0].isIntersecting;
    cancelAnimationFrame(raf);
    if (vis) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
      if (!reduced && !playing && tNow === 0) toggle();
    }
  }).observe(canvas);
  solve();
  if (reduced) tNow = 6;
  draw(performance.now());
}

document.querySelectorAll<HTMLElement>('[data-scene="cascade"]').forEach(mountCascade);
