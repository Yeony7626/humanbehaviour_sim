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
  /** Large scale stamp bottom-right (single-plan Flow, R2F6f; two values since R3-FIX4a). */
  scaleStamp?: string[];
  /** Door callout set frozen for the time-lapse (R3-FIX4d); undefined = the busiest of the window. */
  calloutDoors?: string[];
  /** Absolute clip floor (A|B, R3-FIX10): lines and arrows under it are not drawn; undefined = the share rule. */
  floor?: number;
}

export const EMPTY_MOVEMENT: MovementOverlay = { on: false, show: DEFAULT_SHOW, view: null, scale: { flowMax: 0, ribbonMax: 0 }, t: NaN, phase: 0, store: null, doorLabels: 6 };

/** Share of the scale top under which nothing is drawn in this view. */
export const minShareOf = (view: FlowView | null, show: MovementShow) => (show.all || view?.window === 'clock' ? MIN_SHARE_ALL : MIN_SHARE);
/** Clip threshold of lines and door arrows: the absolute floor when one is set (A|B, R3-FIX10), else the share rule. */
export const clipOf = (ov: Pick<MovementOverlay, 'floor' | 'show' | 'scale'>, view: FlowView | null) => ov.floor ?? minShareOf(view, ov.show) * ov.scale.flowMax;
/** Links (cell × heading) of a view with people but under the clip, and their share of all link entries (A|B footer,
 *  R3-FIX10: "n links hidden (x % of crossings)"). */
export function hiddenLinks(view: FlowView | null, thr: number): { n: number; share: number } {
  if (!view) return { n: 0, share: 0 };
  let n = 0, hid = 0, all = 0;
  for (const L of view.levels) for (let i = 0; i < L.counts.length; i++) { const c = L.counts[i]; if (!(c > 0)) continue; all += c; if (c < thr) { n++; hid += c; } }
  return { n, share: all > 0 ? hid / all : 0 };
}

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

// --- Walls (R3-FIX9): room edges minus door openings, bucketed in 2 m cells, for chord tests of lines and trails ---
function inPoly(p: readonly Pt[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
export interface WallIndex { segs: number[]; x0: number; y0: number; cols: number; rows: number; cell: number; buckets: number[][]; stamp: Uint32Array; gen: number }
const wallCache = new WeakMap<Plan, Map<string, WallIndex>>();
/** Wall segments of a level: every room edge with the door and open-edge spans on it cut out (0.05 m slack). */
export function wallIndex(plan: Plan, level: string): WallIndex {
  const m = wallCache.get(plan) ?? wallCache.set(plan, new Map()).get(plan)!;
  let w = m.get(level);
  if (w) return w;
  const doors = plan.doors.filter((d) => d.level === level), segs: number[] = [];
  for (const r of plan.rooms.filter((x) => x.level === level)) {
    const P = r.polygon;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey);
      if (len < 1e-6) continue;
      const ux = ex / len, uy = ey / len, cut: [number, number][] = [];
      for (const d of doors) {
        const [p, q] = d.segment, mx = (p[0] + q[0]) / 2 - a[0], my = (p[1] + q[1]) / 2 - a[1];
        if (Math.abs(mx * uy - my * ux) > 0.2) continue; // not on this edge's line
        const t0 = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy, t1 = (q[0] - a[0]) * ux + (q[1] - a[1]) * uy;
        const lo = Math.min(t0, t1) - 0.05, hi = Math.max(t0, t1) + 0.05;
        if (hi < 0 || lo > len) continue;
        cut.push([lo, hi]);
      }
      cut.sort((x, y) => x[0] - y[0]);
      let t = 0;
      for (const [lo, hi] of [...cut, [len, len] as [number, number]]) {
        if (lo > t + 1e-3) segs.push(a[0] + ux * t, a[1] + uy * t, a[0] + ux * Math.min(lo, len), a[1] + uy * Math.min(lo, len));
        t = Math.max(t, hi);
      }
    }
  }
  const xs = plan.rooms.filter((x) => x.level === level).flatMap((r) => r.polygon.map((q) => q[0])), ys = plan.rooms.filter((x) => x.level === level).flatMap((r) => r.polygon.map((q) => q[1]));
  const cell = 2, x0 = Math.min(...xs, 0) - 1, y0 = Math.min(...ys, 0) - 1, cols = Math.max(1, Math.ceil((Math.max(...xs, 1) + 1 - x0) / cell)), rows = Math.max(1, Math.ceil((Math.max(...ys, 1) + 1 - y0) / cell));
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let k = 0; k < segs.length; k += 4) {
    const i0 = Math.max(0, Math.floor((Math.min(segs[k], segs[k + 2]) - x0) / cell)), i1 = Math.min(cols - 1, Math.floor((Math.max(segs[k], segs[k + 2]) - x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(segs[k + 1], segs[k + 3]) - y0) / cell)), j1 = Math.min(rows - 1, Math.floor((Math.max(segs[k + 1], segs[k + 3]) - y0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) buckets[j * cols + i].push(k);
  }
  w = { segs, x0, y0, cols, rows, cell, buckets, stamp: new Uint32Array(segs.length / 4), gen: 0 };
  m.set(level, w);
  return w;
}
/** True when the segment a → b crosses a wall (proper crossing; touching within 1 cm does not count). */
export function crossesWall(W: WallIndex, ax: number, ay: number, bx: number, by: number): boolean {
  const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - W.x0) / W.cell)), i1 = Math.min(W.cols - 1, Math.floor((Math.max(ax, bx) - W.x0) / W.cell));
  const j0 = Math.max(0, Math.floor((Math.min(ay, by) - W.y0) / W.cell)), j1 = Math.min(W.rows - 1, Math.floor((Math.max(ay, by) - W.y0) / W.cell));
  const gen = ++W.gen, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
  if (L < 1e-6) return false;
  const eps = 0.01 / L;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const k of W.buckets[j * W.cols + i]) {
    if (W.stamp[k / 4] === gen) continue;
    W.stamp[k / 4] = gen;
    const cx = W.segs[k], cy = W.segs[k + 1], ex = W.segs[k + 2] - cx, ey = W.segs[k + 3] - cy, den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((cx - ax) * ey - (cy - ay) * ex) / den, u = ((cx - ax) * dy - (cy - ay) * dx) / den;
    if (t > eps && t < 1 - eps && u > 1e-6 && u < 1 - 1e-6) return true;
  }
  return false;
}

