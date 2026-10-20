// "What this view shows" panels (P6 visual review round 2, R2F6b): computed readouts for the Flow and Replay tabs that
// replace the findings rail there, plus the one-line "read this view" caption above every plan (R2F6a).
import { losClass, deskZones, type Plan, type Pt, type RunConfig } from '@behavior-sim/sim-core';
import { fmt } from '../charts/format';
import { hhmm } from '../charts/core';
import { doorGeom } from '../layers/movement';
import { queuesAt } from '../view/PlanRenderer';
import type { RunSession } from './session';
import type { FlowController } from './flow/controller';
import type { FlowView } from './flow/model';
import { displayName, roomName } from './names';
import { QUESTIONS, type Question } from './design/model';
import { elementName } from './design/model';

export interface Spot { level: string; point: Pt; label: string }

/** One-line caption above the plan, per tab and Flow window (R2F6a). */
export function captionOf(view: Question | 'flow' | 'replay', c: FlowController | null, t: number, start_s: number, seed: number | undefined, nSeeds: number): string {
  if (view === 'replay') return `Where everyone is at ${Number.isFinite(t) ? hhmm(start_s + t) : '--:--'} (one simulated day, seed ${seed ?? 1}); press ▶ play to watch it move.`;
  if (view === 'flow') {
    const m = c?.mode ?? 'peak';
    if (m === 'peak') { const pk = c?.set?.peak; return `Busiest hour of walking${pk ? ` (${hhmm(start_s + pk.t0)}–${hhmm(start_s + pk.t1)})` : ''}, mean of ${nSeeds} seeds: the thickest lines are the busiest routes; door numbers are crossings/h.`; }
    if (m === 'day') return `The whole day as an average hour, mean of ${nSeeds} seeds: compare with the peak hour to see what the rush adds.`;
    return `The day building up to the clock (seed ${c?.clockFlow?.seed ?? 1}): lines and door counts so far; press ▶ to play the day.`;
  }
  const Q: Record<Question, string> = {
    1: 'How far each desk walks to a stair or lift: dark dots are the long walks; tints show which core each desk uses.',
    2: 'Where people lose time queueing: the bigger the circle, the more person-seconds lost at that door, stair or lift.',
    3: 'How far each desk is from the chosen amenity, and how full each amenity gets at its busiest.',
    4: 'Where people meet or work side by side: darker squares are where encounters start most often.',
  };
  return `${QUESTIONS[view].title}: ${Q[view]}`;
}

/** LOS of a flow on a walkway: space per person M = v / q at the free walking speed (m²/p), banded by spec §2.1
 *  los.walkway (Fruin; A). */
export function flowLos(pPerMinPerM: number, cfg: RunConfig): string {
  if (!(pPerMinPerM > 0)) return 'A';
  const M = (cfg.parameters.speed.free_mean_mps * 60) / pPerMinPerM;
  return losClass(M, cfg.parameters.los.walkway);
}

interface Row { label: string; value: number; los: string; spot: Spot }

/** Doors and corridor cells of a per-hour view, by people per minute per metre of width. */
export function busiestSpots(plan: Plan, v: FlowView, cfg: RunConfig, n = 5): Row[] {
  if (v.per !== 'hour') return [];
  const rows: Row[] = [];
  const geo = doorGeom(plan);
  for (const [id, d] of v.doors) {
    const g = geo.get(id), door = plan.doors.find((x) => x.id === id);
    if (!g || !door || g.open || !(g.width > 0)) continue;
    const q = (d.ab.mean + d.ba.mean) / 60 / g.width;
    rows.push({ label: `${g.code}${plan.levels.length > 1 ? ` (${door.level})` : ""} · ${g.name} door`, value: q, los: flowLos(q, cfg), spot: { level: door.level, point: g.m, label: g.name } });
  }
  for (const L of v.levels) {
    const rooms = plan.rooms.filter((r) => r.level === L.id && r.is_circulation);
    const per = L.counts.length / (L.cols * L.rows);
    for (let c = 0; c < L.cols * L.rows; c++) {
      let s = 0;
      for (let k = 0; k < per; k++) s += L.counts[c * per + k];
      if (!(s > 0)) continue;
      const p: Pt = [L.x0 + ((c % L.cols) + 0.5) * L.cell, L.y0 + (Math.floor(c / L.cols) + 0.5) * L.cell];
      const room = rooms.find((r) => inPoly(r.polygon, p));
      if (!room) continue;
      const q = s / 60 / L.cell;
      rows.push({ label: `${displayName(room)} (${L.id}, 2 m cell)`, value: q, los: flowLos(q, cfg), spot: { level: L.id, point: p, label: displayName(room) } });
    }
  }
  return rows.sort((a, b) => b.value - a.value).slice(0, n);
}

