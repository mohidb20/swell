import { describe, expect, it } from 'vitest';
import { digest } from '../src/core/digest.ts';
import { pulse } from '../src/core/forecast.ts';
import { analyze } from '../src/core/lifecycle.ts';
import { FOLLOW, similar, WINDOW } from '../src/core/similar.ts';
import type { ChunkEntity } from '../src/core/types.ts';

const wave = (n: number, t0: number, wl: number, wr: number, amp = 4, base = 1) =>
  Array.from({ length: n }, (_, t) => base + amp * pulse(t, t0, wl, wr) + 0.04 * Math.sin(t * 12.9898));
const flat = (n: number) => Array.from({ length: n }, (_, t) => 1 + 0.01 * Math.sin(t * 7));

function entity(id: string, y: number[]): ChunkEntity {
  return { id, name: id, category: 'x', origin: 'curated', firstSeen: '2026-01-01', keys: {}, scale: { wiki: 1 }, series: { wiki: y } };
}

describe('similar past trends', () => {
  const target = wave(30, 33, 6, 9);

  it('finds the same shape at a different place and size, and reports what happened next', () => {
    const pool = [
      { id: 'twin', index: wave(60, 38, 6, 9, 12, 2) }, // same wave, later and 3x bigger
      { id: 'flat', index: flat(60) },
      { id: 'spike', index: wave(60, 20, 1.5, 2, 6) },
    ];
    const [best] = similar(target, pool);
    expect(best.id).toBe('twin');
    expect(best.r).toBeGreaterThan(0.9);
    expect(best.before).toHaveLength(WINDOW);
    expect(best.after).toHaveLength(FOLLOW);
    expect(best.change).not.toBeNull();
  });

  it('never offers an analogue whose outcome is not known yet', () => {
    expect(similar(target, [{ id: 'young', index: wave(30, 33, 6, 9) }])).toEqual([]); // its only matching window is today
    const [m] = similar(target, [{ id: 'old', index: wave(45, 33, 6, 9) }]);
    expect(m.end + FOLLOW).toBeLessThan(45);
  });

  it('refuses to match a flat trend, which resembles everything', () => {
    expect(similar(flat(40), [{ id: 'twin', index: wave(60, 38, 6, 9) }])).toEqual([]);
  });
});

describe('weekly digest', () => {
  const n = 50;

  it('records a stage change between then and now', () => {
    const p = entity('peaker', wave(n, 46, 4, 6)); // a week ago the peak was still ahead, now it is just behind
    const d = digest([p], new Map([['peaker', analyze(p, n)]]), n);
    expect(d.back).toBe(7);
    expect(d.moves.some((m) => m.id === 'peaker' && m.from !== m.to)).toBe(true);
  });

  it('ranks risers above fallers', () => {
    const up = entity('up', wave(n, 56, 6, 9));
    const down = entity('down', wave(n, 30, 3, 8));
    const d = digest([up, down], new Map([['up', analyze(up, n)], ['down', analyze(down, n)]]), n);
    expect(d.risers[0].id).toBe('up');
    expect(d.fallers[0].id).toBe('down');
  });

  it('judges an old "peak in N days" call against where the peak actually landed', () => {
    const outcome = (t0: number) => {
      const c = entity('call', wave(52, t0, 5, 7));
      return digest([c], new Map([['call', analyze(c, 52)]]), 52).calls[0]?.outcome;
    };
    expect(outcome(48)).toBe('inside');
    expect(outcome(47)).toBe('outside'); // the model was confidently wrong here, and the digest says so
  });
});
