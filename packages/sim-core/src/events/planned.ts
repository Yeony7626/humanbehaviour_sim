// Planned-event helpers (spec §9 v1): nearest feasible space by graph distance, seat assignment.
import type { RouteOpts } from '../actor/route';
import type { Actor, World } from '../actor/fsm';
import { ceilingCapacity } from '../population/occupancy';
import { programmeZones } from '../plan/zones';
import { pointInPolygon, type Pt } from '../geom';
import { candidates, freePlace } from './destination';
import { fixtureGroups } from '../plan/fixtures';
import type { SimEvent } from './types';

/** Participants of active events per room (claims count against a room's capacity). */
export function roomClaims(events: Iterable<SimEvent>): Map<number, number> {
  const m = new Map<number, number>();
  for (const e of events) if ((e.state === 'gathering' || e.state === 'running') && e.room >= 0) m.set(e.room, (m.get(e.room) ?? 0) + e.participants.length);
  return m;
}

/** Target indices held by active events. */
export function seatClaims(events: Iterable<SimEvent>): Set<number> {
  const s = new Set<number>();
  for (const e of events) if (e.state === 'gathering' || e.state === 'running') for (const t of e.seats) if (t >= 0) s.add(t);
  return s;
}

/**
 * Nearest feasible room by graph distance from `nearest_to` (§9): tag matches, every participant may enter, bookable
 * rooms are not held by another event, occupancy claims + n ≤ capacity. Returns the room index and one seat per participant
 * (−1 = room centroid when seats run out). null when no room qualifies.
 */
export function resolveSpace(w: World, actors: Actor[], live: Iterable<SimEvent>, ev: SimEvent, roomOk?: (i: number) => boolean): { room: number; seats: number[]; point?: Pt } | null {
  const q = ev.space!, n = ev.participants.length;
  const parts = ev.participants.map((id) => actors[id]);
  const access = Math.min(...parts.map((a) => a.access));
  const opts: RouteOpts = { access, no_stair: parts.some(a => !!a.script.always_lift || (!!a.script.impaired && w.config.parameters.vertical.stair_share.impaired_always_lift)) };
  const claims = roomClaims(live), held = seatClaims(live);
  const from = ev.nearest_to >= 0 ? ev.nearest_to : roomOfActor(w, parts[0]);
  // Admission (§1.4 `admits`, step 3): every participant's groups meet the room's groups (the ladder for legacy actors).
  const masks = parts.map((a) => (1 << a.access) | a.groups);
  const admitted = (i: number) => masks.every((m) => (w.router.roomMask(i) & m) !== 0);
  let best = -1, bestCost = Infinity;
  // §9.1 C5 (owner 2026-11-03, A): the 62.1 ceiling does not refuse a room with fixture groups (the line is unbounded).
  const grouped = new Set(fixtureGroups(w.plan).map((g) => g.room));
  // §11.8 WB7 (owner 2026-11-04): a drink trip (`cafe-kitchen` event) goes only to a non-public cafe-kitchen; lunch may use a
  // public café. Plans without a public café take none of this.
  const drink = ev.kind === 'cafe-kitchen';
  const publicCafe = (i: number) => drink && w.plan.rooms[i].tag === 'cafe-kitchen' && w.plan.rooms[i].access === 'public';
  w.plan.rooms.forEach((r, i) => {
    if (r.tag !== q.tag || !admitted(i) || publicCafe(i)) return;
    if (roomOk && !roomOk(i)) return;
    const claimed = claims.get(i) ?? 0;
    if (r.bookable && claimed > 0) return;
    const cap = r.bookable ? r.capacity : grouped.has(i) ? Infinity : ceilingCapacity(r);
    if (claimed + n > cap || cap < (q.capacity ?? 0)) return;
    const cost = from < 0 ? 0 : w.router.graphCost(from, i, opts);
    if (cost < bestCost) { best = i; bestCost = cost; }
  });
  // Step 3 (§9, D2): a programme zone of the tag is a destination too, for a one-participant event (a trip; A). Rooms win a
  // tie. A plan without programme zones takes none of this path, so every legacy log is unchanged.
  if (n === 1 && programmeZones(w.plan, q.tag).length && !(q.capacity! > 1)) {
    const a = parts[0], at: Pt | null = Number.isNaN(a.x) ? null : [a.x, a.y];
    const pts: { room: number; p: Pt }[] = [];
    for (const e of live) if ((e.state === 'gathering' || e.state === 'running') && e.room >= 0) {
      if (e.point && e.guest < 0) pts.push({ room: e.room, p: e.point.p });
      for (const t of e.seats) if (t >= 0) pts.push({ room: w.plan.rooms.findIndex((r) => r.id === w.plan.targets[t].room), p: w.plan.targets[t].point });
    }
    for (const c of candidates(w, q.tag, from, at, opts, (i) => admitted(i) && !publicCafe(i))) {
      if (c.zone < 0) { if (best >= 0 && c.room === best) break; continue; } // the chosen room is reached first: rooms keep their legacy choice
      if (best >= 0 && c.cost >= bestCost) break;
      const load = pts.filter((x) => x.room === c.room && pointInPolygon(x.p, c.poly!)).length + w.agendaLoad(c.room, c.poly!);
      if (load + n > c.cap) continue;
      const pl = freePlace(c, pts);
      if (!pl) continue;
      const ti = pl.target !== undefined ? w.plan.targets.findIndex((t) => t.id === pl.target) : -1;
      return ti >= 0 ? { room: c.room, seats: [ti] } : { room: c.room, seats: [-1], point: pl.point };
    }
  }
  if (best < 0) return null;
  // A fixture target is never a seat (§9.1 C5); plans without fixtures keep every target.
  const free = w.plan.targets.map((t, i) => (t.room === w.plan.rooms[best].id && !held.has(i) && t.fixture === undefined ? i : -1)).filter((i) => i >= 0);
  return { room: best, seats: ev.participants.map((_, k) => free[k] ?? -1) };
}

export function roomOfActor(w: World, a: Actor): number {
  if (a.dwell_room >= 0) return a.dwell_room;
  return Number.isNaN(a.x) ? -1 : w.router.roomOf(a.level, [a.x, a.y]);
}
