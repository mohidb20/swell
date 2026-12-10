import { placeLabels, swarm } from '../core/swarm.ts';
import { BASE, load } from '../app/engine.ts';
import type { Row } from '../app/engine.ts';
import { esc, peakText, reducedMotion, STAGE_LABEL, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { watched } from '../app/watch.ts';

const PAD = { l: 28, r: 28, t: 40, b: 36 };
const BANDS: { label: string; from: number; to: number }[] = [
  { label: 'Emerging', from: 0, to: 0.125 },
  { label: 'Rising', from: 0.125, to: 0.45 },
  { label: 'Peaking', from: 0.45, to: 0.56 },
  { label: 'Fading', from: 0.56, to: 1 },
];
const ROW_H = 64;
type SortKey = 'window' | 'name' | 'phase' | 'peak';

const sech2 = (x: number) => 1 / Math.cosh(x) ** 2;
const crest = (phi: number) => sech2((phi - 0.5) / (phi < 0.5 ? 0.15 : 0.2));
let firstPaint = true;

function spark(r: Row): string {
  const v = r.spark.filter((x): x is number => x != null);
  if (v.length < 2) return '';
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 100).toFixed(1)} ${(22 - ((x - lo) / (hi - lo || 1)) * 20).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const rows = boot.rows;
  let cat = 'all';
  let sort: SortKey = 'window';

  const cats = boot.index.categories.filter((c) => c.count);
  root.innerHTML = `
    <section class="hero">
      <p class="eyebrow">Trend lifecycle · ${boot.rows.filter((r) => r.stage !== 'steady').length} trends in motion</p>
      <h1>Every trend rides a <em>wave</em>.</h1>
      <p class="muted">Swell places each trend on its lifecycle using public Wikipedia, Google Trends and Hacker News data, scores how much of the window is left, and keeps a public ledger of how wrong its forecasts turn out to be.</p>
    </section>
    <div class="chips" id="cats" role="group" aria-label="Filter by category">
      <button class="chip" type="button" data-cat="all" aria-pressed="true">All ${rows.length}</button>
      ${watched().size ? `<button class="chip" type="button" data-cat="watch" aria-pressed="false">Watching ${watched().size}</button>` : ''}
      ${cats.map((c) => `<button class="chip" type="button" data-cat="${c.id}" aria-pressed="false">${esc(c.label)} ${c.count}</button>`).join('')}
    </div>
    <div class="toolbar"><h2 class="eyebrow" style="margin:0">Lifecycle wave</h2><span class="muted" id="count" role="status"></span></div>
    <div class="wave" id="wave"><div class="tip" id="tip" hidden></div></div>
    <p class="steady-strip" id="steady"></p>
    <div class="toolbar"><h2 class="eyebrow" style="margin:0">Ranked by window score</h2><span class="muted">Window score: 0-100, how much of the climb is still ahead. <a href="${BASE}about/#window">How it is computed</a></span></div>
    <div class="table">
      <div class="thead" role="group" aria-label="Sort trends">
        <button type="button" data-sort="name" aria-pressed="false">Trend</button>
        <button type="button" data-sort="phase" aria-pressed="false">Stage</button>
        <button type="button" data-sort="window" aria-pressed="true">Window</button>
        <button type="button" class="c-peak" data-sort="peak" aria-pressed="false">Days to peak</button>
        <span class="c-spark">30 days</span>
      </div>
      <div class="vscroll" id="vs" role="region" aria-label="Trends list" tabindex="-1"><div class="vsize" id="vsize"></div></div>
    </div>`;

  const waveEl = root.querySelector<HTMLElement>('#wave')!;
  const tip = root.querySelector<HTMLElement>('#tip')!;
  const vs = root.querySelector<HTMLElement>('#vs')!;
  const vsize = root.querySelector<HTMLElement>('#vsize')!;
  let list: Row[] = [];
  let drawnWidth = 0;

  const visible = () => {
    const w = watched();
    return rows.filter((r) => (cat === 'all' ? true : cat === 'watch' ? w.has(r.id) : r.category === cat));
  };

  const order = (a: Row, b: Row): number => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'phase') return (a.stage === 'steady' ? 2 : a.phase) - (b.stage === 'steady' ? 2 : b.phase);
    if (sort === 'peak') return (a.daysToPeak?.mid ?? 999) - (b.daysToPeak?.mid ?? 999) || b.window - a.window;
    return b.window - a.window || b.level - a.level;
  };

  /* ---- wave ---- */
  function drawWave(animate: boolean) {
    const W = waveEl.clientWidth;
    const H = waveEl.clientHeight;
    if (!W || !H) return;
    drawnWidth = W;
    const base = H - PAD.b;
    const ch = base - PAD.t;
    const px = (phi: number) => PAD.l + phi * (W - PAD.l - PAD.r);
    const py = (phi: number) => base - ch * crest(phi);
    const moving = visible().filter((r) => r.stage !== 'steady');
    const box = { x0: 4, y0: 8, x1: W - 4, y1: base - 2 };
    const byWindow = [...moving].sort((a, b) => b.window - a.window || b.level - a.level);
    const scale = W < 560 ? 0.65 : W < 900 ? 0.85 : 1;
    const radiusOf = (r: Row) => (4 + Math.min(5, Math.max(0, Math.log10(Math.max(1, r.level)) * 4))) * scale;
    // most room-left first, so the dots people care about sit closest to the curve
    const spots = swarm(byWindow.map((r) => ({ id: r.id, x: px(r.phase), y: py(r.phase), r: radiusOf(r) })), box);
    const at = new Map(spots.map((s) => [s.id, s]));
    const nodes = [...moving].sort((a, b) => a.phase - b.phase).map((r) => ({ r, x: at.get(r.id)!.x, y: at.get(r.id)!.y, radius: at.get(r.id)!.r }));
    const measure = (s: string) => s.length * 6.4 + 2;
    const tagged = new Map(placeLabels(spots, byWindow.slice(0, W < 560 ? 6 : 14).map((r) => ({ id: r.id, w: measure(r.name) })), { x0: 4, y0: 4, x1: W - 4, y1: base - 2 }).map((l) => [l.id, l]));
    let curve = '';
    for (let i = 0; i <= 120; i++) curve += `${i ? 'L' : 'M'}${px(i / 120).toFixed(1)} ${py(i / 120).toFixed(1)}`;
    waveEl.querySelector('svg')?.remove();
    waveEl.insertAdjacentHTML(
      'afterbegin',
      `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Lifecycle wave: each dot is a trend, positioned from emerging on the left to fading on the right">
        ${BANDS.map((b, i) => `<rect class="band" x="${px(b.from)}" y="0" width="${px(b.to) - px(b.from)}" height="${base + 1}" ${i % 2 ? '' : 'opacity=".0"'}/><text class="bandlabel" x="${(px(b.from) + px(b.to)) / 2}" y="${H - 14}" text-anchor="middle">${W < 520 && b.label === 'Emerging' ? 'Em.' : b.label}</text>`).join('')}
        <path class="crest ${animate && !reducedMotion() ? 'draw' : ''}" d="${curve}"/>
        ${nodes
          .map(
            ({ r, x, y, radius }, i) => `<a href="${BASE}t/${r.id}/" aria-label="${esc(r.name)}, ${STAGE_LABEL[r.stage]}, window score ${r.window}" data-id="${r.id}" class="s-${r.stage}">
              <circle class="ring" cx="${x}" cy="${y}" r="${radius + 5}"/>
              <circle class="node ${animate ? 'enter' : ''}" cx="${x}" cy="${y}" r="${radius}" style="--from:${PAD.l - x}px;animation-delay:${Math.min(700, i * 14)}ms"/>
              ${tagged.has(r.id) ? `<text class="tag" x="${tagged.get(r.id)!.x}" y="${tagged.get(r.id)!.y}" text-anchor="${tagged.get(r.id)!.anchor}">${esc(r.name)}</text>` : ''}
            </a>`,
          )
          .join('')}
      </svg>`,
    );
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  function showTip(a: Element | null) {
    waveEl.classList.toggle('has-hover', !!a);
    if (!a) return void (tip.hidden = true);
    const r = byId.get((a as HTMLElement).dataset.id!)!;
    const c = a.querySelector('.node')!.getBoundingClientRect();
    const box = waveEl.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(r.name)}</b><br>${stageBadge(r.stage)} · window ${r.window}<br><span class="muted">${peakText(r)}</span>`;
    tip.hidden = false;
    const x = Math.min(box.width - 90, Math.max(90, c.left - box.left + c.width / 2));
    tip.style.left = `${x}px`;
    tip.style.top = `${c.top - box.top}px`;
  }
  waveEl.addEventListener('pointerover', (e) => showTip((e.target as Element).closest('a')));
  waveEl.addEventListener('pointerleave', () => showTip(null));
  waveEl.addEventListener('focusin', (e) => showTip((e.target as Element).closest('a')));
  waveEl.addEventListener('focusout', () => showTip(null));

  /* ---- list ---- */
  function renderRows() {
    const from = Math.max(0, Math.floor(vs.scrollTop / ROW_H) - 3);
    const to = Math.min(list.length, Math.ceil((vs.scrollTop + vs.clientHeight) / ROW_H) + 3);
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.i;
    let out = '';
    for (let i = from; i < to; i++) {
      const r = list[i];
      out += `<a class="trow s-${r.stage}" href="${BASE}t/${r.id}/" data-i="${i}" style="top:${i * ROW_H}px;height:${ROW_H}px" aria-label="${esc(r.name)}, ${STAGE_LABEL[r.stage]}, window ${r.window}, ${peakText(r)}">
        <span class="name"><b>${esc(r.name)}</b><small>${esc(boot.index.categories.find((c) => c.id === r.category)?.label ?? '')}${r.origin === 'detected' ? ' · auto-detected' : ''}</small></span>
        ${stageBadge(r.stage)}
        <span class="meter" style="--v:${r.window}"><i></i><b>${r.window}</b></span>
        <span class="c-peak muted">${r.stage === 'steady' ? 'None' : peakText(r)}</span>
        <span class="c-spark">${spark(r)}</span></a>`;
    }
    vsize.innerHTML = out;
    if (focused != null) vsize.querySelector<HTMLElement>(`[data-i="${focused}"]`)?.focus({ preventScroll: true });
  }

  function refresh(animate = false) {
    list = visible().sort(order);
    vsize.style.height = `${list.length * ROW_H}px`;
    vs.scrollTop = 0;
    renderRows();
    drawWave(animate);
    const steady = visible().filter((r) => r.stage === 'steady');
    root.querySelector('#steady')!.innerHTML = steady.length
      ? `Holding steady, no active wave (${steady.length}): ${steady.map((r) => `<a href="${BASE}t/${r.id}/">${esc(r.name)}</a>`).join('')}`
      : '';
    root.querySelector('#count')!.textContent = `${visible().length} trends`;
  }

  let raf = 0;
  vs.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(renderRows);
  }, { passive: true });

  vs.addEventListener('keydown', (e) => {
    const cur = (document.activeElement as HTMLElement | null)?.dataset?.i;
    if (cur == null || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const i = Number(cur);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : Math.min(list.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
    if (next * ROW_H < vs.scrollTop) vs.scrollTop = next * ROW_H;
    else if ((next + 1) * ROW_H > vs.scrollTop + vs.clientHeight) vs.scrollTop = (next + 1) * ROW_H - vs.clientHeight;
    renderRows();
    vsize.querySelector<HTMLElement>(`[data-i="${next}"]`)?.focus({ preventScroll: true });
  });

  root.querySelector('#cats')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-cat]');
    if (!b) return;
    cat = b.dataset.cat!;
    root.querySelectorAll('#cats .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    refresh(false);
  });
  root.querySelector('.thead')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-sort]');
    if (!b) return;
    sort = b.dataset.sort as SortKey;
    root.querySelectorAll('.thead button').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    refresh(false);
  });

  const ro = new ResizeObserver(() => {
    if (waveEl.clientWidth !== drawnWidth) drawWave(false);
  });
  ro.observe(waveEl);
  refresh(firstPaint);
  firstPaint = false;

  return {
    title: 'Swell: where every trend sits on its wave',
    dispose: () => ro.disconnect(),
  };
}
