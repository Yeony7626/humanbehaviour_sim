import { describe, expect, it } from 'vitest';
import { buildSpatial, staticMetrics } from '../src/index';
import { load, raw } from './fixtures';

const metrics = (name: string) => {
  const plan = load(raw(name));
  return staticMetrics(plan, buildSpatial(plan, { walk_cell_m: 0.25 }));
};

describe('P1 static metrics', () => {
  it('metrics.circulation_ratio_equals_hand_calc', () => {
    for (const name of ['office-floor', 'residential-floor'])
      expect(Math.abs(metrics(name).circulation_ratio - raw(name).meta.circulation_ratio), name).toBeLessThanOrEqual(1e-6);
  });

  it('metrics.residential_static_equals_hand_calc', () => {
    const want = raw('residential-floor').meta.residential_static.L01;
    const got = metrics('residential-floor').residential.find((r) => r.level === 'L01')!;
    const within1pct = (a: number | null, b: number) => a !== null && Math.abs(a - b) <= 0.01 * b;
    expect(got.units).toBe(want.units);
    expect(got.cores).toBe(want.cores);
    expect(within1pct(got.units_per_core, want.units_per_core)).toBe(true);
    expect(within1pct(got.corridor_length_per_unit_m, want.corridor_length_per_unit_m)).toBe(true);
    for (const [u, d] of Object.entries(want.unit_door_to_lift_m))
      expect(within1pct(got.unit_door_to_lift_m[u], d as number), `${u}: ${got.unit_door_to_lift_m[u]} vs ${d}`).toBe(true);
  });

  it('office static metrics are populated (desc)', () => {
    const m = metrics('office-floor');
    expect(m.area_schedule.L01['open-plan']).toBe(160);
    expect(m.desk_to_desk.pairs).toBe((11 * 10) / 2); // 8 + 3 desks on L01
    for (const [room, d] of Object.entries(m.room_to_core_m)) expect(d, room).not.toBeNull();
  });
});
