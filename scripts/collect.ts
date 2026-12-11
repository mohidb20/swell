/**
 * Daily collector. Run by .github/workflows/collect.yml; safe to run locally.
 *   1. discover new trends (Wikipedia top views, Google Trends RSS, HN front page)
 *   2. fetch 60 days of each source per trend, merge into the stored history
 *   3. archive today's analysis, score matured forecasts, log new ones
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addTally, tally } from '../src/core/backtest.ts';
import type { Tally } from '../src/core/backtest.ts';
import { analyze, composite, medianScale } from '../src/core/lifecycle.ts';
import { mentions, sameEntity, slug } from '../src/core/resolve.ts';
import { SOURCES } from '../src/core/types.ts';
import type { Chunk, ChunkEntity, Entity, IndexFile, RawSeries, Source } from '../src/core/types.ts';
import { ADULT, CATEGORIES, FILTER, SEED } from './seed.ts';
import type { Verified } from './verify.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public', 'data');
const REGISTRY = join(ROOT, 'data', 'registry.json');
const ARCHIVE = join(ROOT, 'data', 'archive');
const HISTORY = 60;
const KEEP = 120;
const HORIZON = 7;
const MAX_DETECTED = 200;
// shortcut: Google Trends has no official API and throttles hard, so each run refreshes at most this many series, stalest first; upgrade to a paid/official source if complete daily coverage is needed.
const TRENDS_BUDGET = 320;
const UA = 'swell-trend-tracker/0.1 (open-source portfolio project; GitHub Pages)';
const trendsApi = createRequire(import.meta.url)('google-trends-api');

type DayMap = Map<string, number>;
const log = (...a: unknown[]) => console.log('[collect]', ...a);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, k: number) => iso(new Date(Date.parse(s) + k * 864e5));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const compact = (s: string) => s.replaceAll('-', '');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const missing = new Set<string>();
const failures: Record<string, number> = {};

// Wikimedia answers a burst of uncached requests with 429 and a retry-after, and keeps answering 429 while you keep asking.
// So every Wikimedia call goes through one shared schedule: a minimum gap that doubles on a 429 and shrinks on success, and a pause that all workers honour together.
const WIKIMEDIA = /(^|\.)(wikimedia|wikipedia|wikidata)\.org$/;
let wmGap = 300;
let wmNext = 0;
let wmCoolUntil = 0;
let wmStreak = 0;
async function wmTurn(): Promise<void> {
  const at = Math.max(Date.now(), wmNext, wmCoolUntil);
  wmNext = at + wmGap;
  if (at > Date.now()) await sleep(at - Date.now());
}

/** null = gave up. A 404 is remembered in `missing` so only truly absent pages are ever dropped. */
async function http(url: string, tries = 5): Promise<Response | null> {
  const paced = WIKIMEDIA.test(new URL(url).hostname);
  for (let i = 0; i < tries; i++) {
    try {
      if (paced) await wmTurn();
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json, text/xml' }, signal: AbortSignal.timeout(30000) }); // a stalled connection must fail and retry, never hang the whole run
      if (r.ok) {
        if (paced && ++wmStreak >= 20) {
          wmGap = Math.max(150, Math.round(wmGap * 0.9));
          wmStreak = 0;
        }
        return r;
      }
      if (r.status === 404) {
        missing.add(url);
        return null;
      }
      failures[r.status] = (failures[r.status] ?? 0) + 1;
      if (r.status !== 429 && r.status < 500) return null;
      const told = Number(r.headers.get('retry-after'));
      if (r.status === 429 && paced) {
        wmStreak = 0;
        wmGap = Math.min(7000, wmGap * 2); // anonymous clients get about 10 requests a minute
        wmCoolUntil = Math.max(wmCoolUntil, Date.now() + Math.min(told > 0 ? told : 10, 90) * 1000 + Math.random() * 500);
        log(`wikimedia rate limit: pausing all requests ${Math.min(told > 0 ? told : 10, 90)}s, spacing now ${wmGap}ms (${limited + 1} so far)`);
        i--; // a rate limit is not a failure of this request: wait out the shared pause and ask again (bounded below)
        if (++limited > 400) return null;
        continue;
      }
      if (told > 0) {
        await sleep(Math.min(told, 30) * 1000);
        continue;
      }
    } catch (err) {
      failures[String(err).slice(0, 40)] = (failures[String(err).slice(0, 40)] ?? 0) + 1;
    }
    await sleep(1000 * 2 ** i + Math.random() * 400); // jitter: runners share IPs, so do not retry in lockstep
  }
  return null;
}
let limited = 0; // total rate-limit answers this run: a hard stop so a blocked IP ends the run instead of waiting forever

