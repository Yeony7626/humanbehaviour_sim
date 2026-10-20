// "What this view shows" panels (P6 visual review round 2, R2F6b): computed readouts for the Flow and Replay tabs that
// replace the findings rail there, plus the one-line "read this view" caption above every plan (R2F6a).
// Round 4: the caption follows the drawn layers, the window, 2D / 3D, the Q4 kinds, the WC switch and the Replay door
// totals (R4-FIX4c); the Flow panel names one busiest (R4-FIX4a) with a spotlight "show on plan" (R4-FIX1c), ranks desk
// zones per occupant (R4-FIX4e) and speaks in plain words (crowding grade, no "level A of 6", R4-FIX2d).
import { losClass, type Plan, type Pt, type RunConfig } from '@behavior-sim/sim-core';
import { fmt } from '../charts/format';
import { hhmm } from '../charts/core';
import { doorGeom } from '../layers/movement';
import { queuesAt } from '../view/PlanRenderer';
import type { RunSession } from './session';
import type { FlowController } from './flow/controller';
import type { FlowView } from './flow/model';
import { roomName } from './names';
import { QUESTIONS, type Question } from './design/model';
import { elementName } from './design/model';
import { linkName, topZones } from './flow/links';
import { durText } from './flow/FlowControls';
import { Gloss } from './Glossary';
import type { FieldLayer, LayerState } from '../view/PlanRenderer';

/** A "show on plan" target (R4-FIX1c): a point to frame and what to light there — a link's route polyline, a door, or a
 *  desk zone box (with its ribbons turned on, filtered to that zone → destination). */
export interface Spot { level: string; point: Pt; label: string; pts?: Pt[]; door?: string; zone?: string; dest?: string; box?: [number, number, number, number] }

/** What the caption needs besides the tab (R4-FIX4c). */
export interface CaptionCtx { dim3d?: boolean; encKinds?: 'pc' | 'co'; showWc?: boolean }

/** One-line caption above the plan, per tab, field layer and Flow layers (R2F6a; R3-FIX5a / R4-FIX4c: it describes what
 *  is drawn, nothing else). */
