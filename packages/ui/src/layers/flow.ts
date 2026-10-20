// Flow map layer (architecture node UI "flow map"): where people walk. Cell entries while moving (flow accumulator,
// walk grid) as the walking (indigo) ramp, plus door crossings in the same window drawn on each door, width ∝ count.
import type { EventRecord, Plan } from '@behavior-sim/sim-core';
import { DOOR_ARROW, INK, RAMPS } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import type { CellGrid } from './grid';
import { drawSequential, radiusCells, type ScaleInfo, type WindowValues } from './heatmap';
import { smooth } from './grid';

/** Flow = cell entries while moving: each person passing through a cell enters it once, so a cell's value is the number of passes. */
export function drawFlow(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, w: WindowValues, mask?: Uint8Array, key?: string, smoothOn = false): ScaleInfo {
  const vals = smoothOn ? smooth(g, w.values, radiusCells(g, 0.4), mask, key && `${key}:flow:${w.t0_s}:${w.t1_s}`) : w.values;
  return drawSequential(ctx, v, g, vals, RAMPS.walking, `passes per ${g.cell} m cell`, 0.85, smoothOn);
}

export function doorCrossings(events: readonly EventRecord[], t0: number, t1: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) if (e.kind === 'door_crossing' && e.t >= t0 && e.t <= t1) out.set(e.door, (out.get(e.door) ?? 0) + 1);
  return out;
}

export function drawDoorCounts(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, counts: Map<string, number>) {
  const max = Math.max(1, ...counts.values());
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  for (const d of plan.doors.filter((x) => x.level === levelId)) {
    const n = counts.get(d.id) ?? 0;
    if (!n) continue;
    const [a, b] = [toScreen(v, d.segment[0][0], d.segment[0][1]), toScreen(v, d.segment[1][0], d.segment[1][1])];
    ctx.strokeStyle = DOOR_ARROW[3]; ctx.lineCap = 'round'; ctx.lineWidth = 3 + 9 * Math.sqrt(n / max);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.lineCap = 'butt';
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, label = String(n), w = ctx.measureText(label).width + 8;
    ctx.fillStyle = 'rgba(252,252,251,0.92)'; ctx.fillRect(mx + 6, my - 16, w, 15);
    ctx.fillStyle = INK.primary; ctx.fillText(label, mx + 10, my - 5);
  }
}
