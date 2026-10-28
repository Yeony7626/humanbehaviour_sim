// Layout generator (spec §6 "layout generator", §11.2 "Suggested layouts as variants", §11.4.1–11.4.3, §11.4.7; owner
// 2026-10-22, suggest layouts). Pure and deterministic: a fixed, ordered enumeration (kit × orientation × anchor edge ×
// kit option), no random draw, no clock. It reads only the stated plan (through the loader) and the kit table; it never
// imports a run, a run record or a run metric, so neither the baseline furnish nor a candidate can depend on a
// simulation result. Candidates are edit lists in the existing ops only (§11.2); applying one is an ordinary variant.
import { centroid, distPointSeg, pointInPolygon, type Pt } from '../geom';
import { hashOf } from '../hash';
import { loadPlan } from '../plan/loader';
import { applyEditsStated, type AnyEdit } from '../plan/planEdits';
import { isPassable } from '../plan/thresholds';
import { isBlocking, resolveElement } from '../plan/elements';
import type { Door, Obstacle, Plan, ProgrammeTag, Room } from '../plan/schema';
import { LAYOUT_CLEAR as C, layoutKits, ROW_KITS, type Kit } from './kits';
import { bbox, rArea, rInter, rectInPoly, rectPoly, stripIntervals, type R } from './clearance';

export type SpaceRef = { kind: 'room'; id: string };
export interface LayoutRect { level: string; polygon: Pt[]; class: 'primary' | 'secondary' | 'egress'; width_m: number }
export interface LayoutKeepClear { level: string; polygon: Pt[]; reason: 'door' | 'swing' | 'counter' | 'window'; source_id: string }
export interface LayoutCandidate {
  id: string;
  space: SpaceRef;
  tag: ProgrammeTag;
  kit: string;
  variant: { orientation: 'long' | 'short'; anchor_edge: number; option: number };
  edits: AnyEdit[];
  places: { desk: number; seat: number; counter: number };
  aisles: LayoutRect[];
  keep_clear: LayoutKeepClear[];
  assumed: string[];
}
export interface LayoutResult { candidates: LayoutCandidate[]; places_required: number; places_fit: number; notes: string[] }
export interface LayoutOpts { max_candidates?: number; replace_drawn?: boolean }

export const DEFAULT_MAX_CANDIDATES = 6;
export const LAYOUT_ASSUMED = ['kit sizes and clearances (A)'] as const;
const EPS = 1e-9;
/** Spine (primary through-aisle) positions tried per kit option, in this order. */
const SPINES = ['door', 'lo', 'hi', 'none'] as const;
type Spine = (typeof SPINES)[number];
/** Segment elements (partitions, screens) are avoided with this half-width (m). */
const SEG_PAD = 0.05;

// ---------- the room frame (§11.4.3 step 1: minimum-area bounding rectangle, ties the lower edge index) ----------
interface Frame { identity: boolean; c: number; s: number; deg: number }
const toF = (f: Frame, p: Pt): Pt => (f.identity ? [p[0], p[1]] : [p[0] * f.c + p[1] * f.s, -p[0] * f.s + p[1] * f.c]);
const fromF = (f: Frame, p: Pt): Pt => (f.identity ? [p[0], p[1]] : [p[0] * f.c - p[1] * f.s, p[0] * f.s + p[1] * f.c]);
function frameOf(poly: Pt[]): Frame {
  let best = -1, bestA = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    let th = Math.atan2(b[1] - a[1], b[0] - a[0]) % (Math.PI / 2);
    if (th < 0) th += Math.PI / 2;
    const c = Math.cos(th), s = Math.sin(th);
    const q = poly.map((p) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c] as Pt);
    const r = bbox(q), A = (r.x1 - r.x0) * (r.y1 - r.y0);
    if (A < bestA - EPS) { bestA = A; best = i; }
  }
  const a = poly[best], b = poly[(best + 1) % poly.length];
  let th = Math.atan2(b[1] - a[1], b[0] - a[0]) % (Math.PI / 2);
  if (th < 0) th += Math.PI / 2;
  if (th < 1e-12 || Math.PI / 2 - th < 1e-12) return { identity: true, c: 1, s: 0, deg: 0 };
  return { identity: false, c: Math.cos(th), s: Math.sin(th), deg: (th * 180) / Math.PI };
}
const normDeg = (d: number) => { let x = d % 360; if (x > 180) x -= 360; if (x <= -180) x += 360; return x; };

