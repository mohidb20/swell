import { BASE } from './engine.ts';
import { announce } from './format.ts';

export interface View {
  title: string;
  dispose?: () => void;
}
type Loader = () => Promise<{ default: (root: HTMLElement, params: Record<string, string>) => Promise<View> }>;

const routes: [RegExp, string, Loader][] = [
  [/^$/, 'wave', () => import('../views/wave.ts')],
  [/^t\/([^/]+)\/?$/, 'detail', () => import('../views/detail.ts')],
  [/^explore\/?$/, 'explore', () => import('../views/explore.ts')],
  [/^markets\/?$/, 'markets', () => import('../views/markets.ts')],
  [/^ledger\/?$/, 'ledger', () => import('../views/ledger.ts')],
  [/^calendar\/?$/, 'calendar', () => import('../views/calendar.ts')],
  [/^brief\/?$/, 'brief', () => import('../views/brief.ts')],
  [/^map\/?$/, 'map', () => import('../views/map.ts')],
  [/^landscape\/?$/, 'landscape', () => import('../views/landscape.ts')],
  [/^compare\/?$/, 'compare', () => import('../views/compare.ts')],
  [/^digest\/?$/, 'digest', () => import('../views/digest.ts')],
  [/^about\/?$/, 'about', () => import('../views/about.ts')],
];

const root = document.getElementById('app')!;
let current: View | undefined;
let token = 0;

const pathOf = (url: URL) => decodeURIComponent(url.pathname.slice(BASE.length));

function match(path: string) {
  for (const [re, name, load] of routes) {
    const m = re.exec(path);
    if (m) return { name, load, params: { id: m[1] ?? '' } };
  }
  return { name: 'wave', load: routes[0][2], params: { id: '' }, missing: true };
}

async function render(url: URL) {
  const mine = ++token;
  const r = match(pathOf(url));
  const mod = await r.load();
  current?.dispose?.();
  current = undefined;
  root.replaceChildren();
  const view = await mod.default(root, r.params);
  if (mine !== token) return view.dispose?.();
  current = view;
  document.title = view.title;
  document.documentElement.classList.add('ready');
  document.querySelectorAll<HTMLAnchorElement>('[data-nav]').forEach((a) => {
    if (a.dataset.nav === r.name || (r.name === 'detail' && a.dataset.nav === 'wave')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

export async function go(href: string, opts: { replace?: boolean } = {}) {
  const url = new URL(href, location.href);
  if (url.href === location.href) return;
  const run = async () => {
    history[opts.replace ? 'replaceState' : 'pushState'](null, '', url);
    await render(url);
  };
  scrollTo(0, 0);
  if ('startViewTransition' in document) await (document as Document & { startViewTransition(cb: () => Promise<void>): { updateCallbackDone: Promise<void> } }).startViewTransition(run).updateCallbackDone;
  else await run();
  const h = root.querySelector<HTMLElement>('h1');
  h?.setAttribute('tabindex', '-1');
  h?.focus({ preventScroll: true });
  announce(document.title);
}

export function start() {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target || a.hasAttribute('download') || a.origin !== location.origin || !a.pathname.startsWith(BASE)) return;
    e.preventDefault();
    void go(a.href);
  });
  const warm = (e: Event) => {
    const a = (e.target as Element).closest?.('a');
    if (a && a.origin === location.origin && a.pathname.startsWith(BASE)) void match(pathOf(new URL(a.href))).load();
  };
  document.addEventListener('pointerover', warm, { passive: true });
  document.addEventListener('focusin', warm);
  addEventListener('popstate', () => {
    const run = () => render(new URL(location.href));
    if ('startViewTransition' in document) (document as Document & { startViewTransition(cb: () => Promise<void>): unknown }).startViewTransition(run);
    else void run();
  });
  return render(new URL(location.href));
}
