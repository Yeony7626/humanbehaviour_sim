// createSim (spec §6): clock + step order (§5), actors (Layer D), recorder (Layer E), keyframes (§3.2), run record (§4).
import { stepsOf, timeAt } from './clock';
import { configHash, resolveConfig, type PartialRunConfig, type RunConfig } from './config';
import { hashOf } from './hash';
import type { Plan } from './plan/schema';
import { createStreams } from './rng';
import { cellOf, type WalkGrid } from './spatial/grid';
import { buildSpatial } from './spatial/spatial';
import { isDwelling, isTransit, levelIndex, makeActor, reroute, STATE, stepActor, type Actor, type World } from './actor/fsm';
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

/** Observer codes per actor at a snapshot tick (spec §10): 0 absent · 1 sitting · 2 standing · 3 walking · 4 interacting (P4). */
export interface Snapshot { t_s: number; codes: Uint8Array; per_space: Record<string, number> }
/** Per level, one float per walk-grid cell: dwell seconds; flow = cell entries while moving. Density arrives in P4. Float64 so hour-long sums of dt stay exact (audit item 5). */
export interface Accumulators { dwell: Float64Array[]; flow: Float64Array[] }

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
}

export function createSim(plan: Plan, partial: PartialRunConfig, env: SimEnv = {}): Sim {
  const config = resolveConfig(partial);
  if (config.run.event_manager === 'v2') createScheduler(); // throws E_V2_NOT_BUILT until Phase 3-v2 (spec §14)
  const el = config.parameters.elevator;
  const { grids, graph } = buildSpatial(plan, {
    walk_cell_m: config.run.walk_cell_m, stair_free_mps: config.parameters.stair.free_mps,
    // Preset interval (residential 60 s, else office 25 s) for links whose plan omits one (spec §2.1 S10 S12).
    elevator: { interval_s: el[config.preset === 'residential' ? 'residential' : 'office'].interval_s, wait_factor: el.wait_factor, ...el.boarding },
  });
  const dt = config.run.dt_s;
  const streams = createStreams(config.run.seed);
  const router = new Router({ plan, grids, graph }, config.parameters.speed.free_mean_mps, config.parameters.stair.free_mps);
  const events: EventRecord[] = [], warnings: string[] = [], snapshots: Snapshot[] = [];
  const { speed } = config.parameters;
  const world: World = {
    plan, config, grids, router, dt, eps: plan.epsilon_m, stairMps: config.parameters.stair.free_mps,
    doorsByLevel: plan.levels.map((l) => plan.doors.filter((d) => d.level === l.id)),
    events, warnings, counts: { arrived: 0, departed: 0 },
    drawSpeed: () => Math.min(speed.clip[1], Math.max(speed.clip[0], streams.movement.normal(speed.free_mean_mps, speed.free_sd_mps))),
    eventGoal: (a) => manager.goalFor(a),
  };
  // Population: scripted (P2) or generated (P3, §8) when `population.actors` is empty.
  let scripts = config.population.actors, planned = config.population.events;
  if (!scripts.length) {
    const g = generatePopulation(plan, config, streams);
    scripts = g.actors; planned = [...planned, ...g.events]; warnings.push(...g.warnings);
  }
  const actors = scripts.map((s, i) => makeActor(world, i, s));
  const manager = new EventManager(world, actors, streams.events, planned);
  const M = config.population.max_actors ?? Math.max(1, Math.ceil(actors.length * 1.1)); // §3.1, D
  if (actors.length > M) throw new RangeError(`population.max_actors ${M} < ${actors.length} actors`);
  const stride = frameStride(M);
  const log = new FrameLog(stride);
  const accumulators: Accumulators = { dwell: grids.map(cells), flow: grids.map(cells) };
  const nRooms = plan.rooms.length;
  const occ = { steps: new Float64Array(nRooms), sum: new Float64Array(nRooms), peak: new Float64Array(nRooms), now: new Int32Array(nRooms) };
  const total_steps = stepsOf(config.run.duration_s!, dt) + 1; // frames at t = 0 … duration inclusive
  const recordEvery = config.run.record_every_steps;
  const snapOffset = stepsOf(config.run.snapshot_offset_s, dt), snapEvery = Math.max(1, stepsOf(config.run.snapshot_every_s, dt));
  const planHash = hashOf(plan), cfgHash = configHash(config);
  const runId = env.run_id ?? `${planHash.slice(0, 8)}-${cfgHash.slice(0, 8)}-${config.run.seed}`;
  let steps = 0;

  const roomOf = (a: Actor) => (isDwelling(a.state) && a.dwell_room >= 0 ? a.dwell_room : router.roomOf(a.level, [a.x, a.y]));

  function worldPass() {
    occ.now.fill(0);
    for (const a of actors) {
      if (a.state === STATE.inactive) continue;
      const r = roomOf(a);
      if (r >= 0) occ.now[r]++;
      const cell = cellOf(grids[a.level], [a.x, a.y]);
      if (cell < 0) continue;
      if (isDwelling(a.state)) accumulators.dwell[a.level][cell] += dt;
      else if (isTransit(a.state) && cell !== a.last_cell) accumulators.flow[a.level][cell]++;
      a.last_cell = cell;
    }
    for (let r = 0; r < nRooms; r++) {
      const n = occ.now[r];
      if (n > 0) occ.steps[r]++;
      occ.sum[r] += n;
      if (n > occ.peak[r]) occ.peak[r] = n;
    }
  }

  function snapshot(): Snapshot {
    const codes = new Uint8Array(actors.length), per_space: Record<string, number> = {};
    for (const a of actors) {
      if (a.state === STATE.inactive) continue;
      codes[a.id] = a.state === STATE.sitting ? 1 : a.state === STATE.standing || a.state === STATE.queued ? 2 : 3;
      const r = roomOf(a);
      if (r >= 0) per_space[plan.rooms[r].id] = (per_space[plan.rooms[r].id] ?? 0) + 1;
    }
    return { t_s: timeAt(steps - 1, dt), codes, per_space };
  }

  function one() {
    const n = steps;
    // 1 events due at n (arrivals are agenda-driven, handled by the FSM).
    manager.step(n);
    // 2 actors in ascending id.
    for (const a of actors) stepActor(world, a, n);
    // 3 world pass.
    steps++;
    worldPass();
    // 4 record.
    if (n % recordEvery === 0) log.push(frame());
    if (n >= snapOffset && (n - snapOffset) % snapEvery === 0) {
      const s = snapshot();
      snapshots.push(s);
      for (const r of plan.rooms) events.push({ kind: 'occupancy', room: r.id, t: s.t_s, n: s.per_space[r.id] ?? 0 });
    }
  }

  const frame = () => encodeFrame(timeAt(steps - 1, dt), actors, M);
  const kfState = (): KeyframeState => ({
    step: steps, frames: log.count, events: events.length, snapshots: snapshots.length, warnings: warnings.length, counts: world.counts, actors, streams,
    buffers: [...accumulators.dwell, ...accumulators.flow, occ.steps, occ.sum, occ.peak], extra: manager.serialize(),
  });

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
      steps = k.step; log.truncate(k.frames); events.length = k.events; snapshots.length = k.snapshots; warnings.length = k.warnings;
      manager.restore(k.extra);
      for (const a of actors) reroute(world, a);
    },
    runRecord(): RunRecord {
      const per_space: RunRecord['summary']['per_space'] = {};
      plan.rooms.forEach((r, i) => { per_space[r.id] = { time_of_use_s: occ.steps[i] * dt, mean_occupancy: steps ? occ.sum[i] / steps : 0, peak_occupancy: occ.peak[i], copresence_mean: 0 }; });
      const per_role: RunRecord['summary']['per_role'] = {};
      for (const role of ['occupant', 'visitor', 'staff']) {
        const as = actors.filter((a) => (a.script.role ?? 'occupant') === role && a.free_speed > 0); // free_speed is set at the first spawn
        if (as.length) per_role[role] = { travel_time_s_mean: as.reduce((s, a) => s + a.travel_steps * dt, 0) / as.length, distance_m_mean: as.reduce((s, a) => s + a.distance_m, 0) / as.length };
      }
      return {
        record_version: '1.0', run_id: runId, plan: { id: plan.id, hash: planHash }, config: { id: config.id, hash: cfgHash },
        seed: config.run.seed, build_hash: env.build_hash ?? 'dev', engine: env.engine ?? 'unknown',
        duration_s: config.run.duration_s!, steps, headless: config.run.headless, event_manager: config.run.event_manager,
        levels_in_run: config.scenario.levels_in_run.length ? config.scenario.levels_in_run : plan.levels.map((l) => l.id),
        population: { generated: actors.length, arrived: world.counts.arrived, departed: world.counts.departed },
        summary: { metrics: {}, per_space, per_role }, warnings: [...plan.warnings, ...warnings],
      };
    },
    actors, manager,
    spawn: (req) => manager.spawn(req, steps - 1),
  };
}

const cells = (g: WalkGrid) => new Float64Array(g.nx * g.ny);
export { levelIndex };
