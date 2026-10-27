// Planned-event helpers (spec §9 v1): nearest feasible space by graph distance, seat assignment.
import { accessRank, type RouteOpts } from '../actor/route';
import type { Actor, World } from '../actor/fsm';
import { ceilingCapacity } from '../population/occupancy';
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
export function resolveSpace(w: World, actors: Actor[], live: Iterable<SimEvent>, ev: SimEvent): { room: number; seats: number[] } | null {
  const q = ev.space!, n = ev.participants.length;
  const parts = ev.participants.map((id) => actors[id]);
  const access = Math.min(...parts.map((a) => a.access));
  const opts: RouteOpts = { access, no_stair: parts.some(a => !!a.script.always_lift || (!!a.script.impaired && w.config.parameters.vertical.stair_share.impaired_always_lift)) };
  const claims = roomClaims(live), held = seatClaims(live);
  const from = ev.nearest_to >= 0 ? ev.nearest_to : roomOfActor(w, parts[0]);
  let best = -1, bestCost = Infinity;
  w.plan.rooms.forEach((r, i) => {
    if (r.tag !== q.tag || accessRank(r.access) > access) return;
    const claimed = claims.get(i) ?? 0;
    if (r.bookable && claimed > 0) return;
    const cap = r.bookable ? r.capacity : ceilingCapacity(r);
    if (claimed + n > cap || cap < (q.capacity ?? 0)) return;
    const cost = from < 0 ? 0 : w.router.graphCost(from, i, opts);
    if (cost < bestCost) { best = i; bestCost = cost; }
  });
  if (best < 0) return null;
  const free = w.plan.targets.map((t, i) => (t.room === w.plan.rooms[best].id && !held.has(i) ? i : -1)).filter((i) => i >= 0);
  return { room: best, seats: ev.participants.map((_, k) => free[k] ?? -1) };
}

export function roomOfActor(w: World, a: Actor): number {
  if (a.dwell_room >= 0) return a.dwell_room;
  return Number.isNaN(a.x) ? -1 : w.router.roomOf(a.level, [a.x, a.y]);
}
