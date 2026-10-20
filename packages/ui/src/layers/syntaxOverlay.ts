// Space-syntax overlay (spec §7, §11 "VGA integration", plausibility only): depthmapX-style Visual Integration [HH] on
// the 1 m VGA grid, computed by the analysis worker (analysis/vgaWorker.ts), violet ramp, non-walkable / undefined = clear.
import { RAMPS, rampAt } from '../view/theme';
import type { View } from '../view/transform';
import { paintCells, type CellGrid } from './grid';

export interface VgaResult { level: string; grid: CellGrid; hh: Float32Array }

export function drawVga(ctx: CanvasRenderingContext2D, v: View, r: VgaResult): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  for (const x of r.hh) if (Number.isFinite(x)) { if (x < min) min = x; if (x > max) max = x; }
  if (!(max > min)) return { min, max };
  paintCells(ctx, v, r.grid, (i) => (Number.isFinite(r.hh[i]) ? rampAt(RAMPS.visibility, (r.hh[i] - min) / (max - min)) : null), 0.8);
  return { min, max };
}

/** Run the analysis worker for one level (browser). */
export function computeVga(rawPlan: unknown, level: string): Promise<VgaResult> {
  const w = new Worker(new URL('../analysis/vgaWorker.entry.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      const m = e.data;
      w.terminate();
      if (m.type === 'vga') resolve({ level: m.level, grid: { x0: m.x0, y0: m.y0, cell: m.cell, cols: m.nx, rows: m.ny }, hh: m.hh });
      else reject(new Error(`${m.code}: ${m.message}`));
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message)); };
    w.postMessage({ type: 'vga', runId: 'vga', plan: rawPlan, level });
  });
}
