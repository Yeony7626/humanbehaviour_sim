// N-seed run set of one plan option (owner 2026-10-18: multi-seed by default, N = 5 as spec §13 P5): N headless runs in
// parallel worker lanes, then the design worker (geometry + per-seed located metrics), then the model, the findings and
// the summary.metrics run-set aggregate (spec §4: records differ only in seed, config.hash leaves it out, §2.6).
// Owner decision 2026-10-20 ("show geometry answers instantly on plan load, and add a 1-seed quick-look mode with the
// 5-seed run continuing in the background"): a set fills three tiers in order —
//   geometry: the design worker with no runs (walk to core, egress, amenity walks) as soon as the run starts;
//   quick:    the first seed alone, analysed on its own (every panel, no ± yet); it IS seed 1 of the set, never re-run;
//   full:     the remaining seeds, then the N-seed model, which replaces the quick look.
// `model` / `findings` / `summary` / `flow` stay the FULL set's (the cache, the A/B compare and the exports read them);
// `shown()` gives the best tier in hand. A 1-seed set has no quick look (its one seed is the final set).
import { loadPlan, resolveConfig, type DesignRun, type DesignStatic, type PartialRunConfig, type Plan, type RunConfig } from '@behavior-sim/sim-core';
import { loadSeed, saveSeed, seedKeyPrefix, seedStoreAvailable } from '../../runset/cache';
import { createStageTracker, setStages } from '../../fidelity/stages';
import { pool, runHeadless, seedLanes, type HeadlessRun } from '../../ab/runHeadless';
import { aggregate, type RunSetSummary } from '../../runset/aggregate';
import { designInWorker } from './designWorker';
import { findings, type Finding } from './findings';
import { buildModel, presentPeak, refreshModel, type DesignModel } from './model';
import { buildFlowSet, ClockFlow, type FlowSet } from '../flow/model';
import type { Tier } from './stage';
import type { TrajectoryStore } from '@behavior-sim/sim-core';

export const DEFAULT_SEEDS = 5;

export interface SeedSetState { phase: 'idle' | 'running' | 'analysing' | 'done' | 'error'; message: string; /** 0 … 1 over all seeds. */ progress: number; finished: number }

/** Seeds of a set: the scene seed and the next N − 1 integers. */
export const seedsFrom = (first: number, n: number) => Array.from({ length: Math.max(1, n) }, (_, i) => first + i);

/** A tier's results: the model and its findings; the quick tier also its 1-seed aggregate and flows. */
export interface TierResult { model: DesignModel; findings: Finding[]; summary?: RunSetSummary | null; flow?: FlowSet | null; /** Stage k (seeds in): absent on the geometry tier. */ k?: number }
/** A published stage (fidelity dial, spec §5 stage rule): the first k seeds of the list, in seed-list order. */
export interface StageResult extends TierResult { k: number }

/**
 * How the quick-look seed is scheduled (A, measured 2026-10-20 in Chrome on ARCH540 A, see quicklook-handover.md):
 * 'parallel' (default) starts every seed at once, the quick-look seed in its own lane: the full set as early as before
 * (≈ 207 s), the quick look when seed 1 is in (≈ 201 s) — earlier only on a machine with fewer lanes than seeds;
 * 'alone' runs the first seed with the machine to itself, then the rest: quick look ≈ 181 s, full set ≈ 357 s. Seeds
 * already run in parallel, so a 1-seed run cannot take ~1/5 of the 5-seed time; one simulated day is the floor.
 */
export type QuickSchedule = 'alone' | 'parallel';

export class SeedSet {
  /** Schedule of the quick-look seed (`?quick=alone` in the app URL, or `__SeedSet.schedule` in the console before a run). */
  static schedule: QuickSchedule = 'parallel';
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
  /** Wall-clock start of the run (ms) and each seed's progress 0 … 1 (R2F2 progress card). */
  startedAt = 0;
  seedProgress = new Map<number, number>();
  /** Stress overlay id this set runs under (scenario/stress.ts), null = as set. Its config already carries it. */
  stress: string | null = null;
  /** Restored from the run-set cache (R2F8e). */
  restored = false;
  /** Geometry tier (plan routes, no simulation) and quick-look tier (the first seed alone). */
  geo: TierResult | null = null;
  quick: TierResult | null = null;
  /** The quick look is on for a set of two or more seeds. */
  readonly quickLook: boolean;
  /** Seconds from the start to each tier (measurements; console `__set.timings`). */
  timings: { geometry_s?: number; quick_s?: number; full_s?: number; quick_seed_s?: number } = {};
  /** Why the geometry tier failed (the later tiers compute the plan routes themselves then). */
  geoError: string | null = null;
  private listeners = new Set<() => void>();
  private cancelled = false;
  /** Cancellation is separate from the published result phase; completed stages remain readable. */
  get isCancelled(): boolean { return this.cancelled; }
  private abort = new AbortController();

