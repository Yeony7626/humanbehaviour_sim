// P6 rework: design-question metrics (src/metrics/design.ts). Coding-agent tests, not a gate file. Hand calculations
// on fixtures/plans/two-levels-one-stair.json (stair s1, stops (12, 3) on both levels; door centres at y = 3).
import { describe, expect, it } from 'vitest';
import {
  amenityAccess, anchorsOf, coreAccess, crowding, designSpatial, distOf, elementDelays, locatedEncounters, resolveConfig,
  roomCategory, verticalUse, type EventRecord, type RunRecord,
} from '../src/index';
import { load, raw } from './fixtures';

const cfg = resolveConfig({ preset: 'office', run: { seed: 1, walk_cell_m: 0.25 } });
const V = 1.34, STAIR = 5.6 / 0.48;

/** two-levels-one-stair + two desks on L01 and a wc on L00 north of the lobby (door at (5, 6)). */
function plan() {
  const j = raw('two-levels-one-stair');
  j.rooms.push({ id: 'L00-wc', level: 'L00', tag: 'wc', polygon: [[0, 6], [10, 6], [10, 10], [0, 10]] });
  j.doors.push({ id: 'd-wc', level: 'L00', segment: [[4.5, 6], [5.5, 6]] });
  j.targets = [
    { id: 'desk-a', level: 'L01', point: [5, 3], room: 'L01-office', type: 'desk' },
    { id: 'desk-b', level: 'L01', point: [2, 3], room: 'L01-office', type: 'desk' },
  ];
  return load(j);
}

const record = (per_space: Record<string, number[]>, duration_s = 3600): RunRecord => ({
  record_version: '1.0', run_id: 'r', plan: { id: 'p', hash: 'h' }, config: { hash: 'c' }, seed: 1, build_hash: 'dev', engine: 'node',
  duration_s, steps: 0, headless: true, event_manager: 'v1', levels_in_run: [], population: { generated: 0, arrived: 0, departed: 0 },
  summary: { metrics: {}, per_role: {}, per_space: Object.fromEntries(Object.entries(per_space).map(([k, [mean, peak]]) => [k, { time_of_use_s: 0, mean_occupancy: mean, peak_occupancy: peak, copresence_mean: 0 }])) },
  warnings: [],
});

