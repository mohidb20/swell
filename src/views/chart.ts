import type { Analysis } from '../core/types.ts';

export interface ChartModel {
  analysis: Analysis;
  /** Fitted lifecycle curve sampled at every day index including the forecast days. */
  fit: number[];
  hover: number | null;
}

const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export function sizeCanvas(c: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(c.clientWidth * dpr);
  const h = Math.round(c.clientHeight * dpr);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext('2d');
  g?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

const nice = (max: number) => {
  const p = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / p / 2) * 2 * p || 1;
};

export function geometry(c: HTMLCanvasElement, a: Analysis) {
  const W = c.clientWidth;
  const H = c.clientHeight;
  const m = { l: 40, r: 14, t: 12, b: 26 };
  const n = a.index.length;
  const days = n + a.forecast.mid.length;
  const top = nice(Math.max(...a.index.filter((v): v is number => v != null), ...a.forecast.high) * 1.05);
  return {
    W,
    H,
    m,
    n,
    days,
    top,
    x: (i: number) => m.l + (i / (days - 1)) * (W - m.l - m.r),
    y: (v: number) => H - m.b - (v / top) * (H - m.t - m.b),
    at: (px: number) => Math.max(0, Math.min(days - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (days - 1)))),
  };
}

export function drawChart(c: HTMLCanvasElement, model: ChartModel, label: (i: number) => string) {
  const g = sizeCanvas(c);
  if (!g) return;
  const { analysis: a } = model;
  const G = geometry(c, a);
  const text = cssVar('--text');
  const muted = cssVar('--muted');
  const line = cssVar('--line');
  const accent = cssVar('--peaking');
  g.clearRect(0, 0, G.W, G.H);
  g.font = `500 11px ${cssVar('--font-ui')}`;
  g.textBaseline = 'middle';

  // grid + y labels
  g.strokeStyle = line;
  g.fillStyle = muted;
  g.lineWidth = 1;
  g.textAlign = 'right';
  for (let k = 0; k <= 4; k++) {
    const v = (G.top / 4) * k;
    const y = Math.round(G.y(v)) + 0.5;
    g.beginPath();
    g.moveTo(G.m.l, y);
    g.lineTo(G.W - G.m.r, y);
    g.stroke();
    g.fillText(v.toFixed(v < 10 ? 1 : 0), G.m.l - 6, y);
  }
  g.textAlign = 'center';
  for (let i = 0; i < G.days; i += Math.ceil(G.days / (G.W < 520 ? 4 : 8))) g.fillText(label(i), G.x(i), G.H - 10);

  // forecast band
  const f = a.forecast;
  g.beginPath();
  g.moveTo(G.x(G.n - 1), G.y(a.index[G.n - 1] ?? f.mid[0]));
  f.high.forEach((v, k) => g.lineTo(G.x(G.n + k), G.y(v)));
  for (let k = f.low.length - 1; k >= 0; k--) g.lineTo(G.x(G.n + k), G.y(f.low[k]));
  g.closePath();
  g.fillStyle = accent;
  g.globalAlpha = 0.2;
  g.fill();
  g.globalAlpha = 1;

  // fitted lifecycle curve
  g.setLineDash([5, 4]);
  g.strokeStyle = muted;
  g.lineWidth = 1.5;
  g.beginPath();
  model.fit.forEach((v, i) => (i ? g.lineTo(G.x(i), G.y(v)) : g.moveTo(G.x(i), G.y(v))));
  g.stroke();
  g.setLineDash([]);

  // forecast median
  g.strokeStyle = accent;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(G.x(G.n - 1), G.y(a.index[G.n - 1] ?? f.mid[0]));
  f.mid.forEach((v, k) => g.lineTo(G.x(G.n + k), G.y(v)));
  g.stroke();

  // observed index
  g.strokeStyle = text;
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.beginPath();
  let pen = false;
  a.index.forEach((v, i) => {
    if (v == null) return void (pen = false);
    if (pen) g.lineTo(G.x(i), G.y(v));
    else g.moveTo(G.x(i), G.y(v));
    pen = true;
  });
  g.stroke();

  // today marker
  g.strokeStyle = muted;
  g.setLineDash([2, 3]);
  g.beginPath();
  g.moveTo(Math.round(G.x(G.n - 1)) + 0.5, G.m.t);
  g.lineTo(Math.round(G.x(G.n - 1)) + 0.5, G.H - G.m.b);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = muted;
  g.textAlign = 'left';
  g.fillText('latest', G.x(G.n - 1) + 5, G.m.t + 8);

  // fitted peak
  const pk = a.fit.t0;
  if (pk >= 0 && pk < G.days) {
    g.fillStyle = accent;
    g.beginPath();
    g.arc(G.x(pk), G.y(a.fit.base + a.fit.amp), 4, 0, Math.PI * 2);
    g.fill();
  }

  // hover crosshair
  if (model.hover != null) {
    const i = model.hover;
    const x = Math.round(G.x(i)) + 0.5;
    g.strokeStyle = text;
    g.globalAlpha = 0.5;
    g.beginPath();
    g.moveTo(x, G.m.t);
    g.lineTo(x, G.H - G.m.b);
    g.stroke();
    g.globalAlpha = 1;
    const v = i < G.n ? a.index[i] : f.mid[i - G.n];
    if (v != null) {
      g.fillStyle = i < G.n ? text : accent;
      g.beginPath();
      g.arc(x, G.y(v), 4, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** Compact line for the per-source cards. */
export function drawMini(c: HTMLCanvasElement, values: (number | null)[], color: string) {
  const g = sizeCanvas(c);
  if (!g) return;
  const W = c.clientWidth;
  const H = c.clientHeight;
  g.clearRect(0, 0, W, H);
  const xs = values.filter((v): v is number => v != null);
  if (xs.length < 2) return;
  const hi = Math.max(...xs, 1e-9);
  g.strokeStyle = color;
  g.lineWidth = 1.8;
  g.lineJoin = 'round';
  g.beginPath();
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) return void (pen = false);
    const x = (i / (values.length - 1)) * (W - 2) + 1;
    const y = H - 3 - (v / hi) * (H - 8);
    if (pen) g.lineTo(x, y);
    else g.moveTo(x, y);
    pen = true;
  });
  g.stroke();
}

export function drawLedgerChart(
  c: HTMLCanvasElement,
  pts: { x: number; y: number }[],
  opts: { target?: number; targetLabel?: string; xLabel: (x: number) => string; fmt: (y: number) => string; ymin?: number; ymax?: number },
) {
  const g = sizeCanvas(c);
  if (!g) return;
  const W = c.clientWidth;
  const H = c.clientHeight;
  const m = { l: 44, r: 12, t: 10, b: 24 };
  g.clearRect(0, 0, W, H);
  if (pts.length < 2) return;
  const xmin = pts[0].x;
  const xmax = pts[pts.length - 1].x;
  const ymin = opts.ymin ?? Math.min(0, ...pts.map((p) => p.y));
  const ymax = opts.ymax ?? Math.max(...pts.map((p) => p.y), opts.target ?? 0) * 1.05;
  const X = (x: number) => m.l + ((x - xmin) / (xmax - xmin || 1)) * (W - m.l - m.r);
  const Y = (y: number) => H - m.b - ((y - ymin) / (ymax - ymin || 1)) * (H - m.t - m.b);
  g.font = `500 11px ${cssVar('--font-ui')}`;
  g.fillStyle = cssVar('--muted');
  g.strokeStyle = cssVar('--line');
  g.textBaseline = 'middle';
  g.textAlign = 'right';
  for (let k = 0; k <= 4; k++) {
    const v = ymin + ((ymax - ymin) / 4) * k;
    g.beginPath();
    g.moveTo(m.l, Math.round(Y(v)) + 0.5);
    g.lineTo(W - m.r, Math.round(Y(v)) + 0.5);
    g.stroke();
    g.fillText(opts.fmt(v), m.l - 6, Y(v));
  }
  for (let k = 0; k <= 3; k++) {
    g.textAlign = k === 3 ? 'right' : 'center'; // keep the last label inside the canvas
    g.fillText(opts.xLabel(xmin + ((xmax - xmin) / 3) * k), X(xmin + ((xmax - xmin) / 3) * k), H - 9);
  }
  if (opts.target != null) {
    g.setLineDash([5, 4]);
    g.strokeStyle = cssVar('--muted');
    g.beginPath();
    g.moveTo(m.l, Y(opts.target));
    g.lineTo(W - m.r, Y(opts.target));
    g.stroke();
    g.setLineDash([]);
    g.textAlign = 'left';
    g.fillText(opts.targetLabel ?? 'target', m.l + 6, Y(opts.target) - 8);
  }
  g.strokeStyle = cssVar('--text');
  g.lineWidth = 2;
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y))));
  g.stroke();
}
