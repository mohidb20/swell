import { describe, expect, it } from 'vitest';
import { hash, layout, neighbour, radial, sizeOf } from '../src/core/sky.ts';
import type { SkyIn } from '../src/core/sky.ts';

const row = (id: string, category: string, over: Partial<SkyIn> = {}): SkyIn => ({ id, category, stage: 'rising', phase: 0.3, level: 2, growth: 0.05, window: 50, ...over });

describe('sky layout', () => {
  const rows = [...Array.from({ length: 12 }, (_, i) => row(`a${i}`, 'big', { phase: i / 12 })), row('b1', 'small'), row('b2', 'small'), row('c1', 'steady', { stage: 'steady', window: 0 })];
  const cats = [{ id: 'small', count: 2 }, { id: 'big', count: 12 }, { id: 'steady', count: 1 }];

  it('is deterministic and keeps every trend with a known category', () => {
    const a = layout(rows, cats, 800, 500);
    const b = layout(rows, cats, 800, 500);
    expect(a.stars).toEqual(b.stars);
    expect(a.stars).toHaveLength(rows.length);
    expect(layout([row('x', 'unknown')], cats, 800, 500).stars).toHaveLength(0);
  });

  it('puts the biggest category in the middle and keeps stars inside the canvas', () => {
    const { galaxies, stars } = layout(rows, cats, 800, 500);
    expect(galaxies[0]).toMatchObject({ id: 'big', x: 400, y: 250 });
    for (const s of stars) {
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(800);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(500);
    }
  });

  it('joins only moving trends of the same category, once per pair', () => {
    const { edges, stars } = layout(rows, cats, 800, 500);
    const keys = edges.map(([p, q]) => [Math.min(p, q), Math.max(p, q)].join('-'));
    expect(new Set(keys).size).toBe(keys.length);
    for (const [p, q] of edges) expect(stars[p].cat).toBe(stars[q].cat);
    const steady = stars.findIndex((s) => rows[s.i].stage === 'steady');
    expect(edges.some(([p, q]) => p === steady || q === steady)).toBe(false);
  });

  it('places a peaking trend nearer the core than an emerging one', () => {
    expect(radial('peaking', 0.5, 0.5)).toBeLessThan(radial('emerging', 0.05, 0.5));
    expect(radial('steady', 0.5, 0)).toBeGreaterThan(radial('peaking', 0.5, 1));
  });

  it('grows the star with attention and stays within bounds', () => {
    expect(sizeOf(0.01)).toBeCloseTo(1.4);
    expect(sizeOf(100)).toBeCloseTo(5);
    expect(sizeOf(4)).toBeGreaterThan(sizeOf(1));
  });

  it('hashes into 0..1', () => {
    for (const s of ['a', 'bitcoin', '']) expect(hash(s)).toBeGreaterThanOrEqual(0);
    expect(hash('a')).not.toBe(hash('b'));
  });

  it('travels to the nearest star in a direction, and to none when empty', () => {
    const stars = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 20 }] as never[];
    expect(neighbour(stars, 0, [1, 0])).toBe(1);
    expect(neighbour(stars, 0, [0, 1])).toBe(3);
    expect(neighbour(stars, 2, [1, 0])).toBe(-1);
  });
});
