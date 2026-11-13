// Worker adapter (spec §3, §6): owns the wall clock, speed, batching and transfer. Transport is injected, so the same
// code runs under the browser Worker (simWorker.entry.ts) and under Node worker_threads (test/simWorkerNode.ts).
import { createSim, loadPlan, batchFrames, stepsOf, MovementRecorder, TrajectoryRecorder, HeldRecorder, movementBuffers, trajectoryBuffers, heldBuffers, createGaze, gazeSamples, gazeBuffers, createSampleStoreWriter, walkHash, configHash, createCountLines, countLineBuffers, type CountLines, type SampleStoreWriter, type FromWorker, type Gaze, type RunRecord, type Sim, type ToWorker } from '@behavior-sim/sim-core';

export interface WorkerIO {
  post(msg: FromWorker, transfer?: ArrayBuffer[]): void;
  onMessage(cb: (msg: ToWorker) => void): void;
  /** Wall clock in ms and a one-shot timer: the only clock in the system (never inside sim-core). */
  now(): number;
  schedule(fn: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
}

const TICK_MS = 1000 / 60;

export function attachSim(io: WorkerIO) {
  let sim: Sim | null = null, runId = '', headless = false, factor = 1, timer: unknown = null;
  let frames: Float32Array[] = [], frameT0 = 0, eventCursor = 0, eventT0 = 0, snapCursor = 0, framesSinceBatch = 0;
  const keyframes: ArrayBuffer[] = [];
  let kfEvery = 0, lastWall = 0, lastSteps = 0, lastTick = 0, owed = 0; // owed: fractional sim steps not yet run

  // P6 animated flow: read-only observers of the first forward pass (never of a seek's silent re-simulation), at the
  // frame cadence, in headless runs too; their records ride on the first `done` (buffers transferred, so only once).
  // Owner decision 2026-10-20 (item 3): the held-in-a-crowd observer rides the same guard (read-only, not keyframed).
  let mvRec: MovementRecorder | null = null, trRec: TrajectoryRecorder | null = null, hdRec: HeldRecorder | null = null, observedTo = -1, purp = new Uint8Array(0), movementSent = false;
  // Counting lines (spec §3 `done.count_lines`, §11; owner 2026-10-22, D1–D10, step 1): the same read-only guard, at every
  // record tick fed sim.frame() and the run's door_crossing records (events up to the tick first); never a seek's re-simulation.
  let cl: CountLines | null = null, clTo = -1, clEv = 0, clDrawn = false;

  // Gaze pass (spec §3 `gaze`, §11.1; owner 2026-10-20): when `config.gaze.enabled`, a read-only observer of the first
  // forward pass at every gaze.sample_s tick (events up to the tick fed first), never of a seek's re-simulation; its
  // output is posted once after a completed `done` (headless runs too), buffers transferred.
  // The same ticks and records also go to the run's sample store (§3 `gaze_samples`, §11.2; owner 2026-10-20, elements),
  // posted after `gaze`, so a tier-1 what-if re-gazes these walks in the analysis worker, never in the sim worker.
  let gz: Gaze | null = null, gzTo = -1, gzEv = 0, gzEvery = 1, gzSent = false, gzStore: SampleStoreWriter | null = null;
  function postGaze() {
    if (!gz || gzSent) return;
    gzSent = true;
    const output = gz.result();
    io.post({ type: 'gaze', runId, output }, gazeBuffers(output));
    if (gzStore) {
      const bytes = gzStore.finish(), store = bytes.buffer as ArrayBuffer;
      gzStore = null;
      io.post({ type: 'gaze_samples', runId, store }, [store]);
    }
  }

  const fail = (code: string, message: string) => io.post({ type: 'error', runId, code, message });

  function postDone(runRecord: RunRecord) {
    if (movementSent || (!mvRec && !trRec && !hdRec && !cl)) { io.post({ type: 'done', runId, runRecord }); return; }
    movementSent = true;
    const movement = mvRec?.result(), trajectories = trRec?.result(), held = hdRec?.result();
    if (cl && sim) for (; clEv < sim.events.length; clEv++) cl.event(sim.events[clEv]);
    const count_lines = cl?.result();
    io.post({ type: 'done', runId, runRecord, movement, trajectories, held, ...(count_lines ? { count_lines } : {}) }, [...(movement ? movementBuffers(movement) : []), ...(trajectories ? trajectoryBuffers(trajectories) : []), ...(held ? heldBuffers(held) : []), ...(count_lines ? countLineBuffers(count_lines) : [])]);
  }

  function flush(force = false) {
    if (!sim) return;
    if (frames.length && (force || framesSinceBatch >= sim.config.run.batch_frames)) {
      const buffer = batchFrames(frames, sim.frame_stride) as Float32Array<ArrayBuffer>;
      io.post({ type: 'frames', runId, t0_s: frameT0, count: frames.length, buffer }, [buffer.buffer]);
      frames = []; framesSinceBatch = 0;
      postEvents(force);
    } else if (headless && force) {
      // Headless runs post no frames (§3.1) but still post their event log, at the end of every `step` request and at
      // `done`, so multi-seed run sets can compute located metrics from it.
      postEvents(true);
    }
    for (; snapCursor < sim.snapshots.length; snapCursor++) {
      const s = sim.snapshots[snapCursor];
      io.post({ type: 'snapshot', runId, t_s: s.t_s, codes: s.codes, per_space: s.per_space, queues: s.queues, visiting: s.visiting, chatting: s.chatting });
    }
  }

  function postEvents(force: boolean) {
    if (!sim || !(sim.events.length > eventCursor || force)) return;
    io.post({ type: 'events', runId, t0_s: eventT0, t1_s: sim.t, records: sim.events.slice(eventCursor) });
    eventCursor = sim.events.length; eventT0 = sim.t;
  }

  /** One sim step plus its recording side effects (frames, keyframes). */
  function stepOnce() {
    const s = sim!, n = s.steps;
    s.step();
    if (gz && n > gzTo && n % gzEvery === 0) {
      gzTo = n;
      for (; gzEv < s.events.length; gzEv++) { gz.event(s.events[gzEv]); gzStore?.event(s.events[gzEv]); }
      const samples = gazeSamples(s);
      gz.observe(s.t, samples);
      gzStore?.tick(s.t, samples);
    }
    if ((mvRec || trRec || hdRec) && n > observedTo && n % s.config.run.record_every_steps === 0) {
      observedTo = n;
      hdRec?.observe(s.t, s.actors);
      if (mvRec || trRec) { const p = s.purposes(purp); mvRec?.observe(s.t, s.actors, p); trRec?.observe(s.t, s.actors, p); }
    }
    // Threshold lines need only the records (fed at done); frames are read only when the plan draws count lines.
    let fr: Float32Array | null = null;
    if (cl && clDrawn && n > clTo && n % s.config.run.record_every_steps === 0) {
      clTo = n;
      for (; clEv < s.events.length; clEv++) cl.event(s.events[clEv]);
      cl.observe(s.t, (fr = s.frame()));
    }
    if (!headless) {
      if (n % s.config.run.record_every_steps === 0) { if (!frames.length) frameT0 = s.t; frames.push(fr ?? s.frame()); framesSinceBatch++; }
      if (kfEvery && n % kfEvery === 0) {
        const state = s.keyframe(), copy = state.slice(0);
        keyframes[n / kfEvery] = state; // kept for seek (§3.2); the UI gets its own copy
        io.post({ type: 'keyframe', runId, index: n / kfEvery, t_s: s.t, state: copy }, [copy]);
      }
    }
  }

  function tick() {
    timer = null;
    if (!sim) return;
    // speed = sim-seconds per wall-second (§3): owe factor × elapsed / dt steps and run the whole ones (A: the spec's ⌈factor/6⌉ per tick would run 6× real time at factor 1).
    const now = io.now();
    owed = Math.min(sim.total_steps, owed + (factor * (now - lastTick)) / 1000 / sim.dt); lastTick = now;
    const steps = Math.floor(owed); owed -= steps;
    for (let i = 0; i < steps && !sim.done; i++) stepOnce();
    flush();
    const wall = io.now();
    if (wall - lastWall >= 1000) {
      io.post({ type: 'progress', runId, t_s: sim.t, steps_per_wall_s: ((sim.steps - lastSteps) * 1000) / Math.max(1, wall - lastWall) });
      lastWall = wall; lastSteps = sim.steps;
    }
    if (sim.done) { flush(true); postDone(sim.runRecord()); postGaze(); return; }
    timer = io.schedule(tick, TICK_MS);
  }

  const stop = () => { if (timer !== null) { io.cancel(timer); timer = null; } };

  io.onMessage((msg) => {
    try {
      switch (msg.type) {
        case 'init': {
          stop();
          runId = msg.runId;
          const plan = loadPlan(msg.plan);
          if (Array.isArray(plan)) return fail('E_PLAN', plan.map((e) => `${e.code} ${e.message}`).join('; '));
          sim = createSim(plan, msg.config, { run_id: runId, ...msg.env });
          headless = sim.config.run.headless;
          frames = []; eventCursor = 0; eventT0 = 0; snapCursor = 0; framesSinceBatch = 0; keyframes.length = 0;
          kfEvery = stepsOf(sim.config.run.keyframe_every_s, sim.dt);
          const mo = msg.movement ?? {};
          mvRec = mo.flow === false ? null : new MovementRecorder(sim.levels, sim.max_actors, sim.config.run.duration_s!);
          trRec = mo.trajectories ? new TrajectoryRecorder(sim.max_actors) : null;
          hdRec = mo.held === false ? null : new HeldRecorder(sim.levels, sim.max_actors, sim.config.run.duration_s!, sim.config.run.record_every_steps * sim.config.run.dt_s);
          observedTo = -1; purp = new Uint8Array(sim.max_actors); movementSent = false;
          cl = mo.count_lines === false ? null : createCountLines(plan); clTo = -1; clEv = 0; clDrawn = (plan.count_lines?.length ?? 0) > 0;
          gz = sim.config.gaze.enabled ? createGaze(plan, sim.config, { build_hash: msg.env?.build_hash }) : null;
          gzTo = -1; gzEv = 0; gzSent = false; gzEvery = Math.max(1, Math.round(sim.config.gaze.sample_s / sim.dt));
          gzStore = gz ? createSampleStoreWriter({
            store_version: '1.0', run_id: runId, plan_hash: sim.runRecord().plan.hash, walk_hash: walkHash(plan), config_hash: configHash(sim.config),
            seed: sim.config.run.seed, build_hash: msg.env?.build_hash ?? 'dev', sample_s: sim.config.gaze.sample_s, roles: ['occupant', 'visitor', 'staff'],
          }) : null;
          io.post({ type: 'ready', runId, levels: sim.levels, max_actors: sim.max_actors, frame_stride: sim.frame_stride, dt_s: sim.dt, duration_s: sim.config.run.duration_s! });
          return;
        }
        case 'start':
          if (!sim) return fail('E_STATE', 'start before init');
          if (msg.headless !== undefined) headless = msg.headless;
          lastWall = lastTick = io.now(); lastSteps = sim.steps; owed = 0;
          if (timer === null) tick();
          return;
        case 'pause': stop(); return;
        case 'step':
          if (!sim) return fail('E_STATE', 'step before init');
          for (let i = 0; i < msg.n && !sim.done; i++) stepOnce();
          flush(true);
          if (sim.done) { postDone(sim.runRecord()); postGaze(); }
          return;
        case 'speed': factor = Math.max(0, msg.factor); return;
        case 'abort':
          stop();
          if (sim) { flush(true); postDone({ ...sim.runRecord(), warnings: [...sim.warnings, 'W_ABORTED'] }); }
          sim = null;
          return;
        case 'seek': {
          if (!sim) return fail('E_STATE', 'seek before init');
          const requested = kfEvery ? Math.floor(stepsOf(msg.t_s, sim.dt) / kfEvery) : 0;
          if (!keyframes[requested]) return fail('E_SEEK', `no keyframe ${requested} for t=${msg.t_s}`);
          // Restore truncates event/snapshot history. A later checkpoint contains cursors, not that discarded
          // history, so rebuild forward from a checkpoint whose prefix the current sim still retains.
          const k = kfEvery ? Math.min(requested, Math.floor(Math.max(0, sim.steps - 1) / kfEvery)) : 0;
          const kf = keyframes[k];
          stop();
          const was = headless; headless = true; // step silently
          sim.restore(kf);
          frames = []; framesSinceBatch = 0; eventCursor = sim.events.length; eventT0 = sim.t; snapCursor = sim.snapshots.length;
          // Checkpoints are captured after their named tick, including the frame at that tick.
          const target = Math.max(stepsOf(msg.t_s, sim.dt), requested * kfEvery + 1);
          while (sim.steps < target && !sim.done) stepOnce();
          headless = was;
          if (!headless && sim.t >= msg.t_s && (sim.steps - 1) % sim.config.run.record_every_steps === 0) {
            frames = [sim.frame()]; frameT0 = sim.t; framesSinceBatch = 1;
          }
          io.post({ type: 'seeked', runId, t_s: sim.t });
          return;
        }
        case 'snapshot': {
          if (!sim) return fail('E_STATE', 'snapshot before init');
          const buffers: Record<string, Float32Array> = {};
          for (const which of msg.which) {
            const acc = (sim.accumulators as unknown as Record<string, Float64Array[] | undefined>)[which];
            // Core sums in Float64; the wire format (contract 3) stays Float32.
            acc?.forEach((b, li) => { buffers[`${which}:${sim!.levels[li].id}`] = Float32Array.from(b); });
          }
          io.post({ type: 'accumulators', runId, which: msg.which, t_s: sim.t, buffers }, Object.values(buffers).map((b) => b.buffer as ArrayBuffer));
          return;
        }
      }
    } catch (e) {
      fail('E_INTERNAL', e instanceof Error ? e.message : String(e));
    }
  });
}
