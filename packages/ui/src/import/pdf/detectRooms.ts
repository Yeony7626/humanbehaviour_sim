import type { Point } from './pdfDraft';
import { distPointSeg, pointInPolygon, polygonEdges } from '@behavior-sim/sim-core';

export interface DetectionImage { width: number; height: number; data: Uint8ClampedArray }
export interface DetectionOptions {
  metresPerPixel: number;
  /** Candidate wall gaps to bridge, never confirmed doors. Default 1.2 m. */
  doorGapM?: number;
  minimumRoomAreaM2?: number;
}
export interface DetectionResult {
  rooms: { points: Point[]; areaM2: number }[];
  walls: { a: Point; b: Point }[];
  notes: string[];
}
type Stroke = { axis: number; start: number; end: number; weight: number };
const MAX_EDGE = 1200, MAX_STROKES = 20_000, MAX_AXES = 160, MAX_ROOMS = 160;
const area = (points: Point[]) => points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const empty = (note: string): DetectionResult => ({ rooms: [], walls: [], notes: [note] });

function runs(ink: Uint8Array, width: number, height: number, horizontal: boolean, minimum: number): Stroke[] {
  const across = horizontal ? width : height, rows = horizontal ? height : width, result: Stroke[] = [];
  for (let row = 0; row < rows; row++) {
    let first = -1, last = -1, count = 0;
    const flush = () => {
      if (last - first + 1 >= minimum && count / (last - first + 1) >= .8) result.push({ axis: row, start: first, end: last, weight: count });
      first = -1; last = -1; count = 0;
    };
    for (let col = 0; col < across; col++) {
      const dark = ink[horizontal ? row * width + col : col * width + row];
      if (dark) { if (first < 0) first = col; last = col; count++; }
      else if (first >= 0 && col - last > 1) flush();
    }
    if (first >= 0) flush();
    if (result.length > MAX_STROKES) return result;
  }
  return result;
}

/** Collapse the two sides of thin or thick walls onto one shared axis. */
function cluster(strokes: Stroke[], band: number): Stroke[] {
  const grouped: (Stroke & { low: number; high: number })[] = [];
  for (const stroke of strokes.sort((a, b) => a.axis - b.axis || a.start - b.start)) {
    const match = grouped.find(g => stroke.axis - g.low <= band && stroke.axis >= g.low &&
      Math.min(g.end, stroke.end) - Math.max(g.start, stroke.start) >= .6 * Math.min(g.end - g.start, stroke.end - stroke.start));
    if (!match) { grouped.push({ ...stroke, low: stroke.axis, high: stroke.axis }); continue; }
    match.high = stroke.axis;
    match.axis = (match.low + match.high) / 2;
    match.start = Math.min(match.start, stroke.start); match.end = Math.max(match.end, stroke.end); match.weight += stroke.weight;
  }
  return grouped;
}

function align(strokes: Stroke[], band: number): number[] {
  const axes: number[] = [];
  for (const stroke of strokes.sort((a, b) => a.axis - b.axis)) {
    const found = axes.find(x => Math.abs(stroke.axis - x) <= band);
    if (found !== undefined) stroke.axis = found;
    else axes.push(stroke.axis);
  }
  return axes;
}

function bridge(strokes: Stroke[], gap: number): { strokes: Stroke[]; bridged: boolean } {
  const result: Stroke[] = []; let bridged = false;
  for (const line of strokes.sort((a, b) => a.axis - b.axis || a.start - b.start)) {
    const previous = result.at(-1);
    if (previous && previous.axis === line.axis && line.start - previous.end <= gap) {
      if (line.start - previous.end > 2) bridged = true;
      previous.end = Math.max(previous.end, line.end); previous.weight += line.weight;
    } else result.push({ ...line });
  }
  return { strokes: result, bridged };
}

