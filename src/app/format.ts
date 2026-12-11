import type { Stage } from '../core/types.ts';

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const STAGE_LABEL: Record<Stage, string> = {
  emerging: 'Emerging',
  rising: 'Rising',
  peaking: 'Peaking',
  fading: 'Fading',
  steady: 'Steady',
};

const DOT: Record<Stage, [number, number]> = {
  emerging: [4, 11.2],
  rising: [7.6, 6.4],
  peaking: [12, 2],
  fading: [16.4, 6.4],
  steady: [12, 7],
};

/** Phase glyph: a wave segment with a dot at the stage. Shape, not just colour, carries the stage. */
export function glyph(stage: Stage): string {
  const [x, y] = DOT[stage];
  const path = stage === 'steady' ? 'M1 7H23' : 'M1 12C6 12 8 2 12 2s6 10 11 10';
  return `<svg viewBox="0 0 24 14" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".45"/><circle cx="${x}" cy="${y}" r="2.6" fill="currentColor"/></svg>`;
}

export const stageBadge = (s: Stage) => `<span class="stage s-${s}">${glyph(s)}${STAGE_LABEL[s]}</span>`;

export function peakText(r: { stage: Stage; daysToPeak: { mid: number; low: number; high: number } | null; daysSincePeak: number | null }): string {
  if (r.daysToPeak) {
    const { mid, low, high } = r.daysToPeak;
    const unit = mid === 1 ? 'day' : 'days';
    return low === high ? `~${mid} ${unit} to peak` : `${mid} ${unit} to peak (${low}-${high})`;
  }
  if (r.daysSincePeak != null) return r.daysSincePeak === 0 ? 'Peaking today' : `Peaked ${r.daysSincePeak === 1 ? 'yesterday' : `${r.daysSincePeak} days ago`}`;
  return 'No active wave';
}

export const dateAt = (start: string, i: number): Date => new Date(Date.parse(start) + i * 864e5);
export const fmtDate = (d: Date): string => d.toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const fmtIso = (s: string): string => fmtDate(new Date(s));

export function ago(iso: string): string {
  const h = Math.round((Date.now() - Date.parse(iso)) / 36e5);
  return h < 1 ? 'under an hour ago' : h < 48 ? `${h}h ago` : `${Math.round(h / 24)} days ago`;
}

export const pct = (x: number): string => `${Math.round(x * 100)}%`;
export const num = (x: number, d = 2): string => x.toFixed(d);

export function announce(msg: string): void {
  const el = document.getElementById('announce');
  if (el) el.textContent = msg;
}

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

import { toast } from './toast.ts';

/** Placeholder bars shown while something loads. Decorative: the words next to it say what is happening. */
export const SKEL = '<div class="skel" aria-hidden="true"><i></i><i></i><i></i></div>';

/** Saves rows as a CSV file the visitor asked for. Quotes fields that need it. */
export function downloadCsv(filename: string, rows: (string | number | null)[][]): void {
  const cell = (v: string | number | null) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'], { type: 'text/csv' })), download: filename });
  link.click();
  URL.revokeObjectURL(link.href);
  toast(`Saved ${filename}`);
}
