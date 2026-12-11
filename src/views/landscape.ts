import { BASE, load, terrain } from '../app/engine.ts';
import type { Terrain } from '../app/engine.ts';
import { esc, reducedMotion, STAGE_LABEL, stageBadge } from '../app/format.ts';
import { go } from '../app/router.ts';
import type { View } from '../app/router.ts';
import { sizeCanvas } from './chart.ts';
import type { Scene } from '../gl/terrain.ts';

const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function lowPower(): string | null {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (reducedMotion()) return 'you prefer reduced motion';
  if (nav.connection?.saveData) return 'data saver is on';
  if ((nav.deviceMemory ?? 8) <= 2 || (nav.hardwareConcurrency ?? 8) <= 2) return 'this looks like a low-power device';
  return null;
}

/** Joy-division style ridgelines: the same terrain, no WebGL, no motion. */
function draw2d(c: HTMLCanvasElement, t: Terrain) {
  const g = sizeCanvas(c);
  if (!g) return;
  const W = c.clientWidth;
  const H = c.clientHeight;
  g.clearRect(0, 0, W, H);
  const rows = 28;
  const N = t.N;
  const padX = 24;
  const top = 30;
  const base = H - 24;
  const gap = (base - top) / rows;
  for (let r = 0; r < rows; r++) {
    const j = Math.round((r / (rows - 1)) * (N - 1));
    const y0 = top + r * gap + gap;
    g.beginPath();
    for (let i = 0; i < N; i++) {
      const x = padX + (i / (N - 1)) * (W - 2 * padX);
      const y = y0 - t.heights[j * N + i] * gap * 5;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = cssVar('--text');
    g.globalAlpha = 0.5;
    g.lineWidth = 1.2;
    g.stroke();
    g.globalAlpha = 1;
    g.lineTo(W - padX, y0 + 2);
    g.lineTo(padX, y0 + 2);
    g.closePath();
    g.fillStyle = cssVar('--surface');
    g.fill();
  }
  const stageVar = { emerging: '--emerging', rising: '--rising', peaking: '--peaking', fading: '--fading', steady: '--steady' } as const;
  for (const p of t.points) {
    const gi = Math.round(((p.x + 1) / 2) * (N - 1));
    const gj = Math.round(((p.z + 1) / 2) * (N - 1));
    const r = (gj / (N - 1)) * (rows - 1);
    const y0 = top + r * gap + gap;
    g.fillStyle = cssVar(stageVar[p.stage]);
    g.beginPath();
    g.arc(padX + (gi / (N - 1)) * (W - 2 * padX), y0 - t.heights[gj * N + gi] * gap * 5, 4, 0, Math.PI * 2);
    g.fill();
  }
}

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const cats = boot.index.categories.filter((c) => c.count);
  const t = await terrain(cats.map((c) => c.id));
  const reason = lowPower();
  let mode: '2d' | '3d' = reason ? '2d' : '3d';
  let scene: Scene | null = null;

  root.innerHTML = `
    <section class="hero"><p class="eyebrow">Trend landscape</p>
      <h1>The whole field, as terrain.</h1>
      <p class="muted">Left to right are categories (${cats.map((c) => esc(c.label)).join(', ')}). Depth is lifecycle phase, from emerging at the front to fading at the back. Height is attention. Each dot is a trend that is not holding steady.</p></section>
    <div class="toolbar"><div class="legend-row">${(['emerging', 'rising', 'peaking', 'fading'] as const).map((s) => stageBadge(s)).join('')}</div>
      <button class="btn" id="mode" type="button"></button></div>
    <p class="note" id="why" hidden></p>
    <div class="stage3d"><canvas id="cv" tabindex="0" role="img" aria-label="Terrain of ${t.points.length} trends by category, lifecycle phase and attention. The same information is in the list below."></canvas><div class="tip" id="tip" hidden></div></div>
    <p class="muted" style="font-size:var(--step--1)">Drag to orbit, scroll to zoom, arrow keys to rotate. This is an overview, not an instrument: read exact values on each trend's page.</p>
    <section class="section" aria-labelledby="h-list"><details class="sfold"><summary><h2 id="h-list">The same data as a list</h2></summary>
      <ul class="prose landlist" style="list-style:none;padding:0;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));max-width:none">
      ${[...t.points].sort((a, b) => b.h - a.h).map((p) => `<li><a href="${BASE}t/${p.id}/">${esc(p.name)}</a> <span class="muted">${STAGE_LABEL[p.stage]}</span></li>`).join('')}</ul></details></section>`;

  let cv = root.querySelector<HTMLCanvasElement>('#cv')!;
  const tip = root.querySelector<HTMLElement>('#tip')!;
  const modeBtn = root.querySelector<HTMLButtonElement>('#mode')!;
  const why = root.querySelector<HTMLElement>('#why')!;
  let hit = -1;
  const ro = new ResizeObserver(() => mode === '2d' && draw2d(cv, t));

  /** A canvas is locked to its first context type, so switching 2D/3D needs a fresh element. */
  function fresh() {
    const next = cv.cloneNode(false) as HTMLCanvasElement;
    cv.replaceWith(next);
    ro.unobserve(cv);
    cv = next;
    ro.observe(cv);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('click', onClick);
    cv.addEventListener('keydown', onKey);
  }

  async function show() {
    scene?.dispose();
    scene = null;
    tip.hidden = true;
    fresh();
    if (mode === '3d') {
      const { mount } = await import('../gl/terrain.ts');
      scene = mount(cv, t, !reducedMotion());
      if (!scene) mode = '2d';
    }
    if (mode === '2d') draw2d(cv, t);
    modeBtn.textContent = mode === '3d' ? 'Switch to light 2D view' : 'Switch to 3D view';
    why.hidden = !(mode === '2d' && reason);
    why.textContent = reason ? `Showing the light 2D view because ${reason}. The 3D view is one click away.` : '';
  }
  modeBtn.addEventListener('click', () => {
    mode = mode === '3d' ? '2d' : '3d';
    void show();
  });

  function onMove(e: PointerEvent) {
    if (!scene || e.buttons) return void (tip.hidden = true);
    const r = cv.getBoundingClientRect();
    let best = -1;
    let bd = 18;
    t.points.forEach((_, i) => {
      const s = scene!.screen(i);
      const d = Math.hypot(s.x - (e.clientX - r.left), s.y - (e.clientY - r.top));
      if (d < bd) [best, bd] = [i, d];
    });
    hit = best;
    tip.hidden = best < 0;
    if (best >= 0) {
      const s = scene.screen(best);
      tip.innerHTML = `<b>${esc(t.points[best].name)}</b><br>${STAGE_LABEL[t.points[best].stage]}`;
      tip.style.left = `${s.x + 12}px`;
      tip.style.top = `${s.y - 12}px`;
    }
  }
  function onClick() {
    if (hit >= 0) void go(`${BASE}t/${t.points[hit].id}/`);
  }
  function onKey(e: KeyboardEvent) {
    const d = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.08], ArrowDown: [0, 0.08] }[e.key as 'ArrowLeft'];
    if (d && scene) {
      e.preventDefault();
      scene.nudge(d[0], d[1]);
    }
  }
  const onTheme = () => mode === '2d' && draw2d(cv, t);
  addEventListener('swell-theme', onTheme);
  await show();

  return {
    title: 'Trend landscape · Swell',
    dispose: () => {
      scene?.dispose();
      ro.disconnect();
      removeEventListener('swell-theme', onTheme);
    },
  };
}
