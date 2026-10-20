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
import { busiestLink, linkName } from './flow/links';
import { durText } from './flow/FlowControls';
import type { FieldLayer, LayerState } from '../view/PlanRenderer';

export interface Spot { level: string; point: Pt; label: string }

/** One-line caption above the plan, per tab, field layer and Flow layers (R2F6a; R3-FIX5a: it describes what is drawn). */
export function captionOf(view: Question | 'flow' | 'replay', c: FlowController | null, t: number, start_s: number, seed: number | undefined, nSeeds: number, layers?: Pick<LayerState, 'field' | 'window' | 'excludeDesks'>): string {
  const at = Number.isFinite(t) ? hhmm(start_s + t) : '--:--', sd = seed ?? 1;
  if (view === 'replay') {
    const f: FieldLayer = layers?.field ?? 'none', win = layers?.window === 'hour' ? `over the hour around ${at}` : 'over the whole run';
    if (f === 'dwell') return `Dwell: hours spent per m² ${win} (seed ${sd}), own desks ${layers?.excludeDesks === false ? 'included' : 'left out'}; darker = people linger.`;
    if (f === 'density') return `Density: people per m² on average ${win} (seed ${sd}); darker = more crowded.`;
    if (f === 'flow') return `Walking: people passing each cell ${win} (seed ${sd}); darker = more people walk through.`;
    if (f === 'los') return `Crowding A–F around each standing person at ${at} (seed ${sd}); A = free, F = jammed.`;
    if (f === 'vga') return 'Visibility: how much of the floor can be seen from each spot (plan geometry); darker = more visible.';
    return `Where everyone is at ${at} (one simulated day, seed ${sd}); press ▶ play to watch it move.`;
  }
  if (view === 'flow') {
    const v = c?.view();
    if (!c || !v) return 'Flow appears when the run set finishes.';
    const m = c.mode, S = c.show, pk = c.set?.peak;
    const when = m === 'peak' ? `busiest hour ${pk ? `${hhmm(start_s + pk.t0)}–${hhmm(start_s + pk.t1)}` : ''}, ${nSeeds}-seed mean`
      : m === 'day' ? `whole day as an average hour, ${nSeeds}-seed mean` : `so far up to ${hhmm(start_s + c.clock.t)}, seed ${c.clockFlow?.seed ?? 1}`;
    const parts: string[] = [];
    if (S.lines) parts.push(`Lines: people walking each route per ${m === 'clock' ? 'day so far' : 'hour'}, ${when}`);
    if (S.doors) parts.push(`arrows: crossings into and out of each door${S.lines ? '' : `, ${when}`}`);
    if (S.ribbons) parts.push(`Ribbons: trips per day from desk zones to each destination, ${m === 'clock' ? `so far, seed ${c.clockFlow?.seed ?? 1}` : `whole day, ${nSeeds}-seed mean`}${m === 'peak' ? ' (ribbons: whole day)' : ''}`);
    if (c.trailsShown()) parts.push(`trails: each person's last ${durText(c.trailS())} of walking (seed ${c.clockFlow?.seed ?? 1})`);
    if (S.heat && m === 'clock') parts.push(`heat: time spent per m² so far (seed ${c.clockFlow?.seed ?? 1})`);
    return parts.length ? `${parts.join('; ')}.` : 'No flow layer is switched on: tick flow lines, doors or ribbons.';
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
    rows.push({ label: `${g.code}${plan.levels.length > 1 ? ` (${door.level})` : ""} · ${g.name} door`, value: q, los: flowLos(q, cfg), spot: { level: door.level, point: g.m, label: `${g.name} door` } });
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
      const q = s / 60 / L.cell, name = linkName(plan, L.id, p);
      rows.push({ label: `${name} (2 m cell)`, value: q, los: flowLos(q, cfg), spot: { level: L.id, point: p, label: name } });
    }
  }
  return rows.sort((a, b) => b.value - a.value).slice(0, n);
}

