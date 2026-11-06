// Gaze tab (spec §11.1; owner 2026-10-20): TWO SEPARATE MAPS, never merged — G (gaze heat with wall heights) and E
// (exposure) — the wall elevations of the top-5 signage walls, the first-person view (3D), "Found → Change" findings,
// confidence labels (two on every height band) and the displayed validation checks (not gates). Gaze runs on demand:
// the quick-look seed first, the other run-set seeds only when asked (store.ts).
import { gazeStageText } from '../fidelity/text';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GazeLevel, GazeOutput, Plan } from '@behavior-sim/sim-core';
import { useWidth } from '../charts/core';
import { fmt } from '../charts/format';
import { ConfidenceChip } from '../app/ConfidenceChip';
import { fitView, levelBox } from '../view/transform';
import { floorGroups, floorPlan } from '../view/floors';
import { levelName } from '../app/names';
import { PLAN, RAMPS } from '../view/theme';
import { drawScaleBar } from '../layers/design';
import { drawElevation, drawGazeE, drawGazeG } from '../layers/gaze';
import { drawPlan, drawPlanLabels, drawWalls } from '../layers/plan';
import { drawFocusRing, rowLink, usePlanFocus } from '../view/focusStore';
import type { RunSession } from '../app/session';
import { BAND_NOTE, GAZE_CONFIDENCE } from './confidence';
import { bandText, wallRun, checkRows, exposureRows, facePerM2, floorPerM2, gazeFindings, p98, personHours, REF_LINES, refAgainst, signWalls, zoneCell, zoneRows, type GazeFinding } from './derive';
import type { GazeRun } from './store';

const FirstPerson = lazy(() => import('../view3d/FirstPerson'));

export type GazeMap = 'G' | 'E';

/** Subscribe to a gaze run; returns the output shown (mean over the computed seeds). */
export function useGaze(run: GazeRun | null): GazeOutput | null {
  const [, tick] = useState(0);
  useEffect(() => run?.onChange(() => tick((n) => n + 1)), [run]);
  return run?.shown() ?? null;
}

const ramp = (r: readonly string[]) => `linear-gradient(90deg, ${r.join(',')})`;
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(100 * v)} %`);

/** Canvas fitted to a level box; `draw` paints in CSS px. */
function FitCanvas({ plan, levelId, height, draw, testId, label }: { plan: Plan; levelId: string | readonly string[]; height: number; /** Floor name of a split floor ("L1"). */ label?: string; draw: (ctx: CanvasRenderingContext2D, v: ReturnType<typeof fitView>, w: number, h: number) => void; testId?: string }) {
  const [box, w] = useWidth(800);
  const cv = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(height * dpr);
    c.style.width = `${w}px`; c.style.height = `${height}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(ctx, fitView(levelBox(plan, levelId), w, height - 24, 1.5), w, height);
  });
  return <div ref={box} className="gazecanvas"><canvas ref={cv} data-testid={testId} role="img" aria-label={`${label ?? (typeof levelId === 'string' ? plan.levels.find((x) => x.id === levelId)?.id ?? levelId : levelId.join(', '))} plan drawing; the table beside it lists the same places (select a row to show it here)`} /></div>;
}

