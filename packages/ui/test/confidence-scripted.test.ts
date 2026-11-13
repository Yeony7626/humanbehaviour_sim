// Non-gate regression: the real 100-person / 150-second UI stress scene bypasses population generation.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { SCENES } from '../src/app/scenes';
import { answerConfidence, findingConfidence, metricConfidence, rowConfidence } from '../src/app/design/confidence';

const scene = SCENES.find(scene => scene.id === 'pinch')!;
const config = resolveConfig(scene.config), plan = loadPlan(scene.plan) as Plan;
const m = { plan, config, held: [] };
const office = loadPlan(JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'))) as Plan;

it('describes the actual timed stress scenario across finding, metric, row and Answer without generated lunch or trips', () => {
  expect(config.population.actors).toHaveLength(100);
  expect(config.run.duration_s).toBe(150);
  expect(config.population.actors.every(actor => !actor.anchor)).toBe(true);
  const confidences = [
    findingConfidence({ id: `pinch-${plan.doors[0].id}`, rooms: [] }, m),
    findingConfidence({ id: `held-${plan.rooms[0].id}`, rooms: [plan.rooms[0].id] }, m),
    metricConfidence('queue_delay_total_ps', { config, models: [m] }),
    rowConfidence({ key: 'encounters_circulation_share', def: { kind: 'run', unit: '%' }, d: { clear: true, material: false } }, m),
    answerConfidence(m, 2, { rooms: [], found: 'A queue at the door' }, []),
    answerConfidence(m, 4, { rooms: [], found: 'People meet along the route' }, []),
  ];
  for (const c of confidences) {
    expect(c!.cls).toBe('assumption');
    expect(c!.drivers.find(driver => driver.id === 'supplied_schedules')!.what).toContain('100 explicitly supplied actor schedules; arrivals 0–9.9 s');
    expect(c!.tip).toContain('0 supplied planned events');
    expect(c!.tip).toContain('150 s observation window');
    for (const obsolete of ['lunch taken 90 %', '12:15', 'about 28 min', 'WC 2.8', 'café 3.8']) expect(c!.tip).not.toContain(obsolete);
    expect(c!.drivers.some(driver => ['lunch_timing', 'trips', 'dwell', 'meeting', 'occupancy', 'hot_desk', 'supplied_trip_rules', 'lift'].includes(driver.id))).toBe(false);
  }
  const physical = confidences[0]!;
  expect(physical.drivers.some(driver => driver.id === 'kladek')).toBe(true);
  expect(physical.drivers.some(driver => driver.id === 'door')).toBe(true);
  expect(physical.drivers.find(driver => driver.id === 'speed')!.what).toContain('1.34 ± 0 m/s');
  expect(physical.tip).not.toContain('1.34 ± 0.26');
});

it('preserves actual supplied events and speed overrides without attributing them to generated rules', () => {
  const timed = resolveConfig({ ...config, population: { actors: [{ arrive_s: 12, speed_mps: .9, agenda: [{ level: 'L00', point: [5, 1], dwell_s: 15 }] }], events: [{ kind: 'meeting', participants: [0], t_start_s: 30, duration_s: 45 }] } });
  const c = findingConfidence({ id: `pinch-${plan.doors[0].id}`, rooms: [] }, { plan, config: timed });
  expect(c.tip).toContain('1 explicitly supplied actor schedules; arrivals 12–12 s');
  expect(c.tip).toContain('1 supplied planned event (meeting)');
  expect(c.tip).toContain('1 of 1 actors have supplied speed overrides (0.9–0.9 m/s)');
  expect(c.tip).not.toContain('meetings: 60 min');
});

it('retains eligible runtime trip provenance without claiming those trips were generated or observed', () => {
  const anchor = office.rooms.find(room => room.tag === 'open-plan')!.id;
  const target = office.targets.find(target => target.room === anchor)!.id;
  const script = { arrive_s: 0, anchor, agenda: [{ target, until_s: 14400 }] };
  const eligible = resolveConfig({ run: { seed: 1 }, population: { actors: [script] } });
  const c = metricConfidence('held_total_ps', { config: eligible, models: [{ plan: office, held: [] }] })!;
  expect(c.drivers.some(driver => driver.id === 'supplied_trip_rules')).toBe(true);
  expect(c.tip).toContain('wc: 2.8 per 8 present hours');
  expect(c.tip).toContain('eligibility, not observed trips');
  const noTrips = resolveConfig({ ...eligible, population: { actors: [{ ...script, trips: false }] } });
  expect(metricConfidence('held_total_ps', { config: noTrips })!.drivers.some(driver => driver.id === 'supplied_trip_rules')).toBe(false);
  const noRates = resolveConfig({ ...eligible, parameters: { ...eligible.parameters, intermediate: { ...eligible.parameters.intermediate, per_day: {} } } });
  expect(metricConfidence('held_total_ps', { config: noRates })!.drivers.some(driver => driver.id === 'supplied_trip_rules')).toBe(false);
});

it('keeps geometry and artefact classes and leaves generated legacy schedules unchanged', () => {
  expect(metricConfidence('core_walk_mean_s', { config })!.cls).toBe('geometry');
  expect(answerConfidence(m, 1, { rooms: [], found: 'Exit distance' }, [])!.drivers.some(driver => driver.id === 'supplied_schedules')).toBe(false);
  expect(metricConfidence('encounters_per_ph', { config })!.cls).toBe('artefact');
  const generated = resolveConfig({ run: { seed: 1 } });
  const c = metricConfidence('queue_delay_total_ps', { config: generated })!;
  expect(c.cls).toBe('sourced');
  expect(c.tip).toContain('lunch taken 90 %');
  expect(c.drivers.some(driver => driver.id === 'supplied_schedules')).toBe(false);
});
