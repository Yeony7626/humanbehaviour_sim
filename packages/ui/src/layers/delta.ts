// A/B delta maps (P6 rework): two plan options resampled onto one 1 m world grid per level (union of both plates), so A,
// B and B − A share extents, cell size and colour scale. Sequential ramp for A and B (one max over A ∪ B); diverging ramp
// for B − A centred on 0 with a symmetric extent (±max |Δ|).
import type { LevelMeta, Plan } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import { DELTA, DESCRIPTIVE_DELTA, RAMPS, rampAt } from '../view/theme';
import { positiveQuantile } from './grid';
import type { View } from '../view/transform';
import { paintCells, type CellGrid } from './grid';

export const DELTA_CELL_M = 1;

/** Union bounding box of one level of both plans, snapped outward to whole metres. */
export function unionGrid(plans: Plan[], level: string | readonly string[]): CellGrid | null {
  const pts = plans.flatMap((p) => p.rooms.filter((r) => (typeof level === 'string' ? r.level === level : level.includes(r.level))).flatMap((r) => r.polygon));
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

export function drawField(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, f: ArrayLike<number>, max: number, ramp: readonly string[]) {
  if (!(max > 0)) return;
  paintCells(ctx, v, g, (i) => (f[i] > 0 ? rampAt(ramp, 0.1 + 0.9 * Math.sqrt(f[i] / max)) : null), 0.9, false);
}

/** Sequential ramp of the A and B panes (R4-FIX3): the meaning's own ramp — presence heat for presence, the encounter
 *  ramp for encounters; never a hue of the B − A pairs. */
export const seqRamp = (field: 'presence' | 'encounters'): readonly string[] => (field === 'presence' ? RAMPS.presence : RAMPS.encounters);
/** Diverging extent: the 98th percentile of |Δ| over non-zero values (beyond it the end colour, '≥ max'). */
export const deltaExtent = (d: ArrayLike<number>) => positiveQuantile(Array.from(d, Math.abs), 0.98);
/** Descriptive B − A cells (grey = less in B, ink = more in B), symmetric extent `ext`; linear. */
export function drawDelta(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, d: ArrayLike<number>, ext: number) {
  if (!(ext > 0)) return;
  paintCells(ctx, v, g, (i) => (d[i] !== 0 ? rampAt(DESCRIPTIVE_DELTA, 0.5 + 0.5 * Math.max(-1, Math.min(1, d[i] / ext))) : null), 0.95, false);
}

// --- P6 visual review round 3 (R3-FIX8, R3-FIX7, R3-FIX3 i); round 4 palettes (R4-FIX3) --------------------------------
/** Scored B − A fields (the delta role): the hue means better or worse for B whatever the sign — blue = better for B,
 *  brown = worse. Used only on B − A maps and the scorecard glyphs. */
export const BETTER_WORSE = DELTA;
/** Descriptive B − A fields (presence, totals): the neutral grey ↔ ink pair, grey = less in B, ink = more in B. */
export const MORE_LESS = DESCRIPTIVE_DELTA;
/** Walk-to-core B − A (R4-FIX7c): a fixed domain of ±10 s at 60 % maximum opacity, so walls and labels stay readable. */
export const CORE_DELTA_S = 10, CORE_DELTA_ALPHA = 0.6;
/** Colour of a B − A value: `better` = the direction the scorecard favours ('lower' / 'higher'), null = descriptive. */
export function deltaFill(d: number, ext: number, better: 'lower' | 'higher' | null): string {
  if (!(ext > 0) || !d) return MORE_LESS[5];
  const u = Math.max(-1, Math.min(1, d / ext));
  if (better === null) return MORE_LESS[Math.round((0.5 + 0.5 * u) * (MORE_LESS.length - 1))];
  const worse = better === 'lower' ? u : -u; // + = worse for B
  return BETTER_WORSE[Math.round((0.5 + 0.5 * worse) * (BETTER_WORSE.length - 1))];
}
/** Top of the A / B sequential ramp: the 98th percentile of the non-zero cells of both, outside `mask` (WC cells);
 *  cells above it draw in the end colour ("≥ top"). */
export function seqTop(fs: ArrayLike<number>[], mask?: Uint8Array): number {
  const v: number[] = [];
  for (const f of fs) for (let i = 0; i < f.length; i++) if (f[i] > 0 && !mask?.[i]) v.push(f[i]);
  return positiveQuantile(v, 0.98);
}
/** The largest cell of a field (outside `mask`): value and index; -1 when empty. */
export function topCell(f: ArrayLike<number>, mask?: Uint8Array): { i: number; v: number } {
  let i = -1, v = 0;
  for (let k = 0; k < f.length; k++) if (!mask?.[k] && f[k] > v) { v = f[k]; i = k; }
  return { i, v };
}
const inPolyD = (p: readonly (readonly [number, number])[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};
/** Room of each 1 m cell (index into `rooms`), −1 = none. */
export function cellRoomIndex(g: CellGrid, rooms: readonly { polygon: readonly (readonly [number, number])[] }[]): Int32Array {
  const out = new Int32Array(g.cols * g.rows).fill(-1);
  for (let i = 0; i < out.length; i++) { const x = g.x0 + ((i % g.cols) + 0.5) * g.cell, y = g.y0 + (Math.floor(i / g.cols) + 0.5) * g.cell; out[i] = rooms.findIndex((r) => inPolyD(r.polygon, x, y)); }
  return out;
}
/** Mask of the cells in WC rooms (R3-FIX7). */
export const wcMask = (idx: Int32Array, rooms: readonly { tag: string }[]) => Uint8Array.from(idx, (k) => (k >= 0 && rooms[k].tag === 'wc' ? 1 : 0));
export interface AggArea { key: string; name: string; value: number; cells: number; poly?: readonly (readonly [number, number])[]; box?: [number, number, number] }
/**
 * B − A aggregated to named rooms (B's rooms), or to zones of `zone` m where no room applies (R3-FIX8b): 'mean' per
 * cell (presence, person-h/m²) or 'sum' (encounters per day). Cells in `mask` are left out.
 */
export function aggregateDelta(d: ArrayLike<number>, g: CellGrid, rooms: readonly { id: string; label?: string; polygon: readonly (readonly [number, number])[] }[], idx: Int32Array, how: 'mean' | 'sum', zone: number, name: (r: { id: string; label?: string }) => string, mask?: Uint8Array): AggArea[] {
  const acc = new Map<string, AggArea & { s: number }>();
  for (let i = 0; i < d.length; i++) {
    if (mask?.[i]) continue;
    const k = idx[i];
    let key: string, a: AggArea & { s: number } | undefined;
    if (k >= 0) { key = `r:${rooms[k].id}`; a = acc.get(key) ?? { key, name: name(rooms[k]), value: 0, cells: 0, poly: rooms[k].polygon, s: 0 }; }
    else {
      const x = g.x0 + ((i % g.cols) + 0.5) * g.cell, y = g.y0 + (Math.floor(i / g.cols) + 0.5) * g.cell, zi = Math.floor((x - g.x0) / zone), zj = Math.floor((y - g.y0) / zone);
      if (!d[i]) continue;
      key = `z:${zi}:${zj}`; a = acc.get(key) ?? { key, name: `zone ${zi + 1}-${zj + 1}`, value: 0, cells: 0, box: [g.x0 + zi * zone, g.y0 + zj * zone, zone], s: 0 };
    }
    a.s += d[i]; a.cells++; acc.set(key, a);
  }
  return [...acc.values()].map((a) => ({ key: a.key, name: a.name, cells: a.cells, poly: a.poly, box: a.box, value: how === 'sum' ? a.s : a.s / Math.max(1, a.cells) }));
}
