# Swell

**Where every trend sits on its lifecycle wave.** Swell places trends as emerging, rising, peaking or fading, scores how much of the climb is left (the *window score*), and keeps a public ledger of how wrong its own forecasts turn out to be.

Free to run: a daily GitHub Action collects public data, commits JSON snapshots to this repo and rebuilds a static site on GitHub Pages. No server, no database, no accounts, no tracking.

Live: https://mohidb20.github.io/swell/

> **Status: the daily job is not switched on yet.** The workflow is written and tested locally but sits in [`ci/site.yml`](ci/site.yml) because the token used for the first push had no `workflow` scope, so GitHub refused it under `.github/workflows/`. Until it is moved, the site is the static build from 2026-12-10 (served from the `gh-pages` branch), no new data is collected, and the forecast ledger will not be scored. To switch it on:
>
> ```powershell
> gh auth refresh -h github.com -s workflow
> git mv ci/site.yml .github/workflows/site.yml; git commit -m "Enable daily job"; git push
> ```
> then in the repo's Settings → Pages set Source to "GitHub Actions" and run the workflow once from the Actions tab.

| Wave | Trend detail |
|---|---|
| ![Wave view, dark](docs/img/wave-dark.png) | ![Trend detail with forecast band](docs/img/detail-dark.png) |

| Forecast ledger | Landscape (WebGL) |
|---|---|
| ![Ledger with backtest](docs/img/ledger-dark.png) | ![3D landscape](docs/img/landscape-dark.png) |

Light theme and phone width: [wave-light](docs/img/wave-light.png), [wave-mobile](docs/img/wave-mobile.png).

## What it does

**Tier 1**
- Lifecycle wave: every trend as a dot on an asymmetric bell, with window score and days-to-peak as a *range*, never a single date.
- Cross-source trend IDs: one entity is looked up as a Wikipedia article, a Hacker News phrase and a Google Trends keyword; new trends are discovered by clustering names from three feeds.
- Trend detail: interactive chart (hover or arrow keys), history, forecast band, per-source breakdown, share link.
- Command palette (`Ctrl/Cmd+K`), full keyboard navigation, permalinks per trend, dark and light themes.

**Tier 2**
- Forecast ledger: a 7-day forecast per trend is logged daily with a timestamp and auto-scored when its date passes. A backtest over the stored 60 days runs in a Web Worker.
- Landscape: raw WebGL terrain (no library), lazy-loaded, with a 2D canvas fallback for reduced motion, data saver, low memory/cores or no WebGL.
- Build-time Open Graph card (PNG) and static HTML per trend.
- Installable PWA, offline after the first visit.

**Tier 3 (partial)**: localStorage watchlist (a "Watching" filter on the wave). Compare mode, "similar past trends" and the weekly digest are **not built**; the archive they need only has days of depth so far.

## The honest numbers

Backtest on the stored 60 days (741 seven-day forecasts, strictly causal, minimum 28 days of history):

| | Result |
|---|---|
| Inside the 80% band | **80%** (the band width was tuned on this same backtest, so this is in-sample) |
| Error (sMAPE) | 44% |
| Versus "tomorrow = today" | **−12%**: the point forecast has *higher* error than assuming no change |

The model does not beat persistence at a 7-day horizon on this data. I tried blending with the naive forecast; it gained nothing, so the pulse model stays and the UI says so, on the ledger and on each trend page. The live ledger started on 2026-12-09; its first forecasts are scored on 2026-12-16. Until it fills up, the backtest is the only evidence and it is optimistic: trends were picked or detected *because* they were already moving.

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

Browser: a hand-written router with View Transitions; the main thread only draws. Analysis, per-trend detail, the backtest and the landscape layout run in one Web Worker (`src/worker/engine.worker.ts`). The wave list is virtualized.

`src/core` is plain TypeScript shared by the browser worker, the collector, the post-build step and the tests (Node 24 runs `.ts` directly).

### The model, in short
- **Attention index**: each source divided by its own frozen typical level, then a weighted mean (Wikipedia 50%, Trends 30%, HN 20%, renormalised when a source is missing).
- **Stage and forecast**: baseline plus an asymmetric sech² pulse, fitted over a grid of (peak date, rise width, decay width) in O(1) per combination using precomputed half-sums. Every fit statistically indistinguishable from the best gives the peak-date *range* and the forecast envelope. The fitted crest is capped at 3× the observed maximum so a one-day spike cannot read as an early trend.
- **Window score**: `100 · √(growth · headroom) · (1 − 0.4 · saturation) · trust`, only while the peak is ahead. A heuristic for "how early", not a probability, and not calibrated against anyone's outcomes.
- **Calibration**: the 80% band multiplier was set from the backtest (1.28 gave 72% coverage; 2.2 gives 80%).

## Performance

Lighthouse (local production build, headless Chrome, default mobile throttling and desktop preset): **100** for performance, accessibility, best practices and SEO on both, CLS 0, mobile LCP 1.5 s. First-load JS is about 12 KB gzipped (budget 150 KB); every route chunk is under 9 KB raw. These are lab numbers for the wave page on localhost, not field data, and only that one page was audited.

## Known limits and risks

- **Google Trends has no public API.** The unofficial endpoint returned data once, then began serving HTML to my IP. The collector marks it unavailable and the header shows it. All 57 current trends run on Wikipedia and Hacker News only. It may work from GitHub's runners or may not; check the ribbon.
- **60 days of history** is too short to learn seasonality: Christmas looks like a one-off pulse.
- **Events cannot be forecast** from a series alone (a launch, a death).
- Only 57 trends (43 curated, 14 auto-detected). Not covered: TikTok, YouTube, Reddit, news.
- Not financial advice.

## Run it

```powershell
npm install
npm test            # scoring, forecast, backtest causality, entity resolution
npm run collect     # fetch data (about a minute; Wikipedia rate-limits politely)
npm run dev
npm run build       # type-check, bundle, generate trend pages, cards and service worker
```

## Tooling notes

Skills reviewed before use: `pstack` and `mattpocock/skills` scanned clean; `tdd`, `unslop`, `principle-guard-the-context-window` and `principle-prove-it-works` were installed project-locally (not committed). `gstack` was skipped (100 MB, installs Bun, hooks, a browser daemon and telemetry code) and `astack` was skipped (an agent-framework library, not a skill).
