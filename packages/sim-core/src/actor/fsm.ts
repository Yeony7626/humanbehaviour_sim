// Agent FSM (architecture Layer D; spec §3.1 state codes, §5 step order). One actor per call, in ascending id order.
// Phase 3: event goals (the event layer sets goals, never positions — §9 boundary rule), until_s / exit goals, access.
// Phase 4: movement through movement/steering (Kladek speed, door / cell / stair capacity, elevator and service queues).
import { centroid, pointInPolygon, type Pt } from '../geom';
import type { Door, Entrance, Plan, Target } from '../plan/schema';
import type { Posture, RunConfig, ScriptedActor } from '../config';
import type { EventRecord } from '../record/events';
import type { WalkGrid } from '../spatial/grid';
import { accessRank, isCrossLeg, Router, type Place, type Route, type RouteOpts } from './route';
import { dwellSeconds, postureOf } from './dwell';
import { stepsOf, timeAt } from '../clock';
import { GRIDLOCK_S, remaining, walkAlong, type Movement } from '../movement/steering';
import { Q } from '../movement/queue';
import { stairFreeSpeed } from '../movement/stairs';
import { QUEUE_SPACING_M } from '../movement/service';
import { groupMask, populationGroups } from '../plan/access';
import { zoneAt, type Destination } from '../events/destination';
import { ceilingCapacity } from '../population/occupancy';
import { isBoundedOfficeEmployee, officeDaySchedule } from '../population/officeDay';

/** Frame state codes (spec §3.1). */
export const STATE = { inactive: 0, routing: 1, moving: 2, queued: 3, riding: 4, stair: 5, sitting: 6, standing: 7, ramp: 8 } as const;
export const isTransit = (s: number) => (s >= STATE.routing && s <= STATE.stair) || s === STATE.ramp;
export const isDwelling = (s: number) => s === STATE.sitting || s === STATE.standing;

export interface Actor {
  id: number; script: ScriptedActor; entrance: Entrance;
  // Keyframe fields (all numbers; ACTOR_FIELDS order).
  arrive_step: number;
  state: number; level: number; x: number; y: number; speed: number; heading: number; free_speed: number;
  goal_i: number; leg_i: number; seg_i: number; s: number;
  dwell_left: number; dwell_t0: number; dwell_room: number; dwell_target: number;
  route_from_level: number; route_from_x: number; route_from_y: number;
  travel_steps: number; distance_m: number; last_cell: number;
  /** Event id holding this actor (−1 none); key of the goal the current route serves; access rank; step its spawned trip fires (−1 none). */
  event: number; goal_key: number; access: number; next_trip_step: number;
  /** P4: free stair speed along slope; why the actor waits (movement/queue Q), on what, since which step; service time. */
  stair_speed: number; q_kind: number; q_ref: number; q_join: number; svc_steps: number;
  /** Keyframe v5 (audit item 7): the target the current route serves — place, `dest` room and target index as at route
   *  start — so a restore recomputes the same route even when the goal changed mid-route (spec §3.2 "current route target"). */
  route_to_level: number; route_to_x: number; route_to_y: number; route_dest: number; route_target: number;
  /** v7: effective journey restriction (0 any, 1 stair, 2 elevator), and the queued ride's destination (−1 outside). */
  route_mode: number; elevator_to_level: number;
  route: Route | null; // not in keyframes: recomputed (spec §3.2)
  /** Derived, not keyframed (recomputed by the world-pass recount): density cell now / at the last world pass, stair link. */
  dc: number; dc_prev: number; dc_level: number; on_link: number;
  /** Derived from the goal at route start: service point index of the goal counter (−1 none). */
  svc_goal: number;
  /** Derived each world pass: FIFO place in a service queue. */
  svc_rank: number;
  /** Derived from the script (§1.4, step 3): access groups beyond the class as a bit mask (0 = a legacy actor). */
  groups: number;
  /** §9.1 C5 (owner 2026-11-03): the washroom use — stated, else drawn on the "wc-use" sub-stream at createSim (§5); not keyframed. */
  wc_use: 'women' | 'men';
}

export const ACTOR_FIELDS = [
  'arrive_step', 'state', 'level', 'x', 'y', 'speed', 'heading', 'free_speed', 'goal_i', 'leg_i', 'seg_i', 's',
  'dwell_left', 'dwell_t0', 'dwell_room', 'dwell_target', 'route_from_level', 'route_from_x', 'route_from_y',
  'travel_steps', 'distance_m', 'last_cell', 'event', 'goal_key', 'access', 'next_trip_step',
  'stair_speed', 'q_kind', 'q_ref', 'q_join', 'svc_steps',
  'route_to_level', 'route_to_x', 'route_to_y', 'route_dest', 'route_target',
  'route_mode', 'elevator_to_level',
] as const;

export interface World {
  plan: Plan; config: RunConfig; grids: WalkGrid[]; router: Router; dt: number; eps: number; stairMps: number;
  doorsByLevel: Door[][]; events: EventRecord[]; warnings: string[];
  counts: { arrived: number; departed: number };
  mv: Movement;
  /** All actors by id. */
  actors: Actor[];
  /** Standard normal deviate on the `movement` stream; free speed = clip(mean + sd × z) × age/sex modifier, stair speed shares z (A). */
  drawZ(): number;
  drawChoice(): number;
  /** Goal set by the event layer for an actor it holds (null = none; the agenda goal applies). */
  eventGoal(a: Actor): ResolvedGoal | null;
  /** Step 3 (§9): the nearest feasible destination space of a residential trip goal now (null = none free; retry). */
  destination(a: Actor, activity: string): Destination | null;
  /** The plan has programme zones (dwell records may carry `zone`). */
  hasZones: boolean;
  /** Agenda destination claims (dwelling or travelling) inside a polygon of a room (zone capacity, §9). */
  agendaLoad: (room: number, poly: Pt[]) => number;
}

