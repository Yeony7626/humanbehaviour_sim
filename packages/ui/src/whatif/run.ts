// What-if controller (spec §11.2; owner 2026-10-20, elements): the variant being edited on the open plan, its tier, and
// its gaze. Tier ≤ 1 ("sight only"): every base seed whose sample store is held is re-gazed in the analysis worker on the
// recorded walks (exact, no seed noise); a seed whose store was dropped is re-run headless with the variant plan
// (identical walks by the gate) and labelled "re-gaze by re-run". Tier 2 ("movement") is never re-gazed: the user asks
// for a re-run (headless, the quick-look seed, labelled — its walks differ from the base's). The base run, its record and
// its store are only read. No DOM (Node-testable with injected ports).
import { averageGaze } from '../gaze/derive';
import { browserPortFactory, gazeRunConfig, runGazeSeed, type GazeRun, type PortFactory } from '../gaze/store';
import type { FromGazeAnalysis, ToGazeAnalysis } from '../analysis/gazeWorker';
import { canonicalJson, hashOf, populationHash, resolveConfig, type GazeOutput, type PartialRunConfig, type Plan, type SpaceRef, type Variant, type VariantEdit } from '@behavior-sim/sim-core';
import type { SuggestOrigin } from './suggest/record';
import { appliedFile, emptyVariant, evaluate, undoEdit, withEdit, type Evaluated } from './model';
import { SeedSet } from '../app/design/seedSet';
import { pairingLevel, tier2RunPlan, weakestPairing, type PairingLevel } from './pairing';
import { expandTemplate, type PlacementCtx } from './templates';
import { kvGet, kvPut } from '../runset/kv';
import { jobs } from '../app/jobs';
import { jobStageText } from '../fidelity/text';

/** Transport to the gaze analysis worker (browser Worker by default; tests inject one). */
export type GazePortFactory = () => { post: (m: ToGazeAnalysis) => void; onMessage: (cb: (m: FromGazeAnalysis) => void) => void; terminate: () => void };
export const browserGazePort: GazePortFactory = () => {
  const w = new Worker(new URL('../analysis/gazeWorker.entry.ts', import.meta.url), { type: 'module' });
  return {
    post: (m) => w.postMessage(m),
    onMessage: (cb) => {
      w.addEventListener('message', (e) => cb(e.data));
      // A worker that fails to load or throws outside the handler answers with an error, never silence.
      w.addEventListener('error', (e) => { e.preventDefault(); cb({ type: 'error', runId: '', code: 'E_WORKER', message: e.message || 'gaze analysis worker failed' }); });
    },
    terminate: () => w.terminate(),
  };
};

/** How a variant seed's gaze was obtained (shown next to it). */
export type GazeMethod = 're-gaze' | 're-gaze by re-run' | 're-run';
export interface SeedGaze { seed: number; out: GazeOutput; method: GazeMethod; wall_ms: number }
export interface VariantGaze { hash: string; phase: 'idle' | 'running' | 'done' | 'error'; message: string; seeds: Map<number, SeedGaze> }

/** Re-gaze one stored seed in a fresh analysis worker. */
export function regazeSeed(store: ArrayBuffer, variantPlan: Plan, config: PartialRunConfig, variant: Variant, ports: GazePortFactory, signal: AbortSignal, clock: () => number): Promise<SeedGaze & { base_run_id: string }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('cancelled')); return; }
    const w = ports(), t0 = clock(), runId = `regaze-${t0}`;
    signal.addEventListener('abort', () => { w.terminate(); reject(new Error('cancelled')); }, { once: true });
    w.onMessage((m) => {
      w.terminate();
      if (m.type === 'gaze') resolve({ seed: NaN, out: m.output, method: 're-gaze', wall_ms: clock() - t0, base_run_id: m.variant.base_run_id });
      else reject(Object.assign(new Error(m.message), { code: m.code }));
    });
    w.post({ type: 'regaze', runId, base_store: store, variant_plan: variantPlan, config, variant: { base: variant.base, edits: variant.edits } });
  });
}

