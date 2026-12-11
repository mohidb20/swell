import { BASE, load } from '../app/engine.ts';
import type { Row } from '../app/engine.ts';
import { ago as agoIso, downloadCsv, esc, peakText, STAGE_LABEL, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { go } from '../app/router.ts';
import { watched } from '../app/watch.ts';
import { since, snapshot } from '../core/since.ts';
import type { Seen } from '../core/since.ts';

const ROW_H = 64;
type SortKey = 'window' | 'name' | 'phase';
type Pick = 'all' | Row['stage'];
const TABS: Pick[] = ['all', 'emerging', 'rising', 'peaking', 'fading', 'steady'];
/** Where each stage sits along the lifecycle (0 = just started, 1 = long gone). */
const BANDS = [
  { id: 'emerging', from: 0, to: 0.125 },
  { id: 'rising', from: 0.125, to: 0.45 },
  { id: 'peaking', from: 0.45, to: 0.56 },
  { id: 'fading', from: 0.56, to: 1 },
] as const;
const SEEN = 'swell-seen';
/** One plain sentence per stage, shown under the tabs so nobody has to guess what the words mean. */
const HINT: Record<Pick, string> = {
  all: 'Every tracked trend, ranked by how much of the climb is still ahead.',
  emerging: 'Just starting to move. Early, so the least certain.',
  rising: 'Attention is climbing and the peak is still ahead.',
  peaking: 'At or near the top of the wave right now.',
  fading: 'Past the peak and heading back toward normal.',
  steady: 'No active wave: attention is at its usual level.',
};
/** Sorts whose natural direction is high to low; the rest read low to high. */
const DESC: Record<SortKey, boolean> = { window: true, name: false, phase: false };

function spark(r: Row): string {
  const v = r.spark.filter((x): x is number => x != null);
  if (v.length < 2) return '';
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 100).toFixed(1)} ${(22 - ((x - lo) / (hi - lo || 1)) * 20).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/**
 * The swell: how many trends sit at each point of the lifecycle, drawn as a wave. Height is the square root of
 * the count so a lone trend still shows; an empty stretch stays flat on purpose.
 */
function swell(rows: Row[], pick: Pick): string {
  const W = 1000;
  const H = 200;
  const N = 200;
  const dens = new Float32Array(N + 1);
  for (const r of rows) {
    if (r.stage === 'steady') continue;
    for (let i = 0; i <= N; i++) dens[i] += Math.exp(-(((i / N - r.phase) / 0.03) ** 2));
  }
  const top = Math.sqrt(Math.max(...dens, 1));
  const y = (i: number) => H - 8 - (Math.sqrt(dens[i]) / top) * (H - 28);
  let line = '';
  for (let i = 0; i <= N; i++) line += `${i ? 'L' : 'M'}${((i / N) * W).toFixed(1)} ${y(i).toFixed(1)}`;
  const area = `${line}L${W} ${H}L0 ${H}Z`;
  const layer = (cls: string, id: string) => `<g class="${cls}"><path d="${area}" fill="url(#sw-fade-${id})"/><path d="${line}" class="edge" fill="none"/></g>`;
  const bands = BANDS.map(
    (b) => `<g clip-path="url(#sw-${b.id})" class="s-${b.id} band ${pick !== 'all' && pick !== b.id ? 'dim' : ''}" data-stage="${b.id}">${layer('drift', b.id)}${layer('', b.id)}<rect x="${b.from * W}" y="0" width="${(b.to - b.from) * W}" height="${H}" fill="transparent"/></g>`,
  ).join('');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      ${BANDS.map((b) => `<linearGradient id="sw-fade-${b.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--${b.id})" stop-opacity=".6"/><stop offset="1" stop-color="var(--${b.id})" stop-opacity="0"/></linearGradient>`).join('')}
      ${BANDS.map((b) => `<clipPath id="sw-${b.id}"><rect x="${b.from * W}" y="0" width="${(b.to - b.from) * W}" height="${H}"/></clipPath>`).join('')}
    </defs>${bands}</svg>`;
}

/** Two rows of the trends with the most climb left, repeated once so the loop is seamless. Decorative: the real list is below. */
function ticker(rows: Row[]): string {
  const live = rows.filter((r) => r.stage !== 'steady').sort((a, b) => b.window - a.window || b.level - a.level);
  const card = (r: Row) => `<span style="--c:var(--${r.stage})"><i></i>${esc(r.name)}<small>${STAGE_LABEL[r.stage]}${r.window ? ` · ${r.window}` : ''}</small></span>`;
  const line = (list: Row[]) => `<div class="row">${[...list, ...list].map(card).join('')}</div>`;
  if (live.length < 8) return '';
  return `<div class="ticker" aria-hidden="true">${line(live.slice(0, 12))}${line(live.slice(12, 24).length >= 6 ? live.slice(12, 24) : live.slice(0, 12).reverse())}</div>`;
}

const ago = (h: number) => (h < 24 ? 'earlier today' : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'} ago`);

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const rows = boot.rows;
  let cat = 'all';
  let pick: Pick = 'all';
  let sort: SortKey = 'window';
  let flip = false;
  let q = '';

  const cats = boot.index.categories.filter((c) => c.count);
  const byId = new Map(rows.map((r) => [r.id, r]));
  root.innerHTML = `
    <section class="hero home">
      <div class="copy">
        <p class="live" style="--i:0"><i class="dot${boot.index.mode === 'live' ? '' : ' off'}"></i>${boot.index.mode === 'live' ? 'Live' : 'Demo'} · ${rows.length} trends · updated ${agoIso(boot.index.updated)}</p>
        <h1 aria-label="Every trend rides a wave.">${['Every', 'trend', 'rides', 'a', '<em>wave</em>.'].map((x, n) => `<span class="w" aria-hidden="true" style="--n:${n}"><span>${x}</span></span>`).join(' ')}</h1>
        <p class="lede" style="--i:2">Where each trend is in its life, and how much of the climb is left.</p>
        <form class="sbox" role="search" id="hsearch" style="--i:3">
          <label class="sr" for="hq">Search any topic</label>
          <input id="hq" type="search" placeholder="Search any topic, e.g. Taylor Swift" autocomplete="off" spellcheck="false" />
          <button class="btn" type="submit">Search</button>
        </form>
        <p class="since" id="since" hidden></p>
        <p class="muted" style="--i:4"><a href="${BASE}map/">Or see which trends are worth acting on, on the opportunity map →</a></p>
      </div>
      ${ticker(rows)}
      <div class="swell" id="swell"></div>
    </section>
    <section class="top3" aria-labelledby="h-top">
      <h2 class="kicker" id="h-top">Most room to climb</h2>
      <div class="bento" id="bento"></div>
    </section>
    <div class="toolbar">
      <h2 style="margin:0;font-size:var(--step-2)">All trends <span class="muted" id="count" role="status"></span></h2>
      <label class="sr" for="flt">Filter trends by name</label>
      <input class="filter" id="flt" type="search" placeholder="Filter by name" autocomplete="off" spellcheck="false" enterkeyhint="search" />
      <label class="catpick muted">Category
        <select id="cat">
          <option value="all">All categories</option>
          ${watched().size ? `<option value="watch">Watching (${watched().size})</option>` : ''}
          ${cats.map((c) => `<option value="${c.id}">${esc(c.label)} (${c.count})</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="chips stages" id="stages" role="group" aria-label="Lifecycle stage"></div>
    <p class="hint muted" id="hint" role="status"></p>
    <div class="table">
      <div class="thead" role="group" aria-label="Sort trends">
        <button type="button" data-sort="name" aria-pressed="false">Trend</button>
        <button type="button" data-sort="phase" aria-pressed="false">Stage</button>
        <button type="button" data-sort="window" aria-pressed="true" data-dir="down">Window</button>
        <span class="c-spark">30 days</span>
      </div>
      <div class="vscroll" id="vs" role="region" aria-label="Trends list" tabindex="-1"><div class="vsize" id="vsize"></div></div>
    </div>
    <p class="muted fine">Window score: 0-100, how much of the climb is still ahead. <a href="${BASE}about/#window">How it is computed</a> · <button class="linkbtn" id="csv" type="button">Download this list as CSV</button></p>`;

  const vs = root.querySelector<HTMLElement>('#vs')!;
  const vsize = root.querySelector<HTMLElement>('#vsize')!;
  const swellEl = root.querySelector<HTMLElement>('#swell')!;
  const stagesEl = root.querySelector<HTMLElement>('#stages')!;
  const bentoEl = root.querySelector<HTMLElement>('#bento')!;
  let list: Row[] = [];

  /** Trends in the chosen category, before the name filter and the stage tab. */
  const inCategory = () => {
    const w = watched();
    return rows.filter((r) => (cat === 'all' ? true : cat === 'watch' ? w.has(r.id) : r.category === cat));
  };
  /** Category plus the name filter, before the stage tab. */
  const inCat = () => (q ? inCategory().filter((r) => r.name.toLowerCase().includes(q)) : inCategory());
  const visible = () => inCat().filter((r) => pick === 'all' || r.stage === pick);

  const order = (a: Row, b: Row): number => {
    const d = flip ? -1 : 1;
    if (sort === 'name') return d * a.name.localeCompare(b.name);
    if (sort === 'phase') return d * ((a.stage === 'steady' ? 2 : a.phase) - (b.stage === 'steady' ? 2 : b.phase));
    return d * (b.window - a.window || b.level - a.level);
  };

  function renderTabs() {
    const base = inCat();
    stagesEl.innerHTML = TABS.map((t) => {
      const n = t === 'all' ? base.length : base.filter((r) => r.stage === t).length;
      return `<button class="chip s-${t}" type="button" data-pick="${t}" aria-pressed="${t === pick}">${t === 'all' ? '' : '<i></i>'}${t === 'all' ? 'All' : STAGE_LABEL[t]} ${n}</button>`;
    }).join('');
  }

  /** The few trends with the most climb left in the current view. */
  function renderBento() {
    const top = [...rows].filter((r) => r.window >= 1).sort((a, b) => b.window - a.window || b.level - a.level).slice(0, 3);
    bentoEl.hidden = !top.length;
    bentoEl.innerHTML = top
      .map(
        (r, i) => `<a class="tile s-${r.stage}${i ? '' : ' lead'}" href="${BASE}t/${r.id}/">
          <span class="tt">${stageBadge(r.stage)}<span class="muted">${esc(peakText(r))}</span></span>
          <span class="tn">${esc(r.name)}</span>
          <span class="tw"><b>${r.window}</b><small>window, out of 100</small></span>
          ${spark(r)}</a>`,
      )
      .join('');
  }

  function renderRows() {
    const from = Math.max(0, Math.floor(vs.scrollTop / ROW_H) - 3);
    const to = Math.min(list.length, Math.ceil((vs.scrollTop + vs.clientHeight) / ROW_H) + 3);
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.i;
    let out = '';
    for (let i = from; i < to; i++) {
      const r = list[i];
      out += `<a class="trow s-${r.stage}" href="${BASE}t/${r.id}/" data-i="${i}" style="top:${i * ROW_H}px;height:${ROW_H}px" aria-label="${esc(r.name)}, ${STAGE_LABEL[r.stage]}, window ${r.window}, ${peakText(r)}">
        <span class="name"><b>${esc(r.name)}</b><small>${esc(boot.index.categories.find((c) => c.id === r.category)?.label ?? '')}${r.stage === 'steady' ? '' : ` · ${esc(peakText(r))}`}</small></span>
        ${stageBadge(r.stage)}
        <span class="meter" style="--v:${r.window}"><i></i><b>${r.window}</b></span>
        <span class="c-spark">${spark(r)}</span></a>`;
    }
    vsize.innerHTML = list.length ? out : `<div class="empty"><p>${q ? `No trend matches “${esc(q)}”.` : 'Nothing here yet.'}</p>${q ? `<button class="btn" type="button" id="clearq">Clear filter</button> <a class="btn" href="${BASE}explore/?q=${encodeURIComponent(q)}">Search Wikipedia for it</a>` : cat === 'watch' ? '<p class="muted">Open a trend and press Watch to collect it here.</p>' : ''}</div>`;
    if (focused != null) vsize.querySelector<HTMLElement>(`[data-i="${focused}"]`)?.focus({ preventScroll: true });
  }

  function refresh() {
    list = visible().sort(order);
    vsize.style.height = list.length ? `${list.length * ROW_H}px` : 'auto';
    vs.scrollTop = 0;
    renderRows();
    renderTabs();
    renderBento();
    swellEl.innerHTML = swell(inCategory(), pick);
    root.querySelector('#hint')!.textContent = HINT[pick];
    root.querySelector('#count')!.textContent = String(list.length);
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

  const choose = (t: Pick) => {
    pick = pick === t && t !== 'all' ? 'all' : t;
    refresh();
    stagesEl.querySelector<HTMLElement>(`[data-pick="${pick}"]`)?.focus({ preventScroll: true });
  };
  stagesEl.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-pick]');
    if (b) choose(b.dataset.pick as Pick);
  });
  swellEl.addEventListener('click', (e) => {
    const g = (e.target as Element).closest<SVGElement>('[data-stage]');
    if (g) choose(g.dataset.stage as Pick);
  });
  root.querySelector<HTMLSelectElement>('#cat')!.addEventListener('change', (e) => {
    cat = (e.target as HTMLSelectElement).value;
    refresh();
  });
  root.querySelector('.thead')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-sort]');
    if (!b) return;
    const next = b.dataset.sort as SortKey;
    flip = next === sort ? !flip : false;
    sort = next;
    root.querySelectorAll('.thead button').forEach((c) => {
      c.setAttribute('aria-pressed', String(c === b));
      c.removeAttribute('data-dir');
    });
    b.dataset.dir = DESC[sort] !== flip ? 'down' : 'up';
    refresh();
  });

  root.querySelector<HTMLInputElement>('#flt')!.addEventListener('input', (e) => {
    q = (e.target as HTMLInputElement).value.trim().toLowerCase();
    refresh();
  });
  vsize.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('#clearq')) return;
    const f = root.querySelector<HTMLInputElement>('#flt')!;
    f.value = '';
    q = '';
    refresh();
    f.focus();
  });
  root.querySelector('#csv')!.addEventListener('click', () =>
    downloadCsv('swell-trends.csv', [
      ['trend', 'category', 'stage', 'window_score', 'days_to_peak', 'days_to_peak_low', 'days_to_peak_high', 'days_since_peak', 'level_vs_typical', 'daily_growth'],
      ...list.map((r) => [r.name, r.category, r.stage, r.window, r.daysToPeak?.mid ?? null, r.daysToPeak?.low ?? null, r.daysToPeak?.high ?? null, r.daysSincePeak, +r.level.toFixed(3), +r.growth.toFixed(4)]),
    ]),
  );
  root.querySelector('#hsearch')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = root.querySelector<HTMLInputElement>('#hq')!.value.trim();
    void go(`${BASE}explore/${v ? `?q=${encodeURIComponent(v)}` : ''}`);
  });

  refresh();

  /* ---- since your last visit: real, from this browser's own snapshot ---- */
  try {
    const now = Date.now();
    const prev: Seen | null = JSON.parse(localStorage.getItem(SEEN) ?? 'null');
    const s = since(prev, rows, now, watched());
    if (s) {
      const name = (id: string) => `<b>${esc(byId.get(id)?.name ?? id)}</b>`;
      const mv = s.moves.slice(0, 2).map((m) => `${name(m.id)} went from ${STAGE_LABEL[m.from as Row['stage']].toLowerCase()} to ${STAGE_LABEL[m.to as Row['stage']].toLowerCase()}`);
      const more = s.moves.length > 2 ? `${s.moves.length - 2} more changed stage` : '';
      const added = s.added ? `${s.added} new trend${s.added === 1 ? '' : 's'} appeared` : '';
      const el = root.querySelector<HTMLElement>('#since')!;
      el.innerHTML = `Since you last looked (${ago(s.hours)}): ${[...mv, more, added].filter(Boolean).join('; ')}.`;
      el.hidden = false;
    }
    if (!prev || now - prev.at > 6 * 36e5) localStorage.setItem(SEEN, JSON.stringify(snapshot(rows, now)));
  } catch {
    /* private mode or storage off: the page just has no personal line */
  }

  return { title: 'Swell: where every trend sits on its wave' };
}
