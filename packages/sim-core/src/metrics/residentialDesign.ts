// Residential design metrics (spec §11 "Lift waits by population", "Lobby flows by population", §11.5.1 generic problem
// types; owner 2026-10-22, D1–D10, step 3). Pure, read-only functions over the plan, the resolved config and a run's own
// contract types (events, run record); the population of a seed is regenerated from (plan, config, seed) — the generator
// is deterministic (§5) — so no log byte changes. The diagnosis (ui `derive.ts`) turns them into the residential cards.
//
// Readings (A, coding agent, recorded in decisions.md):
// - overfull: per destination space (room or programme zone of a residential destination tag), the peak of concurrent
//   dwells there, and the peak of concurrent trips that wanted it first (it is the nearest space of the tag from the
//   resident's home, by the §9 distance): when that demand exceeds the space's places, people were turned to farther spaces;
// - far: per home (unit entry door) and destination tag, the walk to the nearest space of the tag, × the library trip rate;
// - through-dwell: the main walks (each entrance to each lift or stair stop of its level) that cross a destination zone
//   or room; people = arrivals through that entrance in the run;
// - exposed: unit entry doors that other homes' walks to the core pass within 1.5 m of; passes = those homes' door
//   crossings in the run (a geometric proxy for the §11.1 E "in view" passer count, which the diagnosis pipeline does not run);
// - lift waits by population and hour (elevator `queue` records joined to the regenerated population);
// - encounters per space (encounter records by the room of their cell): descriptive.
import { centroid, dist, distPointSeg, pointInPolygon, segIntersect, type Pt } from '../geom';
import type { RunConfig } from '../config';
import type { Plan, ProgrammeTag } from '../plan/schema';
import { isPassable } from '../plan/thresholds';
import { placesOf } from '../plan/places';
import { programmeZones, resolveZone } from '../plan/zones';
import type { EventRecord } from '../record/events';
import type { RunRecord } from '../record/runRecord';
import { generatePopulation } from '../population/generator';
import { ceilingCapacity } from '../population/occupancy';
import { createStreams } from '../rng';
import type { WalkGrid } from '../spatial/grid';
import { accessRank, type Router } from '../actor/route';
import { groupMask, populationGroups } from '../plan/access';
import { residentialActivities } from '../programmes/views';
import { LIBRARY } from '../programmes/library';
import type { RoomGraph } from '../spatial/graph';

/** Destination tags of residential trips (§9), and the walks a day per unit behind each (laundry: 3 visits a session). */
export const RES_DEST_TAGS: readonly ProgrammeTag[] = ['parcel-room', 'laundry', 'garbage-room', 'bike-room', 'amenity', 'storage'];

export interface ResSpace { id: string; kind: 'room' | 'zone'; tag: ProgrammeTag; room: string; level: string; point: Pt; places: number; capacity: number }
export interface ResFarRow { unit: string; level: string; point: Pt; tag: ProgrammeTag; space: string; s: number; m: number; levels: number }
export interface ResThrough { space: string; kind: 'room' | 'zone'; entrance: string; link: string; level: string; point: Pt }
export interface ResExposed { unit: string; door: string; level: string; point: Pt; passed_by: string[] }
export interface ResidentialStatic {
  spaces: ResSpace[]; far: ResFarRow[]; through: ResThrough[]; exposed: ResExposed[];
  /** Visits a day per unit per destination tag (library / config rates; laundry × visits a session). */
  visits: Partial<Record<ProgrammeTag, number>>;
  /** First-choice space of each (unit, tag): the nearest by the §9 distance. */
  first: Record<string, Partial<Record<ProgrammeTag, string>>>;
  units: number;
}
interface SpatialLike { grids: WalkGrid[]; graph: RoomGraph; router: Router }

/** Where a person stands for a space: its first place, else its centroid. */
const spacePoint = (plan: Plan, kind: 'room' | 'zone', id: string, poly: Pt[]): Pt => placesOf(plan, { kind, id })[0]?.point ?? centroid(poly);

