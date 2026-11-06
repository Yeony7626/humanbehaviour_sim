// One definition of "the busiest" for every Flow readout (P6 visual review round 3, R3-FIX4b; round 4, R4-FIX4a): the
// cell × heading with the most people in the window drawn now when the lines are on (the busiest door arrow when only the
// doors are on). The right panel, the legend footer, the scale stamp and callout #1 all use `busiest()`, and name it by
// the corridor, door or edge it lies on in the plan's own room names (app/names.ts).
import { deskZones, SECTORS, type Plan, type Pt } from '@behavior-sim/sim-core';
import { doorGeom, smoothedRoutes, type MovementShow } from '../../layers/movement';
import { fmt } from '../../charts/format';
import { displayName, levelName } from '../names';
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
  const tag = plan.levels.length > 1 ? ` (${levelName(plan, level)})` : '';
  if (door) {
    const what = door.open ? `open edge ${door.code} (${door.between})` : `door ${door.code} (${door.between})`;
    if (room?.is_circulation || !room) return `corridor at ${what}${tag}`;
    return room.id === door.roomId && door.between === door.name ? `${displayName(room)} at its door ${door.code}${tag}` : `${what}${tag}`;
  }
  if (room) return room.is_circulation ? `corridor (${displayName(room)})${tag}` : `${displayName(room)}${tag}`;
  return `${levelName(plan, level)} (outside the rooms)`;
}

/** What sets the line scale top (R3-FIX4a; lines only since R4-FIX4b): "line: corridor at door D-17 (…)". */
export function scaleSource(plan: Plan | null, v: FlowView | null | undefined): { n: number; text: string } {
  const l = busiestLink(v);
  if (l) return { n: l.n, text: `line: ${plan ? corridorName(plan, l.level, l.p, []).name : l.level}` };
  return { n: 0, text: '' };
}

/** The headline number of a flow item, one rounding for the sentence, bullet, stamp, callout and ring (R5-FIX5). */
export const busyText = (n: number) => fmt(n, n < 10 ? 1 : 0);

/** A ranked flow item (R5-FIX5): a door by its crossings in the window (in + out), or a corridor segment (a cell ×
 *  heading) by the people walking it, both in people per window unit. `door` and `doorCode` are set only when the count
 *  IS that door's crossings; `pts` the route polyline through a link (its ring); `rooms` the spaces it names. */
export interface FlowItem { kind: 'link' | 'door'; n: number; level: string; p: Pt; name: string; door?: string; doorCode?: string; pts: Pt[]; rooms: string[]; inn?: number; out?: number }
/** @deprecated round-4 name: the busiest flow item. */
export type Busiest = FlowItem;

const inPolyPt = (p: readonly (readonly [number, number])[], x: number, y: number) => inPoly(p, [x, y]);
/** The space at one end of a route: a non-circulation room at the point, else the room a door within 2.5 m serves. */
function spaceAt(plan: Plan, level: string, p: Pt): Plan['rooms'][number] | undefined {
  const room = plan.rooms.find((r) => r.level === level && inPolyPt(r.polygon, p[0], p[1]));
  if (room && !room.is_circulation) return room;
  const d = doorNear(plan, level, p);
  const named = d ? plan.rooms.find((r) => r.id === d.roomId) : undefined;
  return named && !named.is_circulation ? named : undefined;
}
/** A corridor link named by the spaces it joins (R5-FIX5): "the corridor between Reception and Coffee Bar", "the
 *  corridor to Men's WC", "the walk through Open Plan (east wing, north)"; never a door code. */
export function corridorName(plan: Plan, level: string, p: Pt, route: readonly Pt[]): { name: string; rooms: string[] } {
  const room = plan.rooms.find((r) => r.level === level && inPolyPt(r.polygon, p[0], p[1]));
  const tag = plan.levels.length > 1 ? ` (${levelName(plan, level)})` : '';
  if (room && !room.is_circulation) return { name: `the walk through ${displayName(room)}${tag}`, rooms: [room.id] };
  const ends = route.length > 1 ? [route[0], route[route.length - 1]] : [];
  const sp = [...new Map(ends.map((e) => spaceAt(plan, level, e)).filter((r): r is Plan['rooms'][number] => !!r).map((r) => [r.id, r])).values()];
  if (sp.length >= 2) return { name: `the corridor between ${displayName(sp[0])} and ${displayName(sp[1])}${tag}`, rooms: sp.map((r) => r.id) };
  if (sp.length === 1) return { name: `the corridor to ${displayName(sp[0])}${tag}`, rooms: [sp[0].id] };
  return { name: room ? `the ${displayName(room)}${tag}` : `the corridor${tag}`, rooms: room ? [room.id] : [] };
}