function outline(cells: number[], cols: number, xs: number[], ys: number[]): Point[][] {
  const occupied = new Set(cells), edges = new Map<string, Point[]>(), key = (p: Point) => p.join(',');
  const add = (a: Point, b: Point) => { const k = key(a); const to = edges.get(k); if (to) to.push(b); else edges.set(k, [b]); };
  for (const cell of cells) {
    const x = cell % cols, y = Math.floor(cell / cols), left = xs[x], right = xs[x + 1], top = ys[y], bottom = ys[y + 1];
    if (!occupied.has(cell - cols)) add([left, top], [right, top]);
    if (x === cols - 1 || !occupied.has(cell + 1)) add([right, top], [right, bottom]);
    if (!occupied.has(cell + cols)) add([right, bottom], [left, bottom]);
    if (x === 0 || !occupied.has(cell - 1)) add([left, bottom], [left, top]);
  }
  const loops: Point[][] = [];
  while (edges.size) {
    const firstKey = edges.keys().next().value!, start = firstKey.split(',').map(Number) as Point;
    const loop: Point[] = []; let current = start;
    // Corner-touching regions are ambiguous; do not invent a polygon through a crossing.
    for (let n = 0; n <= cells.length * 4; n++) {
      loop.push(current);
      const at = key(current), destinations = edges.get(at);
      if (!destinations || destinations.length !== 1) return [];
      const next = destinations[0]; edges.delete(at); current = next;
      if (key(current) === firstKey) break;
    }
    if (key(current) !== firstKey) return [];
    const simplified = loop.filter((p, i) => {
      const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
      return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
    });
    if (simplified.length >= 4) loops.push(simplified);
  }
  return loops;
}

/**
 * Suggestions from predominantly horizontal/vertical linework. This is deliberately
 * local, deterministic image analysis, not semantic building recognition. The caller
 * must keep review and correction mandatory before these shapes become a plan.
 */