/** Element tools (place / select) and the Plan tools of tier 2 (§11.2 "UI contract, plan edits"). */
export type Tool = { kind: 'select' } | { kind: 'place'; preset: string }
  | { kind: 'room' } | { kind: 'add-room' } | { kind: 'split' } | { kind: 'merge' } | { kind: 'door' } | { kind: 'places' };
export const isPlanTool = (t: Tool) => t.kind !== 'select' && t.kind !== 'place';
/** The template a preloaded variant came from (stored unhashed beside the variant, §11.2 "Cache keys"). */
export interface Origin { problem_id: string; title?: string; template: string; params: Record<string, unknown>; /** How many leading edits are the template's expansion (later edits are the user's own). */ count?: number }
/** Add-room tool settings (template sizes, A: §11.2 table). */
export interface AddRoomSpec { tag: 'meeting' | 'wc' | 'cafe-kitchen'; label: string; w: number; d: number; capacity: number }
export const ADD_ROOM_SPECS: AddRoomSpec[] = [
  { tag: 'meeting', label: 'Meeting Room', w: 3.6, d: 3.0, capacity: 6 },
  { tag: 'wc', label: 'WC', w: 1.8, d: 2.2, capacity: 1 },
  { tag: 'cafe-kitchen', label: 'Kitchenette', w: 2.4, d: 3.0, capacity: 4 },
];
/** A tier-2 run of a variant: a plan of its own (keyed by the applied plan.hash), run as the base's quick-look seed then
 *  the base run set's seed list (§11.2 "Run semantics"), with the pairing level per seed. */
export interface Tier2Run { key: string; name: string; set: SeedSet; seeds: number[]; quick_seed: number; pairing: Map<number, PairingLevel>; plan: Plan; stated: unknown; edits: VariantEdit[] }

export class WhatIfCtl {
  variant: Variant;
  ev: Evaluated;
  selected: string | null = null;
  tool: Tool = { kind: 'select' };
  /** Plan tools: the selected room / door, the first room of a merge, the add-room settings. */
  selectedRoom: string | null = null;
  selectedDoor: string | null = null;
  mergeFirst: string | null = null;
  addRoom: AddRoomSpec = ADD_ROOM_SPECS[0];
  /** The diagnosis move the variant was preloaded from (its template and adjustable parameters). */
  origin: Origin | null = null;
  /** The placement ctx the preloaded template was expanded with (§11.2 edgeTraffic / edgeCrossing from the base
   *  quick-look chords); reused when its parameters are adjusted. Not part of the variant record (unhashed). */
  private placementCtx: Pick<PlacementCtx, 'edgeTraffic' | 'edgeCrossing'> | null = null;
  /** "Use this layout" (spec 11.2 variant record origin.suggest; unhashed, saved beside the variant). */
  suggestOrigin: SuggestOrigin | null = null;
  /** Opens the Suggest layouts panel for a room (set by the App; the Plan tools' room panel calls it). */
  onSuggest: ((space: SpaceRef) => void) | null = null;
  private tier2 = new Map<string, Tier2Run>();
  /** The edited stated file of the current edit list (computed once per variant_hash: an edge drag reads it per move). */
  private statedCache: { hash: string; value: unknown } | null = null;
  private results = new Map<string, VariantGaze>();
  private listeners = new Set<() => void>();
  private abort: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsub: () => void;
  private baseHash: string;

