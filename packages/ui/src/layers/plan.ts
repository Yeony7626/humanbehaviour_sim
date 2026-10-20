// Base plan layer: rooms, walls, doors, vertical-link stops, targets and room labels of one level.
import type { Plan } from '@behavior-sim/sim-core';
import { PLAN } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { displayName } from '../app/names';

export interface PlanLayerOpts { labels: boolean; targets: boolean; /** Room-label priority (higher placed first): rooms carrying a pin or a door callout. */ labelPriority?: (roomId: string) => number }
/** Room labels drawn after the overlays (P6 visual review round 2, R2F10a): screen boxes and points to keep clear of
 *  (door callouts, desk dots, pins) and a 3 px paper halo. */
export interface LabelOpts { priority?: (roomId: string) => number; avoid?: readonly Rect[]; avoidPts?: readonly (readonly [number, number])[]; halo?: boolean }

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
  ctx.font = `11px ${FONT}`;
  const placed: Rect[] = [];
  const stopLabels: [string, number, number][] = [];
  for (const l of plan.vertical_links) for (const s of l.stops.filter((x) => x.level === levelId)) {
    const [x, y] = S(s.point[0], s.point[1]);
    ctx.strokeStyle = PLAN.stop; ctx.lineWidth = 1.5;
    if (l.type === 'elevator') { ctx.strokeRect(x - 5, y - 5, 10, 10); ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke(); }
    else { ctx.beginPath(); for (let k = -1; k <= 1; k++) { ctx.moveTo(x - 6, y + k * 3.5); ctx.lineTo(x + 6, y + k * 3.5); } ctx.stroke(); }
    placed.push([x - 6, y - 6, x + 6, y + 6]);
    if (o.labels) stopLabels.push([l.id, x, y]);
  }
  if (o.targets) {
    ctx.fillStyle = PLAN.target;
    for (const t of plan.targets.filter((x) => x.level === levelId)) { const [x, y] = S(t.point[0], t.point[1]); ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
  }
  if (o.labels) drawRoomLabels(ctx, v, plan, levelId, placed, stopLabels, { priority: o.labelPriority });
}

/** Room and stop labels alone, over everything drawn so far (R2F10a): call drawWalls with labels off first. */
export function drawPlanLabels(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: LabelOpts) {
  const placed: Rect[] = [...(o.avoid ?? [])], stops: [string, number, number][] = [];
  for (const l of plan.vertical_links) for (const s of l.stops.filter((x) => x.level === levelId)) {
    const [x, y] = toScreen(v, s.point[0], s.point[1]);
    placed.push([x - 6, y - 6, x + 6, y + 6]); stops.push([l.id, x, y]);
  }
  drawRoomLabels(ctx, v, plan, levelId, placed, stops, o);
}

// --- Room labels (P6 review round 1, A3 / V5) --------------------------------------------------------------------
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export type Rect = [number, number, number, number];
const hit = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Amenity and open-plan rooms get the large caps label; cellular and everything else the small one. */
const BIG_TAGS = new Set(['open-plan', 'cafe-kitchen', 'reception', 'meeting', 'wc', 'print-aux', 'amenity', 'parcel-room', 'workspace']);
const TAG_SHORT: Record<string, string> = {
  'cafe-kitchen': 'CAFÉ', reception: 'RECEP', meeting: 'MTG', wc: 'WC', 'print-aux': 'COPY', cellular: 'PO', 'open-plan': 'OPEN',
  stair: 'ST', other: '', amenity: 'AMEN', 'parcel-room': 'PARCEL', 'elevator-lobby': 'LOBBY',
};

/** Room code from its label or id: the trailing token like "NE1", "W2", "3" (parentheses ignored); '' if none. */
export function roomCode(label: string | undefined, id: string): string {
  const t = (label ?? '').replace(/\([^)]*\)/g, '').trim().split(/\s+/).pop() ?? '';
  if (/^[A-Z]{0,3}\d+[A-Z]?$/.test(t)) return t;
  const m = /-([a-z]{0,3}\d+[a-z]?)$/i.exec(id);
  return m ? m[1].toUpperCase() : '';
}

/** Label candidates, longest first: full name, short name ("PO-W1", "MTG", "WC-W"), room code. */
export function labelCandidates(r: { id: string; label?: string; tag: string }): string[] {
  const full = displayName(r); // the single display-name source (R3-FIX6c)
  const code = roomCode(r.label, r.id), base = TAG_SHORT[r.tag] ?? r.tag.slice(0, 4).toUpperCase();
  const sex = r.tag === 'wc' ? (/women/i.test(full) ? 'W' : /\bmen/i.test(full) ? 'M' : '') : '';
  const short = base ? [base, sex || code].filter(Boolean).join('-') : code;
  return [...new Set([full, short, code].filter(Boolean))];
}

function polyArea(p: readonly (readonly [number, number])[]) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }
function inPoly(p: readonly (readonly [number, number])[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
function edgeDist(p: readonly (readonly [number, number])[], x: number, y: number) {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const u = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0;
    d = Math.min(d, Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy));
  }
  return d;
}
const anchorCache = new WeakMap<object, [number, number]>();
/** Label anchor: the area centroid when it lies well inside the room, else a coarse pole of inaccessibility (the
 *  sampled interior point farthest from the walls). Cached per polygon. */
