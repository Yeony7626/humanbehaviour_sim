// P6 gate, "Fidelity dial" (owner 2026-10-23, fidelity dial; spec §13 P6 block, §2.8, §5 stage rule, §11.6; tolerances
// §12 four rows; §14 F1). Lines here: fidelity.standard_equals_defaults, fidelity.stage_equals_direct_k_seed_runset,
// fidelity.stage_ci_equals_formula, fidelity.unstable_flag_on_flipping_set, fidelity.decision_grade_wording_gated,
// fidelity.draft_labels_below_standard. `runset.mean_ci_over_n_seeds` (N = 5, p5-runset.test.ts) is unchanged.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/fidelity/*`.
//
// API assumed (files from spec §2.8 / §11.6 / §14 F1, ui/src/fidelity/{levels,stages,wording}.ts; names and shapes beyond
// the spec are the gate author's, recorded in the gate-author report):
//   levels.ts
//     type Fidelity = 'draft' | 'standard' | 'thorough'
//     FIDELITY: Record<Fidelity, { seeds: number; gaze_seeds: number;
//       suggest: { max_candidates: number; finalists: number; final_seeds: number }; robustness: boolean }>
//     levelRuns(config: PartialRunConfig, level?: Fidelity) → { level: Fidelity; seeds: number[]; stages: number[];
//       configs: PartialRunConfig[] }
//       — level undefined = 'standard'; seeds = seedsFrom(config.run.seed, FIDELITY[level].seeds); stages = the §5 stage
//         set {1, 3, 5, 10} ∩ [1, n]; configs[i] = the run config the runner gets for seeds[i] (input not mutated).
//   stages.ts
//     createStageAssembler(seeds: readonly number[]) → { stages: number[]; add(record: RunRecord): Stage[] }
//       — add returns the stages this arrival publishes, ascending k (§5: stage k is published when all of seeds[0..k−1]
//         are done, so one arrival can publish several stages, e.g. the last missing seed publishes 3 and 5 together).
//     type Stage = { k: number; seeds: number[]; records: RunRecord[]; summary: RunSetSummary }
//       — records in seed-list order, summary = aggregate(records).
//   wording.ts
//     stageLabel(k: number) → string | null   ("no ± yet · Draft · 1 day · direction only" at k = 1,
//       "Draft · 3 days · provisional" at k = 3, null at k ≥ 5)
//     instability(stages: readonly ({ k: number; row: Row } | { k: number; card: CardCompare })[])
//       → { unstable: boolean; between: [number, number] | null; text: string | null }
//       — the reached stages of one result in ascending k; d_k from the row's paired Δ̄ and its `d.material` (the
//         scorecard band) or the card's delta.mean and the 60 person-s band; text names the stages ("… between 3 and 5
//         days") and contains "unstable".
//     rowWording(row: Row, ctx: { k: number; unstable: boolean }) → { verdict: RowVerdict; clearly: boolean;
//       label: string | null; text: string }
//     cardWording(card: CardCompare, ctx: { k: number; unstable: boolean }) → { status: CardStatus; clearly: boolean;
//       label: string | null; text: string }
//       — text is the words rendered for that number (verdict / status + "clearly" qualifier + stage label). Node has no
//         DOM, so the gate reads this pure wording surface, which every view must render (A).
// Rows are built here exactly as `scorecardRows` builds them (statOf, pairedDelta, withMaterial, and its private
// `verdictOf` mirrored below): that is today's behaviour, the input, not the behaviour under test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim, configHash, loadPlan, resolveConfig, DEFAULT_MAX_CANDIDATES, type LoaderError, type PartialRunConfig, type Plan, type Preset, type RunRecord } from '@behavior-sim/sim-core';
import { aggregate } from '../src/runset/aggregate';
import { DEFAULT_SEEDS, seedsFrom } from '../src/app/design/seedSet';
import { SCENES } from '../src/app/scenes';
import { metricDefs, type MetricDef } from '../src/app/design/model';
import { exactStat, pairedDelta, statOf } from '../src/app/design/stats';
import { material, materialKind, THRESHOLDS } from '../src/app/design/thresholds';
import { rowVerdict, withMaterial, type Row } from '../src/ab/scorecard';
import { compareCards, EXACT_THRESHOLD_PS, type CardCompare } from '../src/app/diagnosis/compare';
import { FIDELITY, levelRuns, type Fidelity } from '../src/fidelity/levels';
import { createStageAssembler, type Stage } from '../src/fidelity/stages';
import { cardWording, instability, rowWording, stageLabel } from '../src/fidelity/wording';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const CI = fx('fidelity/stage-ci.json');
const PS = fx('fidelity/paired-sets.json');
const LEVELS: Fidelity[] = ['draft', 'standard', 'thorough'];
const STAGE_SET = [1, 3, 5, 10];
const clone = <T>(v: T): T => structuredClone(v);
const relErr = (got: number, exp: number) => Math.abs(got - exp) / Math.max(Math.abs(exp), 1e-300);

