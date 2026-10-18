// behavior-sim app (Phase 6, architecture Layer F "UI"): run a plan, replay it on the plan with visual layers, read the
// charts, compare two plan options at the same scenario, export. Talks to sim-core only through the worker protocol.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AbView } from '../ab/AbView';
import { ActivityChart } from '../charts/ActivityChart';
import { DwellChart } from '../charts/DwellChart';
import { EncounterChart } from '../charts/EncounterChart';
import { dwellByTag, doorSeries, encountersPerHour, queueSeries } from '../charts/derive';
import { LineChart, topSeries } from '../charts/LineChart';
import { MetricTiles } from '../charts/MetricTiles';
import { ObserverChart } from '../charts/ObserverChart';
import { SpaceChart } from '../charts/SpaceChart';
import { perSpaceCsv, summaryCsv } from '../export/csv';
import { downloadCanvasPng, downloadText } from '../export/download';
import { computeVga, type VgaResult } from '../layers/syntaxOverlay';
import { Timeline } from '../replay/Timeline';
import { DEFAULT_LAYERS, type FieldLayer, type LayerState, type Legend, type PlanRenderer } from '../view/PlanRenderer';
import { PlanView } from '../view/PlanView';
import { ENCOUNTER_COLOUR, LOS_COLOUR, RAMP, STATE_GROUPS } from '../view/theme';
import { fmt, hhmm } from '../charts/core';
import { SCENES } from './scenes';
import { browserSession, clock, type RunSession } from './session';
import './app.css';

const ENV = { build_hash: 'dev', engine: typeof navigator !== 'undefined' ? navigator.userAgent.match(/Chrom(e|ium)\/[\d.]+/)?.[0] ?? 'browser' : 'browser' };

const FIELDS: { id: FieldLayer; label: string; hint: string }[] = [
  { id: 'none', label: 'none', hint: 'plan and people only' },
  { id: 'dwell', label: 'dwell heat', hint: 'where people stay: seconds sitting or standing per 0.25 m cell' },
  { id: 'density', label: 'density', hint: 'mean people per m² on the floor' },
  { id: 'flow', label: 'flow', hint: 'where people walk: cell entries while moving' },
  { id: 'los', label: 'congestion (LOS)', hint: 'Fruin level of service A–F from mean density' },
  { id: 'vga', label: 'visual integration', hint: 'VGA integration [HH], 1 m grid (plausibility only)' },
];

