// Coding-agent tests for the Phase 6 behaviour build (decisions.md 2026-10-18 rows (1)–(4), hybrid, timing): not gate files.
import { describe, expect, it } from 'vitest';
import {
  anchorPopulation, createSim, createStreams, dayMultiplier, generatePopulation, resolveConfig, stepsOf,
  type EventRecord, type PartialRunConfig, type Sim,
} from '../src/index';
import { load, raw } from './fixtures';

const DT = 0.1;
const office = (seed: number, window: [number, number], extra: Record<string, any> = {}): PartialRunConfig => ({
  preset: 'office',
  run: { seed, dt_s: DT, walk_cell_m: 0.25, record_every_steps: 100, ...extra.run },
  parameters: { speed: { free_sd_mps: 0 }, ...extra.parameters },
  scenario: { window: { start_s: window[0], end_s: window[1] }, ...extra.scenario },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: { 'L01-work': 1.5, 'L01-office': 8 / 3 }, ...extra.occupancy },
});
const runAll = (s: Sim) => { while (!s.done) s.step(); return s; };
const evs = (s: Sim, kind: string) => s.events.filter((e): e is Extract<EventRecord, { kind: 'event' }> => e.kind === 'event' && e.event_kind === kind);

describe('behaviour build (P6 scope addition)', () => {
  const plan = load(raw('office-floor'));
  const day = runAll(createSim(plan, office(21, [25200, 68400])));

  it('hybrid_and_weekday_scale_office_k_meas', () => {
    const work = plan.rooms.find((r) => r.id === 'L01-work')!;
    const at = (scenario: Record<string, unknown>) => resolveConfig({ run: { seed: 1 }, scenario } as PartialRunConfig);
    expect(at({}).scenario).toMatchObject({ weekday: 'wed', hybrid: false });
    expect(dayMultiplier(at({}))).toBe(1);
    expect(dayMultiplier(at({ weekday: 'mon' }))).toBe(1.05);
    expect(dayMultiplier(at({ weekday: 'fri' }))).toBe(0.85);
    expect(dayMultiplier(at({ weekday: 'fri', day_type: 'saturday' }))).toBe(1);
    expect(dayMultiplier(at({ weekday: 'tue', hybrid: true }))).toBe(1.18);
    // P_d = ⌊A × ρ × k_meas × m_d⌋: 160 m² / 20 × 0.41 = 3.28 → 3; hybrid Tue 0.34 × 1.18 → 3.2096 → 3; hybrid Fri 0.34 × 0.63 → 1.71 → 1.
    expect(anchorPopulation(work, at({}))).toBe(3);
    expect(anchorPopulation(work, at({ hybrid: true, weekday: 'tue' }))).toBe(Math.floor(8 * 0.34 * 1.18 + 1e-9));
    expect(anchorPopulation(work, at({ hybrid: true, weekday: 'fri' }))).toBe(1);
  });

  it('desks_only_for_present_actors_never_shared', () => {
    const dwell = day.events.filter((e): e is Extract<EventRecord, { kind: 'dwell' }> => e.kind === 'dwell' && !!e.target && plan.targets.find((t) => t.id === e.target)!.type === 'desk' && day.actors[e.actor].script.role === 'occupant');
    for (const a of dwell) for (const b of dwell) if (a !== b && a.target === b.target && a.actor !== b.actor) expect(a.t1 <= b.t0 + 1e-9 || b.t1 <= a.t0 + 1e-9, `${a.target}: ${a.actor} [${a.t0}, ${a.t1}] vs ${b.actor} [${b.t0}, ${b.t1}]`).toBe(true);
    // 18 present at peak over 11 desks and no touchdown: 7 perched, each logged.
    expect(day.warnings.filter((w) => w.startsWith('W_NO_DESK')).length).toBeGreaterThanOrEqual(7);
  });

  it('lunch_and_visits_happen_and_switch_off', () => {
    expect(evs(day, 'lunch').length).toBeGreaterThan(5);
    expect(evs(day, 'visit').length).toBeGreaterThan(0);
    for (const v of evs(day, 'visit')) expect(v.participants).toHaveLength(2); // host + collected visitor
    const config = resolveConfig(office(21, [25200, 68400], { parameters: { lunch: { p: 0 }, intermediate: { per_day: {} } } }));
    const pop = generatePopulation(plan, config, createStreams(21));
    expect(pop.events.filter((e) => e.kind === 'lunch')).toEqual([]);
    expect(pop.actors.filter((a) => a.role === 'occupant').every((a) => a.agenda.filter((g) => g.exit).length === 0)).toBe(true);
  });

  it('per_day_empty_silences_cafe_urge', { timeout: 120_000 }, () => {
    const s = runAll(createSim(plan, office(5, [39600, 46800], { parameters: { intermediate: { per_day: {} }, lunch: { p: 0 } } })));
    expect(['wc', 'cafe-kitchen', 'print-aux', 'lunch'].map((k) => evs(s, k).length)).toEqual([0, 0, 0, 0]);
  });

  it('cafe_peaks_at_noon', () => {
    const cafe = plan.rooms.findIndex((r) => r.tag === 'cafe-kitchen');
    const inCafe = (t0: number, t1: number) => day.events.filter((e): e is Extract<EventRecord, { kind: 'dwell' }> => e.kind === 'dwell' && e.room === plan.rooms[cafe].id)
      .reduce((s, e) => s + Math.max(0, Math.min(e.t1, t1) - Math.max(e.t0, t0)), 0) / (t1 - t0);
    const noon = inCafe(5 * 3600, 6 * 3600), morning = inCafe(2 * 3600, 4 * 3600);
    expect(noon).toBeGreaterThan(2 * morning);
  });

  it('keyframe_resume_equals_continuous_across_lunch_and_visit', { timeout: 300_000 }, () => {
    const cfg = office(21, [25200, 68400]);
    const visit = evs(day, 'visit')[0];
    for (const at of [stepsOf(5 * 3600 + 1200, DT), stepsOf(Math.max(0, visit.t0 - 120), DT)]) {
      const b = createSim(plan, cfg);
      b.step(at);
      const kf = b.keyframe();
      b.step(stepsOf(1800, DT));
      b.restore(kf);
      runAll(b);
      expect(Buffer.compare(Buffer.from(day.log.bytes()), Buffer.from(b.log.bytes())), `restore at step ${at}`).toBe(0);
      expect(JSON.stringify(b.events) === JSON.stringify(day.events), `events after restore at step ${at}`).toBe(true);
      expect(b.runRecord()).toEqual(day.runRecord());
    }
  });
});
