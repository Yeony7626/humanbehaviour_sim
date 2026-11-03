import { isSimplePolygon, pointInPolygon } from '@behavior-sim/sim-core';
import type { DetectionImage } from './detectRooms';
import type { Point } from './pdfDraft';

export interface FurnitureResult { items: { points: Point[] }[]; notes: string[] }
const signedArea = (p: Point[]) => p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]; return n + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;

function regular(axes: number[]): boolean {
  const gaps = axes.slice(1).map((x, i) => x - axes[i]);
  const average = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return average > 0 && gaps.every(gap => Math.abs(gap - average) <= Math.max(2, average * .3));
}

/** Miniature regular grids are finish tags, not footprints. Kept deliberately separate from object shape. */
function descriptionGrid(ink: Uint8Array, stride: number, x0: number, y0: number, x1: number, y1: number): boolean {
  const axes = (horizontal: boolean): number[] => {
    const result: number[] = []; let previous = -3;
    for (let a = horizontal ? y0 : x0; a <= (horizontal ? y1 : x1); a++) {
      let n = 0; const start = horizontal ? x0 : y0, end = horizontal ? x1 : y1;
      for (let b = start; b <= end; b++) n += ink[horizontal ? a * stride + b : b * stride + a];
      if (n / (end - start + 1) < .85) continue;
      if (a - previous > 2) result.push(a);
      previous = a;
    }
    return result;
  };
  const h = axes(true), v = axes(false);
  return (h.length >= 3 && v.length >= 5 || h.length >= 5 && v.length >= 3) && regular(h) && regular(v);
}

/** A finish tag can touch furniture at a corner; its component's overall box no longer looks like a grid. */
function joinedDescriptionGrid(ink: Uint8Array, stride: number, x0: number, y0: number, x1: number, y1: number, pm: number): boolean {
  const groups: { top: number; bottom: number; axes: number[] }[] = [];
  const minimum = Math.max(8, .12 / pm), maximum = 1.2 / pm;
  for (let x = x0; x <= x1; x++) {
    let start = -1;
    for (let y = y0; y <= y1 + 1; y++) {
      if (y <= y1 && ink[y * stride + x]) { if (start < 0) start = y; continue; }
      if (start >= 0 && y - start >= minimum && y - start <= maximum) {
        const group = groups.find(g => Math.abs(g.top - start) <= 2 && Math.abs(g.bottom - (y - 1)) <= 2);
        if (group) { if (x - group.axes.at(-1)! > 2) group.axes.push(x); }
        else groups.push({ top: start, bottom: y - 1, axes: [x] });
      }
      start = -1;
    }
  }
  return groups.some(group => {
    if (group.axes.length < 5 || !regular(group.axes)) return false;
    const left = group.axes[0], right = group.axes.at(-1)!;
    if ((right - left) * pm > 3) return false;
    const rows: number[] = []; let last = -3;
    for (let y = group.top; y <= group.bottom; y++) {
      let count = 0; for (let x = left; x <= right; x++) count += ink[y * stride + x];
      if (count / (right - left + 1) < .85) continue;
      if (y - last > 2) rows.push(y);
      last = y;
    }
    return rows.length >= 3 && regular(rows);
  });
}

function simplify(points: Point[], tolerance: number): Point[] {
  const reduce = (p: Point[]): Point[] => {
    if (p.length <= 2) return p;
    const a = p[0], b = p.at(-1)!, dx = b[0] - a[0], dy = b[1] - a[1], dd = dx * dx + dy * dy;
    let distance = tolerance, at = -1;
    for (let i = 1; i < p.length - 1; i++) {
      const t = dd ? Math.max(0, Math.min(1, ((p[i][0] - a[0]) * dx + (p[i][1] - a[1]) * dy) / dd)) : 0;
      const d = Math.hypot(p[i][0] - a[0] - t * dx, p[i][1] - a[1] - t * dy);
      if (d > distance) { distance = d; at = i; }
    }
    return at < 0 ? [a, b] : [...reduce(p.slice(0, at + 1)).slice(0, -1), ...reduce(p.slice(at))];
  };
  const split = Math.floor(points.length / 2);
  return [...reduce(points.slice(0, split + 1)).slice(0, -1), ...reduce([...points.slice(split), points[0]]).slice(0, -1)];
}

/** Trace the outer pixel boundary; retain concavities and ignore interior furniture detail. */
function footprint(cells: number[], width: number): Point[] | undefined {
  const occupied = new Set(cells), edges = new Map<string, Point[]>(), key = (p: Point) => `${p[0]},${p[1]}`;
  const add = (a: Point, b: Point) => { const k = key(a), list = edges.get(k); if (list) list.push(b); else edges.set(k, [b]); };
  for (const cell of cells) {
    const x = cell % width, y = Math.floor(cell / width);
    if (!occupied.has(cell - width)) add([x, y], [x + 1, y]);
    if (x === width - 1 || !occupied.has(cell + 1)) add([x + 1, y], [x + 1, y + 1]);
    if (!occupied.has(cell + width)) add([x + 1, y + 1], [x, y + 1]);
    if (x === 0 || !occupied.has(cell - 1)) add([x, y + 1], [x, y]);
  }
  // The uppermost boundary belongs to the exterior. Interior drawing details can
  // contain corner contacts; they must not invalidate an otherwise clean perimeter.
  const start = [...edges.keys()].map(k => k.split(',').map(Number) as Point).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
  if (!start) return undefined;
  const first = key(start); let current = start; const loop: Point[] = [];
  for (let n = 0; n < cells.length * 4 + 4; n++) {
    loop.push(current); const k = key(current), next = edges.get(k);
    // Corner-only contacts on the perimeter have no single unambiguous footprint.
    if (!next || next.length !== 1) return undefined;
    current = next[0]; edges.delete(k);
    if (key(current) === first) return loop;
  }
  return undefined;
}

