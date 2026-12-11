import { quality } from './quality.ts';
import type { Quality } from './quality.ts';
import type { Analysis, ChunkEntity, Entity } from './types.ts';

/** What lists and maps need to know about a trend. Built at deploy time (scripts/postbuild.ts) so a page never waits for 1,000 curve fits. */
export interface Row {
  id: string;
  name: string;
  category: string;
  origin: Entity['origin'];
  stage: Analysis['stage'];
  phase: number;
  window: number;
  daysToPeak: Analysis['daysToPeak'];
  daysSincePeak: number | null;
  confidence: Analysis['confidence'];
  level: number;
  growth: number;
  spark: (number | null)[];
  /** Wikipedia's one-line description of the page. */
  desc: string;
  quality: Quality['grade'];
}

const SPARK_DAYS = 30;
export const r3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);

export const toRow = (e: ChunkEntity, a: Analysis, n: number): Row => ({
  id: e.id,
  name: e.name,
  category: e.category,
  origin: e.origin,
  stage: a.stage,
  phase: a.phase,
  window: a.window,
  daysToPeak: a.daysToPeak,
  daysSincePeak: a.daysSincePeak,
  confidence: a.confidence,
  level: a.level,
  growth: a.growth,
  spark: a.index.slice(-SPARK_DAYS).map(r3),
  desc: e.desc ?? '',
  quality: quality(e.series, n).grade,
});
