// createSim (spec §6): clock + step order (§5), actors (Layer D), recorder (Layer E), keyframes (§3.2), run record (§4).
import { stepsOf, timeAt } from './clock';
import { configHash, resolveConfig, wcParams, type PartialRunConfig, type RunConfig } from './config';
import { wcLocator } from './plan/fixtures';
import { hashOf } from './hash';
import type { Plan } from './plan/schema';
import { createStreams, hashedStream } from './rng';
import { cellOf, lineOfSight, type WalkGrid } from './spatial/grid';
import type { RoomGraph } from './spatial/graph';
import { buildSpatial } from './spatial/spatial';
import { boardElevator, isDestGoal, isDwelling, isTransit, levelIndex, makeActor, reroute, routeOpts, spawnPlace, STATE, stepActor, type Actor, type World } from './actor/fsm';
import { dcell } from './movement/density';
import { candidates, destinationClaims, freePlace, loadOf } from './events/destination';
import { roomOfActor } from './events/planned';
import { destinationTag } from './population/residential';
import { EventManager } from './events/manager';
import { createScheduler } from './events/scheduler';
import type { SpawnRequest } from './events/types';
import { generatePopulation } from './population/generator';
import { Router } from './actor/route';
import { decodeKeyframe, encodeKeyframe, type KeyframeState } from './record/keyframe';
import { FrameLog } from './record/log';
import type { EventRecord } from './record/events';
import type { RunRecord } from './record/runRecord';
import { encodeFrame, frameStride, type LevelMeta, type SimEnv } from './protocol';
import { counted, Movement } from './movement/steering';
import { EncounterDetector } from './encounter/detector';
import { observerCodes } from './encounter/codes';
import { copresenceAt, queueWait, utilisation, type CopresenceRow } from './metrics/simulated';
import { liftAwt } from './metrics/residential';
import { purposeOf } from './metrics/purpose';

/**
 * Snapshot at an observer tick (spec §10): codes per actor (0 absent · 1 sitting · 2 standing · 3 walking · 4 interacting),
 * people per room, queue length per service point / elevator stop / door / stair, visiting and chatting groups (actor ids).
 */
export interface Snapshot { t_s: number; codes: Uint8Array; per_space: Record<string, number>; queues: Record<string, number>; visiting: number[][]; chatting: number[][] }
/**
 * Per level, one float per walk-grid cell, Float64 so hour-long sums of dt stay exact (audit item 5): dwell seconds;
 * flow = cell entries while moving; density = person-seconds of actors on the floor (÷ cell² × window = mean P/m², P4).
 */
export interface Accumulators { dwell: Float64Array[]; flow: Float64Array[]; density: Float64Array[] }

export interface Sim {
  readonly plan: Plan; readonly config: RunConfig; readonly dt: number;
  readonly max_actors: number; readonly frame_stride: number; readonly levels: LevelMeta[];
  /** Steps executed so far; the next step is `steps`. `t` = time of the last executed step (step × dt). */
  readonly steps: number; readonly t: number; readonly total_steps: number; readonly done: boolean;
  step(n?: number): void;
  /** Current frame (§3.1 layout), freshly encoded. */
  frame(): Float32Array;
  readonly log: FrameLog;
  readonly events: EventRecord[];
  readonly snapshots: Snapshot[];
  readonly accumulators: Accumulators;
  readonly warnings: string[];
  snapshot(): Snapshot;
  keyframe(): ArrayBuffer;
  restore(buf: ArrayBuffer): void;
  runRecord(): RunRecord;
  readonly actors: readonly Actor[];
  /** Event manager v1 (spec §9): planned + spontaneous events; `spawn` queues a rule-triggered event for the next step. */
  readonly manager: EventManager;
  spawn(req: SpawnRequest): number;
  /** Phase 4 movement state (density grids, doors, stairs, elevators, service points) and the encounter detector. */
  readonly movement: Movement;
  readonly encounters: EncounterDetector;
  /** The room graph the router searches (read-only; elevator edge costs carry the resolved interval and wait_factor, spec §7). */
  readonly graph: RoomGraph;
  /** Trip purpose per actor now (metrics/purpose.ts codes; read-only, P6 animated flow). */
  purposes(out?: Uint8Array): Uint8Array;
}

