// Animated flow layers (P6 legibility fix, owner 2026-10-19; P6 review round 1): directional flow lines, door arrows
// with counts, walker trails coloured by trip purpose, destination ribbons, and presence heat that builds up during the
// time-lapse. Drawn on the plan canvas at true scale (positions); widths encode measured volume on one linear scale per
// view. Direction reads in a still image from a filled chevron at the downstream end of every line; dashes also move in
// the direction of travel at a constant 1.34 m/s of plan (A), phase-locked to world position so they line up across
// cells: the motion shows direction only — volume is the width, never the dash speed. Shared by the 2D plan, the 3D
// floor overlay and the A/B panels.
import { PURPOSES, PURPOSE_LABEL, SECTORS, frameAt, trailsAt, type Plan, type Pt, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { FlowLevelView, FlowView, RibbonView } from '../app/flow/model';
import type { PresenceGrid } from '@behavior-sim/sim-core';
import { statOf, type Stat } from '../app/design/stats';
import { fmt } from '../charts/format';
import { FLOW_INK, FLOW_LINE, INK, PURPOSE_COLOUR, RAMP, rampAt } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { paintCells } from './grid';
import type { Hit } from './design';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
/** Hover hits of the last drawMovement call (door callouts shown or hidden); read by the plan renderer. */
export const movementHits: Hit[] = [];
/** Dash speed on the plan (A): mean free walking speed, constant. */
export const DASH_MPS = 1.34;
/** Widest flow line / door arrow at the scale top [m of plan]: walls stay the heaviest ink (P6 review round 1, A10). */
export const LINE_MAX_M = 0.5;
/** Widest ribbon at the scale top (m). */
export const RIBBON_MAX_M = 1.2;
/** Lines, arrows and ribbons under this share of the scale top are not drawn in the peak-hour and whole-day views
 *  (stated in the legend); MIN_SHARE_ALL with the "all" toggle and in the time-lapse ("so far"). */
export const MIN_SHARE = 0.10;
export const MIN_SHARE_ALL = 0.03;
export const TRAIL_S = 20;
/** Door callouts per 200 × 200 px region of the canvas (the busiest; the rest on hover). */
export const DOOR_LABELS_PER_REGION = 4;

export interface MovementShow { lines: boolean; doors: boolean; ribbons: boolean; trails: boolean; heat: boolean; /** Draw down to MIN_SHARE_ALL in every window. */ all?: boolean }
export const DEFAULT_SHOW: MovementShow = { lines: true, doors: true, ribbons: false, trails: true, heat: false, all: false };

export interface MovementOverlay {
  on: boolean;
  show: MovementShow;
  view: FlowView | null;
  /** Scale tops (a comparison passes the max of both options). */
  scale: { flowMax: number; ribbonMax: number };
  /** Clock time (sim s) for trails and people; NaN = none. */
  t: number;
  /** Wall seconds since the animation started (dash phase); 0 = still. */
  phase: number;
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
}

export const EMPTY_MOVEMENT: MovementOverlay = { on: false, show: DEFAULT_SHOW, view: null, scale: { flowMax: 0, ribbonMax: 0 }, t: NaN, phase: 0, store: null, doorLabels: 6 };

/** Share of the scale top under which nothing is drawn in this view. */
export const minShareOf = (view: FlowView | null, show: MovementShow) => (show.all || view?.window === 'clock' ? MIN_SHARE_ALL : MIN_SHARE);

// ---------------------------------------------------------------------------------------------------------------

type Rect = [number, number, number, number];
let placed: Rect[] = [];
const overlaps = (r: Rect) => placed.some(([a, b, c, d]) => r[0] < c && r[2] > a && r[1] < d && r[3] > b);
/** A callout box placed below its preferred spot until it overlaps nothing; a 1 px leader to the anchor when it moved
 *  more than 12 px. Returns the box. */
function label(ctx: CanvasRenderingContext2D, x: number, y0: number, lines: string[], accent?: string, anchor?: [number, number], skipIfBlocked = false): Rect | null {
  ctx.font = `600 11px ${FONT}`;
  const w = Math.max(...lines.map((l, i) => { ctx.font = `${i === 0 ? 600 : 400} 11px ${FONT}`; return ctx.measureText(l).width; })) + 10, h = 14 * lines.length + 4;
  let y = y0;
  for (let k = 0; k < 40 && overlaps([x, y, x + w, y + h]); k++) y += 8;
  if (skipIfBlocked && overlaps([x, y, x + w, y + h])) return null; // no free spot: hover only
  const box: Rect = [x, y, x + w, y + h];
  placed.push(box);
  if (anchor && Math.abs(y - y0) > 12) {
    const ex = Math.max(x, Math.min(x + w, anchor[0])), ey = Math.max(y, Math.min(y + h, anchor[1]));
    ctx.strokeStyle = INK.secondary; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(anchor[0], anchor[1]); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(252,252,251,0.94)'; ctx.strokeStyle = accent ?? INK.axis; ctx.lineWidth = 1;
  ctx.fillRect(x, y, w, h); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  lines.forEach((l, i) => { ctx.font = `${i === 0 ? 600 : 400} 11px ${FONT}`; ctx.fillStyle = i === 0 ? INK.primary : INK.secondary; ctx.fillText(l, x + 5, y + 13 + 14 * i); });
  return box;
}

/** Door crossings unit of a view. */
export const crossingsUnit = (v: FlowView) => (v.per === 'hour' ? 'crossings/h' : v.per === 'day' ? 'crossings/day' : 'crossings so far');
/** "84 ± 6" (N seeds), "84" (one seed / exact count). */
export const fmtCount = (s: Stat) => (Number.isFinite(s.ci) && s.n > 1 ? `${fmt(s.mean, 0)} ± ${fmt(s.ci, 0)}` : fmt(s.mean, 0));

function dashFor(ctx: CanvasRenderingContext2D, periodPx: number, phase: number, scale: number, worldPx = 0) {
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
/** Per cell × sector: [cx, cy, ux, uy, t0, t1] — the line c + t·u, t ∈ [t0, t1], clipped to its 2 m cell and to the room
 *  its mean point lies in (so no stroke crosses a wall); NaN in cx = not drawable. */
const geoCache = new WeakMap<Float32Array, Float32Array>();
function lineGeometry(plan: Plan, L: FlowLevelView): Float32Array {
  let g = geoCache.get(L.dir);
  if (g) return g;
  const C = L.cell, n = L.cols * L.rows * SECTORS, rooms = plan.rooms.filter((r) => r.level === L.id);
  g = new Float32Array(n * 6).fill(NaN);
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
    g.set([cx, cy, ux, uy, t0, t1], j * 6);
  }
  geoCache.set(L.dir, g);
  return g;
}

/** Directional flow lines: one segment per cell and heading sector along the measured mean heading, keep-right offset,
 *  one saturated non-wall hue with alpha by volume, a chevron at the downstream end (P6 review round 1, V1 / A10). */
function drawLines(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, minShare: number, faint: boolean) {
  const L = view.levels.find((l) => l.id === levelId);
  if (!L || !(max > 0)) return;
  const geo = lineGeometry(plan, L), C = L.cell, cellPx = C * v.scale;
  const groups = new Map<string, number[]>();
  for (let j = 0; j < L.cols * L.rows * SECTORS; j++) {
    const n = L.counts[j];
    if (!(n >= minShare * max) || n <= 0 || Number.isNaN(geo[j * 6])) continue;
    const [cx, cy, ux, uy, t0, t1] = geo.subarray(j * 6, j * 6 + 6);
    const u = n / max, wPx = Math.max(0.75, u * LINE_MAX_M * v.scale), wM = wPx / v.scale;
    const off = wM / 2 + 0.04, ox = uy * off, oy = -ux * off; // right of travel
    const ax = cx + ux * t0 + ox, ay = cy + uy * t0 + oy, bx = cx + ux * t1 + ox, by = cy + uy * t1 + oy;
    const [sa, sb] = toScreen(v, ax, ay), [ea, eb] = toScreen(v, bx, by);
    const period = Math.max(6, wPx > cellPx / 6 ? cellPx : cellPx / 2);
    // Dash phase from the world position along the heading (lines up across cells), quantised to 1/8 period for batching.
    const ob = Math.round((((((ax * ux + ay * uy) * v.scale) % period) + period) % period) / period * 8) % 8;
    const alpha = faint ? 0.35 : Math.round((0.35 + 0.6 * Math.sqrt(u)) * 10) / 10;
    const key = `${alpha}:${Math.round(wPx * 2) / 2}:${Math.round(period)}:${ob}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(sa, sb, ea, eb);
  }
  ctx.save(); ctx.lineCap = 'butt'; ctx.strokeStyle = FLOW_LINE; ctx.fillStyle = FLOW_LINE;
  for (const [key, pts] of [...groups.entries()].sort((a, b) => parseFloat(a[0].split(':')[1]) - parseFloat(b[0].split(':')[1]))) {
    const [alpha, w, period, ob] = key.split(':').map(Number);
    ctx.globalAlpha = alpha;
    dashFor(ctx, period, phase, v.scale, (ob / 8) * period);
    ctx.lineWidth = Math.max(0.75, w);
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

interface DoorGeom { id: string; m: Pt; nb: Pt; t: Pt; name: string; namedIsB: boolean; /** "D-07" (order on its level). */ code: string; width: number; /** Side of the named room the door is on (plan frame). */ side: string }
const doorCache = new WeakMap<Plan, Map<string, DoorGeom>>();
/** Door midpoint, unit normal pointing into room b (rooms[1]), the name of its non-circulation side, a short code, the
 *  clear width and the side of the named room it opens from (plan frame +x / −x / +y / −y; north is not in contract 1). */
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
    const k = (perLevel.get(d.level) ?? 0) + 1; perLevel.set(d.level, k);
    c.set(d.id, { id: d.id, m, nb, t, name: named?.label ?? named?.id ?? d.id, namedIsB: pickB, code: `D-${String(k).padStart(2, '0')}`, width: len, side });
  }
  doorCache.set(plan, c);
  return c;
}

/** Door arrows: one in-arrow and one out-arrow per door (into / out of the named room), 0.4 m either side of the door
 *  centre, width by count on the line scale, in flow ink; callouts on the busiest DOOR_LABELS_PER_REGION doors per
 *  200 × 200 px, the rest on hover (P6 review round 1, A7 / V7 / DS9). */
function drawDoors(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, labels: number, minShare: number, faint: boolean) {
  if (!(max > 0)) return;
  const geo = doorGeom(plan), onLevel = plan.doors.filter((d) => d.level === levelId && view.doors.has(d.id));
  ctx.save(); ctx.lineCap = 'butt'; ctx.globalAlpha = faint ? 0.5 : 1;
  const arrow = (from: Pt, to: Pt, wPx: number, colour: string) => {
    const [ax, ay] = toScreen(v, from[0], from[1]), [bx, by] = toScreen(v, to[0], to[1]);
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, head = Math.max(5, wPx * 1.6);
    ctx.strokeStyle = colour; ctx.lineWidth = wPx;
    dashFor(ctx, Math.max(6, l / 2), phase, v.scale);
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
      const u = n / max, wPx = Math.max(1, u * LINE_MAX_M * v.scale);
      const o = (which === 'in' ? 1 : -1) * Math.min(0.4, g.width / 2), ox = g.t[0] * o, oy = g.t[1] * o, L = 0.9;
      const ci = Math.min(FLOW_INK.length - 1, 1 + Math.floor(Math.sqrt(u) * (FLOW_INK.length - 1)));
      arrow([g.m[0] - nx * L + ox, g.m[1] - ny * L + oy], [g.m[0] + nx * L + ox, g.m[1] + ny * L + oy], wPx, FLOW_INK[ci]);
    }
  }
  ctx.restore();
  // Callouts: busiest first, only doors whose arrows are drawn, at most `labels` in all and DOOR_LABELS_PER_REGION per
  // 200 × 200 px; every door with crossings is a hover hit.
  const unit = crossingsUnit(view), perRegion = new Map<string, number>(), W = ctx.canvas.width / (ctx.getTransform().a || 1);
  const ranked = onLevel.map((d) => ({ d, f: view.doors.get(d.id)! })).filter(({ f }) => f.ab.mean + f.ba.mean > 0).sort((a, b) => (b.f.ab.mean + b.f.ba.mean) - (a.f.ab.mean + a.f.ba.mean));
  let shown = 0;
  for (const { d, f } of ranked) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, out = g.namedIsB ? f.ba : f.ab;
    const [x, y] = toScreen(v, g.m[0], g.m[1]);
    const pm = view.per === 'hour' && g.width > 0 ? ` · ${fmt((inn.mean + out.mean) / 60 / g.width, 1)} p/min/m` : '';
    const name = g.name.replace(/^Proposed\s+/i, '');
    const lines = [`${g.code} · ${fmt(g.width, 2)} m · ${name}${g.side ? ` ${g.side.replace(' side', '')}` : ''}`, `in ${fmtCount(inn)} · out ${fmtCount(out)} ${unit}${pm}`];
    const key = `${Math.floor(x / 200)}:${Math.floor(y / 200)}`, n = perRegion.get(key) ?? 0;
    const drawn = Math.max(inn.mean, out.mean) >= minShare * max;
    if (drawn && shown < labels && n < DOOR_LABELS_PER_REGION) {
      ctx.font = `600 11px ${FONT}`;
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 10;
      if (label(ctx, x + 10 + w > W - 4 ? x - 10 - w : x + 10, y - 22, lines, INK.secondary, [x, y], true)) { perRegion.set(key, n + 1); shown++; }
    }
    movementHits.push({ x, y, r: 10, text: lines.join(' · ') });
  }
}

/** Destination ribbons: zone → destination, width = trips, bundled towards each destination, dashes run to it. */
function drawRibbons(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, minShare: number) {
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
    if (w < 3) continue;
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
  const names = new Map(plan.rooms.map((r) => [r.id, r.label ?? r.id]));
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
  placed = []; movementHits.length = 0;
  const lvl = plan.levels[levelIndex];
  if (!ov.on || !lvl) return;
  const S = ov.show, view = ov.view, ms = minShareOf(view, S);
  // Trails lead when on: lines and door arrows step back (35 % / 50 % alpha).
  const trailsOn = !!ov.store && S.trails && Number.isFinite(ov.t);
  if (view && S.ribbons) drawRibbons(ctx, v, plan, view, lvl.id, ov.scale.ribbonMax, ov.phase, ms);
  if (view && S.lines) drawLines(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, ms, trailsOn);
  if (view && S.doors) drawDoors(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, ov.doorLabels, ms, trailsOn);
  if (trailsOn) drawTrails(ctx, v, ov.store!, levelIndex, ov.t, ov.peopleMarks !== false, ov.trailS ?? TRAIL_S);
  if (ov.stamp && ov.peopleMarks !== false) {
    const w = ctx.canvas.width / (ctx.getTransform().a || 1);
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
