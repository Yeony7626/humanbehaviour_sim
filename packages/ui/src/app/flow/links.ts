// One definition of "the busiest" for every Flow readout (P6 visual review round 3, R3-FIX4b; round 4, R4-FIX4a): the
// cell × heading with the most people in the window drawn now when the lines are on (the busiest door arrow when only the
// doors are on). The right panel, the legend footer, the scale stamp and callout #1 all use `busiest()`, and name it by
// the corridor, door or edge it lies on in the plan's own room names (app/names.ts).
import { deskZones, SECTORS, type Plan, type Pt } from '@behavior-sim/sim-core';
import { doorGeom, flowRoutes, type MovementShow } from '../../layers/movement';
import { displayName } from '../names';
import type { FlowView } from './model';

export interface Link { n: number; level: string; li: number; j: number; p: Pt }

/** The busiest link (cell × heading sector) of a view, or null when nothing moved. */
export function busiestLink(v: FlowView | null | undefined): Link | null {
  if (!v) return null;
  let best: Link | null = null;
  v.levels.forEach((L, li) => {
    for (let j = 0; j < L.counts.length; j++) {
      const n = L.counts[j];
      if (!(n > 0) || (best && n <= best.n)) continue;
      const cell = Math.floor(j / SECTORS), tot = L.tot[j];
      const p: Pt = tot > 0 ? [L.pos[j * 2] / tot, L.pos[j * 2 + 1] / tot] : [L.x0 + ((cell % L.cols) + 0.5) * L.cell, L.y0 + (Math.floor(cell / L.cols) + 0.5) * L.cell];
      best = { n, level: L.id, li, j, p };
    }
  });
  return best;
}

/** The same link's count in another view of the same grid (peak link → its day mean). */
export const linkIn = (v: FlowView | null | undefined, l: Link | null): number => (v && l ? Number(v.levels[l.li]?.counts[l.j] ?? NaN) : NaN);

/** Largest door arrow (one direction) of a view: [count, door id, 'in' | 'out' of the named room]. */
export function busiestDoor(plan: Plan | null, v: FlowView | null | undefined): { n: number; id: string; dir: 'in' | 'out' } | null {
  if (!v) return null;
  const geo = plan ? doorGeom(plan) : null;
  let best: { n: number; id: string; dir: 'in' | 'out' } | null = null;
  for (const [id, d] of v.doors) {
    const namedIsB = geo?.get(id)?.namedIsB ?? true;
    for (const [n, dir] of [[namedIsB ? d.ab.mean : d.ba.mean, 'in'], [namedIsB ? d.ba.mean : d.ab.mean, 'out']] as const) if (n > (best?.n ?? 0)) best = { n, id, dir };
  }
  return best;
}

/** Thickest mark drawn in a view: the larger of its busiest link and its busiest door arrow. */
export const thickestDrawn = (plan: Plan | null, v: FlowView | null | undefined) => Math.max(busiestLink(v)?.n ?? 0, busiestDoor(plan, v)?.n ?? 0);

const inPoly = (p: readonly (readonly [number, number])[], [x, y]: Pt) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};

/** The door nearest a point within 2.5 m on a level, or null. */
export function doorNear(plan: Plan, level: string, p: Pt, within = 2.5): { id: string; code: string; between: string; name: string; open: boolean; roomId: string } | null {
  const geo = doorGeom(plan);
  let best: { d: number; id: string } | null = null;
  for (const d of plan.doors) {
    if (d.level !== level) continue;
    const g = geo.get(d.id);
    if (!g) continue;
    const dd = Math.hypot(g.m[0] - p[0], g.m[1] - p[1]);
    if (dd < within && (!best || dd < best.d)) best = { d: dd, id: d.id };
  }
  const g = best ? geo.get(best.id)! : null;
  return g ? { id: g.id, code: g.code, between: g.between, name: g.name, open: g.open, roomId: g.roomId } : null;
}

/** Where a link lies, in the plan's own room names (R4-FIX4a / R4-FIX9a): "corridor at door D-20 (Men's WC)", "Coffee
 *  Bar at its door D-07", "door D-52 (Reception ↔ Wellness / Lounge Room)", "corridor (Corridor (east))"; the nearest door
 *  within 2.5 m names it, else the room. Never "X by Y". */
export function linkName(plan: Plan, level: string, p: Pt): string {
  const door = doorNear(plan, level, p);
  const room = plan.rooms.find((r) => r.level === level && inPoly(r.polygon, p));
  const tag = plan.levels.length > 1 ? ` (${level})` : '';
  if (door) {
    const what = door.open ? `open edge ${door.code} (${door.between})` : `door ${door.code} (${door.between})`;
    if (room?.is_circulation || !room) return `corridor at ${what}${tag}`;
    return room.id === door.roomId && door.between === door.name ? `${displayName(room)} at its door ${door.code}${tag}` : `${what}${tag}`;
  }
  if (room) return room.is_circulation ? `corridor (${displayName(room)})${tag}` : `${displayName(room)}${tag}`;
  return `${level} (outside the rooms)`;
}

