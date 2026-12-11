/** Release-day behaviour of past titles, used to say how an upcoming one might rise. */
export type Kind = 'film' | 'game' | 'album' | 'series' | 'person' | 'other';

const KINDS: Record<string, Kind> = { Q11424: 'film', Q202866: 'film', Q7889: 'game', Q482994: 'album', Q208569: 'album', Q5398426: 'series', Q5: 'person' };
export const KIND_LABEL: Record<Kind, string> = { film: 'Film', game: 'Video game', album: 'Album', series: 'TV series', person: 'Person', other: 'Topic' };
/** Kinds with a release day and a catalogue of past releases to compare against. */
export const RELEASE_KINDS: readonly Kind[] = ['film', 'game', 'album'];

export const classify = (instanceOf: string[]): Kind => instanceOf.map((id) => KINDS[id]).find(Boolean) ?? 'other';

const DAY = 864e5;
export const PRE = 60;
export const POST = 30;
/** Peak is looked for in the first two weeks after release. */
const PEAK_DAYS = 14;
/** A past release needs this many days of aftermath before it can be compared. */
export const SETTLED = POST + 15;

export interface Release {
  date: string;
  /** Days from today: positive is still to come, negative is already out. */
  days: number;
}

/** Wikidata lists regional dates too; the earliest day-precision date is the first the world could see it. */
export function releaseOn(times: { time: string; precision: number }[], now: number): Release | null {
  const dates = times.filter((t) => t.precision >= 11).map((t) => t.time.replace(/^\+/, '').slice(0, 10)).sort();
  if (!dates.length) return null;
  return { date: dates[0], days: Math.round((Date.parse(dates[0]) - Math.floor(now / DAY) * DAY) / DAY) };
}

export interface Past {
  /** Article title. */
  t: string;
  /** Release date, YYYY-MM-DD. */
  d: string;
  /** Wikipedia language editions, a rough measure of global reach. */
  l: number;
}

/** The past releases closest in reach to this one, among those old enough to have settled. */
export function comparables(catalog: Past[], self: { title: string; links: number }, now: number, n = 12): Past[] {
  const cutoff = new Date(now - SETTLED * DAY).toISOString().slice(0, 10);
  const size = Math.log(Math.max(2, self.links));
  return catalog
    .filter((p) => p.d <= cutoff && p.t !== self.title)
    .sort((a, b) => Math.abs(Math.log(a.l) - size) - Math.abs(Math.log(b.l) - size))
    .slice(0, n);
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

/** `views[PRE]` is release day. Compares the level `k` days before release with the peak in the first two weeks after it. */
export function lift(views: number[], k: number): { ratio: number; offset: number } | null {
  const end = PRE - k;
  if (end < 6 || views.length < PRE + PEAK_DAYS + 1) return null;
  const base = mean(views.slice(end - 6, end + 1));
  if (base < 1) return null;
  let pk = PRE;
  for (let i = PRE; i <= PRE + PEAK_DAYS; i++) if (views[i] > views[pk]) pk = i;
  return { ratio: views[pk] / base, offset: pk - PRE };
}

export interface Pattern {
  n: number;
  median: number;
  lo: number;
  hi: number;
  /** Median days from release to the peak. */
  offset: number;
}

const quantile = (s: number[], q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];

export function pattern(lifts: ({ ratio: number; offset: number } | null)[]): Pattern | null {
  const ok = lifts.filter((l): l is { ratio: number; offset: number } => !!l);
  if (ok.length < 4) return null;
  const r = ok.map((l) => l.ratio).sort((a, b) => a - b);
  const o = ok.map((l) => l.offset).sort((a, b) => a - b);
  return { n: ok.length, median: quantile(r, 0.5), lo: quantile(r, 0.25), hi: quantile(r, 0.75), offset: quantile(o, 0.5) };
}

/** Daily views from `pre` days before `date` to `post` days after, zero where the series has no entry. */
export function around(h: { start: string; views: number[] }, date: string, pre = PRE, post = POST): number[] {
  const at = (Date.parse(date) - Date.parse(h.start)) / DAY;
  return Array.from({ length: pre + post + 1 }, (_, i) => h.views[at - pre + i] ?? 0);
}
