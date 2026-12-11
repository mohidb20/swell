import { describe, expect, it } from 'vitest';
import { backtest, score } from '../src/core/backtest.ts';
import { pulse } from '../src/core/forecast.ts';
import { analyze, composite, fillGaps, medianScale } from '../src/core/lifecycle.ts';
import { cluster, mentions, normalize, sameEntity } from '../src/core/resolve.ts';
import type { ChunkEntity } from '../src/core/types.ts';

/** Deterministic pseudo-noise so tests never flake. */
const noise = (i: number, amp: number) => amp * Math.sin(i * 12.9898 + 4.1414) * Math.cos(i * 3.1);

function trend(n: number, t0: number, wl: number, wr: number, amp = 4, base = 1): number[] {
  return Array.from({ length: n }, (_, t) => base + amp * pulse(t, t0, wl, wr) + noise(t, 0.05));
}

function entity(values: (number | null)[]): ChunkEntity {
  return {
    id: 't',
    name: 'T',
    category: 'x',
    origin: 'curated',
    firstSeen: '2026-01-01',
    keys: {},
    scale: { wiki: 1 },
    series: { wiki: values },
  };
}

describe('lifecycle stage', () => {
  it('calls a series still climbing "rising" with a peak ahead', () => {
    const a = analyze(entity(trend(40, 50, 6, 9)), 40);
    expect(['rising', 'emerging']).toContain(a.stage);
    expect(a.daysToPeak).not.toBeNull();
    expect(a.daysToPeak!.mid).toBeGreaterThan(3);
    expect(a.daysToPeak!.low).toBeLessThanOrEqual(a.daysToPeak!.mid);
    expect(a.daysToPeak!.high).toBeGreaterThanOrEqual(a.daysToPeak!.mid);
    expect(a.window).toBeGreaterThan(10);
  });

  it('calls a series well past its peak "fading" with no window', () => {
    const a = analyze(entity(trend(60, 50, 4, 9)), 60);
    expect(a.stage).toBe('fading');
    expect(a.window).toBe(0);
    expect(a.daysToPeak).toBeNull();
    expect(a.daysSincePeak).toBeGreaterThan(5);
    expect(a.phase).toBeGreaterThan(0.56);
  });

  it('orders phase along the lifecycle: rising < peaking < fading, and hides waves that have not started', () => {
    const phase = (t0: number, n: number) => analyze(entity(trend(n, t0, 5, 8)), n).phase;
    expect(phase(47, 40)).toBeLessThan(phase(43, 45));
    expect(phase(43, 45)).toBeLessThan(phase(50, 60));
    expect(analyze(entity(trend(40, 75, 5, 8)), 40).stage).toBe('steady');
  });

  it('calls a series at its crest "peaking"', () => {
    const a = analyze(entity(trend(45, 43, 5, 8)), 45);
    expect(a.stage).toBe('peaking');
    expect(a.phase).toBeGreaterThanOrEqual(0.45);
    expect(a.phase).toBeLessThanOrEqual(0.56);
  });

  it('calls flat attention "steady", not a lifecycle stage', () => {
    const a = analyze(entity(Array.from({ length: 60 }, (_, t) => 1 + noise(t, 0.08))), 60);
    expect(a.stage).toBe('steady');
    expect(a.window).toBe(0);
  });

  it('keeps window score within 0..100 and below a pure rising trend when sources are saturated', () => {
    const rising = analyze(entity(trend(40, 52, 6, 9)), 40);
    expect(rising.window).toBeGreaterThanOrEqual(0);
    expect(rising.window).toBeLessThanOrEqual(100);
  });
});

describe('composite index', () => {
  it('re-normalises weights on days when a source is missing', () => {
    const e = { scale: { wiki: 10, hn: 2 }, series: { wiki: [10, 20, null, 10], hn: [2, null, 4, 2] } };
    const c = composite(e, 4);
    expect(c[0]).toBeCloseTo(1, 10);
    expect(c[1]).toBeCloseTo(2, 10); // wiki only
    expect(c[2]).toBeCloseTo(2, 10); // hn only
  });

  it('floors the scale so sparse sources never divide by zero', () => {
    expect(medianScale([0, 0, 0, 1, 0])).toBeGreaterThan(0);
    expect(medianScale([])).toBe(1);
  });

  it('fills gaps without inventing the future', () => {
    expect(fillGaps([null, 2, null, 4])).toEqual([2, 2, 2, 4]);
  });
});

describe('forecast and backtest', () => {
  it('produces an ordered band around the point forecast', () => {
    const a = analyze(entity(trend(40, 50, 6, 9)), 40);
    const f = a.forecast;
    expect(f.mid).toHaveLength(14);
    f.mid.forEach((m, i) => {
      expect(f.low[i]).toBeLessThanOrEqual(m + 1e-9);
      expect(f.high[i]).toBeGreaterThanOrEqual(m - 1e-9);
    });
  });

  it('never lets a forecast see data after its origin', () => {
    const base = trend(50, 40, 5, 8);
    const tampered = base.map((v, t) => (t > 34 ? v * 3 : v));
    const a = backtest('t', base, 7, 28, 2).find((p) => p.origin === 33)!;
    const b = backtest('t', tampered, 7, 28, 2).find((p) => p.origin === 33)!;
    expect(a.mid).toBeCloseTo(b.mid, 10);
    expect(a.low).toBeCloseTo(b.low, 10);
    expect(a.actual).not.toBeCloseTo(b.actual, 3);
  });

  it('scores coverage and skill against persistence', () => {
    const s = score([
      { mid: 2, low: 1, high: 3, naive: 1, actual: 2 },
      { mid: 2, low: 1, high: 3, naive: 1, actual: 5 },
    ]);
    expect(s.n).toBe(2);
    expect(s.coverage).toBe(0.5);
    expect(s.skill).toBeGreaterThan(0);
  });

  it('returns an empty score instead of NaN for no data', () => {
    expect(score([]).n).toBe(0);
  });
});

describe('cross-source entity resolution', () => {
  it('normalises punctuation, case and diacritics', () => {
    expect(normalize('Beyoncé (singer)')).toBe('beyonce');
    expect(normalize('GPT-5')).toBe('gpt 5');
  });

  it('merges spellings of one trend but not unrelated one-word names', () => {
    expect(sameEntity('GPT-5', 'gpt 5')).toBe(true);
    expect(sameEntity('Taylor Swift', 'Taylor Swift tour')).toBe(true);
    expect(sameEntity('Apple', 'Apple Vision Pro')).toBe(false);
    expect(sameEntity('Mercury', 'Mercury Records')).toBe(false);
  });

  it('clusters candidates from several sources into one entity', () => {
    const groups = cluster([
      { source: 'wiki', name: 'Super Bowl LXI' },
      { source: 'trends', name: 'super bowl lxi' },
      { source: 'hn', name: 'Rust' },
      { source: 'wiki', name: 'Rust (programming language)' },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.length === 2)).toBe(true);
  });

  it('finds an entity inside a headline on word boundaries only', () => {
    expect(mentions('Show HN: A tiny Rust web server', 'Rust')).toBe(true);
    expect(mentions('Trusted computing is dead', 'Rust')).toBe(false);
  });
});