async function getWiki(title: string, start: string, end: string): Promise<DayMap | null> {
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(title)}/daily/${compact(start)}00/${compact(end)}00`;
  const r = await http(url);
  if (!r) return missing.has(url) ? new Map() : null;
  const j = (await r.json()) as { items: { timestamp: string; views: number }[] };
  const m: DayMap = new Map();
  for (const it of j.items) m.set(`${it.timestamp.slice(0, 4)}-${it.timestamp.slice(4, 6)}-${it.timestamp.slice(6, 8)}`, it.views);
  return m;
}

interface Batched {
  days: DayMap;
  redirect: boolean;
}
/**
 * 60 days of views for 50 articles per request (the same numbers as getWiki, checked day by day). Yesterday is often still blank here: see the top-up in main.
 * A title missing from the result was not fetched; an empty DayMap means the page does not exist.
 */
async function getWikiBatch(titles: string[]): Promise<Map<string, Batched>> {
  const out = new Map<string, Batched>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const r = await http(`https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=pageviews|info&pvipdays=${HISTORY}&titles=${encodeURIComponent(batch.join('|'))}`);
    const text = r ? await r.text() : '';
    if (!text.startsWith('{')) continue;
    const q = (JSON.parse(text) as { query?: { normalized?: { from: string; to: string }[]; pages?: { title: string; missing?: boolean; redirect?: boolean; pageviews?: Record<string, number | null> }[] } }).query;
    const norm = new Map((q?.normalized ?? []).map((x) => [x.from, x.to]));
    const pages = new Map((q?.pages ?? []).map((p) => [p.title, p]));
    for (const t of batch) {
      const p = pages.get(norm.get(t) ?? t);
      if (!p || (!p.missing && !p.pageviews)) continue;
      out.set(t, { redirect: !!p.redirect, days: new Map(Object.entries(p.pageviews ?? {}).filter((x): x is [string, number] => x[1] != null)) });
    }
  }
  return out;
}

/** Where each redirect now points (underscored titles). */
async function redirectTargets(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const r = await http(`https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(batch.join('|'))}`);
    const text = r ? await r.text() : '';
    if (!text.startsWith('{')) continue;
    const q = (JSON.parse(text) as { query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] } }).query;
    const norm = new Map((q?.normalized ?? []).map((x) => [x.from, x.to]));
    const redir = new Map((q?.redirects ?? []).map((x) => [x.from, x.to]));
    for (const t of batch) {
      const to = redir.get(norm.get(t) ?? t);
      if (to) out.set(t, to.replaceAll(' ', '_'));
    }
  }
  return out;
}

/** Stories per day mentioning the query. Algolia caps results, so days older than the cap are left unknown. */
async function getHn(query: string, start: string, end: string): Promise<DayMap | null> {
  const counts: DayMap = new Map();
  let oldest = end;
  for (let page = 0; page < 3; page++) {
    const q = new URLSearchParams({
      query,
      tags: 'story',
      numericFilters: `created_at_i>=${Date.parse(start) / 1000},created_at_i<${Date.parse(end) / 1000 + 86400}`,
      hitsPerPage: '1000',
      page: String(page),
    });
    const r = await http(`https://hn.algolia.com/api/v1/search_by_date?${q}`);
    if (!r) return page === 0 ? null : counts;
    const j = (await r.json()) as { hits: { created_at: string }[]; nbPages: number };
    for (const h of j.hits) {
      const d = h.created_at.slice(0, 10);
      counts.set(d, (counts.get(d) ?? 0) + 1);
      if (d < oldest) oldest = d;
    }
    if (page + 1 >= j.nbPages) {
      oldest = start;
      break;
    }
  }
  const out: DayMap = new Map();
  for (let d = oldest; d <= end; d = addDays(d, 1)) out.set(d, counts.get(d) ?? 0);
  return out;
}

