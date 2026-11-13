// Results-workspace runs are isolated from the autosaved What-if draft.
import { configHash, hashOf, populationHash, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { SeedSet } from '../design/seedSet';
import { appliedFile } from '../../whatif/model';
import { pairingLevel, weakestPairing, type PairingLevel } from '../../whatif/pairing';
import { compareDiagnoses, type VariantComparison } from './variantCards';
import type { DesignModel } from '../design/model';
import type { MovePreview } from './movePreview';
import { jobs } from '../jobs';
import { instability, type Instability } from '../../fidelity/wording';
import { matchesRunConfigHash } from '../workspace/evidenceContext';
import { cacheKey, loadCached, saveCached } from '../../runset/cache';
import { cacheSnapshot, matchingSavedSet, PERSISTENCE_MESSAGES, readDecision, retentionKey, writeDecision,
  type PersistenceStatus, type SavedDecision, type SavedStudy } from './studyRetention';

export type DecisionContext = { findingId?: string; roomIds?: readonly string[] };
export type RetainedDecision = DecisionContext & ({ kind: 'base'; comparedKey?: string } | { kind: 'study'; key: string; name: string });

export interface StudyRun {
  key: string; name: string; plan: Plan; set: SeedSet; cancelled: boolean;
  pairing: PairingLevel | null; merged: Record<string, string>;
  comparison?: { base: DesignModel; proposed: DesignModel; value: VariantComparison };
  history: Map<number, VariantComparison>; unstable: Map<string, Instability>;
}
type Environment = { build_hash?: string; engine?: string };
type Factory = (raw: unknown, base: SeedSet, env: Environment) => SeedSet;
const makeSet: Factory = (raw, base, env) => new SeedSet(raw, base.config, [...base.seeds], env, 'study', { metricsOnly: true, lanes: 2 });

/** One immutable base/configuration scope. Different drawings can never inherit each other's result. */
export class StudyComparisons {
  readonly runs = new Map<string, StudyRun>();
  private decision: RetainedDecision | null = null;
  private listeners = new Set<() => void>();
  private unsubs = new Map<string, () => void>();
  private offBase?: () => void;
  private revision = 0;
  private disposed = false;
  private pendingRestore?: { saved: SavedDecision; option?: SavedStudy };
  persistenceStatus: PersistenceStatus = 'idle';
  readonly storageKey: string | null;
  get persistenceMessage() { return PERSISTENCE_MESSAGES[this.persistenceStatus]; }
  get restoreReady() { return this.persistenceStatus !== 'loading'; }
  constructor(readonly base: SeedSet, readonly env: Environment = {}, private factory: Factory = makeSet) {
    this.storageKey = retentionKey(base, env.build_hash);
    this.offBase = base.onChange(() => {
      this.finishRestore();
      for (const r of this.runs.values()) this.captureStages(r);
      this.emit();
    });
    void this.restoreDecision();
  }
  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const cb of this.listeners) cb(); }
  get retained(): Readonly<RetainedDecision> | null { return this.decision; }
  get retainedRun() { return this.decision?.kind === 'study' ? this.runs.get(this.decision.key) : undefined; }
  /** Browsing and testing never change this explicit decision. */
  keepOriginal(context: DecisionContext = {}, comparedRun?: StudyRun) {
    if (!this.restoreReady) return;
    this.decision = { kind: 'base', ...structuredClone(context), ...(comparedRun && this.canKeep(comparedRun) ? { comparedKey: comparedRun.key } : {}) };
    this.persistDecision(comparedRun && this.canKeep(comparedRun) ? comparedRun : undefined);
    this.emit();
  }
  canKeep(run: StudyRun): boolean {
    if (this.runs.get(run.key) !== run || run.cancelled || run.set.isCancelled || run.set.state.phase !== 'done' || hashOf(run.plan) !== run.key) return false;
    const base = this.base.shown()?.model, proposed = run.set.shown()?.model;
    if (!base?.n || !proposed?.n || !this.base.plan || hashOf(base.plan) !== hashOf(this.base.plan) || hashOf(proposed.plan) !== run.key) return false;
    if (configHash(base.config) !== configHash(proposed.config) || configHash(base.config) !== configHash(resolveConfig(this.base.config))
      || configHash(proposed.config) !== configHash(resolveConfig(run.set.config))) return false;
    for (const [model, set] of [[base, this.base], [proposed, run.set]] as const) {
      if (model.records.length !== model.n || new Set(model.records.map(r => r.seed)).size !== model.n
        || model.records.some(r => r.plan.hash !== hashOf(model.plan) || !matchesRunConfigHash(r.config.hash, model.config) || !set.seeds.includes(r.seed))) return false;
    }
    const records = new Map(base.records.map(r => [r.seed, r]));
    return new Set([...base.records, ...proposed.records].map(r => r.build_hash)).size === 1
      && proposed.records.every(r => records.has(r.seed));
  }
  keep(run: StudyRun, context: DecisionContext = {}): boolean {
    if (!this.restoreReady || !this.canKeep(run)) return false;
    this.decision = { kind: 'study', key: run.key, name: run.name, ...structuredClone(context) };
    this.persistDecision(run);
    this.emit();
    return true;
  }
  get(plan: Plan | null | undefined) { return plan ? this.runs.get(hashOf(plan)) : undefined; }
  private persistDecision(run?: StudyRun) {
    const revision = ++this.revision;
    this.pendingRestore = undefined;
    const scope = this.storageKey, build = this.env.build_hash;
    if (!scope || !build || !this.decision) { this.persistenceStatus = 'unavailable'; return; }
    const baseKey = cacheKey(this.base.rawPlan, this.base.config, this.base.seeds, build);
    const base = cacheSnapshot(this.base, baseKey);
    const optionKey = run ? `review-option:v1:${cacheKey(run.set.rawPlan, run.set.config, run.set.seeds, build)}` : undefined;
    const option = run && optionKey ? cacheSnapshot(run.set, optionKey) : undefined;
    const saved: SavedDecision = { version: 1, scope, state: 'saving', decision: structuredClone(this.decision),
      ...(run && optionKey ? { option: { key: run.key, cache: optionKey, name: run.name, merged: structuredClone(run.merged) } } : {}) };
    // Invalidate any older saved choice synchronously, before the asynchronous evidence write.
    // An immediate reload now explains the interrupted save instead of displaying an older decision.
    if (!writeDecision(scope, saved)) { this.persistenceStatus = 'unavailable'; return; }
    if (!base || !matchingSavedSet(base, this.base, build, baseKey)
      || (run && (!option || !matchingSavedSet(option, run.set, build, optionKey!)))) {
      this.persistenceStatus = 'invalid'; return;
    }
    this.persistenceStatus = 'saving';
    const optionValue: SavedStudy | undefined = run && option ? { ...option, rawPlan: run.set.rawPlan, stages: [...run.set.stageResults.values()] } : undefined;
    void Promise.all([saveCached(base), ...(optionValue ? [saveCached(optionValue)] : [])]).then(results => {
      if (this.disposed || revision !== this.revision) return;
      this.persistenceStatus = results.every(Boolean) && writeDecision(scope, { ...saved, state: 'saved' }) ? 'saved' : 'unavailable';
      this.emit();
    }).catch(() => {
      if (this.disposed || revision !== this.revision) return;
      this.persistenceStatus = 'unavailable'; this.emit();
    });
  }
  private async restoreDecision() {
    if (!this.storageKey || !this.env.build_hash) { this.persistenceStatus = 'unavailable'; return; }
    const result = readDecision(this.storageKey);
    this.persistenceStatus = result.status;
    if (!result.value) return;
    const revision = this.revision, saved = result.value;
    try {
      const baseKey = cacheKey(this.base.rawPlan, this.base.config, this.base.seeds, this.env.build_hash);
      const [base, option] = await Promise.all([loadCached(baseKey), saved.option ? loadCached(saved.option.cache) : Promise.resolve(null)]);
      if (this.disposed || revision !== this.revision) return;
      if (!matchingSavedSet(base, this.base, this.env.build_hash, baseKey) || (saved.option && !option)) throw new Error('Missing evidence');
      this.pendingRestore = { saved, ...(option ? { option: option as SavedStudy } : {}) };
      this.finishRestore(); this.emit();
    } catch {
      if (this.disposed || revision !== this.revision) return;
      this.persistenceStatus = 'invalid'; this.emit();
    }
  }
  private finishRestore() {
    const pending = this.pendingRestore;
    if (!pending || this.disposed) return;
    if (this.base.state.phase !== 'done') {
      if (this.base.state.phase === 'error' || this.base.isCancelled) { this.pendingRestore = undefined; this.persistenceStatus = 'invalid'; }
      return;
    }
    this.pendingRestore = undefined;
    let addedKey: string | undefined;
    try {
      const { saved, option } = pending, build = this.env.build_hash!;
      const baseKey = cacheKey(this.base.rawPlan, this.base.config, this.base.seeds, build);
      if (!matchingSavedSet(cacheSnapshot(this.base, baseKey), this.base, build, baseKey)) throw new Error('Base mismatch');
      if (saved.option) {
        if (!option?.rawPlan) throw new Error('Missing plan');
        const set = makeSet(option.rawPlan, this.base, this.env);
        const key = `review-option:v1:${cacheKey(set.rawPlan, set.config, set.seeds, build)}`;
        if (key !== saved.option.cache || !matchingSavedSet(option, set, build, key) || hashOf(option.model.plan) !== saved.option.key) throw new Error('Option mismatch');
        set.restore(option);
        if (!set.plan || hashOf(set.plan) !== saved.option.key) throw new Error('Drawing mismatch');
        // Retain the reached stages so direction-flip warnings survive the same reload as the choice.
        for (const stage of option.stages ?? []) {
          const stageSet = new SeedSet(set.rawPlan, set.config, set.seeds.slice(0, stage.k));
          if (!stage.summary || !matchingSavedSet({ ...option, ...stage, summary: stage.summary }, stageSet, build, key)) throw new Error('Stage mismatch');
          set.stageResults.set(stage.k, stage);
        }
        const pairing = weakestPairing(this.base.seeds.map(seed => {
          const config = resolveConfig({ ...this.base.config, run: { ...this.base.config.run, seed } });
          return pairingLevel(populationHash(this.base.plan!, config), populationHash(set.plan!, config));
        }));
        const run: StudyRun = { key: saved.option.key, name: saved.option.name, plan: set.plan, set, cancelled: false,
          merged: saved.option.merged, pairing, history: new Map(), unstable: new Map() };
        // A newly tested option is never overwritten by an asynchronous restoration.
        if (this.runs.has(run.key)) throw new Error('Option already open');
        this.runs.set(run.key, run); addedKey = run.key;
        if (!this.canKeep(run)) throw new Error('Unmatched comparison');
        this.captureStages(run);
      }
      this.decision = saved.decision; this.persistenceStatus = 'saved';
    } catch {
      if (addedKey) this.runs.delete(addedKey);
      this.persistenceStatus = 'invalid';
    }
  }
  get active() { return [...this.runs.values()].find(r => !r.cancelled && !['done', 'error'].includes(r.set.state.phase)); }
  run(preview: MovePreview, name: string): StudyRun | null {
    if (!preview.plan || !preview.variant?.edits.length || !this.base.plan || !this.base.stageK) return null;
    const key = hashOf(preview.plan), old = this.runs.get(key);
    if (old && !old.cancelled && old.set.state.phase !== 'error') return old;
    if (this.active) return null;
    const plan = structuredClone(preview.plan), variant = structuredClone(preview.variant);
    const stated = appliedFile(this.base.rawPlan, variant, plan);
    const set = this.factory(stated, this.base, this.env);
    const merged: Record<string, string> = {};
    for (const e of variant.edits) if (e.op === 'merge' && e.kind === 'room' && e.ids) merged[e.ids[1]] = e.ids[0];
    const pairing = weakestPairing(this.base.seeds.map(seed => {
      const config = resolveConfig({ ...this.base.config, run: { ...this.base.config.run, seed } });
      return pairingLevel(populationHash(this.base.plan!, config), populationHash(plan, config));
    }));
    const run: StudyRun = { key, name, plan, set, merged, pairing, cancelled: false, history:new Map(), unstable:new Map() };
    this.unsubs.get(key)?.();
    this.runs.set(key, run);
    this.offBase ??= this.base.onChange(() => { for (const r of this.runs.values()) this.captureStages(r); this.emit(); });
    this.unsubs.set(key, set.onChange(() => { this.captureStages(run); this.emit(); }));
    const people = this.base.plan.targets.filter(t => t.type === 'desk').length || 20;
    jobs.add({ id: `study-${key}`, kind: 'whatif', name: `Compare ${name}`, work: people * (resolveConfig(this.base.config).run.duration_s ?? 43200) * set.seeds.length,
      progress: () => set.state.progress,
      phase: () => run.cancelled ? 'cancelled' : set.state.phase === 'done' ? 'done' : set.state.phase === 'error' ? 'error' : 'running',
      cancel: () => this.cancel(run), stage: () => `${set.state.finished} of ${set.seeds.length} days finished` });
    void set.run().catch(e => { set.state = { ...set.state, phase: 'error', message: e instanceof Error ? e.message : String(e) }; this.emit(); });
    this.emit();
    return run;
  }
  cancel(run: StudyRun) { run.cancelled = true; run.set.cancel(); this.emit(); }
  private captureStages(run: StudyRun) {
    const base = this.base.shown();
    if (!base || !this.base.stageK) return;
    // Capture every published stage, even while the results screen is unmounted.
    for (const [k, stage] of run.set.stageResults) if (!run.history.has(k) && this.base.stageK >= k) {
      run.history.set(k, compareDiagnoses({model:base.model,name:'Existing arrangement'}, {model:stage.model,name:run.name},run.merged));
    }
    const ks = [...run.history.keys()].sort((a,b) => a-b);
    const ids = new Set([...run.history.values()].flatMap(c => [...c.statuses.keys()]));
    for (const id of ids) run.unstable.set(id, instability(ks.flatMap(k => {
      const c=run.history.get(k)!.statuses.get(id); return c ? [{k,card:c}] : [];
    })));
  }
  compare(run: StudyRun | undefined): VariantComparison | null {
    const base = this.base.shown(), proposed = run?.set.shown();
    if (!run || !base || !proposed || !this.base.stageK || !run.set.stageK) return null;
    this.captureStages(run);
    if (run.comparison?.base === base.model && run.comparison.proposed === proposed.model) return run.comparison.value;
    const value = compareDiagnoses({ model: base.model, name: 'Existing arrangement' }, { model: proposed.model, name: run.name }, run.merged);
    run.comparison = { base: base.model, proposed: proposed.model, value };
    return value;
  }
  dispose() { this.disposed = true; ++this.revision; for (const r of this.runs.values()) if (!['done', 'error'].includes(r.set.state.phase)) { r.cancelled = true; r.set.cancel(); } for (const off of this.unsubs.values()) off(); this.offBase?.(); this.offBase=undefined; this.listeners.clear(); }
}

export function studyRunLabel(run: StudyRun): string {
  const k = run.set.stageK, target = run.set.seeds.length;
  if (run.cancelled) return `Stopped · ${k} of ${target} days analysed`;
  if (run.set.state.phase === 'error') return `Run interrupted · ${k} of ${target} days analysed`;
  if (run.set.state.phase === 'done') return `${k} simulated day${k === 1 ? '' : 's'} · comparison complete`;
  return `Simulation progress ${Math.round(run.set.state.progress * 100)}% · ${run.set.state.finished} of ${target} days finished${run.set.state.phase === 'analysing' ? ' · analysing consequences' : ''}`;
}
