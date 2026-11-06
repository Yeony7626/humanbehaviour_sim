// Animated flow layers (P6 legibility fix, owner 2026-10-19; P6 review rounds 1–2): directional flow lines, door arrows
// with counts, walker trails coloured by trip purpose, destination ribbons, and presence heat that builds up during the
// time-lapse. Drawn on the plan canvas at true scale (positions); line widths encode measured volume in screen px on one
// square-root scale per view (round 2, R2F4: 1.5–10 px, the legend draws the same function). Direction reads in a still
// image from a filled chevron at the downstream end of every line; dashes also move in the direction of travel at a
// constant 1.34 m/s of plan (A), phase-locked to world position so they line up across cells: the motion shows
// direction only — volume is the width, never the dash speed; with moving dashes off the lines are solid. Shared by the
// 2D plan, the 3D floor overlay and the A/B panels.
import { PURPOSES, PURPOSE_LABEL, SECTORS, THRESHOLD_NOUN, frameAt, isPassable, trailsAt, type Plan, type Pt, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { DoorFlow, FlowLevelView, FlowView, RibbonView } from '../app/flow/model';
import type { PresenceGrid } from '@behavior-sim/sim-core';
import { statOf, type Stat } from '../app/design/stats';
import { fmt, formatMeanCI } from '../charts/format';
import { displayName, roomName } from '../app/names';
import { DOOR_ARROW, FLOW_LINE, HALO, INK, PURPOSE_COLOUR, RAMPS, rampAt, SELECTION, STAYING, WHITE } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { paintCells } from './grid';
import type { Hit } from './design';
// Round 4 (R4-FIX4 / R4-FIX5 / R4-FIX10): line widths scale on lines only and door arrows on their own grey ramp, drawn
// as small dark triangles outside the wall line; p/min/m always from the unscaled counts; every scaled string carries its
// norm label; routes smoothed (Douglas-Peucker + Chaikin, never through a wall) with the two directions 2 px apart; alpha
// capped at 0.75; chevrons only when zoomed in; dashes at ≥ 30 px/s; a pulsing spotlight on a named link or zone.

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
/** Hover / click hits of the last drawMovement call (door callouts shown or hidden); read by the plan renderer. */
export const movementHits: Hit[] = [];
/** Rooms whose doors carry a callout in the last drawMovement call (room labels place these first, R2F10a). */
export const calloutRooms = new Set<string>();
/** Callout boxes of the last drawMovement call (room labels avoid them, R2F10a). */
export const calloutRects: [number, number, number, number][] = [];
/** Rooms the busiest ring of the last drawMovement call names (always labelled, R5-FIX7). */
export const movementRingRooms = new Set<string>();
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
/** Drawn line opacity (R4-FIX10a): lineAlpha capped at LINE_ALPHA_MAX so walls and labels read through the lines. The
 *  legend samples use the same function. */
export const LINE_ALPHA_MAX = 0.75;
export const drawnAlpha = (u: number) => Math.min(LINE_ALPHA_MAX, lineAlpha(u));
/** Moving dashes travel at least this fast on screen [px/s] at any zoom (R4-FIX10c). */
export const DASH_MIN_PX_S = 30;
/** Dash speed on screen [px/s] at a view scale [px/m]: the walking speed, never slower than DASH_MIN_PX_S. */
export const dashPxPerS = (scale: number) => Math.max(DASH_MIN_PX_S, DASH_MPS * scale);
/** Chevrons only from this zoom (× the fit scale) up (R4-FIX10a). */
export const CHEVRON_ZOOM = 1.5;
/** Door-arrow triangle size [px] at the share u of the door scale top (R4-FIX10a). */
export const doorArrowPx = (u: number) => 4 + 8 * Math.sqrt(Math.max(0, Math.min(1, u)));
/** Door-arrow ink at the share u of the door scale top: the door grey ramp (R4-FIX4b). */
export const doorArrowInk = (u: number) => DOOR_ARROW[Math.min(DOOR_ARROW.length - 1, 1 + Math.floor(Math.sqrt(Math.max(0, Math.min(1, u))) * (DOOR_ARROW.length - 1)))];
/** Largest line (cell × heading) of a view: the line-width scale top comes from lines only (R4-FIX4b). */
export function lineTop(v: FlowView | null | undefined): number {
  if (!v) return 0;
  if (!v.levels?.length) return v.flowMax ?? 0;
  let m = 0;
  for (const L of v.levels) for (let i = 0; i < L.counts.length; i++) if (L.counts[i] > m) m = L.counts[i];
  return m;
}
/** Largest door arrow (one direction) of a view: the door-arrow scale top (R4-FIX4b). */
export function doorTop(v: FlowView | null | undefined): number {
  let m = 0;
  for (const d of v?.doors?.values() ?? []) m = Math.max(m, d.ab.mean, d.ba.mean);
  return m;
}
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
  /** Scale tops (a comparison passes the max of both options): lines (`flowMax`, lines only since R4-FIX4b), door arrows
   *  (`doorMax`, their own scale; default flowMax) and ribbons. */
  scale: { flowMax: number; ribbonMax: number; doorMax?: number };
  /** Count multiplier of a normalised view (A|B "per 100 arrived": 100 ÷ arrived; 1 = totals) and its unit suffix
   *  (" per 100 arrived"): p/min/m is computed from the unscaled counts (R4-FIX5a); every scaled string carries the
   *  suffix (R4-FIX5b). */
  norm?: { k: number; label: string };
  /** Spotlight (R4-FIX1c): a 2 s pulsing halo along a named link polyline, or an outline of a desk zone; `t0` = start
   *  (performance.now ms). */
  spot?: { level: string; pts?: Pt[]; box?: [number, number, number, number]; t0: number; door?: string };
  /** Ribbons limited to one desk zone (and one destination) (R4-FIX1c, a "show on plan" of a zone row). */
  ribbonFilter?: { zone: string; dest?: string };
  /** The top desk zone the readout names (R4-FIX4e): pinned on the plan while the ribbons are on. */
  zoneMark?: { zone: string; label: string };
  /** The door the readout names (R4-FIX4a): always a callout, pinned first, with a halo on the plan. */
  namedDoor?: string;
  /** Draw the chevrons (zoomed in past CHEVRON_ZOOM × fit, R4-FIX10a). Default true. */
  chevrons?: boolean;
  /** "So far" (R4-FIX10c): the last 30 sim-min of lines, drawn at full strength over the cumulative lines at 30 %. */
  recent?: FlowView | null;
  /** 3D floor ribbons (R4-FIX10b): a fixed line alpha and a share of the scale top under which lines are not drawn. */
  fixedAlpha?: number;
  minLineShare?: number;
  /** Door arrows only, as raised chevrons (3D plane at 1.2 m, R4-FIX10b). */
  doorsOnly?: boolean;
  /** Height kept free at the canvas bottom (the title strip, R4-FIX8c): stamps and callouts stay above it. */
  bottomInset?: number;
  /** A split floor drawn level by level on one view (owner 2026-11-05): the gutter callouts sit right of the whole
   *  floor (these levels) and clear of the earlier levels' callouts (screen px). */
  splitFloor?: { levels: readonly string[]; avoid: readonly Rect[] };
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
  /** The busiest item of the one ranked list (R5-FIX5): always ringed — a door ring, or a halo along a corridor's route
   *  with a gutter tag ("corridor · 69 so far"); its headline number appears in the ringed callout or the tag. */
  busiest?: { kind: 'link' | 'door'; level: string; p: Pt; pts: Pt[]; door?: string; rooms: string[]; name: string; n: number; tag: string };
}

