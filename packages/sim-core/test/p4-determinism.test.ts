// Phase 4: determinism and keyframe resume with crowd / vertical / queue / encounter state, plus the carry-over tests
// recorded in docs/04-decisions.md (2026-10-17, Phase 4 row): keyframe version rejection, Float64 accumulators,
// meta.p3 graph costs, rule 4 numeric split, door-crossing counts per entrance.
import { describe, expect, it } from 'vitest';
import { createSim, decodeFrame, KEYFRAME_VERSION, Router, buildSpatial, stepsOf, type PartialRunConfig, type ScriptedActor, type Sim } from '../src/index';
import { load, raw } from './fixtures';
import { DT, officeDay } from './p4-scenarios';

const eventBytes = (s: Sim) => Buffer.from(JSON.stringify(s.events));

/** office-floor, 10 min: a burst through the street door, two wheelchair riders, visitors queueing at reception, a staff server. */
function busyConfig(seed: number): PartialRunConfig {
  const actors: ScriptedActor[] = [{ role: 'staff', arrive_s: 0, agenda: [{ target: 'L00-counter', posture: 'standing' }], depart: false }];
  for (let i = 0; i < 30; i++) actors.push({ arrive_s: i * 0.2, agenda: [{ target: `L01-work-t${i % 8}`, dwell_s: 120 + i }], depart: true });
  for (let i = 0; i < 2; i++) actors.push({ arrive_s: 5 + i * 20, impaired: true, agenda: [{ level: 'L01', point: [15, 8], dwell_s: 30 }], depart: true });
  for (let i = 0; i < 8; i++) actors.push({ role: 'visitor', arrive_s: 10 + i * 15, agenda: [{ target: 'L00-counter' }, { level: 'L00', point: [5, 8], dwell_s: 10 }], depart: true });
  return { run: { seed, dt_s: DT, duration_s: 600, walk_cell_m: 0.25, record_every_steps: 1 }, population: { actors } };
}
const busy = (seed: number) => { const s = createSim(load(raw('office-floor')), busyConfig(seed)); while (!s.done) s.step(); return s; };

