import { analyze } from './lifecycle.ts';
import type { Analysis, ChunkEntity, RawSeries, Stage } from './types.ts';

export const LOOKBACK = 7;

export interface Move {
  id: string;
  from: Stage;
  to: Stage;
}

/** How a call made `back` days ago ("peak in N days") turned out. */
export interface Call {
  id: string;
  windowThen: number;
  /** The peak range the model gave back then, in days from today (negative = already past). */
  range: [number, number];
  outcome: 'inside' | 'outside' | 'pending' | 'faded';
}

export interface Digest {
  back: number;
  moves: Move[];
  risers: { id: string; ratio: number }[];
  fallers: { id: string; ratio: number }[];
  calls: Call[];
}

const cut = (s: RawSeries, k: number): RawSeries => Object.fromEntries(Object.entries(s).map(([src, v]) => [src, v?.slice(0, k)]));
const LIVE: Stage[] = ['emerging', 'rising'];

/** What changed since `back` days ago, recomputed with only the data that existed then (no hindsight). */
export function digest(entities: ChunkEntity[], now: Map<string, Analysis>, n: number, back = LOOKBACK): Digest {
  const moves: (Move & { size: number })[] = [];
  const ratios: { id: string; ratio: number }[] = [];
  const calls: Call[] = [];

  for (const e of entities) {
    const b = now.get(e.id)!;
    const a = analyze({ ...e, series: cut(e.series, n - back) }, n - back);
    // steady <-> fading is the model re-labelling an old, decayed pulse as the window slides, not news.
    const quiet = (s: Stage) => s === 'steady' || s === 'fading';
    if (a.stage !== b.stage && !(quiet(a.stage) && quiet(b.stage))) moves.push({ id: e.id, from: a.stage, to: b.stage, size: Math.abs(b.phase - a.phase) });
    if (a.level > 0.3) ratios.push({ id: e.id, ratio: b.level / a.level });

    if (LIVE.includes(a.stage) && a.window >= 15 && a.daysToPeak) {
      // Day index t0 of the earlier fit maps to (t0 - (n - 1)) days from today.
      const range: [number, number] = [a.fit.t0Low - (n - 1), a.fit.t0High - (n - 1)];
      const settled = b.stage === 'peaking' || b.stage === 'fading';
      const at = b.fit.t0 - (n - 1);
      const outcome = settled ? (at >= range[0] - 1 && at <= range[1] + 1 ? 'inside' : 'outside') : b.stage === 'steady' ? 'faded' : 'pending';
      calls.push({ id: e.id, windowThen: a.window, range, outcome });
    }
  }

  const byRatio = [...ratios].sort((x, y) => y.ratio - x.ratio);
  return {
    back,
    moves: moves.sort((x, y) => y.size - x.size).slice(0, 10).map(({ size: _s, ...m }) => m),
    risers: byRatio.slice(0, 5),
    fallers: byRatio.slice(-5).reverse(),
    calls: calls.sort((x, y) => y.windowThen - x.windowThen).slice(0, 8),
  };
}
