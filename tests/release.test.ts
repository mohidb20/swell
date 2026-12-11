import { describe, expect, it } from 'vitest';
import { around, classify, comparables, lift, pattern, PRE, releaseOn } from '../src/core/release.ts';

const NOW = Date.UTC(2026, 11, 10);
const flat = (base: number, peak: number, at: number) => Array.from({ length: 91 }, (_, i) => (i === PRE + at ? peak : base));

describe('release', () => {
  it('classifies by the first known type', () => {
    expect(classify(['Q123', 'Q11424'])).toBe('film');
    expect(classify(['Q5'])).toBe('person');
    expect(classify([])).toBe('other');
  });

  it('takes the earliest day-precision release date and counts days to it', () => {
    const r = releaseOn(
      [
        { time: '+2026-12-18T00:00:00Z', precision: 11 },
        { time: '+2026-12-14T00:00:00Z', precision: 11 },
        { time: '+2026-01-00T00:00:00Z', precision: 9 },
      ],
      NOW,
    );
    expect(r).toEqual({ date: '2026-12-14', days: 4 });
    expect(releaseOn([{ time: '+2027-00-00T00:00:00Z', precision: 9 }], NOW)).toBeNull();
  });

  it('picks comparables of similar reach and skips ones that have not settled', () => {
    const cat = [
      { t: 'Big', d: '2025-01-01', l: 200 },
      { t: 'Mid', d: '2025-02-01', l: 60 },
      { t: 'Tiny', d: '2025-03-01', l: 5 },
      { t: 'Fresh', d: '2026-12-01', l: 60 },
      { t: 'Self', d: '2025-04-01', l: 60 },
    ];
    expect(comparables(cat, { title: 'Self', links: 55 }, NOW, 2).map((p) => p.t)).toEqual(['Mid', 'Big']);
  });

  it('measures peak against the level k days before release', () => {
    expect(lift(flat(100, 500, 2), 10)).toEqual({ ratio: 5, offset: 2 });
    expect(lift(flat(0, 500, 2), 10)).toBeNull();
    expect(lift(flat(100, 500, 2), 58)).toBeNull();
  });

  it('summarises only when there are enough comparables', () => {
    const l = (ratio: number, offset: number) => ({ ratio, offset });
    expect(pattern([l(2, 1), l(3, 1)])).toBeNull();
    const p = pattern([l(2, 0), l(4, 1), l(6, 1), l(8, 3), null])!;
    expect(p).toMatchObject({ n: 4, median: 6, lo: 4, hi: 8, offset: 1 });
  });

  it('lines a series up on release day', () => {
    const h = { start: '2026-01-01', views: Array.from({ length: 200 }, (_, i) => i) };
    const w = around(h, '2026-03-02');
    expect(w).toHaveLength(91);
    expect(w[PRE]).toBe(60);
    expect(around({ start: '2026-03-01', views: [7, 8] }, '2026-03-02')[PRE - 1]).toBe(7);
  });
});
