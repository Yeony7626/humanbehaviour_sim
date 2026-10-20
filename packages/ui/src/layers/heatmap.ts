// Heatmap layer (architecture node UI "heatmap"): where people spend time. Dwell seconds per walk-grid cell (actors
// sitting or standing), or person-seconds on the floor (all counted actors), from the worker accumulators (spec §3
// `accumulators`). Window: the whole run, or the hour of the playhead (difference of two hourly copies).
import type { AccSample } from '../app/session';
import { RAMPS, rampAt } from '../view/theme';
import type { View } from '../view/transform';
import { cellMask, paintCells, positiveQuantile, smooth, type CellGrid } from './grid';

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

export interface ScaleInfo { max: number; unit: string; ramp: string[]; note?: string; /** Hottest cell shown (R2F5): value and where. */ hot?: { value: number; where: string }; /** Fewer than 2 % of the cells with any value above 10 % of the top: too faint to read at this scale. */ faint?: boolean }

/** Desk-seat exclusion radius [m] around each desk target (R2F5): the cells a person sits in at their own desk. */
export const DESK_SEAT_M = 0.75;
/** Dwell display cell [m] (R2F5). */
export const DWELL_CELL_M = 1;

export interface DwellField { g: CellGrid; values: Float64Array; floor: Uint8Array; max: number; hot: { value: number; i: number } | null; faint: boolean }

/**
 * Dwell for display (R2F5): walk-grid dwell seconds binned on 1 m cells, as hours occupied per m²; with `excludeDesks`
 * the walk-grid cells within DESK_SEAT_M of a desk target are left out (own-desk sitting), so the ramp top is the 98th
 * percentile of the non-desk cells — the café, meeting rooms and corridors — instead of the desks. Pure (no canvas).
 *
 * Diagnosis of the blank dwell field (round 1, U5): on 0.25 m cells a desk seat holds ≈ 8 h of sitting ≈ 128 h/m², so
 * the 98th-percentile top was a desk value and every café / corridor cell sat under 10 % of it, i.e. at sqrt(u) < 0.3 on
 * the lightest ramp step over the room fill — drawn, but invisible; the desk cells themselves are 2–3 px at fit scale.
 */
export function dwellField(meta: CellGrid, seconds: ArrayLike<number>, deskPts: readonly (readonly [number, number])[], floorPolys: readonly (readonly (readonly [number, number])[])[], excludeDesks: boolean): DwellField {
  const x0 = Math.floor(meta.x0), y0 = Math.floor(meta.y0);
  const cols = Math.max(1, Math.ceil(meta.x0 + meta.cols * meta.cell - x0)), rows = Math.max(1, Math.ceil(meta.y0 + meta.rows * meta.cell - y0));
  const g: CellGrid = { x0, y0, cell: DWELL_CELL_M, cols, rows };
  const values = new Float64Array(cols * rows);
  const r2 = DESK_SEAT_M * DESK_SEAT_M, seat = new Uint8Array(meta.cols * meta.rows);
  if (excludeDesks) for (const p of deskPts) {
    const r = Math.ceil(DESK_SEAT_M / meta.cell) + 1, ci = Math.floor((p[0] - meta.x0) / meta.cell), cj = Math.floor((p[1] - meta.y0) / meta.cell);
    for (let j = Math.max(0, cj - r); j <= Math.min(meta.rows - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(meta.cols - 1, ci + r); i++) {
      const x = meta.x0 + (i + 0.5) * meta.cell, y = meta.y0 + (j + 0.5) * meta.cell;
      if ((p[0] - x) ** 2 + (p[1] - y) ** 2 <= r2) seat[j * meta.cols + i] = 1;
    }
  }
  for (let j = 0; j < meta.rows; j++) for (let i = 0; i < meta.cols; i++) {
    const s = seconds[j * meta.cols + i];
    if (!s || seat[j * meta.cols + i]) continue;
    const x = meta.x0 + (i + 0.5) * meta.cell, y = meta.y0 + (j + 0.5) * meta.cell;
    const ii = Math.floor((x - x0) / DWELL_CELL_M), jj = Math.floor((y - y0) / DWELL_CELL_M);
    if (ii >= 0 && jj >= 0 && ii < cols && jj < rows) values[jj * cols + ii] += s / 3600; // h per 1 m² cell
  }
  const floor = cellMask(g, floorPolys as (readonly (readonly [number, number])[])[]);
  for (let i = 0; i < values.length; i++) if (!floor[i]) values[i] = 0;
  const max = positiveQuantile(values, 0.98);
  let hot: DwellField['hot'] = null;
  for (let i = 0; i < values.length; i++) if (values[i] > 0 && (!hot || values[i] > hot.value)) hot = { value: values[i], i };
  let nFloor = 0, nVis = 0;
  // Of the cells that carry any dwell (empty floor is not "too faint", it is empty).
  for (let i = 0; i < values.length; i++) if (floor[i] && values[i] > 0) { nFloor++; if (max > 0 && values[i] > 0.1 * max) nVis++; }
  return { g, values, floor, max, hot, faint: nFloor > 0 && nVis / nFloor < 0.02 };
}

/** Ramp position of a dwell value (sqrt of the share of the top, capped at 1); 0 = not drawn. */
export const dwellU = (v: number, max: number) => (v > 0 && max > 0 ? Math.sqrt(Math.min(1, v / max)) : 0);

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
  if (kind === 'dwell') return drawSequential(ctx, v, g, Array.from(sm, (s) => s / area / 3600), RAMPS.presence, 'person-hours dwelt per m²', 0.85, smoothOn);
  // person-seconds → mean people per m² over the window
  const span = Math.max(1e-9, w.t1_s - w.t0_s);
  return drawSequential(ctx, v, g, Array.from(sm, (s) => s / (area * span)), RAMPS.presence, 'mean P/m²', 0.85, smoothOn);
}

/** Paint a dwell field (true 1 m cells, sqrt scale capped at its top) and return its legend scale. */
export function drawDwell(ctx: CanvasRenderingContext2D, v: View, f: DwellField, where: (i: number) => string, excludeDesks: boolean): ScaleInfo {
  if (f.max > 0) paintCells(ctx, v, f.g, (i) => (f.values[i] > 0 ? rampAt(RAMPS.presence, 0.12 + 0.88 * dwellU(f.values[i], f.max)) : null), 0.85, false);
  return {
    max: f.max, unit: 'hours occupied per m²', ramp: RAMPS.presence, faint: f.faint,
    hot: f.hot ? { value: f.hot.value, where: where(f.hot.i) } : undefined,
    note: `1 m cells; top = 98th percentile of ${excludeDesks ? 'the non-desk cells (own-desk sitting left out)' : 'all cells'}; square-root scale, cells above it show as ≥ max`,
  };
}