  constructor(readonly base: Plan, readonly baseRaw: unknown, readonly config: PartialRunConfig, readonly env: { build_hash?: string; engine?: string }, readonly gazeRun: GazeRun,
    private gazePorts: GazePortFactory = browserGazePort, private simPorts: PortFactory = browserPortFactory, private clock: () => number = () => performance.now(), private debounce_ms = 500) {
    this.variant = emptyVariant(base);
    this.baseHash = this.variant.base.plan_hash;
    this.ev = evaluate(base, this.variant, baseRaw);
    this.unsub = gazeRun.onChange(() => { this.emit(); this.autoGaze(); });
  }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }

  /** The applied plan (or the base while the variant does not apply). */
  get shown(): Plan { return this.ev.applied ?? this.base; }
  /** Ids added or changed by the variant (drawn with a halo). */
  changedIds(): Set<string> {
    // Canonical JSON: a plan edit reloads the stated file in canonical (key-sorted) form, which must not read as a change.
    const out = new Set<string>(), A = new Map(this.base.obstacles.map((o) => [o.id, canonicalJson(o)]));
    for (const o of this.shown.obstacles) if (A.get(o.id) !== canonicalJson(o)) out.add(o.id);
    return out;
  }

  setVariant(v: Variant) { this.variant = v; this.ev = evaluate(this.base, v, this.baseRaw); if (!v.edits.length) { this.origin = null; this.suggestOrigin = null; } else if (this.origin && (this.origin.count ?? 0) > v.edits.length) this.origin = { ...this.origin, count: v.edits.length }; if (this.selected && !this.shown.obstacles.some((o) => o.id === this.selected)) this.selected = null; this.emit(); this.schedule(); this.autosave(); void this.restoreSaved(); }
  /** Autosave of the variant being edited (UX loop 1, R3e): one per base plan, restored on the next visit. */
  private autosave() { try { globalThis.localStorage?.setItem(`behavior-sim.whatif.autosave.${this.variant.base.plan_hash}`, JSON.stringify(this.variant)); } catch { /* private mode */ } }
  /** The autosaved variant of this base plan, if any (the App applies it once the controller exists). */
  autosaved(): Variant | null { try { const s = globalThis.localStorage?.getItem(`behavior-sim.whatif.autosave.${this.baseHash}`); const v = s ? JSON.parse(s) as Variant : null; return v && v.base?.plan_hash === this.baseHash ? v : null; } catch { return null; } }
  private savedKey(hash: string) { return `whatif|${this.baseHash}|${hash}|${JSON.stringify(this.config)}|${this.env.build_hash ?? ''}`; }
  /** Finished variant results of an earlier session (R3e). */
  private async restoreSaved() {
    const hash = this.ev.hash;
    if (this.results.get(hash)?.seeds.size) return;
    const saved = await kvGet<{ seeds: [number, SeedGaze][] }>(this.savedKey(hash));
    if (!saved?.seeds.length || this.results.get(hash)?.seeds.size) return;
    this.results.set(hash, { hash, phase: 'done', message: 'restored', seeds: new Map(saved.seeds) });
    this.emit();
  }
  edit(e: VariantEdit) { this.setVariant(withEdit(this.variant, e)); }
  undo() { this.setVariant(undoEdit(this.variant)); }
  reset() { this.setVariant({ ...this.variant, edits: [] }); }
  rename(name: string) { this.variant = { ...this.variant, name }; this.emit(); }
  select(id: string | null) { this.selected = id; this.emit(); }
  setTool(t: Tool) { this.tool = t; this.mergeFirst = null; if (!isPlanTool(t)) { this.selectedRoom = null; this.selectedDoor = null; } this.emit(); }
  selectRoom(id: string | null) { this.selectedRoom = id; this.selectedDoor = null; this.emit(); }
  selectDoor(id: string | null) { this.selectedDoor = id; this.emit(); }
  setMergeFirst(id: string | null) { this.mergeFirst = id; this.emit(); }
  setAddRoom(s: AddRoomSpec) { this.addRoom = s; this.emit(); }

  /** The edited stated file (§1.3 rule 12): the base file with no edits, else the applied file (null while it fails). */
  stated(): unknown {
    if (!this.variant.edits.length) return this.baseRaw;
    if (!this.ev.applied) return null;
    if (this.statedCache?.hash !== this.ev.hash) this.statedCache = { hash: this.ev.hash, value: appliedFile(this.baseRaw, this.variant, this.ev.applied) };
    return this.statedCache.value;
  }
  /** "Test this →" on a plan-edit move: the template's expansion on the base's stated file replaces the edit list. */
  preload(origin: Origin, ctx: Pick<PlacementCtx, 'edgeTraffic' | 'edgeCrossing'> | null = null) {
    const edits = expandTemplate(origin.template, this.baseRaw, structuredClone(origin.params), ctx ? { ...ctx } : {}) as VariantEdit[];
    this.placementCtx = ctx;
    this.setVariant({ ...this.variant, name: origin.title ?? this.variant.name, edits });
    this.origin = { ...origin, count: edits.length };
    this.selectedRoom = null; this.selectedDoor = null;
    this.emit();
  }
  /** Adjust the preloaded template's parameters: re-expanded on the base's stated file (the expanded list is hashed). */
  setParams(params: Record<string, unknown>) {
    if (!this.origin) return;
    const o = { ...this.origin, params };
    // The template's part is re-expanded; the edits made after it (Plan tools, elements) are kept and re-applied.
    try { const edits = expandTemplate(o.template, this.baseRaw, structuredClone(params), this.placementCtx ? { ...this.placementCtx } : {}) as VariantEdit[]; const rest = this.variant.edits.slice(this.origin.count ?? this.variant.edits.length); this.setVariant({ ...this.variant, edits: [...edits, ...rest] }); this.origin = { ...o, count: edits.length }; this.emit(); }
    catch (e) { this.origin = o; this.ev = { ...this.ev, applied: null, cls: null, errors: [{ code: 'E_TEMPLATE', message: e instanceof Error ? e.message : String(e) }] }; this.emit(); }
  }

  // ---------- tier 2: the variant as a plan (quick look, then the base run set's seeds) ----------
  /** Key of the variant's runs: its applied plan.hash (two edit lists giving one plan share runs, §11.2 "Cache keys"). */
  tier2Key(): string | null { return this.ev.applied && this.ev.cls?.sim_tier === 2 ? hashOf(this.ev.applied) : null; }
  tier2Run(): Tier2Run | null { const k = this.tier2Key(); return k ? this.tier2.get(k) ?? null : null; }
  /** The latest tier-2 run (the diagnosis compares against it even after more edits). */
  lastTier2(): Tier2Run | null { return [...this.tier2.values()].pop() ?? null; }
  /** Pairing level of every seed of the base run set (populationHash, §11.2). */
  pairingOf(seeds: readonly number[], applied: Plan): Map<number, PairingLevel> {
    const out = new Map<number, PairingLevel>();
    for (const seed of seeds) {
      const cfg = resolveConfig({ ...this.config, run: { ...this.config.run!, seed } });
      out.set(seed, pairingLevel(populationHash(this.base, cfg), populationHash(applied, cfg)));
    }
    return out;
  }
  /** The weakest pairing level over the variant's seeds (shown with the tier badge once known). */
  pairing(): PairingLevel | null { const r = this.tier2Run(); return r ? weakestPairing([...r.pairing.values()]) : null; }
  /** Stop worker work while preserving completed stages as explicitly partial evidence. */
  cancelTier2(run: Tier2Run | null = this.tier2Run()) {
    if (!run || run.set.isCancelled || run.set.state.phase === 'done') return;
    run.set.cancel();
    jobs.sample();
    this.emit();
  }
  /**
   * Run a tier-2 variant: the quick look on the base's quick-look seed, then the run set on exactly the base run set's
   * seed list (seed s pairs with seed s). Two jobs in the Jobs panel: "What-if ‹name›: quick look (1 seed)" (ETA =
   * remaining sim-s ÷ measured sim-s per wall-s) and "run set (N seeds)" (ETA = remaining seeds × the quick look's wall time).
   */
  runTier2(base: { seeds: readonly number[]; quick_seed: number }): Tier2Run | null {
    const key = this.tier2Key(), stated = this.stated(), applied = this.ev.applied;
    if (!key || !stated || !applied) return null;
    const have = this.tier2.get(key);
    const plan = tier2RunPlan(base), ordered = [plan.quick_seed, ...plan.seeds.filter((x) => x !== plan.quick_seed)];
    const sameSeeds = have && have.quick_seed === plan.quick_seed && have.seeds.length === plan.seeds.length && have.seeds.every((seed, i) => seed === plan.seeds[i]);
    if (have && sameSeeds && !have.set.isCancelled && have.set.state.phase !== 'error') return have;
    if (have) this.cancelTier2(have);
    // A shorter retry must not leave the old run-set job beside its new quick-look job.
    jobs.remove('whatif-quick'); jobs.remove('whatif-runset');
    const set = new SeedSet(stated, this.config, ordered, this.env, 'whatif');
    const name = this.variant.name ?? 'variant';
    const run: Tier2Run = { key, name, set, seeds: plan.seeds, quick_seed: plan.quick_seed, pairing: this.pairingOf(plan.seeds, applied), plan: applied, stated, edits: this.variant.edits };
    this.tier2.delete(key); this.tier2.set(key, run);
    set.onChange(() => this.emit());
    const people = this.base.targets.filter((t) => t.type === 'desk').length || 20, dur = resolveConfig(this.config).run.duration_s ?? 43200;
    const phaseOf = (done: boolean) => (set.isCancelled ? 'cancelled' : set.state.phase === 'error' ? 'error' : done ? 'done' : 'running') as 'cancelled' | 'error' | 'done' | 'running';
    const quickDone = () => !!set.quick || set.state.phase === 'done';
    jobs.add({ id: 'whatif-quick', kind: 'whatif', name: `What-if ${name}: quick look (1 seed)`, work: people * dur, progress: () => (quickDone() ? 1 : set.quickProgress()),
      phase: () => phaseOf(quickDone()), cancel: () => this.cancelTier2(run),
      etaOf: () => { const p = set.quickProgress(), wall = (Date.now() - set.startedAt) / 1000; return p > 0.01 && wall > 0 ? ((1 - p) * dur) / ((p * dur) / wall) : NaN; } });
    if (plan.seeds.length > 1) jobs.add({ id: 'whatif-runset', kind: 'whatif', name: `What-if ${name}: run set (${plan.seeds.length} seeds)`, work: people * dur * plan.seeds.length, parallel: plan.seeds.length,
      progress: () => set.state.progress, phase: () => phaseOf(set.state.phase === 'done'), cancel: () => this.cancelTier2(run),
      etaOf: () => { const q = set.timings.quick_seed_s; return q ? (plan.seeds.length - set.state.finished) * q : NaN; },
      stage: () => jobStageText(set.stageK, plan.seeds.length) });
    void set.run();
    this.emit();
    return run;
  }

  /** Base seeds with gaze computed (the pairing set). */
  baseSeeds(): number[] { return [...this.gazeRun.outputs.keys()].sort((a, b) => a - b); }
  /** Base gaze over the paired seeds (mean). */
  baseOut(): GazeOutput | null { const s = this.pairedSeeds(); return s.length ? averageGaze(s.map((k) => this.gazeRun.outputs.get(k)!), this.base) : null; }
  /** The current variant's gaze state. */
  result(): VariantGaze | null { return this.results.get(this.ev.hash) ?? null; }
  /** Seeds computed on both sides. */
  pairedSeeds(): number[] { const r = this.result(); return this.baseSeeds().filter((s) => !r || r.seeds.size === 0 || r.seeds.has(s)); }
  /** Variant gaze over the paired seeds (mean); for tier 0, the base's. */
  variantOut(): GazeOutput | null {
    if (this.ev.cls?.sim_tier === 0) return this.baseOut();
    const r = this.result();
    if (!r || !r.seeds.size || !this.ev.applied) return null;
    const seeds = [...r.seeds.keys()].filter((s) => this.gazeRun.outputs.has(s)).sort((a, b) => a - b);
    return seeds.length ? averageGaze(seeds.map((s) => r.seeds.get(s)!.out), this.ev.applied) : null;
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.abort?.abort(); this.abort = null;
    this.timer = setTimeout(() => { this.timer = null; this.autoGaze(); }, this.debounce_ms);
  }
  /** Tier ≤ 1 with base gaze: re-gaze the base seeds not yet done for this variant. */
  private autoGaze() {
    const cls = this.ev.cls;
    if (!cls || cls.sim_tier !== 1 || !this.ev.applied || this.timer) return;
    const todo = this.baseSeeds().filter((s) => !this.results.get(this.ev.hash)?.seeds.has(s));
    if (todo.length && !this.abort) void this.compute(todo, 'sight');
  }
  /** Tier 2: re-run the quick-look seed headless with the variant plan (new walks). */
  rerun() {
    if (!(this.ev.applied && this.ev.cls && this.ev.cls.sim_tier === 2)) return;
    const hash = this.ev.hash;
    void this.compute([this.baseSeeds()[0] ?? this.config.run?.seed ?? 1], 'move');
    // One job manager (R3a): the variant re-run with its name, progress, ETA and Cancel.
    const people = this.base.targets.filter((t) => t.type === 'desk').length || 20;
    const prog = () => { const m = /(\d+) %/.exec(this.results.get(hash)?.message ?? ''); return this.results.get(hash)?.phase === 'done' ? 1 : m ? Number(m[1]) / 100 : 0; };
    jobs.add({ id: 'whatif', kind: 'whatif', name: `Simulating ${this.variant.name ?? 'the variant'}`, work: people * (this.config.run?.duration_s ?? 43200), progress: prog,
      phase: () => { const r = this.results.get(hash); return r?.phase === 'done' ? 'done' : r?.phase === 'error' ? 'error' : r?.phase === 'idle' ? 'cancelled' : 'running'; },
      cancel: () => { this.abort?.abort(); } });
  }

  private async compute(seeds: number[], kind: 'sight' | 'move') {
    const hash = this.ev.hash, applied = this.ev.applied!, variant = this.variant;
    const r = this.results.get(hash) ?? { hash, phase: 'idle', message: '', seeds: new Map() } as VariantGaze;
    this.results.set(hash, r);
    const abort = new AbortController();
    this.abort = abort;
    r.phase = 'running';
    try {
      for (const seed of seeds) {
        if (abort.signal.aborted) return;
        const store = this.gazeRun.stores.get(seed);
        if (kind === 'sight' && store) {
          r.message = `re-gaze on the recorded walks, seed ${seed}…`; this.emit();
          // The base run's own config (headless, gaze on, this seed): the worker checks its hash against the store's.
          const g = await regazeSeed(store, applied, gazeRunConfig(this.config, seed), variant, this.gazePorts, abort.signal, this.clock);
          r.seeds.set(seed, { ...g, seed });
        } else {
          const t0 = this.clock();
          r.message = `${kind === 'sight' ? 're-gaze by re-run' : 're-run'} (headless, seed ${seed})…`; this.emit();
          const out = await runGazeSeed(appliedFile(this.baseRaw, variant, applied), this.config, seed, this.env, (f) => { r.message = `${kind === 'sight' ? 're-gaze by re-run' : 're-run'} (headless, seed ${seed}): ${Math.round(100 * f)} %`; this.emit(); }, abort.signal, this.simPorts);
          r.seeds.set(seed, { seed, out, method: kind === 'sight' ? 're-gaze by re-run' : 're-run', wall_ms: this.clock() - t0 });
        }
        this.emit();
      }
      r.phase = 'done'; r.message = '';
      void kvPut(this.savedKey(hash), { seeds: [...r.seeds.entries()] });
    } catch (e) {
      if (abort.signal.aborted) { r.phase = r.seeds.size ? 'done' : 'idle'; r.message = ''; return; }
      r.phase = 'error'; r.message = e instanceof Error ? e.message : String(e);
    } finally {
      if (this.abort === abort) this.abort = null;
      this.emit();
    }
  }

  dispose() { for (const r of this.tier2.values()) if (r.set.state.phase !== 'done') r.set.cancel(); this.abort?.abort(); if (this.timer) clearTimeout(this.timer); this.unsub(); this.listeners.clear(); }
}
