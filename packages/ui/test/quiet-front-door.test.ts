// Quiet plan-first front door and day stories (owner 2026-11-03; coding-agent tests, not a gate file). A synthetic day
// on three rooms in a row — open plan a | café b | WC c — checks the room facts (visits, exact peak, typical stay,
// visits by hour, walk-throughs) and the rule-written story of one person, including the "back to desk" fold.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPlan, type EventRecord, type LevelMeta, type Plan } from '@behavior-sim/sim-core';
import { doorWaits, type FlowView } from '../src/app/flow/model';
import { calloutLines, doorGeom } from '../src/layers/movement';
import { peakOf, quietDay, stayLevels } from '../src/app/quiet/derive';
import { pencilNotes } from '../src/app/quiet/notes';
import { cameTo, dayStory, indexLog, type StoryCtx } from '../src/app/quiet/stories';

const box = (x0: number, x1: number): [number, number][] => [[x0, 0], [x1, 0], [x1, 10], [x0, 10]];
const room = (id: string, label: string, tag: string, x0: number, x1: number) => ({ id, level: 'L0', label, tag, polygon: box(x0, x1), area_m2: (x1 - x0) * 10, capacity: 10, access: 'public', is_circulation: false, bookable: false });
const plan = {
  levels: [{ id: 'L0', elevation_m: 0, kind: 'typical' }],
  rooms: [room('a', 'Open Plan (west)', 'open-plan', 0, 10), room('b', 'Coffee Bar', 'cafe-kitchen', 10, 20), room('c', "Proposed Women's Room", 'wc', 20, 25)],
  doors: [{ id: 'd1', level: 'L0', segment: [[10, 4], [10, 5]], rooms: ['a', 'b'] }, { id: 'd2', level: 'L0', segment: [[20, 4], [20, 5]], rooms: ['b', 'c'] }],
  targets: [{ id: 't1', level: 'L0', point: [2, 2], room: 'a', type: 'desk', assignment: 'assigned', heading_deg: 0 }],
  zones: [], obstacles: [], entrances: [], service_points: [], vertical_links: [], warnings: [],
} as unknown as Plan;
const levels: LevelMeta[] = [{ id: 'L0', origin_xy: [0, 0], cols: 100, rows: 40, cell_m: 0.25 }];
const cross = (actor: number, door: string, t: number, dir: 'ab' | 'ba'): EventRecord => ({ kind: 'door_crossing', door, actor, t, dir });
const events: EventRecord[] = [
  { kind: 'dwell', actor: 0, room: 'a', target: 't1', t0: 0, t1: 100, posture: 'sitting' },
  { kind: 'queue', queue: 'el-a1:L0', actor: 0, t_join: 50, t_served: 80 },
  cross(0, 'd1', 110, 'ab'), cross(0, 'd2', 120, 'ab'), // a → b → c: through b, no stop
  { kind: 'dwell', actor: 0, room: 'c', t0: 125, t1: 305, posture: 'standing' },
  { kind: 'event', event_id: 'wc-1', event_kind: 'wc', participants: [0], t0: 125, t1: 305, space: 'c' },
  { kind: 'encounter', encounter: 'chance', a: 0, b: 2, t0: 150, t1: 174, cell: 20 * 100 + 88, level: 'L0', posture_a: 'standing', posture_b: 'standing' },
  cross(0, 'd2', 310, 'ba'), cross(0, 'd1', 320, 'ba'), // c → b → a: through b again
  { kind: 'dwell', actor: 0, room: 'a', target: 't1', t0: 330, t1: 600, posture: 'sitting' },
  { kind: 'dwell', actor: 1, room: 'b', t0: 200, t1: 500, posture: 'sitting' },
  { kind: 'dwell', actor: 2, room: 'b', t0: 300, t1: 400, posture: 'sitting' },
  // Persons 1 and 2 meet in b: the planned encounter inside the meeting is folded into the meeting line.
  { kind: 'event', event_id: 'm-1', event_kind: 'meeting', participants: [1, 2], t0: 300, t1: 400, space: 'b' },
  { kind: 'encounter', encounter: 'planned', a: 1, b: 2, t0: 310, t1: 390, cell: 20 * 100 + 60, level: 'L0', posture_a: 'sitting', posture_b: 'sitting' },
];

