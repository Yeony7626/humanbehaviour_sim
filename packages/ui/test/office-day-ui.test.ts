import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadPlan, officeDaySchedule, resolveConfig, type EventRecord, type Plan } from '@behavior-sim/sim-core';
import { dayStory, indexLog, modelNotes, roster, type StoryCtx } from '../src/app/quiet/stories';
import { officeWorkdayConfig } from '../src/app/workspace/settings';
import { appliedScenarioLines } from '../src/app/workspace/scenarioReceipt';
import { buildBrief } from '../src/app/persona/data';
import type { RunSession } from '../src/app/session';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'));
const plan = loadPlan(raw) as Plan;
const desk = plan.targets.find(target => target.type === 'desk')!;
function context(events: EventRecord[]): StoryCtx {
  return { plan, start_s: 25200, duration_s: 43200, levels: [], people: [{ id: 0, role: 'occupant' }],
    log: indexLog(events), walked: new Map([[0, { m: 10, first: 0, last: 36000 }]]), throughBy: new Map() };
}

it('shows recorded desk lunch once, rather than relabelling its dwell as desk work', () => {
  const ctx = context([
    { kind: 'dwell', actor: 0, room: desk.room, target: desk.id, t0: 10, t1: 18000, posture: 'sitting' },
    { kind: 'dwell', actor: 0, room: desk.room, target: desk.id, t0: 18000, t1: 20700, posture: 'sitting' },
    { kind: 'event', event_id: 'lunch-desk', event_kind: 'lunch', participants: [0], t0: 18000, t1: 20700, space: desk.room },
  ]);
  const story = dayStory(ctx, 0);
  const lunch = story.lines.filter(line => line.kind === 'lunch');
  expect(lunch).toHaveLength(1);
  expect(lunch[0]).toMatchObject({ t: 18000, clock: '12:00', room: desk.room });
  expect(lunch[0].text).toContain('45 min');
  expect(story.lines.some(line => line.kind === 'desk' && line.t === 18000)).toBe(false);
});

it('shows actual outside lunch without requiring an indoor dwell, and excludes dropped lunch', () => {
  const ctx = context([
    { kind: 'event', event_id: 'lunch-out', event_kind: 'lunch', participants: [0], t0: 18000, t1: 19800, space: 'outside' },
    { kind: 'event', event_id: 'lunch-dropped', event_kind: 'lunch', participants: [0], t0: 22000, t1: 23800, space: desk.room, dropped: 'no_space' },
  ]);
  const lunch = dayStory(ctx, 0).lines.filter(line => line.kind === 'lunch');
  expect(lunch).toHaveLength(1);
  expect(lunch[0].text).toContain('outside');
  expect(lunch[0].text).toContain('30 min');
});

it('does not add a contradictory back-at-desk row over lunch in the full persona brief', () => {
  const events: EventRecord[] = [
    { kind: 'dwell', actor: 0, room: desk.room, target: desk.id, t0: 10, t1: 18000, posture: 'sitting' },
    { kind: 'dwell', actor: 0, room: desk.room, target: desk.id, t0: 18000, t1: 20700, posture: 'sitting' },
    { kind: 'event', event_id: 'lunch-desk', event_kind: 'lunch', participants: [0], t0: 18000, t1: 20700, space: desk.room },
  ];
  const config = resolveConfig({ run: { seed: 1 }, population: { actors: [{ role: 'occupant', arrive_s: 0, agenda: [{ target: desk.id }] }] } });
  const brief = buildBrief({ plan, resolved: config, events, levels: [], series: [] } as unknown as RunSession);
  expect(brief.stories).toHaveLength(1);
  expect(brief.stories[0].lines.filter(line => line.t === 18000).map(line => line.kind)).toEqual(['lunch']);
});

it('opts generated offices into the owner schedule without mutating source settings', () => {
  const source = { preset: 'office' as const, run: { seed: 9 }, scenario: { occupancy_fraction: .5, weekday: 'fri' as const } };
  const applied = resolveConfig(officeWorkdayConfig(source, raw));
  expect(applied.parameters.office_day).toEqual({ work_s: [27000, 28800], lunch_s: [1800, 3600],
    arrival_window_s: [25200, 34200], rush_window_s: [28800, 30600], rush_share: .7 });
  expect(applied.scenario.occupancy_fraction).toBe(.5);
  expect(applied.scenario.weekday).toBe('fri');
  expect('parameters' in source).toBe(false);
  const receipt = appliedScenarioLines(applied, [9], 1).join('\n');
  for (const text of ['7.5–8 h', '30–60 min', '08:00–08:30', '70%', '07:00–09:30', 'assumption']) expect(receipt).toContain(text);
  expect(receipt).not.toContain('does not impose an eight-hour workday');
});