export const EMPTY_MOVEMENT: MovementOverlay = { on: false, show: DEFAULT_SHOW, view: null, scale: { flowMax: 0, ribbonMax: 0 }, t: NaN, phase: 0, store: null, doorLabels: 6 };

/** Share of the scale top under which nothing is drawn in this view. */
export const minShareOf = (view: FlowView | null, show: MovementShow) => (show.all || view?.window === 'clock' ? MIN_SHARE_ALL : MIN_SHARE);
/** Clip threshold of lines and door arrows: the absolute floor when one is set (A|B, R3-FIX10), else the share rule. */
export const clipOf = (ov: Pick<MovementOverlay, 'floor' | 'show' | 'scale'>, view: FlowView | null) => ov.floor ?? minShareOf(view, ov.show) * ov.scale.flowMax;
/** Clip of the door arrows on their own scale (R4-FIX4b): the same share of the door-arrow top (the A|B floor scaled by
 *  the ratio of the tops). */
export const doorClipOf = (ov: Pick<MovementOverlay, 'floor' | 'show' | 'scale'>, view: FlowView | null) => { const d = ov.scale.doorMax ?? ov.scale.flowMax; return ov.floor !== undefined && ov.scale.flowMax > 0 ? (ov.floor * d) / ov.scale.flowMax : minShareOf(view, ov.show) * d; };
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
export const fmtCount = (s: Stat) => formatMeanCI(s, '', 1, 'count').replace(/ \((1 day|1 seed|same in every run)\)$/, '');
/** "people/min per metre of door" (R5-FIX9: never "p/min/m" on first read). */
export const RATE_UNIT = 'people/min per metre of door';
/** The rate unit with the threshold kind's noun (§11.3: door, opening, steps, ramp; "line" for a drawn line), so an all-door plan reads as before. */
export const rateUnit = (noun = 'door') => `people/min per metre of ${noun}`;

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
  paintCells(ctx, v, { x0: G.x0, y0: G.y0, cell: G.cell_m, cols: G.cols, rows: G.rows }, (i) => (g.ps[i] > 0 ? rampAt(RAMPS.presence, Math.sqrt(Math.min(1, g.ps[i] / max))) : null), ov.show.lines ? 0.35 : 0.7, false);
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
/** Per level view and plan: the same flow view is drawn on the session plan and on a split floor's drawing plan, whose
 *  room lists differ (live check 2026-11-05: indices of one read through the other threw). */
const roomCache = new WeakMap<Float32Array, WeakMap<Plan, Int32Array>>();
/** Room index (in plan.rooms of the level) of each cell's walked centre, cached per level view (−1 = none). */
function cellRooms(plan: Plan, L: FlowLevelView, rooms: Plan['rooms']): Int32Array {
  const byPlan = roomCache.get(L.pos) ?? roomCache.set(L.pos, new WeakMap()).get(L.pos)!;
  let r = byPlan.get(plan);
  if (r) return r;
  r = new Int32Array(L.cols * L.rows).fill(-1);
  for (let c = 0; c < L.cols * L.rows; c++) {
    const x = L.x0 + ((c % L.cols) + 0.5) * L.cell, y = L.y0 + (Math.floor(c / L.cols) + 0.5) * L.cell;
    r[c] = rooms.findIndex((q) => inPoly(q.polygon, x, y));
  }
  byPlan.set(plan, r);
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

/** Douglas-Peucker tolerance of the smoothed routes [m] (R4-FIX10a). */
export const SMOOTH_DP_M = 0.75;
/**
 * A route smoothed for drawing (R4-FIX10a; the rule that routes never cross walls is kept): Douglas-Peucker at
 * SMOOTH_DP_M that also keeps a vertex wherever a simplified chord would cross a wall, then Chaikin corner cutting twice,
 * a cut that would cross a wall left out. People per vertex are interpolated along the route.
 */
export function smoothRoute(r: Route, W: WallIndex, eps = SMOOTH_DP_M): Route {
  const P = r.pts, m = P.length / 2;
  if (m < 3) return r;
  const keep = new Uint8Array(m); keep[0] = keep[m - 1] = 1;
  const dp = (i: number, j: number) => {
    if (j <= i + 1) return;
    const ax = P[i * 2], ay = P[i * 2 + 1], bx = P[j * 2], by = P[j * 2 + 1], L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let k = -1, d = -1;
    for (let q = i + 1; q < j; q++) { const e = Math.abs((bx - ax) * (ay - P[q * 2 + 1]) - (ax - P[q * 2]) * (by - ay)) / L; if (e > d) { d = e; k = q; } }
    if (d > eps || crossesWall(W, ax, ay, bx, by)) { keep[k] = 1; dp(i, k); dp(k, j); }
  };
  dp(0, m - 1);
  let pts: number[] = [], n: number[] = [];
  for (let i = 0; i < m; i++) if (keep[i]) { pts.push(P[i * 2], P[i * 2 + 1]); n.push(r.n[i]); }
  for (let pass = 0; pass < 2; pass++) {
    const q = pts.length / 2;
    if (q < 3) break;
    const np: number[] = [pts[0], pts[1]], nn: number[] = [n[0]];
    let ok = true;
    for (let i = 0; i + 1 < q; i++) {
      const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[i * 2 + 2], by = pts[i * 2 + 3];
      const first = i === 0, last = i + 2 === q;
      if (!first) { np.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by); nn.push(0.75 * n[i] + 0.25 * n[i + 1]); }
      if (!last) { np.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by); nn.push(0.25 * n[i] + 0.75 * n[i + 1]); }
    }
    np.push(pts[pts.length - 2], pts[pts.length - 1]); nn.push(n[n.length - 1]);
    for (let i = 0; i + 3 < np.length; i += 2) if (crossesWall(W, np[i], np[i + 1], np[i + 2], np[i + 3])) { ok = false; break; }
    if (!ok) break;
    pts = np; n = nn;
  }
  return { pts, n };
}

