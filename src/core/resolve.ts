/** Cross-source entity resolution: decide when names from different sources are one trend. */

export interface Candidate {
  source: string;
  name: string;
}

export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const tokens = (s: string): string[] => normalize(s).split(' ').filter(Boolean);

export const slug = (s: string): string => tokens(s).join('-');

/** Two names refer to the same entity if they normalise equal, or one is a multi-token subset of the other. */
export function sameEntity(a: string, b: string): boolean {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return false;
  if (ta.join(' ') === tb.join(' ')) return true;
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (small.length < 2) return false;
  if (big.length - small.length > 2) return false;
  const set = new Set(big);
  return small.every((t) => set.has(t));
}

/** Does a free-text headline mention the entity? Single-token names must match a whole word. */
export function mentions(text: string, name: string): boolean {
  const t = ` ${normalize(text)} `;
  const n = normalize(name);
  return n.length >= 3 && t.includes(` ${n} `);
}

/** Union-find clustering of candidates from any source into entities. */
export function cluster(cs: Candidate[]): Candidate[][] {
  const parent = cs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      if (sameEntity(cs[i].name, cs[j].name)) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, Candidate[]>();
  cs.forEach((c, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), c]);
  });
  return [...groups.values()];
}