/** Left column of the Gaze tab: progress, map switch, the map(s), legend, elevations or the first-person view. */
export function GazeMain({ run, out, plan, levels, dim, session, height, onNeed2d, onCompute, estimate, queuedNote }: { run: GazeRun; out: GazeOutput | null; plan: Plan; levels: number[]; dim: '2d' | '3d'; session: RunSession; height: number; onNeed2d?: () => void;
  /** Opening the tab no longer starts gaze (UX loop 1, R3c): this button does, with its estimate. */ onCompute?: () => void; estimate?: string; /** "queued after the run set" when it was asked for while the run set runs. */ queuedNote?: string }) {
  const [map, setMap] = useState<GazeMap>('G');
  const [sel, setSel] = useState<number | null>(null);
  const { focus, pulse } = usePlanFocus();
  const shown = useMemo(() => (out ? levels.map((i) => out.levels.find((l) => l.id === plan.levels[i]?.id)).filter((x): x is GazeLevel => !!x) : []), [out, levels, plan]);
  // Split levels of one floor ("L1 - Block x") on one canvas (owner 2026-11-05, "Yes, all tabs").
  const floors = useMemo(() => floorGroups(plan).map((f) => ({ f, ls: shown.filter((l) => f.members.includes(l.id)) })).filter((g) => g.ls.length), [shown, plan]);
  const idle = useMemo(() => { const f = floorGroups(plan).find((g) => g.indices.includes(levels[0])); return f ? { ids: f.members, drawn: floorPlan(plan, f.members) } : null; }, [plan, levels]);
  const st = run.state;
  const scale = useMemo(() => {
    const floor = p98(Float64Array.from(shown.flatMap((l) => Array.from(floorPerM2(l)))));
    const wall = p98(Float64Array.from(shown.flatMap((l) => l.G.faces.map((f) => facePerM2(l, f, 'all', plan)))));
    const rows = shown.flatMap((l) => exposureRows(l, plan));
    const zones = shown.flatMap((l) => zoneRows(l));
    return { floorMax: floor, wallMax: wall, eMax: Math.max(1e-9, ...rows.map((r) => r.passersInView)), zMax: Math.max(1e-9, ...zones.map((z) => z.inView)) };
  }, [shown, plan]);
  const seeds = st.seeds.length;
  return (
    <div className="gazemain">
      <div className="layerbar">
        <div className="seg" role="tablist" aria-label="gaze map">
          <button role="tab" aria-selected={map === 'G'} className={map === 'G' ? 'on' : ''} onClick={() => setMap('G')} title="Where eyes land: floor and walls, with the height on the walls">G · gaze heat (with wall heights)</button>
          <button role="tab" aria-selected={map === 'E'} className={map === 'E' ? 'on' : ''} onClick={() => setMap('E')} title="Who is seen by passers: desks, offices, meeting rooms, café / lounge cells">E · exposure</button>
        </div>
        <span className="muted">{out ? `${seeds} simulated day${seeds > 1 ? 's (average)' : ''} · per 100 hours of people on the floor` : ''}</span>
      </div>
      {st.phase === 'running' && <div className="gazeprogress" role="status">Computing where people look{st.running !== undefined ? ` (simulated day ${st.running})` : ''}: <progress max={1} value={st.progress} /> {Math.round(100 * st.progress)} % <span className="muted">(re-simulates the day headless with the gaze pass on; the other tabs keep working)</span></div>}
      {st.phase === 'error' && <div className="error"><b>Gaze error:</b> {st.message}</div>}
      {!out && st.phase !== 'running' && onCompute ? (
        <div className="gazeidle" data-testid="gaze-idle">
          <div className="greyed" aria-hidden="true">{idle && <FitCanvas key={idle.ids[0]} plan={plan} levelId={idle.ids.length > 1 ? idle.ids : idle.ids[0]} height={Math.min(height, 460)} draw={(ctx, v) => { for (const id of idle.ids) drawPlan(ctx, v, idle.drawn, id, { labels: true, targets: true }); for (const id of idle.ids) drawWalls(ctx, v, idle.drawn, id, { labels: false, targets: false }); }} />}</div>
          <div className="gazeidle-cta">
            {queuedNote ? <p role="status"><b>{queuedNote}</b></p> : <button className="primary" onClick={onCompute}>Compute where people look ({estimate ?? 'a few minutes'})</button>}
            <p className="sub">Re-simulates one day with a gaze pass: where eyes land on floors and walls (for signage) and which desks and rooms sit in passers' view (for privacy). The other tabs keep working while it runs.</p>
          </div>
        </div>
      ) : !out ? <p className="muted pad">{st.phase === 'running' ? 'The maps appear when the first simulated day is done.' : 'Not computed yet.'}</p>
        : dim === '3d' ? (
          <Suspense fallback={<p className="muted pad">loading the first-person view…</p>}>
            <FirstPerson session={session} plan={plan} levels={shown} height={height} />
          </Suspense>
        ) : (
          <>
            <div className={`plans n${floors.length}`}>
              {floors.map(({ f, ls }) => {
                const l0 = ls[0], drawn = ls.length > 1 ? floorPlan(plan, f.members) : plan;
                return <FitCanvas key={`${map}-${l0.id}`} plan={plan} levelId={ls.length > 1 ? ls.map((l) => l.id) : l0.id} label={ls.length > 1 ? f.name : undefined} height={floors.length > 1 ? 380 : height} testId={`gaze-${map}-${l0.id}`}
                  draw={(ctx, v, w, h) => {
                    // A split floor: one background, each member over it, one scale bar.
                    const multi = ls.length > 1;
                    if (multi) { ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, w, h); }
                    for (const l of ls) {
                      if (map === 'G') drawGazeG(ctx, v, w, h, plan, l, { floorMax: scale.floorMax, wallMax: scale.wallMax }, { selected: sel, overlay: multi });
                      else drawGazeE(ctx, v, w, h, plan, l, exposureRows(l, plan), zoneRows(l), { max: scale.eMax }, scale.zMax, zoneCell(l), multi);
                    }
                    if (multi) drawScaleBar(ctx, v, w, h);
                    for (const l of ls) drawPlanLabels(ctx, v, drawn, l.id, { halo: true });
                    for (const l of ls) drawFocusRing(ctx, v, l.id, focus, pulse);
                  }} />;
              })}
            </div>
            <GazeLegend map={map} scale={scale} onNeed2d={onNeed2d} />
            {map === 'G' && shown.length > 0 && <Elevations plan={plan} l={[...shown].sort((a, b) => personHours(b) - personHours(a))[0]} max={scale.wallMax} sel={sel} onSel={setSel} />}
          </>
        )}
    </div>
  );
}