export function labelAnchor(poly: readonly (readonly [number, number])[]): [number, number] {
  const c = anchorCache.get(poly);
  if (c) return c;
  const A = polyArea(poly);
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], k = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
  let best: [number, number] = A ? [cx / (6 * A), cy / (6 * A)] : [poly[0][0], poly[0][1]];
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const need = 0.25 * Math.min(x1 - x0, y1 - y0);
  if (!inPoly(poly, best[0], best[1]) || edgeDist(poly, best[0], best[1]) < need) {
    let bd = inPoly(poly, best[0], best[1]) ? edgeDist(poly, best[0], best[1]) : -1;
    const N = 16;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
      if (!inPoly(poly, x, y)) continue;
      const d = edgeDist(poly, x, y);
      if (d > bd) { bd = d; best = [x, y]; }
    }
  }
  anchorCache.set(poly, best);
  return best;
}

/**
 * Room names: anchor at the area centroid / pole of inaccessibility; a hierarchy (amenity and open-plan 11 px caps,
 * other rooms 9 px, circulation unlabelled); each name must fit the room's screen box (text + 8 px, line height), else
 * the short name, else the room code, else nothing (hover names the room); a greedy collision pass in priority order
 * (rooms carrying a pin or a door callout first, then amenities, then by area); clipped to the plate outline. The tag
 * line is not drawn (hover / legend).
 */
/** Sampled interior point of a room farthest from its walls and from the given screen points (desk dots, pins), in
 *  world coordinates; null when no sample keeps 4 px from every point (R2F10a). */
function clearAnchor(poly: readonly (readonly [number, number])[], v: View, pts: readonly (readonly [number, number])[], need: number): [number, number] | null {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), N = 24;
  const sx0 = (x0 - v.ox) * v.scale, sx1 = (x1 - v.ox) * v.scale, sy0 = (v.oy - y1) * v.scale, sy1 = (v.oy - y0) * v.scale;
  const near = pts.filter((p) => p[0] >= sx0 - 40 && p[0] <= sx1 + 40 && p[1] >= sy0 - 40 && p[1] <= sy1 + 40);
  let best: [number, number] | null = null, bd = need;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
    if (!inPoly(poly, x, y)) continue;
    const sx = (x - v.ox) * v.scale, sy = (v.oy - y) * v.scale;
    let d = edgeDist(poly, x, y) * v.scale;
    for (const p of near) d = Math.min(d, Math.hypot(p[0] - sx, p[1] - sy) * 1.6);
    if (d > bd) { bd = d; best = [x, y]; }
  }
  return best;
}

function drawRoomLabels(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, placed: Rect[], stops: [string, number, number][], lo: LabelOpts = {}) {
  const priority = lo.priority, pts = lo.avoidPts ?? [];
  const rooms = plan.rooms.filter((r) => r.level === levelId);
  ctx.save();
  ctx.beginPath();
  for (const r of rooms) r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.clip('nonzero');
  const order = rooms.filter((r) => !r.is_circulation).map((r) => ({ r, big: BIG_TAGS.has(r.tag), area: Math.abs(polyArea(r.polygon)), pr: priority?.(r.id) ?? 0 }))
    .sort((a, b) => b.pr - a.pr || Number(b.big) - Number(a.big) || b.area - a.area);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const { r, big } of order) {
    const xs = r.polygon.map((p) => toScreen(v, p[0], p[1])[0]), ys = r.polygon.map((p) => toScreen(v, p[0], p[1])[1]);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const size = big ? 11 : 9, lh = size + 4;
    ctx.font = big ? `600 ${size}px ${FONT}` : `${size}px ${FONT}`;
    // Large open rooms with desk dots or pins: the clearest interior spot, else the usual anchor (R2F10a).
    const clear = pts.length && bw * bh > 120 * 80 ? clearAnchor(r.polygon, v, pts, 12) : null;
    const [ax, ay] = clear ?? labelAnchor(r.polygon), [x, y] = toScreen(v, ax, ay);
    for (const cand of labelCandidates(r)) {
      const text = big ? cand.toUpperCase() : cand, w = ctx.measureText(text).width + 8;
      if (w > bw || lh > bh) continue;
      const rect: Rect = [x - w / 2, y - lh / 2, x + w / 2, y + lh / 2];
      // The whole label box inside the room (an L-shaped room's bbox is not enough).
      const corner = (sx: number, sy: number) => inPoly(r.polygon, sx / v.scale + v.ox, v.oy - sy / v.scale);
      if (!(corner(rect[0], rect[1]) && corner(rect[2], rect[1]) && corner(rect[0], rect[3]) && corner(rect[2], rect[3]))) continue;
      if (placed.some((p) => hit(p, rect))) continue;
      if (pts.some((p) => p[0] > rect[0] - 3 && p[0] < rect[2] + 3 && p[1] > rect[1] - 3 && p[1] < rect[3] + 3)) continue;
      placed.push(rect);
      if (lo.halo) { ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(252,252,251,0.95)'; ctx.strokeText(text, x, y + 0.5); }
      ctx.fillStyle = PLAN.label; ctx.fillText(text, x, y + 0.5);
      break;
    }
  }
  // Vertical-link ids: only where they fit beside the stop symbol without hitting a room name or another id.
  ctx.font = `10px ${FONT}`; ctx.textAlign = 'left';
  for (const [id, x, y] of stops) {
    const w = ctx.measureText(id).width + 2, rect: Rect = [x + 7, y - 6, x + 7 + w, y + 6];
    if (placed.some((p) => hit(p, rect))) continue;
    placed.push(rect);
    if (lo.halo) { ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(252,252,251,0.95)'; ctx.strokeText(id, x + 8, y); }
    ctx.fillStyle = PLAN.stop; ctx.fillText(id, x + 8, y);
  }
  ctx.restore();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}
