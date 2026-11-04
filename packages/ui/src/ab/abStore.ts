// A/B comparison state, outside React (UX loop 1, R1b / R3). The A/B tab's view mounts only while it is shown (so its
// canvases go away on the Design review tab); the comparison itself — the two run sets, the result, the robustness
// check, a queued run — lives here and survives tab switches.
//   R3a: the comparison registers one job ("Comparing A vs B") in the job manager, with cancel.
//   R3d: Run while a comparison is running is never ignored: the new one is queued ("starts when … finishes"), with a
//        "stop it and run this now" option.
//   R3e: a side whose plan, config, days and build match the Design review's run set reuses it ("plan A: reused from
//        Design review"); a side found in the run-set cache is restored; finished sides are saved to the cache, and the
//        last comparison is remembered in localStorage, so after a reload "Last comparison: 14:20 · open" restores it
//        without simulating.
//   R3f: the quick-look scorecard (day 1 of both) is computed as soon as both first days are in.
import type { PartialRunConfig } from '@behavior-sim/sim-core';
import { abCompare, type AbResult } from './compare';
import { withDeskPolicy, type DeskPolicy } from '../runset/deskPolicy';
import { PLANS, SCENES, sceneNameParts } from '../app/scenes';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from '../app/design/seedSet';
import { cacheKey, loadCached, saveCached } from '../runset/cache';
import { RobustnessCheck } from './robustnessRun';
import { jobs, workOf, type JobPhase } from '../app/jobs';
import { applyStress, stressById } from '../scenario/stress';
import { fidelity } from '../fidelity/store';
import { jobStageText, levelOfN, levelText } from '../fidelity/text';
import { FIDELITY } from '../fidelity/levels';

export interface AbForm { planA: string; planB: string; sceneId: string; nSeeds: number; deskPolicy: DeskPolicy; includeGaze: boolean; /** Stress overlay id (scenario/stress.ts), one for both sides; absent / null = as set. */ stress?: string | null }
export interface LastComparison { form: AbForm; at: string }

const LAST_KEY = 'behavior-sim.ab.last.v1';

/** Desks of a raw plan: the headcount of the "one person per desk" scenes, and the work unit of the time estimate. */
export function deskCount(raw: unknown): number {
  const t = (raw as { targets?: { type?: string }[] })?.targets;
  return Array.isArray(t) ? Math.max(1, t.filter((x) => x.type === 'desk').length) : 20;
}
/** Simulated seconds of a scenario config (12 h when not set). */
export const durationOf = (c: { run?: { duration_s?: number } }) => c.run?.duration_s ?? 43200;

/** Plan key (PLANS) of a scene's plan, and its A/B partner (R2F8c). */
export function planPair(sceneId: string): { a: string; b: string } | null {
  const sc = SCENES.find((s) => s.id === sceneId);
  const a = sc && Object.entries(PLANS).find(([, p]) => p.json === sc.plan)?.[0];
  return a && sc?.abPartner ? { a, b: sc.abPartner } : null;
}
export const scenarioLabel = (name: string) => sceneNameParts(name).scenario || name;
export const canonicalScenario = (id: string) => { const s = SCENES.find((x) => x.id === id); if (!s) return id; const k = `${scenarioLabel(s.name)}|${JSON.stringify(s.config)}`; return SCENES.find((x) => !x.config.population && `${scenarioLabel(x.name)}|${JSON.stringify(x.config)}` === k)?.id ?? id; };

type Env = { build_hash: string; engine: string };

export class AbStore {
  form: AbForm;
  sets: [SeedSet, SeedSet] | null = null;
  /** Where each side came from: 'run' | 'review' (reused from Design review) | 'cache' (restored). */
  origin: ['run' | 'review' | 'cache', 'run' | 'review' | 'cache'] = ['run', 'run'];
  result: AbResult | null = null;
  /** The provisional comparison at the highest stage both sides have reached (fidelity dial, §5 stage rule; k = 1 is
   *  the quick look), replaced in place at each later stage until the full result. */
  quickRes: { sets: [SeedSet, SeedSet]; k: number; r: AbResult } | null = null;
  error: string | null = null;
  check: RobustnessCheck | null = null;
  /** A run asked for while one is running (R3d). */
  queued: AbForm | null = null;
  /** The form the shown comparison was run with. */
  ranForm: AbForm | null = null;
  last: LastComparison | null = null;
  /** The Design review's run set, offered for reuse (R3e). */
  reviewSet: SeedSet | null = null;
  /** Peak-hour flow tops per plan id (R3-FIX10). */
  flowTops: Record<string, number> = {};
  version = 0;
  private listeners = new Set<() => void>();
  private offSets: (() => void) | null = null;
  private runId = 0;

