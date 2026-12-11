/**
 * After `vite build`: one static HTML page per route (so permalinks and link previews work on GitHub Pages),
 * a 1200x630 share card per trend, PNG app icons, an SPA 404 fallback and the offline service worker.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import wawoff2 from 'wawoff2';
import { peakText, STAGE_LABEL } from '../src/app/format.ts';
import { backtestAll } from '../src/core/backtest.ts';
import { digest } from '../src/core/digest.ts';
import { analyze } from '../src/core/lifecycle.ts';
import { quadrant, xOf } from '../src/core/map.ts';
import { toRow } from '../src/core/rows.ts';
import type { Analysis, Chunk, ChunkEntity, IndexFile, Stage } from '../src/core/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE = (process.env.SITE_URL ?? 'https://mohidb20.github.io/swell/').replace(/\/?$/, '/');

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const put = (rel: string, data: string | Buffer) => {
  const p = join(DIST, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, data);
};

const index: IndexFile = JSON.parse(readFileSync(join(DIST, 'data', 'index.json'), 'utf8'));
const entities: ChunkEntity[] = [];
const analyses = new Map<string, { a: Analysis; name: string; category: string; catId: string; start: string; n: number; about: string; wd: string }>();
for (const c of index.categories.filter((c) => c.count)) {
  const chunk: Chunk = JSON.parse(readFileSync(join(DIST, 'data', 'chunks', `${c.id}.json`), 'utf8'));
  for (const e of chunk.entities) entities.push(e), analyses.set(e.id, { a: analyze(e, chunk.n), name: e.name, category: c.label, catId: c.id, start: chunk.start, n: chunk.n, about: e.desc ?? '', wd: e.wd ?? '' });
}

// ---- what the app's lists need, worked out once here rather than on every visitor's phone ----
{
  const { start, n } = analyses.values().next().value!;
  const byId = new Map([...analyses].map(([id, v]) => [id, v.a]));
  const snapshot = { index, start, n, rows: entities.map((e) => toRow(e, byId.get(e.id)!, n)), digest: digest(entities, byId, n) };
  put('data/backtest.json', JSON.stringify(backtestAll(entities, start, n)));
  put('data/snapshot.json', JSON.stringify(snapshot, (_, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)));
}

// ---- fonts for the card renderer (resvg reads TTF, the web fonts are WOFF2) ----
const fontDir = join(ROOT, 'node_modules', '.cache', 'swell-fonts');
mkdirSync(fontDir, { recursive: true });
const fontFiles: string[] = [];
// resvg cannot pick a weight inside a variable font, so the cards use three static Inter Tight weights
for (const w of [500, 600, 800]) {
  const out = `inter-tight-${w}.ttf`;
  const target = join(fontDir, out);
  if (!existsSync(target)) writeFileSync(target, Buffer.from(await wawoff2.decompress(readFileSync(join(ROOT, 'scripts', 'og-fonts', `inter-tight-${w}.woff2`)))));
  fontFiles.push(target);
}
const render = (svg: string, width = 1200) =>
  new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Inter Tight' } }).render().asPng();

// ---- share cards ----
const COLOR: Record<Stage, string> = { emerging: '#1d7a46', rising: '#0066cc', peaking: '#b8430a', fading: '#8944ab', steady: '#636366' };

function card(id: string): string {
  const { a, name, category } = analyses.get(id)!;
  const row = { stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak };
  const size = Math.min(140, Math.floor(1500 / Math.max(6, name.length)));
  const vals = a.index.map((v) => v ?? 0);
  const days = vals.length + a.forecast.mid.length;
  const top = Math.max(...vals, ...a.forecast.high) * 1.05 || 1;
  const X = (i: number) => 72 + (i / (days - 1)) * 640;
  const Y = (v: number) => 570 - (Math.min(v, top) / top) * 130;
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const n = vals.length;
  const band = `M${X(n - 1)} ${Y(vals[n - 1])}${a.forecast.high.map((v, k) => `L${X(n + k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}${[...a.forecast.low].reverse().map((v, k) => `L${X(days - 1 - k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}Z`;
  const c = COLOR[a.stage];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <rect width="1200" height="630" fill="#f5f5f7"/>
    <path d="M72 92c18 0 22-44 40-44s22 44 40 44 22-26 36-26" fill="none" stroke="#1d1d1f" stroke-width="7" stroke-linecap="round"/>
    <text x="236" y="90" font-family="Inter Tight" font-weight="800" font-size="52" fill="#1d1d1f">Swell</text>
    <text x="1128" y="86" font-family="Inter Tight" font-weight="600" font-size="20" fill="#636366" text-anchor="end" letter-spacing="3">TREND LIFECYCLE</text>
    <text x="72" y="190" font-family="Inter Tight" font-weight="600" font-size="24" fill="#636366" letter-spacing="4">${esc(category.toUpperCase())}</text>
    <text x="72" y="${190 + size * 0.9}" font-family="Inter Tight" font-weight="800" font-size="${size}" fill="#1d1d1f">${esc(name)}</text>
    <circle cx="86" cy="${190 + size * 0.9 + 52}" r="11" fill="${c}"/>
    <text x="112" y="${190 + size * 0.9 + 60}" font-family="Inter Tight" font-size="30" font-weight="800" fill="${c}" letter-spacing="3">${STAGE_LABEL[a.stage].toUpperCase()}</text>
    <text x="${112 + STAGE_LABEL[a.stage].length * 24 + 24}" y="${190 + size * 0.9 + 60}" font-family="Inter Tight" font-weight="600" font-size="30" fill="#636366">${esc(peakText(row))}</text>
    <path d="${band}" fill="${c}" fill-opacity=".14"/>
    <path d="M${X(n - 1)} ${Y(vals[n - 1])}${a.forecast.mid.map((v, k) => `L${X(n + k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}" fill="none" stroke="${c}" stroke-width="3.5"/>
    <path d="${line}" fill="none" stroke="#1d1d1f" stroke-width="3.5" stroke-linejoin="round"/>
    <text x="1128" y="470" font-family="Inter Tight" font-weight="800" font-size="190" fill="#1d1d1f" text-anchor="end">${a.window}</text>
    <text x="1128" y="510" font-family="Inter Tight" font-weight="600" font-size="22" fill="#636366" text-anchor="end" letter-spacing="3">WINDOW SCORE</text>
    <text x="72" y="610" font-family="Inter Tight" font-weight="600" font-size="20" fill="#636366">Real data: Wikipedia · Hacker News · Google Trends. Forecast accuracy is public.</text>
  </svg>`;
}

const home = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#f5f5f7"/>
  <path d="M72 470c130 0 170-330 300-330s170 330 300 330 160-190 240-190" fill="none" stroke="#1d1d1f" stroke-width="10" stroke-linecap="round"/>
  <text x="72" y="130" font-family="Inter Tight" font-weight="800" font-size="150" fill="#1d1d1f">Swell</text>
  <text x="72" y="210" font-family="Inter Tight" font-weight="600" font-size="34" fill="#636366">Where every trend sits on its wave.</text>
  <text x="72" y="590" font-family="Inter Tight" font-weight="600" font-size="24" fill="#636366">${analyses.size} trends · real data · public forecast ledger</text></svg>`;

put('og/home.png', render(home));

const zone = (a: Analysis) => {
  const x = xOf(a.stage, a.phase);
  return x == null ? 'steady' : quadrant(x, a.level); // steady trends have no wave, so they are on no map
};
/** A share card for a page that is about a set of trends, not one: a title and a row of big numbers taken from the data. */
function statCard(kicker: string, title: string, stats: [string, string][], note: string): string {
  const w = Math.floor(1056 / Math.max(1, stats.length));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#f5f5f7"/>
    <path d="M72 92c18 0 22-44 40-44s22 44 40 44 22-26 36-26" fill="none" stroke="#1d1d1f" stroke-width="7" stroke-linecap="round"/>
    <text x="236" y="90" font-family="Inter Tight" font-weight="800" font-size="52" fill="#1d1d1f">Swell</text>
    <text x="72" y="196" font-family="Inter Tight" font-weight="600" font-size="24" fill="#636366" letter-spacing="4">${esc(kicker.toUpperCase())}</text>
    <text x="72" y="290" font-family="Inter Tight" font-weight="800" font-size="${Math.min(96, Math.floor(1700 / Math.max(10, title.length)))}" fill="#1d1d1f">${esc(title)}</text>
    ${stats.map(([v, l], i) => `<text x="${72 + i * w}" y="470" font-family="Inter Tight" font-weight="800" font-size="120" fill="#1d1d1f">${esc(v)}</text><text x="${74 + i * w}" y="512" font-family="Inter Tight" font-weight="600" font-size="24" fill="#636366" letter-spacing="3">${esc(l.toUpperCase())}</text>`).join('')}
    <text x="72" y="600" font-family="Inter Tight" font-weight="600" font-size="20" fill="#636366">${esc(note)}</text></svg>`;
}
{
  const live = [...analyses.values()];
  const n = (z: string, list = live) => String(list.filter((v) => zone(v.a) === z).length);
  const dated = live.filter((v) => v.a.daysToPeak);
  const note = `Data as of ${index.updated.slice(0, 10)} · Wikipedia, Google Trends, Hacker News`;
  put('og/map.png', render(statCard('Opportunity map', 'Which trends are worth acting on?', [[n('act'), 'Act now'], [n('watch'), 'Watch'], [n('late'), 'Late'], [n('skip'), 'Skip']], note)));
  put('og/calendar.png', render(statCard('Peak calendar', 'When does each trend peak?', [[String(dated.length), 'Coming peaks'], [String(dated.filter((v) => v.a.daysToPeak!.mid <= 7).length), 'Within a week'], [String(dated.filter((v) => v.a.daysToPeak!.low >= 5).length), 'Reachable in 5 days']], note)));
  put('og/brief.png', render(statCard('Trend brief', 'A one-page brief you can send', [[n('act'), 'Act now'], [n('watch'), 'Watch'], [n('late'), 'Late']], note)));
  for (const c of index.categories.filter((c) => c.count)) {
    const mine = live.filter((v) => v.catId === c.id);
    const stages = (['emerging', 'rising', 'peaking', 'fading'] as Stage[]).map((st) => [String(mine.filter((v) => v.a.stage === st).length), STAGE_LABEL[st]] as [string, string]);
    put(`og/c-${c.id}.png`, render(statCard(`${mine.length} trends`, c.label, stages, note)));
  }
}
for (const id of analyses.keys()) put(`og/${id}.png`, render(card(id)));

// ---- icons ----
const icon = readFileSync(join(ROOT, 'public', 'icon.svg'));
put('icon-192.png', render(icon.toString(), 192));
put('icon-512.png', render(icon.toString(), 512));

// ---- one HTML page per route ----
const shell = readFileSync(join(DIST, 'index.html'), 'utf8');
const DESC = 'Swell shows where every trend sits on its lifecycle (emerging, rising, peaking, fading) from public Wikipedia, Google Trends and Hacker News data, and keeps a public ledger of its own forecasts.';
function page(path: string, title: string, desc: string, image: string, body = '', ld: object[] = []) {
  const url = SITE + path;
  const meta = `<link rel="canonical" href="${url}" /><meta property="og:type" content="website" /><meta property="og:site_name" content="Swell" /><meta property="og:title" content="${esc(title)}" /><meta property="og:description" content="${esc(desc)}" /><meta property="og:url" content="${url}" /><meta property="og:image" content="${SITE}og/${image}.png" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta name="twitter:card" content="summary_large_image" />`;
  const html = shell
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(desc)}" />`)
    .replace('<!--meta-->', meta + ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replaceAll('<', '\\u003c')}</script>`).join(''))
    // Real text for crawlers, AI search and no-JS readers; hidden once the app runs, which then draws the same content.
    .replace('<main id="app" class="page" tabindex="-1"></main>', `<main id="app" class="page" tabindex="-1"><div class="seo">${body || `<h1>${esc(title.split(' · ')[0])}</h1><p>${esc(desc)}</p>`}</div></main>`);
  put(path ? `${path}index.html` : 'index.html', html);
}
const topNow = [...analyses].filter(([, { a }]) => a.window > 0).sort((x, y) => y[1].a.window - x[1].a.window).slice(0, 10);
const org = { '@type': 'Organization', name: 'Swell', url: SITE };
page('', 'Swell: where every trend sits on its wave', DESC, 'home', `<h1>Swell: where every trend sits on its wave</h1><p>${esc(DESC)}</p><h2>Trends with the most climb left, ${index.updated.slice(0, 10)}</h2><ol>${topNow.map(([id, { a, name }]) => `<li><a href="${SITE}t/${id}/">${esc(name)}</a>: ${STAGE_LABEL[a.stage].toLowerCase()}, window score ${a.window} of 100</li>`).join('')}</ol><p>Updated daily from Wikipedia pageviews, Google Trends and Hacker News. <a href="${SITE}map/">Opportunity map</a> · <a href="${SITE}ledger/">Forecast ledger</a> · <a href="${SITE}about/">How it works</a></p>`, [{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Swell', url: SITE, description: DESC, publisher: org }]);
page('ledger/', 'Forecast ledger · Swell', 'Every Swell forecast, scored in public against what actually happened, including the misses.', 'home');
page('explore/', 'Search any topic · Swell', 'Look up any Wikipedia topic: how it is trending now, where it sits on the lifecycle wave, and its pageview history since 2015.', 'home');
page('markets/', 'Crypto: price next to attention · Swell', 'Crypto prices beside Wikipedia attention, and whether interest moves before the price.', 'home');
page('compare/', 'Compare trends · Swell', 'Put up to four trends on one axis, by date or aligned on each trend\u2019s peak.', 'home');
page('digest/', 'Weekly digest · Swell', 'What moved on the lifecycle wave in the last seven days, and how last week\u2019s calls turned out.', 'home');
page('map/', 'Opportunity map: which trends to act on \u00b7 Swell', 'Every tracked trend plotted by where it is on its wave and how far above normal its attention is, sorted into act now, watch, late and skip.', 'map');
page('calendar/', 'Peak calendar: when each trend peaks \u00b7 Swell', 'When each trend is expected to peak, with the range, and which peaks you can still reach given how long your content takes to publish.', 'calendar');
page('brief/', 'Trend brief \u00b7 Swell', 'A one-page brief that sorts trends into act now, watch and late, ready to copy, download or print.', 'brief');
page('about/', 'How Swell works · Swell', 'Sources, the attention index, the window score, forecasting method and known weaknesses.', 'home');
const lastmodDay = index.updated.slice(0, 10);
const day = (start: string, i: number) => new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10);
for (const [id, { a, name, category, start, n, about, wd }] of analyses) {
  const row = { stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak };
  const asOf = day(start, n - 1);
  const body = `<p><a href="${SITE}">All trends</a></p><h1>${esc(name)}</h1><p>${esc(name)}${about ? ` (${esc(about)})` : ''} is a trend in ${esc(category)}. As of ${asOf} it is ${STAGE_LABEL[a.stage].toLowerCase()}: ${esc(peakText(row).toLowerCase())}. Its window score is ${a.window} out of 100, where 100 means most of the climb is still ahead and 0 means none is left to act on.</p><ul><li>Stage: ${STAGE_LABEL[a.stage]}</li><li>Window score: ${a.window} of 100</li><li>Attention: ${a.level.toFixed(1)} times its normal level</li><li>Forecast confidence: ${a.confidence}</li></ul><p>Attention is an index built from Wikipedia pageviews, Google Trends and Hacker News stories, covering ${day(start, 0)} to ${asOf}. Forecasts are estimates, and Swell scores its own past forecasts in a <a href="${SITE}ledger/">public ledger</a>. <a href="${SITE}about/">How it is computed</a>.</p>`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'Dataset', name: `${name}: attention index and lifecycle stage`, description: `${about ? `${name}: ${about}. ` : ''}Daily attention index for ${name} from Wikipedia pageviews, Google Trends and Hacker News, with its lifecycle stage, window score and 14-day forecast band.`, url: `${SITE}t/${id}/`, creator: org, ...(wd ? { about: { '@type': 'Thing', name, ...(about ? { description: about } : {}), sameAs: `https://www.wikidata.org/entity/${wd}` } } : {}), dateModified: index.updated, temporalCoverage: `${day(start, 0)}/${asOf}`, variableMeasured: ['Attention index (1.0 = typical)', 'Window score (0-100)', 'Lifecycle stage'], isBasedOn: ['https://wikimedia.org/api/rest_v1/', 'https://trends.google.com/', 'https://hn.algolia.com/api'] }];
  page(`t/${id}/`, `${name}: ${STAGE_LABEL[a.stage]}, window ${a.window} · Swell`, `${name} is ${STAGE_LABEL[a.stage].toLowerCase()}. ${peakText(row)}. Window score ${a.window} of 100, with history, forecast band and source breakdown.`, id, body, ld);
}
const rowLine = (id: string, { a, name, about }: { a: Analysis; name: string; about: string }) =>
  `<li><a href="${SITE}t/${id}/">${esc(name)}</a>${about ? ` (${esc(about)})` : ''}: ${STAGE_LABEL[a.stage].toLowerCase()}, window score ${a.window} of 100, ${esc(peakText({ stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak }))}</li>`;
