// Animated flow layers (P6 legibility fix, owner 2026-10-19): directional flow lines, door arrows with counts, walker
// trails coloured by trip purpose, destination ribbons, and presence heat that builds up during the time-lapse.
// Drawn on the plan canvas at true scale (positions); widths encode measured volume on one linear scale per view.
// Dashes move in the direction of travel at a constant 1.34 m/s of plan (A): the motion shows direction only —
// volume is the width, never the dash speed. Shared by the 2D plan, the 3D floor overlay and the A/B panels.
import { PURPOSES, PURPOSE_LABEL, SECTORS, frameAt, trailsAt, type Plan, type Pt, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { FlowView, RibbonView } from '../app/flow/model';
import type { PresenceGrid } from '@behavior-sim/sim-core';
import { statOf, type Stat } from '../app/design/stats';
import { fmt } from '../charts/format';
import { FLOW_INK, INK, PURPOSE_COLOUR, RAMP, rampAt } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { paintCells } from './grid';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
/** Dash speed on the plan (A): mean free walking speed, constant. */
export const DASH_MPS = 1.34;
/** Widest flow line / door arrow at the scale top, as a share of the 2 m cell (two directions side by side fit in it). */
export const LINE_MAX_SHARE = 0.42;
/** Widest ribbon at the scale top (m). */
export const RIBBON_MAX_M = 1.2;
/** Lines and ribbons under this share of the scale top are not drawn (stated in the legend). */
export const MIN_SHARE = 0.03;
export const TRAIL_S = 20;

export interface MovementShow { lines: boolean; doors: boolean; ribbons: boolean; trails: boolean; heat: boolean }
export const DEFAULT_SHOW: MovementShow = { lines: true, doors: true, ribbons: false, trails: true, heat: false };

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
  /** Labels on the busiest doors (count). */
  doorLabels: number;
  /** Draw people as flat marks (heads, staying dots); false in 3D, where people are figures. */
  peopleMarks?: boolean;
  /** Clock text stamped top-right on the canvas (video recording, where the DOM clock is not captured). */
  stamp?: string;
}

export const EMPTY_MOVEMENT: MovementOverlay = { on: false, show: DEFAULT_SHOW, view: null, scale: { flowMax: 0, ribbonMax: 0 }, t: NaN, phase: 0, store: null, doorLabels: 6 };

// ---------------------------------------------------------------------------------------------------------------

let placed: [number, number, number, number][] = [];
function label(ctx: CanvasRenderingContext2D, x: number, y0: number, lines: string[], accent?: string) {
  ctx.font = `600 11px ${FONT}`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 10, h = 14 * lines.length + 4;
  let y = y0;
  for (let k = 0; k < 40 && placed.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b); k++) y += 8;
  placed.push([x, y, x + w, y + h]);
  ctx.fillStyle = 'rgba(252,252,251,0.94)'; ctx.strokeStyle = accent ?? INK.axis; ctx.lineWidth = 1;
  ctx.fillRect(x, y, w, h); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  lines.forEach((l, i) => { ctx.font = `${i === 0 ? 600 : 400} 11px ${FONT}`; ctx.fillStyle = i === 0 ? INK.primary : INK.secondary; ctx.fillText(l, x + 5, y + 13 + 14 * i); });
}

const unitOf = (v: FlowView) => (v.per === 'hour' ? 'p/h' : v.per === 'day' ? 'p/day' : 'people so far');
/** "84 ± 6" (N seeds), "84" (one seed / exact count). */
export const fmtCount = (s: Stat) => (Number.isFinite(s.ci) && s.n > 1 ? `${fmt(s.mean, 0)} ± ${fmt(s.ci, 0)}` : fmt(s.mean, 0));

function dashFor(ctx: CanvasRenderingContext2D, periodPx: number, phase: number, scale: number) {
  ctx.setLineDash([periodPx * 0.62, periodPx * 0.38]);
  ctx.lineDashOffset = -((phase * DASH_MPS * scale) % periodPx);
}

// ---------------------------------------------------------------------------------------------------------------

