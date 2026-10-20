// Headless run through the sim worker (spec §2.6 `headless`, §3: no frames, no keyframes) for multi-seed run sets. Steps
// in chunks; an empty accumulator request after each chunk acts as an in-order acknowledgement and progress tick. The
// adapter posts the event log and the snapshots in headless mode too, and at the end the whole-run accumulators are
// requested once, so each seed carries everything the located design metrics need.
import type { EventRecord, FromWorker, LevelMeta, HeldRecord, MovementRecord, PartialRunConfig, RunRecord, TrajectoryStore } from '@behavior-sim/sim-core';
import { createClient } from '../worker/workerClient';

const CHUNK = 6000;
export const HEADLESS_ACC = ['dwell', 'flow', 'density'] as const;

export interface HeadlessRun {
  record: RunRecord;
  events: EventRecord[];
  snapshots: Extract<FromWorker, { type: 'snapshot' }>[];
  levels: LevelMeta[];
  /** Whole-run accumulators per `${which}:${levelId}` (walk-grid cells, `levels` geometry). */
  acc: Record<string, Float32Array>;
  /** P6 animated flow: directional flow grid + trips; the trajectory store only when asked (`trajectories`). */
  movement: MovementRecord | null;
  trajectories: TrajectoryStore | null;
  /** Held-in-a-crowd observer record (owner decision 2026-10-20, item 3). */
  held: HeldRecord | null;
}

export async function runHeadless(plan: unknown, config: PartialRunConfig, runId: string, onProgress?: (t_s: number) => void, env?: { build_hash?: string; engine?: string }, opts: { trajectories?: boolean; signal?: AbortSignal; /** false: no directional flow recorder (read-only observer; the robustness check needs no flows). */ flow?: boolean; /** false: skip the whole-run accumulators (dwell / flow / density grids; the robustness check reads none). */ acc?: boolean } = {}): Promise<HeadlessRun> {
  if (opts.signal?.aborted) throw new Error('cancelled');
  const w = new Worker(new URL('../worker/simWorker.entry.ts', import.meta.url), { type: 'module' });
  const client = createClient({ post: (m) => w.postMessage(m), onMessage: (cb) => w.addEventListener('message', (e) => cb(e.data)) }, runId);
  // A cancelled run set (new scene, Re-run) stops its workers at once instead of simulating on in the background.
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => { onAbort = () => { w.terminate(); reject(new Error('cancelled')); }; opts.signal?.addEventListener('abort', onAbort, { once: true }); });
  aborted.catch(() => { /* raced below */ });
  const race = <T,>(p: Promise<T>) => Promise.race([p, aborted]);
  try {
    const cfg: PartialRunConfig = { ...config, run: { ...config.run!, headless: true } };
    const ready = await race(client.init(plan, cfg, env, { trajectories: !!opts.trajectories, ...(opts.flow === false ? { flow: false } : {}) }));
    const events: EventRecord[] = [], snapshots: HeadlessRun['snapshots'] = [];
    let record: RunRecord | null = null, movement: MovementRecord | null = null, trajectories: TrajectoryStore | null = null, held: HeldRecord | null = null;
    const off = client.on((m) => {
      if (m.type === 'done') { record = m.runRecord; movement = m.movement ?? movement; trajectories = m.trajectories ?? trajectories; held = m.held ?? held; }
      if (m.type === 'events') events.push(...m.records);
      if (m.type === 'snapshot') snapshots.push(m);
    });
    const started = new Date().toISOString();
    while (!record) {
      const ack = client.waitFor('accumulators');
      client.step(CHUNK);
      client.send({ type: 'snapshot', which: [] });
      const m = await race(ack);
      onProgress?.(m.t_s);
    }
    let acc: Record<string, Float32Array> = {};
    if (opts.acc !== false) {
      const accMsg = client.waitFor('accumulators');
      client.send({ type: 'snapshot', which: [...HEADLESS_ACC] });
      acc = (await race(accMsg)).buffers;
    }
    off();
    return { record: { ...(record as RunRecord), started_at: started, finished_at: new Date().toISOString() }, events, snapshots, levels: ready.levels, acc, movement, trajectories, held };
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    w.terminate();
  }
}

/** Run tasks with at most `limit` in flight; results in task order. */
export async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out = new Array<T>(tasks.length);
  let next = 0;
  const lane = async () => { while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, tasks.length)) }, lane));
  return out;
}

/** Parallel worker lanes for seed runs: leave a core for the page and one for the replay session (A). */
export const seedLanes = () => Math.max(1, Math.min(6, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) - 2));