/** What sets the line scale top (R3-FIX4a; lines only since R4-FIX4b): "line: corridor at door D-17 (…)". */
export function scaleSource(plan: Plan | null, v: FlowView | null | undefined): { n: number; text: string } {
  const l = busiestLink(v);
  if (l) return { n: l.n, text: `line: ${plan ? linkName(plan, l.level, l.p) : l.level}` };
  return { n: 0, text: '' };
}

/** The busiest mark of the layers drawn now (R4-FIX4a), named once: the busiest link when the lines are on, else the
 *  busiest door arrow when the doors are on; `door` is the door that names it (callout #1, the halo); `pts` the route
 *  polyline through the link for the spotlight; `into` the people entering the named room by all its doors. */
export interface Busiest { kind: 'link' | 'door'; n: number; level: string; p: Pt; name: string; door?: string; doorCode?: string; pts: Pt[]; into?: number; intoName?: string }
export function busiest(plan: Plan | null, v: FlowView | null | undefined, show: Pick<MovementShow, 'lines' | 'doors'>, withRoute = true): Busiest | null {
  if (!plan || !v) return null;
  const geo = doorGeom(plan);
  /** People into a room by all its doors in this view. */
  const intoRoom = (roomId: string) => {
    let s = 0;
    for (const d of plan.doors) { const g = geo.get(d.id), f = v.doors.get(d.id); if (g && f && g.roomId === roomId) s += (g.namedIsB ? f.ab : f.ba).mean; }
    return s;
  };
  if (show.lines) {
    const l = busiestLink(v);
    if (!l) return null;
    const L = v.levels[l.li], door = doorNear(plan, l.level, l.p);
    // The route through the link (drawn routes at a low clip), for the 2 s spotlight.
    const route = !withRoute ? undefined : flowRoutes(plan, L, l.n, l.n * 0.25).find((r) => { for (let i = 0; i < r.pts.length; i += 2) if (Math.hypot(r.pts[i] - l.p[0], r.pts[i + 1] - l.p[1]) < L.cell) return true; return false; });
    const pts: Pt[] = route ? Array.from({ length: route.pts.length / 2 }, (_, i) => [route.pts[i * 2], route.pts[i * 2 + 1]] as Pt) : [l.p];
    const room = door ? plan.rooms.find((r) => r.id === door.roomId) : undefined;
    return { kind: 'link', n: l.n, level: l.level, p: l.p, name: linkName(plan, l.level, l.p), door: door?.id, doorCode: door?.code, pts, into: room ? intoRoom(room.id) : undefined, intoName: room ? displayName(room) : undefined };
  }
  if (show.doors) {
    const d = busiestDoor(plan, v), g = d ? geo.get(d.id) : undefined, door = d ? plan.doors.find((x) => x.id === d.id) : undefined;
    if (!d || !g || !door) return null;
    return { kind: 'door', n: d.n, level: door.level, p: g.m, name: `door ${g.code} (${g.between}), ${d.dir === 'in' ? 'in' : 'out'}`, door: d.id, doorCode: g.code, pts: [g.m], into: intoRoom(g.roomId), intoName: g.name };
  }
  return null;
}
/** Desk zones ranked by trips per occupant-day (R4-FIX4e): trips/day from the zone ÷ its desks, with N. */
export function topZones(plan: Plan, rv: FlowView | null): { zone: string; level: string; point: Pt; desks: number; trips: number; per: number; dest: string; via: string; tile: number }[] {
  if (!rv) return [];
  const dz = zonesOf(plan), by = new Map<string, { trips: number; best: { trips: number; dest: string; via: string } }>();
  for (const r of rv.ribbons) {
    const z = by.get(r.zone) ?? by.set(r.zone, { trips: 0, best: { trips: -1, dest: r.dest, via: r.via } }).get(r.zone)!;
    z.trips += r.trips;
    if (r.trips > z.best.trips) z.best = { trips: r.trips, dest: r.dest, via: r.via };
  }
  const all = [...by.entries()].flatMap(([id, z]) => {
    const zone = dz.zones.find((x) => x.id === id);
    return zone && zone.desks > 0 ? [{ zone: id, level: zone.level, point: zone.point, desks: zone.desks, trips: z.trips, per: z.trips / zone.desks, dest: z.best.dest, via: z.best.via, tile: dz.tile }] : [];
  });
  // A zone of one or two desks is noise as a rate: rank zones of at least ZONE_MIN_DESKS desks (A), all when none has.
  const big = all.filter((x) => x.desks >= ZONE_MIN_DESKS);
  return (big.length ? big : all).sort((a, b) => b.per - a.per || b.trips - a.trips);
}
/** Smallest desk zone ranked by trips per desk (A, R4-FIX4e). */
export const ZONE_MIN_DESKS = 4;
const zoneCache = new WeakMap<Plan, ReturnType<typeof deskZones>>();
const zonesOf = (plan: Plan) => zoneCache.get(plan) ?? zoneCache.set(plan, deskZones(plan)).get(plan)!;