export function residentialStatic(plan: Plan, config: RunConfig, sp: SpatialLike): ResidentialStatic {
  const spaces: ResSpace[] = [];
  for (const r of plan.rooms) if (RES_DEST_TAGS.includes(r.tag))
    spaces.push({ id: r.id, kind: 'room', tag: r.tag, room: r.id, level: r.level, point: spacePoint(plan, 'room', r.id, r.polygon), places: placesOf(plan, { kind: 'room', id: r.id }).length, capacity: ceilingCapacity(r) });
  for (const z of programmeZones(plan)) if (RES_DEST_TAGS.includes(z.programme!))
    spaces.push({ id: z.id, kind: 'zone', tag: z.programme!, room: z.room, level: z.level, point: spacePoint(plan, 'zone', z.id, z.polygon), places: placesOf(plan, { kind: 'zone', id: z.id }).length, capacity: resolveZone(plan, z).capacity });
  const units = plan.rooms.filter((r) => r.tag === 'unit');
  const lvl = (id: string) => plan.levels.findIndex((l) => l.id === id);
  // A resident's walk (§1.4: class invited + the resident group, so the step-3 shared rooms are enterable).
  const v = config.parameters.speed.free_mean_mps, opts = { access: accessRank('invited'), no_stair: false, groups: groupMask(populationGroups('resident')) };
  const doorOf = (u: Plan['rooms'][number]) => plan.doors.find((d) => isPassable(d) && d.rooms.includes(u.id) && d.rooms.some((x) => x !== u.id && x !== 'outside' && !units.some((w) => w.id === x)));
  const home = (u: Plan['rooms'][number]): Pt => { const d = doorOf(u); return d ? [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2] : centroid(u.polygon); };
  const routeTo = (fromLevel: string, p: Pt, toLevel: string, q: Pt) => sp.router.route({ level: lvl(fromLevel), p }, { level: lvl(toLevel), p: q }, opts);
  const tripOfRoute = (r: NonNullable<ReturnType<Router['route']>>) => {
    let m = 0, s = 0, levels = 0;
    for (const leg of r.legs) {
      if (leg.kind === 'walk') { m += leg.length_m; s += leg.length_m / v; continue; }
      if (leg.kind === 'steps' || leg.kind === 'ramp') { s += leg.duration_s; continue; }
      levels++; m += leg.length_m; s += leg.duration_s;
      if (leg.kind === 'elevator') s += sp.graph.edges.find((e) => e.via === leg.link && e.kind === 'elevator')?.wait_s ?? 0;
    }
    return { m, s, levels };
  };
  // Visits a day per unit per tag (resolved config rates).
  const visits: Partial<Record<ProgrammeTag, number>> = {};
  const acts = residentialActivities(LIBRARY);
  for (const [id, rec] of Object.entries(config.residential?.activities ?? {})) {
    const tag = acts.find((a) => a.id === id)?.to as ProgrammeTag | undefined;
    if (!tag || !RES_DEST_TAGS.includes(tag)) continue;
    visits[tag] = (visits[tag] ?? 0) + rec.per_unit_day * (id === 'laundry' ? Number(rec.visits ?? 3) : 1);
  }
  // Far rows and first choices: from each home to the nearest space of each tag (graph distance + exact route).
  const far: ResFarRow[] = [], first: ResidentialStatic['first'] = {};
  for (const u of units) {
    const p = home(u), ui = plan.rooms.indexOf(u);
    first[u.id] = {};
    for (const tag of RES_DEST_TAGS) {
      const cands = spaces.filter((s) => s.tag === tag);
      if (!cands.length) continue;
      const cost = (s: ResSpace) => sp.router.graphCost(ui, plan.rooms.findIndex((r) => r.id === s.room), opts) + (s.kind === 'zone' ? dist(centroid(plan.rooms.find((r) => r.id === s.room)!.polygon), s.point) / v : 0);
      const ranked = cands.map((s) => ({ s, c: cost(s) })).filter((x) => Number.isFinite(x.c)).sort((a, b) => a.c - b.c || (a.s.kind === 'room' ? 0 : 1) - (b.s.kind === 'room' ? 0 : 1) || (a.s.id < b.s.id ? -1 : 1));
      if (!ranked.length) continue;
      const best = ranked[0].s;
      first[u.id][tag] = best.id;
      const r = routeTo(u.level, p, best.level, best.point);
      if (!r) continue;
      const t = tripOfRoute(r);
      far.push({ unit: u.id, level: u.level, point: p, tag, space: best.id, s: t.s, m: t.m, levels: t.levels });
    }
  }
  // Through-dwell: main walks (entrance → each core stop on its level) crossing a destination space.
  const through: ResThrough[] = [];
  for (const e of plan.entrances) {
    const d = e.door ? plan.doors.find((x) => x.id === e.door) : undefined;
    if (!d) continue;
    const start: Pt = [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];
    for (const link of plan.vertical_links) for (const stop of link.stops.filter((s) => s.level === d.level)) {
      const r = routeTo(d.level, start, stop.level, stop.point);
      if (!r) continue;
      const poly = r.legs.flatMap((l) => (l.kind === 'walk' ? l.polyline : []));
      for (const s of spaces.filter((x) => x.level === d.level)) {
        const shape = s.kind === 'zone' ? plan.zones.find((z) => z.id === s.id)!.polygon : plan.rooms.find((x) => x.id === s.id)!.polygon;
        if (crosses(poly, shape) && !through.some((t) => t.space === s.id && t.entrance === e.id)) through.push({ space: s.id, kind: s.kind, entrance: e.id, link: link.id, level: d.level, point: s.point });
      }
    }
  }
  // Exposed unit entries: other homes' walks to their nearest core stop pass within 1.5 m of the door.
  const exposed: ResExposed[] = [];
  const coreStops = (level: string) => plan.vertical_links.flatMap((l) => l.stops.filter((s) => s.level === level).map((s) => s.point));
  const walks = new Map<string, Pt[]>();
  for (const u of units) {
    const p = home(u);
    let bestPoly: Pt[] | null = null, bestLen = Infinity;
    for (const q of coreStops(u.level)) {
      const r = routeTo(u.level, p, u.level, q);
      if (!r) continue;
      const len = r.legs.reduce((a, l) => a + (l.kind === 'walk' ? l.length_m : 0), 0);
      if (len < bestLen) { bestLen = len; bestPoly = r.legs.flatMap((l) => (l.kind === 'walk' ? l.polyline : [])); }
    }
    if (bestPoly) walks.set(u.id, bestPoly);
  }
  for (const u of units) {
    const d = doorOf(u);
    if (!d) continue;
    const m: Pt = [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];
    const by = units.filter((w) => w.id !== u.id && w.level === u.level && (walks.get(w.id) ?? []).some((q, i, a) => i > 0 && distPointSeg(m, [a[i - 1], q]) <= 1.5)).map((w) => w.id);
    if (by.length) exposed.push({ unit: u.id, door: d.id, level: u.level, point: m, passed_by: by });
  }
  return { spaces, far, through, exposed, visits, first, units: units.length };
}

