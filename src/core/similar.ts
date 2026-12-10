import { fillGaps } from './lifecycle.ts';

/** Days compared, and days of "what happened next" reported for a past analogue. */
export const WINDOW = 21;
export const FOLLOW = 7;
/** A window whose shape barely moves matches everything, so it is not a shape at all. */
const MIN_MOVE = 0.15;

export interface Match {
  id: string;
  /** Last day index of the matched window in that trend's series. */
  end: number;
  /** Pearson correlation of the two shapes, -1..1. */
  r: number;
  before: number[];
  /** The FOLLOW days after the window. */
  after: number[];
  /** 3-day mean at the end of the follow period vs the 3-day mean at the window's end. */
  change: number;
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
const std = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(mean(v.map((x) => (x - m) ** 2)));
};

/** Scale-free shape: each day as the log of its ratio to the window mean. */
const shape = (w: number[]) => {
  const m = mean(w);
  return w.map((v) => Math.log((v + 0.05) / (m + 0.05)));
};

function pearson(a: number[], b: number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  for (let i = 0; i < a.length; i++) num += (a[i] - ma) * (b[i] - mb);
  return num / (a.length * std(a) * std(b) || 1);
}

/**
 * Past analogues: for every other trend, the stored window whose shape is closest to the last WINDOW days of
 * `target`, with what that trend did next. Shape only (not size), so a small trend can match a big one.
 * Only windows followed by FOLLOW known days qualify: an analogue without an outcome says nothing.
 */
export function similar(target: (number | null)[], pool: { id: string; index: (number | null)[] }[], top = 4): Match[] {
  const t = fillGaps(target).slice(-WINDOW);
  if (t.length < WINDOW) return [];
  const ts = shape(t);
  if (std(ts) < MIN_MOVE) return [];

  const found: (Match & { d: number })[] = [];
  for (const { id, index } of pool) {
    const y = fillGaps(index);
    let best: { end: number; d: number; ws: number[] } | null = null;
    for (let end = WINDOW - 1; end + FOLLOW < y.length; end++) {
      const ws = shape(y.slice(end - WINDOW + 1, end + 1));
      if (std(ws) < MIN_MOVE) continue;
      const d = Math.sqrt(mean(ws.map((v, i) => (v - ts[i]) ** 2)));
      if (!best || d < best.d) best = { end, d, ws };
    }
    if (!best) continue;
    const before = y.slice(best.end - WINDOW + 1, best.end + 1);
    const after = y.slice(best.end + 1, best.end + 1 + FOLLOW);
    const change = mean(after.slice(-3)) / Math.max(1e-6, mean(before.slice(-3))) - 1;
    found.push({ id, end: best.end, r: pearson(ts, best.ws), before, after, change, d: best.d });
  }
  return found
    .sort((a, b) => a.d - b.d)
    .slice(0, top)
    .map(({ d: _d, ...m }) => m);
}
