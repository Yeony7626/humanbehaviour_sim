// Plan A/B view (architecture node UI "plan A/B at same scenario"; P6 rework scorecard). Two plan options under one run
// config (so one §2.4 scenario), the same N paired seeds (default 5, spec §13 P5) and build. `abCompare` refuses a
// different scenario (E_AB_SCENARIO), seed list or build (E_AB_PAIRING) or preset (E_AB_PRESET). Scorecard: one row per
// design-question metric — A, B, Δ = B − A with its paired-seed CI, Δ %, clear difference vs within noise; delta maps on
// one 1 m grid with shared scales.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PartialRunConfig, Plan } from '@behavior-sim/sim-core';
import { abCompare, type AbResult } from './compare';
import { PLANS, SCENES } from '../app/scenes';
import { fmt } from '../charts/core';
import { downloadText } from '../export/download';
import { toCsv } from '../export/csv';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from '../app/design/seedSet';
import { QUESTIONS, type DesignModel, type MetricDef, type Question } from '../app/design/model';
import { fmtMeanCi, fmtStat, pairedDelta, statOf, type Delta, type Stat } from '../app/design/stats';
import { metricText } from '../app/DesignPanels';
import { overUtilised, OVER_NOTE } from '../charts/MetricTiles';
import { drawPlan, drawWalls } from '../layers/plan';
import { aggregateDelta, BETTER_WORSE, cellRoomIndex, deltaExtent, deltaFill, drawField, encounterField, MORE_LESS, presenceField, SEQUENTIAL, seqTop, topCell, unionGrid, wcMask, type AggArea } from '../layers/delta';
import { zoneTile } from '@behavior-sim/sim-core';
import { drawScaleBar, walkColour, walkScaleFor, walkValues } from '../layers/design';
import { labelAnchor } from '../layers/plan';
import { isWc } from '../app/design/model';
import { displayName } from '../app/names';
import { PlanTips, usePlanTips } from '../view/PlanTips';
import { toWorld } from '../view/transform';
import { fitView, toScreen, type View } from '../view/transform';
import { INK, PLAN as PLAN_INK } from '../view/theme';
import type { CellGrid } from '../layers/grid';
import { AbFlow } from './AbFlow';
import { RunProgress } from '../app/RunProgress';
import { roomName } from '../app/names';
import { perRun } from '../app/design/findings';

/** Plan key (PLANS) of a scene's plan, and its A/B partner (R2F8c). */
export function planPair(sceneId: string): { a: string; b: string } | null {
  const sc = SCENES.find((s) => s.id === sceneId);
  const a = sc && Object.entries(PLANS).find(([, p]) => p.json === sc.plan)?.[0];
  return a && sc?.abPartner ? { a, b: sc.abPartner } : null;
}

/** A/B view. Stays mounted while another tab shows (App hides it), so a running or finished comparison survives a tab
 *  switch (R2F8b); plans and scenario start from the review scene and its A/B partner (R2F8c). */
export function AbView({ env, reviewScene, onRunning, onFlowTops }: { env: { build_hash: string; engine: string }; reviewScene?: string; onRunning?: (on: boolean) => void; /** Peak-hour flow tops per plan id, for the single-plan ghost reference (R3-FIX10). */ onFlowTops?: (t: Record<string, number>) => void }) {
  const init = (reviewScene && planPair(reviewScene)) || { a: 'office-floor', b: 'office-floor-cafe-moved' };
  const scenarioOf = (id?: string) => (id && SCENES.some((s) => s.id === id && !s.config.population) ? id : 'office-day');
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
        <label>Scenario &amp; population <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{SCENES.filter((s) => !s.config.population).map((s) => <option key={s.id} value={s.id}>{s.name.replace(/ · [^·]*floor[^·]*/, '')}</option>)}</select></label>
        <label>Seeds (paired) <input type="number" min={1} max={20} value={nSeeds} onChange={(e) => setNSeeds(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} style={{ width: 60 }} /></label>
        <button className="primary" disabled={running} onClick={run}>{running ? 'running…' : 'Run A/B'}</button>
      </div>
      {running && sets && <RunProgress title={`Simulating plan A and plan B, ${sets[0].seeds.length} seeds each × ${fmt(sets[0].duration / 3600 || 12, 0)} h`} sets={sets} labels={['A', 'B']} />}
      <p className="note">Both sides use the same run config, so the same §2.4 scenario; only the plan differs. Seeds 1…{nSeeds} are paired: Δ is computed per seed (B − A) and its 95 % CI is t₀.₉₇₅ × sd(Δ) / √N. A row is a <b>clear difference</b> when that CI excludes 0, otherwise <b>within noise</b>; plan-geometry rows (walk times) have no seed variance and are exact. One seed = no CI, labelled.</p>
      {error && <div className="error"><b>Refused:</b> {error}</div>}
      {result && ma && mb && <Scorecard r={result} a={ma} b={mb} />}
      {result && sets && sets[0].flow && sets[1].flow && <AbFlow a={sets[0]} b={sets[1]} start_s={result.scenario.window.start_s} arrived={[ma?.people.arrived_distinct ?? [], mb?.people.arrived_distinct ?? []]} />}
      {result && ma && mb && sets && <DeltaMaps a={ma} b={mb} runsA={sets[0].runs} runsB={sets[1].runs} />}
    </div>
  );
}

