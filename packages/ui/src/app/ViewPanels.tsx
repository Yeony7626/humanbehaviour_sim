// "What this view shows" panels (P6 visual review round 2, R2F6b): computed readouts for the Flow and Replay tabs that
// replace the findings rail there, plus the one-line "read this view" caption above every plan (R2F6a).
// Round 4: the caption follows the drawn layers, the window, 2D / 3D, the Q4 kinds, the WC switch and the Replay door
// totals (R4-FIX4c); the Flow panel names one busiest (R4-FIX4a) with a spotlight "show on plan" (R4-FIX1c), ranks desk
// zones per occupant (R4-FIX4e) and speaks in plain words (crowding grade, no "level A of 6", R4-FIX2d).
import { losClass, type Plan, type Pt, type RunConfig } from '@behavior-sim/sim-core';
import { fmt } from '../charts/format';
import { hhmm } from '../charts/core';
import { doorGeom, RATE_UNIT, rateUnit } from '../layers/movement';
import type { Answer } from './design/findings';
import { queuesAt } from '../view/PlanRenderer';
import type { RunSession } from './session';
import type { FlowController } from './flow/controller';
import type { FlowView } from './flow/model';
import { levelName, roomName } from './names';
import { QUESTIONS, type Question } from './design/model';
import { elementName } from './design/model';
import { busyText, doorNear, topZones } from './flow/links';
import { displayName } from './names';
import { durText } from './flow/FlowControls';
import { Gloss } from './Glossary';
import type { FieldLayer, LayerState } from '../view/PlanRenderer';
import { ConfidenceChip } from './ConfidenceChip';
import type { Confidence } from './design/confidence';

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
    if (f === 'dwell') return `Dwell: hours spent per m² ${win} (day ${sd}), own desks ${layers?.excludeDesks === false ? 'included' : 'left out'}; darker = people linger.${doors}`;
    if (f === 'density') return `Density: people per m² on average ${win} (day ${sd}); darker = more crowded.${doors}`;
    if (f === 'flow') return `Walking: people passing each cell ${win} (day ${sd}); darker = more people walk through.${doors}`;
    if (f === 'los') return `How crowded it is around each standing person at ${at} (day ${sd}): A = free … F = jammed.${doors}`;
    if (f === 'vga') return `Visibility: how much of the floor can be seen from each spot (sightlines, plan geometry); darker = more visible.${doors}`;
    return `Where everyone is at ${at} (one simulated day, day ${sd}); press ▶ play to watch it move.${doors}`;
  }
  if (view === 'flow') {
    const v = c?.view();
    if (!c || !v) return 'Flow appears when the simulation finishes.';
    const m = c.mode, S = c.show, pk = c.set?.peak;
    const when = m === 'peak' ? `busiest hour ${pk ? `${hhmm(start_s + pk.t0)}–${hhmm(start_s + pk.t1)}` : ''}, ${nSeeds}-day average`
      : m === 'day' ? `whole day as an average hour, ${nSeeds}-day average` : `so far up to ${hhmm(start_s + c.clock.t)}, day ${c.clockFlow?.seed ?? 1}`;
    const per = c.normLabel;
    if (!S.lines && !S.doors && S.ribbons && !c.trailsShown() && !(S.heat && m === 'clock')) return `Ribbons: trips/day${per} from desk zones · ${m === 'clock' ? `so far, day ${c.clockFlow?.seed ?? 1}` : `${nSeeds}-day average`}.`;
    const parts: string[] = [];
    if (S.lines) parts.push(`Lines: people walking each route per ${m === 'clock' ? 'day so far (last 30 min in full)' : 'hour'}${per}, ${when}`);
    if (S.doors) parts.push(`${S.lines ? 'arrows' : 'Door arrows'}: crossings into and out of each door${S.lines ? '' : `, ${when}`}`);
    if (S.ribbons) parts.push(`ribbons: trips per day${per} from desk zones to each destination, ${m === 'clock' ? `so far, day ${c.clockFlow?.seed ?? 1}` : `whole day, ${nSeeds}-day average`}`);
    if (c.trailsShown()) parts.push(`trails: each person's last ${durText(c.trailS())} of walking (day ${c.clockFlow?.seed ?? 1})`);
    if (S.heat && m === 'clock') parts.push(`heat: time spent per m² so far (day ${c.clockFlow?.seed ?? 1})`);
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
    rows.push({ label: `${g.code}${plan.levels.length > 1 ? ` (${levelName(plan, door.level)})` : ''} · ${g.between} door`, value: q, los: flowLos(q, cfg), spot: { level: door.level, point: g.m, label: `door ${g.code} (${g.between})`, door: id, pts: [g.m] } });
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
      const q = s / (k || 1) / 60 / L.cell;
      // A corridor cell is named by its room and the door it is next to, never by a door code (R5-FIX5).
      const near = doorNear(plan, L.id, p), name = `${displayName(room)}${near ? ` near the ${near.between} door` : ''}${plan.levels.length > 1 ? ` (${levelName(plan, L.id)})` : ''}`;
      rows.push({ label: `${name} (2 m cell)`, value: q, los: flowLos(q, cfg), spot: { level: L.id, point: p, label: name, pts: [p] } });
    }
  }
  return rows.sort((a, b) => b.value - a.value).slice(0, n);
}