/** Directional flow routes (R3-FIX9): one continuous stroke per route, round joins and caps, width and alpha by the
 *  people on each leg, kept right of travel; moving dashes phase-locked along the route; a sparse layer of chevrons
 *  (one per ≈ 3 m of route) carries the direction in a still image. */
const routeCache = new WeakMap<FlowLevelView, Map<string, Route[]>>();
/** The smoothed routes of a level view at a scale top and clip, memoised (the view objects are stable per window). */
export function smoothedRoutes(plan: Plan, L: FlowLevelView, max: number, thr: number): Route[] {
  const m = routeCache.get(L) ?? routeCache.set(L, new Map()).get(L)!, k = `${plan.id}:${max}:${thr}`;
  let r = m.get(k);
  if (!r) { const W = wallIndex(plan, L.id); r = flowRoutes(plan, L, max, thr).map((x) => smoothRoute(x, W)); m.set(k, r); }
  return r;
}
interface LineOpts { chevrons?: boolean; fixedAlpha?: number; alphaK?: number; /** Push a hit per drawn leg (R5-FIX3): its popover text from the people on it. */ hits?: (n: number) => string }
function drawLines(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, thr: number, faint: boolean, dashes: boolean, fade = 1, wk = 1, o: LineOpts = {}) {
  const L = view.levels.find((l) => l.id === levelId);
  if (!L || !(max > 0) || fade <= 0) return;
  // Smoothed routes (R4-FIX10a): Douglas-Peucker + Chaikin, never through a wall; cached per level view and clip.
  const routes = smoothedRoutes(plan, L, max, Math.max(thr, 1e-9));
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = FLOW_LINE; ctx.fillStyle = FLOW_LINE;
  const chev: { x: number; y: number; dx: number; dy: number; w: number }[] = [];
  // Thin first so the heavy routes sit on top.
  const legs: { a: [number, number]; b: [number, number]; w: number; alpha: number; s0: number }[] = [];
  const alphaOf = (u: number) => (o.fixedAlpha ?? (faint ? 0.6 : drawnAlpha(u))) * (o.alphaK ?? 1);
  for (const r of routes) {
    const P = r.pts, m = P.length / 2;
    // Keep right of travel: the two directions of one corridor sit a fixed 2 px apart (R4-FIX10a), each offset by half
    // its own width + 1 px along the normal of its legs.
    const sp: [number, number][] = [];
    for (let i = 0; i < m; i++) {
      const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
      let tx = P[b * 2] - P[a * 2], ty = P[b * 2 + 1] - P[a * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const wPx = lineWidthPx(r.n[i] / max) * wk, off = (wPx / 2 + 1) / v.scale;
      sp.push(toScreen(v, P[i * 2] + ty * off, P[i * 2 + 1] - tx * off));
    }
    let along = 0, nextChev = 1.5;
    for (let i = 0; i + 1 < m; i++) {
      const u = Math.min(r.n[i], r.n[i + 1]) / max, wPx = lineWidthPx(u) * wk;
      const segM = Math.hypot(P[i * 2 + 2] - P[i * 2], P[i * 2 + 3] - P[i * 2 + 1]);
      legs.push({ a: sp[i], b: sp[i + 1], w: wPx, alpha: alphaOf(u), s0: along * v.scale });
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
  if (o.hits) {
    // Every drawn leg answers a click and a hover in its own terms (R5-FIX3): "This corridor: 41 people/h at the peak
    // hour, heading towards Men's WC" — the space at the leg, the people on it, the space at the route's downstream end.
    for (const r of routes) {
      const P = r.pts, m = P.length / 2;
      if (m < 2) continue;
      const end = endSpace(plan, levelId, [P[(m - 1) * 2], P[(m - 1) * 2 + 1]]);
      for (let i = 0; i + 1 < m; i++) {
        const n = Math.min(r.n[i], r.n[i + 1]);
        if (!(n >= thr)) continue;
        const a = toScreen(v, P[i * 2], P[i * 2 + 1]), b = toScreen(v, P[i * 2 + 2], P[i * 2 + 3]);
        const mid: Pt = [(P[i * 2] + P[i * 2 + 2]) / 2, (P[i * 2 + 1] + P[i * 2 + 3]) / 2];
        const room = plan.rooms.find((q) => q.level === levelId && inPoly(q.polygon, mid[0], mid[1]));
        const here = !room || room.is_circulation ? 'This corridor' : `This walk through ${displayName(room)}`;
        const lines = [`${here}: ${o.hits(n)}${end && end.id !== room?.id ? `, heading towards ${displayName(end)}` : ''}`];
        movementHits.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, r: Math.max(5, (lineWidthPx(n / max) * wk) / 2 + 3), seg: [a[0], a[1], b[0], b[1]], text: lines[0], kind: 'mark', lines });
      }
    }
  }
  if (dashes) {
    // Dashes run along each route at the walking speed, never slower than DASH_MIN_PX_S on screen (R4-FIX10c).
    const pxs = dashPxPerS(v.scale);
    for (const g of legs) {
      ctx.globalAlpha = g.alpha * fade; ctx.lineWidth = g.w;
      const period = Math.max(8, 1.5 * v.scale);
      ctx.setLineDash([period * 0.62, period * 0.38]);
      ctx.lineDashOffset = ((((-g.s0 + phase * pxs) % period) + period) % period) * -1;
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
  // Sparse chevrons, a separate layer on a thin white edge; only when zoomed in (R4-FIX10a).
  if (o.chevrons !== false) {
    ctx.globalAlpha = fade * (o.alphaK ?? 1);
    for (const c of chev) {
      const half = Math.max(3, 0.7 * c.w), len = Math.max(6, 1.4 * c.w);
      ctx.beginPath(); chevron(ctx, c.x + c.dx * len * 0.5, c.y + c.dy * len * 0.5, c.dx, c.dy, len, half);
      ctx.lineWidth = 1; ctx.strokeStyle = WHITE; ctx.stroke(); ctx.fill();
    }
  }
  ctx.restore();
}

export interface DoorGeom { id: string; m: Pt; nb: Pt; t: Pt; name: string; namedIsB: boolean; /** "D-07" (order on its level). */ code: string; width: number; /** Side of the named room the door is on (plan frame). */ side: string; /** The named room. */ roomId: string; /** Wider than OPEN_EDGE_M: an open edge, not a door. */ open: boolean; /** The door by its adjoining spaces (R4-FIX9a): "Reception ↔ Wellness / Lounge Room" when both sides are rooms, else the named room. */ between: string; /** The threshold kind's noun (§11.3): door, opening, steps, ramp. */ noun: string }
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
    if (!isPassable(d)) continue; // glazed and half thresholds are never crossed (§1.2)
    const [a, b] = d.segment, m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let nb: Pt = [-t[1], t[0]];
    const rb = rooms.get(d.rooms[1]);
    if (rb && !inPoly(rb.polygon, m[0] + nb[0] * 0.3, m[1] + nb[1] * 0.3)) nb = [-nb[0], -nb[1]];
    const ra = rooms.get(d.rooms[0]);
    const pickB = !!rb && (!rb.is_circulation || !!ra?.is_circulation);
    const named = pickB ? rb : ra, other = pickB ? ra : rb;
    let side = '';
    if (named) {
      const xs = named.polygon.map((p) => p[0]), ys = named.polygon.map((p) => p[1]);
      const dx = (m[0] - (Math.min(...xs) + Math.max(...xs)) / 2) / (Math.max(...xs) - Math.min(...xs) || 1), dy = (m[1] - (Math.min(...ys) + Math.max(...ys)) / 2) / (Math.max(...ys) - Math.min(...ys) || 1);
      side = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? '+x side' : '−x side') : dy >= 0 ? '+y side' : '−y side';
    }
    const open = len > OPEN_EDGE_M;
    const k = (perLevel.get(d.level) ?? 0) + 1; perLevel.set(d.level, k);
    const name = displayName(named, d.id);
    // Both sides rooms (not circulation): the door is named by both, never "X by Y" (R4-FIX9a, the D-52 case).
    const between = named && other && !named.is_circulation && !other.is_circulation ? `${displayName(other)} ↔ ${name}` : name;
    c.set(d.id, { id: d.id, m, nb, t, name, namedIsB: pickB, code: `${open ? 'E' : 'D'}-${String(k).padStart(2, '0')}`, width: len, side, roomId: named?.id ?? '', open, between, noun: THRESHOLD_NOUN[d.kind ?? 'door'] });
  }
  doorCache.set(plan, c);
  return c;
}

