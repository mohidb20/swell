/** Browser-side Wikipedia lookups. All of these endpoints allow cross-origin reads and need no key. */
import { iso, parseViews } from '../core/explore.ts';
import type { Hist } from '../core/explore.ts';

const WIKI = 'https://en.wikipedia.org';
const METRICS = 'https://wikimedia.org/api/rest_v1/metrics/pageviews';
const slug = (t: string) => encodeURIComponent(t.replaceAll(' ', '_'));
const ymd = (ms: number) => iso(ms).replaceAll('-', '');

async function json<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  const r = await fetch(url, { signal });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Wikipedia answered ${r.status}`);
  return r.json() as Promise<T>;
}

export async function suggest(q: string, signal?: AbortSignal): Promise<string[]> {
  const j = await json<[string, string[]]>(`${WIKI}/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=8&namespace=0&format=json&origin=*`, signal);
  return j?.[1] ?? [];
}

export interface Summary {
  /** Display title, with spaces. */
  title: string;
  /** Page key, with underscores: what the pageviews API wants. */
  key: string;
  description: string;
  type: string;
}

/** Follows redirects, so "NYC" and "New York City" resolve to the same article. */
export async function summary(q: string): Promise<Summary | null> {
  const j = await json<{ titles: { canonical: string; normalized: string }; description?: string; type: string }>(`${WIKI}/api/rest_v1/page/summary/${slug(q)}`);
  return j && { title: j.titles.normalized, key: j.titles.canonical, description: j.description ?? '', type: j.type };
}

const cache = new Map<string, Promise<Hist | null>>();
/** Daily user pageviews since July 2015, the start of the API's record. */
export function history(key: string): Promise<Hist | null> {
  let p = cache.get(key);
  if (!p) {
    p = json<{ items: { timestamp: string; views: number }[] }>(`${METRICS}/per-article/en.wikipedia/all-access/user/${slug(key)}/daily/20150701/${ymd(Date.now())}`).then((j) => (j ? parseViews(j.items) : null));
    p.catch(() => cache.delete(key)); // a failed lookup should be retryable
    cache.set(key, p);
  }
  return p;
}

/** Most viewed articles on the latest day the API has, without the site's own pages. */
export async function topArticles(limit = 12): Promise<string[]> {
  for (const back of [1, 2]) {
    const d = iso(Date.now() - back * 864e5).split('-');
    const j = await json<{ items: { articles: { article: string }[] }[] }>(`${METRICS}/top/en.wikipedia/all-access/${d[0]}/${d[1]}/${d[2]}`);
    const list = j?.items[0]?.articles.map((a) => a.article).filter((a) => !a.includes(':') && a !== 'Main_Page' && a !== '-');
    if (list?.length) return list.slice(0, limit).map((a) => a.replaceAll('_', ' '));
  }
  return [];
}
