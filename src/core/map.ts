/** Phase boundaries of the four stages, the same ones the wave on the home page uses. */
const EDGES = [0, 0.125, 0.45, 0.56, 1];

/**
 * Horizontal position 0..1 on the map. Each stage gets an equal quarter of the width (the peaking band is narrow in
 * phase terms but holds many trends), and the trend sits inside its quarter by its phase. Steady trends are not on
 * a wave, so they have no position.
 */
export function xOf(stage: string, phase: number): number | null {
  if (stage === 'steady') return null;
  const p = Math.min(1, Math.max(0, phase));
  let b = EDGES.findIndex((e, i) => i > 0 && p <= e) - 1;
  if (b < 0) b = 3;
  return (b + (p - EDGES[b]) / (EDGES[b + 1] - EDGES[b])) / 4;
}

/** Attention vs normal on a log2 scale, so 0.5x and 2x are equally far from 1x. */
export const yOf = (level: number) => Math.log2(Math.max(level, 0.05));

/** A trend is "big" when attention is at least this multiple of its normal level. */
export const BIG = 2;

export type Quadrant = 'act' | 'watch' | 'late' | 'skip';

/** Before the peak and above normal: act. Before the peak but small: watch. Past the peak: late (big) or skip (small). */
export function quadrant(x: number, level: number): Quadrant {
  const early = x < 0.5;
  const big = level >= BIG;
  return early ? (big ? 'act' : 'watch') : big ? 'late' : 'skip';
}

/** Axis ticks for a log2 range: the powers of two inside it, as multiples of normal. */
export function ticks(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) out.push(e);
  return out;
}

/** The point nearest to `from` inside a ±60° cone of `dir` (a unit vector), for keyboard travel on the chart. */
export function neighbour(pts: { cx: number; cy: number }[], from: number, dir: [number, number]): number {
  const f = pts[from];
  let best = -1;
  let bd = Infinity;
  pts.forEach((p, k) => {
    const dx = p.cx - f.cx;
    const dy = p.cy - f.cy;
    const d = Math.hypot(dx, dy);
    if (k !== from && d && (dx * dir[0] + dy * dir[1]) / d > 0.5 && d < bd) [best, bd] = [k, d];
  });
  return best;
}