export function detectRooms(image: DetectionImage, options: DetectionOptions): DetectionResult {
  const { width: sourceWidth, height: sourceHeight, data } = image;
  const mpp = options.metresPerPixel, gapM = options.doorGapM ?? 1.2, minArea = options.minimumRoomAreaM2 ?? 2;
  if (!Number.isInteger(sourceWidth) || !Number.isInteger(sourceHeight) || sourceWidth < 1 || sourceHeight < 1 ||
      sourceWidth * sourceHeight > 16_000_000 || data.length < sourceWidth * sourceHeight * 4)
    return empty('The drawing image is missing or too large to inspect. Use a smaller page preview.');
  if (!(Number.isFinite(mpp) && mpp > 0 && Number.isFinite(gapM) && gapM >= 0 && gapM <= 3 && Number.isFinite(minArea) && minArea > 0))
    return empty('Set a valid drawing scale and a gap limit between 0 and 3 metres before finding rooms.');
  const ratio = Math.min(1, MAX_EDGE / Math.max(sourceWidth, sourceHeight));
  const width = Math.ceil(sourceWidth * ratio), height = Math.ceil(sourceHeight * ratio), pixelMetres = mpp / ratio;
  const ink = new Uint8Array(width * height);
  // Minimum pooling preserves fine CAD strokes when a large preview is reduced.
  for (let y = 0; y < sourceHeight; y++) for (let x = 0; x < sourceWidth; x++) {
    const i = (y * sourceWidth + x) * 4, opacity = data[i + 3] / 255;
    const grey = (.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]) * opacity + 255 * (1 - opacity);
    if (grey < 165) ink[Math.floor(y * ratio) * width + Math.floor(x * ratio)] = 1;
  }
  const minimumRun = Math.max(10, .7 / pixelMetres), band = Math.max(2, Math.min(14, .25 / pixelMetres));
  const rawH = runs(ink, width, height, true, minimumRun), rawV = runs(ink, width, height, false, minimumRun);
  if (rawH.length > MAX_STROKES || rawV.length > MAX_STROKES) return empty('The sheet has too much dense linework to suggest rooms reliably. Use a cleaner floor-plan page or trace the missing spaces.');
  let horizontal = cluster(rawH, band), vertical = cluster(rawV, band);
  align(horizontal, band); align(vertical, band);
  const hJoined = bridge(horizontal, gapM / pixelMetres), vJoined = bridge(vertical, gapM / pixelMetres);
  horizontal = hJoined.strokes; vertical = vJoined.strokes;
  // Snap junctions to the shared centre axes; bridge only a wall's own permitted gap.
  const snapEnds = (lines: Stroke[], crossing: Stroke[]) => {
    for (const line of lines) for (const end of ['start', 'end'] as const) {
      let nearest = line[end], distance = band + 2;
      for (const cross of crossing) if (line.axis >= cross.start - band - 2 && line.axis <= cross.end + band + 2) {
        const d = Math.abs(cross.axis - line[end]); if (d < distance) { distance = d; nearest = cross.axis; }
      }
      line[end] = nearest;
    }
  };
  snapEnds(horizontal, vertical); snapEnds(vertical, horizontal);
  // A one-pixel exterior ring also lets a real wall coincide with one cropped page edge.
  const xs = [...new Set([-1, ...vertical.map(s => s.axis), width])].sort((a, b) => a - b);
  const ys = [...new Set([-1, ...horizontal.map(s => s.axis), height])].sort((a, b) => a - b);
  if (xs.length > MAX_AXES || ys.length > MAX_AXES) return empty('Too many possible wall lines were found. Use a cleaner plan sheet or trace selected rooms.');
  const cols = xs.length - 1, rows = ys.length - 1;
  if (cols < 2 || rows < 2) return empty('No enclosed rooms found. This detector needs mostly horizontal and vertical walls; you can add rooms manually.');
  const walls = [
    ...horizontal.map(s => ({ a: [s.start / ratio, s.axis / ratio] as Point, b: [s.end / ratio, s.axis / ratio] as Point })),
    ...vertical.map(s => ({ a: [s.axis / ratio, s.start / ratio] as Point, b: [s.axis / ratio, s.end / ratio] as Point })),
  ];
  const hBlocked = (axis: number, left: number, right: number) => horizontal.some(s => s.axis === axis && s.start <= left + .5 && s.end >= right - .5);
  const vBlocked = (axis: number, top: number, bottom: number) => vertical.some(s => s.axis === axis && s.start <= top + .5 && s.end >= bottom - .5);
  const seen = new Uint8Array(cols * rows), rooms: DetectionResult['rooms'] = [], ambiguousIslands: Point[][] = []; let rejectedHoles = false, ignoredSmallObjects = false;
  for (let first = 0; first < seen.length; first++) {
    if (seen[first]) continue;
    const cells = [first]; seen[first] = 1; let outside = false;
    for (let n = 0; n < cells.length; n++) {
      const cell = cells[n], x = cell % cols, y = Math.floor(cell / cols);
      if (x === 0 || x === cols - 1 || y === 0 || y === rows - 1) outside = true;
      const visit = (next: number, blocked: boolean) => { if (!blocked && !seen[next]) { seen[next] = 1; cells.push(next); } };
      if (x > 0) visit(cell - 1, vBlocked(xs[x], ys[y], ys[y + 1]));
      if (x < cols - 1) visit(cell + 1, vBlocked(xs[x + 1], ys[y], ys[y + 1]));
      if (y > 0) visit(cell - cols, hBlocked(ys[y], xs[x], xs[x + 1]));
      if (y < rows - 1) visit(cell + cols, hBlocked(ys[y + 1], xs[x], xs[x + 1]));
    }
    if (outside) continue;
    const loops = outline(cells, cols, xs, ys).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
    if (!loops.length) continue;
    const largeHoles = loops.slice(1).filter(loop => Math.abs(area(loop)) * pixelMetres ** 2 >= minArea);
    if (largeHoles.length) { ambiguousIslands.push(...largeHoles.map(loop => loop.map(([x,y]) => [x / ratio, y / ratio] as Point))); rejectedHoles = true; continue; }
    if (loops.length > 1) ignoredSmallObjects = true;
    const points = loops[0], areaM2 = Math.abs(area(points)) * pixelMetres ** 2;
    if (areaM2 < minArea || points.length > 100) continue;
    const xValues = points.map(p => p[0]), yValues = points.map(p => p[1]);
    // Avoid treating the sheet border as a room. Inner title blocks still need review.
    if (Math.min(...xValues) < width * .04 && Math.max(...xValues) > width * .96 && Math.min(...yValues) < height * .04 && Math.max(...yValues) > height * .96) continue;
    rooms.push({ points: points.map(([x, y]) => [x / ratio, y / ratio]), areaM2 });
    if (rooms.length >= MAX_ROOMS) break;
  }
  const notes = ['Suggested wall centre lines and room outlines need review. Room use, doors and entrances are not inferred.'];
  if (hJoined.bridged || vJoined.bridged) notes.push(`Gaps up to ${gapM} m were closed to find rooms. Check these boundaries and mark the real door openings.`);
  if (rejectedHoles) notes.push('Some spaces surround enclosed objects. Their inner outlines could be furniture or cores, so both were withheld. Add or correct these room boundaries manually.');
  if (ignoredSmallObjects) notes.push('Small enclosed objects inside rooms were ignored. Check columns and other obstacles separately.');
  if (rooms.length >= MAX_ROOMS) notes.push('The first 160 room suggestions are shown. Use one floor at a time.');
  if (!rooms.length) notes.push('No enclosed rooms found. Try a larger gap limit, a cleaner page, or add room outlines manually.');
  const supported = rooms.filter(room => !ambiguousIslands.some(hole => room.points.every(point => pointInPolygon(point, hole) || polygonEdges(hole).some(edge => distPointSeg(point, edge) < .001))));
  return { rooms: supported, walls, notes };
}
