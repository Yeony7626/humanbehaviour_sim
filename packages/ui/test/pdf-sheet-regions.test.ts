import { describe, expect, it } from 'vitest';
import { suggestPlanRegions, type PlanRegion } from '../src/import/pdf/sheetRegions';

function drawing(width = 800, height = 600) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const line = (x1: number, y1: number, x2: number, y2: number, thickness = 1) => {
    const half = Math.floor(thickness / 2);
    for (let y = Math.max(0, Math.min(y1, y2) - half); y <= Math.min(height - 1, Math.max(y1, y2) + half); y++)
      for (let x = Math.max(0, Math.min(x1, x2) - half); x <= Math.min(width - 1, Math.max(x1, x2) + half); x++) {
        const i = (y * width + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0;
      }
  };
  const rect = (x0: number, y0: number, x1: number, y1: number, t = 1) => {
    line(x0, y0, x1, y0, t); line(x1, y0, x1, y1, t); line(x1, y1, x0, y1, t); line(x0, y1, x0, y0, t);
  };
  return { image: { width, height, data }, line, rect };
}
const contains = (region: PlanRegion, x: number, y: number) => x >= region.x && x <= region.x + region.width && y >= region.y && y <= region.y + region.height;

describe('plan regions on information-heavy sheets', () => {
  it('separates a floor plan from a note block, schedule grid and outer sheet border', () => {
    const d = drawing(); d.rect(5, 5, 794, 594); d.rect(50, 70, 490, 420); d.line(270, 70, 270, 420); d.line(270, 240, 490, 240);
    d.rect(560, 70, 750, 270); for (let y = 95; y < 270; y += 25) d.line(560, y, 750, y); d.line(620, 70, 620, 270);
    for (let y = 340; y < 460; y += 14) for (let x = 560; x < 740; x += 10) d.rect(x, y, x + 4, y + 6);
    const result = suggestPlanRegions(d.image);
    expect(result.regions).toHaveLength(1); expect(contains(result.regions[0], 50, 70)).toBe(true); expect(contains(result.regions[0], 490, 420)).toBe(true);
    expect(contains(result.regions[0], 560, 70)).toBe(false); expect(result.notes.join(' ')).toMatch(/schedule grids/);
  });
  it('keeps separate floor-plan options available and ranks larger area first', () => {
    const d = drawing(); d.rect(50, 60, 340, 400); d.line(200, 60, 200, 400);
    d.rect(430, 80, 730, 320); d.line(430, 200, 730, 200);
    const result = suggestPlanRegions(d.image);
    expect(result.regions).toHaveLength(2); expect(result.regions[0].x).toBeLessThan(100); expect(result.regions[1].x).toBeGreaterThan(400);
  });
  it('does not crop a standalone plan down to its smaller inner rooms', () => {
    const d = drawing(); d.rect(40, 45, 760, 555); d.rect(300, 200, 480, 390);
    const result = suggestPlanRegions(d.image);
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0].width).toBeGreaterThan(720); expect(result.regions[0].height).toBeGreaterThan(510);
    expect(contains(result.regions[0], 40, 45)).toBe(true); expect(contains(result.regions[0], 760, 555)).toBe(true);
  });
  it('groups L-shaped linework and modest door gaps on a noisy scan', () => {
    const d = drawing();
    d.line(80, 80, 430, 80, 5); d.line(430, 80, 430, 260, 5); d.line(430, 260, 260, 260, 5);
    d.line(260, 260, 260, 450, 5); d.line(260, 450, 80, 450, 5); d.line(80, 450, 80, 270, 5); d.line(80, 260, 80, 80, 5);
    for (let i = 0; i < 400; i++) d.line(i * 17 % 800, i * 31 % 600, i * 17 % 800, i * 31 % 600);
    const result = suggestPlanRegions(d.image); expect(result.regions).toHaveLength(1);
    expect(contains(result.regions[0], 80, 80)).toBe(true); expect(contains(result.regions[0], 430, 450)).toBe(true);
  });
  it('uses schedule headings to reject even a sparse table', () => {
    const d = drawing(); d.rect(50, 60, 420, 450); d.line(250, 60, 250, 450);
    d.rect(550, 80, 760, 350); d.line(550, 160, 760, 160); d.line(550, 250, 760, 250);
    const result = suggestPlanRegions(d.image, [{ text: 'DOOR SCHEDULE', x: 570, y: 100, width: 120, height: 14 }]);
    expect(result.regions).toHaveLength(1); expect(result.regions[0].x).toBeLessThan(50);
  });
  it('keeps a repetitive room layout when room labels support it', () => {
    const d = drawing(); d.rect(60, 60, 700, 540); for (let y = 120; y < 540; y += 60) d.line(60, y, 700, y); d.line(380, 60, 380, 540);
    const result = suggestPlanRegions(d.image, [{ text: 'OFFICE 102', x: 120, y: 85, width: 100, height: 14 }]);
    expect(result.regions).toHaveLength(1); expect(result.regions[0].reason).toMatch(/room labels/);
  });
  it('rejects a dense prose box without treating it as a room', () => {
    const d = drawing(); d.rect(100, 100, 700, 500);
    const result = suggestPlanRegions(d.image, [{ text: 'The contractor shall verify all dimensions and coordinate the work. '.repeat(6), x: 130, y: 130, width: 400, height: 80 }]);
    expect(result.regions).toHaveLength(0); expect(result.notes.join(' ')).toMatch(/note boxes/);
  });
  it('returns manual selection guidance for blank, frame-only and invalid images', () => {
    const d = drawing(); expect(suggestPlanRegions(d.image).regions).toHaveLength(0);
    d.rect(5, 5, 794, 594); expect(suggestPlanRegions(d.image).regions).toHaveLength(0);
    expect(suggestPlanRegions({ width: 99_999, height: 99_999, data: new Uint8ClampedArray() }).notes.join(' ')).toMatch(/too large/);
  });
  it('returns source coordinates after reduction and is deterministic without mutation', () => {
    const d = drawing(1600, 1200); d.rect(160, 160, 1100, 1000); d.line(650, 160, 650, 1000);
    const before = d.image.data.slice(), result = suggestPlanRegions(d.image);
    expect(result.regions).toHaveLength(1); expect(result.regions[0].x).toBeLessThan(160); expect(result.regions[0].x + result.regions[0].width).toBeGreaterThan(1100);
    expect(suggestPlanRegions(d.image)).toEqual(result); expect(Buffer.from(d.image.data).equals(Buffer.from(before))).toBe(true);
  });
});