// ---------- t₀.₉₇₅ oracle, independent of src/runset/aggregate.ts ----------
/** A(t | ν) of Abramowitz & Stegun 26.7.3 (odd ν) / 26.7.4 (even ν): P(|T| ≤ t), exact finite sums for integer ν. */
function aStudent(t: number, v: number): number {
  const th = Math.atan(t / Math.sqrt(v)), c = Math.cos(th), s = Math.sin(th);
  if (v % 2 === 1) {
    let sum = 0;
    if (v > 1) { let term = c; sum = c; for (let j = 3; j <= v - 2; j += 2) { term *= ((j - 1) / j) * c * c; sum += term; } }
    return (2 / Math.PI) * (th + s * sum);
  }
  let sum = 1, term = 1;
  for (let j = 2; j <= v - 2; j += 2) { term *= ((j - 1) / j) * c * c; sum += term; }
  return s * sum;
}
/** t with P(T ≤ t) = p, by bisection to the last representable step. */
function tOracle(p: number, v: number): number {
  let lo = 0, hi = 64;
  for (let i = 0; i < 4000; i++) { const m = (lo + hi) / 2; if (m === lo || m === hi) break; if ((1 + aStudent(m, v)) / 2 < p) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// ---------- rows and cards as today's code builds them ----------
const DEFS = metricDefs([]);
const defOf = (key: string): MetricDef => { const d = DEFS.find((x) => x.key === key); expect(d, `metric def ${key}`).toBeDefined(); return d!; };
/** Mirror of scorecard.ts `verdictOf` (private): today's `better` of a row. */
const verdictOf = (def: MetricDef, d: Row['d']) => (!def.better || def.info || !d.clear || d.material === false ? null : def.better === 'lower' ? d.mean < 0 : d.mean > 0);
function rowOf(def: MetricDef, a: number[], b: number[]): Row {
  const sa = def.kind === 'geometry' ? exactStat(a[0]) : statOf(a), sb = def.kind === 'geometry' ? exactStat(b[0]) : statOf(b);
  const d = withMaterial(pairedDelta(a, b, def.kind === 'geometry'), sa.mean, def.unit);
  return { key: def.key, def, label: def.label, unit: def.unit, sa, sb, d, better: verdictOf(def, d) };
}
const ROW_DEF = defOf(PS.rows.metric);
/** The row of a paired set at stage k (first k seeds). */
const rowAt = (delta: number[], k: number): Row => {
  const a = delta.slice(0, k).map(() => PS.rows.a as number), b = delta.slice(0, k).map((x) => (PS.rows.a as number) + x);
  return rowOf(ROW_DEF, a, b);
};
const geometryRow = (): Row => rowOf(defOf(PS.rows.geometry.metric), [PS.rows.geometry.a], [PS.rows.geometry.b]);
/** The card compare of a paired set at stage k (first k seeds). */
function cardAt(delta: number[], k: number): CardCompare {
  const seeds = (PS.seeds as number[]).slice(0, k);
  const bs = Object.fromEntries(seeds.map((s) => [String(s), PS.cards.base as number]));
  const vs = Object.fromEntries(seeds.map((s, i) => [String(s), (PS.cards.base as number) + delta[i]]));
  const mean = (o: Record<string, number>) => Object.values(o).reduce((x, y) => x + y, 0) / k;
  const out = compareCards({ cards: [{ id: 'c', exact: false, score: mean(bs), per_seed: bs }] }, { cards: [{ id: 'c', exact: false, score: mean(vs), per_seed: vs }] });
  expect(out.length, 'one card compare').toBe(1);
  return out[0];
}
const geometryCard = (): CardCompare =>
  compareCards({ cards: [{ id: 'g', exact: true, score: PS.cards.geometry.base }] }, { cards: [{ id: 'g', exact: true, score: PS.cards.geometry.variant }] })[0];

/** The reached stages of a set up to k: the instability input. */
const rowStages = (delta: number[], k: number) => STAGE_SET.filter((j) => j <= k).map((j) => ({ k: j, row: rowAt(delta, j) }));
const cardStages = (delta: number[], k: number) => STAGE_SET.filter((j) => j <= k).map((j) => ({ k: j, card: cardAt(delta, j) }));

/** §11.6 decision-grade rule, computed here from today's numbers (row band = scorecard `material`, card band 60 person-s). */
function ruleRow(r: Row, k: number, unstable: boolean): boolean {
  const { mean, ci } = r.d;
  if (k < 5 || unstable || !(Number.isFinite(ci) && Math.abs(mean) > ci)) return false;
  const near = Math.sign(mean) * (Math.abs(mean) - ci);
  return material(near, r.sa!.mean, materialKind(r.unit));
}
function ruleCard(c: CardCompare, k: number, unstable: boolean): boolean {
  if (k < 5 || unstable || !c.delta || !(Number.isFinite(c.delta.ci) && Math.abs(c.delta.mean) > c.delta.ci)) return false;
  return Math.abs(c.delta.mean) - c.delta.ci >= EXACT_THRESHOLD_PS;
}

/** A run record per seed from the P5 base (same build / plan / config hash), one metric. */
function ciRecords(): Map<number, RunRecord> {
  const base = fx(CI.base_from).base as RunRecord;
  return new Map((CI.seeds as number[]).map((seed, i) => {
    const r = clone(base);
    r.seed = seed;
    r.run_id = `${base.run_id}-fid-${seed}`;
    r.summary.metrics = { [CI.metric]: CI.values[i] };
    return [seed, r];
  }));
}

describe('P6 fidelity dial (spec §13 P6, §2.8, §5, §11.6)', () => {
  it('fidelity.standard_equals_defaults', () => {
    // FIDELITY.standard = today's constants.
    const st = FIDELITY.standard;
    expect(DEFAULT_SEEDS, 'DEFAULT_SEEDS').toBe(5);
    expect(st.seeds, 'standard seeds = DEFAULT_SEEDS').toBe(DEFAULT_SEEDS);
    expect(st.gaze_seeds, 'standard gaze seeds').toBe(1);
    expect(DEFAULT_MAX_CANDIDATES, 'DEFAULT_MAX_CANDIDATES').toBe(6);
    expect(st.suggest, 'standard suggest: 6 candidates, 3 finalists on the base seed list').toEqual({ max_candidates: DEFAULT_MAX_CANDIDATES, finalists: 3, final_seeds: DEFAULT_SEEDS });
    expect(st.robustness, 'standard robustness off').toBe(false);

    const configs: [string, PartialRunConfig][] = [
      ...(['office', 'residential', 'mixed-use'] as Preset[]).map((p): [string, PartialRunConfig] => [`preset ${p}`, { preset: p, run: { seed: 1 } } as PartialRunConfig]),
      ...['arch540-a', 'arch540-b'].map((id): [string, PartialRunConfig] => {
        const s = SCENES.find((x) => x.id === id);
        expect(s, `scene ${id}`).toBeDefined();
        return [`scene ${id}`, s!.config];
      }),
      ['preset office, first seed 7', { preset: 'office', run: { seed: 7 } } as PartialRunConfig],
    ];
    for (const [name, cfg] of configs) {
      const before = JSON.stringify(cfg);
      const base = resolveConfig(clone(cfg));
      const hash = configHash(base);
      const first = cfg.run.seed;
      const runs: Partial<Record<Fidelity | 'none', ReturnType<typeof levelRuns>>> = {};
      for (const lv of [undefined, ...LEVELS]) {
        const tag = lv ?? 'none';
        const r = levelRuns(clone(cfg), lv);
        runs[tag] = r;
        const level = lv ?? 'standard';
        const n = FIDELITY[level].seeds;
        expect(r.level, `${name} ${tag}: level`).toBe(level);
        expect(r.seeds, `${name} ${tag}: seed list`).toEqual(seedsFrom(first, n));
        expect(r.stages, `${name} ${tag}: stages`).toEqual(STAGE_SET.filter((k) => k <= n));
        expect(r.configs.length, `${name} ${tag}: one config per seed`).toBe(n);
        r.configs.forEach((c, i) => {
          expect(JSON.stringify(c), `${name} ${tag} seed ${r.seeds[i]}: no fidelity field in the run config`).not.toMatch(/fidelity/i);
          expect(c.run.seed, `${name} ${tag}: config ${i} seed`).toBe(r.seeds[i]);
          const rc = resolveConfig(clone(c));
          const direct = resolveConfig({ ...clone(cfg), run: { ...clone(cfg.run), seed: r.seeds[i] } });
          expect(rc, `${name} ${tag} seed ${r.seeds[i]}: resolveConfig deep-equal to no level`).toEqual(direct);
          expect(configHash(rc), `${name} ${tag} seed ${r.seeds[i]}: configHash equal`).toBe(hash);
        });
      }
      expect(JSON.stringify(cfg), `${name}: input config not mutated`).toBe(before);
      expect(runs.none, `${name}: no level = standard`).toEqual(runs.standard);
      expect(runs.standard!.seeds, `${name}: standard seed list = seedsFrom(first, 5)`).toEqual(seedsFrom(first, 5));
      expect(runs.standard!.stages, `${name}: standard stages`).toEqual([1, 3, 5]);
      // Each level's seed list is a prefix of the next.
      for (const [lo, hi] of [['draft', 'standard'], ['standard', 'thorough']] as [Fidelity, Fidelity][]) {
        const a = runs[lo]!.seeds, b = runs[hi]!.seeds;
        expect(a.length, `${name}: ${lo} no longer than ${hi}`).toBeLessThanOrEqual(b.length);
        expect(b.slice(0, a.length), `${name}: ${lo} seed list is a prefix of ${hi}'s`).toEqual(a);
      }
    }
  });

  it('fidelity.stage_equals_direct_k_seed_runset', { timeout: 1_800_000 }, () => {
    // office-floor, 1 h, headless, seeds 1..5 (run_id fixed per seed so a re-run is byte-comparable).
    const raw = fx('plans/office-floor.json');
    const run = (seed: number): RunRecord => {
      const p = loadPlan(clone(raw));
      if (Array.isArray(p)) throw new Error(`loader rejected office-floor: ${(p as LoaderError[]).map((e) => e.code).join(', ')}`);
      const sim = createSim(p as Plan, { preset: 'office', run: { seed, duration_s: 3600, headless: true } } as PartialRunConfig, { run_id: `fidelity-office-floor-1h-s${seed}` });
      while (!sim.done) sim.step();
      return sim.runRecord();
    };
    const recs = new Map([1, 2, 3, 4, 5].map((s) => [s, run(s)]));
    const metricsJson = [...recs.values()].map((r) => JSON.stringify(r.summary.metrics));
    expect(new Set(metricsJson).size, 'the five seeds give different summaries (else order would not matter)').toBeGreaterThan(1);

    const asm = createStageAssembler(seedsFrom(1, 5));
    expect(asm.stages, 'stages of a 5-seed list').toEqual([1, 3, 5]);
    const published: Stage[] = [];
    const feed = (seed: number, want: number[]) => {
      const out = asm.add(recs.get(seed)!);
      expect(out.map((s) => s.k), `arrival of seed ${seed}: stages published`).toEqual(want);
      published.push(...out);
      return out;
    };
    feed(5, []);
    feed(2, []);
    feed(4, []);
    const [s1] = feed(1, [1]);
    expect(s1.seeds, 'stage 1 seeds').toEqual([1]);
    const [s3, s5] = feed(3, [3, 5]);
    expect(s3.seeds, 'stage 3 = seeds 1–3 in seed-list order').toEqual([1, 2, 3]);
    expect(s5.seeds, 'stage 5 = seeds 1–5 in seed-list order').toEqual([1, 2, 3, 4, 5]);

    // Direct run sets: fresh runs of seeds 1..k.
    const direct3 = [1, 2, 3].map(run);
    expect(JSON.stringify(s3.records), 'stage 3 run records byte-equal to a direct 3-seed run set').toBe(JSON.stringify(direct3));
    expect(s3.summary, 'stage 3 summary = aggregate of the direct 3-seed set').toEqual(aggregate(direct3));
    expect(aggregate(s3.records), 'aggregate(stage 3 records) = direct').toEqual(aggregate(direct3));
    expect(s3.summary, 'stage 3 is not the first three arrivals (5, 2, 4)').not.toEqual(aggregate([5, 2, 4].map((s) => recs.get(s)!)));
    expect(JSON.stringify(s1.records), 'stage 1 records = direct seed 1').toBe(JSON.stringify([direct3[0]]));
    expect(s1.summary, 'stage 1 summary').toEqual(aggregate([direct3[0]]));
    expect(s5.summary, 'stage 5 summary = aggregate over seeds 1..5 in seed-list order').toEqual(aggregate([1, 2, 3, 4, 5].map((s) => recs.get(s)!)));
    expect(published.map((s) => s.k), 'each stage published once, ascending').toEqual([1, 3, 5]);
  });

  it('fidelity.stage_ci_equals_formula', () => {
    // Oracle sanity: t₀.₉₇₅ vs the fixture's hand values (df 2 closed form) and published 4-digit tables.
    for (const [df, t] of Object.entries(CI.meta.t_975 as Record<string, number>)) expect(relErr(tOracle(0.975, Number(df)), t), `t oracle df ${df}`).toBeLessThanOrEqual(CI.meta.tolerance.t_oracle_rel);
    expect(Math.abs(tOracle(0.975, 2) - 0.95 / Math.sqrt(2 * 0.975 * 0.025)), 't df 2 closed form').toBeLessThanOrEqual(1e-12);
    for (const [df, t] of [[2, 4.303], [4, 2.776], [9, 2.262]]) expect(Math.abs(tOracle(0.975, df) - t), `t table df ${df}`).toBeLessThan(5e-4);

    const recs = ciRecords();
    const asm = createStageAssembler(seedsFrom(1, 10));
    expect(asm.stages, 'stages of a 10-seed list').toEqual([1, 3, 5, 10]);
    const byK = new Map<number, Stage>();
    for (const seed of CI.arrival_order as number[]) for (const s of asm.add(recs.get(seed)!)) { expect(byK.has(s.k), `stage ${s.k} published once`).toBe(false); byK.set(s.k, s); }
    expect([...byK.keys()], 'all four stages published, ascending').toEqual([1, 3, 5, 10]);

    const tol = CI.meta.tolerance;
    for (const k of [1, 3, 5, 10]) {
      const e = CI.meta.expected[String(k)], m = byK.get(k)!.summary.metrics[CI.metric];
      expect(m, `stage ${k}: metric present`).toBeDefined();
      expect(byK.get(k)!.seeds, `stage ${k} seeds`).toEqual(seedsFrom(1, k));
      expect(m.n, `stage ${k}: n`).toBe(e.n);
      expect(relErr(m.mean, e.mean), `stage ${k}: mean ${m.mean}`).toBeLessThanOrEqual(tol.formula_rel);
      if (k === 1) {
        expect(m.sd, 'stage 1 sd').toBe(0);
        expect(m.ci, 'stage 1: no CI (NaN)').toBeNaN();
        continue;
      }
      expect(relErr(m.sd, e.sd), `stage ${k}: s ${m.sd} vs hand ${e.sd}`).toBeLessThanOrEqual(tol.hand_rel);
      const formula = (tOracle(0.975, k - 1) * m.sd) / Math.sqrt(k);
      expect(relErr(m.ci, formula), `stage ${k}: CI ${m.ci} vs t₀.₉₇₅,${k - 1} × s ÷ √${k} = ${formula}`).toBeLessThanOrEqual(tol.formula_rel);
      expect(relErr(m.ci, e.ci), `stage ${k}: CI vs hand ${e.ci}`).toBeLessThanOrEqual(tol.hand_rel);
    }
    const c3 = byK.get(3)!.summary.metrics[CI.metric], c5 = byK.get(5)!.summary.metrics[CI.metric];
    expect(c5.sd, 's widens from stage 3 to 5').toBeGreaterThan(c3.sd);
    expect(c5.ci, 'the wider stage-5 CI is reported, not clipped to stage 3').toBeGreaterThan(c3.ci);
  });

  it('fidelity.unstable_flag_on_flipping_set', () => {
    const want = PS.meta.unstable_text as string;
    // Rows (scorecard band 1 s at A = 20 s).
    expect(THRESHOLDS.same_abs_s.value, 'band: 1 s').toBe(PS.meta.row_band_s);
    expect(20 * THRESHOLDS.same_rel.value, 'band: 5 % of 20 s = 1 s').toBeCloseTo(PS.meta.row_band_s, 12);
    for (const [name, cards] of [['flip', false], ['card_flip', true]] as [string, boolean][]) {
      const delta: number[] = cards ? PS.cards.delta[name] : PS.rows.delta[name];
      const exp = cards ? PS.meta.expected_cards[name] : PS.meta.expected_rows[name];
      for (const k of STAGE_SET) {
        const u = instability(cards ? cardStages(delta, k) : rowStages(delta, k));
        expect(u.unstable, `${name} k ${k}: unstable`).toBe(exp.unstable[String(k)]);
        if (u.unstable) {
          expect(u.between, `${name} k ${k}: names stages 3 and 5 (sticky)`).toEqual([3, 5]);
          expect(u.text ?? '', `${name} k ${k}: text names the stages`).toContain(want);
          expect(u.text ?? '', `${name} k ${k}: text says unstable`).toMatch(/unstable/i);
        } else {
          expect(u.between, `${name} k ${k}: no stages named`).toBeNull();
        }
        const w = cards ? cardWording(cardAt(delta, k), { k, unstable: u.unstable }) : rowWording(rowAt(delta, k), { k, unstable: u.unstable });
        expect(w.clearly, `${name} k ${k}: no "clearly"`).toBe(false);
        expect(`${w.text} ${w.label ?? ''} ${u.text ?? ''}`, `${name} k ${k}: no "clearly" wording`).not.toMatch(/clearly/i);
      }
      // Bite: at k = 10 the set would be decision-grade but for the flag.
      const w10 = cards ? cardWording(cardAt(delta, 10), { k: 10, unstable: false }) : rowWording(rowAt(delta, 10), { k: 10, unstable: false });
      expect(w10.clearly, `${name} k 10: "clearly" if it were stable (the flag is what removes it)`).toBe(exp.clearly_if_stable['10']);
    }
    // Controls: same sign at every stage, not flagged, and decision-grade at k ≥ 5.
    for (const [name, cards] of [['control', false], ['better', false], ['card_clear', true], ['card_smaller', true]] as [string, boolean][]) {
      const delta: number[] = cards ? PS.cards.delta[name] : PS.rows.delta[name];
      for (const k of STAGE_SET) {
        const u = instability(cards ? cardStages(delta, k) : rowStages(delta, k));
        expect(u.unstable, `${name} k ${k}: not flagged`).toBe(false);
        expect(u.between, `${name} k ${k}: no stages`).toBeNull();
        const w = cards ? cardWording(cardAt(delta, k), { k, unstable: false }) : rowWording(rowAt(delta, k), { k, unstable: false });
        expect(w.clearly, `${name} k ${k}: clearly`).toBe(k >= 5);
      }
    }
    // Band controls: a sign change out of the materiality band (row 1 s, card 60 person-s) is not a flip.
    for (const [name, cards] of [['row_band', false], ['card_band', true]] as [string, boolean][]) {
      const delta: number[] = cards ? PS.cards.delta[name] : PS.rows.delta[name];
      const exp = cards ? PS.meta.expected_cards[name] : PS.meta.expected_rows[name];
      for (const k of STAGE_SET) {
        const u = instability(cards ? cardStages(delta, k) : rowStages(delta, k));
        expect(u.unstable, `${name} k ${k}: not flagged (d = 0 inside the band)`).toBe(false);
        const w = cards ? cardWording(cardAt(delta, k), { k, unstable: u.unstable }) : rowWording(rowAt(delta, k), { k, unstable: u.unstable });
        expect(w.clearly, `${name} k ${k}: clearly`).toBe(exp.clearly[String(k)]);
      }
    }
  });

  it('fidelity.decision_grade_wording_gated', () => {
    const cfg = { preset: 'office', run: { seed: 1 } } as PartialRunConfig;
    let clearlyCells = 0, noClearlyCells = 0;
    for (const level of LEVELS) {
      const { stages } = levelRuns(clone(cfg), level);
      for (const [name, exp] of Object.entries(PS.meta.expected_rows as Record<string, any>)) {
        const delta: number[] = PS.rows.delta[name];
        for (const k of stages) {
          const row = rowAt(delta, k), before = JSON.stringify(row);
          const u = instability(rowStages(delta, k));
          expect(u.unstable, `${level} ${name} k ${k}: unstable`).toBe(exp.unstable[String(k)]);
          const want = exp.clearly[String(k)] as boolean;
          expect(ruleRow(row, k, u.unstable), `fixture self-check ${name} k ${k}: §11.6 rule`).toBe(want);
          const w = rowWording(row, { k, unstable: u.unstable });
          expect(JSON.stringify(row), `${level} ${name} k ${k}: row not mutated`).toBe(before);
          expect(rowVerdict(row), `${level} ${name} k ${k}: today's rowVerdict (fixture)`).toBe(exp.verdict[String(k)]);
          expect(w.verdict, `${level} ${name} k ${k}: verdict class unchanged`).toBe(rowVerdict(row));
          expect(w.clearly, `${level} ${name} k ${k}: clearly`).toBe(want);
          const word = row.better === true ? 'better' : 'worse';
          if (want) { expect(w.text, `${level} ${name} k ${k}: "clearly ${word}" shown`).toContain(`clearly ${word}`); clearlyCells++; }
          else { expect(w.text, `${level} ${name} k ${k}: no "clearly"`).not.toMatch(/clearly/i); noClearlyCells++; }
        }
      }
      for (const [name, exp] of Object.entries(PS.meta.expected_cards as Record<string, any>)) {
        const delta: number[] = PS.cards.delta[name];
        for (const k of stages) {
          const card = cardAt(delta, k), before = JSON.stringify(card);
          const u = instability(cardStages(delta, k));
          expect(u.unstable, `${level} ${name} k ${k}: unstable`).toBe(exp.unstable[String(k)]);
          const want = exp.clearly[String(k)] as boolean;
          expect(ruleCard(card, k, u.unstable), `fixture self-check ${name} k ${k}: §11.6 rule`).toBe(want);
          expect(card.status, `${level} ${name} k ${k}: today's card status (fixture)`).toBe(exp.status[String(k)]);
          const w = cardWording(card, { k, unstable: u.unstable });
          expect(JSON.stringify(card), `${level} ${name} k ${k}: card not mutated`).toBe(before);
          expect(w.status, `${level} ${name} k ${k}: card status unchanged`).toBe(card.status);
          expect(w.clearly, `${level} ${name} k ${k}: clearly`).toBe(want);
          if (want) { expect(w.text, `${level} ${name} k ${k}: "clearly ${card.status}" shown`).toContain(`clearly ${card.status}`); clearlyCells++; }
          else { expect(w.text, `${level} ${name} k ${k}: no "clearly"`).not.toMatch(/clearly/i); noClearlyCells++; }
        }
      }
    }
    // The CI-excludes-0-but-near-end-inside-band cases keep today's class without "clearly" (k 5 and 10).
    for (const k of [5, 10]) {
      const r = rowAt(PS.rows.delta.near, k);
      expect(r.d.clear && r.d.material !== false, `near k ${k}: today's clear, material difference`).toBe(true);
      expect(rowWording(r, { k, unstable: false }).verdict, `near k ${k}: "worse" kept`).toBe('worse');
      expect(rowWording(r, { k, unstable: false }).clearly, `near k ${k}: no "clearly"`).toBe(false);
      const c = cardAt(PS.cards.delta.card_near, k);
      expect(cardWording(c, { k, unstable: false }).status, `card_near k ${k}: "larger" kept`).toBe('larger');
      expect(cardWording(c, { k, unstable: false }).clearly, `card_near k ${k}: no "clearly"`).toBe(false);
    }
    expect(clearlyCells, 'cells with "clearly" exercised').toBeGreaterThan(0);
    expect(noClearlyCells, 'cells without "clearly" exercised').toBeGreaterThan(0);
  });

  it('fidelity.draft_labels_below_standard', () => {
    const L = PS.meta.labels as Record<string, string>;
    expect(stageLabel(1), 'k = 1 label').toBe(L['1']);
    expect(stageLabel(3), 'k = 3 label').toBe(L['3']);
    expect(stageLabel(5), 'k = 5: no draft label').toBeNull();
    expect(stageLabel(10), 'k = 10: no draft label').toBeNull();
    const outputs: { name: string; k: number; w: { label: string | null; text: string } }[] = [];
    for (const k of STAGE_SET) {
      for (const name of Object.keys(PS.rows.delta)) {
        const delta = PS.rows.delta[name] as number[];
        outputs.push({ name: `row ${name}`, k, w: rowWording(rowAt(delta, k), { k, unstable: instability(rowStages(delta, k)).unstable }) });
      }
      for (const name of Object.keys(PS.cards.delta)) {
        const delta = PS.cards.delta[name] as number[];
        outputs.push({ name: `card ${name}`, k, w: cardWording(cardAt(delta, k), { k, unstable: instability(cardStages(delta, k)).unstable }) });
      }
    }
    for (const { name, k, w } of outputs) {
      if (k < 5) {
        const lab = L[String(k)];
        expect(w.label, `${name} k ${k}: label`).toBe(lab);
        expect(w.text, `${name} k ${k}: rendered text carries the label`).toContain(lab);
        expect(`${w.text} ${w.label}`, `${name} k ${k}: no "clearly"`).not.toMatch(/clearly/i);
      } else {
        expect(w.label, `${name} k ${k}: no label`).toBeNull();
        expect(w.text, `${name} k ${k}: no Draft text`).not.toMatch(/Draft|no ± yet|provisional/);
      }
    }
    for (const r of [rowAt(PS.rows.delta.control, 1), rowAt(PS.rows.delta.control, 3)]) expect(r.d.verdict, 'simulated row is not exact').not.toBe('geometry: exact');
    // Geometry answers carry no label at any stage.
    const g = geometryRow(), gc = geometryCard();
    expect(g.d.verdict, 'geometry row is exact').toBe('geometry: exact');
    expect(gc.status, 'geometry card status').toBe('larger');
    for (const k of STAGE_SET) {
      const wr = rowWording(g, { k, unstable: false }), wc = cardWording(gc, { k, unstable: false });
      for (const [what, w] of [['geometry row', wr], ['geometry card', wc]] as const) {
        expect(w.label, `${what} k ${k}: no label`).toBeNull();
        expect(w.text, `${what} k ${k}: no Draft text`).not.toMatch(/Draft|no ± yet|provisional|direction only/);
      }
      expect(wr.verdict, `geometry row k ${k}: class unchanged`).toBe(rowVerdict(g));
      expect(wc.status, `geometry card k ${k}: status unchanged`).toBe(gc.status);
    }
  });
});
