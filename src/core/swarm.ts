export interface Dot {
  id: string;
  x: number;
  y: number;
  r: number;
}
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Label {
  id: string;
  /** Anchor point of the text, with the matching SVG text-anchor. */
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  rect: Rect;
}

const GAP = 1.5;

/**
 * Pack dots around their ideal spots without overlap. Each dot takes the nearest free spot, preferring to
 * sink down into the hill (dy > 0), then sideways, and only last to float above the curve. Dots are
 * placed in the order given, so pass the most important first.
 */
export function swarm(dots: Dot[], box: Box): Dot[] {
  const placed: Dot[] = [];
  for (const d of dots) {
    const inside = (x: number, y: number) => x >= box.x0 + d.r && x <= box.x1 - d.r && y >= box.y0 + d.r && y <= box.y1 - d.r;
    const free = (x: number, y: number) => placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + d.r + GAP);
    let best: { x: number; y: number; cost: number } | null = null;
    const step = d.r * 0.5;
    for (let ring = 0; ring < 800; ring += step) {
      if (best && ring * 0.8 >= best.cost) break; // every farther ring costs at least 0.8 per pixel
      const n = ring === 0 ? 1 : Math.max(8, Math.ceil((2 * Math.PI * ring) / (d.r * 0.7)));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * Math.PI;
        const dx = ring * Math.cos(a);
        const dy = ring * Math.sin(a); // SVG y grows downward: dy > 0 sinks into the hill
        const x = d.x + dx;
        const y = d.y + dy;
        const cost = Math.hypot(dx * 1.5, dy > 0 ? dy * 0.8 : dy * 2);
        if ((best && cost >= best.cost) || !inside(x, y) || !free(x, y)) continue;
        best = { x, y, cost };
      }
    }
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    placed.push({ id: d.id, r: d.r, x: best?.x ?? clamp(d.x, box.x0 + d.r, box.x1 - d.r), y: best?.y ?? clamp(d.y, box.y0 + d.r, box.y1 - d.r) });
  }
  return placed;
}

const hits = (a: Rect, b: Rect, pad = 3) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const hitsDot = (r: Rect, d: Dot) => {
  const nx = Math.min(r.x + r.w, Math.max(r.x, d.x));
  const ny = Math.min(r.y + r.h, Math.max(r.y, d.y));
  return Math.hypot(nx - d.x, ny - d.y) < d.r + 2;
};

/**
 * Put a text label next to each wanted dot, trying above, right, left, then below. A label that cannot sit
 * inside the box without touching another label or any dot is left out instead of overprinting.
 * `want` is in priority order; `w` is the measured text width.
 */
export function placeLabels(dots: Dot[], want: { id: string; w: number }[], box: Box, h = 13): Label[] {
  const out: Label[] = [];
  for (const { id, w } of want) {
    const d = dots.find((p) => p.id === id);
    if (!d) continue;
    const tries: [Label['anchor'], number, number, Rect][] = [
      ['middle', d.x, d.y - d.r - 5, { x: d.x - w / 2, y: d.y - d.r - 5 - h, w, h }],
      ['start', d.x + d.r + 5, d.y, { x: d.x + d.r + 5, y: d.y - h / 2, w, h }],
      ['end', d.x - d.r - 5, d.y, { x: d.x - d.r - 5 - w, y: d.y - h / 2, w, h }],
      ['middle', d.x, d.y + d.r + 5 + h, { x: d.x - w / 2, y: d.y + d.r + 5, w, h }],
    ];
    for (const [anchor, x, y, rect] of tries) {
      const inBox = rect.x >= box.x0 && rect.x + rect.w <= box.x1 && rect.y >= box.y0 && rect.y + rect.h <= box.y1;
      if (!inBox || out.some((l) => hits(l.rect, rect)) || dots.some((p) => hitsDot(rect, p))) continue;
      out.push({ id, x, y: anchor === 'middle' ? y - 3 : y + h * 0.32, anchor, rect });
      break;
    }
  }
  return out;
}
