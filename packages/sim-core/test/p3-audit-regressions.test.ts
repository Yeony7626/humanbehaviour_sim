// Regression tests for the Phase 1–3 audit (side-session note p1-3-code-audit.md, 2026-10-17). Not gate lines.
import { describe, expect, it } from 'vitest';
import { createSim, decodeFrame, stepsOf, type EventRecord, type PartialRunConfig, type Sim } from '../src/index';
import { errors, load, raw } from './fixtures';

const DT = 0.1;
type EventRec = Extract<EventRecord, { kind: 'event' }>;
const eventRecords = (sim: Sim) => sim.events.filter((e): e is EventRec => e.kind === 'event');
const desks = (meetingAt: number): PartialRunConfig['population'] => ({
  actors: [
    { arrive_s: 0, agenda: [{ target: 'L01-work-t0' }], depart: false },
    { arrive_s: 0, agenda: [{ target: 'L01-work-t1' }], depart: false },
  ],
  events: [{ kind: 'meeting', participants: [0, 1], t_start_s: meetingAt, duration_s: 60, space: { tag: 'meeting', nearest_to: 'L01-work' } }],
});

describe('P3 audit regressions', () => {
  it('audit1.skeleton_event_drops_a_gathering_trip_without_negative_t0', () => {
    const sim = createSim(load(raw('office-floor')), {
      run: { seed: 1, dt_s: DT, duration_s: 300, walk_cell_m: 0.25, record_every_steps: 10 },
      parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } },
      population: desks(60),
    });
    sim.step(stepsOf(55, DT));
    const trip = sim.spawn({ kind: 'wc', participants: [0], space: { tag: 'wc', nearest_to: 'L01-work' } });
    sim.step(stepsOf(10, DT)); // the meeting fires at 60 s while actor 0 is still walking to the wc
    expect(sim.manager.events.get(trip)!.state).toBe('dropped'); // it never started, so it is dropped, not "interrupted"
    while (!sim.done) sim.step();
    expect(eventRecords(sim).filter((e) => e.t0 < 0)).toEqual([]);
    expect(eventRecords(sim).some((e) => e.event_id === `wc-${trip}`)).toBe(false);
    const m = eventRecords(sim).find((e) => e.event_kind === 'meeting')!;
    expect(m.participants).toEqual([0, 1]);
  });

  it('audit2.restore_truncates_warnings_so_seek_equals_continuous', () => {
    const plan = load(raw('office-floor'));
    const cfg: PartialRunConfig = {
      run: { seed: 1, dt_s: DT, duration_s: 200, walk_cell_m: 0.25, record_every_steps: 10 },
      parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } },
      population: desks(100),
    };
    const chatAt110 = (s: Sim) => { s.step(stepsOf(110, DT) - s.steps); s.spawn({ kind: 'chat', participants: [0, 1], duration_s: 30 }); }; // dropped: both are in the meeting
    const a = createSim(plan, cfg);
    chatAt110(a);
    while (!a.done) a.step();
    expect(a.warnings.some((w) => w.startsWith('W_EVENT_DROPPED'))).toBe(true);

    const b = createSim(plan, cfg);
    b.step(stepsOf(50, DT));
    const kf = b.keyframe(), atKf = b.warnings.length;
    chatAt110(b);
    b.step(5);
    b.restore(kf);
    expect(b.warnings.length).toBe(atKf);
    chatAt110(b);
    while (!b.done) b.step();
    expect(b.runRecord()).toEqual(a.runRecord());
  });

  it('audit3_4.elevator_cost_uses_preset_interval_and_run_config_timing', () => {
    // Residential plan with no interval_s on its elevator: one resident rides L00 → L01. Since Phase 4 the wait is measured
    // at the stop (state 3, `queue` record) and state 4 is the ride only (door cycle + travel); the route cost keeps the
    // expected wait (spec §7). So: interval resolution → the sim's car schedule and its routing edge; wait_factor → the edge; boarding → ride.
    const f = raw('residential-floor');
    delete f.vertical_links[0].elevator.interval_s;
    const run = (preset: 'office' | 'residential', plan = load(f), extra: Record<string, any> = {}) => {
      const sim = createSim(plan, {
        preset, run: { seed: 1, dt_s: DT, duration_s: 200, walk_cell_m: 0.25, record_every_steps: 1 },
        parameters: { speed: { free_sd_mps: 0 }, ...extra },
        population: { actors: [{ arrive_s: 0, entrance: 'e-street', access: 'invited', agenda: [{ target: 'u1-t0' }], depart: false }] },
      });
      while (!sim.done) sim.step();
      let riding = 0;
      for (let i = 0; i < sim.log.count; i++) if (decodeFrame(sim.log.frames, i, sim.max_actors).actors[0].state === 4) riding++;
      const waits = sim.events.filter((e) => e.kind === 'queue' && e.queue === sim.movement.elev.stops[0].key);
      expect(waits.length, 'one elevator queue record').toBe(1);
      const stop = sim.movement.elev.stops[0];
      const edge = sim.graph.edges.find((e) => e.kind === 'elevator')!; // the sim's own routing graph, not a rebuilt one (P4 report G1)
      return { ride: riding * DT, interval: stop.interval_s, cost: edge.cost_s! };
    };
    const near = (got: number, want: number) => expect(Math.abs(got - want), `${got} vs ${want}`).toBeLessThanOrEqual(2 * DT);
    const res = run('residential'), off = run('office'), plan60 = run('office', load(raw('residential-floor')));
    expect(res.interval).toBe(60); expect(off.interval).toBe(25); expect(plan60.interval).toBe(60); // plan value wins over the preset
    near(res.cost, 0.55 * 60 + 2 + 3 + 1.5); // 39.5 s
    near(off.cost, 0.55 * 25 + 2 + 3 + 1.5); // 20.25 s
    near(plan60.cost, 39.5); // the plan's own interval reaches the routing edge too
    near(res.ride, 2 + 3 + 1.5); // 6.5 s ride; the wait is not in state 4 any more
    const tuned = run('residential', load(f), { elevator: { wait_factor: 0.5, boarding: { door_open_s: 4 } } });
    near(tuned.cost, 0.5 * 60 + 4 + 3 + 1.5); // 38.5 s
    near(tuned.ride, 4 + 3 + 1.5); // 8.5 s
  });

  it('audit5.dwell_accumulator_is_exact_over_hours', () => {
    const sim = createSim(load(raw('office-floor')), {
      run: { seed: 1, dt_s: DT, duration_s: 3 * 3600, walk_cell_m: 0.25, record_every_steps: 1000 },
      parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } },
      population: { actors: [{ arrive_s: 0, agenda: [{ target: 'L01-work-t0' }], depart: false }] },
    });
    while (!sim.done) sim.step();
    const a = sim.actors[0];
    expect(a.state).toBe(6); // seated at the desk since dwell_t0
    const want = (sim.total_steps - a.dwell_t0) * DT;
    const got = sim.accumulators.dwell.reduce((s, lvl) => s + lvl.reduce((t, v) => t + v, 0), 0);
    expect(Math.abs(got - want), `dwell sum ${got} vs ${want}`).toBeLessThan(1e-6); // Float32 drifted by 4.3 s here
  });

  it('audit8.loader_rejects_ground_plan_without_entrance_and_bad_door_rooms', () => {
    const noEntrance = raw('office-floor');
    noEntrance.entrances = [];
    expect(errors(noEntrance).map((e) => e.code)).toContain('E_NO_ENTRANCE');
    const badDoor = raw('office-floor');
    badDoor.doors[1].rooms = ['L00-lobby', 'no-such-room'];
    expect(errors(badDoor).map((e) => e.code)).toContain('E_REF');
  });
});
