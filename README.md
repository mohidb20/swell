# Swell

**Where every trend sits on its lifecycle wave.** Swell places trends as emerging, rising, peaking or fading, scores how much of the climb is left (the *window score*), and keeps a public ledger of how wrong its own forecasts turn out to be.

Free to run: a daily GitHub Action collects public data, commits JSON snapshots to this repo and rebuilds a static site on GitHub Pages. No server, no database, no accounts, no tracking.

Live: https://mohidb20.github.io/swell/

> **Status: running.** The daily job (03:17 UTC) collects, commits a snapshot to `data/archive/`, rebuilds and deploys. First run: 2026-12-10, where Google Trends answered 63 of 63 from GitHub's runners but Wikipedia rate-limited some requests (46 of 63 fetched). A trend that misses a day keeps its stored history and the header shows the count, so check it before trusting a day's numbers.

| Wave | Trend detail |
|---|---|
| ![Wave view, dark](docs/img/wave-dark.png) | ![Trend detail with forecast band](docs/img/detail-dark.png) |

| Forecast ledger | Opportunity map |
|---|---|
| ![Ledger with backtest](docs/img/ledger-dark.png) | ![Opportunity map](docs/img/map-dark.png) |

| Compare, aligned on peaks | Weekly digest |
|---|---|
| ![Compare mode, light theme](docs/img/compare-aligned.png) | ![Weekly digest](docs/img/digest-dark.png) |

Similar past trends on a trend page: [detail-sim](docs/img/detail-sim.png). Compare on a phone: [compare-mobile](docs/img/compare-mobile.png).

Light theme and phone width: [wave-light](docs/img/wave-light.png), [wave-mobile](docs/img/wave-mobile.png).

## Design language

Swell follows the design language of premotio.com and app.premotio.com (measured from their published CSS: neutral `#f5f5f7` / `#1d1d1f` light and true-black dark surfaces, Inter Tight, very large weight-500 headlines at 0.9 line height, hairline borders instead of shadows, glass pill chrome, inverse pill buttons, `cubic-bezier(.16,1,.3,1)` motion, spring presses). Only the language is used: no brand assets, copy or imagery. Instrument Serif italic is used for one accent word in the home headline. The tokens live in `src/styles/premotio.css`, which is the last stylesheet and overrides the older `app.css`; the old layers are still in `app.css` and are the first thing to delete in a cleanup.

## What it does

**Tier 1**
- Lifecycle wave: a density wave of where trends sit in their life (click a stage to filter), the three with the most climb left, and one sortable list. Window score and days-to-peak are shown as a *range*, never a single date. A "since you last looked" line is computed from a snapshot kept in your own browser.
- Cross-source trend IDs: one entity is looked up as a Wikipedia article, a Hacker News phrase and a Google Trends keyword; new trends are discovered by clustering names from three feeds.
- Trend detail: interactive chart (hover or arrow keys), history, forecast band, per-source breakdown, share link.
- Search any topic: any English Wikipedia article, looked up live in the browser (autocomplete, daily views since 2015, 3-month to all-time chart, year-by-year table, CSV download) and run through the same lifecycle model. Wikipedia only, since Google Trends and Hacker News have no browser-readable API.
- Filter and sort the trend list, toast confirmations, back-to-top, touch-sized targets, a sideways-scrolling phone nav, and loading skeletons.
- Command palette (`Ctrl/Cmd+K`), full keyboard navigation, permalinks per trend, and dark and light themes in the Premotio-style language described above (light by default; text kept at WCAG AA contrast and real edges under `prefers-contrast: more`).