/** Google Trends is relative (0-100 within the window). Re-express against the window median so runs stay comparable. */
async function getTrends(keyword: string, start: string, end: string): Promise<DayMap | null | 'blocked'> {
  try {
    const raw = await trendsApi.interestOverTime({
      keyword,
      startTime: new Date(`${start}T00:00:00Z`),
      endTime: new Date(`${addDays(end, 1)}T00:00:00Z`),
      granularTimeResolution: true,
    });
    const rows = (JSON.parse(raw).default.timelineData as { time: string; value: number[]; isPartial?: boolean }[])
      .filter((r) => !r.isPartial)
      .map((r) => [iso(new Date(Number(r.time) * 1000)), r.value[0]] as const)
      .filter(([d]) => d >= start && d <= end);
    if (rows.length < 20 || rows.every(([, v]) => v === 0)) return null;
    const scale = medianScale(rows.map(([, v]) => v));
    return new Map(rows.map(([d, v]) => [d, Math.round((50 * v * 100) / scale) / 100]));
  } catch {
    return 'blocked';
  }
}

/** The article, plus its former title if it was renamed (people still arrive through the redirect). */
const wikiTitles = (e: Entity): string[] => [e.keys.wiki, e.alias].filter((t): t is string => !!t);

async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

const readJson = <T>(p: string, fallback: T): T => (existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : fallback);
const writeJson = (p: string, v: unknown) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(v) + '\n');
};

// ---------- discovery ----------