export const levelIndex = (plan: Plan, id: string) => plan.levels.findIndex((l) => l.id === id);
export const doorMid = (d: Door): Pt => [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];

const INVITED = accessRank('invited');

/**
 * Extra access groups of a scripted actor (§1.4 "Actor groups", step 3): its library population's groups (a residential
 * visitor or courier names it; a unit-anchored resident is the `resident` population, A). Legacy actors: none.
 */
function extraGroups(w: World, script: ScriptedActor): number {
  const pop = script.population ?? (w.config.residential && script.anchor !== undefined && w.plan.rooms.find((r) => r.id === script.anchor)?.tag === 'unit' ? 'resident' : undefined);
  return pop ? groupMask(populationGroups(pop)) : 0;
}

/** A residential trip goal whose destination is chosen at run time (§9): `activity` with neither target nor point. */
export const isDestGoal = (g: ScriptedActor['agenda'][number] | undefined) => !!g && g.activity !== undefined && g.target === undefined && g.point === undefined;

export function makeActor(w: World, id: number, script: ScriptedActor): Actor {
  const entrance = script.entrance ? w.plan.entrances.find((e) => e.id === script.entrance) : w.plan.entrances[0];
  if (!entrance) throw new RangeError(`actor ${id}: entrance ${script.entrance ?? '(none)'} not in plan`);
  const role = script.role ?? 'occupant';
  const access = script.access ?? w.config.profiles.find((p) => p.role === role)?.access ?? (role === 'visitor' || role === 'customer' ? 'public' : role);
  return {
    id, script, entrance, arrive_step: stepsOf(script.arrive_s, w.dt),
    state: STATE.inactive, level: 0, x: NaN, y: NaN, speed: 0, heading: 0, free_speed: 0,
    goal_i: 0, leg_i: 0, seg_i: 0, s: 0, dwell_left: 0, dwell_t0: 0, dwell_room: -1, dwell_target: -1,
    route_from_level: 0, route_from_x: 0, route_from_y: 0, travel_steps: 0, distance_m: 0, last_cell: -1,
    event: -1, goal_key: -1, access: accessRank(access), next_trip_step: -1,
    stair_speed: 0, q_kind: Q.none, q_ref: -1, q_join: 0, svc_steps: 0,
    route_to_level: 0, route_to_x: 0, route_to_y: 0, route_dest: -1, route_target: -1,
    route_mode: 0, elevator_to_level: -1,
    route: null, dc: -1, dc_prev: -1, dc_level: 0, on_link: -1, svc_goal: -1, svc_rank: 0, groups: extraGroups(w, script),
    wc_use: script.wc_use ?? 'men',
  };
}

export const routeOpts = (w: World, a: Actor, dest = -1): RouteOpts => ({
  access: a.access, no_stair: !!a.script.always_lift || (!!a.script.impaired && w.config.parameters.vertical.stair_share.impaired_always_lift), dest,
  ...(a.groups ? { groups: a.groups } : {}),
});

const journeyOpts = (w: World, a: Actor, dest: number): RouteOpts => ({
  ...routeOpts(w,a,dest), vertical: a.route_mode === 1 ? 'stair' : a.route_mode === 2 ? 'elevator' : undefined,
});

function chooseVertical(w: World, a: Actor, from: number, to: number) {
  a.route_mode=0;
  const origin=w.plan.levels[from].elevation_m, destination=w.plan.levels[to].elevation_m;
  if(origin===destination) return;
  if(routeOpts(w,a).no_stair){a.route_mode=2;return;}
  const elevations=[...new Set(w.plan.levels.map(l=>l.elevation_m))].sort((x,y)=>x-y);
  const floors=Math.abs(elevations.indexOf(destination)-elevations.indexOf(origin));
  const table=w.config.parameters.vertical.stair_share[destination>origin?'up':'down'];
  const share=table[floors>=3?'3+':String(floors)] ?? 0;
  a.route_mode=(share>=1 || (share>0 && w.drawChoice()<share)) ? 1 : 2;
}

/**
 * Entrance of the final departure: the script's `leave_by` (§11.8 W5, a customer leaves by the nearest public street entrance)
 * once the agenda is done, else the actor's own entrance. Derived from the script and `goal_i`; nothing is keyframed.
 */
export function leavingEntrance(w: World, a: Actor): Entrance {
  if (a.script.leave_by === undefined || a.goal_i < a.script.agenda.length) return a.entrance;
  return w.plan.entrances.find((e) => e.id === a.script.leave_by) ?? a.entrance;
}

/** Arrival / departure point: door midpoint, or the link stop on the entrance level (typical floor). */
export function spawnPlace(w: World, a: Actor, e: Entrance = a.entrance): Place {
  if (e.door) { const d = w.plan.doors.find((x) => x.id === e.door)!; return { level: levelIndex(w.plan, d.level), p: doorMid(d) }; }
  const link = w.plan.vertical_links.find((v) => v.id === e.vertical_link)!;
  const stop = link.stops.find((s) => s.level === e.level) ?? link.stops[0];
  return { level: levelIndex(w.plan, stop.level), p: stop.point };
}

export interface ResolvedGoal {
  place: Place; room: number; target: number; posture: Posture; dwell_steps: number; depart: boolean;
  /** Absolute step the dwell ends at (until_s), or the re-entry step for an exit goal. */
  until_step?: number; exit?: boolean;
  /** Step 3 (laundry visits, A): scheduled dwell start; an earlier arrival waits at the place. */
  at_step?: number;
  /** Step 3 (§9): no destination space is free now; the actor stays where it is and retries. */
  wait?: boolean;
}

