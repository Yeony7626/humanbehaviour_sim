import { describe, expect, it } from 'vitest';
import { createSim, decodeFrame, isDwelling, isTransit, type PartialRunConfig, type Sim } from '../src/index';
import { load, raw } from './fixtures';

const DT = 0.1;
const base = (actors: PartialRunConfig['population'] extends infer P ? (P extends { actors?: infer A } ? A : never) : never): PartialRunConfig => ({
  run: { seed: 1, dt_s: DT, duration_s: 120, walk_cell_m: 0.25 },
  parameters: { speed: { free_sd_mps: 0 }, stair: { free_sd_mps: 0 } }, // sd = 0 ⇒ exactly 1.34 m/s walking, 0.48 m/s on stairs (carry-over 3)
  population: { actors },
});

const actor0 = (sim: Sim) => decodeFrame(sim.frame(), 0, sim.max_actors).actors[0];

/** Steps whose end state is routing/moving/stair/riding (travel time, spec §11) until the actor first dwells. */
function transitSteps(sim: Sim): number {
  let n = 0;
  while (!sim.done) {
    sim.step();
    const a = actor0(sim);
    if (isTransit(a.state)) n++;
    if (isDwelling(a.state)) return n;
  }
  throw new Error('actor never arrived');
}

describe('P2 single actor', () => {
  it('single_actor.straight_corridor_time', () => {
    const f = raw('two-rooms-one-door');
    const sim = createSim(load(f), base([{ arrive_s: 0, agenda: [{ level: 'L00', point: f.meta.p2.goal_point, dwell_s: 10 }] }]));
    const t = transitSteps(sim) * DT;
    expect(Math.abs(t - f.meta.p2.distance_m / 1.34)).toBeLessThanOrEqual(DT);
    expect(Math.abs(t - f.meta.p2.travel_time_s)).toBeLessThanOrEqual(DT);
    expect(sim.actors[0].distance_m).toBeCloseTo(f.meta.p2.distance_m, 9);
  });

  it('single_actor.two_level_time', () => {
    const f = raw('two-levels-one-stair');
    const sim = createSim(load(f), base([{ arrive_s: 0, agenda: [{ level: f.meta.p2.goal_level, point: f.meta.p2.goal_point, dwell_s: 10 }] }]));
    const t = transitSteps(sim) * DT;
    expect(Math.abs(t - (f.meta.p2.horizontal_m / 1.34 + f.meta.p2.stair_length_m / 0.48))).toBeLessThanOrEqual(DT);
    expect(Math.abs(t - f.meta.p2.travel_time_s)).toBeLessThanOrEqual(DT);
    expect(actor0(sim).level).toBe(1);
    // Stair state was visited for stair_len / 0.48 ± dt steps.
    const sim2 = createSim(load(f), base([{ arrive_s: 0, agenda: [{ level: f.meta.p2.goal_level, point: f.meta.p2.goal_point, dwell_s: 10 }] }]));
    let stair = 0;
    for (let i = 0; i < 400; i++) { sim2.step(); if (actor0(sim2).state === 5) stair++; }
    expect(Math.abs(stair * DT - f.meta.p2.stair_time_s)).toBeLessThanOrEqual(DT);
  });

  it('arrival.actor_spawns_at_entrance', () => {
    for (const [name, arrive_s] of [['two-rooms-one-door', 0], ['two-levels-one-stair', 3.3], ['office-floor', 7.7]] as const) {
      const f = raw(name), plan = load(f);
      const e = plan.entrances[0], door = plan.doors.find((d) => d.id === e.door)!;
      const mid = [(door.segment[0][0] + door.segment[1][0]) / 2, (door.segment[0][1] + door.segment[1][1]) / 2];
      const goal = name === 'office-floor' ? { target: 'L01-work-t0' } : { level: f.meta.p2.goal_level ?? 'L00', point: f.meta.p2.goal_point };
      const sim = createSim(plan, base([{ arrive_s, agenda: [{ ...goal, dwell_s: 5 }] }]));
      let first: ReturnType<typeof actor0> | undefined, step = -1;
      while (!first && !sim.done) { sim.step(); const a = actor0(sim); if (a.state !== 0) { first = a; step = sim.steps - 1; } }
      expect(first, name).toBeDefined();
      expect(step, name).toBe(Math.round(arrive_s / DT));
      expect(Math.hypot(first!.x - mid[0], first!.y - mid[1]), name).toBeLessThanOrEqual(plan.epsilon_m);
      expect(plan.levels[first!.level].id).toBe(door.level);
      expect(first!.state).toBe(1); // routing: the actor has not moved yet
    }
  });
});
