# Swell

**Where every trend sits on its lifecycle wave.** Swell places trends as emerging, rising, peaking or fading, scores how much of the climb is left (the *window score*), and keeps a public ledger of how wrong its own forecasts turn out to be.

Free to run: a daily GitHub Action collects public data, commits JSON snapshots to this repo and rebuilds a static site on GitHub Pages. No server, no database, no accounts, no tracking.

Live: https://mohidb20.github.io/swell/

> **Status: running.** The daily job (03:17 UTC) collects, audits, commits a snapshot to `data/archive/`, rebuilds and deploys. If the audit fails, nothing is published and the site keeps the last good day.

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

Swell follows the design language of premotio.com and app.premotio.com (measured from their published CSS: neutral `#f5f5f7` / `#1d1d1f` light and true-black dark surfaces, Inter Tight, very large weight-500 headlines at 0.9 line height, hairline borders instead of shadows, glass pill chrome, inverse pill buttons, `cubic-bezier(.16,1,.3,1)` motion, spring presses). Only the language is used: no brand assets, copy or imagery. Instrument Serif italic is used for one accent word in the home headline. The tokens live in `src/styles/premotio.css`, which is the last stylesheet and overrides the older `app.css`; `app.css` still holds older declarations that it overrides.

## What it does

**Tier 1**
- Lifecycle wave: a density wave of where trends sit in their life (click a stage to filter), the three with the most climb left, and one sortable list. Window score and days-to-peak are shown as a *range*, never a single date. A "since you last looked" line is computed from a snapshot kept in your own browser.
- Cross-source trend IDs: one entity is looked up as a Wikipedia article, a Hacker News phrase and a Google Trends keyword; new trends are discovered by clustering names from three feeds.
- Trend detail: interactive chart (hover or arrow keys), history, forecast band, per-source breakdown, share link.
- Search any topic: any English Wikipedia article, looked up live in the browser (autocomplete, daily views since 2015, 3-month to all-time chart, year-by-year table, CSV download) and run through the same lifecycle model. Wikipedia only, since Google Trends and Hacker News have no browser-readable API.
- Filter and sort the trend list, toast confirmations, back-to-top, touch-sized targets, a sideways-scrolling phone nav, and loading skeletons.
- Command palette (`Ctrl/Cmd+K`), full keyboard navigation, permalinks per trend, and dark and light themes in the Premotio-style language described above (light by default; text kept at WCAG AA contrast and real edges under `prefers-contrast: more`).