// ---------- room membership (§11.4.1) ----------
const midOf = (s: [Pt, Pt]): Pt => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
/** An element lies in a room when its footprint centroid (segment midpoint) does, on the room's level. */
export function elementInRoom(o: Obstacle, room: Room): boolean {
  if (o.level !== room.level) return false;
  const p = o.polygon ? centroid(o.polygon) : o.segment ? midOf(o.segment) : null;
  return !!p && pointInPolygon(p, room.polygon);
}
/** §11.4.1: ≥ 1 target, every target `auto_generated`, and no element in it with resolved `use ≠ "none"`. */
export function layoutNotDrawn(plan: Plan, roomId: string): boolean {
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!room) return false;
  const ts = plan.targets.filter((t) => t.room === roomId);
  if (!ts.length || !ts.every((t) => t.auto_generated === true)) return false;
  return !plan.obstacles.some((o) => elementInRoom(o, room) && resolveElement(o).use !== 'none');
}

// ---------- one variant ----------
interface Item { r: R; height: number; use?: 'seat' | 'counter' | 'gathering'; capacity?: number; name: string; tids: number[] }
interface Tg { p: Pt; type: 'desk' | 'seat' | 'equipment'; assignment: 'assigned' | 'shared'; heading: number }
interface Built {
  items: Item[]; targets: Tg[];
  aisles: { r: R; cls: LayoutRect['class']; w: number }[];
  kcs: { r: R; reason: LayoutKeepClear['reason']; src: string }[];
  counterMove?: { id: string; p: Pt; heading: number };
}
interface Ctx {
  poly: Pt[];            // the room polygon in the frame
  bb: R;
  doors: { d: Door; seg: [Pt, Pt] }[];  // passable thresholds of the room, in the frame
  main: { d: Door; seg: [Pt, Pt] };
  obstacles: R[];        // kept blocking elements touching the room (frame bboxes)
  counterTarget?: { id: string };
  nReq: number;
}

const touch = (a: R, b: R) => {
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return (ox > EPS && oy > -EPS) || (oy > EPS && ox > -EPS);
};
const distPtR = (p: Pt, r: R) => Math.hypot(Math.max(r.x0 - p[0], 0, p[0] - r.x1), Math.max(r.y0 - p[1], 0, p[1] - r.y1));

/** Door keep-clear (§11.4.2): width + 0.3 m each side × 1.5 m on the room side; a door's leaf sector (radius = width) on
 *  the side it swings into, so the depth is max(1.5, width) there. Non-door kinds: the rectangle only. */
function doorKeepClear(poly: Pt[], roomId: string, d: Door, seg: [Pt, Pt]): R {
  const [a, b] = seg, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], m = midOf(seg);
  let n: Pt = [-u[1], u[0]];
  if (!pointInPolygon([m[0] + n[0] * 0.01, m[1] + n[1] * 0.01], poly)) n = [-n[0], -n[1]];
  const into = d.kind === undefined && (d.swing === 'both' || (d.swing === 'into-a' && d.rooms[0] === roomId) || (d.swing === 'into-b' && d.rooms[1] === roomId));
  const depth = into ? Math.max(C.door_depth_m, d.width_m) : C.door_depth_m;
  const p0: Pt = [a[0] - u[0] * C.door_side_m, a[1] - u[1] * C.door_side_m], p1: Pt = [b[0] + u[0] * C.door_side_m, b[1] + u[1] * C.door_side_m];
  return bbox([p0, p1, [p1[0] + n[0] * depth, p1[1] + n[1] * depth], [p0[0] + n[0] * depth, p0[1] + n[1] * depth]]);
}

