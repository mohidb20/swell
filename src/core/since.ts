export interface Seen {
  at: number;
  stages: Record<string, string>;
}
export interface Move {
  id: string;
  from: string;
  to: string;
}
export interface Since {
  hours: number;
  moves: Move[];
  added: number;
}

/** Re-reading within this window is the same visit: no summary, and the snapshot is kept. */
export const SAME_VISIT_HOURS = 6;
const quiet = (s: string) => s === 'steady' || s === 'fading';

/**
 * What changed since the visitor's last snapshot: trends that changed stage (steady and fading are one
 * quiet state, so flips between them are noise) and trends that did not exist then. Watched trends come first.
 * Returns null on a first visit, within the same visit, or when nothing changed.
 */
export function since(prev: Seen | null, now: { id: string; stage: string }[], at: number, watched: Set<string> = new Set()): Since | null {
  if (!prev) return null;
  const hours = (at - prev.at) / 36e5;
  if (hours < SAME_VISIT_HOURS) return null;
  const moves: Move[] = [];
  let added = 0;
  for (const r of now) {
    const was = prev.stages[r.id];
    if (was === undefined) added++;
    else if (was !== r.stage && !(quiet(was) && quiet(r.stage))) moves.push({ id: r.id, from: was, to: r.stage });
  }
  if (!moves.length && !added) return null;
  moves.sort((a, b) => Number(watched.has(b.id)) - Number(watched.has(a.id)));
  return { hours, moves, added };
}

export const snapshot = (now: { id: string; stage: string }[], at: number): Seen => ({ at, stages: Object.fromEntries(now.map((r) => [r.id, r.stage])) });
