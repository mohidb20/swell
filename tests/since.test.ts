import { describe, expect, it } from 'vitest';
import { since, snapshot } from '../src/core/since.ts';

const H = 36e5;
const rows = (o: Record<string, string>) => Object.entries(o).map(([id, stage]) => ({ id, stage }));

describe('since', () => {
  const prev = snapshot(rows({ a: 'rising', b: 'peaking', c: 'steady' }), 0);

  it('says nothing on a first visit or within the same visit', () => {
    expect(since(null, rows({ a: 'peaking' }), 100 * H)).toBeNull();
    expect(since(prev, rows({ a: 'peaking' }), 2 * H)).toBeNull();
  });

  it('reports stage moves and new trends', () => {
    const s = since(prev, rows({ a: 'peaking', b: 'peaking', c: 'steady', d: 'rising', e: 'emerging' }), 72 * H)!;
    expect(s.moves).toEqual([{ id: 'a', from: 'rising', to: 'peaking' }]);
    expect(s.added).toBe(2);
    expect(Math.round(s.hours)).toBe(72);
  });

  it('treats steady and fading as one quiet state', () => {
    expect(since(prev, rows({ a: 'rising', b: 'peaking', c: 'fading' }), 72 * H)).toBeNull();
  });

  it('puts watched trends first', () => {
    const s = since(prev, rows({ a: 'peaking', b: 'fading', c: 'steady' }), 72 * H, new Set(['b']))!;
    expect(s.moves.map((m) => m.id)).toEqual(['b', 'a']);
  });

  it('returns null when nothing changed', () => {
    expect(since(prev, rows({ a: 'rising', b: 'peaking', c: 'steady' }), 72 * H)).toBeNull();
  });
});
