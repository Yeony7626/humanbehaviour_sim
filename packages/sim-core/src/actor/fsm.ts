// Agent FSM (architecture Layer D; spec §3.1 state codes, §5 step order). One actor per call, in ascending id order.
import { dist, distPointSeg, pointInPolygon, segIntersect, type Pt } from '../geom';
import type { Door, Entrance, Plan, Target } from '../plan/schema';
import type { Posture, RunConfig, ScriptedActor } from '../config';
import type { EventRecord } from '../record/events';
import type { WalkGrid } from '../spatial/grid';
import { Router, type Place, type Route } from './route';
import { dwellSeconds, postureOf } from './dwell';
import { stepsOf, timeAt } from '../clock';

/** Frame state codes (spec §3.1). */
export const STATE = { inactive: 0, routing: 1, moving: 2, queued: 3, riding: 4, stair: 5, sitting: 6, standing: 7 } as const;
export const isTransit = (s: number) => s >= STATE.routing && s <= STATE.stair;
export const isDwelling = (s: number) => s === STATE.sitting || s === STATE.standing;

export interface Actor {
  id: number; script: ScriptedActor; entrance: Entrance; arrive_step: number;
  // Keyframe fields (all numbers; ACTOR_FIELDS order).
  state: number; level: number; x: number; y: number; speed: number; heading: number; free_speed: number;
  goal_i: number; leg_i: number; seg_i: number; s: number;
  dwell_left: number; dwell_t0: number; dwell_room: number; dwell_target: number;
  route_from_level: number; route_from_x: number; route_from_y: number;
  travel_steps: number; distance_m: number; last_cell: number;
  route: Route | null; // not in keyframes: recomputed (spec §3.2)
}

export const ACTOR_FIELDS = [
  'state', 'level', 'x', 'y', 'speed', 'heading', 'free_speed', 'goal_i', 'leg_i', 'seg_i', 's',
  'dwell_left', 'dwell_t0', 'dwell_room', 'dwell_target', 'route_from_level', 'route_from_x', 'route_from_y',
  'travel_steps', 'distance_m', 'last_cell',
] as const;

export interface World {
  plan: Plan; config: RunConfig; grids: WalkGrid[]; router: Router; dt: number; eps: number; stairMps: number;
  doorsByLevel: Door[][]; events: EventRecord[]; warnings: string[];
  counts: { arrived: number; departed: number };
  /** Free walking speed draw on the `movement` stream (clipped). */
  drawSpeed(): number;
}

export const levelIndex = (plan: Plan, id: string) => plan.levels.findIndex((l) => l.id === id);
export const doorMid = (d: Door): Pt => [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];

export function makeActor(w: World, id: number, script: ScriptedActor): Actor {
  const entrance = script.entrance ? w.plan.entrances.find((e) => e.id === script.entrance) : w.plan.entrances[0];
  if (!entrance) throw new RangeError(`actor ${id}: entrance ${script.entrance ?? '(none)'} not in plan`);
  return {
    id, script, entrance, arrive_step: stepsOf(script.arrive_s, w.dt),
    state: STATE.inactive, level: 0, x: NaN, y: NaN, speed: 0, heading: 0, free_speed: 0,
    goal_i: 0, leg_i: 0, seg_i: 0, s: 0, dwell_left: 0, dwell_t0: 0, dwell_room: -1, dwell_target: -1,
    route_from_level: 0, route_from_x: 0, route_from_y: 0, travel_steps: 0, distance_m: 0, last_cell: -1, route: null,
  };
}

/** Arrival / departure point: door midpoint, or the link stop on the entrance level (typical floor). */
export function spawnPlace(w: World, a: Actor): Place {
  const e = a.entrance;
  if (e.door) { const d = w.plan.doors.find((x) => x.id === e.door)!; return { level: levelIndex(w.plan, d.level), p: doorMid(d) }; }
  const link = w.plan.vertical_links.find((v) => v.id === e.vertical_link)!;
  const stop = link.stops.find((s) => s.level === e.level) ?? link.stops[0];
  return { level: levelIndex(w.plan, stop.level), p: stop.point };
}

export interface ResolvedGoal { place: Place; room: number; target: number; posture: Posture; dwell_steps: number; depart: boolean }

/** Current agenda goal, or the spawn point once the agenda is done (departure). */
export function goalOf(w: World, a: Actor): ResolvedGoal {
  const g = a.script.agenda[a.goal_i];
  if (!g) return { place: spawnPlace(w, a), room: -1, target: -1, posture: 'standing', dwell_steps: 0, depart: true };
  let place: Place, room: number, target = -1, t: Target | undefined;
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
  return {
    place, room, target, posture: postureOf(g, t),
    dwell_steps: last ? Infinity : stepsOf(dwellSeconds(g, w.plan.rooms[room], w.config), w.dt), depart: false,
  };
}