**Tier 2**
- Forecast ledger: a 7-day forecast per trend is logged daily with a timestamp and auto-scored when its date passes. A backtest over the stored 60 days runs in a Web Worker.
- Opportunity map (`/map/`): every trend with a wave as a dot. Horizontal is stage on the wave (early to past the peak), vertical is attention against the trend's own normal on a log scale, dot size is the window score. The chart is split into act now, watch, late and skip, with counts you can click to filter, a category filter, hover and pin details, and a full table as the accessible alternative. Placement logic is pure and tested in `src/core/map.ts`. Steady trends have no wave and are left off. The thresholds (2x normal, the rising/peaking boundary) are plain rules of thumb, not fitted.
- The map's view lives in the address (`?cat=&zone=&t=`), arrow keys travel between dots, and the list downloads as CSV. Forced-colors mode redraws the chart in system colours.
- Embeds: every trend has a small standalone card at `/embed/<id>/` (stage, window score, chart with forecast band, source and date, linking back), with copy-paste iframe code on the trend page. Static, no tracking, `noindex`.
- Search and AI citation: every page ships real HTML text (a definition, the numbers, dates, sources) that is hidden once the app runs, trend pages carry schema.org `Dataset` JSON-LD, the home page `WebSite`, and `/llms.txt` summarises the site and today's top trends. Not added: speculation-rules prefetch, because in-app links are handled by the router and never navigate, so it would do nothing.
- Peak calendar (`/calendar/`): when each trend with a coming peak is expected to peak, with the plausible range, and a slider for how many days your team needs to publish, so each trend reads "Catch it", "Maybe" or "Too soon". State is in the URL.
- Trend brief (`/brief/`): a one-page brief (act now / watch / late, same rules as the map) for everything, one category or your watchlist, to copy as Markdown, download or print to PDF. Every line is built from data fields; nothing is invented advice.
- Verified catalogue (`npm run verify`): about 320 curated trends across 16 categories (tech, science, culture, gaming, music, social, business, health, food, style, travel, cars, sport, markets, world). Every candidate in `scripts/candidates.txt` is checked against the live Wikipedia API: the page must exist, must not be a disambiguation page, must not duplicate another, and must average at least 150 views a day over 90 days. Of 349 candidates, 29 were rejected (for example "Air fryer" silently redirects to "Convection oven", which is a different topic). The result is `data/verified.json`; the daily job merges it into the registry and promotes any auto-detected trend that matches.
- Identity and quality: each trend carries Wikipedia's one-line description and its Wikidata id, shown on the trend page and in its JSON-LD. A data-quality grade (`src/core/quality.ts`, tested) rates each trend high, medium or low from gaps, volume, number of sources, stale series and isolated one-day spikes that look like automated traffic.
- Daily audit (`npm run audit`): after each collection the job checks ids, grids, finite non-negative values, freshness, ledger consistency and archive continuity, then re-fetches a deterministic sample of trends from Wikipedia and compares the last 14 days with what is stored (2% tolerance). A failed check fails the job, so that day's data is not committed or deployed. The result is `public/data/health.json` and is shown on the About page.
- Language editions (`npm run regions`, weekly): each trend's Wikipedia views split across 11 language editions, using Wikidata to find the article in each language.
- Category pages (`/c/<category>/`) with their own Atom feeds (`/feed/<category>.xml`) and a feed of act-now trends (`/feed/act-now.xml`).
- The old 3D landscape page was retired (it was a gimmick next to the opportunity map); `/landscape/` redirects to `/map/`.
- Build-time Open Graph card (PNG) and static HTML per trend.
- Installable PWA, offline after the first visit.

**Tier 3**
- **Compare** (`/compare/?t=a,b,c,d`): up to four trends on one axis, by calendar date or aligned on each trend's fitted peak, on the raw index or each scaled to its own peak. Identity is carried by dash pattern and an end label as well as colour; the picks live in the URL so a comparison is a link.
- **Similar past trends** (on every trend page): the stretch of every other stored trend whose last 21 days have the closest shape (size scaled away), with what that trend did in the next 7 days. Only analogues with a known outcome are offered. They are analogies from a small library (63 trends, 60 days), not forecasts, and the page says so.
- **Weekly digest** (`/digest/`): every trend recomputed as it stood 7 days ago using only the data that existed then, then what changed stage, the biggest risers and fallers, and how last week's "peak in N days" calls turned out, wrong ones included. It is rebuilt by the daily job, so it is a rolling look at the last 7 days rather than a saved weekly issue (`shortcut: no archived weekly issues, add one if the digest should be citable`).
- **Watchlist**: stored in your browser only; a "Watching" filter appears on the wave.

## The honest numbers

Backtest on the stored 60 days as of 2026-12-09 (741 seven-day forecasts, strictly causal, minimum 28 days of history; the ledger page recomputes this live, so its numbers will drift as data accrues):

| | Result |
|---|---|
| Inside the 80% band | **80%** (the band width was tuned on this same backtest, so this is in-sample) |
| Error (sMAPE) | 44% |
| Versus "tomorrow = today" | **−12%**: the point forecast has *higher* error than assuming no change |

The model does not beat persistence at a 7-day horizon on this data, and the UI says so on the ledger and on each trend page. I tested whether any principled variant fixes that (819 causal forecasts, sMAPE; positive skill = better than persistence):

| Variant | Skill vs persistence |
|---|---|
| Pulse model (shipped) | −15% |
| Blend 25% model / 75% persistence | +1% |
| Blend 50 / 50 | 0% |
| "Last value" (no 3-day mean) | +3% |
| Model only while pre-peak, else persistence | −1% |
| Model only when confidence is not low | −10% |
| Model by stage: emerging / rising / peaking / fading / steady | +4% (12 forecasts) / −20% / −20% / −21% / −11% |

Re-run on 2026-12-11 with 141 trends and 1,974 forecasts, the shipped model is −13% and the 25/75 blend is +1.3% (+1.5% on the first half of the data, +1.0% on the second). That is the same answer on a bigger sample, still inside noise.

Nothing clears noise, so I kept the model rather than ship a 1% blend as "skill". Its value is the peak-date *range* and the honest band, not the point forecast. (The −15% here is on 819 forecasts across all 63 trends; the −12% above was the earlier 57-trend run.) The live ledger started on 2026-12-09; its first forecasts are scored on 2026-12-16. Until it fills up, the backtest is the only evidence and it is optimistic: trends were picked or detected *because* they were already moving.