/** Goal for a target index or a point in a room (event layer and agenda share it). */
export function placeGoal(w: World, target: number, room: number, posture?: Posture, dwell_steps = Infinity): ResolvedGoal {
  if (target >= 0) {
    const t = w.plan.targets[target];
    return { place: { level: levelIndex(w.plan, t.level), p: t.point }, room, target, posture: posture ?? postureOf({}, t), dwell_steps, depart: false };
  }
  const r = w.plan.rooms[room];
  return { place: { level: levelIndex(w.plan, r.level), p: centroid(r.polygon) }, room, target: -1, posture: posture ?? 'standing', dwell_steps, depart: false };
}

/** Current goal: the event layer's, else the agenda goal, else the spawn point (departure). */
export function goalOf(w: World, a: Actor): ResolvedGoal {
  if (a.event >= 0) { const g = w.eventGoal(a); if (g) return g; }
  const g = a.script.agenda[a.goal_i];
  if (!g) return { place: spawnPlace(w, a, leavingEntrance(w, a)), room: -1, target: -1, posture: 'standing', dwell_steps: 0, depart: true };
  const until_step = g.until_s === undefined ? undefined : stepsOf(g.until_s, w.dt);
  if (g.exit) return { place: spawnPlace(w, a), room: -1, target: -1, posture: 'standing', dwell_steps: 0, depart: false, exit: true, until_step };
  let place: Place, room: number, target = -1, t: Target | undefined;
  if (isDestGoal(g)) {
    // Step 3 (§9): the destination is chosen once, when the route to it starts (startRoute), and read back from the
    // keyframed route fields while the actor travels, so a later lookup never moves the goal.
    if (a.goal_key === a.goal_i && a.event < 0 && a.route_dest >= 0) {
      place = { level: a.route_to_level, p: [a.route_to_x, a.route_to_y] }; room = a.route_dest; target = a.route_target;
    } else {
      const d = w.destination(a, g.activity!);
      if (!d) return { place: { level: a.level, p: [a.x, a.y] }, room: -1, target: -1, posture: 'standing', dwell_steps: 0, depart: false, wait: true };
      place = { level: levelIndex(w.plan, w.plan.rooms[d.room].level), p: d.place.point }; room = d.room; target = d.target;
    }
    t = target >= 0 ? w.plan.targets[target] : undefined;
    return {
      place, room, target, posture: postureOf(g, t), dwell_steps: stepsOf(dwellSeconds(g, w.plan.rooms[room], w.config), w.dt), depart: false, until_step,
      ...(g.at_s !== undefined ? { at_step: stepsOf(g.at_s, w.dt) } : {}),
    };
  }
  if (g.target !== undefined) {
    target = w.plan.targets.findIndex((x) => x.id === g.target);
    if (target < 0) throw new RangeError(`actor ${a.id}: target ${g.target} not in plan`);
    t = w.plan.targets[target];
    place = { level: levelIndex(w.plan, t.level), p: t.point };
    room = w.plan.rooms.findIndex((r) => r.id === t!.room);
  } else {
    if (!g.point || g.level === undefined) throw new RangeError(`actor ${a.id}: goal ${a.goal_i} needs target or point + level`);
    place = { level: levelIndex(w.plan, g.level), p: g.point };
    room = w.router.roomOf(place.level, g.point);
  }
  const last = a.goal_i === a.script.agenda.length - 1 && a.script.depart === false;
  // A visitor's wait (§9) lasts until its host collects it; the event layer ends it (or shortens it when the host cannot come).
  const collect = !!g.collect && a.script.host !== undefined;
  return {
    place, room, target, posture: postureOf(g, t),
    dwell_steps: last || collect ? Infinity : stepsOf(dwellSeconds(g, w.plan.rooms[room], w.config), w.dt), depart: false, until_step,
    ...(g.at_s !== undefined ? { at_step: stepsOf(g.at_s, w.dt) } : {}),
  };
}

/** Identity of the goal an actor should be heading for (event goals outrank agenda goals). */
const goalKey = (a: Actor) => (a.event >= 0 ? 1e6 + a.event : a.goal_i);

export function stepActor(w: World, a: Actor, step: number) {
  switch (a.state) {
    case STATE.inactive:
      if (step >= a.arrive_step) spawn(w, a, step);
      break;
    case STATE.routing:
      if (startRoute(w, a, step)) advance(w, a, step);
      break;
    case STATE.moving:
      if (a.goal_key !== goalKey(a)) { if (startRoute(w, a, step)) advance(w, a, step); }
      else advance(w, a, step);
      break;
    case STATE.queued:
      // A goal change (event claim / release) leaves any queue; otherwise elevator and service waiters wait for the
      // world pass, and door / cell / stair waiters retry their move.
      if (a.goal_key !== goalKey(a) && a.q_kind !== Q.served) { leaveQueue(w, a); if (startRoute(w, a, step)) advance(w, a, step); }
      else if (a.q_kind !== Q.elevator) advance(w, a, step); // service waiters creep up to their queue place
      break;
    case STATE.stair: case STATE.riding: case STATE.ramp:
      advance(w, a, step);
      break;
    case STATE.sitting: case STATE.standing:
      if (a.dwell_left === Infinity) break;
      a.dwell_left--;
      if (a.dwell_left <= 0) finishDwell(w, a, step);
      break;
  }
  if (isTransit(a.state)) a.travel_steps++;
}

