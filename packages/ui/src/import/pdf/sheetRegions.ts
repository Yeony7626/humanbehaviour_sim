import type { DetectionImage } from './detectRooms';

export interface SheetText { text: string; x: number; y: number; width: number; height: number }
export interface PlanRegion { x: number; y: number; width: number; height: number; reason: string }
export interface PlanRegions { regions: PlanRegion[]; notes: string[] }
export type RegionResult = PlanRegions;
type Stroke = { horizontal: boolean; axis: number; start: number; end: number; low: number; high: number };
const MAX_EDGE = 1000, MAX_RAW_STROKES = 12_000, MAX_LINES = 1600;
const noRegions = (note: string): PlanRegions => ({ regions: [], notes: [note] });
const roomWord = /\b(?:LOBBY|OFFICE|MEETING|CONFERENCE|KITCHEN|BEDROOM|LIVING|DINING|WASHROOM|RESTROOM|TOILET|CORRIDOR|RECEPTION|STORAGE|STAIR|LAUNDRY|WC)\b/i;
const sheetWord = /\b(?:SCHEDULE|LEGEND|GENERAL\s+NOTES|DRAWING\s+INDEX|REVISION\s+(?:HISTORY|TABLE)|SHEET\s+INDEX)\b/i;

function strokes(ink: Uint8Array, width: number, height: number, horizontal: boolean, minimum: number): Stroke[] {
  const across = horizontal ? width : height, rows = horizontal ? height : width, result: Stroke[] = [];
  for (let row = 0; row < rows; row++) {
    let first = -1, last = -1, count = 0;
    const flush = () => {
      if (last - first + 1 >= minimum && count / (last - first + 1) >= .82)
        result.push({ horizontal, axis: row, start: first, end: last, low: row, high: row });
      first = -1; last = -1; count = 0;
    };
    for (let col = 0; col < across; col++) {
      if (ink[horizontal ? row * width + col : col * width + row]) { if (first < 0) first = col; last = col; count++; }
      else if (first >= 0 && col - last > 1) flush();
    }
    if (first >= 0) flush();
    if (result.length > MAX_RAW_STROKES) break;
  }
  return result;
}

function collapse(lines: Stroke[], band: number): Stroke[] {
  const out: Stroke[] = [];
  for (const line of lines) {
    const same = out.find(candidate => line.axis - candidate.low <= band &&
      Math.min(candidate.end, line.end) - Math.max(candidate.start, line.start) >= .75 * Math.min(candidate.end - candidate.start, line.end - line.start));
    if (!same) out.push({ ...line });
    else { same.high = line.high; same.axis = (same.low + same.high) / 2; same.start = Math.min(same.start, line.start); same.end = Math.max(same.end, line.end); }
    if (out.length > MAX_LINES) break;
  }
  return out;
}
function box(line: Stroke) {
  return line.horizontal ? { x0: line.start, x1: line.end, y0: line.axis, y1: line.axis }
    : { x0: line.axis, x1: line.axis, y0: line.start, y1: line.end };
}
function regularAxes(lines: Stroke[]): boolean {
  const axes = [...new Set(lines.map(line => line.axis))].sort((a, b) => a - b);
  if (axes.length < 4) return false;
  const gaps = axes.slice(1).map((axis, i) => axis - axes[i]);
  const average = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return average > 0 && gaps.filter(gap => Math.abs(gap - average) / average < .25).length >= gaps.length * .8;
}

/**
 * Candidate drawing areas, not semantic recognition. Long connected linework is
 * separated from detached notes, regular schedule grids and sheet borders. The
 * caller must let the user choose/adjust a region or use the whole sheet.
 */
