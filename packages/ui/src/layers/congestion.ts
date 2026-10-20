// Congestion layer (architecture node UI "congestion"; spec §7 density ρ = people in the 3 × 3 block of 1 m cells ÷
// walkable area, §11 LOS = Fruin band of 1/ρ): level of service at the playhead, from the frame on screen, coloured
// where anyone stands; plus the queue lengths at the snapshot at or before the playhead (spec §10). §11 asks for the
// time-weighted mode over a window, which needs time-resolved density the accumulators do not keep (A: shown live).
import { losClass, type Plan, type RunConfig } from '@behavior-sim/sim-core';
import { hexToRgb, HALO, INK, LOS_COLOUR, RAMPS, WHITE } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { paintCells, type CellGrid } from './grid';

export function drawLos(ctx: CanvasRenderingContext2D, v: View, walk: CellGrid, mask: Uint8Array, frame: ArrayLike<number>, levelIndex: number, cfg: RunConfig): Record<string, number> {
  const k = Math.max(1, Math.round(1 / walk.cell)); // walk cells per 1 m block
  const g: CellGrid = { x0: walk.x0, y0: walk.y0, cell: walk.cell * k, cols: Math.ceil(walk.cols / k), rows: Math.ceil(walk.rows / k) };
  const area = new Float64Array(g.cols * g.rows), n = new Float64Array(g.cols * g.rows);
  for (let j = 0; j < walk.rows; j++) for (let i = 0; i < walk.cols; i++) if (mask[j * walk.cols + i]) area[Math.floor(j / k) * g.cols + Math.floor(i / k)] += walk.cell * walk.cell;
  for (let o = 2; o + 5 < frame.length; o += 6) {
    if (!(frame[o + 5] > 0) || frame[o + 2] !== levelIndex || frame[o + 5] === 4 || frame[o + 5] === 5) continue; // riders / climbers are off the floor
    const i = Math.floor((frame[o] - g.x0) / g.cell), j = Math.floor((frame[o + 1] - g.y0) / g.cell);
    if (i >= 0 && j >= 0 && i < g.cols && j < g.rows) n[j * g.cols + i]++;
  }
  const counts: Record<string, number> = {};
  paintCells(ctx, v, g, (c) => {
    if (!n[c]) return null;
    const ci = c % g.cols, cj = Math.floor(c / g.cols);
    let p = 0, a = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = ci + di, jj = cj + dj;
      if (ii < 0 || jj < 0 || ii >= g.cols || jj >= g.rows) continue;
      p += n[jj * g.cols + ii]; a += area[jj * g.cols + ii];
    }
    if (!(a > 0)) return null;
    const cls = losClass(a / p, cfg.parameters.los.walkway);
    counts[cls] = (counts[cls] ?? 0) + 1;
    return hexToRgb(LOS_COLOUR[cls] ?? LOS_COLOUR.A);
  }, 0.85);
  return counts;
}

/** World position of a snapshot queue key on a level (null when the queue is elsewhere). */
export function queuePlace(plan: Plan, levelId: string, key: string): [number, number] | null {
  const door = plan.doors.find((d) => d.id === key);
  if (door) return door.level === levelId ? [(door.segment[0][0] + door.segment[1][0]) / 2, (door.segment[0][1] + door.segment[1][1]) / 2] : null;
  const sp = plan.service_points.find((s) => s.id === key);
  if (sp) { const t = plan.targets.find((x) => x.id === sp.target); return t && t.level === levelId ? t.point : null; }
  const [linkId, stopLevel] = key.split(':');
  const link = plan.vertical_links.find((l) => l.id === linkId);
  if (link) {
    const stop = link.stops.find((s) => s.level === (stopLevel ?? levelId));
    return stop && stop.level === levelId ? stop.point : null;
  }
  return null;
}

export function drawQueues(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, queues: Record<string, number> | undefined) {
  if (!queues) return;
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  for (const [key, n] of Object.entries(queues)) {
    if (!(n > 0)) continue;
    const p = queuePlace(plan, levelId, key);
    if (!p) continue;
    const [x, y] = toScreen(v, p[0], p[1]), r = 9 + 3 * Math.sqrt(n);
    ctx.beginPath(); ctx.arc(x, y - 18, r, 0, 2 * Math.PI);
    ctx.fillStyle = RAMPS.queueLoss[3]; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = HALO; ctx.stroke();
    ctx.fillStyle = WHITE; ctx.fillText(String(n), x, y - 14);
    ctx.fillStyle = INK.secondary; ctx.fillText('queue', x, y - 18 - r - 3);
  }
  ctx.textAlign = 'left';
}