/**
 * Footprints from a drawing layer explicitly selected as furniture. This is not a
 * general image classifier: names, object types, heights and completeness require review.
 */
export function extractFurniture(image: DetectionImage, options: { metresPerPixel: number }): FurnitureResult {
  const { width: sw, height: sh, data } = image, mpp = options.metresPerPixel;
  const empty = (note: string): FurnitureResult => ({ items: [], notes: [note] });
  if (!Number.isInteger(sw) || !Number.isInteger(sh) || sw < 1 || sh < 1 || sw * sh > 16_000_000 || data.length < sw * sh * 4)
    return empty('The furniture image is missing or too large to inspect.');
  if (!(Number.isFinite(mpp) && mpp > 0)) return empty('Set the drawing scale before finding furniture.');
  const ratio = Math.min(1, 1800 / Math.max(sw, sh)), width = Math.ceil(sw * ratio), height = Math.ceil(sh * ratio), pm = mpp / ratio;
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const i = (y * sw + x) * 4, alpha = data[i + 3] / 255;
    if ((.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]) * alpha + 255 * (1 - alpha) < 165)
      ink[Math.floor(y * ratio) * width + Math.floor(x * ratio)] = 1;
  }
  // One-pixel dilation closes tiny print gaps and turns diagonal contacts into traceable edges.
  // The footprint is explicitly approximate; this adds at most one analysis pixel at its edge.
  const joined = new Uint8Array(ink.length);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x; if (!ink[i]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) joined[i + dy * width + dx] = 1;
  }
  const seen = new Uint8Array(ink.length), queue = new Int32Array(ink.length), items: FurnitureResult['items'] = [];
  let grids = 0, joinedGrids = 0, uncertain = 0;
  for (let first = 0; first < joined.length; first++) {
    if (!joined[first] || seen[first]) continue;
    let count = 1; queue[0] = first; seen[first] = 1;
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    for (let n = 0; n < count; n++) {
      const cell = queue[n], x = cell % width, y = Math.floor(cell / width);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const next of [cell - width, cell + width, ...(x > 0 ? [cell - 1] : []), ...(x < width - 1 ? [cell + 1] : [])]) {
        if (next < 0 || next >= joined.length || !joined[next] || seen[next]) continue;
        seen[next] = 1; queue[count++] = next;
      }
    }
    const w = (x1 - x0) * pm, h = (y1 - y0) * pm;
    if (Math.min(w, h) < .12 || Math.max(w, h) > 12 || w * h < .025 || w * h > 50) continue;
    if (descriptionGrid(ink, width, x0 + 1, y0 + 1, x1 - 1, y1 - 1)) { grids++; continue; }
    if (joinedDescriptionGrid(ink, width, x0 + 1, y0 + 1, x1 - 1, y1 - 1, pm)) { joinedGrids++; continue; }
    const boundary = footprint(Array.from(queue.subarray(0, count)), width);
    if (!boundary) { uncertain++; continue; }
    const points = simplify(boundary, Math.max(1, .015 / pm)).map(([x, y]): Point => [x / ratio, y / ratio]);
    if (points.length < 3 || points.length > 128 || !isSimplePolygon(points) || Math.abs(signedArea(points)) * mpp ** 2 < .025) { uncertain++; continue; }
    items.push({ points });
    if (items.length >= 600) break;
  }
  // A monitor/handle inside a desk's outer footprint is drawing detail, not a second obstacle.
  items.sort((a, b) => Math.abs(signedArea(b.points)) - Math.abs(signedArea(a.points)));
  const separate = items.filter((item, index) => !items.slice(0, index).some(outer => item.points.every(point => pointInPolygon(point, outer.points))));
  const notes = ['Furniture footprints come from the selected drawing layers. Check their outlines, names, heights and missing objects; touching symbols may be grouped. Seats and desks are not classified automatically.'];
  if (grids) notes.push(`${grids} regular description grids were excluded.`);
  if (joinedGrids) notes.push(`${joinedGrids} ${joinedGrids === 1 ? 'outline joined to a description grid was' : 'outlines joined to description grids were'} omitted; add the missing furniture after checking the drawing.`);
  if (uncertain) notes.push(`${uncertain} ambiguous outlines were omitted.`);
  if (items.length >= 600) notes.push('The first 600 furniture outlines are shown. Select a smaller plan area if needed.');
  return { items: separate, notes };
}
