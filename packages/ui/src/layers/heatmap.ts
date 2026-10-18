// Heatmap layer (architecture node UI "heatmap"): where people spend time. Dwell seconds per walk-grid cell (actors
// sitting or standing), or person-seconds on the floor (all counted actors), from the worker accumulators (spec §3
// `accumulators`). Window: the whole run, or the hour of the playhead (difference of two hourly copies).
import type { AccSample } from '../app/session';
import { RAMP, rampAt } from '../view/theme';
import type { View } from '../view/transform';
import { paintCells, positiveQuantile, smooth, type CellGrid } from './grid';

export type AccWindow = 'run' | 'hour';
export interface WindowValues { values: Float64Array; t0_s: number; t1_s: number }

/** Accumulator values of one kind and level over the window (cumulative copies differenced). */
export function accWindow(acc: readonly AccSample[], key: string, mode: AccWindow, t_s: number): WindowValues | null {
  if (!acc.length) return null;
  const last = acc[acc.length - 1];
  if (mode === 'run' || acc.length < 2) {
    const b = last.buffers[key];
    return b ? { values: Float64Array.from(b), t0_s: 0, t1_s: last.t_s } : null;
  }
  let k = acc.findIndex((s) => s.t_s >= t_s);
  if (k < 0) k = acc.length - 1;
  const hi = acc[k], lo = k > 0 ? acc[k - 1] : null;
  const b = hi.buffers[key];
  if (!b) return null;
  const out = Float64Array.from(b);
  if (lo?.buffers[key]) { const a = lo.buffers[key]; for (let i = 0; i < out.length; i++) out[i] = Math.max(0, out[i] - a[i]); }
  return { values: out, t0_s: lo ? lo.t_s : 0, t1_s: hi.t_s };
}

export interface ScaleInfo { max: number; unit: string; ramp: string[]; note?: string }

/** Sequential paint with a sqrt scale capped at the 98th percentile of positive cells; returns the legend scale. */
export function drawSequential(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, values: ArrayLike<number>, ramp: string[], unit: string, alpha = 0.85, interpolate = true): ScaleInfo {
  const max = positiveQuantile(values, 0.98);
  if (max > 0) paintCells(ctx, v, g, (i) => (values[i] > 0 ? rampAt(ramp, Math.sqrt(values[i] / max)) : null), alpha, interpolate);
  return { max, unit, ramp, note: `square-root scale; cells above the 98th percentile show as ≥ max · ${interpolate ? 'smoothed (labelled toggle)' : `true-scale ${g.cell} m cells, unsmoothed`}` };
}

/** Smoothing radius in cells for a radius in metres (only when the labelled smoothing toggle is on, A). */
export const radiusCells = (g: CellGrid, m: number) => Math.max(0, Math.round(m / g.cell));

/** Dwell [s per m²] or mean density [P/m²] over the window, at true cell size; Gaussian smoothing (0.75 m) only when asked. */
export function drawHeatmap(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, w: WindowValues, kind: 'dwell' | 'density', mask?: Uint8Array, key?: string, smoothOn = false): ScaleInfo {
  const sm = smoothOn ? smooth(g, w.values, radiusCells(g, 0.75), mask, key && `${key}:${kind}:${w.t0_s}:${w.t1_s}`) : w.values;
  const area = g.cell * g.cell;
  if (kind === 'dwell') return drawSequential(ctx, v, g, Array.from(sm, (s) => s / area / 3600), RAMP.blue, 'person-hours dwelt per m²', 0.85, smoothOn);
  // person-seconds → mean people per m² over the window
  const span = Math.max(1e-9, w.t1_s - w.t0_s);
  return drawSequential(ctx, v, g, Array.from(sm, (s) => s / (area * span)), RAMP.blue, 'mean P/m²', 0.85, smoothOn);
}
