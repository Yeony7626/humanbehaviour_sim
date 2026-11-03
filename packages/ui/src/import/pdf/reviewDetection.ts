import { distPointSeg, pointInPolygon, polygonEdges } from '@behavior-sim/sim-core';
import type { DetectionResult } from './detectRooms';
import type { Point } from './pdfDraft';
import type { TextBox } from './pdfDocument';
import type { RoomLabelSuggestion } from './roomLabels';

type NamedRoom = DetectionResult['rooms'][number] & RoomLabelSuggestion;
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Withhold unsupported candidates. This is a rejection guard, not a wall recognizer. */
export function reviewDetection(rooms: NamedRoom[], furniture: { points: Point[] }[], texts: TextBox[], metresPerPixel: number, layered: boolean) {
  const objectEdges = furniture.flatMap(item => polygonEdges(item.points));
  const tolerance = Math.max(1, .06 / metresPerPixel);
  const accepted: NamedRoom[] = []; let furnitureRejected = 0, annotationRejected = 0, unsupported = 0;
  for (const room of rooms) {
    const inside = texts.filter(text => pointInPolygon([text.x + text.width / 2, text.y + text.height / 2], room.points));
    const sheetWords = inside.filter(text => /\b(?:drawn|checked|approved|revision|client|project|drawing title|schedule|legend|general notes|consulting)\b/i.test(text.text));
    if (sheetWords.length >= 2) { annotationRejected++; continue; }
    // Sampling long edges avoids a nearby desk corner condemning an entire wall.
    let perimeter = 0, matched = 0;
    for (const [a, b] of polygonEdges(room.points)) {
      const length = distance(a, b), steps = Math.max(1, Math.ceil(length * metresPerPixel / .1)); perimeter += length;
      for (let i = 0; i < steps; i++) {
        const t = (i + .5) / steps, point: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (objectEdges.some(edge => distPointSeg(point, edge) <= tolerance)) matched += length / steps;
      }
    }
    if (perimeter > 0 && matched / perimeter > .12) { furnitureRejected++; continue; }
    // On layered furnished drawings, an unnamed enclosure is insufficient evidence.
    if (layered && furniture.length > 0 && !room.name) { unsupported++; continue; }
    accepted.push(room);
  }
  const notes: string[] = [];
  if (furnitureRejected) notes.push(`${furnitureRejected} outlines followed furniture edges and were withheld. Room detection is incomplete; add or correct the missing room boundaries.`);
  if (annotationRejected) notes.push(`${annotationRejected} annotation boxes were withheld.`);
  if (unsupported) notes.push(`${unsupported} unnamed outlines on this furnished drawing were withheld because their room identity could not be established.`);
  return { rooms: accepted, notes, withheld: furnitureRejected + annotationRejected + unsupported };
}
