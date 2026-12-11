/**
 * Verifies scripts/candidates.txt against the live Wikipedia API and writes data/verified.json.
 * A trend is accepted only if its page exists, is not a disambiguation page, is not a duplicate of another candidate,
 * and gets enough daily views over the last 60 days to be a stable signal. Run: npm run verify
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'swell-trend-tracker/0.1 (open-source portfolio project; GitHub Pages)';
const MIN_MEDIAN = 150; // views/day: below this a single editor or crawler can fake a "trend"
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Cand {
  name: string;
  category: string;
  wiki: string;
  trends: string;
  hn: string;
}
export interface Verified {
  name: string;
  category: string;
  wiki: string;
  desc: string;
  wd: string;
  median: number;
  keys: { wiki: string; trends: string; hn?: string };
}

/** Polite: honours retry-after on 429, and never gives up on a rate limit (the limit is ours to wait out). */
async function getJson<T>(url: string): Promise<T | null> {
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
      if (r.ok) {
        const text = await r.text();
        // the action API answers a rate limit with 200 and plain text
        if (text.startsWith('You are making too many requests')) throw new Error('limited');
        return JSON.parse(text) as T;
      }
      if (r.status === 404) return null;
      const told = Number(r.headers.get('retry-after'));
      if (r.status === 429 && told > 0) {
        await sleep(Math.min(told, 120) * 1000);
        continue;
      }
    } catch {
      /* retry */
    }
    await sleep(Math.min(60000, 4000 * 2 ** i));
  }
  return null;
}

// Incremental: a candidate already accepted (data/verified.json) or already rejected (data/rejected.json) is not asked about again. Use --all to re-check everything.
const redo = process.argv.includes('--all');
const readJson = <T,>(f: string, d: T): T => (existsSync(join(ROOT, 'data', f)) ? (JSON.parse(readFileSync(join(ROOT, 'data', f), 'utf8')) as T) : d);
const had = redo ? [] : readJson<Verified[]>('verified.json', []);
const hadRejected = new Set(redo ? [] : readJson<string[]>('rejected.json', []));
const known = new Set([...had.map((v) => v.name), ...hadRejected]);
const cands: Cand[] = ['candidates.txt', 'candidates2.txt']
  .map((f) => readFileSync(join(ROOT, 'scripts', f), 'utf8'))
  .join('\n')
  .split(/\r?\n/)
  .filter((l) => l.trim() && !l.startsWith('#') && !known.has(l.split('|')[0].trim()))
  .map((l) => {
    const [name, category, wiki, trends, hn] = l.split('|').map((s) => s.trim());
    return { name, category, wiki, trends: trends || name, hn: hn ?? '' };
  });

interface Page {
  title: string;
  missing?: string;
  description?: string;
  pageprops?: { disambiguation?: string; wikibase_item?: string };
}
interface Q {
  query: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages: Record<string, Page> };
}

const info = new Map<string, Page>(); // input title -> final page
for (let i = 0; i < cands.length; i += 40) {
  const batch = cands.slice(i, i + 40);
  const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=description|pageprops&ppprop=disambiguation|wikibase_item&titles=${encodeURIComponent(batch.map((c) => c.wiki).join('|'))}`;
  const q = await getJson<Q>(url);
  if (!q) throw new Error('Wikipedia API unreachable');
  const norm = new Map((q.query.normalized ?? []).map((n) => [n.from, n.to]));
  const redir = new Map((q.query.redirects ?? []).map((n) => [n.from, n.to]));
  const byTitle = new Map(Object.values(q.query.pages).map((p) => [p.title, p]));
  for (const c of batch) {
    let t = norm.get(c.wiki) ?? c.wiki;
    for (let hop = 0; hop < 3 && redir.has(t); hop++) t = redir.get(t)!;
    const p = byTitle.get(t);
    if (p) info.set(c.wiki, p);
  }
  await sleep(300);
}

// 60 days of views, 50 articles per request
const daily = new Map<string, number[]>();
const pageTitles = [...new Set([...info.values()].filter((p) => p.missing === undefined).map((p) => p.title))];
for (let i = 0; i < pageTitles.length; i += 50) {
  const j = await getJson<{ query?: { pages?: { title: string; pageviews?: Record<string, number | null> }[] } }>(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=pageviews&pvipdays=60&titles=${encodeURIComponent(pageTitles.slice(i, i + 50).join('|'))}`,
  );
  if (!j) throw new Error('Wikipedia API unreachable');
  for (const p of j.query?.pages ?? []) daily.set(p.title, Object.values(p.pageviews ?? {}).filter((v) => v != null));
}

const out: Verified[] = [...had];
const rejected: string[] = [];
const seen = new Map<string, string>(had.map((v) => [v.wiki.replaceAll('_', ' '), v.name]));
const seenName = new Set<string>(had.map((v) => v.name));
for (const c of cands) {
  const p = info.get(c.wiki);
  if (!p || p.missing !== undefined) {
    rejected.push(`${c.name}: page "${c.wiki}" not found`);
    continue;
  }
  if (p.pageprops?.disambiguation !== undefined) {
    rejected.push(`${c.name}: "${p.title}" is a disambiguation page`);
    continue;
  }
  if (seen.has(p.title) || seenName.has(c.name)) {
    rejected.push(`${c.name}: duplicate of ${seen.get(p.title) ?? c.name}`);
    continue;
  }
  const key = p.title.replaceAll(' ', '_');
  const views = [...(daily.get(p.title) ?? [])].sort((a, b) => a - b);
  const median = views.length ? views[Math.floor(views.length / 2)] : 0;
  if (views.length < 55) {
    rejected.push(`${c.name}: only ${views.length} days of views`);
    continue;
  }
  if (median < MIN_MEDIAN) {
    rejected.push(`${c.name}: median ${median} views/day is too low to be a stable signal`);
    continue;
  }
  seen.set(p.title, c.name);
  seenName.add(c.name);
  out.push({
    name: c.name,
    category: c.category,
    wiki: key,
    desc: p.description ?? '',
    wd: p.pageprops?.wikibase_item ?? '',
    median,
    keys: { wiki: key, trends: c.trends, ...(c.hn ? { hn: c.hn } : {}) },
  });
}
writeFileSync(join(ROOT, 'data', 'verified.json'), JSON.stringify(out, null, 1) + '\n');
writeFileSync(join(ROOT, 'data', 'rejected.json'), JSON.stringify([...new Set([...hadRejected, ...rejected.map((x) => x.split(': ')[0])])].sort(), null, 1) + '\n');
console.log(`accepted ${out.length - had.length} of ${cands.length} new candidates (${out.length} in total)`);
for (const r of rejected) console.log('  rejected', r);
