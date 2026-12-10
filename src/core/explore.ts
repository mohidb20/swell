import { medianScale } from './lifecycle.ts';

/** Daily history for one article. `start` is the ISO date of views[0]; days the API omits (zero views) are filled with 0. */
export interface Hist {
  start: string;
  views: number[];
}

const DAY = 864e5;
export const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

/** Wikimedia items carry timestamps like "2015070100". */
export function parseViews(items: { timestamp: string; views: number }[]): Hist {
  if (!items.length) return { start: '', views: [] };
  const at = (t: string) => Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8));
  const first = at(items[0].timestamp);
  const views = new Array<number>(Math.round((at(items[items.length - 1].timestamp) - first) / DAY) + 1).fill(0);
  for (const it of items) views[Math.round((at(it.timestamp) - first) / DAY)] = it.views;
  return { start: iso(first), views };
}

/** Average views per day in consecutive buckets of `days`, newest bucket aligned to the last day. */
export function bucket(h: Hist, days: number): { x: number; y: number }[] {
  const t0 = Date.parse(h.start);
  const out: { x: number; y: number }[] = [];
  for (let end = h.views.length; end > 0; end -= days) {
    const from = Math.max(0, end - days);
    out.unshift({ x: t0 + ((from + end - 1) / 2) * DAY, y: mean(h.views.slice(from, end)) });
  }
  return out;
}

export interface Stats {
  avg30: number;
  /** Change of the last 30 days against the 30 before, or null with no earlier data. */
  vsPrev: number | null;
  /** Change against the same 30 days a year ago, or null with under a year of history. */
  vsYear: number | null;
  peak: { date: string; views: number };
  total: number;
  days: number;
}

const change = (now: number, then: number) => (then > 0 ? now / then - 1 : null);

export function stats(h: Hist): Stats {
  const v = h.views;
  const n = v.length;
  const avg30 = mean(v.slice(-30));
  let pk = 0;
  v.forEach((x, i) => (x > v[pk] ? (pk = i) : 0));
  return {
    avg30,
    vsPrev: n >= 60 ? change(avg30, mean(v.slice(-60, -30))) : null,
    vsYear: n >= 395 ? change(avg30, mean(v.slice(n - 395, n - 365))) : null,
    peak: { date: iso(Date.parse(h.start) + pk * DAY), views: v[pk] ?? 0 },
    total: v.reduce((a, b) => a + b, 0),
    days: n,
  };
}

export function byYear(h: Hist): { year: number; days: number; total: number; avg: number; peak: number; peakDate: string }[] {
  const t0 = Date.parse(h.start);
  const rows = new Map<number, { year: number; days: number; total: number; peak: number; peakDate: string }>();
  h.views.forEach((x, i) => {
    const d = iso(t0 + i * DAY);
    const y = +d.slice(0, 4);
    const r = rows.get(y) ?? { year: y, days: 0, total: 0, peak: -1, peakDate: d };
    r.days++;
    r.total += x;
    if (x > r.peak) (r.peak = x), (r.peakDate = d);
    rows.set(y, r);
  });
  return [...rows.values()].map((r) => ({ ...r, avg: r.total / r.days }));
}

/** What the lifecycle model gets: the last `n` days, scaled by this article's typical (median) level over the last year. */
export function modelInput(h: Hist, n = 90): { series: number[]; scale: number } {
  return { series: h.views.slice(-n), scale: medianScale(h.views.slice(-365)) };
}
