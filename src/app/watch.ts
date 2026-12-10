const KEY = 'swell-watch';

export function watched(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** Returns whether the trend is now on the watchlist. */
export function toggleWatch(id: string): boolean {
  const w = watched();
  const on = !w.delete(id);
  if (on) w.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify([...w]));
  } catch {
    /* storage unavailable: the list just will not persist */
  }
  return on;
}
