import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { canonicalJson, configHash, createSim, createStreams, generatePopulation, hashOf, officeDaySchedule, isBoundedOfficeEmployee, resolveConfig, STATE,
  type OfficeDayConfig, type PartialRunConfig } from '../src/index';
import { load, raw } from './fixtures';

const plan = load(raw('office-floor'));
const day: OfficeDayConfig = { work_s: [27000, 28800], lunch_s: [1800, 3600], arrival_window_s: [25200, 34200], rush_window_s: [28800, 30600], rush_share: .7 };
const config = (seed = 7, extra: PartialRunConfig = { run: { seed } }) => resolveConfig({ preset: 'office', ...extra,
  run: { ...extra.run, seed }, scenario: { headcount: 6, ...extra.scenario },
  parameters: { ...extra.parameters, office_day: day } });
const make = (c = config()) => generatePopulation(plan, c, createStreams(c.run.seed));
const offices = (p: ReturnType<typeof make>) => p.actors.map((a, id) => ({ a, id })).filter(({ a }) => a.role === 'occupant' && plan.rooms.some(r => r.id === a.anchor && ['open-plan', 'cellular'].includes(r.tag)));

describe('bounded office day (non-gate)', () => {
  it('validates every stated field and preserves absent configuration shape', () => {
    const legacy = resolveConfig({ run: { seed: 7 } });
    expect(legacy.parameters).not.toHaveProperty('office_day');
    expect(configHash(config())).not.toBe(configHash(legacy));
    for (const invalid of [null, {}, { ...day, work_s: [28800, 27000] }, { ...day, lunch_s: [0, 1800] },
      { ...day, work_s: [NaN, 28800] }, { ...day, lunch_s: [1800] }, { ...day, rush_share: 1.1 },
      { ...day, rush_window_s: [25200, 30600] }, { ...day, arrival_window_s: [25200, Infinity] }]) {
      expect(() => resolveConfig({ run: { seed: 7 }, parameters: { office_day: invalid as OfficeDayConfig } })).toThrow(/office_day/);
    }
    expect(resolveConfig({ run: { seed: 7 }, parameters: { office_day: { ...day, work_s: [27000, 27000] } } }).parameters.office_day?.work_s).toEqual([27000, 27000]);
  });
  it('has a deterministic majority rush with early and late tails, independent of the observation window', () => {
    const c = config(), counts = [0, 0, 0];
    for (let id = 0; id < 10000; id++) {
      const s = officeDaySchedule(c, id)!;
      expect(s.work_s).toBeGreaterThanOrEqual(27000); expect(s.work_s).toBeLessThanOrEqual(28800);
      expect(s.lunch_s).toBeGreaterThanOrEqual(1800); expect(s.lunch_s).toBeLessThanOrEqual(3600);
      expect(s.departure_clock_s - s.arrival_clock_s).toBeCloseTo(s.work_s + s.lunch_s, 8);
      counts[s.arrival_clock_s < 28800 ? 0 : s.arrival_clock_s < 30600 ? 1 : 2]++;
    }
    expect(counts[1]).toBeGreaterThan(6700); expect(counts[1]).toBeLessThan(7300);
    expect(counts[0]).toBeGreaterThan(1200); expect(counts[2]).toBeGreaterThan(1200);
    const short = config(7, { run: { seed: 7 }, scenario: { window: { start_s: 46800, end_s: 48600 } } });
    expect(officeDaySchedule(short, 0)).toEqual(officeDaySchedule(c, 0));
  });
  it('uses each full clock shift and the same actual lunch slot, never the old evening occupancy tail', () => {
    for (const seed of [1, 7, 31]) {
      const c = config(seed), p = make(c);
      for (const { a, id } of offices(p)) {
        const s = officeDaySchedule(c, id)!;
        expect(a.arrive_s).toBeCloseTo(s.arrival_clock_s - 25200, 8);
        expect(a.depart).toBe(true);
        expect(a.agenda.at(-1)?.until_s).toBeCloseTo(s.departure_clock_s - 25200, 8);
        const lunch = p.events.find(e => e.kind === 'lunch' && e.participants.includes(id));
        const outside = a.agenda.find(g => g.exit && g.lunch);
        expect(!!lunch || !!outside).toBe(true);
        if (lunch) { expect(lunch.duration_s).toBeCloseTo(s.lunch_s, 8); expect(lunch.t_start_s).toBeCloseTo(s.lunch_start_clock_s - 25200, 8); }
        if (outside) expect(outside.until_s).toBeCloseTo(s.lunch_end_clock_s - 25200, 8);
        for (const meeting of p.events.filter(e => e.kind === 'meeting' && e.participants.includes(id))) {
          expect(meeting.t_start_s + meeting.duration_s).toBeLessThanOrEqual(a.agenda.at(-1)!.until_s!);
          expect(meeting.t_start_s < s.lunch_end_clock_s - 25200 && s.lunch_start_clock_s - 25200 < meeting.t_start_s + meeting.duration_s).toBe(false);
        }
      }
      expect(canonicalJson(make(c))).toBe(canonicalJson(p));
    }
  });
  it('preserves the legacy generated office fixture when the block is absent', () => {
    const c = resolveConfig({ preset: 'office', run: { seed: 7 }, scenario: { headcount: 6 } });
    expect(hashOf(make(c))).toBe('9eb2d58c519d0cf68b45fe472738cf8adcf260096b12772023b597d3770df928');
    expect(c.parameters).not.toHaveProperty('office_day');
  });
  it('does not change residential generation or explicitly scripted schedules', () => {
    const residence = load(raw('residential-floor'));
    const base = resolveConfig({ preset: 'residential', run: { seed: 7 } });
    const bounded = resolveConfig({ ...base, parameters: { ...base.parameters, office_day: day } });
    expect(canonicalJson(generatePopulation(residence, bounded, createStreams(7)))).toBe(canonicalJson(generatePopulation(residence, base, createStreams(7))));
    const target = plan.targets.find(t => t.type === 'desk')!;
    const script = { role: 'occupant' as const, anchor: target.room, arrive_s: 0, agenda: [{ target: target.id, until_s: 120 }], depart: true };
    const run = (office_day?: OfficeDayConfig) => {
      const sim = createSim(plan, { run: { seed: 7, duration_s: 240, dt_s: .5 }, population: { actors: [script] }, parameters: { office_day, intermediate: { per_day: {} } } });
      while (!sim.done) sim.step();
      return sim;
    };
    const a = run(), b = run(day);
    expect(b.actors[0].script).toEqual(script);
    expect(canonicalJson(b.events)).toBe(canonicalJson(a.events));
  });
  it('uses an explicit outside fallback for a no-desk lunch and preserves the scheduled break', () => {
    const c = config(7, { run: { seed: 7 }, scenario: { headcount: 40 }, parameters: { lunch: { location: { desk: 1, 'cafe-kitchen': 0, out: 0 } } } });
    const p = make(c), perched = offices(p).filter(({ a }) => a.agenda.length && !a.agenda[0].target);
    expect(perched.length).toBeGreaterThan(0);
    for (const { a, id } of perched) {
      expect(a.agenda.some(g => g.exit && g.lunch)).toBe(true);
      expect(p.warnings.some(w => w.startsWith(`W_OFFICE_LUNCH_OUTSIDE actor/${id}:`))).toBe(true);
      const s = officeDaySchedule(c, id)!;
      expect(a.agenda[1].until_s! - a.agenda[0].until_s!).toBeCloseTo(s.lunch_s, 8);
    }
  });
  it('records a full office day with a real lunch and an early final exit after an early arrival', () => {
    let seed = 1;
    while (officeDaySchedule(config(seed), 0)!.arrival_clock_s > 25500) seed++;
    const c = config(seed, { run: { seed, dt_s: .5, record_every_steps: 60 }, scenario: { headcount: 2 },
      parameters: { lunch: { location: { desk: 1, 'cafe-kitchen': 0, out: 0 } }, meeting: { per_person_day: 0 } } });
    const sim = createSim(plan, c);
    while (!sim.done) sim.step();
    for (const a of sim.actors.filter(a => a.script.role === 'occupant')) {
      const s = officeDaySchedule(c, a.id)!;
      const lunch = sim.events.find(e => e.kind === 'event' && e.event_kind === 'lunch' && e.participants.includes(a.id) && !('dropped' in e));
      expect(lunch?.kind).toBe('event');
      if (lunch?.kind === 'event') expect(lunch.t1 - lunch.t0).toBeCloseTo(Math.round(s.lunch_s / sim.dt) * sim.dt, 5);
      const exits = sim.events.filter(e => e.kind === 'door_crossing' && e.actor === a.id && e.dir === 'ab' && e.door === a.entrance.door);
      expect(exits.length).toBeGreaterThan(0);
      const last = exits.at(-1)!;
      if (last.kind === 'door_crossing') {
        const finalClock = last.t + c.scenario.window.start_s;
        expect(finalClock).toBeGreaterThanOrEqual(s.departure_clock_s - sim.dt);
        expect(finalClock).toBeLessThan(s.departure_clock_s + 300);
        if (a.id === 0) expect(finalClock).toBeLessThan(16 * 3600 + 300);
      }
      expect(a.state).toBe(STATE.inactive);
    }
  });
  it('starts a clipped indoor lunch in the office without a fake arrival or restarting the full break', () => {
    const base = config(7), s = officeDaySchedule(base, 0)!;
    const start = s.lunch_start_clock_s + 600;
    const c = config(7, { run: { seed: 7, dt_s: .5, record_every_steps: 20 }, scenario: { headcount: 1, window: { start_s: start, end_s: s.lunch_end_clock_s + 60 } },
      parameters: { lunch: { location: { desk: 1, 'cafe-kitchen': 0, out: 0 } }, intermediate: { per_day: {} }, meeting: { per_person_day: 0 } } });
    const sim = createSim(plan, c);
    while (!sim.done) sim.step();
    const lunches = sim.events.filter(e => e.kind === 'event' && e.event_kind === 'lunch' && !('dropped' in e));
    expect(lunches).toHaveLength(1);
    const lunch = lunches[0];
    if (lunch.kind === 'event') {
      expect(lunch.t0).toBeLessThanOrEqual(1);
      expect(lunch.t1 - lunch.t0).toBeCloseTo(Math.round((s.lunch_s - 600) / .5) * .5, 5);
    }
    expect(sim.events.some(e => e.kind === 'door_crossing' && e.door === sim.actors[0].entrance.door)).toBe(false);
    expect(sim.actors[0].state).not.toBe(STATE.inactive); // Recording stopped before the person's departure.
  });
  it('keeps an already-outside luncher absent until return and records only the observed part', () => {
    const s = officeDaySchedule(config(7), 0)!, start = s.lunch_start_clock_s + 600;
    const c = config(7, { run: { seed: 7, dt_s: .5, record_every_steps: 20 }, scenario: { headcount: 1, window: { start_s: start, end_s: s.lunch_end_clock_s + 300 } },
      parameters: { lunch: { location: { desk: 0, 'cafe-kitchen': 0, out: 1 } }, intermediate: { per_day: {} }, meeting: { per_person_day: 0 } } });
    const sim = createSim(plan, c); sim.step(); expect(sim.actors[0].state).toBe(STATE.inactive);
    while (!sim.done) sim.step();
    const lunch = sim.events.find(e => e.kind === 'event' && e.event_kind === 'lunch' && !('dropped' in e));
    expect(lunch?.kind).toBe('event');
    if (lunch?.kind === 'event') { expect(lunch.space).toBe('outside'); expect(lunch.t0).toBe(0); expect(lunch.t1).toBeCloseTo(Math.round((s.lunch_s - 600) / .5) * .5, 5); }
  });
  it('gives generated reception staff the same bounded day and a real recorded lunch and final exit', () => {
    const profiles = resolveConfig({ run: { seed: 7 } }).profiles.map(p => ({ ...p, share: p.role === 'occupant' ? .8 : p.role === 'staff' ? .2 : 0 }));
    const c = config(7, { run: { seed: 7, dt_s: .5, record_every_steps: 60 }, scenario: { headcount: 4 }, profiles,
      parameters: { lunch: { location: { desk: 1, 'cafe-kitchen': 0, out: 0 } }, intermediate: { per_day: {} }, meeting: { per_person_day: 0 } } });
    const p = make(c), staff = p.actors.map((a, id) => ({ a, id })).filter(({ a }) => a.role === 'staff');
    expect(staff).toHaveLength(1);
    const { a, id } = staff[0], s = officeDaySchedule(c, id)!;
    expect(isBoundedOfficeEmployee(plan, c, a)).toBe(true);
    expect(a.anchor).toBeUndefined(); // Do not accidentally enable public/office intermediate trips for the post.
    expect(a.depart).toBe(true);
    expect(a.arrive_s).toBeCloseTo(s.arrival_clock_s - 25200, 8);
    expect(a.agenda.at(-1)?.until_s).toBeCloseTo(s.departure_clock_s - 25200, 8);
    const sim = createSim(plan, c); while (!sim.done) sim.step();
    const lunch = sim.events.find(e => e.kind === 'event' && e.event_kind === 'lunch' && e.participants.includes(id) && !('dropped' in e));
    expect(lunch?.kind).toBe('event');
    if (lunch?.kind === 'event') expect(lunch.t1 - lunch.t0).toBeCloseTo(Math.round(s.lunch_s / .5) * .5, 5);
    const exits = sim.events.filter(e => e.kind === 'door_crossing' && e.actor === id && e.door === sim.actors[id].entrance.door && e.dir === 'ab');
    const last = exits.at(-1); expect(last).toBeDefined();
    if (last?.kind === 'door_crossing') expect(last.t + 25200).toBeLessThan(s.departure_clock_s + 300);
    expect(sim.actors[id].state).toBe(STATE.inactive);
  });
  it('keeps actual appended public staff and non-office or scripted staff outside the bounded rule', () => {
    const mixed = load(JSON.parse(readFileSync(new URL('../../../fixtures/whole-building/mixed-small.json', import.meta.url), 'utf8')));
    const base = resolveConfig({ preset: 'mixed-use', run: { seed: 7 }, public: {} });
    const bounded = resolveConfig({ ...base, parameters: { ...base.parameters, office_day: day } });
    const a = generatePopulation(mixed, base, createStreams(7)), b = generatePopulation(mixed, bounded, createStreams(7));
    const publicStaff = (p: typeof a) => p.actors.filter(actor => actor.role === 'staff' && actor.anchor !== undefined);
    expect(publicStaff(a).length).toBeGreaterThan(0);
    expect(canonicalJson(publicStaff(b))).toBe(canonicalJson(publicStaff(a)));
    expect(publicStaff(b).every(actor => !isBoundedOfficeEmployee(mixed, bounded, actor))).toBe(true);
    const script = { role: 'staff' as const, arrive_s: 0, agenda: [{ target: plan.targets[0].id }], depart: false };
    expect(isBoundedOfficeEmployee(plan, resolveConfig({ ...bounded, population: { actors: [script] } }), script)).toBe(false);
    expect(isBoundedOfficeEmployee(load(raw('residential-floor')), bounded, script)).toBe(false);
  });
  it('starts reception staff already at their post without a fake arrival and records their final exit', () => {
    const profiles = resolveConfig({ run: { seed: 7 } }).profiles.map(p => ({ ...p, share: p.role === 'occupant' ? .8 : p.role === 'staff' ? .2 : 0 }));
    const s = officeDaySchedule(config(7), 4)!;
    const c = config(7, { run: { seed: 7, dt_s: .5 }, profiles,
      scenario: { headcount: 4, window: { start_s: s.departure_clock_s - 60, end_s: s.departure_clock_s + 300 } },
      parameters: { intermediate: { per_day: {} }, meeting: { per_person_day: 0 } } });
    const sim = createSim(plan, c); sim.step();
    const staff = sim.actors.find(a => a.script.role === 'staff')!;
    expect(staff.id).toBe(4);
    expect(staff.state).not.toBe(STATE.inactive);
    while (!sim.done) sim.step();
    const crossings = sim.events.filter(e => e.kind === 'door_crossing' && e.actor === staff.id && e.door === staff.entrance.door);
    expect(crossings).toHaveLength(1);
    expect(crossings[0]).toMatchObject({ dir: 'ab' });
    if (crossings[0].kind === 'door_crossing') expect(crossings[0].t).toBeGreaterThanOrEqual(60 - sim.dt);
    expect(staff.state).toBe(STATE.inactive);
  });
});
