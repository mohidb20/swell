import { analyzeSeries, BASE } from '../app/engine.ts';
import { coin, searchCoins, topCoins } from '../app/coins.ts';
import type { Coin } from '../app/coins.ts';
import { esc, fmtDate, peakText, SKEL, stageBadge } from '../app/format.ts';
import { go } from '../app/router.ts';
import type { View } from '../app/router.ts';
import { history, summary } from '../app/wiki.ts';
import { modelInput } from '../core/explore.ts';
import type { Hist } from '../core/explore.ts';
import { align, changeOver, leadLag, strength } from '../core/markets.ts';
import { drawLedgerChart } from './chart.ts';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
// three significant digits keep axis labels inside the chart's left margin
const axis = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 });
const usd = (p: number) => (p >= 1 ? p.toLocaleString('en', { style: 'currency', currency: 'USD' }) : `$${+p.toPrecision(3)}`);
const signed = (p: number | null) => (p == null ? 'n/a' : `${p >= 0 ? '+' : '−'}${(Math.abs(p) * 100).toFixed(Math.abs(p) < 0.1 ? 1 : 0)}%`);
const href = (id: string) => `${BASE}markets/?c=${encodeURIComponent(id)}`;
const RANGES = [{ id: '3m', label: '3 months', days: 90 }, { id: '1y', label: '12 months', days: 365 }] as const;

