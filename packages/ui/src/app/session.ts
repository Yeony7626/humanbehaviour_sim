// One run in the app: worker + client + replay (spec §3) and everything the layers and charts read. The first pass
// (analysis pass) steps the worker from 0 to the end in chunks, with frames on: it collects the event log, observer
// snapshots, hourly accumulator copies, a people-by-activity series and the run record. After it the replay scrubs and
// plays the run; worker re-simulation after a seek (§3.2) re-sends events and snapshots, which are ignored here.
import { loadPlan, resolveConfig, type CountLineOutput, type EventRecord, type FromWorker, type LevelMeta, type MovementRecord, type PartialRunConfig, type Plan, type RunConfig, type RunRecord, type TrajectoryStore } from '@behavior-sim/sim-core';
import { createClient, type Client, type ClientPort } from '../worker/workerClient';
import { registerContext } from '../view/residentialContext';
import { createReplay, type Replay } from '../replay/Replay';
import { loadRecording, saveRecording, recordingKey, RECORDING_LIMIT } from './recordingCache';

export type ReadyMsg = Extract<FromWorker, { type: 'ready' }>;
/** Worker `snapshot` message (spec §3; `queues` / `visiting` / `chatting` optional). */
export type SnapshotMsg = Extract<FromWorker, { type: 'snapshot' }>;

/** Copy of the cumulative accumulators at t (per `${which}:${levelId}`, walk-grid cells). */
export interface AccSample { t_s: number; buffers: Record<string, Float32Array> }
/** People on the floor by actor state (§3.1 codes 0–7) at t. */
export interface StatePoint { t_s: number; byState: number[] }

export interface SessionState {
  phase: 'idle' | 'running' | 'done' | 'error';
  message: string;
  /** Sim time reached by the analysis pass. */
  t_s: number;
}

export const ACC_KINDS = ['dwell', 'flow', 'density'] as const;
const CHUNK_STEPS = 3000; // 300 s of sim per step request at dt 0.1
const SERIES_EVERY_S = 30;
const ACC_EVERY_S = 3600;

export interface SessionOpts { port: ClientPort; runId: string; onTerminate?: () => void; env?: { build_hash?: string; engine?: string }; cacheRecording?: boolean }

export class RunSession {
  readonly client: Client;
  readonly replay: Replay;
  plan!: Plan;
  rawPlan: unknown;
  config!: PartialRunConfig;
  resolved!: RunConfig;
  ready!: ReadyMsg;
  events: EventRecord[] = [];
  snapshots: SnapshotMsg[] = [];
  acc: AccSample[] = [];
  series: StatePoint[] = [];
  record: RunRecord | null = null;
  /** Restore verifies evidence before any local archive can be replaced. */
  persistReplayEvidence = true;
  /** P6 animated flow: directional flow grid + trips, and the 1 s trajectory store of this (replay) run. */
  movement: MovementRecord | null = null;
  trajectories: TrajectoryStore | null = null;
  /** Counting lines of this (replay) run (spec §3 `done.count_lines`, §11; owner 2026-10-22, D1–D10, step 1). */
  countLines: CountLineOutput | null = null;
  state: SessionState = { phase: 'idle', message: '', t_s: 0 };
  private listeners = new Set<() => void>();
  private analysing = false;
  private lastSeries = -Infinity;
  private opts: SessionOpts;
  private recordedChunks: Float32Array[] = [];
  private recordedBytes = 0;
  private disposed = false;
  restoredRecording = false;

  constructor(opts: SessionOpts) {
    this.opts = opts;
    this.client = createClient(opts.port, opts.runId);
    this.replay = createReplay(this.client); // before init, so it sees `ready`
    this.client.on((m) => this.onMessage(m));
  }

