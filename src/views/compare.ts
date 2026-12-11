import { BASE, curves, load } from '../app/engine.ts';
import type { Curve, Row } from '../app/engine.ts';
import { dateAt, esc, fmtDate, num, pct, peakText, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { compareMargin, drawCompare } from './chart.ts';
import type { Line } from './chart.ts';

const MAX = 4;
const DASH = [[], [8, 4], [2, 3], [10, 3, 2, 3]];
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const niceMax = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(v));
  return (Math.ceil((v / p) * 2) / 2) * p || 1;
};

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const byId = new Map(boot.rows.map((r) => [r.id, r]));
  const fromUrl = (new URLSearchParams(location.search).get('t') ?? '').split(',');
  let ids = [...new Set(fromUrl)].filter((id) => byId.has(id)).slice(0, MAX);
  // No picks yet: start with the three trends that have the most room left, so the page is never empty.
  if (!ids.length) ids = boot.rows.filter((r) => r.stage !== 'steady').sort((a, b) => b.window - a.window).slice(0, 3).map((r) => r.id);
  let aligned = false;
  let own = false;
  let hover: number | null = null;
  let token = 0;
  const cache = new Map<string, Curve>();

  const cats = boot.index.categories.filter((c) => c.count);
  root.innerHTML = `
    <section class="hero">
      <p class="eyebrow">Compare</p>
      <h1>Up to four trends, one axis.</h1>
      <p class="muted">See which trend is further along, or lay their waves on top of each other by peak. The picks live in the page address, so a comparison is a link.</p>
    </section>
    <div class="picker">
      <ul class="picks" id="picks" aria-label="Trends being compared"></ul>
      <label class="add">Add a trend <select id="add"></select></label>
    </div>
    <div class="toolbar">
      <div class="chips" role="group" aria-label="Horizontal axis"><span class="gl" aria-hidden="true">Time</span>
        <button class="chip" type="button" data-x="date" aria-pressed="true">By date</button>
        <button class="chip" type="button" data-x="peak" aria-pressed="false">Aligned on each peak</button>
      </div>
      <div class="chips" role="group" aria-label="Vertical scale"><span class="gl" aria-hidden="true">Scale</span>
        <button class="chip" type="button" data-y="index" aria-pressed="true">Index (1.0 = typical)</button>
        <button class="chip" type="button" data-y="own" aria-pressed="false">Each to its own peak</button>
      </div>
    </div>
    <section class="section" aria-labelledby="h-cmp">
      <h2 id="h-cmp" class="sr">Comparison chart</h2>
      <p class="readout" id="readout" aria-hidden="true">Hover or use the arrow keys to read values.</p>
      <div class="sr" id="live" aria-live="polite"></div>
      <div class="chartbox">
        <canvas id="cmp" class="tall" tabindex="0" role="img"></canvas>
        <div class="legend" id="lg"></div>
      </div>
      <p class="muted" id="axisnote" style="font-size:var(--step--1)"></p>
    </section>
    <section class="section" aria-labelledby="h-tbl"><h2 id="h-tbl">Side by side</h2><div class="scroll-x" id="tbl" tabindex="0" role="region" aria-label="Comparison table, scrolls sideways"></div></section>`;

  const picks = root.querySelector<HTMLElement>('#picks')!;
  const add = root.querySelector<HTMLSelectElement>('#add')!;
  const canvas = root.querySelector<HTMLCanvasElement>('#cmp')!;
  const readout = root.querySelector<HTMLElement>('#readout')!;
  const live = root.querySelector<HTMLElement>('#live')!;

  const lines = (cv: Curve[]): { lines: Line[]; xmin: number; xmax: number; ymax: number } => {
    const n = boot.n;
    const out = cv.map((c, i): Line => {
      const shift = aligned ? Math.round(c.t0) : 0;
      const top = own ? Math.max(...c.index.filter((v): v is number => v != null), ...c.mid) || 1 : 1;
      const obs = c.index.flatMap((v, t): [number, number][] => (v == null ? [] : [[t - shift, v / top]]));
      const fc = c.mid.map((v, k): [number, number] => [n + k - shift, v / top]);
      return { label: c.name, color: css(`--c${i + 1}`), dash: DASH[i], obs, fc };
    });
    const xs = out.flatMap((l) => [...l.obs, ...l.fc].map((p) => p[0]));
    const ys = out.flatMap((l) => [...l.obs, ...l.fc].map((p) => p[1]));
    return { lines: out, xmin: Math.min(...xs), xmax: Math.max(...xs), ymax: own ? 1 : niceMax(Math.max(...ys, 0.1) * 1.05) };
  };

  let model: ReturnType<typeof lines> | null = null;
  const draw = () => {
    if (!model) return;
    drawCompare(canvas, model.lines, {
      xmin: model.xmin,
      xmax: model.xmax,
      ymax: model.ymax,
      xLabel: (x) => (aligned ? (x === 0 ? 'peak' : `${x > 0 ? '+' : '−'}${Math.abs(x)}d`) : fmtDate(dateAt(boot.start, x))),
      yLabel: (y) => (own ? pct(y) : y.toFixed(y < 10 ? 1 : 0)),
      hover,
      now: aligned ? null : boot.n - 1,
    });
  };

  const readAt = (x: number) => {
    const head = aligned ? (x === 0 ? 'At the peak' : `${Math.abs(x)} ${Math.abs(x) === 1 ? 'day' : 'days'} ${x > 0 ? 'after' : 'before'} the peak`) : fmtDate(dateAt(boot.start, x));
    const vals = (model?.lines ?? []).map((l) => {
      const p = [...l.obs, ...l.fc].find(([px]) => px === x);
      const future = !!p && l.fc.some((q) => q === p);
      return `${esc(l.label)} <b>${p ? (own ? pct(p[1]) : num(p[1])) : 'n/a'}</b>${future ? ' (forecast)' : ''}`;
    });
    return `<b>${head}</b> · ${vals.join(' · ')}`;
  };
  const setHover = (x: number | null, fromKeyboard = false) => {
    hover = x;
    readout.innerHTML = x == null ? 'Hover or use the arrow keys to read values.' : readAt(x);
    if (fromKeyboard && x != null) live.textContent = readout.textContent;
    draw();
  };
  const xAt = (clientX: number) => {
    if (!model) return 0;
    const m = compareMargin(canvas.clientWidth);
    const f = (clientX - canvas.getBoundingClientRect().left - m.l) / (canvas.clientWidth - m.l - m.r);
    return Math.max(model.xmin, Math.min(model.xmax, Math.round(model.xmin + f * (model.xmax - model.xmin))));
  };
  canvas.addEventListener('pointermove', (ev) => setHover(xAt(ev.clientX)));
  canvas.addEventListener('pointerleave', () => setHover(null));
  canvas.addEventListener('keydown', (ev) => {
    if (!model) return;
    if (ev.key === 'Escape') return setHover(null);
    const cur = hover ?? (aligned ? 0 : boot.n - 1);
    const next = { ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: model.xmin, End: model.xmax }[ev.key as 'Home'];
    if (next == null) return;
    ev.preventDefault();
    setHover(Math.max(model.xmin, Math.min(model.xmax, next)), true);
  });

  const chrome = () => {
    picks.innerHTML = ids
      .map((id, i) => `<li style="--c:var(--c${i + 1})"><svg width="26" height="8" aria-hidden="true"><line x1="0" y1="4" x2="26" y2="4" stroke="currentColor" stroke-width="2" stroke-dasharray="${DASH[i].join(' ')}"/></svg><a href="${BASE}t/${id}/">${esc(byId.get(id)!.name)}</a><button type="button" data-rm="${id}" aria-label="Remove ${esc(byId.get(id)!.name)}">×</button></li>`)
      .join('');
    const open = cats.map((c) => ({ c, rows: boot.rows.filter((r) => r.category === c.id && !ids.includes(r.id)) })).filter((g) => g.rows.length);
    add.innerHTML = `<option value="">${ids.length >= MAX ? `Limit of ${MAX} reached` : 'Choose…'}</option>${open.map((g) => `<optgroup label="${esc(g.c.label)}">${g.rows.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</optgroup>`).join('')}`;
    add.disabled = ids.length >= MAX;
    root.querySelector<HTMLElement>('#lg')!.innerHTML = ids
      .map((id, i) => `<span style="--c:var(--c${i + 1})"><svg width="30" height="8" aria-hidden="true"><line x1="0" y1="4" x2="30" y2="4" stroke="currentColor" stroke-width="2" stroke-dasharray="${DASH[i].join(' ')}"/></svg>${esc(byId.get(id)!.name)}</span>`)
      .join('') + '<span style="--c:var(--muted)"><svg width="30" height="8" aria-hidden="true"><line x1="0" y1="4" x2="30" y2="4" stroke="currentColor" stroke-width="2" stroke-dasharray="1 4" stroke-linecap="round"/></svg>Forecast</span>';
    root.querySelector('#tbl')!.innerHTML = `<table class="ltable"><thead><tr><th>Trend</th><th>Stage</th><th>Window</th><th>Peak</th><th>Level</th><th>5-day change</th></tr></thead><tbody>${ids
      .map((id) => byId.get(id)!)
      .map((r: Row) => `<tr><td><a href="${BASE}t/${r.id}/">${esc(r.name)}</a></td><td>${stageBadge(r.stage)}</td><td>${r.window}</td><td>${esc(peakText(r))}</td><td>${num(r.level, 1)}× typical</td><td>${r.growth >= 0 ? '+' : ''}${(r.growth * 100).toFixed(1)}% / day</td></tr>`)
      .join('')}</tbody></table>`;
    canvas.setAttribute('aria-label', `Chart comparing ${ids.map((id) => byId.get(id)!.name).join(', ')}. Use left and right arrow keys to read values.`);
    root.querySelector('#axisnote')!.textContent = aligned
      ? 'Each trend is shifted so its fitted peak sits at zero. Waves that peak on the same day line up, whatever the calendar says; the fitted peak of a trend still rising is a forecast.'
      : 'All trends share one calendar. An index of 1.0 is that trend’s own typical level, so a big trend and a small one can be compared by how far each has moved.';
    root.querySelectorAll<HTMLButtonElement>('[data-x]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.x === 'peak') === aligned)));
    root.querySelectorAll<HTMLButtonElement>('[data-y]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.y === 'own') === own)));
  };

  const refresh = async () => {
    const mine = ++token;
    history.replaceState(null, '', `${BASE}compare/?t=${ids.join(',')}`);
    chrome();
    const need = ids.filter((id) => !cache.has(id));
    if (need.length) for (const c of await curves(need)) cache.set(c.id, c);
    if (mine !== token) return;
    model = lines(ids.map((id) => cache.get(id)).filter((c): c is Curve => !!c));
    hover = null;
    readout.textContent = 'Hover or use the arrow keys to read values.';
    draw();
  };

  add.addEventListener('change', () => {
    if (add.value && ids.length < MAX) ids = [...ids, add.value];
    void refresh().then(() => add.focus());
  });
  picks.addEventListener('click', (ev) => {
    const id = (ev.target as HTMLElement).closest<HTMLElement>('[data-rm]')?.dataset.rm;
    if (!id || ids.length < 2) return; // keep at least one line on the chart
    ids = ids.filter((x) => x !== id);
    void refresh().then(() => add.focus());
  });
  root.querySelector('.toolbar')!.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.x) {
      aligned = b.dataset.x === 'peak';
      own = aligned; // aligning peaks compares shapes, which a 17x spike in one trend would flatten; the other toggle undoes this
    }
    if (b.dataset.y) own = b.dataset.y === 'own';
    void refresh();
  });

  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  addEventListener('swell-theme', draw);
  await refresh();

  return {
    title: 'Compare trends · Swell',
    dispose: () => {
      token++;
      ro.disconnect();
      removeEventListener('swell-theme', draw);
    },
  };
}
