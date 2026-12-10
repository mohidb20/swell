import { describe, expect, it } from 'vitest';
import { placeLabels, swarm } from '../src/core/swarm.ts';
import type { Box, Dot } from '../src/core/swarm.ts';

const box: Box = { x0: 0, y0: 0, x1: 900, y1: 360 };
/** Deterministic pseudo-random in [0, 1). */
const rnd = (i: number) => (Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1 > 0 ? (Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1 : 1 + ((Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1);

const crowd = (n: number, spread: number): Dot[] =>
  Array.from({ length: n }, (_, i) => ({ id: `d${i}`, x: 450 + (rnd(i) - 0.5) * spread, y: 120 + rnd(i + 99) * spread, r: 4 + Math.floor(rnd(i + 7) * 5) }));

describe('swarm', () => {
  it('never overlaps dots, even when many want the same spot', () => {
    for (const dots of [crowd(40, 0), crowd(60, 40), crowd(30, 400)]) {
      const out = swarm(dots, box);
      for (let i = 0; i < out.length; i++) {
        for (let j = i + 1; j < out.length; j++) expect(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y)).toBeGreaterThanOrEqual(out[i].r + out[j].r);
      }
    }
  });

  it('keeps every dot fully inside the box', () => {
    const dots = [...crowd(30, 0), { id: 'edge', x: -20, y: 500, r: 9 }, { id: 'far', x: 2000, y: -50, r: 9 }];
    for (const d of swarm(dots, box)) {
      expect(d.x - d.r).toBeGreaterThanOrEqual(box.x0);
      expect(d.x + d.r).toBeLessThanOrEqual(box.x1);
      expect(d.y - d.r).toBeGreaterThanOrEqual(box.y0);
      expect(d.y + d.r).toBeLessThanOrEqual(box.y1);
    }
  });

  it('leaves a lone dot exactly where it asked to be, and is deterministic', () => {
    expect(swarm([{ id: 'a', x: 300, y: 100, r: 6 }], box)).toEqual([{ id: 'a', x: 300, y: 100, r: 6 }]);
    expect(swarm(crowd(25, 0), box)).toEqual(swarm(crowd(25, 0), box));
  });

  it('sinks a crowd into the hill below the curve rather than floating above it', () => {
    const out = swarm(crowd(20, 0), box);
    const above = out.filter((d) => d.y < 120 - 1).length;
    const below = out.filter((d) => d.y > 120 + 1).length;
    expect(below).toBeGreaterThan(above);
  });
});

describe('placeLabels', () => {
  const dots = swarm(crowd(45, 60), box);
  const want = dots.map((d, i) => ({ id: d.id, w: 40 + (i % 5) * 18 }));
  const labels = placeLabels(dots, want, box);

  it('places some labels and drops the ones that do not fit', () => {
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.length).toBeLessThan(want.length);
  });

  it('never overlaps another label, a dot, or the edge', () => {
    for (const l of labels) {
      expect(l.rect.x).toBeGreaterThanOrEqual(box.x0);
      expect(l.rect.x + l.rect.w).toBeLessThanOrEqual(box.x1);
      expect(l.rect.y).toBeGreaterThanOrEqual(box.y0);
      expect(l.rect.y + l.rect.h).toBeLessThanOrEqual(box.y1);
      for (const d of dots) {
        const nx = Math.min(l.rect.x + l.rect.w, Math.max(l.rect.x, d.x));
        const ny = Math.min(l.rect.y + l.rect.h, Math.max(l.rect.y, d.y));
        expect(Math.hypot(nx - d.x, ny - d.y)).toBeGreaterThanOrEqual(d.r);
      }
    }
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i].rect;
        const b = labels[j].rect;
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
      }
    }
  });

  it('honours priority: the first wanted label gets placed if anything can be', () => {
    const solo = placeLabels([{ id: 'a', x: 450, y: 200, r: 6 }], [{ id: 'a', w: 80 }], box);
    expect(solo).toHaveLength(1);
    expect(solo[0].anchor).toBe('middle');
  });
});
