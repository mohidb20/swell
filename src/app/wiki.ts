/** Browser-side Wikipedia lookups. All of these endpoints allow cross-origin reads and need no key. */
import { BASE } from './engine.ts';
import { iso, parseViews } from '../core/explore.ts';
import type { Past } from '../core/release.ts';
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
  /** Wikidata item, e.g. Q42: where the type and release date come from. */
  item?: string;
  /** Display title, with spaces. */
  title: string;
  /** Page key, with underscores: what the pageviews API wants. */
  key: string;
  description: string;
  type: string;
}

/** Follows redirects, so "NYC" and "New York City" resolve to the same article. */
export async function summary(q: string): Promise<Summary | null> {
  const j = await json<{ titles: { canonical: string; normalized: string }; description?: string; type: string; wikibase_item?: string }>(`${WIKI}/api/rest_v1/page/summary/${slug(q)}`);
  return j && { item: j.wikibase_item, title: j.titles.normalized, key: j.titles.canonical, description: j.description ?? '', type: j.type };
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

export interface Entity {
  /** Wikidata "instance of" ids. */
  kinds: string[];
  times: { time: string; precision: number }[];
  /** Wikipedia language editions: a rough measure of global reach. */
  links: number;
}

export async function entity(id: string): Promise<Entity | null> {
  const j = await json<{ entities: Record<string, { claims?: Record<string, { mainsnak: { datavalue?: { value: never } } }[]>; sitelinks?: Record<string, unknown> }> }>(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${id}&props=claims|sitelinks&format=json&origin=*`,
  );
  const e = j?.entities[id];
  if (!e) return null;
  const vals = (p: string): Record<string, unknown>[] => (e.claims?.[p] ?? []).flatMap((c) => c.mainsnak.datavalue?.value ?? []) as Record<string, unknown>[];
  return {
    kinds: vals('P31').map((v) => String(v.id)),
    times: vals('P577') as unknown as Entity['times'],
    links: Object.keys(e.sitelinks ?? {}).filter((k) => /wiki$/.test(k) && k !== 'commonswiki').length,
  };
}

/** Daily user views of one article in one language edition, between two ISO dates. */
export async function viewsRange(key: string, from: string, to: string, lang = 'en'): Promise<Hist | null> {
  const j = await json<{ items: { timestamp: string; views: number }[] }>(`${METRICS}/per-article/${lang}.wikipedia/all-access/user/${slug(key)}/daily/${from.replaceAll('-', '')}/${to.replaceAll('-', '')}`);
  return j ? parseViews(j.items) : null;
}

export async function languages(title: string): Promise<{ lang: string; title: string }[]> {
  const j = await json<{ query: { pages: Record<string, { langlinks?: { lang: string; '*': string }[] }> } }>(`${WIKI}/w/api.php?action=query&prop=langlinks&titles=${encodeURIComponent(title)}&lllimit=500&format=json&origin=*`);
  return Object.values(j?.query.pages ?? {})[0]?.langlinks?.map((l) => ({ lang: l.lang, title: l['*'] })) ?? [];
}

/** Share of worldwide news (GDELT) mentioning the phrase, per day for three months. GDELT allows one request per 5 seconds. */
export async function news(phrase: string): Promise<{ x: number; y: number }[] | null> {
  // A rate-limited answer carries no CORS header, so the browser reports it as a failed fetch.
  const r = await fetch(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`"${phrase}"`)}&mode=timelinevol&timespan=3months&format=json`).catch(() => {
    throw new Error('the news service is busy, try again in a few seconds');
  });
  const body = (await r.text()).trim();
  if (!body.startsWith('{')) throw new Error('the news service is busy, try again in a few seconds');
  const data = (JSON.parse(body) as { timeline?: { data: { date: string; value: number }[] }[] }).timeline?.[0]?.data;
  if (!data?.length) return null;
  return data.map((p) => ({ x: Date.parse(p.date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z')), y: p.value }));
}

type Releases = Partial<Record<'film' | 'game' | 'album', Past[]>>;
let releases: Promise<Releases> | undefined;
/** Past releases by kind, built weekly by the collector. */
export const catalog = () => (releases ??= fetch(`${BASE}data/releases.json`).then((r): Promise<Releases> => (r.ok ? r.json() : Promise.resolve({}))));

export interface Extra {
  q: { q: string; v: number }[];
  r: { q: string; v: string }[];
  g: { c: string; v: number }[];
}
export interface Trending {
  t: string;
  v: string;
  n?: string;
}
export interface Extras {
  updated: string;
  trending: Record<string, Trending[]>;
  byId: Record<string, Extra>;
}
export interface Regions {
  updated: string;
  days: number;
  byId: Record<string, [string, number][]>;
}
let regionsP: Promise<Regions | null> | undefined;
/** Wikipedia views per language edition for each tracked trend, from the weekly collector. */
export const regions = () => (regionsP ??= fetch(`${BASE}data/regions.json`).then((r) => (r.ok ? (r.json() as Promise<Regions>) : null)).catch(() => null));
let extrasP: Promise<Extras | null> | undefined;
/** Google Trends extras from the daily collector: related searches, countries, and what is trending now. */
export const extras = () => (extrasP ??= fetch(`${BASE}data/extras.json`).then((r) => (r.ok ? (r.json() as Promise<Extras>) : null)).catch(() => null));