export function captionOf(view: Question | 'flow' | 'replay', c: FlowController | null, t: number, start_s: number, seed: number | undefined, nSeeds: number, layers?: Pick<LayerState, 'field' | 'window' | 'excludeDesks'> & Partial<Pick<LayerState, 'doorCounts'>>, x: CaptionCtx = {}): string {
  const at = Number.isFinite(t) ? hhmm(start_s + t) : '--:--', sd = seed ?? 1;
  if (view === 'replay') {
    const f: FieldLayer = layers?.field ?? 'none', win = layers?.window === 'hour' ? `over the hour around ${at}` : 'over the whole run';
    const doors = layers?.doorCounts && !x.dim3d ? ` Numbers on doors: door totals, ${layers.window === 'hour' ? `the hour around ${at}` : 'whole run'}.` : '';
    if (f === 'dwell') return `Dwell: hours spent per m² ${win} (seed ${sd}), own desks ${layers?.excludeDesks === false ? 'included' : 'left out'}; darker = people linger.${doors}`;
    if (f === 'density') return `Density: people per m² on average ${win} (seed ${sd}); darker = more crowded.${doors}`;
    if (f === 'flow') return `Walking: people passing each cell ${win} (seed ${sd}); darker = more people walk through.${doors}`;
    if (f === 'los') return `How crowded it is around each standing person at ${at} (seed ${sd}): A = free … F = jammed.${doors}`;
    if (f === 'vga') return `Visibility: how much of the floor can be seen from each spot (sightlines, plan geometry); darker = more visible.${doors}`;
    return `Where everyone is at ${at} (one simulated day, seed ${sd}); press ▶ play to watch it move.${doors}`;
  }
  if (view === 'flow') {
    const v = c?.view();
    if (!c || !v) return 'Flow appears when the run set finishes.';
    const m = c.mode, S = c.show, pk = c.set?.peak;
    const when = m === 'peak' ? `busiest hour ${pk ? `${hhmm(start_s + pk.t0)}–${hhmm(start_s + pk.t1)}` : ''}, ${nSeeds}-seed mean`
      : m === 'day' ? `whole day as an average hour, ${nSeeds}-seed mean` : `so far up to ${hhmm(start_s + c.clock.t)}, seed ${c.clockFlow?.seed ?? 1}`;
    const per = c.normLabel;
    if (!S.lines && !S.doors && S.ribbons && !c.trailsShown() && !(S.heat && m === 'clock')) return `Ribbons: trips/day${per} from desk zones · ${m === 'clock' ? `so far, seed ${c.clockFlow?.seed ?? 1}` : `${nSeeds}-seed mean`}.`;
    const parts: string[] = [];
    if (S.lines) parts.push(`Lines: people walking each route per ${m === 'clock' ? 'day so far (last 30 min in full)' : 'hour'}${per}, ${when}`);
    if (S.doors) parts.push(`${S.lines ? 'arrows' : 'Door arrows'}: crossings into and out of each door${S.lines ? '' : `, ${when}`}`);
    if (S.ribbons) parts.push(`ribbons: trips per day${per} from desk zones to each destination, ${m === 'clock' ? `so far, seed ${c.clockFlow?.seed ?? 1}` : `whole day, ${nSeeds}-seed mean`}`);
    if (c.trailsShown()) parts.push(`trails: each person's last ${durText(c.trailS())} of walking (seed ${c.clockFlow?.seed ?? 1})`);
    if (S.heat && m === 'clock') parts.push(`heat: time spent per m² so far (seed ${c.clockFlow?.seed ?? 1})`);
    if (x.dim3d && parts.length) parts.push('3D: lines as floor ribbons, the busiest only; door arrows raised');
    return parts.length ? `${parts.join('; ')}.` : 'No flow layer is switched on: tick flow lines, doors or ribbons.';
  }
  const Q: Record<Question, string> = {
    1: 'How far each desk walks to a stair or lift: dark dots are the long walks; grey tints and letters show which core each desk uses.',
    2: 'Where people lose time queueing: the bigger the circle, the more person-seconds lost at that door, stair or lift.',
    3: 'How far each desk is from the chosen amenity, and how full each amenity gets at its busiest.',
    4: `Where people ${x.encKinds === 'co' ? 'sit near each other' : 'meet (planned or by chance)'}: darker squares are where it starts most often${x.showWc ? ' (WCs included)' : ', WCs left out'}.`,
  };
  return `${QUESTIONS[view].title}: ${Q[view]}`;
}

/** Crowding grade of a flow on a walkway: space per person M = v / q at the free walking speed (m²/p), banded A–F
 *  (Fruin walkway bands of the run config). */
export function flowLos(pPerMinPerM: number, cfg: RunConfig): string {
  if (!(pPerMinPerM > 0)) return 'A';
  const M = (cfg.parameters.speed.free_mean_mps * 60) / pPerMinPerM;
  return losClass(M, cfg.parameters.los.walkway);
}

interface Row { label: string; value: number; los: string; spot: Spot }

/** Doors and corridor cells of a per-hour view, by people per minute per metre of width (from the unscaled counts:
 *  a per-100 view is divided back by its norm, R4-FIX5a). */
