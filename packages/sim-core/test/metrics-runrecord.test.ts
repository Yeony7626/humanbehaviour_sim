// Coding-agent unit tests (not a gate file): P5 metric edge rules and the run record's summary.metrics / per_space.
import { describe, expect, it } from 'vitest';
import { copresenceAt, createSim, graphDepth, liftAwt, utilisation, type EventRecord, type ScriptedActor } from '../src/index';
import { load, raw } from './fixtures';

const dwell = (target: string | undefined, t0: number, t1: number): EventRecord => ({ kind: 'dwell', actor: 0, room: 'L01-work', target, t0, t1, posture: 'sitting' });

describe('P5 metric rules', () => {
  const plan = load(raw('office-floor')); // 11 desks

  it('utilisation: sub-hour window is its own bin; a trailing partial hour is not a peak-hour bin', () => {
    expect(utilisation(plan, [dwell('L01-work-t0', 0, 600)], { t0_s: 0, t1_s: 1200 })).toEqual({ average: 600 / (11 * 1200), peak_hour: 600 / (11 * 1200) });
    const u = utilisation(plan, [dwell('L01-work-t0', 3600, 4500)], { t0_s: 0, t1_s: 4500 });
    expect(u.peak_hour).toBe(0);
    expect(u.average).toBeCloseTo(900 / (11 * 4500), 12);
  });

  it('copresence: empty rooms report share 0; absent actors are nowhere', () => {
    const rows = copresenceAt(plan, 0, Uint8Array.from([4, 0, 1]), () => 0);
    expect(rows).toHaveLength(plan.rooms.length);
    expect(rows[0]).toMatchObject({ present: 2, interacting: 1, share: 0.5 });
    expect(rows.slice(1).every((r) => r.present === 0 && r.share === 0)).toBe(true);
  });

  it('liftAwt ignores door, stair and service queues; graphDepth marks unreachable as Infinity', () => {
    const ev: EventRecord[] = [
      { kind: 'queue', queue: 'el1:L00', actor: 0, t_join: 0, t_served: 10 },
      { kind: 'queue', queue: 'el2:L01', actor: 1, t_join: 0, t_served: 20 },
      { kind: 'queue', queue: 'L00-d-street', actor: 2, t_join: 0, t_served: 99 },
    ];
    expect(liftAwt(plan, ev)).toBe(15);
    expect(liftAwt(plan, [])).toBeUndefined();
    const d = graphDepth({ nodes: [{ id: 'a', kind: 'room', level: 'L' }, { id: 'b', kind: 'room', level: 'L' }], edges: [] });
    expect(d.a.b).toBe(Infinity);
  });

  it('run record carries summary.metrics and per_space co-presence', { timeout: 60_000 }, () => {
    const actors: ScriptedActor[] = [];
    for (let i = 0; i < 6; i++) actors.push({ arrive_s: i, agenda: [{ target: `L01-work-t${i}`, dwell_s: 200 }], depart: true });
    const sim = createSim(plan, { run: { seed: 3, dt_s: 0.1, duration_s: 240, walk_cell_m: 0.25, record_every_steps: 10, snapshot_every_s: 30, snapshot_offset_s: 0 }, population: { actors } });
    while (!sim.done) sim.step();
    const rr = sim.runRecord();
    const m = rr.summary.metrics;
    expect(m.utilisation_average).toBeGreaterThan(0);
    expect(m.utilisation_average).toBeLessThanOrEqual(1);
    expect(m.utilisation_peak_hour).toBe(m.utilisation_average); // 240 s window: one bin
    expect(m.lift_awt_s === undefined || m.lift_awt_s >= 0).toBe(true);
    expect(Object.values(m).every(Number.isFinite)).toBe(true);
    for (const s of Object.values(rr.summary.per_space)) expect(s.copresence_mean >= 0 && s.copresence_mean <= 1).toBe(true);
  });
});