for (const c of index.categories.filter((c) => c.count)) {
  const mine = [...analyses].filter(([, v]) => v.catId === c.id).sort((x, y) => y[1].a.window - x[1].a.window || y[1].a.level - x[1].a.level);
  const act = mine.filter(([, v]) => zone(v.a) === 'act');
  page(
    `c/${c.id}/`,
    `${c.label}: trends by lifecycle stage \u00b7 Swell`,
    `${mine.length} ${c.label} trends with their lifecycle stage and window score, ${act.length} worth acting on now. Updated ${lastmodDay}.`,
    `c-${c.id}`,
    `<h1>${esc(c.label)}</h1><p>${mine.length} trends tracked, ${act.length} in the act-now zone as of ${lastmodDay}.</p><ol>${mine.slice(0, 60).map(([id, v]) => rowLine(id, v)).join('')}</ol><p><a href="${SITE}feed/${c.id}.xml">Atom feed for ${esc(c.label)}</a> \u00b7 <a href="${SITE}map/?cat=${c.id}">Opportunity map</a></p>`,
    [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${c.label} trends`, url: `${SITE}c/${c.id}/`, isPartOf: { '@type': 'WebSite', name: 'Swell', url: SITE }, mainEntity: { '@type': 'ItemList', numberOfItems: mine.length, itemListElement: mine.slice(0, 20).map(([id, v], i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}t/${id}/`, name: v.name })) } }],
  );
}
// the 3D landscape was retired; old links go to the opportunity map, which answers the same question
put('landscape/index.html', `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Moved to the opportunity map</title><meta http-equiv="refresh" content="0;url=${SITE}map/" /><link rel="canonical" href="${SITE}map/" /><meta name="robots" content="noindex" /></head><body><p>The landscape was replaced by the <a href="${SITE}map/">opportunity map</a>.</p></body></html>`);
copyFileSync(join(DIST, 'index.html'), join(DIST, '404.html'));

