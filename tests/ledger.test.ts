import { describe, expect, it } from 'vitest';
import { addTally, fromTally, score, tally } from '../src/core/backtest.ts';
import { composite } from '../src/core/lifecycle.ts';

const p = (mid: number, actual: number) => ({ mid, low: mid - 0.2, high: mid + 0.2, naive: 1, actual });

describe('folding old forecasts into daily totals', () => {
  const a = [p(1, 1.1), p(2, 3)];
  const b = [p(1.5, 1.4), p(0.5, 2), p(1, 1)];
  it('gives the same score as keeping every record', () => {
    const folded = fromTally(addTally(tally(a), tally(b)));
    const full = score([...a, ...b]);
    expect(folded.n).toBe(5);
    expect(folded.coverage).toBeCloseTo(full.coverage);
    expect(folded.smape).toBeCloseTo(full.smape);
    expect(folded.skill).toBeCloseTo(full.skill);
  });
  it('is empty-safe', () => expect(fromTally(tally([]))).toEqual({ n: 0, coverage: 0, smape: 0, smapeNaive: 0, skill: 0 }));
});

describe('attention index', () => {
  it('leaves a day blank when Wikipedia has no value yet, instead of judging it on the other sources alone', () => {
    const e = { scale: { wiki: 100, hn: 1 }, series: { wiki: [100, 100, null], hn: [1, 1, 0] } };
    expect(composite(e, 3)).toEqual([1, 1, null]);
  });
});