/** p/min/m of clear width from the unscaled counts (R4-FIX5a): a physical door-capacity measure, never per 100. */
export const doorRate = (g: Pick<DoorGeom, 'width' | 'open'>, view: FlowView, inn: Stat, out: Stat, k = 1) =>
  !g.open && view.per === 'hour' && g.width > 0 ? (inn.mean + out.mean) / (k || 1) / 60 / g.width : NaN;

/** Popover / callout lines of one door in a view (R2F10d plain words): "D-07 · Women's WC door · 0.84 m",
 *  "into Women's WC 12 ± 2 · out 11 ± 2 crossings/h", "0.4 people per minute per metre of clear width"; an open edge has
 *  no rate. The rate is computed from the unscaled counts (`norm.k`, R4-FIX5a); scaled counts carry the norm label. */
export function doorLines(g: DoorGeom, view: FlowView, inn: Stat, out: Stat, norm?: { k: number; label: string }): string[] {
  const unit = crossingsUnit(view) + (norm?.label ?? '');
  const head = g.open ? `${g.code} · open edge of ${g.between} · ${fmt(g.width, 1)} m` : `${g.code} · ${g.between} ${g.noun} · ${fmt(g.width, 2)} m clear`;
  const r = doorRate(g, view, inn, out, norm?.k);
  return [head, `into ${g.name} ${fmtCount(inn)} · out ${fmtCount(out)} ${unit}`, ...(Number.isFinite(r) ? [`${fmt(r, 1)} ${rateUnit(g.noun)} (all people, not per 100)`] : [])];
}

/** Wrap a name to at most two lines of `max` characters at word breaks (R4-FIX9d: never an ellipsis). */
export function wrapName(s: string, max = 30): string[] {
  if (s.length <= max) return [s];
  const words = s.split(' ');
  let a = '';
  while (words.length && (a ? `${a} ${words[0]}` : words[0]).length <= max) a = a ? `${a} ${words.shift()}` : words.shift()!;
  if (!a) a = words.shift()!;
  return [a, words.join(' ')].filter(Boolean);
}

/** "an hour", "an hour (day mean)", "a day", "so far" (+ the norm label): a view's unit in words. */
export const peopleUnit = (view: Pick<FlowView, 'per' | 'window'>, norm?: { label: string }) => `${view.per === 'hour' ? (view.window === 'day' ? ' an hour (day mean)' : ' an hour') : view.per === 'day' ? ' a day' : ' so far'}${norm?.label ?? ''}`;

