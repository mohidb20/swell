/** Extra Google Trends data for tracked trends (related searches, where they are searched) and what is trending right now. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Entity } from '../src/core/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'extras.json');
const REGISTRY = join(ROOT, 'data', 'registry.json');
const UA = 'swell-trend-tracker/0.1 (open-source portfolio project; GitHub Pages)';
const trendsApi = createRequire(import.meta.url)('google-trends-api');
const GEOS = ['US', 'GB', 'CA', 'AU', 'IN'];
// shortcut: two Google calls per trend and Google throttles hard, so each run refreshes this many, stalest first; raise it if Google ever allows more.
const BUDGET = 150;
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

interface Extra {
  /** Top related searches. */
  q: { q: string; v: number }[];
  /** Fastest-rising related searches, with Google's own "+3,700%" wording. */
  r: { q: string; v: string }[];
  /** Countries searching most, relative to the top one (100). */
  g: { c: string; v: number }[];
}
interface Trending {
  t: string;
  /** Approximate searches, as Google words it ("2000+"). */
  v: string;
  /** Lead headline and its outlet, when Google lists one. */
  n?: string;
}
interface File {
  updated: string;
  trending: Record<string, Trending[]>;
  byId: Record<string, Extra>;
}

const prev: File = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { updated: '', trending: {}, byId: {} };
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const tag = (s: string, name: string) => decode(new RegExp(`<${name}>([^<]*)</${name}>`).exec(s)?.[1] ?? '');

async function trending(geo: string): Promise<Trending[] | null> {
  try {
    const r = await fetch(`https://trends.google.com/trending/rss?geo=${geo}`, { headers: { 'user-agent': UA } });
    if (!r.ok) return null;
    const items = (await r.text()).split('<item>').slice(1);
    return items.slice(0, 20).map((it) => {
      const head = tag(it, 'ht:news_item_title');
      const src = tag(it, 'ht:news_item_source');
      return { t: tag(it, 'title'), v: tag(it, 'ht:approx_traffic'), ...(head ? { n: src ? `${head} (${src})` : head } : {}) };
    });
  } catch {
    return null;
  }
}

async function main() {
  const out: File = { updated: new Date().toISOString(), trending: { ...prev.trending }, byId: { ...prev.byId } };
  for (const geo of GEOS) {
    const t = await trending(geo);
    if (t?.length) out.trending[geo] = t;
  }
  console.log('[extras] trending', Object.entries(out.trending).map(([g, t]) => `${g}:${t.length}`).join(' '));

  const registry: Entity[] = existsSync(REGISTRY) ? JSON.parse(readFileSync(REGISTRY, 'utf8')) : [];
  const startTime = new Date(Date.now() - 30 * 864e5);
  let blocked = 0;
  let done = 0;
  // a refreshed id is moved to the end of byId, so the order of the file is the order of staleness
  const age = new Map(Object.keys(out.byId).map((id, i) => [id, i]));
  const queue = registry.filter((x) => x.origin === 'curated' && x.keys.trends).sort((a, b) => (age.get(a.id) ?? -1) - (age.get(b.id) ?? -1));
  for (const e of queue.slice(0, BUDGET)) {
    if (blocked >= 3) break; // rate-limited: keep yesterday's values for the rest
    try {
      const keyword = e.keys.trends!;
      const rq = JSON.parse(await trendsApi.relatedQueries({ keyword, startTime })).default.rankedList as { rankedKeyword: { query: string; value: number; formattedValue: string }[] }[];
      await sleep(900);
      const geo = JSON.parse(await trendsApi.interestByRegion({ keyword, startTime, resolution: 'COUNTRY' })).default.geoMapData as { geoName: string; value: number[] }[];
      delete out.byId[e.id];
      out.byId[e.id] = {
        q: (rq[0]?.rankedKeyword ?? []).slice(0, 6).map((k) => ({ q: k.query, v: k.value })),
        r: (rq[1]?.rankedKeyword ?? []).slice(0, 6).map((k) => ({ q: k.query, v: k.formattedValue })),
        g: geo.filter((x) => x.value[0] > 0).sort((a, b) => b.value[0] - a.value[0]).slice(0, 8).map((x) => ({ c: x.geoName, v: x.value[0] })),
      };
      blocked = 0;
      done++;
    } catch (err) {
      if (blocked === 0) console.log('[extras] first failure:', e.name, String(err).slice(0, 120));
      blocked++; // Google answers a throttled call with an HTML page, which does not parse
      await sleep(45000 * blocked); // the daily series were fetched just before this, so give the limit time to clear
    }
    await sleep(900);
  }
  const ids = new Set(registry.map((e) => e.id));
  for (const id of Object.keys(out.byId)) if (!ids.has(id)) delete out.byId[id];
  console.log('[extras] refreshed', done, 'of', registry.filter((x) => x.origin === 'curated').length, blocked >= 3 ? '(stopped: rate-limited)' : '');
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out) + '\n');
}
void main();