export default async function view(root: HTMLElement): Promise<View> {
  const id = new URLSearchParams(location.search).get('c')?.trim() ?? '';
  let alive = true;
  let timer = 0;
  const cleanup: (() => void)[] = [];

  root.innerHTML = `
    <section class="hero${id ? ' tucked' : ''}"><p class="eyebrow">Crypto</p>
      <h1>Price next to attention.</h1>
      <p class="muted">Prices from CoinGecko, attention from Wikipedia pageviews. Does interest move before the price, after it, or not at all? Not financial advice.</p></section>
    <form class="sbox" role="search" id="f">
      <label class="sr" for="q">Search a coin</label>
      <input id="q" type="search" list="coins" placeholder="Try Bitcoin, Solana, Dogecoin…" autocomplete="off" spellcheck="false" />
      <datalist id="coins"></datalist>
      <button class="btn" type="submit">Search</button>
    </form>
    <div id="out" class="hold" role="status" aria-live="polite"></div>`;
  const input = root.querySelector<HTMLInputElement>('#q')!;
  const list = root.querySelector<HTMLDataListElement>('#coins')!;
  const out = root.querySelector<HTMLElement>('#out')!;
  const note = (html: string) => (out.innerHTML = `<p class="note">${html}</p>`);

  let hits: { id: string; name: string; symbol: string }[] = [];
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const v = input.value.trim();
    if (v.length < 2) return;
    timer = window.setTimeout(async () => {
      try {
        hits = await searchCoins(v);
        if (alive) list.innerHTML = hits.map((h) => `<option value="${esc(h.name)}">${esc(h.symbol)}</option>`).join('');
      } catch {
        /* suggestions are optional */
      }
    }, 300);
  });
  root.querySelector('#f')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    try {
      const found = hits.find((h) => h.name.toLowerCase() === v.toLowerCase()) ?? (await searchCoins(v))[0];
      if (found) void go(href(found.id));
      else note(`<b>No coin matches “${esc(v)}”.</b>`);
    } catch (err) {
      note(`<b>${esc((err as Error).message)}.</b>`);
    }
  });

  async function home() {
    out.innerHTML = `<p class="muted">Loading the top coins…</p>${SKEL}`;
    const top = await topCoins();
    if (!alive) return;
    out.innerHTML = `<section class="section"><h2>Largest by market value</h2>
      <div class="scroll-x" tabindex="0" role="region" aria-label="Top coins, scrolls sideways"><table class="ltable coins"><thead><tr><th>Coin</th><th>Price</th><th>24 hours</th><th>7 days</th></tr></thead><tbody>
      ${top.map((c, i) => `<tr${i >= 10 ? ' hidden data-more' : ''}><td><a href="${href(c.id)}">${esc(c.name)}</a> <span class="muted">${esc(c.symbol)}</span></td><td>${usd(c.price)}</td><td>${signed(c.d1)}</td><td>${signed(c.d7)}</td></tr>`).join('')}</tbody></table></div>
      ${top.length > 10 ? `<button class="btn" id="morecoins" type="button">Show ${top.length - 10} more</button>` : ''}</section>`;
    out.querySelector('#morecoins')?.addEventListener('click', (e) => {
      out.querySelectorAll('tr[data-more]').forEach((r) => r.removeAttribute('hidden'));
      (e.currentTarget as HTMLElement).remove();
    });
  }

  async function show(coinId: string) {
    out.innerHTML = `<p class="muted">Loading…</p>${SKEL}`;
    const c = await coin(coinId);
    if (!alive) return;
    if (!c || c.history.length < 30) return note(`<b>No data for “${esc(coinId)}”.</b> Use the search box to find the coin.`);
    // the coin's Wikipedia article is its attention signal; the plain name is usually it, with "(cryptocurrency)" as the fallback
    let hist: Hist | null = null;
    let article = '';
    for (const t of [c.name, `${c.name} (cryptocurrency)`]) {
      const s = await summary(t).catch(() => null);
      if (!s || s.type === 'disambiguation') continue;
      const h = await history(s.key).catch(() => null);
      if (h && h.views.length > 90) (hist = h), (article = s.title);
      if (hist) break;
    }
    if (!alive) return;
    render(c, hist, article);
  }

  function render(c: Coin, hist: Hist | null, article: string) {
    const px = c.history;
    const joined = hist ? align(px, hist) : null;
    const ll = joined && joined.dates.length > 90 ? leadLag(joined.views, joined.price) : null;
    const dd = c.price / c.ath - 1;
    out.innerHTML = `
      <header class="dhead"><div><p class="eyebrow">${esc(c.symbol)}</p><h2 class="result-title">${esc(c.name)}</h2></div>
        <div class="row"><span class="stat"><span class="big">${usd(c.price)}</span><small>price now</small></span><span id="stage"></span></div></header>
      <div class="grid c4">
        <div class="stat"><span class="big">${signed(changeOver(px, 7))}</span><small>7 days</small></div>
        <div class="stat"><span class="big">${signed(changeOver(px, 30))}</span><small>30 days</small></div>
        <div class="stat"><span class="big">$${compact.format(c.cap)}</span><small>market value</small></div>
        <div class="stat"><span class="big">${signed(dd)}</span><small>from its all-time high of ${usd(c.ath)} (${new Date(c.athDate).toLocaleDateString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' })})</small></div></div>
      <section class="section" aria-labelledby="h-px"><h2 id="h-px">Price and attention</h2>
        <div class="chips" id="ranges" role="group" aria-label="Time range">${RANGES.map((r) => `<button class="chip" type="button" data-r="${r.id}" aria-pressed="${r.id === '1y'}">${r.label}</button>`).join('')}</div>
        <h3 class="chart-label">Price, US dollars</h3>
        <div class="chartbox"><canvas id="px" role="img" aria-label="Daily price of ${esc(c.name)}"></canvas></div>
        ${hist ? `<h3 class="chart-label">Attention: Wikipedia views a day for “${esc(article)}”</h3><div class="chartbox"><canvas id="att" role="img" aria-label="Daily Wikipedia views for ${esc(article)}"></canvas></div>` : '<p class="muted">No Wikipedia article with enough history was found for this coin, so there is no attention line.</p>'}</section>
      ${
        ll
          ? `<section class="section" aria-labelledby="h-ll"><h2 id="h-ll">Does attention lead price?</h2>
        <p>Comparing day-to-day changes over ${ll.n} days, the best match is a correlation of ${ll.r.toFixed(2)}, which is ${strength(ll.r)}, ${ll.lag === 0 ? 'on the same day' : ll.lag > 0 ? `with price following attention by ${ll.lag} ${ll.lag === 1 ? 'day' : 'days'}` : `with attention following price by ${-ll.lag} ${ll.lag === -1 ? 'day' : 'days'}`}. Same-day correlation is ${ll.same.toFixed(2)}.</p>
        <p class="muted fine">A description of the past year, not a signal. Correlations this size appear by chance in a year of daily data, attention often reacts to a price move rather than causing one, and nothing here says what will happen next.</p></section>`
          : ''
      }
      <p class="muted fine">Prices: CoinGecko, daily close, last 12 months. Attention: English Wikipedia user pageviews. Not financial advice.</p>`;
    if (hist) {
      const m = modelInput(hist);
      void analyzeSeries(article, m.series, m.scale).then((a) => {
        const el = out.querySelector('#stage');
        if (alive && el) el.innerHTML = `${stageBadge(a.stage)} <span class="muted">attention, ${peakText(a)}</span>`;
      });
    }
    const pxC = out.querySelector<HTMLCanvasElement>('#px')!;
    const attC = out.querySelector<HTMLCanvasElement>('#att');
    let days = 365;
    const draw = () => {
      const from = px[Math.max(0, px.length - days)].date;
      const xs = px.filter((p) => p.date >= from);
      drawLedgerChart(pxC, xs.map((p) => ({ x: Date.parse(p.date), y: p.price })), { xLabel: (x) => fmtDate(new Date(x)), fmt: (y) => `$${axis.format(y)}`, ymin: Math.min(...xs.map((p) => p.price)) * 0.95 });
      if (attC && hist) {
        const t0 = Date.parse(hist.start);
        // days Wikipedia has not published yet are left off, not drawn as zero
        const pts = xs.flatMap((p) => {
          const y = hist.views[Math.round((Date.parse(p.date) - t0) / 864e5)];
          return y == null ? [] : [{ x: Date.parse(p.date), y }];
        });
        drawLedgerChart(attC, pts, { xLabel: (x) => fmtDate(new Date(x)), fmt: (y) => axis.format(y) });
      }
    };
    out.querySelector('#ranges')!.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('[data-r]');
      if (!b) return;
      days = RANGES.find((r) => r.id === b.dataset.r)!.days;
      out.querySelectorAll('#ranges button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      draw();
    });
    const ro = new ResizeObserver(draw);
    ro.observe(pxC);
    addEventListener('swell-theme', draw);
    cleanup.push(() => (ro.disconnect(), removeEventListener('swell-theme', draw)));
    draw();
  }

  (id ? show(id) : home()).catch((err: Error) => alive && note(`<b>${esc(err.message)}.</b> <a href="${BASE}markets/${id ? `?c=${encodeURIComponent(id)}` : ''}">Try again</a>.`));

  return {
    title: id ? `${id}: price and attention · Swell` : 'Crypto: price next to attention · Swell',
    dispose: () => {
      alive = false;
      clearTimeout(timer);
      cleanup.forEach((f) => f());
    },
  };
}