/** Callout lines for the gutter (owner 2026-11-03, asking what "D-14 · 1.17 m" was trying to communicate): the door by
 *  what it joins (wrapped, R4-FIX9d), how many people went through in the view's unit (`count` replaces that line for
 *  the ringed door: its headline verbatim, R5-FIX5), its clear width and whether anyone had to wait there. The code,
 *  the in / out split and the rate stay in the popover (doorLines); the arrows on the plan show the direction. */
export function calloutLines(g: DoorGeom, view: FlowView, inn: Stat, out: Stat, norm?: { k: number; label: string }, f?: Pick<DoorFlow, 'all' | 'wait'>, count?: string): string[] {
  const both = g.between.replace(' ↔ ', ' and '), noun = g.noun[0].toUpperCase() + g.noun.slice(1);
  const head = g.open ? `Open edge of ${both}` : g.between.includes(' ↔ ') ? `${noun} between ${both}` : `${noun} into ${g.name}`;
  // Two seeds' totals have no exact range from their parts: the sum's mean alone unless the view carries `all`.
  const all = f?.all ?? (inn.n === 1 && out.n === 1 ? { ...inn, mean: inn.mean + out.mean } : { ...inn, mean: inn.mean + out.mean, ci: NaN });
  const w = f?.wait, when = view.per === 'so far' ? ' so far' : view.window === 'day' ? ' a day' : ' in that hour';
  // No wait data (a run set cached before waits were kept): the width alone, never an unfounded "nobody had to wait".
  const width = g.open ? [`${fmt(g.width, 1)} m wide`] : !w ? [`${fmt(g.width, 2)} m clear`] : w.n.mean < 0.5 ? [`${fmt(g.width, 2)} m clear · nobody had to wait`] : [`${fmt(g.width, 2)} m clear`, `${fmtCount(w.n)} waited${when}, longest ${fmt(w.longest, 0)} s`];
  return [...wrapName(head), count ?? `${fmtCount(all)} people${peopleUnit(view, norm)}`, ...width];
}
interface Callout { lines: string[]; x: number; y: number; roomId: string; /** Pinned first, highlighted (the named door, R4-FIX4a). */ named?: boolean; accent?: string }

/** Door arrows (R4-FIX10a, R4-FIX4b): small dark triangles just outside the wall line, one pointing into the named room
 *  (on the far side) and one pointing out (on the room side), size and ink on the door-arrow grey ramp of their own scale
 *  top. Returns the callouts of the busiest drawn doors (at most `labels`, the named door always first); every door with
 *  crossings is a hit. */
function drawDoors(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, _phase: number, labels: number, thr: number, faint: boolean, _dashes: boolean, fade = 1, hits = true, wk = 1, frozen?: readonly string[], norm?: { k: number; label: string }, named?: string, raised = false, namedTag?: string): Callout[] {
  if (!(max > 0) || fade <= 0) return [];
  const geo = doorGeom(plan), onLevel = plan.doors.filter((d) => d.level === levelId && view.doors.has(d.id));
  ctx.save(); ctx.globalAlpha = (faint ? 0.6 : 0.95) * fade;
  for (const d of onLevel) {
    const g = geo.get(d.id)!, f = view.doors.get(d.id)!;
    const inDir = g.namedIsB ? 1 : -1;
    for (const [which, n] of [['in', (g.namedIsB ? f.ab : f.ba).mean], ['out', (g.namedIsB ? f.ba : f.ab).mean]] as const) {
      if (!(n >= thr) || n <= 0) continue;
      const s = which === 'in' ? inDir : -inDir, nx = g.nb[0] * s, ny = g.nb[1] * s; // direction of travel
      const u = n / max, size = doorArrowPx(u) * Math.max(1, wk * 0.6) * (raised ? 1.4 : 1);
      // In: on the far side, pointing into the room; out: on the room side, pointing out — both 0.45 m off the wall line.
      const o = (which === 'in' ? 1 : -1) * Math.min(0.3, g.width / 4), off = 0.45 + size / v.scale / 2;
      const [cx, cy] = toScreen(v, g.m[0] + g.t[0] * o + (which === 'in' ? -nx : nx) * off, g.m[1] + g.t[1] * o + (which === 'in' ? -ny : ny) * off);
      const sx = nx, sy = -ny; // screen direction (y down)
      ctx.beginPath(); chevron(ctx, cx + sx * size * 0.5, cy + sy * size * 0.5, sx, sy, size, size * (raised ? 0.75 : 0.55));
      ctx.fillStyle = doorArrowInk(u); ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = WHITE; ctx.stroke();
      placed.push([cx - size, cy - size, cx + size, cy + size]);
    }
  }
  ctx.restore();
  if (!hits) return [];
  const zero = { n: 1, mean: 0, sd: 0, ci: NaN, exact: false };
  const ranked = onLevel.map((d) => ({ d, f: view.doors.get(d.id)! })).filter(({ f }) => f.ab.mean + f.ba.mean > 0).sort((a, b) => (b.f.ab.mean + b.f.ba.mean) - (a.f.ab.mean + a.f.ba.mean));
  // The callout set: the busiest drawn doors of the window, or the time-lapse's frozen set (R3-FIX4d), in that order; the
  // named door of the readout always first (R4-FIX4a).
  let pick = frozen ? frozen.flatMap((id) => { const d = plan.doors.find((x) => x.id === id && x.level === levelId); return d ? [{ d, f: view.doors.get(id) ?? { ab: zero, ba: zero } }] : []; })
    : ranked.filter(({ f }) => Math.max(f.ab.mean, f.ba.mean) >= thr);
  const nd = named ? plan.doors.find((x) => x.id === named && x.level === levelId) : undefined;
  if (nd) pick = [{ d: nd, f: view.doors.get(nd.id) ?? { ab: zero, ba: zero } }, ...pick.filter((x) => x.d.id !== nd.id)];
  const out: Callout[] = [];
  for (const { d, f } of pick.slice(0, Math.max(labels, nd ? 1 : 0))) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, outS = g.namedIsB ? f.ba : f.ab;
    const [x, y] = toScreen(v, g.m[0], g.m[1]);
    // The ringed door's callout carries the headline number verbatim (R5-FIX5), as its count line.
    out.push({ lines: calloutLines(g, view, inn, outS, norm, f, d.id === named ? namedTag : undefined), x, y, roomId: g.roomId, named: d.id === named });
  }
  for (const { d, f } of ranked) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, outS = g.namedIsB ? f.ba : f.ab;
    const [x, y] = toScreen(v, g.m[0], g.m[1]), lines = doorLines(g, view, inn, outS, norm);
    movementHits.push({ x, y, r: 10, text: lines.join(' · '), kind: 'door', lines });
  }
  // The named door's ring is drawn by drawBusiest (R5-FIX5: always, whatever layers are on).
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
 * box down past the fixed obstacles, pins and the boxes above it; a box that no longer fits is left to hover and the
 * readout. Returns the boxes drawn. Pinned boxes (the named door) are placed first.
 */