export function stepActor(w: World, a: Actor, step: number) {
  switch (a.state) {
    case STATE.inactive:
      if (step === a.arrive_step) spawn(w, a);
      break;
    case STATE.routing:
      if (startRoute(w, a, step)) advance(w, a, step);
      break;
    case STATE.moving: case STATE.stair: case STATE.riding:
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

function spawn(w: World, a: Actor) {
  const { level, p } = spawnPlace(w, a);
  a.level = level; a.x = p[0]; a.y = p[1];
  a.free_speed = a.script.speed_mps ?? w.drawSpeed();
  a.speed = 0; a.goal_i = 0; a.state = STATE.routing;
  w.counts.arrived++;
}

function startRoute(w: World, a: Actor, step: number): boolean {
  const goal = goalOf(w, a);
  const from: Place = { level: a.level, p: [a.x, a.y] };
  const route = w.router.route(from, goal.place);
  if (!route) {
    w.warnings.push(`W_NO_ROUTE actor ${a.id} goal ${a.goal_i} at t=${timeAt(step, w.dt)}: removed from the run`);
    a.state = STATE.inactive; a.route = null; w.counts.departed++;
    return false;
  }
  a.route = route; a.leg_i = 0; a.seg_i = 0; a.s = 0;
  a.route_from_level = from.level; a.route_from_x = from.p[0]; a.route_from_y = from.p[1];
  return true;
}

/** Recompute the route of a restored actor (A* is deterministic, spec §3.2). */
export function reroute(w: World, a: Actor) {
  a.route = isTransit(a.state) && a.state !== STATE.routing
    ? w.router.route({ level: a.route_from_level, p: [a.route_from_x, a.route_from_y] }, goalOf(w, a).place)
    : null;
}

/** Move for one step with a time budget of dt, carrying leftover time across legs (so leg boundaries do not quantise). */
function advance(w: World, a: Actor, step: number) {
  let budget = w.dt;
  let p0: Pt = [a.x, a.y], level0 = a.level;
  for (;;) {
    const leg = a.route!.legs[a.leg_i];
    if (!leg) { crossDoors(w, a, level0, p0, step); arrive(w, a, step); return; }
    if (leg.kind === 'walk') {
      const poly = leg.polyline;
      let d = a.free_speed * budget;
      while (a.seg_i < poly.length - 1) {
        const q0 = poly[a.seg_i], q1 = poly[a.seg_i + 1];
        const rem = dist(q0, q1) - a.s;
        a.heading = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]);
        if (d < rem - 1e-12) {
          a.s += d; a.distance_m += d;
          const f = a.s / dist(q0, q1);
          a.x = q0[0] + (q1[0] - q0[0]) * f; a.y = q0[1] + (q1[1] - q0[1]) * f;
          d = 0;
          break;
        }
        d -= rem; a.distance_m += rem; a.seg_i++; a.s = 0; a.x = q1[0]; a.y = q1[1];
      }
      a.state = STATE.moving; a.speed = a.free_speed;
      if (a.seg_i < poly.length - 1) break; // budget spent inside this leg
      a.leg_i++; a.seg_i = 0; a.s = 0; budget = d / a.free_speed;
    } else {
      a.s += budget;
      a.state = leg.kind === 'stair' ? STATE.stair : STATE.riding;
      a.speed = leg.kind === 'stair' ? w.stairMps : 0;
      if (a.s < leg.duration_s - 1e-12) break;
      budget = a.s - leg.duration_s;
      crossDoors(w, a, level0, p0, step);
      a.level = leg.to_level; a.x = leg.to[0]; a.y = leg.to[1];
      p0 = leg.to; level0 = a.level;
      a.leg_i++; a.seg_i = 0; a.s = 0; a.distance_m += leg.length_m;
    }
  }
  crossDoors(w, a, level0, p0, step);
}

/** door_crossing for every door segment the move p0 → (a.x, a.y) crosses; a move ending on a door is recorded when it leaves. */
function crossDoors(w: World, a: Actor, level: number, p0: Pt, step: number) {
  const p1: Pt = [a.x, a.y];
  if (p0[0] === p1[0] && p0[1] === p1[1]) return;
  for (const d of w.doorsByLevel[level]) {
    if (!segIntersect([p0, p1], d.segment) || distPointSeg(p1, d.segment) <= w.eps) continue;
    const ra = w.plan.rooms.find((r) => r.id === d.rooms[0])!;
    w.events.push({ kind: 'door_crossing', door: d.id, actor: a.id, t: timeAt(step, w.dt), dir: pointInPolygon(p1, ra.polygon) ? 'ba' : 'ab' });
  }
}

function arrive(w: World, a: Actor, step: number) {
  const goal = goalOf(w, a);
  a.route = null; a.speed = 0;
  if (goal.depart) {
    if (a.entrance.door) w.events.push({ kind: 'door_crossing', door: a.entrance.door, actor: a.id, t: timeAt(step, w.dt), dir: 'ab' });
    a.state = STATE.inactive; w.counts.departed++;
    return;
  }
  a.state = goal.posture === 'sitting' ? STATE.sitting : STATE.standing;
  if (goal.target >= 0) a.heading = (w.plan.targets[goal.target].heading_deg * Math.PI) / 180;
  a.dwell_left = goal.dwell_steps; a.dwell_t0 = step; a.dwell_room = goal.room; a.dwell_target = goal.target;
  if (goal.dwell_steps === 0) finishDwell(w, a, step);
}

function finishDwell(w: World, a: Actor, step: number) {
  w.events.push({
    kind: 'dwell', actor: a.id, room: w.plan.rooms[a.dwell_room]?.id ?? '', target: w.plan.targets[a.dwell_target]?.id,
    t0: timeAt(a.dwell_t0, w.dt), t1: timeAt(step, w.dt), posture: a.state === STATE.sitting ? 'sitting' : 'standing',
  });
  a.goal_i++; a.dwell_room = -1; a.dwell_target = -1; a.state = STATE.routing;
}