/**
 * §11.8 W10 (b) (2026-11-06), report only: an entrance whose arrival point (`spawnPlace`) lies in a density cell with no walkable
 * area can never admit anyone. Each actor whose `entrance` is one is not spawned (inactive, arrive_step ∞, counted as departed,
 * as the `W_NO_ROUTE` removal); nothing is drawn or re-assigned. One `W_ENTRANCE_UNUSABLE` per such entrance that ≥ 1 actor names
 * (as `entrance` or `leave_by`), in plan entrance order. A point outside the density grid (cell −1) is not unusable. Static
 * (plan + walk grid), so a restore into a same-prefix Sim recomputes the same result.
 */
function unusableEntrances(w: World, actors: Actor[]) {
  const dens = w.mv.dens;
  if (!actors.length) return;
  for (const e of w.plan.entrances) {
    const { level, p } = spawnPlace(w, actors[0], e);
    const D = dens[level], i = D ? dcell(D, p[0], p[1]) : -1;
    if (i < 0 || D.area[i] > 0) continue;
    const roles = new Map<string, number>();
    let n = 0, k = 0;
    for (const a of actors) {
      if (a.entrance === e) {
        n++; roles.set(a.script.role ?? 'occupant', (roles.get(a.script.role ?? 'occupant') ?? 0) + 1);
        a.state = STATE.inactive; a.arrive_step = Infinity; w.counts.departed++;
      } else if (a.script.leave_by === e.id) k++;
    }
    if (n + k === 0) continue;
    w.warnings.push(`W_ENTRANCE_UNUSABLE entrances/${e.id}: arrival point has no walkable area; ${n} actors not spawned (${[...roles].map(([r, c]) => `${r} ${c}`).join(', ')})${k > 0 ? `; ${k} actors leave by it` : ''}`);
  }
}

