import { describe, expect, it } from 'vitest';
import { bucket, byYear, modelInput, parseViews, stats } from '../src/core/explore.ts';

const items = (days: number, f: (i: number) => number, from = Date.UTC(2024, 0, 1)) =>
  Array.from({ length: days }, (_, i) => ({ timestamp: new Date(from + i * 864e5).toISOString().slice(0, 10).replaceAll('-', '') + '00', views: f(i) }));

describe('explore', () => {
  it('fills days the API leaves out with zero', () => {
    const h = parseViews([{ timestamp: '2024010100', views: 5 }, { timestamp: '2024010400', views: 7 }]);
    expect(h).toEqual({ start: '2024-01-01', views: [5, 0, 0, 7] });
    expect(parseViews([]).views).toEqual([]);
  });

  it('compares the last 30 days with the 30 before and with a year ago', () => {
    const h = parseViews(items(400, (i) => (i >= 370 ? 200 : i >= 340 ? 100 : i >= 5 && i < 35 ? 50 : 100)));
    const s = stats(h);
    expect(s.avg30).toBe(200);
    expect(s.vsPrev).toBeCloseTo(1);
    expect(s.vsYear).not.toBeNull();
    expect(stats(parseViews(items(40, () => 1))).vsPrev).toBeNull();
    expect(stats(parseViews(items(40, () => 1))).vsYear).toBeNull();
  });

  it('finds the all-time peak day', () => {
    const s = stats(parseViews(items(10, (i) => (i === 6 ? 999 : 1))));
    expect(s.peak).toEqual({ date: '2024-01-07', views: 999 });
    expect(s.total).toBe(1008);
  });

  it('groups by year with the peak of each', () => {
    const h = parseViews(items(400, (i) => (i === 3 ? 50 : i === 380 ? 80 : 10)));
    const y = byYear(h);
    expect(y.map((r) => r.year)).toEqual([2024, 2025]);
    expect(y[0].peak).toBe(50);
    expect(y[1].peakDate).toBe('2025-01-15');
    expect(y[0].days + y[1].days).toBe(400);
  });

  it('averages buckets aligned to the newest day', () => {
    const h = parseViews(items(10, (i) => i));
    const b = bucket(h, 4);
    expect(b.map((p) => p.y)).toEqual([0.5, 3.5, 7.5]);
  });

  it('hands the model 90 days and a typical level that ignores a recent spike', () => {
    const h = parseViews(items(300, (i) => (i > 295 ? 5000 : 100)));
    const m = modelInput(h);
    expect(m.series).toHaveLength(90);
    expect(m.scale).toBe(100);
  });
});
