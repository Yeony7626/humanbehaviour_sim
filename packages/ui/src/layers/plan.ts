// Base plan layer: rooms, walls, doors, vertical-link stops, targets and room labels of one level.
import type { Plan } from '@behavior-sim/sim-core';
import { PLAN } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { roomLabel } from '../app/names';
import { referenceCores, cutCoreDoors } from '../drawing/referenceCores';
import { liftShaft } from '../drawing/liftShaft';
import { drawContext } from '../view/residentialContext';
import { edgeDist, inPoly, labelAnchor, polyArea } from '../view/anchor';
import { openToBelow } from '../view/contextRegistry';
import { fitRoomText, roomNumber } from '../view/labelFit';
export { labelAnchor };

export interface PlanLayerOpts {
  labels: boolean; targets: boolean; /** Room-label priority (higher placed first): rooms carrying a pin or a door callout. */ labelPriority?: (roomId: string) => number;
  /** Architectural drawing conventions (R4-FIX8a): wall-weight hierarchy, core poché, stair treads, door swings, lighter
   *  corridors, furniture as light outlines. Off on the render-gate page (its pixels stay as before). */
  conventions?: boolean;
}
/** Room labels drawn after the overlays (P6 visual review round 2, R2F10a): screen boxes and points to keep clear of
 *  (door callouts, desk dots, pins) and a 3 px paper halo. Round 4 (R4-FIX9b): boxes that lost the placement are
 *  returned so the caller can show them on hover. */
export interface LabelOpts {
  priority?: (roomId: string) => number; avoid?: readonly Rect[]; avoidPts?: readonly (readonly [number, number])[]; halo?: boolean;
  /** Round 5 (R5-FIX7), plan views only (never the render-gate page): after the full name and the code, the short tag
   *  (MTG, CONF, RECEP, COPY, OPEN, PO), then a numbered 12 px key circle listed in the "Rooms" key strip. */
  keyTiers?: boolean;
  /** Vertical-link stops by their short tag only (a lift car "A1"; a stair is named by its room), never the raw link id
   *  (owner 2026-11-06: no Revit ids on the What-if maps); implied by `keyTiers`. */
  stopTags?: boolean;
  /** Every room labelled (owner 2026-11-06): named circulation rooms too; each label scaled down to fit its room
   *  (`view/labelFit.ts`, min 8 px), else its number, else no text. Off on the render-gate page (its pixels stay). */
  fitAll?: boolean;
  /** Rooms that must carry a label or a key number (named by a callout, pin, Answer line or ring; priority Infinity):
   *  placed first, they ignore the desk dots and draw over them on the halo. */
  must?: ReadonlySet<string>;
}
/** What a label pass drew (R5-FIX7): rooms with a text label, rooms with a key number (in order), and every label box
 *  (room names and stop ids; the Q3 capacity callouts keep clear of them, R5-FIX10). */
export interface LabelResult { labelled: Set<string>; keyed: { n: number; id: string; name: string }[]; rects: Rect[] }

/** Wall weights of the drawing conventions [px] (R4-FIX8a). */
export const WALL_PX = { exterior: 2.0, core: 2.0, demising: 1.2, partition: 0.8, open: 0.5, furniture: 0.5 } as const;
/** Wall thickness at true scale [m] (owner 2026-11-05, "keep the drawing standard across the tool"): plans whose rooms share
 *  edges (ARCH540) draw their walls as thick as a model whose rooms stop at the wall faces (Revit); WALL_PX stays the minimum. */
export const WALL_M = { exterior: 0.3, core: 0.25, demising: 0.2, partition: 0.12 } as const;
/** Rooms drawn as core poché (stairs, shafts, lift cars). */
export const CORE_TAGS = new Set(['stair', 'elevator', 'shaft', 'riser']);
const OPEN_EDGE = 3;
/** Outdoor rooms (owner 2026-11-05, Snowdon L1: "the yellow part is outdoor ... so no walls here"): told by name, as the
 *  bridge does (the loaded plan keeps the label, not the bridge's `sourceUse`). */
const OUTDOOR_NAME = /\b(?:park|plaza|courtyard|outdoor|patio|terrace|green roof|hardscape)\b/i;
export const isOutdoorRoom = (r: { label?: string }): boolean => OUTDOOR_NAME.test(r.label ?? '');
/** An outdoor edge this close to (and running along) an indoor room's edge is the far face of that room's wall [m]. */
const OUTDOOR_WALL_REACH_M = 0.5;

