import { BASE, load } from '../app/engine.ts';
import type { Row } from '../app/engine.ts';
import { esc, peakText, STAGE_LABEL, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { watched } from '../app/watch.ts';

const ROW_H = 64;
const SHOW = 5;
type SortKey = 'window' | 'name' | 'phase' | 'peak';
const STAGES = [
  { id: 'emerging', note: 'Small, but starting to move' },
  { id: 'rising', note: 'Climbing, with room left' },
  { id: 'peaking', note: 'At or near the top' },
  { id: 'fading', note: 'Past the top, coming down' },
] as const;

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
  const open = new Set<string>();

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
    <div class="toolbar"><h2 class="eyebrow" style="margin:0">Where trends are on the wave</h2><span class="muted" id="count" role="status"></span></div>
    <div class="board" id="board"></div>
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

  const board = root.querySelector<HTMLElement>('#board')!;
  const vs = root.querySelector<HTMLElement>('#vs')!;
  const vsize = root.querySelector<HTMLElement>('#vsize')!;
  let list: Row[] = [];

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

  /* ---- stage board: four columns, each the top few trends in that stage ---- */
  function renderBoard() {
    const all = visible();
    board.innerHTML = STAGES.map(({ id, note }) => {
      const inStage = all.filter((r) => r.stage === id).sort((a, b) => b.window - a.window || b.level - a.level);
      const shown = open.has(id) ? inStage : inStage.slice(0, SHOW);
      const more = inStage.length - shown.length;
      return `<section class="col s-${id}" aria-label="${STAGE_LABEL[id]}, ${inStage.length} trends">
        <header><span class="colhead">${stageBadge(id)}<b>${inStage.length}</b></span><p class="muted">${note}</p></header>
        ${
          shown.length
            ? `<ol>${shown
                .map(
                  (r) => `<li><a href="${BASE}t/${r.id}/" style="--v:${r.window}"><span class="bname">${esc(r.name)}</span><span class="bmeta">${esc(peakText(r))}</span><b class="bwin" title="Window score">${r.window}</b></a></li>`,
                )
                .join('')}</ol>`
            : '<p class="none muted">None right now</p>'
        }
        ${more > 0 ? `<button type="button" class="more" data-open="${id}">Show ${more} more</button>` : open.has(id) && inStage.length > SHOW ? `<button type="button" class="more" data-close="${id}">Show fewer</button>` : ''}
      </section>`;
    }).join('');
  }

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

  function refresh() {
    list = visible().sort(order);
    vsize.style.height = `${list.length * ROW_H}px`;
    vs.scrollTop = 0;
    renderRows();
    renderBoard();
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

  board.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.more');
    if (!b) return;
    const id = (b.dataset.open ?? b.dataset.close)!;
    if (b.dataset.open) open.add(id);
    else open.delete(id);
    renderBoard();
    board.querySelector<HTMLElement>(`.s-${id} .more`)?.focus();
  });
  root.querySelector('#cats')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-cat]');
    if (!b) return;
    cat = b.dataset.cat!;
    root.querySelectorAll('#cats .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    refresh();
  });
  root.querySelector('.thead')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-sort]');
    if (!b) return;
    sort = b.dataset.sort as SortKey;
    root.querySelectorAll('.thead button').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    refresh();
  });

  refresh();

  return { title: 'Swell: where every trend sits on its wave' };
}
