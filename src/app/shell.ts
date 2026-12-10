import { BASE, load } from './engine.ts';
import { ago } from './format.ts';
import { go } from './router.ts';

const html = document.documentElement;
const themeBtn = document.getElementById('theme') as HTMLButtonElement;

const isDark = () => (html.dataset.theme ? html.dataset.theme === 'dark' : !matchMedia('(prefers-color-scheme: light)').matches);

export function toggleTheme() {
  const next = isDark() ? 'light' : 'dark';
  html.dataset.theme = next;
  try {
    localStorage.setItem('swell-theme', next);
  } catch {
    /* private mode: the choice just will not persist */
  }
  syncTheme();
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', next === 'dark' ? '#061218' : '#f3efe6');
  dispatchEvent(new Event('swell-theme'));
}

function syncTheme() {
  themeBtn.textContent = isDark() ? 'Dark' : 'Light';
  themeBtn.setAttribute('aria-pressed', String(!isDark()));
  themeBtn.setAttribute('aria-label', `Theme: ${isDark() ? 'dark' : 'light'}. Switch to ${isDark() ? 'light' : 'dark'}`);
}

let palette: Promise<{ open(): void }> | undefined;
export const openPalette = () => (palette ??= import('./palette.ts').then((m) => m.create())).then((p) => p.open());

const GO: Record<string, string> = { w: '', l: 'ledger/', s: 'landscape/', a: 'about/', c: 'compare/', d: 'digest/' };

export async function mountShell() {
  syncTheme();
  themeBtn.addEventListener('click', toggleTheme);
  document.getElementById('open-palette')!.addEventListener('click', () => void openPalette());
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.getElementById('kbd-hint')!.textContent = mac ? '⌘ K' : 'Ctrl K';

  let chord = 0;
  addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    const typing = t.matches('input, textarea, [contenteditable]');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      return void openPalette();
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      return void openPalette();
    }
    if (e.key === 't') return toggleTheme();
    if (e.key === 'g') {
      chord = performance.now();
      return;
    }
    if (performance.now() - chord < 900 && e.key in GO) {
      chord = 0;
      void go(BASE + GO[e.key]);
    }
  });

  const boot = await load();
  const off = Object.values(boot.index.sources).filter((s) => !s.ok).length;
  const dots = (['wiki', 'trends', 'hn'] as const)
    .map((s) => {
      const label = { wiki: 'Wikipedia', trends: 'Google Trends', hn: 'Hacker News' }[s];
      const ok = boot.index.sources[s].ok;
      return `<span title="${boot.index.sources[s].note}"><i class="dot${ok ? '' : ' off'}"></i>${label} ${ok ? 'live' : 'unavailable'}</span>`;
    })
    .join('');
  document.getElementById('ribbon')!.innerHTML = `<div class="page"><span><b>${boot.index.mode === 'live' ? 'Real data' : 'Demo data'}</b>, ${boot.rows.length} trends, ${boot.n} days of history</span>${dots}<span>Updated ${ago(boot.index.updated)}</span>${off ? '<a href="' + BASE + 'about/#sources">Why a source can be unavailable</a>' : ''}</div>`;
}