export function FlowShows({ c, plan, cfg, onShow }: { c: FlowController; plan: Plan; cfg: RunConfig; onShow: (s: Spot) => void }) {
  const v = c.view();
  if (!v) return <section className="panel shows"><h3>What this view shows</h3><p className="muted">Flow appears when the run set finishes.</p></section>;
  const spots = busiestSpots(plan, v, cfg);
  // One busiest-link definition (R3-FIX4b): the cell × heading with the most people in this window, named by its corridor
  // or door; in the peak hour the same link's day mean next to it.
  const bl = busiestLink(v), blName = bl ? linkName(plan, bl.level, bl.p) : '';
  const rv = c.ribbonView(), top = rv ? [...rv.ribbons].sort((a, b) => b.trips - a.trips)[0] : undefined;
  const zone = top ? deskZones(plan).zones.find((z) => z.id === top.zone) : undefined;
  const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
  const unit = (v.per === 'hour' ? (v.window === 'day' ? '/h (day mean)' : '/h') : v.per === 'day' ? '/day' : ' so far') + c.normLabel;
  const worst = spots.reduce<string>((w, s) => (s.los > w ? s.los : w), 'A');
  const doorSpots = spots.filter((s) => s.label.includes(' door'));
  // Plain sentences from the data first (R3-FIX5d); the LOS table below, collapsed.
  const levels = 'ABCDEF', lvl = levels.indexOf(worst) + 1;
  const topNames = [...new Set(spots.slice(0, 3).map((s) => s.spot.label))];
  const s1 = spots.length ? (worst === 'A' ? `Every ${doorSpots.length ? 'door and corridor' : 'corridor'} in the busiest list is free-flowing (level A of 6).` : `The busiest spot reaches level ${worst} of 6 (${lvl >= 4 ? 'restricted to dense' : 'some interference'}).`) : '';
  const s2 = topNames.length ? `Traffic concentrates at ${topNames.length > 1 ? `${topNames.slice(0, -1).join(', ')} and ${topNames[topNames.length - 1]}` : topNames[0]}.` : bl ? `The busiest route is the ${blName}.` : '';
  return (
    <section className="panel shows">
      <h3>What this view shows</h3>
      {(s1 || s2) && <p className="verdict">{s1} {s2}</p>}
      {v.per !== 'hour' && <p className="muted">People per minute per metre are given in the per-hour windows (peak hour, whole day).</p>}
      <ul className="shows-l">
        {bl && <li>Busiest link: <b>{fmt(bl.n, bl.n < 10 ? 1 : 0)} people{unit}</b> on the {blName}{pv && c.mode === 'peak' && Number.isFinite(pv.dayMean) ? <> · same link's day mean {fmt(pv.dayMean, 1)} /h</> : null} <button className="ghost" onClick={() => onShow({ level: bl.level, point: bl.p, label: 'busiest link' })}>show on plan</button></li>}
        {top && <li>Top desk zone → destination: <b>{fmt(top.trips, 0)} trips{rv?.per === 'day' ? '/day' : ' so far'}</b>{zone ? ` (${fmt(top.trips / zone.desks, 1)} per desk, ${zone.desks} desks)` : ''} to {top.dest === 'leave' ? `leave via ${roomName(plan, top.via)}` : roomName(plan, top.dest)} <button className="ghost" onClick={() => onShow({ level: top.level, point: top.from, label: 'desk zone' })}>show on plan</button></li>}
        {pv && Number.isFinite(pv.share) && <li>Peak hour carries <b>{fmt(100 * pv.share, 0)} %</b> of the day's door crossings (an average hour: {fmt(100 * pv.hourShare, 1)} %).</li>}
      </ul>
      {spots.length > 0 && <details className="los">
        <summary>Level of service at the busiest spots (LOS {worst === 'A' ? 'A everywhere' : `up to ${worst}`})</summary>
        <table className="shows-t"><thead><tr><th>busiest by people/min per m of width</th><th>p/min/m</th><th>LOS</th><th /></tr></thead>
          <tbody>{spots.map((s, i) => <tr key={i}><td>{s.label}</td><td>{fmt(s.value, 2)}</td><td>{s.los}</td><td><button className="ghost" onClick={() => onShow(s.spot)}>show on plan</button></td></tr>)}</tbody></table>
        <p className="muted">Walkway bands, spec §2.1, at the free walking speed: A = free-flowing … F = jammed.</p>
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

function inPoly(p: readonly (readonly [number, number])[], [x, y]: Pt): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
