/** All heavy math lives here so the main thread only ever draws. */
import { backtest, score } from '../core/backtest.ts';
import type { Prediction } from '../core/backtest.ts';
import { digest } from '../core/digest.ts';
import type { Digest } from '../core/digest.ts';
import { analyze } from '../core/lifecycle.ts';
import { quality } from '../core/quality.ts';
import { similar } from '../core/similar.ts';
import type { Analysis, Chunk, ChunkEntity, IndexFile } from '../core/types.ts';

const ctx = self as unknown as {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
};

let base = '';
let start = '';
let n = 0;
let entities: ChunkEntity[] = [];
const analyses = new Map<string, Analysis>();
let predictions: Prediction[] | null = null;

const SPARK_DAYS = 30;
const r3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);

async function init(b: string) {
  base = b;
  const index: IndexFile = await (await fetch(`${base}data/index.json`)).json();
  const chunks: Chunk[] = await Promise.all(
    index.categories.filter((c) => c.count).map(async (c) => (await fetch(`${base}data/chunks/${c.id}.json`)).json()),
  );
  start = chunks[0]?.start ?? '';
  n = chunks[0]?.n ?? 0;
  entities = chunks.flatMap((c) => c.entities);
  for (const e of entities) analyses.set(e.id, analyze(e, n));
  const rows = entities.map((e) => {
    const a = analyses.get(e.id)!;
    return {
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
    };
  });
  return { index, start, n, rows };
}

function detail(id: string) {
  const e = entities.find((x) => x.id === id);
  const a = analyses.get(id);
  if (!e || !a) return null;
  const own = backtest(id, a.index, 7);
  return {
    entity: { id: e.id, name: e.name, category: e.category, origin: e.origin, firstSeen: e.firstSeen, keys: e.keys, scale: e.scale, desc: e.desc, wd: e.wd },
    series: e.series,
    start,
    n,
    analysis: { ...a, index: a.index.map(r3) },
    quality: quality(e.series, n),
    backtest: { score: score(own), predictions: own },
  };
}

function runBacktest() {
  if (!predictions) {
    predictions = [];
    let done = 0;
    for (const e of entities) {
      predictions.push(...backtest(e.id, analyses.get(e.id)!.index, 7));
      if (++done % 10 === 0) ctx.postMessage({ progress: done / entities.length });
    }
  }
  const byOrigin = new Map<number, Prediction[]>();
  for (const p of predictions) byOrigin.set(p.origin, [...(byOrigin.get(p.origin) ?? []), p]);
  const timeline = [...byOrigin].sort((a, b) => a[0] - b[0]).map(([origin, ps]) => ({ origin, ...score(ps) }));
  const origin = new Map(entities.map((e) => [e.id, e.origin]));
  const split = (o: string) => score(predictions!.filter((p) => origin.get(p.id) === o));
  return {
    start,
    n,
    overall: score(predictions),
    timeline,
    trends: new Set(predictions.map((p) => p.id)).size,
    splits: { curated: split('curated'), detected: split('detected') },
  };
}

/** Index and forecast per trend, for the compare chart. Unknown IDs are dropped. */
function curves(ids: string[]) {
  return ids.flatMap((id) => {
    const e = entities.find((x) => x.id === id);
    const a = analyses.get(id);
    return e && a ? [{ id, name: e.name, index: a.index.map(r3), mid: a.forecast.mid.map(r3), t0: a.fit.t0 }] : [];
  });
}

function analogues(id: string) {
  const a = analyses.get(id);
  if (!a) return null;
  const names = new Map(entities.map((e) => [e.id, e.name]));
  const pool = entities.filter((e) => e.id !== id).map((e) => ({ id: e.id, index: analyses.get(e.id)!.index }));
  return { start, matches: similar(a.index, pool).map((m) => ({ ...m, name: names.get(m.id)!, before: m.before.map(r3), after: m.after.map(r3) })) };
}

/** Any topic, not just tracked ones: the same lifecycle model over a series the page fetched itself. */
function adhoc({ name, series, scale }: { name: string; series: number[]; scale: number }) {
  const e: ChunkEntity = { id: 'adhoc', name, category: '', origin: 'detected', firstSeen: '', keys: { wiki: name }, scale: { wiki: scale }, series: { wiki: series } };
  const a = analyze(e, series.length);
  return { ...a, index: a.index.map(r3) };
}

let weekly: Digest | undefined;
const week = () => (weekly ??= digest(entities, analyses, n));

const handlers: Record<string, (p: never) => unknown> = {
  init: init as (p: never) => unknown,
  detail: detail as (p: never) => unknown,
  curves: curves as (p: never) => unknown,
  similar: analogues as (p: never) => unknown,
  adhoc: adhoc as (p: never) => unknown,
  digest: week,
  backtest: runBacktest,
};

ctx.onmessage = async (ev: MessageEvent) => {
  const { id, type, payload } = ev.data as { id: number; type: string; payload: never };
  try {
    ctx.postMessage({ id, result: await handlers[type](payload) });
  } catch (err) {
    ctx.postMessage({ id, error: String(err) });
  }
};
