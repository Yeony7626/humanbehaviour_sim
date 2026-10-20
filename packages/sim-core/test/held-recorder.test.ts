// Coding-agent tests, not a gate file (owner decisions 2026-10-20, items 3 and 8): the held-in-a-crowd observer counts
// only Q.blocked stops, maps them to rooms through the walk grid, and is read-only (event log byte-identical); the egress
// route ends at an exit-stair door.
import { describe, expect, it } from 'vitest';
import { HeldRecorder, coreAccess, createSim, designSpatial, exitDoors, heldByRoom, resolveConfig, type Actor, type LevelMeta } from '../src/index';
import { Q } from '../src/movement/queue';
import { load, raw } from './fixtures';
import { DT } from './p4-scenarios';

/** corridor-pinch as in p4-scenarios pinchRun, not run to the end (the observer needs the steps). */
function pinchSim() {
  const f = raw('corridor-pinch');
  const actors = Array.from({ length: f.meta.actors as number }, (_, i) => ({
    arrive_s: i * 0.1,
    agenda: [{ level: 'L00', point: [5 + (i % 4), 1 + Math.floor(i / 4) % 9] as [number, number], dwell_s: 0 }, { level: 'L00', point: [11 + (i % 9), 1 + Math.floor(i / 9) % 9] as [number, number] }],
    depart: false,
  }));
  return createSim(load(f), { run: { seed: 1, dt_s: DT, duration_s: 150, walk_cell_m: f.meta.walk_cell_m }, parameters: { speed: { free_sd_mps: 0 } }, population: { actors } });
}

const LV: LevelMeta[] = [{ id: 'L0', origin_xy: [0, 0], cols: 40, rows: 20, cell_m: 0.25 }];
const actor = (id: number, state: number, q_kind: number, x: number, y: number) => ({ id, state, q_kind, x, y, level: 0 } as unknown as Actor);

describe('held in a crowd', () => {
  it('held.counts_only_blocked_stops_at_the_frame_interval', () => {
    const h = new HeldRecorder(LV, 3, 1800, 0.5);
    for (let k = 0; k < 4; k++) h.observe(k * 0.5, [actor(0, 3, Q.blocked, 1.1, 1.1), actor(1, 3, Q.door, 2, 2), actor(2, 2, Q.none, 3, 3)]);
    const r = h.result();
    expect(r.actor[0]).toBeCloseTo(2, 9);
    expect(r.actor[1]).toBe(0);
    expect(r.actor[2]).toBe(0);
    expect(r.levels[0].s[4 * 40 + 4]).toBeCloseTo(2, 9); // cell (4, 4) holds 1.1, 1.1 at 0.25 m
    expect(r.bins[0]).toBeCloseTo(2, 9);
  });

  it('held.maps_cells_to_rooms_and_is_read_only_on_a_real_run', () => {
    const bare = pinchSim();
    while (!bare.done) bare.step();
    const sim = pinchSim();
    const k = sim.config.run.record_every_steps;
    const h = new HeldRecorder(sim.levels, sim.max_actors, sim.config.run.duration_s!, k * sim.config.run.dt_s);
    while (!sim.done) { const n = sim.steps; sim.step(); if (n % k === 0) h.observe(sim.t, sim.actors); }
    expect(JSON.stringify(sim.events)).toBe(JSON.stringify(bare.events)); // byte-identical log
    const plan = load(raw('corridor-pinch')), sp = designSpatial(plan, sim.config);
    const run = heldByRoom(plan, sp.grids, h.result());
    expect(run.total_s).toBeGreaterThan(0); // 100 people through one pinch: someone is held by a full cell
    expect(run.rooms.reduce((s, r) => s + r.s, 0)).toBeCloseTo(run.total_s, 3);
    expect(run.rooms.every((r) => r.room === null || plan.rooms.some((x) => x.id === r.room))).toBe(true);
    expect(run.people).toBeGreaterThan(0);
  });
});

describe('egress to an exit stair', () => {
  it('egress.route_ends_at_an_exit_stair_door', () => {
    const plan = load(raw('arch540-b-open-benching')), cfg = resolveConfig({ preset: 'office', run: { seed: 1 } }), sp = designSpatial(plan, cfg);
    const doors = exitDoors(plan, sp, 'L02');
    const exitLinks = plan.vertical_links.filter((v) => v.type === 'stair' && v.exit).map((v) => v.id);
    expect(new Set(doors.map((d) => d.link))).toEqual(new Set(exitLinks));
    const core = coreAccess(plan, cfg, sp);
    const rows = core.rows.filter((r) => r.exit);
    expect(rows.length).toBe(core.rows.length);
    for (const r of rows.slice(0, 40)) {
      expect(exitLinks).toContain(r.exit!.ref);
      expect(doors.some((d) => d.door === r.exit!.door && d.link === r.exit!.ref)).toBe(true);
      expect(r.exit!.m).toBeGreaterThanOrEqual(Math.hypot(...doors.reduce((b, d) => {
        const v: [number, number] = [d.point[0] - r.point[0], d.point[1] - r.point[1]];
        return Math.hypot(...v) < Math.hypot(...b) ? v : b;
      }, [Infinity, Infinity] as [number, number])) - 1e-6); // never shorter than the straight line
    }
    expect(core.levels[0].exit_m!.n).toBe(core.rows.length);
  });
});