export function gutterCallouts(anchors: readonly { x: number; y: number; w: number; h: number; first?: boolean }[], plate: Rect, W: number, H: number, taken: readonly Rect[]): ({ box: Rect; side: 'r' | 'l' } | null)[] {
  const wMax = Math.max(0, ...anchors.map((a) => a.w));
  const side: 'r' | 'l' = W - plate[2] - 16 >= wMax || W - plate[2] >= plate[0] ? 'r' : 'l';
  const x = side === 'r' ? Math.min(W - wMax - 6, plate[2] + 14) : Math.max(6, plate[0] - 14 - wMax);
  const out: ({ box: Rect; side: 'r' | 'l' } | null)[] = anchors.map(() => null);
  const used: Rect[] = [];
  const place = (i: number, floorY: number): number => {
    const a = anchors[i], bx = side === 'r' ? x : x + wMax - a.w;
    let y = Math.max(floorY, a.y - a.h / 2);
    for (let k = 0; k < 60; k++) {
      const r: Rect = [bx, y, bx + a.w, y + a.h];
      const hit = [...taken, ...used].find(([p, q, s2, t]) => r[0] < s2 && r[2] > p && r[1] < t && r[3] > q);
      if (!hit) break;
      y = hit[3] + 4;
    }
    if (y + a.h > H - 4) return floorY;
    const box: Rect = [bx, y, bx + a.w, y + a.h];
    used.push(box); out[i] = { box, side };
    return y + a.h + 4;
  };
  // Pinned first, at their own height; then the rest in screen-y order.
  for (let i = 0; i < anchors.length; i++) if (anchors[i].first) place(i, 4);
  const order = anchors.map((_, i) => i).filter((i) => !anchors[i].first).sort((i, j) => anchors[i].y - anchors[j].y);
  let floorY = 4;
  for (const i of order) floorY = place(i, floorY);
  return out;
}
/** Callouts on a 92 % white plate in the gutter (R3-FIX4d), above the trails; leaders as coloured dashed elbows that
 *  never read as walls (R4-FIX8d). */
function drawCallouts(ctx: CanvasRenderingContext2D, cs: Callout[], plate: Rect, inset = 0, avoid: readonly Rect[] = []) {
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1) - inset;
  const sizes = cs.map((c) => boxSize(ctx, c.lines));
  const placedBoxes = gutterCallouts(cs.map((c, i) => ({ x: c.x, y: c.y, ...sizes[i], first: c.named })), plate, W, H, [...fixedObstacles(W, H), ...extraObstacles, ...avoid]);
  cs.forEach((c, i) => {
    const pb = placedBoxes[i];
    if (!pb) return;
    const { box, side } = pb, my = (box[1] + box[3]) / 2, ex = side === 'r' ? box[0] : box[2], gx = side === 'r' ? box[0] - 8 : box[2] + 8;
    const col = c.named ? SELECTION : c.accent ?? DOOR_ARROW[3];
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.globalAlpha = 0.85; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(gx, c.y); ctx.lineTo(gx, my); ctx.lineTo(ex, my); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(c.x, c.y, 2.5, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill(); ctx.restore();
    placed.push(box); calloutRects.push(box); calloutRooms.add(c.roomId);
    drawBox(ctx, box, c.lines, c.named ? SELECTION : INK.secondary, undefined, 0.92);
    movementHits.push({ x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, r: Math.max(10, (box[3] - box[1]) / 2), box, text: c.lines.join(' · '), kind: 'door', lines: c.lines });
  });
}
/** Extra obstacles for the next drawMovement call (pins, in screen px); set by the caller. */
export const extraObstacles: Rect[] = [];

/** Destination ribbons: zone → destination, width = trips, bundled towards each destination. Returns the destination
 *  callouts (the top 6), routed to the right gutter with the door callouts (R4-FIX5c); counts carry the norm label
 *  (R4-FIX5b). `filter` keeps one desk zone (and destination) only (R4-FIX1c). */
