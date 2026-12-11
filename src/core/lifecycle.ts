import { fitPulse, forecast, pulse, toFit } from './forecast.ts';
import { SOURCES, WEIGHTS } from './types.ts';
import type { Analysis, ChunkEntity, Source, Stage } from './types.ts';

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Fill gaps by carrying values across; leading gaps take the first known value. */
export function fillGaps(v: (number | null)[]): number[] {
  const out: number[] = [];
  let last: number | null = v.find((x) => x != null) ?? null;
  for (const x of v) {
    if (x != null) last = x;
    out.push(last ?? 0);
  }
  return out;
}

/**
 * Attention index: weighted mean over the sources present on each day of
 * (raw value / that source's frozen scale). 1.0 means "typical for this trend".
 */
export function composite(e: Pick<ChunkEntity, 'scale' | 'series'>, n: number): (number | null)[] {
  const out: (number | null)[] = [];
  // Wikipedia lags a day or so. Until it reports, a recent day would be judged on the other sources alone and jump for no real reason.
  const lastWiki = e.series.wiki ? e.series.wiki.findLastIndex((x) => x != null) : n;
  for (let t = 0; t < n; t++) {
    if (t > lastWiki) {
      out.push(null);
      continue;
    }
    let sum = 0;
    let w = 0;
    for (const s of SOURCES) {
      const x = e.series[s]?.[t];
      const scale = e.scale[s];
      if (x == null || !scale) continue;
      sum += WEIGHTS[s] * (x / scale);
      w += WEIGHTS[s];
    }
    out.push(w > 0 ? sum / w : null);
  }
  return out;
}

/** Median of the non-null values, floored so empty or sparse series never divide by zero. */
export function medianScale(v: (number | null)[]): number {
  const xs = v.filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!xs.length) return 1;
  const med = xs[Math.floor(xs.length / 2)];
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.max(med, mean * 0.5, 0.5);
}

function growthRate(y: number[]): number {
  const k = 5;
  const a = Math.log(Math.max(0.05, mean(y.slice(-k - 2, -k + 1))));
  const b = Math.log(Math.max(0.05, mean(y.slice(-3))));
  return (b - a) / k;
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

/** Share of sources whose latest level is within 15% of their own peak in the window. */
function saturation(e: Pick<ChunkEntity, 'series'>): number {
  let reached = 0;
  let seen = 0;
  for (const s of SOURCES as readonly Source[]) {
    const v = e.series[s];
    if (!v) continue;
    const xs = v.filter((x): x is number => x != null);
    if (xs.length < 14) continue;
    const peak = Math.max(...xs);
    const now = mean(xs.slice(-3));
    if (peak <= 0) continue;
    seen++;
    if (now >= 0.85 * peak && peak > 1.3 * mean(xs)) reached++;
  }
  return seen ? reached / seen : 0;
}

export function analyze(e: ChunkEntity, n: number): Analysis {
  const index = composite(e, n);
  const y = fillGaps(index);
  const r = fitPulse(y);
  const fit = toFit(r);
  const fc = forecast(y, r);
  const last = n - 1;

  const peakValue = fit.base + fit.amp;
  const level = mean(y.slice(-3));
  const ahead = fit.t0 - last;
  const prog = fit.amp > 0 ? clamp((level - fit.base) / fit.amp) : 0;
  const pulseSize = fit.amp / Math.max(fit.base, 0.3);
  const growth = growthRate(y);

  let stage: Stage;
  if (pulseSize < 0.4 || fit.amp < 0.2) stage = 'steady';
  else if (ahead > 1.5) stage = prog < 0.25 ? 'emerging' : 'rising';
  else if (ahead >= -2.5) stage = 'peaking';
  else stage = level - fit.base < 0.15 * fit.amp ? 'steady' : 'fading';
  // A fitted future peak with a falling series is not "rising".
  if ((stage === 'rising' || stage === 'emerging') && growth < -0.02) stage = 'steady';

  // Position along the lifecycle curve; stage bands are 0-.125 emerging, .125-.45 rising, .45-.56 peaking, .56-1 fading.
  let phase: number;
  if (stage === 'steady') phase = 0;
  else if (stage === 'emerging') phase = 0.125 * (prog / 0.25);
  else if (stage === 'rising') phase = 0.125 + 0.325 * clamp((prog - 0.25) / 0.75);
  else if (stage === 'peaking') phase = 0.45 + 0.11 * ((1.5 - clamp(ahead, -2.5, 1.5)) / 4);
  else phase = 0.56 + 0.44 * (1 - clamp((level - fit.base) / Math.max(1e-6, peakValue - fit.base)));

  const span = fit.t0High - fit.t0Low;
  const inPulse = y.filter((v) => v >= fit.base + 0.3 * fit.amp).length;
  const confidence = inPulse < 4 || span > 20 ? 'low' : span > 8 ? 'medium' : 'high';
  const trust = { low: 0.5, medium: 0.8, high: 1 }[confidence];

  const sat = saturation(e);
  const preFrac = stage === 'emerging' || stage === 'rising' ? 1 - prog : 0;
  const window = Math.round(100 * Math.sqrt(clamp(growth / 0.06) * preFrac) * (1 - 0.4 * sat) * trust);

  const pre = stage === 'emerging' || stage === 'rising';
  const daysToPeak = pre
    ? {
        mid: Math.max(1, Math.round(ahead)),
        low: Math.max(1, Math.round(fit.t0Low - last)),
        high: Math.max(1, Math.round(fit.t0High - last)),
      }
    : null;
  const daysSincePeak = stage === 'peaking' || stage === 'fading' ? Math.max(0, Math.round(last - fit.t0)) : null;

  return {
    id: e.id,
    stage,
    phase: clamp(phase),
    window: clamp(window, 0, 100),
    daysToPeak,
    daysSincePeak,
    confidence,
    growth,
    level,
    base: fit.base,
    saturation: sat,
    index,
    fit,
    forecast: fc,
  };
}

/** Fitted curve value at day index t, for drawing the model over the data. */
export function modelAt(a: Analysis, t: number): number {
  return a.fit.base + a.fit.amp * pulse(t, a.fit.t0, a.fit.wl, a.fit.wr);
}