export function createSim(plan: Plan, partial: PartialRunConfig, env: SimEnv = {}): Sim {
  const config = resolveConfig(partial);
  if (config.run.event_manager === 'v2') createScheduler(); // throws E_V2_NOT_BUILT until Phase 3-v2 (spec §14)
  const el = config.parameters.elevator;
  const presetInterval = el[config.preset === 'residential' ? 'residential' : 'office'].interval_s;
  const { grids, graph } = buildSpatial(plan, {
    walk_cell_m: config.run.walk_cell_m, stair_free_mps: config.parameters.stair.free_mps, walk_mps: config.parameters.speed.free_mean_mps,
    // Preset interval (residential 60 s, else office 25 s) for links whose plan omits one (spec §2.1 S10 S12).
    elevator: { interval_s: presetInterval, wait_factor: el.wait_factor, ...el.boarding },
  });
  const dt = config.run.dt_s;
  const streams = createStreams(config.run.seed);
  const router = new Router({ plan, grids, graph }, config.parameters.speed.free_mean_mps, config.parameters.stair.free_mps);
  const events: EventRecord[] = [], warnings: string[] = grids.flatMap((g) => g.warnings), snapshots: Snapshot[] = [];
  /** Room index per actor at each snapshot (parallel to `snapshots`, same room rule as `per_space`) for co-presence (§11). */
  const snapRooms: Int32Array[] = [];
  const world: World = {
    plan, config, grids, router, dt, eps: plan.epsilon_m, stairMps: config.parameters.stair.free_mps,
    doorsByLevel: plan.levels.map((l) => plan.doors.filter((d) => d.level === l.id)),
    events, warnings, counts: { arrived: 0, departed: 0 },
    mv: undefined as unknown as Movement, // set below, after the population draws (elevator phases use `arrivals`)
    actors: [],
    drawZ: () => streams.movement.normal(0, 1),
    drawChoice: () => streams.movement.float(),
    eventGoal: (a) => manager.goalFor(a),
    destination: (a, activity) => destination(a, activity),
    hasZones: plan.zones.some((z) => z.programme !== undefined),
    agendaLoad: () => 0, // set below, once the actors exist
  };
  /** An actor holding a run-time destination now: dwelling at it, or travelling to it (its route started, §9). */
  const atDestination = (x: Actor) => x.event < 0 && isDestGoal(x.script.agenda[x.goal_i]) && x.state !== STATE.inactive
    && (isDwelling(x.state) ? x.dwell_room >= 0 : x.goal_key === x.goal_i && x.route_dest >= 0);
  /** §9 "Destination at run time": the nearest feasible space of the activity's tag (rooms, then programme zones). */
  function destination(a: Actor, activity: string) {
    const tag = destinationTag(activity);
    if (!tag) return null;
    const mine = (1 << a.access) | a.groups, invited = new Set(a.script.invited ?? []);
    const admitted = (i: number) => (router.roomMask(i) & mine) !== 0 || invited.has(plan.rooms[i].id);
    const from = roomOfActor(world, a), at: [number, number] | null = Number.isNaN(a.x) ? null : [a.x, a.y];
    const claims = destinationClaims(world, actors, a.id, atDestination);
    for (const c of candidates(world, tag, from, at, routeOpts(world, a), admitted)) {
      if (loadOf(c, claims) + 1 > c.cap) continue;
      const place = freePlace(c, claims);
      if (!place) continue;
      return { room: c.room, zone: c.zone, place, target: place.target !== undefined ? plan.targets.findIndex((t) => t.id === place.target) : -1 };
    }
    return null;
  }
  /** Agenda destination claims inside a zone of a room (counted against a zone's capacity by `resolveSpace`). */
  world.agendaLoad = (room, poly) => loadOf({ room, zone: 0, id: '', cost: 0, places: [], cap: 0, poly }, destinationClaims(world, actors, -1, atDestination));
  // Population: scripted (P2) or generated (P3, §8) when `population.actors` is empty.
  let scripts = config.population.actors, planned = config.population.events;
  if (!scripts.length) {
    const g = generatePopulation(plan, config, streams);
    scripts = g.actors; planned = [...planned, ...g.events]; warnings.push(...g.warnings);
  }
  const mv = new Movement(plan, config, grids, streams, dt, presetInterval);
  world.mv = mv;
  const actors = scripts.map((s, i) => makeActor(world, i, s));
  world.actors = actors;
  // §5 "Model-fix draws" (owner 2026-11-03): one "wc-use" sub-stream draw per actor in id order, stated or not; u <
  // wc.women_share → women unless stated. No stream or keyframed state is added.
  { const rng = hashedStream(config.run.seed, 'wc-use'), share = wcParams(config).women_share;
    for (const a of actors) { const u = rng.float(); a.wc_use = a.script.wc_use ?? (u < share ? 'women' : 'men'); } }
  unusableEntrances(world, actors);
  // §9.1 C5 privacy (A): an actor located in a wc room (its float32 frame position) takes part in no encounter.
  const inWc = wcLocator(plan);
  const manager = new EventManager(world, actors, streams.events, planned);
  const enc = new EncounterDetector(
    config.parameters.encounter, dt, plan.levels.map((l) => l.id),
    (level, a, b) => lineOfSight(grids[level], [a.x, a.y], [b.x, b.y]),
    (level, x, y) => cellOf(grids[level], [x, y]),
    inWc ? (a) => inWc(a.level, a.x, a.y) : undefined,
  );
  const M = config.population.max_actors ?? Math.max(1, Math.ceil(actors.length * 1.1)); // §3.1, D
  if (actors.length > M) throw new RangeError(`population.max_actors ${M} < ${actors.length} actors`);
  const stride = frameStride(M);
  const log = new FrameLog(stride);
  const accumulators: Accumulators = { dwell: grids.map(cells), flow: grids.map(cells), density: grids.map(cells) };
  const nRooms = plan.rooms.length;
  const occ = { steps: new Float64Array(nRooms), sum: new Float64Array(nRooms), peak: new Float64Array(nRooms), now: new Int32Array(nRooms) };
  const total_steps = stepsOf(config.run.duration_s!, dt) + 1; // frames at t = 0 … duration inclusive
  const recordEvery = config.run.record_every_steps;
  const snapOffset = stepsOf(config.run.snapshot_offset_s, dt), snapEvery = Math.max(1, stepsOf(config.run.snapshot_every_s, dt));
  const planHash = hashOf(plan), cfgHash = configHash(config);
  const runId = env.run_id ?? `${planHash.slice(0, 8)}-${cfgHash.slice(0, 8)}-${config.run.seed}`;
  let steps = 0;

  const roomOf = (a: Actor) => (isDwelling(a.state) && a.dwell_room >= 0 ? a.dwell_room : router.roomOf(a.level, [a.x, a.y]));
  const stairLink = (a: { id: number }) => {
    const leg = actors[a.id].route?.legs[actors[a.id].leg_i];
    return leg && leg.kind === 'stair' ? mv.linkIndex.get(leg.link) ?? -1 : -1;
  };
  const toRouting = (a: { id: number }) => { actors[a.id].state = STATE.routing; };

  /** Step 3 (§5): queue bookkeeping, density grid for step n + 1, door tokens, encounters, accumulators. */
  function worldPass(n: number) {
    mv.elev.step(timeAt(n, dt), n, dt, actors, events, (a, stop) => boardElevator(world,a,stop));
    mv.svc.step(n, dt, actors, events, toRouting);
    mv.recount(actors, stairLink);
    mv.doors.refill();
    enc.step(n, actors, events);
    occ.now.fill(0);
    for (const a of actors) {
      if (a.state === STATE.inactive || a.state === STATE.ramp) continue;
      const r = roomOf(a);
      if (r >= 0) occ.now[r]++;
      const cell = cellOf(grids[a.level], [a.x, a.y]);
      if (cell < 0) continue;
      if (isDwelling(a.state)) accumulators.dwell[a.level][cell] += dt;
      else if (isTransit(a.state) && cell !== a.last_cell) accumulators.flow[a.level][cell]++;
      if (counted(a)) accumulators.density[a.level][cell] += dt;
      a.last_cell = cell;
    }
    for (let r = 0; r < nRooms; r++) {
      const k = occ.now[r];
      if (k > 0) occ.steps[r]++;
      occ.sum[r] += k;
      if (k > occ.peak[r]) occ.peak[r] = k;
    }
  }

  function snapshot(): Snapshot {
    const o = observerCodes(actors, enc.interacting.length === actors.length ? enc.interacting : new Uint8Array(actors.length),
      (id) => actors[id].dwell_target >= 0 && plan.targets[actors[id].dwell_target].type === 'desk', config.parameters.encounter.r_m);
    const per_space: Record<string, number> = {};
    for (const a of actors) {
      if (a.state === STATE.inactive || a.state === STATE.ramp) continue;
      const r = roomOf(a);
      if (r >= 0) per_space[plan.rooms[r].id] = (per_space[plan.rooms[r].id] ?? 0) + 1;
    }
    return { t_s: timeAt(steps - 1, dt), codes: o.codes, per_space, queues: mv.queueLengths(plan, actors), visiting: o.visiting, chatting: o.chatting };
  }

  function one() {
    const n = steps;
    // 1 events due at n (arrivals are agenda-driven, handled by the FSM).
    manager.step(n);
    // 2 actors in ascending id.
    for (const a of actors) stepActor(world, a, n);
    // 3 world pass.
    steps++;
    worldPass(n);
    if (steps === total_steps) enc.flush(n, events); // open encounter episodes end with the run
    // 4 record.
    if (n % recordEvery === 0) log.push(frame());
    if (n >= snapOffset && (n - snapOffset) % snapEvery === 0) {
      const s = snapshot();
      snapshots.push(s);
      snapRooms.push(Int32Array.from(actors, (a) => (a.state === STATE.inactive || a.state === STATE.ramp ? -1 : roomOf(a))));
      for (const r of plan.rooms) events.push({ kind: 'occupancy', room: r.id, t: s.t_s, n: s.per_space[r.id] ?? 0 });
    }
  }

  /** summary.metrics (§4: one value per §11 metric); a metric with no data in this run is omitted (A). */
  function simMetrics(copres: CopresenceRow[][]): Record<string, number> {
    const m: Record<string, number> = {};
    const tEnd = steps ? timeAt(steps - 1, dt) : 0;
    const qw = queueWait(events);
    if (qw) { m.queue_wait_mean_s = qw.mean; m.queue_wait_p95_s = qw.p95; }
    const awt = liftAwt(plan, events);
    if (awt !== undefined) m.lift_awt_s = awt;
    if (tEnd > 0 && plan.targets.some((t) => t.type === 'desk')) {
      // Dwells still open at the last step count up to it (their record is only written when they end).
      const open: EventRecord[] = actors.filter((a) => isDwelling(a.state) && a.dwell_target >= 0).map((a): EventRecord => ({
        kind: 'dwell', actor: a.id, room: plan.rooms[a.dwell_room]?.id ?? '', target: plan.targets[a.dwell_target].id,
        t0: timeAt(a.dwell_t0, dt), t1: tEnd, posture: a.state === STATE.sitting ? 'sitting' : 'standing',
      }));
      const u = utilisation(plan, open.length ? [...events, ...open] : events, { t0_s: 0, t1_s: tEnd });
      m.utilisation_average = u.average; m.utilisation_peak_hour = u.peak_hour;
    }
    const rows = copres.flat().filter((r) => r.present > 0);
    if (rows.length) {
      m.copresence_share = rows.reduce((s, r) => s + r.interacting, 0) / rows.reduce((s, r) => s + r.present, 0);
      m.copresence_per_100m2 = rows.reduce((s, r) => s + r.per_100m2, 0) / rows.length;
    }
    let personSteps = 0;
    for (let r = 0; r < nRooms; r++) personSteps += occ.sum[r];
    if (personSteps > 0) m.chance_encounters_per_person_hour = events.filter((e) => e.kind === 'encounter' && e.encounter === 'chance').length / ((personSteps * dt) / 3600);
    if (plan.vertical_links.some(l => l.type === 'ramp')) {
      const ramps = events.filter(e => e.kind === 'ramp_traversal' && e.t1 <= config.run.duration_s!);
      m.ramp_traversals = ramps.length;
      m.ramp_travel_s = ramps.reduce((sum,e) => sum + (e.kind === 'ramp_traversal' ? e.t1-e.t0 : 0),0);
      m.ramp_distance_m = ramps.reduce((sum,e) => sum + (e.kind === 'ramp_traversal' ? e.length_m : 0),0);
    }
    return m;
  }

  const frame = () => encodeFrame(timeAt(steps - 1, dt), actors, M);
  const kfState = (): KeyframeState => {
    const m = manager.serialize(), v = mv.serialize(), e = enc.serialize();
    return {
      step: steps, frames: log.count, events: events.length, snapshots: snapshots.length, warnings: warnings.length, counts: world.counts, actors, streams,
      buffers: [...accumulators.dwell, ...accumulators.flow, ...accumulators.density, occ.steps, occ.sum, occ.peak],
      extra: [m.length, ...m, v.length, ...v, e.length, ...e],
    };
  };

  return {
    plan, config, dt, max_actors: M, frame_stride: stride,
    levels: grids.map((g) => ({ id: g.level, origin_xy: [g.x0, g.y0], cols: g.nx, rows: g.ny, cell_m: g.cell })),
    get steps() { return steps; },
    get t() { return timeAt(Math.max(0, steps - 1), dt); },
    total_steps,
    get done() { return steps >= total_steps; },
    step(n = 1) { for (let i = 0; i < n && steps < total_steps; i++) one(); },
    frame, log, events, snapshots, accumulators, warnings, snapshot,
    keyframe: () => encodeKeyframe(kfState()),
    restore(buf) {
      const k = decodeKeyframe(buf, kfState());
      steps = k.step; log.truncate(k.frames); events.length = k.events; snapshots.length = k.snapshots; snapRooms.length = k.snapshots; warnings.length = k.warnings;
      let o = 0;
      const mLen = k.extra[o++]; manager.restore(k.extra.slice(o, o + mLen)); o += mLen;
      o++; o = mv.restore(k.extra, o);
      o++; enc.restore(k.extra, o);
      for (const a of actors) reroute(world, a);
      mv.svc.rank(actors);
      mv.recount(actors, stairLink); // derived: density grid of the last world pass, stair occupancy
    },
    runRecord(): RunRecord {
      const per_space: RunRecord['summary']['per_space'] = {};
      const copres: CopresenceRow[][] = snapshots.map((s, k) => copresenceAt(plan, s.t_s, s.codes, (id) => snapRooms[k][id] ?? -1));
      plan.rooms.forEach((r, i) => {
        const occupied = copres.map((rows) => rows[i]).filter((x) => x.present > 0);
        const copresence_mean = occupied.length ? occupied.reduce((s, x) => s + x.share, 0) / occupied.length : 0; // mean share over occupied snapshots (A)
        per_space[r.id] = { time_of_use_s: occ.steps[i] * dt, mean_occupancy: steps ? occ.sum[i] / steps : 0, peak_occupancy: occ.peak[i], copresence_mean };
      });
      const metrics = simMetrics(copres);
      const per_role: RunRecord['summary']['per_role'] = {};
      for (const role of ['occupant', 'visitor', 'staff']) {
        const as = actors.filter((a) => (a.script.role ?? 'occupant') === role && a.free_speed > 0); // free_speed is set at the first spawn
        if (as.length) per_role[role] = { travel_time_s_mean: as.reduce((s, a) => s + a.travel_steps * dt, 0) / as.length, distance_m_mean: as.reduce((s, a) => s + a.distance_m, 0) / as.length };
      }
      return {
        record_version: plan.vertical_links.some(l => l.type === 'ramp') ? '1.1' : '1.0', run_id: runId, plan: { id: plan.id, hash: planHash }, config: { id: config.id, hash: cfgHash },
        seed: config.run.seed, build_hash: env.build_hash ?? 'dev', engine: env.engine ?? 'unknown',
        duration_s: config.run.duration_s!, steps, headless: config.run.headless, event_manager: config.run.event_manager,
        levels_in_run: config.scenario.levels_in_run.length ? config.scenario.levels_in_run : plan.levels.map((l) => l.id),
        population: { generated: actors.length, arrived: world.counts.arrived, departed: world.counts.departed },
        summary: { metrics, per_space, per_role }, warnings: [...plan.warnings, ...warnings],
      };
    },
    actors, manager,
    spawn: (req) => manager.spawn(req, steps - 1),
    movement: mv, encounters: enc, graph,
    purposes(out = new Uint8Array(M)) {
      for (const a of actors) out[a.id] = purposeOf(plan, a, a.event >= 0 ? manager.events.get(a.event)?.kind : undefined);
      return out;
    },
  };
}

const cells = (g: WalkGrid) => new Float64Array(g.nx * g.ny);
export { levelIndex };
