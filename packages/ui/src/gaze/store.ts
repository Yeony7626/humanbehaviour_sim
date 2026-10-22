// Gaze on demand (spec §2.7 `gaze.enabled` default off, §3 `gaze` message; owner 2026-10-20). A gaze run re-simulates a
// seed headless through the app's own sim worker with the gaze block on and keeps the posted GazeOutput. The quick-look
// seed (the run set's first) runs first with visible progress; the other run-set seeds only when asked, in the
// background, one at a time (B full day ≈ 4 min per seed in Node), and the maps then show their element mean.
// The store lives outside the views (module cache keyed by plan, config, seed and build), so a tab switch never
// recomputes; cancel() stops its worker (a new scene or Re-run).
import { loadPlan, type FromWorker, type GazeOutput, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { WHATIF_STORE_MB } from '../whatif/limits';
import { createClient, type ClientPort } from '../worker/workerClient';
import { averageGaze } from './derive';
import { jobs } from '../app/jobs';
import { kvGet, kvPut } from '../runset/kv';

const CHUNK = 6000;

/** A transport factory: the browser Worker (default) or a Node worker_threads port in tests. */
export type PortFactory = () => { port: ClientPort; terminate: () => void };

export const browserPortFactory: PortFactory = () => {
  const w = new Worker(new URL('../worker/simWorker.entry.ts', import.meta.url), { type: 'module' });
  return { port: { post: (m) => w.postMessage(m), onMessage: (cb) => w.addEventListener('message', (e) => cb(e.data)) }, terminate: () => w.terminate() };
};

/** The config a gaze run uses: the seed, headless, gaze on (its config.hash is what a sample store records). */
export const gazeRunConfig = (config: PartialRunConfig, seed: number): PartialRunConfig => ({ ...config, run: { ...config.run!, seed, headless: true }, gaze: { ...(config.gaze ?? {}), enabled: true } });

/** One headless day with `gaze.enabled`; resolves with the worker's `gaze` message. Progress = sim time / duration. */
export async function runGazeSeed(rawPlan: unknown, config: PartialRunConfig, seed: number, env: { build_hash?: string; engine?: string }, onProgress: (f: number) => void, signal: AbortSignal, ports: PortFactory = browserPortFactory): Promise<GazeOutput> {
  return (await runGazeSeedWithStore(rawPlan, config, seed, env, onProgress, signal, ports)).output;
}

/** As runGazeSeed, also keeping the run's `gaze_samples` store (§3, §11.2; owner 2026-10-20, elements) for tier-1 re-gaze. */
export async function runGazeSeedWithStore(rawPlan: unknown, config: PartialRunConfig, seed: number, env: { build_hash?: string; engine?: string }, onProgress: (f: number) => void, signal: AbortSignal, ports: PortFactory = browserPortFactory): Promise<{ output: GazeOutput; store: ArrayBuffer | null }> {
  if (signal.aborted) throw new Error('cancelled');
  const { port, terminate } = ports();
  const runId = `gaze-${seed}-${Math.random().toString(36).slice(2, 8)}`;
  const client = createClient(port, runId);
  const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => { terminate(); reject(new Error('cancelled')); }, { once: true }));
  aborted.catch(() => {});
  const race = <T,>(p: Promise<T>) => Promise.race([p, aborted]);
  try {
    const cfg = gazeRunConfig(config, seed);
    const ready = await race(client.init(rawPlan, cfg, env, { flow: false, held: false }));
    let output: GazeOutput | null = null, store: ArrayBuffer | null = null, done = false;
    let storeResolve: (s: ArrayBuffer) => void = () => {};
    const storeIn = new Promise<ArrayBuffer>((resolve) => { storeResolve = resolve; });
    const gazeIn = new Promise<GazeOutput>((resolve) => client.on((m: FromWorker) => {
      if (m.type === 'done') done = true;
      if (m.type === 'gaze') { output = m.output; resolve(m.output); }
      if (m.type === 'gaze_samples') { store = m.store; storeResolve(m.store); }
    }));
    while (!done) {
      const ack = client.waitFor('accumulators');
      client.step(CHUNK);
      client.send({ type: 'snapshot', which: [] });
      const m = await race(ack);
      onProgress(Math.min(1, m.t_s / Math.max(1, ready.duration_s)));
    }
    const out = output ?? (await race(gazeIn));
    // The store is posted right after `gaze` (same worker turn); a worker without it (older build) gives none.
    const st = store ?? (await race(Promise.race([storeIn, new Promise<null>((r) => setTimeout(() => r(null), 2000))])));
    return { output: out, store: st };
  } finally { terminate(); }
}

export type GazePhase = 'idle' | 'running' | 'done' | 'error';
export interface GazeState { phase: GazePhase; progress: number; message: string; seeds: number[]; running?: number }

/** Gaze of one plan + config: seeds computed so far and their mean. */
export class GazeRun {
  readonly outputs = new Map<number, GazeOutput>();
  /**
   * Gaze sample stores per seed (§11.2), for tier-1 what-if re-gaze; capped at WHATIF_STORE_MB per open plan, the oldest
   * seed's store dropped first (a dropped seed is re-gazed by a headless re-run of the variant, labelled so).
   */
  readonly stores = new Map<number, ArrayBuffer>();
  private loaded: Plan | null | undefined;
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
          const { output: out, store } = await runGazeSeedWithStore(this.rawPlan, this.config, seed, this.env, (f) => this.set({ progress: f }), this.abort.signal, this.ports);
          this.outputs.set(seed, out);
          if (store) this.keepStore(seed, store);
          this.save(seed, out);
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

