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
import { analyze } from '../src/core/lifecycle.ts';
import type { Analysis, Chunk, IndexFile, Stage } from '../src/core/types.ts';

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
const analyses = new Map<string, { a: Analysis; name: string; category: string }>();
for (const c of index.categories.filter((c) => c.count)) {
  const chunk: Chunk = JSON.parse(readFileSync(join(DIST, 'data', 'chunks', `${c.id}.json`), 'utf8'));
  for (const e of chunk.entities) analyses.set(e.id, { a: analyze(e, chunk.n), name: e.name, category: c.label });
}

// ---- fonts for the card renderer (resvg reads TTF, the web fonts are WOFF2) ----
const fontDir = join(ROOT, 'node_modules', '.cache', 'swell-fonts');
mkdirSync(fontDir, { recursive: true });
const fontFiles: string[] = [];
// resvg cannot pick a weight inside a variable font, so the cards use three static Nunito weights
for (const w of [600, 800, 900]) {
  const out = `nunito-${w}.ttf`;
  const target = join(fontDir, out);
  if (!existsSync(target)) writeFileSync(target, Buffer.from(await wawoff2.decompress(readFileSync(join(ROOT, 'scripts', 'og-fonts', `nunito-${w}.woff2`)))));
  fontFiles.push(target);
}
const render = (svg: string, width = 1200) =>
  new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Nunito' } }).render().asPng();

// ---- share cards ----
const COLOR: Record<Stage, string> = { emerging: '#6ee0c4', rising: '#5bb4ff', peaking: '#ff7a4a', fading: '#b79cf0', steady: '#8fa9b0' };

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
    <rect width="1200" height="630" fill="#0a0c11"/>
    <path d="M72 92c18 0 22-44 40-44s22 44 40 44 22-26 36-26" fill="none" stroke="#ff7a4a" stroke-width="7" stroke-linecap="round"/>
    <text x="236" y="90" font-family="Nunito" font-weight="900" font-size="52" fill="#e8f1ee">Swell</text>
    <text x="1128" y="86" font-family="Nunito" font-weight="600" font-size="20" fill="#8fa9b0" text-anchor="end" letter-spacing="3">TREND LIFECYCLE</text>
    <text x="72" y="190" font-family="Nunito" font-weight="600" font-size="24" fill="#8fa9b0" letter-spacing="4">${esc(category.toUpperCase())}</text>
    <text x="72" y="${190 + size * 0.9}" font-family="Nunito" font-weight="900" font-size="${size}" fill="#e8f1ee">${esc(name)}</text>
    <circle cx="86" cy="${190 + size * 0.9 + 52}" r="11" fill="${c}"/>
    <text x="112" y="${190 + size * 0.9 + 60}" font-family="Nunito" font-size="30" font-weight="800" fill="${c}" letter-spacing="3">${STAGE_LABEL[a.stage].toUpperCase()}</text>
    <text x="${112 + STAGE_LABEL[a.stage].length * 24 + 24}" y="${190 + size * 0.9 + 60}" font-family="Nunito" font-weight="600" font-size="30" fill="#8fa9b0">${esc(peakText(row))}</text>
    <path d="${band}" fill="#ff7a4a" fill-opacity=".13"/>
    <path d="M${X(n - 1)} ${Y(vals[n - 1])}${a.forecast.mid.map((v, k) => `L${X(n + k).toFixed(1)} ${Y(v).toFixed(1)}`).join('')}" fill="none" stroke="#ff7a4a" stroke-width="3.5"/>
    <path d="${line}" fill="none" stroke="#e8f1ee" stroke-width="3.5" stroke-linejoin="round"/>
    <text x="1128" y="470" font-family="Nunito" font-weight="900" font-size="190" fill="#e8f1ee" text-anchor="end">${a.window}</text>
    <text x="1128" y="510" font-family="Nunito" font-weight="600" font-size="22" fill="#8fa9b0" text-anchor="end" letter-spacing="3">WINDOW SCORE</text>
    <text x="72" y="610" font-family="Nunito" font-weight="600" font-size="20" fill="#8fa9b0">Real data: Wikipedia · Hacker News · Google Trends. Forecast accuracy is public.</text>
  </svg>`;
}

const home = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#0a0c11"/>
  <path d="M72 470c130 0 170-330 300-330s170 330 300 330 160-190 240-190" fill="none" stroke="#ff7a4a" stroke-width="10" stroke-linecap="round"/>
  <text x="72" y="130" font-family="Nunito" font-weight="900" font-size="150" fill="#e8f1ee">Swell</text>
  <text x="72" y="210" font-family="Nunito" font-weight="600" font-size="34" fill="#8fa9b0">Where every trend sits on its wave.</text>
  <text x="72" y="590" font-family="Nunito" font-weight="600" font-size="24" fill="#8fa9b0">${analyses.size} trends · real data · public forecast ledger</text></svg>`;