/** The reviewed source trace, drawn at the same coordinates in every live plan and floor drape. */
function drawReferenceCores(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string) {
  const t = referenceCores(plan, level); if (!t) return;
  const line = (a: readonly number[], b: readonly number[]) => {
    const p=toScreen(v,a[0],a[1]),q=toScreen(v,b[0],b[1]);
    ctx.moveTo(...p);ctx.lineTo(...q);
  };
  ctx.save();ctx.strokeStyle=PLAN.label;ctx.lineWidth=.65;
  for(const s of t.stairs){
    for(const p of s.landings){polyPath(ctx,v,p);ctx.fillStyle=PLAN.background;ctx.fill();ctx.stroke();}
    for(const f of s.flights){
      polyPath(ctx,v,f.poly);ctx.fillStyle=PLAN.background;ctx.fill();ctx.stroke();
      const [a,,b]=f.poly;ctx.beginPath();
      for(let i=1;i<f.steps;i++){
        const k=i/f.steps;
        if(f.axis==='x'){const x=a[0]+(b[0]-a[0])*k;line([x,a[1]],[x,b[1]]);}
        else {const y=a[1]+(b[1]-a[1])*k;line([a[0],y],[b[0],y]);}
      }ctx.stroke();
    }
  }
  for(const l of t.lifts){
    polyPath(ctx,v,l.poly);ctx.fillStyle=PLAN.background;ctx.fill();ctx.strokeStyle=PLAN.label;ctx.lineWidth=.65;ctx.stroke();
    ctx.beginPath();line(l.poly[0],l.poly[2]);line(l.poly[1],l.poly[3]);ctx.stroke();
    ctx.strokeStyle=PLAN.wall;ctx.lineWidth=WALL_PX.core;ctx.beginPath();
    for(const w of l.walls)line(w.a,w.b);ctx.stroke();
    ctx.strokeStyle=PLAN.label;ctx.lineWidth=.7;ctx.beginPath();line(...l.door);
    line([l.door[0][0],l.door[0][1]+.08],[l.door[1][0],l.door[1][1]+.08]);ctx.stroke();
  }
  ctx.restore();
}

const polyPath = (ctx: CanvasRenderingContext2D, v: View, poly: readonly (readonly [number, number])[]) => {
  ctx.beginPath();
  poly.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
};

/** 45° hatch inside the current clip, over a screen box. */
function hatch(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, step = 6) {
  ctx.beginPath();
  for (let k = x0 - (y1 - y0); k < x1; k += step) { ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); }
  ctx.stroke();
}

/** Half the widest gap between rooms drawn as solid wall [m]: room outlines are finish faces, so the wall is the gap
 *  between neighbouring rooms (owner 2026-11-05, "it is missing the walls"; one drawing standard in every view, "keep the drawing standard across the tool"). Exterior walls are drawn this deep outside
 *  the outer rooms (A: the plan carries no wall solids); gaps wider than twice this stay open (shafts, voids). */
export const WALL_FILL_M = 0.3;

/** Solid wall mass under the rooms: every room outline stroked WALL_FILL_M deep, cut at doors; the white room fills drawn
 *  after it leave only the gaps between rooms and a band outside the outer walls. */
export function drawWallMass(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string) {
  const d = 2 * WALL_FILL_M * v.scale;
  ctx.save(); ctx.lineJoin = 'miter'; ctx.miterLimit = 2; ctx.strokeStyle = PLAN.poche; ctx.lineWidth = d;
  const voids = openToBelow(plan);
  for (const r of plan.rooms) if (r.level === level && !isOutdoorRoom(r) && !voids.has(r.id)) { polyPath(ctx, v, r.polygon); ctx.stroke(); }
  ctx.strokeStyle = PLAN.background; ctx.lineCap = 'butt'; ctx.lineWidth = d + 2;
  for (const door of plan.doors) if (door.level === level) {
    const [a, b] = [toScreen(v, door.segment[0][0], door.segment[0][1]), toScreen(v, door.segment[1][0], door.segment[1][1])];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * (d / 2 + 1), ny = (b[0] - a[0]) / L * (d / 2 + 1);
    ctx.beginPath(); ctx.moveTo(a[0] + nx, a[1] + ny); ctx.lineTo(a[0] - nx, a[1] - ny); ctx.lineTo(b[0] - nx, b[1] - ny); ctx.lineTo(b[0] + nx, b[1] + ny); ctx.closePath();
    ctx.fillStyle = PLAN.background; ctx.fill();
  }
  ctx.restore();
}