/**
 * One ranked list on one measure (R5-FIX5): every door by its crossings in the window (in + out), when the door layer is
 * on, and every corridor segment by the people walking it, when the lines are on — people per window unit both — largest
 * first, one entry per cell. The busiest is item 0; the panel's top three, the bullet, the stamp, the callout and the
 * ring all name items of this list.
 */
export function flowRanking(plan: Plan | null, v: FlowView | null | undefined, show: Pick<MovementShow, 'lines' | 'doors'>, n = 5, withRoute = true): FlowItem[] {
  if (!plan || !v) return [];
  const geo = doorGeom(plan), out: FlowItem[] = [];
  if (show.doors) for (const [id, d] of v.doors) {
    const g = geo.get(id), door = plan.doors.find((x) => x.id === id);
    if (!g || !door) continue;
    const inn = (g.namedIsB ? d.ab : d.ba).mean, outN = (g.namedIsB ? d.ba : d.ab).mean, tot = inn + outN;
    if (!(tot > 0)) continue;
    const other = door.rooms.find((r) => r !== g.roomId);
    out.push({ kind: 'door', n: tot, level: door.level, p: g.m, name: g.open ? `open edge of ${g.between}` : `${g.between} door`, door: id, doorCode: g.code, pts: [g.m], rooms: [g.roomId, ...(other ? [other] : [])].filter(Boolean), inn, out: outN });
  }
  if (show.lines) {
    const links: (Link & { cell: number })[] = [];
    v.levels.forEach((L, li) => {
      for (let j = 0; j < L.counts.length; j++) {
        const c = L.counts[j];
        if (!(c > 0)) continue;
        const cell = Math.floor(j / SECTORS), tot = L.tot[j];
        const p: Pt = tot > 0 ? [L.pos[j * 2] / tot, L.pos[j * 2 + 1] / tot] : [L.x0 + ((cell % L.cols) + 0.5) * L.cell, L.y0 + (Math.floor(cell / L.cols) + 0.5) * L.cell];
        links.push({ n: c, level: L.id, li, j, p, cell: li * 1e7 + cell });
      }
    });
    links.sort((a, b) => b.n - a.n);
    const seen = new Set<number>();
    for (const l of links) {
      if (out.filter((x) => x.kind === 'link').length >= n) break;
      if (seen.has(l.cell)) continue;
      seen.add(l.cell);
      const L = v.levels[l.li];
      const route = withRoute ? routeThrough(plan, L, l) : null;
      const pts: Pt[] = route ?? [l.p];
      const nm = corridorName(plan, l.level, l.p, pts);
      // A door code only when the link's count IS that door's crossings (R5-FIX5: never "D-52 · in 0 · out 0").
      const dn = doorNear(plan, l.level, l.p), df = dn ? v.doors.get(dn.id) : undefined;
      const same = !!df && [df.ab.mean, df.ba.mean, df.ab.mean + df.ba.mean].some((x) => Math.abs(x - l.n) <= Math.max(0.05, 0.005 * l.n));
      if (out.some((x) => x.kind === 'link' && x.name === nm.name)) continue;
      out.push({ kind: 'link', n: l.n, level: l.level, p: l.p, name: nm.name, pts, rooms: nm.rooms, ...(same && dn ? { door: dn.id, doorCode: dn.code } : {}) });
    }
  }
  return out.sort((a, b) => b.n - a.n).slice(0, n);
}
/** The route polyline (smoothed, as drawn at a low clip) through a link, or null. */
function routeThrough(plan: Plan, L: FlowView['levels'][number], l: Link): Pt[] | null {
  const r = smoothedRoutes(plan, L, l.n, l.n * 0.25).find((x) => { for (let i = 0; i < x.pts.length; i += 2) if (Math.hypot(x.pts[i] - l.p[0], x.pts[i + 1] - l.p[1]) < L.cell) return true; return false; });
  return r ? Array.from({ length: r.pts.length / 2 }, (_, i) => [r.pts[i * 2], r.pts[i * 2 + 1]] as Pt) : null;
}

/** The busiest of the layers drawn now (R4-FIX4a; R5-FIX5 one quantity in every mode): item 0 of `flowRanking`. */
export function busiest(plan: Plan | null, v: FlowView | null | undefined, show: Pick<MovementShow, 'lines' | 'doors'>, withRoute = true): FlowItem | null {
  return flowRanking(plan, v, show, 1, withRoute)[0] ?? null;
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
