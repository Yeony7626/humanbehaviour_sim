// Coding-agent tests, not a gate file (owner decision 2026-10-20, walk-grid crossing rule, spec §7 rule 2): a move from
// room R1 to room R2 may cross a boundary only within eps + cell/2 of a door joining {R1, R2}, so a doorframe ending
// near a third room's wall does not leak into that room.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildGrid, cellOf, centre, DIRS, reachable, type Plan, type WalkGrid } from '../src/index';
import { distPointSeg, edges, segIntersect, type Seg } from '../src/geom';
import { load, raw } from './fixtures';

const CELLS = [0.25, 0.5];

/**
 * A (0–5 × 0–4) | B (5–10 × 0–2.1) and C (5–10 × 2.1–4). Door A–B on x = 5 ends at y = 2.05, 0.05 m short of C's wall;
 * C has no door at all. The street door on A's west wall is the entrance.
 */
const thirdRoomPlan = (): Plan => load({
  schema_version: '1.0', id: 'doorframe-near-third-room', source: { kind: 'fixture' }, units: 'm', frame: 'rhino-world-xy-zup',
  levels: [{ id: 'L00', elevation_m: 0, floor_to_floor_m: 3.5, kind: 'ground' }],
  rooms: [
    { id: 'A', level: 'L00', tag: 'lobby', polygon: [[0, 0], [5, 0], [5, 4], [0, 4]] },
    { id: 'B', level: 'L00', tag: 'meeting', polygon: [[5, 0], [10, 0], [10, 2.1], [5, 2.1]] },
    { id: 'C', level: 'L00', tag: 'meeting', polygon: [[5, 2.1], [10, 2.1], [10, 4], [5, 4]] },
  ],
  zones: [], targets: [], obstacles: [],
  doors: [
    { id: 'd0', level: 'L00', segment: [[0, 1.5], [0, 2.5]] },
    { id: 'dAB', level: 'L00', segment: [[5, 1.2], [5, 2.05]] },
  ],
  entrances: [{ id: 'e0', level: 'L00', door: 'd0', kind: 'street', arrival_share: 1 }],
  service_points: [], vertical_links: [],
});

const roomIdx = (plan: Plan, id: string) => plan.rooms.findIndex((r) => r.id === id);

/** Every legal move i → j as [i, j]. */
function moves(g: WalkGrid): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < g.nx * g.ny; i++)
    for (let d = 0; d < 8; d++) if (g.nbr[i] & (1 << d)) out.push([i, i + DIRS[d][1] * g.nx + DIRS[d][0]]);
  return out;
}

describe('walk-grid crossing rule (doors join the two rooms)', () => {
  for (const cell of CELLS)
    it(`crossing.doorframe_near_a_third_room_does_not_open_it @ ${cell} m`, () => {
      const plan = thirdRoomPlan(), g = buildGrid(plan, 'L00', cell);
      const A = roomIdx(plan, 'A'), B = roomIdx(plan, 'B'), C = roomIdx(plan, 'C');
      const ms = moves(g);
      expect(ms.some(([i, j]) => g.room[i] === A && g.room[j] === B)).toBe(true); // the A–B door still works
      expect(ms.filter(([i, j]) => g.room[i] === C !== (g.room[j] === C))).toEqual([]); // nothing crosses C's walls
      const seen = reachable(g, cellOf(g, [1, 2]));
      for (let i = 0; i < seen.length; i++) if (seen[i]) expect(g.room[i]).not.toBe(C);
      // The leak this guards against: a move A → C whose wall crossing lies within eps + cell/2 of the A–B door's end.
      const tol = plan.epsilon_m + cell / 2;
      const iy = Math.floor((2.1 - g.y0) / cell), ix = Math.floor((5 - g.x0) / cell);
      const s: Seg = [centre(g, iy * g.nx + ix - 1), centre(g, iy * g.nx + ix)];
      expect([g.room[iy * g.nx + ix - 1], g.room[iy * g.nx + ix]]).toEqual([A, C]);
      expect(distPointSeg(segIntersect(s, [[5, 0], [5, 4]])!, [[5, 1.2], [5, 2.05]])).toBeLessThanOrEqual(tol);
    });
});

describe('ARCH540: desks reach stair rooms only through stair doors', () => {
  const files = readdirSync(new URL('../../../fixtures/plans/', import.meta.url)).filter((f) => /^arch540-.*\.json$/.test(f)).map((f) => f.slice(0, -5));
  it('crossing.arch540_fixtures_present', () => expect(files.length).toBeGreaterThan(0));
  for (const name of files)
    for (const cell of CELLS)
      it(`crossing.arch540_stair_rooms_only_via_stair_doors ${name} @ ${cell} m`, () => {
        const plan = load(raw(name));
        for (const level of plan.levels) {
          const stairRooms = new Set(plan.vertical_links.filter((v) => v.type === 'stair').flatMap((v) => v.stops.filter((s) => s.level === level.id).map((s) => roomIdx(plan, s.room))));
          if (!stairRooms.size) continue;
          const desks = plan.targets.filter((t) => t.level === level.id && t.type === 'desk');
          if (!desks.length) continue;
          const g = buildGrid(plan, level.id, cell), tol = plan.epsilon_m + cell / 2;
          const stairIds = new Set([...stairRooms].map((i) => plan.rooms[i].id));
          const stairDoors = plan.doors.filter((d) => d.level === level.id && d.rooms.some((r) => stairIds.has(r))).map((d) => d.segment);
          const boundary = plan.rooms.filter((r) => r.level === level.id).flatMap((r) => edges(r.polygon));
          const viaStairDoor = (s: Seg) => boundary.some((e) => { const p = segIntersect(s, e); return !!p && stairDoors.some((d) => distPointSeg(p, d) <= tol); });
          // Multi-source BFS from every desk with every move that crosses a boundary near a stair door removed.
          const seen = new Uint8Array(g.nx * g.ny), q: number[] = [];
          for (const t of desks) { const c = cellOf(g, t.point); if (c >= 0 && !seen[c]) { seen[c] = 1; q.push(c); } }
          expect(q.length).toBeGreaterThan(0);
          const full = new Uint8Array(seen);
          while (q.length) {
            const i = q.pop()!;
            for (let d = 0; d < 8; d++) {
              if (!(g.nbr[i] & (1 << d))) continue;
              const j = i + DIRS[d][1] * g.nx + DIRS[d][0];
              if (seen[j] || viaStairDoor([centre(g, i), centre(g, j)])) continue;
              seen[j] = 1; q.push(j);
            }
          }
          const leaked = [...seen.keys()].filter((i) => seen[i] && stairRooms.has(g.room[i]));
          expect(leaked.map((i) => `${plan.rooms[g.room[i]].id} @ ${centre(g, i).map((v) => v.toFixed(2))}`)).toEqual([]);
          // Not vacuous: with the stair doors open, every stair room on the level is reached from the desks.
          const open = new Uint8Array(full.length);
          for (let i = 0; i < full.length; i++) if (full[i]) { const r = reachable(g, i); for (let k = 0; k < r.length; k++) open[k] |= r[k]; break; }
          for (const r of stairRooms) expect([...open.keys()].some((i) => open[i] && g.room[i] === r)).toBe(true);
        }
      });
});
