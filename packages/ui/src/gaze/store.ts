// Gaze on demand (spec §2.7 `gaze.enabled` default off, §3 `gaze` message; owner 2026-10-20). A gaze run re-simulates a
// seed headless through the app's own sim worker with the gaze block on and keeps the posted GazeOutput. The quick-look
// seed (the run set's first) runs first with visible progress; the other run-set seeds only when asked, in the
// background, one at a time (B full day ≈ 4 min per seed in Node), and the maps then show their element mean.
// The store lives outside the views (module cache keyed by plan, config, seed and build), so a tab switch never
// recomputes; cancel() stops its worker (a new scene or Re-run).
import type { FromWorker, GazeOutput, PartialRunConfig } from '@behavior-sim/sim-core';
import { createClient, type ClientPort } from '../worker/workerClient';
import { averageGaze } from './derive';

const CHUNK = 6000;

/** A transport factory: the browser Worker (default) or a Node worker_threads port in tests. */
export type PortFactory = () => { port: ClientPort; terminate: () => void };

export const browserPortFactory: PortFactory = () => {
  const w = new Worker(new URL('../worker/simWorker.entry.ts', import.meta.url), { type: 'module' });
  return { port: { post: (m) => w.postMessage(m), onMessage: (cb) => w.addEventListener('message', (e) => cb(e.data)) }, terminate: () => w.terminate() };
};

/** One headless day with `gaze.enabled`; resolves with the worker's `gaze` message. Progress = sim time / duration. */
export async function runGazeSeed(rawPlan: unknown, config: PartialRunConfig, seed: number, env: { build_hash?: string; engine?: string }, onProgress: (f: number) => void, signal: AbortSignal, ports: PortFactory = browserPortFactory): Promise<GazeOutput> {
  if (signal.aborted) throw new Error('cancelled');
  const { port, terminate } = ports();
  const runId = `gaze-${seed}-${Math.random().toString(36).slice(2, 8)}`;
  const client = createClient(port, runId);
  const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => { terminate(); reject(new Error('cancelled')); }, { once: true }));
  aborted.catch(() => {});
  const race = <T,>(p: Promise<T>) => Promise.race([p, aborted]);
  try {
    const cfg: PartialRunConfig = { ...config, run: { ...config.run!, seed, headless: true }, gaze: { ...(config.gaze ?? {}), enabled: true } };
    const ready = await race(client.init(rawPlan, cfg, env, { flow: false, held: false }));
    let output: GazeOutput | null = null, done = false;
    const gazeIn = new Promise<GazeOutput>((resolve) => client.on((m: FromWorker) => {
      if (m.type === 'done') done = true;
      if (m.type === 'gaze') { output = m.output; resolve(m.output); }
    }));
    while (!done) {
      const ack = client.waitFor('accumulators');
      client.step(CHUNK);
      client.send({ type: 'snapshot', which: [] });
      const m = await race(ack);
      onProgress(Math.min(1, m.t_s / Math.max(1, ready.duration_s)));
    }
    return output ?? (await race(gazeIn));
  } finally { terminate(); }
}

export type GazePhase = 'idle' | 'running' | 'done' | 'error';
export interface GazeState { phase: GazePhase; progress: number; message: string; seeds: number[]; running?: number }

/** Gaze of one plan + config: seeds computed so far and their mean. */
export class GazeRun {
  readonly outputs = new Map<number, GazeOutput>();
  state: GazeState = { phase: 'idle', progress: 0, message: '', seeds: [] };
  private listeners = new Set<() => void>();
  private abort = new AbortController();
  private queue: number[] = [];
  private busy = false;
  private mean: { key: string; out: GazeOutput } | null = null;
  /** Wall seconds of the first seed (an estimate for the rest). */
  firstWall_s: number | null = null;

  constructor(readonly rawPlan: unknown, readonly config: PartialRunConfig, readonly env: { build_hash?: string; engine?: string }, private ports: PortFactory = browserPortFactory, private clock: () => number = () => Date.now()) {}

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }
  private set(s: Partial<GazeState>) { this.state = { ...this.state, ...s }; this.emit(); }

  /** Queue seeds (in order); already computed or queued seeds are skipped. */
  request(seeds: readonly number[]) {
    for (const s of seeds) if (!this.outputs.has(s) && !this.queue.includes(s) && this.state.running !== s) this.queue.push(s);
    void this.pump();
  }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const seed = this.queue.shift()!;
        const t0 = this.clock();
        this.set({ phase: 'running', running: seed, progress: 0, message: `gaze, seed ${seed}` });
        try {
          const out = await runGazeSeed(this.rawPlan, this.config, seed, this.env, (f) => this.set({ progress: f }), this.abort.signal, this.ports);
          this.outputs.set(seed, out);
          if (this.firstWall_s === null) this.firstWall_s = (this.clock() - t0) / 1000;
          this.mean = null;
          this.set({ seeds: [...this.outputs.keys()].sort((a, b) => a - b), running: undefined });
        } catch (e) {
          if (this.abort.signal.aborted) return;
          this.set({ phase: 'error', message: e instanceof Error ? e.message : String(e), running: undefined });
          return;
        }
      }
      this.set({ phase: 'done', progress: 1, message: '' });
    } finally { this.busy = false; }
  }

  /** The mean over the computed seeds (one seed: itself); null before the first. */
  shown(): GazeOutput | null {
    const seeds = [...this.outputs.keys()].sort((a, b) => a - b);
    if (!seeds.length) return null;
    const key = seeds.join(',');
    if (this.mean?.key !== key) this.mean = { key, out: averageGaze(seeds.map((s) => this.outputs.get(s)!)) };
    return this.mean.out;
  }

  cancel() { this.abort.abort(); this.queue = []; this.listeners.clear(); }
}

const cache = new Map<string, GazeRun>();
/** One GazeRun per plan + config + build, kept across tab switches (module cache). */
export function gazeRunFor(rawPlan: unknown, config: PartialRunConfig, env: { build_hash?: string; engine?: string }): GazeRun {
  const id = (rawPlan as { id?: string })?.id ?? '';
  const key = `${id}|${JSON.stringify(config)}|${env.build_hash ?? ''}`;
  let r = cache.get(key);
  if (!r || r.state.phase === 'error') { r?.cancel(); r = new GazeRun(rawPlan, config, env); cache.set(key, r); }
  return r;
}
/** Stop the gaze runs still computing (a new scene or Re-run); finished ones stay cached. */
export function cancelRunningGaze() { for (const [k, r] of cache) if (r.state.phase === 'running') { r.cancel(); cache.delete(k); } }
/** Drop every cached gaze run. */
export function clearGazeRuns() { for (const r of cache.values()) r.cancel(); cache.clear(); }