  private keepStore(seed: number, store: ArrayBuffer) {
    this.stores.set(seed, store);
    const cap = WHATIF_STORE_MB * 1048576;
    let total = [...this.stores.values()].reduce((s, b) => s + b.byteLength, 0);
    for (const k of [...this.stores.keys()]) { if (total <= cap || k === seed) continue; total -= this.stores.get(k)!.byteLength; this.stores.delete(k); }
    if (total > cap) this.stores.delete(seed); // a single store above the cap is not kept (re-gaze by re-run)
  }
  /** Megabytes of sample stores held for this plan. */
  storeMB(): number { return [...this.stores.values()].reduce((s, b) => s + b.byteLength, 0) / 1048576; }
  /** The loaded plan (element face areas); null when it does not load. */
  plan(): Plan | null {
    if (this.loaded === undefined) { const p = loadPlan(this.rawPlan); this.loaded = Array.isArray(p) ? null : p; }
    return this.loaded;
  }

  /** The mean over the computed seeds (one seed: itself); null before the first. */
  shown(): GazeOutput | null {
    const seeds = [...this.outputs.keys()].sort((a, b) => a - b);
    if (!seeds.length) return null;
    const key = seeds.join(',');
    if (this.mean?.key !== key) this.mean = { key, out: averageGaze(seeds.map((s) => this.outputs.get(s)!), this.plan() ?? undefined) };
    return this.mean.out;
  }

  cancel() { this.abort.abort(); this.queue = []; this.listeners.clear(); }
  /** Restored from an earlier session (UX loop 1, R3e): its seeds came back from IndexedDB, not a re-simulation. */
  restored = false;
  private savedKey(): string { const id = (this.rawPlan as { id?: string })?.id ?? ''; return `gaze|${id}|${JSON.stringify(this.config)}|${this.env.build_hash ?? ''}`; }
  private save(seed: number, out: GazeOutput) {
    const k = this.savedKey();
    void kvPut(`${k}|${seed}`, out).then(() => kvPut(`${k}|seeds`, [...this.outputs.keys()]));
  }
  /** Fill the finished seeds of an earlier session (same plan, config and build) without simulating. */
  async restoreSaved(): Promise<boolean> {
    const k = this.savedKey(), seeds = await kvGet<number[]>(`${k}|seeds`);
    if (!seeds?.length || this.outputs.size || this.state.phase === 'running') return false;
    for (const sd of seeds) { const o = await kvGet<GazeOutput>(`${k}|${sd}`); if (o) this.outputs.set(sd, o); }
    if (!this.outputs.size || (this.state.phase as string) === 'running') return false;
    this.restored = true; this.mean = null;
    this.set({ phase: 'done', progress: 1, message: 'restored', seeds: [...this.outputs.keys()].sort((a, b) => a - b) });
    return true;
  }
  /** Stop the running and queued seeds but keep the run (its finished seeds and listeners) usable (UX loop 1, R3a). */
  stop() {
    this.abort.abort(); this.abort = new AbortController(); this.queue = [];
    this.set({ phase: this.outputs.size ? 'done' : 'idle', running: undefined, progress: this.outputs.size ? 1 : 0, message: 'stopped' });
  }
}

const cache = new Map<string, GazeRun>();
/** One GazeRun per plan + config + build, kept across tab switches (module cache). */
export function gazeRunFor(rawPlan: unknown, config: PartialRunConfig, env: { build_hash?: string; engine?: string }): GazeRun {
  const id = (rawPlan as { id?: string })?.id ?? '';
  const key = `${id}|${JSON.stringify(config)}|${env.build_hash ?? ''}`;
  let r = cache.get(key);
  if (!r || r.state.phase === 'error') { r?.cancel(); r = new GazeRun(rawPlan, config, env); cache.set(key, r); void r.restoreSaved(); }
  return r;
}
/** Stop the gaze runs still computing (a new scene or Re-run); finished ones stay cached. */
export function cancelRunningGaze() { for (const [k, r] of cache) if (r.state.phase === 'running') { r.cancel(); cache.delete(k); } }
/** Drop every cached gaze run. */
export function clearGazeRuns() { for (const r of cache.values()) r.cancel(); cache.clear(); }

/** Register a gaze run with the job manager while it computes (UX loop 1, R3a): plain name, progress, ETA, Cancel. */
export function trackGaze(run: GazeRun, id: string, name: string, work: number) {
  if (run.state.phase === 'done' && !run.state.running) return;
  jobs.add({ id, kind: 'gaze', name, work: Math.max(1, work),
    progress: () => (run.state.phase === 'done' ? 1 : run.state.progress),
    phase: () => (run.state.phase === 'running' ? 'running' : run.state.phase === 'error' ? 'error' : run.state.message === 'stopped' ? 'cancelled' : run.state.phase === 'done' ? 'done' : 'queued'),
    cancel: () => run.stop() });
}
