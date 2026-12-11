import { describe, expect, it } from 'vitest';
import { neighbour, quadrant, ticks, xOf, yOf } from '../src/core/map.ts';

describe('opportunity map', () => {
  it('gives each stage a quarter of the width, in lifecycle order', () => {
    expect(xOf('emerging', 0.0625)).toBeCloseTo(0.125);
    expect(xOf('rising', 0.3)).toBeGreaterThan(0.25);
    expect(xOf('rising', 0.3)).toBeLessThan(0.5);
    expect(xOf('peaking', 0.5)).toBeGreaterThan(0.5);
    expect(xOf('fading', 0.8)).toBeGreaterThan(0.75);
    expect(xOf('fading', 1)).toBe(1);
    expect(xOf('emerging', 0)).toBe(0);
  });

  it('keeps x increasing with phase across band edges', () => {
    let prev = -1;
    for (let p = 0; p <= 1; p += 0.01) {
      const x = xOf('rising', p)!;
      expect(x).toBeGreaterThanOrEqual(prev);
      prev = x;
    }
  });

  it('leaves steady trends off the map and clamps odd phases', () => {
    expect(xOf('steady', 0.5)).toBeNull();
    expect(xOf('fading', 4)).toBe(1);
    expect(xOf('emerging', -1)).toBe(0);
  });

  it('sorts into the four actions', () => {
    expect(quadrant(0.2, 3)).toBe('act');
    expect(quadrant(0.2, 1)).toBe('watch');
    expect(quadrant(0.7, 3)).toBe('late');
    expect(quadrant(0.7, 1)).toBe('skip');
    expect(quadrant(0.5, 2)).toBe('late');
  });

  it('puts 2x and 0.5x equally far from 1x', () => {
    expect(yOf(2) - yOf(1)).toBeCloseTo(yOf(1) - yOf(0.5));
    expect(yOf(0)).toBeLessThan(0);
  });

  it('lists the powers of two inside a range', () => {
    expect(ticks(-1.5, 3.2)).toEqual([-1, 0, 1, 2, 3]);
    expect(ticks(0.2, 0.8)).toEqual([]);
  });
});

describe('keyboard travel', () => {
  const pts = [{ cx: 0, cy: 0 }, { cx: 10, cy: 0 }, { cx: 30, cy: 0 }, { cx: 0, cy: 20 }];
  it('moves to the nearest point in the pressed direction', () => {
    expect(neighbour(pts, 0, [1, 0])).toBe(1);
    expect(neighbour(pts, 0, [0, 1])).toBe(3);
    expect(neighbour(pts, 2, [1, 0])).toBe(-1);
    expect(neighbour(pts, 1, [-1, 0])).toBe(0);
  });
});
