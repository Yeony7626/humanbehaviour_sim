// behavior-sim app (Phase 6, architecture Layer F "UI"; P6 rework for design-decision communication, owner 2026-10-18).
// A design review of one plan: four design questions, each answered on the plan at true scale with numbers over N seeds
// and its design lever; ranked findings pinned on the plan; detailed charts in an evidence drawer; a replay of one seed;
// A/B scorecard with delta maps. Talks to sim-core only through the worker protocol (sim, design and analysis workers).
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AbView } from '../ab/AbView';
import { ActivityChart } from '../charts/ActivityChart';
import { DwellChart } from '../charts/DwellChart';
import { EncounterChart } from '../charts/EncounterChart';
import { dwellByTag, doorSeries, encountersPerHour, queueSeries } from '../charts/derive';
import { LineChart, topSeries } from '../charts/LineChart';
import { MetricTiles } from '../charts/MetricTiles';
import { ObserverChart } from '../charts/ObserverChart';
import { SpaceChart } from '../charts/SpaceChart';
import { designCsv, perRoleCsv, perSpaceCsv, runSetCsv, summaryCsv } from '../export/csv';
import { downloadCanvasPng, downloadText } from '../export/download';
import { computeVga, type VgaResult } from '../layers/syntaxOverlay';
import { Timeline } from '../replay/Timeline';
import { DEFAULT_LAYERS, type DesignOverlay, type FieldLayer, type LayerState, type Legend, type PlanRenderer } from '../view/PlanRenderer';
import { PlanView, type Focus } from '../view/PlanView';
import { ENCOUNTER_COLOUR, LOS_COLOUR, RAMP, STATE_GROUPS } from '../view/theme';
import { fmt, hhmm } from '../charts/core';
import { SCENES } from './scenes';
import { browserSession, clock, type RunSession } from './session';
import { DesignLegend, FindingsPanel, QuestionPanel } from './DesignPanels';
import type { Finding } from './design/findings';
import { QUESTIONS, type Question } from './design/model';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from './design/seedSet';
import { FlowController } from './flow/controller';
import { PURPOSE_KEYS } from '../layers/movement';
import { ClockFlow } from './flow/model';
import { FlowBar, FlowClock, FlowLegend } from './flow/FlowControls';
import './app.css';

// 3D view (P6 scope addition): loaded on first use, so three.js stays out of the 2D app and the render-gate page.
const View3D = lazy(() => import('../view3d/View3D'));

const ENV = { build_hash: typeof __BUILD_HASH__ !== 'undefined' ? __BUILD_HASH__ : 'dev', engine: typeof navigator !== 'undefined' ? navigator.userAgent.match(/Chrom(e|ium)\/[\d.]+/)?.[0] ?? 'browser' : 'browser' };

const FIELDS: { id: FieldLayer; label: string; hint: string }[] = [
  { id: 'none', label: 'none', hint: 'plan and people only' },
  { id: 'dwell', label: 'dwell', hint: 'where people stay: seconds sitting or standing per m², true-scale cells' },
  { id: 'density', label: 'density', hint: 'mean people per m² on the floor over the window' },
  { id: 'flow', label: 'flow', hint: 'where people walk: passes through each cell' },
  { id: 'los', label: 'LOS now', hint: 'Fruin level of service A–F at the playhead (live, spec §11 v1)' },
  { id: 'vga', label: 'visual integration', hint: 'VGA integration [HH], 1 m grid (plausibility only)' },
];

type Tab = Question | 'flow' | 'replay';

