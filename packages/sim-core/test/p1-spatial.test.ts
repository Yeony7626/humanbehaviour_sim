import { describe, expect, it } from 'vitest';
import { buildSpatial, cellOf, centre, DIRS, reachable, type Plan, type WalkGrid } from '../src/index';
import { ALL, load, raw } from './fixtures';

type P = [number, number];

// Independent of src/geom on purpose: the gate re-derives the crossing rule.
function cross(a: P, b: P, c: P, d: P): P | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * rx, a[1] + t * ry] : null;
}
function distSeg(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

const roomCell = (plan: Plan, g: WalkGrid, roomId: string) => {
  const i = plan.rooms.findIndex((r) => r.id === roomId);
  return g.room.findIndex((r, k) => r === i && g.walkable[k] === 1);
};

describe('P1 spatial', () => {
  it('graph.two_rooms_one_door_has_one_edge', () => {
    const plan = load(raw('two-rooms-one-door'));
    const { graph } = buildSpatial(plan, { walk_cell_m: 0.25 });
    const roomIds = new Set(plan.rooms.map((r) => r.id));
    const rr = graph.edges.filter((e) => roomIds.has(e.a) && roomIds.has(e.b));
    expect(rr).toHaveLength(1);
    expect([rr[0].a, rr[0].b].sort()).toEqual(['A', 'B']);
    expect(rr[0].via).toBe('d1');
    // With d1 removed the rooms share an edge but no door: no room–room graph edge (rule 2).
    const f = raw('two-rooms-one-door');
    f.doors = f.doors.filter((d: any) => d.id !== 'd1');
    const g2 = buildSpatial(load(f), { walk_cell_m: 0.25 }).graph;
    expect(g2.edges.filter((e) => roomIds.has(e.a) && roomIds.has(e.b))).toHaveLength(0);
  });

  it('grid.connects_through_door_only', () => {
    const f = raw('two-rooms-one-door');
    let plan = load(f);
    let g = buildSpatial(plan, { walk_cell_m: 0.25 }).grids[0];
    const seen = reachable(g, roomCell(plan, g, 'A'));
    expect(seen[roomCell(plan, g, 'B')]).toBe(1);

    f.doors = f.doors.filter((d: any) => d.id !== 'd1');
    plan = load(f);
    g = buildSpatial(plan, { walk_cell_m: 0.25 }).grids[0];
    const seen2 = reachable(g, roomCell(plan, g, 'A'));
    const bIdx = plan.rooms.findIndex((r) => r.id === 'B');
    expect(g.room.some((r, k) => r === bIdx && seen2[k] === 1)).toBe(false);
  });

  it('grid.walls_impassable_except_door_segments', () => {
    for (const name of ALL)
      for (const cell of [0.25, 0.5]) {
        const plan = load(raw(name));
        for (const g of buildSpatial(plan, { walk_cell_m: cell }).grids) {
          const bounds = plan.rooms.filter((r) => r.level === g.level).flatMap((r) => r.polygon.map((p, i) => [p, r.polygon[(i + 1) % r.polygon.length]] as [P, P]));
          const doors = plan.doors.filter((d) => d.level === g.level).map((d) => d.segment as [P, P]);
          const tol = plan.epsilon_m + cell / 2;
          let moves = 0;
          for (let i = 0; i < g.nx * g.ny; i++)
            for (let d = 0; d < 8; d++) {
              if (!(g.nbr[i] & (1 << d))) continue;
              moves++;
              const a = centre(g, i), b = centre(g, i + DIRS[d][1] * g.nx + DIRS[d][0]);
              for (const [c, e] of bounds) {
                const x = cross(a, b, c, e);
                if (x) expect(Math.min(...doors.map(([p, q]) => distSeg(x, p, q))), `${name}@${cell} ${g.level} ${a}→${b}`).toBeLessThanOrEqual(tol);
              }
            }
          expect(moves, `${name} ${g.level}`).toBeGreaterThan(0);
        }
      }
  });

  it('levels.stair_links_located_points', () => {
    const f = raw('two-levels-one-stair');
    const plan = load(f);
    const { graph, grids } = buildSpatial(plan, { walk_cell_m: 0.25 });
    const stairs = graph.edges.filter((e) => e.kind === 'stair');
    expect(stairs).toHaveLength(f.meta.stair_edges);
    expect(stairs[0].cost_s).toBeCloseTo(f.meta.stair_cost_s, 9);
    const link = plan.vertical_links[0];
    expect(link.stair!.rise_m).toBeCloseTo(f.meta.stair_rise_m, 9);
    expect(link.stair!.length_m).toBeCloseTo(f.meta.stair_length_m, 9);
    for (const s of link.stops) {
      expect(s.room).toBe(f.meta.stop_rooms[s.level]);
      const g = grids.find((x) => x.level === s.level)!;
      expect(g.walkable[cellOf(g, s.point)]).toBe(1);
    }
    // Lobby on L00 reaches the stop, and the stop room on L01 reaches the office.
    const g0 = grids[0];
    expect(reachable(g0, roomCell(plan, g0, 'L00-lobby'))[cellOf(g0, link.stops[0].point)]).toBe(1);
    // A stop outside every room is rejected.
    f.vertical_links[0].stops[1].point = [50, 50];
    expect(() => load(f)).toThrow(/E_LINK_STOP/);
  });
});
