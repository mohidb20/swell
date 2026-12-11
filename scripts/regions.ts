/**
 * Where each tracked trend's attention comes from, by Wikipedia language edition. A few trends are refreshed each day.
 * It is a proxy: a language is not a country (Spanish covers Spain and Mexico, English covers many), so the page says "language edition".
 * Titles in other languages come from Wikidata, so each edition is asked about its own article, not a translated guess.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Entity } from '../src/core/types.ts';
import { pageviews } from './pageviews.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'regions.json');
const UA = 'swell-trend-tracker/0.1 (open-source portfolio project; GitHub Pages)';
const LANGS = ['en', 'es', 'de', 'fr', 'pt', 'ja', 'ru', 'it', 'zh', 'ar', 'id'] as const;
const DAYS = 28;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface File {
  updated: string;
  days: number;
  langs: readonly string[];
  /** trend id -> [language, views over the window] for the editions that have an article, biggest first. */
  byId: Record<string, [string, number][]>;
}
const prev: File | null = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;

// One shared schedule for every Wikimedia call: a minimum gap that doubles on a 429 and shrinks on success, and a pause all requests honour.
let gap = 300;
let next = 0;
let coolUntil = 0;
let streak = 0;
async function json<T>(url: string): Promise<T | null> {
  for (let i = 0; i < 8; i++) {
    const at = Math.max(Date.now(), next, coolUntil);
    next = at + gap;
    if (at > Date.now()) await sleep(at - Date.now());
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
      if (r.ok) {
        const t = await r.text();
        if (t.startsWith('{')) {
          if (++streak >= 20) (gap = Math.max(150, Math.round(gap * 0.9))), (streak = 0);
          return JSON.parse(t) as T;
        }
      } else if (r.status === 404) return null;
      else if (r.status === 429) {
        streak = 0;
        gap = Math.min(7000, gap * 2); // anonymous clients get about 10 requests a minute
        coolUntil = Math.max(coolUntil, Date.now() + Math.min(90, Number(r.headers.get('retry-after')) || 10) * 1000);
        console.log(`[regions] rate limited, pausing, spacing now ${gap}ms`);
        i--;
        continue;
      }
    } catch {
      /* retry */
    }
    await sleep(2000 * 2 ** i);
  }
  return null;
}

const registry: Entity[] = JSON.parse(readFileSync(join(ROOT, 'data', 'registry.json'), 'utf8'));
// shortcut: 120 trends a day, stalest first (about 10 days for a full turn), because anonymous clients get about 10 requests a minute. Upgrade by registering an API client with Wikimedia.
const age = new Map(Object.keys(prev?.byId ?? {}).map((id, i) => [id, i]));
const withWd = registry
  .filter((e) => e.wd && e.keys.wiki)
  .sort((a, b) => (age.get(a.id) ?? -1) - (age.get(b.id) ?? -1))
  .slice(0, 120);

// 1. article titles per language, 50 Wikidata items per request
const titles = new Map<string, Record<string, string>>();
for (let i = 0; i < withWd.length; i += 50) {
  const batch = withWd.slice(i, i + 50);
  const sites = LANGS.map((l) => `${l}wiki`).join('|');
  const j = await json<{ entities?: Record<string, { sitelinks?: Record<string, { title: string }> }> }>(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&sitefilter=${sites}&ids=${batch.map((e) => e.wd).join('|')}`,
  );
  for (const e of batch) {
    const links = j?.entities?.[e.wd!]?.sitelinks;
    if (links) titles.set(e.id, Object.fromEntries(LANGS.flatMap((l) => (links[`${l}wiki`] ? [[l, links[`${l}wiki`].title]] : []))));
  }
}
console.log('[regions] titles for', titles.size, 'of', withWd.length, 'trends');

// 2. views per edition. A trend that fails in any edition keeps its old numbers rather than a partial split.
const byId: File['byId'] = { ...(prev?.byId ?? {}) };
const rows = new Map<string, [string, number][]>([...titles.keys()].map((id) => [id, []]));
const failed = new Set<string>();
for (const lang of LANGS) {
  const list = [...titles].flatMap(([id, t]) => (t[lang] ? [{ id, title: t[lang] }] : []));
  const got = await pageviews(lang, list.map((x) => x.title), DAYS, json);
  for (const { id, title } of list) {
    const views = Object.values(got.get(title)?.pageviews ?? {}).filter((v) => v != null);
    if (views.length) rows.get(id)!.push([lang, views.reduce((s, v) => s + v, 0)]);
    else failed.add(id);
  }
  console.log('[regions]', lang, list.length, 'articles');
}
for (const [id, r] of rows) {
  if (!r.length || failed.has(id)) continue;
  delete byId[id]; // to the end of the file: its order is the order of staleness
  byId[id] = r.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
}
for (const id of Object.keys(byId)) if (!registry.some((e) => e.id === id)) delete byId[id];
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), days: DAYS, langs: LANGS, byId } satisfies File) + '\n');
console.log('[regions] wrote', Object.keys(byId).length, 'trends');