/** The Flow Answer (R5-FIX5): one sentence in every mode — "All doors and corridors flow freely at the busiest hour; the
 *  busiest door is the Men's WC door, 41 people/h, 0.8 people/min per metre of door" → "Change: none" — from
 *  the same ranked list as the bullet, the stamp, the callout and the ring. With only ribbons drawn: the top destination
 *  of the desk trips. */
export function flowAnswer(c: FlowController, plan: Plan, cfg: RunConfig, start_s = 0): { found: string; change: string; ribbonsOnly: boolean; headline?: string } | null {
  const v = c.view(), S = c.show;
  if (!v) return null;
  if (S.ribbons && !S.lines && !S.doors) {
    const rv = c.ribbonView();
    if (!rv) return null;
    const by = new Map<string, number>();
    for (const r of rv.ribbons) by.set(r.dest === 'leave' ? `leave:${r.via}` : r.dest, (by.get(r.dest === 'leave' ? `leave:${r.via}` : r.dest) ?? 0) + r.trips);
    const top = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!top) return { found: 'no desk trips drawn', change: 'Change: none', ribbonsOnly: true };
    const name = top[0].startsWith('leave:') ? `leaving via ${roomName(plan, top[0].slice(6))}` : `the ${roomName(plan, top[0])}`;
    const per = rv.per === 'day' ? 'a day' : 'so far';
    return { found: `most desk trips go to ${name}, ${fmt(top[1], 0)} ${per}${c.normLabel}`, change: 'Change: none (desire lines show where people go, not a capacity)', ribbonsOnly: true, headline: fmt(top[1], 0) };
  }
  const b = c.busiest();
  if (!b) return { found: 'nobody walks in this window', change: 'Change: none', ribbonsOnly: false };
  const n = busyText(b.n), geo = doorGeom(plan), g = b.door ? geo.get(b.door) : undefined;
  const what = b.kind === 'door' ? g?.noun ?? 'door' : 'corridor'; // the threshold kind's noun (§11.3)
  if (c.mode === 'clock') {
    return { found: `the busiest ${what} so far (day ${c.clockFlow?.seed ?? 1}, to ${hhmm(start_s + c.clock.t)}) is ${b.name}, ${n} people so far${c.normLabel}`, change: 'Change: none flagged (crowding is graded in the peak-hour and whole-day windows)', ribbonsOnly: false, headline: n };
  }
  const spots = busiestSpots(plan, v, cfg, 5, c.norm), worst = spots.reduce<string>((w, s) => (s.los > w ? s.los : w), 'A');
  const rate = b.kind === 'door' && g && !g.open && g.width > 0 ? ((b.inn ?? 0) + (b.out ?? 0)) / (c.norm || 1) / 60 / g.width : NaN;
  const busy = `the busiest ${what} is ${b.name}, ${n} people/h${c.normLabel}${c.mode === 'day' ? ' on an average hour' : ''}${Number.isFinite(rate) ? `, ${fmt(rate, 1)} ${rateUnit(g?.noun)}` : ''}`;
  const when = c.mode === 'peak' ? 'at the busiest hour' : 'on an average hour of the day';
  if (worst === 'A') return { found: `all doors and corridors flow freely ${when}; ${busy}`, change: 'Change: none', ribbonsOnly: false, headline: n };
  const top = spots.find((s) => s.los === worst)!;
  return { found: `the busiest spot, ${top.spot.label}, reaches crowding grade ${worst} (A = free … F = jammed) ${when}; ${busy}`, change: `Change: widen or relieve ${top.spot.label} (flagged by the crowding grade; no code limit checked)`, ribbonsOnly: false, headline: n };
}

