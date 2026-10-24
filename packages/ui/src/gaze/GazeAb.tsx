// A/B gaze (spec §11.1 "Normalisation and A/B"; owner 2026-10-20): both sides' G and E maps side by side, per 100 person-h
// of sampled presence, on ONE shared numeric colour scale (the max over both sides; no per-side min–max). Runs on demand
// (the paired first seed, same config and build), never automatically.
import { gazeSeedsFor } from '../fidelity/text';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GazeLevel, GazeOutput, Plan } from '@behavior-sim/sim-core';
import { fmt } from '../charts/format';
import { useWidth } from '../charts/core';
import type { SeedSet } from '../app/design/seedSet';
import { fitView, levelBox } from '../view/transform';
import { RAMPS } from '../view/theme';
import { drawGazeE, drawGazeG } from '../layers/gaze';
import { planShort } from '../ab/AbFlow';
import { bandText, exposureRows, facePerM2, floorPerM2, p98, sharedMax, signWalls, zoneCell, zoneRows } from './derive';
import { gazeRunFor, trackGaze, type GazeRun } from './store';
import { deskCount } from '../ab/abStore';
import { useGaze } from './GazePanels';
import { jobs, minText } from '../app/jobs';

const ramp = (r: readonly string[]) => `linear-gradient(90deg, ${r.join(',')})`;

function Side({ plan, l, map, scale, w }: { plan: Plan; l: GazeLevel; map: 'G' | 'E'; scale: { floor: number; wall: number; e: number; z: number }; w: number }) {
  const cv = useRef<HTMLCanvasElement>(null), h = 420;
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = fitView(levelBox(plan, l.id), w, h - 24, 1.5);
    if (map === 'G') drawGazeG(ctx, v, w, h, plan, l, { floorMax: scale.floor, wallMax: scale.wall });
    else drawGazeE(ctx, v, w, h, plan, l, exposureRows(l, plan), zoneRows(l), { max: scale.e }, scale.z, zoneCell(l));
  });
  return <canvas ref={cv} data-testid={`gaze-ab-${map}-${plan.id}`} />;
}

export function GazeAb({ a, b, env, auto = false }: { a: SeedSet; b: SeedSet; env: { build_hash: string; engine: string }; /** Started with the A/B run (UX loop 1, R5d: "include where people look"). */ auto?: boolean }) {
  const [runs, setRuns] = useState<[GazeRun, GazeRun] | null>(null);
  const [map, setMap] = useState<'G' | 'E'>('G');
  const oa = useGaze(runs?.[0] ?? null), ob = useGaze(runs?.[1] ?? null);
  const [box, width] = useWidth(1000);
  // A comparison of other plans drops its runs (the module cache keeps finished ones).
  // Runs already computed (or running) for these plans are shown again when the fold reopens (UX loop 1, R1a).
  useEffect(() => {
    const ra = gazeRunFor(a.rawPlan, a.config, env), rb = gazeRunFor(b.rawPlan, b.config, env);
    const known = (r: GazeRun) => r.outputs.has(a.seeds[0]) || r.state.phase === 'running';
    if (auto || (known(ra) && known(rb))) start(); else setRuns(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, b, auto]);
  const start = () => {
    const ra = gazeRunFor(a.rawPlan, a.config, env), rb = gazeRunFor(b.rawPlan, b.config, env);
    ra.request(a.seeds.slice(0, gazeSeedsFor(a.seeds.length))); rb.request(b.seeds.slice(0, gazeSeedsFor(b.seeds.length)));
    trackGaze(ra, 'gaze-ab-A', `Where people look · plan A`, deskCount(a.rawPlan) * (a.duration || 43200));
    trackGaze(rb, 'gaze-ab-B', `Where people look · plan B`, deskCount(b.rawPlan) * (b.duration || 43200));
    setRuns([ra, rb]);
  };
  const pa = a.plan, pb = b.plan;
  const la = useMemo(() => pick(oa, pa), [oa, pa]), lb = useMemo(() => pick(ob, pb), [ob, pb]);
  const scale = useMemo(() => {
    if (!la || !lb) return null;
    const floor = (l: GazeLevel) => p98(floorPerM2(l)), wall = (l: GazeLevel, p: Plan) => p98(Float64Array.from(l.G.faces.map((f) => facePerM2(l, f, 'all', p))));
    const e = (l: GazeLevel, p: Plan) => Math.max(0, ...exposureRows(l, p).map((r) => r.passersInView)), z = (l: GazeLevel) => Math.max(0, ...zoneRows(l).map((r) => r.inView));
    return { floor: sharedMax(floor(la), floor(lb)), wall: sharedMax(wall(la, pa!), wall(lb, pb!)), e: sharedMax(e(la, pa!), e(lb, pb!)), z: sharedMax(z(la), z(lb)) };
  }, [la, lb, pa, pb]);
  const busy = runs?.some((r) => r.state.phase === 'running');
  const nameA = planShort(a.plan?.id ?? ''), nameB = planShort(b.plan?.id ?? '');
  const w = Math.max(320, Math.floor((width - 16) / 2));
  return (
    <section className="panel gazeab" aria-label="A/B gaze">
      <header className="row"><h3>A/B gaze · where eyes land (G) and who is seen (E)</h3>
        {!runs && <button onClick={start} disabled={!pa || !pb}>Compute where people look in A and B (simulated day {a.seeds[0]} of each; {minText(jobs.estimateMin((deskCount(a.rawPlan) + deskCount(b.rawPlan)) * (a.duration || 43200)))})</button>}</header>
      <p className="sub">Both sides per 100 person-h of sampled presence on one shared colour scale (the max over A and B), so the same colour is the same number. Two separate maps, never merged.</p>
      {runs && busy && <p role="status">Computing gaze: A {Math.round(100 * (runs[0].state.phase === 'done' ? 1 : runs[0].state.progress))} % · B {Math.round(100 * (runs[1].state.phase === 'done' ? 1 : runs[1].state.progress))} %</p>}
      {la && lb && pa && pb && scale && (
        <>
          <div className="layerbar">
            <div className="seg" role="tablist" aria-label="gaze map">
              <button role="tab" aria-selected={map === 'G'} className={map === 'G' ? 'on' : ''} onClick={() => setMap('G')}>G · gaze heat</button>
              <button role="tab" aria-selected={map === 'E'} className={map === 'E' ? 'on' : ''} onClick={() => setMap('E')}>E · exposure</button>
            </div>
            <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(map === 'G' ? RAMPS.gaze : RAMPS.exposure) }} />
              <span>{map === 'G' ? `floor ≥ ${fmt(scale.floor, 1)} · walls ≥ ${fmt(scale.wall, 1)} seconds looked at per m², per 100 hours of people (A and B)` : `≥ ${fmt(scale.e / 60, 1)} min in passers' view per 100 hours of people (A and B)`}</span></span>
          </div>
          <div ref={box} className="ab-pair">
            <figure><figcaption><b>A</b> · {nameA}</figcaption><Side plan={pa} l={la} map={map} scale={scale} w={w} /></figure>
            <figure><figcaption><b>B</b> · {nameB}</figcaption><Side plan={pb} l={lb} map={map} scale={scale} w={w} /></figure>
          </div>
          <AbGazeTable la={la} lb={lb} pa={pa} pb={pb} nameA={nameA} nameB={nameB} />
        </>
      )}
      {!runs && <div ref={box} />}
    </section>
  );
}

