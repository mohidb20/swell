/** Price history and the relationship between attention and price. Descriptive statistics only. */
import type { Hist } from './explore.ts';

export interface Px {
  date: string;
  price: number;
}

const DAY = 864e5;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** CoinGecko points are [ms, price]. One per UTC day; today's is still moving, so it is dropped. */
export function toDaily(points: [number, number][], now = Date.now()): Px[] {
  const byDay = new Map<string, number>();
  for (const [ms, price] of points) if (price > 0) byDay.set(iso(ms), price);
  byDay.delete(iso(now));
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, price]) => ({ date, price }));
}

/** Price and attention on the days both exist. */
export function align(px: Px[], att: Hist): { dates: string[]; price: number[]; views: number[] } {
  const t0 = Date.parse(att.start);
  const out = { dates: [] as string[], price: [] as number[], views: [] as number[] };
  for (const p of px) {
    const v = att.views[Math.round((Date.parse(p.date) - t0) / DAY)];
    if (v == null) continue;
    out.dates.push(p.date);
    out.price.push(p.price);
    out.views.push(v);
  }
  return out;
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

const returns = (v: number[]) => v.slice(1).map((x, i) => Math.log((x + 1) / (v[i] + 1)));

export interface LeadLag {
  /** Positive: attention moves first and price follows `lag` days later. Negative: price moves first. */
  lag: number;
  r: number;
  /** Correlation of the same day's changes. */
  same: number;
  n: number;
}

/** Correlates daily changes in attention with daily changes in price at every offset up to `max` days, and reports the strongest. */
export function leadLag(views: number[], price: number[], max = 14): LeadLag | null {
  const a = returns(views);
  const p = returns(price);
  if (a.length < 60) return null;
  let best = { lag: 0, r: 0 };
  let same = 0;
  for (let lag = -max; lag <= max; lag++) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let t = 0; t < a.length; t++) {
      if (p[t + lag] == null) continue;
      xs.push(a[t]);
      ys.push(p[t + lag]);
    }
    if (xs.length < 40) continue;
    const r = pearson(xs, ys);
    if (lag === 0) same = r;
    if (Math.abs(r) > Math.abs(best.r)) best = { lag, r };
  }
  return { ...best, same, n: a.length };
}

/** Plain-words reading of a correlation, so a weak number is not mistaken for a signal. */
export const strength = (r: number): string => (Math.abs(r) < 0.15 ? 'negligible' : Math.abs(r) < 0.3 ? 'weak' : Math.abs(r) < 0.5 ? 'moderate' : 'strong');

export const changeOver = (px: Px[], days: number): number | null => (px.length > days ? px[px.length - 1].price / px[px.length - 1 - days].price - 1 : null);
