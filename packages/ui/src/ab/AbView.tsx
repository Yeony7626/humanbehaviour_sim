// Plan A/B view (architecture node UI "plan A/B at same scenario"; P6 rework scorecard). Two plan options under one run
// config (so one §2.4 scenario), the same N paired seeds (default 5, spec §13 P5) and build. `abCompare` refuses a
// different scenario (E_AB_SCENARIO), seed list or build (E_AB_PAIRING) or preset (E_AB_PRESET). Scorecard: one row per
// design-question metric — A, B, Δ = B − A with its paired-seed CI, Δ %, clear difference vs within noise; delta maps on
// one 1 m grid with shared scales.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PartialRunConfig, Plan } from '@behavior-sim/sim-core';
import { abCompare, type AbResult } from './compare';
import { PLANS, SCENES } from '../app/scenes';
import { fmt } from '../charts/core';
import { downloadText } from '../export/download';
import { toCsv } from '../export/csv';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from '../app/design/seedSet';
import { QUESTIONS, type DesignModel, type MetricDef, type Question } from '../app/design/model';
import { pairedDelta, type Delta } from '../app/design/stats';
import { metricText } from '../app/DesignPanels';
import { overUtilised, OVER_NOTE } from '../charts/MetricTiles';
import { drawPlan, drawWalls } from '../layers/plan';
import { DIVERGING, drawDelta, drawField, encounterField, fieldMax, presenceField, unionGrid } from '../layers/delta';
import { drawScaleBar, walkColour, WALK_COLOURS, walkBinLabels } from '../layers/design';
import { fitView, toScreen, type View } from '../view/transform';
import { INK, PLAN as PLAN_INK, RAMP, SERIES } from '../view/theme';
import type { CellGrid } from '../layers/grid';
import { AbFlow } from './AbFlow';