/**
 * Residents start at home (§8, step 3): with `residential.start_at_home`, a unit-anchored resident whose first presence
 * interval begins at the window start appears at t = 0 at its unit target, dwelling: no arrival frame at an entrance, no
 * arrival door_crossing, no entrance queue. Its drawn entrance is kept for its first return.
 */
const startsAtHome = (w: World, a: Actor) => !!w.config.residential?.start_at_home && a.script.arrive_s === 0 && a.goal_i === 0 && a.free_speed === 0
  && a.script.agenda[0]?.target !== undefined && !a.script.agenda[0]?.exit && a.script.anchor !== undefined && w.plan.rooms.find((r) => r.id === a.script.anchor)?.tag === 'unit';

/** A recording may begin after a generated office actor arrived; don't invent a new entrance trip. */
const startsAtOffice = (w: World, a: Actor) => isBoundedOfficeEmployee(w.plan, w.config, a.script)
  && a.script.arrive_s === 0 && a.goal_i === 0 && a.free_speed === 0 && a.script.agenda.length > 0
  && (officeDaySchedule(w.config, a.id)?.arrival_clock_s ?? Infinity) < w.config.scenario.window.start_s;

function drawSpeeds(w: World, a: Actor) {
  const role = a.script.role ?? 'occupant', sp = w.config.parameters.speed;
  const z = a.script.speed_mps === undefined ? w.drawZ() : 0;
  const mod = sp.age_sex_modifier[w.config.profiles.find((x) => x.role === role)?.speed_class ?? 'mixed'] ?? 1;
  a.free_speed = a.script.speed_mps ?? Math.min(sp.clip[1], Math.max(sp.clip[0], (sp.free_mean_mps + sp.free_sd_mps * z) * mod)); // S2 scales the speed, S1 clip applies after
  a.stair_speed = stairFreeSpeed(w.config, z, !!a.script.impaired && !w.config.parameters.vertical.stair_share.impaired_always_lift);
}

/** Arrive at the entrance point when its density cell has room (else retry next step); the door token is taken by the first move. */
function spawn(w: World, a: Actor, step: number) {
  if (startsAtHome(w, a) || startsAtOffice(w, a)) {
    const goal = goalOf(w, a);
    a.level = goal.place.level; a.x = goal.place.p[0]; a.y = goal.place.p[1];
    drawSpeeds(w, a);
    a.speed = 0; a.arrive_step = Infinity; a.q_kind = Q.none;
    w.counts.arrived++; // A: a person already at home/work counts as present from the start.
    arrive(w, a, step, goal);
    w.mv.relocate(a);
    return;
  }
  const { level, p } = spawnPlace(w, a);
  const at = { ...a, level, x: p[0], y: p[1] };
  // Arriving by elevator (typical floor, rule 4): board a car that opened at this stop (q_kind riding while not yet
  // out), then step out as soon as the landing cell has room — a full landing never loses the place in the car.
  const car = carStop(w, a);
  if (car >= 0 && a.q_kind !== Q.riding) { const pool = w.mv.elev.releasedIn(car); if (pool < 0) return; w.mv.elev.released[pool]--; a.q_kind = Q.riding; }
  if (!w.mv.admits({ ...at, dc: -1 }, p[0], p[1])) return;
  a.level = level; a.x = p[0]; a.y = p[1];
  const firstAppearance = !a.free_speed;
  if (firstAppearance) drawSpeeds(w, a);
  a.speed = 0; a.state = STATE.routing; a.arrive_step = Infinity; a.q_kind = Q.none;
  w.mv.relocate(a);
  w.counts.arrived++;
  // §9.1 C2 (owner 2026-11-03): re-entry after an out-of-building lunch writes its `event` record (t0 = the goal before
  // the exit ends, on the step grid; t1 = now). An actor that never re-enters writes none.
  const exit = a.script.agenda[a.goal_i - 1];
  if (exit?.exit && exit.lunch) {
    const until = a.script.agenda[a.goal_i - 2]?.until_s;
    w.events.push({
      kind: 'event', event_id: `lunch-out-${a.id}`, event_kind: 'lunch', participants: [a.id],
      t0: until === undefined ? timeAt(step, w.dt) : timeAt(stepsOf(until, w.dt), w.dt), t1: timeAt(step, w.dt), space: 'outside',
    });
  } else if (firstAppearance && isBoundedOfficeEmployee(w.plan, w.config, a.script)) {
    const day = officeDaySchedule(w.config, a.id), start = w.config.scenario.window.start_s;
    if (day && day.lunch_start_clock_s < start && start < day.lunch_end_clock_s
      && a.script.arrive_s === day.lunch_end_clock_s - start) {
      w.events.push({ kind: 'event', event_id: `lunch-out-clipped-${a.id}`, event_kind: 'lunch', participants: [a.id], t0: 0, t1: timeAt(step, w.dt), space: 'outside' });
    }
  }
}