/** A polyline crosses a polygon: a vertex strictly inside, or a segment meeting an edge. */
function crosses(line: Pt[], poly: Pt[]): boolean {
  if (line.some((q) => pointInPolygon(q, poly))) return true;
  for (let i = 1; i < line.length; i++) for (let k = 0; k < poly.length; k++) if (segIntersect([line[i - 1], line[i]], [poly[k], poly[(k + 1) % poly.length]])) {
    const mid: Pt = [(line[i - 1][0] + line[i][0]) / 2, (line[i - 1][1] + line[i][1]) / 2];
    if (pointInPolygon(mid, poly)) return true;
  }
  return false;
}

export interface ResSpaceRun { id: string; peak: number; peak_t: number; demand: number; demand_t: number; dwells: number }
export interface ResLiftRow { population: string; hour: number; waits: number; mean_s: number; max_s: number }
export interface ResidentialRun {
  spaces: ResSpaceRun[];
  lift: ResLiftRow[];
  /** Door crossings per threshold and population (resident · visitor · courier). */
  flows: { door: string; population: string; n: number }[];
  /** Arrivals per entrance (door crossings into the building). */
  arrivals: Record<string, number>;
  /** Unit entry door crossings per unit (its residents' and visitors' passes). */
  unit_door_crossings: Record<string, number>;
  /** Encounter records by kind per room (the room of the encounter's cell). */
  encounters: { room: string; kind: string; n: number }[];
  /** People present: residents and the new actors (visitors, couriers). */
  people: { resident: number; visitor: number; courier: number };
  /** Residential trips generated per activity. */
  trips: Record<string, number>;
}

/** The population group of each actor: resident · visitor · courier · occupant (regenerated population, §5 deterministic). */
export function populationsOf(plan: Plan, config: RunConfig, seed: number): string[] {
  const pop = generatePopulation(plan, { ...config, run: { ...config.run, seed } }, createStreams(seed));
  const units = new Set(plan.rooms.filter((r) => r.tag === 'unit').map((r) => r.id));
  return pop.actors.map((a) => (a.population ? (/courier/.test(a.population) ? 'courier' : 'visitor') : a.anchor && units.has(a.anchor) ? 'resident' : a.role ?? 'occupant'));
}