export function drawPlan(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: PlanLayerOpts) {
  const traced = referenceCores(plan, levelId);
  if (o.conventions) drawWallMass(ctx, v, plan, levelId);
  const rooms = plan.rooms.filter((r) => r.level === levelId), voids = openToBelow(plan);
  for (const r of rooms) {
    polyPath(ctx, v, r.polygon);
    ctx.fillStyle = voids.has(r.id) ? PLAN.background : r.is_circulation ? (o.conventions ? PLAN.corridorLight : PLAN.circulation) : PLAN.room;
    ctx.fill();
  }
  // Residential (not simulated), spec §11.8 W11 / WB42: the one hatch standard in every view that draws the plan.
  drawContext(ctx, v, plan, levelId);
  if (!o.conventions) return;
  // Core poché (R4-FIX8a): stair rooms at ≈ 35 % of the wall ink, with treads every 0.28 m across the shorter side.
  for (const r of rooms.filter((x) => CORE_TAGS.has(x.tag))) {
    if (traced?.stairs.some(s => s.room === r.id)) continue;
    ctx.save(); polyPath(ctx, v, r.polygon); ctx.clip();
    ctx.globalAlpha = 0.35; ctx.fillStyle = PLAN.poche; ctx.fill(); ctx.globalAlpha = 1;
    const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    ctx.strokeStyle = PLAN.poche; ctx.lineWidth = 0.6; ctx.beginPath();
    if (r.tag === 'stair') {
      const alongX = x1 - x0 >= y1 - y0;
      for (let t = (alongX ? x0 : y0) + 0.28; t < (alongX ? x1 : y1); t += 0.28) {
        const [a, b] = alongX ? [toScreen(v, t, y0), toScreen(v, t, y1)] : [toScreen(v, x0, t), toScreen(v, x1, t)];
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    } else { const [a, b] = [toScreen(v, x0, y1), toScreen(v, x1, y0)]; hatch(ctx, a[0], a[1], b[0], b[1]); }
    ctx.restore();
  }
}

/** Wall class of every room edge of a level (R4-FIX8a): exterior (no room on the other side), core (a stair or shaft),
 *  demising (circulation on one side), partition (rooms on both sides). An outdoor room has no walls of its own: an edge
 *  along an indoor room is left to that room's wall (dropped), any other edge is `open`, a thin light boundary. Cached per
 *  plan and level. */
type EdgeClass = 'exterior' | 'core' | 'demising' | 'partition' | 'open';
const edgeCache = new WeakMap<Plan, Map<string, { a: [number, number]; b: [number, number]; k: EdgeClass; shared: boolean }[]>>();
export function wallEdges(plan: Plan, levelId: string) {
  const m = edgeCache.get(plan) ?? edgeCache.set(plan, new Map()).get(plan)!;
  const hit = m.get(levelId);
  if (hit) return hit;
  const rooms = plan.rooms.filter((r) => r.level === levelId);
  const edges = rooms.flatMap((r, ri) => r.polygon.map((p, i) => ({ ri, a: [p[0], p[1]] as [number, number], b: [r.polygon[(i + 1) % r.polygon.length][0], r.polygon[(i + 1) % r.polygon.length][1]] as [number, number] })));
  const outdoor = rooms.map(isOutdoorRoom), voids = openToBelow(plan);
  const out = edges.flatMap((e) => {
    const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    // The room on the other side: an edge of another room on the same line (within `reach`) overlapping this one by ≥ 0.1 m.
    const along = (reach: number, f: (typeof edges)[number]) => {
      if (f.ri === e.ri) return false;
      const off = (q: readonly number[]) => Math.abs((q[0] - e.a[0]) * uy - (q[1] - e.a[1]) * ux);
      if (off(f.a) > reach || off(f.b) > reach) return false;
      const t0 = (f.a[0] - e.a[0]) * ux + (f.a[1] - e.a[1]) * uy, t1 = (f.b[0] - e.a[0]) * ux + (f.b[1] - e.a[1]) * uy;
      return Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)) > 0.1;
    };
    const other = edges.find((f) => along(0.12, f));
    const me = rooms[e.ri], them = other ? rooms[other.ri] : undefined;
    if (voids.has(me.id)) return [];
    if (outdoor[e.ri]) {
      // Along an indoor room: that room draws the wall. Otherwise a light boundary.
      if (other ? !outdoor[other.ri] : edges.some((f) => !outdoor[f.ri] && along(OUTDOOR_WALL_REACH_M, f))) return [];
      return [{ a: e.a, b: e.b, k: 'open' as EdgeClass, shared: !!them }];
    }
    const k: EdgeClass = CORE_TAGS.has(me.tag) || (them && CORE_TAGS.has(them.tag)) ? 'core' : !them ? 'exterior' : me.is_circulation || them.is_circulation ? 'demising' : 'partition';
    return [{ a: e.a, b: e.b, k, shared: !!them }];
  });
  m.set(levelId, out);
  return out;
}

/** Label of a void (plain words, owner 2026-11-06). */
export const OPEN_TO_BELOW = 'Open to below';
/**
 * Open to below (owner 2026-11-06, Snowdon L2 over double-height Commercial/Retail 109): the upper volume of a room whose
 * floor is on another storey (`openToBelow`) is drawn as the architectural void symbol: paper fill over any data layer,
 * a thin dashed outline and two dashed diagonals (bounding-box corners, clipped to the outline) in the pencil colour, and
 * the small label "Open to below" where it fits. No wall of its own: an edge shared with a real room keeps that room's wall.
 */
