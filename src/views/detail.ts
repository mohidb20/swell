import { BASE, detail, ledger, load, similar } from '../app/engine.ts';
import { extras, regions } from '../app/wiki.ts';
import { dateAt, downloadCsv, esc, fmtDate, fmtIso, num, pct, peakText, SKEL, STAGE_LABEL, stageBadge } from '../app/format.ts';
import type { View } from '../app/router.ts';
import { pulse } from '../core/forecast.ts';
import { FOLLOW, WINDOW } from '../core/similar.ts';
import { SOURCES, WEIGHTS } from '../core/types.ts';
import type { Source } from '../core/types.ts';
import { toast } from '../app/toast.ts';
import { toggleWatch, watched } from '../app/watch.ts';
import { drawChart, drawMini, geometry } from './chart.ts';

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const SRC_LABEL: Record<Source, string> = { wiki: 'Wikipedia pageviews', trends: 'Google Trends', hn: 'Hacker News stories' };
const SRC_UNIT: Record<Source, string> = { wiki: 'views / day', trends: 'relative interest', hn: 'stories / day' };
const SRC_COLOR: Record<Source, string> = { wiki: '--rising', trends: '--emerging', hn: '--peaking' };

function extLink(source: Source, key: string): string {
  const k = encodeURIComponent(key.replaceAll('"', ''));
  const href = {
    wiki: `https://en.wikipedia.org/wiki/${encodeURIComponent(key)}`,
    hn: `https://hn.algolia.com/?type=story&q=${k}`,
    trends: `https://trends.google.com/trends/explore?q=${k}`,
  }[source];
  return `<a href="${href}" target="_blank" rel="noopener noreferrer">${esc(key.replaceAll('_', ' '))}</a>`;
}

