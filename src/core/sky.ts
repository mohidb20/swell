import type { Stage } from './types.ts';

/** The fields of a trend the sky uses. Every visual attribute below comes from one of these. */
export interface SkyIn {
  id: string;
  category: string;
  stage: Stage;
  phase: number;
  level: number;
  growth: number;
  window: number;
}

export interface Star {
  /** Index into the input rows. */
  i: number;
  x: number;
  y: number;
  /** Core radius in px, from how far attention is above normal. */
  size: number;
  /** Pulse speed, from how fast attention is changing. */
  rate: number;
  /** Still has room to act on (window score 40 or more). */
  ring: boolean;
  cat: number;
}

export interface Galaxy {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface Sky {
  stars: Star[];
  galaxies: Galaxy[];
  edges: [number, number][];
}

/** Deterministic 0..1 from a string, so a trend sits in the same place every visit until its data moves it. */
export function hash(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** level 0.25x normal -> 1.4px, 8x or more -> 5px. */
export const sizeOf = (level: number) => 1.4 + 3.6 * clamp((Math.log2(Math.max(level, 0.25)) + 2) / 5, 0, 1);
/** Radians per second of the pulse: calm for steady trends, quicker as the daily change grows. */
export const rateOf = (growth: number) => 0.6 + clamp(Math.abs(growth) * 10, 0, 2.2);

/**
 * Distance from a galaxy's core as a fraction of its radius: peaking trends sit at the core, emerging and fading
 * ones toward the rim, steady trends in the outer halo. `jitter` (0..1) keeps trends with equal values apart.
 */
export function radial(stage: Stage, phase: number, jitter: number): number {
  if (stage === 'steady') return 0.72 + 0.28 * jitter;
  const d = clamp(Math.abs(phase - 0.5) * 2, 0, 1);
  // d ** 0.6 spreads the many trends that peak together instead of stacking them on one point.
  return clamp(0.16 + 0.84 * d ** 0.6 + 0.24 * (jitter - 0.5), 0.1, 1);
}

/**
 * Place every trend. The biggest category sits in the middle and the rest ring it; each galaxy's radius grows with
 * its size so that a category of 98 does not look like one of 5.
 */
export function layout(rows: SkyIn[], cats: { id: string; count: number }[], W: number, H: number): Sky {
  const m = Math.min(W, H);
  const order = [...cats].sort((a, b) => b.count - a.count);
  const maxC = Math.max(1, order[0]?.count ?? 1);
  const ring = order.slice(1);
  const galaxies: Galaxy[] = order.map((c, k) => {
    const r = m * (k === 0 ? 0.24 : 0.09 + 0.07 * Math.sqrt(c.count / maxC));
    if (k === 0) return { id: c.id, x: W / 2, y: H / 2, r };
    const a = ((k - 1) / Math.max(1, ring.length)) * Math.PI * 2 - Math.PI / 2;
    return { id: c.id, x: W / 2 + Math.cos(a) * W * 0.36, y: H / 2 + Math.sin(a) * H * 0.36, r };
  });
  const gi = new Map(galaxies.map((g, k) => [g.id, k]));
  const stars: Star[] = [];
  rows.forEach((t, i) => {
    const k = gi.get(t.category);
    if (k == null) return;
    const g = galaxies[k];
    const a = hash(t.id, 1) * Math.PI * 2;
    const d = radial(t.stage, t.phase, hash(t.id, 2)) * g.r;
    stars.push({ i, x: g.x + Math.cos(a) * d, y: g.y + Math.sin(a) * d * 0.82, size: sizeOf(t.level), rate: rateOf(t.growth), ring: t.window >= 40, cat: k });
  });

  // Constellations: each moving star joins its two nearest moving neighbours in the same category.
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  const live = stars.filter((s) => rows[s.i].stage !== 'steady');
  for (const s of live) {
    const near = live
      .filter((o) => o !== s && o.cat === s.cat)
      .map((o) => [o, Math.hypot(o.x - s.x, o.y - s.y)] as const)
      .sort((p, q) => p[1] - q[1])
      .slice(0, 2);
    for (const [o, d] of near) {
      const key = s.i < o.i ? `${s.i}-${o.i}` : `${o.i}-${s.i}`;
      if (d < galaxies[s.cat].r * 1.1 && !seen.has(key)) {
        seen.add(key);
        edges.push([stars.indexOf(s), stars.indexOf(o)]);
      }
    }
  }
  return { stars, galaxies, edges };
}

/** The star nearest to `from` inside a ±60° cone of `dir` (a unit vector), for keyboard travel. */
export function neighbour(stars: Star[], from: number, dir: [number, number]): number {
  const f = stars[from];
  let best = -1;
  let bd = Infinity;
  stars.forEach((s, k) => {
    if (k === from) return;
    const dx = s.x - f.x;
    const dy = s.y - f.y;
    const d = Math.hypot(dx, dy);
    if (d && (dx * dir[0] + dy * dir[1]) / d > 0.5 && d < bd) [best, bd] = [k, d];
  });
  return best;
}
