import { describe, expect, it } from 'vitest';
import {
  createSim, createStreams, decodeFrame, generatePopulation, resolveConfig, stepsOf,
  type EventRecord, type PartialRunConfig, type Plan, type ScriptedActor, type Sim,
} from '../src/index';
import { load, raw } from './fixtures';

const DT = 0.1;
type P = [number, number];
function inPoly([x, y]: P, poly: P[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const roomAt = (plan: Plan, level: number, p: P) => plan.rooms.find((r) => r.level === plan.levels[level].id && inPoly(p, r.polygon as P[]));

// NECB 2015 Schedule A (office, weekday), hand-copied from brief §2b (T9) — independent of src/population/schedules.ts —
// with the spec §8 amendment (owner 2026-10-18): the noon dip is removed, hours 12 and 13 take the adjacent 0.9.
const NECB_A = [0, 0, 0, 0, 0, 0, 0, 0.1, 0.7, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.7, 0.3, 0.1, 0.1, 0.1, 0.1, 0];

/**
 * Spec §8 lunch rule: F_out(t) = P(start ≤ t < start + duration) under the §2.1 `lunch` distributions — start N(12:15, 25 min)
 * truncated to 11:30–13:30, duration N(28, 10 min) truncated to ± 2 sd = 8–48 min (the truncation is A; config default
 * `duration_clip_s`). Hand-derived by the test agent: Simpson integration over the start density (20 000 panels per piece,
 * split at the duration kinks; unchanged at 2 000 panels) and confirmed by a 4·10⁶-draw Monte Carlo (0.22398 / 0.23368 /
 * 0.00098); ∫ F_out dt = 28.000000 min = E[duration]. Values at the on-the-hour samples; every other hour is 0 (start ≥ 11:30,
 * end ≤ 14:18). Untruncated duration would give 0.2209 / 0.2368 / 0.00128 (≤ 0.011 persons different).
 */
const F_OUT: Record<number, number> = { 12: 0.224153403671, 13: 0.233573089484, 14: 0.000945928403 };
const LUNCH_P = 0.9, LUNCH_OUT_SHARE = 0.25; // spec §2.1 `lunch`: p = 0.90, out of building 0.25

/**
 * Office-floor population with exact integers: k_meas = 1, k_user 1.5 / 8⁄3 ⇒ P = ⌊160/20 × 1.5⌋ + ⌊60/20 × 8⁄3⌋ = 12 + 8 = 20,
 * so Σ N_r(h) = 20 × s_A(h) is an integer at every NECB-A fraction (the default k_meas 0.41 floors 3.28 → 3 and 1.23 → 1,
 * −11 % below the continuous formula — see the hand-over note).
 */
const office = (seed: number, window: [number, number], extra: Record<string, any> = {}): PartialRunConfig => ({
  preset: 'office',
  run: { seed, dt_s: DT, walk_cell_m: 0.25, record_every_steps: 100, ...extra.run },
  parameters: { speed: { free_sd_mps: 0 }, ...extra.parameters },
  scenario: { window: { start_s: window[0], end_s: window[1] }, ...extra.scenario },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: { 'L01-work': 1.5, 'L01-office': 8 / 3 }, ...extra.occupancy },
  ...(extra.population ? { population: extra.population } : {}),
});

const runAll = (plan: Plan, cfg: PartialRunConfig) => { const s = createSim(plan, cfg); while (!s.done) s.step(); return s; };

/**
 * Housing amendment 3 (owner 2026-10-27; spec §13 "Housing (R14 step 3)", "Gate-author amendments" 3): residential visitors
 * and couriers now join `actors` (ids after every legacy actor, §5), so the whole-list assertions of
 * arrivals.split_across_entrances_matches_share and population.residential_units_cov_rule read the anchor actors only.
 * Anchor actor (gate-author reading, A): `anchor` names an anchor room (unit, open-plan, cellular), no `host`, and no
 * population other than the anchor's own (`population` absent, "resident" or "occupant"). `events` stays [].
 * The step-3 generation reports W_NO_DESTINATION (a §9 destination tag the plan lacks) and W_TRIP_DROPPED are not arrival
 * warnings; they are left out of the warnings check (gate-author reading, A).
 */
const ANCHOR_TAGS = new Set(['unit', 'open-plan', 'cellular']);
const anchorActors = (plan: Plan, actors: ScriptedActor[]) => actors.filter((a: any) =>
  a.anchor !== undefined && a.host === undefined && (a.population === undefined || a.population === 'resident' || a.population === 'occupant')
  && ANCHOR_TAGS.has(plan.rooms.find((r) => r.id === a.anchor)?.tag as string));
const STEP3_GENERATION = /^W_(NO_DESTINATION|TRIP_DROPPED)/;

describe('P3 population', () => {
  it('arrivals.split_across_entrances_matches_share', () => {
    const plan = load(raw('residential-floor'));
    // population_surge 67 ⇒ P = Σ ⌊cap × 67⌋ = 201 + 134 + 134 + 67 + 268 + 201 = 1005 residents ≥ N = 1000 (spec §12); each draws an entrance.
    const check = (cfg: PartialRunConfig, shares: Record<string, number>) => {
      const config = resolveConfig(cfg);
      const { actors: all, warnings } = generatePopulation(plan, config, createStreams(config.run.seed));
      const actors = anchorActors(plan, all);
      expect(all.slice(0, actors.length), 'anchor actors come first (new actors take later ids, §5)').toEqual(actors);
      expect(actors.length).toBeGreaterThanOrEqual(1000);
      expect(actors.length).toBe(raw('residential-floor').meta.p3.population_surge_67);
      expect(warnings.filter((w) => !w.startsWith('W_TARGETS_SHARED') && !STEP3_GENERATION.test(w))).toEqual([]);
      const count: Record<string, number> = {};
      for (const a of actors) count[a.entrance!] = (count[a.entrance!] ?? 0) + 1;
      for (const [id, share] of Object.entries(shares)) {
        const expected = share * actors.length;
        expect(Math.abs((count[id] ?? 0) - expected), `${id}: ${count[id]} vs ${expected}`).toBeLessThanOrEqual(0.1 * expected);
      }
      expect(Object.keys(count).sort()).toEqual(Object.keys(shares).sort());
    };
    // Plan defaults (fixture meta: street 0.7 / parkade-elevator 0.3).
    check({ preset: 'residential', run: { seed: 11 }, scenario: { population_surge: 67 } }, { 'e-street': 0.7, 'e-parkade': 0.3 });
    // scenario.arrival_share overrides the plan (§2.4).
    check({ preset: 'residential', run: { seed: 11 }, scenario: { population_surge: 67, arrival_share: { 'e-street': 0.5, 'e-parkade': 0.5 } } }, { 'e-street': 0.5, 'e-parkade': 0.5 });
    expect(() => resolveConfig({ preset: 'residential', run: { seed: 1 }, scenario: { arrival_share: { 'e-street': 0.5, 'e-parkade': 0.6 } } }) && generatePopulation(plan, resolveConfig({ preset: 'residential', run: { seed: 1 }, scenario: { arrival_share: { 'e-street': 0.5, 'e-parkade': 0.6 } } }), createStreams(1))).toThrow(/sum/);
  });

  it('population.residential_units_cov_rule', () => {
    const f = raw('residential-floor'), plan = load(f);
    const config = resolveConfig({ preset: 'residential', run: { seed: 2 } });
    const { actors: all, events } = generatePopulation(plan, config, createStreams(2));
    const actors = anchorActors(plan, all);
    expect(all.slice(0, actors.length), 'anchor actors come first (new actors take later ids, §5)').toEqual(actors);
    const perUnit: Record<string, number> = {};
    for (const a of actors) perUnit[a.anchor!] = (perUnit[a.anchor!] ?? 0) + 1;
    expect(perUnit).toEqual(f.meta.unit_capacity); // u1 (2-bed) → 3, u4 (studio) → 1, u5 (3-bed) → 4, …
    expect(actors).toHaveLength(f.meta.p3.population);
    expect(perUnit.u1).toBe(3);
    expect(actors.every((a) => a.role === 'occupant' && a.access === 'invited')).toBe(true);
    expect(events).toEqual([]); // no meeting rooms in a residential plan
    // The residents reach their own units in a run (unit access `invited`, §1.4).
    const sim = runAll(plan, { preset: 'residential', run: { seed: 2, duration_s: 600, walk_cell_m: 0.25, record_every_steps: 50 }, parameters: { speed: { free_sd_mps: 0 } } });
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
    const home = sim.actors.filter((a) => a.state === 6 && plan.rooms[a.dwell_room].id === a.script.anchor);
    expect(home.length).toBeGreaterThanOrEqual(Math.round(0.7 * 15) - 1); // Schedule G: 0.7 present at 07:00 (±1 for the hour-8 drop in progress)
  });

  it('population.anchor_present_matches_formula', { timeout: 180_000 }, () => {
    const plan = load(raw('office-floor'));
    const anchors = plan.rooms.filter((r) => r.tag === 'open-plan' || r.tag === 'cellular');
    const kUser: Record<string, number> = { 'L01-work': 1.5, 'L01-office': 8 / 3 };
    // spec §8, k_meas = 1: P × s(h) × (1 − 0.90 × 0.25 × F_out(t)), sampled at t = h:00.
    const formula = (h: number) => anchors.reduce((s, r) => s + (r.area_m2 / 20) * NECB_A[h] * 1 * kUser[r.id], 0) * (1 - LUNCH_P * LUNCH_OUT_SHARE * (F_OUT[h] ?? 0));
    const meta = raw('office-floor').meta.p3;
    const sim = createSim(plan, office(21, [25200, 68400])); // 07:00–19:00
    expect(sim.actors.filter((a) => a.script.role === 'occupant')).toHaveLength(20);
    const leaving = (a: Sim['actors'][number]) => a.goal_i >= a.script.agenda.length || !!a.script.agenda[a.goal_i].exit;
    const present = () => sim.actors.filter((a) => a.script.role === 'occupant' && a.state !== 0 && !leaving(a)).length;
    const samples: [number, number, number][] = [];
    for (let h = 7; h <= 19; h++) {
      const target = stepsOf((h - 7) * 3600, DT);
      while (sim.steps <= target && !sim.done) sim.step();
      samples.push([h, present(), formula(h)]);
    }
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
    for (const [h, got, exp] of samples) expect(Math.abs(got - exp), `hour ${h}: present ${got} vs formula ${exp}`).toBeLessThanOrEqual(0.1 * exp + 1e-9);
    expect(samples.map((s) => Math.round(s[2] * 1e6) / 1e6)).toEqual(meta.present_07_to_19); // fixture hand calc
    expect(NECB_A).toEqual(meta.necb_a_weekday);
    expect(Object.entries(F_OUT).map(([h, f]) => [Number(h), f])).toEqual(meta.lunch_f_out_hours.map((h: number, i: number) => [h, meta.lunch_f_out[i]]));
    // Out-of-building lunchers depart and return through entrances (§8): arrivals > 20 over the day.
    expect(sim.runRecord().population.arrived).toBeGreaterThan(20);
  });

  it('population.transient_room_little_law', { timeout: 60_000 }, () => {
    const plan = load(raw('office-floor'));
    const sim = runAll(plan, office(8, [32400, 61200], { run: { record_every_steps: 200 } })); // 09:00–17:00, s_A = 0.9 all day (§8, noon dip removed)
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
    const wc = new Set(plan.rooms.filter((r) => r.tag === 'wc').map((r) => r.id));
    const visits = sim.events.filter((e): e is Extract<EventRecord, { kind: 'dwell' }> => e.kind === 'dwell' && wc.has(e.room));
    expect(visits.length).toBeGreaterThan(20);
    // Model-fixes gate-author amendment 3 (owner 2026-11-03; spec §13 P6 "Model fixes", §9.1 C5): W = the population's mean
    // use time, wc.women_share × 189.1 + (1 − wc.women_share) × 155 s (women's use 155 × 1.22, men's use 155, T17), instead of
    // dwell_per_visit.wc. women_share is stated-only (§2): unstated here, so the library value 0.5. Each visit is a men's-use
    // 155 s (as before) or a women's-use 189.1 s (± dt, §12 model-fix use times).
    const share = (sim.config.parameters as any).wc?.women_share ?? 0.5;
    const W = share * 189.1 + (1 - share) * 155;
    for (const v of visits) expect(Math.abs(v.t1 - v.t0 - 155) < 5e-7 || Math.abs(v.t1 - v.t0 - 189.1) <= DT + 1e-9, `wc visit ${v.t1 - v.t0} s: 155 or 189.1 s`).toBe(true);
    const lambda = visits.length / sim.config.run.duration_s!; // trips per second into wc rooms
    const rec = sim.runRecord();
    const N = [...wc].reduce((s, id) => s + rec.summary.per_space[id].mean_occupancy, 0);
    expect(Math.abs(N - lambda * W), `mean wc occupancy ${N} vs λW ${lambda * W}`).toBeLessThanOrEqual(0.2 * lambda * W);
    // Trip rate sanity: ≈ per_day.wc (2.8, spec §2.1) per 8 present hours per occupant ⇒ 2.8 × mean present × 8 h / 8 h; band
    // ± 50 % (§8 sanity band). Mean present over 09–17 (§8): 20 × 0.9 every hour (noon dip removed) minus the out-of-building
    // lunchers, 20 × 0.9 × p 0.90 × out 0.25 × ∫F_out dt (= E[duration] = 28 min, symmetric truncation) spread over 8 h.
    const perDayWc = 2.8;
    const meanPresent = 20 * (8 * 0.9) / 8 - (20 * 0.9 * LUNCH_P * LUNCH_OUT_SHARE * (28 / 60)) / 8; // ≈ 17.764
    expect(visits.length / (perDayWc * meanPresent)).toBeGreaterThan(0.5);
    expect(visits.length / (perDayWc * meanPresent)).toBeLessThan(1.5);
  });

  it('access.visitor_never_enters_private', () => {
    const plan = load(raw('office-floor'));
    const visitor: ScriptedActor = { role: 'visitor', arrive_s: 0, agenda: [{ target: 'L00-counter', dwell_s: 90 }, { target: 'L01-office-t0', posture: 'standing', dwell_s: 60 }] };
    const sim = createSim(plan, {
      run: { seed: 4, dt_s: DT, duration_s: 400, walk_cell_m: 0.25, record_every_steps: 1 },
      parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } },
      population: { actors: [visitor] },
    });
    // Event layer: a trip to an occupant-access room is infeasible for a public visitor (dropped), not routed.
    sim.step(50);
    const trip = sim.spawn({ kind: 'wc', participants: [0], space: { tag: 'wc' } });
    sim.step(2);
    expect(sim.manager.events.get(trip)!.state).toBe('dropped');
    while (!sim.done) sim.step();
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
    const grant = sim.events.find((e): e is Extract<EventRecord, { kind: 'dwell' }> => e.kind === 'dwell' && e.actor === 0 && e.room === 'L00-reception')!;
    expect(grant).toBeDefined();
    const privateTags = new Set(['occupant', 'staff']);
    let inOffice = 0;
    for (let i = 0; i < sim.log.count; i++) {
      const fr = decodeFrame(sim.log.frames, i, sim.max_actors), a = fr.actors[0];
      if (a.state === 0) continue;
      const room = roomAt(plan, a.level, [a.x, a.y]);
      if (!room) continue;
      if (fr.t_s < grant.t1 - 1e-9) expect(privateTags.has(room.access), `t=${fr.t_s} in ${room.id} (${room.access}) before the reception grant`).toBe(false);
      else expect(room.access === 'staff' || (room.access === 'occupant' && room.id !== 'L01-office'), `t=${fr.t_s} in ${room.id} after the grant`).toBe(false);
      if (room.id === 'L01-office') inOffice++;
    }
    expect(inOffice).toBeGreaterThan(500); // the invited visitor did reach the host's office and stood there 60 s
    expect(sim.actors[0].access).toBe(2); // invited
  });

  it('mobility.wheelchair_never_via_stair', () => {
    const plan = load(raw('office-floor'));
    const sim = runAll(plan, {
      run: { seed: 6, dt_s: DT, duration_s: 200, walk_cell_m: 0.25, record_every_steps: 1 },
      parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } },
      population: { actors: [
        { arrive_s: 0, impaired: true, agenda: [{ target: 'L01-work-t0', dwell_s: 10 }] },
        { arrive_s: 0, agenda: [{ target: 'L01-work-t1', dwell_s: 10 }] },
      ] },
    });
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
    const states = (id: number) => { const s = new Set<number>(); for (let i = 0; i < sim.log.count; i++) s.add(decodeFrame(sim.log.frames, i, sim.max_actors).actors[id].state); return s; };
    const wheelchair = states(0), control = states(1);
    expect(wheelchair.has(5)).toBe(false); // never on a stair
    expect(wheelchair.has(4)).toBe(true); // rode the elevator up and down
    expect(control.has(5)).toBe(true); // the unimpaired actor takes the (cheaper) stair — so the rule, not the plan, kept the wheelchair off it
    expect(sim.actors[0].goal_i).toBe(1); // reached the desk and departed
  });

  it('determinism.generated_population_resume_equals_continuous (P2 gate re-run on a generated run)', { timeout: 180_000 }, () => {
    const plan = load(raw('office-floor'));
    const cfg = office(9, [32400, 39600], { run: { record_every_steps: 5, snapshot_every_s: 600, snapshot_offset_s: 30 } }); // 09:00–11:00, meeting at a random time ≥ 09:00
    const a = runAll(plan, cfg);
    expect(a.manager.events.size).toBeGreaterThan(5); // trips and the planned meeting happened
    const b = createSim(plan, cfg);
    b.step(stepsOf(1800, DT));
    const kf = b.keyframe();
    b.step(stepsOf(900, DT));
    b.restore(kf);
    while (!b.done) b.step();
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes()))).toBe(0);
    expect(Buffer.compare(Buffer.from(JSON.stringify(a.events)), Buffer.from(JSON.stringify(b.events)))).toBe(0);
    expect(b.runRecord()).toEqual(a.runRecord());
    const c = runAll(plan, { ...cfg, run: { ...cfg.run, seed: 10 } });
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(c.log.bytes()))).not.toBe(0);
  });
});