export function App() {
  const [tab, setTab] = useState<'run' | 'ab'>('run');
  const [sceneId, setSceneId] = useState(() => { const q = new URLSearchParams(window.location.search).get('scene'); return SCENES.some((s) => s.id === q) ? q! : SCENES[0].id; }); // ?scene=<id>
  const [session, setSession] = useState<RunSession | null>(null);
  const [, setTick] = useState(0);
  const [layers, setLayers] = useState<LayerState>({ ...DEFAULT_LAYERS });
  const [levelSel, setLevelSel] = useState<'all' | number>('all');
  const [legend, setLegend] = useState<Legend>({ field: 'none' });
  const [hoverRoom, setHoverRoom] = useState<string | null>(null);
  const [vga, setVga] = useState(new Map<string, VgaResult>());
  const [vgaBusy, setVgaBusy] = useState(false);
  const renderers = useRef(new Map<number, PlanRenderer>());

  const start = (id: string) => {
    session?.dispose();
    const scene = SCENES.find((s) => s.id === id)!;
    const s = browserSession(`app-${id}-${Date.now()}`, ENV);
    setSession(s); setVga(new Map()); setLevelSel('all');
    (window as unknown as { __session?: RunSession }).__session = s; // console inspection
    s.run(scene.plan, scene.config).catch(() => { /* shown via session state */ });
  };
  useEffect(() => { start(sceneId); return () => session?.dispose(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    if (!session) return;
    const a = session.onChange(() => setTick((n) => n + 1));
    let raf = 0;
    const b = session.replay.onChange(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick((n) => n + 1)); });
    return () => { a(); b(); cancelAnimationFrame(raf); };
  }, [session]);

  // VGA on demand, per level, in the analysis worker.
  useEffect(() => {
    if (layers.field !== 'vga' || !session?.plan) return;
    const missing = session.plan.levels.map((l) => l.id).filter((id) => !vga.has(id));
    if (!missing.length) return;
    setVgaBusy(true);
    Promise.all(missing.map((id) => computeVga(session.rawPlan, id))).then((rs) => {
      setVga((m) => { const n = new Map(m); for (const r of rs) n.set(r.level, r); return n; });
    }).finally(() => setVgaBusy(false));
  }, [layers.field, session, vga]);

  const st = session?.state, rec = session?.record ?? null, plan = session?.plan, cfg = session?.resolved;
  const start_s = cfg?.scenario.window.start_s ?? 0, duration = cfg?.run.duration_s ?? 0;
  const t = session?.replay.time() ?? NaN;
  const done = st?.phase === 'done';
  const derived = useMemo(() => {
    if (!session || !done || !plan) return null;
    const ev = session.events;
    return {
      queues: queueSeries(ev, duration, 300),
      doors: doorSeries(ev, duration, 1800),
      enc: encountersPerHour(ev, duration, ['planned', 'chance', 'copresence']),
      dwell: dwellByTag(ev, plan),
    };
  }, [session, done, plan, duration]);
  const seek = (ts: number) => { void session?.replay.seek(ts); };
  // When a run finishes, park the playhead at the busiest moment (most people in the building) instead of the empty end.
  useEffect(() => {
    if (!session || !done || !session.series.length) return;
    let best = session.series[0];
    for (const p of session.series) if (p.byState.reduce((a, b) => a + b, 0) > best.byState.reduce((a, b) => a + b, 0)) best = p;
    void session.replay.seek(best.t_s);
  }, [session, done]);
  const levels = plan ? (levelSel === 'all' ? plan.levels.map((_, i) => i) : [levelSel]) : [];
  const set = (p: Partial<LayerState>) => setLayers((l) => ({ ...l, ...p }));

  return (
    <div className="app">
      <header className="top">
        <h1>behavior-sim</h1>
        <nav className="seg">
          <button className={tab === 'run' ? 'on' : ''} onClick={() => setTab('run')}>Run &amp; replay</button>
          <button className={tab === 'ab' ? 'on' : ''} onClick={() => setTab('ab')}>A/B compare</button>
        </nav>
        {tab === 'run' && (
          <div className="runbar">
            <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{SCENES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <button className="primary" disabled={st?.phase === 'running'} onClick={() => start(sceneId)}>Run</button>
            <span className={`status ${st?.phase ?? ''}`}>
              {st?.phase === 'running' && <><progress max={duration || 1} value={st.t_s} /> {st.message}</>}
              {st?.phase === 'done' && cfg && <>run done · {plan?.id} · seed {cfg.run.seed} · {clock(cfg, 0)}–{clock(cfg, duration)}</>}
              {st?.phase === 'error' && <>error: {st.message}</>}
            </span>
          </div>
        )}
      </header>

      {tab === 'ab' ? <AbView env={ENV} /> : session && plan && (
        <main className="run">
          <div className="left">
            <div className="layerbar">
              <div className="seg small" role="radiogroup" aria-label="field layer">
                {FIELDS.map((f) => <button key={f.id} title={f.hint} className={layers.field === f.id ? 'on' : ''} onClick={() => set({ field: f.id })}>{f.label}</button>)}
              </div>
              {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow' || layers.field === 'los' || layers.doorCounts || layers.encounters) && (
                <div className="seg small" aria-label="window">
                  <button className={layers.window === 'run' ? 'on' : ''} onClick={() => set({ window: 'run' })}>whole run</button>
                  <button className={layers.window === 'hour' ? 'on' : ''} onClick={() => set({ window: 'hour' })}>hour at playhead</button>
                </div>
              )}
              <div className="checks">
                {([['queues', 'queues'], ['doorCounts', 'door counts'], ['encounters', 'encounter spots'], ['livePairs', 'live encounters'], ['headings', 'heading'], ['actors', 'people'], ['labels', 'labels']] as const).map(([k, label]) => (
                  <label key={k}><input type="checkbox" checked={layers[k]} onChange={(e) => set({ [k]: e.target.checked } as Partial<LayerState>)} />{label}</label>
                ))}
              </div>
              {plan.levels.length > 1 && (
                <div className="seg small" aria-label="level">
                  <button className={levelSel === 'all' ? 'on' : ''} onClick={() => setLevelSel('all')}>all levels</button>
                  {plan.levels.map((l, i) => <button key={l.id} className={levelSel === i ? 'on' : ''} onClick={() => setLevelSel(i)}>{l.id}</button>)}
                </div>
              )}
            </div>
            <div className={`plans n${levels.length}`}>
              {levels.map((i) => (
                <PlanView key={`${session.client.runId}-${i}`} session={session} level={i} layers={layers} highlightRoom={hoverRoom} vga={vga} version={vga.size}
                  height={levels.length > 1 ? 340 : 600} onLegend={i === levels[0] ? setLegend : undefined}
                  register={(lv, r) => { if (r) renderers.current.set(lv, r); else renderers.current.delete(lv); }} />
              ))}
            </div>
            <LegendBar legend={legend} layers={layers} vgaBusy={vgaBusy} start_s={start_s} />
            <Timeline replay={session.replay} duration_s={duration} start_s={start_s} snapshots={session.snapshots.map((s) => s.t_s)} disabled={!done} />
            <div className="exports">
              <span className="muted">Export</span>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-summary-metrics.csv`, summaryCsv(rec))}>summary metrics CSV</button>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-per-space.csv`, perSpaceCsv(rec))}>per-space CSV</button>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-run-record.json`, JSON.stringify(rec, null, 2), 'application/json')}>run record JSON</button>
              {levels.map((i) => <button key={i} onClick={() => { const r = renderers.current.get(i); if (r) downloadCanvasPng(`${plan.id}-${plan.levels[i].id}-${Number.isFinite(t) ? hhmm(start_s + t).replace(':', '') : 'plan'}.png`, r.canvas); }}>plan {plan.levels[i].id} PNG</button>)}
            </div>
          </div>
          <div className="right">
            {!done && <p className="muted pad">Charts appear when the run is done ({st?.message}).</p>}
            {done && rec && derived && (
              <>
                <MetricTiles record={rec} />
                <ActivityChart series={session.series} start_s={start_s} playhead={t} onSeek={seek} />
                <ObserverChart snapshots={session.snapshots} start_s={start_s} t1_s={duration} onSeek={seek} />
                <SpaceChart record={rec} plan={plan} onHover={setHoverRoom} />
                <LineChart title="Queue length" subtitle="most people waiting at once at each door, stair, lift stop or service point, per 5 min" fileName="queues" unit="waiting" step
                  times={derived.queues.times} series={topSeries(derived.queues.series)} start_s={start_s} playhead={t} onSeek={seek} empty="nobody queued in this run" />
                <LineChart title="Door use" subtitle="crossings per 30 min per door (both directions)" fileName="door-crossings" unit="crossings"
                  times={derived.doors.times} series={topSeries(derived.doors.series)} start_s={start_s} playhead={t} onSeek={seek} />
                <EncounterChart times={derived.enc.times} counts={derived.enc.counts} start_s={start_s} onSeek={seek} />
                <DwellChart stats={derived.dwell} />
                {rec.warnings.length > 0 && <details className="warnings"><summary>{rec.warnings.length} run warnings</summary><ul>{rec.warnings.slice(0, 200).map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
              </>
            )}
          </div>
        </main>
      )}
    </div>
  );
}

function LegendBar({ legend, layers, vgaBusy, start_s }: { legend: Legend; layers: LayerState; vgaBusy: boolean; start_s: number }) {
  const ramp = (r: string[]) => `linear-gradient(90deg, ${r.join(',')})`;
  const win = legend.window && layers.window === 'hour' ? ` · ${hhmm(start_s + legend.window[0])}–${hhmm(start_s + legend.window[1])}` : layers.window === 'run' ? ' · whole run' : '';
  return (
    <div className="legendbar">
      {layers.actors && <span className="lg">{STATE_GROUPS.map((g) => <span key={g.name}><i className="dot" style={{ background: g.colour }} />{g.name}</span>)}</span>}
      {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow') && legend.scale && (
        <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(legend.scale.ramp) }} /><span>{fmt(legend.scale.max)} {legend.scale.unit}{win}</span></span>
      )}
      {layers.field === 'flow' && !legend.scale && <span className="lg muted">no flow data yet</span>}
      {layers.field === 'los' && <span className="lg">LOS{Object.keys(LOS_COLOUR).map((k) => <span key={k}><i className="sw" style={{ background: LOS_COLOUR[k] }} />{k}{legend.los?.[k] ? ` (${legend.los[k]})` : ''}</span>)}<span className="muted">{win}</span></span>}
      {layers.field === 'vga' && (vgaBusy ? <span className="lg muted">computing visual integration…</span> : legend.vga && Number.isFinite(legend.vga.min) && (
        <span className="lg"><span>HH {fmt(legend.vga.min)}</span><i className="ramp" style={{ background: ramp(RAMP.violet) }} /><span>{fmt(legend.vga.max)} (more integrated)</span></span>
      ))}
      {(layers.encounters || layers.livePairs) && <span className="lg">{['planned', 'chance', 'copresence'].map((k) => <span key={k}><i className="dot" style={{ background: ENCOUNTER_COLOUR[k] }} />{k}</span>)}</span>}
      <span className="lg muted">plan: drag = pan · Ctrl + wheel = zoom · double-click = fit</span>
    </div>
  );
}
