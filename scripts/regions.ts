/**
 * Where each tracked trend's attention comes from, by Wikipedia language edition. Refreshed weekly.
 * It is a proxy: a language is not a country (Spanish covers Spain and Mexico, English covers many), so the page says "language edition".
 * Titles in other languages come from Wikidata, so each edition is asked about its own article, not a translated guess.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Entity } from '../src/core/types.ts';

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
if (prev && Date.now() - Date.parse(prev.updated) < 6 * 864e5 && process.argv[2] !== '--force') {
  console.log('[regions] fresh enough, skipping');
  process.exit(0);
}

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
        gap = Math.min(2000, gap * 2);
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
// shortcut: the 250 most-viewed trends only (about 2,750 requests); the full registry is ~10k requests, too slow on shared runner IPs. Raise when Wikimedia limits allow.
const median = new Map((JSON.parse(readFileSync(join(ROOT, 'data', 'verified.json'), 'utf8')) as { name: string; median: number }[]).map((v) => [v.name, v.median]));
const withWd = registry
  .filter((e) => e.wd && e.keys.wiki)
  .sort((a, b) => (median.get(b.name) ?? 0) - (median.get(a.name) ?? 0))
  .slice(0, 250);
const end = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const start = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 10);
const stamp = (d: string) => `${d.replaceAll('-', '')}00`;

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

// 2. views per edition. A trend that fails keeps last week's numbers rather than disappearing.
const byId: File['byId'] = { ...(prev?.byId ?? {}) };
let done = 0;
for (const e of withWd) {
  const t = titles.get(e.id);
  if (!t) continue;
  const rows: [string, number][] = [];
  for (const [lang, title] of Object.entries(t)) {
    const j = await json<{ items: { views: number }[] }>(
      `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${lang}.wikipedia/all-access/user/${encodeURIComponent(title.replaceAll(' ', '_'))}/daily/${stamp(start)}/${stamp(end)}`,
    );
    if (j) rows.push([lang, j.items.reduce((s, x) => s + x.views, 0)]);
  }
  if (rows.length) byId[e.id] = rows.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (++done % 50 === 0) console.log('[regions]', done, 'trends done');
}
for (const id of Object.keys(byId)) if (!registry.some((e) => e.id === id)) delete byId[id];
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), days: DAYS, langs: LANGS, byId } satisfies File) + '\n');
console.log('[regions] wrote', Object.keys(byId).length, 'trends');
