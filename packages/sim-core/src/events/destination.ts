// Destination spaces at run time (spec §9 "Destination at run time"; owner 2026-10-22, D1–D10, step 3). The destination of
// a residential trip (and, through `resolveSpace`, of an office trip) is the nearest feasible space by graph distance:
// - the space has the activity's destination tag: a room, or a programme zone (§1.2);
// - `admits` holds (§1.4);
// - occupancy is below capacity (rooms: the §8 62.1 ceiling as for every transient room; zones: `resolveZone` capacity).
// The distance to a zone is the graph distance to its room plus the walk from the room entry to the zone's first place
// (A: from the actor itself when it already stands in that room, else from the room centroid, the point the graph distances
// are measured between). Ties go to rooms before zones, then the lower id (A). Pure reads of the world; no stream.
import { dist, pointInPolygon, type Pt } from '../geom';
import type { Actor, World } from '../actor/fsm';
import { centroid } from '../geom';
import { placesOf, type PlaceOf } from '../plan/places';
import { programmeZones, resolveZone } from '../plan/zones';
import type { ProgrammeTag, Zone } from '../plan/schema';
import { ceilingCapacity } from '../population/occupancy';
import type { RouteOpts } from '../actor/route';

/** A chosen destination: its room (zone room for a zone), the zone index (−1 a room), the place and the target index (−1 a lattice point). */
export interface Destination { room: number; zone: number; place: PlaceOf; target: number }

/** Room or zone of a destination candidate. */
interface Cand { room: number; zone: number; id: string; cost: number; places: PlaceOf[]; cap: number; poly: Pt[] | null }

/** Candidate spaces of a tag in cost order (rooms before zones on a tie, then the lower id). */
export function candidates(w: World, tag: ProgrammeTag, from: number, at: Pt | null, opts: RouteOpts, admitted: (room: number) => boolean): Cand[] {
  const out: Cand[] = [];
  const v = w.config.parameters.speed.free_mean_mps;
  w.plan.rooms.forEach((r, i) => {
    if (r.tag !== tag || !admitted(i)) return;
    const cost = from < 0 ? 0 : w.router.graphCost(from, i, opts);
    if (!Number.isFinite(cost)) return;
    out.push({ room: i, zone: -1, id: r.id, cost, places: placesOf(w.plan, { kind: 'room', id: r.id }), cap: ceilingCapacity(r), poly: null });
  });
  const zones = programmeZones(w.plan, tag);
  zones.forEach((z) => {
    const ri = w.plan.rooms.findIndex((r) => r.id === z.room);
    if (ri < 0 || !admitted(ri)) return;
    const g = from < 0 ? 0 : w.router.graphCost(from, ri, opts);
    if (!Number.isFinite(g)) return;
    const places = placesOf(w.plan, { kind: 'zone', id: z.id });
    const first = places[0]?.point ?? centroid(z.polygon);
    const origin = ri === from && at ? at : centroid(w.plan.rooms[ri].polygon);
    out.push({ room: ri, zone: w.plan.zones.indexOf(z), id: z.id, cost: g + dist(origin, first) / v, places, cap: resolveZone(w.plan, z).capacity, poly: z.polygon });
  });
  out.sort((x, y) => x.cost - y.cost || (x.zone < 0 ? 0 : 1) - (y.zone < 0 ? 0 : 1) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return out;
}

/** Where an actor is headed or stays for a destination dwell: its route target point while travelling, else its position. */
function claimPoint(a: Actor): Pt | null {
  if (a.state === 0) return null;
  if (a.state === 6 || a.state === 7) return [a.x, a.y];
  return [a.route_to_x, a.route_to_y];
}

/**
 * Load of a space now: actors dwelling in it or travelling to it for an agenda destination (`claims`), plus event claims
 * (`eventPoints`, the places of gathering / running events). Rooms: by room index; zones: by point in the zone polygon.
 */
export function loadOf(c: Cand, claims: { room: number; p: Pt }[]): number {
  let n = 0;
  for (const x of claims) if (x.room === c.room && (c.poly === null || pointInPolygon(x.p, c.poly))) n++;
  return n;
}

/** The current destination claims of every actor (other than `self`) bound for or dwelling at a destination space. */
export function destinationClaims(w: World, actors: readonly Actor[], self: number, isDest: (a: Actor) => boolean): { room: number; p: Pt }[] {
  const out: { room: number; p: Pt }[] = [];
  for (const a of actors) {
    if (a.id === self || !isDest(a)) continue;
    const p = claimPoint(a);
    const room = a.state === 6 || a.state === 7 ? a.dwell_room : a.route_dest;
    if (p && room >= 0) out.push({ room, p });
  }
  return out;
}

/** First place of a candidate that no claim holds (within 0.05 m), else its first place. */
export function freePlace(c: Cand, claims: { room: number; p: Pt }[]): PlaceOf | undefined {
  const taken = (q: Pt) => claims.some((x) => x.room === c.room && dist(x.p, q) <= 0.05);
  return c.places.find((pl) => !taken(pl.point)) ?? c.places[0];
}

/** The programme zone of a room holding a point (the dwell's zone, §9 `dwell.zone`), or undefined. */
export function zoneAt(zones: readonly Zone[], roomId: string, p: Pt): Zone | undefined {
  return zones.find((z) => z.programme !== undefined && z.room === roomId && pointInPolygon(p, z.polygon));
}
