// N-seed run set of one plan option (owner 2026-10-18: multi-seed by default, N = 5 as spec §13 P5): N headless runs in
// parallel worker lanes, then the design worker (geometry + per-seed located metrics), then the model, the findings and
// the summary.metrics run-set aggregate (spec §4: records differ only in seed, config.hash leaves it out, §2.6).
import { loadPlan, resolveConfig, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { pool, runHeadless, seedLanes, type HeadlessRun } from '../../ab/runHeadless';
import { aggregate, type RunSetSummary } from '../../runset/aggregate';
import { designInWorker } from './designWorker';
import { findings, type Finding } from './findings';
import { buildModel, presentPeak, type DesignModel } from './model';
import { buildFlowSet, ClockFlow, type FlowSet } from '../flow/model';
import type { TrajectoryStore } from '@behavior-sim/sim-core';

export const DEFAULT_SEEDS = 5;

export interface SeedSetState { phase: 'idle' | 'running' | 'analysing' | 'done' | 'error'; message: string; /** 0 … 1 over all seeds. */ progress: number; finished: number }

/** Seeds of a set: the scene seed and the next N − 1 integers. */
export const seedsFrom = (first: number, n: number) => Array.from({ length: Math.max(1, n) }, (_, i) => first + i);

export class SeedSet {
  readonly seeds: number[];
  runs: HeadlessRun[] = [];
  model: DesignModel | null = null;
  findings: Finding[] = [];
  summary: RunSetSummary | null = null;
  plan: Plan | null = null;
  /** P6 animated flow: directional flows, door crossings and ribbons over the N seeds (peak hour and whole day). */
  flow: FlowSet | null = null;
  /** Record the trajectory store of the first seed (A/B time-lapse and trails); its cumulative flows and store. */
  trajectoriesFirst = false;
  clockFlow: ClockFlow | null = null;
  store: TrajectoryStore | null = null;
  duration = 0;
  state: SeedSetState = { phase: 'idle', message: '', progress: 0, finished: 0 };
  private listeners = new Set<() => void>();
  private cancelled = false;

  constructor(readonly rawPlan: unknown, readonly config: PartialRunConfig, seeds: number[], private env?: { build_hash?: string; engine?: string }, readonly tag = 'set') {
    this.seeds = seeds;
  }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private set(s: Partial<SeedSetState>) { if (this.cancelled) return; this.state = { ...this.state, ...s }; for (const l of this.listeners) l(); }
  cancel() { this.cancelled = true; this.listeners.clear(); }

  async run(): Promise<this> {
    const p = loadPlan(this.rawPlan);
    if (Array.isArray(p)) { this.set({ phase: 'error', message: p.map((e) => `${e.code} ${e.message}`).join('; ') }); return this; }
    this.plan = p;
    const resolved = resolveConfig(this.config), duration = resolved.run.duration_s!;
    this.duration = duration;
    const t = new Map<number, number>();
    const tick = () => this.set({ progress: [...t.values()].reduce((s, x) => s + x, 0) / (duration * this.seeds.length) });
    this.set({ phase: 'running', message: `${this.seeds.length} seed${this.seeds.length > 1 ? 's' : ''}, headless`, progress: 0, finished: 0 });
    try {
      let finished = 0;
      this.runs = await pool(this.seeds.map((seed) => async () => {
        const r = await runHeadless(this.rawPlan, { ...this.config, run: { ...this.config.run!, seed } }, `${this.tag}-${seed}-${Date.now()}`, (ts) => { t.set(seed, ts); tick(); }, this.env, { trajectories: this.trajectoriesFirst && seed === this.seeds[0] });
        if (this.cancelled) throw new Error('cancelled');
        t.set(seed, duration); finished++; this.set({ finished, message: `seed ${finished}/${this.seeds.length} done` }); tick();
        return r;
      }), seedLanes());
      this.set({ phase: 'analysing', message: 'design metrics (routes, delays, encounters)…' });
      const d = await designInWorker(this.rawPlan, { ...this.config, run: { ...this.config.run!, seed: this.seeds[0] } }, this.runs.map((r) => ({ record: r.record, events: r.events })));
      if (this.cancelled) return this;
      const records = this.runs.map((r) => r.record);
      this.summary = aggregate(records);
      this.model = buildModel(p, resolved, d.static, d.runs, records, this.runs.map((r) => presentPeak(r.snapshots)));
      this.findings = findings(this.model);
      const withMv = this.runs.flatMap((r, i) => (r.movement ? [{ movement: r.movement, events: r.events, seed: this.seeds[i] }] : []));
      this.flow = withMv.length ? buildFlowSet(p, withMv, withMv.map((r) => r.seed)) : null;
      const r0 = this.runs[0];
      if (r0?.movement && r0.trajectories) { this.store = r0.trajectories; this.clockFlow = new ClockFlow(p, { movement: r0.movement, events: r0.events }, this.seeds[0], r0.trajectories, r0.levels); }
      this.set({ phase: 'done', message: `${this.seeds.length} seed${this.seeds.length > 1 ? 's' : ''} [${this.seeds.join(', ')}]`, progress: 1 });
    } catch (e) {
      if (!this.cancelled) this.set({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
    }
    return this;
  }
}
