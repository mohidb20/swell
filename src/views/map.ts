import '../styles/map.css';
import { BASE, load } from '../app/engine.ts';
import type { Row } from '../app/engine.ts';
import { ago as agoIso, downloadCsv, esc, peakText, STAGE_LABEL, stageBadge } from '../app/format.ts';
import { go } from '../app/router.ts';
import type { View } from '../app/router.ts';
import { BIG, neighbour, quadrant, ticks, xOf, yOf } from '../core/map.ts';
import type { Quadrant } from '../core/map.ts';

interface Pt {
  r: Row;
  x: number;
  y: number;
  q: Quadrant;
}

const ADVICE: Record<Quadrant, { name: string; line: string }> = {
  act: { name: 'Act now', line: 'Before the peak and already above normal: the best time to join.' },
  watch: { name: 'Watch', line: 'Before the peak but still small: could grow, could fizzle.' },
  late: { name: 'Late', line: 'At or past the peak while attention is high: crowded.' },
  skip: { name: 'Skip', line: 'Past the peak and back near normal: the moment has gone.' },
};
const ORDER: Quadrant[] = ['act', 'watch', 'late', 'skip'];
const dotR = (window: number) => 4 + (window / 100) * 7;

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const cats = boot.index.categories.filter((c) => c.count);
  const catLabel = new Map(cats.map((c) => [c.id, c.label]));
  const all: Pt[] = [];
  let steady = 0;
  for (const r of boot.rows) {
    const x = xOf(r.stage, r.phase);
    if (x == null) steady++;
    else all.push({ r, x, y: yOf(r.level), q: quadrant(x, r.level) });
  }
  // The page state lives in the address, so a link to the map is a link to this exact view.
  const qs = new URLSearchParams(location.search);
  let cat = cats.some((c) => c.id === qs.get('cat')) ? qs.get('cat')! : 'all';
  let q: Quadrant | null = ORDER.find((k) => k === qs.get('zone')) ?? null;
  let sel: Pt | null = all.find((p) => p.r.id === qs.get('t')) ?? null;
  let showAll = false;

  root.innerHTML = `
    <section class="hero">
      <p class="eyebrow">Opportunity map</p>
      <h1>Which trends are worth acting on?</h1>
      <p class="muted">Each dot is a trend. Left is early on its wave, right is past the peak. Higher means more attention than normal. Bigger dots have more of the climb left.</p>
    </section>
    <div class="qcards" id="qcards" role="group" aria-label="Filter by what to do"></div>
    <div class="toolbar"><label class="catpick muted">Category
      <select id="cat"><option value="all">All categories</option>${cats.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('')}</select></label>
      <span class="muted" id="count" role="status"></span></div>
    <p class="sr" id="plot-help">Arrow keys move between dots, Enter opens the selected trend, Escape clears the selection.</p>
    <div class="mapbox" id="mapbox"><div id="plot" tabindex="0" aria-describedby="plot-help"></div><div class="tip" id="tip" hidden></div></div>
    <div class="pick" id="pick" aria-live="polite"></div>
    <section class="section" aria-labelledby="h-t"><h2 id="h-t" style="font-size:var(--step-2)">The trends on this map</h2>
      <div class="scroll-x" tabindex="0" role="region" aria-label="Trends on the map, scrolls sideways"><table class="ltable"><thead><tr><th>Trend</th><th>Stage</th><th>Attention</th><th>Window</th><th>Timing</th></tr></thead><tbody id="tb"></tbody></table></div>
      <p class="row"><button class="btn" id="more" type="button" hidden></button> <button class="btn" id="csv" type="button">Download this list as CSV</button></p></section>
    <p class="muted fine">Data: Wikipedia pageviews, Google Trends and Hacker News, ${boot.index.mode === 'live' ? 'updated' : 'demo data, last built'} ${esc(agoIso(boot.index.updated))}. Attention is each trend's recent level against its own normal (1× = normal), not against other trends. "Big" means ${BIG}× normal or more; the early/late split is the boundary between the rising and peaking stages. ${steady} steady trends have no wave to place, so they are not drawn (they are on the <a href="${BASE}">home list</a>). Stages and the window score are estimates: <a href="${BASE}about/#window">how they are computed</a>.</p>`;

  const plot = root.querySelector<HTMLElement>('#plot')!;
  const tip = root.querySelector<HTMLElement>('#tip')!;
  const mapbox = root.querySelector<HTMLElement>('#mapbox')!;
  const pickEl = root.querySelector<HTMLElement>('#pick')!;
  const inCat = () => all.filter((p) => cat === 'all' || p.r.category === cat);
  const shown = () => inCat().filter((p) => !q || p.q === q);
  let geo = { L: 0, T: 0, w: 0, h: 0, lo: 0, hi: 1, pts: [] as { p: Pt; cx: number; cy: number; r: number }[] };

  function cards() {
    const base = inCat();
    root.querySelector('#qcards')!.innerHTML = ORDER.map((k) => {
      const n = base.filter((p) => p.q === k).length;
      return `<button class="qcard q-${k}" type="button" data-q="${k}" aria-pressed="${q === k}"><b>${ADVICE[k].name} <span>${n}</span></b><small>${ADVICE[k].line}</small></button>`;
    }).join('');
  }

  function drawPlot() {
    const W = plot.clientWidth;
    if (!W) return;
    const narrow = W < 560;
    const H = narrow ? 420 : Math.max(400, Math.min(560, Math.round(W * 0.5)));
    const L = narrow ? 40 : 56;
    const T = 10;
    const B = 54;
    const Rr = 12;
    const w = W - L - Rr;
    const h = H - T - B;
    const ys = all.map((p) => p.y);
    const lo = Math.min(-1.5, Math.floor(Math.min(...ys) * 2) / 2 - 0.2);
    const hi = Math.max(yOf(BIG) + 1, Math.ceil(Math.max(...ys) * 2) / 2 + 0.2);
    const X = (x: number) => L + x * w;
    const Y = (y: number) => T + (1 - (Math.min(hi, Math.max(lo, y)) - lo) / (hi - lo)) * h;
    const vis = new Set(shown());
    const pts = all
      .map((p) => ({ p, cx: X(p.x), cy: Y(p.y), r: dotR(p.r.window) }))
      .sort((a, b) => b.r - a.r);
    geo = { L, T, w, h, lo, hi, pts: pts.filter((d) => vis.has(d.p)) };
    const yb = Y(yOf(BIG));
    const xm = X(0.5);
    const grid = ticks(lo, hi)
      .map((e) => `<line class="grid${e === 0 ? ' one' : ''}" x1="${L}" x2="${L + w}" y1="${Y(e)}" y2="${Y(e)}"/><text class="yl" x="${L - 8}" y="${Y(e) + 4}" text-anchor="end">${2 ** e >= 1 ? 2 ** e : `${(2 ** e).toFixed(2).replace(/0+$/, '')}`}×</text>`)
      .join('');
    const stages = (['emerging', 'rising', 'peaking', 'fading'] as const)
      .map((s, i) => `<text class="xl" x="${X(i / 4 + 0.125)}" y="${T + h + 20}" text-anchor="middle">${STAGE_LABEL[s]}</text>${i ? `<line class="sep" x1="${X(i / 4)}" x2="${X(i / 4)}" y1="${T}" y2="${T + h}"/>` : ''}`)
      .join('');
    // Labels: the trends with the most room left, placed greedily so they never overlap.
    const boxes: number[][] = [];
    const labelled = new Set<(typeof pts)[number]>();
    const cand = pts.filter((d) => vis.has(d.p)).sort((a, b) => b.p.r.window - a.p.r.window);
    if (sel) cand.unshift(...cand.splice(cand.findIndex((d) => d.p === sel), 1));
    const max = narrow ? 5 : 9;
    for (const d of cand) {
      if (labelled.size >= max && d.p !== sel) break;
      const tw = d.p.r.name.length * 6.6 + 8;
      const flip = d.cx + d.r + 6 + tw > W - 4;
      const x0 = flip ? d.cx - d.r - 6 - tw : d.cx + d.r + 6;
      const b = [x0, d.cy - 9, x0 + tw, d.cy + 9];
      if (d.p !== sel && boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      boxes.push(b);
      labelled.add(d);
    }
    const dots = pts
      .map((d) => `<circle class="dot s-${d.p.r.stage}${vis.has(d.p) ? '' : ' off'}${d.p === sel ? ' on' : ''}" cx="${d.cx}" cy="${d.cy}" r="${d.r}"/>`)
      .join('');
    const labels = [...labelled]
      .map((d) => {
        const tw = d.p.r.name.length * 6.6 + 8;
        const flip = d.cx + d.r + 6 + tw > W - 4;
        return `<text class="dl" x="${flip ? d.cx - d.r - 6 : d.cx + d.r + 6}" y="${d.cy + 4}" text-anchor="${flip ? 'end' : 'start'}">${esc(d.p.r.name)}</text>`;
      })
      .join('');
    plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Scatter chart of ${all.length} trends. Horizontal: stage on the wave, from emerging to fading. Vertical: attention compared with normal. The same trends are in the table below.">
      <rect class="zone" x="${L}" y="${T}" width="${xm - L}" height="${yb - T}"/>
      ${grid}${stages}
      <line class="split" x1="${L}" x2="${L + w}" y1="${yb}" y2="${yb}"/><line class="split" x1="${xm}" x2="${xm}" y1="${T}" y2="${T + h}"/>
      <text class="ql" x="${L + 8}" y="${T + 16}">ACT NOW</text>
      <text class="ql" x="${L + 8}" y="${T + h - 8}">WATCH</text>
      <text class="ql" x="${xm + 8}" y="${T + 16}">LATE</text>
      <text class="ql" x="${xm + 8}" y="${T + h - 8}">SKIP</text>
      <text class="yt" transform="translate(12 ${T + h / 2}) rotate(-90)" text-anchor="middle">${narrow ? 'vs normal' : 'Attention vs normal (1× = normal)'}</text>
      <text class="xt" x="${L + w / 2}" y="${H - 6}" text-anchor="middle">Where it is on its wave: early → past the peak</text>
      ${dots}${labels}</svg>`;
  }

  function table() {
    const list = shown().sort((a, b) => b.r.window - a.r.window || b.r.level - a.r.level);
    const rows = showAll ? list : list.slice(0, 12);
    root.querySelector('#tb')!.innerHTML = list.length
      ? rows.map(({ r }) => `<tr><td><a href="${BASE}t/${r.id}/">${esc(r.name)}</a><br><small class="muted">${esc(catLabel.get(r.category) ?? '')}</small></td><td>${stageBadge(r.stage)}</td><td>${r.level.toFixed(1)}× normal</td><td>${r.window}</td><td>${esc(peakText(r))}</td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">No trends here. Try another category or clear the filter.</td></tr>';
    const more = root.querySelector<HTMLButtonElement>('#more')!;
    more.hidden = list.length <= 12;
    more.textContent = showAll ? 'Show fewer' : `Show all ${list.length}`;
    root.querySelector('#count')!.textContent = `${list.length} of ${all.length} trends${q ? `, ${ADVICE[q].name.toLowerCase()} only` : ''}`;
  }

  function panel() {
    if (!sel) {
      pickEl.innerHTML = '<p class="muted">Hover a dot to see what it is; click it to pin the details here.</p>';
      return;
    }
    const { r } = sel;
    pickEl.innerHTML = `<div class="pinned"><div><strong>${esc(r.name)}</strong> ${stageBadge(r.stage)}<br><span class="muted">${esc(catLabel.get(r.category) ?? '')} · ${r.level.toFixed(1)}× normal attention · window ${r.window} of 100 · ${esc(peakText(r))} · <b>${ADVICE[sel.q].name}</b></span></div><a class="btn pri" href="${BASE}t/${r.id}/">Open this trend</a></div>`;
  }

  function sync() {
    const p = new URLSearchParams();
    if (cat !== 'all') p.set('cat', cat);
    if (q) p.set('zone', q);
    if (sel) p.set('t', sel.r.id);
    history.replaceState(null, '', location.pathname + (String(p) ? `?${p}` : ''));
  }

  function refresh() {
    sync();
    cards();
    drawPlot();
    table();
    panel();
  }

  const near = (e: PointerEvent) => {
    const rect = plot.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best: (typeof geo.pts)[number] | null = null;
    let bd = e.pointerType === 'touch' ? 26 : 16;
    for (const d of geo.pts) {
      const dist = Math.hypot(d.cx - x, d.cy - y) - d.r;
      if (dist < bd) [best, bd] = [d, dist];
    }
    return best;
  };
  plot.addEventListener('pointermove', (e) => {
    const d = near(e);
    tip.hidden = !d;
    plot.style.cursor = d ? 'pointer' : '';
    if (!d) return;
    const r = d.p.r;
    tip.innerHTML = `<b>${esc(r.name)}</b><br>${STAGE_LABEL[r.stage]} · ${r.level.toFixed(1)}× normal · window ${r.window}`;
    const flip = d.cx > plot.clientWidth * 0.6;
    tip.style.left = `${d.cx + (flip ? -12 : 12)}px`;
    tip.style.top = `${d.cy - 14}px`;
    tip.style.transform = flip ? 'translate(-100%, -100%)' : 'translateY(-100%)';
  });
  plot.addEventListener('pointerleave', () => (tip.hidden = true));
  plot.addEventListener('click', (e) => {
    const d = near(e as PointerEvent);
    sel = d ? d.p : null;
    sync();
    drawPlot();
    panel();
  });
  plot.addEventListener('keydown', (e) => {
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (dir) {
      e.preventDefault();
      const from = geo.pts.findIndex((d) => d.p === sel);
      const next = from < 0 ? geo.pts.reduce((b, d, k) => (d.p.r.window > (geo.pts[b]?.p.r.window ?? -1) ? k : b), -1) : neighbour(geo.pts, from, dir);
      if (next < 0) return;
      sel = geo.pts[next].p;
    } else if (e.key === 'Enter' && sel) return void go(`${BASE}t/${sel.r.id}/`);
    else if (e.key === 'Escape') sel = null;
    else return;
    sync();
    drawPlot();
    panel();
  });
  root.querySelector('#qcards')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-q]');
    if (!b) return;
    const k = b.dataset.q as Quadrant;
    q = q === k ? null : k;
    if (sel && q && sel.q !== q) sel = null;
    showAll = false;
    refresh();
    root.querySelector<HTMLElement>(`[data-q="${k}"]`)?.focus({ preventScroll: true });
  });
  root.querySelector<HTMLSelectElement>('#cat')!.addEventListener('change', (e) => {
    cat = (e.target as HTMLSelectElement).value;
    if (sel && cat !== 'all' && sel.r.category !== cat) sel = null;
    showAll = false;
    refresh();
  });
  root.querySelector('#csv')!.addEventListener('click', () =>
    downloadCsv('swell-opportunity-map.csv', [
      ['trend', 'category', 'stage', 'action', 'attention_vs_normal', 'window_score', 'days_to_peak', 'days_since_peak'],
      ...shown().sort((a, b) => b.r.window - a.r.window).map(({ r, q: z }) => [r.name, r.category, r.stage, ADVICE[z].name, +r.level.toFixed(2), r.window, r.daysToPeak?.mid ?? null, r.daysSincePeak]),
    ]),
  );
  root.querySelector('#more')!.addEventListener('click', () => {
    showAll = !showAll;
    table();
  });
  root.querySelector<HTMLSelectElement>('#cat')!.value = cat;
  const ro = new ResizeObserver(() => drawPlot());
  ro.observe(plot);
  refresh();
  void mapbox;

  return { title: 'Opportunity map: which trends to act on · Swell', dispose: () => ro.disconnect() };
}