// ---- embeddable widget: one small standalone page per trend, for an <iframe> on someone else's site ----
function embed(id: string): string {
  const { a, name } = analyses.get(id)!;
  const row = { stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak };
  const vals = a.index.map((v) => v ?? 0);
  const all = [...vals, ...a.forecast.mid];
  const top = Math.max(...all, ...a.forecast.high) * 1.05 || 1;
  const X = (i: number) => (i / (all.length - 1)) * 400 + 10;
  const Y = (v: number) => 90 - (Math.min(v, top) / top) * 80;
  const path = (v: number[], from: number) => v.map((x, i) => `${i ? 'L' : 'M'}${X(from + i).toFixed(1)} ${Y(x).toFixed(1)}`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(name)} on Swell</title><style>
:root{--bg:#fff;--fg:#1c2237;--mu:#586179;--ln:#d8deea;--st:${COLOR.steady}}@media(prefers-color-scheme:dark){:root{--bg:#22262e;--fg:#eef1fb;--mu:#a9b3cc;--ln:#3a4150}}
*{box-sizing:border-box}body{margin:0;font:15px/1.4 system-ui,sans-serif;background:var(--bg);color:var(--fg)}a{color:inherit;text-decoration:none}
.w{padding:14px 16px;border:1px solid var(--ln);border-radius:16px;display:grid;gap:6px}.h{display:flex;justify-content:space-between;gap:12px;align-items:baseline}
b.n{font-size:18px}.s{font-weight:800;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--c)}.k{font-size:30px;font-weight:900;line-height:1}.m{color:var(--mu);font-size:12px}
svg{width:100%;height:auto;display:block}.f{fill:var(--c);fill-opacity:.15}</style></head><body><a class="w" href="${SITE}t/${id}/" target="_blank" rel="noopener" style="--c:${COLOR[a.stage]}">
<div class="h"><b class="n">${esc(name)}</b><span class="s">${STAGE_LABEL[a.stage]}</span></div>
<div class="h"><span class="m">${esc(peakText(row))}</span><span class="k" aria-label="Window score ${a.window} of 100">${a.window}<small class="m"> /100 window</small></span></div>
<svg viewBox="0 0 420 100" role="img" aria-label="Attention index for ${esc(name)} with forecast"><path d="${path(vals, 0)}" fill="none" stroke="var(--fg)" stroke-width="2"/><path d="M${X(vals.length - 1)} ${Y(vals[vals.length - 1])}${a.forecast.high.map((v, k) => `L${X(vals.length + k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}${[...a.forecast.low].reverse().map((v, k) => `L${X(all.length - 1 - k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}Z" class="f"/><path d="M${X(vals.length - 1)} ${Y(vals[vals.length - 1])}${a.forecast.mid.map((v, k) => `L${X(vals.length + k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}" fill="none" stroke="var(--c)" stroke-width="2" stroke-dasharray="4 3"/></svg>
<span class="m">Data: Wikipedia, Google Trends, Hacker News · updated ${index.updated.slice(0, 10)} · forecast is an estimate · Swell</span></a></body></html>`;
}
for (const id of analyses.keys()) put(`embed/${id}/index.html`, embed(id));

// ---- llms.txt: a plain summary for AI search and assistants ----
put('llms.txt', `# Swell

> ${DESC}

Swell is an open-source portfolio project, not financial advice. Data is rebuilt daily (last build ${index.updated.slice(0, 10)}).

## Key pages

- [Home, ranked list of ${analyses.size} trends](${SITE}): every trend with its lifecycle stage and window score
- [Opportunity map](${SITE}map/): trends sorted into act now, watch, late and skip
- [Peak calendar](${SITE}calendar/): when each trend is expected to peak and which peaks a team can still reach
- [Trend brief](${SITE}brief/): a one-page brief sorted into act now, watch and late
- [Weekly digest](${SITE}digest/): what changed stage in the last seven days
- [Forecast ledger](${SITE}ledger/): every forecast Swell made, scored against what happened, misses included
- [How it works](${SITE}about/): sources, the attention index, the window score, forecasting method and known weaknesses
- [Atom feed](${SITE}feed.xml), [act-now feed](${SITE}feed/act-now.xml), and one feed per category at ${SITE}feed/<category>.xml
- Category pages at ${SITE}c/<category>/ list every trend in that category

## Trends with the most climb left (${index.updated.slice(0, 10)})

${topNow.map(([id, { a, name }]) => `- [${name}](${SITE}t/${id}/): ${STAGE_LABEL[a.stage].toLowerCase()}, window score ${a.window} of 100, ${peakText({ stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak })}`).join('\n')}

## Definitions

- Stage: emerging, rising, peaking, fading or steady, from a curve fitted to the attention index.
- Window score: 0 to 100, how much of the climb is still ahead and so how much room there is to act.
- Attention index: Wikipedia pageviews, Google Trends and Hacker News stories combined; 1.0 is a trend's own typical level.
- Forecasts are estimates with an 80% band. Cite them as estimates.

## Sources

Wikimedia pageviews API, Google Trends, Hacker News (Algolia) API.
`);

// ---- crawlers ----
const lastmod = index.updated.slice(0, 10);
const urls = ['', 'explore/', 'markets/', 'compare/', 'digest/', 'ledger/', 'map/', 'calendar/', 'brief/', 'about/', ...index.categories.filter((c) => c.count).map((c) => `c/${c.id}/`), ...[...analyses.keys()].map((id) => `t/${id}/`)];
put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${SITE}${u}</loc><lastmod>${lastmod}</lastmod></url>`).join('')}</urlset>\n`);
// ---- feed: one entry per data day, the trends with the most climb left ----
const best = [...analyses].filter(([, { a }]) => a.window > 0).sort((x, y) => y[1].a.window - x[1].a.window).slice(0, 8);
const when = index.updated;
put('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Swell: trends with room left</title><id>${SITE}</id><updated>${when}</updated><link href="${SITE}" /><link rel="self" href="${SITE}feed.xml" />
<entry><title>${esc(`Swell, ${when.slice(0, 10)}: ${best.length} trends still climbing`)}</title><id>${SITE}#${when.slice(0, 10)}</id><updated>${when}</updated><link href="${SITE}" />
<content type="html">${esc(`<ol>${best.map(([id, { a, name }]) => `<li><a href="${SITE}t/${id}/">${esc(name)}</a>: ${STAGE_LABEL[a.stage]}, window ${a.window}, ${peakText({ stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak })}</li>`).join('')}</ol>`)}</content></entry></feed>\n`);
// one feed per category plus one for everything worth acting on, so a team can subscribe to just its own area
const feed = (file: string, title: string, list: typeof best) =>
  put(file, `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>${esc(title)}</title><id>${SITE}${file}</id><updated>${when}</updated><link href="${SITE}" /><link rel="self" href="${SITE}${file}" />
${list.length ? `<entry><title>${esc(`${title}, ${when.slice(0, 10)}: ${list.length} trend${list.length === 1 ? '' : 's'}`)}</title><id>${SITE}${file}#${when.slice(0, 10)}</id><updated>${when}</updated><link href="${SITE}" />
<content type="html">${esc(`<ol>${list.map(([id, v]) => rowLine(id, v)).join('')}</ol>`)}</content></entry>` : ''}</feed>\n`);
for (const c of index.categories.filter((c) => c.count))
  feed(`feed/${c.id}.xml`, `Swell: ${c.label}, trends with room left`, [...analyses].filter(([, v]) => v.catId === c.id && v.a.window > 0).sort((x, y) => y[1].a.window - x[1].a.window).slice(0, 10));