export function busiestSpots(plan: Plan, v: FlowView, cfg: RunConfig, n = 5, k = 1): Row[] {
  if (v.per !== 'hour') return [];
  const rows: Row[] = [];
  const geo = doorGeom(plan);
  for (const [id, d] of v.doors) {
    const g = geo.get(id), door = plan.doors.find((x) => x.id === id);
    if (!g || !door || g.open || !(g.width > 0)) continue;
    const q = (d.ab.mean + d.ba.mean) / (k || 1) / 60 / g.width;
    rows.push({ label: `${g.code}${plan.levels.length > 1 ? ` (${door.level})` : ''} · ${g.between} door`, value: q, los: flowLos(q, cfg), spot: { level: door.level, point: g.m, label: `door ${g.code} (${g.between})`, door: id, pts: [g.m] } });
  }
  for (const L of v.levels) {
    const rooms = plan.rooms.filter((r) => r.level === L.id && r.is_circulation);
    const per = L.counts.length / (L.cols * L.rows);
    for (let c = 0; c < L.cols * L.rows; c++) {
      let s = 0;
      for (let q = 0; q < per; q++) s += L.counts[c * per + q];
      if (!(s > 0)) continue;
      const p: Pt = [L.x0 + ((c % L.cols) + 0.5) * L.cell, L.y0 + (Math.floor(c / L.cols) + 0.5) * L.cell];
      const room = rooms.find((r) => inPoly(r.polygon, p));
      if (!room) continue;
      const q = s / (k || 1) / 60 / L.cell, name = linkName(plan, L.id, p);
      rows.push({ label: `${name} (2 m cell)`, value: q, los: flowLos(q, cfg), spot: { level: L.id, point: p, label: name, pts: [p] } });
    }
  }
  return rows.sort((a, b) => b.value - a.value).slice(0, n);
}


