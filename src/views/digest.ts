import { BASE, load, weekly } from '../app/engine.ts';
import { dateAt, esc, fmtDate, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import type { Call } from '../core/digest.ts';

const OUTCOME: Record<Call['outcome'], string> = {
  inside: '<span class="good">Peaked inside that range</span>',
  outside: '<span class="bad">Peaked outside that range</span>',
  pending: 'Peak still ahead',
  faded: '<span class="bad">Faded without a clear peak</span>',
};

export default async function view(root: HTMLElement): Promise<View> {
  const [boot, d] = await Promise.all([load(), weekly()]);
  const row = new Map(boot.rows.map((r) => [r.id, r]));
  const link = (id: string) => `<a href="${BASE}t/${id}/">${esc(row.get(id)!.name)}</a>`;
  const last = boot.n - 1;
  const day = (i: number) => fmtDate(dateAt(boot.start, i));
  const top = boot.rows.filter((r) => r.window > 0).sort((a, b) => b.window - a.window).slice(0, 5);
  const settled = d.calls.filter((c) => c.outcome === 'inside' || c.outcome === 'outside');
  const hit = settled.filter((c) => c.outcome === 'inside').length;
  const times = (x: number) => `${x >= 1 ? '×' + x.toFixed(1) : '×' + x.toFixed(2)}`;
  const empty = '<p class="muted">Nothing to report.</p>';

  root.innerHTML = `
    <section class="hero">
      <p class="eyebrow">Weekly digest · ${day(last - d.back)} to ${day(last)}</p>
      <h1>The week on the wave.</h1>
      <p class="muted">What moved in the last ${d.back} days, and how last week's calls turned out. Rebuilt every day from the stored data: each past state is recomputed with only the data that existed then, so it cannot cheat with hindsight.</p>
    </section>

    <section class="section" aria-labelledby="h-top">
      <h2 id="h-top">Most room left right now</h2>
      ${top.length ? `<ol class="rank">${top.map((r) => `<li>${link(r.id)} ${stageBadge(r.stage)}<span class="muted">window ${r.window}</span></li>`).join('')}</ol><p><a class="btn" href="${BASE}compare/?t=${top.slice(0, 3).map((r) => r.id).join(',')}">Compare these</a></p>` : '<p class="muted">No trend is early enough to score today.</p>'}
    </section>

    <section class="section" aria-labelledby="h-mv">
      <h2 id="h-mv">Changed stage</h2>
      ${d.moves.length ? `<ul class="rank">${d.moves.map((m) => `<li>${link(m.id)} <span class="move">${stageBadge(m.from)} <span aria-label="became">→</span> ${stageBadge(m.to)}</span></li>`).join('')}</ul>` : empty}
    </section>

    <div class="grid c2">
      <section class="section" aria-labelledby="h-up"><h2 id="h-up">Biggest risers</h2>${d.risers.length ? `<ol class="rank">${d.risers.map((r) => `<li>${link(r.id)}<span class="muted">${times(r.ratio)} vs last week</span></li>`).join('')}</ol>` : empty}</section>
      <section class="section" aria-labelledby="h-dn"><h2 id="h-dn">Biggest fallers</h2>${d.fallers.length ? `<ol class="rank">${d.fallers.map((r) => `<li>${link(r.id)}<span class="muted">${times(r.ratio)} vs last week</span></li>`).join('')}</ol>` : empty}</section>
    </div>

    <section class="section" aria-labelledby="h-calls">
      <h2 id="h-calls">Last week's calls</h2>
      <p class="muted">Trends that looked early ${d.back} days ago, the peak range Swell gave them, and where the peak actually landed.${settled.length ? ` <b>${hit} of ${settled.length}</b> settled calls landed inside the range.` : ' None has settled yet.'}</p>
      ${d.calls.length ? `<div class="scroll-x" tabindex="0" role="region" aria-label="Last week's calls, scrolls sideways"><table class="ltable"><thead><tr><th>Trend</th><th>Window then</th><th>Peak range given</th><th>Result</th></tr></thead><tbody>${d.calls
        .map((c) => `<tr><td>${link(c.id)}</td><td>${c.windowThen}</td><td>${day(last + c.range[0])}${c.range[0] === c.range[1] ? '' : ` to ${day(last + c.range[1])}`}</td><td>${OUTCOME[c.outcome]}</td></tr>`)
        .join('')}</tbody></table></div>` : '<p class="muted">No trend was early enough a week ago to make a call.</p>'}
      <p class="note">${settled.length < 8 ? 'A handful of calls is an anecdote, not an accuracy figure. ' : ''}The <a href="${BASE}ledger/">ledger</a> is the proper scorecard.</p>
    </section>`;

  return { title: 'Weekly digest · Swell' };
}