function drawRibbons(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, minShare: number, norm?: { label: string }, filter?: { zone: string; dest?: string }, mark?: { zone: string; label: string }): Callout[] {
  const rs = view.ribbons.filter((r) => r.level === levelId && r.trips > 0 && (filter ? r.zone === filter.zone && (!filter.dest || r.dest === filter.dest) : r.trips >= minShare * max));
  if (!rs.length || !(max > 0)) return [];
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
  for (const p of zones.values()) { const [x, y] = toScreen(v, p[0], p[1]); ctx.beginPath(); ctx.arc(x, y, Math.max(3, 0.35 * v.scale), 0, 2 * Math.PI); ctx.fillStyle = HALO; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK.secondary; ctx.stroke(); }
  ctx.restore();
  // The top desk zone the readout names, pinned (R4-FIX4e).
  const mz = mark ? view.ribbons.find((r) => r.zone === mark.zone && r.level === levelId) : undefined;
  if (mz && mark) {
    const [x, y] = toScreen(v, mz.from[0], mz.from[1]), rr = Math.max(7, 0.6 * v.scale);
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, rr, 0, 2 * Math.PI); ctx.lineWidth = 3; ctx.strokeStyle = SELECTION; ctx.stroke();
    ctx.font = `600 11px ${FONT}`; ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.lineJoin = 'round'; ctx.strokeText(mark.label, x + rr + 4, y - rr); ctx.fillStyle = SELECTION; ctx.fillText(mark.label, x + rr + 4, y - rr); ctx.restore();
  }
  const unit = `${view.per === 'hour' ? 'trips/h' : view.per === 'day' ? 'trips/day' : 'trips so far'}${norm?.label ?? ''}`;
  const dests = [...byDest.entries()].map(([k, g]) => {
    const n = g[0].v.length, per = Array.from({ length: n }, (_, i) => g.reduce((s, r) => s + (r.v[i] ?? 0), 0));
    return { k, g, s: n > 1 ? statOf(per) : { n: 1, mean: per[0] ?? 0, sd: 0, ci: NaN, exact: false } };
  }).sort((a, b) => b.s.mean - a.s.mean);
  const out: Callout[] = [];
  for (const { g, s } of dests.slice(0, 6)) {
    const r = g[0], [x, y] = toScreen(v, r.to[0], r.to[1]);
    ctx.beginPath(); ctx.arc(x, y, Math.max(3, 0.3 * v.scale), 0, 2 * Math.PI); ctx.fillStyle = PURPOSE_COLOUR[r.purpose]; ctx.fill();
    const where = r.dest === 'leave' ? `leave via ${roomName(plan, r.via)}` : `${roomName(plan, r.dest)}${r.crossLevel ? ` (${r.destLevel}, via ${roomName(plan, r.via)})` : ''}`;
    out.push({ lines: [...wrapName(where), `${fmtCount(s)} ${unit} from desks`], x, y, roomId: r.dest, accent: PURPOSE_COLOUR[r.purpose] });
  }
  return out;
}

/** Walker trails (fading by age, ease-out) and heads coloured by purpose, each on a 1.5 px white halo; people staying
 *  shown as small grey dots. Trail width max(2.5 px, 0.22 m), head radius max(4 px, 0.3 m) (P6 review round 1, V8). */
function drawTrails(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number, marks: boolean, span = TRAIL_S, walls?: WallIndex) {
  const f = frameAt(store, t), M = store.max_actors;
  ctx.save();
  if (marks) {
    const rd = Math.max(1.6, 0.18 * v.scale);
    ctx.fillStyle = STAYING;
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
    ctx.strokeStyle = pass === 'halo' ? WHITE : PURPOSE_COLOUR[tr.purpose] ?? INK.muted; ctx.lineWidth = pass === 'halo' ? w + 3 : w;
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
    ctx.beginPath(); ctx.arc(x, y, rh + 1.5, 0, 2 * Math.PI); ctx.fillStyle = WHITE; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, rh, 0, 2 * Math.PI);
    ctx.fillStyle = PURPOSE_COLOUR[tr?.purpose ?? 0]; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  }
  ctx.restore();
}
/** People walking now on a level (trail count, R4-FIX4d "showing the N people walking at hh:mm"). */
export function walkingAt(store: TrajectoryStore, t: number, levelIndex?: number): number {
  const f = frameAt(store, t);
  let n = 0;
  for (let i = 0; i < store.max_actors; i++) { const o = 2 + 6 * i, st = f[o + 5]; if (!Number.isNaN(f[o]) && st >= 1 && st <= 5 && (levelIndex === undefined || f[o + 2] === levelIndex)) n++; }
  return n;
}

/** Trails only (no heads / staying dots): the Replay tab, where the actor layer draws the people; `span` = the Flow
 *  tab's trail length (one length on both tabs, R3-FIX6a). */
export function drawTrailsLayer(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number, span = TRAIL_S, plan?: Plan) {
  drawTrails(ctx, v, store, levelIndex, t, false, span, plan ? wallIndex(plan, plan.levels[levelIndex]?.id ?? '') : undefined);
}

/** Spotlight (R4-FIX1c): a pulsing halo along a link polyline or around a desk zone for SPOT_MS after it was set. */
export const SPOT_MS = 2000;
function drawSpot(ctx: CanvasRenderingContext2D, v: View, spot: NonNullable<MovementOverlay['spot']>, level: string) {
  if (spot.level !== level) return;
  const age = (typeof performance !== 'undefined' ? performance.now() : 0) - spot.t0;
  // Pulses for SPOT_MS, then stays as a thin ring until the view changes.
  const pulse = age < SPOT_MS ? 0.5 + 0.5 * Math.sin((age / 1000) * 2 * Math.PI * 1.5) : 0.35;
  ctx.save(); ctx.strokeStyle = SELECTION; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.25 + 0.5 * pulse; ctx.lineWidth = 8 + 10 * pulse;
  if (spot.pts && spot.pts.length > 1) {
    ctx.beginPath();
    spot.pts.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  } else if (spot.pts?.length === 1) {
    const [x, y] = toScreen(v, spot.pts[0][0], spot.pts[0][1]);
    ctx.beginPath(); ctx.arc(x, y, 12 + 8 * pulse, 0, 2 * Math.PI); ctx.lineWidth = 3; ctx.stroke();
  }
  if (spot.box) {
    const [x0, y0] = toScreen(v, spot.box[0], spot.box[3]), [x1, y1] = toScreen(v, spot.box[2], spot.box[1]);
    ctx.lineWidth = 2 + 2 * pulse; ctx.setLineDash([6, 4]); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
  }
  ctx.restore();
}

/** Popover words of a flow-line leg (R5-FIX3), in the window drawn: "41 people/h at the peak hour", "12 people/h on
 *  average over the day", "312 people so far". */
export function lineHitText(view: FlowView, normLabel = ''): (n: number) => string {
  const b = (n: number) => fmt(n, n < 10 ? 1 : 0);
  if (view.window === 'peak') return (n) => `${b(n)} people/h${normLabel} at the peak hour`;
  if (view.window === 'day') return (n) => `${b(n)} people/h${normLabel} on average over the day`;
  return (n) => `${b(n)} people so far${normLabel}`;
}
/** The space a route ends in (its downstream end): a non-circulation room there, else the room a door within 2.5 m
 *  serves. */
