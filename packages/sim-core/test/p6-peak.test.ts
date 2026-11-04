// P6 gate, "Model fixes" peak lines (owner 2026-11-03, shared rooms judged at peak; spec §13 P6 "Model fixes", §11.7;
// tolerances §12 "Room peaks, the three checks, fixture-group peaks …": exact). Lines here: peak.room_presence_read_only,
// peak.owner_checks_exact. (The other model-fix lines are p6-model-fixes.test.ts.)
// Gate-author file (test agent): the coding agent builds against it and may not edit it or fixtures/model-fixes/*.
//
// API assumed (§11.7 names createRoomPeaks and src/metrics/peak.ts; the other names and every shape are the gate author's
// readings, recorded in the gate-author report). Exported from src/index.ts, read through `import * as core`:
//   createRoomPeaks(plan): { observe(t_s, frame: Float32Array), result(): RoomPeaks }, fed like createCountLines: the run's
//     sim time and the §3.1 frame of every recorded frame (observe(sim.t, sim.frame())).
//     RoomPeaks = { [room id]: { hour, max, first_s, person_s }[] }: hour = ⌊t_s / 3600⌋ (every built window starts on a clock
//     hour, so these bins are clock hours); first_s = the first observed t_s at which `max` people are in the room;
//     person_s = Σ people × frame interval. A row with max 0 may be left out.
//   peakChecks(plan, days: { peaks: RoomPeaks; events: EventRecord[] }[]) — days in seed-list order — returns
//     { rooms: { [room id]: { hours: number[] (busiest hour of each day), day: number (busiest day index) } } for every room,
//       meetings: { days: { hour, demand, dropped_in_hour, in_use, dropped }[] (per day: busiest meeting hour, its demand,
//         meetings dropped in it, meeting rooms in use in it, meetings dropped that day), day, hour (the busiest meeting day
//         and its busiest hour), rooms (meeting rooms of the plan) },
//       fill: { [meeting room id]: number[] } (participants ÷ capacity per held meeting, by day then t0),
//       spare: string[] (meeting rooms spare at peak, plan order),
//       groups: { ["<room id>/<kind>"]: { day, hour, longest_wait_s, p_wait_over_60, spare } } for every fixture group }.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as core from '../src/index';
import { createSim, encodeFrame, loadPlan, type ActorFrame, type EventRecord, type LoaderError, type Plan, type Sim } from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const LOG = fx('model-fixes/peak-log.json');
const PPINS = fx('programmes/pins.json');
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
function load(json: unknown): Plan {
  const p = loadPlan(structuredClone(json));
  if (isErrors(p)) throw new Error(`loader rejected: ${p.map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p as Plan;
}
const fn = (name: string) => (...a: unknown[]): any => {
  const f = (core as any)[name];
  if (typeof f !== 'function') throw new Error(`${name} is not exported from sim-core src/index.ts`);
  return f(...a);
};
const createRoomPeaks = fn('createRoomPeaks');
const peakChecks = fn('peakChecks');
const runAll = (s: Sim) => { while (!s.done) s.step(); return s; };

/** The day's §3.1 frames (meta.format): one every frame_s from 0 to 7200 s, actors placed by their presence segments. */
function* framesOf(day: any): Generator<[number, Float32Array]> {
  const n = LOG.max_actors;
  for (let k = 0; k * LOG.frame_s < 7200; k++) {
    const t = k * LOG.frame_s, actors: ActorFrame[] = [];
    for (let i = 0; i < n; i++) {
      const seg = day.presence.find((p: any) => p.actors.includes(i) && p.from <= t && t < p.to);
      actors.push((seg ? { x: seg.at[0], y: seg.at[1], level: 0, speed: 0, heading: 0, state: seg.state } : { x: NaN, y: NaN, level: 0, speed: 0, heading: 0, state: 0 }) as ActorFrame);
    }
    yield [t, encodeFrame(t, actors, n)];
  }
}
/** createRoomPeaks fed one hand-written day. */
function peaksOf(plan: Plan, day: any) {
  const p = createRoomPeaks(plan);
  for (const [t, f] of framesOf(day)) p.observe(t, f);
  return p.result();
}

describe('P6 model fixes: shared rooms judged at peak (spec §13 P6 "Model fixes", §11.7)', () => {
  it('peak.room_presence_read_only', { timeout: 600_000 }, () => {
    // (a) peak-log.json frames: per room and clock hour, max, its first time and person-seconds equal meta exactly.
    const plan = load(LOG.plan);
    LOG.days.forEach((day: any, d: number) => {
      const res = peaksOf(plan, day), want = LOG.answers.rows[d];
      for (const r of plan.rooms) for (const h of [0, 1]) {
        const row = (res[r.id] ?? []).find((x: any) => x.hour === h);
        const exp = (want[r.id] ?? []).find((x: number[]) => x[0] === h);
        if (exp) expect(row && [row.hour, row.max, row.first_s, row.person_s], `day ${d}: ${r.id} hour ${h}`).toEqual(exp);
        else expect(row ? [row.max, row.person_s] : [0, 0], `day ${d}: ${r.id} hour ${h} (empty; actor 1 on day 0 in m2 is on a ramp)`).toEqual([0, 0]);
      }
    });
    // (b) office-floor, seed 1, 1 h (the pinned run config): frames + events with the observer fed every frame ≡ without; each
    // room's largest hourly max lies between the largest of its occupancy records and its per_space.peak_occupancy.
    const of = load(fx('plans/office-floor.json')), cfg = PPINS.runs['office-floor.json'].config;
    const plain = runAll(createSim(of, structuredClone(cfg)));
    const obs = createSim(of, structuredClone(cfg)), peaks = createRoomPeaks(of);
    let fed = 0;
    const feed = () => { for (; fed < obs.log.count; fed++) { const f = obs.log.frame(fed); peaks.observe(f[0], f); } };
    feed();
    while (!obs.done) { obs.step(); feed(); }
    expect(fed, 'every recorded frame observed').toBe(plain.log.count);
    expect(Buffer.compare(Buffer.from(obs.log.bytes()), Buffer.from(plain.log.bytes())), 'frames with the observer ≡ without').toBe(0);
    expect(Buffer.compare(Buffer.from(JSON.stringify(obs.events)), Buffer.from(JSON.stringify(plain.events))), 'events with the observer ≡ without').toBe(0);
    const res = peaks.result(), per = plain.runRecord().summary.per_space;
    const occ = plain.events.filter((e): e is Extract<EventRecord, { kind: 'occupancy' }> => e.kind === 'occupancy');
    let occupied = 0;
    for (const r of of.rooms) {
      const lo = Math.max(0, ...occ.filter((e) => e.room === r.id).map((e) => e.n));
      const mid = Math.max(0, ...(res[r.id] ?? []).map((x: any) => x.max));
      const hi = per[r.id]?.peak_occupancy ?? 0;
      expect([lo <= mid, mid <= hi], `${r.id}: largest occupancy record ${lo} ≤ largest hourly max ${mid} ≤ per_space.peak_occupancy ${hi}`).toEqual([true, true]);
      if (mid > 0) occupied++;
    }
    expect(occupied, 'rooms occupied in the hour').toBeGreaterThan(0);
  });

  it('peak.owner_checks_exact', { timeout: 600_000 }, () => {
    // peak-log.json, three days: rooms' busiest hour and day (a max tie broken by person-seconds, a full tie to the earlier
    // hour, a day tie to the lower seed index), the busiest meeting hour per day and day (a tie to the earlier hour),
    // meetings dropped in it, fill, spare at peak (m1 free at the peak on 2 of 3 days is not spare) and, per fixture group,
    // busiest hour, longest wait, P(wait > 60 s) and spare fixtures — equal meta.answers exactly.
    const plan = load(LOG.plan);
    const days = LOG.days.map((day: any) => ({ peaks: peaksOf(plan, day), events: structuredClone(day.events) as EventRecord[] }));
    const got = peakChecks(plan, days), A = LOG.answers;
    expect(got.rooms, 'rooms: busiest hour per day and busiest day').toEqual(A.rooms);
    expect(got.meetings, 'meetings: busiest meeting hour per day, busiest meeting day').toEqual(A.meetings);
    expect(got.fill, 'fill: participants ÷ capacity').toEqual(A.fill);
    expect(got.spare, 'spare at peak').toEqual(A.spare);
    expect(got.groups, 'fixture groups').toEqual(A.groups);
  });
});
