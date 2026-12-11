export type Source = 'wiki' | 'trends' | 'hn';
export const SOURCES: readonly Source[] = ['wiki', 'trends', 'hn'];
/** Weight of each source in the composite index. Missing sources are re-normalised away per day. */
export const WEIGHTS: Record<Source, number> = { wiki: 0.5, trends: 0.3, hn: 0.2 };

export type Stage = 'emerging' | 'rising' | 'peaking' | 'fading' | 'steady';

export interface Entity {
  id: string;
  name: string;
  category: string;
  origin: 'curated' | 'detected';
  firstSeen: string;
  /** How each source refers to this entity: one trend ID, three spellings. */
  keys: Partial<Record<Source, string>>;
  /** Frozen at registration: the typical (median) raw level per source. Index 1.0 = typical. */
  scale: Partial<Record<Source, number>>;
  /** Wikipedia's one-line description of the page ("2026 film by Denis Villeneuve"), which also tells a reader whether the page is the thing they meant. */
  desc?: string;
  /** Wikidata item, the stable identity of the thing across languages. */
  wd?: string;
  /** The article's former title, if it was renamed: readers still arriving through the old one are counted too. */
  alias?: string;
}

export type RawSeries = Partial<Record<Source, (number | null)[]>>;

export interface ChunkEntity extends Entity {
  series: RawSeries;
}

export interface Chunk {
  category: string;
  /** ISO date of index 0; the grid is one value per day. */
  start: string;
  n: number;
  entities: ChunkEntity[];
}

export interface IndexFile {
  updated: string;
  mode: 'live' | 'demo';
  sources: Record<Source, { ok: boolean; note: string }>;
  categories: { id: string; label: string; count: number }[];
  entities: { id: string; name: string; category: string; origin: Entity['origin'] }[];
}

export interface Fit {
  base: number;
  amp: number;
  t0: number;
  wl: number;
  wr: number;
  sigma: number;
  /** Day-index range of the fitted peak across all near-best fits. */
  t0Low: number;
  t0High: number;
}

export interface Forecast {
  /** Index of the first forecast day (= n). */
  from: number;
  mid: number[];
  low: number[];
  high: number[];
  naive: number;
}

export interface Analysis {
  id: string;
  stage: Stage;
  /** Continuous lifecycle position, 0 (just emerging) .. 0.5 (peak) .. 1 (faded). */
  phase: number;
  /** 0..100: how much room is left to act on this trend. */
  window: number;
  daysToPeak: { mid: number; low: number; high: number } | null;
  /** Days since the peak, when the stage is peaking or fading. */
  daysSincePeak: number | null;
  /** How well the data pins the curve down: few days inside the pulse or a wide range of plausible peaks means "low". */
  confidence: 'low' | 'medium' | 'high';
  /** Daily log-growth of the index over the last 5 days. */
  growth: number;
  level: number;
  base: number;
  /** Share of sources currently near their own peak (0..1). */
  saturation: number;
  index: (number | null)[];
  fit: Fit;
  forecast: Forecast;
}