function endSpace(plan: Plan, level: string, p: Pt): Plan['rooms'][number] | undefined {
  const room = plan.rooms.find((r) => r.level === level && inPoly(r.polygon, p[0], p[1]));
  if (room && !room.is_circulation) return room;
  const geo = doorGeom(plan);
  let best: { d: number; id: string } | null = null;
  for (const d of plan.doors) { if (d.level !== level) continue; const g = geo.get(d.id); if (!g) continue; const dd = Math.hypot(g.m[0] - p[0], g.m[1] - p[1]); if (dd < 2.5 && (!best || dd < best.d)) best = { d: dd, id: g.roomId }; }
  const named = best ? plan.rooms.find((r) => r.id === best!.id) : undefined;
  return named && !named.is_circulation ? named : undefined;
}
/** The ring of the busiest item (R5-FIX5): a 14 px ring on a door, or a steady halo along a corridor's route. */
function drawBusiest(ctx: CanvasRenderingContext2D, v: View, b: NonNullable<MovementOverlay['busiest']>) {
  ctx.save(); ctx.strokeStyle = SELECTION; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (b.kind === 'link' && b.pts.length > 1) {
    ctx.globalAlpha = 0.4; ctx.lineWidth = 12; ctx.beginPath();
    b.pts.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  }
  const [x, y] = toScreen(v, b.p[0], b.p[1]);
  ctx.globalAlpha = 0.85; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 14, 0, 2 * Math.PI); ctx.stroke();
  ctx.restore();
}

/** Everything above the walls (presence heat is drawn under them by the renderer). */
export function drawMovement(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelIndex: number, ov: MovementOverlay) {
  placed = []; movementHits.length = 0; calloutRects.length = 0; calloutRooms.clear(); movementRingRooms.clear();
  const lvl = plan.levels[levelIndex];
  if (!ov.on || !lvl) return;
  const S = ov.show, view = ov.view, ms = minShareOf(view, S), dashes = ov.dashes !== false;
  const thr = Math.max(clipOf(ov, view), (ov.minLineShare ?? 0) * ov.scale.flowMax);
  const doorMax = ov.scale.doorMax ?? ov.scale.flowMax, dthr = doorClipOf(ov, view);
  const lo = { chevrons: ov.chevrons, fixedAlpha: ov.fixedAlpha };
  // Trails lead when on: lines and door arrows step back.
  const trailsOn = !!ov.store && S.trails && Number.isFinite(ov.t);
  const rv = ov.ribbonView ?? view;
  const ribbonCallouts = rv && S.ribbons && !ov.doorsOnly ? drawRibbons(ctx, v, plan, rv, lvl.id, ov.scale.ribbonMax, ms, ov.norm, ov.ribbonFilter, ov.zoneMark) : [];
  const fade = ov.prev ? Math.max(0, Math.min(1, ov.fade ?? 1)) : 1;
  if (ov.prev && fade < 1) {
    const pthr = clipOf(ov, ov.prev);
    if (S.lines && !ov.doorsOnly) drawLines(ctx, v, plan, ov.prev, lvl.id, ov.scale.flowMax, ov.phase, pthr, trailsOn, dashes, 1 - fade, 1, lo);
    if (S.doors) drawDoors(ctx, v, plan, ov.prev, lvl.id, doorMax, ov.phase, 0, doorClipOf(ov, ov.prev), trailsOn, dashes, 1 - fade, false);
  }
  const wk = ov.widthK ?? 1;
  if (view && S.lines && !ov.doorsOnly) {
    // "So far" (R4-FIX10c): the cumulative lines at 30 %, the last 30 sim-min on top at full strength (same scale).
    const hitsText = ov.doorLabels > 0 ? lineHitText(view, ov.norm?.label ?? '') : undefined;
    if (ov.recent) { drawLines(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, thr, trailsOn, false, fade, wk, { ...lo, alphaK: 0.3, hits: hitsText }); drawLines(ctx, v, plan, ov.recent, lvl.id, ov.scale.flowMax, ov.phase, thr, trailsOn, dashes, fade, wk, lo); }
    else drawLines(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, thr, trailsOn, dashes, fade, wk, { ...lo, hits: hitsText });
  }
  const callouts = view && S.doors ? drawDoors(ctx, v, plan, view, lvl.id, doorMax, ov.phase, ov.doorLabels, dthr, trailsOn, dashes, fade, ov.doorLabels > 0, wk, ov.calloutDoors, ov.norm, ov.namedDoor, !!ov.doorsOnly, ov.busiest?.kind === 'door' ? ov.busiest.tag : undefined) : [];
  // The busiest is always ringed (R5-FIX5), the private-offices plan included: a ring on its door, or a halo along its corridor's route
  // with a gutter tag; the rooms it names are labelled first (R5-FIX7).
  const ring = ov.busiest && ov.busiest.level === lvl.id ? ov.busiest : undefined;
  if (ring) {
    drawBusiest(ctx, v, ring);
    for (const id of ring.rooms) movementRingRooms.add(id);
    if (ring.kind === 'link' && ov.doorLabels > 0) { const [x, y] = toScreen(v, ring.p[0], ring.p[1]); callouts.unshift({ lines: [...wrapName(ring.name.replace(/^the /, '')), ring.tag], x, y, roomId: ring.rooms[0] ?? '', named: true }); }
  }
  if (trailsOn && !ov.doorsOnly) drawTrails(ctx, v, ov.store!, levelIndex, ov.t, ov.peopleMarks !== false, ov.trailS ?? TRAIL_S, wallIndex(plan, lvl.id));
  if (ov.spot) drawSpot(ctx, v, ov.spot, lvl.id);
  const pts = plan.rooms.filter((r) => (ov.splitFloor ? ov.splitFloor.levels.includes(r.level) : r.level === lvl.id)).flatMap((r) => r.polygon.map((q) => toScreen(v, q[0], q[1])));
  const plate: Rect = pts.length ? [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))] : [0, 0, 0, 0];
  // Door and ribbon callouts share the right-hand gutter (R4-FIX5c); none in 3D (doorLabels 0).
  if (ov.doorLabels > 0) drawCallouts(ctx, [...callouts, ...ribbonCallouts], plate, ov.bottomInset ?? 0, ov.splitFloor?.avoid);
  const w = ctx.canvas.width / (ctx.getTransform().a || 1), h = ctx.canvas.height / (ctx.getTransform().d || 1) - (ov.bottomInset ?? 0);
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
