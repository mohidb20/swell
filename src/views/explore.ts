import { analyzeSeries, BASE, load } from '../app/engine.ts';
import { dateAt, esc, fmtDate, peakText, STAGE_LABEL, stageBadge } from '../app/format.ts';
import { go } from '../app/router.ts';
import type { View } from '../app/router.ts';
import { catalog, entity, extras, history, languages, news, suggest, summary, topArticles, viewsRange } from '../app/wiki.ts';
import type { Summary } from '../app/wiki.ts';
import { bucket, byYear, iso, modelInput, stats } from '../core/explore.ts';
import type { Hist } from '../core/explore.ts';
import { pulse } from '../core/forecast.ts';
import { around, classify, comparables, KIND_LABEL, lift, pattern, POST, PRE, RELEASE_KINDS, releaseOn } from '../core/release.ts';
import type { Analysis } from '../core/types.ts';
import { drawChart, drawLedgerChart } from './chart.ts';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en');
const signed = (p: number | null) => (p == null ? 'n/a' : `${p >= 0 ? '+' : '−'}${Math.round(Math.abs(p) * 100)}%`);
const longDate = (ms: number) => new Date(ms).toLocaleDateString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayDate = (s: string) => new Date(s).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const href = (t: string) => `${BASE}explore/?q=${encodeURIComponent(t)}`;

const RANGES = [
  { id: '3m', label: '3 months', days: 90, step: 1 },
  { id: '1y', label: '1 year', days: 365, step: 1 },
  { id: '5y', label: '5 years', days: 1826, step: 7 },
  { id: 'all', label: 'All time', days: Infinity, step: 30 },
] as const;

