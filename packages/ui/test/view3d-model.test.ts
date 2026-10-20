// 3D view model (P6 scope addition, not a §13 gate): walls once per shared edge, door openings cut, heights by keyword,
// cores at floor-to-floor, and a 67 × 67 m plate with 300 desks builds fast into a fixed number of draw calls.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { buildLevelModel, CEILING_M, obstacleHeight, subtractIntervals, unionIntervals, wallSegments } from '../src/view3d/model';
import { buildLevelMeshes } from '../src/view3d/geometry';

const fx = (name: string) => fileURLToPath(new URL(`../../../fixtures/plans/${name}`, import.meta.url));
const load = (raw: unknown): Plan => { const p = loadPlan(raw); if (Array.isArray(p)) throw new Error(JSON.stringify(p)); return p as Plan; };
const len = (w: { a: number[]; b: number[] }) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);

const twoRooms = {
  schema_version: '1.0', id: 't', units: 'm', frame: 'rhino-world-xy-zup', epsilon_m: 0.01,
  levels: [{ id: 'L0', elevation_m: 0, floor_to_floor_m: 4, kind: 'ground' }],
  rooms: [
    { id: 'a', level: 'L0', tag: 'open-plan', polygon: [[0, 0], [5, 0], [5, 4], [0, 4]] },
    { id: 'b', level: 'L0', tag: 'corridor', polygon: [[5, 0], [10, 0], [10, 4], [5, 4]] },
  ],
  zones: [], targets: [], service_points: [], vertical_links: [],
  obstacles: [{ id: 'L0-counter-1', level: 'L0', polygon: [[1, 1], [2, 1], [2, 2], [1, 2]] }],
  doors: [{ id: 'd0', level: 'L0', segment: [[0, 1.5], [0, 2.5]] }, { id: 'd', level: 'L0', segment: [[5, 1.5], [5, 2.5]] }],
  entrances: [{ id: 'e0', level: 'L0', door: 'd0', kind: 'street', arrival_share: 1 }],
};