describe('P4 determinism + carry-overs', () => {
  const a = busy(42);

  it('determinism.p4_same_seed_byte_identical_log', () => {
    const b = busy(42);
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes()))).toBe(0);
    expect(Buffer.compare(eventBytes(a), eventBytes(b))).toBe(0);
    // The run exercised every P4 subsystem.
    const kinds = new Set(a.events.filter((e) => e.kind === 'queue').map((e) => (e as { queue: string }).queue.split(':')[0]));
    expect([...kinds].sort()).toEqual(expect.arrayContaining(['L00-d-street', 'el1', 'sp-reception']));
    expect(a.events.some((e) => e.kind === 'encounter')).toBe(true);
    expect(a.warnings.filter((w) => /GRIDLOCK|NO_ROUTE/.test(w))).toEqual([]);
    expect(busy(43).log.bytes()).not.toEqual(a.log.bytes());
  });

  it('keyframe.p4_resume_equals_continuous', { timeout: 120_000 }, () => {
    // Keyframes mid-burst: door credits, queued actors, a rider waiting or in a car, a service queue, open encounter pairs.
    for (const at of [20, 45, 130]) {
      const b = createSim(load(raw('office-floor')), busyConfig(42));
      b.step(stepsOf(at, b.dt));
      const kf = b.keyframe();
      b.step(stepsOf(37, b.dt));
      b.restore(kf);
      while (!b.done) b.step();
      expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes())), `restore at ${at} s`).toBe(0);
      expect(Buffer.compare(eventBytes(a), eventBytes(b)), `restore at ${at} s`).toBe(0);
      expect(b.snapshots).toEqual(a.snapshots);
      expect(b.runRecord()).toEqual(a.runRecord());
    }
  });

  it('keyframe.rejects_older_versions', () => {
    expect(KEYFRAME_VERSION).toBe(6); // v6: Phase 6 behaviour build (trip timers, lunch / visit event fields), decisions.md 2026-10-18
    const kf = new Float64Array(a.keyframe());
    for (const v of [2, 3, 4, 5]) {
      const old = kf.slice(); old[0] = v;
      expect(() => a.restore(old.buffer)).toThrow(`keyframe version ${v} ≠ 6`);
    }
  });

  it('accumulators.float64_totals_exact', () => {
    // dwell / flow / density and the occupancy sums are Float64: flow is an integer count, occupancy sums integers.
    for (const b of [...a.accumulators.dwell, ...a.accumulators.flow, ...a.accumulators.density]) expect(b).toBeInstanceOf(Float64Array);
    const flow = a.accumulators.flow.reduce((s, l) => s + l.reduce((t, v) => t + v, 0), 0);
    expect(Number.isInteger(flow)).toBe(true);
    expect(flow).toBeGreaterThan(1000);
    // Independent: Σ person-steps in rooms from the frames (record every step) = Σ mean_occupancy × steps.
    let personSteps = 0;
    for (let k = 0; k < a.log.count; k++) personSteps += decodeFrame(a.log.frames, k, a.max_actors).active;
    const rr = a.runRecord(), fromRecord = Object.values(rr.summary.per_space).reduce((s, r) => s + r.mean_occupancy * rr.steps, 0);
    expect(Math.abs(fromRecord - Math.round(fromRecord))).toBeLessThan(1e-6);
    expect(fromRecord).toBeLessThanOrEqual(personSteps); // riders and stair climbers are in no room
    // density accumulator = person-seconds on the floor: Σ ≤ Σ active × dt, and > 0.
    const dens = a.accumulators.density.reduce((s, l) => s + l.reduce((t, v) => t + v, 0), 0);
    expect(dens).toBeGreaterThan(0); expect(dens).toBeLessThanOrEqual(personSteps * DT + 1e-6);
  });

  it('graph.meta_p3_costs_asserted', () => {
    // P3 gap 2: the fixture's hand-computed §7 costs are now asserted, not only cited.
    const f = raw('office-floor'), plan = load(f), m = f.meta.p3;
    const { grids, graph } = buildSpatial(plan, { walk_cell_m: 0.25 });
    const r = new Router({ plan, grids, graph }, 1.34, 0.48);
    const idx = (id: string) => plan.rooms.findIndex((x) => x.id === id);
    expect(r.graphCost(idx('L01-work'), idx('L01-meet'))).toBeCloseTo(m.meeting_graph_cost_s['L01-meet'], 2);
    expect(r.graphCost(idx('L01-work'), idx('L01-wc'))).toBeCloseTo(m.meeting_graph_cost_s['L01-wc_as_meeting_room_2'], 2);
    const link = (kind: string) => graph.edges.find((e) => e.kind === kind)!.cost_s!;
    const corrTo = (room: string) => Math.hypot(20 - (room === 'stair' ? 28 : 23), 8 - 13) / 1.34; // corr centroid (20, 8)
    expect(corrTo('stair') + link('stair')).toBeCloseTo(m.stair_vs_elevator_cost_s.stair, 2);
    expect(corrTo('elev') + link('elevator')).toBeCloseTo(m.stair_vs_elevator_cost_s.elevator, 2);
  });

  it('loader.rule4_preset_split_numeric', () => {
    // P3 gap 4: typical floor, stair-vs-lift +1 share 0.5 (S10) ⇒ stair 0.5, each of two lifts 0.25.
    const p = load(raw('typical-floor-no-entrance'));
    const share = (link: string) => p.entrances.find((e) => e.vertical_link === link)!.arrival_share;
    expect(share('s1')).toBeCloseTo(0.5, 12);
    expect(share('el1')).toBeCloseTo(0.25, 12);
    expect(share('el2')).toBeCloseTo(0.25, 12);
  });

  it('arrivals.door_crossings_per_entrance_match_assignment', { timeout: 120_000 }, () => {
    // P3 gap 1, end to end: each spawned actor's first crossing of its entrance door is inward ('ba'), one per arrival.
    const sim = officeDay('office-floor', 1);
    const door = sim.plan.entrances[0].door!;
    const firstIn = new Map<number, string>();
    for (const e of sim.events) if (e.kind === 'door_crossing' && e.door === door && !firstIn.has(e.actor)) firstIn.set(e.actor, e.dir);
    const spawned = sim.actors.filter((x) => x.free_speed > 0).length;
    expect(firstIn.size).toBe(spawned);
    expect([...firstIn.values()].every((d) => d === 'ba')).toBe(true);
    const ins = sim.events.filter((e) => e.kind === 'door_crossing' && e.door === door && e.dir === 'ba').length;
    const outs = sim.events.filter((e) => e.kind === 'door_crossing' && e.door === door && e.dir === 'ab').length;
    expect(ins).toBe(sim.runRecord().population.arrived);
    expect(outs).toBe(sim.runRecord().population.departed);
  });
});