function startRoute(w: World, a: Actor, step: number): boolean {
  const goal = goalOf(w, a);
  if (goal.wait) { a.state = STATE.routing; a.speed = 0; return false; } // §9: every destination space is full; retry next step
  a.svc_goal = serviceGoal(w, a, goal.target);
  const from: Place = { level: a.level, p: [a.x, a.y] };
  a.route_mode = 0;
  const least = w.plan.vertical_links.some(l => l.type === 'ramp') ? w.router.route(from, goal.place, routeOpts(w,a,goal.room)) : null;
  const rampJourney = least?.legs.some(l => l.kind === 'ramp-link');
  if (!rampJourney) chooseVertical(w,a,from.level,goal.place.level);
  let route = rampJourney ? least : w.router.route(from, goal.place, journeyOpts(w, a, goal.room));
  if(!route && a.route_mode && !routeOpts(w,a).no_stair){
    a.route_mode=0;
    route=w.router.route(from,goal.place,journeyOpts(w,a,goal.room));
  }
  if (!route) {
    w.warnings.push(`W_NO_ROUTE actor ${a.id} goal ${a.event >= 0 ? `event ${a.event}` : a.goal_i} at t=${timeAt(step, w.dt)}: removed from the run`);
    a.state = STATE.inactive; a.route = null; a.arrive_step = Infinity; a.q_kind = Q.none; w.counts.departed++;
    w.mv.relocate(a);
    return false;
  }
  a.route = route; a.leg_i = 0; a.seg_i = 0; a.s = 0; a.goal_key = goalKey(a);
  a.route_from_level = from.level; a.route_from_x = from.p[0]; a.route_from_y = from.p[1];
  a.route_to_level = goal.place.level; a.route_to_x = goal.place.p[0]; a.route_to_y = goal.place.p[1];
  a.route_dest = goal.room; a.route_target = goal.target;
  return true;
}

/**
 * Recompute the route of a restored actor (A* is deterministic, spec §3.2) from the keyframed route start and served
 * target, not from the current goal: a goal that changed while the actor was on a link is acted on only at the far
 * stop, so the continuous run is still on the old route (audit item 7).
 */
export function reroute(w: World, a: Actor) {
  a.svc_goal = serviceGoal(w, a, a.route_target);
  a.route = isTransit(a.state) && a.state !== STATE.routing
    ? w.router.route({ level: a.route_from_level, p: [a.route_from_x, a.route_from_y] }, { level: a.route_to_level, p: [a.route_to_x, a.route_to_y] }, journeyOpts(w, a, a.route_dest))
    : null;
  if(a.q_kind===Q.riding && a.route) boardElevator(w,a,a.q_ref);
}

/** Switch only this rider's leg to the boarding car. Never mutate the router's shared cached route. */
export function boardElevator(w: World, a: Actor, stop: number) {
  const leg=a.route?.legs[a.leg_i];
  if(!leg || leg.kind!=='elevator')return; // typical-floor departure has no in-model destination
  const car=w.plan.vertical_links[w.mv.elev.stops[stop].link];
  if(car.id===leg.link)return;
  const from=car.stops.find(s=>s.level===w.plan.levels[leg.from_level].id)!;
  const to=car.stops.find(s=>s.level===w.plan.levels[leg.to_level].id)!;
  const timing=w.config.parameters.elevator.boarding, own=car.elevator!;
  const duration_s=(own.door_open_s ?? timing.door_open_s)+(own.door_close_s ?? timing.door_close_s)
    +(own.travel_s_per_level ?? timing.travel_s_per_level)*Math.abs(leg.to_level-leg.from_level);
  const legs=a.route!.legs.slice();
  legs[a.leg_i]={...leg,link:car.id,from:from.point,to:to.point,duration_s};
  a.route={...a.route!,legs};a.x=from.point[0];a.y=from.point[1];
}

/**
 * Service point whose counter is the goal's target index (−1 none). Staff at a stated service point's counter are its servers,
 * never its customers (A); a fixture group (§9.1 C5) serves staff as any user (§11.8 W12, 2026-11-06).
 */
function serviceGoal(w: World, a: Actor, target: number): number {
  if (target < 0) return -1;
  const si = w.mv.svc.byTarget.get(target) ?? -1;
  return a.script.role === 'staff' && si >= 0 && si < w.mv.svc.points.length ? -1 : si;
}

/** Elevator stop of an elevator-kind entrance on its level (−1 for doors and stairs). */
function carStop(w: World, a: Actor, e: Entrance = a.entrance): number {
  const link = e.vertical_link;
  if (link === undefined) return -1;
  const li = w.mv.linkIndex.get(link)!;
  return w.plan.vertical_links[li].type === 'elevator' ? w.mv.elev.stopOf(li, levelIndex(w.plan, e.level)) : -1;
}

/**
 * Hold the actor (state 3) for a reason; the join step is kept while the reason is unchanged.
 * A served customer stopped on its walk to the counter (full cell, Kladek speed 0, door token) keeps its server: the
 * hold does not overwrite `Q.served` (else the world pass frees the server and the join rule re-queues the customer
 * every other step, one spec §10 `queue` record per cycle; movement/service.ts). Its `q_join` is free once the `queue`
 * record is written (FIFO order reads it only for Q.service), so it then marks
 * the first step of the stop, which the gridlock escape (GRIDLOCK_S) counts from.
 */
function hold(a: Actor, kind: number, ref: number, step: number) {
  if (a.q_kind === Q.served && (kind === Q.blocked || kind === Q.door)) {
    if (a.state !== STATE.queued) a.q_join = step;
  } else if (a.q_kind !== kind || a.q_ref !== ref) { a.q_kind = kind; a.q_ref = ref; a.q_join = step; }
  a.state = STATE.queued; a.speed = 0;
}

/** Leave a door / stair / cell / elevator / service queue without being served. */
function leaveQueue(w: World, a: Actor) {
  if (a.q_kind === Q.riding || a.q_kind === Q.served) return;
  a.q_kind = Q.none; a.q_ref = -1;
  w.mv.relocate(a);
}