export function FlowShows({ c, plan, cfg, onShow, start_s = 0 }: { c: FlowController; plan: Plan; cfg: RunConfig; onShow: (s: Spot) => void; start_s?: number }) {
  const v = c.view();
  if (!v) return <section className="panel shows"><h3>What this view shows</h3><p className="muted">Flow appears when the simulation finishes.</p></section>;
  const ans = flowAnswer(c, plan, cfg, start_s);
  const spots = busiestSpots(plan, v, cfg, 5, c.norm);
  // One ranked list on one measure (R5-FIX5): the busiest is its first item; the top three below come from the same list.
  const ranked = ans?.ribbonsOnly ? [] : c.ranking(3), b = ranked[0] ?? null;
  // Trips per desk are never scaled (R5-FIX6): from the unnormalised ribbon view.
  const rv = c.ribbonViewRaw(), zones = topZones(plan, rv), z = zones[0];
  const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
  const unit = (v.per === 'hour' ? (v.window === 'day' ? '/h (day mean)' : '/h') : v.per === 'day' ? '/day' : ' so far') + c.normLabel;
  const worst = spots.reduce<string>((w, s) => (s.los > w ? s.los : w), 'A');
  const s2 = ranked.length > 1 ? `Traffic concentrates at ${andWords(ranked.map((x) => x.name))}.` : '';
  const destName = (d: string, via: string) => (d === 'leave' ? `leave via ${roomName(plan, via)}` : roomName(plan, d));
  return (
    <section className="panel shows">
      <h3>What this view shows</h3>
      {ans && <p className="answerline"><b>Found:</b> {cap(ans.found)}. <span className="arrow">→</span> <b>{ans.change.startsWith('Change:') ? 'Change:' : ''}</b>{ans.change.replace(/^Change:/, '')}.</p>}
      <p className="muted hintline">Click any line, door or box on the plan for its numbers.</p>
      <ul className="shows-l">
        {b && <li>Busiest: <b>{busyText(b.n)} people{unit}</b> on {b.name}{pv && c.mode === 'peak' && b.kind === 'link' && Number.isFinite(pv.dayMean) && pv.name ? <> · this link's day mean {fmt(pv.dayMean, 1)} /h{c.normLabel}</> : null}
          {' '}<button className="ghost onplan" onClick={() => onShow({ level: b.level, point: b.p, label: `busiest: ${b.name}`, pts: b.pts, door: b.door })}>show on plan</button></li>}
        {s2 && <li>{s2}</li>}
        {z && <li>Top desk zone: <b>{fmt(z.per, 1)} trips per desk {rv?.per === 'day' ? 'a day' : 'so far'}</b> ({fmt(z.trips, 0)} trips from {z.desks} desks), most to {destName(z.dest, z.via)}{' '}
          <button className="ghost onplan" onClick={() => onShow({ level: z.level, point: z.point, label: `top desk zone (${z.desks} desks) → ${destName(z.dest, z.via)}`, zone: z.zone, dest: z.dest, box: [z.point[0] - z.tile / 2, z.point[1] - z.tile / 2, z.point[0] + z.tile / 2, z.point[1] + z.tile / 2] })}>show on plan</button></li>}
        {pv && Number.isFinite(pv.share) && !ans?.ribbonsOnly && <li>Peak hour carries <b>{fmt(100 * pv.share, 0)} %</b> of the day's door crossings (an average hour: {fmt(100 * pv.hourShare, 1)} %).</li>}
      </ul>
      {spots.length > 0 && !ans?.ribbonsOnly && <details className="los">
        <summary>How crowded the busiest spots are ({worst === 'A' ? 'free-flowing everywhere' : `up to grade ${worst}`})</summary>
        <table className="shows-t"><thead><tr><th>busiest by people per minute per metre of width</th><th>{RATE_UNIT}</th><th><Gloss t="crowding grade" /></th><th /></tr></thead>
          <tbody>{spots.map((s, i) => <tr key={i}><td>{s.label}</td><td>{fmt(s.value, 2)}</td><td>{s.los}</td><td><button className="ghost onplan" onClick={() => onShow(s.spot)}>show on plan</button></td></tr>)}</tbody></table>
      </details>}
      <details className="how"><summary>how computed</summary><p>Busiest: one ranked list of doors (crossings in + out) and corridor segments (people walking a 2 m cell in one direction), in people per window unit{c.normLabel ? `${c.normLabel}` : ''}. Crowding: Fruin walkway bands of the space per person at the free walking speed, from all people (never per 100): A = free-flowing … F = jammed. {RATE_UNIT} is given in the per-hour windows (peak hour, whole day) only; the time-lapse counts people so far.</p></details>
    </section>
  );
}

/** "A", "A and B", "A, B and C". */
const andWords = (xs: readonly string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The busiest moment of the replay seed (R5-FIX2): "09:48: most people on the floor (250); nobody is queueing". */
export function replayAnswer(session: RunSession, start_s: number): string {
  if (!session.series.length) return '';
  let best = session.series[0];
  for (const p of session.series) if (p.byState.reduce((a, b) => a + b, 0) > best.byState.reduce((a, b) => a + b, 0)) best = p;
  const n = best.byState.reduce((a, b) => a + b, 0), qs = queuesAt(session.events, best.t_s);
  const [qid, ql] = Object.entries(qs).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const qName = qid ? elementName(session.plan, { id: qid, kind: session.plan.doors.some((d) => d.id === qid) ? 'door' : session.plan.service_points.some((s) => s.id === qid) ? 'service' : qid.includes(':') ? 'lift' : 'stair', label: qid }) : '';
  return `${hhmm(start_s + best.t_s)}: most people on the floor (${n}); ${ql ? `${ql} queueing at the ${qName}` : 'nobody is queueing'}`;
}

export function ReplayShows({ session, start_s }: { session: RunSession; start_s: number }) {
  const t = session.replay.time(), f = session.replay.frame();
  let n = 0;
  for (let o = 2; o + 5 < f.length; o += 6) if (f[o + 5] > 0) n++;
  const qs = Number.isFinite(t) ? queuesAt(session.events, t) : {};
  const [qid, ql] = Object.entries(qs).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const qName = qid ? elementName(session.plan, { id: qid, kind: session.plan.doors.some((d) => d.id === qid) ? 'door' : session.plan.service_points.some((s) => s.id === qid) ? 'service' : qid.includes(':') ? 'lift' : 'stair', label: qid }) : '';
  const busiest = replayAnswer(session, start_s);
  return (
    <section className="panel shows">
      <h3>What this view shows</h3>
      {busiest && <p className="answerline"><b>Busiest moment:</b> {busiest}.</p>}
      <ul className="shows-l">
        <li>Playhead: <b>{Number.isFinite(t) ? hhmm(start_s + t) : '--:--'}</b> (day {session.resolved?.run.seed ?? 1})</li>
        <li>People in the building: <b>{f.length ? n : '–'}</b></li>
        <li>Longest queue now: <b>{ql ? `${ql} at the ${qName}` : 'nobody queueing'}</b></li>
      </ul>
    </section>
  );
}

/** The Answer of a question tab (R4-FIX2a; R5-FIX2): "Found: <one fact> → Change: <one move>", bold, in the "What this
 *  view shows" box; in 3D one line, "Same findings as the 2D plan: …"; a grey click hint; the encoding caption under it. */
export function AnswerShows({ answer, caption, dim3d, tierNote, pending, confidence }: { answer: Answer | null; caption: string; dim3d?: boolean;
  /** Confidence label of the Answer line (owner decision 2026-10-20). */ confidence?: Confidence | null;
  /** Where the numbers come from (owner decision 2026-10-20): plan geometry, quick look or — empty — the full set. */ tierNote?: string;
  /** A behaviour question on the geometry tier: what it waits for, instead of an Answer. */ pending?: string }) {
  const change = answer?.change ?? '';
  return (
    <section className="panel shows answer" aria-label="answer">
      <h3>What this view shows</h3>
      {pending && <p className="answerline waitingsim"><b>Waiting for simulation:</b> {pending}</p>}
      {answer && (dim3d
        ? <p className="answerline">Same findings as the 2D plan: <b>Found:</b> {answer.found}. → {change}.</p>
        : <p className="answerline"><b>Found:</b> {cap(answer.found)}. <span className="arrow">→</span> {change.startsWith('Change:') ? <><b>Change:</b>{change.slice(7)}</> : <b>{change}</b>}. <ConfidenceChip c={confidence} /></p>)}
      {tierNote && <p className="tiernote">{tierNote}</p>}
      <p className="muted hintline">{dim3d ? 'Click any finding for its numbers.' : 'Click any finding, pin, dot, square or line for its numbers.'}</p>
      <p className="muted">{caption}</p>
    </section>
  );
}

function inPoly(p: readonly (readonly [number, number])[], [x, y]: Pt): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