function build(ctx: Ctx, roomId: string, kit: Kit, axis: 'x' | 'y', anchor: 'lo' | 'hi', option: number, spinePos: Spine): Built | null {
  const { poly, bb } = ctx;
  const uv = (u0: number, u1: number, v0: number, v1: number): R => (axis === 'x' ? { x0: u0, x1: u1, y0: v0, y1: v1 } : { x0: v0, x1: v1, y0: u0, y1: u1 });
  const P = (u: number, v: number): Pt => (axis === 'x' ? [u, v] : [v, u]);
  const uOf = (r: R): [number, number] => (axis === 'x' ? [r.x0, r.x1] : [r.y0, r.y1]);
  const vOf = (r: R): [number, number] => (axis === 'x' ? [r.y0, r.y1] : [r.x0, r.x1]);
  const [umin, umax] = uOf(bb), [vmin, vmax] = vOf(bb);
  const headingV = (s: number) => (axis === 'x' ? (s > 0 ? 90 : -90) : s > 0 ? 0 : 180);
  const kcs: Built['kcs'] = ctx.doors.map(({ d, seg }) => ({ r: doorKeepClear(poly, roomId, d, seg), reason: 'door' as const, src: d.id }));
  const obstacles = ctx.obstacles;
  const items: Item[] = [], targets: Tg[] = [], aisles: Built['aisles'] = [];
  let counterMove: Built['counterMove'];
  const dir = anchor === 'lo' ? 1 : -1;
  let cur = anchor === 'lo' ? vmin : vmax;
  const fits = (d: number) => (dir > 0 ? cur + d <= vmax + EPS : cur - d >= vmin - EPS);
  const take = (d: number): [number, number] => { const r: [number, number] = dir > 0 ? [cur, cur + d] : [cur - d, cur]; cur += dir * d; return r; };
  const aisleW = C.aisle_secondary_m;
  const strips: { v: [number, number]; cls: LayoutRect['class'] }[] = [];
  const bands: { v: [number, number]; parts: [number, number][] }[] = [];
  const parts = kit.parts;
  const depth = parts.reduce((s, x) => s + x, 0);
  const D = kit.dims;

  // Counter kits: the counter on the anchor wall (the wall farthest from the main threshold, so it faces it), its 1.5 m
  // front keep-clear, which is also an egress aisle; the existing counter target is moved onto the counter front.
  if (kit.kit === 'counter-tables' || kit.kit === 'reception-counter') {
    if (!fits(D.counter_depth + C.counter_front_m)) return null;
    const cv = take(D.counter_depth), uc = (umin + umax) / 2, L = D.counter_len;
    const cr = uv(uc - L / 2, uc + L / 2, cv[0], cv[1]);
    if (kcs.some((k) => rInter(k.r, cr) > EPS) || obstacles.some((o) => rInter(o, cr) > EPS) || !rectInPoly(poly, cr)) return null;
    items.push({ r: cr, height: D.counter_h, use: 'counter', name: 'counter', tids: [] });
    const fv = take(C.counter_front_m);
    const front = uv(uc - L / 2, uc + L / 2, fv[0], fv[1]);
    if (obstacles.some((o) => rInter(o, front) > EPS)) return null;
    kcs.push({ r: front, reason: 'counter', src: ctx.counterTarget?.id ?? 'counter' });
    strips.push({ v: fv, cls: 'egress' });
    if (ctx.counterTarget) counterMove = { id: ctx.counterTarget.id, p: P(uc, dir > 0 ? fv[0] + 0.35 : fv[1] - 0.35), heading: headingV(-dir) };
  } else if (ROW_KITS.has(kit.kit)) {
    // Row kits (step 3): the first row stands against the anchor wall; each row has its clear strip in front (an aisle of
    // the strip's width: egress class from 1.1 m, A).
    const fw = D.front, d = parts[0];
    while (fits(d + fw)) {
      const v = take(d);
      bands.push({ v, parts: [v] });
      strips.push({ v: take(fw), cls: fw >= C.egress_clear_m - EPS ? 'egress' : 'secondary' });
    }
    if (!bands.length) return null;
  } else if (kit.kit !== 'desk-room') {
    if (!fits(aisleW)) return null;
    strips.push({ v: take(aisleW), cls: 'secondary' });
  }
  if (parts.length && !ROW_KITS.has(kit.kit)) {
    while (fits(depth + aisleW)) {
      const v = take(depth), ps: [number, number][] = [];
      let c = dir > 0 ? v[0] : v[1];
      for (const d of parts) { ps.push(dir > 0 ? [c, c + d] : [c - d, c]); c += dir * d; }
      bands.push({ v, parts: ps });
      strips.push({ v: take(aisleW), cls: 'secondary' });
      if (kit.kit === 'table' || kit.kit === 'sofa-group') break;
    }
    if (!bands.length) return null;
  }
  // Row aisles inside the polygon, cut by kept obstacles.
  for (const s of strips) for (const [a, b] of stripIntervals(poly, axis, s.v[0], s.v[1])) {
    let pieces: [number, number][] = [[a, b]];
    for (const o of obstacles) {
      const [ov0, ov1] = vOf(o);
      if (Math.min(s.v[1], ov1) - Math.max(s.v[0], ov0) <= EPS) continue;
      const [ou0, ou1] = uOf(o);
      pieces = pieces.flatMap(([p, q]) => (ou1 <= p || ou0 >= q ? [[p, q]] : ([[p, ou0], [ou1, q]] as [number, number][]).filter(([x, y]) => y - x >= 0.3)));
    }
    for (const [p, q] of pieces) aisles.push({ r: uv(p, q, s.v[0], s.v[1]), cls: s.cls, w: s.v[1] - s.v[0] });
  }
  // The primary through-aisle (spine) across the rows.
  const W = C.aisle_primary_m;
  if (spinePos !== 'none' && strips.length) {
    const du = axis === 'x' ? midOf(ctx.main.seg)[0] : midOf(ctx.main.seg)[1];
    let s0 = spinePos === 'door' ? du - W / 2 : spinePos === 'lo' ? umin : umax - W;
    s0 = Math.max(umin, Math.min(umax - W, s0));
    const vlo = Math.min(...strips.map((s) => s.v[0])), vhi = Math.max(...strips.map((s) => s.v[1]));
    const other = axis === 'x' ? 'y' : 'x';
    const iv = stripIntervals(poly, other, s0, s0 + W).map(([a, b]) => [Math.max(a, vlo), Math.min(b, vhi)] as [number, number])
      .filter(([a, b]) => b - a > 0.3).sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]) || p[0] - q[0])[0];
    if (!iv) return null;
    const spine = uv(s0, s0 + W, iv[0], iv[1]);
    if (obstacles.some((o) => rInter(o, spine) > EPS) || items.some((i) => rInter(i.r, spine) > EPS)) return null;
    aisles.push({ r: spine, cls: 'primary', w: W });
  }
  // Connectors (primary, 1.2 m) from door keep-clears that touch no aisle to the nearest aisle.
  for (const k of kcs.filter((k) => k.reason === 'door')) {
    if (aisles.some((a) => touch(a.r, k.r))) continue;
    const dd = ctx.doors.find((x) => x.d.id === k.src)!, m = midOf(dd.seg);
    const horiz = Math.abs(dd.seg[0][1] - dd.seg[1][1]) < EPS;
    let best: R | null = null;
    for (const al of aisles) {
      let c: R;
      if (horiz) {
        if (al.r.x1 < m[0] + W / 2 || al.r.x0 > m[0] - W / 2) continue;
        c = k.r.y0 > m[1] - EPS ? { x0: m[0] - W / 2, x1: m[0] + W / 2, y0: k.r.y1, y1: al.r.y0 } : { x0: m[0] - W / 2, x1: m[0] + W / 2, y0: al.r.y1, y1: k.r.y0 };
      } else {
        if (al.r.y1 < m[1] + W / 2 || al.r.y0 > m[1] - W / 2) continue;
        c = k.r.x0 > m[0] - EPS ? { x0: k.r.x1, x1: al.r.x0, y0: m[1] - W / 2, y1: m[1] + W / 2 } : { x0: al.r.x1, x1: k.r.x0, y0: m[1] - W / 2, y1: m[1] + W / 2 };
      }
      if (c.x1 - c.x0 <= 0 || c.y1 - c.y0 <= 0) continue;
      if (!best || rArea(c) < rArea(best)) best = c;
    }
    if (!best || !rectInPoly(poly, best) || obstacles.some((o) => rInter(o, best!) > EPS) || items.some((i) => rInter(i.r, best!) > EPS)) return null;
    aisles.push({ r: best, cls: 'primary', w: W });
  }
  // Items along each band, from the band's low end; a slot is skipped where it meets a primary aisle, and the furniture
  // where it meets a keep-clear, a kept obstacle or an item already placed.
  const prim = () => aisles.filter((a) => a.cls === 'primary').map((a) => a.r);
  const tn = (p: Pt, type: Tg['type'], heading: number) => { targets.push({ p, type, assignment: type === 'desk' ? 'assigned' : 'shared', heading }); return targets.length - 1; };
  const tableK = Math.max(1, Math.ceil(ctx.nReq / 2));
  if (ROW_KITS.has(kit.kit)) for (const band of bands) {
    // One slot (an item, or the 4 racks of a bike-rack group) per `option` m along the row; its place in the front strip.
    const face = dir > 0 ? band.v[1] : band.v[0], tv = face + dir * D.target;
    const h = kit.kit === 'laundry-bank' && option > 0.7 + EPS ? D.h_pair : D.h;
    for (const [ia, ib] of stripIntervals(poly, axis, band.v[0], band.v[1])) {
      let u = ia;
      for (;;) {
        const L = option;
        if (u + L > ib + EPS) break;
        const slot = uv(u, u + L, band.v[0], band.v[1]);
        const hit = [...prim().filter((r) => rInter(r, slot) > EPS), ...[...kcs.map((x) => x.r), ...obstacles, ...items.map((i) => i.r)].filter((r) => rInter(r, slot) > EPS)];
        if (hit.length || !rectInPoly(poly, slot) || !pointInPolygon(P(u + L / 2, tv), poly)) { u = hit.length ? Math.max(u + 0.05, Math.min(...hit.map((r) => uOf(r)[1]))) : u + 0.1; continue; }
        const t1 = tn(P(u + L / 2, tv), 'equipment', headingV(-dir));
        if (kit.kit === 'bike-racks') {
          const pitch = D.pitch, k = Math.max(1, Math.round(L / pitch));
          for (let j = 0; j < k; j++) items.push({ r: uv(u + j * pitch, u + (j + 1) * pitch, band.v[0], band.v[1]), height: h, name: 'bike rack', tids: [t1] });
        } else items.push({ r: slot, height: h, name: kit.kit === 'parcel-shelves' ? 'shelving' : kit.kit === 'laundry-bank' ? 'washer / dryer' : kit.kit === 'bins' ? 'cart' : 'gym machine', tids: [t1] });
        u += L;
      }
    }
  }
  if (!ROW_KITS.has(kit.kit)) for (const band of bands) {
    const pc = (k: number) => (band.parts[k][0] + band.parts[k][1]) / 2;
    const fp = kit.kit === 'desk-room' ? [band.parts[0]] : kit.kit === 'bench-double' ? [band.parts[1], band.parts[2]] : [band.parts[1]];
    const fv0 = Math.min(...fp.map((x) => x[0])), fv1 = Math.max(...fp.map((x) => x[1]));
    for (const [ia, ib] of stripIntervals(poly, axis, band.v[0], band.v[1])) {
      let u = ia, si = 0, placedTable = false;
      while (!placedTable) {
        let L = kit.kit === 'sofa-group' ? (si % 3 === 0 ? D.sofa_len : D.armchair) : option;
        let k = 0;
        if (kit.kit === 'table') {
          // The longest table (≤ ⌈n/2⌉ seats a side) that fits the rest of the band.
          for (k = tableK; k >= 1 && u + k * option + D.table_end > ib + EPS; k--);
          if (k < 1) break;
          L = k * option + D.table_end;
        }
        if (u + L > ib + EPS) break;
        const slot = uv(u, u + L, band.v[0], band.v[1]);
        const furn = uv(u, u + L, fv0, fv1);
        const hit = [...prim().filter((r) => rInter(r, slot) > EPS), ...[...kcs.map((x) => x.r), ...obstacles, ...items.map((i) => i.r)].filter((r) => rInter(r, furn) > EPS)];
        if (hit.length || !rectInPoly(poly, slot)) { u = hit.length ? Math.max(u + 0.05, Math.min(...hit.map((r) => uOf(r)[1]))) : u + 0.1; continue; }
        if (kit.kit === 'bench-double') {
          const t1 = tn(P(u + L / 2, pc(0)), 'desk', headingV(dir)), t2 = tn(P(u + L / 2, pc(3)), 'desk', headingV(-dir));
          items.push({ r: uv(u, u + L, ...band.parts[1]), height: D.desk_h, name: 'desk', tids: [t1] }, { r: uv(u, u + L, ...band.parts[2]), height: D.desk_h, name: 'desk', tids: [t2] });
        } else if (kit.kit === 'bench-single') {
          const t1 = tn(P(u + L / 2, pc(0)), 'desk', headingV(dir));
          items.push({ r: uv(u, u + L, ...band.parts[1]), height: D.desk_h, name: 'desk', tids: [t1] });
        } else if (kit.kit === 'desk-room') {
          const t1 = tn(P(u + L / 2, pc(1)), 'desk', headingV(-dir));
          items.push({ r: uv(u, u + L, ...band.parts[0]), height: D.desk_h, name: 'desk', tids: [t1] });
        } else if (kit.kit === 'table') {
          const tids: number[] = [];
          for (let i = 0; i < 2 * k; i++) {
            const j = i < k ? i : i - k;
            tids.push(tn(P(u + D.table_end / 2 + option * (j + 0.5), i < k ? pc(0) : pc(2)), 'seat', headingV(i < k ? dir : -dir)));
          }
          items.push({ r: uv(u, u + L, ...band.parts[1]), height: D.table_h, use: 'gathering', capacity: 2 * k, name: 'table', tids });
          placedTable = true;
        } else if (kit.kit === 'counter-tables') {
          const off = (L - D.table_w) / 2;
          const t1 = tn(P(u + L / 2, pc(0)), 'seat', headingV(dir)), t2 = tn(P(u + L / 2, pc(2)), 'seat', headingV(-dir));
          items.push({ r: uv(u + off, u + off + D.table_w, ...band.parts[1]), height: D.table_h, use: 'seat', capacity: 2, name: 'cafe table', tids: [t1, t2] });
        } else if (kit.kit === 'sofa-group') {
          if (si % 3 === 0) {
            const t1 = tn(P(u + L / 4, pc(0)), 'seat', headingV(dir)), t2 = tn(P(u + (3 * L) / 4, pc(0)), 'seat', headingV(dir));
            items.push({ r: uv(u, u + L, ...band.parts[1]), height: D.seat_h, use: 'seat', capacity: 2, name: 'sofa', tids: [t1, t2] });
          } else {
            const t1 = tn(P(u + L / 2, pc(0)), 'seat', headingV(dir));
            const pv = band.parts[1], a = D.armchair;
            items.push({ r: uv(u, u + L, ...((dir > 0 ? [pv[0], pv[0] + a] : [pv[1] - a, pv[1]]) as [number, number])), height: D.seat_h, use: 'seat', capacity: 1, name: 'armchair', tids: [t1] });
          }
        }
        u += L; si++;
      }
    }
  }
  // Egress (§11.4.2): every place within its chair zone of the connected aisle + keep-clear union that reaches a
  // passable threshold of the room; an item is kept only if all its places are reached.
  const nodes: R[] = [...aisles.map((a) => a.r), ...kcs.map((k) => k.r)];
  const reached = new Set<number>(), stack: number[] = [];
  nodes.forEach((r, i) => { if (ctx.doors.some(({ seg }) => distPtR(midOf(seg), r) <= EPS)) { reached.add(i); stack.push(i); } });
  while (stack.length) { const i = stack.pop()!; nodes.forEach((r, j) => { if (!reached.has(j) && touch(nodes[i], r)) { reached.add(j); stack.push(j); } }); }
  const ok = (t: Tg) => [...reached].some((i) => distPtR(t.p, nodes[i]) <= C.chair_zone_m + EPS);
  if (counterMove && !ok({ p: counterMove.p, type: 'seat', assignment: 'shared', heading: 0 })) return null;
  const keepT = new Set<number>(), kept: Item[] = [];
  for (const it of items) {
    if (!it.tids.length) { kept.push(it); continue; }
    if (it.tids.every((t) => ok(targets[t]))) { kept.push(it); it.tids.forEach((t) => keepT.add(t)); }
  }
  const order = [...keepT].sort((a, b) => a - b), remap = new Map(order.map((i, k) => [i, k]));
  for (const it of kept) it.tids = it.tids.map((t) => remap.get(t)!);
  return { items: kept, targets: order.map((i) => targets[i]), aisles, kcs, counterMove };
}

