/**
 * Data audit. Run after every collection (npm run audit); exits 1 on any failed check so a bad day never reaches the site.
 * Writes public/data/health.json, which the About page shows.
 *   1. structure: unique ids, aligned grids, finite non-negative numbers, counts that add up
 *   2. freshness: the data ends yesterday or the day before, for nearly every trend
 *   3. ledger: forecasts are internally consistent
 *   4. spot check: a deterministic sample of trends is re-fetched from Wikipedia and compared with what is stored
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Chunk, IndexFile } from '../src/core/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public', 'data');
const UA = 'swell-trend-tracker/0.1 (open-source portfolio project; GitHub Pages)';
const SAMPLE = 12;
const TOLERANCE = 0.02; // Wikipedia occasionally re-counts a day by a hair
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const addDays = (s: string, k: number) => new Date(Date.parse(s) + k * 864e5).toISOString().slice(0, 10);

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
  /** warn = reported but does not block the deploy (for example the network was down during the spot check). */
  warn?: boolean;
}
const checks: Check[] = [];
const check = (name: string, ok: boolean, detail: string, warn = false) => checks.push({ name, ok, detail, warn });

const index: IndexFile = JSON.parse(readFileSync(join(PUB, 'index.json'), 'utf8'));
const chunks: Chunk[] = index.categories.filter((c) => c.count).map((c) => JSON.parse(readFileSync(join(PUB, 'chunks', `${c.id}.json`), 'utf8')));
const ents = chunks.flatMap((c) => c.entities.map((e) => ({ e, c })));

// 1. structure
const ids = ents.map((x) => x.e.id);
check('unique ids', new Set(ids).size === ids.length, `${ids.length} trends, ${new Set(ids).size} unique`);
check('index matches chunks', index.entities.length === ids.length && index.entities.every((e) => ids.includes(e.id)), `${index.entities.length} in the index, ${ids.length} in chunks`);
check('category counts add up', index.categories.reduce((s, c) => s + c.count, 0) === ids.length, index.categories.map((c) => `${c.id} ${c.count}`).join(', '));
check('one shared grid', new Set(chunks.map((c) => `${c.start}/${c.n}`)).size === 1, `start ${chunks[0]?.start}, ${chunks[0]?.n} days`);
let badLen = 0;
let badNum = 0;
let noWiki = 0;
for (const { e, c } of ents) {
  if (!e.series.wiki) noWiki++;
  for (const arr of Object.values(e.series)) {
    if (arr.length !== c.n) badLen++;
    for (const v of arr) if (v != null && (!Number.isFinite(v) || v < 0 || v > 1e9)) badNum++;
  }
}
check('series lengths', badLen === 0, `${badLen} series do not match the grid length`);
check('values are finite and non-negative', badNum === 0, `${badNum} bad values`);
check('every trend has Wikipedia data', noWiki === 0, `${noWiki} without`);
const noDesc = ents.filter((x) => x.e.origin === 'curated' && !x.e.desc).length;
check('curated trends are identified', noDesc <= Math.ceil(ents.length * 0.03), `${noDesc} curated trends without a Wikipedia description`, true);

// 2. freshness
const end = addDays(chunks[0].start, chunks[0].n - 1);
const age = (Date.now() - Date.parse(end)) / 864e5;
check('data is current', age <= 3, `the grid ends ${end}, ${age.toFixed(1)} days ago`);
const lastWiki = (arr: (number | null)[]) => arr.reduce<number>((k, v, i) => (v != null ? i : k), -1);
const stale = ents.filter(({ e, c }) => e.series.wiki && c.n - 1 - lastWiki(e.series.wiki) > 3).length;
check('trends are fresh', stale <= ents.length * 0.05, `${stale} of ${ents.length} have no Wikipedia value in the last 3 days`);
const sourceNote = Object.entries(index.sources).map(([s, v]) => `${s}: ${v.ok ? 'ok' : 'degraded'}`).join(', ');
check('sources reported healthy', Object.values(index.sources).every((s) => s.ok), sourceNote, true);

