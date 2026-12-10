import { fitPulse, forecast } from './forecast.ts';
import { fillGaps } from './lifecycle.ts';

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

export function score(ps: Pick<Prediction, 'mid' | 'low' | 'high' | 'naive' | 'actual'>[]): Score {
  if (!ps.length) return { n: 0, coverage: 0, smape: 0, smapeNaive: 0, skill: 0 };
  let hit = 0;
  let e = 0;
  let en = 0;
  for (const p of ps) {
    if (p.actual >= p.low && p.actual <= p.high) hit++;
    e += sm(p.mid, p.actual);
    en += sm(p.naive, p.actual);
  }
  const n = ps.length;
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
