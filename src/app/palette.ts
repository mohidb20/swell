import { BASE, load } from './engine.ts';
import type { Row } from './engine.ts';
import { esc, STAGE_LABEL } from './format.ts';
import { go } from './router.ts';
import { toggleTheme } from './shell.ts';

interface Item {
  label: string;
  hint: string;
  run: () => void;
}

/** Subsequence match: every typed letter must appear in order. Earlier and tighter matches rank higher. */
function fuzzy(q: string, text: string): number | null {
  if (!q) return 0;
  const t = text.toLowerCase();
  let at = -1;
  let score = 0;
  for (const ch of q.toLowerCase()) {
    const i = t.indexOf(ch, at + 1);
    if (i < 0) return null;
    score += i - at - 1 + i * 0.1;
    at = i;
  }
  return score;
}

export async function create() {
  const rows = (await load()).rows;
  const dlg = document.createElement('dialog');
  dlg.className = 'palette';
  dlg.setAttribute('aria-label', 'Command palette');
  dlg.innerHTML = `<input role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" placeholder="Search trends, jump to a page, run a command" autocomplete="off" spellcheck="false" /><ul id="pal-list" role="listbox"></ul><footer><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></footer>`;
  document.body.append(dlg);
  const input = dlg.querySelector('input')!;
  const list = dlg.querySelector('ul')!;

  const pages: Item[] = [
    ['Wave', '', 'g w'],
    ['Search any topic', 'explore/', 'g e'],
    ['Crypto and attention', 'markets/', 'g m'],
    ['Compare trends', 'compare/', 'g c'],
    ['Weekly digest', 'digest/', 'g d'],
    ['the opportunity map', 'map/', 'g o'],
    ['the peak calendar', 'calendar/', 'g p'],
    ['the trend brief', 'brief/', 'g b'],
    ['Landscape', 'landscape/', 'g s'],
    ['Forecast ledger', 'ledger/', 'g l'],
    ['How it works', 'about/', 'g a'],
  ].map(([label, path, hint]) => ({ label: `Go to ${label}`, hint, run: () => void go(BASE + path) }));
  const actions: Item[] = [
    { label: 'Switch theme', hint: 't', run: toggleTheme },
    {
      label: 'Copy link to this page',
      hint: '',
      run: () => void navigator.clipboard?.writeText(location.href),
    },
  ];
  const trends = (r: Row): Item => ({
    label: r.name,
    hint: `${STAGE_LABEL[r.stage]}${r.window ? ` · window ${r.window}` : ''}`,
    run: () => void go(`${BASE}t/${r.id}/`),
  });

  let shown: Item[] = [];
  let sel = 0;
  const draw = () => {
    list.innerHTML = shown
      .map((it, i) => `<li role="option" id="pal-${i}" aria-selected="${i === sel}" data-i="${i}">${esc(it.label)}<small>${esc(it.hint)}</small></li>`)
      .join('');
    input.setAttribute('aria-activedescendant', shown.length ? `pal-${sel}` : '');
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  };
  const filter = () => {
    const q = input.value.trim();
    const pool = [...rows.map(trends), ...pages, ...actions];
    shown = pool
      .map((it) => ({ it, s: fuzzy(q, it.label) }))
      .filter((x): x is { it: Item; s: number } => x.s != null)
      .sort((a, b) => a.s - b.s)
      .slice(0, 40)
      .map((x) => x.it);
    if (q.length >= 2) shown.push({ label: `Search all of Wikipedia for “${q}”`, hint: 'any topic', run: () => void go(`${BASE}explore/?q=${encodeURIComponent(q)}`) });
    sel = 0;
    draw();
  };
  const choose = (i: number) => {
    const it = shown[i];
    if (!it) return;
    dlg.close();
    it.run();
  };

  input.addEventListener('input', filter);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length);
      draw();
    } else if (e.key === 'Enter') choose(sel);
  });
  list.addEventListener('click', (e) => {
    const li = (e.target as Element).closest('li');
    if (li) choose(Number(li.dataset.i));
  });
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close());

  return {
    open() {
      input.value = '';
      filter();
      dlg.showModal();
      input.focus();
    },
  };
}
