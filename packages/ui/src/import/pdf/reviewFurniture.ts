import { distPointSeg, isSimplePolygon, pointInPolygon, polygonEdges, signedArea } from '@behavior-sim/sim-core';
import { containsPolygon } from './containsPolygon';
import type { Point } from './pdfDraft';

interface Outline { points: Point[] }
interface Boundary { a: Point; b: Point }
const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
function project(point: Point, [a, b]: [Point, Point]): Point {
  const dx = b[0] - a[0], dy = b[1] - a[1], dd = dx * dx + dy * dy;
  const t = dd ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / dd)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}

/** Review raster footprints against separately recognised structure, without changing rooms. */
export function reviewFurniture<T extends Outline>(items: T[], rooms: Outline[], boundaries: Boundary[], options: {
  metresPerPixel: number; analysisPixelSize: number;
}): { items: T[]; withheld: T[]; adjusted: T[]; notes: string[] } {
  const { metresPerPixel: mpp, analysisPixelSize } = options;
  if (!(mpp > 0 && Number.isFinite(mpp) && analysisPixelSize > 0 && Number.isFinite(analysisPixelSize)))
    return { items, withheld: [], adjusted: [], notes: [] };
  const kept: T[] = [], withheld: T[] = [], adjusted: T[] = [];
  for (const item of items) {
    // A valid thin screen or cabinet beside a wall is still furniture. The
    // structural-stroke check is only for outlines conflicting with rooms.
    if (rooms.some(room => containsPolygon(room.points, item.points))) { kept.push(item); continue; }
    const area = Math.abs(signedArea(item.points)), edges = polygonEdges(item.points);
    const perimeter = edges.reduce((sum, [a, b]) => sum + length(a, b), 0);
    // Extraction dilates ink by one analysis pixel. Register only that tiny
    // overshoot (and never over 1 cm) to a unique room; larger conflicts remain.
    const tolerance = Math.min(analysisPixelSize, .01 / mpp);
    const candidates: T[] = [];
    for (const room of rooms) {
      const roomEdges = polygonEdges(room.points);
      if (!item.points.every(p => pointInPolygon(p, room.points) || roomEdges.some(edge => distPointSeg(p, edge) <= tolerance))) continue;
      const points = item.points.map((p): Point => {
        if (pointInPolygon(p, room.points)) return p;
        const nearest = roomEdges.reduce((best, edge) => distPointSeg(p, edge) < distPointSeg(p, best) ? edge : best);
        return project(p, nearest);
      });
      const difference = Math.abs(area - Math.abs(signedArea(points)));
      if (isSimplePolygon(points) && containsPolygon(room.points, points) && difference <= area * .02)
        candidates.push({ ...item, points });
    }
    if (candidates.length === 1) { kept.push(candidates[0]); adjusted.push(candidates[0]); continue; }
    // Open drawing strokes can sit on a furniture layer. Only after a safe tiny
    // registration fails, withhold thin room-conflicting strokes supported by
    // structure. Retain originals for user recovery; this is not object recognition.
    let supported = 0;
    for (const [a, b] of perimeter > 0 && 2 * area / perimeter * mpp < .05 ? edges : []) {
      const edgeLength = length(a, b), samples = Math.max(1, Math.ceil(edgeLength * mpp / .025));
      for (let n = 0; n < samples; n++) {
        const t = (n + .5) / samples, p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (boundaries.some(wall => distPointSeg(p, [wall.a, wall.b]) * mpp <= .15)) supported += edgeLength / samples;
      }
    }
    if (perimeter > 0 && 2 * area / perimeter * mpp < .05 && supported / perimeter >= .6) withheld.push(item);
    else kept.push(item);
  }
  const notes: string[] = [];
  if (withheld.length) notes.push(`${withheld.length} thin ${withheld.length === 1 ? 'outline following a wall or door opening was' : 'outlines following walls or door openings were'} withheld from furniture. Check the source drawing for missing objects.`);
  if (adjusted.length) notes.push(`${adjusted.length} furniture ${adjusted.length === 1 ? 'outline was' : 'outlines were'} aligned to a room edge by at most one analysis pixel (maximum 1 cm). Check objects against walls.`);
  return { items: kept, withheld, adjusted, notes };
}