/** A held actor moves on: record the wait for a door or stair (spec §10 `queue`) and clear the hold. */
function release(w: World, a: Actor, step: number) {
  if (a.q_kind === Q.door) w.events.push({ kind: 'queue', queue: w.plan.doors[a.q_ref].id, actor: a.id, t_join: timeAt(a.q_join, w.dt), t_served: timeAt(step, w.dt) });
  if (a.q_kind === Q.stair) w.events.push({ kind: 'queue', queue: w.plan.vertical_links[a.q_ref].id, actor: a.id, t_join: timeAt(a.q_join, w.dt), t_served: timeAt(step, w.dt) });
  if (a.q_kind === Q.door || a.q_kind === Q.stair || a.q_kind === Q.blocked) { a.q_kind = Q.none; a.q_ref = -1; }
}

/**
 * Move for one step with a time budget of dt, carrying leftover time across legs (so leg boundaries do not quantise).
 * Walk: speed = free speed × Kladek factor (previous-step density); the move is refused whole (actor waits, state 3) if
 * it would cross a door without a token, enter a full density cell, or join a service queue. Stair: entry needs on-link
 * capacity; speed = stair speed × LOS factor. Elevator: wait at the stop until a car boards the actor (world pass), ride.
 */
function advance(w: World, a: Actor, step: number) {
  const mv = w.mv;
  const wasOnStair = a.state === STATE.stair;
  let budget = w.dt;
  for (;;) {
    const legs = a.route!.legs, leg = legs[a.leg_i];
    if (!leg) { finishRoute(w, a, step); return; }
    if (leg.kind === 'walk') {
      // A goal changed while on a link: re-route from the far stop rather than finishing the stale route.
      if (a.leg_i > 0 && a.seg_i === 0 && a.s === 0 && a.goal_key !== goalKey(a)) { a.state = STATE.routing; a.route = null; return; }
      const poly = leg.polyline;
      // Service queue: join within 0.5 m × (queue + 1) of the counter on the final leg; a waiter creeps forward to 0.5 m ×
      // (its place in the FIFO + 1), so the queue closes up as the head is served (A).
      let creep = Infinity;
      if (a.svc_goal >= 0 && a.q_kind !== Q.served && a.leg_i === legs.length - 1) {
        const rem = remaining(poly, a.seg_i, a.s);
        const stop = a.q_kind === Q.service ? QUEUE_SPACING_M * (a.svc_rank + 1) : mv.svc.joinDistance(a.svc_goal);
        if (rem <= stop + 1e-9) { hold(a, Q.service, a.svc_goal, step); return; }
        if (a.q_kind === Q.service) creep = rem - stop;
      }
      const waiting = a.q_kind === Q.service; // a creeping service waiter keeps its place whatever stops it
      const v = a.free_speed * mv.walkFactor(a);
      if (!(v > 0)) { if (waiting) a.speed = 0; else hold(a, a.q_kind === Q.door ? Q.door : Q.blocked, a.q_kind === Q.door ? a.q_ref : -1, step); return; }
      const m = walkAlong(poly, a.seg_i, a.s, Math.min(v * budget, creep), a.x, a.y, a.heading);
      const pts: Pt[] = [[a.x, a.y], ...m.pts];
      if (!mv.admits(a, m.x, m.y)) {
        const stuck = (a.q_kind === Q.blocked || (a.q_kind === Q.served && a.state === STATE.queued)) && step - a.q_join >= stepsOf(GRIDLOCK_S, w.dt);
        if (waiting) { a.speed = 0; return; }
        if (!stuck) { hold(a, Q.blocked, -1, step); return; }
        w.warnings.push(`W_GRIDLOCK actor ${a.id} at t=${timeAt(step, w.dt)}: entered a full cell after ${GRIDLOCK_S} s`);
      }
      const crossed = mv.doors.crossed(a.level, pts);
      // Only doors (kind "door") hold a token bucket; an opening, steps or ramp is crossed without a cap (§1.2).
      const capped = crossed.filter((c) => mv.doors.capped[c[0]] === 1);
      if (capped.length && !mv.doors.tryPass(capped.map((c) => c[0]))) { if (waiting) a.speed = 0; else hold(a, Q.door, capped[0][0], step); return; }
      release(w, a, step);
      for (const [d, k] of crossed) recordCrossing(w, a, d, pts[k + 1], step);
      a.seg_i = m.seg_i; a.s = m.s; a.x = m.x; a.y = m.y; a.heading = m.heading; a.distance_m += m.used;
      a.state = waiting ? STATE.queued : STATE.moving; a.speed = v;
      mv.relocate(a);
      if (!m.end) return; // budget spent inside this leg
      a.leg_i++; a.seg_i = 0; a.s = 0; budget = m.left / v;
    } else if (isCrossLeg(leg)) {
      // Steps / ramp threshold (§1.2, owner 2026-10-22, D1–D10, step 1): held at the crossing point in state 5 (the stair
      // traversal state, keyframe v6 fields: state, s, speed) for length_m at the traversal speed, then on along the walk.
      if (a.state !== STATE.stair) {
        release(w, a, step);
        a.state = STATE.stair; a.s = 0; a.x = leg.at[0]; a.y = leg.at[1];
        mv.relocate(a); // off the floor grid while held, as on a stair
      }
      const v = leg.kind === 'steps' ? a.stair_speed * mv.thresholdLos(a) : a.free_speed * leg.speed_factor;
      a.speed = v; a.s += v * budget;
      if (a.s < leg.length_m - 1e-12) return;
      budget = (a.s - leg.length_m) / v;
      a.leg_i++; a.seg_i = 0; a.s = 0;
      a.state = STATE.moving;
      mv.relocate(a);
    } else if (leg.kind === 'ramp-link') {
      const v = a.free_speed * leg.speed_factor;
      if (a.state !== STATE.ramp) {
        release(w, a, step);
        a.state = STATE.ramp; a.s = 0;
        // A movement step ends at its recorded time; its unspent budget starts at physical entry.
        const t0 = timeAt(step, w.dt) - budget;
        w.events.push({kind: 'ramp_traversal', link: leg.link, actor: a.id, from_level: w.plan.levels[leg.from_level].id, to_level: w.plan.levels[leg.to_level].id, t0, t1: t0 + leg.length_m/v, length_m: leg.length_m});
        mv.relocate(a);
      }
      const used = Math.min(v*budget, leg.length_m-a.s);
      a.s += used; a.distance_m += used; a.speed = v;
      const link = w.plan.vertical_links[mv.linkIndex.get(leg.link)!];
      const path = link.ramp!.path;
      const forward = link.stops[0].level === w.plan.levels[leg.from_level].id;
      const lengths = path.slice(1).map((p,i) => Math.hypot(p[0]-path[i][0],p[1]-path[i][1],p[2]-path[i][2]));
      const total = lengths.reduce((sum,x)=>sum+x,0);
      // Normalise to measured path arclength even when the stated length differs within epsilon.
      let d = (forward ? a.s/leg.length_m : 1-a.s/leg.length_m)*total;
      let seg = 0;
      while (seg < lengths.length-1 && d > lengths[seg]) d -= lengths[seg++];
      const p=path[seg], q=path[seg+1], f=Math.max(0,Math.min(1,d/lengths[seg]));
      a.x=p[0]+(q[0]-p[0])*f; a.y=p[1]+(q[1]-p[1])*f;
      a.heading=forward ? Math.atan2(q[1]-p[1],q[0]-p[0]) : Math.atan2(p[1]-q[1],p[0]-q[0]);
      if (a.s < leg.length_m-1e-12) return;
      budget -= used/v;
      a.level=leg.to_level; a.x=leg.to[0]; a.y=leg.to[1];
      a.leg_i++; a.seg_i=0; a.s=0; a.state=STATE.moving;
      mv.relocate(a);
    } else if (leg.kind === 'stair') {
      const li = mv.linkIndex.get(leg.link)!;
      if (a.state !== STATE.stair) {
        if (!mv.stairs.canEnter(li)) { hold(a, Q.stair, li, step); return; }
        release(w, a, step);
        mv.stairs.count[li]++;
        a.state = STATE.stair; a.on_link = li; a.s = 0;
        mv.relocate(a); // off the floor grid while on the link
      }
      const v = mv.stairs.speed(li, wasOnStair ? 1 : 0, a.stair_speed);
      a.speed = v; a.s += v * budget;
      if (a.s < leg.length_m - 1e-12) return;
      budget = (a.s - leg.length_m) / v;
      mv.stairs.count[li]--;
      a.level = leg.to_level; a.x = leg.to[0]; a.y = leg.to[1]; a.on_link = -1;
      a.leg_i++; a.seg_i = 0; a.s = 0; a.distance_m += leg.length_m;
      a.state = STATE.moving;
      mv.relocate(a);
    } else {
      if (a.q_kind !== Q.riding) {
        // Wait at the stop (not counted on the floor grid, A); a car boards the actor in the world pass.
        if (a.q_kind !== Q.elevator) { a.elevator_to_level=leg.to_level; hold(a, Q.elevator, mv.elev.stopOf(mv.linkIndex.get(leg.link)!, leg.from_level), step); mv.relocate(a); }
        a.state = STATE.queued; a.speed = 0;
        return;
      }
      a.state = STATE.riding; a.speed = 0; a.s += budget;
      if (a.s < leg.duration_s - 1e-12) return;
      budget = a.s - leg.duration_s;
      a.level = leg.to_level; a.x = leg.to[0]; a.y = leg.to[1];
      a.leg_i++; a.seg_i = 0; a.s = 0; a.distance_m += leg.length_m;
      a.q_kind = Q.none; a.q_ref = -1; a.state = STATE.moving;
      // Re-anchor the remaining journey at the actual car's landing. This also makes post-alighting restore exact.
      a.route_from_level=a.level;a.route_from_x=a.x;a.route_from_y=a.y;
      a.route=w.router.route({level:a.level,p:[a.x,a.y]}, {level:a.route_to_level,p:[a.route_to_x,a.route_to_y]},journeyOpts(w,a,a.route_dest));
      a.leg_i=0;
      if(a.goal_key!==goalKey(a)){a.state=STATE.routing;a.route=null;mv.relocate(a);return;}
      if(!a.route){
        w.warnings.push(`W_NO_ROUTE actor ${a.id} after elevator at t=${timeAt(step,w.dt)}: removed from the run`);
        a.state=STATE.inactive;a.arrive_step=Infinity;w.counts.departed++;mv.relocate(a);return;
      }
      mv.relocate(a);
    }
  }
}

