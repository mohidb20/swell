import { fitPulse, forecast } from './forecast.ts';
import { composite, fillGaps } from './lifecycle.ts';
import type { ChunkEntity } from './types.ts';

export interface Prediction {
  id: string;
  origin: number;
  target: number;
  mid: number;
  low: number;
  high: number;
  naive: number;
  actual: number;
}

export interface Score {
  n: number;
  /** Share of actuals that landed inside the 80% band (a calibrated model scores ~0.8). */
  coverage: number;
  /** Symmetric mean absolute percentage error, model vs persistence baseline. */
  smape: number;
  smapeNaive: number;
  /** Positive when the model beats persistence. */
  skill: number;
}

const sm = (p: number, a: number) => (Math.abs(p - a) / Math.max(1e-6, (Math.abs(p) + Math.abs(a)) / 2));

type Scorable = Pick<Prediction, 'mid' | 'low' | 'high' | 'naive' | 'actual'>;

/** Running totals a Score is made from. They add up, so old forecasts can be kept as one line per day. */
export interface Tally {
  n: number;
  hit: number;
  e: number;
  en: number;
}

export function tally(ps: Scorable[]): Tally {
  let hit = 0;
  let e = 0;
  let en = 0;
  for (const p of ps) {
    if (p.actual >= p.low && p.actual <= p.high) hit++;
    e += sm(p.mid, p.actual);
    en += sm(p.naive, p.actual);
  }
  return { n: ps.length, hit, e, en };
}

export const addTally = (a: Tally = { n: 0, hit: 0, e: 0, en: 0 }, b: Tally): Tally => ({ n: a.n + b.n, hit: a.hit + b.hit, e: a.e + b.e, en: a.en + b.en });

export const score = (ps: Scorable[]): Score => fromTally(tally(ps));

export function fromTally({ n, hit, e, en }: Tally): Score {
  if (!n) return { n: 0, coverage: 0, smape: 0, smapeNaive: 0, skill: 0 };
  return { n, coverage: hit / n, smape: e / n, smapeNaive: en / n, skill: en > 0 ? 1 - e / en : 0 };
}

/**
 * Rolling-origin backtest. Each forecast sees ONLY data up to its origin day,
 * then is compared with what the index actually did `horizon` days later.
 */
export function backtest(
  id: string,
  index: (number | null)[],
  horizon = 7,
  minHistory = 28,
  stride = 2,
): Prediction[] {
  const y = fillGaps(index);
  const out: Prediction[] = [];
  for (let origin = minHistory - 1; origin + horizon < y.length; origin += stride) {
    const seen = y.slice(0, origin + 1);
    const fc = forecast(seen, fitPulse(seen), horizon);
    const actual = index[origin + horizon];
    if (actual == null) continue;
    out.push({
      id,
      origin,
      target: origin + horizon,
      mid: fc.mid[horizon - 1],
      low: fc.low[horizon - 1],
      high: fc.high[horizon - 1],
      naive: fc.naive,
      actual,
    });
  }
  return out;
}

export interface BacktestSummary {
  start: string;
  n: number;
  overall: Score;
  timeline: ({ origin: number } & Score)[];
  trends: number;
  splits: { curated: Score; detected: Score };
}

/** Every trend's backtest, summed up. Slow (seconds for 1,000 trends). */
export function backtestAll(entities: ChunkEntity[], start: string, n: number, onProgress?: (p: number) => void): BacktestSummary {
  const predictions: Prediction[] = [];
  entities.forEach((e, i) => {
    predictions.push(...backtest(e.id, composite(e, n), 7));
    if (i % 10 === 9) onProgress?.(i / entities.length);
  });
  const byOrigin = new Map<number, Prediction[]>();
  for (const p of predictions) {
    const day = byOrigin.get(p.origin);
    if (day) day.push(p);
    else byOrigin.set(p.origin, [p]);
  }
  const origin = new Map(entities.map((e) => [e.id, e.origin]));
  const split = (o: string) => score(predictions.filter((p) => origin.get(p.id) === o));
  return {
    start,
    n,
    overall: score(predictions),
    timeline: [...byOrigin].sort((a, b) => a[0] - b[0]).map(([o, ps]) => ({ origin: o, ...score(ps) })),
    trends: new Set(predictions.map((p) => p.id)).size,
    splits: { curated: split('curated'), detected: split('detected') },
  };
}