export function suggestPlanRegions(image: DetectionImage, texts: SheetText[] = []): PlanRegions {
  const { width: sourceWidth, height: sourceHeight, data } = image;
  if (!Number.isInteger(sourceWidth) || !Number.isInteger(sourceHeight) || sourceWidth < 1 || sourceHeight < 1 ||
      sourceWidth * sourceHeight > 16_000_000 || data.length < sourceWidth * sourceHeight * 4)
    return noRegions('The sheet preview is missing or too large to inspect. Choose the plan area manually.');
  const ratio = Math.min(1, MAX_EDGE / Math.max(sourceWidth, sourceHeight));
  const width = Math.ceil(sourceWidth * ratio), height = Math.ceil(sourceHeight * ratio), short = Math.min(width, height);
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < sourceHeight; y++) for (let x = 0; x < sourceWidth; x++) {
    const i = (y * sourceWidth + x) * 4, alpha = data[i + 3] / 255;
    const grey = (.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]) * alpha + 255 * (1 - alpha);
    if (grey < 170) ink[Math.floor(y * ratio) * width + Math.floor(x * ratio)] = 1;
  }
  const minimum = Math.max(12, short * .025), band = Math.max(2, Math.min(8, short * .008));
  const rawH = strokes(ink, width, height, true, minimum), rawV = strokes(ink, width, height, false, minimum);
  if (rawH.length > MAX_RAW_STROKES || rawV.length > MAX_RAW_STROKES)
    return noRegions('This sheet contains dense linework. Choose the floor-plan area manually.');
  // Remove long perimeter rules before grouping: title-block grids often touch them.
  const lines = [...collapse(rawH, band), ...collapse(rawV, band)].filter(line => {
    const across = line.horizontal ? width : height, perpendicular = line.horizontal ? height : width;
    return !((line.axis < perpendicular * .04 || line.axis > perpendicular * .96) && line.end - line.start > across * .9);
  });
  if (lines.length > MAX_LINES) return noRegions('Too many separate lines were found. Choose the floor-plan area manually.');
  const parents = lines.map((_, i) => i);
  const root = (i: number): number => { while (parents[i] !== i) { parents[i] = parents[parents[i]]; i = parents[i]; } return i; };
  const boxes = lines.map(box), join = Math.max(4, short * .018);
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.x0 <= b.x1 + join && b.x0 <= a.x1 + join && a.y0 <= b.y1 + join && b.y0 <= a.y1 + join) parents[root(j)] = root(i);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < lines.length; i++) { const key = root(i); if (!groups.has(key)) groups.set(key, []); groups.get(key)!.push(i); }
  const candidates: (PlanRegion & { score: number })[] = []; let rejectedGrid = false, rejectedNotes = false;
  for (const indices of groups.values()) {
    const group = indices.map(i => lines[i]), h = group.filter(line => line.horizontal), v = group.filter(line => !line.horizontal);
    if (h.length < 2 || v.length < 2) continue;
    const selectedBoxes = indices.map(i => boxes[i]);
    const x0 = Math.min(...selectedBoxes.map(b => b.x0)), x1 = Math.max(...selectedBoxes.map(b => b.x1));
    const y0 = Math.min(...selectedBoxes.map(b => b.y0)), y1 = Math.max(...selectedBoxes.map(b => b.y1));
    const w = x1 - x0, hgt = y1 - y0, area = w * hgt;
    if (w < minimum * 2.5 || hgt < minimum * 2.5 || area < width * height * .006) continue;
    if (x0 < width * .04 && x1 > width * .96 && y0 < height * .04 && y1 > height * .96) continue;
    const inside = texts.filter(t => {
      if (![t.x, t.y, t.width, t.height].every(Number.isFinite)) return false;
      const x = (t.x + t.width / 2) * ratio, y = (t.y + t.height / 2) * ratio;
      return x >= x0 - join && x <= x1 + join && y >= y0 - join && y <= y1 + join;
    });
    const roomLabels = inside.filter(t => roomWord.test(t.text));
    const sheetLabels = inside.filter(t => sheetWord.test(t.text));
    const fullH = h.filter(line => line.end - line.start >= w * .85), fullV = v.filter(line => line.end - line.start >= hgt * .85);
    // Repeated rows spanning almost the whole component are schedule evidence.
    const denseGrid = fullH.length >= 7 && fullV.length >= 2 && fullH.length >= h.length * .7 && regularAxes(fullH) ||
      fullV.length >= 7 && fullH.length >= 2 && fullV.length >= v.length * .7 && regularAxes(fullV);
    const titledGrid = sheetLabels.length > 0 && fullH.length >= 3 && fullV.length >= 2;
    if ((denseGrid && !roomLabels.length) || titledGrid) { rejectedGrid = true; continue; }
    if (inside.reduce((n, t) => n + t.text.length, 0) > 220 && !roomLabels.length && group.length <= 8) { rejectedNotes = true; continue; }
    // Keep wall context outside the crop; a tight rectangle can look like a sheet border to room detection.
    const padding = Math.max(8, Math.max(w, hgt) * .06);
    const left = Math.max(0, x0 - padding), top = Math.max(0, y0 - padding);
    const right = Math.min(width, x1 + padding), bottom = Math.min(height, y1 + padding);
    candidates.push({ x: left / ratio, y: top / ratio, width: (right - left) / ratio, height: (bottom - top) / ratio,
      score: area * (1 + Math.min(roomLabels.length, 8) * .08 + Math.min(group.length, 30) * .006),
      reason: roomLabels.length ? 'Connected wall-like lines with room labels.' : 'Connected horizontal and vertical drawing lines.' });
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  // A detached core/room inside a floor boundary is part of that plan, not another drawing option.
  const separate = candidates.filter((candidate, i) => !candidates.slice(0, i).some(outer =>
    candidate.x >= outer.x && candidate.y >= outer.y && candidate.x + candidate.width <= outer.x + outer.width &&
    candidate.y + candidate.height <= outer.y + outer.height));
  const notes = ['These are drawing-area suggestions. Check the crop before using it; diagrams and unusual schedules can resemble plans.'];
  if (rejectedGrid) notes.push('Regular schedule grids or titled tables were excluded. Use a manual crop if the floor plan was excluded too.');
  if (rejectedNotes) notes.push('Text-heavy note boxes were excluded.');
  if (!separate.length) notes.push('No clear plan area was found. Select its corners manually, or use the whole page.');
  if (separate.length > 8) notes.push('The eight largest drawing areas are shown.');
  return { regions: separate.slice(0, 8).map(({ score: _score, ...region }) => region), notes };
}