it('preserves explicit imported office rules and leaves non-office and scripted people unchanged', () => {
  const source = { run: { seed: 1 } };
  const residential = JSON.parse(readFileSync(new URL('../../../fixtures/plans/residential-floor.json', import.meta.url), 'utf8'));
  expect(officeWorkdayConfig(source, residential)).toBe(source);
  const scripted = { run: { seed: 1 }, population: { actors: [{ arrive_s: 0, agenda: [{ target: desk.id }] }] } };
  expect(officeWorkdayConfig(scripted, raw)).toBe(scripted);
  const explicit = { ...source, parameters: { office_day: { work_s: [27000, 27000] as [number, number], lunch_s: [1800, 1800] as [number, number],
    arrival_window_s: [25200, 34200] as [number, number], rush_window_s: [28800, 30600] as [number, number], rush_share: .9 } } };
  expect(officeWorkdayConfig(explicit, raw)).toBe(explicit);
});

it('does not present clipped observation boundaries as actual arrival or departure', () => {
  const ctx = context([]);
  ctx.start_s = 32400; ctx.duration_s = 3600;
  ctx.walked = new Map([[0, { m: 20, first: 0, last: 3600 }]]);
  ctx.people = [{ id: 0, role: 'occupant', officeDay: { arrival_clock_s: 28800, work_s: 27000, lunch_s: 1800,
    lunch_start_clock_s: 42300, lunch_end_clock_s: 44100, departure_clock_s: 57600, lunch_location_u: .1 } }] as StoryCtx['people'];
  const story = dayStory(ctx, 0);
  expect(story.lines[0].text).toContain('Already present');
  expect(story.lines.some(line => line.kind === 'leave')).toBe(false);
  expect(story.lines.at(-1)?.text).toContain('Departure not observed');
});

it('labels a recorded lunch remainder as partial, without replacing it by the planned full duration', () => {
  const ctx = context([{ kind: 'event', event_id: 'partial-lunch', event_kind: 'lunch', participants: [0], t0: 0, t1: 600, space: desk.room }]);
  ctx.start_s = 43200; ctx.duration_s = 3600;
  ctx.people = [{ id: 0, role: 'occupant', officeDay: { arrival_clock_s: 28800, work_s: 27000, lunch_s: 1800,
    lunch_start_clock_s: 42000, lunch_end_clock_s: 43800, departure_clock_s: 57600, lunch_location_u: .1 } }];
  const lunch = dayStory(ctx, 0).lines.find(line => line.kind === 'lunch')!;
  expect(lunch.text).toContain('10 min recorded');
  expect(lunch.text).toContain('partial interval');
  expect(lunch.text).not.toContain('30 min');
});

it('uses an actual final exit crossing even in the last minute, and never substitutes a lunch exit', () => {
  const entrance = plan.entrances.find(entry => entry.door)!;
  const ctx = context([
    { kind: 'door_crossing', actor: 0, door: entrance.door!, dir: 'ab', t: 18000 },
    { kind: 'door_crossing', actor: 0, door: entrance.door!, dir: 'ab', t: 32395 },
  ]);
  ctx.duration_s = 32400;
  ctx.walked = new Map([[0, { m: 20, first: 0, last: 32394 }]]);
  ctx.people = [{ id: 0, role: 'occupant', officeDay: { arrival_clock_s: 25200, work_s: 28800, lunch_s: 3590,
    lunch_start_clock_s: 39600, lunch_end_clock_s: 43190, departure_clock_s: 57590, lunch_location_u: .9 } }];
  const leave = dayStory(ctx, 0).lines.filter(line => line.kind === 'leave');
  expect(leave).toHaveLength(1);
  expect(leave[0].t).toBe(32395);
});