  constructor(private env: Env) {
    // `?seeds=N` sets the simulated days of the review and of A/B alike (scripted runs, the perf smoke test).
    const qn = typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('seeds')) : NaN;
    const n0 = Number.isInteger(qn) && qn >= 1 && qn <= 20 ? qn : fidelity.seeds ?? DEFAULT_SEEDS;
    this.form = { planA: 'office-floor', planB: 'office-floor-cafe-moved', sceneId: 'office-day', nSeeds: n0, deskPolicy: 'assigned', includeGaze: false, ...(fidelity.stress ? { stress: fidelity.stress.id } : {}) };
    try { const s = globalThis.localStorage?.getItem(LAST_KEY); if (s) this.last = JSON.parse(s) as LastComparison; } catch { /* none */ }
  }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  emit() { this.version++; for (const l of this.listeners) l(); }

  setForm(p: Partial<AbForm>) { this.form = { ...this.form, ...p }; this.emit(); }
  /** Follow the review scene until a comparison has been run (R2F8c). */
  followReview(sceneId: string, deskPolicy: DeskPolicy) {
    if (this.sets) { if (this.form.deskPolicy !== deskPolicy) this.setForm({ deskPolicy }); return; }
    const pp = planPair(sceneId);
    const sc = SCENES.some((s) => s.id === sceneId && !s.config.population) ? sceneId : 'office-day';
    this.form = { ...this.form, ...(pp ? { planA: pp.a, planB: pp.b } : {}), sceneId: canonicalScenario(sc), deskPolicy };
    this.emit();
  }

  get running() { return !!this.sets && this.sets.some((s) => s.state.phase === 'running' || s.state.phase === 'analysing'); }

  configOf(f: AbForm): { config: PartialRunConfig; seeds: number[] } {
    const scene = SCENES.find((s) => s.id === f.sceneId) ?? SCENES[0];
    const seeds = seedsFrom(1, f.nSeeds);
    return { seeds, config: applyStress(withDeskPolicy({ ...scene.config, run: { ...scene.config.run!, seed: seeds[0] } }, f.deskPolicy), stressById(f.stress)) };
  }

  /** Person-seconds still to simulate for a form: sides reused or cached cost nothing (an estimate; the cache check
   *  itself is async, so a cached side may still count here). */
  workOf(f: AbForm): number {
    const { config, seeds } = this.configOf(f);
    const reuse = (k: string) => !!this.reviewSet && this.reviewKey() === cacheKey(PLANS[k].json, config, seeds, this.env.build_hash);
    return (reuse(f.planA) ? 0 : workOf(deskCount(PLANS[f.planA].json), durationOf(config), seeds.length)) + (reuse(f.planB) ? 0 : workOf(deskCount(PLANS[f.planB].json), durationOf(config), seeds.length));
  }
  /** Estimated minutes of a form if run now. */
  estimateMin(f: AbForm = this.form): number { return jobs.estimateMin(this.workOf(f)); }

  private reviewKey(): string { const s = this.reviewSet; return s ? cacheKey(s.rawPlan, s.config, s.seeds, this.env.build_hash) : ''; }

  /** Run clicked (R3d): runs now, or queues when a comparison is running. */
  request(f: AbForm = this.form) {
    if (this.running) { this.queued = { ...f }; this.emit(); return 'queued' as const; }
    void this.run(f);
    return 'started' as const;
  }
  stopAndRunQueued() { const q = this.queued; if (!q) return; this.queued = null; this.cancel(); void this.run(q); }
  dropQueued() { this.queued = null; this.emit(); }

  /** Is this run set in use here (App does not cancel a review set the comparison reuses). */
  uses(s: SeedSet | null) { return !!s && !!this.sets && this.sets.includes(s); }

  cancel() {
    if (this.sets) for (let i = 0; i < 2; i++) if (this.origin[i] === 'run') this.sets[i].cancel();
    this.check?.cancel();
    this.offSets?.(); this.offSets = null;
    jobs.remove('ab');
    if (this.sets && !this.result) { this.sets = null; this.quickRes = null; }
    this.runId++;
    this.emit();
  }

  async run(f: AbForm) {
    if (this.sets) for (let i = 0; i < 2; i++) if (this.origin[i] === 'run') this.sets[i].cancel();
    this.check?.cancel(); this.check = null;
    this.offSets?.(); this.offSets = null;
    this.error = null; this.result = null; this.quickRes = null; this.queued = null;
    this.form = { ...f }; this.ranForm = { ...f };
    const id = ++this.runId;
    const { config, seeds } = this.configOf(f);
    const env = this.env;
    const keys = [cacheKey(PLANS[f.planA].json, config, seeds, env.build_hash), cacheKey(PLANS[f.planB].json, config, seeds, env.build_hash)];
    const rk = this.reviewKey(), review = this.reviewSet && this.reviewSet.state.phase !== 'error' ? this.reviewSet : null;
    const cached = await Promise.all(keys.map((k, i) => (review && rk === k ? Promise.resolve(null) : loadCached(k).then((c) => c, () => null)).then((c) => ({ c, i }))));
    if (id !== this.runId) return;
    const sides = keys.map((k, i) => {
      if (review && rk === k) return { s: review, o: 'review' as const };
      const s = new SeedSet(PLANS[i ? f.planB : f.planA].json, config, seeds, env, i ? 'ab-B' : 'ab-A');
      s.trajectoriesFirst = true; // time-lapse and trails of seed 1 in the flow panes
      s.stress = f.stress ?? null;
      const c = cached[i].c;
      if (c) { s.restore(c); return { s, o: 'cache' as const }; }
      return { s, o: 'run' as const };
    });
    const [a, b] = [sides[0].s, sides[1].s];
    this.sets = [a, b]; this.origin = [sides[0].o, sides[1].o];
    const onSet = () => { this.tryQuick(); this.emit(); };
    const offs = [a.onChange(onSet), b.onChange(onSet)];
    this.offSets = () => offs.forEach((o) => o());
    const work = this.workOf(f);
    const note = this.origin.map((o, i) => (o === 'review' ? `plan ${i ? 'B' : 'A'}: reused from What the plan does` : o === 'cache' ? `plan ${i ? 'B' : 'A'}: restored from an earlier run` : '')).filter(Boolean).join(' · ');
    const phase = (): JobPhase => (this.runId !== id ? 'cancelled' : a.state.phase === 'error' || b.state.phase === 'error' ? 'error' : this.result || (a.state.phase === 'done' && b.state.phase === 'done') ? 'done' : 'running');
    if (this.origin.includes('run') || a.state.phase !== 'done' || b.state.phase !== 'done') {
      jobs.add({ id: 'ab', kind: 'ab', name: `Comparing ${shortPlan(f.planA)} vs ${shortPlan(f.planB)} (${seeds.length} days each)`, note: note || undefined, work: Math.max(1, work), parallel: seeds.length * this.origin.filter((o) => o === 'run').length,
        progress: () => (a.state.progress + b.state.progress) / 2, phase, cancel: () => this.cancel(),
        stage: () => jobStageText(Math.min(a.stageK, b.stageK), seeds.length) });
    }
    this.emit();
    await Promise.all(sides.map((x) => (x.o === 'run' ? x.s.run() : x.o === 'review' ? waitDone(x.s) : Promise.resolve(x.s))));
    if (id !== this.runId) return;
    const err = a.state.phase === 'error' ? a.state.message : b.state.phase === 'error' ? b.state.message : null;
    if (err) { this.error = err; this.emit(); this.next(); return; }
    if (!a.model || !b.model) { this.next(); return; }
    // The compare is synchronous; give the page a frame first so the click that finished the run is never blocked (R1d).
    await new Promise((r) => setTimeout(r, 0));
    try { this.result = abCompare({ config, records: a.model.records }, { config, records: b.model.records }); }
    catch (e) { this.error = e instanceof Error ? e.message : String(e); }
    const t: Record<string, number> = {};
    for (const s of [a, b]) if (s.plan && s.flow) t[s.plan.id] = s.flow.views.peak.flowMax;
    this.flowTops = t;
    // Save fresh sides for the next visit (R3e), and remember the comparison.
    sides.forEach((x, i) => { if (x.o === 'run' && x.s.model && x.s.summary) void saveCached({ key: keys[i], saved_at: new Date().toISOString(), model: x.s.model, findings: x.s.findings, summary: x.s.summary, flow: x.s.flow, duration: x.s.duration }); });
    this.last = { form: { ...f }, at: new Date().toISOString() };
    try { globalThis.localStorage?.setItem(LAST_KEY, JSON.stringify(this.last)); } catch { /* private mode */ }
    jobs.sample();
    // Thorough (§2.8): the robustness check runs by itself after the last stage; Standard keeps it an optional job.
    if (this.result && FIDELITY[levelOfN(seeds.length) ?? 'standard'].robustness && !this.check) this.startCheck();
    this.emit();
    this.next();
  }

  private next() { const q = this.queued; if (q) { this.queued = null; void this.run(q); } }

  private tryQuick() {
    const s = this.sets;
    if (!s || this.result) return;
    const [a, b] = s;
    const k = commonStage(a, b);
    if (!k || (this.quickRes && this.quickRes.sets === s && this.quickRes.k >= k)) return;
    const qa = a.stageResults.get(k)!, qb = b.stageResults.get(k)!;
    try { this.quickRes = { sets: s, k, r: abCompare({ config: a.config, records: qa.model.records }, { config: b.config, records: qb.model.records }) }; }
    catch { /* the full compare reports a refusal */ }
  }

  startCheck() {
    const s = this.sets;
    if (!s || !s[0].model || !s[1].model) return;
    this.check?.cancel();
    const wall = Math.max(s[0].timings.full_s ?? 0, s[1].timings.full_s ?? 0) || undefined;
    const c = new RobustnessCheck(s[0].rawPlan, s[1].rawPlan, s[0].config, s[0].model, s[1].model, this.env, wall);
    this.check = c;
    (globalThis as { __abRobust?: RobustnessCheck }).__abRobust = c; // console / scripted runs
    jobs.add({ id: 'robust', kind: 'robust', name: 'Checking robustness of the A/B verdicts', work: Math.max(1, (c.state.estimate_s ?? 600) * jobs.throughput),
      progress: () => c.state.progress, phase: () => (c.state.phase === 'idle' ? 'queued' : c.state.phase === 'cancelled' ? 'cancelled' : c.state.phase === 'error' ? 'error' : c.state.phase === 'done' ? 'done' : 'running'), cancel: () => c.cancel(),
      stage: () => `${levelText(s[0].seeds.length)} · ${c.variants.filter((x) => x.phase === 'done' || x.phase === 'cached' || x.phase === 'error').length} of ${c.variants.length} variants` });
    void c.run();
    this.emit();
  }
}