  /** Lean set (robustness variants, owner decision 2026-10-20): no quick look, no flow recorder or flow set, and the
   *  per-seed headless runs are dropped once the model is built (the model keeps its DesignRuns). */
  readonly lean: boolean;

  constructor(readonly rawPlan: unknown, readonly config: PartialRunConfig, seeds: number[], private env?: { build_hash?: string; engine?: string }, readonly tag = 'set', opts: { lean?: boolean; metricsOnly?: boolean; lanes?: number; gate?: <T>(task: () => Promise<T>) => Promise<T> } = {}) {
    this.seeds = seeds;
    this.lean = !!opts.lean;
    this.metricsOnly = !!opts.metricsOnly;
    this.lanes = opts.lanes;
    this.gate = opts.gate;
    this.quickLook = seeds.length > 1 && !this.lean;
    this.stageKs = setStages(seeds.length);
  }
  /** Stage ks of this set (§5: {1, 3, 5, 10} ∩ [1, N], plus N). */
  readonly stageKs: number[];
  /** Published stages by k (fidelity dial, §11.6): every view reads the reached stages of a result for the unstable flag. */
  stageResults = new Map<number, StageResult>();
  /** Seeds read back from the per-seed store instead of re-run (§11.6 caching). */
  reused = new Set<number>();
  /** Seeds behind the numbers shown: 0 = geometry only (or nothing yet), else the stage k shown. */
  get stageK(): number { const t = this.tier; return t === 'full' ? this.seeds.length : t === 'quick' ? this.quick?.k ?? 1 : 0; }
  /** Worker lanes of this set (default seedLanes()). */
  readonly lanes?: number;
  /** Comparison evidence with normal progressive stages, without unused map recorders. Never enters the full-map cache. */
  readonly metricsOnly: boolean;
  /** A limiter shared with other sets (robustness check): every seed run waits for a slot, so the sets of all variants
   *  together never run more simulations at once than the limiter allows. */
  readonly gate?: <T>(task: () => Promise<T>) => Promise<T>;

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private set(s: Partial<SeedSetState>) { if (this.cancelled) return; this.state = { ...this.state, ...s }; for (const l of this.listeners) l(); }
  cancel() { this.cancelled = true; this.listeners.clear(); this.abort.abort(); }

  /** The best tier in hand: full, else the quick look, else the geometry. */
  get tier(): Tier { return this.state.phase === 'done' && this.model ? 'full' : this.quick ? 'quick' : this.geo ? 'geometry' : 'none'; }
  /** Results of the best tier in hand (null before the geometry arrives). */
  shown(): (TierResult & { tier: Tier }) | null {
    const t = this.tier;
    if (t === 'full') return { tier: t, model: this.model!, findings: this.findings, summary: this.summary, flow: this.flow };
    if (t === 'quick') return { tier: t, ...this.quick! };
    if (t === 'geometry') return { tier: t, ...this.geo! };
    return null;
  }
  /** Progress 0 … 1 of the quick-look seed (the first seed). */
  quickProgress(): number { return this.seedProgress.get(this.seeds[0]) ?? 0; }

  /** Fill the set from a cached result (R2F8e): model, findings, summary and flow set; no per-seed runs. */
  restore(c: { model: DesignModel; findings: Finding[]; summary: RunSetSummary; flow: FlowSet | null; duration: number }) {
    const p = loadPlan(this.rawPlan);
    if (Array.isArray(p)) return;
    // Findings are re-derived from the restored model, so their wording follows this build (R4-FIX2).
    // The model's registry and worst element follow this build too (R5-FIX1, R5-FIX9).
    this.plan = p; this.model = refreshModel({ ...c.model, plan: p }); this.findings = findings(this.model); this.summary = c.summary; this.flow = c.flow; this.duration = c.duration;
    this.restored = true;
    this.set({ phase: 'done', message: `${this.seeds.length} seed${this.seeds.length > 1 ? 's' : ''} [${this.seeds.join(', ')}] · restored from cache`, progress: 1, finished: this.seeds.length });
  }

