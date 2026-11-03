import { describe, expect, it } from 'vitest';
import { detectRooms, type DetectionImage } from '../src/import/pdf/detectRooms';
import { buildPdfPlan, type Point } from '../src/import/pdf/pdfDraft';

function drawing(width = 320, height = 240) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const line = (x1: number, y1: number, x2: number, y2: number, thickness = 1, grey = 0) => {
    for (let y = Math.max(0, Math.min(y1, y2) - Math.floor(thickness / 2)); y <= Math.min(height - 1, Math.max(y1, y2) + Math.floor(thickness / 2)); y++)
      for (let x = Math.max(0, Math.min(x1, x2) - Math.floor(thickness / 2)); x <= Math.min(width - 1, Math.max(x1, x2) + Math.floor(thickness / 2)); x++) {
        const i = (y * width + x) * 4; data[i] = data[i + 1] = data[i + 2] = grey;
      }
  };
  const rect = (x1: number, y1: number, x2: number, y2: number, thickness = 1) => {
    line(x1, y1, x2, y1, thickness); line(x2, y1, x2, y2, thickness); line(x2, y2, x1, y2, thickness); line(x1, y2, x1, y1, thickness);
  };
  return { image: { width, height, data } satisfies DetectionImage, line, rect };
}
const options = { metresPerPixel: .05 };
const sharedX = (rooms: { points: Point[] }[]) => rooms[0].points.map(p => p[0]).filter(x => rooms[1].points.some(p => p[0] === x));

describe('local PDF wall and room suggestions', () => {
  it('finds two rooms with exactly shared wall axes and keeps metre scale', () => {
    const d = drawing(); d.rect(30, 30, 290, 210); d.line(160, 30, 160, 210);
    const found = detectRooms(d.image, options);
    expect(found.rooms).toHaveLength(2);
    for (const room of found.rooms) expect(room.areaM2).toBeCloseTo(58.5);
    expect(sharedX(found.rooms)).toContain(160);
    const imported = buildPdfPlan({ name: 'Detected floor', width: 320, height: 240, metresPerPixel: .05, floor: 'ground',
      rooms: found.rooms.map((r, i) => ({ id: `room${i}`, name: `Room ${i}`, tag: 'lobby', points: r.points })),
      openings: [{ id: 'entry', kind: 'entrance', points: [[30, 80], [30, 100]] }, { id: 'door', kind: 'door', points: [[160, 80], [160, 100]] }], access: [] });
    expect(imported.ok).toBe(true);
  });
  it('closes a door-sized gap only when the user gap limit permits it', () => {
    const d = drawing(); d.rect(30, 30, 290, 210); d.line(160, 30, 160, 90); d.line(160, 110, 160, 210);
    const bridged = detectRooms(d.image, options);
    expect(bridged.rooms).toHaveLength(2); expect(bridged.notes.join(' ')).toMatch(/Gaps up to 1.2 m/);
    expect(detectRooms(d.image, { ...options, doorGapM: .3 }).rooms).toHaveLength(1);
  });
  it('preserves an L-shaped room instead of inflating it to a rectangle', () => {
    const d = drawing(); d.rect(30, 30, 290, 210); d.line(160, 30, 160, 120); d.line(160, 120, 290, 120);
    const found = detectRooms(d.image, options);
    expect(found.rooms).toHaveLength(2); expect(found.rooms.map(r => r.points.length).sort()).toEqual([4, 6]);
    expect(found.rooms.reduce((sum, r) => sum + r.areaM2, 0)).toBeCloseTo(117);
  });
  it('collapses thick scanned walls and isolated speckle without adding rooms', () => {
    const d = drawing(); d.rect(30, 30, 290, 210, 5); d.line(160, 30, 160, 210, 5);
    for (let n = 0; n < 200; n++) d.line((n * 71) % 320, (n * 37) % 240, (n * 71) % 320, (n * 37) % 240, 1, 100);
    const found = detectRooms(d.image, options); expect(found.rooms).toHaveLength(2); expect(sharedX(found.rooms)).toContain(160);
  });
  it('collapses double-line wall drawings to shared centres', () => {
    const d = drawing(); d.rect(28, 28, 292, 212); d.rect(32, 32, 288, 208); d.line(158, 30, 158, 210); d.line(162, 30, 162, 210);
    const found = detectRooms(d.image, options); expect(found.rooms).toHaveLength(2); expect(sharedX(found.rooms)).toContain(160);
  });
  it('does not call a blank page, text-sized marks, or a sheet border a room', () => {
    const d = drawing(); expect(detectRooms(d.image, options).rooms).toHaveLength(0);
    for (let x = 20; x < 300; x += 16) d.rect(x, 30, x + 5, 36);
    expect(detectRooms(d.image, options).rooms).toHaveLength(0);
    const frame = drawing(); frame.rect(3, 3, 316, 236);
    expect(detectRooms(frame.image, options).rooms).toHaveLength(0);
  });
  it('rejects invalid scale and oversize inputs without allocating work buffers', () => {
    const d = drawing(); expect(detectRooms(d.image, { metresPerPixel: NaN }).notes.join(' ')).toMatch(/valid drawing scale/);
    expect(detectRooms({ width: 100_000, height: 100_000, data: new Uint8ClampedArray() }, options).notes.join(' ')).toMatch(/too large/);
    expect(detectRooms(d.image, { ...options, doorGapM: 100 }).rooms).toHaveLength(0);
  });
  it('is deterministic and never changes the source pixels', () => {
    const d = drawing(); d.rect(30, 30, 290, 210); const before = d.image.data.slice();
    expect(detectRooms(d.image, options)).toEqual(detectRooms(d.image, options)); expect(d.image.data).toEqual(before);
  });
  it('withholds nested enclosures rather than calling a core or furniture a confirmed room', () => {
    const d = drawing(); d.rect(30, 30, 290, 210); d.rect(100, 80, 200, 160);
    const found = detectRooms(d.image, options); expect(found.rooms).toHaveLength(0); expect(found.notes.join(' ')).toMatch(/furniture or cores/);
  });
  it('does not drop the surrounding room and then suggest only the desk island', () => {
    const d = drawing(); d.rect(30,30,290,210); d.rect(100,80,160,120);
    expect(detectRooms(d.image, options).rooms).toEqual([]);
  });
  it('keeps returned coordinates in the original preview after bounded image reduction', () => {
    const d = drawing(1600, 1200); d.rect(160, 160, 1440, 1040); d.line(800, 160, 800, 1040);
    const found = detectRooms(d.image, { metresPerPixel: .01 });
    expect(found.rooms).toHaveLength(2);
    for (const room of found.rooms) expect(room.areaM2).toBeCloseTo(56.32, 0);
    expect(sharedX(found.rooms).some(x => Math.abs(x - 800) < 2)).toBe(true);
  });
  it('can find a room touching one cropped page edge without treating all boundary cells as outside', () => {
    const d = drawing(); d.rect(0, 30, 200, 210);
    const found = detectRooms(d.image, options);
    expect(found.rooms).toHaveLength(1); expect(found.rooms[0].areaM2).toBeCloseTo(90);
  });
});