describe('design metrics', () => {
  it('design.anchors_by_tag_role', () => {
    expect(anchorsOf(plan()).map((a) => [a.id, a.kind])).toEqual([['desk-a', 'desk'], ['desk-b', 'desk']]);
    const res = anchorsOf(load(raw('residential-floor')));
    expect(res.length).toBe(6); // one per unit, at its door
    expect(res.every((a) => a.kind === 'unit-door')).toBe(true);
  });

  it('design.core_walk_time_from_route_length', () => {
    const p = plan(), c = coreAccess(p, cfg);
    const a = c.rows.find((r) => r.anchor === 'desk-a')!, b = c.rows.find((r) => r.anchor === 'desk-b')!;
    // (5, 3) → door (10, 3) → stop (12, 3): one straight line, 7 m; (2, 3): 10 m.
    expect(a.stair!.m).toBeCloseTo(7, 6);
    expect(a.stair!.s).toBeCloseTo(7 / V, 6);
    expect(b.core!.m).toBeCloseTo(10, 6);
    expect(a.lift).toBeNull();
    expect(a.core!.type).toBe('stair');
    // Plate L01 is 14 m long: half = 7 m; desk-a (7 m) does not cross it, desk-b (10 m) does.
    expect([a.crosses_plate, b.crosses_plate]).toEqual([false, true]);
    const lv = c.levels.find((l) => l.level === 'L01')!;
    expect(lv.core_s.mean).toBeCloseTo((7 + 10) / 2 / V, 6);
    expect(lv.crosses_plate_share).toBe(0.5);
  });

  it('design.amenity_walk_time_across_levels', () => {
    const p = plan(), [wc] = amenityAccess(p, cfg, designSpatial(p, cfg), ['wc']);
    expect(wc.tag).toBe('wc');
    const a = wc.rows.find((r) => r.anchor === 'desk-a')!.trip!;
    expect(a.levels).toBe(1);
    expect(a.via).toEqual(['s1']);
    // 7 m on L01, 5.6 m stair, then (12, 3) → doors (10, 3), (5, 6) → wc centroid (5, 8) ≈ 2 + 5.83 + 2 m on L00.
    expect(a.m).toBeGreaterThan(7 + 5.6 + 9.3);
    expect(a.m).toBeLessThan(7 + 5.6 + 10.3);
    expect(a.s).toBeCloseTo((a.m - 5.6) / V + STAIR, 6); // walk at the mean free speed, stair at stair.free_mps
    expect(wc.other_level_share).toBe(1);
    expect(wc.s.n).toBe(2);
  });

  it('design.delay_person_seconds_per_element', () => {
    const p = plan();
    const q = (queue: string, t_join: number, t_served: number, actor = 0): EventRecord => ({ kind: 'queue', queue, actor, t_join, t_served });
    const d = elementDelays(p, [q('d-L00-stair', 0, 2), q('d-L00-stair', 1, 3, 1), q('d-L00-stair', 2.5, 4, 2), q('s1', 5, 5.5), q('nope', 0, 9)]);
    expect(d.map((x) => x.id)).toEqual(['d-L00-stair', 's1']); // largest delay first; unknown ids dropped
    const door = d[0];
    expect(door.kind).toBe('door');
    expect(door.delay_ps).toBeCloseTo(5.5, 9);
    expect(door.waits).toBe(3);
    expect(door.max_queue).toBe(2);
    expect(door.max_queue_t).toBe(1); // at t = 2 one is served before the next joins at 2.5
    expect(door.at).toEqual([{ level: 'L00', point: [10, 3] }]);
    expect(d[1].kind).toBe('stair');
    expect(d[1].at.map((a) => a.level)).toEqual(['L00', 'L01']);
  });

  it('design.vertical_trips_stair_vs_lift', () => {
    const p = load(raw('office-floor'));
    const l0 = p.doors.find((x) => x.level === 'L00')!.id, l1 = p.doors.find((x) => x.level === 'L01')!.id;
    const x = (actor: number, door: string, t: number): EventRecord => ({ kind: 'door_crossing', door, actor, t, dir: 'ab' });
    const ev: EventRecord[] = [
      x(0, l0, 10), x(0, l1, 30), // stair trip (no boarding between)
      x(1, l0, 10), { kind: 'queue', queue: 'el1:L00', actor: 1, t_join: 15, t_served: 27 }, x(1, l1, 40), // lift trip, 12 s wait
      x(2, l1, 50), x(2, l1, 60), // same level: no trip
    ];
    const v = verticalUse(p, ev);
    expect([v.stair_trips, v.lift_trips, v.stair_share]).toEqual([1, 1, 0.5]);
    expect(v.lift_wait.mean).toBe(12);
  });

  it('design.located_encounters_and_categories', () => {
    const p = plan(), { grids } = designSpatial(p, cfg);
    const g = grids[1]; // L01
    const cell = (x: number, y: number) => Math.floor((y - g.y0) / g.cell) * g.nx + Math.floor((x - g.x0) / g.cell);
    const e = (kind: 'planned' | 'chance' | 'copresence' | 'candidate', c: number): EventRecord =>
      ({ kind: 'encounter', encounter: kind, a: 0, b: 1, t0: 0, t1: 1, cell: c, level: 'L01', posture_a: 'standing', posture_b: 'standing' });
    const ev = [e('chance', cell(5.1, 3.1)), e('chance', cell(5.1, 3.1)), e('copresence', cell(12.1, 3.1)), e('candidate', cell(5.1, 3.1))];
    const r = locatedEncounters(p, grids, ev, record({ 'L01-office': [2, 3], 'L00-lobby': [1, 2] }, 7200));
    expect(r.totals).toEqual({ planned: 0, chance: 2, copresence: 1 }); // candidates are not encounters
    expect(r.cells.length).toBe(2);
    const office = r.cells.find((c) => c.room === 'L01-office')!;
    expect([office.chance, office.category]).toEqual([2, 'workspace']);
    expect(office.x).toBeCloseTo(5.125, 9);
    expect(r.by_category.circulation.copresence).toBe(1); // the stair room is circulation
    expect(r.person_hours).toBeCloseTo((2 + 1) * 2, 9);
  });

  it('design.crowding_and_helpers', () => {
    const p = plan();
    const wc = crowding(p, record({ 'L00-wc': [0.2, 3] })).find((c) => c.room === 'L00-wc')!;
    expect(wc.ratio).toBeCloseTo(3 / wc.capacity, 9);
    expect(roomCategory('cafe-kitchen', false)).toBe('amenity');
    expect(roomCategory('open-plan', false)).toBe('workspace');
    expect(roomCategory('corridor', true)).toBe('circulation');
    const d = distOf([4, 1, 3, 2, 10, 5, 6, 7, 8, 9]);
    expect([d.mean, d.p90, d.max]).toEqual([5.5, 9, 10]);
  });
});