// --- Flow routes (R3-FIX9): continuous polylines through walked cell centres ------------------------------------------
/** Per cell, its heading sectors merged into flows (sectors within 45° of a stronger one join it, volumes summed). */
interface CellFlow { cell: number; k: number; n: number; p: Pt; ux: number; uy: number }
const DIRS: [number, number][] = Array.from({ length: SECTORS }, (_, k) => [Math.round(Math.cos((k * Math.PI) / 4)), Math.round(Math.sin((k * Math.PI) / 4))]);
const near = (a: number, b: number, d = 1) => { const x = Math.abs(a - b) % SECTORS; return Math.min(x, SECTORS - x) <= d; };
const roomCache = new WeakMap<Float32Array, Int32Array>();
/** Room index (in plan.rooms of the level) of each cell's walked centre, cached per level view (−1 = none). */
function cellRooms(plan: Plan, L: FlowLevelView, rooms: Plan['rooms']): Int32Array {
  let r = roomCache.get(L.pos);
  if (r) return r;
  r = new Int32Array(L.cols * L.rows).fill(-1);
  for (let c = 0; c < L.cols * L.rows; c++) {
    const x = L.x0 + ((c % L.cols) + 0.5) * L.cell, y = L.y0 + (Math.floor(c / L.cols) + 0.5) * L.cell;
    r[c] = rooms.findIndex((q) => inPoly(q.polygon, x, y));
  }
  roomCache.set(L.pos, r);
  return r;
}
export interface Route { pts: number[]; n: number[] }
/** Routes of one level view over the clip threshold: each a polyline (x, y pairs, metres) with the people on each
 *  vertex. A flow continues into the neighbouring cell along its heading (or a neighbouring heading) whose flow points
 *  the same way within 45°; a chord that crosses a wall goes through the nearest door within 2.5 m instead, else the
 *  route ends there. Inside workspace rooms only flows above WORKSPACE_SHARE of the top. */