/** Presence heat (person-hours per m² so far), fixed scale = whole-day 98th percentile, true 1 m cells. */
export function drawPresence(ctx: CanvasRenderingContext2D, v: View, levelId: string, ov: MovementOverlay) {
  const g = ov.presence?.find((p) => p.grid.level === levelId), max = ov.presenceMax ?? 0;
  if (!g || !(max > 0)) return;
  const G = g.grid;
  paintCells(ctx, v, { x0: G.x0, y0: G.y0, cell: G.cell_m, cols: G.cols, rows: G.rows }, (i) => (g.ps[i] > 0 ? rampAt(RAMP.blue, Math.sqrt(Math.min(1, g.ps[i] / max))) : null), 0.7, false);
}

/** Directional flow lines: one segment per cell and heading sector, along the measured mean heading, keep-right offset. */
function drawLines(ctx: CanvasRenderingContext2D, v: View, view: FlowView, levelId: string, max: number, phase: number) {
  const L = view.levels.find((l) => l.id === levelId);
  if (!L || !(max > 0)) return;
  const C = L.cell, groups = new Map<string, number[]>();
  for (let cell = 0; cell < L.cols * L.rows; cell++) {
    const col = cell % L.cols, row = (cell - col) / L.cols;
    for (let k = 0; k < SECTORS; k++) {
      const n = L.counts[cell * SECTORS + k];
      if (!(n >= MIN_SHARE * max) || n <= 0) continue;
      // Through the mean point of the passes (where people walked in this cell), else the cell centre.
      const j = cell * SECTORS + k, tot = L.tot[j];
      const cx = tot > 0 ? L.pos[j * 2] / tot : L.x0 + (col + 0.5) * C, cy = tot > 0 ? L.pos[j * 2 + 1] / tot : L.y0 + (row + 0.5) * C;
      let ux = L.dir[(cell * SECTORS + k) * 2], uy = L.dir[(cell * SECTORS + k) * 2 + 1];
      const len = Math.hypot(ux, uy);
      if (len > 1e-9) { ux /= len; uy /= len; } else { ux = Math.cos((k * Math.PI) / 4); uy = Math.sin((k * Math.PI) / 4); }
      const u = n / max, wM = Math.max(u * LINE_MAX_SHARE * C, 0.75 / v.scale);
      const half = C / 2 / Math.max(Math.abs(ux), Math.abs(uy)), off = wM / 2 + 0.04;
      const ox = uy * off, oy = -ux * off; // right of travel
      const [ax, ay] = toScreen(v, cx - ux * half + ox, cy - uy * half + oy), [bx, by] = toScreen(v, cx + ux * half + ox, cy + uy * half + oy);
      const ci = Math.min(FLOW_INK.length - 1, Math.floor(Math.sqrt(u) * FLOW_INK.length));
      const key = `${ci}:${Math.round(wM * v.scale * 2) / 2}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(ax, ay, bx, by);
    }
  }
  ctx.save(); ctx.lineCap = 'butt';
  for (const [key, pts] of [...groups.entries()].sort((a, b) => parseFloat(a[0].split(':')[1]) - parseFloat(b[0].split(':')[1]))) {
    const [ci, w] = key.split(':').map(Number);
    // One dash per cell for wide lines (no chequerboard of square dashes), two for thin ones.
    const cellPx = C * v.scale;
    dashFor(ctx, Math.max(6, w > cellPx / 6 ? cellPx : cellPx / 2), phase, v.scale);
    ctx.strokeStyle = FLOW_INK[ci]; ctx.lineWidth = Math.max(0.75, w);
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 4) { ctx.moveTo(pts[i], pts[i + 1]); ctx.lineTo(pts[i + 2], pts[i + 3]); }
    ctx.stroke();
  }
  ctx.restore();
}

interface DoorGeom { id: string; m: Pt; nb: Pt; t: Pt; name: string; namedIsB: boolean }
const doorCache = new WeakMap<Plan, Map<string, DoorGeom>>();
/** Door midpoint, unit normal pointing into room b (rooms[1]), and the name of its non-circulation side. */
export function doorGeom(plan: Plan): Map<string, DoorGeom> {
  let c = doorCache.get(plan);
  if (c) return c;
  c = new Map();
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const inside = (p: Pt, poly: readonly Pt[]) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) k = !k; } return k; };
  for (const d of plan.doors) {
    const [a, b] = d.segment, m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let nb: Pt = [-t[1], t[0]];
    const rb = rooms.get(d.rooms[1]);
    if (rb && !inside([m[0] + nb[0] * 0.3, m[1] + nb[1] * 0.3], rb.polygon)) nb = [-nb[0], -nb[1]];
    const ra = rooms.get(d.rooms[0]);
    const pickB = !!rb && (!rb.is_circulation || !!ra?.is_circulation);
    const named = pickB ? rb : ra;
    c.set(d.id, { id: d.id, m, nb, t, name: named?.label ?? named?.id ?? d.id, namedIsB: pickB });
  }
  doorCache.set(plan, c);
  return c;
}

/** Door arrows: both directions across each door, exact `door_crossing` counts, same width scale as the lines. */
function drawDoors(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number, labels: number) {
  if (!(max > 0)) return;
  const geo = doorGeom(plan), onLevel = plan.doors.filter((d) => d.level === levelId && view.doors.has(d.id));
  ctx.save(); ctx.lineCap = 'butt';
  const arrow = (from: Pt, to: Pt, wPx: number, colour: string) => {
    const [ax, ay] = toScreen(v, from[0], from[1]), [bx, by] = toScreen(v, to[0], to[1]);
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, head = Math.max(4, wPx * 1.6);
    ctx.strokeStyle = colour; ctx.lineWidth = wPx;
    dashFor(ctx, Math.max(6, l / 2), phase, v.scale);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx - ux * head * 0.8, by - uy * head * 0.8); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colour; ctx.beginPath();
    ctx.moveTo(bx, by); ctx.lineTo(bx - ux * head - uy * head * 0.6, by - uy * head + ux * head * 0.6); ctx.lineTo(bx - ux * head + uy * head * 0.6, by - uy * head - ux * head * 0.6); ctx.closePath(); ctx.fill();
  };
  for (const d of onLevel) {
    const g = geo.get(d.id)!, f = view.doors.get(d.id)!;
    for (const [dir, n] of [['ab', f.ab.mean], ['ba', f.ba.mean]] as const) {
      if (!(n >= MIN_SHARE * max) || n <= 0) continue;
      const s = dir === 'ab' ? 1 : -1, nx = g.nb[0] * s, ny = g.nb[1] * s; // direction of travel
      const u = n / max, wM = Math.max(u * LINE_MAX_SHARE * (view.levels[0]?.cell ?? 2), 1 / v.scale), off = wM / 2 + 0.05;
      const ox = ny * off, oy = -nx * off, L = 0.9;
      const ci = Math.min(FLOW_INK.length - 1, Math.floor(Math.sqrt(u) * FLOW_INK.length));
      arrow([g.m[0] - nx * L + ox, g.m[1] - ny * L + oy], [g.m[0] + nx * L + ox, g.m[1] + ny * L + oy], Math.max(1, wM * v.scale), ci >= 3 ? '#0d366b' : '#256abf');
    }
  }
  ctx.restore();
  // Numbers on the busiest doors.
  const unit = unitOf(view);
  const top = onLevel.map((d) => ({ d, f: view.doors.get(d.id)! })).sort((a, b) => (b.f.ab.mean + b.f.ba.mean) - (a.f.ab.mean + a.f.ba.mean)).slice(0, labels);
  for (const { d, f } of top) {
    const g = geo.get(d.id)!, inn = g.namedIsB ? f.ab : f.ba, out = g.namedIsB ? f.ba : f.ab;
    if (inn.mean + out.mean <= 0) continue;
    const [x, y] = toScreen(v, g.m[0], g.m[1]);
    label(ctx, x + 10, y - 22, [`${g.name} door`, `in ${fmtCount(inn)} · out ${fmtCount(out)} ${unit}`], '#256abf');
  }
}

/** Destination ribbons: zone → destination, width = trips, bundled towards each destination, dashes run to it. */
function drawRibbons(ctx: CanvasRenderingContext2D, v: View, plan: Plan, view: FlowView, levelId: string, max: number, phase: number) {
  const rs = view.ribbons.filter((r) => r.level === levelId && r.trips >= MIN_SHARE * max && r.trips > 0);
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
    label(ctx, x + 8, y + 6, [where, `${fmtCount(s)} ${unit} from desks`], PURPOSE_COLOUR[r.purpose]);
  }
}

/** Walker trails (last TRAIL_S s, fading) and heads coloured by purpose; people staying shown as small grey dots. */
function drawTrails(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number, marks: boolean) {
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
  const trails = trailsAt(store, t, TRAIL_S).filter((tr) => tr.lv === levelIndex);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const w = Math.max(1.5, 0.16 * v.scale);
  for (const tr of trails) {
    ctx.strokeStyle = PURPOSE_COLOUR[tr.purpose] ?? INK.muted; ctx.lineWidth = w;
    for (let i = 3; i < tr.pts.length; i += 3) {
      ctx.globalAlpha = Math.max(0.05, 1 - tr.pts[i + 2] / TRAIL_S) * 0.85;
      const [ax, ay] = toScreen(v, tr.pts[i - 3], tr.pts[i - 2]), [bx, by] = toScreen(v, tr.pts[i], tr.pts[i + 1]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  const rh = Math.max(2.5, 0.25 * v.scale);
  for (let i = 0; i < M && marks; i++) {
    const o = 2 + 6 * i, st = f[o + 5];
    if (Number.isNaN(f[o]) || f[o + 2] !== levelIndex || !(st >= 1 && st <= 5)) continue;
    const tr = trails.find((x) => x.id === i);
    const [x, y] = toScreen(v, f[o], f[o + 1]);
    ctx.beginPath(); ctx.arc(x, y, rh, 0, 2 * Math.PI);
    ctx.fillStyle = PURPOSE_COLOUR[tr?.purpose ?? 0]; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  }
  ctx.restore();
}

/** Trails only (no heads / staying dots): the Replay tab, where the actor layer draws the people. */
export function drawTrailsLayer(ctx: CanvasRenderingContext2D, v: View, store: TrajectoryStore, levelIndex: number, t: number) { drawTrails(ctx, v, store, levelIndex, t, false); }

/** Everything above the walls (presence heat is drawn under them by the renderer). */
export function drawMovement(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelIndex: number, ov: MovementOverlay) {
  placed = [];
  const lvl = plan.levels[levelIndex];
  if (!ov.on || !lvl) return;
  const S = ov.show, view = ov.view;
  if (view && S.ribbons) drawRibbons(ctx, v, plan, view, lvl.id, ov.scale.ribbonMax, ov.phase);
  if (view && S.lines) drawLines(ctx, v, view, lvl.id, ov.scale.flowMax, ov.phase);
  if (view && S.doors) drawDoors(ctx, v, plan, view, lvl.id, ov.scale.flowMax, ov.phase, ov.doorLabels);
  if (ov.store && S.trails && Number.isFinite(ov.t)) drawTrails(ctx, v, ov.store, levelIndex, ov.t, ov.peopleMarks !== false);
  if (ov.stamp && ov.peopleMarks !== false) {
    const w = ctx.canvas.width / (ctx.getTransform().a || 1);
    ctx.save(); ctx.font = '600 30px ' + FONT; ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(252,252,251,0.88)'; ctx.fillRect(w - 112, 8, 104, 40);
    ctx.fillStyle = INK.primary; ctx.fillText(ov.stamp, w - 14, 39); ctx.restore();
  }
}

export const PURPOSE_KEYS = PURPOSES.slice(1).map((p, i) => ({ p, code: i + 1, label: PURPOSE_LABEL[p], colour: PURPOSE_COLOUR[i + 1] }));
