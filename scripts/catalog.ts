/** Catalogue of past releases (films, games, albums) from Wikidata, so the browser can compare an upcoming title with its predecessors. Refreshed weekly. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'releases.json');
const UA = 'swell-trend-tracker/0.1 (open-source portfolio project; GitHub Pages)';
const KINDS = {
  film: { classes: 'wd:Q11424 wd:Q202866', links: 25 },
  game: { classes: 'wd:Q7889', links: 20 },
  album: { classes: 'wd:Q482994 wd:Q208569', links: 10 },
} as const;
type Kind = keyof typeof KINDS;
type Past = { t: string; d: string; l: number };

const prev: { updated?: string } & Partial<Record<Kind, Past[]>> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
if (prev.updated && Date.now() - Date.parse(prev.updated) < 6 * 864e5 && process.argv[2] !== '--force') {
  console.log('[catalog] fresh enough, skipping');
  process.exit(0);
}

const from = new Date(Date.now() - 4 * 365 * 864e5).toISOString().slice(0, 10);
const to = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);

async function fetchKind(kind: Kind): Promise<Past[] | null> {
  const { classes, links } = KINDS[kind];
  const q = `SELECT ?title (MIN(?d) AS ?date) (MAX(?l) AS ?links) WHERE {
    VALUES ?cls { ${classes} } ?f wdt:P31 ?cls; wdt:P577 ?d; wikibase:sitelinks ?l.
    FILTER(?d >= "${from}T00:00:00Z"^^xsd:dateTime && ?d <= "${to}T00:00:00Z"^^xsd:dateTime && ?l >= ${links})
    ?a schema:about ?f; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  } GROUP BY ?title ORDER BY DESC(?links) LIMIT 500`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('https://query.wikidata.org/sparql?' + new URLSearchParams({ query: q }), { headers: { 'user-agent': UA, accept: 'application/sparql-results+json' } });
      if (r.ok) {
        const j = (await r.json()) as { results: { bindings: Record<'title' | 'date' | 'links', { value: string }>[] } };
        return j.results.bindings.map((b) => ({ t: b.title.value, d: b.date.value.slice(0, 10), l: Number(b.links.value) }));
      }
      console.log('[catalog]', kind, 'HTTP', r.status);
    } catch (err) {
      console.log('[catalog]', kind, String(err).slice(0, 80));
    }
    await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
  }
  return null;
}

const out: { updated: string } & Partial<Record<Kind, Past[]>> = { updated: new Date().toISOString() };
for (const kind of Object.keys(KINDS) as Kind[]) {
  const got = await fetchKind(kind);
  // a failed query keeps last week's list instead of wiping it
  out[kind] = got && got.length > 20 ? got : (prev[kind] ?? []);
  console.log('[catalog]', kind, out[kind]!.length, got ? 'fresh' : 'kept previous');
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out) + '\n');