/** The first n places in packing order; an item keeps the places it still has (a table with fewer chairs). */
function cut(b: Built, n: number): Built {
  const items = b.items.filter((it) => !it.tids.length || it.tids.some((t) => t < n)).map((it) => {
    const tids = it.tids.filter((t) => t < n);
    return it.use === 'gathering' && it.capacity !== undefined ? { ...it, tids, capacity: tids.length } : { ...it, tids };
  });
  return { ...b, items, targets: b.targets.slice(0, n) };
}

function editsOf(f: Frame, level: string, b: Built, prefix: string, removeEls: string[], removeTargets: string[], unsetQueue: string[]): AnyEdit[] {
  const out = (p: Pt): Pt => fromF(f, p);
  const hd = (h: number) => (f.identity ? h : normDeg(h + f.deg));
  const e: AnyEdit[] = [];
  for (const id of removeEls) e.push({ op: 'remove', id });
  for (const id of removeTargets) e.push({ op: 'remove', kind: 'target', id });
  let k = 0;
  for (const it of b.items) {
    const element: Obstacle = { id: `${prefix}-${k++}`, level, polygon: rectPoly(it.r).map(out), height_m: it.height, name: it.name, category: 'furniture' } as Obstacle;
    if (it.use) (element as { use?: string }).use = it.use;
    if (it.capacity !== undefined) (element as { capacity?: number }).capacity = it.capacity;
    e.push({ op: 'add', element });
  }
  for (const t of b.targets)
    e.push({ op: 'add', kind: 'target', entity: { id: `${prefix}-${k++}`, level, point: out(t.p), type: t.type, assignment: t.assignment, heading_deg: hd(t.heading) } } as AnyEdit);
  if (b.counterMove) {
    e.push({ op: 'modify', kind: 'target', id: b.counterMove.id, set: { point: out(b.counterMove.p), heading_deg: hd(b.counterMove.heading) } });
    for (const id of unsetQueue) e.push({ op: 'modify', kind: 'service_point', id, unset: ['queue_zone'] });
  }
  return e;
}