/** One scorecard row: a registry metric, or its per-person companion (`perPerson`: 'arrived' = per person who arrived,
 *  verdict; 'present' = per mean person present, grey, no verdict), or n/a on one level. */
interface Row { key: string; def: MetricDef; label: string; unit: string; sa?: Stat; sb?: Stat; d: Delta; better: boolean | null; perPerson?: 'arrived' | 'present'; na?: string }

/** Unit of a total divided by people ("p·s/day" ÷ people = "s/day per person"). */
export const perPersonUnit = (u: string) => (u === 'p·s/day' ? 's/day per person' : u === 'per day' ? 'per person per day' : `${u} per person`);
/** A def gets per-person companions when it is a headcount total and not already per area (R3-FIX3). */
export const hasPerPerson = (def: MetricDef) => !!def.total && !def.unit.includes('/100 m²');
/** Per seed (paired): value_i ÷ denominator_i (NaN where the denominator is missing or 0). */
export const perSeed = (values: readonly number[], den: readonly number[]) => values.map((v, i) => (den[i] > 0 ? v / den[i] : NaN));
/** Δ of a share row in percentage points (R3-FIX3 ii). */
export const deltaUnit = (def: MetricDef) => (def.unit === '%' ? ' pp' : '');
const BETTER_GLYPH = { lower: ['↓', 'lower is better'], higher: ['↑', 'higher is better'] } as const;

