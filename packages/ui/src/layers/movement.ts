// Animated flow layers (P6 legibility fix, owner 2026-10-19; P6 review rounds 1–2): directional flow lines, door arrows
// with counts, walker trails coloured by trip purpose, destination ribbons, and presence heat that builds up during the
// time-lapse. Drawn on the plan canvas at true scale (positions); line widths encode measured volume in screen px on one
// square-root scale per view (round 2, R2F4: 1.5–10 px, the legend draws the same function). Direction reads in a still
// image from a filled chevron at the downstream end of every line; dashes also move in the direction of travel at a
// constant 1.34 m/s of plan (A), phase-locked to world position so they line up across cells: the motion shows
// direction only — volume is the width, never the dash speed; with moving dashes off the lines are solid. Shared by the
// 2D plan, the 3D floor overlay and the A/B panels.
import { PURPOSES, PURPOSE_LABEL, SECTORS, frameAt, trailsAt, type Plan, type Pt, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { FlowLevelView, FlowView, RibbonView } from '../app/flow/model';
import type { PresenceGrid } from '@behavior-sim/sim-core';
import { statOf, type Stat } from '../app/design/stats';
import { fmt } from '../charts/format';
import { displayName } from '../app/names';
import { FLOW_INK, FLOW_LINE, INK, PURPOSE_COLOUR, RAMP, rampAt } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { paintCells } from './grid';
import type { Hit } from './design';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
/** Hover / click hits of the last drawMovement call (door callouts shown or hidden); read by the plan renderer. */
export const movementHits: Hit[] = [];
/** Rooms whose doors carry a callout in the last drawMovement call (room labels place these first, R2F10a). */
export const calloutRooms = new Set<string>();
/** Callout boxes of the last drawMovement call (room labels avoid them, R2F10a). */
export const calloutRects: [number, number, number, number][] = [];
/** Dash speed on the plan (A): mean free walking speed, constant. */
export const DASH_MPS = 1.34;
/** Line and door-arrow widths in screen px (R2F4): thinnest drawn line and the scale top. */
export const LINE_MIN_PX = 1.5;
export const LINE_MAX_PX = 10;
/** Width [px] of a line carrying the share u of the scale top: square root, so half the top reads clearly wider than a
 *  quarter. One function for the plan and the legend samples. */
export const lineWidthPx = (u: number) => LINE_MIN_PX + (LINE_MAX_PX - LINE_MIN_PX) * Math.sqrt(Math.max(0, Math.min(1, u)));
/** Line opacity (R2F4: ≥ 0.6, darker = more). */
export const lineAlpha = (u: number) => Math.round((0.6 + 0.4 * Math.sqrt(Math.max(0, Math.min(1, u)))) * 10) / 10;
/** Widest ribbon at the scale top (m). */
export const RIBBON_MAX_M = 1.2;
/** Lines, arrows and ribbons under this share of the scale top are not drawn in the peak-hour and whole-day views
 *  (stated in the legend); MIN_SHARE_ALL with the "all" toggle and in the time-lapse ("so far"). */
export const MIN_SHARE = 0.10;
export const MIN_SHARE_ALL = 0.03;
/** Inside workspace rooms (open plan, private offices) only cells above this share of the top are drawn, so corridors
 *  carry the figure and not one spoke per desk aisle (R2F4). */
export const WORKSPACE_SHARE = 0.25;
export const WORKSPACE_TAGS = new Set(['open-plan', 'cellular']);
/** Openings wider than this are open edges (no door, no p/min/m). */
export const OPEN_EDGE_M = 3;
export const TRAIL_S = 20;
/** Door callouts per 200 × 200 px region of the canvas (the busiest; the rest on hover). */
export const DOOR_LABELS_PER_REGION = 4;

export interface MovementShow { lines: boolean; doors: boolean; ribbons: boolean; trails: boolean; heat: boolean; /** Draw down to MIN_SHARE_ALL in every window. */ all?: boolean }
/** Flow opens on the 5-seed peak map with its window badge, not a seed-1 clock (R2F3a). */
export const DEFAULT_SHOW: MovementShow = { lines: true, doors: true, ribbons: false, trails: false, heat: false, all: false };

export interface MovementOverlay {
  on: boolean;
  show: MovementShow;
  view: FlowView | null;
  /** Ribbons come from this view (the whole day: trips/day; "so far" in the time-lapse); default `view`. */
  ribbonView?: FlowView | null;
  /** Scale tops (a comparison passes the max of both options). */
  scale: { flowMax: number; ribbonMax: number };
  /** Clock time (sim s) for trails and people; NaN = none. */
  t: number;
  /** Wall seconds since the animation started (dash phase); 0 = still. */
  phase: number;
  /** Moving dashes on; false = solid lines (R2F4). Default true. */
  dashes?: boolean;
  store: TrajectoryStore | null;
  presence?: { grid: PresenceGrid; ps: ArrayLike<number> }[];
  presenceMax?: number;
  /** Labels on the busiest doors (count; 0 = none). */
  doorLabels: number;
  /** Draw people as flat marks (heads, staying dots); false in 3D, where people are figures. */
  peopleMarks?: boolean;
  /** Text stamped top-right on the canvas (video recording, where the DOM clock is not captured): the clock when
   *  `stampBig` (time-lapse / trails), else a 12 px window badge. */
  stamp?: string;
  stampBig?: boolean;
  /** Trail length [sim s] (TRAIL_S, or ≈ 1.5 s of wall time at ≥ 60× time-lapse). */
  trailS?: number;
  /** Crossfade (R2F3d): the previous view's lines and door arrows at alpha 1 − `fade`, this view's at `fade`. */
  prev?: FlowView | null;
  fade?: number;
  /** Line-width multiplier (3D: keeps the thinnest line at least 2 screen px, R2F9c). Default 1. */
  widthK?: number;
  /** Large scale stamp bottom-right (single-plan Flow, R2F6f): "thickest = 22 people/h". */
  scaleStamp?: string[];
}

export const EMPTY_MOVEMENT: MovementOverlay = { on: false, show: DEFAULT_SHOW, view: null, scale: { flowMax: 0, ribbonMax: 0 }, t: NaN, phase: 0, store: null, doorLabels: 6 };

/** Share of the scale top under which nothing is drawn in this view. */
export const minShareOf = (view: FlowView | null, show: MovementShow) => (show.all || view?.window === 'clock' ? MIN_SHARE_ALL : MIN_SHARE);

// ---------------------------------------------------------------------------------------------------------------

type Rect = [number, number, number, number];
let placed: Rect[] = [];
const overlaps = (r: Rect) => placed.some(([a, b, c, d]) => r[0] < c && r[2] > a && r[1] < d && r[3] > b);
function boxSize(ctx: CanvasRenderingContext2D, lines: string[]) {
  const w = Math.max(...lines.map((l, i) => { ctx.font = `${i === 0 ? 600 : 400} 11px ${FONT}`; return ctx.measureText(l).width; })) + 10;
  return { w, h: 14 * lines.length + 4 };
}
function drawBox(ctx: CanvasRenderingContext2D, box: Rect, lines: string[], accent?: string, anchor?: [number, number], plate = 0.94) {
  const [x, y, x1, y1] = box, w = x1 - x, h = y1 - y;
  if (anchor) {
    const ex = Math.max(x, Math.min(x1, anchor[0])), ey = Math.max(y, Math.min(y1, anchor[1]));
    if (Math.hypot(ex - anchor[0], ey - anchor[1]) > 6) { ctx.strokeStyle = INK.secondary; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(anchor[0], anchor[1]); ctx.stroke(); }
  }
  ctx.fillStyle = `rgba(255,255,255,${plate})`; ctx.strokeStyle = accent ?? INK.axis; ctx.lineWidth = 1;
  ctx.fillRect(x, y, w, h); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  lines.forEach((l, i) => { ctx.font = `${i === 0 ? 600 : 400} 11px ${FONT}`; ctx.fillStyle = i === 0 ? INK.primary : INK.secondary; ctx.fillText(l, x + 5, y + 13 + 14 * i); });
}
/** A callout box placed below its preferred spot until it overlaps nothing; a 1 px leader to the anchor when it moved
 *  more than 12 px. Returns the box. */
function label(ctx: CanvasRenderingContext2D, x: number, y0: number, lines: string[], accent?: string, anchor?: [number, number]): Rect | null {
  const { w, h } = boxSize(ctx, lines);
  let y = y0;
  for (let k = 0; k < 40 && overlaps([x, y, x + w, y + h]); k++) y += 8;
  const box: Rect = [x, y, x + w, y + h];
  placed.push(box);
  drawBox(ctx, box, lines, accent, anchor && Math.abs(y - y0) > 12 ? anchor : undefined);
  return box;
}

/** Callout placement (R2F10c): 8 candidate spots around the anchor; the first that stays on the canvas and overlaps no
 *  label, arrow or other callout wins; else the margin column (right edge, stacked) with a leader. */
export function placeCallout(anchor: readonly [number, number], w: number, h: number, W: number, H: number, taken: readonly Rect[], margin: { y: number }): { box: Rect; leader: boolean } {
  const [x, y] = anchor, d = 12;
  const cands: [number, number][] = [
    [x + d, y - h - 4], [x + d, y + 4], [x - d - w, y - h - 4], [x - d - w, y + 4],
    [x - w / 2, y - d - h], [x - w / 2, y + d], [x + d + 4, y - h / 2], [x - d - 4 - w, y - h / 2],
  ];
  const free = (r: Rect) => r[0] >= 2 && r[1] >= 2 && r[2] <= W - 2 && r[3] <= H - 2 && !taken.some(([a, b, c, e]) => r[0] < c && r[2] > a && r[1] < e && r[3] > b);
  for (const [cx, cy] of cands) { const r: Rect = [cx, cy, cx + w, cy + h]; if (free(r)) return { box: r, leader: false }; }
  const mx = W - w - 6;
  let my = margin.y;
  while (my + h < H - 40 && !free([mx, my, mx + w, my + h])) my += 6;
  margin.y = my + h + 6;
  return { box: [mx, my, mx + w, my + h], leader: true };
}

/** Door crossings unit of a view. A whole-day view drawn per hour (the controller divides by the run's hours, R2F3d)
 *  reads "crossings/h (day mean)". */
export const crossingsUnit = (v: FlowView) => (v.per === 'hour' ? (v.window === 'day' ? 'crossings/h (day mean)' : 'crossings/h') : v.per === 'day' ? 'crossings/day' : 'crossings so far');
/** "84 ± 6" (N seeds), "84" (one seed / exact count). */
export const fmtCount = (s: Stat) => (Number.isFinite(s.ci) && s.n > 1 ? `${fmt(s.mean, 0)} ± ${fmt(s.ci, 0)}` : fmt(s.mean, 0));

function dashFor(ctx: CanvasRenderingContext2D, periodPx: number, phase: number, scale: number, worldPx = 0, on = true) {
  if (!on) { ctx.setLineDash([]); return; }
  ctx.setLineDash([periodPx * 0.62, periodPx * 0.38]);
  ctx.lineDashOffset = (((worldPx - phase * DASH_MPS * scale) % periodPx) + periodPx) % periodPx;
}

/** Filled chevron with its tip at (x, y), pointing along the unit screen vector (dx, dy). Adds to the current path. */
function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, len: number, half: number) {
  const bx = x - dx * len, by = y - dy * len, nx = -dy, ny = dx;
  ctx.moveTo(x, y); ctx.lineTo(bx + nx * half, by + ny * half); ctx.lineTo(bx + dx * len * 0.35, by + dy * len * 0.35); ctx.lineTo(bx - nx * half, by - ny * half); ctx.closePath();
}

