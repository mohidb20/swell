export type Reach = 'yes' | 'maybe' | 'no';

/**
 * Can content started today still land before the peak? `lead` is how many days the team needs to publish.
 * "yes": even the earliest plausible peak is after that; "maybe": only the later end of the range is; "no": the
 * peak is expected sooner than that, so the moment will be over.
 */
export function reach(d: { mid: number; low: number; high: number }, lead: number): Reach {
  if (d.low >= lead) return 'yes';
  return d.high >= lead && d.mid >= lead ? 'maybe' : 'no';
}

/** Date of "today + days" as a short label, in UTC so the same snapshot reads the same everywhere. */
export const dayLabel = (from: Date, days: number): string =>
  new Date(from.getTime() + days * 864e5).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