export default async function view(root: HTMLElement): Promise<View> {
  const q = new URLSearchParams(location.search).get('q')?.trim() ?? '';
  let alive = true;
  const cleanup: (() => void)[] = [];

  root.innerHTML = `
    <section class="hero"><p class="eyebrow">Search</p>
      <h1>Look up any topic.</h1>
      <p class="muted">Every English Wikipedia article, from 2015 to yesterday: how it is doing now, where it sits on the wave, and how it got here.</p></section>
    <form class="sbox" role="search" id="f">
      <label class="sr" for="q">Search a topic</label>
      <input id="q" type="search" role="combobox" aria-expanded="false" aria-controls="sugg" aria-autocomplete="list" placeholder="Try Taylor Swift, Bitcoin, Eurovision…" autocomplete="off" spellcheck="false" value="${esc(q)}" />
      <button class="btn" type="submit">Search</button>
      <ul id="sugg" role="listbox" hidden></ul>
    </form>
    <div id="out" role="status" aria-live="polite"></div>`;

  const input = root.querySelector<HTMLInputElement>('#q')!;
  const list = root.querySelector<HTMLUListElement>('#sugg')!;
  const out = root.querySelector<HTMLElement>('#out')!;

  /* ---- autocomplete ---- */
  let items: string[] = [];
  let sel = -1;
  let timer = 0;
  let ctl: AbortController | undefined;
  const drawList = () => {
    list.hidden = !items.length;
    input.setAttribute('aria-expanded', String(!!items.length));
    input.setAttribute('aria-activedescendant', sel >= 0 ? `s-${sel}` : '');
    list.innerHTML = items.map((t, i) => `<li role="option" id="s-${i}" aria-selected="${i === sel}" data-i="${i}">${esc(t)}</li>`).join('');
  };
  const close = () => ((items = []), (sel = -1), drawList());
  const choose = (t: string) => {
    input.value = t;
    close();
    void go(href(t));
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const v = input.value.trim();
    if (v.length < 2) return close();
    timer = window.setTimeout(async () => {
      ctl?.abort();
      ctl = new AbortController();
      try {
        items = await suggest(v, ctl.signal);
        sel = -1;
        if (alive) drawList();
      } catch {
        /* aborted by a newer keystroke, or offline: no suggestions is fine */
      }
    }, 180);
  });
  input.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
      e.preventDefault();
      // -1 is "the typed text itself", so the cycle has one more stop than there are suggestions
      sel = e.key === 'ArrowDown' ? (sel + 1 < items.length ? sel + 1 : -1) : sel > -1 ? sel - 1 : items.length - 1;
      drawList();
    } else if (e.key === 'Enter' && sel >= 0) {
      e.preventDefault();
      choose(items[sel]);
    } else if (e.key === 'Escape' && items.length) {
      e.preventDefault();
      close();
    }
  });
  input.addEventListener('blur', () => setTimeout(() => alive && close(), 120));
  list.addEventListener('pointerdown', (e) => {
    e.preventDefault(); // keep focus in the input so blur does not close the list first
    const li = (e.target as Element).closest<HTMLElement>('li');
    if (li) choose(items[Number(li.dataset.i)]);
  });
  root.querySelector('#f')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (v) choose(v);
  });

  /* ---- states ---- */
  const note = (html: string) => (out.innerHTML = `<p class="note">${html}</p>`);
  async function suggestions(term: string) {
    const s = await suggest(term).catch(() => []);
    return s.length ? `<p class="muted">Did you mean:</p><div class="chips">${s.map((t) => `<a class="chip" href="${href(t)}">${esc(t)}</a>`).join('')}</div>` : '';
  }

  async function home() {
    const [top, boot, ex] = await Promise.all([topArticles().catch(() => []), load(), extras()]);
    if (!alive) return;
    const tracked = boot.rows.filter((r) => r.stage !== 'steady').sort((a, b) => b.window - a.window).slice(0, 8);
    out.innerHTML = `${top.length ? `<section class="section"><h2>Most viewed on Wikipedia yesterday</h2><div class="chips">${top.map((t) => `<a class="chip" href="${href(t)}">${esc(t)}</a>`).join('')}</div></section>` : ''}
${ex && Object.keys(ex.trending).length ? `<section class="section"><h2>Trending on Google right now</h2>
        <div class="chips" id="geos" role="group" aria-label="Country">${Object.keys(ex.trending).map((g, i) => `<button class="chip" type="button" data-g="${g}" aria-pressed="${i === 0}">${g}</button>`).join('')}</div>
        <ul class="trend-list" id="tl"></ul></section>` : ''}
      <section class="section"><h2>Tracked on Swell</h2><p class="muted">These have all three sources and a public forecast record. <a href="${BASE}">See all ${boot.rows.length}</a>.</p>
      <div class="chips">${tracked.map((r) => `<a class="chip" href="${BASE}t/${r.id}/">${esc(r.name)}</a>`).join('')}</div></section>`;
    const tl = out.querySelector<HTMLElement>('#tl');
    if (ex && tl) {
      const fill = (g: string) =>
        (tl.innerHTML = ex.trending[g].map((t) => `<li><a href="${href(t.t)}">${esc(t.t)}</a> <span class="muted">${esc(t.v)} searches</span>${t.n ? `<small class="muted">${esc(t.n)}</small>` : ''}</li>`).join(''));
      fill(Object.keys(ex.trending)[0]);
      out.querySelector('#geos')!.addEventListener('click', (e) => {
        const b = (e.target as Element).closest<HTMLButtonElement>('[data-g]');
        if (!b) return;
        out.querySelectorAll('#geos button').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
        fill(b.dataset.g!);
      });
    }
  }

  async function show(term: string) {
    out.innerHTML = `<p class="muted">Looking up “${esc(term)}”…</p>`;
    const s = await summary(term);
    if (!alive) return;
    if (!s) return void (out.innerHTML = `<p class="note"><b>No Wikipedia article called “${esc(term)}”.</b></p>${await suggestions(term)}`);
    if (s.type === 'disambiguation') return void (out.innerHTML = `<p class="note"><b>“${esc(s.title)}” can mean several things.</b> Pick the one you want.</p>${await suggestions(s.title)}`);
    const h = await history(s.key);
    if (!alive) return;
    if (!h || h.views.length < 30) return note(`<b>Not enough pageview history for “${esc(s.title)}”.</b> It needs at least 30 days; the article may be new or have been renamed.`);
    const m = modelInput(h);
    const [a, boot] = await Promise.all([analyzeSeries(s.title, m.series, m.scale), load()]);
    if (!alive) return;
    render(s, h, a, m.scale, boot.rows.find((r) => r.name.toLowerCase() === s.title.toLowerCase()));
  }

  /** Redraws for charts that arrive after the page does. */
  const extra: (() => void)[] = [];

  /** What the topic is, what is coming, news and language editions: each fills in on its own, and a failure only affects its own section. */
  async function enrich(s: Summary, h: Hist, avg30: number) {
    const slot = (id: string) => out.querySelector<HTMLElement>(`#${id}`)!;
    const say = (id: string, html: string) => alive && (slot(id).innerHTML = html);
    const fail = (id: string, title: string) => (err: unknown) => say(id, `<h2>${title}</h2><p class="muted">Not available right now: ${esc(String((err as Error).message ?? err))}.</p>`);

    void (async () => {
      const e = s.item ? await entity(s.item).catch(() => null) : null;
      if (!alive) return;
      const kind = classify(e?.kinds ?? []);
      const rel = e ? releaseOn(e.times, Date.now()) : null;
      const when = !rel ? '' : rel.days > 0 ? ` · releases ${dayDate(rel.date)}, in ${rel.days} ${rel.days === 1 ? 'day' : 'days'}` : rel.days === 0 ? ' · releases today' : ` · released ${dayDate(rel.date)}`;
      slot('facts').textContent = kind === 'other' && !rel ? '' : KIND_LABEL[kind] + when;
      if (!e || !rel || rel.days <= 0 || !RELEASE_KINDS.includes(kind)) return;
      const box = slot('soon');
      const level = h.views.slice(-7).reduce((a, b) => a + b, 0) / 7;
      const head = `<h2 id="h-soon">Coming up</h2><p>${esc(s.title)} ${rel.days === 1 ? 'comes out tomorrow' : `comes out in ${rel.days} days`} (${dayDate(rel.date)}). It is getting ${whole.format(Math.round(level))} views a day now. The stage above only looks backwards at earlier buzz; a release date is an event the lifecycle model cannot see.</p>`;
      box.hidden = false;
      if (rel.days > PRE - 7) return void (box.innerHTML = `${head}<p class="muted">That is too far out to compare with the run-up of past releases.</p>`);
      box.innerHTML = `${head}<p class="muted">Comparing with past releases…</p>`;
      const cat = (await catalog().catch(() => null))?.[kind as 'film' | 'game' | 'album'] ?? [];
      const picks = comparables(cat, { title: s.title, links: e.links }, Date.now(), 12);
      const day = (d: string, n: number) => iso(Date.parse(d) + n * 864e5);
      const got: ({ p: (typeof picks)[number]; l: ReturnType<typeof lift> } | null)[] = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          while (next < picks.length) {
            const p = picks[next++];
            const hist = await viewsRange(p.t.replaceAll(' ', '_'), day(p.d, -PRE - 1), day(p.d, POST + 1)).catch(() => null);
            got.push(hist ? { p, l: lift(around(hist, p.d), rel.days) } : null);
          }
        }),
      );
      if (!alive) return;
      const rows = got.filter((g): g is NonNullable<typeof g> => !!g && !!g.l).sort((a, b) => b.p.l - a.p.l);
      const pat = pattern(rows.map((r) => r.l));
      const unit = KIND_LABEL[kind].toLowerCase();
      box.innerHTML = !pat
        ? `${head}<p class="muted">Not enough comparable past ${unit}s with usable history to say how this one might rise.</p>`
        : `${head}<p>Among ${pat.n} past ${unit}s with similar global reach, views peaked at a median <b>${pat.median.toFixed(1)}×</b> the level ${rel.days} days before release (the middle half: ${pat.lo.toFixed(1)}× to ${pat.hi.toFixed(1)}×), usually ${pat.offset === 0 ? 'on release day' : `${pat.offset} ${pat.offset === 1 ? 'day' : 'days'} after`}. For scale, that would be about ${compact.format(level * pat.median)} views a day at the peak. It is a pattern from past titles, not a forecast: franchise, marketing and reviews move individual cases a long way.</p>
          <details class="fold"><summary>The ${pat.n} releases it is based on</summary><div class="scroll-x" tabindex="0" role="region" aria-label="Comparable releases, scrolls sideways"><table class="ltable"><thead><tr><th>Title</th><th>Released</th><th>Peak vs ${rel.days} days before</th><th>Peak day</th></tr></thead><tbody>${rows
            .map((r) => `<tr><td><a href="${href(r.p.t)}">${esc(r.p.t)}</a></td><td>${dayDate(r.p.d)}</td><td>${r.l!.ratio.toFixed(1)}×</td><td>${r.l!.offset === 0 ? 'release day' : `+${r.l!.offset} days`}</td></tr>`)
            .join('')}</tbody></table></div></details>`;
    })().catch(fail('soon', 'Coming up'));

    void news(s.title.replace(/\s*\(.*?\)\s*/g, ' ').trim())
      .then((pts) => {
        if (!alive) return;
        if (!pts) return say('news', `<h2 id="h-news">In the news</h2><p class="muted">No worldwide news coverage found for “${esc(s.title)}” in the last three months.</p>`);
        say('news', `<h2 id="h-news">In the news</h2><p class="muted">Share of worldwide news articles mentioning the phrase, per day for three months (GDELT). Phrase matching, so a name shared with something else will be mixed in.</p><div class="chartbox"><canvas id="newsc" role="img" aria-label="News coverage of ${esc(s.title)} over three months"></canvas></div>`);
        const c = slot('newsc') as HTMLCanvasElement;
        const f = () => drawLedgerChart(c, pts, { xLabel: (x) => fmtDate(new Date(x)), fmt: (y) => `${+y.toPrecision(2)}%` });
        extra.push(f);
        f();
      })
      .catch(fail('news', 'In the news'));

    void (async () => {
      const PREF = ['de', 'fr', 'es', 'ja', 'pt', 'ru', 'it', 'zh', 'ar', 'hi', 'ko', 'tr', 'id', 'pl', 'nl'];
      const links = await languages(s.title);
      const chosen = PREF.map((l) => links.find((x) => x.lang === l)).filter((x): x is { lang: string; title: string } => !!x).slice(0, 8);
      if (!chosen.length) return say('world', `<h2 id="h-world">Around the world</h2><p class="muted">No other language editions for this article.</p>`);
      const from = iso(Date.now() - 31 * 864e5);
      const to = iso(Date.now() - 864e5);
      const rows = (
        await Promise.all(
          chosen.map(async (c) => {
            const v = await viewsRange(c.title.replaceAll(' ', '_'), from, to, c.lang).catch(() => null);
            return v && v.views.length ? { lang: c.lang, avg: v.views.reduce((a, b) => a + b, 0) / 30 } : null;
          }),
        )
      ).filter((r): r is { lang: string; avg: number } => !!r);
      const all = [{ lang: 'en', avg: avg30 }, ...rows].sort((a, b) => b.avg - a.avg);
      const top = all[0].avg || 1;
      const name = new Intl.DisplayNames(['en'], { type: 'language' });
      say('world', `<h2 id="h-world">Around the world</h2><p class="muted">Average views a day over the last 30 days, by Wikipedia language edition. A language is not a country (Spanish covers Spain and Latin America), and only the larger editions are checked.</p>
        <ul class="bars">${all.map((r) => `<li><span>${esc(name.of(r.lang) ?? r.lang)}</span><i style="--w:${((r.avg / top) * 100).toFixed(1)}%"></i><b>${compact.format(r.avg)}</b></li>`).join('')}</ul>`);
    })().catch(fail('world', 'Around the world'));
  }

  function render(s: Summary, h: Hist, a: Analysis, typical: number, tracked?: { id: string }) {
    const st = stats(h);
    const n = a.index.length;
    const start = iso(Date.parse(h.start) + (h.views.length - n) * 864e5);
    const fit = Array.from({ length: n + a.forecast.mid.length }, (_, t) => a.fit.base + a.fit.amp * pulse(t, a.fit.t0, a.fit.wl, a.fit.wr));
    const peakRow = { stage: a.stage, daysToPeak: a.daysToPeak, daysSincePeak: a.daysSincePeak };
    const years = byYear(h);
    const ext = (u: string, t: string) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    const k = encodeURIComponent(s.title);
    out.innerHTML = `
      <header class="dhead"><div><p class="eyebrow">${esc(s.description || 'Wikipedia article')}</p><h2 class="result-title">${esc(s.title)}</h2><p class="muted facts" id="facts"></p></div>
        <div class="row">${stageBadge(a.stage)}
          <span class="stat"><span class="big">${a.window}</span><small>Window score, 0-100</small></span>
          <span class="stat"><span style="font-size:var(--step-1)">${esc(peakText(peakRow))}</span><small>Confidence: ${a.confidence}</small></span>
          <button class="btn" id="csv" type="button">Download CSV</button></div></header>
      ${tracked ? `<p class="note">Swell tracks this topic with three sources and a public forecast record. <a href="${BASE}t/${tracked.id}/">Open the full view</a>.</p>` : ''}
      <div class="grid c4">
        <div class="stat"><span class="big">${compact.format(st.avg30)}</span><small>views a day, last 30 days</small></div>
        <div class="stat"><span class="big">${signed(st.vsPrev)}</span><small>vs the 30 days before</small></div>
        <div class="stat"><span class="big">${signed(st.vsYear)}</span><small>vs the same time last year</small></div>
        <div class="stat"><span class="big">${compact.format(st.peak.views)}</span><small>all-time peak, ${dayDate(st.peak.date)}</small></div></div>
      <section class="section" id="soon" hidden aria-labelledby="h-soon"></section>
      <section class="section" aria-labelledby="h-now"><h2 id="h-now">Where it is now</h2>
        <p class="muted">Last ${n} days and a ${a.forecast.mid.length}-day forecast. 1.0 is this article's typical level over the past year (${whole.format(Math.round(typical))} views a day).</p>
        <div class="chartbox"><canvas id="now" role="img" aria-label="Attention index for ${esc(s.title)} over the last ${n} days with a forecast band. ${esc(STAGE_LABEL[a.stage])}. ${esc(peakText(peakRow))}."></canvas>
          <div class="legend"><span style="--c:var(--text)"><i></i>Observed</span><span style="--c:var(--muted)"><i class="dash"></i>Fitted lifecycle curve</span><span style="--c:var(--peaking)"><i></i>Forecast</span><span style="--c:var(--peaking)"><i class="band"></i>80% band</span></div></div></section>
      <section class="section" aria-labelledby="h-hist"><h2 id="h-hist">How it got here</h2>
        <div class="chips" id="ranges" role="group" aria-label="Time range">${RANGES.map((r) => `<button class="chip" type="button" data-r="${r.id}" aria-pressed="${r.id === '1y'}">${r.label}</button>`).join('')}</div>
        <p class="muted" id="rnote"></p>
        <div class="chartbox"><canvas id="hist" role="img" aria-label="Daily pageviews for ${esc(s.title)}"></canvas></div></section>
      <section class="section" id="news" aria-labelledby="h-news"><h2 id="h-news">In the news</h2><p class="muted">Looking…</p></section>
      <section class="section" id="world" aria-labelledby="h-world"><h2 id="h-world">Around the world</h2><p class="muted">Looking…</p></section>
      <section class="section" aria-labelledby="h-year"><h2 id="h-year">Year by year</h2>
        <div class="scroll-x" tabindex="0" role="region" aria-label="Pageviews by year, scrolls sideways"><table class="ltable"><thead><tr><th>Year</th><th>Average a day</th><th>Total views</th><th>Busiest day</th></tr></thead><tbody>
        ${[...years].reverse().map((y) => `<tr><td>${y.year}${y.days < 360 ? ` <span class="muted">(${y.days} days)</span>` : ''}</td><td>${whole.format(Math.round(y.avg))}</td><td>${whole.format(y.total)}</td><td>${dayDate(y.peakDate)}: ${whole.format(y.peak)}</td></tr>`).join('')}</tbody></table></div></section>
      <p class="muted fine">Daily views by people (not crawlers) on English Wikipedia, from the Wikimedia pageviews API, ${st.days.toLocaleString()} days since ${dayDate(h.start)}. Wikipedia attention is one signal: tracked trends blend it with Google Trends and Hacker News, and this live lookup cannot, because those have no browser-readable API. The model is the same, but a lookup has no forecast ledger yet. Elsewhere: ${ext(`https://en.wikipedia.org/wiki/${encodeURIComponent(s.key)}`, 'the article')}, ${ext(`https://trends.google.com/trends/explore?q=${k}`, 'Google Trends')}, ${ext(`https://hn.algolia.com/?type=story&q=${k}`, 'Hacker News')}.</p>`;

    const now = out.querySelector<HTMLCanvasElement>('#now')!;
    const hist = out.querySelector<HTMLCanvasElement>('#hist')!;
    let range: (typeof RANGES)[number] = RANGES[1];
    const draw = () => {
      extra.forEach((f) => f());
      drawChart(now, { analysis: a, fit, hover: null }, (i) => fmtDate(dateAt(start, i)));
      const days = Math.min(range.days, h.views.length);
      const slice: Hist = { start: iso(Date.parse(h.start) + (h.views.length - days) * 864e5), views: h.views.slice(-days) };
      const pts = range.step === 1 ? slice.views.map((y, i) => ({ x: Date.parse(slice.start) + i * 864e5, y })) : bucket(slice, range.step);
      drawLedgerChart(hist, pts, { xLabel: range.days > 100 ? longDate : (x) => fmtDate(new Date(x)), fmt: (y) => compact.format(y) });
      out.querySelector('#rnote')!.textContent = range.step === 1 ? 'Views per day.' : `Average views per day, in ${range.step}-day steps.`;
    };
    out.querySelector('#ranges')!.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('[data-r]');
      if (!b) return;
      range = RANGES.find((r) => r.id === b.dataset.r)!;
      out.querySelectorAll('#ranges button').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
      draw();
    });
    out.querySelector('#csv')!.addEventListener('click', () => {
      const t0 = Date.parse(h.start);
      const csv = 'date,views\n' + h.views.map((v, i) => `${iso(t0 + i * 864e5)},${v}`).join('\n') + '\n';
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `${s.key}-pageviews.csv` });
      link.click();
      URL.revokeObjectURL(link.href);
    });
    const ro = new ResizeObserver(draw);
    ro.observe(now);
    addEventListener('swell-theme', draw);
    cleanup.push(() => (ro.disconnect(), removeEventListener('swell-theme', draw)));
    draw();
    void enrich(s, h, st.avg30);
  }

  (q ? show(q) : home()).catch((err) => {
    if (alive) note(`<b>Could not reach Wikipedia.</b> ${esc(String(err.message ?? err))}. Check your connection and <a href="${href(q)}">try again</a>.`);
  });

  return {
    title: q ? `${q}: how it is trending · Swell` : 'Search any topic · Swell',
    dispose: () => {
      alive = false;
      clearTimeout(timer);
      ctl?.abort();
      cleanup.forEach((f) => f());
    },
  };
}