export function FlowShows({ c, plan, cfg, onShow }: { c: FlowController; plan: Plan; cfg: RunConfig; onShow: (s: Spot) => void }) {
  const v = c.view();
  if (!v) return <section className="panel shows"><h3>What this view shows</h3><p className="muted">Flow appears when the run set finishes.</p></section>;
  const spots = busiestSpots(plan, v, cfg, 5, c.norm);
  // One busiest (R4-FIX4a): the same mark as the footer, the stamp and callout #1.
  const b = c.busiest();
  const rv = c.ribbonView(), zones = topZones(plan, rv), z = zones[0];
  const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
  const unit = (v.per === 'hour' ? (v.window === 'day' ? '/h (day mean)' : '/h') : v.per === 'day' ? '/day' : ' so far') + c.normLabel;
  const worst = spots.reduce<string>((w, s) => (s.los > w ? s.los : w), 'A');
  const doorSpots = spots.filter((s) => s.label.includes(' door'));
  const topNames = [...new Set(spots.slice(0, 3).map((s) => s.spot.label))];
  // Plain sentences from the data first (R3-FIX5d, R4-FIX2d); the crowding table below, collapsed.
  const s1 = spots.length ? (worst === 'A' ? `Every ${doorSpots.length ? 'door and corridor' : 'corridor'} in the busiest list is free-flowing (no corridor crowded, hourly mean).` : `The busiest spot reaches crowding grade ${worst} (A = free … F = jammed).`) : '';
  const s2 = topNames.length ? `Traffic concentrates at ${topNames.length > 1 ? `${topNames.slice(0, -1).join(', ')} and ${topNames[topNames.length - 1]}` : topNames[0]}.` : '';
  const destName = (d: string, via: string) => (d === 'leave' ? `leave via ${roomName(plan, via)}` : roomName(plan, d));
  return (
    <section className="panel shows">
      <h3>What this view shows</h3>
      {(s1 || s2) && <p className="verdict">{s1} {s2}</p>}
      {v.per !== 'hour' && <p className="muted">People per minute per metre of door width are given in the per-hour windows (peak hour, whole day).</p>}
      <ul className="shows-l">
        {b && <li>Busiest {b.kind === 'link' ? 'link' : 'door'}: <b>{fmt(b.n, b.n < 10 ? 1 : 0)} people{unit}</b> on the {b.name}{pv && c.mode === 'peak' && b.kind === 'link' && Number.isFinite(pv.dayMean) ? <> · same link's day mean {fmt(pv.dayMean, 1)} /h</> : null}
          {' '}<button className="ghost" onClick={() => onShow({ level: b.level, point: b.p, label: `busiest ${b.kind}${b.doorCode ? ` ${b.doorCode}` : ''}${b.intoName ? ` (${b.intoName})` : ''}`, pts: b.pts, door: b.door })}>show on plan</button>
          {b.into !== undefined && b.intoName && b.kind === 'link' && <span className="muted explainer"> {fmt(b.n, 0)} {unit.trim()} walk this corridor segment; {fmt(b.into, 0)} {unit.trim()} enter {b.intoName} by all routes.</span>}</li>}
        {z && <li>Top desk zone: <b>{fmt(z.per, 1)} trips per desk {rv?.per === 'day' ? 'a day' : 'so far'}</b> ({fmt(z.trips, 0)} trips from {z.desks} desks{c.normLabel ? `, ${c.normLabel.trim()}` : ''}), most to {destName(z.dest, z.via)}{' '}
          <button className="ghost" onClick={() => onShow({ level: z.level, point: z.point, label: `top desk zone (${z.desks} desks) → ${destName(z.dest, z.via)}`, zone: z.zone, dest: z.dest, box: [z.point[0] - z.tile / 2, z.point[1] - z.tile / 2, z.point[0] + z.tile / 2, z.point[1] + z.tile / 2] })}>show on plan</button></li>}
        {pv && Number.isFinite(pv.share) && <li>Peak hour carries <b>{fmt(100 * pv.share, 0)} %</b> of the day's door crossings (an average hour: {fmt(100 * pv.hourShare, 1)} %).</li>}
      </ul>
      {spots.length > 0 && <details className="los">
        <summary>How crowded the busiest spots are ({worst === 'A' ? 'free-flowing everywhere' : `up to grade ${worst}`})</summary>
        <table className="shows-t"><thead><tr><th>busiest by people per minute per metre of width</th><th><Gloss t="p/min/m" /></th><th><Gloss t="crowding grade" /></th><th /></tr></thead>
          <tbody>{spots.map((s, i) => <tr key={i}><td>{s.label}</td><td>{fmt(s.value, 2)}</td><td>{s.los}</td><td><button className="ghost" onClick={() => onShow(s.spot)}>show on plan</button></td></tr>)}</tbody></table>
        <details className="how"><summary>how computed</summary><p>Fruin walkway bands (spec §2.1 los.walkway) of the space per person at the free walking speed, from all people (never per 100): A = free-flowing … F = jammed.</p></details>
      </details>}
    </section>
  );
}

export function ReplayShows({ session, start_s }: { session: RunSession; start_s: number }) {
  const t = session.replay.time(), f = session.replay.frame();
  let n = 0;
  for (let o = 2; o + 5 < f.length; o += 6) if (f[o + 5] > 0) n++;
  const qs = Number.isFinite(t) ? queuesAt(session.events, t) : {};
  const [qid, ql] = Object.entries(qs).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const qName = qid ? elementName(session.plan, { id: qid, kind: session.plan.doors.some((d) => d.id === qid) ? 'door' : session.plan.service_points.some((s) => s.id === qid) ? 'service' : 'other', label: qid }) : '';
  return (
    <section className="panel shows">
      <h3>What this view shows</h3>
      <ul className="shows-l">
        <li>Playhead: <b>{Number.isFinite(t) ? hhmm(start_s + t) : '--:--'}</b> (seed {session.resolved?.run.seed ?? 1})</li>
        <li>People in the building: <b>{f.length ? n : '–'}</b></li>
        <li>Longest queue now: <b>{ql ? `${ql} at ${qName}` : 'nobody queueing'}</b></li>
      </ul>
    </section>
  );
}

/** The Answer of a question tab (R4-FIX2a): one bold plain sentence from the top finding, the encoding sentence smaller
 *  under it, in the same "What this view shows" box as Flow and Replay. */
export function AnswerShows({ answer, caption }: { answer: string; caption: string }) {
  return (
    <section className="panel shows answer" aria-label="answer">
      <h3>What this view shows</h3>
      {answer && <p className="answerline"><b>Answer:</b> {answer}</p>}
      <p className="muted">{caption}</p>
    </section>
  );
}

function inPoly(p: readonly (readonly [number, number])[], [x, y]: Pt): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
