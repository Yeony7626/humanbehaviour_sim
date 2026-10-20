// Plan A/B view (architecture node UI "plan A/B at same scenario"; P6 rework scorecard). Two plan options under one run
// config (so one §2.4 scenario), the same N paired seeds (default 5, spec §13 P5) and build. `abCompare` refuses a
// different scenario (E_AB_SCENARIO), seed list or build (E_AB_PAIRING) or preset (E_AB_PRESET). Scorecard: one row per
// design-question metric — A, B, Δ = B − A with its paired-seed CI, Δ %, clear difference vs within noise; delta maps on
// one 1 m grid with shared scales.
// P6 visual review round 4: totals that scale with headcount are descriptive (no verdict) and the per-arrived-person row
// carries it; Δ % blank for % rows; one rounding rule; a plain intro and a per-question better / worse / same strip with
// ▲ / ▼ in the B − A pair (R4-FIX6); plan display names (R4-FIX6f). Delta maps per 100 people who arrived by default,
// the largest difference ringed and printed from the drawn aggregate, a fixed walk domain, labels that never print a
// zero and stay readable on dark fills (R4-FIX7), and a room click giving A · B · B − A (R4-FIX1e).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PartialRunConfig, Plan } from '@behavior-sim/sim-core';
import { abCompare, type AbResult } from './compare';
import { PLANS, SCENES } from '../app/scenes';
import { fmt } from '../charts/core';
import { kindOfUnit, meanCiParts, type NumKind } from '../charts/format';
import { downloadText } from '../export/download';
import { toCsv } from '../export/csv';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from '../app/design/seedSet';
import { amenityLabel, PER_PERSON_HOUR_HOW, PER_PH, PS_DAY, QUESTIONS, worstElement, type DesignModel, type MetricDef, type Question } from '../app/design/model';
import { fmtStat, pairedDelta, statOf, type Delta, type Stat } from '../app/design/stats';
import { metricText } from '../app/DesignPanels';
import { overUtilised, OVER_NOTE } from '../charts/MetricTiles';
import { drawPlan, drawPlanLabels, drawWalls } from '../layers/plan';
import { aggregateDelta, BETTER_WORSE, cellRoomIndex, CORE_DELTA_ALPHA, CORE_DELTA_S, deltaExtent, deltaFill, drawField, encounterField, MORE_LESS, presenceField, seqRamp, seqTop, topCell, unionGrid, wcMask, type AggArea } from '../layers/delta';
import { zoneTile } from '@behavior-sim/sim-core';
import { drawScaleBar, walkColour, walkScaleFor, walkValues } from '../layers/design';
import { labelAnchor } from '../layers/plan';
import { isWc } from '../app/design/model';
import { displayName } from '../app/names';
import { PlanTips, usePlanTips } from '../view/PlanTips';
import { toWorld } from '../view/transform';
import { fitView, toScreen, type View } from '../view/transform';
import { DELTA_BETTER, DELTA_WORSE, INK, luminance, PLAN as PLAN_INK, SELECTION, WHITE } from '../view/theme';
import type { CellGrid } from '../layers/grid';
import { AbFlow, planShort } from './AbFlow';
import { RunProgress } from '../app/RunProgress';
import { deskName, roomName, verticalName } from '../app/names';
import { perRun } from '../app/design/findings';

/** Plan key (PLANS) of a scene's plan, and its A/B partner (R2F8c). */
export function planPair(sceneId: string): { a: string; b: string } | null {
  const sc = SCENES.find((s) => s.id === sceneId);
  const a = sc && Object.entries(PLANS).find(([, p]) => p.json === sc.plan)?.[0];
  return a && sc?.abPartner ? { a, b: sc.abPartner } : null;
}

/** Scenario label of a scene (R4-FIX6f): the scenario part of its name ("office day"), never the plan option. */
export const scenarioLabel = (name: string) => { const p = name.split(' · '); return p.length >= 3 ? p.slice(2).join(' · ') : name; };
/** Scenes that differ only by plan collapse into one scenario entry (the first). */
function scenarioOptions() {
  const seen = new Map<string, string>();
  for (const s of SCENES.filter((x) => !x.config.population)) { const k = `${scenarioLabel(s.name)}|${JSON.stringify(s.config)}`; if (!seen.has(k)) seen.set(k, s.id); }
  return [...seen.values()].map((id) => ({ id, label: scenarioLabel(SCENES.find((s) => s.id === id)!.name) }));
}
const canonicalScenario = (id: string) => { const s = SCENES.find((x) => x.id === id); if (!s) return id; const k = `${scenarioLabel(s.name)}|${JSON.stringify(s.config)}`; return SCENES.find((x) => !x.config.population && `${scenarioLabel(x.name)}|${JSON.stringify(x.config)}` === k)?.id ?? id; };

/** A/B view. Stays mounted while another tab shows (App hides it), so a running or finished comparison survives a tab
 *  switch (R2F8b); plans and scenario start from the review scene and its A/B partner (R2F8c). */