/** The highest stage k both sides have published below their full set (0 = none yet). */
export function commonStage(a: SeedSet, b: SeedSet): number {
  let k = 0;
  for (const j of a.stageResults.keys()) if (j < a.seeds.length && j < b.seeds.length && b.stageResults.has(j) && j > k) k = j;
  return k;
}
/** Stages reached on both sides up to k, ascending (the unstable flag reads them). */
export function commonStages(a: SeedSet, b: SeedSet, upTo: number): number[] {
  return [...a.stageResults.keys()].filter((j) => j <= upTo && b.stageResults.has(j)).sort((x, y) => x - y);
}

function waitDone(s: SeedSet): Promise<SeedSet> {
  if (s.state.phase === 'done' || s.state.phase === 'error') return Promise.resolve(s);
  return new Promise((resolve) => { const off = s.onChange(() => { if (s.state.phase === 'done' || s.state.phase === 'error') { off(); resolve(s); } }); });
}

/** "A · private offices (91 desks)" → "A · private offices". */
export function shortPlan(k: string): string {
  const n = PLANS[k]?.name ?? k;
  const opt = n.includes(' · ') ? n.split(' · ').slice(1).join(' · ') : n;
  return opt.replace(/\s*\(\d+ desks\)/, '');
}

let store: AbStore | null = null;
/** The page's one A/B store. */
export function abStore(env: Env): AbStore { return (store ??= new AbStore(env)); }