  /** Geometry tier only (no simulation): the plan routes in the design worker. Resolves with the static metrics. */
  private geometry(p: Plan, resolved: RunConfig): Promise<DesignStatic | null> {
    return designInWorker(this.rawPlan, this.seedConfig(this.seeds[0]), [], { signal: this.abort.signal }).then((d) => {
      if (this.cancelled || !d.static) return d.static;
      // A run set restored from the cache meanwhile keeps its full tier; the geometry is still kept for the record.
      const model = buildModel(p, resolved, d.static, [], []);
      this.geo = { model, findings: findings(model) };
      this.timings.geometry_s = (Date.now() - this.startedAt) / 1000;
      this.set({});
      return d.static;
    }, (e) => { if (!this.cancelled) this.geoError = e instanceof Error ? e.message : String(e); return null; });
  }

  private seedConfig(seed: number): PartialRunConfig { return { ...this.config, run: { ...this.config.run!, seed } }; }

  async run(): Promise<this> {
    const p = loadPlan(this.rawPlan);
    if (Array.isArray(p)) { this.set({ phase: 'error', message: p.map((e) => `${e.code} ${e.message}`).join('; ') }); return this; }
    this.plan = p;
    const resolved = resolveConfig(this.config), duration = resolved.run.duration_s!;
    this.duration = duration;
    const t = new Map<number, number>();
    this.startedAt = Date.now(); this.seedProgress = new Map(this.seeds.map((x) => [x, 0]));
    const tick = () => { for (const [k, v] of t) this.seedProgress.set(k, Math.min(1, v / duration)); this.set({ progress: [...t.values()].reduce((s, x) => s + x, 0) / (duration * this.seeds.length) }); };
    const n = this.seeds.length, plural = n > 1 ? 's' : '';
    this.set({ phase: 'running', message: this.quickLook ? `quick look: seed ${this.seeds[0]} (1 day), then ${n - 1} more` : `${n} seed${plural}, headless`, progress: 0, finished: 0 });
    // Geometry first (instant answers), in its own worker beside the simulations.
    // A lean set (robustness variant) has no geometry tier: its final design call computes the plan routes once.
    const geoP = this.lean ? Promise.resolve(null) : this.geometry(p, resolved);
    // Per-seed store (fidelity dial, §11.6): a seed already simulated on this plan, config and build is read back, not
    // re-run. Lean sets never read or write it (their runs carry no flows or accumulators). No IndexedDB → no await.
    const prefix = !this.lean && !this.metricsOnly && seedStoreAvailable() ? seedKeyPrefix(this.rawPlan, this.config, this.env?.build_hash ?? '') : '';
    // Stages (§5 stage rule): stage k is published when all of seeds[0..k−1] are in, whatever order they finish in; its
    // model is built from exactly those k seeds in seed-list order. Stage 1 is the quick look, the last stage the set.
    const tracker = createStageTracker(this.seeds, this.stageKs);
    const bySeed = new Map<number, HeadlessRun>(), designed = new Map<number, DesignRun>();
    let stat: DesignStatic | null = null, firstFlowDone = false;
    const pack = (r: HeadlessRun) => ({ record: r.record, events: r.events, held: r.held });
    const flowOf = (runs: HeadlessRun[], seeds: number[]) => {
      const withMv = runs.flatMap((r, i) => (r.movement ? [{ movement: r.movement, events: r.events, seed: seeds[i] }] : []));
      return withMv.length ? buildFlowSet(p, withMv, withMv.map((r) => r.seed)) : null;
    };
    const firstFlow = (r0: HeadlessRun | undefined) => {
      if (firstFlowDone || this.lean || this.metricsOnly) return;
      firstFlowDone = true;
      if (r0?.movement && r0.trajectories) { this.store = r0.trajectories; this.clockFlow = new ClockFlow(p, { movement: r0.movement, events: r0.events }, this.seeds[0], r0.trajectories, r0.levels); }
    };
    const publish = async (k: number) => {
      if (this.cancelled) return;
      const final = k === n;
      // A set without a quick look (lean, or one seed) shows only its last stage, as before the dial.
      if (!final && !this.quickLook) return;
      const ks = this.seeds.slice(0, k), todo = ks.filter((s) => !designed.has(s)), more = n - k;
      this.set(final ? { phase: 'analysing', message: 'design metrics (routes, delays, encounters)…' } : { message: k === 1 ? `quick look: analysing seed ${ks[0]} · ${more} more seed${more > 1 ? 's' : ''} running` : `${k} of ${n} days in: analysing · ${more} more running` });
      const st = stat ?? (await geoP);
      if (todo.length) {
        const d = await designInWorker(this.rawPlan, this.seedConfig(this.seeds[0]), todo.map((s) => pack(bySeed.get(s)!)), { withStatic: !st, signal: this.abort.signal });
        if (this.cancelled) return;
        stat = st ?? d.static!;
        todo.forEach((s, i) => designed.set(s, d.runs[i]));
      } else stat = st;
      const runs = ks.map((s) => bySeed.get(s)!), records = runs.map((r) => r.record);
      const model = buildModel(p, resolved, stat!, ks.map((s) => designed.get(s)!), records, runs.map((r) => presentPeak(r.snapshots)));
      const res: StageResult = { k, model, findings: findings(model), summary: aggregate(records), flow: this.lean || this.metricsOnly ? null : flowOf(runs, ks) };
      firstFlow(runs[0]);
      if (!this.lean) this.stageResults.set(k, res);
      if (final) {
        this.runs = this.lean ? [] : runs;
        this.summary = res.summary!; this.model = model; this.findings = res.findings; this.flow = res.flow ?? null;
        this.timings.full_s = (Date.now() - this.startedAt) / 1000;
        this.set({ phase: 'done', message: `${n} seed${plural} [${this.seeds.join(', ')}]${this.reused.size ? ` · ${this.reused.size} reused from earlier runs` : ''}`, progress: 1 });
      } else {
        this.runs = runs;
        this.quick = res;
        if (k === 1) this.timings.quick_s = (Date.now() - this.startedAt) / 1000;
        this.set({ message: `${k === 1 ? 'quick look ready' : `${k} of ${n} days ready`} · ${more} more seed${more > 1 ? 's' : ''} running` });
      }
    };
    let chain: Promise<void> = Promise.resolve();
    const arrived = (seed: number, r: HeadlessRun) => {
      bySeed.set(seed, r);
      if (seed === this.seeds[0]) this.timings.quick_seed_s = (Date.now() - this.startedAt) / 1000;
      for (const k of tracker.add(seed)) { chain = chain.then(() => publish(k)); chain.catch(() => { /* awaited below */ }); }
    };
    let finished = 0;
    const runOne = async (seed: number) => {
      const hit = prefix ? await loadSeed(prefix, seed) : null;
      if (this.cancelled) throw new Error('cancelled');
      if (hit) { this.reused.add(seed); t.set(seed, duration); finished++; this.set({ finished }); tick(); arrived(seed, hit); return hit; }
      const go = () => runHeadless(this.rawPlan, this.seedConfig(seed), `${this.tag}-${seed}-${Date.now()}`, (ts) => { t.set(seed, ts); tick(); }, this.env, { trajectories: !this.lean && !this.metricsOnly && this.trajectoriesFirst && seed === this.seeds[0], signal: this.abort.signal, ...(this.lean || this.metricsOnly ? { flow: false, acc: false } : {}) });
      const r = await (this.gate ? this.gate(go) : go());
      if (this.cancelled) throw new Error('cancelled');
      if (prefix) void saveSeed(prefix, seed, r);
      t.set(seed, duration); finished++; this.set({ finished }); tick();
      arrived(seed, r);
      return r;
    };
    try {
      let all: Promise<unknown>;
      if (this.quickLook) {
        const lanes = this.lanes ?? seedLanes(), parallel = SeedSet.schedule === 'parallel' && lanes > 1;
        const first = runOne(this.seeds[0]);
        const others = () => pool(this.seeds.slice(1).map((seed) => () => runOne(seed)), Math.max(1, lanes - (parallel ? 1 : 0)));
        // 'parallel': every seed starts now; 'alone': the others start when the quick-look seed is done.
        const rest = parallel ? others() : first.then(others);
        all = Promise.all([first, rest]);
      } else {
        all = pool(this.seeds.map((seed) => () => runOne(seed)), this.lanes ?? seedLanes());
      }
      all.catch(() => { /* awaited below */ });
      await all;
      if (this.cancelled) return this;
      await chain;
    } catch (e) {
      if (!this.cancelled) { this.set({ phase: 'error', message: e instanceof Error ? e.message : String(e) }); this.abort.abort(); }
    }
    return this;
  }
}