export function AbView({ env }: { env: { build_hash: string; engine: string } }) {
  const [planA, setPlanA] = useState('office-floor');
  const [planB, setPlanB] = useState('office-floor-cafe-moved');
  const [sceneId, setSceneId] = useState('office-day');
  const [nSeeds, setNSeeds] = useState(DEFAULT_SEEDS);
  const [sets, setSets] = useState<[SeedSet, SeedSet] | null>(null);
  const [result, setResult] = useState<AbResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const scene = SCENES.find((s) => s.id === sceneId)!;

  useEffect(() => { if (!sets) return; const a = sets[0].onChange(() => setTick((n) => n + 1)), b = sets[1].onChange(() => setTick((n) => n + 1)); return () => { a(); b(); }; }, [sets]);
  useEffect(() => () => { sets?.[0].cancel(); sets?.[1].cancel(); }, [sets]);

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
  const prog = sets ? Math.round(50 * (sets[0].state.progress + sets[1].state.progress)) : 0;
  const ma = sets?.[0].model, mb = sets?.[1].model;
  return (
    <div className="ab">
      <div className="ab-form">
        <label>Plan A <select value={planA} onChange={(e) => setPlanA(e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Plan B <select value={planB} onChange={(e) => setPlanB(e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Scenario &amp; population <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{SCENES.filter((s) => !s.config.population).map((s) => <option key={s.id} value={s.id}>{s.name.replace(/ · [^·]*floor[^·]*/, '')}</option>)}</select></label>
        <label>Seeds (paired) <input type="number" min={1} max={20} value={nSeeds} onChange={(e) => setNSeeds(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} style={{ width: 60 }} /></label>
        <button className="primary" disabled={running} onClick={run}>{running ? 'running…' : 'Run A/B'}</button>
        {running && <span className="muted"><progress max={100} value={prog} /> {prog} % · A: {sets![0].state.message} · B: {sets![1].state.message}</span>}
      </div>
      <p className="note">Both sides use the same run config, so the same §2.4 scenario; only the plan differs. Seeds 1…{nSeeds} are paired: Δ is computed per seed (B − A) and its 95 % CI is t₀.₉₇₅ × sd(Δ) / √N. A row is a <b>clear difference</b> when that CI excludes 0, otherwise <b>within noise</b>; plan-geometry rows (walk times) have no seed variance and are exact. One seed = no CI, labelled.</p>
      {error && <div className="error"><b>Refused:</b> {error}</div>}
      {result && ma && mb && <Scorecard r={result} a={ma} b={mb} />}
      {result && sets && sets[0].flow && sets[1].flow && <AbFlow a={sets[0]} b={sets[1]} start_s={result.scenario.window.start_s} />}
      {result && ma && mb && sets && <DeltaMaps a={ma} b={mb} runsA={sets[0].runs} runsB={sets[1].runs} />}
    </div>
  );
}

interface Row { def: MetricDef; d: Delta; better: boolean | null }

function Scorecard({ r, a, b }: { r: AbResult; a: DesignModel; b: DesignModel }) {
  const defs = new Map<string, MetricDef>();
  for (const d of [...a.defs, ...b.defs]) if (!defs.has(d.key)) defs.set(d.key, d);
  const rows: Row[] = [...defs.values()].filter((d) => a.metrics[d.key] || b.metrics[d.key]).map((def) => {
    const d = pairedDelta(a.values[def.key] ?? [], b.values[def.key] ?? [], def.kind === 'geometry');
    const better = !def.better || !d.clear ? null : def.better === 'lower' ? d.mean < 0 : d.mean > 0;
    return { def, d, better };
  });
  const csv = () => downloadText('ab-scorecard.csv', toCsv(['question', 'metric', 'kind', 'a_mean', 'a_ci', 'b_mean', 'b_ci', 'delta', 'delta_ci', 'delta_rel', 'verdict', 'seeds'],
    rows.map(({ def, d }) => [def.q, def.key, def.kind, a.metrics[def.key]?.mean ?? NaN, a.metrics[def.key]?.ci ?? NaN, b.metrics[def.key]?.mean ?? NaN, b.metrics[def.key]?.ci ?? NaN, d.mean, d.ci, d.rel, d.verdict, r.seeds.join(' ')])));
  const unit = (def: MetricDef, v: number) => fmt(v * (def.scale ?? 1), (def.digits ?? 1) + 1);
  return (
    <section className="panel">
      <header className="row">
        <div>
          <h3>Scorecard · A {r.plans.a.id} vs B {r.plans.b.id}</h3>
          <p className="sub">seeds [{r.seeds.join(', ')}] · build {r.build_hash} · day {r.scenario.day_type} · window {fmt(r.scenario.window.start_s / 3600)}–{fmt(r.scenario.window.end_s / 3600)} h · whole run</p>
        </div>
        <button className="ghost" onClick={csv}>CSV</button>
      </header>
      {([1, 2, 3, 4] as Question[]).map((q) => (
        <div key={q} className="table-wrap score">
          <table>
            <thead><tr><th>Q{q} · {QUESTIONS[q].title}</th><th>A</th><th>B</th><th>Δ (B − A)</th><th>Δ %</th><th>verdict</th></tr></thead>
            <tbody>{rows.filter((x) => x.def.q === q).map(({ def, d, better }) => {
              const flag = overUtilised(def.key, a.metrics[def.key]?.mean ?? 0) || overUtilised(def.key, b.metrics[def.key]?.mean ?? 0);
              return (
                <tr key={def.key} title={flag ? OVER_NOTE : undefined}>
                  <td>{def.label} <span className="muted">[{def.unit}]</span>{flag ? <span className="flag"> ⚠ &gt; 100 %</span> : null}</td>
                  <td>{metricText(def, a.metrics[def.key])}</td>
                  <td>{metricText(def, b.metrics[def.key])}</td>
                  <td>{Number.isFinite(d.mean) ? `${d.mean >= 0 ? '+' : ''}${unit(def, d.mean)}${Number.isFinite(d.ci) && d.ci > 0 ? ` ± ${unit(def, d.ci)}` : ''}` : '—'}</td>
                  <td>{Number.isFinite(d.rel) ? `${d.rel >= 0 ? '+' : ''}${fmt(100 * d.rel, 1)} %` : '—'}</td>
                  <td><i className={`cert c-${d.verdict.replace(/[\s:]+/g, '-')}`}>{d.verdict}</i>{better === true ? <b className="good"> B better</b> : better === false ? <b className="bad"> B worse</b> : null}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

type FieldId = 'presence' | 'encounters' | 'core';

function DeltaMaps({ a, b, runsA, runsB }: { a: DesignModel; b: DesignModel; runsA: Parameters<typeof presenceField>[0]; runsB: Parameters<typeof presenceField>[0] }) {
  const levels = [...new Set([...a.plan.levels, ...b.plan.levels].map((l) => l.id))];
  const [level, setLevel] = useState(() => levels.find((l) => a.static.core.rows.some((r) => r.level === l)) ?? levels[0]);
  const [field, setField] = useState<FieldId>('core');
  const g = useMemo(() => unionGrid([a.plan, b.plan], level), [a, b, level]);
  const data = useMemo(() => {
    if (!g) return null;
    if (field === 'core') return null;
    const fa = field === 'presence' ? presenceField(runsA, level, g) : encounterField(a, level, g, 'pc');
    const fb = field === 'presence' ? presenceField(runsB, level, g) : encounterField(b, level, g, 'pc');
    const d = Float64Array.from(fa, (x, i) => fb[i] - x);
    return { fa, fb, d, max: fieldMax(fa, fb), ext: Math.max(0, ...Array.from(d, Math.abs)) };
  }, [g, field, level, a, b, runsA, runsB]);
  // Desk walk-time deltas: anchors matched by id, else by position within 0.5 m (A).
  const desks = useMemo(() => {
    const ra = a.static.core.rows.filter((r) => r.level === level), rb = b.static.core.rows.filter((r) => r.level === level);
    return rb.map((r) => {
      const m = ra.find((x) => x.anchor === r.anchor) ?? ra.find((x) => Math.hypot(x.point[0] - r.point[0], x.point[1] - r.point[1]) < 0.5);
      return { point: r.point, a: m?.core?.s, b: r.core?.s };
    });
  }, [a, b, level]);
  const dExt = Math.max(1, ...desks.map((x) => (x.a !== undefined && x.b !== undefined ? Math.abs(x.b - x.a) : 0)));
  const unit = field === 'presence' ? 'person-hours per m² per run' : field === 'encounters' ? 'planned + chance encounters per 1 m² cell per run' : 's walk to nearest core';
  const ramp = field === 'presence' ? RAMP.blue : RAMP.orange;
  const draw = (side: 'a' | 'b' | 'd') => (ctx: CanvasRenderingContext2D, v: View) => {
    const m = side === 'a' ? a : b;
    if (side !== 'd') { drawPlan(ctx, v, m.plan, level, { labels: false, targets: false }); }
    else { drawPlan(ctx, v, b.plan, level, { labels: false, targets: false }); }
    if (g && data) {
      if (side === 'a') drawField(ctx, v, g, data.fa, data.max, ramp);
      if (side === 'b') drawField(ctx, v, g, data.fb, data.max, ramp);
      if (side === 'd') drawDelta(ctx, v, g, data.d, data.ext);
    }
    if (side === 'd') { drawGhost(ctx, v, a.plan, level); drawWalls(ctx, v, b.plan, level, { labels: true, targets: false }); }
    else drawWalls(ctx, v, m.plan, level, { labels: true, targets: false });
    if (field === 'core') {
      if (side === 'd') for (const x of desks) dot(ctx, v, x.point, x.a !== undefined && x.b !== undefined ? deltaColour((x.b - x.a) / dExt) : '#ffffff', x.a !== undefined && x.b !== undefined ? `${x.b - x.a >= 0 ? '+' : ''}${fmt(x.b - x.a, 1)} s` : 'new');
      else for (const r of m.static.core.rows.filter((x) => x.level === level)) dot(ctx, v, r.point, r.core ? walkColour(r.core.s) : '#fff', r.core ? `${fmt(r.core.s, 0)} s` : '');
    }
  };
  const bins = walkBinLabels();
  return (
    <section className="panel">
      <header className="row">
        <div><h3>Delta maps · B − A</h3><p className="sub">One 1 m grid per level over both plates, identical extent and scale on every panel; A and B share one colour scale (max of both), B − A uses a diverging scale centred on 0 (±max |Δ|). Mean over {a.n} paired seeds, whole run.</p></div>
      </header>
      <div className="layerbar">
        <div className="seg small">{(['core', 'presence', 'encounters'] as FieldId[]).map((f) => <button key={f} className={field === f ? 'on' : ''} onClick={() => setField(f)}>{f === 'core' ? 'walk to core (desks)' : f === 'presence' ? 'presence (s/m²)' : 'encounters'}</button>)}</div>
        {levels.length > 1 && <div className="seg small">{levels.map((l) => <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l}</button>)}</div>}
      </div>
      {g && <div className="delta-grid">
        <Pane title={`A · ${a.plan.id}`} g={g} draw={draw('a')} />
        <Pane title={`B · ${b.plan.id}`} g={g} draw={draw('b')} />
        <Pane title="B − A" g={g} draw={draw('d')} />
      </div>}
      <div className="legendbar">
        {field === 'core'
          ? <><span className="lg">A, B [s]{WALK_COLOURS.map((c, i) => <span key={c}><i className="dot" style={{ background: c }} />{bins[i]}</span>)}</span><span className="lg">B − A <span>−{fmt(dExt, 1)} s</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${DIVERGING.join(',')})` }} /><span>+{fmt(dExt, 1)} s</span> (blue = shorter walk in B)</span><span className="lg muted">plan geometry, exact; desks matched by id or position ≤ 0.5 m; "new" = desk only in B; dashed = A's walls</span></>
          : data && <><span className="lg">A, B <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${ramp.join(',')})` }} /><span>{fmt(data.max, 1)} {unit}</span></span><span className="lg">B − A <span>−{fmt(data.ext, 1)}</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${DIVERGING.join(',')})` }} /><span>+{fmt(data.ext, 1)}</span> (blue = less in B)</span><span className="lg muted">square-root scale for A, B; linear for B − A · dashed = A's walls</span></>}
      </div>
    </section>
  );
}

const deltaColour = (u: number) => { const k = Math.round((0.5 + 0.5 * Math.max(-1, Math.min(1, u))) * (DIVERGING.length - 1)); return DIVERGING[k]; };

function dot(ctx: CanvasRenderingContext2D, v: View, p: [number, number], fill: string, text: string) {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(4, 0.3 * v.scale);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 1.25; ctx.strokeStyle = INK.primary; ctx.stroke();
  if (text && v.scale >= 12) { ctx.font = '600 10px system-ui, sans-serif'; ctx.fillStyle = INK.primary; ctx.fillText(text, x + r + 2, y + 3); }
}

/** A's room outlines dashed under B's walls, so the B − A panel shows what moved. */
function drawGhost(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string) {
  ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.strokeStyle = SERIES[6];
  for (const r of plan.rooms.filter((x) => x.level === level)) {
    ctx.beginPath(); r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.stroke();
  }
  ctx.setLineDash([]);
}

function Pane({ title, g, draw }: { title: string; g: CellGrid; draw: (ctx: CanvasRenderingContext2D, v: View) => void }) {
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = cv.current, el = box.current;
    if (!c || !el) return;
    const w = Math.max(200, el.clientWidth), h = Math.round(w * Math.min(1.2, (g.rows + 2) / (g.cols + 2))) + 30;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = PLAN_INK.background; ctx.fillRect(0, 0, w, h);
    const v = fitView({ x0: g.x0, y0: g.y0, x1: g.x0 + g.cols * g.cell, y1: g.y0 + g.rows * g.cell }, w, h - 30, 1);
    draw(ctx, v);
    drawScaleBar(ctx, v, w, h);
  });
  return <div className="pane" ref={box}><div className="pane-title">{title}</div><canvas ref={cv} /></div>;
}