it('does not describe a bounded planned lunch outside the record as the old missing-lunch model gap', () => {
  const ctx = context([{ kind: 'dwell', actor: 0, room: desk.room, target: desk.id, t0: 10, t1: 1000, posture: 'sitting' }]);
  ctx.people = [{ id: 0, role: 'occupant', officeDay: { arrival_clock_s: 28800, work_s: 27000, lunch_s: 1800,
    lunch_start_clock_s: 42300, lunch_end_clock_s: 44100, departure_clock_s: 57600, lunch_location_u: .1 } }];
  const text = modelNotes(plan, ctx.people, ctx.log).flat().join(' ');
  expect(text).toContain('planned lunch');
  expect(text).toContain('observation window');
  expect(text).not.toContain('lunch is a known model gap');
});

it('does not turn an unconfirmed lift departure into either a confirmed exit or an observation-window-long day', () => {
  const ctx = context([]);
  ctx.walked = new Map([[0, { m: 30, first: 0, last: 32412 }]]);
  ctx.people = [{ id: 0, role: 'occupant', officeDay: { arrival_clock_s: 25200, work_s: 28800, lunch_s: 3590,
    lunch_start_clock_s: 39600, lunch_end_clock_s: 43190, departure_clock_s: 57590, lunch_location_u: .1 } }];
  const story = dayStory(ctx, 0);
  expect(story.lines.some(line => line.kind === 'leave')).toBe(false);
  expect(story.lines.at(-1)).toMatchObject({ t: 32412, clock: '16:00' });
  expect(story.lines.at(-1)?.text).toContain('Last observed');
});

it('reads outward direction from the stated door room order', () => {
  const entrance = plan.entrances.find(entry => entry.door)!;
  const ctx = context([{ kind: 'door_crossing', actor: 0, door: entrance.door!, dir: 'ba', t: 32412 }]);
  ctx.plan = structuredClone(plan);
  const door = ctx.plan.doors.find(door => door.id === entrance.door)!;
  door.rooms = ['outside', door.rooms.find(id => id !== 'outside')!];
  ctx.people = [{ id: 0, role: 'occupant', officeDay: { arrival_clock_s: 25200, work_s: 28800, lunch_s: 3590,
    lunch_start_clock_s: 39600, lunch_end_clock_s: 43190, departure_clock_s: 57590, lunch_location_u: .1 } }];
  expect(dayStory(ctx, 0).lines.find(line => line.kind === 'leave')?.t).toBe(32412);
});

it('uses the actual bounded schedule for generated office reception staff in roster, story and receipt', () => {
  const officeRaw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/arch540-a-private-offices.json', import.meta.url), 'utf8'));
  const officePlan = loadPlan(officeRaw) as Plan;
  const config = resolveConfig(officeWorkdayConfig({ preset: 'office', run: { seed: 1 }, occupancy: { k_meas: { default: 1, peak: 1 } } }, officeRaw));
  const people = roster(officePlan, config), staff = people.filter(person => person.role === 'staff');
  expect(staff.length).toBeGreaterThan(0);
  for (const person of staff) expect(person.officeDay).toEqual(officeDaySchedule(config, person.id));
  const person = staff[0], planned = person.officeDay!;
  const start = planned.lunch_start_clock_s - config.scenario.window.start_s;
  const end = planned.lunch_end_clock_s - config.scenario.window.start_s;
  const story = dayStory({ plan: officePlan, start_s: config.scenario.window.start_s, duration_s: 43200, levels: [], people,
    log: indexLog([{ kind: 'event', event_id: 'staff-lunch', event_kind: 'lunch', participants: [person.id], t0: start, t1: end, space: 'outside' }]),
    walked: new Map([[person.id, { m: 10, first: planned.arrival_clock_s - config.scenario.window.start_s, last: planned.departure_clock_s - config.scenario.window.start_s }]]), throughBy: new Map() }, person.id);
  expect(story.lines.filter(line => line.kind === 'lunch')).toHaveLength(1);
  expect(story.lines.find(line => line.kind === 'lunch')?.text).toContain('outside');
  expect(appliedScenarioLines(config, [1], 1).join('\n')).toContain('including reception staff');
  const scripted = resolveConfig({ ...config, population: { actors: [{ role: 'staff', arrive_s: 0, agenda: [{ target: desk.id }] }] } });
  expect(roster(plan, scripted)[0].officeDay).toBeUndefined();
});