function GazeLegend({ map, scale }: { map: GazeMap; scale: { floorMax: number; wallMax: number; eMax: number; zMax: number }; onNeed2d?: () => void }) {
  return map === 'G' ? (
    <div className="legendbar">
      <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(RAMPS.gaze) }} /><span>floor ≥ {fmt(scale.floorMax, 1)} · walls ≥ {fmt(scale.wallMax, 1)} seconds looked at per m², per 100 hours of people</span></span>
      <span className="lg muted">Plan colour is height-integrated: the floor and each wall band sum every height; the heights are in the elevations below. Bands = all viewers; numbers 1–5 = signage walls ranked by walkers, visitors and non-staff people standing or queuing in public rooms ("movers"; staff excluded), with their 50 % peak band.</span>
      <span className="lg"><ConfidenceChip c={GAZE_CONFIDENCE.geometry} /><ConfidenceChip c={GAZE_CONFIDENCE.standSeat} /></span>
    </div>
  ) : (
    <div className="legendbar">
      <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(RAMPS.exposure) }} /><span>desks / rooms ≥ {fmt(scale.eMax / 60, 1)} min in passers' view per 100 hours of people · café / lounge cells scaled to their own max ({fmt(scale.zMax / 60, 1)} min)</span></span>
      <span className="lg muted">Dots = desks (open-plan: every passer; offices and meeting rooms: passers outside the room only, filled as the room mean). Café / lounge cells: seen from routes (walkers outside the room). Ringed 1–5 = most exposed. A separate map from G: never merged into one score.</span>
      <span className="lg"><ConfidenceChip c={GAZE_CONFIDENCE.inView} /><ConfidenceChip c={GAZE_CONFIDENCE.seatedLooked} /></span>
    </div>
  );
}