// 3. ledger and archive
const ledger = JSON.parse(readFileSync(join(PUB, 'ledger.json'), 'utf8')) as { forecasts: { key: string; origin: string; target: string; status: string; actual?: number; mid: number; low: number; high: number }[] };
const keys = ledger.forecasts.map((f) => f.key);
check('ledger keys unique', new Set(keys).size === keys.length, `${keys.length} forecasts`);
check('ledger bands are ordered', ledger.forecasts.every((f) => f.low <= f.mid + 1e-9 && f.mid <= f.high + 1e-9), 'low <= mid <= high for every forecast');
check('ledger targets are 7 days out', ledger.forecasts.every((f) => f.target === addDays(f.origin, 7)), 'target = origin + 7 days');
check('scored forecasts have an actual', ledger.forecasts.every((f) => f.status !== 'scored' || f.actual != null), 'every scored forecast has its outcome');
const archive = join(ROOT, 'data', 'archive');
const days = existsSync(archive) ? readdirSync(archive).sort() : [];
check('archive is up to date', days.at(-1) === `${end}.json`, `latest archive ${days.at(-1) ?? 'none'}, data ends ${end}`);

// 4. spot check against the source
const seed = Number(end.replaceAll('-', '')); // deterministic per day, so a rerun checks the same trends
const pick = [...ents].sort((a, b) => ((Math.imul(seed, 2654435761) ^ hash(a.e.id)) >>> 0) - ((Math.imul(seed, 2654435761) ^ hash(b.e.id)) >>> 0)).slice(0, SAMPLE);
function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
let compared = 0;
const bad: string[] = [];
let unreachable = 0;
for (const { e, c } of pick) {
  if (!e.keys.wiki || !e.series.wiki) continue;
  const from = addDays(end, -13).replaceAll('-', '');
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(e.keys.wiki)}/daily/${from}00/${end.replaceAll('-', '')}00`;
  let items: { timestamp: string; views: number }[] | null = null;
  if (e.alias) continue; // a renamed page is the sum of two titles; the daily collection handles it
  for (let i = 0; i < 4 && !items; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
      if (r.ok) items = ((await r.json()) as { items: { timestamp: string; views: number }[] }).items;
      else if (r.status === 404) break;
      else await sleep(Math.min(90, Number(r.headers.get('retry-after')) || 2 * (i + 1)) * 1000);
    } catch {
      await sleep(2000 * (i + 1));
    }
  }
  if (!items) {
    unreachable++;
    continue;
  }
  for (const it of items) {
    const d = `${it.timestamp.slice(0, 4)}-${it.timestamp.slice(4, 6)}-${it.timestamp.slice(6, 8)}`;
    const stored = e.series.wiki[Math.round((Date.parse(d) - Date.parse(c.start)) / 864e5)];
    if (stored == null) continue;
    compared++;
    if (Math.abs(stored - it.views) > Math.max(5, it.views * TOLERANCE)) bad.push(`${e.name} ${d}: stored ${stored}, Wikipedia says ${it.views}`);
  }
  await sleep(500);
}
if (unreachable === pick.length) check('spot check against Wikipedia', true, 'Wikipedia could not be reached, so the spot check was skipped', true);
else check('spot check against Wikipedia', bad.length === 0, bad.length ? `${bad.length} of ${compared} sampled days differ: ${bad.slice(0, 3).join('; ')}` : `${compared} sampled days across ${pick.length - unreachable} trends match the source within ${TOLERANCE * 100}%`);

const failed = checks.filter((c) => !c.ok && !c.warn);
writeFileSync(join(PUB, 'health.json'), JSON.stringify({ checkedAt: new Date().toISOString(), end, trends: ents.length, ok: !failed.length, checks }) + '\n');
for (const c of checks) console.log(c.ok ? 'PASS' : c.warn ? 'WARN' : 'FAIL', c.name, '-', c.detail);
if (failed.length) {
  console.error(`${failed.length} check(s) failed: not publishing this data`);
  process.exit(1);
}