export function App() {
  const [tab, setTab] = useState<'review' | 'ab'>('review');
  const [sceneId, setSceneId] = useState(() => { const q = new URLSearchParams(window.location.search).get('scene'); return SCENES.some((s) => s.id === q) ? q! : SCENES[0].id; }); // ?scene=<id>
  const [nSeeds, setNSeeds] = useState(() => { const n = Number(new URLSearchParams(window.location.search).get('seeds')); return Number.isInteger(n) && n >= 1 && n <= 20 ? n : DEFAULT_SEEDS; });
  const [session, setSession] = useState<RunSession | null>(null);
  const [set, setSet] = useState<SeedSet | null>(null);
  const [, setTick] = useState(0);
  const [view, setView] = useState<Tab>(1);
  const [layers, setLayers] = useState<LayerState>({ ...DEFAULT_LAYERS });
  const [showPeople, setShowPeople] = useState(false);
  const [levelSel, setLevelSel] = useState<'all' | number>('all');
  const [dim, setDim] = useState<'2d' | '3d'>(() => (new URLSearchParams(window.location.search).get('view') === '3d' ? '3d' : '2d')); // ?view=3d
  const [legend, setLegend] = useState<Legend>({ field: 'none' });
  const [hoverRoom, setHoverRoom] = useState<string | null>(null);
  const [vga, setVga] = useState(new Map<string, VgaResult>());
  const [vgaBusy, setVgaBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [amenityTag, setAmenityTag] = useState('');
  const [encKinds, setEncKinds] = useState<'pc' | 'co'>('pc');
  const drawer = useRef<HTMLDetailsElement>(null);
  const renderers = useRef(new Map<number, PlanRenderer>());

  const start = (id: string) => {
    session?.dispose(); set?.cancel();
    const scene = SCENES.find((s) => s.id === id)!;
    const s = browserSession(`app-${id}-${Date.now()}`, ENV);
    const ss = new SeedSet(scene.plan, scene.config, seedsFrom(scene.config.run?.seed ?? 1, nSeeds), ENV, `set-${id}`);
    setSession(s); setSet(ss); setVga(new Map()); setLevelSel('all'); setSelected(null); setFocus(null); setAmenityTag('');
    (window as unknown as { __session?: RunSession; __set?: SeedSet }).__session = s; // console inspection
    (window as unknown as { __set?: SeedSet }).__set = ss;
    s.run(scene.plan, scene.config).catch(() => { /* shown via session state */ });
    void ss.run();
  };
  useEffect(() => { start(sceneId); return () => { session?.dispose(); set?.cancel(); }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    if (!session) return;
    const a = session.onChange(() => setTick((n) => n + 1));
    let raf = 0;
    const b = session.replay.onChange(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick((n) => n + 1)); });
    return () => { a(); b(); cancelAnimationFrame(raf); };
  }, [session]);
  useEffect(() => set?.onChange(() => setTick((n) => n + 1)), [set]);

  // Animated flow (P6 legibility fix): one controller per run; run-set flows when the set is done, the replay seed's
  // cumulative flows, trajectory store and time-lapse clock when the replay run is done.
  const flowCtl = useMemo(() => (session ? new FlowController() : null), [session]);
  useEffect(() => { (window as unknown as { __flow?: FlowController | null }).__flow = flowCtl; }, [flowCtl]);
  const setDone = set?.state.phase === 'done';
  useEffect(() => {
    if (!flowCtl || !set || !setDone) return;
    flowCtl.update({ set: set.flow, plan: set.plan });
    if (set.flow && !flowCtl.clock.playing) flowCtl.clock.set({ t: set.flow.peak.t0 + 1800 });
  }, [flowCtl, set, setDone]);


  // VGA on demand, per level, in the analysis worker.
  useEffect(() => {
    if (layers.field !== 'vga' || view !== 'replay' || !session?.plan) return;
    const missing = session.plan.levels.map((l) => l.id).filter((id) => !vga.has(id));
    if (!missing.length) return;
    setVgaBusy(true);
    Promise.all(missing.map((id) => computeVga(session.rawPlan, id))).then((rs) => {
      setVga((m) => { const n = new Map(m); for (const r of rs) n.set(r.level, r); return n; });
    }).finally(() => setVgaBusy(false));
  }, [layers.field, view, session, vga]);

  const st = session?.state, rec = session?.record ?? null, plan = session?.plan, cfg = session?.resolved;
  const model = set?.state.phase === 'done' ? set.model : null, findings = set?.state.phase === 'done' ? set.findings : [];
  const tag = amenityTag || model?.static.amenity[0]?.tag || '';
  const start_s = cfg?.scenario.window.start_s ?? 0, duration = cfg?.run.duration_s ?? 0;
  const t = session?.replay.time() ?? NaN;
  const done = st?.phase === 'done';
  const derived = useMemo(() => {
    if (!session || !done || !plan) return null;
    const ev = session.events;
    return { queues: queueSeries(ev, duration, 300), doors: doorSeries(ev, duration, 1800), enc: encountersPerHour(ev, duration, ['planned', 'chance', 'copresence']), dwell: dwellByTag(ev, plan) };
  }, [session, done, plan, duration]);
  const seek = (ts: number) => { void session?.replay.seek(ts); };
  useEffect(() => {
    if (!flowCtl || !session || !done || !session.movement) return;
    const cf = new ClockFlow(session.plan, { movement: session.movement, events: session.events }, session.resolved.run.seed, session.trajectories, session.levels);
    flowCtl.clock.set({ duration: session.resolved.run.duration_s! });
    flowCtl.update({ clockFlow: cf, store: session.trajectories, plan: session.plan });
  }, [flowCtl, session, done]);
  // When the replay run finishes, park the playhead at the busiest moment (most people in the building).
  useEffect(() => {
    if (!session || !done || !session.series.length) return;
    let best = session.series[0];
    for (const p of session.series) if (p.byState.reduce((a, b) => a + b, 0) > best.byState.reduce((a, b) => a + b, 0)) best = p;
    void session.replay.seek(best.t_s);
  }, [session, done]);
  const levels = plan ? (levelSel === 'all' ? plan.levels.map((_, i) => i) : [levelSel]) : [];
  const setL = (p: Partial<LayerState>) => setLayers((l) => ({ ...l, ...p }));
  const q = view === 'replay' || view === 'flow' ? null : view;
  const effLayers: LayerState = view === 'flow' ? { ...layers, field: 'none', queues: false, livePairs: false, headings: false, doorCounts: false, encounters: false, actors: false }
    : q === null ? layers
    : { ...layers, field: 'none', queues: false, livePairs: false, headings: false, doorCounts: false, encounters: false, actors: showPeople, trails: false };
  // Finding pins stay off the Flow tab (they would cover door numbers and ribbons).
  const overlay: DesignOverlay = useMemo(() => ({ q, model, findings: view === 'flow' ? [] : findings, selected, amenityTag: tag, encKinds }), [q, model, findings, selected, tag, encKinds, view]);

  const pick = (f: Finding) => {
    setSelected(f.id); setView(f.q);
    if (f.pin && plan) {
      const li = plan.levels.findIndex((l) => l.id === f.pin!.level);
      if (levelSel !== 'all' && li >= 0) setLevelSel(li);
      setFocus({ level: f.pin.level, point: f.pin.point, key: Date.now() });
    }
    if (drawer.current) {
      drawer.current.open = true;
      // Scroll only the right column (it scrolls on its own), never the page.
      requestAnimationFrame(() => {
        const el = document.getElementById(f.evidence), col = drawer.current?.closest('.right') as HTMLElement | null;
        if (el && col) col.scrollTo({ top: el.getBoundingClientRect().top - col.getBoundingClientRect().top + col.scrollTop - 8, behavior: 'smooth' });
      });
    }
  };

  const setProgress = set ? Math.round(100 * set.state.progress) : 0;
  return (
    <div className="app">
      <header className="top">
        <h1>behavior-sim</h1>
        <nav className="seg">
          <button className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')}>Design review</button>
          <button className={tab === 'ab' ? 'on' : ''} onClick={() => setTab('ab')}>A/B compare</button>
        </nav>
        {tab === 'review' && (
          <div className="runbar">
            <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{SCENES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <label className="seeds" title="Seeds in the run set; 1 = single seed (no CI, labelled)">seeds <input type="number" min={1} max={20} value={nSeeds} onChange={(e) => setNSeeds(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></label>
            <button className="primary" disabled={st?.phase === 'running' || set?.state.phase === 'running' || set?.state.phase === 'analysing'} onClick={() => start(sceneId)}>Run</button>
            <span className={`status ${set?.state.phase ?? ''}`}>
              {set && (set.state.phase === 'running' || set.state.phase === 'analysing') && <><progress max={100} value={setProgress} /> run set {setProgress} % · {set.state.message}</>}
              {set?.state.phase === 'done' && <>run set: {set.state.message}</>}
              {set?.state.phase === 'error' && <>run set error: {set.state.message}</>}
            </span>
            <span className={`status ${st?.phase ?? ''}`}>
              {st?.phase === 'running' && <><progress max={duration || 1} value={st.t_s} /> replay seed {cfg?.run.seed}: {st.message}</>}
              {st?.phase === 'done' && cfg && <>replay: seed {cfg.run.seed} · {clock(cfg, 0)}–{clock(cfg, duration)}</>}
              {st?.phase === 'error' && <>error: {st.message}</>}
            </span>
          </div>
        )}
      </header>

      {tab === 'ab' ? <AbView env={ENV} /> : session && plan && (
        <main className="run">
          <div className="left">
            <div className="layerbar">
              <div className="seg" role="tablist" aria-label="design question">
                {([1, 2, 3, 4] as Question[]).map((k) => <button key={k} className={view === k ? 'on' : ''} title={QUESTIONS[k].ask} onClick={() => setView(k)}>{k} · {QUESTIONS[k].title}</button>)}
                <button className={view === 'flow' ? 'on' : ''} title="Where and which way people walk: flow lines, door counts, walker trails, destination ribbons, day time-lapse" onClick={() => setView('flow')}>Flow</button>
                <button className={view === 'replay' ? 'on' : ''} onClick={() => setView('replay')}>Replay</button>
              </div>
              <div className="seg small" aria-label="2D or 3D">
                <button className={dim === '2d' ? 'on' : ''} onClick={() => setDim('2d')}>2D plan</button>
                <button className={dim === '3d' ? 'on' : ''} onClick={() => setDim('3d')} title="Levels stacked at true scale; the same evidence draped on the floor">3D</button>
              </div>
              {plan.levels.length > 1 && (
                <div className="seg small" aria-label="level">
                  <button className={levelSel === 'all' ? 'on' : ''} onClick={() => setLevelSel('all')}>all levels</button>
                  {plan.levels.map((l, i) => <button key={l.id} className={levelSel === i ? 'on' : ''} onClick={() => setLevelSel(i)}>{l.id}</button>)}
                </div>
              )}
              {q !== null && <label className="checks"><input type="checkbox" checked={showPeople} onChange={(e) => setShowPeople(e.target.checked)} />people at the playhead (replay seed)</label>}
            </div>
            {view === 'flow' && flowCtl && <FlowBar c={flowCtl} start_s={start_s} />}
            {view === 'replay' && (
              <div className="layerbar">
                <div className="seg small" role="radiogroup" aria-label="field layer">
                  {FIELDS.map((f) => <button key={f.id} title={f.hint} className={layers.field === f.id ? 'on' : ''} onClick={() => setL({ field: f.id })}>{f.label}</button>)}
                </div>
                {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow' || layers.doorCounts || layers.encounters) && (
                  <div className="seg small" aria-label="window">
                    <button className={layers.window === 'run' ? 'on' : ''} onClick={() => setL({ window: 'run' })}>whole run</button>
                    <button className={layers.window === 'hour' ? 'on' : ''} onClick={() => setL({ window: 'hour' })}>hour at playhead</button>
                  </div>
                )}
                <div className="checks">
                  {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow') && <label title="Gaussian smoothing, 0.75 m (flow 0.4 m); off = true-scale cells"><input type="checkbox" checked={layers.smooth} onChange={(e) => setL({ smooth: e.target.checked })} />smoothed (display only)</label>}
                  {([['queues', 'queues'], ['doorCounts', 'door counts'], ['encounters', 'encounter spots'], ['livePairs', 'live encounters'], ['headings', 'heading'], ['actors', 'people'], ['trails', 'walker trails (20 s, by purpose)'], ['labels', 'labels']] as const).map(([k, label]) => (
                    <label key={k}><input type="checkbox" checked={!!layers[k]} onChange={(e) => setL({ [k]: e.target.checked } as Partial<LayerState>)} />{label}</label>
                  ))}
                </div>
              </div>
            )}
            {q !== null && !model && <p className="muted pad">{set?.state.phase === 'error' ? `Run set failed: ${set.state.message}` : `Design evidence appears when the run set is done (${set?.state.message ?? ''}).`}</p>}
            <div className="planwrap">
            {view === 'flow' && flowCtl && dim === '2d' && <FlowClock c={flowCtl} start_s={start_s} />}
            {dim === '3d' ? (
              <Suspense fallback={<p className="muted pad">loading 3D view…</p>}>
                <View3D key={session.client.runId} session={session} levels={levels} layers={effLayers} design={overlay} vga={vga} version={vga.size} focus={focus} height={620} onLegend={setLegend} flow={flowCtl ?? undefined} flowOn={view === 'flow'}
                  overlay={view === 'flow' && flowCtl ? <FlowClock c={flowCtl} start_s={start_s} /> : undefined} />
              </Suspense>
            ) : <div className={`plans n${levels.length}`}>
              {levels.map((i) => (
                <PlanView key={`${session.client.runId}-${i}`} session={session} level={i} layers={effLayers} highlightRoom={hoverRoom} vga={vga} version={vga.size}
                  height={levels.length > 1 ? 380 : 620} onLegend={i === levels[0] ? setLegend : undefined} design={overlay} focus={focus}
                  register={(lv, r) => { if (r) renderers.current.set(lv, r); else renderers.current.delete(lv); }} flow={flowCtl ?? undefined} flowOn={view === 'flow'} />
              ))}
            </div>}
            </div>
            {q !== null && model && <DesignLegend model={model} q={q} amenityTag={tag} setAmenityTag={setAmenityTag} encKinds={encKinds} setEncKinds={setEncKinds} encMax={legend.encMax} />}
            {view === 'flow' && flowCtl && <FlowLegend c={flowCtl} start_s={start_s} />}
            {view === 'replay' && <LegendBar legend={legend} layers={layers} vgaBusy={vgaBusy} start_s={start_s} seed={cfg?.run.seed} />}
            {(view === 'replay' || (q !== null && showPeople)) && <Timeline replay={session.replay} duration_s={duration} start_s={start_s} snapshots={session.snapshots.map((s) => s.t_s)} disabled={!done} />}
            <div className="exports">
              <span className="muted">Export</span>
              <button disabled={!set?.summary} onClick={() => set?.summary && downloadText(`${plan.id}-runset-${set.seeds.length}seeds.csv`, runSetCsv(set.summary))}>run-set aggregate CSV</button>
              <button disabled={!model} onClick={() => model && downloadText(`${plan.id}-design-metrics.csv`, designCsv(model))}>design metrics CSV</button>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-summary-metrics.csv`, summaryCsv(rec))}>summary metrics CSV</button>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-per-space.csv`, perSpaceCsv(rec))}>per-space CSV</button>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-per-role.csv`, perRoleCsv(rec))}>per-role CSV</button>
              <button disabled={!rec} onClick={() => rec && downloadText(`${rec.run_id}-run-record.json`, JSON.stringify(rec, null, 2), 'application/json')}>run record JSON</button>
              {dim === '2d' && levels.map((i) => <button key={i} onClick={() => { const r = renderers.current.get(i); if (r) downloadCanvasPng(`${plan.id}-${plan.levels[i].id}-${q ? `q${q}` : Number.isFinite(t) ? hhmm(start_s + t).replace(':', '') : 'plan'}.png`, r.canvas); }}>plan {plan.levels[i].id} PNG</button>)}
            </div>
          </div>
          <div className="right">
            {model && <FindingsPanel model={model} findings={findings} selected={selected} onSelect={pick} q={q} />}
            {model && q !== null && <QuestionPanel model={model} q={q} />}
            {!model && <p className="muted pad">Findings appear when the {set?.seeds.length ?? nSeeds}-seed run set is done.</p>}
            <details className="drawer" ref={drawer}>
              <summary>Evidence drawer — detailed charts{done ? ` (replay seed ${cfg?.run.seed} unless marked)` : ''}</summary>
              {done && rec && derived ? (
                <>
                  <section id="ev-general"><h4>Headline numbers</h4><MetricTiles record={rec} summary={set?.summary} end={cfg ? clock(cfg, duration) : undefined} /><ActivityChart series={session.series} start_s={start_s} playhead={t} onSeek={seek} /></section>
                  <section id="ev-core"><h4>Q1 · core & vertical — walk to the nearest core per desk</h4>
                    {model && <div className="table-wrap"><table><thead><tr><th>desk</th><th>room</th><th>stair</th><th>lift</th><th>nearest core</th></tr></thead><tbody>
                      {[...model.static.core.rows].sort((a, b) => (b.core?.s ?? 0) - (a.core?.s ?? 0)).map((r) => <tr key={r.anchor}><td>{r.anchor}</td><td>{r.room}</td><td>{r.stair ? `${fmt(r.stair.s, 1)} s · ${fmt(r.stair.m, 1)} m` : '—'}</td><td>{r.lift ? `${fmt(r.lift.s, 1)} s · ${fmt(r.lift.m, 1)} m` : '—'}</td><td>{r.core ? `${r.core.ref}${r.crosses_plate ? ' (crosses plate)' : ''}` : '—'}</td></tr>)}
                    </tbody></table></div>}
                  </section>
                  <section id="ev-circulation"><h4>Q2 · circulation</h4>
                    <LineChart title="Queue length" subtitle="most people waiting at once at each door, stair, lift stop or service point, per 5 min" fileName="queues" unit="waiting" step
                      times={derived.queues.times} series={topSeries(derived.queues.series)} start_s={start_s} playhead={t} onSeek={seek} empty="nobody queued in this run" />
                    <LineChart title="Door use" subtitle="crossings per 30 min per door (both directions)" fileName="door-crossings" unit="crossings"
                      times={derived.doors.times} series={topSeries(derived.doors.series)} start_s={start_s} playhead={t} onSeek={seek} />
                  </section>
                  <section id="ev-amenity"><h4>Q3 · amenity & programme</h4>
                    <SpaceChart record={rec} plan={plan} onHover={setHoverRoom} />
                    <DwellChart stats={derived.dwell} />
                  </section>
                  <section id="ev-collab"><h4>Q4 · collaboration</h4>
                    <EncounterChart times={derived.enc.times} counts={derived.enc.counts} start_s={start_s} onSeek={seek} />
                    <ObserverChart snapshots={session.snapshots} start_s={start_s} t1_s={duration} onSeek={seek} />
                  </section>
                  {rec.warnings.length > 0 && <details className="warnings"><summary>{rec.warnings.length} run warnings</summary><ul>{rec.warnings.slice(0, 200).map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
                </>
              ) : <p className="muted pad">Charts appear when the replay run is done ({st?.message}).</p>}
            </details>
            {q !== null && <p className="sub pad">Click a finding to zoom the plan to its pin and open its evidence.</p>}
          </div>
        </main>
      )}
    </div>
  );
}

function LegendBar({ legend, layers, vgaBusy, start_s, seed }: { legend: Legend; layers: LayerState; vgaBusy: boolean; start_s: number; seed?: number }) {
  const ramp = (r: string[]) => `linear-gradient(90deg, ${r.join(',')})`;
  const win = legend.window && layers.window === 'hour' ? ` · ${hhmm(start_s + legend.window[0])}–${hhmm(start_s + legend.window[1])}` : layers.window === 'run' ? ' · whole run' : '';
  return (
    <div className="legendbar">
      {layers.actors && <span className="lg">{STATE_GROUPS.map((g) => <span key={g.name}><i className="dot" style={{ background: g.colour }} />{g.name}</span>)}</span>}
      {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow') && legend.scale && (
        <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(legend.scale.ramp) }} /><span>≥ {fmt(legend.scale.max)} {legend.scale.unit}{win} · seed {seed}</span><span className="muted">{legend.scale.note}</span></span>
      )}
      {layers.field === 'flow' && !legend.scale && <span className="lg muted">no flow data yet</span>}
      {layers.field === 'los' && <span className="lg">LOS at the playhead{Object.keys(LOS_COLOUR).map((k) => <span key={k}><i className="sw" style={{ background: LOS_COLOUR[k] }} />{k}{legend.los?.[k] ? ` (${legend.los[k]})` : ''}</span>)}<span className="muted">Fruin walkway bands, spec §2.1 los.walkway</span></span>}
      {layers.field === 'vga' && (vgaBusy ? <span className="lg muted">computing visual integration…</span> : legend.vga && Number.isFinite(legend.vga.min) && (
        <span className="lg"><span>HH {fmt(legend.vga.min)}</span><i className="ramp" style={{ background: ramp(RAMP.violet) }} /><span>{fmt(legend.vga.max)} (more integrated)</span></span>
      ))}
      {layers.trails && <span className="lg">trails (last 20 s){PURPOSE_KEYS.map((p) => <span key={p.p}><i className="dot" style={{ background: p.colour }} />{p.label}</span>)}</span>}
      {(layers.encounters || layers.livePairs) && <span className="lg">{['planned', 'chance', 'copresence'].map((k) => <span key={k}><i className="dot" style={{ background: ENCOUNTER_COLOUR[k] }} />{k}</span>)}</span>}
      <span className="lg muted">plan: drag = pan · Ctrl + wheel = zoom · double-click = fit</span>
    </div>
  );
}
