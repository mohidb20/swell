import '../styles/sky.css';
import { BASE, load } from '../app/engine.ts';
import type { Row } from '../app/engine.ts';
import { ago as agoIso, esc, glyph, peakText, reducedMotion, STAGE_LABEL } from '../app/format.ts';
import { go } from '../app/router.ts';
import type { View } from '../app/router.ts';
import { toast } from '../app/toast.ts';
import { layout, neighbour } from '../core/sky.ts';
import type { Sky } from '../core/sky.ts';
import type { Stage } from '../core/types.ts';

/** Night-sky colours, fixed on purpose: the sky is an instrument panel and looks the same in light and dark themes. */
const COLOR: Record<Stage, string> = { emerging: '#5eead4', rising: '#7cb4ff', peaking: '#ffb36b', fading: '#b9a0ff', steady: '#9aa3b8' };
const TABS: ('all' | Stage)[] = ['all', 'emerging', 'rising', 'peaking', 'fading', 'steady'];
const smooth = (x: number) => x * x * (3 - 2 * x);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** What the sky's glow is doing at this hour. Decoration only, and the page says so. */
function tint(hour: number): { name: string; rgb: string; top: boolean } {
  if (hour >= 5 && hour < 8) return { name: 'dawn', rgb: '255,150,110', top: false };
  if (hour >= 8 && hour < 17) return { name: 'day', rgb: '110,160,255', top: true };
  if (hour >= 17 && hour < 22) return { name: 'dusk', rgb: '180,110,240', top: false };
  return { name: 'night', rgb: '60,80,170', top: false };
}

