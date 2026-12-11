import { BASE, load } from '../app/engine.ts';
import type { View } from '../app/router.ts';

export default async function view(root: HTMLElement): Promise<View> {
  const boot = await load();
  const s = boot.index.sources;
  const live = (k: 'wiki' | 'trends' | 'hn') => (s[k].ok ? 'working' : '<b>unavailable on the last run</b>');
  root.innerHTML = `<div class="doc"><article class="prose">
    <p class="eyebrow">Method and honesty</p>
    <h1>How Swell works, and how wrong it can be.</h1>
    <p class="muted">Swell is a free, static site. A scheduled GitHub Action collects public data once a day, archives it in this repository as JSON, and rebuilds the site. There is no server, no account, no tracking.</p>

    <h2 id="data">Real data, not a demo</h2>
    <p>Everything you see is real. <b>${boot.rows.length} trends</b> over <b>${boot.n} days</b> (index ${s.wiki.ok ? 'live' : 'degraded'}). ${boot.rows.filter((r) => r.origin === 'curated').length} were picked by hand and checked against Wikipedia (the page exists, is not a disambiguation page, and gets enough daily views to be a stable signal); the rest were auto-detected because they surged on Wikipedia's most-viewed list and were also mentioned on Google's trending feed or the Hacker News front page. Each trend holds up to 120 days of daily history; it grows by one day per day until it reaches that cap.</p>

    <h2 id="sources">Sources and their limits</h2>
    <ul>
      <li><b>Wikipedia pageviews</b> (${live('wiki')}): official, free, daily, absolute counts. The backbone of the index. Counts human-agent views of one English article, so it measures curiosity, not adoption.</li>
      <li><b>Hacker News</b> (${live('hn')}): stories per day mentioning the term, via the Algolia search API. Tiny numbers and a tech-skewed audience; very noisy for common words.</li>
      <li><b>Google Trends</b> (${live('trends')}): Google has no public API for it. Swell uses an unofficial endpoint that rate-limits automated callers, so it can be missing for days. When it is, the index runs on the other two sources and the header says so. Values are relative (0-100 inside a window), re-expressed against the window median on each run.</li>
    </ul>
    <p>Not covered: TikTok, YouTube, Reddit, news. A trend that lives only there is invisible to Swell.</p>

    <h2 id="index">The attention index</h2>
    <p>For each trend, each source is divided by that source's typical level (its median when the trend was first tracked, frozen from then on). The index is the weighted mean of the sources present that day (Wikipedia 50%, Trends 30%, HN 20%, renormalised when one is missing; a recent day stays blank until Wikipedia reports it). 1.0 means "typical for this trend", 3.0 means three times typical.</p>

    <h2 id="stage">Stage and cross-source IDs</h2>
    <p>Each series is fitted with an asymmetric bell (baseline + a pulse that rises at one speed and decays at another). The fit gives a peak date and a range of equally plausible peak dates. If the peak is ahead, the trend is <b>emerging</b> or <b>rising</b>; within a couple of days either side it is <b>peaking</b>; behind us, <b>fading</b>. A trend with no real pulse is <b>steady</b> and is kept off the wave rather than forced onto it.</p>
    <p>One trend, one ID: the same entity is looked up as an article title on Wikipedia, a search phrase on Hacker News and a keyword on Google Trends. New trends are discovered by clustering names from three feeds (Wikipedia's most-viewed list, Google's trending searches, HN front-page headlines) with a token-containment match, so “Rust” and “Rust (programming language)” merge but “Apple” and “Apple Vision Pro” do not.</p>

    <h2 id="window">Window score</h2>
    <p><code>window = 100 × √(growth × headroom) × (1 − 0.4 × saturation) × trust</code>, only while a peak is still ahead. <b>growth</b> is the 5-day log growth of the index (capped at 6% a day), <b>headroom</b> is the share of the fitted climb still to come, <b>saturation</b> is the share of sources already near their own peak, and <b>trust</b> is 1, 0.8 or 0.5 by confidence. Peaking and fading trends score 0. It is a heuristic for "how early am I", not a probability, and nothing tells you it is calibrated against anyone's results.</p>

    <h2 id="forecast">Forecasts and accuracy</h2>
    <p>The forecast is the fitted curve extended 14 days. The 80% band is the envelope of every fit statistically indistinguishable from the best one, widened by residual noise. Every day the collector logs a 7-day forecast per trend and, once the date passes, scores it. The <a href="${BASE}ledger/">ledger</a> publishes coverage (how often the actual landed in the band) and error against the dumbest possible forecast, "tomorrow looks like today". If the model loses to that baseline, the ledger says so.</p>
    <p>Known weaknesses: it cannot foresee events (a launch, a death, an election); 60 days is too short to learn seasonality, so Christmas looks like a one-off pulse; tracked trends were chosen because they were moving, which flatters any extrapolator.</p>

    <h2 id="tools">Compare, similar trends, digest</h2>
    <p><b>Compare</b> puts up to four trends on one axis, by calendar date or lined up on each trend's fitted peak, with the picks kept in the page address so a comparison is a link. <b>Similar past trends</b> (on each trend page) take the last ${21} days of a trend, scale away its size, and find the closest-shaped stretch in every other stored trend, with what that trend did in the next 7 days. They are analogies from a small library of ${boot.rows.length} trends and ${boot.n} days, not forecasts. The <b>digest</b> recomputes the state of every trend as it stood 7 days ago, using only the data available then, and lists what changed, the biggest movers, and how last week's "peak in N days" calls turned out, including the wrong ones. Your <b>watchlist</b> never leaves your browser.</p>

    <h2 id="search">Search any topic</h2>
    <p>The <a href="${BASE}explore/">search page</a> is not limited to the ${boot.rows.length} stored trends. It asks Wikipedia and the Wikimedia pageviews API directly from your browser for any English article, gets every day of its views since July 2015, and runs the same lifecycle model in a worker on the last 90 days. It uses Wikipedia only, because Google Trends and Hacker News have no API a browser can read, so a lookup is a one-source view with no forecast ledger behind it. Tracked trends keep the full three-source view. History can be downloaded as CSV.</p>

    <h2 id="topic">What a search adds</h2>
    <p>Beyond the views history, a search asks Wikidata what the topic is. For an upcoming film, game or album it counts down to the release and compares the run-up with about a dozen past titles of similar global reach (a catalogue the daily job rebuilds weekly), reporting the typical peak and when it came. It also charts worldwide news coverage (GDELT) and compares Wikipedia language editions. Tracked trends additionally show Google Trends related searches and the countries searching most. The <a href="${BASE}markets/">crypto page</a> puts CoinGecko prices beside Wikipedia attention and reports whether changes in interest line up with changes in price, as a description of the last year and not a signal.</p>

    <h2 id="health">Data health</h2>
    <p>Every daily collection is audited before it is published: ids are unique, every series fits the grid, values are finite, the data is current, forecasts in the ledger are consistent, and a sample of trends is re-fetched from Wikipedia and compared with what is stored. If a check fails, that day's data is not published. Every trend page also carries a data-quality grade (volume, gaps, number of sources, isolated spikes that may be automated traffic).</p>
    <div id="healthbox" class="card"><p class="muted">Loading the latest audit&hellip;</p></div>

    <h2 id="open">Open data</h2>
    <p>Everything the site reads is a plain file you can use. <a href="${BASE}data/index.json">index.json</a> lists the trends, <a href="${BASE}data/snapshot.json">snapshot.json</a> adds each one's stage and window score, <code>data/chunks/&lt;category&gt;.json</code> holds each trend's daily series from every source, <a href="${BASE}data/ledger.json">ledger.json</a> is the full forecast record, <a href="${BASE}data/extras.json">extras.json</a> has the Google Trends related searches and trending lists, and <a href="${BASE}data/releases.json">releases.json</a> is the past-release catalogue. The lists and trend pages have a CSV download, and <a href="${BASE}feed.xml">feed.xml</a> is an Atom feed of the trends with the most climb left. Wikipedia and Wikimedia data are CC0 or CC BY-SA; Google Trends values are Google's, shared here as relative figures.</p>

    <h2 id="keys">Keyboard</h2>
    <ul><li><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> or <kbd>/</kbd>: command palette</li><li><kbd>g</kbd> then <kbd>w</kbd>, <kbd>o</kbd>, <kbd>p</kbd>, <kbd>b</kbd>, <kbd>e</kbd>, <kbd>m</kbd>, <kbd>c</kbd>, <kbd>d</kbd>, <kbd>l</kbd>, <kbd>a</kbd>: wave, opportunity map, peak calendar, brief, search, crypto, compare, digest, ledger, about</li><li><kbd>t</kbd>: switch theme</li><li>In the list and charts: arrow keys, <kbd>Home</kbd>, <kbd>End</kbd></li></ul>

    <h2 id="privacy">Privacy</h2>
    <p>No cookies and no analytics. Browsing the stored trends makes no third-party requests. Searching sends what you type to Wikipedia and Wikidata, the news index GDELT, and, on the crypto page, CoinGecko, as any search on those sites would. The only things stored in your browser are your theme choice, your watchlist, a snapshot of trend stages for the &ldquo;since you last looked&rdquo; line, and the offline cache.</p>
  </article><nav class="toc" aria-label="On this page"></nav></div>`;
  void fetch(`${BASE}data/health.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((h: { checkedAt: string; trends: number; ok: boolean; checks: { name: string; ok: boolean; warn?: boolean; detail: string }[] } | null) => {
      const box = root.querySelector('#healthbox')!;
      if (!h) return void (box.innerHTML = '<p class="muted">No audit result is available.</p>');
      box.innerHTML = `<p><b>${h.ok ? 'All checks passed' : 'Checks failed'}</b> on the last audit (${h.checkedAt.slice(0, 16).replace('T', ' ')} UTC, ${h.trends} trends).</p>
        <ul class="plain">${h.checks.map((c) => `<li><b class="${c.ok ? 'good' : c.warn ? '' : 'bad'}">${c.ok ? 'Pass' : c.warn ? 'Note' : 'Fail'}</b> ${c.name}: <span class="muted">${c.detail.replace(/</g, '&lt;')}</span></li>`).join('')}</ul>`;
    })
    .catch(() => undefined);
  root.querySelector('.toc')!.innerHTML = `<b>On this page</b>${[...root.querySelectorAll('h2[id]')].map((h) => `<a href="#${h.id}">${h.textContent}</a>`).join('')}`;
  return { title: 'How Swell works · Swell' };
}
