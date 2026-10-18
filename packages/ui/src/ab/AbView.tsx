// Plan A/B view (architecture node UI "plan A/B at same scenario"): run two plan options under one run config (so one
// §2.4 scenario) with the same seeds and build, then compare summary.metrics per side. `abCompare` refuses a different
// scenario (E_AB_SCENARIO), seed list or build (E_AB_PAIRING) or preset (E_AB_PRESET).
import { useState } from 'react';
import { type PartialRunConfig, type RunRecord } from '@behavior-sim/sim-core';
import { abCompare, type AbResult } from './compare';
import { runHeadless } from './runHeadless';
import { PLANS, SCENES } from '../app/scenes';
import { fmt, FONT, linear, useWidth } from '../charts/core';
import { metricLabel, metricUnit, metricValue, METRIC_INFO } from '../charts/MetricTiles';
import { INK, SERIES } from '../view/theme';
import { downloadText } from '../export/download';
import { toCsv } from '../export/csv';

const A_COL = SERIES[0], B_COL = SERIES[1];

export function AbView({ env }: { env: { build_hash: string; engine: string } }) {
  const [planA, setPlanA] = useState('office-floor');
  const [planB, setPlanB] = useState('office-floor-cafe-moved');
  const [sceneId, setSceneId] = useState('office-day');
  const [seedText, setSeedText] = useState('1');
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [result, setResult] = useState<AbResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const scene = SCENES.find((s) => s.id === sceneId)!;
  const duration = scene.config.run?.duration_s ?? 43200;

  const run = async () => {
    const seeds = seedText.split(/[ ,;]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
    if (!seeds.length) { setError('enter at least one seed'); return; }
    setRunning(true); setError(null); setResult(null); setProgress({});
    const config = (seed: number): PartialRunConfig => ({ ...scene.config, run: { ...scene.config.run!, seed } });
    try {
      const side = async (planId: string, tag: string) => {
        const records: RunRecord[] = await Promise.all(seeds.map((seed) => runHeadless(PLANS[planId].json, config(seed), `ab-${tag}-${seed}`,
          (t) => setProgress((p) => ({ ...p, [`${tag}${seed}`]: t })), env)));
        return { config: config(seeds[0]), records };
      };
      const [a, b] = await Promise.all([side(planA, 'A'), side(planB, 'B')]);
      setResult(abCompare(a, b));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setRunning(false); }
  };

  const done = Object.values(progress).reduce((s, t) => s + t, 0), total = duration * 2 * Math.max(1, seedText.split(/[ ,;]+/).filter(Boolean).length);
  return (
    <div className="ab">
      <div className="ab-form">
        <label>Plan A <select value={planA} onChange={(e) => setPlanA(e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Plan B <select value={planB} onChange={(e) => setPlanB(e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <label>Scenario &amp; population <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{SCENES.filter((s) => !s.config.population).map((s) => <option key={s.id} value={s.id}>{s.name.replace(/ · [^·]*floor[^·]*/, '')}</option>)}</select></label>
        <label>Seeds <input value={seedText} onChange={(e) => setSeedText(e.target.value)} style={{ width: 80 }} /></label>
        <button className="primary" disabled={running} onClick={run}>{running ? 'running…' : 'Run A/B'}</button>
        {running && <span className="muted">{Math.round((100 * done) / total)} % · headless, {Object.keys(progress).length || '…'} runs in parallel</span>}
      </div>
      <p className="note">Both sides use the same run config, so the same §2.4 scenario; only the plan differs. Seeds are paired. With more than one seed the mean ± 95 % CI needs a run set, which today refuses real multi-seed runs because <code>config.hash</code> includes the seed (open owner question (j) in decisions.md) — use one seed until that is settled.</p>
      {error && <div className="error"><b>Refused:</b> {error}</div>}
      {result && <AbResultView r={result} />}
    </div>
  );
}

function AbResultView({ r }: { r: AbResult }) {
  const [ref, w] = useWidth(640);
  const keys = [...Object.keys(METRIC_INFO).filter((k) => k in r.metrics), ...Object.keys(r.metrics).filter((k) => !(k in METRIC_INFO))];
  const rowH = 44, labelW = 190, h = keys.length * rowH + 10;
  const csv = () => downloadText('ab-compare.csv', toCsv(['metric', 'a_mean', 'a_ci', 'b_mean', 'b_ci', 'delta', 'delta_rel'],
    keys.map((k) => { const m = r.metrics[k]; return [k, m.a.mean, m.a.ci, m.b.mean, m.b.ci, m.delta, m.delta_rel]; })));
  return (
    <section className="chart">
      <header>
        <div>
          <h3>A <span style={{ color: INK.muted }}>vs</span> B · {r.plans.a.id} vs {r.plans.b.id}</h3>
          <p className="sub">seeds [{r.seeds.join(', ')}] · build {r.build_hash} · day {r.scenario.day_type} · window {fmt(r.scenario.window.start_s / 3600)}–{fmt(r.scenario.window.end_s / 3600)} h · each row on its own scale</p>
        </div>
        <div className="chart-actions"><button className="ghost" onClick={csv}>CSV</button></div>
      </header>
      <div className="legend"><span><i style={{ background: A_COL }} />A {r.plans.a.id}</span><span><i style={{ background: B_COL }} />B {r.plans.b.id}</span></div>
      <div ref={ref} className="plot">
        <svg width={w} height={h} fontFamily={FONT} fontSize={11}>
          {keys.map((k, i) => {
            const m = r.metrics[k];
            const hi = Math.max(m.a.mean + (Number.isFinite(m.a.ci) ? m.a.ci : 0), m.b.mean + (Number.isFinite(m.b.ci) ? m.b.ci : 0), 1e-9) * 1.15;
            const x = linear(0, hi, labelW, w - 150), y = i * rowH + 22;
            const dot = (mean: number, ci: number, c: string, dy: number) => (
              <g>
                {Number.isFinite(ci) && <line x1={x(mean - ci)} x2={x(mean + ci)} y1={y + dy} y2={y + dy} stroke={c} strokeWidth={2} />}
                <circle cx={x(mean)} cy={y + dy} r={5} fill={c} stroke="#fcfcfb" strokeWidth={2} />
              </g>
            );
            const pct = Number.isFinite(m.delta_rel) ? `${m.delta_rel >= 0 ? '+' : ''}${fmt(100 * m.delta_rel, 1)} %` : '—';
            return (
              <g key={k}>
                <title>{`${metricLabel(k)}: A ${metricValue(k, m.a.mean)}, B ${metricValue(k, m.b.mean)} ${metricUnit(k)} (Δ ${pct})`}</title>
                <line x1={labelW} x2={w - 150} y1={y} y2={y} stroke={INK.grid} />
                <text x={labelW - 8} y={y - 4} textAnchor="end" fill={INK.primary}>{metricLabel(k)}</text>
                <text x={labelW - 8} y={y + 10} textAnchor="end" fill={INK.muted} fontSize={10}>{metricUnit(k)}</text>
                {dot(m.a.mean, m.a.ci, A_COL, -5)}
                {dot(m.b.mean, m.b.ci, B_COL, 5)}
                <text x={w - 140} y={y - 3} fill={INK.secondary}>A {metricValue(k, m.a.mean)} · B {metricValue(k, m.b.mean)}</text>
                <text x={w - 140} y={y + 11} fill={INK.primary} fontWeight={600}>Δ {pct}</text>
                <text x={x(0)} y={y + 20} fill={INK.muted} fontSize={9} textAnchor="middle">0</text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
