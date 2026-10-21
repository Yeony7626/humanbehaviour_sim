// Gaze tab (spec §11.1; owner 2026-10-20): TWO SEPARATE MAPS, never merged — G (gaze heat with wall heights) and E
// (exposure) — the wall elevations of the top-5 signage walls, the first-person view (3D), "Found → Change" findings,
// confidence labels (two on every height band) and the displayed validation checks (not gates). Gaze runs on demand:
// the quick-look seed first, the other run-set seeds only when asked (store.ts).
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GazeLevel, GazeOutput, Plan } from '@behavior-sim/sim-core';
import { useWidth } from '../charts/core';
import { fmt } from '../charts/format';
import { ConfidenceChip } from '../app/ConfidenceChip';
import { fitView, levelBox } from '../view/transform';
import { RAMPS } from '../view/theme';
import { drawElevation, drawGazeE, drawGazeG } from '../layers/gaze';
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
function FitCanvas({ plan, levelId, height, draw, testId }: { plan: Plan; levelId: string; height: number; draw: (ctx: CanvasRenderingContext2D, v: ReturnType<typeof fitView>, w: number, h: number) => void; testId?: string }) {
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
  return <div ref={box} className="gazecanvas"><canvas ref={cv} data-testid={testId} /></div>;
}

/** Left column of the Gaze tab: progress, map switch, the map(s), legend, elevations or the first-person view. */
export function GazeMain({ run, out, plan, levels, dim, session, height, onNeed2d }: { run: GazeRun; out: GazeOutput | null; plan: Plan; levels: number[]; dim: '2d' | '3d'; session: RunSession; height: number; onNeed2d?: () => void }) {
  const [map, setMap] = useState<GazeMap>('G');
  const [sel, setSel] = useState<number | null>(null);
  const shown = useMemo(() => (out ? levels.map((i) => out.levels.find((l) => l.id === plan.levels[i]?.id)).filter((x): x is GazeLevel => !!x) : []), [out, levels, plan]);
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
          <button className={map === 'G' ? 'on' : ''} onClick={() => setMap('G')} title="Where eyes land: floor and walls, with the height on the walls">G · gaze heat (with wall heights)</button>
          <button className={map === 'E' ? 'on' : ''} onClick={() => setMap('E')} title="Who is seen by passers: desks, offices, meeting rooms, café / lounge cells">E · exposure</button>
        </div>
        <span className="muted">{out ? `${seeds} seed${seeds > 1 ? 's' : ''}${seeds > 1 ? ' (mean)' : ` (seed ${st.seeds[0]})`} · per 100 person-h on the floor` : ''}</span>
      </div>
      {st.phase === 'running' && <div className="gazeprogress" role="status">Computing gaze{st.running !== undefined ? ` for seed ${st.running}` : ''}: <progress max={1} value={st.progress} /> {Math.round(100 * st.progress)} % <span className="muted">(re-simulates the day headless with the gaze pass on; the other tabs keep working)</span></div>}
      {st.phase === 'error' && <div className="error"><b>Gaze error:</b> {st.message}</div>}
      {!out ? <p className="muted pad">{st.phase === 'running' ? 'The maps appear when the first seed is done.' : 'Gaze is off by default; it starts when this tab opens.'}</p>
        : dim === '3d' ? (
          <Suspense fallback={<p className="muted pad">loading the first-person view…</p>}>
            <FirstPerson session={session} plan={plan} levels={shown} height={height} />
          </Suspense>
        ) : (
          <>
            <div className={`plans n${shown.length}`}>
              {shown.map((l) => {
                const rows = exposureRows(l, plan), zones = zoneRows(l);
                return <FitCanvas key={`${map}-${l.id}`} plan={plan} levelId={l.id} height={shown.length > 1 ? 380 : height} testId={`gaze-${map}-${l.id}`}
                  draw={(ctx, v, w, h) => (map === 'G' ? drawGazeG(ctx, v, w, h, plan, l, { floorMax: scale.floorMax, wallMax: scale.wallMax }, { selected: sel })
                    : drawGazeE(ctx, v, w, h, plan, l, rows, zones, { max: scale.eMax }, scale.zMax, zoneCell(l)))} />;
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
      <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(RAMPS.gaze) }} /><span>floor ≥ {fmt(scale.floorMax, 1)} · walls ≥ {fmt(scale.wallMax, 1)} look-s per m² per 100 person-h</span></span>
      <span className="lg muted">Plan colour is height-integrated: the floor and each wall band sum every height; the heights are in the elevations below. Bands = all viewers; numbers 1–5 = signage walls ranked by walkers, visitors and non-staff people standing or queuing in public rooms ("movers"; staff excluded, owner 2026-10-20), with their 50 % peak band.</span>
      <span className="lg"><ConfidenceChip c={GAZE_CONFIDENCE.geometry} /><ConfidenceChip c={GAZE_CONFIDENCE.standSeat} /></span>
    </div>
  ) : (
    <div className="legendbar">
      <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(RAMPS.exposure) }} /><span>desks / rooms ≥ {fmt(scale.eMax / 60, 1)} min in passers' view per 100 person-h · café / lounge cells scaled to their own max ({fmt(scale.zMax / 60, 1)} min)</span></span>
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
        {!out && <p className="muted">Waiting for the first gaze seed.</p>}
        {shown.flatMap((l) => gazeFindings(l, plan)).map((f) => (
          <p key={`${f.level}-${f.id}`} className="answerline"><b>{f.map} · {f.level} · Found:</b> {f.found}. <span className="arrow">→</span> <b>Change:</b> {f.change}. {f.point && onFocus && <button className="ghost inline" onClick={() => onFocus(f)}>show</button>}</p>
        ))}
        <p className="muted">{out ? `${done.length} seed${done.length > 1 ? 's' : ''} · ${shown.map((l) => `${l.id}: ${fmt(personHours(l), 0)} person-h sampled`).join(' · ')} · two separate maps (G, E), never one score` : ''}</p>
      </section>
      {more.length > 0 && out && (
        <section className="panel">
          <button disabled={run.state.phase === 'running'} onClick={() => run.request(runSetSeeds)}>Average over all {runSetSeeds.length} run-set seeds{estMin ? ` (≈ ${estMin} min more, in the background)` : ''}</button>
          <p className="sub">Each seed re-simulates the day with the gaze pass on (B full day ≈ 4 min per seed); the maps switch to the mean when they finish.</p>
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
      <div className="table-wrap"><table><thead><tr><th>#</th><th>wall</th><th>peak 50 % band</th><th>1.5 m sign</th><th>look-s/m² per 100 person-h</th></tr></thead>
        <tbody>{walls.map((s) => <tr key={s.face.id}><td>{s.rank}</td><td>{s.name}</td><td>{bandText(s.band)}</td><td>{refAgainst(s.band, 1.5)}</td><td>{fmt(s.perM2, 1)}</td></tr>)}</tbody></table></div>
      {rows.length > 0 && <><h3 className="mt">{l.id} · most exposed (E)</h3>
      <p className="sub">minutes per 100 person-h on the floor · passers (walking, queuing, standing) and seated neighbours kept apart</p>
      <div className="table-wrap"><table><thead><tr><th>desk / room</th><th>passers in view</th><th>passers looked toward</th><th>seated neighbours in view</th><th>seated looked toward</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{r.name}</td><td>{fmt(r.passersInView / 60, 1)}</td><td>{fmt(r.passersLooked / 60, 2)}</td><td>{fmt(r.seatedInView / 60, 1)}</td><td>{fmt(r.seatedLooked / 60, 2)}</td></tr>)}</tbody></table></div></>}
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
