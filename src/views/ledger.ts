import { backtest, BASE, ledger, load } from '../app/engine.ts';
import type { LedgerRecord } from '../app/engine.ts';
import { dateAt, esc, fmtDate, fmtIso, num, pct } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { addTally, fromTally, tally } from '../core/backtest.ts';
import type { Score, Tally } from '../core/backtest.ts';
import { drawLedgerChart } from './chart.ts';

const TARGET = 0.8;
const PREVIEW = 12;
const LISTED = 300; // rows in the page; the whole list would be thousands

function verdict(s: Score, what: string): string {
  if (!s.n) return `No ${what} yet.`;
  const cov = Math.abs(s.coverage - TARGET) <= 0.08 ? 'well calibrated' : s.coverage < TARGET ? '<span class="bad">overconfident: the real value escaped the band too often</span>' : 'cautious: the band is wider than it needs to be';
  const skill = s.skill > 0.02 ? `had <span class="good">${pct(s.skill)} lower error than "tomorrow looks like today"</span>` : s.skill < -0.02 ? `had <span class="bad">${pct(-s.skill)} higher error than "tomorrow looks like today"</span>` : 'was no better than "tomorrow looks like today"';
  return `${pct(s.coverage)} of actuals landed in the 80% band (${cov}), and the point forecast ${skill}.`;
}