export function FlowShows({ c, plan, cfg, onShow }: { c: FlowController; plan: Plan; cfg: RunConfig; onShow: (s: Spot) => void }) {
  const v = c.view();
  if (!v) return <section className="panel shows"><h3>What this view shows</h3><p className="muted">Readouts appear when the run set finishes.</p></section>;
  const spots = busiestSpots(plan, v, cfg);
  // Busiest link (cell × heading) and the top desk-zone → destination ribbon.
  let best = { n: 0, level: '', p: [0, 0] as Pt };
  for (const L of v.levels) for (let j = 0; j < L.counts.length; j++) if (L.counts[j] > best.n) {
    const cell = Math.floor(j / (L.counts.length / (L.cols * L.rows)));
    best = { n: L.counts[j], level: L.id, p: [L.x0 + ((cell % L.cols) + 0.5) * L.cell, L.y0 + (Math.floor(cell / L.cols) + 0.5) * L.cell] };
  }
  const bestRoom = plan.rooms.find((r) => r.level === best.level && inPoly(r.polygon, best.p));
  const rv = c.ribbonView(), top = rv ? [...rv.ribbons].sort((a, b) => b.trips - a.trips)[0] : undefined;
  const zone = top ? deskZones(plan).zones.find((z) => z.id === top.zone) : undefined;
  const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
  const unit = v.per === 'hour' ? (v.window === 'day' ? '/h (day mean)' : '/h') : v.per === 'day' ? '/day' : ' so far';
  const worst = spots.reduce<string>((w, s) => (s.los > w ? s.los : w), 'A');
  const doorsOnly = spots.filter((s) => s.label.includes('door'));
  return (
    <section className="panel shows">
      <h3>What this view shows</h3>
      {spots.length > 0 && <>
        <p className="verdict"><b>{worst === 'A' ? `All ${doorsOnly.length ? 'busiest doors and corridors' : 'busiest corridors'} at LOS A` : `Busiest spot at LOS ${worst}`}</b> <span className="muted">(walkway bands, spec §2.1, at the free walking speed)</span></p>
        <table className="shows-t"><thead><tr><th>busiest by people/min per m of width</th><th>p/min/m</th><th>LOS</th><th /></tr></thead>
          <tbody>{spots.map((s) => <tr key={s.label}><td>{s.label}</td><td>{fmt(s.value, 2)}</td><td>{s.los}</td><td><button className="ghost" onClick={() => onShow(s.spot)}>show on plan</button></td></tr>)}</tbody></table>
      </>}
      {v.per !== 'hour' && <p className="muted">People per minute per metre are given in the per-hour windows (peak hour, whole day).</p>}
      <ul className="shows-l">
        {best.n > 0 && <li>Busiest link: <b>{fmt(best.n, 0)} people{unit}</b> in {bestRoom ? displayName(bestRoom) : best.level} <button className="ghost" onClick={() => onShow({ level: best.level, point: best.p, label: 'busiest link' })}>show on plan</button></li>}
        {top && <li>Top desk zone → destination: <b>{fmt(top.trips, 0)} trips{rv?.per === 'day' ? '/day' : ' so far'}</b>{zone ? ` (${fmt(top.trips / zone.desks, 1)} per desk, ${zone.desks} desks)` : ''} to {top.dest === 'leave' ? `leave via ${roomName(plan, top.via)}` : roomName(plan, top.dest)} <button className="ghost" onClick={() => onShow({ level: top.level, point: top.from, label: 'desk zone' })}>show on plan</button></li>}
        {pv && Number.isFinite(pv.share) && <li>Peak hour carries <b>{fmt(100 * pv.share, 0)} %</b> of the day's door crossings.</li>}
      </ul>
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

function inPoly(p: readonly (readonly [number, number])[], [x, y]: Pt): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