  get levels(): LevelMeta[] { return this.ready?.levels ?? []; }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }
  private set(s: Partial<SessionState>) { this.state = { ...this.state, ...s }; this.emit(); }

  private onMessage(m: FromWorker) {
    if (!this.analysing) return;
    switch (m.type) {
      case 'events': this.events.push(...m.records); break;
      case 'snapshot': this.snapshots.push(m); break;
      case 'frames': {
        if (this.opts.cacheRecording && this.recordedBytes <= RECORDING_LIMIT) {
          this.recordedBytes += m.buffer.byteLength;
          if (this.recordedBytes <= RECORDING_LIMIT) this.recordedChunks.push(m.buffer);
          else this.recordedChunks = [];
        }
        const stride = m.buffer.length / m.count;
        for (let i = 0; i < m.count; i++) {
          const o = i * stride, t = m.buffer[o];
          if (t - this.lastSeries < SERIES_EVERY_S - 1e-6) continue;
          this.lastSeries = t;
          const byState = new Array(9).fill(0);
          for (let k = o + 2; k < o + stride; k += 6) byState[m.buffer[k + 5]]++;
          byState[0] = 0;
          this.series.push({ t_s: t, byState });
        }
        break;
      }
      default: return;
    }
  }

  private async sampleAcc(): Promise<void> {
    const p = this.client.waitFor('accumulators');
    this.client.send({ type: 'snapshot', which: [...ACC_KINDS] });
    const m = await p;
    this.acc.push({ t_s: m.t_s, buffers: m.buffers });
  }

  /** Load a plan and run the analysis pass to the end. Resolves with the run record. */
  async run(rawPlan: unknown, config: PartialRunConfig): Promise<RunRecord> {
    const plan = loadPlan(rawPlan);
    if (Array.isArray(plan)) { this.set({ phase: 'error', message: plan.map((e) => `${e.code} ${e.message}`).join('; ') }); throw new Error(this.state.message); }
    this.plan = plan as Plan; this.rawPlan = rawPlan; this.config = config; this.resolved = resolveConfig(config);
    registerContext(rawPlan); // spec §11.8 W11: residential context drawn in every view (drawing only)
    this.events = []; this.snapshots = []; this.acc = []; this.series = []; this.record = null; this.lastSeries = -Infinity; this.movement = null; this.trajectories = null; this.countLines = null;
    this.recordedChunks = []; this.recordedBytes = 0; this.restoredRecording = false;
    this.set({ phase: 'running', message: 'loading plan…', t_s: 0 });
    try {
      const key = this.opts.cacheRecording ? recordingKey(rawPlan, config, this.opts.env?.build_hash ?? 'dev', this.opts.env?.engine ?? 'browser') : '';
      if (key) {
        const saved = await loadRecording(key, this.resolved.run.dt_s * this.resolved.run.record_every_steps);
        if (this.disposed) throw new Error('Run closed');
        if (saved) {
          this.ready = { ...saved.ready, runId: this.client.runId };
          this.events = saved.events; this.snapshots = saved.snapshots; this.acc = saved.acc; this.series = saved.series;
          this.record = saved.record; this.movement = saved.movement; this.trajectories = saved.trajectories; this.countLines = saved.countLines;
          this.replay.restoreRecording(this.ready, saved.chunks); this.restoredRecording = true;
          this.set({ phase: 'done', message: 'Loaded saved recording', t_s: this.ready.duration_s });
          return this.record!;
        }
      }
      this.ready = await this.client.init(rawPlan, config, this.opts.env, { trajectories: true });
      this.analysing = true;
      this.replay.follow(true);
      const started = new Date().toISOString();
      let nextAcc = ACC_EVERY_S, record: RunRecord | null = null;
      const offDone = this.client.on((m) => { if (m.type === 'done') { record = m.runRecord; if (m.movement) this.movement = m.movement; if (m.trajectories) this.trajectories = m.trajectories; if (m.count_lines) this.countLines = m.count_lines; } });
      while (!record) {
        const got = new Promise<void>((resolve, reject) => {
          const off = this.client.on((m) => {
            if (m.type === 'frames' || m.type === 'done') { off(); resolve(); }
            if (m.type === 'error') { off(); reject(new Error(`${m.code}: ${m.message}`)); }
          });
        });
        this.client.step(CHUNK_STEPS);
        await got;
        const t = this.replay.ring().t1_s;
        if (Number.isFinite(t)) this.set({ t_s: t, message: `simulating ${clock(this.resolved, t)}` });
        if (!record && t >= nextAcc) { await this.sampleAcc(); nextAcc += ACC_EVERY_S; }
      }
      offDone();
      await this.sampleAcc(); // whole run
      await new Promise((r) => setTimeout(r, 0)); // let trailing snapshot / events messages land
      this.analysing = false;
      this.replay.follow(false);
      this.record = { ...(record as RunRecord), started_at: started, finished_at: new Date().toISOString() };
      if (key && this.recordedChunks.length && !this.disposed) {
        this.set({ message: 'Saving this day for next time…' });
        await saveRecording({ key, ready: this.ready, chunks: this.recordedChunks, events: this.events, snapshots: this.snapshots, acc: this.acc, series: this.series, record: this.record, movement: this.movement, trajectories: this.trajectories, countLines: this.countLines });
        this.recordedChunks = [];
      }
      this.set({ phase: 'done', message: 'done' });
      if(this.persistReplayEvidence&&this.plan.vertical_links.some(link=>link.type==='ramp')&&typeof indexedDB!=='undefined') {
        try { const {captureReplayArtifact,saveReplayArtifact}=await import('../export/replayArtifact');await saveReplayArtifact(captureReplayArtifact(this)); }
        catch(error) { this.record.warnings.push('Replay evidence could not be saved locally: '+String(error)); }
      }
      return this.record;
    } catch (e) {
      this.analysing = false;
      this.set({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  }

  dispose() { this.disposed = true; this.recordedChunks = []; this.replay.dispose(); this.listeners.clear(); this.opts.onTerminate?.(); }
}

/** Clock time of sim time t (window start + t), "HH:MM". */
export function clock(c: RunConfig, t_s: number): string {
  const s = c.scenario.window.start_s + t_s, h = Math.floor(s / 3600) % 24, m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Latest snapshot at or before t. */
export function snapshotAt(snaps: readonly SnapshotMsg[], t: number): SnapshotMsg | undefined {
  let best: SnapshotMsg | undefined;
  for (const s of snaps) if (s.t_s <= t + 1e-9) best = s; else break;
  return best;
}

/** Browser transport: a dedicated module Worker running the sim adapter. */
export function browserSession(runId: string, env?: SessionOpts['env'], cacheRecording = false): RunSession {
  const w = new Worker(new URL('../worker/simWorker.entry.ts', import.meta.url), { type: 'module' });
  return new RunSession({
    runId, env, cacheRecording,
    port: { post: (msg) => w.postMessage(msg), onMessage: (cb) => w.addEventListener('message', (e) => cb(e.data)) },
    onTerminate: () => w.terminate(),
  });
}