// ---------------------------------------------------------------------------------------------------------------

/** Presence heat (person-hours per m² so far), fixed scale = whole-day 98th percentile, true 1 m cells. Alpha capped at
 *  0.35 while flow lines are on, so the lines stay the figure (P6 review round 1, V9). */
export function drawPresence(ctx: CanvasRenderingContext2D, v: View, levelId: string, ov: MovementOverlay) {
  const g = ov.presence?.find((p) => p.grid.level === levelId), max = ov.presenceMax ?? 0;
  if (!g || !(max > 0)) return;
  const G = g.grid;
  paintCells(ctx, v, { x0: G.x0, y0: G.y0, cell: G.cell_m, cols: G.cols, rows: G.rows }, (i) => (g.ps[i] > 0 ? rampAt(RAMP.blue, Math.sqrt(Math.min(1, g.ps[i] / max))) : null), ov.show.lines ? 0.35 : 0.7, false);
}

// --- Flow line geometry, cached per level view (whole-run heading / position sums do not change with the window) ----
function inPoly(p: readonly Pt[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
/** Per cell × sector: [cx, cy, ux, uy, t0, t1, workspace] — the line c + t·u, t ∈ [t0, t1], clipped to its 2 m cell and
 *  to the room its mean point lies in (so no stroke crosses a wall); workspace = 1 when that room is a workspace; NaN in
 *  cx = not drawable. */
const GEO = 7;
const geoCache = new WeakMap<Float32Array, Float32Array>();
function lineGeometry(plan: Plan, L: FlowLevelView): Float32Array {
  let g = geoCache.get(L.dir);
  if (g) return g;
  const C = L.cell, n = L.cols * L.rows * SECTORS, rooms = plan.rooms.filter((r) => r.level === L.id);
  g = new Float32Array(n * GEO).fill(NaN);
  for (let j = 0; j < n; j++) {
    const cell = Math.floor(j / SECTORS), k = j % SECTORS, col = cell % L.cols, row = (cell - col) / L.cols;
    const tot = L.tot[j];
    const cx = tot > 0 ? L.pos[j * 2] / tot : L.x0 + (col + 0.5) * C, cy = tot > 0 ? L.pos[j * 2 + 1] / tot : L.y0 + (row + 0.5) * C;
    let ux = L.dir[j * 2], uy = L.dir[j * 2 + 1];
    const len = Math.hypot(ux, uy);
    if (len > 1e-9) { ux /= len; uy /= len; } else { ux = Math.cos((k * Math.PI) / 4); uy = Math.sin((k * Math.PI) / 4); }
    // Slab clip to the cell.
    const x0 = L.x0 + col * C, y0 = L.y0 + row * C;
    let t0 = -C, t1 = C;
    for (const [c, u, lo, hi] of [[cx, ux, x0, x0 + C], [cy, uy, y0, y0 + C]] as const) {
      if (Math.abs(u) < 1e-9) { if (c < lo || c > hi) { t0 = 1; t1 = 0; } continue; }
      const a = (lo - c) / u, b = (hi - c) / u;
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    const room = rooms.find((r) => inPoly(r.polygon, cx, cy));
    if (!room || !(t1 > t0)) continue;
    // Clip to the room: the nearest wall crossing on each side of the mean point, 0.05 m short of it.
    const P = room.polygon;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], ex = q[0] - p[0], ey = q[1] - p[1], den = ux * ey - uy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const wx = p[0] - cx, wy = p[1] - cy, t = (wx * ey - wy * ex) / den, s = (wx * uy - wy * ux) / den;
      if (s < 0 || s > 1) continue;
      if (t > 0) t1 = Math.min(t1, t - 0.05); else t0 = Math.max(t0, t + 0.05);
    }
    if (t1 - t0 < 0.2) continue;
    g.set([cx, cy, ux, uy, t0, t1, WORKSPACE_TAGS.has(room.tag) ? 1 : 0], j * GEO);
  }
  geoCache.set(L.dir, g);
  return g;
}

/** Directional flow lines: one segment per cell and heading sector along the measured mean heading, keep-right offset,
 *  one saturated non-wall hue, width and alpha by volume, a chevron at the downstream end (P6 review round 1, V1 / A10;
 *  round 2, R2F4). Inside workspace rooms only cells above WORKSPACE_SHARE of the top. */
function drawLines(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, minShare: number, faint: boolean, dashes: boolean, fade = 1, wk = 1) {
  const L = view.levels.find((l) => l.id === levelId);
  if (!L || !(max > 0) || fade <= 0) return;
  const geo = lineGeometry(plan, L), C = L.cell, cellPx = C * v.scale;
  const groups = new Map<string, number[]>();
  for (let j = 0; j < L.cols * L.rows * SECTORS; j++) {
    const n = L.counts[j];
    if (!(n >= minShare * max) || n <= 0 || Number.isNaN(geo[j * GEO])) continue;
    if (geo[j * GEO + 6] === 1 && n < WORKSPACE_SHARE * max) continue;
    const [cx, cy, ux, uy, t0, t1] = geo.subarray(j * GEO, j * GEO + 6);
    const u = n / max, wPx = lineWidthPx(u) * wk, wM = wPx / v.scale;
    const off = wM / 2 + 0.04, ox = uy * off, oy = -ux * off; // right of travel
    const ax = cx + ux * t0 + ox, ay = cy + uy * t0 + oy, bx = cx + ux * t1 + ox, by = cy + uy * t1 + oy;
    const [sa, sb] = toScreen(v, ax, ay), [ea, eb] = toScreen(v, bx, by);
    const period = Math.max(6, wPx > cellPx / 6 ? cellPx : cellPx / 2);
    // Dash phase from the world position along the heading (lines up across cells), quantised to 1/8 period for batching.
    const ob = Math.round((((((ax * ux + ay * uy) * v.scale) % period) + period) % period) / period * 8) % 8;
    const alpha = faint ? 0.6 : lineAlpha(u);
    const key = `${alpha}:${Math.round(wPx * 2) / 2}:${Math.round(period)}:${ob}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(sa, sb, ea, eb);
  }
  ctx.save(); ctx.lineCap = 'butt'; ctx.strokeStyle = FLOW_LINE; ctx.fillStyle = FLOW_LINE;
  for (const [key, pts] of [...groups.entries()].sort((a, b) => parseFloat(a[0].split(':')[1]) - parseFloat(b[0].split(':')[1]))) {
    const [alpha, w, period, ob] = key.split(':').map(Number);
    ctx.globalAlpha = alpha * fade;
    dashFor(ctx, period, phase, v.scale, (ob / 8) * period, dashes);
    ctx.lineWidth = w;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 4) { ctx.moveTo(pts[i], pts[i + 1]); ctx.lineTo(pts[i + 2], pts[i + 3]); }
    ctx.stroke();
    // Chevrons (static: they carry the direction in a PNG).
    ctx.setLineDash([]);
    const half = Math.max(2.5, 0.6 * w), len = Math.max(5, 1.2 * w);
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 4) {
      const dx = pts[i + 2] - pts[i], dy = pts[i + 3] - pts[i + 1], l = Math.hypot(dx, dy);
      if (l < len) continue;
      chevron(ctx, pts[i + 2], pts[i + 3], dx / l, dy / l, len, half);
    }
    ctx.fill();
  }
  ctx.restore();
}

interface DoorGeom { id: string; m: Pt; nb: Pt; t: Pt; name: string; namedIsB: boolean; /** "D-07" (order on its level). */ code: string; width: number; /** Side of the named room the door is on (plan frame). */ side: string; /** The named room. */ roomId: string; /** Wider than OPEN_EDGE_M: an open edge, not a door. */ open: boolean }
const doorCache = new WeakMap<Plan, Map<string, DoorGeom>>();
/** Door midpoint, unit normal pointing into room b (rooms[1]), the display name of its non-circulation side, a short
 *  code ("D-07", "E-03" for an open edge wider than 3 m), the clear width and the side of the named room it opens from
 *  (plan frame +x / −x / +y / −y; north is not in contract 1). */
export function doorGeom(plan: Plan): Map<string, DoorGeom> {
  let c = doorCache.get(plan);
  if (c) return c;
  c = new Map();
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const perLevel = new Map<string, number>();
  for (const d of plan.doors) {
    const [a, b] = d.segment, m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let nb: Pt = [-t[1], t[0]];
    const rb = rooms.get(d.rooms[1]);
    if (rb && !inPoly(rb.polygon, m[0] + nb[0] * 0.3, m[1] + nb[1] * 0.3)) nb = [-nb[0], -nb[1]];
    const ra = rooms.get(d.rooms[0]);
    const pickB = !!rb && (!rb.is_circulation || !!ra?.is_circulation);
    const named = pickB ? rb : ra;
    let side = '';
    if (named) {
      const xs = named.polygon.map((p) => p[0]), ys = named.polygon.map((p) => p[1]);
      const dx = (m[0] - (Math.min(...xs) + Math.max(...xs)) / 2) / (Math.max(...xs) - Math.min(...xs) || 1), dy = (m[1] - (Math.min(...ys) + Math.max(...ys)) / 2) / (Math.max(...ys) - Math.min(...ys) || 1);
      side = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? '+x side' : '−x side') : dy >= 0 ? '+y side' : '−y side';
    }
    const open = len > OPEN_EDGE_M;
    const k = (perLevel.get(d.level) ?? 0) + 1; perLevel.set(d.level, k);
    c.set(d.id, { id: d.id, m, nb, t, name: displayName(named, d.id), namedIsB: pickB, code: `${open ? 'E' : 'D'}-${String(k).padStart(2, '0')}`, width: len, side, roomId: named?.id ?? '', open });
  }
  doorCache.set(plan, c);
  return c;
}

/** Popover / callout lines of one door in a view (R2F10d plain words): "D-07 · Women's Room door · 0.84 m",
 *  "into Women's Room 12 ± 2 · out 11 ± 2 crossings/h", "0.4 p/min/m"; an open edge has no p/min/m. */
export function doorLines(g: DoorGeom, view: FlowView, inn: Stat, out: Stat): string[] {
  const unit = crossingsUnit(view);
  const head = g.open ? `${g.code} · open edge of ${g.name} · ${fmt(g.width, 1)} m` : `${g.code} · ${g.name} door · ${fmt(g.width, 2)} m clear`;
  const pm = !g.open && view.per === 'hour' && g.width > 0 ? `${fmt((inn.mean + out.mean) / 60 / g.width, 1)} p/min/m of clear width` : '';
  return [head, `into ${g.name} ${fmtCount(inn)} · out ${fmtCount(out)} ${unit}`, ...(pm ? [pm] : [])];
}

interface Callout { lines: string[]; x: number; y: number; roomId: string }

/** Door arrows: one in-arrow and one out-arrow per door (into / out of the named room), 0.4 m either side of the door
 *  centre, width by count on the line scale, in flow ink at 60 % (never wall ink, R2F4). Returns the callouts of the
 *  busiest drawn doors (at most `labels`, DOOR_LABELS_PER_REGION per 200 × 200 px); every door with crossings is a hit. */
function drawDoors(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, labels: number, minShare: number, faint: boolean, dashes: boolean, fade = 1, hits = true, wk = 1): Callout[] {
  if (!(max > 0) || fade <= 0) return [];
  const geo = doorGeom(plan), onLevel = plan.doors.filter((d) => d.level === levelId && view.doors.has(d.id));
  ctx.save(); ctx.lineCap = 'butt'; ctx.globalAlpha = (faint ? 0.4 : 0.6) * fade;
  const arrow = (from: Pt, to: Pt, wPx: number, colour: string) => {
    const [ax, ay] = toScreen(v, from[0], from[1]), [bx, by] = toScreen(v, to[0], to[1]);
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, head = Math.max(5, wPx * 1.6);
    ctx.strokeStyle = colour; ctx.lineWidth = wPx;
    dashFor(ctx, Math.max(6, l / 2), phase, v.scale, 0, dashes);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx - ux * head * 0.8, by - uy * head * 0.8); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colour; ctx.beginPath(); chevron(ctx, bx, by, ux, uy, head, head * 0.6); ctx.fill();
    const pad = Math.max(wPx, head) / 2 + 1;
    placed.push([Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad]);
  };
  for (const d of onLevel) {
    const g = geo.get(d.id)!, f = view.doors.get(d.id)!;
    // in = into the named room, out = out of it; each on its own side of the door centre.
    const inDir = g.namedIsB ? 1 : -1;
    for (const [which, n] of [['in', (g.namedIsB ? f.ab : f.ba).mean], ['out', (g.namedIsB ? f.ba : f.ab).mean]] as const) {
      if (!(n >= minShare * max) || n <= 0) continue;
      const s = which === 'in' ? inDir : -inDir, nx = g.nb[0] * s, ny = g.nb[1] * s; // direction of travel
      const u = n / max, wPx = lineWidthPx(u) * wk;
      const o = (which === 'in' ? 1 : -1) * Math.min(0.4, g.width / 2), ox = g.t[0] * o, oy = g.t[1] * o, L = 0.9;
      const ci = Math.min(3, 1 + Math.floor(Math.sqrt(u) * 3));
      arrow([g.m[0] - nx * L + ox, g.m[1] - ny * L + oy], [g.m[0] + nx * L + ox, g.m[1] + ny * L + oy], wPx, FLOW_INK[ci]);
    }
  }
  ctx.restore();
  if (!hits) return [];
  const perRegion = new Map<string, number>();
  const ranked = onLevel.map((d) => ({ d, f: view.doors.get(d.id)! })).filter(({ f }) => f.ab.mean + f.ba.mean > 0).sort((a, b) => (b.f.ab.mean + b.f.ba.mean) - (a.f.ab.mean + a.f.ba.mean));
  const out: Callout[] = [];
  for (const { d, f } of ranked) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, outS = g.namedIsB ? f.ba : f.ab;
    const [x, y] = toScreen(v, g.m[0], g.m[1]);
    const lines = doorLines(g, view, inn, outS);
    const key = `${Math.floor(x / 200)}:${Math.floor(y / 200)}`, n = perRegion.get(key) ?? 0;
    const drawn = Math.max(inn.mean, outS.mean) >= minShare * max;
    if (drawn && out.length < labels && n < DOOR_LABELS_PER_REGION) { perRegion.set(key, n + 1); out.push({ lines, x, y, roomId: g.roomId }); }
    movementHits.push({ x, y, r: 10, text: lines.join(' · '), kind: 'door', lines });
  }
  return out;
}

/** Callouts on a 92 % white plate, above the trails (R2F10c). */
function drawCallouts(ctx: CanvasRenderingContext2D, cs: Callout[]) {
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1), margin = { y: 40 };
  for (const c of cs) {
    const { w, h } = boxSize(ctx, c.lines);
    const { box, leader } = placeCallout([c.x, c.y], w, h, W, H, placed, margin);
    placed.push(box); calloutRects.push(box); calloutRooms.add(c.roomId);
    drawBox(ctx, box, c.lines, INK.secondary, leader ? [c.x, c.y] : undefined, 0.92);
    // Hit on the box as well as the door.
    movementHits.push({ x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, r: Math.max(10, (box[3] - box[1]) / 2), text: c.lines.join(' · '), kind: 'door', lines: c.lines });
  }
}

/** Destination ribbons: zone → destination, width = trips, bundled towards each destination, dashes run to it. */
function drawRibbons(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, minShare: number, dashes: boolean) {
  const rs = view.ribbons.filter((r) => r.level === levelId && r.trips >= minShare * max && r.trips > 0);
  if (!rs.length || !(max > 0)) return;
  const byDest = new Map<string, RibbonView[]>();
  for (const r of rs) { const k = `${r.dest}@${r.via}`; (byDest.get(k) ?? byDest.set(k, []).get(k)!).push(r); }
  const curves: { r: RibbonView; p: number[]; w: number }[] = [];
  for (const group of byDest.values()) {
    const to = group[0].to, mx = group.reduce((s, r) => s + r.from[0], 0) / group.length, my = group.reduce((s, r) => s + r.from[1], 0) / group.length;
    const hub: Pt = [to[0] + 0.4 * (mx - to[0]), to[1] + 0.4 * (my - to[1])];
    for (const r of group) {
      const mid: Pt = [(r.from[0] + r.to[0]) / 2, (r.from[1] + r.to[1]) / 2], cp: Pt = [mid[0] + 0.6 * (hub[0] - mid[0]), mid[1] + 0.6 * (hub[1] - mid[1])];
      const [a, b] = toScreen(v, r.from[0], r.from[1]), [c, d] = toScreen(v, cp[0], cp[1]), [e, f] = toScreen(v, r.to[0], r.to[1]);
      curves.push({ r, p: [a, b, c, d, e, f], w: Math.max(1, (r.trips / max) * RIBBON_MAX_M * v.scale) });
    }
  }
  curves.sort((a, b) => b.w - a.w);
  ctx.save(); ctx.lineCap = 'round';
  for (const { r, p, w } of curves) {
    ctx.globalAlpha = 0.55; ctx.strokeStyle = PURPOSE_COLOUR[r.purpose]; ctx.lineWidth = w; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[2], p[3], p[4], p[5]); ctx.stroke();
  }
  ctx.lineCap = 'butt'; ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  const period = Math.max(10, 1.5 * v.scale);
  for (const { p, w } of curves) {
    if (w < 3 || !dashes) continue;
    ctx.lineWidth = Math.max(1, w * 0.3); dashFor(ctx, period, phase, v.scale);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[2], p[3], p[4], p[5]); ctx.stroke();
  }
  ctx.restore();
  // Zone origins and destination totals.
  const zones = new Map<string, Pt>();
  for (const r of rs) zones.set(r.zone, r.from);
  ctx.save();
  for (const p of zones.values()) { const [x, y] = toScreen(v, p[0], p[1]); ctx.beginPath(); ctx.arc(x, y, Math.max(3, 0.35 * v.scale), 0, 2 * Math.PI); ctx.fillStyle = '#fcfcfb'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK.secondary; ctx.stroke(); }
  ctx.restore();
  const unit = view.per === 'hour' ? 'trips/h' : view.per === 'day' ? 'trips/day' : 'trips so far';
  const names = new Map(plan.rooms.map((r) => [r.id, displayName(r)]));
  const dests = [...byDest.entries()].map(([k, g]) => {
    const n = g[0].v.length, per = Array.from({ length: n }, (_, i) => g.reduce((s, r) => s + (r.v[i] ?? 0), 0));
    return { k, g, s: n > 1 ? statOf(per) : { n: 1, mean: per[0] ?? 0, sd: 0, ci: NaN, exact: false } };
  }).sort((a, b) => b.s.mean - a.s.mean);
  for (const { g, s } of dests.slice(0, 6)) {
    const r = g[0], [x, y] = toScreen(v, r.to[0], r.to[1]);
    ctx.beginPath(); ctx.arc(x, y, Math.max(3, 0.3 * v.scale), 0, 2 * Math.PI); ctx.fillStyle = PURPOSE_COLOUR[r.purpose]; ctx.fill();
    const where = r.dest === 'leave' ? `leave via ${names.get(r.via) ?? r.via}` : `${names.get(r.dest) ?? r.dest}${r.crossLevel ? ` (${r.destLevel}, via ${names.get(r.via) ?? r.via})` : ''}`;
    label(ctx, x + 8, y + 6, [where, `${fmtCount(s)} ${unit} from desks`], PURPOSE_COLOUR[r.purpose], [x, y]);
  }
}

/** Walker trails (fading, ease-out) and heads coloured by purpose, each on a 1.5 px white halo; people staying shown as
 *  small grey dots. Trail width max(2.5 px, 0.22 m), head radius max(4 px, 0.3 m) (P6 review round 1, V8). */
function drawTrails(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number, marks: boolean, span = TRAIL_S) {
  const f = frameAt(store, t), M = store.max_actors;
  ctx.save();
  if (marks) {
    const rd = Math.max(1.6, 0.18 * v.scale);
    ctx.fillStyle = '#a8a69f';
    ctx.beginPath();
    for (let i = 0; i < M; i++) {
      const o = 2 + 6 * i, st = f[o + 5];
      if (Number.isNaN(f[o]) || f[o + 2] !== levelIndex || !(st === 6 || st === 7)) continue;
      const [x, y] = toScreen(v, f[o], f[o + 1]);
      ctx.moveTo(x + rd, y); ctx.arc(x, y, rd, 0, 2 * Math.PI);
    }
    ctx.fill();
  }
  const trails = trailsAt(store, t, span).filter((tr) => tr.lv === levelIndex);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const w = Math.max(2.5, 0.22 * v.scale);
  for (const pass of ['halo', 'ink'] as const) for (const tr of trails) {
    ctx.strokeStyle = pass === 'halo' ? '#ffffff' : PURPOSE_COLOUR[tr.purpose] ?? INK.muted; ctx.lineWidth = pass === 'halo' ? w + 3 : w;
    for (let i = 3; i < tr.pts.length; i += 3) {
      const u = Math.min(1, tr.pts[i + 2] / span);
      ctx.globalAlpha = Math.max(0.04, (1 - u) * (1 - u)) * (pass === 'halo' ? 0.8 : 0.95);
      const [ax, ay] = toScreen(v, tr.pts[i - 3], tr.pts[i - 2]), [bx, by] = toScreen(v, tr.pts[i], tr.pts[i + 1]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  const rh = Math.max(4, 0.3 * v.scale);
  for (let i = 0; i < M && marks; i++) {
    const o = 2 + 6 * i, st = f[o + 5];
    if (Number.isNaN(f[o]) || f[o + 2] !== levelIndex || !(st >= 1 && st <= 5)) continue;
    const tr = trails.find((x) => x.id === i);
    const [x, y] = toScreen(v, f[o], f[o + 1]);
    ctx.beginPath(); ctx.arc(x, y, rh + 1.5, 0, 2 * Math.PI); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, rh, 0, 2 * Math.PI);
    ctx.fillStyle = PURPOSE_COLOUR[tr?.purpose ?? 0]; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  }
  ctx.restore();
}

/** Trails only (no heads / staying dots): the Replay tab, where the actor layer draws the people. */
export function drawTrailsLayer(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number) { drawTrails(ctx, v, store, levelIndex, t, false); }

/** Everything above the walls (presence heat is drawn under them by the renderer). */
export function drawMovement(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelIndex: number, ov: MovementOverlay) {
  placed = []; movementHits.length = 0; calloutRects.length = 0; calloutRooms.clear();
  const lvl = plan.levels[levelIndex];
  if (!ov.on || !lvl) return;
  const S = ov.show, view = ov.view, ms = minShareOf(view, S), dashes = ov.dashes !== false;
  // Trails lead when on: lines and door arrows step back.
  const trailsOn = !!ov.store && S.trails && Number.isFinite(ov.t);
  const rv = ov.ribbonView ?? view;
  if (rv && S.ribbons) drawRibbons(ctx, v, plan, rv, lvl.id, ov.scale.ribbonMax, ov.phase, ms, dashes);
  const fade = ov.prev ? Math.max(0, Math.min(1, ov.fade ?? 1)) : 1;
  if (ov.prev && fade < 1) {
    if (S.lines) drawLines(ctx, v, plan, ov.prev, lvl.id, ov.scale.flowMax, ov.phase, minShareOf(ov.prev, S), trailsOn, dashes, 1 - fade);
    if (S.doors) drawDoors(ctx, v, plan, ov.prev, lvl.id, ov.scale.flowMax, ov.phase, 0, minShareOf(ov.prev, S), trailsOn, dashes, 1 - fade, false);
  }
  const wk = ov.widthK ?? 1;
  if (view && S.lines) drawLines(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, ms, trailsOn, dashes, fade, wk);
  const callouts = view && S.doors ? drawDoors(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, ov.doorLabels, ms, trailsOn, dashes, fade, true, wk) : [];
  if (trailsOn) drawTrails(ctx, v, ov.store!, levelIndex, ov.t, ov.peopleMarks !== false, ov.trailS ?? TRAIL_S);
  drawCallouts(ctx, callouts);
  const w = ctx.canvas.width / (ctx.getTransform().a || 1), h = ctx.canvas.height / (ctx.getTransform().d || 1);
  if (ov.scaleStamp?.length && ov.peopleMarks !== false) {
    ctx.save(); ctx.textAlign = 'right';
    const lines = ov.scaleStamp;
    ctx.font = `600 16px ${FONT}`;
    const tw = Math.max(...lines.map((l, i) => { ctx.font = i ? `11px ${FONT}` : `600 16px ${FONT}`; return ctx.measureText(l).width; })) + 16, th = 22 + 14 * (lines.length - 1) + 8;
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(w - 8 - tw, h - 8 - th, tw, th);
    ctx.strokeStyle = INK.axis; ctx.lineWidth = 1; ctx.strokeRect(w - 8 - tw + 0.5, h - 8 - th + 0.5, tw - 1, th - 1);
    lines.forEach((l, i) => { ctx.font = i ? `11px ${FONT}` : `600 16px ${FONT}`; ctx.fillStyle = i ? INK.secondary : INK.primary; ctx.fillText(l, w - 16, h - 8 - th + 20 + 14 * i); });
    ctx.restore();
  }
  if (ov.stamp && ov.peopleMarks !== false) {
    ctx.save(); ctx.textAlign = 'right';
    if (ov.stampBig) {
      ctx.font = '600 30px ' + FONT;
      ctx.fillStyle = 'rgba(252,252,251,0.88)'; ctx.fillRect(w - 112, 8, 104, 40);
      ctx.fillStyle = INK.primary; ctx.fillText(ov.stamp, w - 14, 39);
    } else {
      ctx.font = '600 12px ' + FONT;
      const tw = ctx.measureText(ov.stamp).width + 12;
      ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fillRect(w - 8 - tw, 8, tw, 20);
      ctx.strokeStyle = INK.axis; ctx.strokeRect(w - 8 - tw + 0.5, 8.5, tw - 1, 19);
      ctx.fillStyle = INK.primary; ctx.fillText(ov.stamp, w - 14, 22);
    }
    ctx.restore();
  }
}

export const PURPOSE_KEYS = PURPOSES.slice(1).map((p, i) => ({ p, code: i + 1, label: PURPOSE_LABEL[p], colour: PURPOSE_COLOUR[i + 1] }));