**Tier 2**
- Forecast ledger: a 7-day forecast per trend is logged daily with a timestamp and auto-scored when its date passes. A backtest over the stored history is worked out at every deploy. Forecasts settled over a week ago are folded into daily totals so the file stays small; the full record is in the git history.
- Opportunity map (`/map/`): every trend with a wave as a dot. Horizontal is stage on the wave (early to past the peak), vertical is attention against the trend's own normal on a log scale, dot size is the window score. The chart is split into act now, watch, late and skip, with counts you can click to filter, a category filter, hover and pin details, and a full table as the accessible alternative. Placement logic is pure and tested in `src/core/map.ts`. Steady trends have no wave and are left off. The thresholds (2x normal, the rising/peaking boundary) are plain rules of thumb, not fitted.
- The map's view lives in the address (`?cat=&zone=&t=`), arrow keys travel between dots, and the list downloads as CSV. Forced-colors mode redraws the chart in system colours.
- Embeds: every trend has a small standalone card at `/embed/<id>/` (stage, window score, chart with forecast band, source and date, linking back), with copy-paste iframe code on the trend page. Static, no tracking, `noindex`.
- Search and AI citation: every page ships real HTML text (a definition, the numbers, dates, sources) that is hidden once the app runs, trend pages carry schema.org `Dataset` JSON-LD, the home page `WebSite`, and `/llms.txt` summarises the site and today's top trends. Not added: speculation-rules prefetch, because in-app links are handled by the router and never navigate, so it would do nothing.
- Peak calendar (`/calendar/`): when each trend with a coming peak is expected to peak, with the plausible range, and a slider for how many days your team needs to publish, so each trend reads "Catch it", "Maybe" or "Too soon". State is in the URL.
- Trend brief (`/brief/`): a one-page brief (act now / watch / late, same rules as the map) for everything, one category or your watchlist, to copy as Markdown, download or print to PDF. Every line is built from data fields; nothing is invented advice.
- Verified catalogue (`npm run verify`): about 950 curated trends across 18 categories. Every candidate in `scripts/candidates*.txt` is checked against the live Wikipedia API: the page must exist, must not be a disambiguation page, must not duplicate another, and must get at least 150 views a day. Roughly one candidate in ten is rejected. The result is `data/verified.json`, which the daily job merges into the registry. If a page is renamed, the collector follows it and counts both titles.
- Identity and quality: each trend carries Wikipedia's one-line description and its Wikidata id, shown on the trend page and in its JSON-LD. A data-quality grade (`src/core/quality.ts`, tested) rates each trend high, medium or low from gaps, volume, number of sources, stale series and isolated one-day spikes that look like automated traffic.
- Daily audit (`npm run audit`): after each collection the job checks ids, grids, finite non-negative values, freshness, ledger consistency and archive continuity, then re-fetches a deterministic sample of trends from Wikipedia and compares the last 14 days with what is stored (2% tolerance). A failed check fails the job, so that day's data is not committed or deployed. The result is `public/data/health.json` and is shown on the About page.
- Language editions (`npm run regions`, 120 trends a day in turn): every trend's Wikipedia views split across 11 language editions, using Wikidata to find the article in each language.
- Category pages (`/c/<category>/`) with their own Atom feeds (`/feed/<category>.xml`) and a feed of act-now trends (`/feed/act-now.xml`).
- The old 3D landscape page was retired (it was a gimmick next to the opportunity map); `/landscape/` redirects to `/map/`.
- Build-time Open Graph card (PNG) and static HTML per trend.
- Installable PWA, offline after the first visit.

**Tier 3**
- **Compare** (`/compare/?t=a,b,c,d`): up to four trends on one axis, by calendar date or aligned on each trend's fitted peak, on the raw index or each scaled to its own peak. Identity is carried by dash pattern and an end label as well as colour; the picks live in the URL so a comparison is a link.
- **Similar past trends** (on every trend page): the stretch of every other stored trend whose last 21 days have the closest shape (size scaled away), with what that trend did in the next 7 days. Only analogues with a known outcome are offered. They are analogies from about 60 days of other trends, not forecasts, and the page says so.
- **Weekly digest** (`/digest/`): every trend recomputed as it stood 7 days ago using only the data that existed then, then what changed stage, the biggest risers and fallers, and how last week's "peak in N days" calls turned out, wrong ones included. It is rebuilt by the daily job, so it is a rolling look at the last 7 days rather than a saved weekly issue (`shortcut: no archived weekly issues, add one if the digest should be citable`).
- **Watchlist**: stored in your browser only; a "Watching" filter appears on the wave.

## The honest numbers

Backtest on the stored history as of 2026-12-11 (about 16,000 seven-day forecasts on 1,147 trends, strictly causal, minimum 28 days of history; recomputed at every deploy, so the ledger page has the current numbers):

| | Result |
|---|---|
| Inside the 80% band | **89%** (too cautious: the width was tuned when most trends were volatile, and steady ones now dominate) |
| Error (sMAPE) | 27% |
| Versus "tomorrow = today" | **−4%**: the point forecast has *higher* error than assuming no change |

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

Nothing clears noise, so I kept the model rather than ship a 1% blend as "skill". Its value is the peak-date *range* and the honest band, not the point forecast. The live ledger started on 2026-12-09; its first forecasts are scored on 2026-12-16. Until it fills up, the backtest is the only evidence and it is optimistic: trends were picked or detected *because* they were already moving.

## Architecture