export function residentialRun(plan: Plan, config: RunConfig, grids: readonly WalkGrid[], st: ResidentialStatic, record: RunRecord, events: readonly EventRecord[]): ResidentialRun {
  const seed = record.seed, start = config.scenario.window.start_s;
  const pop = generatePopulation(plan, { ...config, run: { ...config.run, seed } }, createStreams(seed));
  const units = new Set(plan.rooms.filter((r) => r.tag === 'unit').map((r) => r.id));
  const group = pop.actors.map((a) => (a.population ? (/courier/.test(a.population) ? 'courier' : 'visitor') : a.anchor && units.has(a.anchor) ? 'resident' : a.role ?? 'occupant'));
  const anchorOf = pop.actors.map((a) => a.anchor);
  const people = { resident: group.filter((g) => g === 'resident').length, visitor: group.filter((g) => g === 'visitor').length, courier: group.filter((g) => g === 'courier').length };
  const trips: Record<string, number> = {};
  for (const a of pop.actors) { for (const g of a.agenda) if (g.activity !== undefined && a.activity === undefined) trips[g.activity] = (trips[g.activity] ?? 0) + 1; if (a.activity) trips[a.activity] = (trips[a.activity] ?? 0) + 1; }
  // Dwells per destination space (zone key, else room) and demand on the first-choice space.
  const dw = events.filter((e): e is Extract<EventRecord, { kind: 'dwell' }> => e.kind === 'dwell');
  const tagOfSpace = new Map(st.spaces.map((s) => [s.id, s.tag]));
  const peakOf = (ivs: [number, number][]) => {
    const ev = ivs.flatMap(([a, b]) => [[a, 1], [b, -1]] as [number, number][]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let n = 0, best = 0, t = NaN;
    for (const [tt, d] of ev) { n += d; if (n > best) { best = n; t = tt; } }
    return { peak: best, t };
  };
  const spaces: ResSpaceRun[] = st.spaces.map((s) => {
    const mine = dw.filter((d) => (s.kind === 'zone' ? d.zone === s.id : d.room === s.id && d.zone === undefined) && group[d.actor] !== 'occupant');
    const pk = peakOf(mine.map((d) => [d.t0, d.t1]));
    const want = dw.filter((d) => {
      const sid = d.zone ?? d.room, tag = tagOfSpace.get(sid);
      if (!tag || tag !== s.tag || group[d.actor] !== 'resident') return false;
      const u = anchorOf[d.actor];
      return !!u && st.first[u]?.[tag] === s.id;
    });
    const dm = peakOf(want.map((d) => [d.t0, d.t1]));
    return { id: s.id, peak: pk.peak, peak_t: pk.t, demand: dm.peak, demand_t: dm.t, dwells: mine.length };
  });
  // Lift waits by population and clock hour.
  const liftKeys = new Set(plan.vertical_links.filter((v) => v.type === 'elevator').flatMap((v) => v.stops.map((s) => `${v.id}:${s.level}`)));
  const lift = new Map<string, number[]>();
  for (const e of events) if (e.kind === 'queue' && liftKeys.has(e.queue)) {
    const k = `${group[e.actor] ?? 'other'}|${Math.floor((start + e.t_join) / 3600)}`;
    (lift.get(k) ?? lift.set(k, []).get(k)!).push(e.t_served - e.t_join);
  }
  const liftRows: ResLiftRow[] = [...lift].map(([k, ws]) => { const [population, h] = k.split('|'); return { population, hour: Number(h), waits: ws.length, mean_s: ws.reduce((a, b) => a + b, 0) / ws.length, max_s: Math.max(...ws) }; })
    .sort((a, b) => a.hour - b.hour || (a.population < b.population ? -1 : 1));
  // Flows by population, arrivals per entrance, unit-door crossings.
  const flows = new Map<string, number>(), arrivals: Record<string, number> = {}, unitDoor: Record<string, number> = {};
  const entranceDoor = new Map(plan.entrances.filter((e) => e.door).map((e) => [e.door!, e.id]));
  const unitDoors = new Map<string, string>();
  for (const d of plan.doors) { const u = d.rooms.find((r) => units.has(r)); if (u && isPassable(d)) unitDoors.set(d.id, u); }
  for (const e of events) if (e.kind === 'door_crossing') {
    const k = `${e.door}|${group[e.actor] ?? 'other'}`;
    flows.set(k, (flows.get(k) ?? 0) + 1);
    const ent = entranceDoor.get(e.door);
    if (ent && e.dir === 'ba') arrivals[ent] = (arrivals[ent] ?? 0) + 1;
    const u = unitDoors.get(e.door);
    if (u) unitDoor[u] = (unitDoor[u] ?? 0) + 1;
  }
  // Encounters by the room of their cell.
  const enc = new Map<string, number>();
  for (const e of events) if (e.kind === 'encounter') {
    const li = plan.levels.findIndex((l) => l.id === e.level), g = grids[li];
    const room = g && e.cell >= 0 && e.cell < g.room.length && g.room[e.cell] >= 0 ? plan.rooms[g.room[e.cell]].id : '';
    const k = `${room}|${e.encounter}`;
    enc.set(k, (enc.get(k) ?? 0) + 1);
  }
  return {
    spaces, lift: liftRows,
    flows: [...flows].map(([k, n]) => { const [door, population] = k.split('|'); return { door, population, n }; }).sort((a, b) => (a.door < b.door ? -1 : a.door > b.door ? 1 : a.population < b.population ? -1 : 1)),
    arrivals, unit_door_crossings: unitDoor,
    encounters: [...enc].map(([k, n]) => { const [room, kind] = k.split('|'); return { room, kind, n }; }).sort((a, b) => (a.room < b.room ? -1 : a.room > b.room ? 1 : a.kind < b.kind ? -1 : 1)),
    people, trips,
  };
}
