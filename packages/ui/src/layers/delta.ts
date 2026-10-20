// A/B delta maps (P6 rework): two plan options resampled onto one 1 m world grid per level (union of both plates), so A,
// B and B − A share extents, cell size and colour scale. Sequential ramp for A and B (one max over A ∪ B); diverging ramp
// for B − A centred on 0 with a symmetric extent (±max |Δ|).
import type { LevelMeta, Plan } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import { RAMP, rampAt } from '../view/theme';
import { positiveQuantile } from './grid';
import type { View } from '../view/transform';
import { paintCells, type CellGrid } from './grid';

export const DELTA_CELL_M = 1;

/** Union bounding box of one level of both plans, snapped outward to whole metres. */
export function unionGrid(plans: Plan[], level: string): CellGrid | null {
  const pts = plans.flatMap((p) => p.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon));
  if (!pts.length) return null;
  const x0 = Math.floor(Math.min(...pts.map((q) => q[0]))), y0 = Math.floor(Math.min(...pts.map((q) => q[1])));
  const x1 = Math.ceil(Math.max(...pts.map((q) => q[0]))), y1 = Math.ceil(Math.max(...pts.map((q) => q[1])));
  return { x0, y0, cell: DELTA_CELL_M, cols: Math.max(1, (x1 - x0) / DELTA_CELL_M), rows: Math.max(1, (y1 - y0) / DELTA_CELL_M) };
}

/** Sum walk-grid cell values into the 1 m grid by cell centre. */
export function resample(meta: LevelMeta, values: ArrayLike<number>, g: CellGrid, out = new Float64Array(g.cols * g.rows), weight = 1): Float64Array {
  for (let j = 0; j < meta.rows; j++) for (let i = 0; i < meta.cols; i++) {
    const v = values[j * meta.cols + i];
    if (!v) continue;
    const x = meta.origin_xy[0] + (i + 0.5) * meta.cell_m, y = meta.origin_xy[1] + (j + 0.5) * meta.cell_m;
    const ii = Math.floor((x - g.x0) / g.cell), jj = Math.floor((y - g.y0) / g.cell);
    if (ii >= 0 && jj >= 0 && ii < g.cols && jj < g.rows) out[jj * g.cols + ii] += v * weight;
  }
  return out;
}

/** Presence [person-hours per m² over the run], mean over seeds, from the density accumulators (counted actors on the floor). */
export function presenceField(runs: { levels: LevelMeta[]; acc: Record<string, Float32Array> }[], level: string, g: CellGrid): Float64Array {
  const out = new Float64Array(g.cols * g.rows);
  for (const r of runs) {
    const meta = r.levels.find((l) => l.id === level), b = r.acc[`density:${level}`];
    if (meta && b) resample(meta, b, g, out, 1 / runs.length / (g.cell * g.cell) / 3600);
  }
  return out;
}

/** Encounters per 1 m cell over the run (mean over seeds); kinds 'pc' = planned + chance, 'co' = co-presence. */
export function encounterField(m: DesignModel, level: string, g: CellGrid, kinds: 'pc' | 'co'): Float64Array {
  const out = new Float64Array(g.cols * g.rows);
  for (const c of m.enc) {
    if (c.level !== level) continue;
    const ii = Math.floor((c.x0 + 0.5 - g.x0) / g.cell), jj = Math.floor((c.y0 + 0.5 - g.y0) / g.cell);
    if (ii >= 0 && jj >= 0 && ii < g.cols && jj < g.rows) out[jj * g.cols + ii] += kinds === 'pc' ? c.planned + c.chance : c.copresence;
  }
  return out;
}

export const fieldMax = (...fs: ArrayLike<number>[]) => Math.max(0, ...fs.flatMap((f) => Array.from(f)));

export function drawField(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, f: ArrayLike<number>, max: number, ramp: string[]) {
  if (!(max > 0)) return;
  paintCells(ctx, v, g, (i) => (f[i] > 0 ? rampAt(ramp, 0.1 + 0.9 * Math.sqrt(f[i] / max)) : null), 0.9, false);
}

/** Sequential ramp of the A and B panes: violet, which the diverging scale never uses (one meaning per hue). */
export const SEQUENTIAL = RAMP.violet;
/** Diverging extent: the 98th percentile of |Δ| over non-zero values (beyond it the end colour, '≥ max'). */
export const deltaExtent = (d: ArrayLike<number>) => positiveQuantile(Array.from(d, Math.abs), 0.98);
/** Diverging: B − A, negative = less in B (blue), positive = more in B (orange), symmetric extent `ext`; linear. */
export const DIVERGING = [...RAMP.blue].reverse().slice(0, 6).concat(['#f4f3ef']).concat(RAMP.orange.slice(1));
export function drawDelta(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, d: ArrayLike<number>, ext: number) {
  if (!(ext > 0)) return;
  paintCells(ctx, v, g, (i) => (d[i] !== 0 ? rampAt(DIVERGING, 0.5 + 0.5 * Math.max(-1, Math.min(1, d[i] / ext))) : null), 0.95, false);
}
