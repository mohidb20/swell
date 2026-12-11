import type { RawSeries, Source } from './types.ts';

export interface Quality {
  /** 0..100. */
  score: number;
  grade: 'high' | 'medium' | 'low';
  /** Plain-language reasons the score is not perfect; empty when nothing is wrong. */
  notes: string[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const present = (xs: (number | null)[] | undefined) => (xs ?? []).filter((v): v is number => v != null);

/** How far to trust one trend's numbers, judged only from the series themselves. */
export function quality(series: RawSeries, n: number): Quality {
  const notes: string[] = [];
  let score = 100;
  const wiki = series.wiki;
  if (!wiki || !present(wiki).length) return { score: 0, grade: 'low', notes: ['No Wikipedia pageviews, so there is nothing to measure.'] };

  const recent = wiki.slice(Math.max(0, n - 28));
  const have = present(recent).length;
  if (have < recent.length) {
    score -= Math.round((1 - have / recent.length) * 60);
    notes.push(`Wikipedia is missing ${recent.length - have} of the last ${recent.length} days.`);
  }
  const all = present(wiki);
  if (all.length < 45) {
    score -= 20;
    notes.push(`Only ${all.length} days of history, so the normal level is a rough guess.`);
  }
  const med = median(all);
  if (med < 300) {
    score -= 15;
    notes.push(`Low volume (about ${Math.round(med)} Wikipedia views a day), so day-to-day noise is large.`);
  } else if (med < 1000) score -= 5;

  // an isolated spike: one day far above normal while both neighbours are not. Typical of crawlers and glitches, not of real interest.
  let spikes = 0;
  for (let i = 1; i < wiki.length - 1; i++) {
    const [a, b, c] = [wiki[i - 1], wiki[i], wiki[i + 1]];
    if (a != null && b != null && c != null && med > 0 && b > 12 * med && a < 3 * med && c < 3 * med) spikes++;
  }
  if (spikes) {
    score -= 10;
    notes.push(`${spikes} isolated one-day spike${spikes > 1 ? 's' : ''} (possible automated traffic).`);
  }

  const others = (['trends', 'hn'] as Source[]).filter((s) => present(series[s]).length);
  if (!others.length) {
    score -= 10;
    notes.push('Only one source (Wikipedia), so there is nothing to cross-check it against.');
  }
  const t = series.trends;
  if (t && present(t).length) {
    const last = t.reduce<number>((k, v, i) => (v != null ? i : k), -1);
    const behind = n - 1 - last;
    if (behind > 4) {
      score -= 10;
      notes.push(`Google Trends is ${behind} days behind the other sources.`);
    }
  }
  score = Math.max(0, Math.min(100, score));
  return { score, grade: score >= 80 ? 'high' : score >= 60 ? 'medium' : 'low', notes };
}
