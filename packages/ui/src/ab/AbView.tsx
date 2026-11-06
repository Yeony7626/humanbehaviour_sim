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
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { abStore, deskCount, durationOf, scenarioLabel, shortPlan, type AbStore } from './abStore';
import { jobs, minText, workOf } from '../app/jobs';
import { VIEW_ANSWERS } from '../app/viewAnswers';
import type { PartialRunConfig, Plan } from '@behavior-sim/sim-core';
import { abCompare, type AbResult } from './compare';
import { withDeskPolicy, type DeskPolicy } from '../runset/deskPolicy';
import { PLANS, SCENES, sceneNameParts } from '../app/scenes';
import { fmt } from '../charts/core';
import { kindOfUnit, meanCiParts, type NumKind } from '../charts/format';
import { downloadText } from '../export/download';
import { toCsv } from '../export/csv';
import { exportSummaryPng, textsOf, visibleCanvases } from '../export/summary';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from '../app/design/seedSet';
import { PER_PERSON_HOUR_HOW, PER_PH, QUESTIONS, type DesignModel, type Question } from '../app/design/model';
import { deltaUnit, questionSentence, questionTally, rowVerdict, sameMark, scorecardRows, showRel, shownVerdict, summaryLines, summaryPicks, type Row } from './scorecard';
import { ComparisonPlans } from './ComparisonPlans';
// Re-exported for callers and tests that import them from the view (moved to scorecard.ts, owner decisions 2026-10-20).
export { deltaUnit, hasPerPerson, perPersonUnit, perSeed, questionSentence, questionTally, rowPhrase, rowVerdict, scorecardRows, showRel, summaryLines, type Row, type RowVerdict } from './scorecard';
import { fmtStat, statOf, type Stat } from '../app/design/stats';
import { Q4_INTERIM, THRESHOLDS } from '../app/design/thresholds';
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
import { floorPlan, pairedFloors } from '../view/floors';
import { DELTA_BETTER, DELTA_WORSE, INK, luminance, PLAN as PLAN_INK, SELECTION, WHITE } from '../view/theme';
import type { CellGrid } from '../layers/grid';
import { AbFlow, planShort } from './AbFlow';
import { RunProgress } from '../app/RunProgress';
import { toast } from '../app/toast';
import { fullLabel, PROVISIONAL, QUICK_LABEL, updatedToast } from '../app/design/stage';
import { deskName, roomName, verticalName } from '../app/names';
import { perRun } from '../app/design/findings';
import { ConfidenceChip } from '../app/ConfidenceChip';
import { rowConfidence } from '../app/design/confidence';
import { RobustnessPanel, RobustBadge } from './RobustnessPanel';
import type { RobustnessCheck } from './robustnessRun';
import { robustSentence, type RowRobustness } from './robustness';
import { GazeAb } from '../gaze/GazeAb';
import { commonStages } from './abStore';
import { instability, rowWording, stageLabel, type Instability } from '../fidelity/wording';
import { meterOf } from '../fidelity/meter';
import { stageTierText } from '../fidelity/text';
import { MeterChip, StageLabel, UnstableFlag } from '../fidelity/FidelityChips';
import { ASSUMPTIONS } from './robustness';
import { stressById, stressChip } from '../scenario/stress';

export { planPair, scenarioLabel } from './abStore';

/** Scenes that differ only by plan collapse into one scenario entry (the first). */
function scenarioOptions() {
  const seen = new Map<string, string>();
  for (const s of SCENES.filter((x) => !x.config.population)) { const k = `${scenarioLabel(s.name)}|${JSON.stringify(s.config)}`; if (!seen.has(k)) seen.set(k, s.id); }
  return [...seen.values()].map((id) => ({ id, label: scenarioLabel(SCENES.find((s) => s.id === id)!.name) }));
}

/**
 * A fold that mounts its content only while open (UX loop 1, R1a): the A/B page renders the verdict card and the headline
 * rows first; each question's table, the flow panes, the delta maps and gaze mount when the user opens them, so the page
 * is never built at 30 000+ px in one go and only the open folds hold canvases.
 */
export function Fold({ summary, children, defaultOpen = false, className, testId }: { summary: ReactNode; children: () => ReactNode; defaultOpen?: boolean; className?: string; testId?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className={`fold ${className ?? ''}`} open={open} data-testid={testId} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{summary}</summary>
      {open && children()}
    </details>
  );
}

function useStore(st: AbStore) {
  const [, tick] = useState(0);
  useEffect(() => {
    // Progress ticks arrive many times a second while both sets run: one re-render per animation frame at most.
    let raf = 0;
    const off = st.onChange(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; tick((n) => n + 1); }); });
    return () => { off(); cancelAnimationFrame(raf); };
  }, [st]);
}

/** A/B view. Mounted only while its tab shows (R1b); the comparison lives in the A/B store (abStore.ts), so a running or
 *  finished comparison survives a tab switch (R2F8b); plans and scenario start from the review scene and its partner. */
