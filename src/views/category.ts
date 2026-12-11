import '../styles/plan.css';
import { BASE, load } from '../app/engine.ts';
import { downloadCsv, esc, peakText, STAGE_LABEL, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { quadrant, xOf } from '../core/map.ts';

const STAGES = ['emerging', 'rising', 'peaking', 'fading', 'steady'] as const;

export default async function view(root: HTMLElement, params: Record<string, string>): Promise<View> {
  const boot = await load();
  const cat = boot.index.categories.find((c) => c.id === params.id && c.count);
  if (!cat) {
    root.innerHTML = `<section class="hero"><p class="eyebrow">Category</p><h1>No such category.</h1><p class="muted"><a href="${BASE}">See all trends</a></p></section>`;
    return { title: 'Category not found · Swell' };
  }
  const rows = boot.rows.filter((r) => r.category === cat.id).sort((a, b) => b.window - a.window || b.level - a.level);
  const act = rows.filter((r) => {
    const x = xOf(r.stage, r.phase);
    return x != null && quadrant(x, r.level) === 'act';
  });
  const counts = STAGES.map((s) => [s, rows.filter((r) => r.stage === s).length] as const).filter(([, n]) => n);
  const q = (k: string) => `?${k}=${cat.id}`;
  root.innerHTML = `
    <section class="hero"><p class="eyebrow">Category</p>
      <h1>${esc(cat.label)}</h1>
      <p class="muted">${rows.length} trends tracked. ${act.length ? `<b>${act.length}</b> worth acting on now: ${act.slice(0, 4).map((r) => `<a href="${BASE}t/${r.id}/">${esc(r.name)}</a>`).join(', ')}${act.length > 4 ? ' and more' : ''}.` : 'None are in the act-now zone right now.'}</p>
      <p class="chips" aria-label="Stages in this category">${counts.map(([s, n]) => `<span class="chip s-${s}"><i></i>${STAGE_LABEL[s]} ${n}</span>`).join(' ')}</p>
    </section>
    <div class="controls">
      <span class="row"><a class="btn pri" href="${BASE}map/${q('cat')}">Opportunity map</a> <a class="btn" href="${BASE}calendar/${q('cat')}">Peak calendar</a> <a class="btn" href="${BASE}brief/${q('scope')}">Brief</a> <a class="btn" href="${BASE}feed/${cat.id}.xml">Atom feed</a> <button class="btn" id="csv" type="button">Download CSV</button></span>
    </div>
    <div class="table cat"><ul class="plain">${rows
      .map(
        (r) => `<li><a class="catrow" href="${BASE}t/${r.id}/" aria-label="${esc(r.name)}, ${STAGE_LABEL[r.stage]}, window ${r.window}"><span class="name"><b>${esc(r.name)}</b><small>${esc(r.desc || peakText(r))}</small></span>${stageBadge(r.stage)}<span class="meter" style="--v:${r.window}"><i></i><b>${r.window}</b></span></a></li>`,
      )
      .join('')}</ul></div>
    <p class="muted fine">Window score: 0-100, how much of the climb is still ahead. <a href="${BASE}about/#window">How it is computed</a>. Each trend's description is Wikipedia's own.</p>`;
  root.querySelector('#csv')!.addEventListener('click', () =>
    downloadCsv(`swell-${cat.id}.csv`, [['trend', 'stage', 'window', 'attention_vs_normal', 'peak'], ...rows.map((r) => [r.name, r.stage, r.window, +r.level.toFixed(2), peakText(r)])]),
  );
  return { title: `${cat.label}: trends by lifecycle stage · Swell` };
}