describe('quiet front door', () => {
  it('quiet.room_facts_from_the_log', () => {
    const day = quietDay(plan, events, 25200, 1000);
    const b = day.rooms.get('b')!;
    expect(b).toMatchObject({ visits: 2, people: 2, peak: 2, peak_t: 300, typical_s: 200, through: 2 });
    expect(b.byHour[0]).toBe(2); // both stays start in the 07:00 hour
    expect(day.rooms.get('c')).toMatchObject({ visits: 1, typical_s: 180, through: 0 });
    expect(day.doors.get('d1')).toBe(2);
    expect([...day.passes.get('b')!.pairs]).toEqual([['a|c', 2]]); // both passes go between a and c
    // Pencil notes, 3 people on the floor: only the café qualifies (kind 2, ≥ 0.5 visits per person).
    expect(pencilNotes(plan, day, events, 'L0', 3)).toEqual([{ room: 'b', kind: 2, people: 2, text: 'busiest 7–8, at most 2 of 10 places', sub: '2 visits by 2 people' }]);
    // A stay ends at t and another starts at t: never both at once.
    expect(peakOf([{ t0: 0, t1: 10 }, { t0: 10, t1: 20 }]).peak).toBe(1);
    expect(peakOf([{ t0: 5, t1: 5 }])).toEqual({ peak: 1, peak_t: 5 }); // a zero-length stay still counts
    const lv = stayLevels(plan, day, 'L0');
    expect([...lv.values()].every((v) => v >= 1 && v <= 4)).toBe(true);
    expect(lv.get('c')).toBe(Math.min(...lv.values()));
  });

  it('quiet.day_story_rules_and_determinism', () => {
    const day = quietDay(plan, events, 25200, 1000);
    const ctx: StoryCtx = { plan, start_s: 25200, duration_s: 1000, levels, people: [{ id: 0, role: 'occupant' }, { id: 1 }, { id: 2 }], log: indexLog(events), throughBy: day.throughBy, walked: new Map([[0, { m: 42.4, first: 0, last: 600 }]]) };
    const s = dayStory(ctx, 0);
    expect(s.lines.map((l) => `${l.clock} ${l.text}${l.back ? ' →desk' : ''}`)).toEqual([
      '07:00 Arrives on the floor.',
      '07:00 Sits down at the desk in Open Plan (west).',
      '07:00 Waits 30 s for lift A1.',
      "07:02 Washroom (Women's WC), 3 min.",
      "07:02 Bumps into Person 2 in Women's WC, 24 s. →desk",
      '07:10 Leaves the floor.',
    ]);
    expect(s).toMatchObject({ desk: { target: 't1', room: 'a' }, visited: ['c'], through: [['b', 2]], walked_m: 42, trips: 1, waited_s: 30, chance: 1, planned: 0 });
    expect(dayStory(ctx, 0)).toEqual(s);
    expect(cameTo(ctx.log, 'b')).toEqual([1, 2]);
    const m = dayStory(ctx, 1);
    expect(m.lines.map((l) => l.text)).toEqual(['Meeting in Coffee Bar with 1 other, 5 min.']);
    expect(m.planned).toBe(1);
  });
});

// Movement callouts (owner 2026-11-03, on "D-14 · 1.17 m": "what the information is trying to communicate?"): the door by
// what it joins, people through in the view's unit, clear width and whether anyone waited (waits ≥ 1 s only).
describe('plain door callouts', () => {
  const arch = loadPlan(JSON.parse(readFileSync(new URL('../../../fixtures/plans/arch540-a-private-offices.json', import.meta.url), 'utf8'))) as Plan;
  const geo = doorGeom(arch), one = (n: number) => ({ n: 1, mean: n, sd: 0, ci: NaN, exact: false });
  const soFar = { window: 'clock', per: 'so far' } as FlowView, peak = { window: 'peak', per: 'hour' } as FlowView;

  it('callouts.say_what_the_door_joins_and_whether_anyone_waited', () => {
    const into = geo.get('L02-d-vest-s-s')!, between = geo.get('L02-d-wc-women-s')!;
    expect(calloutLines(into, soFar, one(182), one(159), undefined, { all: one(341), wait: { n: one(0), longest: 0 } }))
      .toEqual(['Door into Open Plan (east wing', 'south)', '341 people so far', '1.49 m clear · nobody had to wait']);
    expect(calloutLines(between, peak, one(25), one(24), undefined, { all: one(49), wait: { n: one(3), longest: 12.4 } }))
      .toEqual(["Door between Women's WC and", 'Coffee Bar', '49 people an hour', '0.84 m clear', '3 waited in that hour, longest 12 s']);
    // The ringed door: its headline tag is the count line.
    expect(calloutLines(into, soFar, one(1), one(1), undefined, undefined, 'busiest door · 341 people so far')[2]).toBe('busiest door · 341 people so far');
    const w = doorWaits([
      { kind: 'queue', queue: 'dX', actor: 1, t_join: 10, t_served: 10.5 }, // a door-token hold, not a wait
      { kind: 'queue', queue: 'dX', actor: 2, t_join: 20, t_served: 33 },
      { kind: 'queue', queue: 'dX', actor: 3, t_join: 120, t_served: 150 }, // after the window
    ], 0, 100);
    expect([...w]).toEqual([['dX', { n: 1, longest: 13 }]]);
  });
});