/** Elevations of the top-5 signage walls (§11.1 UI): true scale 0 → ceiling, 0.1 m bins, peak 50 % band, 1.5 / 2.1 / 2.3 m lines. */
export function Elevations({ plan, l, max, sel, onSel }: { plan: Plan; l: GazeLevel; max: number; sel: number | null; onSel: (n: number | null) => void }) {
  const walls = signWalls(l, plan);
  const [box, w] = useWidth(700);
  if (!walls.length) return <p className="muted">No signage wall yet (no walker looked at a wall ≥ 0.5 m long).</p>;
  const mmax = Math.max(1e-9, p98(walls.flatMap((s) => { const out: number[] = []; for (let u = 0; u < s.face.n_u; u++) for (let z = 0; z < l.G.n_z; z++) { const uw = Math.min(l.G.u_bin_m, s.face.len - u * l.G.u_bin_m); out.push((s.face.u_bins[u * l.G.n_z + z] / (uw * l.G.z_bin_m)) * l.per_100_person_h); } return out; })));
  void max;
  return (
    <section className="panel elevations" aria-label="wall elevations">
      <header className="row"><h3>Wall elevations · top-5 signage walls ({l.id})</h3><span className="muted">true scale · movers (walkers, visitors, non-staff standers; no staff) · look-s per m² per 100 person-h (0 → ≥ {fmt(mmax, 1)}, 98th percentile)</span></header>
      <p className="sub">Height band: <ConfidenceChip c={GAZE_CONFIDENCE.bandWalking} /> <ConfidenceChip c={GAZE_CONFIDENCE.bandSeeking} /> <span className="muted">{BAND_NOTE}</span></p>
      <div ref={box} className="elev-grid">
        {walls.map((s) => (
          <figure key={s.face.id} className={sel === s.rank ? 'on' : ''} onClick={() => onSel(sel === s.rank ? null : s.rank)}>
            <ElevationCanvas l={l} s={s} w={Math.min(w, 900)} max={mmax} />
            <figcaption><b>{s.rank}</b> · {s.name} · peak {bandText(s.band)} · {fmt(s.perM2, 1)} look-s/m² per 100 person-h · {REF_LINES.map((r) => `${r.short} m ${refAgainst(s.band, r.z) === 'in' ? 'in' : refAgainst(s.band, r.z) === 'above' ? 'above' : 'below'} the band`).join(' · ')}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function ElevationCanvas({ l, s, w, max }: { l: GazeLevel; s: ReturnType<typeof signWalls>[number]; w: number; max: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const h = 200;
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawElevation(ctx, w, h, l, wallRun(l, s.face), s.face, max, l.G.u_bin_m);
  });
  return <canvas ref={cv} data-testid={`gaze-elevation-${s.rank}`} />;
}

/** Right column: findings (Found → Change), signage and exposure tables, checks, run-set extension. */
export function GazeRail({ run, out, plan, levels, runSetSeeds, onFocus }: { run: GazeRun; out: GazeOutput | null; plan: Plan; levels: number[]; runSetSeeds: number[]; onFocus?: (f: GazeFinding) => void }) {
  const shown = out ? levels.map((i) => out.levels.find((l) => l.id === plan.levels[i]?.id)).filter((x): x is GazeLevel => !!x) : [];
  const done = run.state.seeds, more = runSetSeeds.filter((s) => !done.includes(s));
  const estMin = run.firstWall_s ? Math.max(1, Math.round((run.firstWall_s * more.length) / 60)) : null;
  return (
    <div className="gazerail">
      <section className="panel shows answer" aria-label="gaze findings">
        <h3>What the gaze maps show</h3>
        {run.restored && out && <p className="sub">Restored from an earlier session (same plan, settings and build): not simulated again.</p>}
        {!out && <p className="muted">Not computed yet: press "Compute where people look" on the left.</p>}
        {shown.flatMap((l) => gazeFindings(l, plan)).map((f) => (
          <p key={`${f.level}-${f.id}`} className="answerline"><b>{f.map} · {levelName(plan, f.level)} · Found:</b> {f.found}. <span className="arrow">→</span> <b>Change:</b> {f.change}. {f.point && onFocus && <button className="ghost inline" onClick={() => onFocus(f)}>show</button>}</p>
        ))}
        <p className="muted" data-testid="gaze-stage">{out ? `${gazeStageText(done.length, runSetSeeds.length || 1)} · ${done.length} simulated day${done.length > 1 ? 's' : ''} · ${shown.map((l) => `${l.id}: ${fmt(personHours(l), 0)} hours of people sampled`).join(' · ')} · two separate maps (G, E), never one score` : ''}</p>
      </section>
      {more.length > 0 && out && (
        <section className="panel">
          <button disabled={run.state.phase === 'running'} onClick={() => run.request(runSetSeeds)}>Average over all {runSetSeeds.length} simulated days{estMin ? ` (≈ ${estMin} min more, in the background)` : ''}</button>
          <p className="sub">Each simulated day is re-run with the gaze pass on (≈ 4 min per day on the ARCH540 floor); the maps switch to the average when they finish.</p>
        </section>
      )}
      {shown.map((l) => <GazeTables key={l.id} l={l} plan={plan} />)}
      {shown.map((l) => <ChecksPanel key={`c-${l.id}`} l={l} />)}
    </div>
  );
}

function GazeTables({ l, plan }: { l: GazeLevel; plan: Plan }) {
  const walls = signWalls(l, plan), rows = exposureRows(l, plan).slice(0, 12);
  return (
    <section className="panel">
      <h3>{l.id} · signage walls (G)</h3>
      <div className="table-wrap"><table><thead><tr><th>#</th><th>wall</th><th>peak 50 % band</th><th>1.5 m sign</th><th>seconds looked at per m², per 100 hours of people</th></tr></thead>
        <tbody>{walls.map((s) => <tr key={s.face.id} {...rowLink(l.id, s.mid, `signage wall ${s.rank}`)}><td>{s.rank}</td><td>{s.name}</td><td>{bandText(s.band)}</td><td>{refAgainst(s.band, 1.5)}</td><td>{fmt(s.perM2, 1)}</td></tr>)}</tbody></table></div>
      {rows.length > 0 && <><h3 className="mt">{l.id} · most exposed (E)</h3>
      <p className="sub">Minutes per 100 hours of people on the floor. <b>Passers in view</b> = people walking, queuing or standing nearby who can see the desk (privacy); <b>seated neighbours in view</b> = people sitting nearby (the open-plan neighbours). The two are kept apart.</p>
      <div className="table-wrap"><table><thead><tr><th>desk / room</th><th>passers in view</th><th>passers looked toward</th><th>seated neighbours in view</th><th>seated looked toward</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} {...rowLink(l.id, r.point, r.name)} title={r.id}><td>{r.name}</td><td>{fmt(r.passersInView / 60, 1)}</td><td>{fmt(r.passersLooked / 60, 2)}</td><td>{fmt(r.seatedInView / 60, 1)}</td><td>{fmt(r.seatedLooked / 60, 2)}</td></tr>)}</tbody></table></div></>}
    </section>
  );
}

function ChecksPanel({ l }: { l: GazeLevel }) {
  return (
    <section className="panel checkspanel" aria-label="validation checks">
      <h3>{l.id} · validation checks (displayed, not gates)</h3>
      <p className="sub">Literature bands for a plausibility read; out of band is shown plainly and is not a plan verdict.</p>
      <div className="table-wrap"><table><thead><tr><th>check</th><th>value</th><th>band</th><th></th><th>person-h</th></tr></thead>
        <tbody>{checkRows(l).map((c) => (
          <tr key={c.key} title={c.note}><td>{c.label} <span className="muted">({c.source})</span></td><td>{pct(c.value)}</td><td>{Math.round(100 * c.band[0])}–{Math.round(100 * c.band[1])} %</td>
            <td className={c.inBand === null ? 'muted' : c.inBand ? 'inband' : 'outband'}>{c.inBand === null ? 'no data' : c.inBand ? '✓ in band' : '✗ out of band'}</td><td>{fmt(c.person_s / 3600, 1)}</td></tr>
        ))}</tbody></table></div>
      <p className="sub">{checkRows(l).filter((c) => c.note).map((c) => `${c.label}: ${c.note}`).join(' · ')}</p>
    </section>
  );
}
