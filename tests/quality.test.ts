import { describe, expect, it } from 'vitest';
import { quality } from '../src/core/quality.ts';

const flat = (n: number, v: number) => Array.from({ length: n }, () => v);

describe('quality', () => {
  it('rates a long, busy, two-source series high with no notes', () => {
    const q = quality({ wiki: flat(60, 5000), trends: flat(60, 50) }, 60);
    expect(q.grade).toBe('high');
    expect(q.notes).toEqual([]);
  });
  it('penalises gaps in the last 28 days', () => {
    const wiki: (number | null)[] = flat(60, 5000);
    for (let i = 40; i < 50; i++) wiki[i] = null;
    const q = quality({ wiki, trends: flat(60, 50) }, 60);
    expect(q.score).toBeLessThan(85);
    expect(q.notes.join(' ')).toMatch(/missing 10 of the last 28/);
  });
  it('flags low volume and single-source series', () => {
    const q = quality({ wiki: flat(60, 100) }, 60);
    expect(q.grade).not.toBe('high');
    expect(q.notes.join(' ')).toMatch(/Low volume/);
    expect(q.notes.join(' ')).toMatch(/Only one source/);
  });
  it('flags an isolated spike but not a real, sustained surge', () => {
    const spike = flat(60, 1000);
    spike[30] = 50000;
    expect(quality({ wiki: spike, trends: flat(60, 50) }, 60).notes.join(' ')).toMatch(/isolated one-day spike/);
    const surge = flat(60, 1000).map((v, i) => (i >= 30 && i < 35 ? 50000 : v));
    expect(quality({ wiki: surge, trends: flat(60, 50) }, 60).notes.join(' ')).not.toMatch(/spike/);
  });
  it('flags a stale Google Trends series', () => {
    const trends: (number | null)[] = flat(60, 50);
    for (let i = 52; i < 60; i++) trends[i] = null;
    expect(quality({ wiki: flat(60, 5000), trends }, 60).notes.join(' ')).toMatch(/8 days behind/);
  });
  it('scores zero without Wikipedia data', () => {
    expect(quality({ trends: flat(60, 50) }, 60).score).toBe(0);
  });
});