function stats(s: Score): string {
  return `<div class="grid c4">
    <div class="stat"><span class="big">${s.n.toLocaleString()}</span><small>forecasts scored</small></div>
    <div class="stat"><span class="big ${Math.abs(s.coverage - TARGET) <= 0.08 ? 'good' : 'bad'}">${pct(s.coverage)}</span><small>inside the 80% band (target 80%)</small></div>
    <div class="stat"><span class="big">${pct(s.smape)}</span><small>average error (sMAPE)</small></div>
    <div class="stat"><span class="big ${s.skill > 0 ? 'good' : 'bad'}">${s.skill > 0 ? '+' : ''}${pct(s.skill)}</span><small>error vs "tomorrow = today" (positive is better)</small></div></div>`;
}

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const led = await ledger();
  const scored = led.forecasts.filter((f) => f.status === 'scored' && f.actual != null);
  const pending = led.forecasts.filter((f) => f.status === 'pending');
  const byDay = new Map<string, Tally>(Object.entries(led.past ?? {}));
  for (const f of scored) byDay.set(f.target, addTally(byDay.get(f.target), tally([{ ...f, actual: f.actual! }])));
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b));
  const live = fromTally(days.reduce((sum, [, t]) => addTally(sum, t), addTally(undefined, tally([]))));
  const logged = led.forecasts.length + Object.values(led.past ?? {}).reduce((sum, t) => sum + t.n, 0);
  const listed = led.forecasts.slice(-LISTED).reverse();
  const name = new Map(boot.rows.map((r) => [r.id, r.name]));
  const firstTarget = pending.length ? pending.map((f) => f.target).sort()[0] : null;
  const charts: (() => void)[] = [];

  root.innerHTML = `
    <section class="hero"><p class="eyebrow">Public forecast ledger</p>
      <h1>Every forecast, scored in public.</h1>
      <p class="muted">Each day Swell writes down a 7-day forecast for every trend <em>before</em> the outcome exists. When the date passes, a scheduled job scores it against what actually happened. Misses stay in the record.</p></section>
    <section class="section" aria-labelledby="h-live"><h2 id="h-live">Live record</h2>
      ${live.n ? stats(live) + `<p>${verdict(live, 'live forecasts')}</p>` : `<p class="note"><b>No live forecast has reached its date yet.</b> ${logged} forecasts are logged and waiting${firstTarget ? `; the first batch is scored on ${fmtIso(firstTarget)}` : ''}. Until then the backtest below is the only evidence, and a backtest is not the same as a live record.</p>`}
      ${days.length >= 2 ? `<div class="chartbox"><canvas id="live-chart" role="img" aria-label="Live hit rate by target date" style="aspect-ratio:16/6"></canvas></div>` : ''}
      <p class="muted" style="font-size:var(--step--1)">${logged.toLocaleString()} logged · ${live.n.toLocaleString()} scored · ${pending.length.toLocaleString()} pending · ${led.forecasts.length - scored.length - pending.length} void (source had no data on the target day)</p>
    </section>
    <section class="section" aria-labelledby="h-bt"><h2 id="h-bt">Backtest on the stored history</h2>
      <p class="muted">Worked out at every deploy from the ${boot.n} days of stored data. Every forecast below sees <em>only</em> the days up to its origin, then is compared with the value 7 days later.</p>
      <progress id="prog" max="1" value="0" aria-label="Backtest progress"></progress>
      <div id="bt" class="grid"></div>
    </section>
    <section class="section" aria-labelledby="h-rec"><h2 id="h-rec">Latest forecasts</h2>
      <div class="scroll-x" tabindex="0" role="region" aria-label="Latest forecasts, scrolls sideways"><table class="ltable"><thead><tr><th>Trend</th><th>Made</th><th>For</th><th>Forecast (80% band)</th><th>Actual</th><th>Result</th></tr></thead><tbody id="recs">
      ${listed.map((f) => rowHtml(f, name.get(f.id) ?? f.id)).join('')}</tbody></table></div>
      ${listed.length > PREVIEW ? `<p><button type="button" class="chip" id="more" aria-expanded="false">Show the latest ${listed.length} forecasts</button></p>` : ''}</section>`;

  const recs = root.querySelector<HTMLTableSectionElement>('#recs')!;
  const fold = (open: boolean) => [...recs.rows].forEach((tr, i) => (tr.hidden = !open && i >= PREVIEW));
  fold(false);
  const more = root.querySelector<HTMLButtonElement>('#more');
  more?.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    fold(open);
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'Show fewer' : `Show the latest ${listed.length} forecasts`;
  });

  if (days.length >= 2) {
    let cum: Tally | undefined;
    const pts = days.map(([d, t]) => {
      cum = addTally(cum, t);
      return { x: Date.parse(d), y: cum.hit / cum.n };
    });
    const c = root.querySelector<HTMLCanvasElement>('#live-chart')!;
    const draw = () => drawLedgerChart(c, pts, { target: TARGET, ymin: 0, ymax: 1, xLabel: (x) => fmtDate(new Date(x)), fmt: (y) => pct(y) });
    draw();
    charts.push(draw);
  }

  let alive = true;
  const prog = root.querySelector<HTMLProgressElement>('#prog')!;
  const out = root.querySelector<HTMLElement>('#bt')!;
  void backtest((p) => (prog.value = p)).then((r) => {
    if (!alive) return;
    prog.remove();
    const x = (o: number) => Date.parse(dateAt(r.start, o).toISOString());
    out.innerHTML = `${stats(r.overall)}<p>${verdict(r.overall, 'backtest')}</p>
      <div class="grid c2">
        <figure class="chartbox" style="margin:0"><figcaption class="eyebrow">Share inside the band, by forecast date</figcaption><canvas id="c1" role="img" aria-label="Backtest hit rate by forecast origin date" style="aspect-ratio:16/8"></canvas></figure>
        <figure class="chartbox" style="margin:0"><figcaption class="eyebrow">Error vs "tomorrow = today", by forecast date</figcaption><canvas id="c2" role="img" aria-label="Backtest skill by forecast origin date; above zero beats the naive baseline" style="aspect-ratio:16/8"></canvas></figure>
      </div>
      <div class="grid c2">
        <div class="card"><h3>Curated trends</h3><p class="muted">${verdict(r.splits.curated, 'results')}</p></div>
        <div class="card"><h3>Auto-detected trends</h3><p class="muted">${verdict(r.splits.detected, 'results')}</p></div>
      </div>
      <p class="note"><b>Read this with care.</b> ${r.trends.toLocaleString()} trends and one ${r.n}-day window is a small sample. Trends were picked or detected <em>because</em> they were already moving, which flatters a model that extrapolates. Event-driven spikes (a death, a launch) cannot be forecast from the series alone. The live record above is the number to trust once it fills up.</p>`;
    const mk = (id: string, pick: (t: (typeof r.timeline)[number]) => number, target: number, ymin: number, ymax: number, fmt: (y: number) => string, targetLabel: string) => {
      const c = out.querySelector<HTMLCanvasElement>(id)!;
      const draw = () => drawLedgerChart(c, r.timeline.map((t) => ({ x: x(t.origin), y: pick(t) })), { target, targetLabel, ymin, ymax, xLabel: (v) => fmtDate(new Date(v)), fmt });
      draw();
      charts.push(draw);
    };
    mk('#c1', (t) => t.coverage, TARGET, 0, 1, pct, 'target 80%');
    mk('#c2', (t) => Math.max(-1, Math.min(1, t.skill)), 0, -1, 1, (y) => `${y > 0 ? '+' : ''}${Math.round(y * 100)}%`, '"tomorrow = today"');
  });
  const redraw = () => charts.forEach((f) => f());
  addEventListener('resize', redraw);
  addEventListener('swell-theme', redraw);

  return {
    title: 'Forecast ledger · Swell',
    dispose: () => {
      alive = false;
      removeEventListener('resize', redraw);
      removeEventListener('swell-theme', redraw);
    },
  };
}

function rowHtml(f: LedgerRecord, name: string): string {
  const res =
    f.status === 'pending'
      ? 'pending'
      : f.status === 'void'
        ? 'void'
        : f.actual! >= f.low && f.actual! <= f.high
          ? '<span class="good">inside band</span>'
          : '<span class="bad">missed</span>';
  return `<tr><td><a href="${BASE}t/${f.id}/">${esc(name)}</a></td><td>${fmtIso(f.origin)}</td><td>${fmtIso(f.target)}</td><td>${num(f.mid)} (${num(f.low)} to ${num(f.high)})</td><td>${f.actual == null ? 'n/a' : num(f.actual)}</td><td>${res}</td></tr>`;
}
