// Phase 4 test scenarios shared by the gate tests (not a test file).
import { createSim, createStreams, type PartialRunConfig, type ScriptedActor, type Sim } from '../src/index';
import { load, raw } from './fixtures';

export const DT = 0.1;

/**
 * corridor-pinch: 100 actors enter at the street door 0.1 s apart, stop (dwell 0) at a staging point spread over the
 * east half of the holding lobby so they converge on the 1 m pinch door from many directions, then walk to distinct
 * points in the corridor room. Free speed sd 0 ⇒ every actor walks 1.34 m/s free (spec §2.1).
 */
export function pinchRun(seed = 1, f = raw('corridor-pinch')): Sim {
  const actors: ScriptedActor[] = Array.from({ length: f.meta.actors }, (_, i) => ({
    arrive_s: i * 0.1,
    agenda: [
      { level: 'L00', point: [5 + (i % 4), 1 + Math.floor(i / 4) % 9] as [number, number], dwell_s: 0 },
      { level: 'L00', point: [11 + (i % 9), 1 + Math.floor(i / 9) % 9] as [number, number] },
    ],
    depart: false,
  }));
  const config: PartialRunConfig = {
    run: { seed, dt_s: DT, duration_s: 150, walk_cell_m: f.meta.walk_cell_m, record_every_steps: 1 },
    parameters: { speed: { free_sd_mps: 0 } },
    population: { actors },
  };
  const sim = createSim(load(f), config);
  while (!sim.done) sim.step();
  return sim;
}


export const runAll = (sim: Sim) => { while (!sim.done) sim.step(); return sim; };

/**
 * two-levels-one-stair: n actors enter the 1 m street door 0.1 s apart and climb the stair (5.6 m along slope × 1.2 m,
 * admit ⌊2.0 × 6.72⌋ = 13) to distinct points in L01-office. sd 0 everywhere ⇒ walk 1.34, stair 0.48 m/s free.
 */
export function stairRun(n: number, seed = 1, duration_s = 150): Sim {
  const actors: ScriptedActor[] = Array.from({ length: n }, (_, i) => ({
    arrive_s: i * 0.1,
    agenda: [{ level: 'L01', point: [1 + (i % 8), 0.75 + (Math.floor(i / 8) % 5)] as [number, number] }],
    depart: false,
  }));
  return runAll(createSim(load(raw('two-levels-one-stair')), {
    run: { seed, dt_s: DT, duration_s, walk_cell_m: 0.25, record_every_steps: 1 },
    parameters: { speed: { free_sd_mps: 0 }, stair: { free_sd_mps: 0 } },
    population: { actors },
  }));
}

/**
 * office-floor elevator riders: `n` wheelchair users (always lift, spec §2.1) arrive at the street door as a Poisson
 * process of rate `lambda` (well below 2 cars × 13 / 25 s), ride up, stand 5 s in the L01 corridor, ride down, leave.
 * Arrival instants come from a test-side xoshiro stream, so the sim's own streams are untouched.
 */
export function elevatorRun(n: number, lambda: number, seed = 1): Sim {
  // A single car isolates the §12 per-car headway benchmark from the §7.1 pooled-bank reduction in waiting.
  const plan = raw('office-floor');
  plan.vertical_links = plan.vertical_links.filter((link: { id: string }) => link.id !== 'el2');
  const rng = createStreams(seed + 1000).generator;
  let t = 0;
  const actors: ScriptedActor[] = Array.from({ length: n }, (_, i) => {
    t += -Math.log(1 - rng.float()) / lambda;
    return { arrive_s: Math.round(t * 10) / 10, impaired: true, agenda: [{ level: 'L01', point: [12 + (i % 15), 7 + (i % 3)] as [number, number], dwell_s: 5 }], depart: true };
  });
  return runAll(createSim(load(plan), {
    run: { seed, dt_s: DT, duration_s: Math.ceil(t) + 300, walk_cell_m: 0.5, record_every_steps: 1000 },
    population: { actors },
  }));
}

/**
 * office-floor reception from 08:30 for `run_s`: one staff member at the counter (sp-reception as drawn: 1 server,
 * exp 45 s); visitors arrive at the street door as a Poisson process of rate `lambda_per_s` (test-side stream), queue,
 * are served, stand 10 s in the lobby and leave. Snapshot every `snapshot_every_s` from t = 0.
 */
export function receptionRun(load_: { lambda_per_s: number; run_s: number; snapshot_every_s: number }, seed = 1): Sim {
  const rng = createStreams(seed + 2000).generator, lambda = load_.lambda_per_s;
  const actors: ScriptedActor[] = [{ role: 'staff', arrive_s: 0, agenda: [{ target: 'L00-counter', posture: 'standing' }], depart: false }];
  for (let t = 5 - Math.log(1 - rng.float()) / lambda; t < load_.run_s; t += -Math.log(1 - rng.float()) / lambda) // staff first
    actors.push({ role: 'visitor', arrive_s: Math.round(t * 10) / 10, agenda: [{ target: 'L00-counter' }, { level: 'L00', point: [5, 8], dwell_s: 10 }], depart: true });
  return runAll(createSim(load(raw('office-floor')), {
    run: { seed, dt_s: DT, duration_s: load_.run_s, walk_cell_m: 0.5, record_every_steps: 100_000, snapshot_every_s: load_.snapshot_every_s, snapshot_offset_s: 0 },
    scenario: { window: { start_s: 30600, end_s: 30600 + load_.run_s } },
    population: { actors },
  }));
}

/** Generated office day 07:00–19:00 on a plan with the office-floor P3 population (k_meas 1, k_user ⇒ P = 20). */
export function officeDay(name: string, seed: number): Sim {
  const f = raw(name);
  return runAll(createSim(load(f), {
    run: { seed, dt_s: DT, walk_cell_m: 0.25, record_every_steps: 5 },
    occupancy: { k_meas: { default: 1, peak: 1 }, k_user: f.meta.p3.k_user },
  }));
}
