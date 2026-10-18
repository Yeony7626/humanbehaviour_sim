// Base plan layer: rooms, walls, doors, vertical-link stops, targets and room labels of one level.
import type { Plan } from '@behavior-sim/sim-core';
import { PLAN } from '../view/theme';
import { toScreen, type View } from '../view/transform';

export interface PlanLayerOpts { labels: boolean; targets: boolean }

export function drawPlan(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: PlanLayerOpts) {
  const S = (x: number, y: number) => toScreen(v, x, y);
  const rooms = plan.rooms.filter((r) => r.level === levelId);
  for (const r of rooms) {
    ctx.beginPath();
    r.polygon.forEach((p, i) => { const [x, y] = S(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = r.is_circulation ? PLAN.circulation : PLAN.room;
    ctx.fill();
  }
}

/** Walls and doors go over the data layers so the plan stays readable under a heatmap. */
export function drawWalls(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: PlanLayerOpts) {
  const S = (x: number, y: number) => toScreen(v, x, y);
  const lw = Math.max(1.5, Math.min(4, v.scale * 0.12));
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PLAN.wall; ctx.lineWidth = lw;
  for (const r of plan.rooms.filter((x) => x.level === levelId)) {
    ctx.beginPath();
    r.polygon.forEach((p, i) => { const [x, y] = S(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath(); ctx.stroke();
  }
  // Door openings: cut the wall line, then a thin mark across the opening.
  for (const d of plan.doors.filter((x) => x.level === levelId)) {
    const [a, b] = [S(d.segment[0][0], d.segment[0][1]), S(d.segment[1][0], d.segment[1][1])];
    ctx.strokeStyle = PLAN.door; ctx.lineWidth = lw + 2;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.strokeStyle = PLAN.doorMark; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
  for (const l of plan.vertical_links) for (const s of l.stops.filter((x) => x.level === levelId)) {
    const [x, y] = S(s.point[0], s.point[1]);
    ctx.strokeStyle = PLAN.stop; ctx.lineWidth = 1.5;
    if (l.type === 'elevator') { ctx.strokeRect(x - 5, y - 5, 10, 10); ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke(); }
    else { ctx.beginPath(); for (let k = -1; k <= 1; k++) { ctx.moveTo(x - 6, y + k * 3.5); ctx.lineTo(x + 6, y + k * 3.5); } ctx.stroke(); }
    if (o.labels) { ctx.fillStyle = PLAN.stop; ctx.fillText(l.id, x + 8, y + 4); }
  }
  if (o.targets) {
    ctx.fillStyle = PLAN.target;
    for (const t of plan.targets.filter((x) => x.level === levelId)) { const [x, y] = S(t.point[0], t.point[1]); ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
  }
  if (o.labels) {
    ctx.fillStyle = PLAN.label; ctx.textAlign = 'center';
    for (const r of plan.rooms.filter((x) => x.level === levelId)) {
      const cx = r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length, cy = r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length;
      const [x, y] = S(cx, cy);
      ctx.fillText(r.label ?? r.id, x, y - 2);
      ctx.fillText(r.tag, x, y + 11);
    }
    ctx.textAlign = 'left';
  }
}
