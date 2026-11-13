// A split floor on the 2D plan views (owner 2026-11-05, "Yes, all tabs"; live check 2026-11-05 on the Movement tab):
// every member level's own rooms are drawn with the full conventions (wall mass + fill) on one view fitted to the
// union of the members' own rooms, and a layer that throws on one member never leaves the view stuck on one level.
import { describe, expect, it } from 'vitest';
import type { Plan } from '@behavior-sim/sim-core';
import { floorGroups, floorPlan } from '../src/view/floors';
import { PlanRenderer } from '../src/view/PlanRenderer';
import { fitView, levelBox, toScreen } from '../src/view/transform';

const sq = (x: number): [number, number][] => [[x, 0], [x + 4, 0], [x + 4, 4], [x, 4]];
const room = (id: string, level: string, x: number, tag = 'office') => ({ id, level, polygon: sq(x), tag, name: id, area_m2: 16, capacity: 0, is_circulation: false });

function split(): Plan {
  return {
    id: 'p', levels: [
      { id: 'a', name: 'L1 - Block 35 · New Construction', elevation_m: -1.8 },
      { id: 'b', name: 'L1 - Block 37 · New Construction', elevation_m: -1.05 },
      { id: 'c', name: 'L1 - Block 43 · New Construction', elevation_m: 0 },
      { id: 'd', name: 'L3 · New Construction', elevation_m: 6 },
    ],
    // Each block's rooms also appear as context sections on the other blocks' levels (as the Revit bridge writes them).
    rooms: [room('ra', 'a', 0), room('rb', 'b', 10), room('rc', 'c', 20), room('rd', 'd', 0, 'stair'),
      room('rb@a', 'a', 10), room('rc@a', 'a', 20), room('ra@b', 'b', 0), room('rc@b', 'b', 20), room('ra@c', 'c', 0), room('rb@c', 'c', 10)],
    doors: [], obstacles: [], targets: [], vertical_links: [],
  } as unknown as Plan;
}

/** A 2D context that records path starts and can throw on the n-th fill. */
function fakeCanvas(throwAtFill = Infinity) {
  const starts: string[] = [];
  let fills = 0;
  const cv: Record<string, unknown> = { width: 800, height: 400, style: {} };
  const own: Record<string | symbol, unknown> = {
    canvas: cv, moveTo: (x: number, y: number) => { starts.push(`${Math.round(x)},${Math.round(y)}`); },
    fill: () => { if (++fills >= throwAtFill) throw new Error('layer failed'); },
    getTransform: () => ({ a: 1, d: 1 }), measureText: () => ({ width: 10 }),
  };
  const ctx = new Proxy(own, { get: (t, k) => (k in t ? t[k] : () => undefined), set: (t, k, v) => { t[k] = v; return true; } });
  cv.getContext = () => ctx;
  return { cv: cv as unknown as HTMLCanvasElement, starts };
}

describe('split floor composite (2D plan views)', () => {
  it('draws every member level\'s own rooms with wall mass and fill, fitted to the union of the members\' own rooms', () => {
    const p = split(), f = floorGroups(p)[0], fp = floorPlan(p, f.members);
    expect(levelBox(fp, f.members)).toEqual({ x0: 0, y0: 0, x1: 24, y1: 4 });
    const { cv, starts } = fakeCanvas();
    const r = new PlanRenderer(cv);
    r.width = 800; r.height = 400; r.plan = fp; r.conventions = true; r.labelsLast = true;
    r.view = fitView(levelBox(fp, f.members), 800, 400, 1);
    r.compositeLevels = f.indices; r.level = f.indices[0];
    r.render();
    for (const id of ['ra', 'rb', 'rc']) {
      const q = fp.rooms.find((x) => x.id === id)!.polygon[0], [x, y] = toScreen(r.view, q[0], q[1]);
      // At least the wall-mass stroke and the room fill start at the room's first vertex.
      expect(starts.filter((s) => s === `${Math.round(x)},${Math.round(y)}`).length, id).toBeGreaterThanOrEqual(2);
    }
    expect(r.compositeLevels).toEqual([0, 1, 2]); expect(r.level).toBe(0);
  });

  it('a layer that throws on a member leaves the composite as it was', () => {
    const p = split(), f = floorGroups(p)[0], fp = floorPlan(p, f.members);
    const { cv } = fakeCanvas(3);
    const r = new PlanRenderer(cv);
    r.width = 800; r.height = 400; r.plan = fp; r.conventions = true;
    r.view = fitView(levelBox(fp, f.members), 800, 400, 1);
    r.compositeLevels = f.indices; r.level = f.indices[0];
    expect(() => r.render()).toThrow('layer failed');
    expect(r.compositeLevels).toEqual([0, 1, 2]); expect(r.level).toBe(0);
  });
});