```
GitHub Action (daily 03:17 UTC)
  scripts/collect.ts   Wikipedia pageviews + HN (Algolia) + Google Trends (unofficial)
        │               discovery: Wikipedia top views, Trends RSS, HN front page
        ▼
  data/archive/YYYY-MM-DD.json    full snapshot, committed every day
  public/data/index.json          trend table + source status
  public/data/chunks/<cat>.json   every daily series, loaded by pages that draw one
  public/data/ledger.json         forecasts logged and scored
        ▼
  vite build + scripts/postbuild.ts   static HTML per trend, OG PNGs, sw.js, 404 fallback,
                                  data/snapshot.json (the analysed list) and data/backtest.json
        ▼
  GitHub Pages
```

Browser: a hand-written router with View Transitions; the main thread only draws. The list is analysed once at deploy time, so no visitor waits for 1,147 curve fits; per-trend detail and search run in one Web Worker (`src/worker/engine.worker.ts`). The wave list is virtualized.

`src/core` is plain TypeScript shared by the browser worker, the collector, the post-build step and the tests (Node 24 runs `.ts` directly).

### The model, in short
- **Attention index**: each source divided by its own frozen typical level, then a weighted mean (Wikipedia 50%, Trends 30%, HN 20%, renormalised when a source is missing).
- **Stage and forecast**: baseline plus an asymmetric sech² pulse, fitted over a grid of (peak date, rise width, decay width) in O(1) per combination using precomputed half-sums. Every fit statistically indistinguishable from the best gives the peak-date *range* and the forecast envelope. The fitted crest is capped at 3× the observed maximum so a one-day spike cannot read as an early trend.
- **Window score**: `100 · √(growth · headroom) · (1 − 0.4 · saturation) · trust`, only while the peak is ahead. A heuristic for "how early", not a probability, and not calibrated against anyone's outcomes.
- **Calibration**: the 80% band multiplier was set from the backtest (1.28 gave 72% coverage; 2.2 gives 80%).

## Performance

Lighthouse (local production build with all 1,147 trends, headless Chrome, default mobile throttling, 2026-12-11) scores **100** for accessibility, best practices and SEO on all 12 page types, and 98 to 100 for performance (search is the 98), with LCP 0.8 to 2.4 s, layout shift 0 and about 420 KB per page. `npm run qa` runs axe-core (zero violations on 13 routes, light and dark, phone and desktop), a sideways-overflow check and the end-to-end flows; CI runs it on every code push. Every page was also loaded in the WebKit and Firefox engines with no console errors and no overflow. These are lab numbers, not field data, and no physical phone was tested.

## Known limits and risks

- **Google Trends has no public API.** Swell uses an unofficial endpoint, which can break at any time. The collector retries, stops after four blocked keywords in a row and keeps the previous values. Each run refreshes at most 320 series, stalest first (`TRENDS_BUDGET`), so a trend's Trends value is usually a few days old and its data-quality grade says so.
- **Wikipedia allows anonymous clients about 10 requests a minute.** The collector asks for 50 articles per request, so 1,150 trends take 3 minutes when Wikipedia has them cached and up to about 25 when it does not (it looks up five uncached articles per request). Where yesterday is still blank, a slower endpoint is asked for it, the moving trends first, for 15 minutes; the rest show it a day later.
- **60 days of history** is too short to learn seasonality: Christmas looks like a one-off pulse.
- **Events cannot be forecast** from a series alone (a launch, a death).
- About 1,150 trends: ~950 curated and verified, plus up to 200 auto-detected ones that rotate. Not covered: TikTok, YouTube, Reddit.
- Wikipedia language editions are a hint about where attention is, not a map: a language is not a country.
- Not financial advice.

## Run it

```powershell
npm install
npm test            # 70 tests: scoring, forecast, backtest causality, entity resolution, similar trends, digest
npm run collect     # fetch data (30-40 minutes, mostly polite waiting)
npm run dev
npm run build       # type-check, bundle, generate trend pages, cards and service worker
```

## Tooling notes

Skills reviewed before use: `pstack` and `mattpocock/skills` scanned clean; `tdd`, `unslop`, `principle-guard-the-context-window` and `principle-prove-it-works` were installed project-locally (not committed). `gstack` was skipped (100 MB, installs Bun, hooks, a browser daemon and telemetry code) and `astack` was skipped (an agent-framework library, not a skill).