/** door_crossing record (spec §10) for a move piece ending at p1; a move ending on a door is recorded when it leaves. */
function recordCrossing(w: World, a: Actor, door: number, p1: Pt, step: number) {
  const d = w.plan.doors[door], ra = w.plan.rooms.find((r) => r.id === d.rooms[0])!;
  w.events.push({ kind: 'door_crossing', door: d.id, actor: a.id, t: timeAt(step, w.dt), dir: pointInPolygon(p1, ra.polygon) ? 'ba' : 'ab' });
}

/** End of the route: join a service queue, pass the entrance door on the way out (token), else arrive. */
function finishRoute(w: World, a: Actor, step: number) {
  if (a.svc_goal >= 0 && a.q_kind !== Q.served) { hold(a, Q.service, a.svc_goal, step); return; }
  const goal = goalOf(w, a), out = goal.depart ? leavingEntrance(w, a) : a.entrance;
  if ((goal.depart || goal.exit) && out.door) {
    const di = w.mv.doors.index(out.door);
    if (!w.mv.doors.tryPass([di])) { hold(a, Q.door, di, step); return; }
  }
  // Leaving by elevator (typical floor): wait at the stop until a car boards the actor, then leave with it.
  const car = goal.depart || goal.exit ? carStop(w, a, out) : -1;
  if (car >= 0 && a.q_kind !== Q.riding) {
    if (a.q_kind !== Q.elevator) { a.elevator_to_level=-1; hold(a, Q.elevator, car, step); w.mv.relocate(a); }
    a.state = STATE.queued; a.speed = 0;
    return;
  }
  release(w, a, step);
  arrive(w, a, step, goal);
}

