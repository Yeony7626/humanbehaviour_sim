import { describe, expect, it } from 'vitest';
import { isSimplePolygon, overlapArea, polygonArea, sharedBoundary, signedArea } from '@behavior-sim/sim-core';
import { mergeRooms, moveSharedVertex, splitRoom } from '../src/import/pdf/editRooms';
import type { DraftRoom, Point } from '../src/import/pdf/pdfDraft';

const room = (id: string, points: Point[]): DraftRoom => ({ id, name: id, tag: 'other', points });
const rect = (id: string, x0: number, y0: number, x1: number, y1: number): DraftRoom =>
  room(id, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const EPS = 1e-4;

describe('moving shared PDF room vertices', () => {
  it('moves coincident corners in both rooms without changing the input or room metadata', () => {
    const rooms = [rect('left', 0, 0, 10, 10), rect('right', 10, 0, 20, 10)], before = structuredClone(rooms);
    const moved = moveSharedVertex(rooms, 'left', 1, [12, 0]);
    expect(moved[0].points).toContainEqual([12, 0]);
    expect(moved[1].points).toContainEqual([12, 0]);
    expect(moved[0].points).not.toContainEqual([10, 0]);
    expect(moved[1].points).not.toContainEqual([10, 0]);
    expect(moved.map(r => ({ id: r.id, name: r.name, tag: r.tag }))).toEqual([
      { id: 'left', name: 'left', tag: 'other' }, { id: 'right', name: 'right', tag: 'other' },
    ]);
    expect(polygonArea(moved[0].points) + polygonArea(moved[1].points)).toBeCloseTo(200, 10);
    expect(overlapArea(moved[0].points, moved[1].points)).toBeCloseTo(0, 10);
    expect(sharedBoundary(moved[0].points, moved[1].points, EPS)).toBeCloseTo(Math.sqrt(104), 10);
    expect(rooms).toEqual(before);
  });

  it('moves corners within 0.0001 pixels together and leaves a separate corner unchanged', () => {
    const rooms = [rect('left', 0, 0, 10, 10), rect('near', 10.00005, 0, 20, 10), rect('far', 10.001, 20, 20, 30)];
    const moved = moveSharedVertex(rooms, 'left', 1, [12, 1]);
    expect(moved[1].points).toContainEqual([12, 1]);
    expect(moved[2].points).toEqual(rooms[2].points);
  });

  it('inserts a moving T-junction into the neighbouring long edge', () => {
    const rooms = [rect('top-left', 0, 0, 10, 5), rect('bottom-left', 0, 5, 10, 10), rect('right', 10, 0, 20, 10)];
    const moved = moveSharedVertex(rooms, 'top-left', 2, [12, 5]);
    expect(moved.every(r => r.points.some(p => p[0] === 12 && p[1] === 5))).toBe(true);
    expect(moved[2].points).toHaveLength(5);
    expect(moved.reduce((sum, r) => sum + polygonArea(r.points), 0)).toBeCloseTo(200, 10);
    expect(overlapArea(moved[0].points, moved[2].points)).toBeCloseTo(0, 10);
    expect(overlapArea(moved[1].points, moved[2].points)).toBeCloseTo(0, 10);
  });

  it('keeps a stationary T-junction connected when the endpoint of its shared wall moves', () => {
    const rooms = [rect('left', 0, 0, 10, 10), rect('top-right', 10, 0, 20, 5), rect('bottom-right', 10, 5, 20, 10)];
    const moved = moveSharedVertex(rooms, 'left', 1, [12, 0]);
    expect(moved[0].points).toContainEqual([10, 5]);
    expect(moved[0].points).toContainEqual([12, 0]);
    expect(sharedBoundary(moved[0].points, moved[1].points, EPS)).toBeCloseTo(Math.sqrt(29), 10);
    expect(sharedBoundary(moved[0].points, moved[2].points, EPS)).toBeCloseTo(5, 10);
    expect(moved.reduce((sum, r) => sum + polygonArea(r.points), 0)).toBeCloseTo(200, 10);
  });

  it('leaves the draft unchanged for an invalid vertex or non-finite destination', () => {
    const rooms = [rect('left', 0, 0, 10, 10)];
    expect(moveSharedVertex(rooms, 'missing', 0, [2, 2])).toBe(rooms);
    expect(moveSharedVertex(rooms, 'left', 8, [2, 2])).toBe(rooms);
    expect(moveSharedVertex(rooms, 'left', 0, [NaN, 2])).toBe(rooms);
  });
});

describe('splitting a traced room by a boundary-to-boundary chord', () => {
  it('splits an orthogonal room into two disjoint pieces with a shared cut and preserved area', () => {
    const source = rect('box', 0, 0, 10, 10), before = structuredClone(source);
    const pieces = splitRoom(source, [[4, 0], [4, 10]]);
    expect(pieces).not.toBeNull();
    expect(pieces!.map(polygonArea).sort((a, b) => a - b)).toEqual([40, 60]);
    expect(overlapArea(pieces![0], pieces![1])).toBeCloseTo(0, 10);
    expect(sharedBoundary(pieces![0], pieces![1], EPS)).toBeCloseTo(10, 10);
    expect(pieces!.every(p => isSimplePolygon(p) && signedArea(p) > 0)).toBe(true);
    expect(source).toEqual(before);
  });

  it.each([
    { cut: [[4, 4], [4, 0]], areas: [24, 40] },
    { cut: [[0, 4], [4, 4]], areas: [24, 40] },
    { cut: [[2, 0], [2, 10]], areas: [20, 44] },
  ])('splits an L-shaped room at ordinary and reflex boundary points: $cut', ({ cut, areas }) => {
    const l = room('L', [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]);
    const pieces = splitRoom(l, cut as [Point, Point]);
    expect(pieces).not.toBeNull();
    expect(pieces!.map(polygonArea).sort((a, b) => a - b)).toEqual(areas);
    expect(overlapArea(pieces![0], pieces![1])).toBeCloseTo(0, 10);
  });

  it('handles a diagonal through corners and normalizes a closed clockwise outline', () => {
    const source = room('box', [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]);
    const pieces = splitRoom(source, [[0, 0], [10, 10]]);
    expect(pieces).not.toBeNull();
    expect(pieces!.map(polygonArea)).toEqual([50, 50]);
    expect(pieces!.every(p => p.length === 3 && signedArea(p) > 0)).toBe(true);
  });

  it.each([
    [[3, 3], [7, 7]],
    [[-1, 5], [11, 5]],
    [[0, 0], [10, 0]],
    [[0, 0], [0, 0]],
    [[NaN, 0], [10, 10]],
  ])('rejects a cut without two distinct boundary endpoints and interior length: %j', (a, b) => {
    expect(splitRoom(rect('box', 0, 0, 10, 10), [a, b] as [Point, Point])).toBeNull();
  });

  it('rejects a chord crossing the exterior notch of a concave room', () => {
    const u = room('U', [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]]);
    expect(splitRoom(u, [[0, 5], [10, 5]])).toBeNull();
  });
});