## Architecture

```
GitHub Action (daily 03:17 UTC)
  scripts/collect.ts   Wikipedia pageviews + HN (Algolia) + Google Trends (unofficial)
        │               discovery: Wikipedia top views, Trends RSS, HN front page
        ▼
  data/archive/YYYY-MM-DD.json    full snapshot, committed every day
  public/data/index.json          trend table + source status
  public/data/chunks/<cat>.json   series, loaded per category on demand
  public/data/ledger.json         forecasts logged and scored
        ▼
  vite build + scripts/postbuild.ts   static HTML per trend, OG PNGs, sw.js, 404 fallback
        ▼
  GitHub Pages
```

Browser: a hand-written router with View Transitions; the main thread only draws. Analysis, per-trend detail and the backtest run in one Web Worker (`src/worker/engine.worker.ts`). The wave list is virtualized.

`src/core` is plain TypeScript shared by the browser worker, the collector, the post-build step and the tests (Node 24 runs `.ts` directly).

### The model, in short
- **Attention index**: each source divided by its own frozen typical level, then a weighted mean (Wikipedia 50%, Trends 30%, HN 20%, renormalised when a source is missing).
- **Stage and forecast**: baseline plus an asymmetric sech² pulse, fitted over a grid of (peak date, rise width, decay width) in O(1) per combination using precomputed half-sums. Every fit statistically indistinguishable from the best gives the peak-date *range* and the forecast envelope. The fitted crest is capped at 3× the observed maximum so a one-day spike cannot read as an early trend.
- **Window score**: `100 · √(growth · headroom) · (1 − 0.4 · saturation) · trust`, only while the peak is ahead. A heuristic for "how early", not a probability, and not calibrated against anyone's outcomes.
- **Calibration**: the 80% band multiplier was set from the backtest (1.28 gave 72% coverage; 2.2 gives 80%).

## Performance

Lighthouse (local production build, headless Chrome, default mobile throttling and the desktop preset) on the wave, compare, digest, trend and ledger pages: **100** for performance, accessibility, best practices and SEO, mobile LCP 1.5 s, TBT 0, CLS 0 (the one exception was the ledger page on desktop at 0.05, fixed afterwards by reordering its sections and not re-measured). axe-core finds **zero** WCAG 2.1 AA and best-practice violations on 8 routes × light/dark × phone/desktop. First-load JS is about 12 KB gzipped (budget 150 KB). The deployed wave, compare and digest pages score the same (100 everywhere, CLS 0, mobile LCP 1.4 s). These are lab numbers, not field data. The landscape and about pages were axe-checked but not Lighthouse-audited.

## Known limits and risks

- **Google Trends has no public API.** Swell uses an unofficial endpoint. It answers from GitHub's runners (63 of 63 trends on the first run, so production data includes it) but blocks my home IP, so a local `npm run collect` gets Wikipedia and Hacker News only. The collector retries each keyword, stops after four blocked keywords in a row, keeps yesterday's values, and the header shows the real per-source count. It can break at any time; nothing official backs it.
- **Wikipedia rate-limits shared runner IPs.** The first run got 101 HTTP 429s and 46 of 63 pages. The collector now honours `Retry-After`, uses jittered backoff, fetches at concurrency 2 and retries only the failed pages in three slower rounds (on GitHub's runners the first run after the change got 24 rate-limit responses instead of 101 and fetched 69 of 69 pages; one run is not a guarantee).
- **60 days of history** is too short to learn seasonality: Christmas looks like a one-off pulse.
- **Events cannot be forecast** from a series alone (a launch, a death).
- About 450 trends: ~320 curated and verified, plus up to 200 auto-detected ones that rotate. Not covered: TikTok, YouTube, Reddit.
- Google Trends is the weakest link: each run refreshes at most 320 series, stalest first (`TRENDS_BUDGET` in `scripts/collect.ts`), so on a throttled day some trends run on Wikipedia and Hacker News alone and their data-quality grade says so.
- Wikipedia language editions are a hint about where attention is, not a map: a language is not a country.
- Not financial advice.

## Run it

```powershell
npm install
npm test            # 23 tests: scoring, forecast, backtest causality, entity resolution, similar trends, digest
npm run collect     # fetch data (about a minute; Wikipedia rate-limits politely)
npm run dev
npm run build       # type-check, bundle, generate trend pages, cards and service worker
```

## Tooling notes

Skills reviewed before use: `pstack` and `mattpocock/skills` scanned clean; `tdd`, `unslop`, `principle-guard-the-context-window` and `principle-prove-it-works` were installed project-locally (not committed). `gstack` was skipped (100 MB, installs Bun, hooks, a browser daemon and telemetry code) and `astack` was skipped (an agent-framework library, not a skill).