export function AbView({ env, reviewScene, onRunning, onFlowTops }: { env: { build_hash: string; engine: string }; reviewScene?: string; onRunning?: (on: boolean) => void; /** Peak-hour flow tops per plan id, for the single-plan ghost reference (R3-FIX10). */ onFlowTops?: (t: Record<string, number>) => void }) {
  const init = (reviewScene && planPair(reviewScene)) || { a: 'office-floor', b: 'office-floor-cafe-moved' };
  const scenarioOf = (id?: string) => canonicalScenario(id && SCENES.some((s) => s.id === id && !s.config.population) ? id : 'office-day');
  const [planA, setPlanA] = useState(init.a);
  const [planB, setPlanB] = useState(init.b);
  const [sceneId, setSceneId] = useState(() => scenarioOf(reviewScene));
  const [nSeeds, setNSeeds] = useState(DEFAULT_SEEDS);
  const [sets, setSets] = useState<[SeedSet, SeedSet] | null>(null);
  const [result, setResult] = useState<AbResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const scene = SCENES.find((s) => s.id === sceneId)!;

  useEffect(() => { if (!sets) return; const a = sets[0].onChange(() => setTick((n) => n + 1)), b = sets[1].onChange(() => setTick((n) => n + 1)); return () => { a(); b(); }; }, [sets]);
  // Cancel only when the view really goes away (page unload / a new run), never on a tab switch (the view stays mounted).
  const setsRef = useRef(sets); setsRef.current = sets;
  useEffect(() => () => { setsRef.current?.[0].cancel(); setsRef.current?.[1].cancel(); }, []);
  // Follow the review scene until a comparison has been run (R2F8c).
  useEffect(() => {
    if (sets || !reviewScene) return;
    const pp = planPair(reviewScene);
    if (pp) { setPlanA(pp.a); setPlanB(pp.b); }
    setSceneId(scenarioOf(reviewScene));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewScene]);

  const run = async () => {
    sets?.[0].cancel(); sets?.[1].cancel();
    setError(null); setResult(null);
    const seeds = seedsFrom(1, nSeeds);
    const config: PartialRunConfig = { ...scene.config, run: { ...scene.config.run!, seed: seeds[0] } };
    const a = new SeedSet(PLANS[planA].json, config, seeds, env, 'ab-A'), b = new SeedSet(PLANS[planB].json, config, seeds, env, 'ab-B');
    a.trajectoriesFirst = b.trajectoriesFirst = true; // time-lapse and trails of seed 1 in the flow panes
    setSets([a, b]);
    await Promise.all([a.run(), b.run()]);
    const err = a.state.phase === 'error' ? a.state.message : b.state.phase === 'error' ? b.state.message : null;
    if (err) { setError(err); return; }
    try { setResult(abCompare({ config, records: a.runs.map((r) => r.record) }, { config, records: b.runs.map((r) => r.record) })); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const running = !!sets && sets.some((s) => s.state.phase === 'running' || s.state.phase === 'analysing');
  useEffect(() => { onRunning?.(running); }, [running, onRunning]);
  const ma = sets?.[0].model, mb = sets?.[1].model;
  useEffect(() => {
    if (!result || !sets) return;
    const t: Record<string, number> = {};
    for (const s of sets) if (s.plan && s.flow) t[s.plan.id] = s.flow.views.peak.flowMax;
    onFlowTops?.(t);
  }, [result, sets, onFlowTops]);
  return (
    <div className="ab">
      <div className="ab-form">
        <label>Plan A <select value={planA} onChange={(e) => setPlanA(e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Plan B <select value={planB} onChange={(e) => setPlanB(e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Scenario &amp; population <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{scenarioOptions().map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label>Seeds (paired) <input type="number" min={1} max={20} value={nSeeds} onChange={(e) => setNSeeds(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} style={{ width: 60 }} /></label>
        <button className="primary" disabled={running} onClick={run}>{running ? 'running…' : 'Run A/B'}</button>
      </div>
      {running && sets && <RunProgress title={`Simulating plan A and plan B, ${sets[0].seeds.length} seeds each × ${fmt(sets[0].duration / 3600 || 12, 0)} h`} sets={sets} labels={['A', 'B']} />}
      {error && <div className="error"><b>Refused:</b> {error}</div>}
      {result && ma && mb && <Scorecard r={result} a={ma} b={mb} />}
      {result && sets && sets[0].flow && sets[1].flow && <AbFlow a={sets[0]} b={sets[1]} start_s={result.scenario.window.start_s} arrived={[ma?.people.arrived_distinct ?? [], mb?.people.arrived_distinct ?? []]} />}
      {result && ma && mb && sets && <DeltaMaps a={ma} b={mb} runsA={sets[0].runs} runsB={sets[1].runs} />}
    </div>
  );
}

/** One scorecard row: a registry metric, or its per-person companion (`perPerson`: 'arrived' = per person who arrived,
 *  the primary row with the verdict; 'present' = per mean person present, grey, no verdict), or n/a on one level.
 *  `descriptive`: a total that scales with headcount — shown, never a verdict (R4-FIX6a). */
interface Row { key: string; def: MetricDef; label: string; unit: string; sa?: Stat; sb?: Stat; d: Delta; better: boolean | null; perPerson?: 'arrived' | 'present'; na?: string; descriptive?: boolean }

/** Unit of a total divided by people ("person-seconds lost a day" ÷ people = "s a day per person"). */
export const perPersonUnit = (u: string) => (u === PS_DAY ? 's lost a day per person' : u === 'per day' ? 'per person per day' : `${u} per person`);
/** A def gets per-person companions when it is a headcount total and not already per area (R3-FIX3). */
export const hasPerPerson = (def: MetricDef) => !!def.total && !/100 m²/.test(def.unit);
/** Per seed (paired): value_i ÷ denominator_i (NaN where the denominator is missing or 0). */
export const perSeed = (values: readonly number[], den: readonly number[]) => values.map((v, i) => (den[i] > 0 ? v / den[i] : NaN));
/** Δ of a share row in percentage points (R3-FIX3 ii). */
export const deltaUnit = (def: MetricDef) => (def.unit === '%' ? ' percentage points' : '');
/** Δ % is left blank for % rows (a difference of percentages is in pp, R4-FIX6b). */
export const showRel = (def: MetricDef) => def.unit !== '%';
const BETTER_GLYPH = { lower: ['↓', 'lower is better'], higher: ['↑', 'higher is better'] } as const;

/** The one verdict of a scorecard row (R5-FIX8): the rendered cell AND the tally use it. A total that scales with
 *  headcount, an informational or secondary row, a row without a direction and desk utilisation (the scenario drives it)
 *  are descriptive: a grey tag, no pill, out of the tally. */
export type RowVerdict = 'better' | 'worse' | 'same' | 'descriptive' | 'secondary' | 'na' | 'none';
export function rowVerdict(x: Pick<Row, 'def' | 'better' | 'perPerson' | 'na' | 'descriptive' | 'd'>): RowVerdict {
  if (x.na) return 'na';
  if (x.perPerson === 'present') return 'secondary';
  if (x.descriptive || x.def.info || !x.def.better || x.def.key.startsWith('utilisation')) return 'descriptive';
  if (x.d.verdict === 'no data' || x.d.verdict === 'single seed') return 'none';
  return x.better === true ? 'better' : x.better === false ? 'worse' : 'same';
}
/** The per-question summary (R4-FIX6e; R5-FIX8 from `rowVerdict`, the same predicate as the cells): ▲ B better / ▼ B
 *  worse / = same. */
export function questionTally(rows: readonly Pick<Row, 'def' | 'better' | 'perPerson' | 'na' | 'descriptive' | 'd'>[], q: Question): { better: number; worse: number; same: number } {
  const t = { better: 0, worse: 0, same: 0 };
  for (const x of rows) {
    if (x.def.q !== q) continue;
    const v = rowVerdict(x);
    if (v === 'better') t.better++; else if (v === 'worse') t.worse++; else if (v === 'same') t.same++;
  }
  return t;
}
/** What a row is about, in words for the question sentence (R5-FIX8). */
export function rowPhrase(def: MetricDef): string {
  const m = /^amenity_(.+)_(mean|p90)_s$/.exec(def.key);
  if (m) return m[2] === 'mean' ? `walks to the ${amenityLabel(m[1])}` : `the longest walks to the ${amenityLabel(m[1])}`;
  const P: Record<string, string> = {
    core_walk_mean_s: 'walks to cores', core_walk_p90_s: 'the longest walks to cores', core_cross_share: 'desks crossing the plate', lift_wait_mean_s: 'lift waits', lift_wait_p95_s: 'long lift waits',
    queue_delay_total_ps: 'time lost queueing', queue_delay_worst_ps: 'time lost at the worst element', queue_max: 'the longest queue', queue_wait_mean_s: 'queue waits', queue_wait_p95_s: 'long queue waits',
    rooms_over_capacity: 'rooms over capacity', encounters_per_ph: 'encounters', chance_encounters_per_person_hour: 'chance encounters', copresence_share: 'sitting near a teammate', copresence_per_100m2: 'people sitting near a teammate per 100 m²',
  };
  return P[def.key] ?? def.label.toLowerCase();
}
const uniqWords = (xs: string[]) => [...new Set(xs)];
const listWords = (xs: readonly string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** One sentence per question from its rows (R5-FIX8): "Q1: B is better on walks to cores; worse on lift waits; the
 *  rest is the same". */
export function questionSentence(rows: readonly Row[], q: Question): string {
  const mine = rows.filter((x) => x.def.q === q), v = (k: RowVerdict) => uniqWords(mine.filter((x) => rowVerdict(x) === k).map((x) => rowPhrase(x.def)));
  const b = v('better'), w = v('worse'), same = mine.filter((x) => rowVerdict(x) === 'same').length;
  if (!b.length && !w.length) return `Q${q}: ${same ? 'no clear difference between A and B' : 'descriptive rows only, no verdict'}.`;
  return `Q${q}: ${[b.length ? `B is better on ${listWords(b)}` : '', w.length ? `${b.length ? 'worse' : 'B is worse'} on ${listWords(w)}` : '', same ? 'the rest is the same' : ''].filter(Boolean).join('; ')}.`;
}

export function Scorecard({ r, a, b }: { r: AbResult; a: DesignModel; b: DesignModel }) {
  const defs = new Map<string, MetricDef>();
  for (const d of [...a.defs, ...b.defs]) if (!defs.has(d.key)) defs.set(d.key, d);
  const singleLevel = a.people.levels === 1 && b.people.levels === 1;
  const verdictOf = (def: MetricDef, d: Delta) => (!def.better || def.info || !d.clear ? null : def.better === 'lower' ? d.mean < 0 : d.mean > 0);
  const hours = (a.config.run.duration_s ?? 0) / 3600;
  const rows: Row[] = [];
  for (const def of [...defs.values()].filter((d) => a.metrics[d.key] || b.metrics[d.key])) {
    if (def.multiLevel && singleLevel) {
      rows.push({ key: def.key, def, label: def.label, unit: def.unit, d: { mean: NaN, ci: NaN, rel: NaN, clear: false, verdict: 'no data' }, better: null, na: 'n/a: single level modelled' });
      continue;
    }
    const d = pairedDelta(a.values[def.key] ?? [], b.values[def.key] ?? [], def.kind === 'geometry');
    const per = hasPerPerson(def);
    const wa = def.key === 'queue_delay_worst_ps' ? worstElement(a) : null, wb = def.key === 'queue_delay_worst_ps' ? worstElement(b) : null;
    const base = wa || wb ? `${def.label} (A: ${wa?.name ?? 'none'} · B: ${wb?.name ?? 'none'})` : def.label;
    const label = def.total ? `${base} — total` : base;
    // A total that scales with headcount is descriptive (R4-FIX6a): its per-arrived-person row below carries the verdict.
    rows.push({ key: def.key, def, label, unit: def.unit, sa: a.metrics[def.key], sb: b.metrics[def.key], d, better: def.total ? null : verdictOf(def, d), descriptive: !!def.total });
    if (per) {
      const va = perSeed(a.values[def.key] ?? [], a.people.arrived_distinct ?? []), vb = perSeed(b.values[def.key] ?? [], b.people.arrived_distinct ?? []), dp = pairedDelta(va, vb);
      rows.push({ key: `${def.key}__per_arrived_person`, def, label: `${base} — per person who arrived`, unit: perPersonUnit(def.unit), sa: statOf(va), sb: statOf(vb), d: dp, better: verdictOf(def, dp), perPerson: 'arrived' });
      const pa = perSeed(a.values[def.key] ?? [], a.people.present_mean), pb = perSeed(b.values[def.key] ?? [], b.people.present_mean), dq = pairedDelta(pa, pb);
      rows.push({ key: `${def.key}__per_present_person`, def, label: `${base} — per mean person present (concurrent)`, unit: perPersonUnit(def.unit), sa: statOf(pa), sb: statOf(pb), d: dq, better: null, perPerson: 'present' });
    }
  }
  const verdictText = (x: Row) => { const v = rowVerdict(x); return v === 'better' ? 'B better' : v === 'worse' ? 'B worse' : v === 'same' ? 'same' : v === 'secondary' ? 'secondary: no verdict' : v === 'descriptive' ? 'descriptive: no verdict' : v === 'none' ? `no verdict (${x.d.verdict})` : 'n/a'; };
  const csv = () => downloadText('ab-scorecard.csv', toCsv(['question', 'metric', 'kind', 'a_mean', 'a_ci', 'b_mean', 'b_ci', 'delta', 'delta_ci', 'delta_rel', 'verdict', 'seeds', 'a_display', 'b_display', 'delta_display'],
    rows.map((x) => [x.def.q, x.key, x.def.kind, x.sa?.mean ?? NaN, x.sa?.ci ?? NaN, x.sb?.mean ?? NaN, x.sb?.ci ?? NaN, x.d.mean, x.d.ci, x.d.rel, x.na ?? verdictText(x), r.seeds.join(' '), x.na ? '' : String(cell(x, x.sa)), x.na ? '' : String(cell(x, x.sb)), x.na ? '' : delta(x)])));
  const kindOf = (x: Row): NumKind => (x.def.unit === '%' ? 'pct' : x.perPerson ? 'sig' : kindOfUnit(x.def.unit));
  const cell = (x: Row, s?: Stat) => (x.perPerson ? (s ? fmtStat(s, '', 2, x.def.scale ?? 1, 'sig') : '—') : metricText(x.def, s));
  /** Decimals of the A and B values as printed (R5-FIX8: the Δ is printed at that place). */
  const decOf = (x: Row, st?: Stat) => { if (!st || !Number.isFinite(st.mean)) return 0; const sc = x.def.scale ?? 1; const [m] = meanCiParts(st.mean * sc, st.exact || !(st.n > 1) ? NaN : st.ci * sc, kindOf(x)); return m.includes('.') ? m.length - m.indexOf('.') - 1 : 0; };
  const delta = (x: Row) => {
    const sc = x.def.scale ?? 1, d = x.d;
    if (!Number.isFinite(d.mean)) return '—';
    // One rounding rule (R5-FIX9) at the decimal place of the values (R5-FIX8: "−0.5 s", "+0.7 s"), extended only until
    // the CI shows a digit; % rows in percentage points.
    const hasCi = Number.isFinite(d.ci) && d.ci > 0;
    const [m, c] = meanCiParts(d.mean * sc, hasCi ? d.ci * sc : NaN, kindOf(x), -Infinity, Math.max(decOf(x, x.sa), decOf(x, x.sb)));
    const sign = m.startsWith('-') ? `−${m.slice(1)}` : `+${m}`;
    return `${sign}${hasCi ? ` ± ${c}` : ''}${deltaUnit(x.def)}`;
  };
  const verdictTitle = (x: Row) => { const v = rowVerdict(x); return v === 'secondary' ? 'secondary row: per mean person present (concurrent), no verdict'
    : v === 'descriptive' ? (x.descriptive ? 'a total that scales with headcount: descriptive, no better / worse; read the per-person row below' : x.def.key.startsWith('utilisation') ? 'desk utilisation follows the scenario (people per desk), not the plan: descriptive' : 'no better direction: descriptive')
    : v === 'better' || v === 'worse' ? (x.d.verdict === 'geometry: exact' ? 'plan geometry: no seed variance, the difference is exact' : `the ${r.seeds.length} paired runs agree: the 95 % CI of B − A excludes 0`)
    : v === 'same' ? 'the paired runs do not show a difference: the 95 % CI of B − A includes 0, or the geometry is equal'
    : v === 'none' ? 'one seed or no data: no CI, no verdict' : 'n/a'; };
  const nameA = planShort(a.plan.id), nameB = planShort(b.plan.id);
  const totals = ([1, 2, 3, 4] as Question[]).reduce((t, q) => { const x = questionTally(rows, q); return { better: t.better + x.better, worse: t.worse + x.worse, same: t.same + x.same }; }, { better: 0, worse: 0, same: 0 });
  return (
    <section className="panel">
      <header className="row">
        <div>
          <h3>Scorecard · A: {nameA} vs B: {nameB}</h3>
          {/* A plain intro (R4-FIX6d); the statistics in "how computed". */}
          <p className="sub">Same people, same day, only the plan differs; better / worse only where the {r.seeds.length} paired runs agree; A seats {a.people.desks}, B {b.people.desks}, so compare the per-person rows. ↓ lower is better, ↑ higher is better (no arrow: descriptive).</p>
        </div>
        <button className="ghost" onClick={csv}>CSV</button>
      </header>
      {/* The bottom line (R5-FIX8): two lines built from the question sentences, on the per-person basis. */}
      <div className="bottomline">
        <p><b>Bottom line (per person who arrived):</b> B is better on {totals.better} of {totals.better + totals.worse + totals.same} rows with a verdict, worse on {totals.worse}, the same on {totals.same}.</p>
        <p>{([1, 2, 3, 4] as Question[]).map((q) => questionSentence(rows, q)).filter((x) => /better|worse/.test(x)).join(' ') || 'No question shows a clear difference between A and B.'}</p>
      </div>
      <PeopleHeader a={a} b={b} r={r} />
      {([1, 2, 3, 4] as Question[]).map((q) => {
        const t = questionTally(rows, q);
        return (
          <div key={q} className="table-wrap score">
            {/* Per-question sentence and strip (R4-FIX6e, R5-FIX8): the same predicate as the cells. */}
            <p className="qsentence">{questionSentence(rows, q)}</p>
            <p className="tally"><b>Q{q}:</b> <span style={{ color: DELTA_BETTER }}>▲ B better on {t.better}</span>, <span style={{ color: DELTA_WORSE }}>▼ worse on {t.worse}</span>, = same on {t.same} <span className="muted">(per-person rows; grey rows are descriptive)</span></p>
            <table>
              <thead><tr><th>Q{q} · {QUESTIONS[q].title}</th><th>A</th><th>B</th><th>Δ (B − A)</th><th>verdict</th><th>Δ %</th></tr></thead>
              <tbody>{rows.filter((x) => x.def.q === q).map((x) => {
                const { def, d, better } = x;
                const flag = !x.perPerson && (overUtilised(def.key, a.metrics[def.key]?.mean ?? 0) || overUtilised(def.key, b.metrics[def.key]?.mean ?? 0));
                const verdict = rowVerdict(x);
                const g = def.better && verdict !== 'descriptive' ? BETTER_GLYPH[def.better] : null;
                if (x.na) return (
                  <tr key={x.key} className="na"><td>{x.label} <span className="muted">[{x.unit}]</span></td><td colSpan={5} className="muted">{x.na} (plans A and B have one level each; the stair-share row below still applies to any level change)</td></tr>
                );
                return (
                  <tr key={x.key} title={flag ? OVER_NOTE : undefined} className={x.perPerson === 'present' ? 'pp secondary' : x.perPerson === 'arrived' ? 'pp primary' : verdict === 'descriptive' ? 'descriptive' : undefined}>
                    <td>{x.label}{g && <span className="better" title={g[1]}> {g[0]}</span>} <span className="muted">[{x.unit}]</span>{flag ? <span className="flag"> ⚠ &gt; 100 %</span> : null}</td>
                    <td>{cell(x, x.sa)}</td>
                    <td>{cell(x, x.sb)}</td>
                    <td>{delta(x)}</td>
                    <td title={verdictTitle(x)} data-verdict={verdict}>{verdict === 'secondary' ? <span className="muted">— (secondary)</span> : verdict === 'descriptive' ? <i className="chip-desc">descriptive</i>
                      : verdict === 'better' ? <b className="good" style={{ color: DELTA_BETTER }}>▲ B better</b> : verdict === 'worse' ? <b className="bad" style={{ color: DELTA_WORSE }}>▼ B worse</b>
                      : verdict === 'same' ? <span className="same">= same</span> : <span className="muted">no verdict ({d.verdict})</span>}</td>
                    <td>{showRel(def) && Number.isFinite(d.rel) ? `${d.rel >= 0 ? '+' : ''}${fmt(100 * d.rel, 0)} %` : ''}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        );
      })}
      <details className="how"><summary>how computed</summary>
        <p>Both sides use the same run config, so the same scenario; only the plan differs. {PER_PERSON_HOUR_HOW(Number(fmt(hours, 0)))} Rows in {PER_PH}. Seeds [{r.seeds.join(', ')}] are paired: Δ is computed per seed (B − A) and its 95 % CI is t₀.₉₇₅ × sd(Δ) / √N. A row is ▲ B better or ▼ B worse when that CI excludes 0, otherwise = same; plan-geometry rows (walk times) have no seed variance and are exact. One seed = no CI, labelled. Build {r.build_hash} · day {r.scenario.day_type} · window {fmt(r.scenario.window.start_s / 3600)}–{fmt(r.scenario.window.end_s / 3600)} h · whole run. Numbers: the mean to 3 significant figures and the CI at the mean's decimal place; people to 1 decimal; percentages whole.</p>
      </details>
    </section>
  );
}

/** Denominators of both options (DS2): desks, people present, NIA. Totals in the rows below scale with these. */
function PeopleHeader({ a, b }: { a: DesignModel; b: DesignModel; r: AbResult }) {
  const st = (v: number[] | undefined) => statOf(v ?? []);
  // One mean ± CI formatter for this table and the scorecard (R4-FIX6c): people to 1 decimal.
  const fmtS = (s: Stat) => (Number.isFinite(s.mean) ? fmtStat(s, '', 1, 1, 'people').replace(' (1 seed)', '') : '—');
  const row = (label: string, title: string, fa: string, fb: string) => <tr title={title}><td>{label}</td><td>{fa}</td><td>{fb}</td></tr>;
  return (
    <div className="table-wrap score people">
      <table>
        <thead><tr><th>Denominators</th><th>A: {planShort(a.plan.id)}</th><th>B: {planShort(b.plan.id)}</th></tr></thead>
        <tbody>
          {row('desks', 'anchors (desks) in the plan', String(a.people.desks), String(b.people.desks))}
          {row('people who arrived (distinct, per day)', 'distinct people in the event log per seed (a lunch re-entry counts once, a no-show not at all), mean ± 95 % CI over the seeds: the denominator of every "per person who arrived" row', fmtS(st(a.people.arrived_distinct)), fmtS(st(b.people.arrived_distinct)))}
          {row('arrivals including returns from lunch', 'building entries per seed, re-entries after lunch or errands included (run record population.arrived)', fmtS(st(a.people.entries)), fmtS(st(b.people.entries)))}
          {row('mean people present (concurrent)', 'Σ per-room mean occupancy over the run window, mean ± 95 % CI over the seeds', fmtS(st(a.people.present_mean)), fmtS(st(b.people.present_mean)))}
          {row('peak people present', 'most people in the rooms at once over the 15-min observer snapshots, mean ± 95 % CI over the seeds', fmtS(st(a.people.present_peak)), fmtS(st(b.people.present_peak)))}
          {row('NIA', 'Σ room area of the modelled levels, circulation included (net internal area as drawn)', `${fmt(a.people.nia_m2, 0)} m²`, `${fmt(b.people.nia_m2, 0)} m²`)}
        </tbody>
      </table>
    </div>
  );
}

type FieldId = 'presence' | 'encounters' | 'core';

/** Area of a polygon [m²]. */
const areaOf = (p: readonly (readonly [number, number])[]) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
/** Labels of a B − A map (R4-FIX7d): rooms of at least LABEL_MIN_M2 or the top LABEL_TOP differences; a value whose |Δ|
 *  rounds to 0 at display precision is never printed. */
export const LABEL_MIN_M2 = 12, LABEL_TOP = 5;
export function labelledAreas(areas: readonly AggArea[], digits: number): Set<string> {
  const shown = (v: number) => Number(Math.abs(v).toFixed(digits)) !== 0;
  const top = new Set([...areas].filter((x) => shown(x.value)).sort((p, q) => Math.abs(q.value) - Math.abs(p.value)).slice(0, LABEL_TOP).map((x) => x.key));
  return new Set(areas.filter((x) => shown(x.value) && (top.has(x.key) || (x.poly ? areaOf(x.poly) >= LABEL_MIN_M2 : (x.box?.[2] ?? 0) ** 2 >= LABEL_MIN_M2))).map((x) => x.key));
}
/** The largest drawn difference and, when the ramp clips it, the clip sentence (R4-FIX7b). */
export function largestText(m: { value: number; name: string } | null, ext: number, unit: string, digits: number): string {
  if (!m || !m.value) return '';
  const s = (x: number) => `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), digits)}`;
  const clipped = Math.abs(m.value) > ext * (1 + 1e-9);
  return `${clipped ? `Colour clipped at ±${fmt(ext, digits)} ${unit}; largest` : 'Largest difference'}: ${s(m.value)} ${unit} in ${m.name} (ringed on the B − A map).`;
}

/**
 * Delta maps (P6 review round 1, V2 / A9 / DS11; round 3, R3-FIX8 / R3-FIX7 / R3-FIX3 i; round 4, R4-FIX7). A and B on the
 * field's own sequential ramp (presence heat, encounters), top = the 98th percentile of the non-zero cells of both;
 * presence and encounters per 100 people who arrived by default ("scale: total | per 100"). B − A aggregated to B's named
 * rooms, or to desk zones where no room applies. Better / worse hues only for a normalised scored field (walk to core;
 * encounters per 100): blue = better for B, brown = worse. Presence and totals are descriptive: grey = less in B, ink =
 * more. Walk to core on a fixed ±10 s domain at 60 % opacity, shading clipped to the desk rooms. The largest difference
 * named in the sentence is ringed and printed on the map. A room click gives A · B · B − A.
 */
function DeltaMaps({ a, b, runsA, runsB }: { a: DesignModel; b: DesignModel; runsA: Parameters<typeof presenceField>[0]; runsB: Parameters<typeof presenceField>[0] }) {
  const levels = [...new Set([...a.plan.levels, ...b.plan.levels].map((l) => l.id))];
  const [level, setLevel] = useState(() => levels.find((l) => a.static.core.rows.some((r) => r.level === l)) ?? levels[0]);
  const [field, setField] = useState<FieldId>('core');
  const [showWc, setShowWc] = useState(false);
  const [relBins, setRelBins] = useState(false);
  const [per, setPer] = useState<'total' | 'per100'>('per100');
  const arrA = statOf(a.people.arrived_distinct).mean, arrB = statOf(b.people.arrived_distinct).mean, canNorm = arrA > 0 && arrB > 0;
  const per100 = per === 'per100' && canNorm && field !== 'core';
  const g = useMemo(() => unionGrid([a.plan, b.plan], level), [a, b, level]);
  const roomsA = useMemo(() => a.plan.rooms.filter((r) => r.level === level), [a, level]), roomsB = useMemo(() => b.plan.rooms.filter((r) => r.level === level), [b, level]);
  const idx = useMemo(() => (g ? { a: cellRoomIndex(g, roomsA), b: cellRoomIndex(g, roomsB) } : null), [g, roomsA, roomsB]);
  const T = zoneTile(b.plan);
  // Better / worse only for a normalised scored field (R4-FIX7a): encounters per 100; totals and presence descriptive.
  const better: 'lower' | 'higher' | null = field === 'core' ? 'lower' : field === 'encounters' && per100 ? 'higher' : null;
  const data = useMemo(() => {
    if (!g || !idx || field === 'core') return null;
    const wb = wcMask(idx.b, roomsB), mask = field === 'encounters' && !showWc ? Uint8Array.from(wcMask(idx.a, roomsA), (x, i) => x | wb[i]) : undefined;
    const raw = (m: DesignModel, runs: typeof runsA) => (field === 'presence' ? presenceField(runs, level, g) : encounterField(m, level, g, 'pc'));
    const fa = raw(a, runsA), fb = raw(b, runsB);
    if (per100) { const ka = 100 / arrA, kb = 100 / arrB; for (let i = 0; i < fa.length; i++) { fa[i] *= ka; fb[i] *= kb; } }
    if (mask) for (let i = 0; i < mask.length; i++) if (mask[i]) { fa[i] = 0; fb[i] = 0; }
    const d = Float64Array.from(fa, (x, i) => fb[i] - x);
    const how = field === 'presence' ? 'mean' : 'sum';
    const areas = aggregateDelta(d, g, roomsB, idx.b, how, T, (r) => roomName(b.plan, r.id), mask);
    const aggA = aggregateDelta(fa, g, roomsB, idx.b, how, T, (r) => roomName(b.plan, r.id), mask), aggB = aggregateDelta(fb, g, roomsB, idx.b, how, T, (r) => roomName(b.plan, r.id), mask);
    const ext = Math.max(1e-9, deltaExtent(areas.map((x) => x.value)) || Math.max(0, ...areas.map((x) => Math.abs(x.value))));
    return { fa, fb, d, mask, top: seqTop([fa, fb], mask), topA: topCell(fa, mask), topB: topCell(fb, mask), areas, aggA: new Map(aggA.map((x) => [x.key, x.value])), aggB: new Map(aggB.map((x) => [x.key, x.value])), ext, full: Math.max(0, ...areas.map((x) => Math.abs(x.value))) };
  }, [g, idx, field, level, a, b, runsA, runsB, showWc, roomsA, roomsB, T, per100, arrA, arrB]);
  // Desk walk-time deltas: anchors matched by id, else by position within 0.5 m (A).
  const desks = useMemo(() => {
    const ra = a.static.core.rows.filter((r) => r.level === level), rb = b.static.core.rows.filter((r) => r.level === level);
    return rb.map((r) => {
      const m = ra.find((x) => x.anchor === r.anchor) ?? ra.find((x) => Math.hypot(x.point[0] - r.point[0], x.point[1] - r.point[1]) < 0.5);
      return { point: r.point, a: m?.core?.s, b: r.core?.s };
    });
  }, [a, b, level]);
  const matched = desks.filter((x) => x.a !== undefined && x.b !== undefined);
  // Walk to core on a fixed domain (R4-FIX7c): ±10 s, no neutral band until the owner sets materiality.
  const dExt = CORE_DELTA_S;
  // Desk zones (B's desks moved: fewer than half match): squares of zoneTile m, mean walk of B's desks minus A's in each.
  const zones = useMemo(() => {
    if (!g || matched.length >= 0.5 * desks.length) return null;
    const key = (p: [number, number]) => `${Math.floor((p[0] - g.x0) / T)}:${Math.floor((p[1] - g.y0) / T)}`;
    const acc = new Map<string, { sa: number; na: number; sb: number; nb: number }>();
    const add = (p: [number, number], s: number, side: 'a' | 'b') => { const k = key(p), z = acc.get(k) ?? acc.set(k, { sa: 0, na: 0, sb: 0, nb: 0 }).get(k)!; if (side === 'a') { z.sa += s; z.na++; } else { z.sb += s; z.nb++; } };
    for (const r of a.static.core.rows) if (r.level === level && r.core) add(r.point, r.core.s, 'a');
    for (const r of b.static.core.rows) if (r.level === level && r.core) add(r.point, r.core.s, 'b');
    const out = [...acc.entries()].filter(([, z]) => z.na && z.nb).map(([k, z]) => { const [i, j] = k.split(':').map(Number); return { x0: g.x0 + i * T, y0: g.y0 + j * T, T, d: z.sb / z.nb - z.sa / z.na, na: z.na, nb: z.nb, ma: z.sa / z.na, mb: z.sb / z.nb }; });
    return { cells: out, ext: CORE_DELTA_S };
  }, [g, a, b, level, matched.length, desks.length, T]);
  const sc = useMemo(() => walkScaleFor([...walkValues(a, 1), ...walkValues(b, 1)], 1, relBins), [a, b, relBins]);
  const n = a.n, perR = perRun(a.config), norm = per100 ? ' per 100 arrived' : '';
  const unit = field === 'presence' ? `person-h/m² ${perR}${norm}` : field === 'encounters' ? `planned + chance encounters ${perR}${norm}` : 's walk to nearest core';
  const cellUnit = field === 'presence' ? `person-h/m² ${perR}${norm}` : `encounters per 1 m² cell ${perR}${norm}`;
  const areaUnit = field === 'presence' ? `person-h/m² ${perR}${norm} (room mean)` : `encounters ${perR}${norm} (room total)`;
  const sign = (x: number, dg: number) => `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), dg)}`;
  const dg = field === 'presence' ? 2 : 1;
  // Desk rooms of A ∪ B (rooms with desks): the walk shading is clipped to them (R4-FIX7c).
  const deskRooms = useMemo(() => {
    const pts = [...a.static.core.rows, ...b.static.core.rows].filter((r) => r.level === level).map((r) => r.point);
    return [...roomsA, ...roomsB].filter((r) => !r.is_circulation && pts.some((p) => inside(r.polygon, p)));
  }, [a, b, level, roomsA, roomsB]);
  // Largest difference (R4-FIX7b): from the same aggregate that is drawn; its area is ringed on the map.
  const largest = useMemo(() => {
    if (field === 'core') {
      const src = zones ? zones.cells.map((z) => ({ d: z.d, p: [z.x0 + z.T / 2, z.y0 + z.T / 2] as [number, number], box: [z.x0, z.y0, z.T] as [number, number, number] })) : matched.map((x) => ({ d: x.b! - x.a!, p: x.point, box: undefined as [number, number, number] | undefined }));
      const m = src.reduce<(typeof src)[number] | null>((w, x) => (!w || Math.abs(x.d) > Math.abs(w.d) ? x : w), null);
      if (!m) return null;
      const at = (p: [number, number]) => { for (const pl of [b.plan, a.plan]) { const r = pl.rooms.find((x) => x.level === level && inside(x.polygon, p)); if (r) return roomName(pl, r.id); } return level; };
      // A zone is named by the room most of its B desks sit in (its centre may fall on a wall or corridor).
      const zoneRoom = (bx: [number, number, number]) => { const cnt = new Map<string, number>(); for (const r of b.static.core.rows) if (r.level === level && r.point[0] >= bx[0] && r.point[0] < bx[0] + bx[2] && r.point[1] >= bx[1] && r.point[1] < bx[1] + bx[2]) { const rm = b.plan.rooms.find((x) => x.level === level && inside(x.polygon, r.point)); if (rm) cnt.set(rm.id, (cnt.get(rm.id) ?? 0) + 1); } const best = [...cnt.entries()].sort((p, q) => q[1] - p[1])[0]; return best ? roomName(b.plan, best[0]) : at([bx[0] + bx[2] / 2, bx[1] + bx[2] / 2]); };
      return { value: m.d, name: m.box ? `the desk zone in ${zoneRoom(m.box)}` : `a desk in ${at(m.p)}`, p: m.p, box: m.box };
    }
    if (!data) return null;
    const m = data.areas.reduce<AggArea | null>((w, x) => (!w || Math.abs(x.value) > Math.abs(w.value) ? x : w), null);
    return m && m.value ? { value: m.value, name: m.name, poly: m.poly, box: m.box, key: m.key } : null;
  }, [field, zones, matched, data, a, b, level]);
  const extOf = field === 'core' ? dExt : data?.ext ?? 0;
  const largestSentence = largestText(largest, extOf, field === 'core' ? 's walk to core' : areaUnit, field === 'core' ? 1 : dg);
  const shownLabels = useMemo(() => (data ? labelledAreas(data.areas, dg) : new Set<string>()), [data, dg]);
  const draw = (side: 'a' | 'b' | 'd') => (ctx: CanvasRenderingContext2D, v: View) => {
    const m = side === 'a' ? a : b;
    // Value labels go through one collision pass after the room names (R5-FIX10): collected here, placed at the end.
    const values: ValueLabel[] = [];
    drawPlan(ctx, v, side === 'd' ? b.plan : m.plan, level, { labels: false, targets: false });
    if (g && data) {
      if (side === 'a') drawField(ctx, v, g, data.fa, data.top, seqRamp(field === 'presence' ? 'presence' : 'encounters'));
      if (side === 'b') drawField(ctx, v, g, data.fb, data.top, seqRamp(field === 'presence' ? 'presence' : 'encounters'));
      if (side === 'd') values.push(...drawAreas(ctx, v, data.areas, data.ext, better, (x) => sign(x, dg), shownLabels, dg));
      if (data.mask) hatchRooms(ctx, v, (side === 'a' ? roomsA : roomsB).filter((r) => isWc(r.tag)));
    }
    if (side === 'd' && field === 'core' && zones) {
      // Zones clipped to the desk rooms (R4-FIX7c), so no shading falls on corridors, cores or outside the building.
      ctx.save(); ctx.beginPath();
      for (const r of deskRooms) r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.clip('nonzero');
      for (const z of zones.cells) {
        const [x, y] = toScreen(v, z.x0, z.y0 + z.T), s = z.T * v.scale;
        ctx.globalAlpha = CORE_DELTA_ALPHA; ctx.fillStyle = deltaFill(z.d, zones.ext, 'lower'); ctx.fillRect(x, y, s, s); ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(11,11,11,0.35)'; ctx.lineWidth = 0.75; ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
      }
      ctx.restore();
      for (const z of zones.cells) {
        const [x, y] = toScreen(v, z.x0, z.y0 + z.T), s = z.T * v.scale;
        if (s >= 30 && Number(Math.abs(z.d).toFixed(1)) !== 0) values.push({ text: `${sign(z.d, 1)} s`, x: x + s / 2, y: y + s / 2, fill: deltaFill(z.d, zones.ext, 'lower'), weight: Math.abs(z.d) });
      }
    }
    if (side === 'd') drawGhost(ctx, v, a.plan, level);
    drawWalls(ctx, v, side === 'd' ? b.plan : m.plan, level, { labels: false, targets: false });
    // Room names on a paper halo, readable on dark fills (R4-FIX7d).
    const dotPts = field === 'core' ? (side === 'd' ? b : m).static.core.rows.filter((r) => r.level === level).map((r) => toScreen(v, r.point[0], r.point[1])) : [];
    // Room names and lift ids win the collision pass (R5-FIX10); the value labels place around them.
    const named = drawPlanLabels(ctx, v, side === 'd' ? b.plan : m.plan, level, { halo: true, avoidPts: dotPts });
    if (side === 'd' && data) for (const ar of data.areas) if (ar.poly && shownLabels.has(ar.key) && ar.key !== (largest as { key?: string } | null)?.key) { const [cx, cy] = labelAnchor(ar.poly), [x, y] = toScreen(v, cx, cy); values.push({ text: sign(ar.value, dg), x, y: y + 12, fill: deltaFill(ar.value, data.ext, better), weight: Math.abs(ar.value) }); } // under the room name
    if (field === 'core') {
      if (side === 'd') { if (!zones) for (const x of desks) { if (x.a !== undefined && x.b !== undefined) values.push(dot(ctx, v, x.point, deltaFill(x.b - x.a, dExt, 'lower'), Number(Math.abs(x.b - x.a).toFixed(1)) ? `${sign(x.b - x.a, 1)} s` : '', Math.abs(x.b - x.a))); else cross(ctx, v, x.point); } }
      else for (const r of m.static.core.rows.filter((x) => x.level === level)) values.push(dot(ctx, v, r.point, r.core ? walkColour(sc, r.core.s) : WHITE, r.core ? `${fmt(r.core.s, 0)} s` : '', r.core?.s ?? 0));
    }
    const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
    // The largest difference ringed and printed (R4-FIX7b), its tag kept inside the pane (R5-FIX10: no "−3.7 s" clip).
    const tag = side === 'd' && largest ? ringLargest(ctx, v, largest, `${sign(largest.value, field === 'core' ? 1 : dg)}${field === 'core' ? ' s' : ''}`, W, H, named.rects) : null;
    for (const p of placeValueLabels(values.filter((x) => x.text), (t) => { ctx.font = VALUE_FONT; return ctx.measureText(t).width; }, [...named.rects, ...(tag ? [tag] : [])], W, H - 30)) valueText(ctx, p.text, (p.box[0] + p.box[2]) / 2, (p.box[1] + p.box[3]) / 2, p.fill);
  };
  // Hover (R3-FIX1f): the value under the cursor, as on the plans.
  const cellAt = (wx: number, wy: number) => (g ? (() => { const i = Math.floor((wx - g.x0) / g.cell), j = Math.floor((wy - g.y0) / g.cell); return i >= 0 && j >= 0 && i < g.cols && j < g.rows ? j * g.cols + i : -1; })() : -1);
  const where = (rooms: typeof roomsA, ix: Int32Array | undefined, c: number) => (ix && c >= 0 && ix[c] >= 0 ? displayName(rooms[ix[c]]) : level);
  const info = (side: 'a' | 'b' | 'd') => (wx: number, wy: number): string => {
    const c = cellAt(wx, wy);
    if (c < 0) return '';
    if (field === 'core') {
      if (side !== 'd') { const m = side === 'a' ? a : b, r = m.static.core.rows.filter((x) => x.level === level).find((x) => Math.hypot(x.point[0] - wx, x.point[1] - wy) < 0.6); return r?.core ? `${side.toUpperCase()}: ${deskName(m.plan, r.anchor)}: ${fmt(r.core.s, 1)} s walk to ${verticalName(m.plan, r.core.ref, level)}` : `${side.toUpperCase()}: ${where(side === 'a' ? roomsA : roomsB, side === 'a' ? idx?.a : idx?.b, c)}`; }
      if (zones) { const z = zones.cells.find((q) => wx >= q.x0 && wx < q.x0 + q.T && wy >= q.y0 && wy < q.y0 + q.T); return z ? `B − A = ${sign(z.d, 1)} s walk to core in this ${fmt(T, 0)} m zone (A ${z.na} desks, B ${z.nb})` : ''; }
      const x = matched.find((q) => Math.hypot(q.point[0] - wx, q.point[1] - wy) < 0.6);
      return x ? `B − A = ${sign(x.b! - x.a!, 1)} s at this desk` : '';
    }
    if (!data) return '';
    if (data.mask?.[c]) return 'WC: left out (not modelled reliably)';
    if (side === 'a') return `A: ${fmt(data.fa[c], dg)} ${cellUnit} at this cell (${where(roomsA, idx?.a, c)})`;
    if (side === 'b') return `B: ${fmt(data.fb[c], dg)} ${cellUnit} at this cell (${where(roomsB, idx?.b, c)})`;
    const ar = areaAt(wx, wy, c);
    return `B − A = ${sign(data.d[c], dg)} ${cellUnit} at this cell${ar ? ` · ${ar.name}: ${sign(ar.value, dg)} ${areaUnit}` : ''}`;
  };
  const areaAt = (wx: number, wy: number, c: number) => { const k = idx?.b[c] ?? -1; return data?.areas.find((x) => (k >= 0 ? x.key === `r:${roomsB[k].id}` : !!x.box && wx >= x.box[0] && wx < x.box[0] + x.box[2] && wy >= x.box[1] && wy < x.box[1] + x.box[2])); };
  // Room click on any pane (R4-FIX1e): "A x · B y · B − A z" with units, for the room under the cursor (B's rooms).
  const clickInfo = (wx: number, wy: number): { title: string; lines: string[] } | null => {
    const c = cellAt(wx, wy);
    const room = roomsB.find((r) => inside(r.polygon, [wx, wy])) ?? roomsA.find((r) => inside(r.polygon, [wx, wy]));
    if (field === 'core') {
      const inRoom = (rows: DesignModel['static']['core']['rows']) => rows.filter((r) => r.level === level && r.core && room && inside(room.polygon, r.point)).map((r) => r.core!.s);
      const ma = inRoom(a.static.core.rows), mb = inRoom(b.static.core.rows);
      if (!room || (!ma.length && !mb.length)) return room ? { title: displayName(room), lines: ['no desks here in A or B'] } : null;
      const mean = (x: number[]) => (x.length ? x.reduce((s, y) => s + y, 0) / x.length : NaN);
      const A = mean(ma), B = mean(mb);
      return { title: displayName(room), lines: [`A ${Number.isFinite(A) ? `${fmt(A, 1)} s` : '—'} · B ${Number.isFinite(B) ? `${fmt(B, 1)} s` : '—'} · B−A ${Number.isFinite(A) && Number.isFinite(B) ? `${sign(B - A, 1)} s` : '—'}`, `mean walk to the nearest core of the desks in this room (A ${ma.length}, B ${mb.length} desks)`] };
    }
    if (!data || c < 0) return null;
    const ar = areaAt(wx, wy, c);
    if (!ar) return null;
    const A = data.aggA.get(ar.key) ?? 0, B = data.aggB.get(ar.key) ?? 0;
    return { title: ar.name, lines: [`A ${fmt(A, dg)} · B ${fmt(B, dg)} · B−A ${sign(B - A, dg)}`, areaUnit] };
  };
  const dTitle = field === 'core'
    ? (zones ? `B − A · B's desks moved: ${fmt(T, 0)} m desk zones · blue = better for B` : 'B − A · desks matched by id or position · blue = better for B')
    : better ? 'B − A per room · blue = better for B, brown = worse' : 'B − A per room · ink = more in B, grey = less (descriptive)';
  const ramp = better === null ? MORE_LESS : BETTER_WORSE;
  const ends = (lo: string, hi: string) => (
    <span className="lg">B − A <span>{lo}</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${ramp.join(',')})` }} /><span>{hi}</span></span>
  );
  const seqColours = seqRamp(field === 'presence' ? 'presence' : 'encounters');
  const den = (s: 'A' | 'B', arr: number, p: Plan) => `${s}: ${planShort(p.id)}${field !== 'core' && Number.isFinite(arr) ? ` · ${fmt(arr, 0)} arrived` : ''}`;
  return (
    <section className="panel">
      <header className="row">
        <div><h3>Delta maps · B − A</h3><p className="sub">One 1 m grid per level over both plates, the same extent and scale on every panel; B − A per named room of B (desk zones of {fmt(T, 0)} m where no room applies). Mean over {n} paired seed{n > 1 ? 's' : ''}, {perR}{per100 ? ', per 100 people who arrived' : ''}.</p></div>
      </header>
      <div className="layerbar">
        <div className="seg small">{(['core', 'presence', 'encounters'] as FieldId[]).map((f) => <button key={f} className={field === f ? 'on' : ''} onClick={() => setField(f)}>{f === 'core' ? 'walk to core (desks)' : f === 'presence' ? 'presence (person-h/m²)' : 'encounters (planned + chance)'}</button>)}</div>
        {field !== 'core' && <span className="seg small" aria-label="scale" title={canNorm ? 'per 100 people who arrived compares the plans like with like; total shows the raw numbers' : 'per 100 needs the people-who-arrived count of both run sets'}>
          <button className={!per100 ? 'on' : ''} onClick={() => setPer('total')}>scale: total</button>
          <button className={per100 ? 'on' : ''} disabled={!canNorm} onClick={() => setPer('per100')}>per 100 people who arrived</button>
        </span>}
        {levels.length > 1 && <div className="seg small">{levels.map((l) => <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l}</button>)}</div>}
        {field === 'encounters' && <label className="checks"><input type="checkbox" checked={showWc} onChange={(e) => setShowWc(e.target.checked)} />show WCs (not modelled reliably)</label>}
        {field === 'core' && <label className="checks"><input type="checkbox" checked={relBins} onChange={(e) => setRelBins(e.target.checked)} />relative to this plan (quantiles)</label>}
      </div>
      {g && <div className="delta-grid">
        <Pane title={den('A', arrA, a.plan)} g={g} draw={draw('a')} info={info('a')} click={clickInfo} />
        <Pane title={den('B', arrB, b.plan)} g={g} draw={draw('b')} info={info('b')} click={clickInfo} />
        <Pane title={dTitle} g={g} draw={draw('d')} info={info('d')} click={clickInfo} />
      </div>}
      <p className="caption"><b>{better === 'lower' ? 'Blue = shorter walk in B = better for B; brown = worse for B.' : better === 'higher' ? 'Blue = more encounters per 100 people in B = better for B; brown = worse for B.' : field === 'encounters' ? 'Ink = more encounters in B, grey = fewer (totals are descriptive: switch to per 100 for better / worse).' : 'Ink = more time spent there in B, grey = less (presence is descriptive: neither is better).'}</b> {largestSentence} <span className="muted">Click a room for A · B · B − A.</span></p>
      <div className="legendbar">
        {field === 'core'
          ? <><span className="lg">A, B [s]{sc.colours.map((c, i) => <span key={c + i}><i className="dot" style={{ background: c }} />{sc.labels[i]}</span>)}<span className="muted">{relBins ? 'quantiles of A ∪ B' : 'fixed absolute bins, as on the plans'}</span></span>
            {ends(`better for B (−${fmt(extOf, 0)} s)`, `(+${fmt(extOf, 0)} s) worse for B`)}
            {!zones && <span className="lg"><i className="xmark">✕</i> desk only in B</span>}
            <span className="lg muted">plan geometry, exact; fixed ±{CORE_DELTA_S} s at {Math.round(CORE_DELTA_ALPHA * 100)} % opacity{zones ? `; each ${fmt(T, 0)} m desk zone with desks in both plans is shaded by mean B − mean A, inside the desk rooms only` : '; desks matched by id or position ≤ 0.5 m'}; dashed grey = A's walls</span></>
          : data && <><span className="lg">A, B <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${seqColours.join(',')})` }} /><span>≥ {fmt(data.top, dg)} {cellUnit}</span><span className="muted">mean over {n} seed{n > 1 ? 's' : ''}, {perR}</span></span>
            {better ? ends(`better for B (+${fmt(data.ext, dg)})`, `(−${fmt(data.ext, dg)}) worse for B`) : ends(`less in B (−${fmt(data.ext, dg)})`, `(+${fmt(data.ext, dg)}) more in B`)}
            {data.mask && <span className="lg"><i className="sw hatch" />WC (hatched, left out: not modelled reliably)</span>}
            <details className="how"><summary>how computed</summary><p>{unit} · square-root scale for A, B (top = 98th percentile of the cells of both); linear for B − A, colour clipped at the 98th percentile of |room Δ|{data.full > data.ext ? ` (largest ${fmt(data.full, dg)})` : ''} · values printed in rooms of at least {LABEL_MIN_M2} m² and the {LABEL_TOP} largest differences, the rest on hover · {topText('A', data.topA, idx?.a, roomsA, dg, cellUnit, where)}{data.topB.i >= 0 ? ` · ${topText('B', data.topB, idx?.b, roomsB, dg, cellUnit, where)}` : ''} · dashed grey = A's walls{per100 ? ` · per 100 people who arrived: A × 100 / ${fmt(arrA, 1)}, B × 100 / ${fmt(arrB, 1)}` : ''}</p></details></>}
      </div>
    </section>
  );
}
const topText = (s: 'A' | 'B', t: { i: number; v: number }, ix: Int32Array | undefined, rooms: readonly { id: string; label?: string }[], dg: number, cellUnit: string, where: (rooms: never, ix: Int32Array | undefined, c: number) => string) => (t.i >= 0 ? `${s} top cell ${fmt(t.v, dg)} ${cellUnit} in ${where(rooms as never, ix, t.i)}` : '');

/** A value label of a delta map waiting for the collision pass (R5-FIX10). */
export interface ValueLabel { text: string; x: number; y: number; fill?: string; /** Placement order: larger first. */ weight: number }
const VALUE_FONT = '600 10px system-ui, sans-serif';
/**
 * One collision pass for the value labels of a delta map (R5-FIX10): largest |value| first, each at its spot or 12 px
 * above / below it, never over a room name, a lift id, the largest-difference tag or another value, and inside the pane;
 * a value that finds no place is left to the click popover. Returns the placed boxes.
 */
export function placeValueLabels(vals: readonly ValueLabel[], measure: (t: string) => number, taken: readonly (readonly [number, number, number, number])[], W: number, H: number, pad = 2): { text: string; fill?: string; box: [number, number, number, number] }[] {
  const out: { text: string; fill?: string; box: [number, number, number, number] }[] = [], used: (readonly [number, number, number, number])[] = [...taken];
  const hitR = (r: readonly number[]) => used.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
  for (const vl of [...vals].sort((p, q) => q.weight - p.weight)) {
    const w = measure(vl.text) + 6, h = 13;
    for (const dy of [0, 12, -12]) {
      const box: [number, number, number, number] = [vl.x - w / 2, vl.y + dy - h / 2, vl.x + w / 2, vl.y + dy + h / 2];
      if (box[0] < pad || box[1] < pad || box[2] > W - pad || box[3] > H - pad || hitR(box)) continue;
      used.push(box); out.push({ text: vl.text, fill: vl.fill, box });
      break;
    }
  }
  return out;
}

/** B − A areas: rooms filled in their B − A colour, zones as squares (R3-FIX8b); the values of the `labelled` ones are
 *  returned for the collision pass (R4-FIX7d, R5-FIX10). */
function drawAreas(ctx: CanvasRenderingContext2D, v: View, areas: readonly AggArea[], ext: number, better: 'lower' | 'higher' | null, label: (x: number) => string, labelled: ReadonlySet<string>, digits: number): ValueLabel[] {
  const out: ValueLabel[] = [];
  for (const ar of areas) {
    if (!ar.value) continue;
    const fill = deltaFill(ar.value, ext, better);
    ctx.globalAlpha = 0.75; ctx.fillStyle = fill;
    if (ar.poly) { ctx.beginPath(); ar.poly.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.fill(); }
    else if (ar.box) { const [x, y] = toScreen(v, ar.box[0], ar.box[1] + ar.box[2]), s = ar.box[2] * v.scale; ctx.fillRect(x, y, s, s); ctx.globalAlpha = 1; if (s >= 30 && labelled.has(ar.key) && Number(Math.abs(ar.value).toFixed(digits))) out.push({ text: label(ar.value), x: x + s / 2, y: y + s / 2, fill, weight: Math.abs(ar.value) }); }
    ctx.globalAlpha = 1;
  }
  return out;
}

/** A value printed on a map: 10 px on a halo; white with a dark halo when the fill under it is dark (luminance < 0.4,
 *  R4-FIX7d). */
function valueText(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, fill?: string) {
  const dark = !!fill && luminance(fill) < 0.4;
  ctx.save(); ctx.font = VALUE_FONT; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = dark ? 'rgba(11,11,11,0.75)' : 'rgba(252,252,251,0.95)'; ctx.lineJoin = 'round';
  ctx.strokeText(t, x, y + 3); ctx.fillStyle = dark ? WHITE : INK.primary; ctx.fillText(t, x, y + 3); ctx.restore();
}

/** The tag box of the largest difference (R5-FIX10): centred on its top-right corner, moved down past the room names
 *  and lift ids, and kept inside the pane padding. */
export function largestTagBox(tx: number, ty: number, w: number, W: number, H: number, taken: readonly (readonly [number, number, number, number])[] = [], pad = 4): [number, number, number, number] {
  const x0 = Math.max(pad, Math.min(W - pad - w, tx - w / 2));
  let y0 = Math.max(pad, Math.min(H - pad - 15, ty - 16));
  for (let k = 0; k < 6 && taken.some((q) => x0 < q[2] && x0 + w > q[0] && y0 < q[3] && y0 + 15 > q[1]); k++) y0 = Math.min(H - pad - 15, y0 + 16);
  return [x0, y0, x0 + w, y0 + 15];
}
/** The largest difference ringed (R4-FIX7b): the room outline, the zone square or a ring round the desk, with its value;
 *  returns its tag box. */
function ringLargest(ctx: CanvasRenderingContext2D, v: View, m: { poly?: readonly (readonly [number, number])[]; box?: [number, number, number]; p?: [number, number] }, text: string, W = Infinity, H = Infinity, taken: readonly (readonly [number, number, number, number])[] = []): [number, number, number, number] {
  ctx.save(); ctx.strokeStyle = SELECTION; ctx.lineWidth = 2.5; ctx.setLineDash([6, 3]);
  let tx = 0, ty = 0;
  if (m.poly) { ctx.beginPath(); m.poly.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.stroke(); const ps = m.poly.map((p) => toScreen(v, p[0], p[1])); tx = Math.max(...ps.map((p) => p[0])); ty = Math.min(...ps.map((p) => p[1])); }
  else if (m.box) { const [x, y] = toScreen(v, m.box[0], m.box[1] + m.box[2]), s = m.box[2] * v.scale; ctx.strokeRect(x, y, s, s); tx = x + s; ty = y; }
  else if (m.p) { const [x, y] = toScreen(v, m.p[0], m.p[1]); ctx.beginPath(); ctx.arc(x, y, 10, 0, 2 * Math.PI); ctx.stroke(); tx = x + 10; ty = y - 10; }
  ctx.setLineDash([]);
  ctx.font = '700 11px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 8, box = largestTagBox(tx, ty, w, W, H, taken);
  ctx.fillStyle = SELECTION; ctx.fillRect(box[0], box[1], w, 15); ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.fillText(text, (box[0] + box[2]) / 2, box[1] + 11);
  ctx.restore();
  return box;
}

/** WC rooms hatched (R3-FIX7). */
function hatchRooms(ctx: CanvasRenderingContext2D, v: View, rooms: readonly { polygon: readonly (readonly [number, number])[] }[]) {
  for (const r of rooms) {
    ctx.save(); ctx.beginPath(); r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.clip();
    const ps = r.polygon.map((p) => toScreen(v, p[0], p[1])), x0 = Math.min(...ps.map((p) => p[0])), x1 = Math.max(...ps.map((p) => p[0])), y0 = Math.min(...ps.map((p) => p[1])), y1 = Math.max(...ps.map((p) => p[1]));
    ctx.fillStyle = 'rgba(232,231,226,0.85)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = 'rgba(82,81,78,0.45)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let k = x0 - (y1 - y0); k < x1; k += 6) { ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); }
    ctx.stroke(); ctx.restore();
  }
}

/** A desk dot; its text (zoomed in) goes to the collision pass (R5-FIX10). */
function dot(ctx: CanvasRenderingContext2D, v: View, p: [number, number], fill: string, text: string, weight = 0): ValueLabel {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(3.5, 0.28 * v.scale);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  return { text: text && v.scale >= 24 ? text : '', x: x + r + 2 + 14, y, weight };
}

/** A desk found only in B: a small grey cross (no walk-time comparison possible). */
function cross(ctx: CanvasRenderingContext2D, v: View, p: [number, number]) {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(2.5, 0.2 * v.scale);
  ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
  ctx.lineWidth = 1.5; ctx.strokeStyle = INK.muted; ctx.stroke();
}

/** A's room outlines dashed in muted grey under B's walls, so the B − A panel shows what moved. */
function drawGhost(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string) {
  ctx.setLineDash([4, 3]); ctx.lineWidth = 1.25; ctx.strokeStyle = INK.muted;
  for (const r of plan.rooms.filter((x) => x.level === level)) {
    ctx.beginPath(); r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.stroke();
  }
  ctx.setLineDash([]);
}

function Pane({ title, g, draw, info, click }: { title: string; g: CellGrid; draw: (ctx: CanvasRenderingContext2D, v: View) => void; /** Hover text at a world point (R3-FIX1f). */ info?: (wx: number, wy: number) => string; /** Popover of a click at a world point (R4-FIX1e). */ click?: (wx: number, wy: number) => { title: string; lines: string[] } | null }) {
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), view = useRef<View | null>(null);
  const tips = usePlanTips(), [w, setW] = useState(300);
  const infoRef = useRef(info); infoRef.current = info;
  const clickRef = useRef(click); clickRef.current = click;
  const tipsRef = useRef(tips); tipsRef.current = tips;
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const at = (e: MouseEvent): [number, number, number, number] | null => { const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, v = view.current; if (!v) return null; const [wx, wy] = toWorld(v, x, y); return [x, y, wx, wy]; };
    const move = (e: PointerEvent) => { const p = at(e); if (p) tipsRef.current.hover(infoRef.current?.(p[2], p[3]) ?? '', p[0], p[1]); };
    const leave = () => tipsRef.current.hover('', 0, 0);
    const onClick = (e: MouseEvent) => { const p = at(e); if (!p) return; const pop = clickRef.current?.(p[2], p[3]); tipsRef.current.setPop(pop ? { title: pop.title, lines: pop.lines, x: p[0], y: p[1] } : null); };
    c.addEventListener('pointermove', move); c.addEventListener('pointerleave', leave); c.addEventListener('click', onClick);
    return () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerleave', leave); c.removeEventListener('click', onClick); };
  }, []);
  useEffect(() => {
    const c = cv.current, el = box.current;
    if (!c || !el) return;
    const w = Math.max(200, el.clientWidth), h = Math.round(w * Math.min(1.2, (g.rows + 2) / (g.cols + 2))) + 30;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = PLAN_INK.background; ctx.fillRect(0, 0, w, h);
    const v = fitView({ x0: g.x0, y0: g.y0, x1: g.x0 + g.cols * g.cell, y1: g.y0 + g.rows * g.cell }, w, h - 30, 1);
    view.current = v;
    draw(ctx, v);
    drawScaleBar(ctx, v, w, h);
    setW((x) => (x === w ? x : w));
  });
  return <div className="pane" ref={box}><div className="pane-title">{title}</div><div className="pane-canvas"><canvas ref={cv} style={{ cursor: click ? 'pointer' : undefined }} /><PlanTips t={tips} width={w} /></div></div>;
}


function inside(p: readonly (readonly [number, number])[], [x, y]: [number, number]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
