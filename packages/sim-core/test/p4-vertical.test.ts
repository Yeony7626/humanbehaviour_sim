// Phase 4 gate — vertical: stair speed along slope, stair LOS factor, stair density cap and admission, elevator wait (spec §13 P4, §12).
import { describe, expect, it } from 'vitest';
import { createSim, decodeFrame } from '../src/index';
import { load, raw } from './fixtures';
import { DT, elevatorRun, runAll, stairRun } from './p4-scenarios';

const STAIR_AREA = 5.6 * 1.2; // two-levels-one-stair: length along slope (1.6 × rise 3.5) × width (meta)

describe('P4 vertical', () => {
  it('stair.speed_along_slope', () => {
    // Single actor, stair sd 0: along-slope speed 0.48 m/s (S7) ± 10 %; time on the stair = 5.6 / 0.48 = 11.67 s.
    const sim = stairRun(1);
    let steps = 0, speed = 0;
    for (let k = 0; k < sim.log.count; k++) { const a = decodeFrame(sim.log.frames, k, sim.max_actors).actors[0]; if (a.state === 5) { steps++; speed = a.speed; } }
    const measured = 5.6 / (steps * DT);
    expect(Math.abs(measured - 0.48) / 0.48).toBeLessThanOrEqual(0.1);
    expect(Math.abs(steps * DT - 5.6 / 0.48)).toBeLessThanOrEqual(DT);
    expect(speed).toBeCloseTo(0.48, 6); // frames are Float32
  });

  const crowd = stairRun(80);
  const frames = Array.from({ length: crowd.log.count }, (_, k) => decodeFrame(crowd.log.frames, k, crowd.max_actors).actors);
  const onStair = frames.map((f) => f.filter((a) => a.state === 5).length);

  it('stair.density_never_exceeds_3_4', () => {
    const max = Math.max(...onStair);
    expect(max).toBe(Math.floor(2.0 * STAIR_AREA)); // admission binds at density.stair_admit 2.0: 13 on the link
    expect(max / STAIR_AREA).toBeLessThanOrEqual(3.4);
    expect(crowd.events.some((e) => e.kind === 'queue' && e.queue === 's1')).toBe(true); // actors waited at the stair foot
  });

  it('stair.overloaded_flow_holds_at_peak', () => {
    // §13 P4 (owner change 2026-10-17, stair admission at the flow peak). 80 climbers: once the stair is full,
    // it passes ≈ the peak flow ρ × 0.48 × 0.75 × w = 2 × 0.48 × 0.75 × 1.2 = 0.86 P/s ± 10 % (band E at ρ ≈ 2), instead
    // of collapsing in band F (admission at 3.4: 0.071 m/s, ≈ 0.27 P/s).
    const exits: number[] = [];
    for (let k = 1; k < frames.length; k++) frames[k].forEach((a, id) => { if (frames[k - 1][id].state === 5 && a.state !== 5) exits.push(k); });
    const full = onStair.findIndex((n) => n === Math.floor(2.0 * STAIR_AREA));
    const lastIn = onStair.reduce((last, _, k) => (k && frames[k].some((a, id) => a.state === 5 && frames[k - 1][id].state !== 5) ? k : last), 0);
    const inside = exits.filter((k) => k > full && k <= lastIn); // exits while the foot queue keeps the stair full
    const flow = (inside.length - 1) / ((inside[inside.length - 1] - inside[0]) * DT);
    expect(exits.length, 'every climber got up').toBe(80);
    expect(inside.length).toBeGreaterThan(40);
    expect(Math.abs(flow - 0.864) / 0.864, `flow ${flow} P/s`).toBeLessThanOrEqual(0.1);
  });

  it('stair.los_factor_applied', () => {
    // Speed on the stair in frame k is set from the others on the link in frame k − 1 (§5). LOS E = 0.5–0.7 m²/p (S6)
    // ⇒ factor 0.75 ⇒ 0.75 × 0.48 = 0.36 m/s ± 10 %.
    const inE: number[] = [];
    for (let k = 1; k < frames.length; k++)
      frames[k].forEach((a, id) => {
        if (a.state !== 5) return;
        const others = onStair[k - 1] - (frames[k - 1][id].state === 5 ? 1 : 0);
        const m2pp = STAIR_AREA / others;
        if (others > 0 && m2pp >= 0.5 && m2pp < 0.7) inE.push(a.speed);
      });
    expect(inE.length).toBeGreaterThan(20);
    const mean = inE.reduce((s, v) => s + v, 0) / inE.length;
    expect(Math.abs(mean - 0.75 * 0.48) / (0.75 * 0.48)).toBeLessThanOrEqual(0.1);
  });

  it('elevator.mean_wait_fraction_of_interval', { timeout: 120_000 }, () => {
    // 1000 wheelchair riders, Poisson 1 per 10 s (below 1 car × 13 / 25 s), up and down: 2000 measured waits.
    const sim = elevatorRun(1000, 0.1);
    const waits = sim.events.filter((e) => e.kind === 'queue' && /^el[12]:/.test(e.queue)).map((e) => (e as { t_served: number; t_join: number }).t_served - (e as { t_join: number }).t_join);
    expect(waits.length).toBe(2000);
    const interval = 25; // office-floor el1 interval_s; singleton fixture measures the per-car headway model.
    const frac = waits.reduce((s, w) => s + w, 0) / waits.length / interval;
    expect(frac).toBeGreaterThanOrEqual(0.5); // spec §12: 0.55 × interval ± 0.05 × interval
    expect(frac).toBeLessThanOrEqual(0.6);
    expect(Math.abs(frac - 0.55), `frac ${frac}`).toBeLessThanOrEqual(0.025); // ≈ 3 SE (0.008 each): pins the headway spread; fixed headway gives ≈ 0.51 (G2)
    expect(Math.max(...waits)).toBeLessThanOrEqual(interval * 1.55 + DT); // no rider missed a car: below capacity, wait ≤ the longest headway
  });

  it('stair.per_actor_speed_draw_and_impaired_climb', () => {
    // Carry-over: stair.free_sd_mps and speed.impaired_stair_mps are read. 40 climbers with default sd: speeds vary around 0.48;
    // an impaired climber with impaired_always_lift off climbs at 0.33 (z = 0 for a scripted speed).
    const plan = load(raw('two-levels-one-stair'));
    const sim = runAll(createSim(plan, {
      run: { seed: 7, dt_s: DT, duration_s: 40, walk_cell_m: 0.25 },
      population: { actors: Array.from({ length: 40 }, (_, i) => ({ arrive_s: i * 0.1, agenda: [{ level: 'L01', point: [5, 3] as [number, number] }] })) },
    }));
    const v = sim.actors.filter((a) => a.free_speed > 0).map((a) => a.stair_speed); // drawn at spawn
    expect(v.length).toBe(40);
    const mean = v.reduce((s, x) => s + x, 0) / v.length, sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1));
    expect(Math.abs(mean - 0.48)).toBeLessThan(0.08);
    expect(sd).toBeGreaterThan(0.08); expect(sd).toBeLessThan(0.25);
    const imp = runAll(createSim(plan, {
      run: { seed: 7, dt_s: DT, duration_s: 5, walk_cell_m: 0.25 },
      parameters: { vertical: { stair_share: { impaired_always_lift: false } } },
      population: { actors: [{ arrive_s: 0, speed_mps: 1.0, impaired: true, agenda: [{ level: 'L01', point: [5, 3] }] }] },
    }));
    expect(imp.actors[0].stair_speed).toBeCloseTo(0.33, 12);
  });
});
