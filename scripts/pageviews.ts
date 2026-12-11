/** Daily views by people, up to 50 articles at a time, from a Wikipedia edition's own API. The numbers are those of the Wikimedia pageviews API. */
export interface PageViews {
  title: string;
  missing?: boolean;
  redirect?: boolean;
  /** Date to views; null where the day is not in yet. Absent when Wikipedia did not answer for this article. */
  pageviews?: Record<string, number | null>;
}
interface Answer {
  continue?: Record<string, string>;
  query?: { normalized?: { from: string; to: string }[]; pages?: PageViews[] };
}

/**
 * `get` fetches and parses JSON, null on failure. Returns the page for each title as asked for.
 * Wikipedia looks up only about five articles per request that it has not got cached, and says where to continue, so this keeps asking until it has them all.
 */
export async function pageviews(lang: string, titles: string[], days: number, get: (url: string) => Promise<unknown>): Promise<Map<string, PageViews>> {
  const out = new Map<string, PageViews>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const norm = new Map<string, string>();
    const pages = new Map<string, PageViews>();
    let next: Record<string, string> | undefined = {};
    for (let round = 0; next && round < 15; round++) {
      const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'pageviews|info', pvipdays: String(days), titles: batch.join('|'), ...next });
      const j = (await get(`https://${lang}.wikipedia.org/w/api.php?${q}`)) as Answer | null;
      for (const x of j?.query?.normalized ?? []) norm.set(x.from, x.to);
      for (const p of j?.query?.pages ?? []) pages.set(p.title, { ...pages.get(p.title), ...p });
      next = j?.continue;
    }
    for (const t of batch) {
      const p = pages.get(norm.get(t) ?? t);
      if (p) out.set(t, p);
    }
  }
  return out;
}