/** Window band (§11.4.2): no added element taller than 1.1 m within 1.0 m of a glazed threshold to outside. */
function windowBandOk(items: Item[], glazed: [Pt, Pt][]): boolean {
  for (const it of items) {
    if (it.height <= C.window_height_m + EPS) continue;
    const poly = rectPoly(it.r);
    for (const [a, b] of glazed) {
      const d = Math.min(...poly.map((p) => distPointSeg(p, [a, b])), distPtR(a, it.r), distPtR(b, it.r));
      if (d < C.window_band_m - EPS) return false;
    }
  }
  return true;
}

const empty = (n_req: number, note: string): LayoutResult => ({ candidates: [], places_required: n_req, places_fit: 0, notes: [note] });

/**
 * §11.4.3: candidates for one space, in the canonical order. Same stated plan + space + opts ⇒ equal canonical-JSON bytes.
 * Never modifies `stated`.
 */
export function generateLayouts(stated: unknown, space: SpaceRef, opts: LayoutOpts = {}): LayoutResult {
  const base = structuredClone(stated);
  const plan = loadPlan(structuredClone(base));
  if (Array.isArray(plan)) return empty(0, 'the plan does not load');
  const room = plan.rooms.find((r) => r.id === space.id);
  if (!space || space.kind !== 'room' || !room) return empty(0, `no room ${space?.id}`);
  const kits = layoutKits.filter((k) => k.tag === room.tag && !(k.unless_label && room.label !== undefined && new RegExp(k.unless_label, 'i').test(room.label.trim())));
  const counterOnly = kits.length > 0 && kits.every((k) => k.parts.length === 0);
  const n_req = counterOnly ? 0 : room.capacity;
  if (!kits.length) return empty(n_req, `no layout kit for tag ${room.tag}`);
  const max = Number.isInteger(opts.max_candidates) && (opts.max_candidates as number) >= 1 ? (opts.max_candidates as number) : DEFAULT_MAX_CANDIDATES;
  // §11.4.1: drawn furniture (stated targets, or elements with use ≠ "none") is replaced only with replace_drawn.
  const roomTargets = plan.targets.filter((t) => t.room === room.id);
  const useEls = plan.obstacles.filter((o) => elementInRoom(o, room) && resolveElement(o).use !== 'none');
  const drawn = roomTargets.some((t) => t.auto_generated !== true) || useEls.length > 0;
  if (drawn && opts.replace_drawn !== true) return empty(n_req, 'the room has drawn furniture: tick "replace the drawn furniture"');
  const counter = roomTargets.find((t) => t.type === 'counter' && t.auto_generated !== true);
  const removeTargets = roomTargets.filter((t) => t.auto_generated !== true && t !== counter).map((t) => t.id);
  const removeEls = opts.replace_drawn === true ? useEls.map((o) => o.id) : [];
  const unsetQueue = counter ? ((base as { service_points?: { id: string; target: string; queue_zone?: unknown }[] }).service_points ?? []).filter((s) => s.target === counter.id && s.queue_zone !== undefined).map((s) => s.id) : [];

  const f = frameOf(room.polygon);
  const poly = room.polygon.map((p) => toF(f, p));
  const bb = bbox(poly);
  const doors = plan.doors.filter((d) => d.level === room.level && d.rooms.includes(room.id) && isPassable(d)).map((d) => ({ d, seg: [toF(f, d.segment[0]), toF(f, d.segment[1])] as [Pt, Pt] }));
  if (!doors.length) return empty(n_req, 'the room has no passable threshold');
  const main = [...doors].sort((p, q) => q.d.width_m - p.d.width_m || (p.d.id < q.d.id ? -1 : p.d.id > q.d.id ? 1 : 0))[0];
  const removed = new Set(removeEls);
  const obstacles: R[] = [];
  for (const o of plan.obstacles) {
    if (o.level !== room.level || !isBlocking(o) || removed.has(o.id)) continue;
    let r: R | null = null;
    if (o.polygon) r = bbox(o.polygon.map((p) => toF(f, p)));
    else if (o.segment) { const q = bbox(o.segment.map((p) => toF(f, p))); r = { x0: q.x0 - SEG_PAD, x1: q.x1 + SEG_PAD, y0: q.y0 - SEG_PAD, y1: q.y1 + SEG_PAD }; }
    if (r && rInter(r, bb) > EPS) obstacles.push(r);
  }
  const glazed = plan.doors.filter((d) => d.level === room.level && d.kind === 'glazed' && d.rooms.includes(room.id) && d.rooms.includes('outside')).map((d) => [toF(f, d.segment[0]), toF(f, d.segment[1])] as [Pt, Pt]);
  const ctx: Ctx = { poly, bb, doors, main, obstacles, counterTarget: counter ? { id: counter.id } : undefined, nReq: n_req };

  // §11.4.3 step 3: kit × orientation × anchor edge × kit option (× spine position).
  const wide = bb.x1 - bb.x0 >= bb.y1 - bb.y0;
  const mm = midOf(main.seg);
  const raw: { kit: Kit; orientation: 'long' | 'short'; anchor_edge: number; option: number; b: Built }[] = [];
  for (const kit of kits)
    for (const orientation of ['long', 'short'] as const) {
      const axis: 'x' | 'y' = (orientation === 'long') === wide ? 'x' : 'y';
      const V = axis === 'x' ? 1 : 0;
      const lo = axis === 'x' ? bb.y0 : bb.x0, hi = axis === 'x' ? bb.y1 : bb.x1;
      const anchors = ([['lo', Math.abs(mm[V] - lo)], ['hi', Math.abs(mm[V] - hi)]] as const).slice().sort((p, q) => q[1] - p[1]).map((x) => x[0]);
      anchors.forEach((anchor, ai) => kit.options.forEach((option, oi) => SPINES.forEach((sp, si) => {
        const b = build(ctx, room.id, kit, axis, anchor, option, sp);
        if (b && windowBandOk(b.items, glazed)) raw.push({ kit, orientation, anchor_edge: ai, option: oi * SPINES.length + si, b });
      })));
    }
  const places_fit = raw.reduce((m, r) => Math.max(m, r.b.targets.length), 0);
  const n = Math.min(n_req, places_fit);
  const notes: string[] = [];
  if (n < n_req) notes.push(`fits ${n} of ${n_req} places`);
  if (n_req > 0 && n === 0) return { candidates: [], places_required: n_req, places_fit, notes };
  const candidates: LayoutCandidate[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (candidates.length >= max) break;
    if (r.b.targets.length < n) continue;
    const b = cut(r.b, n);
    // Valid iff applyEditsStated + loadPlan return no error; duplicates by applied plan.hash collapse to the first (the
    // probe uses one neutral id prefix, so two equal layouts hash equal).
    const st = applyEditsStated(structuredClone(base), editsOf(f, room.level, b, `lay-${room.id}-probe`, removeEls, removeTargets, unsetQueue));
    if (Array.isArray(st)) continue;
    const lp = loadPlan(st);
    if (Array.isArray(lp)) continue;
    const key = hashOf(lp);
    if (seen.has(key)) continue;
    seen.add(key);
    const k = candidates.length, id = `lay-${room.id}-${k}`;
    const out = (p: Pt): Pt => fromF(f, p);
    candidates.push({
      id, space: { kind: 'room', id: room.id }, tag: room.tag, kit: r.kit.kit,
      variant: { orientation: r.orientation, anchor_edge: r.anchor_edge, option: r.option },
      edits: editsOf(f, room.level, b, id, removeEls, removeTargets, unsetQueue),
      places: { desk: b.targets.filter((t) => t.type === 'desk').length, seat: b.targets.filter((t) => t.type === 'seat').length, counter: b.counterMove ? 1 : 0 },
      aisles: b.aisles.map((a) => ({ level: room.level, polygon: rectPoly(a.r).map(out), class: a.cls, width_m: a.w })),
      keep_clear: b.kcs.map((x) => ({ level: room.level, polygon: rectPoly(x.r).map(out), reason: x.reason, source_id: x.src })),
      assumed: [...LAYOUT_ASSUMED],
    });
  }
  return { candidates, places_required: n_req, places_fit, notes };
}

/** §11.4.3 step 5: the baseline furnish = candidate 0's edits (rule-picked; it never reads a run). */
export function furnishBaseline(stated: unknown, space: SpaceRef): AnyEdit[] {
  const c = generateLayouts(stated, space).candidates;
  return c.length ? c[0].edits : [];
}
