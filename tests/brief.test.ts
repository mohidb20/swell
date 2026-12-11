import { describe, expect, it } from 'vitest';
import { brief, line } from '../src/core/brief.ts';
import type { BriefRow } from '../src/core/brief.ts';
import { dayLabel, reach } from '../src/core/calendar.ts';

const r = (over: Partial<BriefRow>): BriefRow => ({ name: 'X', category: 'Tech', stage: 'rising', phase: 0.3, level: 3, window: 50, daysToPeak: { mid: 10, low: 6, high: 14 }, daysSincePeak: null, ...over });

describe('reach', () => {
  it('sorts a peak range against the time the team needs', () => {
    expect(reach({ mid: 10, low: 6, high: 14 }, 5)).toBe('yes');
    expect(reach({ mid: 10, low: 3, high: 14 }, 5)).toBe('maybe');
    expect(reach({ mid: 2, low: 1, high: 3 }, 5)).toBe('no');
    expect(reach({ mid: 4, low: 1, high: 20 }, 5)).toBe('no');
    expect(reach({ mid: 5, low: 5, high: 5 }, 5)).toBe('yes');
  });
  it('labels a date in UTC', () => {
    expect(dayLabel(new Date('2026-12-11T00:00:00Z'), 7)).toBe('Dec 18');
  });
});

describe('brief', () => {
  it('groups trends and leaves steady ones out', () => {
    const md = brief([r({ name: 'Early' }), r({ name: 'Small', level: 1 }), r({ name: 'Past', stage: 'peaking', phase: 0.5, daysToPeak: null, daysSincePeak: 1 }), r({ name: 'Flat', stage: 'steady' })], { title: 'T', date: '2026-12-11' });
    expect(md).toContain('## Act now (1)');
    expect(md).toContain('- Early (Tech): rising, 3.0x normal attention, window 50 of 100, peak in about 10 days (6-14)');
    expect(md).toContain('## Watch (1)');
    expect(md).toContain('## Late (1)');
    expect(md).toContain('peaked 1 day ago');
    expect(md).not.toContain('Flat');
    expect(md).toContain('3 with an active wave');
  });
  it('says when a group is empty and caps long ones', () => {
    expect(brief([], { title: 'T', date: 'd' })).toContain('Nothing in this group right now.');
    const many = Array.from({ length: 5 }, (_, i) => r({ name: `N${i}`, window: 90 - i }));
    const md = brief(many, { title: 'T', date: 'd', max: 2 });
    expect(md).toContain('...and 3 more');
    expect(md.indexOf('N0')).toBeLessThan(md.indexOf('N1'));
  });
  it('writes the line without inventing fields', () => {
    expect(line(r({ stage: 'steady', daysToPeak: null }))).toContain('no active wave');
  });
});
