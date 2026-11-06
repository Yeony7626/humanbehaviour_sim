// Floors shared by every tab (owner 2026-11-05, "Yes, all tabs"): split levels "L1 - Block x" are one floor; plans
// with no split levels draw exactly as before (the same plan object, one floor per level).
import { describe, expect, it } from 'vitest';
import type { Plan } from '@behavior-sim/sim-core';
import { floorGroups, floorIndexOf, floorNameOf, floorPlan, floorsOf, HIDDEN_LEVEL, levelAtPoint, pairedFloors } from '../src/view/floors';
import { levelBox } from '../src/view/transform';

const sq = (x: number): [number, number][] => [[x, 0], [x + 4, 0], [x + 4, 4], [x, 4]];
const room = (id: string, level: string, x: number) => ({ id, level, polygon: sq(x), tag: 'office', name: id, area_m2: 16, capacity: 0, is_circulation: false });

function split(): Plan {
  return {
    id: 'p', levels: [
      { id: 'a', name: 'L1 - Block 35 · New Construction', elevation_m: -1.8 },
      { id: 'b', name: 'L1 - Block 37 · New Construction', elevation_m: -1.05 },
      { id: 'c', name: 'L1 - Block 43 · New Construction', elevation_m: 0 },
      { id: 'd', name: 'L3 · New Construction', elevation_m: 6 },
    ],
    rooms: [
      room('ra', 'a', 0), room('rb', 'b', 10), room('rc', 'c', 20), room('rd', 'd', 0),
      // Context sections: rb seen from a (its own level b is a member → dropped); a shaft from d seen on a and c
      // (no member owns it → the first one kept).
      room('rb@a', 'a', 10), room('rd@a', 'a', 0), room('rd@c', 'c', 0),
    ],
    doors: [{ id: 'd1', level: 'a', rooms: ['ra', 'rb@a'] }, { id: 'd2', level: 'a', rooms: ['ra', 'outside'] }],
    obstacles: [], targets: [{ id: 't1', level: 'a', room: 'rb@a', point: [11, 1], type: 'desk' }, { id: 't2', level: 'a', room: 'ra', point: [1, 1], type: 'desk' }],
    vertical_links: [],
  } as unknown as Plan;
}

function plain(): Plan {
  return { id: 'q', levels: [{ id: 'x', name: 'Level 1' }, { id: 'y' }], rooms: [room('r1', 'x', 0), room('r2', 'y', 0)], doors: [], obstacles: [], targets: [], vertical_links: [] } as unknown as Plan;
}

describe('floors', () => {
  it('groups split levels by the name before " - " and keeps other levels one floor each', () => {
    const p = split();
    expect(floorGroups(p)).toEqual([{ name: 'L1', members: ['a', 'b', 'c'], indices: [0, 1, 2] }, { name: 'L3', members: ['d'], indices: [3] }]);
    expect(floorIndexOf(p, 'b')).toBe(0); expect(floorIndexOf(p, 3)).toBe(1); expect(floorIndexOf(p, 'zz')).toBe(-1);
    expect(floorNameOf(p, 'c')).toBe('L1'); expect(floorNameOf(p, 3)).toBe('L3');
  });

  it('plans without split levels: one floor per level, the same plan object drawn', () => {
    const p = plain(), before = JSON.stringify(p);
    expect(floorGroups(p)).toEqual([{ name: 'Level 1', members: ['x'], indices: [0] }, { name: 'y', members: ['y'], indices: [1] }]);
    for (const f of floorGroups(p)) expect(floorPlan(p, f.members)).toBe(p);
    for (const f of floorsOf(p)) expect(f.plan).toBe(p);
    expect(JSON.stringify(p)).toBe(before);
  });

  it('a split floor draws each room once and keeps every level id (data layers stay keyed by level)', () => {
    const p = split(), before = JSON.stringify(p), fp = floorPlan(p, ['a', 'b', 'c']);
    // Drawn: each member's own rooms on their own level, one section of the shaft; the duplicate section is not drawn
    // (HIDDEN_LEVEL) but still resolves by id, as do every door and target of the run (live check 2026-11-05).
    expect(fp.rooms.map((r) => `${r.id}:${r.level}`)).toEqual(['ra:a', 'rb:b', 'rc:c', 'rd:d', `rb@a:${HIDDEN_LEVEL}`, 'rd@a:a', `rd@c:${HIDDEN_LEVEL}`]);
    const ids = new Set(fp.rooms.map((r) => r.id));
    expect(fp.doors.flatMap((d) => d.rooms).every((r) => r === 'outside' || ids.has(r))).toBe(true);
    expect(fp.targets.every((t) => !t.room || ids.has(t.room))).toBe(true);
    expect(fp.doors).toBe(p.doors); expect(fp.targets).toBe(p.targets);
    expect(fp.levels).toBe(p.levels);
    // The fit box of the floor is the union of the members' own rooms (the kept shaft section lies inside it here).
    expect(levelBox(fp, ['a', 'b', 'c'])).toEqual({ x0: 0, y0: 0, x1: 24, y1: 4 });
    expect(floorPlan(p, ['a', 'b', 'c'])).toBe(fp); // cached: stable for React deps
    expect(JSON.stringify(p)).toBe(before);
  });

  it('Compare pairs a non-split plan by level id as before, a split floor by name with the union of members', () => {
    const a = plain(), b = { ...plain(), levels: [{ id: 'x', name: 'Ground (B)' }, { id: 'y', name: 'Upper' }] } as unknown as Plan;
    expect(pairedFloors([a, b]).map((f) => [f.key, f.members])).toEqual([['x', ['x']], ['y', ['y']]]);
    const s = split(), one = { ...plain(), levels: [{ id: 'a', name: 'L1 - Block 35 · New Construction' }] } as unknown as Plan;
    expect(pairedFloors([s, one]).map((f) => [f.key, f.name, f.members])).toEqual([['L1', 'L1', ['a', 'b', 'c']], ['d', 'L3', ['d']], ['a', 'L1 - Block 35', ['a']]]);
  });

  it('an edit on a split floor goes to the member whose own room holds the point', () => {
    const p = split();
    expect(levelAtPoint(p, ['a', 'b', 'c'], [12, 2])).toBe('b'); // rb (own, level b) wins over rb@a (context on a)
    expect(levelAtPoint(p, ['a', 'b', 'c'], [22, 2])).toBe('c');
    expect(levelAtPoint(p, ['a', 'b', 'c'], [99, 99])).toBe('a');
    expect(levelAtPoint(p, ['d'], [12, 2])).toBe('d');
  });

  it('floorsOf (quiet Plan tab) relabels the members to the first member level', () => {
    const [l1, l3] = floorsOf(split());
    expect(l1.name).toBe('L1'); expect(l1.level).toBe('a'); expect(l1.members).toEqual(['a', 'b', 'c']);
    expect(l1.plan.rooms.map((r) => `${r.id}:${r.level}`)).toEqual(['ra:a', 'rb:a', 'rc:a', 'rd:d', 'rd@a:a']);
    expect(l3.name).toBe('L3'); expect(l3.level).toBe('d');
  });
});
