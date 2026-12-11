import { quadrant, xOf } from './map.ts';
import type { Quadrant } from './map.ts';

export interface BriefRow {
  name: string;
  category: string;
  stage: string;
  phase: number;
  level: number;
  window: number;
  daysToPeak: { mid: number; low: number; high: number } | null;
  daysSincePeak: number | null;
}

const WHEN = (r: BriefRow) =>
  r.daysToPeak ? `peak in about ${r.daysToPeak.mid} days (${r.daysToPeak.low}-${r.daysToPeak.high})` : r.daysSincePeak != null ? (r.daysSincePeak === 0 ? 'peaking today' : `peaked ${r.daysSincePeak} ${r.daysSincePeak === 1 ? 'day' : 'days'} ago`) : 'no active wave';

const SECTIONS: { q: Quadrant; title: string; note: string }[] = [
  { q: 'act', title: 'Act now', note: 'Before the peak and above normal attention: the best time to join.' },
  { q: 'watch', title: 'Watch', note: 'Before the peak but still small: could grow or fizzle.' },
  { q: 'late', title: 'Late', note: 'At or past the peak with attention still high: crowded.' },
];

/** One line per trend: only fields that exist in the data, no invented advice. */
export const detail = (r: BriefRow): string => `${r.stage}, ${r.level.toFixed(1)}x normal attention, window ${r.window} of 100, ${WHEN(r)}`;
export const line = (r: BriefRow): string => `${r.name} (${r.category}): ${detail(r)}`;

export interface Section<T extends BriefRow = BriefRow> {
  title: string;
  note: string;
  total: number;
  items: T[];
}

/** The groups of the brief, best first, each capped at `max` so the page stays one page. Steady trends have no wave and are left out. */
export function sections<T extends BriefRow>(rows: T[], max = 8): { sections: Section<T>[]; active: number } {
  const placed = rows.flatMap((r) => {
    const x = xOf(r.stage, r.phase);
    return x == null ? [] : [{ r, q: quadrant(x, r.level) }];
  });
  return {
    active: placed.length,
    sections: SECTIONS.map((s) => {
      const list = placed.filter((p) => p.q === s.q).map((p) => p.r).sort((a, b) => b.window - a.window || b.level - a.level);
      return { title: s.title, note: s.note, total: list.length, items: list.slice(0, max) };
    }),
  };
}

export const CAVEAT = 'Sources: Wikipedia pageviews, Google Trends, Hacker News. Stages, window scores and peak dates are model estimates, not facts.';

/** The brief as Markdown. */
export function brief(rows: BriefRow[], opts: { title: string; date: string; max?: number }): string {
  const { sections: secs, active } = sections(rows, opts.max ?? 8);
  const out = [`# ${opts.title}`, '', `Trend brief, data as of ${opts.date}. ${rows.length} trends considered, ${active} with an active wave.`, ''];
  for (const s of secs) {
    out.push(`## ${s.title} (${s.total})`, s.note, '');
    out.push(...(s.items.length ? s.items.map((r) => `- ${line(r)}`) : ['- Nothing in this group right now.']));
    if (s.total > s.items.length) out.push(`- ...and ${s.total - s.items.length} more`);
    out.push('');
  }
  out.push(CAVEAT);
  return out.join('\n');
}