function arrive(w: World, a: Actor, step: number, goal: ResolvedGoal) {
  a.route = null; a.speed = 0;
  if (goal.depart || goal.exit) {
    const out = goal.depart ? leavingEntrance(w, a) : a.entrance;
    if (out.door) w.events.push({ kind: 'door_crossing', door: out.door, actor: a.id, t: timeAt(step, w.dt), dir: 'ab' });
    a.state = STATE.inactive; a.q_kind = Q.none; a.q_ref = -1; w.counts.departed++;
    a.arrive_step = goal.exit ? Math.max(step + 1, goal.until_step ?? step + 1) : Infinity;
    if (goal.exit) a.goal_i++;
    w.mv.relocate(a);
    return;
  }
  // §11.8 W5: a customer refused by the room's 62.1 ceiling (everyone dwelling there counts, A) leaves; turned-away demand is
  // reported (shared rooms judged at peak). Only `goal_i` and the warning count carry it, both keyframed.
  if (a.script.role === 'customer' && a.event < 0 && goal.room >= 0) {
    let n = 0;
    for (const x of w.actors) if (x !== a && isDwelling(x.state) && x.dwell_room === goal.room) n++;
    if (n >= ceilingCapacity(w.plan.rooms[goal.room])) {
      w.warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${w.plan.rooms[goal.room].id} actor ${a.id} t=${timeAt(step, w.dt)}: the room is at its ceiling`);
      a.goal_i = a.script.agenda.length; a.state = STATE.routing;
      return;
    }
  }
  a.state = goal.posture === 'sitting' ? STATE.sitting : STATE.standing;
  if (goal.target >= 0) a.heading = (w.plan.targets[goal.target].heading_deg * Math.PI) / 180;
  // A served customer dwells for the drawn service time (spec §1.2 service_time) instead of dwell_per_visit.
  a.dwell_left = a.q_kind === Q.served ? a.svc_steps : goal.until_step !== undefined ? Math.max(0, goal.until_step - step) : goal.dwell_steps;
  a.dwell_t0 = step; a.dwell_room = goal.room; a.dwell_target = goal.target;
  // Step 3 (laundry visits, A): an arrival before the scheduled start waits at the place; the dwell runs from the schedule.
  if (goal.at_step !== undefined && step < goal.at_step && a.q_kind !== Q.served) { a.dwell_left += goal.at_step - step; a.dwell_t0 = goal.at_step; }
  if (a.dwell_left === 0) finishDwell(w, a, step);
}

/** Record the dwell and clear the dwell fields (no agenda advance). */
export function endDwell(w: World, a: Actor, step: number) {
  const room = w.plan.rooms[a.dwell_room]?.id ?? '', target = w.plan.targets[a.dwell_target];
  // Step 3 (§9): `zone` when the dwell is in a programme zone (its point inside the zone polygon; a desk dwell never is, A).
  // The key is omitted otherwise, so legacy logs keep every byte.
  const zone = w.hasZones && !(target && target.type === 'desk') ? zoneAt(w.plan.zones, room, [a.x, a.y])?.id : undefined;
  w.events.push({
    kind: 'dwell', actor: a.id, room, target: target?.id, ...(zone !== undefined ? { zone } : {}),
    t0: timeAt(Math.min(a.dwell_t0, step), w.dt), t1: timeAt(step, w.dt), posture: a.state === STATE.sitting ? 'sitting' : 'standing',
  });
  a.dwell_room = -1; a.dwell_target = -1; a.dwell_left = 0; a.state = STATE.routing;
  if (a.q_kind === Q.served) a.q_kind = Q.none; // frees the server at the next world pass
}

export function finishDwell(w: World, a: Actor, step: number) {
  // Visitor via reception: a completed reception stop grants `invited` (spec §2.2, §1.4).
  if (a.dwell_room >= 0 && w.plan.rooms[a.dwell_room].tag === 'reception' && a.access < INVITED) a.access = INVITED;
  endDwell(w, a, step);
  a.goal_i++;
}

/** A served customer stopped on its walk to the counter (see hold): an event claim or release re-routes it like a walking one. */
const stalledServed = (a: Actor) => a.state === STATE.queued && a.q_kind === Q.served;

/** Event layer hooks: hold an actor for an event (re-route now) and release it back to its agenda. */
export function claimActor(w: World, a: Actor, eventId: number, step: number) {
  a.event = eventId;
  if (isDwelling(a.state)) endDwell(w, a, step);
  else if (a.state === STATE.moving || stalledServed(a)) { a.state = STATE.routing; if (a.q_kind === Q.served) a.q_kind = Q.none; }
  a.next_trip_step = -1;
}

export function releaseActor(w: World, a: Actor, step: number) {
  a.event = -1;
  if (isDwelling(a.state)) endDwell(w, a, step);
  else if (a.state === STATE.moving || stalledServed(a)) { a.state = STATE.routing; if (a.q_kind === Q.served) a.q_kind = Q.none; }
}