function Scorecard({ r, a, b }: { r: AbResult; a: DesignModel; b: DesignModel }) {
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
    const label = def.total ? `${def.label} — total (scales with headcount)` : def.unit === '/person·h' ? `${def.label} · person-hours = mean present × ${fmt(hours, 0)} h` : def.label;
    rows.push({ key: def.key, def, label, unit: def.unit, sa: a.metrics[def.key], sb: b.metrics[def.key], d, better: verdictOf(def, d) });
    if (hasPerPerson(def)) {
      // Per person who arrived (distinct people, R3-FIX3), per seed, paired: value_i ÷ arrived_i. Verdict.
      const va = perSeed(a.values[def.key] ?? [], a.people.arrived_distinct ?? []), vb = perSeed(b.values[def.key] ?? [], b.people.arrived_distinct ?? []), dp = pairedDelta(va, vb);
      rows.push({ key: `${def.key}__per_arrived_person`, def, label: `${def.label} — per person who arrived`, unit: perPersonUnit(def.unit), sa: statOf(va), sb: statOf(vb), d: dp, better: verdictOf(def, dp), perPerson: 'arrived' });
      // Per mean person present (concurrent): secondary, grey, no verdict.
      const pa = perSeed(a.values[def.key] ?? [], a.people.present_mean), pb = perSeed(b.values[def.key] ?? [], b.people.present_mean), dq = pairedDelta(pa, pb);
      rows.push({ key: `${def.key}__per_present_person`, def, label: `${def.label} — per mean person present (concurrent)`, unit: perPersonUnit(def.unit), sa: statOf(pa), sb: statOf(pb), d: dq, better: null, perPerson: 'present' });
    }
  }
  const csv = () => downloadText('ab-scorecard.csv', toCsv(['question', 'metric', 'kind', 'a_mean', 'a_ci', 'b_mean', 'b_ci', 'delta', 'delta_ci', 'delta_rel', 'verdict', 'seeds'],
    rows.map((x) => [x.def.q, x.key, x.def.kind, x.sa?.mean ?? NaN, x.sa?.ci ?? NaN, x.sb?.mean ?? NaN, x.sb?.ci ?? NaN, x.d.mean, x.d.ci, x.d.rel, x.na ?? (x.perPerson === 'present' ? 'secondary: no verdict' : x.d.verdict), r.seeds.join(' ')])));
  const cell = (x: Row, s?: Stat) => (x.perPerson ? (s ? fmtStat(s, '', 2, x.def.scale ?? 1) : '—') : metricText(x.def, s));
  const delta = (x: Row) => {
    const sc = x.def.scale ?? 1, d = x.d;
    if (!Number.isFinite(d.mean)) return '—';
    const [m, c] = fmtMeanCi(d.mean * sc, d.ci * sc, (x.def.digits ?? 1) + (x.perPerson ? 2 : 1));
    return `${d.mean >= 0 && !m.startsWith('-') ? '+' : ''}${m}${Number.isFinite(d.ci) && d.ci > 0 ? ` ± ${c}` : ''}${deltaUnit(x.def)}`;
  };
  const verdictTitle = (x: Row) => x.perPerson === 'present' ? 'secondary row: per mean person present (concurrent), no verdict'
    : x.d.verdict === 'clear difference' ? '95 % CI of B − A excludes 0 → clear difference'
    : x.d.verdict === 'within noise' ? '95 % CI of B − A includes 0 → within noise (no verdict)'
    : x.d.verdict === 'geometry: exact' ? 'plan geometry: no seed variance, the difference is exact'
    : x.d.verdict === 'single seed' ? 'one seed: no CI, no verdict' : 'no data';
  return (
    <section className="panel">
      <header className="row">
        <div>
          <h3>Scorecard · A {r.plans.a.id} vs B {r.plans.b.id}</h3>
          <p className="sub">seeds [{r.seeds.join(', ')}] · build {r.build_hash} · day {r.scenario.day_type} · window {fmt(r.scenario.window.start_s / 3600)}–{fmt(r.scenario.window.end_s / 3600)} h · whole run · ↓ lower is better, ↑ higher is better (no arrow: descriptive)</p>
        </div>
        <button className="ghost" onClick={csv}>CSV</button>
      </header>
      <PeopleHeader a={a} b={b} r={r} />
      {([1, 2, 3, 4] as Question[]).map((q) => (
        <div key={q} className="table-wrap score">
          <table>
            <thead><tr><th>Q{q} · {QUESTIONS[q].title}</th><th>A</th><th>B</th><th>Δ (B − A)</th><th>Δ %</th><th>verdict</th></tr></thead>
            <tbody>{rows.filter((x) => x.def.q === q).map((x) => {
              const { def, d, better } = x;
              const flag = !x.perPerson && (overUtilised(def.key, a.metrics[def.key]?.mean ?? 0) || overUtilised(def.key, b.metrics[def.key]?.mean ?? 0));
              const g = def.better ? BETTER_GLYPH[def.better] : null;
              if (x.na) return (
                <tr key={x.key} className="na"><td>{x.label} <span className="muted">[{x.unit}]</span></td><td colSpan={5} className="muted">{x.na} (plans A and B have one level each; the stair-share row below still applies to any level change)</td></tr>
              );
              return (
                <tr key={x.key} title={flag ? OVER_NOTE : undefined} className={x.perPerson === 'present' ? 'pp secondary' : x.perPerson ? 'pp' : undefined}>
                  <td>{x.label}{g && <span className="better" title={g[1]}> {g[0]}</span>} <span className="muted">[{x.unit}]</span>{flag ? <span className="flag"> ⚠ &gt; 100 %</span> : null}</td>
                  <td>{cell(x, x.sa)}</td>
                  <td>{cell(x, x.sb)}</td>
                  <td>{delta(x)}</td>
                  <td>{Number.isFinite(d.rel) ? `${d.rel >= 0 ? '+' : ''}${fmt(100 * d.rel, 1)} %` : '—'}</td>
                  <td title={verdictTitle(x)}>{x.perPerson === 'present' ? <span className="muted">— (secondary)</span> : <><i className={`cert c-${d.verdict.replace(/[\s:]+/g, '-')}`}>{d.verdict}</i>{better === true ? <b className="good"> B better</b> : better === false ? <b className="bad"> B worse</b> : null}</>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

/** Denominators of both options (DS2): desks, people present, NIA. Totals in the rows below scale with these. */
function PeopleHeader({ a, b }: { a: DesignModel; b: DesignModel; r: AbResult }) {
  const st = (v: number[] | undefined) => statOf(v ?? []);
  // One mean ± CI formatter for this table and the scorecard (R3-FIX3 ii): fmtStat (CI to 2 significant figures).
  const fmtS = (s: Stat) => (Number.isFinite(s.mean) ? fmtStat(s, '', 1).replace(' (1 seed)', '') : '—');
  const row = (label: string, title: string, fa: string, fb: string) => <tr title={title}><td>{label}</td><td>{fa}</td><td>{fb}</td></tr>;
  return (
    <div className="table-wrap score people">
      <table>
        <thead><tr><th>Denominators</th><th>A · {a.plan.id}</th><th>B · {b.plan.id}</th></tr></thead>
        <tbody>
          {row('desks', 'anchors (desks) in the plan', String(a.people.desks), String(b.people.desks))}
          {row('people who arrived (distinct, per day)', 'distinct people in the event log per seed (a lunch re-entry counts once, a no-show not at all), mean ± 95 % CI over the seeds: the denominator of every "per person who arrived" row', fmtS(st(a.people.arrived_distinct)), fmtS(st(b.people.arrived_distinct)))}
          {row('entries (incl. returns)', 'building entries per seed, re-entries after lunch or errands included (run record population.arrived)', fmtS(st(a.people.entries)), fmtS(st(b.people.entries)))}
          {row('mean people present (concurrent)', 'Σ per-room mean occupancy over the run window, mean ± 95 % CI over the seeds', fmtS(st(a.people.present_mean)), fmtS(st(b.people.present_mean)))}
          {row('peak people present', 'most people in the rooms at once over the 15-min observer snapshots, mean ± 95 % CI over the seeds', fmtS(st(a.people.present_peak)), fmtS(st(b.people.present_peak)))}
          {row('NIA', 'Σ room area of the modelled levels, circulation included (net internal area as drawn)', `${fmt(a.people.nia_m2, 0)} m²`, `${fmt(b.people.nia_m2, 0)} m²`)}
        </tbody>
      </table>
    </div>
  );
}

type FieldId = 'presence' | 'encounters' | 'core';

/**
 * Delta maps (P6 review round 1, V2 / A9 / DS11; round 3, R3-FIX8 / R3-FIX7 / R3-FIX3 i). A and B on one sequential
 * violet ramp whose top is the 98th percentile of the non-zero cells of both ("≥ top"; WC cells left out on the encounter
 * map); B − A aggregated to B's named rooms, or to desk zones where no room applies, with the value printed in each.
 * Scored fields (walk to core, encounters): the hue means better or worse for B whatever the sign (blue = better for B,
 * orange = worse); presence is descriptive: magenta = less in B, green = more in B. Desk dots use the fixed absolute
 * walk bins of the plan views. Every pane has the plans' hover tooltip.
 */
function DeltaMaps({ a, b, runsA, runsB }: { a: DesignModel; b: DesignModel; runsA: Parameters<typeof presenceField>[0]; runsB: Parameters<typeof presenceField>[0] }) {
  const levels = [...new Set([...a.plan.levels, ...b.plan.levels].map((l) => l.id))];
  const [level, setLevel] = useState(() => levels.find((l) => a.static.core.rows.some((r) => r.level === l)) ?? levels[0]);
  const [field, setField] = useState<FieldId>('core');
  const [showWc, setShowWc] = useState(false);
  const [relBins, setRelBins] = useState(false);
  const g = useMemo(() => unionGrid([a.plan, b.plan], level), [a, b, level]);
  const roomsA = useMemo(() => a.plan.rooms.filter((r) => r.level === level), [a, level]), roomsB = useMemo(() => b.plan.rooms.filter((r) => r.level === level), [b, level]);
  const idx = useMemo(() => (g ? { a: cellRoomIndex(g, roomsA), b: cellRoomIndex(g, roomsB) } : null), [g, roomsA, roomsB]);
  const T = zoneTile(b.plan);
  const better: 'lower' | 'higher' | null = field === 'core' ? 'lower' : field === 'encounters' ? 'higher' : null;
  const data = useMemo(() => {
    if (!g || !idx || field === 'core') return null;
    const wb = wcMask(idx.b, roomsB), mask = field === 'encounters' && !showWc ? Uint8Array.from(wcMask(idx.a, roomsA), (x, i) => x | wb[i]) : undefined;
    const raw = (m: DesignModel, runs: typeof runsA) => (field === 'presence' ? presenceField(runs, level, g) : encounterField(m, level, g, 'pc'));
    const fa = raw(a, runsA), fb = raw(b, runsB);
    if (mask) for (let i = 0; i < mask.length; i++) if (mask[i]) { fa[i] = 0; fb[i] = 0; }
    const d = Float64Array.from(fa, (x, i) => fb[i] - x);
    const areas = aggregateDelta(d, g, roomsB, idx.b, field === 'presence' ? 'mean' : 'sum', T, (r) => roomName(b.plan, r.id), mask);
    const ext = Math.max(1e-9, deltaExtent(areas.map((x) => x.value)) || Math.max(0, ...areas.map((x) => Math.abs(x.value))));
    return { fa, fb, d, mask, top: seqTop([fa, fb], mask), topA: topCell(fa, mask), topB: topCell(fb, mask), areas, ext, full: Math.max(0, ...areas.map((x) => Math.abs(x.value))) };
  }, [g, idx, field, level, a, b, runsA, runsB, showWc, roomsA, roomsB, T]);
  // Desk walk-time deltas: anchors matched by id, else by position within 0.5 m (A).
  const desks = useMemo(() => {
    const ra = a.static.core.rows.filter((r) => r.level === level), rb = b.static.core.rows.filter((r) => r.level === level);
    return rb.map((r) => {
      const m = ra.find((x) => x.anchor === r.anchor) ?? ra.find((x) => Math.hypot(x.point[0] - r.point[0], x.point[1] - r.point[1]) < 0.5);
      return { point: r.point, a: m?.core?.s, b: r.core?.s };
    });
  }, [a, b, level]);
  const matched = desks.filter((x) => x.a !== undefined && x.b !== undefined);
  const dExt = Math.max(0.5, deltaExtent(matched.map((x) => x.b! - x.a!)));
  // Desk zones (B's desks moved: fewer than half match): squares of zoneTile m, mean walk of B's desks minus A's in each.
  const zones = useMemo(() => {
    if (!g || matched.length >= 0.5 * desks.length) return null;
    const key = (p: [number, number]) => `${Math.floor((p[0] - g.x0) / T)}:${Math.floor((p[1] - g.y0) / T)}`;
    const acc = new Map<string, { sa: number; na: number; sb: number; nb: number }>();
    const add = (p: [number, number], s: number, side: 'a' | 'b') => { const k = key(p), z = acc.get(k) ?? acc.set(k, { sa: 0, na: 0, sb: 0, nb: 0 }).get(k)!; if (side === 'a') { z.sa += s; z.na++; } else { z.sb += s; z.nb++; } };
    for (const r of a.static.core.rows) if (r.level === level && r.core) add(r.point, r.core.s, 'a');
    for (const r of b.static.core.rows) if (r.level === level && r.core) add(r.point, r.core.s, 'b');
    const out = [...acc.entries()].filter(([, z]) => z.na && z.nb).map(([k, z]) => { const [i, j] = k.split(':').map(Number); return { x0: g.x0 + i * T, y0: g.y0 + j * T, T, d: z.sb / z.nb - z.sa / z.na, na: z.na, nb: z.nb }; });
    return { cells: out, ext: Math.max(0.5, deltaExtent(out.map((z) => z.d))) };
  }, [g, a, b, level, matched.length, desks.length, T]);
  const sc = useMemo(() => walkScaleFor([...walkValues(a, 1), ...walkValues(b, 1)], 1, relBins), [a, b, relBins]);
  const n = a.n, per = perRun(a.config);
  const unit = field === 'presence' ? `person-h/m² ${per}` : field === 'encounters' ? `planned + chance encounters ${per}` : 's walk to nearest core';
  const cellUnit = field === 'presence' ? `person-h/m² ${per}` : `encounters per 1 m² cell ${per}`;
  const sign = (x: number, dg: number) => `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), dg)}`;
  const dg = field === 'presence' ? 2 : 1;
  const draw = (side: 'a' | 'b' | 'd') => (ctx: CanvasRenderingContext2D, v: View) => {
    const m = side === 'a' ? a : b;
    drawPlan(ctx, v, side === 'd' ? b.plan : m.plan, level, { labels: false, targets: false });
    if (g && data) {
      if (side === 'a') drawField(ctx, v, g, data.fa, data.top, SEQUENTIAL);
      if (side === 'b') drawField(ctx, v, g, data.fb, data.top, SEQUENTIAL);
      if (side === 'd') drawAreas(ctx, v, data.areas, data.ext, better, (x) => sign(x, dg));
      if (data.mask) hatchRooms(ctx, v, (side === 'a' ? roomsA : roomsB).filter((r) => isWc(r.tag)));
    }
    if (side === 'd' && field === 'core' && zones) {
      // Zones clipped to the plates (A ∪ B), so no shading falls outside the building.
      ctx.save(); ctx.beginPath();
      for (const r of [...roomsA, ...roomsB]) r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.clip('nonzero');
      for (const z of zones.cells) {
        const [x, y] = toScreen(v, z.x0, z.y0 + z.T), s = z.T * v.scale;
        ctx.globalAlpha = 0.6; ctx.fillStyle = deltaFill(z.d, zones.ext, 'lower'); ctx.fillRect(x, y, s, s); ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(11,11,11,0.35)'; ctx.lineWidth = 0.75; ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
        if (s >= 30) valueText(ctx, `${sign(z.d, 1)} s`, x + s / 2, y + s / 2);
      }
      ctx.restore();
    }
    if (side === 'd') { drawGhost(ctx, v, a.plan, level); drawWalls(ctx, v, b.plan, level, { labels: true, targets: false }); }
    else drawWalls(ctx, v, m.plan, level, { labels: true, targets: false });
    if (side === 'd' && data) for (const ar of data.areas) if (ar.poly && Math.abs(ar.value) > 0) { const [cx, cy] = labelAnchor(ar.poly), [x, y] = toScreen(v, cx, cy); valueText(ctx, sign(ar.value, dg), x, y + 12); } // under the room name
    if (field === 'core') {
      if (side === 'd') { if (!zones) for (const x of desks) { if (x.a !== undefined && x.b !== undefined) dot(ctx, v, x.point, deltaFill(x.b - x.a, dExt, 'lower'), `${sign(x.b - x.a, 1)} s`); else cross(ctx, v, x.point); } }
      else for (const r of m.static.core.rows.filter((x) => x.level === level)) dot(ctx, v, r.point, r.core ? walkColour(sc, r.core.s) : '#fff', r.core ? `${fmt(r.core.s, 0)} s` : '');
    }
  };
  // Hover (R3-FIX1f): the value under the cursor, as on the plans.
  const cellAt = (wx: number, wy: number) => (g ? (() => { const i = Math.floor((wx - g.x0) / g.cell), j = Math.floor((wy - g.y0) / g.cell); return i >= 0 && j >= 0 && i < g.cols && j < g.rows ? j * g.cols + i : -1; })() : -1);
  const where = (rooms: typeof roomsA, ix: Int32Array | undefined, c: number) => (ix && c >= 0 && ix[c] >= 0 ? displayName(rooms[ix[c]]) : level);
  const info = (side: 'a' | 'b' | 'd') => (wx: number, wy: number): string => {
    const c = cellAt(wx, wy);
    if (c < 0) return '';
    if (field === 'core') {
      if (side !== 'd') { const m = side === 'a' ? a : b, r = m.static.core.rows.filter((x) => x.level === level).find((x) => Math.hypot(x.point[0] - wx, x.point[1] - wy) < 0.6); return r?.core ? `${side.toUpperCase()}: ${fmt(r.core.s, 1)} s walk to ${r.core.ref} from desk ${r.anchor}` : `${side.toUpperCase()}: ${where(side === 'a' ? roomsA : roomsB, side === 'a' ? idx?.a : idx?.b, c)}`; }
      if (zones) { const z = zones.cells.find((q) => wx >= q.x0 && wx < q.x0 + q.T && wy >= q.y0 && wy < q.y0 + q.T); return z ? `B − A = ${sign(z.d, 1)} s walk to core in this ${fmt(T, 0)} m zone (A ${z.na} desks, B ${z.nb})` : ''; }
      const x = matched.find((q) => Math.hypot(q.point[0] - wx, q.point[1] - wy) < 0.6);
      return x ? `B − A = ${sign(x.b! - x.a!, 1)} s at this desk` : '';
    }
    if (!data) return '';
    if (data.mask?.[c]) return 'WC: left out (model artefact: no stall targets)';
    if (side === 'a') return `A: ${fmt(data.fa[c], dg)} ${cellUnit} at this cell (${where(roomsA, idx?.a, c)})`;
    if (side === 'b') return `B: ${fmt(data.fb[c], dg)} ${cellUnit} at this cell (${where(roomsB, idx?.b, c)})`;
    const k = idx?.b[c] ?? -1, ar = data.areas.find((x) => (k >= 0 ? x.key === `r:${roomsB[k].id}` : !!x.box && wx >= x.box[0] && wx < x.box[0] + x.box[2] && wy >= x.box[1] && wy < x.box[1] + x.box[2]));
    return `B − A = ${sign(data.d[c], dg)} ${cellUnit} at this cell${ar ? ` · ${ar.name}: ${sign(ar.value, dg)} ${field === 'presence' ? `person-h/m² ${per} (room mean)` : `encounters ${per} (room total)`}` : ''}`;
  };
  // Largest difference and where (R2F6g).
  const largest = (() => {
    if (field === 'core') {
      const src = zones ? zones.cells.map((z) => ({ d: z.d, p: [z.x0 + z.T / 2, z.y0 + z.T / 2] as [number, number] })) : matched.map((x) => ({ d: x.b! - x.a!, p: x.point }));
      const m = src.reduce<(typeof src)[number] | null>((w, x) => (!w || Math.abs(x.d) > Math.abs(w.d) ? x : w), null);
      const at = (p: [number, number]) => { for (const pl of [b.plan, a.plan]) { const r = pl.rooms.find((x) => x.level === level && inside(x.polygon, p)); if (r) return roomName(pl, r.id); } return level; };
      return m ? `Largest difference: ${sign(m.d, 1)} s walk to core${zones ? ' (zone mean)' : ''} in ${at(m.p)}.` : '';
    }
    if (!data) return '';
    const m = data.areas.reduce<AggArea | null>((w, x) => (!w || Math.abs(x.value) > Math.abs(w.value) ? x : w), null);
    return m && m.value ? `Largest difference: ${sign(m.value, dg)} ${field === 'presence' ? `person-h/m² ${per} (room mean)` : `encounters ${per}`} in ${m.name}.` : '';
  })();
  const topText = (s: 'A' | 'B', t: { i: number; v: number }, ix: Int32Array | undefined, rooms: typeof roomsA) => (t.i >= 0 ? `${s} top cell ${fmt(t.v, dg)} ${cellUnit} in ${where(rooms, ix, t.i)}` : '');
  const dTitle = field === 'core'
    ? (zones ? `B − A · B's desks moved, so desks are compared in ${fmt(T, 0)} m zones · blue = better for B` : 'B − A · desks matched by id or position · blue = better for B')
    : better ? 'B − A per room · blue = better for B, orange = worse' : 'B − A per room · green = more in B, magenta = less (descriptive)';
  const ramp = better === null ? MORE_LESS : BETTER_WORSE;
  const ends = (lo: string, hi: string) => (
    <span className="lg">B − A <span>{lo}</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${ramp.join(',')})` }} /><span>{hi}</span></span>
  );
  const extOf = field === 'core' ? (zones?.ext ?? dExt) : data?.ext ?? 0;
  return (
    <section className="panel">
      <header className="row">
        <div><h3>Delta maps · B − A</h3><p className="sub">One 1 m grid per level over both plates, identical extent and scale on every panel. A and B: one violet ramp, top = 98th percentile of the cells of both (≥ top in the end colour). B − A per named room of B (zones of {fmt(T, 0)} m where no room applies), value printed in each. Mean over {n} paired seed{n > 1 ? 's' : ''}, {per}.</p></div>
      </header>
      <div className="layerbar">
        <div className="seg small">{(['core', 'presence', 'encounters'] as FieldId[]).map((f) => <button key={f} className={field === f ? 'on' : ''} onClick={() => setField(f)}>{f === 'core' ? 'walk to core (desks)' : f === 'presence' ? 'presence (person-h/m²)' : 'encounters (planned + chance)'}</button>)}</div>
        {levels.length > 1 && <div className="seg small">{levels.map((l) => <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l}</button>)}</div>}
        {field === 'encounters' && <label className="checks"><input type="checkbox" checked={showWc} onChange={(e) => setShowWc(e.target.checked)} />show WCs (model artefact: no stall targets)</label>}
        {field === 'core' && <label className="checks"><input type="checkbox" checked={relBins} onChange={(e) => setRelBins(e.target.checked)} />relative to this plan (quantiles)</label>}
      </div>
      {g && <div className="delta-grid">
        <Pane title={`A · ${a.plan.id}`} g={g} draw={draw('a')} info={info('a')} />
        <Pane title={`B · ${b.plan.id}`} g={g} draw={draw('b')} info={info('b')} />
        <Pane title={dTitle} g={g} draw={draw('d')} info={info('d')} />
      </div>}
      <p className="caption"><b>{better === 'lower' ? 'Blue = shorter walk in B = better for B; orange = worse for B.' : better === 'higher' ? 'Blue = more encounters in B = better for B; orange = worse for B.' : 'Green = more time spent there in B, magenta = less (presence is descriptive: neither is better).'}</b> {largest}</p>
      <div className="legendbar">
        {field === 'core'
          ? <><span className="lg">A, B [s]{sc.colours.map((c, i) => <span key={c + i}><i className="dot" style={{ background: c }} />{sc.labels[i]}</span>)}<span className="muted">{relBins ? 'quantiles of A ∪ B' : 'fixed absolute bins, as on the plans'}</span></span>
            {ends(`better for B (−${fmt(extOf, 1)} s)`, `(+${fmt(extOf, 1)} s) worse for B`)}
            {!zones && <span className="lg"><i className="xmark">✕</i> desk only in B</span>}
            <span className="lg muted">plan geometry, exact{zones ? `; each ${fmt(T, 0)} m desk zone with desks in both plans is shaded by mean B − mean A` : '; desks matched by id or position ≤ 0.5 m'}; dashed grey = A's walls</span></>
          : data && <><span className="lg">A, B <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${SEQUENTIAL.join(',')})` }} /><span>≥ {fmt(data.top, dg)} {cellUnit}</span><span className="muted">mean over {n} seed{n > 1 ? 's' : ''}, {per}</span></span>
            <span className="lg muted">{topText('A', data.topA, idx?.a, roomsA)}{data.topB.i >= 0 ? ` · ${topText('B', data.topB, idx?.b, roomsB)}` : ''}</span>
            {better ? ends(`better for B (+${fmt(data.ext, dg)})`, `(−${fmt(data.ext, dg)}) worse for B`) : ends(`less in B (−${fmt(data.ext, dg)})`, `(+${fmt(data.ext, dg)}) more in B`)}
            {data.full > data.ext && <span className="lg muted">colour clipped at the 98th percentile of |room Δ|</span>}
            {data.mask && <span className="lg"><i className="sw hatch" />WC (hatched, left out: model artefact)</span>}
            <span className="lg muted">{unit} · square-root scale for A, B; linear for B − A · dashed grey = A's walls</span></>}
      </div>
    </section>
  );
}

/** B − A areas: rooms filled in their B − A colour, zones as squares (R3-FIX8b). */
function drawAreas(ctx: CanvasRenderingContext2D, v: View, areas: readonly AggArea[], ext: number, better: 'lower' | 'higher' | null, label: (x: number) => string) {
  for (const ar of areas) {
    if (!ar.value) continue;
    ctx.globalAlpha = 0.75; ctx.fillStyle = deltaFill(ar.value, ext, better);
    if (ar.poly) { ctx.beginPath(); ar.poly.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.fill(); }
    else if (ar.box) { const [x, y] = toScreen(v, ar.box[0], ar.box[1] + ar.box[2]), s = ar.box[2] * v.scale; ctx.fillRect(x, y, s, s); ctx.globalAlpha = 1; if (s >= 30) valueText(ctx, label(ar.value), x + s / 2, y + s / 2); }
    ctx.globalAlpha = 1;
  }
}

/** A value printed on a map: 10 px on a white halo. */
function valueText(ctx: CanvasRenderingContext2D, t: string, x: number, y: number) {
  ctx.save(); ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(252,252,251,0.95)'; ctx.lineJoin = 'round';
  ctx.strokeText(t, x, y + 3); ctx.fillStyle = INK.primary; ctx.fillText(t, x, y + 3); ctx.restore();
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

function dot(ctx: CanvasRenderingContext2D, v: View, p: [number, number], fill: string, text: string) {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(3.5, 0.28 * v.scale);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  if (text && v.scale >= 24) { ctx.font = '600 10px system-ui, sans-serif'; ctx.fillStyle = INK.primary; ctx.fillText(text, x + r + 2, y + 3); }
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

function Pane({ title, g, draw, info }: { title: string; g: CellGrid; draw: (ctx: CanvasRenderingContext2D, v: View) => void; /** Hover text at a world point (R3-FIX1f). */ info?: (wx: number, wy: number) => string }) {
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), view = useRef<View | null>(null);
  const tips = usePlanTips(), [w, setW] = useState(300);
  const infoRef = useRef(info); infoRef.current = info;
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const move = (e: PointerEvent) => { const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, v = view.current; if (!v) return; const [wx, wy] = toWorld(v, x, y); tips.hover(infoRef.current?.(wx, wy) ?? '', x, y); };
    const leave = () => tips.hover('', 0, 0);
    c.addEventListener('pointermove', move); c.addEventListener('pointerleave', leave);
    return () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerleave', leave); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  return <div className="pane" ref={box}><div className="pane-title">{title}</div><div className="pane-canvas"><canvas ref={cv} /><PlanTips t={tips} width={w} /></div></div>;
}


function inside(p: readonly (readonly [number, number])[], [x, y]: [number, number]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