const pick = (o: GazeOutput | null, p: Plan | null) => (o && p ? o.levels.find((l) => l.person_s.walk + l.person_s.seat + l.person_s.stand > 0) ?? o.levels[0] : null);

function AbGazeTable({ la, lb, pa, pb, nameA, nameB }: { la: GazeLevel; lb: GazeLevel; pa: Plan; pb: Plan; nameA: string; nameB: string }) {
  const row = (l: GazeLevel, p: Plan) => {
    const t = l.G.totals.walk, walk = Math.max(1e-9, l.person_s.walk), sw = signWalls(l, p), ex = exposureRows(l, p);
    const desks = ex.filter((r) => r.kind === 'desk');
    return {
      walls: (t.wall + t.facade) / walk, floor: (t.floor + t.furniture) / walk, people: (t.people_near + t.people_far) / walk,
      sign: sw[0] ? `${sw[0].name} (${bandText(sw[0].band)})` : '—',
      exposed: desks.filter((r) => r.passersInView / 60 >= 10).length, desks: desks.length,
      top: ex[0] ? `${ex[0].name} (${fmt(ex[0].passersInView / 60, 1)} min)` : '—',
    };
  };
  const A = row(la, pa), B = row(lb, pb);
  const pc = (v: number) => `${Math.round(100 * v)} %`;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>per 100 hours of people</th><th>A · {nameA}</th><th>B · {nameB}</th></tr></thead>
      <tbody>
        <tr><td>walker look on walls · floor + furniture · people</td><td>{pc(A.walls)} · {pc(A.floor)} · {pc(A.people)}</td><td>{pc(B.walls)} · {pc(B.floor)} · {pc(B.people)}</td></tr>
        <tr><td>best signage wall (peak 50 % band)</td><td>{A.sign}</td><td>{B.sign}</td></tr>
        <tr><td>desks in passers' view ≥ 10 min</td><td>{A.exposed} of {A.desks}</td><td>{B.exposed} of {B.desks}</td></tr>
        <tr><td>most exposed desk / room</td><td>{A.top}</td><td>{B.top}</td></tr>
      </tbody>
    </table></div>
  );
}
