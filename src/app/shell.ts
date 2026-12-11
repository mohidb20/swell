import { BASE, load } from './engine.ts';
import { ago } from './format.ts';
import { go } from './router.ts';

const html = document.documentElement;
const themeBtn = document.getElementById('theme') as HTMLButtonElement;

// light is the default look; dark only when the visitor has picked it
const isDark = () => html.dataset.theme === 'dark';

export function toggleTheme() {
  const next = isDark() ? 'light' : 'dark';
  if (next === 'dark') html.dataset.theme = 'dark';
  else delete html.dataset.theme;
  try {
    localStorage.setItem('swell-theme', next);
  } catch {
    /* private mode: the choice just will not persist */
  }
  syncTheme();
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', next === 'dark' ? '#000000' : '#f5f5f7');
  dispatchEvent(new Event('swell-theme'));
}

function syncTheme() {
  themeBtn.dataset.mode = isDark() ? 'dark' : 'light';
  themeBtn.setAttribute('aria-label', `Theme: ${isDark() ? 'dark' : 'light'}. Switch to ${isDark() ? 'light' : 'dark'}`);
}

let palette: Promise<{ open(): void }> | undefined;
export const openPalette = () => (palette ??= import('./palette.ts').then((m) => m.create())).then((p) => p.open());

const GO: Record<string, string> = { w: '', e: 'explore/', m: 'markets/', l: 'ledger/', s: 'landscape/', o: 'map/', p: 'calendar/', b: 'brief/', a: 'about/', c: 'compare/', d: 'digest/' };

export async function mountShell() {
  syncTheme();
  themeBtn.addEventListener('click', toggleTheme);
  document.getElementById('open-palette')!.addEventListener('click', () => void openPalette());
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.getElementById('kbd-hint')!.textContent = mac ? 'Command K' : 'Control K';

  const top = document.getElementById('totop')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  addEventListener('scroll', () => (top.hidden = scrollY < 900), { passive: true });
  top.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
    document.getElementById('app')!.focus({ preventScroll: true });
  });

  // the "More" menus close on a click elsewhere, on Escape, and when you navigate
  const menus = () => document.querySelectorAll<HTMLDetailsElement>('details.more[open]');
  addEventListener('click', (e) => menus().forEach((d) => d.contains(e.target as Node) && !(e.target as Element).closest('a') ? 0 : d.removeAttribute('open')));
  addEventListener('keydown', (e) => e.key === 'Escape' && menus().forEach((d) => (d.removeAttribute('open'), d.querySelector('summary')?.focus())));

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
  document.getElementById('ribbon')!.innerHTML = `<span><i class="dot${bad.length ? ' off' : ''}"></i><b>${live ? 'Live data' : 'Demo data'}</b> · ${boot.rows.length} trends · updated ${ago(boot.index.updated)}</span>${bad.length ? ` <a href="${BASE}about/#sources">${bad.map((s) => label[s]).join(' and ')} unavailable today</a>` : ''}`;
}
