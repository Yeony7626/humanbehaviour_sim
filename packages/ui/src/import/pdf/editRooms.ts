import {
  distPointSeg, isSimplePolygon, overlapArea, pointInPolygon, polygonEdges, polygonUnion, sharedBoundary, signedArea,
} from '@behavior-sim/sim-core';
import type { DraftRoom, Point } from './pdfDraft';

const EPSILON_PX = 1e-4;
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const same = (a: Point, b: Point) => distance(a, b) <= EPSILON_PX;
const finite = (p: Point | undefined): p is Point => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const copy = ([x, y]: Point): Point => [x, y];

/** Split edges at already-drawn junctions; keep each junction in the same position in every room that shares it. */
function insertVertices(polygon: Point[], candidates: Point[]): Point[] {
  const out: Point[] = [];
  for (const [a, b] of polygonEdges(polygon)) {
    out.push(copy(a));
    const on = candidates.filter(p => !same(p, a) && !same(p, b) && distPointSeg(p, [a, b]) <= EPSILON_PX)
      .sort((p, q) => distance(a, p) - distance(a, q));
    for (const p of on) if (!same(p, out.at(-1)!)) out.push(copy(p));
  }
  return out;
}

/** Move shared corners together. Plan validation handles invalid intermediate drag shapes. Inputs are never mutated. */
export function moveSharedVertex(rooms: DraftRoom[], roomId: string, vertexIndex: number, point: Point): DraftRoom[] {
  const selected = rooms.find(room => room.id === roomId)?.points[vertexIndex];
  if (!finite(selected) || !finite(point) || !Number.isInteger(vertexIndex) || rooms.some(room => !room.points.every(finite))) return rooms;
  const vertices = rooms.flatMap(room => room.points);
  return rooms.map(room => {
    const open = room.points.length > 1 && same(room.points[0], room.points.at(-1)!) ? room.points.slice(0, -1) : room.points;
    const points = insertVertices(open, vertices).map(p => same(p, selected) ? copy(point) : p);
    return { ...room, points };
  });
}

/** Also reject self-touching and overlapping edges, which the core's proper-crossing test alone does not detect. */
function simple(polygon: Point[]): boolean {
  if (!polygon.every(finite) || !Number.isFinite(signedArea(polygon)) || Math.abs(signedArea(polygon)) <= EPSILON_PX ** 2 || !isSimplePolygon(polygon)) return false;
  const edges = polygonEdges(polygon), n = edges.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = edges[i], c = polygon[(i + 2) % n];
    if (same(a, b) || distPointSeg(c, [a, b]) <= EPSILON_PX || distPointSeg(a, [b, c]) <= EPSILON_PX) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [c, d] = edges[j];
      if ([distPointSeg(a, [c, d]), distPointSeg(b, [c, d]), distPointSeg(c, [a, b]), distPointSeg(d, [a, b])]
        .some(value => value <= EPSILON_PX)) return false;
    }
  }
  return true;
}

function normalized(points: Point[]): Point[] | null {
  if (!Array.isArray(points) || !points.every(finite)) return null;
  const polygon = points.map(copy);
  if (polygon.length > 1 && same(polygon[0], polygon.at(-1)!)) polygon.pop();
  if (!simple(polygon)) return null;
  return signedArea(polygon) < 0 ? polygon.reverse() : polygon;
}

/** Resolve the tiny boundary tolerance to an actual edge/vertex, not a chord that stops short of the wall. */
function boundaryPoint(polygon: Point[], point: Point): Point | null {
  const vertex = polygon.find(p => same(p, point));
  if (vertex) return copy(vertex);
  let nearest: Point | null = null, best = EPSILON_PX;
  for (const [a, b] of polygonEdges(polygon)) {
    const d = distPointSeg(point, [a, b]);
    if (d > best) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    nearest = [a[0] + t * dx, a[1] + t * dy]; best = d;
  }
  return nearest;
}

/** The open part of a split chord must be inside the room and must never touch or cross another boundary edge. */
function interiorChord(polygon: Point[], [a, b]: [Point, Point]): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = distance(a, b);
  const midpoint: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (!pointInPolygon(midpoint, polygon)) return false;
  for (const [c, d] of polygonEdges(polygon)) {
    const ex = d[0] - c[0], ey = d[1] - c[1], edgeLength = distance(c, d), den = dx * ey - dy * ex;
    if (Math.abs(den) <= 1e-12 * length * edgeLength) {
      if (Math.abs((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / length > EPSILON_PX) continue;
      const along = (p: Point) => ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length;
      if (Math.min(length, Math.max(along(c), along(d))) - Math.max(0, Math.min(along(c), along(d))) > EPSILON_PX) return false;
    } else {
      const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / den;
      const u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / den;
      if (t * length > EPSILON_PX && (1 - t) * length > EPSILON_PX && u * edgeLength >= -EPSILON_PX && (u - 1) * edgeLength <= EPSILON_PX) return false;
    }
  }
  return true;
}

/** Split only along an interior boundary-to-boundary chord; return two open CCW polygons or null. */
export function splitRoom(room: DraftRoom, segment: [Point, Point]): Point[][] | null {
  const polygon = normalized(room.points);
  if (!polygon || !Array.isArray(segment) || segment.length !== 2 || !segment.every(finite)) return null;
  const a = boundaryPoint(polygon, segment[0]), b = boundaryPoint(polygon, segment[1]);
  if (!a || !b || same(a, b) || !interiorChord(polygon, [a, b])) return null;
  const cut = insertVertices(polygon, [a, b]);
  const indices = [cut.findIndex(p => same(p, a)), cut.findIndex(p => same(p, b))].sort((i, j) => i - j);
  const [i, j] = indices;
  if (i < 0 || i === j) return null;
  const first = normalized(cut.slice(i, j + 1)), second = normalized([...cut.slice(j), ...cut.slice(0, i + 1)]);
  if (!first || !second) return null;
  const area = signedArea(polygon);
  if (Math.abs(signedArea(first) + signedArea(second) - area) > Math.max(EPSILON_PX ** 2, area * 1e-10)) return null;
  return [first, second];
}

/** Merge adjacent rooms by splitting and cancelling shared edge pieces. Holes and multiple cycles are rejected. */
export function mergeRooms(a: DraftRoom, b: DraftRoom): Point[] | null {
  const left = normalized(a.points), right = normalized(b.points);
  if (!left || !right || sharedBoundary(left, right, EPSILON_PX) <= EPSILON_PX || overlapArea(left, right) > EPSILON_PX ** 2) return null;
  const merged = polygonUnion(left, right, EPSILON_PX);
  if (!merged || !simple(merged)) return null;
  const perimeter = [...polygonEdges(left), ...polygonEdges(right)].reduce((sum, [p, q]) => sum + distance(p, q), 0);
  if (Math.abs(signedArea(merged) - signedArea(left) - signedArea(right)) > EPSILON_PX * Math.max(1, perimeter)) return null;
  return merged.map(copy);
}