put('og/home.png', render(home));
for (const id of analyses.keys()) put(`og/${id}.png`, render(card(id)));

// ---- icons ----
const icon = readFileSync(join(ROOT, 'public', 'icon.svg'));
put('icon-192.png', render(icon.toString(), 192));
put('icon-512.png', render(icon.toString(), 512));

// ---- one HTML page per route ----
const shell = readFileSync(join(DIST, 'index.html'), 'utf8');
const DESC = 'Swell shows where every trend sits on its lifecycle (emerging, rising, peaking, fading) from public Wikipedia, Google Trends and Hacker News data, and keeps a public ledger of its own forecasts.';
function page(path: string, title: string, desc: string, image: string) {
  const url = SITE + path;
  const meta = `<link rel="canonical" href="${url}" /><meta property="og:type" content="website" /><meta property="og:site_name" content="Swell" /><meta property="og:title" content="${esc(title)}" /><meta property="og:description" content="${esc(desc)}" /><meta property="og:url" content="${url}" /><meta property="og:image" content="${SITE}og/${image}.png" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta name="twitter:card" content="summary_large_image" />`;
  const html = shell
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(desc)}" />`)
    .replace('<!--meta-->', meta);
  put(path ? `${path}index.html` : 'index.html', html);
}
page('', 'Swell: where every trend sits on its wave', DESC, 'home');
page('ledger/', 'Forecast ledger · Swell', 'Every Swell forecast, scored in public against what actually happened, including the misses.', 'home');
page('explore/', 'Search any topic · Swell', 'Look up any Wikipedia topic: how it is trending now, where it sits on the lifecycle wave, and its pageview history since 2015.', 'home');
page('markets/', 'Crypto: price next to attention · Swell', 'Crypto prices beside Wikipedia attention, and whether interest moves before the price.', 'home');
page('compare/', 'Compare trends · Swell', 'Put up to four trends on one axis, by date or aligned on each trend\u2019s peak.', 'home');
page('digest/', 'Weekly digest · Swell', 'What moved on the lifecycle wave in the last seven days, and how last week\u2019s calls turned out.', 'home');
page('map/', 'Opportunity map: which trends to act on \u00b7 Swell', 'Every tracked trend plotted by where it is on its wave and how far above normal its attention is, sorted into act now, watch, late and skip.', 'home');
page('landscape/', 'Trend landscape · Swell', 'All tracked trends as terrain: category, lifecycle phase and attention.', 'home');
page('about/', 'How Swell works · Swell', 'Sources, the attention index, the window score, forecasting method and known weaknesses.', 'home');
for (const [id, { a, name }] of analyses) {
  const row = { stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak };
  page(`t/${id}/`, `${name}: ${STAGE_LABEL[a.stage]}, window ${a.window} · Swell`, `${name} is ${STAGE_LABEL[a.stage].toLowerCase()}. ${peakText(row)}. Window score ${a.window} of 100, with history, forecast band and source breakdown.`, id);
}
copyFileSync(join(DIST, 'index.html'), join(DIST, '404.html'));

// ---- crawlers ----
const lastmod = index.updated.slice(0, 10);
const urls = ['', 'explore/', 'markets/', 'compare/', 'digest/', 'ledger/', 'map/', 'landscape/', 'about/', ...[...analyses.keys()].map((id) => `t/${id}/`)];
put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${SITE}${u}</loc><lastmod>${lastmod}</lastmod></url>`).join('')}</urlset>\n`);
// ---- feed: one entry per data day, the trends with the most climb left ----
const best = [...analyses].filter(([, { a }]) => a.window > 0).sort((x, y) => y[1].a.window - x[1].a.window).slice(0, 8);
const when = index.updated;
put('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Swell: trends with room left</title><id>${SITE}</id><updated>${when}</updated><link href="${SITE}" /><link rel="self" href="${SITE}feed.xml" />
<entry><title>${esc(`Swell, ${when.slice(0, 10)}: ${best.length} trends still climbing`)}</title><id>${SITE}#${when.slice(0, 10)}</id><updated>${when}</updated><link href="${SITE}" />
<content type="html">${esc(`<ol>${best.map(([id, { a, name }]) => `<li><a href="${SITE}t/${id}/">${esc(name)}</a>: ${STAGE_LABEL[a.stage]}, window ${a.window}, ${peakText({ stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak })}</li>`).join('')}</ol>`)}</content></entry></feed>\n`);
put('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`);

// ---- service worker ----
const files: string[] = [];
(function walk(d: string) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) {
      if (!/^(og|t)$/.test(f) || d !== DIST) walk(p);
    } else if (/\.(js|css|woff2|json|svg|png|webmanifest)$/.test(f) && f !== 'sw.js') files.push(relative(DIST, p).replaceAll('\\', '/'));
  }
})(DIST);
const shellFiles = ['', 'explore/', 'markets/', 'ledger/', 'compare/', 'digest/', 'map/', 'landscape/', 'about/'];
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