feed('feed/act-now.xml', 'Swell: act-now trends', [...analyses].filter(([, v]) => zone(v.a) === 'act').sort((x, y) => y[1].a.window - x[1].a.window).slice(0, 25));
put('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`);

// ---- service worker ----
const files: string[] = [];
(function walk(d: string) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) {
      if (!/^(og|t|embed)$/.test(f) || d !== DIST) walk(p);
    } else if (/\.(js|css|woff2|json|svg|png|webmanifest)$/.test(f) && f !== 'sw.js') files.push(relative(DIST, p).replaceAll('\\', '/'));
  }
})(DIST);
const shellFiles = ['', 'explore/', 'markets/', 'ledger/', 'compare/', 'digest/', 'map/', 'calendar/', 'brief/', 'about/'];
const version = createHash('sha1').update(files.map((f) => f + statSync(join(DIST, f)).size).join()).digest('hex').slice(0, 10);
put(
  'sw.js',
  `const V='swell-${version}';
const PRE=${JSON.stringify([...shellFiles, ...files.filter((f) => !f.startsWith('og/'))])};
const base=new URL('./',self.location).pathname;
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(PRE.map(p=>base+p))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  if(u.pathname.startsWith(base+'data/')){ // data: show the cached copy now, refresh it for next time
    e.respondWith(caches.open(V).then(async c=>{const hit=await c.match(r);const net=fetch(r).then(x=>{if(x.ok)c.put(r,x.clone());return x}).catch(()=>hit);return hit||net}));return}
  if(r.mode==='navigate'){ // pages: network first, then any cached shell (the app routes itself)
    e.respondWith(fetch(r).catch(()=>caches.match(r).then(h=>h||caches.match(base))));return}
  e.respondWith(caches.match(r).then(h=>h||fetch(r).then(x=>{if(x.ok&&u.pathname.includes('/assets/'))caches.open(V).then(c=>c.put(r,x.clone()));return x})));
});
`,
);
console.log(`[postbuild] ${analyses.size} trend pages and cards, ${files.length} precached files, sw ${version}`);