async function discover(end: string, known: Entity[], limit: number): Promise<Entity[]> {
  // Wikipedia publishes a day's top list some hours after midnight UTC, so an early run falls back to the day before.
  let top: Response | null = null;
  for (const day of [end, addDays(end, -1)]) {
    top = await http(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${day.slice(0, 4)}/${day.slice(5, 7)}/${day.slice(8)}`, 2);
    if (top) break;
  }
  if (!top) return [];
  const wikiTop = ((await top.json()) as { items: { articles: { article: string }[] }[] }).items[0].articles
    .map((a) => a.article)
    .filter((t) => !FILTER.test(t) && !ADULT.test(t) && !t.includes(':'))
    .slice(0, 1000);

  const rss = await http('https://trends.google.com/trending/rss?geo=US');
  const trendNames = rss ? [...(await rss.text()).matchAll(/<title>([^<]+)<\/title>/g)].map((x) => x[1]).slice(1) : [];
  const hn = await http('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=60');
  const hnTitles = hn ? ((await hn.json()) as { hits: { title: string }[] }).hits.map((h) => h.title) : [];

  const fresh = wikiTop
    .map((title, rank) => {
      const name = title.replaceAll('_', ' ');
      const via = [
        trendNames.some((t) => sameEntity(t, name)) && 'trends',
        hnTitles.some((t) => mentions(t, name)) && 'hn',
      ].filter(Boolean) as string[];
      return { title, name, rank, via };
    })
    .filter((c) => !known.some((e) => sameEntity(e.name, c.name) || e.keys.wiki === c.title))
    .sort((a, b) => b.via.length - a.via.length || a.rank - b.rank)
    .slice(0, limit);

  return fresh.map((c) => {
    const plain = c.name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
    return {
      id: slug(c.name),
      name: plain,
      category: 'detected',
      origin: 'detected' as const,
      firstSeen: end,
      keys: { wiki: c.title, hn: plain.includes(' ') ? `"${plain}"` : plain, trends: plain },
      scale: {},
    };
  });
}

// ---------- identity: what each page actually is ----------

interface WikiPage {
  title: string;
  missing?: string;
  description?: string;
  pageprops?: { disambiguation?: string; wikibase_item?: string };
}

/** Asks Wikipedia what each page is. Returns the description and Wikidata id per entity id, and the ids whose page is a disambiguation page. */
async function identify(list: Entity[]): Promise<{ info: Map<string, { desc: string; wd: string }>; ambiguous: Set<string> }> {
  const info = new Map<string, { desc: string; wd: string }>();
  const ambiguous = new Set<string>();
  for (let i = 0; i < list.length; i += 40) {
    const batch = list.slice(i, i + 40);
    const titles = batch.map((e) => e.keys.wiki!.replaceAll('_', ' '));
    const r = await http(`https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=description|pageprops&ppprop=disambiguation|wikibase_item&titles=${encodeURIComponent(titles.join('|'))}`, 3);
    const text = r ? await r.text() : '';
    if (!text.startsWith('{')) continue; // rate limited or down: identify them next run
    const q = (JSON.parse(text) as { query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages?: Record<string, WikiPage> } }).query;
    if (!q?.pages) continue;
    const norm = new Map((q.normalized ?? []).map((x) => [x.from, x.to]));
    const redir = new Map((q.redirects ?? []).map((x) => [x.from, x.to]));
    const byTitle = new Map(Object.values(q.pages).map((p) => [p.title, p]));
    batch.forEach((e, k) => {
      let t = norm.get(titles[k]) ?? titles[k];
      for (let hop = 0; hop < 3 && redir.has(t); hop++) t = redir.get(t)!;
      const p = byTitle.get(t);
      if (!p || p.missing !== undefined) return;
      if (p.pageprops?.disambiguation !== undefined) ambiguous.add(e.id);
      else info.set(e.id, { desc: p.description ?? '', wd: p.pageprops?.wikibase_item ?? '' });
    });
    await sleep(400);
  }
  return { info, ambiguous };
}

/** Adds the verified catalogue (scripts/verify.ts) to the registry. A trend already found automatically is promoted to curated, never duplicated. */
function mergeVerified(registry: Entity[], end: string): number {
  const verified = readJson<Verified[]>(join(ROOT, 'data', 'verified.json'), []);
  const ids = new Set(registry.map((e) => e.id));
  let added = 0;
  for (const v of verified) {
    // exact matches only: a loose name match takes the Indian Premier League for the Premier League
    const have = registry.find((e) => e.keys.wiki === v.wiki || (e.origin === 'curated' && e.name === v.name));
    if (have) {
      if (have.origin === 'detected') Object.assign(have, { origin: 'curated', category: v.category, name: v.name, keys: { ...have.keys, ...v.keys } });
      have.desc ||= v.desc;
      have.wd ||= v.wd;
      continue;
    }
    let id = slug(v.name);
    for (let k = 2; ids.has(id); k++) id = `${slug(v.name)}-${k}`;
    ids.add(id);
    registry.push({ id, name: v.name, category: v.category, origin: 'curated', firstSeen: end, keys: v.keys, scale: {}, desc: v.desc, wd: v.wd });
    added++;
  }
  return added;
}

// ---------- main ----------

async function main() {
  const end = addDays(iso(new Date()), -1);
  const start = addDays(end, -(HISTORY - 1));
  log('window', start, '→', end);

  let registry = readJson<Entity[]>(REGISTRY, []);
  if (!registry.length) {
    registry = SEED.map(([name, category, keys]) => ({
      id: slug(name),
      name,
      category,
      origin: 'curated' as const,
      firstSeen: end,
      keys,
      scale: {},
    }));
    log('seeded registry with', registry.length, 'curated trends');
  }
  log('added', mergeVerified(registry, end), 'verified trends to the registry');
  registry = registry.filter((e) => e.origin === 'curated' || !ADULT.test(e.keys.wiki ?? e.name));
  // fill up to the cap quickly (history is back-filled, so a new trend is useful at once), then only churn a few a day
  const nDetected = registry.filter((e) => e.origin === 'detected').length;
  const fresh = await discover(end, registry, nDetected < MAX_DETECTED ? Math.min(60, MAX_DETECTED - nDetected + 10) : 10);
  log('discovered', fresh.map((e) => e.name).join(', ') || 'nothing new');
  registry.push(...fresh);
  {
    const todo = registry.filter((e) => e.keys.wiki && !e.desc);
    const { info, ambiguous } = await identify(todo);
    for (const e of todo) {
      const i = info.get(e.id);
      if (i) Object.assign(e, i);
    }
    // an auto-detected page that turned out to be a disambiguation page is not a trend; a curated one is a catalogue error, so say so loudly
    for (const id of ambiguous) log('disambiguation page, dropping', id, registry.find((e) => e.id === id)?.origin === 'curated' ? '(CURATED: fix the catalogue)' : '');
    registry = registry.filter((e) => !ambiguous.has(e.id));
    log('identified', info.size, 'of', todo.length, 'pages');
  }

  // previous history, by entity and source
  const prev = new Map<string, Record<Source, DayMap>>();
  for (const c of CATEGORIES) {
    const chunk = readJson<Chunk | null>(join(PUB, 'chunks', `${c.id}.json`), null);
    for (const e of chunk?.entities ?? []) {
      const rec = { wiki: new Map(), trends: new Map(), hn: new Map() } as Record<Source, DayMap>;
      for (const s of SOURCES) e.series[s]?.forEach((v, i) => v != null && rec[s].set(addDays(chunk!.start, i), v));
      prev.set(e.id, rec);
    }
  }

  // fetch fresh windows
  const stats = { wiki: [0, 0], hn: [0, 0], trends: [0, 0] } as Record<Source, [number, number]>;
  const merged = new Map<string, Record<Source, DayMap>>();
  const notFound = new Set<string>();
  const note = (s: Source, ok: boolean) => {
    stats[s][ok ? 0 : 1]++;
  };
  const hist = (id: string) => prev.get(id) ?? ({ wiki: new Map(), trends: new Map(), hn: new Map() } as Record<Source, DayMap>);

  const wikiOk = new Set<string>();
  const views = new Map<string, Batched>();
  for (let round = 0; round < 3; round++) {
    const todo = [...new Set(registry.flatMap(wikiTitles))].filter((t) => !views.has(t));
    if (!todo.length) break;
    log('wikipedia: fetching', todo.length, 'articles');
    (await getWikiBatch(todo)).forEach((v, t) => views.set(t, v));
    // A page that was renamed is now a redirect: its views are split between the old title and the new one, so follow the rename and count both.
    const moved = registry.filter((e) => e.keys.wiki && views.get(e.keys.wiki)?.redirect);
    const target = moved.length ? await redirectTargets(moved.map((e) => e.keys.wiki!)) : new Map<string, string>();
    for (const e of moved) {
      const to = target.get(e.keys.wiki!);
      if (!to) continue;
      if (registry.some((o) => o !== e && o.keys.wiki === to)) {
        log('now redirects to a page already tracked:', e.name, '→', to);
        if (e.origin === 'detected') registry = registry.filter((o) => o !== e);
        else views.get(e.keys.wiki!)!.redirect = false;
        continue;
      }
      log('page renamed:', e.name, e.keys.wiki, '→', to);
      e.alias = e.keys.wiki;
      e.keys.wiki = to;
      delete e.scale.wiki; // frozen on a fraction of the real views, and so is the stored history
      prev.get(e.id)?.wiki.clear();
    }
  }
  for (const e of registry) merged.set(e.id, hist(e.id));
  const wikiTrends = registry.filter((e) => e.keys.wiki);
  for (const e of wikiTrends) {
    const main = views.get(e.keys.wiki!);
    if (!main) continue;
    wikiOk.add(e.id);
    if (!main.days.size) notFound.add(e.id);
    const old = e.alias ? views.get(e.alias)?.days : undefined;
    main.days.forEach((v, d) => merged.get(e.id)!.wiki.set(d, v + (old?.get(d) ?? 0)));
  }
  await pool(registry.filter((e) => e.keys.hn), 4, async (e) => {
    const m = await getHn(e.keys.hn!, start, end);
    note('hn', !!m);
    m?.forEach((v, d) => merged.get(e.id)!.hn.set(d, v));
  });
  // The batch endpoint lags a day behind the per-article one. Ask the slow one for yesterday, the moving trends first.
  // shortcut: 15 minutes of it (about 150 trends at 10 requests a minute); the rest show yesterday tomorrow. Upgrade by registering an API client with Wikimedia.
  const lastDay = existsSync(ARCHIVE) ? readdirSync(ARCHIVE).sort().pop() : undefined;
  const calm = new Set((lastDay ? readJson<{ entities: { id: string; stage: string }[] }>(join(ARCHIVE, lastDay), { entities: [] }).entities : []).filter((x) => x.stage === 'steady').map((x) => x.id));
  const behind = wikiTrends.filter((e) => wikiOk.has(e.id) && !merged.get(e.id)!.wiki.has(end)).sort((a, b) => Number(calm.has(a.id)) - Number(calm.has(b.id)));
  const until = Date.now() + 15 * 60e3;
  let topped = 0;
  let blank = 0;
  for (const e of behind) {
    if (Date.now() > until || (blank >= 5 && !topped)) break; // five blanks in a row at the start: yesterday is not published yet
    const days = await Promise.all(wikiTitles(e).map((t) => getWiki(t, addDays(end, -1), end)));
    const v = days[0]?.get(end);
    if (v == null) blank++;
    else {
      topped++;
      merged.get(e.id)!.wiki.set(end, v + (days[1]?.get(end) ?? 0));
    }
  }
  log('yesterday:', wikiTrends.length - behind.length + topped, 'of', wikiTrends.length, 'trends have it');
  stats.wiki = [wikiOk.size, wikiTrends.length - wikiOk.size];
  let trendsDown = 0;
  const lastTrends = (id: string) => [...merged.get(id)!.trends.keys()].sort().pop() ?? '';
  const queue = registry
    .filter((e) => e.keys.trends)
    .sort((a, b) => lastTrends(a.id).localeCompare(lastTrends(b.id)) || Number(a.origin === 'detected') - Number(b.origin === 'detected'))
    .slice(0, TRENDS_BUDGET);
  for (const e of queue) {
    if (trendsDown >= 4) continue;
    let m = await getTrends(e.keys.trends!, start, end);
    // Google answers a throttled call with an HTML page; one slow retry usually gets through.
    for (let again = 1; m === 'blocked' && again <= 2; again++) {
      await sleep(2500 * again + Math.random() * 1000);
      m = await getTrends(e.keys.trends!, start, end);
    }
    if (m === 'blocked') {
      trendsDown++; // four blocks in a row = rate-limited: stop and keep yesterday's values
      note('trends', false);
    } else {
      trendsDown = 0;
      note('trends', !!m);
      m?.forEach((v, d) => merged.get(e.id)!.trends.set(d, v));
    }
    await sleep(900);
  }

  // drop curated entities whose Wikipedia page cannot be found; freeze scales for new ones
  const keep: Entity[] = [];
  for (const e of registry) {
    const rec = merged.get(e.id)!;
    if (notFound.has(e.id) && !prev.has(e.id)) {
      log('dropping (Wikipedia page not found)', e.name);
      continue;
    }
    const window = (m: DayMap) => [...m].filter(([d]) => d >= start).map(([, v]) => v);
    for (const s of SOURCES) {
      if (!e.scale[s] && rec[s].size) e.scale[s] = s === 'trends' ? 50 : medianScale(window(rec[s]));
    }
    keep.push(e);
  }
  // cap detected trends: oldest leave first
  const detected = keep.filter((e) => e.origin === 'detected').sort((a, b) => a.firstSeen.localeCompare(b.firstSeen));
  const evict = new Set(detected.slice(0, Math.max(0, detected.length - MAX_DETECTED)).map((e) => e.id));
  registry = keep.filter((e) => !evict.has(e.id));
  writeJson(REGISTRY, registry);

  // serialise chunks on a shared daily grid
  let first = end;
  for (const e of registry) for (const s of SOURCES) for (const d of merged.get(e.id)![s].keys()) if (d < first) first = d;
  const gridStart = first < addDays(end, -(KEEP - 1)) ? addDays(end, -(KEEP - 1)) : first;
  const n = daysBetween(gridStart, end) + 1;
  const chunks = new Map<string, ChunkEntity[]>();
  for (const e of registry) {
    const rec = merged.get(e.id)!;
    const series: RawSeries = {};
    for (const s of SOURCES) {
      if (!rec[s].size) continue;
      series[s] = Array.from({ length: n }, (_, i) => rec[s].get(addDays(gridStart, i)) ?? null);
    }
    if (!series.wiki) continue; // transient fetch failure on a new trend: retried next run
    chunks.set(e.category, [...(chunks.get(e.category) ?? []), { ...e, series }]);
  }
  for (const c of CATEGORIES) {
    const entities = chunks.get(c.id) ?? [];
    writeJson(join(PUB, 'chunks', `${c.id}.json`), { category: c.id, start: gridStart, n, entities } satisfies Chunk);
  }

  // archive + ledger
  const all = [...chunks.values()].flat();
  const analyses = all.map((e) => analyze(e, n));
  writeJson(join(ARCHIVE, `${end}.json`), {
    date: end,
    entities: analyses.map((a) => ({
      id: a.id,
      stage: a.stage,
      phase: +a.phase.toFixed(3),
      window: a.window,
      level: +a.level.toFixed(3),
      daysToPeak: a.daysToPeak?.mid ?? null,
    })),
  });

  type Rec = {
    key: string;
    id: string;
    madeAt: string;
    origin: string;
    target: string;
    stage: string;
    mid: number;
    low: number;
    high: number;
    naive: number;
    status: 'pending' | 'scored' | 'void';
    actual?: number;
    scoredAt?: string;
  };
  const ledger = readJson<{ horizon: number; past?: Record<string, Tally>; forecasts: Rec[] }>(join(PUB, 'ledger.json'), { horizon: HORIZON, forecasts: [] });
  const byId = new Map(all.map((e) => [e.id, composite(e, n)]));
  for (const f of ledger.forecasts) {
    if (f.status !== 'pending' || f.target > end) continue;
    const idx = byId.get(f.id);
    const actual = idx?.[daysBetween(gridStart, f.target)];
    if (actual != null) Object.assign(f, { status: 'scored', actual: +actual.toFixed(4), scoredAt: new Date().toISOString() });
    else if (daysBetween(f.target, end) > 5) f.status = 'void';
  }
  // Every visitor downloads this file, so a forecast settled over a week ago is folded into its day's totals. The full record stays in the git history.
  const cut = addDays(end, -7);
  const past = (ledger.past ??= {});
  for (const f of ledger.forecasts) if (f.target < cut && f.status === 'scored') past[f.target] = addTally(past[f.target], tally([{ ...f, actual: f.actual! }]));
  ledger.forecasts = ledger.forecasts.filter((f) => f.target >= cut || f.status === 'pending');
  const have = new Set(ledger.forecasts.map((f) => f.key));
  for (const a of analyses) {
    const key = `${a.id}@${end}`;
    if (have.has(key)) continue;
    const r = (x: number) => +x.toFixed(4);
    ledger.forecasts.push({
      key,
      id: a.id,
      madeAt: new Date().toISOString(),
      origin: end,
      target: addDays(end, HORIZON),
      stage: a.stage,
      mid: r(a.forecast.mid[HORIZON - 1]),
      low: r(a.forecast.low[HORIZON - 1]),
      high: r(a.forecast.high[HORIZON - 1]),
      naive: r(a.forecast.naive),
      status: 'pending',
    });
  }
  writeJson(join(PUB, 'ledger.json'), ledger);

  const ratio = (s: Source) => stats[s][0] / Math.max(1, stats[s][0] + stats[s][1]);
  const src = (s: Source, label: string) => ({
    ok: ratio(s) >= 0.6,
    note: `${label}: ${stats[s][0]} of ${stats[s][0] + stats[s][1]} trends fetched on the last run`,
  });
  const index: IndexFile = {
    updated: new Date().toISOString(),
    mode: 'live',
    sources: { wiki: src('wiki', 'Wikipedia pageviews'), trends: src('trends', 'Google Trends (unofficial endpoint)'), hn: src('hn', 'Hacker News stories') },
    categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label, count: chunks.get(c.id)?.length ?? 0 })),
    entities: all.map((e) => ({ id: e.id, name: e.name, category: e.category, origin: e.origin })),
  };
  writeJson(join(PUB, 'index.json'), index);
  if (Object.keys(failures).length) log('http failures', JSON.stringify(failures));
  log('done', all.length, 'trends,', ledger.forecasts.length, 'forecasts in ledger,', readdirSync(ARCHIVE).length, 'archive days');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
