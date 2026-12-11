import '../styles/plan.css';
import { BASE, load } from '../app/engine.ts';
import type { Row } from '../app/engine.ts';
import { ago as agoIso, esc, STAGE_LABEL } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { dayLabel, reach } from '../core/calendar.ts';
import type { Reach } from '../core/calendar.ts';

const SAY: Record<Reach, string> = { yes: 'Catch it', maybe: 'Maybe', no: 'Too soon' };

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const cats = boot.index.categories.filter((c) => c.count);
  const today = new Date(boot.index.updated);
  const qs = new URLSearchParams(location.search);
  let lead = Math.min(21, Math.max(0, Number(qs.get('lead') ?? 5) || 0));
  let cat = cats.some((c) => c.id === qs.get('cat')) ? qs.get('cat')! : 'all';
  const upcoming = boot.rows.filter((r): r is Row & { daysToPeak: NonNullable<Row['daysToPeak']> } => r.daysToPeak != null);

  root.innerHTML = `
    <section class="hero"><p class="eyebrow">Peak calendar</p>
      <h1>When does each trend peak?</h1>
      <p class="muted">Content takes time to make. Say how many days you need, and see which coming peaks you can still reach. Dates are estimates with a range, counted from the latest data (${esc(agoIso(boot.index.updated))}).</p></section>
    <div class="controls">
      <label class="lead">I need <output id="leadv"></output> to publish
        <input id="lead" type="range" min="0" max="21" step="1" /></label>
      <label class="catpick muted">Category <select id="cat"><option value="all">All categories</option>${cats.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('')}</select></label>
    </div>
    <p class="summary" id="sum" role="status"></p>
    <div class="mapbox"><div id="cal"></div></div>
    <p class="muted fine">Bar: today to the expected peak. Pale range: earliest and latest plausible peak. Dashed line: the day you could publish. "Catch it" means even the earliest plausible peak is after that day; "Maybe" means only the later end of the range is; "Too soon" means the peak is expected before you could publish. Trends already past their peak are not listed. Peak dates are estimates: <a href="${BASE}about/#window">how they are computed</a>.</p>`;

  const cal = root.querySelector<HTMLElement>('#cal')!;
  const list = () => upcoming.filter((r) => cat === 'all' || r.category === cat).sort((a, b) => a.daysToPeak.mid - b.daysToPeak.mid || b.window - a.window).slice(0, 30);

  function draw() {
    const rows = list();
    const W = cal.clientWidth;
    if (!W) return;
    const narrow = W < 560;
    const LW = narrow ? 112 : 210;
    const RW = narrow ? 58 : 76;
    const H = 34;
    const T = 28;
    const horizon = Math.max(14, Math.min(35, Math.ceil(Math.max(0, ...rows.map((r) => r.daysToPeak.high)) / 7) * 7));
    const pw = W - LW - RW;
    const X = (d: number) => LW + (Math.min(d, horizon) / horizon) * pw;
    const ticks = Array.from({ length: Math.floor(horizon / 7) + 1 }, (_, k) => k * 7);
    const out = rows.map((r) => ({ r, k: reach(r.daysToPeak, lead) }));
    const svgH = T + rows.length * H + 8;
    const grid = ticks.filter((d) => !narrow || d % 14 === 0).map((d) => `<line class="grid" x1="${X(d)}" x2="${X(d)}" y1="${T - 8}" y2="${svgH - 8}"/><text class="xl" x="${X(d)}" y="14" text-anchor="${d === 0 ? 'start' : 'middle'}">${d === 0 ? 'Today' : dayLabel(today, d)}</text>`).join('');
    const body = out
      .map(({ r, k }, i) => {
        const y = T + i * H;
        const c = `var(--${r.stage})`;
        const { low, mid, high } = r.daysToPeak;
        const nm = r.name.length > (narrow ? 15 : 28) ? `${r.name.slice(0, narrow ? 14 : 27)}…` : r.name;
        return `<g class="crow ${k}" style="--c:${c}">
          <a href="${BASE}t/${r.id}/"><title>${esc(r.name)}: ${STAGE_LABEL[r.stage]}, peak in about ${mid} days (${low}-${high}), window ${r.window}</title><text class="nm" x="${LW - 10}" y="${y + 21}" text-anchor="end">${esc(nm)}</text></a>
          <rect class="rng" x="${X(low)}" y="${y + 9}" width="${Math.max(4, X(high) - X(low))}" height="16" rx="8"/>
          <line class="bar" x1="${X(0)}" x2="${X(mid)}" y1="${y + 17}" y2="${y + 17}"/>
          <circle class="pk" cx="${X(mid)}" cy="${y + 17}" r="6"/>
          ${high > horizon ? `<text class="more" x="${LW + pw + 4}" y="${y + 21}">→</text>` : ''}
          <text class="st" x="${W - 4}" y="${y + 21}" text-anchor="end">${SAY[k]}</text></g>`;
      })
      .join('');
    cal.innerHTML = `<svg viewBox="0 0 ${W} ${svgH}" width="${W}" height="${svgH}" role="group" aria-label="Peak calendar for ${rows.length} trends; each row is a link to the trend">
      ${grid}<line class="lead" x1="${X(lead)}" x2="${X(lead)}" y1="${T - 8}" y2="${svgH - 8}"/>${body}</svg>`;
    const yes = out.filter((o) => o.k === 'yes').length;
    const maybe = out.filter((o) => o.k === 'maybe').length;
    root.querySelector('#sum')!.innerHTML = rows.length
      ? `Publishing on <b>${dayLabel(today, lead)}</b>: <b>${yes}</b> of ${rows.length} coming peaks are still ahead of you${maybe ? `, <b>${maybe}</b> more might be` : ''}.`
      : 'No trends with a coming peak in this category right now.';
  }

  function sync() {
    const p = new URLSearchParams();
    if (lead !== 5) p.set('lead', String(lead));
    if (cat !== 'all') p.set('cat', cat);
    history.replaceState(null, '', location.pathname + (String(p) ? `?${p}` : ''));
  }
  const slider = root.querySelector<HTMLInputElement>('#lead')!;
  const out = root.querySelector<HTMLOutputElement>('#leadv')!;
  const say = () => (out.textContent = `${lead} day${lead === 1 ? '' : 's'}`);
  slider.value = String(lead);
  root.querySelector<HTMLSelectElement>('#cat')!.value = cat;
  say();
  slider.addEventListener('input', () => {
    lead = Number(slider.value);
    say();
    sync();
    draw();
  });
  root.querySelector('#cat')!.addEventListener('change', (e) => {
    cat = (e.target as HTMLSelectElement).value;
    sync();
    draw();
  });
  const ro = new ResizeObserver(draw);
  ro.observe(cal);
  draw();
  return { title: 'Peak calendar: when each trend peaks · Swell', dispose: () => ro.disconnect() };
}
