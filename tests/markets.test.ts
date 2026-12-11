import { describe, expect, it } from 'vitest';
import { align, changeOver, leadLag, strength, toDaily } from '../src/core/markets.ts';

const day = (i: number) => Date.UTC(2026, 0, 1) + i * 864e5;
// deterministic pseudo-random walk
const rnd = (() => {
  let s = 7;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
})();

describe('markets', () => {
  it('keeps one price per day and drops today, which is still moving', () => {
    const px = toDaily([[day(0), 10], [day(0) + 3600e3, 11], [day(1), 12], [day(2), 13]], day(2) + 5e3);
    expect(px).toEqual([{ date: '2026-01-01', price: 11 }, { date: '2026-01-02', price: 12 }]);
  });

  it('aligns on dates both series have', () => {
    const a = align([{ date: '2026-01-02', price: 5 }, { date: '2026-01-09', price: 6 }], { start: '2026-01-01', views: [1, 2, 3] });
    expect(a).toEqual({ dates: ['2026-01-02'], price: [5], views: [2] });
  });

  it('finds attention leading price by the built-in delay', () => {
    const n = 300;
    const shocks = Array.from({ length: n }, rnd);
    const views: number[] = [1000];
    for (let i = 1; i < n; i++) views.push(views[i - 1] * Math.exp(shocks[i]));
    const price: number[] = [100];
    for (let i = 1; i < n; i++) price.push(price[i - 1] * Math.exp(i > 3 ? shocks[i - 3] : 0));
    const ll = leadLag(views, price)!;
    expect(ll.lag).toBe(3);
    expect(ll.r).toBeGreaterThan(0.9);
  });

  it('reports nothing for unrelated series and for too little data', () => {
    const n = 300;
    const a = Array.from({ length: n }, () => 1000 * Math.exp(rnd()));
    const b = Array.from({ length: n }, () => 100 * Math.exp(rnd()));
    expect(Math.abs(leadLag(a, b)!.r)).toBeLessThan(0.3);
    expect(leadLag([1, 2, 3], [1, 2, 3])).toBeNull();
  });

  it('words correlations and measures change', () => {
    expect(strength(0.05)).toBe('negligible');
    expect(strength(-0.4)).toBe('moderate');
    const px = Array.from({ length: 40 }, (_, i) => ({ date: String(i), price: 100 + i }));
    expect(changeOver(px, 30)).toBeCloseTo(139 / 109 - 1);
    expect(changeOver(px.slice(0, 5), 30)).toBeNull();
  });
});
