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

  // §13 (amended, owner 2026-10-20): every crossing is within ε + cell/2 of a door whose `rooms` pair is exactly
  // {room of the start cell, room of the end cell}; a door of any other room does not open the boundary. Read
  // literally, a move whose two cells lie in the same room has no joining door, so it may not cross any boundary.
  it('grid.walls_impassable_except_door_segments', () => {
    for (const name of [...ALL, 'doorframe-near-wall'])
      for (const cell of [0.25, 0.5]) {
        const plan = load(raw(name));
        for (const g of buildSpatial(plan, { walk_cell_m: cell }).grids) {
          const bounds = plan.rooms.filter((r) => r.level === g.level).flatMap((r) => r.polygon.map((p, i) => [p, r.polygon[(i + 1) % r.polygon.length]] as [P, P]));
          const levelDoors = plan.doors.filter((d) => d.level === g.level);
          const joining = (ra: string, rb: string) =>
            levelDoors.filter((d) => ra !== rb && [...d.rooms].sort().join('|') === [ra, rb].sort().join('|')).map((d) => d.segment as [P, P]);
          const tol = plan.epsilon_m + cell / 2;
          let moves = 0;
          for (let i = 0; i < g.nx * g.ny; i++)
            for (let d = 0; d < 8; d++) {
              if (!(g.nbr[i] & (1 << d))) continue;
              moves++;
              const j = i + DIRS[d][1] * g.nx + DIRS[d][0];
              const a = centre(g, i), b = centre(g, j);
              const ra = plan.rooms[g.room[i]].id, rb = plan.rooms[g.room[j]].id;
              const via = joining(ra, rb);
              for (const [c, e] of bounds) {
                const x = cross(a, b, c, e);
                if (x) expect(Math.min(Infinity, ...via.map(([p, q]) => distSeg(x, p, q))), `${name}@${cell} ${g.level} ${ra}→${rb} ${a}→${b} at ${x}`).toBeLessThanOrEqual(tol);
              }
            }
          expect(moves, `${name} ${g.level}`).toBeGreaterThan(0);
        }
      }

    // The case the old "nearest of all doors" rule let through: C's doorframe dC ends 0.03 m from the A–B wall,
    // which has no door. Hand calcs in fixtures/plans/doorframe-near-wall.json `meta.old_rule_leak`.
    const f = raw('doorframe-near-wall');
    const plan = load(f);
    for (const [d, rooms] of Object.entries(f.meta.door_rooms as Record<string, string[]>))
      expect([...plan.doors.find((x) => x.id === d)!.rooms].sort(), d).toEqual([...rooms].sort());
    const dC = plan.doors.find((x) => x.id === 'dC')!.segment as [P, P];
    const idx = (id: string) => plan.rooms.findIndex((r) => r.id === id);
    const [A, B, C] = ['A', 'B', 'C'].map(idx);
    for (const cell of [0.25, 0.5]) {
      const leak = f.meta.old_rule_leak[String(cell)];
      const tol = plan.epsilon_m + cell / 2;
      expect(tol).toBeCloseTo(leak.tol_m, 9);
      // Guard: the A→B move does cross the A–B wall next to dC's jamb, within tol, so the old rule admits it.
      const x = cross(leak.from, leak.to, [5, 0], [5, 4]);
      expect(x).toEqual(leak.crossing);
      expect(distSeg(x!, dC[0], dC[1])).toBeCloseTo(leak.dist_m, 5);
      expect(distSeg(x!, dC[0], dC[1])).toBeLessThanOrEqual(tol);

      const g = buildSpatial(plan, { walk_cell_m: cell }).grids[0];
      const i = cellOf(g, leak.from), j = cellOf(g, leak.to);
      expect([g.room[i], g.room[j], g.walkable[i], g.walkable[j]]).toEqual([A, B, 1, 1]);
      expect(g.nbr[i] & (1 << DIRS.findIndex(([dx, dy]) => dx === 1 && dy === 0)), `${cell}: A→B move next to dC`).toBe(0);
      // No move at all between A and B, or between B and C (B has no door to either); A still reaches C through dC.
      const pairs = new Set<string>();
      for (let k = 0; k < g.nx * g.ny; k++)
        for (let d = 0; d < 8; d++) if (g.nbr[k] & (1 << d)) pairs.add([g.room[k], g.room[k + DIRS[d][1] * g.nx + DIRS[d][0]]].sort().join('|'));
      expect(pairs.has([A, B].sort().join('|')), `${cell}: A–B move`).toBe(false);
      expect(pairs.has([B, C].sort().join('|')), `${cell}: B–C move`).toBe(false);
      expect(pairs.has([A, C].sort().join('|')), `${cell}: A–C move through dC`).toBe(true);
      const seen = reachable(g, roomCell(plan, g, 'A'));
      expect(g.room.some((r, k) => r === C && seen[k] === 1), `${cell}: A reaches C`).toBe(true);
      expect(g.room.some((r, k) => r === B && seen[k] === 1), `${cell}: A reaches B`).toBe(false);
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