export function flowRoutes(plan: Plan, L: FlowLevelView, max: number, thr: number): Route[] {
  const C = L.cell, rooms = plan.rooms.filter((r) => r.level === L.id), rc = cellRooms(plan, L, rooms), W = wallIndex(plan, L.id);
  const doors = plan.doors.filter((d) => d.level === L.id).map((d) => [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2] as Pt);
  const byCell = new Map<number, CellFlow[]>();
  for (let c = 0; c < L.cols * L.rows; c++) {
    const ws = rc[c] >= 0 && WORKSPACE_TAGS.has(rooms[rc[c]].tag);
    const ks: number[] = [];
    for (let k = 0; k < SECTORS; k++) { const n = L.counts[c * SECTORS + k]; if (n > 0) ks.push(k); }
    if (!ks.length) continue;
    ks.sort((a, b) => L.counts[c * SECTORS + b] - L.counts[c * SECTORS + a]);
    const fl: (CellFlow & { tot: number; px: number; py: number })[] = [];
    for (const k of ks) {
      const j = c * SECTORS + k, n = L.counts[j];
      const f = fl.find((x) => near(x.k, k));
      const dx = L.dir[j * 2], dy = L.dir[j * 2 + 1], dl = Math.hypot(dx, dy) || 1;
      if (f) { f.n += n; f.ux += (dx / dl) * n; f.uy += (dy / dl) * n; f.tot += L.tot[j]; f.px += L.pos[j * 2]; f.py += L.pos[j * 2 + 1]; }
      else fl.push({ cell: c, k, n, p: [0, 0], ux: (dx / dl) * n, uy: (dy / dl) * n, tot: L.tot[j], px: L.pos[j * 2], py: L.pos[j * 2 + 1] });
    }
    const keep: CellFlow[] = [];
    for (const f of fl) {
      if (!(f.n >= thr) || (ws && f.n < WORKSPACE_SHARE * max)) continue;
      const ul = Math.hypot(f.ux, f.uy) || 1;
      const cx = L.x0 + ((c % L.cols) + 0.5) * C, cy = L.y0 + (Math.floor(c / L.cols) + 0.5) * C;
      keep.push({ cell: c, k: f.k, n: f.n, p: f.tot > 0 ? [f.px / f.tot, f.py / f.tot] : [cx, cy], ux: f.ux / ul, uy: f.uy / ul });
    }
    if (keep.length) byCell.set(c, keep);
  }
  /** Chord a → b, or a → door → b when the straight chord crosses a wall; null when neither is clear. */
  const via = (a: Pt, b: Pt): Pt[] | null => {
    if (!crossesWall(W, a[0], a[1], b[0], b[1])) return [];
    let best: Pt | null = null, bd = 2.5;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    for (const d of doors) { const dd = Math.hypot(d[0] - mx, d[1] - my); if (dd < bd && !crossesWall(W, a[0], a[1], d[0], d[1]) && !crossesWall(W, d[0], d[1], b[0], b[1])) { best = d; bd = dd; } }
    return best ? [best] : null;
  };
  const next = new Map<CellFlow, { f: CellFlow; mid: Pt[] }>(), hasPrev = new Set<CellFlow>();
  for (const fs of byCell.values()) for (const f of fs) {
    const col = f.cell % L.cols, row = Math.floor(f.cell / L.cols);
    let best: { f: CellFlow; mid: Pt[] } | null = null;
    for (const dk of [0, -1, 1]) {
      const k = (f.k + dk + SECTORS) % SECTORS, [ox, oy] = DIRS[k], nc = col + ox, nr = row + oy;
      if (nc < 0 || nr < 0 || nc >= L.cols || nr >= L.rows) continue;
      for (const g of byCell.get(nr * L.cols + nc) ?? []) {
        if (!near(g.k, f.k) || g.ux * f.ux + g.uy * f.uy < 0.5) continue;
        if (best && g.n <= best.f.n) continue;
        const mid = via(f.p, g.p);
        if (mid) best = { f: g, mid };
      }
      if (best) break;
    }
    if (best) { next.set(f, best); hasPrev.add(best.f); }
  }
  const routes: Route[] = [], done = new Set<CellFlow>();
  const walk = (f0: CellFlow) => {
    const pts: number[] = [], n: number[] = [];
    // A short lead-in along the heading (half a cell, clipped at walls) so a route starts at its cell's edge.
    const lead = (f: CellFlow, sgn: number) => { const h = 0.45 * C, x = f.p[0] + sgn * f.ux * h, y = f.p[1] + sgn * f.uy * h; return crossesWall(W, f.p[0], f.p[1], x, y) ? null : [x, y]; };
    const s0 = !hasPrev.has(f0) ? lead(f0, -1) : null;
    if (s0) { pts.push(s0[0], s0[1]); n.push(f0.n); }
    let f: CellFlow | undefined = f0;
    while (f && !done.has(f)) {
      done.add(f);
      pts.push(f.p[0], f.p[1]); n.push(f.n);
      const nx = next.get(f);
      if (!nx) { const e = lead(f, 1); if (e) { pts.push(e[0], e[1]); n.push(f.n); } break; }
      for (const m of nx.mid) { pts.push(m[0], m[1]); n.push(Math.min(f.n, nx.f.n)); }
      if (done.has(nx.f)) { pts.push(nx.f.p[0], nx.f.p[1]); n.push(nx.f.n); break; } // joins a drawn route: merge into it
      f = nx.f;
    }
    if (pts.length >= 4) routes.push({ pts, n });
  };
  const all = [...byCell.values()].flat().sort((a, b) => b.n - a.n);
  for (const f of all) if (!hasPrev.has(f) && !done.has(f)) walk(f);
  for (const f of all) if (!done.has(f)) walk(f); // loops
  return routes;
}

