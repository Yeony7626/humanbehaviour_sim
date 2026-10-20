// One upper (typical) floor plan on its own (owner requirement 2026-10-17; spec §1.3 rule 4, decisions 2026-10-16):
// core links with one stop are legal on a plan with no ground level, become the entrances, lift arrivals step out in
// car batches and leavers wait for a car. Not a §13 P4 gate line — a recorded change to contract 1 made during P4.
import { describe, expect, it } from 'vitest';
import { createSim, STATE } from '../src/index';
import { errors, load, raw } from './fixtures';
import { DT } from './p4-scenarios';

describe('P4 single typical floor', () => {
  it('loader.single_typical_floor_accepts_one_stop_links', () => {
    const f = raw('typical-floor-single'), p = load(f);
    expect(p.levels.map((l) => l.id)).toEqual(['L03']);
    const share = (link: string) => p.entrances.find((e) => e.vertical_link === link)!.arrival_share;
    for (const [link, s] of Object.entries(f.meta.promoted_shares)) expect(share(link)).toBeCloseTo(s as number, 12);
    expect(p.vertical_links.find((v) => v.id === 's1')!.stair!.length_m).toBeCloseTo(f.meta.stair_length_m, 12);
    expect(p.warnings.some((w) => w.startsWith('W_TYPICAL_FLOOR'))).toBe(true);
    // With a ground level the one-stop link is still an error (a ground plan has a street entrance, §1.2 stops rule).
    const g = raw('typical-floor-single');
    g.levels[0].kind = 'ground';
    expect(errors(g).map((e) => e.code)).toContain('E_LINK');
  });

  it('typical_floor.lift_rush_steps_out_in_car_batches', () => {
    // 40 people due at once by el1 ride up in cars of 13 (car_capacity), cars ≥ 11.3 s apart; each car's riders step out
    // as the landing cell (cap 5 per m²) frees, before the next car's.
    const sim = createSim(load(raw('typical-floor-single')), {
      run: { seed: 5, dt_s: DT, duration_s: 200, walk_cell_m: 0.25 },
      population: { actors: Array.from({ length: 40 }, (_, i) => ({ arrive_s: 0, entrance: 'auto-el1', agenda: [{ level: 'L03', point: [1 + (i % 14), 1 + Math.floor(i / 14) * 3] as [number, number] }], depart: false })) },
    });
    const out: number[] = [];
    let prev = sim.actors.map((a) => a.state);
    while (!sim.done) {
      const n = sim.steps;
      sim.step();
      for (const a of sim.actors) if (prev[a.id] === STATE.inactive && a.state !== STATE.inactive) out.push(n);
      prev = sim.actors.map((a) => a.state);
    }
    expect(out.length).toBe(40);
    // Group step-outs into cars: a gap ≥ the shortest headway starts a new car.
    const minHeadway = 25 * (1 - Math.sqrt(0.3)) - DT;
    const carsOut: number[][] = [];
    for (const n of out) { const last = carsOut[carsOut.length - 1]; if (last && (n - last[0]) * DT < minHeadway) last.push(n); else carsOut.push([n]); }
    expect(carsOut.map((c) => c.length)).toEqual([13, 13, 13, 1]); // 40 = 3 full cars + 1
    // Keyframe mid-rush (riders aboard, a car's places open): resume is byte-identical.
    const again = () => createSim(load(raw('typical-floor-single')), sim.config as never);
    const a = again(); while (!a.done) a.step();
    for (const at of [3, 31]) {
      const b = again(); b.step(Math.round(at / DT)); const kf = b.keyframe(); b.step(77); b.restore(kf); while (!b.done) b.step();
      expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes())), ).toBe(0);
      expect(JSON.stringify(b.events)).toBe(JSON.stringify(a.events));
    }
  });

  it('typical_floor.runs_alone_with_lift_batches', { timeout: 120_000 }, () => {
    const f = raw('typical-floor-single');
    const sim = createSim(load(f), {
      run: { seed: 3, dt_s: DT, walk_cell_m: 0.25, record_every_steps: 100 },
      occupancy: { k_meas: { default: 1, peak: 1 }, k_user: f.meta.p4.k_user },
    });
    const byLift = sim.actors.filter((a) => a.entrance.vertical_link?.startsWith('el'));
    expect(sim.actors.filter((a) => a.script.role === 'occupant').length).toBe(f.meta.p4.population);
    expect(byLift.length).toBeGreaterThan(0);
    const spawnSteps = new Map<string, number[]>(); // per lift: steps at which someone stepped out
    const entered = new Set<number>(); // actors seen stepping onto the floor at least once (any entrance)
    let prev = sim.actors.map((a) => a.state);
    while (!sim.done) {
      const n = sim.steps;
      sim.step();
      for (const a of sim.actors) if (prev[a.id] === STATE.inactive && a.state !== STATE.inactive) entered.add(a.id);
      for (const a of byLift) if (prev[a.id] === STATE.inactive && a.state !== STATE.inactive) {
        const k = a.entrance.vertical_link!;
        (spawnSteps.get(k) ?? spawnSteps.set(k, []).get(k)!).push(n);
      }
      prev = sim.actors.map((a) => a.state);
    }
    // Batches: arrivals by one lift come in groups at a single step, ≤ car capacity, groups ≥ the shortest headway apart.
    const minHeadway = 25 * (1 - Math.sqrt(3 * (2 * 0.55 - 1))); // 11.3 s (movement/elevator.ts)
    for (const [link, steps] of spawnSteps) {
      const groups = [...new Set(steps)];
      for (const g of groups) expect(steps.filter((s) => s === g).length, link).toBeLessThanOrEqual(13);
      for (let i = 1; i < groups.length; i++) expect((groups[i] - groups[i - 1]) * DT, link).toBeGreaterThanOrEqual(minHeadway - DT);
    }
    // Everyone who came reached the floor; nobody was stranded or jammed; lift leavers waited for a car.
    // "Came" = comes in that day (§8 presence): meta.p4.comes_in of the 16, independent of the lunch draws. Each of them
    // reached the floor, and nobody else did. `population.arrived` counts building entries: those first entries plus one
    // re-entry per out-of-building lunch (§8, the only mid-day exit goal on this plan) — see meta.p4.comes_in_note.
    const rr = sim.runRecord();
    const comesIn = sim.actors.filter((a) => a.script.agenda.length > 0).map((a) => a.id);
    expect(comesIn.length).toBe(f.meta.p4.comes_in);
    expect([...entered].sort((x, y) => x - y)).toEqual(comesIn);
    const reEntries = sim.actors.reduce((s, a) => s + a.script.agenda.filter((g) => g.exit).length, 0);
    expect(rr.population.arrived).toBe(entered.size + reEntries);
    expect(sim.warnings.filter((w) => /NO_ROUTE|GRIDLOCK/.test(w))).toEqual([]);
    expect(sim.events.some((e) => e.kind === 'dwell' && e.room === 'L03-work')).toBe(true);
    const liftLeaves = sim.events.filter((e) => e.kind === 'queue' && /^el[12]:L03$/.test(e.queue));
    expect(liftLeaves.length).toBeGreaterThan(0);
    // The stair entrance carries arrivals too (share 0.5), with no door on the plan to cross.
    expect(sim.actors.some((a) => a.entrance.vertical_link === 's1' && a.free_speed > 0)).toBe(true);
  });
});
