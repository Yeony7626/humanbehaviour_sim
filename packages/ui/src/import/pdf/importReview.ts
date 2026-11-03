import { centroid, distPointSeg, pointInPolygon, polygonEdges } from '@behavior-sim/sim-core';
import type { DraftAccess, DraftFurniture, DraftOpening, DraftRoom, Point } from './pdfDraft';

/** Prefer the actual PDF label; otherwise choose a verified interior point in a concave room. */
export function interiorLabelPoint(points: Point[], preferred?: Point): Point | null {
  if (points.length < 3 || points.some(p => !p.every(Number.isFinite))) return null;
  const edges = polygonEdges(points);
  const clearance = (point: Point) => pointInPolygon(point, points) ? Math.min(...edges.map(edge => distPointSeg(point, edge))) : -1;
  if (preferred?.every(Number.isFinite) && clearance(preferred) > 1e-6) return preferred;
  let best: Point | null = null, bestDistance = 0;
  const consider = (point: Point) => {
    const distance = clearance(point);
    if (distance > bestDistance) { best = point; bestDistance = distance; }
  };
  const centre = centroid(points);
  if (centre.every(Number.isFinite)) consider(centre);
  // Midpoints between vertex levels cannot coincide with a horizontal polygon edge.
  const levels = [...new Set(points.map(p => p[1]))].sort((a, b) => a - b);
  for (let i = 1; i < levels.length; i++) {
    const y = (levels[i - 1] + levels[i]) / 2;
    const intersections = edges.filter(([a, b]) => (a[1] > y) !== (b[1] > y)).map(([a, b]) => a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])).sort((a, b) => a - b);
    for (let j = 1; j < intersections.length; j += 2) consider([(intersections[j - 1] + intersections[j]) / 2, y]);
  }
  if (!best) return null;
  let step = Math.max(Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0])), levels.at(-1)! - levels[0]) / 8;
  for (let iteration = 0; iteration < 6; iteration++, step /= 2) {
    const origin: Point = best;
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) consider([origin[0] + x * step, origin[1] + y * step]);
  }
  return best;
}

/** Use the same 1 cm boundary tolerance as the intake validator. */
export function openingDescription(opening: DraftOpening, rooms: DraftRoom[], metresPerPixel: number): string {
  const tolerance = metresPerPixel > 0 ? .01 / metresPerPixel : 0;
  const on = rooms.filter(room => polygonEdges(room.points).some(edge => opening.points.every(point => distPointSeg(point, edge) <= tolerance)));
  const width = Math.hypot(opening.points[1][0] - opening.points[0][0], opening.points[1][1] - opening.points[0][1]) * metresPerPixel;
  const connection = opening.kind === 'entrance' && on.length === 1 ? `Street ↔ ${on[0].name}` : on.length === 2 ? `${on[0].name} ↔ ${on[1].name}` :
    on.length === 1 ? `${on[0].name} ↔ check other side` : 'Check room connection';
  return `${connection} · ${width.toFixed(2)} m`;
}

export type ReviewTarget = { kind: 'room' | 'furniture' | 'opening' | 'access'; id: string; label: string } | { kind: 'rooms' | 'floor'; label: string };
export interface ReviewIssue { message: string; targets: ReviewTarget[] }
export function makeReviewIssues(messages: string[], items: { rooms: DraftRoom[]; furniture: DraftFurniture[]; openings: DraftOpening[]; access: DraftAccess[] }): ReviewIssue[] {
  return messages.map(message => {
    const quoted = [...message.matchAll(/["“]([^"”]+)["”]/g)].map(match => match[1]);
    const targets: ReviewTarget[] = [];
    const add = (kind: 'room' | 'furniture' | 'opening' | 'access', values: { id: string; name?: string }[]) => {
      for (const item of values) if (quoted.includes(item.id) || item.name && quoted.includes(item.name)) targets.push({ kind, id: item.id, label: item.name ?? item.id });
    };
    if (/^Furniture\b/.test(message)) add('furniture', items.furniture);
    else if (/^Rooms?\b/.test(message)) add('room', items.rooms);
    else if (/^(?:Door|Entrance|Opening)\b/.test(message)) add('opening', items.openings);
    else if (/^(?:Access point|Stair|Lift)\b/.test(message)) add('access', items.access);
    if (!targets.length) {
      if (/programme|room outline/i.test(message)) targets.push({ kind: 'rooms', label: 'Room uses' });
      else if (/floor|entrance|stairs|lifts|access/i.test(message)) targets.push({ kind: 'floor', label: 'Floor access' });
    }
    return { message, targets };
  });
}