export function drawOpenToBelow(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string) {
  const voids = openToBelow(plan);
  if (!voids.size) return;
  for (const r of plan.rooms) {
    if (r.level !== levelId || !voids.has(r.id)) continue;
    ctx.save();
    polyPath(ctx, v, r.polygon); ctx.fillStyle = PLAN.background; ctx.fill();
    ctx.strokeStyle = PLAN.label; ctx.lineWidth = 0.75; ctx.setLineDash([5, 3]); ctx.stroke();
    const sp = r.polygon.map((p) => toScreen(v, p[0], p[1])), xs = sp.map((p) => p[0]), ys = sp.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    ctx.clip(); ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.moveTo(x1, y0); ctx.lineTo(x0, y1); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `9px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const [ax, ay] = labelAnchor(r.polygon), [x, y] = toScreen(v, ax, ay), w = ctx.measureText(OPEN_TO_BELOW).width + 6, h = 12;
    const inside = (sx: number, sy: number) => inPoly(r.polygon, sx / v.scale + v.ox, v.oy - sy / v.scale);
    if (w < x1 - x0 && h < y1 - y0 && inside(x - w / 2, y - h / 2) && inside(x + w / 2, y - h / 2) && inside(x - w / 2, y + h / 2) && inside(x + w / 2, y + h / 2)) {
      ctx.fillStyle = PLAN.background; ctx.fillRect(x - w / 2, y - h / 2, w, h); // a paper plate under the label, over the diagonals
      ctx.fillStyle = PLAN.label; ctx.fillText(OPEN_TO_BELOW, x, y + 0.5);
    }
    ctx.restore();
  }
}

/** Walls and doors go over the data layers so the plan stays readable under a heatmap. */
export function drawWalls(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: PlanLayerOpts) {
  const S = (x: number, y: number) => toScreen(v, x, y);
  const lw = Math.max(1.5, Math.min(4, v.scale * 0.12));
  drawOpenToBelow(ctx, v, plan, levelId);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PLAN.wall; ctx.lineWidth = lw;
  if (o.conventions) {
    // Line-weight hierarchy (R4-FIX8a), heaviest last so it reads on top.
    const trace = referenceCores(plan, levelId);
    const es = trace ? cutCoreDoors(wallEdges(plan, levelId), trace) : wallEdges(plan, levelId);
    // Outdoor boundaries first, under every wall: a thin light line, not a wall.
    ctx.save(); ctx.strokeStyle = PLAN.target; ctx.lineWidth = 0.8; ctx.lineCap = 'butt'; ctx.beginPath();
    for (const e of es) if (e.k === 'open') { const [a, b] = [S(e.a[0], e.a[1]), S(e.b[0], e.b[1])]; ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke(); ctx.restore();
    for (const k of ['partition', 'demising', 'exterior', 'core'] as const) {
      // A shared edge is a wall with no drawn thickness: true-scale weight. An unshared edge is a finish face whose wall is
      // the gap / band drawWallMass fills: the minimum weight, so the wall is not drawn thicker than it is.
      for (const shared of [false, true]) {
        ctx.lineWidth = shared ? Math.max(WALL_PX[k], WALL_M[k] * v.scale) : WALL_PX[k]; ctx.lineCap = 'square'; ctx.beginPath();
        for (const e of es) if (e.k === k && e.shared === shared) { const [a, b] = [S(e.a[0], e.a[1]), S(e.b[0], e.b[1])]; ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  } else {
    const voids = openToBelow(plan);
    for (const r of plan.rooms.filter((x) => x.level === levelId && !voids.has(x.id))) { polyPath(ctx, v, r.polygon); ctx.stroke(); }
  }
  // Door openings: cut the wall line, then a thin mark across the opening (conventions: a door swing, R4-FIX8a).
  // Other threshold kinds (§11.3 "On screen"; owner 2026-10-22, D1–D10, step 1) get their own mark after the cut.
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  for (const d of plan.doors.filter((x) => x.level === levelId)) {
    const [a, b] = [S(d.segment[0][0], d.segment[0][1]), S(d.segment[1][0], d.segment[1][1])];
    ctx.strokeStyle = PLAN.door; ctx.lineWidth = (o.conventions ? 2.4 : lw) + 2;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    const wm = Math.hypot(d.segment[1][0] - d.segment[0][0], d.segment[1][1] - d.segment[0][1]);
    if (d.kind !== undefined && d.kind !== 'door') { drawThresholdMark(ctx, v, d, rooms); continue; }
    if (o.conventions) { drawSwing(ctx, v, d, wm, rooms); continue; }
    ctx.strokeStyle = PLAN.doorMark; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (o.conventions && o.targets) {
    // Furniture (desks) as 0.5 px light outlines, 1.2 × 0.7 m (A: no desk orientation in contract 1, drawn along x).
    ctx.strokeStyle = PLAN.furniture; ctx.lineWidth = WALL_PX.furniture;
    for (const t of plan.targets.filter((x) => x.level === levelId && x.type === 'desk' && !/^(?:(pdf|native)-estimated-|revit-approach-)/.test(x.id))) { const [x, y] = S(t.point[0] - 0.6, t.point[1] + 0.35); ctx.strokeRect(x, y, 1.2 * v.scale, 0.7 * v.scale); }
  }
  ctx.font = `11px ${FONT}`;
  const placed: Rect[] = [];
  const stopLabels: [string, number, number][] = [];
  const trace = o.conventions ? referenceCores(plan, levelId) : null;
  if (trace) drawReferenceCores(ctx, v, plan, levelId);
  for (const l of plan.vertical_links) for (const s of l.stops.filter((x) => x.level === levelId)) {
    if (trace && (trace.lifts.some(x => x.id === l.id) || trace.stairs.some(x => x.id === l.id))) continue;
    const [x, y] = S(s.point[0], s.point[1]);
    ctx.strokeStyle = PLAN.stop; ctx.lineWidth = 1.5;
    if (l.type === 'elevator') {
      const shaft = o.conventions ? liftShaft(plan, levelId, s.point) : null;
      if (shaft) {
        // Native import: poché the source shaft outline. The stop point is the landing outside the lift door, so a
        // square centred on it falls half outside the core walls (owner 2026-11-05, Snowdon E1 / E2).
        const pts = shaft.map((p) => S(p[0], p[1]));
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        ctx.save(); polyPath(ctx, v, shaft); ctx.clip();
        ctx.globalAlpha = 0.35; ctx.fillStyle = PLAN.poche; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1;
        ctx.strokeStyle = PLAN.poche; ctx.lineWidth = 0.6; hatch(ctx, x0, y0, x1, y1);
        ctx.strokeStyle = PLAN.wall; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.moveTo(x1, y0); ctx.lineTo(x0, y1); ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = PLAN.wall; ctx.lineWidth = WALL_PX.core; polyPath(ctx, v, shaft); ctx.stroke();
        placed.push([x0, y0, x1, y1]);
      } else if (o.conventions) {
        // Lift car as core poché (A: a 1.8 m car centred on the stop; contract 1 has no shaft polygon).
        const h = Math.max(5, 0.9 * v.scale);
        ctx.save(); ctx.beginPath(); ctx.rect(x - h, y - h, 2 * h, 2 * h); ctx.clip();
        ctx.globalAlpha = 0.35; ctx.fillStyle = PLAN.poche; ctx.fillRect(x - h, y - h, 2 * h, 2 * h); ctx.globalAlpha = 1;
        ctx.strokeStyle = PLAN.poche; ctx.lineWidth = 0.6; hatch(ctx, x - h, y - h, x + h, y + h); ctx.restore();
        ctx.strokeStyle = PLAN.wall; ctx.lineWidth = WALL_PX.core; ctx.strokeRect(x - h, y - h, 2 * h, 2 * h);
        ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x - h, y - h); ctx.lineTo(x + h, y + h); ctx.moveTo(x + h, y - h); ctx.lineTo(x - h, y + h); ctx.stroke();
        placed.push([x - h, y - h, x + h, y + h]);
      } else { ctx.strokeRect(x - 5, y - 5, 10, 10); ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke(); }
    }
    else { ctx.beginPath(); for (let k = -1; k <= 1; k++) { ctx.moveTo(x - 6, y + k * 3.5); ctx.lineTo(x + 6, y + k * 3.5); } ctx.stroke(); }
    placed.push([x - 6, y - 6, x + 6, y + 6]);
    if (o.labels) stopLabels.push([l.id, x, y]);
  }
  if (o.targets && !o.conventions) {
    ctx.fillStyle = PLAN.target;
    for (const t of plan.targets.filter((x) => x.level === levelId)) { const [x, y] = S(t.point[0], t.point[1]); ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
  }
  if (o.labels) drawRoomLabels(ctx, v, plan, levelId, placed, stopLabels, { priority: o.labelPriority });
}

/**
 * A threshold that is not a door (§11.3 "On screen"): opening = a gap with a dashed line; glazed = a thin double line;
 * half = a dotted line with its height; steps / ramp = hatched, with an arrow toward the second room of its pair (the
 * drawing does not say which side is up, A) and the noun.
 */
export function drawThresholdMark(ctx: CanvasRenderingContext2D, v: View, d: Plan['doors'][number], rooms: Map<string, Plan['rooms'][number]>) {
  const [a, b] = [toScreen(v, d.segment[0][0], d.segment[0][1]), toScreen(v, d.segment[1][0], d.segment[1][1])];
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  let nx = -uy, ny = ux;
  // Normal toward rooms[1] (outside: away from rooms[0]).
  const r0 = rooms.get(d.rooms[0]);
  if (r0) {
    const c = r0.polygon.reduce((s, p) => [s[0] + p[0] / r0.polygon.length, s[1] + p[1] / r0.polygon.length], [0, 0]);
    const cs = toScreen(v, c[0], c[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if ((cs[0] - m[0]) * nx + (cs[1] - m[1]) * ny > 0) { nx = -nx; ny = -ny; }
  }
  ctx.save();
  const line = (off: number) => { ctx.beginPath(); ctx.moveTo(a[0] + nx * off, a[1] + ny * off); ctx.lineTo(b[0] + nx * off, b[1] + ny * off); ctx.stroke(); };
  const label = (t: string) => {
    ctx.font = `10px ${FONT}`; ctx.fillStyle = PLAN.wall;
    const m = [(a[0] + b[0]) / 2 + nx * 12, (a[1] + b[1]) / 2 + ny * 12];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, m[0], m[1]);
  };
  switch (d.kind) {
    case 'opening':
      ctx.strokeStyle = PLAN.doorMark; ctx.lineWidth = 1; ctx.setLineDash([5, 4]); line(0);
      break;
    case 'glazed':
      ctx.strokeStyle = PLAN.wall; ctx.lineWidth = 0.8; line(-1.6); line(1.6);
      break;
    case 'half':
      ctx.strokeStyle = PLAN.wall; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.setLineDash([0.5, 4]); line(0);
      ctx.setLineDash([]); label(`${(d.height_m ?? 1.1).toFixed(1)} m`);
      break;
    case 'steps': case 'ramp': {
      ctx.strokeStyle = PLAN.wall; ctx.lineWidth = 0.8;
      const depth = Math.max(6, Math.min(14, 0.6 * v.scale)), step = d.kind === 'steps' ? 4 : 7;
      for (let s = 0; s <= L; s += step) { const p = [a[0] + ux * s, a[1] + uy * s]; ctx.beginPath(); ctx.moveTo(p[0] - nx * depth / 2, p[1] - ny * depth / 2); ctx.lineTo(p[0] + nx * depth / 2, p[1] + ny * depth / 2); ctx.stroke(); }
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], tip = [m[0] + nx * depth, m[1] + ny * depth];
      ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(m[0] - nx * depth, m[1] - ny * depth); ctx.lineTo(tip[0], tip[1]);
      ctx.moveTo(tip[0] - nx * 4 + ux * 3, tip[1] - ny * 4 + uy * 3); ctx.lineTo(tip[0], tip[1]); ctx.lineTo(tip[0] - nx * 4 - ux * 3, tip[1] - ny * 4 - uy * 3); ctx.stroke();
      label(d.kind === 'steps' ? 'steps' : 'ramp');
      break;
    }
  }
  ctx.restore();
}

/** Door swing (R4-FIX8a): a quarter arc whose leaf is the door width, opening into the room the plan's `swing` names
 *  (into-a / into-b; "both" and a missing swing open into the non-circulation room). The hinge jamb is not in contract
 *  1: A, the segment's first end. With no swing data (`none`) the leaf is drawn straight, without an arc. An opening over
 *  3 m is an open edge (dashed 0.5 px). */
function drawSwing(ctx: CanvasRenderingContext2D, v: View, d: Plan['doors'][number], wm: number, rooms: Map<string, Plan['rooms'][number]>) {
  const [p, q] = d.segment, S = (x: number, y: number) => toScreen(v, x, y);
  ctx.save(); ctx.strokeStyle = PLAN.stop; ctx.lineWidth = WALL_PX.open;
  if (wm > OPEN_EDGE) {
    const [a, b] = [S(p[0], p[1]), S(q[0], q[1])];
    ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore();
    return;
  }
  const tx = (q[0] - p[0]) / (wm || 1), ty = (q[1] - p[1]) / (wm || 1);
  const ra = rooms.get(d.rooms[0]), rb = rooms.get(d.rooms[1]);
  const swing = (d as { swing?: string }).swing ?? 'none';
  const into = swing === 'into-a' ? ra : swing === 'into-b' ? rb : rb && !rb.is_circulation ? rb : ra && !ra.is_circulation ? ra : rb ?? ra;
  const named = swing === 'none' ? undefined : into;
  const m: [number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  let nx = -ty, ny = tx;
  if (into && !inPoly(into.polygon, m[0] + nx * 0.3, m[1] + ny * 0.3)) { nx = -nx; ny = -ny; }
  const leaves: [readonly number[], number, number, number][] = wm > 1.6 ? [[p, tx, ty, wm / 2], [q, -tx, -ty, wm / 2]] : [[p, tx, ty, wm]];
  ctx.lineWidth = 0.8;
  for (const [h, ux, uy, w] of leaves) {
    const [hx, hy] = S(h[0], h[1]), [lx, ly] = S(h[0] + nx * w, h[1] + ny * w);
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(lx, ly); ctx.stroke();
    if (!named) continue;
    const [cx, cy] = S(h[0] + ux * w, h[1] + uy * w);
    const a0 = Math.atan2(ly - hy, lx - hx), a1 = Math.atan2(cy - hy, cx - hx);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    ctx.setLineDash([2, 2]); ctx.lineWidth = 0.5; ctx.beginPath(); ctx.arc(hx, hy, w * v.scale, a0, a0 + da, da < 0); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 0.8;
  }
  ctx.restore();
}

/** Room and stop labels alone, over everything drawn so far (R2F10a): call drawWalls with labels off first. */
export function drawPlanLabels(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: LabelOpts): LabelResult {
  const placed: Rect[] = [...(o.avoid ?? [])], stops: [string, number, number][] = [];
  for (const l of plan.vertical_links) for (const s of l.stops.filter((x) => x.level === levelId)) {
    const [x, y] = toScreen(v, s.point[0], s.point[1]);
    placed.push([x - 6, y - 6, x + 6, y + 6]); stops.push([l.id, x, y]);
  }
  return drawRoomLabels(ctx, v, plan, levelId, placed, stops, o);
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

/** Label candidates, longest first (R4-FIX9a): code + name, else the code alone ("PO-EN-N4 · Private office",
 *  "PO-EN-N4"); a room without a number code has its name only ("Women's WC", "Coffee Bar"). With `short` (R5-FIX7, the
 *  plan views) the short tag follows as the last text tier; the numbered key circle comes after it (drawRoomLabels). */
export function labelCandidates(r: { id: string; label?: string; tag: string }, short = false): string[] {
  const l = roomLabel(r);
  const out = l.code ? [l.full, l.code] : [l.name];
  // The short-tag tier (R5-FIX7, restored): MTG, CONF, RECEP, COPY, OPEN, PO … (conference rooms read CONF).
  const t = short ? (/^conference\b/i.test(rawLabelOf(r)) ? 'CONF' : TAG_SHORT[r.tag] ?? '') : '';
  if (t && !out.includes(t)) out.push(t);
  return out;
}
const rawLabelOf = (r: { id: string; label?: string }) => (r.label ?? r.id).replace(/^Proposed\s+/i, '').trim();
/** @deprecated round-1 short tags; kept for the export of `roomCode` callers only. */
export const TAG_SHORT_NAMES = TAG_SHORT;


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

/** Key circle diameter [px] of a room whose name does not fit (R5-FIX7). */
export const KEY_PX = 12;

function drawRoomLabels(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, placed: Rect[], stops: [string, number, number][], lo: LabelOpts = {}): LabelResult {
  const priority = lo.priority, pts = lo.avoidPts ?? [], must = lo.must ?? new Set<string>();
  const res: LabelResult = { labelled: new Set(), keyed: [], rects: [] };
  const rooms = plan.rooms.filter((r) => r.level === levelId);
  ctx.save();
  ctx.beginPath();
  for (const r of rooms) r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.clip('nonzero');
  // Rooms a callout, pin, Answer line or ring names come first (priority Infinity, R5-FIX7), then by priority, amenity
  // and area; circulation is unlabelled unless it is named.
  const voids = openToBelow(plan);
  // With `fitAll` (owner 2026-11-06, every room labelled) a named circulation room (lobby, stair, corridor) is labelled too.
  const order = rooms.filter((r) => !voids.has(r.id) && (!r.is_circulation || must.has(r.id) || (lo.fitAll && !!r.label))).map((r) => ({ r, big: BIG_TAGS.has(r.tag), area: Math.abs(polyArea(r.polygon)), pr: must.has(r.id) ? Infinity : priority?.(r.id) ?? 0 }))
    .sort((a, b) => (b.pr === a.pr ? 0 : b.pr > a.pr ? 1 : -1) || Number(b.big) - Number(a.big) || b.area - a.area);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const halo = (text: string, x: number, y: number) => { if (lo.halo || lo.keyTiers) { ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(252,252,251,0.95)'; ctx.strokeText(text, x, y + 0.5); } };
  const keyed: { r: (typeof rooms)[number]; x: number; y: number; forced: boolean }[] = [];
  for (const { r, big, pr } of order) {
    const xs = r.polygon.map((p) => toScreen(v, p[0], p[1])[0]), ys = r.polygon.map((p) => toScreen(v, p[0], p[1])[1]);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const size = big ? 12 : 10, lh = size + 4, named = pr === Infinity;
    ctx.font = big ? `600 ${size}px ${FONT}` : `${size}px ${FONT}`;
    // Large open rooms with desk dots or pins: the clearest interior spot, else the usual anchor (R2F10a). A named room
    // ignores the dots and draws over them on its halo (R5-FIX7).
    const clear = !named && pts.length && bw * bh > 120 * 80 ? clearAnchor(r.polygon, v, pts, 12) : null;
    const [ax, ay] = clear ?? labelAnchor(r.polygon), [x, y] = toScreen(v, ax, ay);
    let done = false;
    if (lo.fitAll) {
      // Every room labelled (owner 2026-11-06): its label scaled to fit (down to 8 px), else its number, else no text.
      const near = named ? [] : pts.filter((p) => p[0] > x - bw && p[0] < x + bw && p[1] > y - bh && p[1] < y + bh).map((p): Rect => [p[0] - 3, p[1] - 3, p[0] + 3, p[1] + 3]);
      const texts = [...new Set([...labelCandidates(r, false), roomNumber(r.label)])];
      const f = fitRoomText(ctx, v, r.polygon, x, y, texts, { font: (px) => (big ? `600 ${px}px ${FONT}` : `${px}px ${FONT}`), size, placed: [...placed, ...near] });
      if (f) {
        placed.push(f.rect); res.rects.push(f.rect); res.labelled.add(r.id);
        halo(f.text, x, y);
        ctx.fillStyle = PLAN.label; ctx.fillText(f.text, x, y + 0.5);
        done = true;
      }
    }
    if (!lo.fitAll) for (const cand of labelCandidates(r, !!lo.keyTiers)) {
      const text = cand, w = ctx.measureText(text).width + 8; // one name, never re-cased (R4-FIX9a)
      if (w > bw || lh > bh) continue;
      const rect: Rect = [x - w / 2, y - lh / 2, x + w / 2, y + lh / 2];
      // The whole label box inside the room (an L-shaped room's bbox is not enough).
      const corner = (sx: number, sy: number) => inPoly(r.polygon, sx / v.scale + v.ox, v.oy - sy / v.scale);
      if (!(corner(rect[0], rect[1]) && corner(rect[2], rect[1]) && corner(rect[0], rect[3]) && corner(rect[2], rect[3]))) continue;
      if (placed.some((p) => hit(p, rect))) continue;
      if (!named && pts.some((p) => p[0] > rect[0] - 3 && p[0] < rect[2] + 3 && p[1] > rect[1] - 3 && p[1] < rect[3] + 3)) continue;
      placed.push(rect); res.rects.push(rect); res.labelled.add(r.id);
      halo(text, x, y);
      ctx.fillStyle = PLAN.label; ctx.fillText(text, x, y + 0.5);
      done = true;
      break;
    }
    // The numbered key tier (R5-FIX7): a 12 px circle at the anchor, its number and full name in the "Rooms" strip. A
    // named room always gets one (over anything but another key); any other room only where it is clear.
    if (!done && (lo.keyTiers || named)) {
      const h = KEY_PX / 2 + 1, rect: Rect = [x - h, y - h, x + h, y + h];
      const free = !placed.some((p) => hit(p, rect)) && !pts.some((p) => p[0] > rect[0] && p[0] < rect[2] && p[1] > rect[1] && p[1] < rect[3]);
      if (free || named) { placed.push(rect); res.rects.push(rect); keyed.push({ r, x, y, forced: !free }); }
    }
  }
  // Key circles drawn last, over the labels, numbered from the north-west.
  keyed.sort((a, b) => a.y - b.y || a.x - b.x).forEach((k, i) => {
    const n = i + 1;
    ctx.beginPath(); ctx.arc(k.x, k.y, KEY_PX / 2, 0, 2 * Math.PI); ctx.fillStyle = 'rgba(252,252,251,0.97)'; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = PLAN.label; ctx.stroke();
    ctx.font = `600 8px ${FONT}`; ctx.fillStyle = PLAN.label; ctx.fillText(String(n), k.x, k.y + 0.5);
    res.keyed.push({ n, id: k.r.id, name: roomLabel(k.r).full });
  });
  // Vertical-link ids: only where they fit beside the stop symbol without hitting a room name or another id. On the plan
  // views a lift car reads "A1" (never "el-a1"); a stair is named by its room (R5-FIX7).
  ctx.font = `10px ${FONT}`; ctx.textAlign = 'left';
  for (const [id0, x, y] of stops) {
    const id = lo.keyTiers || lo.stopTags ? stopTag(plan, id0) : id0;
    if (!id) continue;
    const w = ctx.measureText(id).width + 2, rect: Rect = [x + 7, y - 6, x + 7 + w, y + 6];
    if (placed.some((p) => hit(p, rect))) continue;
    placed.push(rect); res.rects.push(rect);
    if (lo.halo) { ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(252,252,251,0.95)'; ctx.strokeText(id, x + 8, y); }
    ctx.fillStyle = PLAN.stop; ctx.fillText(id, x + 8, y);
  }
  ctx.restore();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  return res;
}

/** Stop tag on the plan views (R5-FIX7): "A1" for lift car el-a1, "service" for el-service; '' for a stair (its room
 *  carries the name). */
export function stopTag(plan: Plan, id: string): string {
  const v = plan.vertical_links.find((x) => x.id === id);
  if (v?.type !== 'elevator') return '';
  const m = /^[a-z]+-([a-z]+)(\d+)$/i.exec(id);
  return m ? `${m[1].toUpperCase()}${m[2]}` : (/-([a-z]+)$/i.exec(id)?.[1] ?? 'lift');
}