/** One soft round glow per stage, drawn once and stamped for every star. */
function sprite(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, color);
  r.addColorStop(0.25, `${color}99`);
  r.addColorStop(1, `${color}00`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return c;
}

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const rows = boot.rows;
  const cats = boot.index.categories.filter((c) => c.count);
  const catLabel = new Map(cats.map((c) => [c.id, c.label]));
  const still = reducedMotion();
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const frugal = !!nav.connection?.saveData || (nav.deviceMemory ?? 8) <= 2;
  const hour = new Date().getHours();
  const glow = tint(hour);
  const updated = new Date(boot.index.updated).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });

  root.innerHTML = `
    <section class="skyhead">
      <h1>Every trend is a star.</h1>
      <p class="muted">Bigger means more attention than usual; colour is where it is on its wave. Move over the sky to bring stars into focus, click one to open it.</p>
    </section>
    <div class="chips stages" id="stages" role="group" aria-label="Show one lifecycle stage"></div>
    <div class="skystage" id="stage">
      <canvas id="cv" tabindex="0" aria-label="Sky of ${rows.length} trends. Arrow keys move between stars, Enter opens the selected trend. The same trends are listed below."></canvas>
      <aside class="skycard" id="card" aria-live="polite" hidden></aside>
    </div>
    <div class="skybar">
      <ul class="skylegend" aria-label="How to read the sky">
        ${(['emerging', 'rising', 'peaking', 'fading', 'steady'] as const).map((s) => `<li><i style="background:${COLOR[s]}"></i>${STAGE_LABEL[s]}</li>`).join('')}
        <li><i class="ringkey"></i>Room left to act (window 40+)</li>
      </ul>
      <button class="btn" id="save" type="button">Save this sky</button>
    </div>
    <p class="muted fine">Size: attention above normal. Near a cluster's core: close to its peak; toward the rim: just starting or fading. Twinkle, drift and the ${glow.name} tint (from your local time) are decoration, not data. Data: Wikipedia pageviews, Google Trends and Hacker News, ${boot.index.mode === 'live' ? 'updated' : 'demo data, last built'} ${esc(agoIso(boot.index.updated))}. <a href="${BASE}about/#window">How the window score works</a>.</p>
    <section class="section" aria-labelledby="h-list"><details class="sfold"><summary><h2 id="h-list">The same sky as a list</h2></summary>
      ${cats.map((c) => `<h3 class="gl">${esc(c.label)}</h3><ul class="prose landlist" style="list-style:none;padding:0;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));max-width:none">${rows
        .filter((r) => r.category === c.id)
        .sort((a, b) => b.window - a.window)
        .map((r) => `<li><a href="${BASE}t/${r.id}/">${esc(r.name)}</a> <span class="muted">${STAGE_LABEL[r.stage]}, window ${r.window}</span></li>`)
        .join('')}</ul>`).join('')}
    </details></section>`;

  const stageEl = root.querySelector<HTMLElement>('#stage')!;
  const cv = root.querySelector<HTMLCanvasElement>('#cv')!;
  const card = root.querySelector<HTMLElement>('#card')!;
  const stagesEl = root.querySelector<HTMLElement>('#stages')!;
  const ctx = cv.getContext('2d')!;
  const sprites = Object.fromEntries((Object.keys(COLOR) as Stage[]).map((s) => [s, sprite(COLOR[s])])) as Record<Stage, HTMLCanvasElement>;
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() || 'system-ui, sans-serif';

  let W = 0;
  let H = 0;
  let dpr = 1;
  let maxDpr = frugal ? 1 : Math.min(devicePixelRatio || 1, 2);
  let sky: Sky = { stars: [], galaxies: [], edges: [] };
  let dust: { x: number; y: number; r: number; p: number }[] = [];
  let pick: 'all' | Stage = 'all';
  let sel = -1;
  let fade = new Float32Array(0);
  let pulseAt = new Float32Array(0);
  let delay = new Float32Array(0);
  const ptr = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, on: false, lens: 0, touch: false };
  let lensTimer = 0;
  const t0 = performance.now();

  const stageOf = (k: number): Stage => rows[sky.stars[k].i].stage;
  const visible = (k: number) => pick === 'all' || stageOf(k) === pick;

  function resize() {
    W = stageEl.clientWidth;
    H = stageEl.clientHeight;
    if (!W || !H) return;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    sky = layout(rows, cats, W, H);
    fade = new Float32Array(sky.stars.length).fill(1);
    pulseAt = new Float32Array(sky.stars.length);
    // Brightest trends appear first.
    const rank = sky.stars.map((_, k) => k).sort((a, b) => rows[sky.stars[b].i].window - rows[sky.stars[a].i].window);
    delay = new Float32Array(sky.stars.length);
    rank.forEach((k, n) => (delay[k] = Math.min(900, n * 12)));
    dust = Array.from({ length: Math.round((W * H) / 3500) }, (_, n) => ({ x: ((n * 7919) % 1000) / 1000 * W, y: ((n * 104729) % 997) / 997 * H, r: 0.4 + ((n * 31) % 10) / 14, p: n }));
    sel = Math.min(sel, sky.stars.length - 1);
    request();
  }

  const lensR = () => (ptr.touch ? 90 : 120);

  function draw(now: number) {
    const t = still ? 0 : (now - t0) / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#050813');
    bg.addColorStop(1, '#0b1226');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const gl = ctx.createRadialGradient(W / 2, glow.top ? 0 : H, 0, W / 2, glow.top ? 0 : H, W * 0.8);
    gl.addColorStop(0, `rgba(${glow.rgb},.22)`);
    gl.addColorStop(1, `rgba(${glow.rgb},0)`);
    ctx.fillStyle = gl;
    ctx.fillRect(0, 0, W, H);

    // Dust: the sky's noise. It shifts slightly against the pointer to give depth.
    const px = ptr.on ? (ptr.x / W - 0.5) * -8 : 0;
    const py = ptr.on ? (ptr.y / H - 0.5) * -8 : 0;
    ctx.fillStyle = '#cfd8ff';
    for (const d of dust) {
      ctx.globalAlpha = 0.18 + (still ? 0.1 : 0.12 * Math.sin(t * 0.9 + d.p));
      ctx.fillRect(d.x + px, d.y + py, d.r, d.r);
    }

    const lr = lensR();
    const focus = sky.stars.map((s) => (ptr.lens > 0.01 ? smooth(clamp(1 - Math.hypot(s.x - ptr.x, s.y - ptr.y) / lr, 0, 1)) * ptr.lens : 0));
    const alpha = sky.stars.map((_, k) => {
      const a = still ? 1 : smooth(clamp((now - t0 - delay[k]) / 900, 0, 1));
      return fade[k] * a;
    });

    // Constellations
    ctx.lineWidth = 1;
    for (const [p, q] of sky.edges) {
      const a = sky.stars[p];
      const b = sky.stars[q];
      const f = Math.max(focus[p], focus[q]);
      const on = p === sel || q === sel;
      const al = Math.min(alpha[p], alpha[q]) * (0.07 + 0.4 * f + (on ? 0.4 : 0));
      if (al < 0.01) continue;
      ctx.globalAlpha = al;
      ctx.strokeStyle = on ? '#ffffff' : '#9fb4ff';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Galaxy names
    ctx.font = `700 11px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c9d3f5';
    for (const g of sky.galaxies) {
      ctx.globalAlpha = 0.5;
      ctx.fillText((catLabel.get(g.id) ?? g.id).toUpperCase(), clamp(g.x, 60, W - 60), clamp(g.y - g.r * 0.92 - 8, 14, H - 8));
    }

    // Stars
    ctx.globalCompositeOperation = 'lighter';
    sky.stars.forEach((s, k) => {
      const st = stageOf(k);
      const f = focus[k];
      const tw = still ? 1 : 0.85 + 0.15 * Math.sin(t * s.rate + k);
      const p = pulseAt[k] ? clamp((now - pulseAt[k]) / 600, 0, 1) : 1;
      const boost = p < 1 && p > 0 ? Math.sin(Math.PI * p) * 0.9 : 0;
      const a = alpha[k] * (0.45 + 0.55 * f) * tw;
      if (a < 0.01) return;
      const gs = s.size * (4.5 + 1.5 * f) * (1 + boost);
      ctx.globalAlpha = Math.min(1, a * 0.55);
      ctx.drawImage(sprites[st], s.x - gs, s.y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = Math.min(1, a * (0.55 + 0.45 * f));
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * (0.55 + 0.35 * f) * (1 + boost * 0.5), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-over';

    // Rings: room left to act on.
    ctx.lineWidth = 1;
    sky.stars.forEach((s, k) => {
      if (!s.ring || alpha[k] < 0.05) return;
      ctx.globalAlpha = alpha[k] * (0.3 + 0.4 * focus[k]);
      ctx.strokeStyle = COLOR[stageOf(k)];
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 3.2 + 2, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Selection
    if (sel >= 0 && sky.stars[sel]) {
      const s = sky.stars[sel];
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 3.2 + 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Labels: selected first, then what the lens is over, then (when idle) the trends with most room left.
    const cand: { k: number; w: number }[] = [];
    if (sel >= 0) cand.push({ k: sel, w: 9 });
    if (ptr.lens > 0.3) sky.stars.forEach((_, k) => focus[k] > 0.45 && visible(k) && cand.push({ k, w: focus[k] }));
    else {
      const idle = sky.stars.map((_, k) => k).filter(visible).sort((a, b) => rows[sky.stars[b].i].window - rows[sky.stars[a].i].window).slice(0, 7);
      idle.forEach((k, n) => cand.push({ k, w: 0.5 - n * 0.01 }));
    }
    cand.sort((a, b) => b.w - a.w);
    const boxes: [number, number, number, number][] = [];
    ctx.font = `700 12px ${font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let drawn = 0;
    for (const { k, w } of cand) {
      if (drawn >= 8 && k !== sel) break;
      const s = sky.stars[k];
      const name = rows[s.i].name;
      const tw = ctx.measureText(name).width;
      const left = s.x + s.size * 3.2 + 10 + tw > W - 6;
      const x = left ? s.x - s.size * 3.2 - 8 - tw : s.x + s.size * 3.2 + 8;
      const box: [number, number, number, number] = [x - 3, s.y - 9, tw + 6, 18];
      if (k !== sel && boxes.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) continue;
      boxes.push(box);
      drawn++;
      ctx.globalAlpha = clamp(alpha[k] * (w > 1 ? 1 : 0.35 + w), 0, 1);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(5,8,18,.85)';
      ctx.strokeText(name, x, s.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(name, x, s.y);
    }
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
  }

  /* ---- loop: runs only while the sky is on screen and the tab is visible ---- */
  let raf = 0;
  let onScreen = true;
  let last = 0;
  let slow = 0;
  let frames = 0;

  function step(now: number) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    // The lens follows the pointer on a spring, so it carries the pointer's speed instead of snapping.
    if (still) [ptr.x, ptr.y] = [ptr.tx, ptr.ty];
    else {
      ptr.vx += (170 * (ptr.tx - ptr.x) - 22 * ptr.vx) * dt;
      ptr.vy += (170 * (ptr.ty - ptr.y) - 22 * ptr.vy) * dt;
      ptr.x += ptr.vx * dt;
      ptr.y += ptr.vy * dt;
    }
    const goal = ptr.on ? 1 : 0;
    ptr.lens += (goal - ptr.lens) * Math.min(1, dt * (still ? 60 : goal ? 12 : 5));
    sky.stars.forEach((_, k) => (fade[k] += ((visible(k) ? 1 : 0.1) - fade[k]) * Math.min(1, dt * (still ? 60 : 8))));
    draw(now);
    // Adaptive quality: if frames are slow, drop the resolution one step.
    if (!still && dt > 0) {
      slow += dt * 1000 > 28 ? 1 : 0;
      if (++frames === 90) {
        if (slow > 30 && dpr > 1) {
          dpr = Math.max(1, dpr - 0.5);
          maxDpr = dpr;
          resize();
        }
        slow = frames = 0;
      }
    }
    const moving = ptr.on || Math.abs(ptr.lens - goal) > 0.01 || Math.abs(ptr.vx) + Math.abs(ptr.vy) > 1 || sky.stars.some((_, k) => Math.abs(fade[k] - (visible(k) ? 1 : 0.1)) > 0.01) || now - t0 < 2000;
    if (!still || moving) request(true);
  }
  function request(force = false) {
    if (raf || !onScreen || document.hidden) return;
    if (still && !force) last = 0;
    raf = requestAnimationFrame(step);
  }

  const io = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    if (onScreen) request();
  });
  io.observe(stageEl);
  const onVis = () => (last = 0, request());
  document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(() => {
    dpr = Math.min(maxDpr, devicePixelRatio || 1);
    resize();
  });
  ro.observe(stageEl);

  /* ---- input ---- */
  const local = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const near = (x: number, y: number, max: number) => {
    let best = -1;
    let bd = max;
    sky.stars.forEach((s, k) => {
      const d = Math.hypot(s.x - x, s.y - y);
      if (visible(k) && d < bd) [best, bd] = [k, d];
    });
    return best;
  };
  cv.addEventListener('pointermove', (e) => {
    [ptr.tx, ptr.ty] = local(e);
    ptr.touch = e.pointerType === 'touch';
    if (!ptr.on) [ptr.x, ptr.y, ptr.vx, ptr.vy] = [ptr.tx, ptr.ty, 0, 0];
    ptr.on = true;
    clearTimeout(lensTimer);
    if (ptr.touch) lensTimer = window.setTimeout(() => ((ptr.on = false), request()), 1600);
    request();
  });
  cv.addEventListener('pointerleave', () => {
    if (ptr.touch) return;
    ptr.on = false;
    request();
  });
  cv.addEventListener('click', (e) => {
    const [x, y] = local(e as PointerEvent);
    select(near(x, y, ptr.touch ? 36 : 24));
  });
  cv.addEventListener('keydown', (e) => {
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (dir) {
      e.preventDefault();
      const ks = sky.stars.map((_, k) => k).filter(visible);
      const arr = ks.map((k) => sky.stars[k]);
      const from = ks.indexOf(sel);
      if (from < 0) return select(ks.sort((a, b) => rows[sky.stars[b].i].window - rows[sky.stars[a].i].window)[0] ?? -1);
      const n = neighbour(arr, from, dir);
      if (n >= 0) select(ks[n]);
    } else if (e.key === 'Enter' && sel >= 0) void go(`${BASE}t/${rows[sky.stars[sel].i].id}/`);
    else if (e.key === 'Escape') select(-1);
  });

  function select(k: number) {
    sel = k;
    card.hidden = k < 0;
    if (k >= 0) {
      const r: Row = rows[sky.stars[k].i];
      card.innerHTML = `<span class="ct" style="color:${COLOR[r.stage]}">${glyph(r.stage)}${STAGE_LABEL[r.stage]}</span>
        <strong>${esc(r.name)}</strong>
        <span class="cm">${esc(catLabel.get(r.category) ?? '')} · window ${r.window} of 100 · ${esc(peakText(r))}</span>
        <a class="btn" href="${BASE}t/${r.id}/">Open this trend</a>`;
    }
    request();
  }

  function choose(t: 'all' | Stage) {
    pick = pick === t && t !== 'all' ? 'all' : t;
    if (sel >= 0 && !visible(sel)) select(-1);
    // Rim to core, so the stage lights up from the outside in.
    const now = performance.now();
    const hits = sky.stars.map((_, k) => k).filter((k) => pick !== 'all' && visible(k));
    const gc = (k: number) => sky.galaxies[sky.stars[k].cat];
    hits.sort((a, b) => Math.hypot(sky.stars[b].x - gc(b).x, sky.stars[b].y - gc(b).y) - Math.hypot(sky.stars[a].x - gc(a).x, sky.stars[a].y - gc(a).y));
    pulseAt.fill(0);
    if (!still) hits.forEach((k, n) => (pulseAt[k] = now + Math.min(900, n * 14)));
    tabs();
    request();
  }
  function tabs() {
    stagesEl.innerHTML = TABS.map((t) => {
      const n = t === 'all' ? rows.length : rows.filter((r) => r.stage === t).length;
      return `<button class="chip s-${t}" type="button" data-pick="${t}" aria-pressed="${t === pick}">${t === 'all' ? '' : '<i></i>'}${t === 'all' ? 'All' : STAGE_LABEL[t]} ${n}</button>`;
    }).join('');
  }
  stagesEl.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-pick]');
    if (!b) return;
    choose(b.dataset.pick as 'all' | Stage);
    stagesEl.querySelector<HTMLElement>(`[data-pick="${pick}"]`)?.focus({ preventScroll: true });
  });
  tabs();

  root.querySelector('#save')!.addEventListener('click', () => {
    draw(performance.now());
    const strip = Math.round(64 * dpr);
    const out = document.createElement('canvas');
    out.width = cv.width;
    out.height = cv.height + strip;
    const g = out.getContext('2d')!;
    g.drawImage(cv, 0, 0);
    g.fillStyle = '#050813';
    g.fillRect(0, cv.height, out.width, strip);
    g.fillStyle = '#ffffff';
    g.textBaseline = 'middle';
    g.font = `800 ${Math.round(18 * dpr)}px ${font}`;
    g.fillText(`Swell · the sky of ${rows.length} trends`, 20 * dpr, cv.height + strip * 0.34);
    g.fillStyle = '#aab6dd';
    g.font = `600 ${Math.round(13 * dpr)}px ${font}`;
    g.fillText(`${updated} · Wikipedia pageviews, Google Trends, Hacker News · ${location.host}${BASE}sky/`, 20 * dpr, cv.height + strip * 0.7);
    out.toBlob((b) => {
      if (!b) return toast('Could not save the sky');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = `swell-sky-${boot.index.updated.slice(0, 10)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Sky saved as an image');
    });
  });

  return {
    title: 'The sky: every trend as a star · Swell',
    dispose: () => {
      cancelAnimationFrame(raf);
      clearTimeout(lensTimer);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    },
  };
}