describe('merging adjacent traced rooms', () => {
  it('merges a shared wall containing extra vertices into one simple polygon', () => {
    const a = room('left', [[0, 0], [10, 0], [10, 4], [10, 10], [0, 10]]);
    const b = rect('right', 10, 0, 20, 10), before = structuredClone([a, b]);
    const merged = mergeRooms(a, b);
    expect(merged).not.toBeNull();
    expect(polygonArea(merged!)).toBe(200);
    expect(isSimplePolygon(merged!)).toBe(true);
    expect(signedArea(merged!)).toBeGreaterThan(0);
    expect([a, b]).toEqual(before);
  });

  it('splits a long edge at a partial shared wall to merge into an L shape', () => {
    const merged = mergeRooms(rect('left', 0, 0, 10, 10), rect('top-right', 10, 0, 20, 5));
    expect(merged).not.toBeNull();
    expect(polygonArea(merged!)).toBe(150);
    expect(merged).toContainEqual([10, 5]);
    expect(isSimplePolygon(merged!)).toBe(true);
  });

  it('accepts opposite winding without changing either input', () => {
    const a = rect('left', 0, 0, 10, 10), b = rect('right', 10, 0, 20, 10);
    b.points.reverse();
    const merged = mergeRooms(a, b);
    expect(merged).not.toBeNull();
    expect(polygonArea(merged!)).toBe(200);
  });

  it('rejects disjoint, corner-touching and overlapping rooms', () => {
    const a = rect('left', 0, 0, 10, 10);
    expect(mergeRooms(a, rect('far', 11, 0, 20, 10))).toBeNull();
    expect(mergeRooms(a, rect('corner', 10, 10, 20, 20))).toBeNull();
    expect(mergeRooms(a, rect('overlap', 5, 0, 15, 10))).toBeNull();
  });

  it('rejects a merge that encloses a hole', () => {
    const a = room('left-half', [[0, 0], [5, 0], [5, 3], [3, 3], [3, 7], [5, 7], [5, 10], [0, 10]]);
    const b = room('right-half', [[5, 0], [10, 0], [10, 10], [5, 10], [5, 7], [7, 7], [7, 3], [5, 3]]);
    expect(mergeRooms(a, b)).toBeNull();
  });
});