/** Directional flow routes (R3-FIX9): one continuous stroke per route, round joins and caps, width and alpha by the
 *  people on each leg, kept right of travel; moving dashes phase-locked along the route; a sparse layer of chevrons
 *  (one per ≈ 3 m of route) carries the direction in a still image. */
function drawLines(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, thr: number, faint: boolean, dashes: boolean, fade = 1, wk = 1) {
  const L = view.levels.find((l) => l.id === levelId);
  if (!L || !(max > 0) || fade <= 0) return;
  const routes = flowRoutes(plan, L, max, Math.max(thr, 1e-9));
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = FLOW_LINE; ctx.fillStyle = FLOW_LINE;
  const chev: { x: number; y: number; dx: number; dy: number; w: number }[] = [];
  // Thin first so the heavy routes sit on top.
  const legs: { a: [number, number]; b: [number, number]; w: number; alpha: number; s0: number }[] = [];
  for (const r of routes) {
    const P = r.pts, m = P.length / 2;
    // Keep right of travel: offset each vertex by half its width + 4 cm along the normal of its legs.
    const sp: [number, number][] = [];
    for (let i = 0; i < m; i++) {
      const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
      let tx = P[b * 2] - P[a * 2], ty = P[b * 2 + 1] - P[a * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const wPx = lineWidthPx(r.n[i] / max) * wk, off = wPx / 2 / v.scale + 0.04;
      sp.push(toScreen(v, P[i * 2] + ty * off, P[i * 2 + 1] - tx * off));
    }
    let along = 0, nextChev = 1.5;
    for (let i = 0; i + 1 < m; i++) {
      const u = Math.min(r.n[i], r.n[i + 1]) / max, wPx = lineWidthPx(u) * wk;
      const segM = Math.hypot(P[i * 2 + 2] - P[i * 2], P[i * 2 + 3] - P[i * 2 + 1]);
      legs.push({ a: sp[i], b: sp[i + 1], w: wPx, alpha: faint ? 0.6 : lineAlpha(u), s0: along * v.scale });
      while (nextChev <= along + segM) {
        const f = segM > 0 ? (nextChev - along) / segM : 0, dx = sp[i + 1][0] - sp[i][0], dy = sp[i + 1][1] - sp[i][1], l = Math.hypot(dx, dy) || 1;
        chev.push({ x: sp[i][0] + dx * f, y: sp[i][1] + dy * f, dx: dx / l, dy: dy / l, w: wPx });
        nextChev += 3;
      }
      along += segM;
    }
    if (along < 1.5 && m >= 2) { const a = sp[m - 2], b = sp[m - 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; chev.push({ x: b[0], y: b[1], dx: dx / l, dy: dy / l, w: lineWidthPx(r.n[m - 1] / max) * wk }); }
  }
  legs.sort((a, b) => a.w - b.w);
  if (dashes) {
    // Dashes run along each route at the walking speed: the offset follows the distance along the route.
    for (const g of legs) {
      ctx.globalAlpha = g.alpha * fade; ctx.lineWidth = g.w;
      const period = Math.max(8, 1.5 * v.scale);
      ctx.setLineDash([period * 0.62, period * 0.38]);
      ctx.lineDashOffset = ((((-g.s0 + phase * DASH_MPS * v.scale) % period) + period) % period) * -1;
      ctx.beginPath(); ctx.moveTo(g.a[0], g.a[1]); ctx.lineTo(g.b[0], g.b[1]); ctx.stroke();
    }
    ctx.setLineDash([]);
  } else {
    const groups = new Map<string, typeof legs>();
    for (const g of legs) { const k = `${g.alpha}:${Math.round(g.w * 2) / 2}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(g); }
    for (const [k, gs] of groups) {
      const [alpha, w] = k.split(':').map(Number);
      ctx.globalAlpha = alpha * fade; ctx.lineWidth = w; ctx.beginPath();
      for (const g of gs) { ctx.moveTo(g.a[0], g.a[1]); ctx.lineTo(g.b[0], g.b[1]); }
      ctx.stroke();
    }
  }
  // Sparse chevrons, a separate layer on a thin white edge.
  ctx.globalAlpha = fade;
  for (const c of chev) {
    const half = Math.max(3, 0.7 * c.w), len = Math.max(6, 1.4 * c.w);
    ctx.beginPath(); chevron(ctx, c.x + c.dx * len * 0.5, c.y + c.dy * len * 0.5, c.dx, c.dy, len, half);
    ctx.lineWidth = 1; ctx.strokeStyle = '#ffffff'; ctx.stroke(); ctx.fill();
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

/** Compact callout lines for the gutter (R3-FIX4d, ≤ 250 px): "D-17 · Women's Room · 0.84 m", "in 64 ± 0 · out 64 ± 25 /h",
 *  "2.5 p/min/m"; the popover keeps the full doorLines. */
export function calloutLines(g: DoorGeom, view: FlowView, inn: Stat, out: Stat): string[] {
  const name = g.name.length > 24 ? `${g.name.slice(0, 23)}…` : g.name;
  const u = view.per === 'hour' ? (view.window === 'day' ? '/h (day mean)' : '/h') : view.per === 'day' ? '/day' : 'so far';
  const pm = !g.open && view.per === 'hour' && g.width > 0 ? `${fmt((inn.mean + out.mean) / 60 / g.width, 1)} p/min/m` : '';
  return [`${g.code} · ${name}${g.open ? ' (open edge)' : ''} · ${fmt(g.width, g.open ? 1 : 2)} m`, `in ${fmtCount(inn)} · out ${fmtCount(out)} ${u}`, ...(pm ? [pm] : [])];
}
interface Callout { lines: string[]; x: number; y: number; roomId: string }

/** Door arrows: one in-arrow and one out-arrow per door (into / out of the named room), 0.4 m either side of the door
 *  centre, width by count on the line scale, in flow ink at 60 % (never wall ink, R2F4). Returns the callouts of the
 *  busiest drawn doors (at most `labels`, DOOR_LABELS_PER_REGION per 200 × 200 px); every door with crossings is a hit. */
function drawDoors(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, labels: number, thr: number, faint: boolean, dashes: boolean, fade = 1, hits = true, wk = 1, frozen?: readonly string[]): Callout[] {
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
      if (!(n >= thr) || n <= 0) continue;
      const s = which === 'in' ? inDir : -inDir, nx = g.nb[0] * s, ny = g.nb[1] * s; // direction of travel
      const u = n / max, wPx = lineWidthPx(u) * wk;
      const o = (which === 'in' ? 1 : -1) * Math.min(0.4, g.width / 2), ox = g.t[0] * o, oy = g.t[1] * o, L = 0.9;
      const ci = Math.min(3, 1 + Math.floor(Math.sqrt(u) * 3));
      arrow([g.m[0] - nx * L + ox, g.m[1] - ny * L + oy], [g.m[0] + nx * L + ox, g.m[1] + ny * L + oy], wPx, FLOW_INK[ci]);
    }
  }
  ctx.restore();
  if (!hits) return [];
  const zero = { n: 1, mean: 0, sd: 0, ci: NaN, exact: false };
  const ranked = onLevel.map((d) => ({ d, f: view.doors.get(d.id)! })).filter(({ f }) => f.ab.mean + f.ba.mean > 0).sort((a, b) => (b.f.ab.mean + b.f.ba.mean) - (a.f.ab.mean + a.f.ba.mean));
  // The callout set: the busiest drawn doors of the window, or the time-lapse's frozen set (R3-FIX4d), in that order.
  const pick = frozen ? frozen.flatMap((id) => { const d = plan.doors.find((x) => x.id === id && x.level === levelId); return d ? [{ d, f: view.doors.get(id) ?? { ab: zero, ba: zero } }] : []; })
    : ranked.filter(({ f }) => Math.max(f.ab.mean, f.ba.mean) >= thr);
  const out: Callout[] = [];
  for (const { d, f } of pick.slice(0, labels)) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, outS = g.namedIsB ? f.ba : f.ab;
    const [x, y] = toScreen(v, g.m[0], g.m[1]);
    out.push({ lines: calloutLines(g, view, inn, outS), x, y, roomId: g.roomId });
  }
  for (const { d, f } of ranked) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, outS = g.namedIsB ? f.ba : f.ab;
    const [x, y] = toScreen(v, g.m[0], g.m[1]), lines = doorLines(g, view, inn, outS);
    movementHits.push({ x, y, r: 10, text: lines.join(' · '), kind: 'door', lines });
  }
  return out;
}

/** Fixed obstacles of the plan canvas (R3-FIX4d): the clock card / window badge (top right), the scale bar (bottom
 *  left) and the scale stamp / width key (bottom right), in CSS px of a W × H canvas. */
export function fixedObstacles(W: number, H: number): Rect[] {
  return [[W - 170, 0, W, 66], [0, H - 50, 290, H], [W - 360, H - 84, W, H]];
}
/**
 * Door callouts in a reserved gutter outside the plate's bounding box (R3-FIX4d): right of the plate when there is room,
 * else left, else along the canvas's right edge; stacked in the order of their doors' screen y; a greedy pass moves each
 * box down past the fixed obstacles, pins and the boxes above it; orthogonal leaders (across, down, across); a box that
 * no longer fits is left to hover and the readout. Returns the boxes drawn.
 */
export function gutterCallouts(anchors: readonly { x: number; y: number; w: number; h: number }[], plate: Rect, W: number, H: number, taken: readonly Rect[]): ({ box: Rect; side: 'r' | 'l' } | null)[] {
  const wMax = Math.max(0, ...anchors.map((a) => a.w));
  const side: 'r' | 'l' = W - plate[2] - 16 >= wMax || W - plate[2] >= plate[0] ? 'r' : 'l';
  const x = side === 'r' ? Math.min(W - wMax - 6, plate[2] + 14) : Math.max(6, plate[0] - 14 - wMax);
  const order = anchors.map((a, i) => i).sort((i, j) => anchors[i].y - anchors[j].y);
  const out: ({ box: Rect; side: 'r' | 'l' } | null)[] = anchors.map(() => null);
  const used: Rect[] = [];
  let floorY = 4;
  for (const i of order) {
    const a = anchors[i], bx = side === 'r' ? x : x + wMax - a.w;
    let y = Math.max(floorY, a.y - a.h / 2);
    for (let k = 0; k < 60; k++) {
      const r: Rect = [bx, y, bx + a.w, y + a.h];
      const hit = [...taken, ...used].find(([p, q, s2, t]) => r[0] < s2 && r[2] > p && r[1] < t && r[3] > q);
      if (!hit) break;
      y = hit[3] + 4;
    }
    if (y + a.h > H - 4) continue;
    const box: Rect = [bx, y, bx + a.w, y + a.h];
    used.push(box); out[i] = { box, side };
    floorY = y + a.h + 4;
  }
  return out;
}
/** Callouts on a 92 % white plate in the gutter (R3-FIX4d), above the trails. */
function drawCallouts(ctx: CanvasRenderingContext2D, cs: Callout[], plate: Rect) {
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
  const sizes = cs.map((c) => boxSize(ctx, c.lines));
  const placedBoxes = gutterCallouts(cs.map((c, i) => ({ x: c.x, y: c.y, ...sizes[i] })), plate, W, H, [...fixedObstacles(W, H), ...extraObstacles]);
  cs.forEach((c, i) => {
    const pb = placedBoxes[i];
    if (!pb) return;
    const { box, side } = pb, my = (box[1] + box[3]) / 2, ex = side === 'r' ? box[0] : box[2], gx = side === 'r' ? box[0] - 8 : box[2] + 8;
    // Orthogonal leader: across from the door to the gutter, down / up to the box, across into it.
    ctx.save(); ctx.strokeStyle = INK.secondary; ctx.lineWidth = 1; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(gx, c.y); ctx.lineTo(gx, my); ctx.lineTo(ex, my); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x, c.y, 2.5, 0, 2 * Math.PI); ctx.fillStyle = INK.secondary; ctx.fill(); ctx.restore();
    placed.push(box); calloutRects.push(box); calloutRooms.add(c.roomId);
    drawBox(ctx, box, c.lines, INK.secondary, undefined, 0.92);
    movementHits.push({ x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, r: Math.max(10, (box[3] - box[1]) / 2), box, text: c.lines.join(' · '), kind: 'door', lines: c.lines });
  });
}
/** Extra obstacles for the next drawMovement call (pins, in screen px); set by the caller. */
export const extraObstacles: Rect[] = [];

/** Destination ribbons: zone → destination, width = trips, bundled towards each destination, dashes run to it. */
function drawRibbons(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, minShare: number, dashes: boolean) {
  const rs = view.ribbons.filter((r) => r.level === levelId && r.trips >= minShare * max && r.trips > 0);
  void phase; void dashes;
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
  // Desire lines (R3-FIX9): dashed curves bundled towards each destination, never read as a walked route.
  ctx.save(); ctx.lineCap = 'butt';
  for (const { r, p, w } of curves) {
    ctx.globalAlpha = 0.6; ctx.strokeStyle = PURPOSE_COLOUR[r.purpose]; ctx.lineWidth = w; ctx.setLineDash([Math.max(4, 2.2 * w), Math.max(3, 1.2 * w)]);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[2], p[3], p[4], p[5]); ctx.stroke();
  }
  ctx.setLineDash([]);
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
function drawTrails(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number, marks: boolean, span = TRAIL_S, walls?: WallIndex) {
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
      // The store samples every 1 s of sim time; a chord through a wall is a gap, not a line (R3-FIX9).
      if (walls && crossesWall(walls, tr.pts[i - 3], tr.pts[i - 2], tr.pts[i], tr.pts[i + 1])) continue;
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

/** Trails only (no heads / staying dots): the Replay tab, where the actor layer draws the people; `span` = the Flow
 *  tab's trail length (one length on both tabs, R3-FIX6a). */
export function drawTrailsLayer(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number, span = TRAIL_S, plan?: Plan) {
  drawTrails(ctx, v, store, levelIndex, t, false, span, plan ? wallIndex(plan, plan.levels[levelIndex]?.id ?? '') : undefined);
}

/** Everything above the walls (presence heat is drawn under them by the renderer). */
export function drawMovement(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelIndex: number, ov: MovementOverlay) {
  placed = []; movementHits.length = 0; calloutRects.length = 0; calloutRooms.clear();
  const lvl = plan.levels[levelIndex];
  if (!ov.on || !lvl) return;
  const S = ov.show, view = ov.view, ms = minShareOf(view, S), dashes = ov.dashes !== false, thr = clipOf(ov, view);
  // Trails lead when on: lines and door arrows step back.
  const trailsOn = !!ov.store && S.trails && Number.isFinite(ov.t);
  const rv = ov.ribbonView ?? view;
  if (rv && S.ribbons) drawRibbons(ctx, v, plan, rv, lvl.id, ov.scale.ribbonMax, ov.phase, ms, dashes);
  const fade = ov.prev ? Math.max(0, Math.min(1, ov.fade ?? 1)) : 1;
  if (ov.prev && fade < 1) {
    const pthr = clipOf(ov, ov.prev);
    if (S.lines) drawLines(ctx, v, plan, ov.prev, lvl.id, ov.scale.flowMax, ov.phase, pthr, trailsOn, dashes, 1 - fade);
    if (S.doors) drawDoors(ctx, v, plan, ov.prev, lvl.id, ov.scale.flowMax, ov.phase, 0, pthr, trailsOn, dashes, 1 - fade, false);
  }
  const wk = ov.widthK ?? 1;
  if (view && S.lines) drawLines(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, thr, trailsOn, dashes, fade, wk);
  const callouts = view && S.doors ? drawDoors(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, ov.doorLabels, thr, trailsOn, dashes, fade, true, wk, ov.calloutDoors) : [];
  if (trailsOn) drawTrails(ctx, v, ov.store!, levelIndex, ov.t, ov.peopleMarks !== false, ov.trailS ?? TRAIL_S, wallIndex(plan, lvl.id));
  const pts = plan.rooms.filter((r) => r.level === lvl.id).flatMap((r) => r.polygon.map((q) => toScreen(v, q[0], q[1])));
  const plate: Rect = pts.length ? [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))] : [0, 0, 0, 0];
  drawCallouts(ctx, callouts, plate);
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
