// Plan diagnosis layer (owner 2026-10-22): the selected problem's rooms (filled, outlined in the selection colour), the
// amenity rooms it names (a light fill), and its far desks (shaded squares). Drawn only when the overlay carries a
// diagnosis highlight, so every other view (and the render-gate page) draws exactly as before.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import { toScreen, type View } from '../view/transform';
import { DIAGNOSIS, SELECTION } from '../view/theme';

export interface DiagnosisHighlight { rooms: readonly { id: string; role: 'selected' | 'amenity' | 'service' }[]; desks: readonly { level: string; point: Pt }[] }

function path(ctx: CanvasRenderingContext2D, v: View, pg: readonly Pt[]) {
  ctx.beginPath();
  pg.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
}

/** Room fills, under the walls and furniture. */
export function drawDiagnosisRooms(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, h: DiagnosisHighlight | null | undefined, annotation?: string) {
  if (!h) return;
  ctx.save();
  for (const r of h.rooms) {
    const room = plan.rooms.find((x) => x.id === r.id && x.level === level);
    if (!room) continue;
    path(ctx, v, room.polygon);
    ctx.fillStyle = r.role === 'selected' ? annotation ?? DIAGNOSIS.problemFill : DIAGNOSIS.amenityFill;
    ctx.globalAlpha = annotation ? .1 : 1; ctx.fill();
  }
  ctx.restore();
}

/** Selected-room outlines and shaded desks, over the walls. */
export function drawDiagnosisMarks(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, h: DiagnosisHighlight | null | undefined, annotation?: string) {
  if (!h) return;
  ctx.save();
  for (const r of h.rooms) {
    if (r.role !== 'selected') continue;
    const room = plan.rooms.find((x) => x.id === r.id && x.level === level);
    if (!room) continue;
    path(ctx, v, room.polygon); ctx.lineWidth = 2.5; ctx.strokeStyle = annotation ?? SELECTION; ctx.stroke();
  }
  const s = Math.max(4, Math.min(9, 0.6 * v.scale));
  ctx.fillStyle = DIAGNOSIS.deskShade;
  for (const d of h.desks) {
    if (d.level !== level) continue;
    const [x, y] = toScreen(v, d.point[0], d.point[1]);
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.restore();
}
