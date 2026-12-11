import '../styles/plan.css';
import { BASE, load } from '../app/engine.ts';
import { esc, STAGE_LABEL } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { watched } from '../app/watch.ts';
import { brief, CAVEAT, detail, sections } from '../core/brief.ts';
import { toast } from '../app/toast.ts';

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const cats = boot.index.categories.filter((c) => c.count);
  const date = boot.index.updated.slice(0, 10);
  const w = watched();
  const qs = new URLSearchParams(location.search);
  // a board someone shared as a link: ?ids=a,b,c (only ids that exist are kept, so a stale link degrades instead of breaking)
  const known = new Set(boot.rows.map((r) => r.id));
  const shared = new Set((qs.get('ids') ?? '').split(',').filter((id) => known.has(id)).slice(0, 60));
  let scope = shared.size ? 'shared' : (qs.get('scope') ?? 'all');
  if (scope !== 'all' && scope !== 'watch' && scope !== 'shared' && !cats.some((c) => c.id === scope)) scope = 'all';

  root.innerHTML = `
    <section class="hero"><p class="eyebrow">Trend brief</p>
      <h1>A one-page brief you can send.</h1>
      <p class="muted">Pick what it covers. It sorts trends into act now, watch and late, using the same rules as the opportunity map, and you can copy it, download it or print it to PDF.</p></section>
    <div class="controls noprint">
      <label class="catpick muted">Cover <select id="scope"><option value="all">Everything</option>${shared.size ? `<option value="shared">Shared board (${shared.size})</option>` : ''}${w.size ? `<option value="watch">My watchlist (${w.size})</option>` : ''}${cats.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('')}</select></label>
      <span class="row"><button class="btn pri" id="copy" type="button">Copy as Markdown</button> <button class="btn" id="dl" type="button">Download .md</button> <button class="btn" id="print" type="button">Print or save as PDF</button> <button class="btn" id="link" type="button" hidden>Copy link to this board</button></span>
    </div>
    <article class="briefdoc" id="doc" aria-live="polite"></article>`;

  const label = () => (scope === 'all' ? 'Trend brief' : scope === 'shared' ? 'Trend brief: shared board' : scope === 'watch' ? 'Trend brief: my watchlist' : `Trend brief: ${cats.find((c) => c.id === scope)?.label}`);
  const rows = () => boot.rows.filter((r) => (scope === 'all' ? true : scope === 'shared' ? shared.has(r.id) : scope === 'watch' ? w.has(r.id) : r.category === scope));
  const catName = (id: string) => cats.find((c) => c.id === id)?.label ?? id;
  const md = () => brief(rows().map((r) => ({ ...r, category: catName(r.category), stage: STAGE_LABEL[r.stage].toLowerCase() })), { title: label(), date });

  function draw() {
    const list = rows();
    const { sections: secs, active } = sections(list);
    root.querySelector('#doc')!.innerHTML = `<h2>${esc(label())}</h2>
      <p class="muted">Data as of ${date}. ${list.length} trends considered, ${active} with an active wave.</p>
      ${secs.map((s) => `<section><h3>${s.title} <span class="muted">${s.total}</span></h3><p class="muted">${s.note}</p>
        ${s.items.length ? `<ul>${s.items.map((r) => `<li><a href="${BASE}t/${r.id}/"><b>${esc(r.name)}</b></a> <span class="muted">(${esc(catName(r.category))})</span>: ${esc(detail({ ...r, stage: STAGE_LABEL[r.stage].toLowerCase() }))}</li>`).join('')}</ul>${s.total > s.items.length ? `<p class="muted">…and ${s.total - s.items.length} more</p>` : ''}` : '<p class="muted">Nothing in this group right now.</p>'}</section>`).join('')}
      <p class="muted fine">${CAVEAT}</p>`;
  }

  const pick = root.querySelector<HTMLSelectElement>('#scope')!;
  pick.value = scope;
  pick.addEventListener('change', () => {
    scope = pick.value;
    history.replaceState(null, '', location.pathname + (scope === 'all' ? '' : scope === 'shared' ? `?ids=${[...shared].join(',')}` : `?scope=${scope}`));
    root.querySelector<HTMLElement>('#link')!.hidden = scope !== 'watch';
    draw();
  });
  root.querySelector('#copy')!.addEventListener('click', () => void navigator.clipboard?.writeText(md()).then(() => toast('Brief copied as Markdown'), () => toast('Could not copy. Use Download instead.')));
  root.querySelector('#dl')!.addEventListener('click', () => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([md()], { type: 'text/markdown' })), download: `swell-brief-${date}.md` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  root.querySelector('#print')!.addEventListener('click', () => print());
  const link = root.querySelector<HTMLElement>('#link')!;
  link.hidden = scope !== 'watch';
  link.addEventListener('click', () => {
    const url = `${location.origin}${BASE}brief/?ids=${[...w].join(',')}`;
    void navigator.clipboard?.writeText(url).then(() => toast('Link copied. Anyone with it sees this board as a brief.'), () => toast('Could not copy the link.'));
  });
  draw();
  return { title: 'Trend brief · Swell' };
}
