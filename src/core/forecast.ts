import type { Fit, Forecast } from './types.ts';

const WL = [1.5, 2.5, 4, 6, 9, 14, 21];
const WR = [2, 3.5, 6, 9, 14, 21, 30];
const FORECAST_DAYS = 14;
// Residual-noise multiplier, calibrated on the stored 60-day backtest so the nominal 80% band covers about 80%.
const Z80 = 2.2;

/** Asymmetric sech² pulse: rises with width `wl`, decays with width `wr`, equals 1 at t0. */
export function pulse(t: number, t0: number, wl: number, wr: number): number {
  const c = Math.cosh((t - t0) / (t < t0 ? wl : wr));
  return 1 / (c * c);
}

interface Half {
  sp: number;
  spp: number;
  syp: number;
}

function half(y: number[], t0: number, w: number, left: boolean): Half {
  let sp = 0;
  let spp = 0;
  let syp = 0;
  for (let t = 0; t < y.length; t++) {
    if (left ? t > t0 : t <= t0) continue;
    const c = Math.cosh((t - t0) / w);
    const p = 1 / (c * c);
    sp += p;
    spp += p * p;
    syp += y[t] * p;
  }
  return { sp, spp, syp };
}

interface Candidate {
  t0: number;
  wl: number;
  wr: number;
  base: number;
  amp: number;
  sse: number;
}

/**
 * Least-squares fit of base + amp * pulse(t).
 * Left and right halves are tabulated once per (t0, width), so each of the ~4k
 * (t0, wl, wr) combinations is solved in O(1). Returns the best fit plus every
 * fit statistically indistinguishable from it, which gives honest uncertainty.
 */
export function fitPulse(y: number[]): { best: Candidate; near: Candidate[]; sigma: number } {
  const n = y.length;
  let sy = 0;
  let syy = 0;
  let top = 0;
  for (const v of y) {
    sy += v;
    syy += v * v;
    if (v > top) top = v;
  }
  // A fitted crest may not be wildly higher than anything ever observed: a one-day spike cannot justify a 20x forecast.
  const ceiling = 3 * top;
  const t0s: number[] = [];
  for (let t0 = -3; t0 <= n + 27; t0++) t0s.push(t0);
  const left = t0s.map((t0) => WL.map((w) => half(y, t0, w, true)));
  const right = t0s.map((t0) => WR.map((w) => half(y, t0, w, false)));

  const all: Candidate[] = [];
  for (let i = 0; i < t0s.length; i++) {
    for (let a = 0; a < WL.length; a++) {
      for (let b = 0; b < WR.length; b++) {
        const l = left[i][a];
        const r = right[i][b];
        const sp = l.sp + r.sp;
        const spp = l.spp + r.spp;
        const syp = l.syp + r.syp;
        const det = n * spp - sp * sp;
        let amp = det > 1e-9 ? (n * syp - sp * sy) / det : 0;
        let base = (sy - amp * sp) / n;
        if (amp < 0) {
          amp = 0;
          base = sy / n;
        } else if (base < 0) {
          base = 0;
          amp = spp > 0 ? syp / spp : 0;
        }
        if (base + amp > ceiling) continue;
        const sse = syy - 2 * base * sy - 2 * amp * syp + n * base * base + 2 * base * amp * sp + amp * amp * spp;
        // A peak far beyond the data is barely constrained; nudge ties toward the observed window.
        const gap = Math.max(0, t0s[i] - (n - 1));
        all.push({ t0: t0s[i], wl: WL[a], wr: WR[b], base, amp, sse: Math.max(0, sse) * (1 + 0.004 * gap) });
      }
    }
  }
  let best = all[0];
  for (const c of all) if (c.sse < best.sse) best = c;
  const sigma = Math.sqrt(best.sse / Math.max(1, n - 5));
  const cut = best.sse + 4 * sigma * sigma;
  const near = all.filter((c) => c.sse <= cut);
  return { best, near, sigma };
}

export function toFit(r: ReturnType<typeof fitPulse>): Fit {
  const t0s = r.near.map((c) => c.t0);
  return {
    base: r.best.base,
    amp: r.best.amp,
    t0: r.best.t0,
    wl: r.best.wl,
    wr: r.best.wr,
    sigma: r.sigma,
    t0Low: Math.min(...t0s),
    t0High: Math.max(...t0s),
  };
}

/** 80% band: envelope of all near-best fits, widened by residual noise. */
export function forecast(y: number[], r: ReturnType<typeof fitPulse>, days = FORECAST_DAYS): Forecast {
  const n = y.length;
  const step = Math.max(1, Math.floor(r.near.length / 120));
  const sample = r.near.filter((_, i) => i % step === 0);
  const mid: number[] = [];
  const low: number[] = [];
  const high: number[] = [];
  for (let h = 1; h <= days; h++) {
    const t = n - 1 + h;
    const m = r.best.base + r.best.amp * pulse(t, r.best.t0, r.best.wl, r.best.wr);
    let lo = m;
    let hi = m;
    for (const c of sample) {
      const v = c.base + c.amp * pulse(t, c.t0, c.wl, c.wr);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const noise = Z80 * r.sigma;
    mid.push(m);
    low.push(Math.max(0, lo - noise));
    high.push(hi + noise);
  }
  const tail = y.slice(-3);
  return { from: n, mid, low, high, naive: tail.reduce((a, b) => a + b, 0) / tail.length };
}