describe('view3d model', () => {
  it('intervals: union and subtract', () => {
    expect(unionIntervals([[0, 2], [1, 3], [5, 6]], 0.01)).toEqual([[0, 3], [5, 6]]);
    expect(subtractIntervals([[0, 4]], [[1, 2]])).toEqual([[0, 1], [2, 4]]);
  });

  it('shared edge drawn once, door cut out', () => {
    const plan = load(twoRooms);
    const w = wallSegments(plan, 'L0');
    const total = w.reduce((s, x) => s + len(x), 0);
    // Perimeter 2 × (10 + 4) = 28, shared edge 4 once, minus two 1 m doors = 30.
    expect(total).toBeCloseTo(30, 6);
    const onShared = w.filter((x) => Math.abs(x.a[0] - 5) < 1e-9 && Math.abs(x.b[0] - 5) < 1e-9);
    expect(onShared.map(len).sort()).toEqual([1.5, 1.5]);
  });

  it('glass rooms (raw hint) give glass edges', () => {
    const raw = structuredClone(twoRooms) as typeof twoRooms & { rooms: { glass?: boolean }[] };
    raw.rooms[0].glass = true;
    const m = buildLevelModel(load(raw), raw, 0);
    expect(m.walls.filter((x) => x.glass).reduce((s, x) => s + len(x), 0)).toBeCloseTo(18 - 2, 6); // room a perimeter minus its two doors
  });

  it('heights by keyword, explicit wins', () => {
    expect(obstacleHeight({ id: 'L02-pod-w-a-1' }, 4).h).toBe(0.75);
    expect(obstacleHeight({ id: 'L02-counter-cafe' }, 4).h).toBe(1.05);
    expect(obstacleHeight({ id: 'L02-table-cafe-high' }, 4).h).toBe(1.05);
    expect(obstacleHeight({ id: 'L02-cabinet-w-n' }, 4).h).toBe(1.5);
    expect(obstacleHeight({ id: 'L02-credenza-meet' }, 4).h).toBe(1.2);
    expect(obstacleHeight({ id: 'L02-screen-1' }, 4).h).toBe(1.2);
    expect(obstacleHeight({ id: 'col-3' }, 4).h).toBe(4);
    expect(obstacleHeight({ id: 'L02-collab-table' }, 4).h).toBe(0.75);
    expect(obstacleHeight({ id: 'glass-1' }, 4)).toEqual({ h: CEILING_M, kind: 'glass' });
    expect(obstacleHeight({ id: 'x', height_m: 0.9 }, 4).h).toBe(0.9);
    expect(obstacleHeight({ id: 'L02-planter-w-n' }, 4).h).toBe(0.75);
    expect(obstacleHeight({ id: 'L02-pod-w-core-n' }, 4).h).toBe(0.75); // a pod in a wing's core zone, not a building core
  });

  it('office-floor: two levels stacked, cores at floor-to-floor, chairs at desk / seat targets', () => {
    const raw = JSON.parse(readFileSync(fx('office-floor.json'), 'utf8'));
    const plan = load(raw);
    const ms = plan.levels.map((_, i) => buildLevelModel(plan, raw, i));
    expect(ms.map((m) => m.z)).toEqual([0, 4]);
    for (const m of ms) {
      expect(m.cores.length).toBe(3); // el1, el2, s1
      for (const c of m.cores) expect(c.z1).toBe(4);
      expect(m.chairs.length).toBe(plan.targets.filter((t) => t.level === m.id && (t.type === 'desk' || t.type === 'seat')).length);
      // Every door segment lies in a gap between walls: no wall covers the door midpoint.
      for (const d of plan.doors.filter((x) => x.level === m.id)) {
        const mx = (d.segment[0][0] + d.segment[1][0]) / 2, my = (d.segment[0][1] + d.segment[1][1]) / 2;
        const covered = m.walls.some((w) => {
          const ex = w.b[0] - w.a[0], ey = w.b[1] - w.a[1], l2 = ex * ex + ey * ey;
          const u = ((mx - w.a[0]) * ex + (my - w.a[1]) * ey) / l2;
          if (u <= 0.001 || u >= 0.999) return false;
          return Math.hypot(w.a[0] + u * ex - mx, w.a[1] + u * ey - my) < 0.05;
        });
        expect(covered, `door ${d.id}`).toBe(false);
      }
    }
  });

  it('67 × 67 m plate, 300 desks: builds fast, draw calls independent of furniture count', () => {
    const rooms: unknown[] = [], obstacles: unknown[] = [], targets: unknown[] = [], doors: unknown[] = [{ id: 'd0', level: 'L0', segment: [[0, 1.5], [0, 2.5]] }];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const x = i * 11.1667, y = j * 11.1667, s = 11.1667;
      rooms.push({ id: `r${i}${j}`, level: 'L0', tag: 'open-plan', polygon: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] });
      if (i < 5) doors.push({ id: `d${i}${j}`, level: 'L0', segment: [[x + s, y + 4], [x + s, y + 5]] });
    }
    for (let k = 0; k < 300; k++) {
      const x = 1 + (k % 20) * 3.2, y = 1 + Math.floor(k / 20) * 4.3;
      obstacles.push({ id: `desk-${k}`, level: 'L0', polygon: [[x, y], [x + 1.6, y], [x + 1.6, y + 0.8], [x, y + 0.8]] });
      targets.push({ id: `t${k}`, level: 'L0', point: [x + 0.8, y + 1.2], type: 'desk', assignment: 'assigned' });
    }
    const raw = { ...twoRooms, levels: [{ id: 'L0', elevation_m: 0, floor_to_floor_m: 4, kind: 'ground' }], rooms, obstacles, targets, doors };
    const plan = load(raw);
    const t0 = performance.now();
    const m = buildLevelModel(plan, raw, 0);
    const meshes = buildLevelMeshes(m);
    const ms = performance.now() - t0;
    expect(m.furniture.length).toBe(300);
    expect(m.chairs.length).toBe(300);
    expect(ms).toBeLessThan(1500);
    // One merged geometry per material: slab, walls, glass, furniture, structure, cores (≤ 6), never per desk.
    expect(meshes.length).toBeLessThanOrEqual(6);
  });

  for (const f of ['arch540-b-open-benching.json', 'arch540-a-private-offices.json']) {
    it.skipIf(!existsSync(fx(f)))(`${f} loads through the same path`, () => {
      const raw = JSON.parse(readFileSync(fx(f), 'utf8'));
      const plan = load(raw);
      for (let i = 0; i < plan.levels.length; i++) {
        const m = buildLevelModel(plan, raw, i);
        expect(m.walls.length).toBeGreaterThan(0);
        expect(m.furniture.length).toBe(plan.obstacles.filter((o) => o.level === m.id).length);
        expect(m.cores.length).toBeGreaterThan(0);
        expect(buildLevelMeshes(m).length).toBeLessThanOrEqual(6);
      }
    });
  }
});
