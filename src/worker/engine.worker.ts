/** All heavy math lives here so the main thread only ever draws. */
import { backtest, backtestAll, score } from '../core/backtest.ts';
import type { BacktestSummary } from '../core/backtest.ts';
import { digest } from '../core/digest.ts';
import type { Digest } from '../core/digest.ts';
import { analyze, composite } from '../core/lifecycle.ts';
import { quality } from '../core/quality.ts';
import { r3, toRow } from '../core/rows.ts';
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
let weekly: Digest | undefined;

/** One trend's analysis, computed the first time it is asked for. */
function analysis(e: ChunkEntity): Analysis {
  let a = analyses.get(e.id);
  if (!a) analyses.set(e.id, (a = analyze(e, n)));
  return a;
}

const json = async (path: string) => {
  const r = await fetch(`${base}data/${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};

/** Every trend's daily series. Only downloaded by pages that draw one. */
let loaded: Promise<void> | undefined;
let index: IndexFile;
const ready = () =>
  (loaded ??= (async () => {
    const chunks: Chunk[] = await Promise.all(index.categories.filter((c) => c.count).map((c) => json(`chunks/${c.id}.json`)));
    start = chunks[0]?.start ?? '';
    n = chunks[0]?.n ?? 0;
    entities = chunks.flatMap((c) => c.entities);
  })());

async function init(b: string) {
  base = b;
  // the snapshot is the list, already worked out at deploy time; without one (npm run dev) it is worked out here
  const snap = await json('snapshot.json').catch(() => null);
  if (snap) {
    index = snap.index;
    weekly = snap.digest;
    return { index, start: snap.start, n: snap.n, rows: snap.rows };
  }
  index = await json('index.json');
  await ready();
  return { index, start, n, rows: entities.map((e) => toRow(e, analysis(e), n)) };
}

async function detail(id: string) {
  await ready();
  const e = entities.find((x) => x.id === id);
  if (!e) return null;
  const a = analysis(e);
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

let record: BacktestSummary | undefined;
async function runBacktest() {
  if (record) return record;
  record = await json('backtest.json').catch(() => null); // also worked out at deploy time
  if (record) return record;
  await ready();
  return (record = backtestAll(entities, start, n, (progress) => ctx.postMessage({ progress })));
}

/** Index and forecast per trend, for the compare chart. Unknown IDs are dropped. */
async function curves(ids: string[]) {
  await ready();
  return ids.flatMap((id) => {
    const e = entities.find((x) => x.id === id);
    const a = e && analysis(e);
    return a ? [{ id, name: e.name, index: a.index.map(r3), mid: a.forecast.mid.map(r3), t0: a.fit.t0 }] : [];
  });
}

async function analogues(id: string) {
  await ready();
  const self = entities.find((e) => e.id === id);
  if (!self) return null;
  const names = new Map(entities.map((e) => [e.id, e.name]));
  const pool = entities.filter((e) => e.id !== id).map((e) => ({ id: e.id, index: composite(e, n) }));
  return { start, matches: similar(composite(self, n), pool).map((m) => ({ ...m, name: names.get(m.id)!, before: m.before.map(r3), after: m.after.map(r3) })) };
}

/** Any topic, not just tracked ones: the same lifecycle model over a series the page fetched itself. */
function adhoc({ name, series, scale }: { name: string; series: number[]; scale: number }) {
  const e: ChunkEntity = { id: 'adhoc', name, category: '', origin: 'detected', firstSeen: '', keys: { wiki: name }, scale: { wiki: scale }, series: { wiki: series } };
  const a = analyze(e, series.length);
  return { ...a, index: a.index.map(r3) };
}

async function week() {
  if (!weekly) {
    await ready();
    weekly = digest(entities, new Map(entities.map((e) => [e.id, analysis(e)])), n);
  }
  return weekly;
}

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
