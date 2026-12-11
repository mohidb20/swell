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
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', next === 'dark' ? '#22262e' : '#e5eaf2');
  dispatchEvent(new Event('swell-theme'));
}

function syncTheme() {
  themeBtn.textContent = isDark() ? 'Dark' : 'Light';
  themeBtn.setAttribute('aria-pressed', String(!isDark()));
  themeBtn.setAttribute('aria-label', `Theme: ${isDark() ? 'dark' : 'light'}. Switch to ${isDark() ? 'light' : 'dark'}`);
}

let palette: Promise<{ open(): void }> | undefined;
export const openPalette = () => (palette ??= import('./palette.ts').then((m) => m.create())).then((p) => p.open());

const GO: Record<string, string> = { w: '', e: 'explore/', m: 'markets/', l: 'ledger/', s: 'landscape/', a: 'about/', c: 'compare/', d: 'digest/' };

export async function mountShell() {
  syncTheme();
  themeBtn.addEventListener('click', toggleTheme);
  document.getElementById('open-palette')!.addEventListener('click', () => void openPalette());
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.getElementById('kbd-hint')!.textContent = mac ? '⌘ K' : 'Ctrl K';

  const top = document.getElementById('totop')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  addEventListener('scroll', () => (top.hidden = scrollY < 900), { passive: true });
  top.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
    document.getElementById('app')!.focus({ preventScroll: true });
  });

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
  const bad = (['wiki', 'trends', 'hn'] as const).filter((s) => !boot.index.sources[s].ok);
  const label = { wiki: 'Wikipedia', trends: 'Google Trends', hn: 'Hacker News' };
  const live = boot.index.mode === 'live';
  // One calm line when everything works; a source is only named when it is down.
  document.getElementById('ribbon')!.innerHTML = `<div class="page"><span><i class="dot${bad.length ? ' off' : ''}"></i><b>${live ? 'Live data' : 'Demo data'}</b> · ${boot.rows.length} trends · updated ${ago(boot.index.updated)}</span>${bad.length ? `<a href="${BASE}about/#sources">${bad.map((s) => label[s]).join(' and ')} unavailable today</a>` : ''}</div>`;}