export default async function view(root: HTMLElement, params: Record<string, string>): Promise<View> {
  const [boot, d] = await Promise.all([load(), detail(params.id)]);
  if (!d) {
    root.innerHTML = `<div class="prose"><h1>Trend not found</h1><p class="muted">There is no trend with the ID <code>${esc(params.id)}</code>. It may have left the tracked set, since auto-detected trends rotate out. <a href="${BASE}">Back to the wave</a>.</p></div>`;
    return { title: 'Trend not found · Swell' };
  }
  const { entity: e, analysis: a, series, start, n, backtest: bt, quality: q } = d;
  const catLabel = boot.index.categories.find((c) => c.id === e.category)?.label ?? e.category;
  const row = boot.rows.find((r) => r.id === e.id)!;
  const label = (i: number) => fmtDate(dateAt(start, i));
  const fit = Array.from({ length: n + a.forecast.mid.length }, (_, t) => a.fit.base + a.fit.amp * pulse(t, a.fit.t0, a.fit.wl, a.fit.wr));
  const confWhy = { low: 'few days inside the wave, or a wide range of plausible peaks', medium: 'some uncertainty about when the peak lands', high: 'the data pins the curve down well' }[a.confidence];

  const last = n - 1;
  const contrib = SOURCES.map((s) => {
    const v = series[s]?.[last] ?? series[s]?.[last - 1];
    const scale = e.scale[s];
    return v != null && scale ? { s, rel: v / scale, w: WEIGHTS[s] } : null;
  }).filter((x): x is { s: Source; rel: number; w: number } => !!x);
  const wsum = contrib.reduce((t, c) => t + c.w, 0) || 1;

  const own = bt.score;
  const btLine = own.n
    ? `On this trend's own history, Swell's 7-day forecasts landed inside the 80% band <b>${pct(own.coverage)}</b> of the time (${own.n} forecasts; a calibrated model scores about 80%). ${
        own.skill > 0 ? `It beat "tomorrow looks like today" by ${pct(own.skill)}.` : `<b class="bad">It did not beat "tomorrow looks like today"</b> (${pct(own.skill)}).`
      }`
    : 'Not enough history yet to backtest this trend.';

  root.innerHTML = `
    <p><a href="${BASE}" class="muted">← All trends</a></p>
    <header class="dhead">
      <div><p class="eyebrow"><a href="${BASE}c/${e.category}/">${esc(catLabel)}</a>${e.origin === 'detected' ? ' · auto-detected, first seen ' + fmtIso(e.firstSeen) : ''}</p>
      <h1>${esc(e.name)}</h1>${e.desc ? `<p class="muted desc">${esc(e.desc)}${e.wd ? ` · <a href="https://www.wikidata.org/wiki/${e.wd}" rel="noopener">Wikidata ${e.wd}</a>` : ''}</p>` : ''}</div>
      <div class="row">
        ${stageBadge(a.stage)}
        <span class="stat"><span class="big">${row.window}</span><small>Window score, 0-100</small></span>
        <span class="stat"><span style="font-size:var(--step-1)">${peakText(row)}</span><small>Confidence: ${a.confidence} (${confWhy})</small></span>
      </div>
      <div class="row acts">
        <a class="btn" href="${BASE}compare/?t=${e.id}">Compare</a>
        <button class="btn" id="watch" type="button" aria-pressed="${watched().has(e.id)}">Watch</button>
        <button class="btn" id="csv" type="button">Download CSV</button>
        <button class="btn" id="png" type="button">Download chart (PNG)</button>
        <button class="btn" id="share" type="button">Copy link</button>
      </div>
    </header>
    <p class="note">Data quality: <b>${q.grade}</b> (${q.score}/100). ${q.notes.length ? esc(q.notes.join(' ')) : 'Full recent coverage, enough volume, and more than one source.'}</p>
    <p class="note">${btLine} <a href="${BASE}ledger/">See the full ledger</a>.</p>
    <section class="section" aria-labelledby="h-chart">
      <h2 id="h-chart">Attention index and forecast</h2>
      <p class="readout" id="readout" aria-hidden="true">Hover or use the arrow keys to read values.</p>
      <div class="sr" id="live" aria-live="polite"></div>
      <div class="chartbox">
        <canvas id="chart" tabindex="0" role="img" aria-label="Chart of the attention index for ${esc(e.name)} over ${n} days with a 14-day forecast band. ${esc(STAGE_LABEL[a.stage])}. ${esc(peakText(row))}. Use left and right arrow keys to read values."></canvas>
        <div class="legend">
          <span style="--c:var(--text)"><i></i>Observed index (1.0 = typical)</span>
          <span style="--c:var(--muted)"><i class="dash"></i>Fitted lifecycle curve</span>
          <span style="--c:var(--peaking)"><i></i>Forecast</span>
          <span style="--c:var(--peaking)"><i class="band"></i>80% forecast band</span>
        </div>
      </div>
    </section>
    <section class="section" aria-labelledby="h-src">
      <h2 id="h-src">Source breakdown</h2>
      <div class="grid c3">
        ${SOURCES.map((s) => {
          const v = series[s];
          const c = contrib.find((x) => x.s === s);
          if (!v || !e.keys[s]) return `<div class="card src"><h3>${SRC_LABEL[s]}</h3><p class="muted">${e.keys[s] ? 'No data collected for this trend yet. ' + (s === 'trends' ? 'Google Trends has no official API; its unofficial endpoint was unavailable when this was collected.' : '') : 'Not a meaningful source for this trend.'}</p></div>`;
          const lastV = v[last] ?? v[last - 1];
          return `<div class="card src"><h3><span>${SRC_LABEL[s]}</span><span class="muted">${(100 * (c ? (c.w / wsum) : 0)).toFixed(0)}% of index</span></h3>
            <canvas data-src="${s}" role="img" aria-label="${SRC_LABEL[s]} for ${esc(e.name)}, latest ${lastV == null ? 'unknown' : Math.round(lastV)} ${SRC_UNIT[s]}"></canvas>
            <dl class="kv"><dt>Latest</dt><dd>${lastV == null ? 'n/a' : Math.round(lastV).toLocaleString()} ${SRC_UNIT[s]}</dd>
            <dt>vs typical</dt><dd>${c ? num(c.rel, 1) + '×' : 'n/a'}</dd>
            <dt>Source key</dt><dd>${extLink(s, e.keys[s]!)}</dd></dl></div>`;
        }).join('')}
      </div>
      <details class="fold"><summary>How the three sources are matched</summary><p class="muted" style="font-size:var(--step--1)">One trend ID, three spellings: ${SOURCES.filter((s) => e.keys[s]).map((s) => `${SRC_LABEL[s]} knows it as “${esc((e.keys[s] ?? '').replaceAll('_', ' ').replaceAll('"', ''))}”`).join('; ')}. The index averages the sources that have data on each day, weighted ${SOURCES.map((s) => `${Math.round(WEIGHTS[s] * 100)}% ${s === 'wiki' ? 'Wikipedia' : s === 'hn' ? 'HN' : 'Trends'}`).join(' / ')}.</p></details>
    </section>
    <section class="section" aria-labelledby="h-emb"><details class="sfold"><summary><h2 id="h-emb">Embed this trend on your site</h2></summary>
      <p class="muted">A small live card for this trend. Paste it into any page; it links back here.</p>
      <label class="sr" for="embcode">Embed code</label><textarea id="embcode" class="embcode" readonly rows="3">&lt;iframe src="${location.origin}${BASE}embed/${e.id}/" title="${esc(e.name)} on Swell" width="440" height="210" style="border:0;max-width:100%" loading="lazy"&gt;&lt;/iframe&gt;</textarea>
      <p><button class="btn" id="copyemb" type="button">Copy embed code</button></p></details></section>
    <section class="section" id="gt" hidden aria-labelledby="h-gt"></section>
    <section class="section" id="lg" hidden aria-labelledby="h-lg"></section>
    <section class="section" aria-labelledby="h-sim"><details class="sfold" id="simfold">
      <summary><h2 id="h-sim">Similar past trends</h2></summary>
      <p class="muted">Other trends whose last ${WINDOW} days had the closest shape to this one's (shape only, not size), and what they did in the ${FOLLOW} days after. These are analogies from the ${boot.rows.length} trends and ${n} days stored here, not forecasts.</p>
      <div class="grid c2" id="sim"><p class="muted">Looking…</p>${SKEL}</div>
    </details></section>
    <section class="section" aria-labelledby="h-led"><details class="sfold"><summary><h2 id="h-led">This trend's forecasts in the public ledger</h2></summary><div class="scroll-x" id="led" tabindex="0" role="region" aria-label="This trend's forecasts, scrolls sideways"><p class="muted">Loading…</p></div></details></section>`;

  const canvas = root.querySelector<HTMLCanvasElement>('#chart')!;
  const readout = root.querySelector<HTMLElement>('#readout')!;
  const live = root.querySelector<HTMLElement>('#live')!;
  let hover: number | null = null;
  const draw = () => {
    drawChart(canvas, { analysis: a, fit, hover }, label);
    root.querySelectorAll<HTMLCanvasElement>('canvas[data-src]').forEach((c) => {
      const s = c.dataset.src as Source;
      drawMini(c, series[s]!, getComputedStyle(document.documentElement).getPropertyValue(SRC_COLOR[s]).trim());
    });
  };
  const text = (i: number): string => {
    if (i < n) {
      const parts = SOURCES.filter((s) => series[s]?.[i] != null).map((s) => `${s === 'wiki' ? 'Wikipedia' : s === 'hn' ? 'HN' : 'Trends'} ${Math.round(series[s]![i]!).toLocaleString()}`);
      return `<b>${label(i)}</b> · index <b>${a.index[i] == null ? 'n/a' : num(a.index[i]!)}</b> · ${parts.join(' · ')}`;
    }
    const k = i - n;
    return `<b>${label(i)}</b> · forecast <b>${num(a.forecast.mid[k])}</b> (80% band ${num(a.forecast.low[k])} to ${num(a.forecast.high[k])}) · <span class="bad">not yet observed</span>`;
  };
  const set = (i: number | null, fromKeyboard = false) => {
    hover = i;
    readout.innerHTML = i == null ? 'Hover or use the arrow keys to read values.' : text(i);
    if (fromKeyboard && i != null) live.textContent = readout.textContent;
    draw();
  };
  const idxAt = (ev: PointerEvent) => geometry(canvas, a).at(ev.clientX - canvas.getBoundingClientRect().left);
  canvas.addEventListener('pointermove', (ev) => set(idxAt(ev)));
  canvas.addEventListener('pointerleave', () => set(null));
  canvas.addEventListener('keydown', (ev) => {
    const days = n + a.forecast.mid.length;
    const cur = hover ?? n - 1;
    const next = { ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: 0, End: days - 1 }[ev.key as 'Home'];
    if (ev.key === 'Escape') return set(null);
    if (next == null) return;
    ev.preventDefault();
    set(Math.max(0, Math.min(days - 1, next)), true);
  });
  const analogueDraws: (() => void)[] = [];
  const ro = new ResizeObserver(() => {
    draw();
    analogueDraws.forEach((f) => f());
  });
  ro.observe(canvas);
  // the mini charts have no width while their section is closed, so draw them when it opens
  root.querySelector('#simfold')!.addEventListener('toggle', () => analogueDraws.forEach((f) => f()));
  const onTheme = () => {
    draw();
    analogueDraws.forEach((f) => f());
  };
  addEventListener('swell-theme', onTheme);
  draw();

  root.querySelector('#watch')!.addEventListener('click', (ev) => {
    const on = toggleWatch(e.id);
    (ev.currentTarget as HTMLElement).setAttribute('aria-pressed', String(on));
    toast(on ? `Watching ${e.name}. Find it under Category on the home page.` : `Stopped watching ${e.name}`);
  });
  root.querySelector('#csv')!.addEventListener('click', () =>
    downloadCsv(`${e.id}.csv`, [
      ['date', 'attention_index', 'wikipedia_views', 'google_trends_relative', 'hacker_news_stories'],
      ...Array.from({ length: n }, (_, i) => [dateAt(start, i).toISOString().slice(0, 10), a.index[i], series.wiki?.[i] ?? null, series.trends?.[i] ?? null, series.hn?.[i] ?? null]),
    ]),
  );
  // A slide-ready image: the live chart plus a title line and a source line, so it is never an unlabelled picture.
  root.querySelector('#png')!.addEventListener('click', () => {
    const css = getComputedStyle(document.documentElement);
    const k = canvas.width / Math.max(1, canvas.clientWidth);
    const pad = 24 * k;
    const head = 84 * k;
    const foot = 44 * k;
    const out = document.createElement('canvas');
    out.width = canvas.width + pad * 2;
    out.height = canvas.height + head + foot;
    const g = out.getContext('2d')!;
    const font = css.getPropertyValue('--font-ui').trim() || 'sans-serif';
    g.fillStyle = css.getPropertyValue('--surface').trim() || '#fff';
    g.fillRect(0, 0, out.width, out.height);
    g.fillStyle = css.getPropertyValue('--text').trim() || '#000';
    g.font = `600 ${28 * k}px ${font}`;
    g.fillText(e.name, pad, pad + 26 * k);
    g.fillStyle = css.getPropertyValue('--muted').trim() || '#555';
    g.font = `500 ${15 * k}px ${font}`;
    g.fillText(`${STAGE_LABEL[a.stage]} · window ${row.window} of 100 · ${peakText(row)}`, pad, pad + 54 * k);
    g.drawImage(canvas, pad, head);
    g.font = `500 ${13 * k}px ${font}`;
    g.fillText(`Swell · attention index (1.0 = typical), data to ${fmtDate(dateAt(start, n - 1))} · Wikipedia, Google Trends, Hacker News · forecasts are estimates`, pad, out.height - 16 * k);
    out.toBlob((blob) => {
      if (!blob) return toast('Could not make the image');
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `swell-${e.id}.png` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      toast('Saved the chart');
    });
  });
  root.querySelector('#copyemb')!.addEventListener('click', () => {
    const box = root.querySelector<HTMLTextAreaElement>('#embcode')!;
    box.select();
    void navigator.clipboard?.writeText(box.value).then(() => toast('Embed code copied'), () => toast('Press Ctrl+C to copy the selected code'));
  });
  root.querySelector('#share')!.addEventListener('click', async () => {
    if (navigator.share) await navigator.share({ title: `${e.name} on Swell`, url: location.href }).catch(() => {});
    else {
      await navigator.clipboard?.writeText(location.href).then(() => toast('Link copied'), () => toast('Could not copy. Copy it from the address bar.'));
    }
  });

  void extras().then((x) => {
    const g = x?.byId[e.id];
    const host = root.querySelector<HTMLElement>('#gt');
    if (!g || !host) return;
    const top = Math.max(1, ...g.g.map((r) => r.v));
    host.innerHTML = `<h2 id="h-gt">What people search with it</h2>
      <p class="muted">From Google Trends, last 30 days, updated with the daily run.</p>
      <div class="grid c2">
        <div class="card"><h3>Related searches</h3><ul class="plain">${g.q.map((k) => `<li>${esc(k.q)}</li>`).join('') || '<li class="muted">None</li>'}</ul></div>
        <div class="card"><h3>Rising fastest</h3><ul class="plain">${g.r.map((k) => `<li>${esc(k.q)} <span class="muted">${esc(k.v)}</span></li>`).join('') || '<li class="muted">None</li>'}</ul></div></div>
      ${g.g.length ? `<h3 style="margin-top:var(--s5)">Where it is searched</h3><ul class="bars">${g.g.map((r) => `<li><span>${esc(r.c)}</span><i style="--w:${((r.v / top) * 100).toFixed(0)}%"></i><b>${r.v}</b></li>`).join('')}</ul><p class="muted fine">100 is the country searching it most, relative to its size.</p>` : ''}`;
    host.hidden = false;
  });

  const LANG: Record<string, string> = { en: 'English', es: 'Spanish', de: 'German', fr: 'French', pt: 'Portuguese', ja: 'Japanese', ru: 'Russian', it: 'Italian', zh: 'Chinese', ar: 'Arabic', id: 'Indonesian' };
  void regions().then((x) => {
    const rows = x?.byId[e.id];
    const host = root.querySelector<HTMLElement>('#lg');
    if (!rows || rows.length < 2 || !host) return;
    const total = rows.reduce((s, [, v]) => s + v, 0);
    host.innerHTML = `<h2 id="h-lg">Which language communities are reading it</h2>
      <p class="muted">Share of Wikipedia views in ${rows.length} language editions over the last ${x!.days} days. A language is not a country (Spanish covers Spain and Mexico, English covers many), so read it as a hint about where attention is, not a map.</p>
      <ul class="bars">${rows.map(([l, v]) => `<li><span>${LANG[l] ?? l}</span><i style="--w:${((v / rows[0][1]) * 100).toFixed(0)}%"></i><b>${v / total < 0.005 ? '&lt;1' : Math.round((v / total) * 100)}%</b></li>`).join('')}</ul>`;
    host.hidden = false;
  });

  void similar(e.id).then((res) => {
    const host = root.querySelector<HTMLElement>('#sim');
    if (!host) return;
    if (!res?.matches.length) {
      host.innerHTML = '<p class="muted">This trend has no active wave yet, so there is no shape to match.</p>';
      return;
    }
    host.innerHTML = res.matches
      .map((m) => {
        const from = fmtDate(dateAt(res.start, m.end - WINDOW + 1));
        const to = fmtDate(dateAt(res.start, m.end));
        const outcome = `Next ${FOLLOW} days: <b>${m.change >= 0 ? '+' : '−'}${Math.round(Math.abs(m.change) * 100)}%</b>`;
        return `<div class="card analogue"><h3><a href="${BASE}t/${m.id}/">${esc(m.name)}</a><span class="muted">${from} to ${to}</span></h3>
          <canvas data-ana="${m.id}" role="img" aria-label="${esc(m.name)} from ${from} to ${to}, then ${m.after.length} days after"></canvas>
          <p>${outcome}<small class="muted"> · shape match ${m.r.toFixed(2)}</small></p></div>`;
      })
      .join('');
    for (const m of res.matches) {
      const c = host.querySelector<HTMLCanvasElement>(`canvas[data-ana="${m.id}"]`)!;
      analogueDraws.push(() => drawMini(c, [...m.before, ...m.after], css('--muted'), { from: m.before.length - 1, color: css('--peaking') }));
    }
    analogueDraws.forEach((f) => f());
  });

  // the ledger covers every trend, so it is only downloaded when someone opens this section
  const loadLedger = () => void ledger().then((l) => {
    const mine = l.forecasts.filter((f) => f.id === e.id).reverse();
    const host = root.querySelector('#led');
    if (!host) return;
    host.innerHTML = mine.length
      ? `<table class="ltable"><thead><tr><th>Made</th><th>For</th><th>Forecast (80% band)</th><th>Actual</th><th>Result</th></tr></thead><tbody>${mine
          .map(
            (f) => `<tr><td>${fmtIso(f.origin)}</td><td>${fmtIso(f.target)}</td><td>${num(f.mid)} (${num(f.low)} to ${num(f.high)})</td><td>${f.actual == null ? 'pending' : num(f.actual)}</td><td>${f.status !== 'scored' ? (f.status === 'void' ? 'void (no data)' : 'pending') : f.actual! >= f.low && f.actual! <= f.high ? '<span class="good">inside band</span>' : '<span class="bad">missed</span>'}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : '<p class="muted">No forecasts logged for this trend yet.</p>';
  });
  root.querySelector('#led')!.closest('details')!.addEventListener('toggle', loadLedger, { once: true });

  return {
    title: `${e.name}: ${STAGE_LABEL[a.stage]}, window ${row.window} · Swell`,
    dispose: () => {
      ro.disconnect();
      removeEventListener('swell-theme', onTheme);
    },
  };
}
