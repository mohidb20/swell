import type { Quality } from '../core/quality.ts';
import type { Digest } from '../core/digest.ts';
import type { Match } from '../core/similar.ts';
import type { Analysis, Entity, IndexFile, RawSeries } from '../core/types.ts';
import type { Prediction, Score, Tally } from '../core/backtest.ts';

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

export interface Boot {
  index: IndexFile;
  start: string;
  n: number;
  rows: Row[];
}

export interface Detail {
  entity: Entity;
  series: RawSeries;
  start: string;
  n: number;
  analysis: Analysis;
  quality: Quality;
  backtest: { score: Score; predictions: Prediction[] };
}

export interface BacktestSummary {
  start: string;
  n: number;
  overall: Score;
  timeline: ({ origin: number } & Score)[];
  trends: number;
  splits: { curated: Score; detected: Score };
}

export const BASE = import.meta.env.BASE_URL;

let worker: Worker | undefined;
let seq = 0;
const pending = new Map<number, { ok: (v: never) => void; fail: (e: Error) => void }>();
const progressListeners = new Set<(p: number) => void>();

function boot(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data.progress === 'number') return progressListeners.forEach((f) => f(ev.data.progress));
      const p = pending.get(ev.data.id);
      if (!p) return;
      pending.delete(ev.data.id);
      if (ev.data.error) p.fail(new Error(ev.data.error));
      else p.ok(ev.data.result as never);
    };
  }
  return worker;
}

function call<T>(type: string, payload?: unknown): Promise<T> {
  return new Promise((ok, fail) => {
    const id = ++seq;
    pending.set(id, { ok: ok as (v: never) => void, fail });
    boot().postMessage({ id, type, payload });
  });
}

let booted: Promise<Boot> | undefined;
export const load = () => (booted ??= call<Boot>('init', BASE));
// Everything but init needs the worker's loaded state, so each call waits for it.
export const detail = async (id: string) => (await load(), call<Detail | null>('detail', id));
export const backtest = async (onProgress?: (p: number) => void) => {
  await load();
  if (onProgress) progressListeners.add(onProgress);
  return call<BacktestSummary>('backtest').finally(() => onProgress && progressListeners.delete(onProgress));
};

export interface Curve {
  id: string;
  name: string;
  index: (number | null)[];
  mid: number[];
  /** Fitted peak as a day index. */
  t0: number;
}
export const curves = async (ids: string[]) => (await load(), call<Curve[]>('curves', ids));

export interface Analogue extends Match {
  name: string;
}
export const similar = async (id: string) => (await load(), call<{ start: string; matches: Analogue[] } | null>('similar', id));
export const analyzeSeries = (name: string, series: number[], scale: number) => call<Analysis>('adhoc', { name, series, scale });
export const weekly = async () => (await load(), call<Digest>('digest'));

export interface LedgerRecord {
  key: string;
  id: string;
  madeAt: string;
  origin: string;
  target: string;
  stage: string;
  mid: number;
  low: number;
  high: number;
  naive: number;
  status: 'pending' | 'scored' | 'void';
  actual?: number;
  scoredAt?: string;
}

/** `past` holds totals per target day for forecasts settled over a week ago; `forecasts` the recent ones in full. */
export const ledger = async (): Promise<{ horizon: number; past?: Record<string, Tally>; forecasts: LedgerRecord[] }> =>
  (await fetch(`${BASE}data/ledger.json`)).json();