export function AbView({ env, reviewScene, deskPolicy = 'assigned', reviewSet, guide }: { env: { build_hash: string; engine: string }; reviewScene?: string; /** Desk policy set beside the review's Run ; both sides run with it. */ deskPolicy?: DeskPolicy; /** The Design review's run set, reused for a side with the same plan, config, days and build (R3e). */ reviewSet?: SeedSet | null; guide?: ReactNode }) {
  const st = abStore(env);
  useStore(st);
  useEffect(() => { if (reviewScene) st.followReview(reviewScene, deskPolicy); }, [st, reviewScene, deskPolicy]);
  useEffect(() => { st.reviewSet = reviewSet ?? null; st.emit(); }, [st, reviewSet]);
  const { form: f, sets, result, check, error } = st;
  const running = st.running;
  const ma = sets?.[0].model, mb = sets?.[1].model;
  const baseRows = useMemo(() => (ma && mb ? scorecardRows(ma, mb) : null), [ma, mb]);
  const robust = useMemo(() => (check && baseRows ? check.result(baseRows) : null), [check, baseRows, check?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const quickRes = st.quickRes;
  const tierAB: 'quick' | 'full' | null = result && ma && mb ? 'full' : quickRes && sets && quickRes.sets === sets && sets[0].stageResults.has(quickRes.k) && sets[1].stageResults.has(quickRes.k) ? 'quick' : null;
  /** Stage shown (fidelity dial, §5): the paired days behind the scorecard; the target = the level's days. */
  const abN = sets?.[0].seeds.length ?? 0, abK = tierAB === 'full' ? abN : tierAB === 'quick' ? quickRes!.k : 0;
  const prevAB = useRef(tierAB);
  useEffect(() => { if (prevAB.current === 'quick' && tierAB === 'full' && sets) toast(`A/B updated with ${sets[0].seeds.length} simulated days per plan`, 5000); prevAB.current = tierAB; }, [tierAB, sets]);
  const qa = tierAB === 'full' ? ma : sets?.[0].stageResults.get(abK)?.model, qb = tierAB === 'full' ? mb : sets?.[1].stageResults.get(abK)?.model;
  const abStage = useMemo<ScoreStage | undefined>(() => (sets && qa && qb && abK ? { k: abK, target: abN, history: commonStages(sets[0], sets[1], abK).filter((j) => j < abK).map((j) => ({ k: j, a: sets[0].stageResults.get(j)!.model, b: sets[1].stageResults.get(j)!.model })) } : undefined), [sets, qa, qb, abK, abN]);
  const res = tierAB === 'full' ? result : quickRes?.r ?? null;
  const [editSettings, setEditSettings] = useState(false);
  const flowsIn = !!sets && (tierAB === 'full' ? !!(sets[0].flow && sets[1].flow) : tierAB === 'quick' ? !!(sets[0].quick?.flow && sets[1].quick?.flow) : false);
  const restPct = sets ? Math.round(100 * (sets[0].state.progress + sets[1].state.progress) / 2) : 0;
  const est = st.estimateMin(f);
  const days = f.nSeeds;
  const dur = durationOf(SCENES.find((s) => s.id === f.sceneId)?.config ?? {});
  const gazeMin = jobs.estimateMin(workOf(deskCount(PLANS[f.planA].json) + deskCount(PLANS[f.planB].json), dur, 1)) - jobs.estimateMin(0);
  const formChanged = !!st.ranForm && JSON.stringify({ ...st.ranForm, includeGaze: false }) !== JSON.stringify({ ...f, includeGaze: false });
  const clickRun = () => {
    if (st.request(f) === 'queued') toast(`${shortPlan(f.planA)} vs ${shortPlan(f.planB)} queued: starts when the current comparison finishes`, 5000);
  };
  const lastAt = st.last ? new Date(st.last.at) : null;
  return (
    <div className="ab">
      <header className="comparison-heading"><div><h1>Which plan works better?</h1><p>Same people. Same days. Two different plans.</p></div></header>
      <details className="comparison-settings" open={!res || editSettings} onToggle={(e) => { if (res) setEditSettings(e.currentTarget.open); }}><summary>Edit comparison settings <span>{shortPlan(f.planA)} / {shortPlan(f.planB)} · {days} paired day{days === 1 ? '' : 's'}</span></summary><div className="ab-form">
        <label>Plan A <select value={f.planA} onChange={(e) => st.setForm({ planA: e.target.value })}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Plan B <select value={f.planB} onChange={(e) => st.setForm({ planB: e.target.value })}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Scenario &amp; population <select value={f.sceneId} onChange={(e) => st.setForm({ sceneId: e.target.value })}>{scenarioOptions().map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="checks" title="Where eyes land and who is seen, for both plans on one shared scale (one simulated day each)"><input type="checkbox" checked={f.includeGaze} onChange={(e) => st.setForm({ includeGaze: e.target.checked })} />include where people look (+ {minText(gazeMin)})</label>
        <span className="muted" title="Set in Plan & setup → Who is in the building">desks: {f.deskPolicy}</span>
        <button className="primary" onClick={clickRun} title={running ? 'a comparison is running: this one is queued and starts when it finishes' : undefined}>{running ? 'Queue this comparison' : `Run A/B (${minText(est)})`}</button>
        <details className="advanced"><summary>Advanced: number of simulated days</summary>
          <label>simulated days <input type="number" min={1} max={20} value={f.nSeeds} onChange={(e) => st.setForm({ nSeeds: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} style={{ width: 60 }} /></label>
          <span className="muted"> Both plans see the same {days} days (same people, same arrivals), so differences come from the plan alone.</span>
        </details>
      </div></details>
      {st.queued && (
        <div className="queuebar" role="status">
          <b>{shortPlan(st.queued.planA)} vs {shortPlan(st.queued.planB)} queued:</b> starts when the current comparison finishes ({minText((jobs.jobs.find((j) => j.id === 'ab')?.eta ?? NaN) / 60)}).{' '}
          <button onClick={() => st.stopAndRunQueued()}>Stop the current one and run this now</button>{' '}
          <button className="ghost" onClick={() => st.dropQueued()}>Drop</button>
        </div>
      )}
      {!sets && !error && (
        <div className="emptystate" data-testid="ab-empty">
          <h3>Choose your two options above.</h3>
          <p>Run the comparison to see where each plan helps—and what it gives up. {days} paired day{days === 1 ? '' : 's'} · about {minText(est)}. The first day gives a provisional result.</p>
          {st.last && lastAt && <p>Last comparison: {lastAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {shortPlan(st.last.form.planA)} vs {shortPlan(st.last.form.planB)} · <button onClick={() => void st.run(st.last!.form)}>open</button> <span className="muted">(restored from the saved results when nothing changed; otherwise simulated again)</span></p>}
        </div>
      )}
      {sets && (st.origin[0] !== 'run' || st.origin[1] !== 'run') && <p className="sub">{st.origin.map((o, i) => (o === 'review' ? `plan ${i ? 'B' : 'A'}: reused from What the plan does` : o === 'cache' ? `plan ${i ? 'B' : 'A'}: restored from an earlier run` : '')).filter(Boolean).join(' · ')}</p>}
      {formChanged && !running && <p className="banner">The settings above changed since this comparison ran: press Run A/B to compare them.</p>}
      {running && sets && !tierAB && <RunProgress jobId="ab" title={`Simulating plan A and plan B, ${sets[0].seeds.length} days each × ${fmt(sets[0].duration / 3600 || 12, 0)} h (the first day of each first)`} sets={sets} labels={['A', 'B']} />}
      {error && <div className="error"><b>Refused:</b> {error}</div>}
      {tierAB === 'quick' && sets && <div className="quickbanner" data-tier="quick" role="status"><b>Provisional answer · {abK} simulated day{abK > 1 ? 's' : ''} of each plan · {stageLabel(abK) ?? 'refining'}</b> — {abK === 1 ? 'verdicts that need the range are marked provisional' : 'no “clearly” before 5 days'}. The {sets[0].seeds.length} days replace these numbers when they finish: {restPct} %{running ? '' : ' · analysing'}.</div>}
      {tierAB === 'full' && sets && <p className="sub tierline t-full" data-tier="full">{abN >= 5 ? `${sets[0].seeds.length} simulated days per plan · average and range` : stageTierText(abN, abN)}</p>}
      {sets?.[0].stress && <p className="sub stresschip" data-testid="stress-chip">{stressChip(stressById(sets[0].stress)!)} · both plans</p>}
      {res && qa && qb && <Scorecard r={res} a={qa} b={qb} provisional={abK === 1} stage={abStage} robust={tierAB === 'full' ? robust ?? undefined : undefined} guide={guide} fold />}
      {guide && !(res && qa && qb) && <div className="comparison-guide">{guide}</div>}
      {tierAB === 'full' && ma && mb && <Fold summary={<b>Robustness of the verdicts{check ? ` · ${robustSummary(check)}` : ''}</b>} testId="fold-robust">{() => <RobustnessPanel check={check} rows={baseRows ?? []} a={ma} b={mb} onStart={() => st.startCheck()} disabled={running} />}</Fold>}
      {res && sets && flowsIn && <Fold summary={<b>Flow · plans A and B side by side</b>} testId="fold-flow">{() => <AbFlow key={tierAB ?? ''} a={sets[0]} b={sets[1]} start_s={res.scenario.window.start_s} arrived={[qa?.people.arrived_distinct ?? [], qb?.people.arrived_distinct ?? []]} />}</Fold>}
      {res && qa && qb && sets && <Fold summary={<b>Difference maps · walk to core, presence, encounters (B − A)</b>} testId="fold-delta">{() => <DeltaMaps key={tierAB ?? ''} a={qa} b={qb} runsA={sets[0].runs} runsB={sets[1].runs} />}</Fold>}
      {/* Gaze A/B (, gaze; spec §11.1): opt-in with the run (R5d) or on demand, one shared scale. */}
      {res && sets && sets[0].plan && sets[1].plan && <Fold summary={<b>Where people look · plans A and B{st.ranForm?.includeGaze ? ' (included in this comparison)' : ''}</b>} testId="fold-gaze">{() => <GazeAb a={sets[0]} b={sets[1]} env={env} auto={!!st.ranForm?.includeGaze} />}</Fold>}
    </div>
  );
}

/** The robustness fold's summary (R5e): never "holds so far (0 of 9)" after a cancel. */
function robustSummary(c: RobustnessCheck): string {
  const tested = c.variants.filter((v) => v.phase === 'done' || v.phase === 'cached').length, n = c.variants.length;
  if (c.state.phase === 'cancelled') return `cancelled · ${tested} of ${n} tested`;
  if (c.state.phase === 'running') return `${Math.round(100 * c.state.progress)} % · ${tested} of ${n} tested`;
  if (c.state.phase === 'done') return 'done';
  return '';
}

const BETTER_GLYPH = { lower: ['↓', 'lower is better'], higher: ['↑', 'higher is better'] } as const;

/** The stage of a scorecard (fidelity dial, §11.6): k paired days of the level's target, and the earlier stages reached
 *  (ascending, below k) that the unstable flag reads. */
export interface ScoreStage { k: number; target: number; history: { k: number; a: DesignModel; b: DesignModel }[] }

export function Scorecard({ r, a, b, provisional = false, robust, fold = false, stage, guide }: { r: AbResult; a: DesignModel; b: DesignModel; guide?: ReactNode; /** Each question's table in a closed fold that mounts on open (UX loop 1, R1a). */ fold?: boolean;
  /** Stage reached and earlier stages: "clearly", Draft labels, the unstable flag and the meter (§11.6). */ stage?: ScoreStage;
  /** Quick look (owner decision 2026-10-20): one paired day; a row without a CI shows its direction as provisional. */ provisional?: boolean;
  /** Robustness check result per row key (owner decision 2026-10-20): a "robust?" badge in the verdict cell. */ robust?: Map<string, RowRobustness> }) {
  const hours = (a.config.run.duration_s ?? 0) / 3600;
  const rows = useMemo(() => scorecardRows(a, b), [a, b]), summary = useMemo(() => summaryLines(rows, 3, provisional), [rows, provisional]);
  // Earlier stages' rows by key, for the unstable flag (sticky over the reached stages, §11.6).
  const history = useMemo(() => (stage?.history ?? []).map((h) => ({ k: h.k, rows: new Map(scorecardRows(h.a, h.b).map((x) => [x.key, x])) })), [stage]);
  const k = stage?.k ?? r.seeds.length, target = stage?.target ?? r.seeds.length;
  const fid = (x: Row): { u: Instability; w: ReturnType<typeof rowWording> } => {
    const seq = [...history.flatMap((h) => { const y = h.rows.get(x.key); return y ? [{ k: h.k, row: y }] : []; }), { k, row: x }];
    const u = instability(seq);
    return { u, w: rowWording(x, { k, unstable: u.unstable }) };
  };
  /** A verdict that only the quick look's one paired day gives (no CI yet). */
  const prov = (x: Row) => provisional && rowVerdict(x) === 'none' && shownVerdict(x, true) !== 'none';
  const verdictText = (x: Row) => { const v = shownVerdict(x, provisional), pv = prov(x) ? ' (provisional, 1 day)' : ''; if (pv) return `${v === 'better' ? 'B better' : v === 'worse' ? 'B worse' : 'same'}${pv}`; return v === 'better' ? 'B better' : v === 'worse' ? 'B worse' : v === 'same' ? (x.d.material === false ? 'same (within the materiality band)' : 'same') : v === 'secondary' ? 'secondary: no verdict' : v === 'descriptive' ? 'descriptive: no verdict' : v === 'none' ? `no verdict (${x.d.verdict})` : 'n/a'; };
  // The CSV is built after the click has painted (R1d: a click never blocks), with readable column names and the values
  // as printed first, the exact numbers after (R10c); a toast names the file (R10d).
  const csv = () => {
    toast('Preparing the scorecard CSV…', 1500);
    setTimeout(() => downloadText('ab-scorecard.csv', toCsv(['Question', 'Metric', 'Unit', `Plan A (${planShort(a.plan.id)})`, `Plan B (${planShort(b.plan.id)})`, 'Difference (B − A)', 'Difference %', 'Verdict', 'Confidence', 'Assumptions behind the confidence', 'Holds under other assumptions?', 'Simulated days', 'A average (exact)', 'A range ± (exact)', 'B average (exact)', 'B range ± (exact)', 'Difference (exact)', 'Difference range ± (exact)', 'metric key'],
      rows.map((x) => { const c = rowConfidence(x, a, b); return [`Q${x.def.q} ${QUESTIONS[x.def.q as Question].title}`, x.label, x.unit, x.na ? '' : String(cell(x, x.sa)), x.na ? '' : String(cell(x, x.sb)), x.na ? '' : delta(x), showRel(x.def) && Number.isFinite(x.d.rel) ? `${x.d.rel >= 0 ? '+' : ''}${fmt(100 * x.d.rel, 0)} %` : '', x.na ?? verdictText(x), c?.label ?? '', c?.assumptions.join('; ') ?? '', robust?.get(x.key) ? robustSentence(robust.get(x.key)!) : '', String(r.seeds.length), x.sa?.mean ?? NaN, x.sa?.ci ?? NaN, x.sb?.mean ?? NaN, x.sb?.ci ?? NaN, x.d.mean, x.d.ci, x.key]; }))), 0);
  };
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
  const verdictTitle = (x: Row) => { const v = rowVerdict(x); if (prov(x)) return `one paired day only (quick look): the direction is provisional until the ${a.seeds.length > 1 ? a.seeds.length : 'N'} paired days give the range; materiality band applied`; return v === 'secondary' ? 'secondary row: per mean person present (concurrent), no verdict'
    : v === 'descriptive' ? (x.descriptive ? 'a total that scales with headcount: descriptive, no better / worse; read the per-person row below' : x.def.key.startsWith('utilisation') ? 'desk utilisation follows the scenario (people per desk), not the plan: descriptive' : 'no better direction: descriptive')
    : v === 'better' || v === 'worse' ? (x.d.verdict === 'geometry: exact' ? 'plan geometry: the same every day, so the difference is exact' : `the ${r.seeds.length} paired days agree: the range of B − A does not include 0`)
    : v === 'same' ? (x.d.material === false ? 'the difference is under 1 s or 5 % (shares: 2 percentage points): ≈ same in practice (materiality band)' : 'the paired runs do not show a difference: the 95 % CI of B − A includes 0, or the geometry is equal')
    : v === 'none' ? 'one simulated day or no data: no range, no verdict' : 'n/a'; };
  const nameA = planShort(a.plan.id), nameB = planShort(b.plan.id);
  const totals = ([1, 2, 3, 4] as Question[]).reduce((t, q) => { const x = questionTally(rows, q, provisional); return { better: t.better + x.better, worse: t.worse + x.worse, same: t.same + x.same }; }, { better: 0, worse: 0, same: 0 });
  return (
    <section className="panel scorecard">
      <header className="row">
        <div>
          <h3>{provisional ? 'A first look at the trade-offs' : 'The trade-offs, side by side'}</h3>
          {/* A plain intro (R4-FIX6d); the statistics in "how computed". */}
          <p className="sub">{provisional ? <b className="provisional">Provisional · one paired day; findings can change.</b> : <>{r.seeds.length} paired days · average and range.</>} A: {a.people.desks} places · B: {b.people.desks} places.</p>
        </div>
        <span className="row gap">
          <button className="ghost" aria-label="Download A/B scorecard as CSV" onClick={csv}>CSV</button>
          {/* Export summary (R10b): the recommendation card and the plans open below, as one image. */}
          <button className="ghost" aria-label="Export summary of A/B comparison as an image" title="the recommendation, the bottom line and the plans currently open below, as one image" onClick={() => {
            const root = document.querySelector('.ab');
            exportSummaryPng(`ab-${a.plan.id}-vs-${b.plan.id}-summary.png`, `Plan A: ${nameA} vs plan B: ${nameB}${provisional ? ' · provisional, 1 simulated day' : ` · ${r.seeds.length} simulated days each`}`,
              [{ heading: 'Recommendation', lines: summary.length ? summary : ['No per-person difference between A and B is large enough to act on.'] },
               { heading: 'Bottom line', lines: textsOf(root, '.bottomline p', 2) },
               { heading: 'By question', lines: ([1, 2, 3, 4] as Question[]).map((q) => questionSentence(rows, q, provisional)) }],
              visibleCanvases(root, 3));
          }}>Export summary</button>
        </span>
      </header>
      <ComparisonPlans a={a.plan} b={b.plan} nameA={nameA} nameB={nameB} />
      {summaryPicks(rows, 3, provisional).length > 0 && <div className="table-wrap comparison-highlights"><table><caption>Largest actionable differences{provisional ? ' · provisional' : ''}</caption><thead><tr><th>What changes</th><th>A</th><th>B</th><th>B − A</th><th>Reading</th></tr></thead><tbody>{summaryPicks(rows, 3, provisional).map((x) => <tr key={x.key}><th scope="row">{x.label}<small>{x.unit}</small></th><td data-label="Plan A">{cell(x, x.sa)}</td><td data-label="Plan B">{cell(x, x.sb)}</td><td data-label="B − A">{delta(x)}</td><td data-label="Reading" className={`v-${shownVerdict(x, provisional)}`}>{verdictText(x)}</td></tr>)}</tbody></table></div>}
      {/* The plain summary: the three largest per-person differences with a verdict. */}
      <p className="comparison-first-reading" data-testid="ab-summary">{summary[0] ?? 'No per-person difference is large enough to act on.'}</p>
      {guide && <div className="comparison-guide">{guide}</div>}
      <details className="comparison-reading"><summary>Read all findings</summary><div className="absummary">
        {summary.length ? summary.map((l) => <p key={l}>{l}</p>) : <p>No per-person difference between A and B is large enough to act on (all under 1 s or 5 %, or within the run-to-run spread).</p>}
      </div>
      {/* The bottom line (R5-FIX8): two lines built from the question sentences, on the per-person basis. */}
      <div className="bottomline">
        <p><b>Bottom line (per person who arrived{provisional ? ', provisional — 1 day' : ''}):</b> B is better on {totals.better} of {totals.better + totals.worse + totals.same} rows with a verdict, worse on {totals.worse}, the same on {totals.same}.</p>
        <p>{([1, 2, 3, 4] as Question[]).map((q) => questionSentence(rows, q, provisional)).filter((x) => /better|worse/.test(x)).join(' ') || 'No question shows a clear difference between A and B.'}</p>
      </div>
      </details>
      {fold ? <Fold summary={<b>Who was simulated: desks, people and floor area of A and B</b>} className="table-wrap score people-fold">{() => <PeopleHeader a={a} b={b} r={r} />}</Fold> : <PeopleHeader a={a} b={b} r={r} />}
      {([1, 2, 3, 4] as Question[]).map((q) => {
        const t = questionTally(rows, q, provisional);
        {/* Per-question sentence and strip (R4-FIX6e, R5-FIX8): the same predicate as the cells. */}
        const head = <>
            <p className="qsentence">{fold ? QUESTIONS[q].title : questionSentence(rows, q, provisional)}</p>
            <p className="tally">{fold ? <><span style={{ color: DELTA_BETTER }}>{t.better} better</span> · <span style={{ color: DELTA_WORSE }}>{t.worse} worse</span> · {t.same} same{provisional && ' · provisional'}</> : <><b>Q{q}:</b> <span style={{ color: DELTA_BETTER }}>▲ B better on {t.better}</span>, <span style={{ color: DELTA_WORSE }}>▼ worse on {t.worse}</span>, = same on {t.same} <span className="muted">(per-person rows; grey rows are descriptive)</span></>}</p>
          </>;
        const table = () => (
            <table aria-label={`Q${q} · ${QUESTIONS[q].title}: plan A and B comparison`}>
              <thead><tr><th scope="col">Q{q} · {QUESTIONS[q].title}</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Δ (B − A)</th><th scope="col">verdict</th><th scope="col">Δ %</th></tr></thead>
              <tbody>{rows.filter((x) => x.def.q === q).map((x) => {
                const { def, d, better } = x;
                const flag = !x.perPerson && (overUtilised(def.key, a.metrics[def.key]?.mean ?? 0) || overUtilised(def.key, b.metrics[def.key]?.mean ?? 0));
                const verdict = shownVerdict(x, provisional), pv = prov(x), conf = rowConfidence(x, a, b), rb = robust?.get(x.key);
                const { u, w } = fid(x), exact = d.verdict === 'geometry: exact', cl = w.clearly ? 'clearly ' : '';
                const meter = x.perPerson === 'present' || verdict === 'descriptive' || !conf ? null : meterOf({ k, target, unstable: u.unstable, cls: exact ? 'geometry' : conf.cls, robust: rb?.status, dependsOn: rb?.flips[0] ? ASSUMPTIONS[rb.flips[0].assumption] : undefined });
                const g = def.better && verdict !== 'descriptive' ? BETTER_GLYPH[def.better] : null;
                if (x.na) return (
                  <tr key={x.key} className="na"><td>{x.label} <span className="muted">[{x.unit}]</span></td><td colSpan={5} className="muted">{x.na} (plans A and B have one level each; the stair-share row below still applies to any level change)</td></tr>
                );
                return (
                  <tr key={x.key} title={flag ? OVER_NOTE : undefined} data-key={x.key} data-confidence={conf?.cls} className={[x.perPerson === 'present' ? 'pp secondary' : x.perPerson === 'arrived' ? 'pp primary' : verdict === 'descriptive' ? 'descriptive' : '', conf?.cls === 'artefact' ? 'conf-grey' : ''].filter(Boolean).join(' ') || undefined}>
                    <td>{x.label}{g && <span className="better" title={g[1]}> {g[0]}</span>} <span className="muted">[{x.unit}]</span>{x.chip ? <i className="chip-desc" title={x.chip === Q4_INTERIM ? 'the Q4 verdict basis (density-adjusted vs per person-hour) is an open owner question' : undefined}> {x.chip}</i> : null}{flag ? <span className="flag"> ⚠ &gt; 100 %</span> : null}{x.perPerson !== 'present' && <ConfidenceChip c={conf} />}{x.perPerson !== 'present' && <MeterChip m={meter} />}</td>
                    <td>{cell(x, x.sa)}</td>
                    <td>{cell(x, x.sb)}</td>
                    <td>{delta(x)}</td>
                    <td title={verdictTitle(x)} data-verdict={verdict} data-provisional={pv ? 'true' : undefined}>{pv ? <span className="provisional">{verdict === 'better' ? '▲ B better' : verdict === 'worse' ? '▼ B worse' : sameMark(x)} <i className="cert c-provisional">{PROVISIONAL}</i></span> : verdict === 'secondary' ? <span className="muted">— (secondary)</span> : verdict === 'descriptive' ? <i className="chip-desc">descriptive</i>
                      : verdict === 'better' ? <b className="good" style={{ color: DELTA_BETTER }} data-clearly={w.clearly || undefined}>▲ B {cl}better</b> : verdict === 'worse' ? <b className="bad" style={{ color: DELTA_WORSE }} data-clearly={w.clearly || undefined}>▼ B {cl}worse</b>
                      : verdict === 'same' ? <span className="same">{sameMark(x)}</span> : <span className="muted">no verdict ({d.verdict})</span>}{rb && <RobustBadge r={rb} />}
                      {!exact && verdict !== 'descriptive' && verdict !== 'secondary' && <StageLabel label={w.label} />}<UnstableFlag u={u} /></td>
                    <td>{showRel(def) && Number.isFinite(d.rel) ? `${d.rel >= 0 ? '+' : ''}${fmt(100 * d.rel, 0)} %` : ''}</td>
                  </tr>
                );
              })}</tbody>
            </table>);
        // Fold mode (R1a): the sentence and tally are the summary; the table mounts when opened.
        return fold ? <Fold key={q} className="table-wrap score" summary={head} testId={`fold-q${q}`}>{table}</Fold>
          : <div key={q} className="table-wrap score">{head}{table()}</div>;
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
  const fmtS = (s: Stat) => (Number.isFinite(s.mean) ? fmtStat(s, '', 1, 1, 'people').replace(' (1 day)', '') : '—');
  const row = (label: string, title: string, fa: string, fb: string) => <tr title={title}><td>{label}</td><td>{fa}</td><td>{fb}</td></tr>;
  return (
    <div className="table-wrap score people">
      <table aria-label="A/B comparison denominators">
        <thead><tr><th scope="col">Denominators</th><th scope="col">A: {planShort(a.plan.id)}</th><th scope="col">B: {planShort(b.plan.id)}</th></tr></thead>
        <tbody>
          {row('desks', 'anchors (desks) in the plan', String(a.people.desks), String(b.people.desks))}
          {row('people who arrived (distinct, per day)', 'distinct people per simulated day (a lunch re-entry counts once, a no-show not at all), average and range over the days: the denominator of every "per person who arrived" row', fmtS(st(a.people.arrived_distinct)), fmtS(st(b.people.arrived_distinct)))}
          {row('arrivals including returns from lunch', 'building entries per simulated day, re-entries after lunch or errands included', fmtS(st(a.people.entries)), fmtS(st(b.people.entries)))}
          {row('mean people present (concurrent)', 'Σ per-room mean occupancy over the day, average and range over the days', fmtS(st(a.people.present_mean)), fmtS(st(b.people.present_mean)))}
          {row('peak people present', 'most people in the rooms at once over the 15-min snapshots, average and range over the days', fmtS(st(a.people.present_peak)), fmtS(st(b.people.present_peak)))}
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
  // Floors, as on the Plan tab (owner 2026-11-05, "Yes, all tabs"): a split floor ("L1 - Block x") is one map over its
  // member levels; any other level pairs A and B by its id, as before.
  const floors = useMemo(() => pairedFloors([a.plan, b.plan]), [a, b]);
  const levels = floors.map((f) => f.key);
  const [level, setLevel] = useState(() => (floors.find((f) => a.static.core.rows.some((r) => f.members.includes(r.level))) ?? floors[0])?.key ?? '');
  const lv = useMemo(() => floors.find((f) => f.key === level)?.members ?? [level], [floors, level]);
  const floorName = lv.length > 1 ? floors.find((f) => f.key === level)?.name ?? level : level;
  const onLv = (id: string) => lv.includes(id);
  const [field, setFieldRaw] = useState<FieldId>('core');
  // Presence needs each day's accumulators; a side restored from an earlier run keeps only its model (UX loop 1, R3e).
  const noAcc = runsA.length === 0 || runsB.length === 0;
  const setField = (f: FieldId) => setFieldRaw(f === 'presence' && noAcc ? 'core' : f);
  const [showWc, setShowWc] = useState(false);
  const [relBins, setRelBins] = useState(false);
  const [per, setPer] = useState<'total' | 'per100'>('per100');
  const arrA = statOf(a.people.arrived_distinct).mean, arrB = statOf(b.people.arrived_distinct).mean, canNorm = arrA > 0 && arrB > 0;
  const per100 = per === 'per100' && canNorm && field !== 'core';
  const g = useMemo(() => unionGrid([a.plan, b.plan], lv.length > 1 ? lv : level), [a, b, lv]); // eslint-disable-line react-hooks/exhaustive-deps
  const roomsA = useMemo(() => a.plan.rooms.filter((r) => onLv(r.level)), [a, lv]), roomsB = useMemo(() => b.plan.rooms.filter((r) => onLv(r.level)), [b, lv]); // eslint-disable-line react-hooks/exhaustive-deps
  const idx = useMemo(() => (g ? { a: cellRoomIndex(g, roomsA), b: cellRoomIndex(g, roomsB) } : null), [g, roomsA, roomsB]);
  const T = zoneTile(b.plan);
  // Better / worse only for a normalised scored field (R4-FIX7a): encounters per 100; totals and presence descriptive.
  // Owner decision 2026-10-20 (item 6): encounters scale with density, so the encounter map is descriptive at either
  // scale; the Q4 verdict is the scorecard's density-adjusted row.
  const better: 'lower' | 'higher' | null = field === 'core' ? 'lower' : null;
  const data = useMemo(() => {
    if (!g || !idx || field === 'core') return null;
    const wb = wcMask(idx.b, roomsB), mask = field === 'encounters' && !showWc ? Uint8Array.from(wcMask(idx.a, roomsA), (x, i) => x | wb[i]) : undefined;
    const one = (m: DesignModel, runs: typeof runsA, id: string) => (field === 'presence' ? presenceField(runs, id, g) : encounterField(m, id, g, 'pc'));
    // A split floor: the members' fields summed on the floor's grid.
    const raw = (m: DesignModel, runs: typeof runsA) => lv.length === 1 ? one(m, runs, lv[0]) : lv.map((id) => one(m, runs, id)).reduce((t, f) => { for (let i = 0; i < t.length; i++) t[i] += f[i]; return t; });
    const fa = raw(a, runsA), fb = raw(b, runsB);
    if (per100) { const ka = 100 / arrA, kb = 100 / arrB; for (let i = 0; i < fa.length; i++) { fa[i] *= ka; fb[i] *= kb; } }
    if (mask) for (let i = 0; i < mask.length; i++) if (mask[i]) { fa[i] = 0; fb[i] = 0; }
    const d = Float64Array.from(fa, (x, i) => fb[i] - x);
    const how = field === 'presence' ? 'mean' : 'sum';
    const areas = aggregateDelta(d, g, roomsB, idx.b, how, T, (r) => roomName(b.plan, r.id), mask);
    const aggA = aggregateDelta(fa, g, roomsB, idx.b, how, T, (r) => roomName(b.plan, r.id), mask), aggB = aggregateDelta(fb, g, roomsB, idx.b, how, T, (r) => roomName(b.plan, r.id), mask);
    const ext = Math.max(1e-9, deltaExtent(areas.map((x) => x.value)) || Math.max(0, ...areas.map((x) => Math.abs(x.value))));
    return { fa, fb, d, mask, top: seqTop([fa, fb], mask), topA: topCell(fa, mask), topB: topCell(fb, mask), areas, aggA: new Map(aggA.map((x) => [x.key, x.value])), aggB: new Map(aggB.map((x) => [x.key, x.value])), ext, full: Math.max(0, ...areas.map((x) => Math.abs(x.value))) };
  }, [g, idx, field, lv, a, b, runsA, runsB, showWc, roomsA, roomsB, T, per100, arrA, arrB]);
  // Desk walk-time deltas: anchors matched by id, else by position within 0.5 m (A).
  const desks = useMemo(() => {
    const ra = a.static.core.rows.filter((r) => onLv(r.level)), rb = b.static.core.rows.filter((r) => onLv(r.level));
    return rb.map((r) => {
      const m = ra.find((x) => x.anchor === r.anchor) ?? ra.find((x) => Math.hypot(x.point[0] - r.point[0], x.point[1] - r.point[1]) < 0.5);
      return { point: r.point, a: m?.core?.s, b: r.core?.s };
    });
  }, [a, b, lv]); // eslint-disable-line react-hooks/exhaustive-deps
  const matched = desks.filter((x) => x.a !== undefined && x.b !== undefined);
  // Walk to core on a fixed domain (R4-FIX7c): ±10 s, no neutral band until the owner sets materiality.
  const dExt = CORE_DELTA_S;
  // Desk zones (B's desks moved: fewer than half match): squares of zoneTile m, mean walk of B's desks minus A's in each.
  const zones = useMemo(() => {
    if (!g || matched.length >= 0.5 * desks.length) return null;
    const key = (p: [number, number]) => `${Math.floor((p[0] - g.x0) / T)}:${Math.floor((p[1] - g.y0) / T)}`;
    const acc = new Map<string, { sa: number; na: number; sb: number; nb: number }>();
    const add = (p: [number, number], s: number, side: 'a' | 'b') => { const k = key(p), z = acc.get(k) ?? acc.set(k, { sa: 0, na: 0, sb: 0, nb: 0 }).get(k)!; if (side === 'a') { z.sa += s; z.na++; } else { z.sb += s; z.nb++; } };
    for (const r of a.static.core.rows) if (onLv(r.level) && r.core) add(r.point, r.core.s, 'a');
    for (const r of b.static.core.rows) if (onLv(r.level) && r.core) add(r.point, r.core.s, 'b');
    const out = [...acc.entries()].filter(([, z]) => z.na && z.nb).map(([k, z]) => { const [i, j] = k.split(':').map(Number); return { x0: g.x0 + i * T, y0: g.y0 + j * T, T, d: z.sb / z.nb - z.sa / z.na, na: z.na, nb: z.nb, ma: z.sa / z.na, mb: z.sb / z.nb }; });
    return { cells: out, ext: CORE_DELTA_S };
  }, [g, a, b, lv, matched.length, desks.length, T]); // eslint-disable-line react-hooks/exhaustive-deps
  const sc = useMemo(() => walkScaleFor([...walkValues(a, 1), ...walkValues(b, 1)], 1, relBins), [a, b, relBins]);
  const n = a.n, perR = perRun(a.config), norm = per100 ? ' per 100 arrived' : '';
  const unit = field === 'presence' ? `person-h/m² ${perR}${norm}` : field === 'encounters' ? `planned + chance encounters ${perR}${norm}` : 's walk to nearest core';
  const cellUnit = field === 'presence' ? `person-h/m² ${perR}${norm}` : `encounters per 1 m² cell ${perR}${norm}`;
  const areaUnit = field === 'presence' ? `person-h/m² ${perR}${norm} (room mean)` : `encounters ${perR}${norm} (room total)`;
  const sign = (x: number, dg: number) => `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), dg)}`;
  const dg = field === 'presence' ? 2 : 1;
  // Desk rooms of A ∪ B (rooms with desks): the walk shading is clipped to them (R4-FIX7c).
  const deskRooms = useMemo(() => {
    const pts = [...a.static.core.rows, ...b.static.core.rows].filter((r) => onLv(r.level)).map((r) => r.point);
    return [...roomsA, ...roomsB].filter((r) => !r.is_circulation && pts.some((p) => inside(r.polygon, p)));
  }, [a, b, lv, roomsA, roomsB]); // eslint-disable-line react-hooks/exhaustive-deps
  // Largest difference (R4-FIX7b): from the same aggregate that is drawn; its area is ringed on the map.
  const largest = useMemo(() => {
    if (field === 'core') {
      const src = zones ? zones.cells.map((z) => ({ d: z.d, p: [z.x0 + z.T / 2, z.y0 + z.T / 2] as [number, number], box: [z.x0, z.y0, z.T] as [number, number, number] })) : matched.map((x) => ({ d: x.b! - x.a!, p: x.point, box: undefined as [number, number, number] | undefined }));
      const m = src.reduce<(typeof src)[number] | null>((w, x) => (!w || Math.abs(x.d) > Math.abs(w.d) ? x : w), null);
      if (!m) return null;
      const at = (p: [number, number]) => { for (const pl of [b.plan, a.plan]) { const r = pl.rooms.find((x) => onLv(x.level) && inside(x.polygon, p)); if (r) return roomName(pl, r.id); } return floorName; };
      // A zone is named by the room most of its B desks sit in (its centre may fall on a wall or corridor).
      const zoneRoom = (bx: [number, number, number]) => { const cnt = new Map<string, number>(); for (const r of b.static.core.rows) if (onLv(r.level) && r.point[0] >= bx[0] && r.point[0] < bx[0] + bx[2] && r.point[1] >= bx[1] && r.point[1] < bx[1] + bx[2]) { const rm = b.plan.rooms.find((x) => onLv(x.level) && inside(x.polygon, r.point)); if (rm) cnt.set(rm.id, (cnt.get(rm.id) ?? 0) + 1); } const best = [...cnt.entries()].sort((p, q) => q[1] - p[1])[0]; return best ? roomName(b.plan, best[0]) : at([bx[0] + bx[2] / 2, bx[1] + bx[2] / 2]); };
      return { value: m.d, name: m.box ? `the desk zone in ${zoneRoom(m.box)}` : `a desk in ${at(m.p)}`, p: m.p, box: m.box };
    }
    if (!data) return null;
    const m = data.areas.reduce<AggArea | null>((w, x) => (!w || Math.abs(x.value) > Math.abs(w.value) ? x : w), null);
    return m && m.value ? { value: m.value, name: m.name, poly: m.poly, box: m.box, key: m.key } : null;
  }, [field, zones, matched, data, a, b, lv]); // eslint-disable-line react-hooks/exhaustive-deps
  const extOf = field === 'core' ? dExt : data?.ext ?? 0;
  // Materiality (owner decision 2026-10-20, item 2): a largest walk difference under 1 s is not ringed.
  const largestShown = field === 'core' && largest && Math.abs(largest.value) < THRESHOLDS.same_abs_s.value ? null : largest;
  const largestSentence = largest && !largestShown ? `No desk walks ${THRESHOLDS.same_abs_s.value} s or more differently to its nearest core: ≈ same.` : largestText(largestShown, extOf, field === 'core' ? 's walk to core' : areaUnit, field === 'core' ? 1 : dg);
  const shownLabels = useMemo(() => (data ? labelledAreas(data.areas, dg) : new Set<string>()), [data, dg]);
  const draw = (side: 'a' | 'b' | 'd') => (ctx: CanvasRenderingContext2D, v: View) => {
    const m = side === 'a' ? a : b;
    // Value labels go through one collision pass after the room names (R5-FIX10): collected here, placed at the end.
    const values: ValueLabel[] = [];
    for (const id of lv) drawPlan(ctx, v, side === 'd' ? b.plan : m.plan, id, { labels: false, targets: true, conventions: true }); // desks and benching (R5b)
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
    if (side === 'd') for (const id of lv) drawGhost(ctx, v, a.plan, id);
    for (const id of lv) drawWalls(ctx, v, side === 'd' ? b.plan : m.plan, id, { labels: false, targets: false, conventions: true });
    // Room names on a paper halo, readable on dark fills (R4-FIX7d).
    const dotPts = field === 'core' ? (side === 'd' ? b : m).static.core.rows.filter((r) => onLv(r.level)).map((r) => toScreen(v, r.point[0], r.point[1])) : [];
    // Room names and lift ids win the collision pass (R5-FIX10); the value labels place around them.
    const named = lv.length === 1 ? drawPlanLabels(ctx, v, side === 'd' ? b.plan : m.plan, lv[0], { halo: true, avoidPts: dotPts })
      : { rects: lv.reduce<ReturnType<typeof drawPlanLabels>['rects']>((rs, id) => [...rs, ...drawPlanLabels(ctx, v, floorPlan(side === 'd' ? b.plan : m.plan, lv), id, { halo: true, avoidPts: dotPts, avoid: rs }).rects], []) };
    if (side === 'd' && data) for (const ar of data.areas) if (ar.poly && shownLabels.has(ar.key) && ar.key !== (largest as { key?: string } | null)?.key) { const [cx, cy] = labelAnchor(ar.poly), [x, y] = toScreen(v, cx, cy); values.push({ text: sign(ar.value, dg), x, y: y + 12, fill: deltaFill(ar.value, data.ext, better), weight: Math.abs(ar.value) }); } // under the room name
    if (field === 'core') {
      if (side === 'd') { if (!zones) for (const x of desks) { if (x.a !== undefined && x.b !== undefined) values.push(dot(ctx, v, x.point, deltaFill(x.b - x.a, dExt, 'lower'), Number(Math.abs(x.b - x.a).toFixed(1)) ? `${sign(x.b - x.a, 1)} s` : '', Math.abs(x.b - x.a))); else cross(ctx, v, x.point); } }
      else for (const r of m.static.core.rows.filter((x) => onLv(x.level))) values.push(dot(ctx, v, r.point, r.core ? walkColour(sc, r.core.s) : WHITE, r.core ? `${fmt(r.core.s, 0)} s` : '', r.core?.s ?? 0));
    }
    const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
    // The largest difference ringed and printed (R4-FIX7b), its tag kept inside the pane (R5-FIX10: no "−3.7 s" clip).
    const tag = side === 'd' && largestShown ? ringLargest(ctx, v, largestShown, `${sign(largestShown.value, field === 'core' ? 1 : dg)}${field === 'core' ? ' s' : ''}`, W, H, named.rects) : null;
    for (const p of placeValueLabels(values.filter((x) => x.text), (t) => { ctx.font = VALUE_FONT; return ctx.measureText(t).width; }, [...named.rects, ...(tag ? [tag] : [])], W, H - 30)) valueText(ctx, p.text, (p.box[0] + p.box[2]) / 2, (p.box[1] + p.box[3]) / 2, p.fill);
  };
  // Hover (R3-FIX1f): the value under the cursor, as on the plans.
  const cellAt = (wx: number, wy: number) => (g ? (() => { const i = Math.floor((wx - g.x0) / g.cell), j = Math.floor((wy - g.y0) / g.cell); return i >= 0 && j >= 0 && i < g.cols && j < g.rows ? j * g.cols + i : -1; })() : -1);
  const where = (rooms: typeof roomsA, ix: Int32Array | undefined, c: number) => (ix && c >= 0 && ix[c] >= 0 ? displayName(rooms[ix[c]]) : floorName);
  const info = (side: 'a' | 'b' | 'd') => (wx: number, wy: number): string => {
    const c = cellAt(wx, wy);
    if (c < 0) return '';
    if (field === 'core') {
      if (side !== 'd') { const m = side === 'a' ? a : b, r = m.static.core.rows.filter((x) => onLv(x.level)).find((x) => Math.hypot(x.point[0] - wx, x.point[1] - wy) < 0.6); return r?.core ? `${side.toUpperCase()}: ${deskName(m.plan, r.anchor)}: ${fmt(r.core.s, 1)} s walk to ${verticalName(m.plan, r.core.ref, level)}` : `${side.toUpperCase()}: ${where(side === 'a' ? roomsA : roomsB, side === 'a' ? idx?.a : idx?.b, c)}`; }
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
      const inRoom = (rows: DesignModel['static']['core']['rows']) => rows.filter((r) => onLv(r.level) && r.core && room && inside(room.polygon, r.point)).map((r) => r.core!.s);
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
        <div><h3>Delta maps · B − A</h3><p className="sub">One 1 m grid per level over both plates, the same extent and scale on every panel; B − A per named room of B (desk zones of {fmt(T, 0)} m where no room applies). Average over {n} paired simulated day{n > 1 ? 's' : ''}, {perR}{per100 ? ', per 100 people who arrived' : ''}.</p></div>
      </header>
      <div className="layerbar">
        <div className="seg small">{(['core', 'presence', 'encounters'] as FieldId[]).map((f) => <button key={f} aria-pressed={field === f} disabled={f === 'presence' && noAcc} title={f === 'presence' && noAcc ? 'presence needs the per-day accumulators; a plan restored from an earlier run does not keep them: run the comparison again to see it' : undefined} className={field === f ? 'on' : ''} onClick={() => setField(f)}>{f === 'core' ? 'walk to core (desks)' : f === 'presence' ? 'presence (person-h/m²)' : 'encounters (planned + chance)'}{f === 'presence' && noAcc && <span className="why"> (not kept for a restored plan)</span>}</button>)}</div>
        {field !== 'core' && <span className="seg small" aria-label="scale" title={canNorm ? 'per 100 people who arrived compares the plans like with like; total shows the raw numbers' : 'per 100 needs the people-who-arrived count of both run sets'}>
          <button className={!per100 ? 'on' : ''} onClick={() => setPer('total')}>scale: total</button>
          <button className={per100 ? 'on' : ''} disabled={!canNorm} onClick={() => setPer('per100')}>per 100 people who arrived</button>
        </span>}
        {levels.length > 1 && <div className="seg small">{floors.map((f) => <button key={f.key} className={level === f.key ? 'on' : ''} onClick={() => setLevel(f.key)}>{f.name}</button>)}</div>}
        {field === 'encounters' && <label className="checks"><input type="checkbox" checked={showWc} onChange={(e) => setShowWc(e.target.checked)} />show WCs (not modelled reliably)</label>}
        {field === 'core' && <label className="checks"><input type="checkbox" checked={relBins} onChange={(e) => setRelBins(e.target.checked)} />relative to this plan (quantiles)</label>}
      </div>
      {g && <div className="delta-grid">
        <Pane title={den('A', arrA, a.plan)} g={g} draw={draw('a')} info={info('a')} click={clickInfo} />
        <Pane title={den('B', arrB, b.plan)} g={g} draw={draw('b')} info={info('b')} click={clickInfo} />
        <Pane title={dTitle} g={g} draw={draw('d')} info={info('d')} click={clickInfo} />
      </div>}
      <p className="caption"><b>{better === 'lower' ? 'Blue = shorter walk in B = better for B; brown = worse for B.' : better === 'higher' ? 'Blue = more encounters per 100 people in B = better for B; brown = worse for B.' : field === 'encounters' ? 'Ink = more encounters in B, grey = fewer. Encounters scale with density: descriptive (the Q4 verdict is the density-adjusted row of the scorecard).' : 'Ink = more time spent there in B, grey = less (presence is descriptive: neither is better).'}</b> {largestSentence} <span className="muted">Click a room for A · B · B − A.</span></p>
      <div className="legendbar">
        {field === 'core'
          ? <><span className="lg">A, B [s]{sc.colours.map((c, i) => <span key={c + i}><i className="dot" style={{ background: c }} />{sc.labels[i]}</span>)}<span className="muted">{relBins ? 'quantiles of A ∪ B' : 'fixed absolute bins, as on the plans'}</span></span>
            {ends(`better for B (−${fmt(extOf, 0)} s)`, `(+${fmt(extOf, 0)} s) worse for B`)}
            {!zones && <span className="lg"><i className="xmark">✕</i> desk only in B</span>}
            <span className="lg muted">plan geometry, exact; fixed ±{CORE_DELTA_S} s at {Math.round(CORE_DELTA_ALPHA * 100)} % opacity{zones ? `; each ${fmt(T, 0)} m desk zone with desks in both plans is shaded by mean B − mean A, inside the desk rooms only` : '; desks matched by id or position ≤ 0.5 m'}; dashed grey = A's walls</span></>
          : data && <><span className="lg">A, B <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${seqColours.join(',')})` }} /><span>≥ {fmt(data.top, dg)} {cellUnit}</span><span className="muted">average over {n} simulated day{n > 1 ? 's' : ''}, {perR}</span></span>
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
