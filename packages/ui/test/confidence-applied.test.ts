// Non-gate regressions for confidence provenance under applied office-day and mobility settings.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadPlan, resolveConfig, type OfficeDayConfig, type Plan, type RunConfig } from '@behavior-sim/sim-core';
import { answerConfidence, DRIVERS, findingConfidence, metricConfidence, rowConfidence } from '../src/app/design/confidence';

const plan = loadPlan(JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'))) as Plan;
const cafe = plan.rooms.find(room => room.tag === 'cafe-kitchen')!.id;
const wc = plan.rooms.find(room => room.tag === 'wc')!.id;
const day: OfficeDayConfig = { work_s: [27000, 28800], lunch_s: [1800, 3600], arrival_window_s: [25200, 34200], rush_window_s: [28800, 30600], rush_share: .7 };
const legacy = resolveConfig({ preset: 'office', run: { seed: 7 } });
const bounded = (office_day = day) => resolveConfig({ ...legacy, parameters: { ...legacy.parameters, office_day } });
const cafeFinding = { id: `crowd-${cafe}`, rooms: [cafe] };
const driverOf = (config: RunConfig) => findingConfidence(cafeFinding, { plan, config }).drivers.find(driver => driver.id === 'bounded_office_day');

it('replaces legacy lunch provenance with actual default bounded work, lunch and arrival assumptions', () => {
  const confidence = findingConfidence(cafeFinding, { plan, config: bounded() });
  const driver = driverOf(bounded())!;
  expect(confidence.cls).toBe('assumption');
  expect(driver.kind).toBe('A');
  for (const text of ['7.5–8 h work', 'one reserved 30–60 min lunch', '07:00–09:30', '70% in 08:00–08:30', 'halfway through', 'arrival + work + lunch', 'observation window can clip', 'open-plan / cellular occupants and reception staff', 'excludes visitors, public-room staff and scripted actors']) expect(driver.what).toContain(text);
  expect(driver.source).toContain('applied run configuration');
  expect(driver.source).not.toContain('Tabak');
  for (const obsolete of ['lunch taken 90 %', '12:15', 'about 28 min']) expect(confidence.tip).not.toContain(obsolete);
  expect(confidence.drivers.filter(driver => driver.id === 'bounded_office_day')).toHaveLength(1);
  expect(confidence.drivers.some(driver => driver.id === 'lunch_timing')).toBe(false);
});

it('retains custom applied values through metrics, finding, row and answer recomposition', () => {
  const config = bounded({ work_s: [21600, 23400], lunch_s: [1200, 2400], arrival_window_s: [21600, 36000], rush_window_s: [25200, 27000], rush_share: .45 });
  const m = { plan, config };
  const confidences = [
    metricConfidence('held_total_ps', { config }),
    metricConfidence('utilisation_average', { config }),
    findingConfidence(cafeFinding, m),
    rowConfidence({ key: 'encounters_circulation_share', def: { kind: 'run', unit: '%' }, d: { clear: true, material: false } }, m),
    answerConfidence(m, 2, { rooms: [], found: 'A queue at the entrance' }, []),
    answerConfidence(m, 3, { rooms: [cafe], found: 'The busiest café is here' }, []),
    answerConfidence(m, 4, { rooms: [], found: 'People sit near others' }, []),
  ];
  for (const confidence of confidences) {
    expect(confidence?.cls).toBe('assumption');
    const driver = confidence!.drivers.find(driver => driver.id === 'bounded_office_day')!;
    for (const text of ['6–6.5 h work', '20–40 min lunch', '06:00–10:00', '45% in 07:00–07:30']) expect(driver.what).toContain(text);
    expect(confidence!.tip).not.toContain('lunch taken 90 %');
  }
  expect(confidences[3]!.drivers.some(driver => driver.id === 'band_pp')).toBe(true);
});

it('preserves legacy generated confidence and distinguishes explicitly supplied schedules', () => {
  const scripted = resolveConfig({ ...bounded(), population: { actors: [{ arrive_s: 0, agenda: [] }] } });
  expect(driverOf(legacy)).toBeUndefined();
  expect(driverOf(scripted)).toBeUndefined();
  expect(findingConfidence(cafeFinding, { plan, config: legacy }).drivers.find(driver => driver.id === 'lunch_timing')).toEqual({ id: 'lunch_timing', ...DRIVERS.lunch_timing });
  expect(metricConfidence('queue_delay_total_ps', { config: legacy })?.cls).toBe('sourced');
  const supplied = metricConfidence('queue_delay_total_ps', { config: scripted })!;
  expect(supplied.cls).toBe('assumption');
  expect(supplied.drivers.some(driver => driver.id === 'supplied_schedules')).toBe(true);
  expect(supplied.drivers.some(driver => driver.id === 'lunch_timing')).toBe(false);
  expect(metricConfidence('held_total_ps')!.drivers.find(driver => driver.id === 'lunch_timing')).toEqual({ id: 'lunch_timing', ...DRIVERS.lunch_timing });
  expect(metricConfidence('queue_delay_total_ps')!.drivers.find(driver => driver.id === 'door')).toEqual({ id: 'door', ...DRIVERS.door });
});

it('keeps geometry exact and model artefacts labelled even when bounded workdays are active', () => {
  const m = { plan, config: bounded() };
  for (const c of [metricConfidence('core_walk_mean_s', { config: m.config }), findingConfidence({ id: 'egress-over', rooms: [] }, m), answerConfidence(m, 1, { rooms: [], found: 'Exit distance' }, []), answerConfidence(m, 3, { rooms: [], found: 'Walk to amenities' }, [])]) {
    expect(c!.cls).toBe('geometry');
    expect(c!.drivers.some(driver => driver.id === 'bounded_office_day')).toBe(false);
  }
  const c = findingConfidence({ id: `held-${wc}`, rooms: [wc] }, m);
  expect(c.cls).toBe('artefact');
  expect(c.artefact).toContain('WC fallback point');
  expect(c.tip).not.toContain('lunch taken 90 %');
  expect(metricConfidence('encounters_per_ph', { config: m.config })?.cls).toBe('artefact');
});

it('discloses the actual mobility threshold, door rates and leaf precedence across confidence paths', () => {
  const config = resolveConfig({ ...legacy, profiles: legacy.profiles.map((profile, i) => ({ ...profile, mobility: { impaired_share: i === 0 ? .05 : 0 } })) });
  const m = { plan, config };
  for (const c of [metricConfidence('queue_delay_total_ps', { config }), findingConfidence({ id: `pinch-${plan.doors[0].id}`, rooms: [] }, m), rowConfidence({ key: 'queue_delay_total_ps', def: { kind: 'run', unit: 's' }, d: { clear: true } }, m), answerConfidence(m, 2, { rooms: [], found: 'A queue at the entrance' }, [])]) {
    const door = c!.drivers.find(driver => driver.id === 'door')!;
    expect(door.what).toContain('2 people / m / s for doors without a leaf');
    expect(door.what).toContain('at least one configured profile');
    expect(door.what).toContain('≥ 5%');
    expect(door.what).toContain('leaf in the path takes precedence at 2.2');
    expect(door.what).toContain('not measured doorway capacities');
  }
  const below = resolveConfig({ ...config, profiles: config.profiles.map(profile => ({ ...profile, mobility: { impaired_share: .049 } })) });
  expect(metricConfidence('queue_delay_total_ps', { config: below })!.drivers.find(driver => driver.id === 'door')!.what).toContain('2.25 people / m / s');
  const custom = resolveConfig({ ...config, parameters: { ...config.parameters, door: { ...config.parameters.door, rate_impaired: 1.7, rate_leaf_into_path: 1.9, ceiling: 1.8 } } });
  const text = metricConfidence('queue_delay_total_ps', { config: custom })!.drivers.find(driver => driver.id === 'door')!.what;
  expect(text).toContain('1.7 people / m / s');
  expect(text).toContain('leaf in the path takes precedence at 1.8');
  expect(text).toContain('configured ceiling 1.8');
});
