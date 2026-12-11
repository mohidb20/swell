import { describe, expect, it } from 'vitest';
import { pageviews } from '../scripts/pageviews.ts';

describe('batched pageviews', () => {
  it('keeps asking until Wikipedia has answered for every article', async () => {
    const titles = ['a', 'b', 'c', 'd', 'e'];
    const asked: string[] = [];
    // like the real API: two articles answered per request, every article listed every time
    const get = async (url: string) => {
      const from = new URL(url).searchParams.get('pvipcontinue') ?? 'A';
      asked.push(from);
      const at = titles.findIndex((t) => t.toUpperCase() === from);
      const after = titles[at + 2]?.toUpperCase();
      return {
        ...(after ? { continue: { pvipcontinue: after, continue: '||' } } : {}),
        query: {
          normalized: titles.map((t) => ({ from: t, to: t.toUpperCase() })),
          pages: titles.map((t, i) => ({ title: t.toUpperCase(), ...(i >= at && i < at + 2 ? { pageviews: { '2026-01-01': i } } : {}) })),
        },
      };
    };
    const got = await pageviews('en', titles, 60, get);
    expect(asked).toEqual(['A', 'C', 'E']);
    expect(titles.map((t) => got.get(t)?.pageviews?.['2026-01-01'])).toEqual([0, 1, 2, 3, 4]);
  });

  it('reports nothing for articles it could not reach', async () => {
    expect((await pageviews('en', ['a'], 60, async () => null)).size).toBe(0);
  });
});
