import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { pointInPolygon } from '@behavior-sim/sim-core';
import { extractFurniture } from '../src/import/pdf/detectFurniture';
import type { DetectionImage } from '../src/import/pdf/detectRooms';
import actualCrops from './fixtures/pdf-furniture-crops.json';

function drawing(width = 240, height = 160) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const ink = (x: number, y: number) => { const i = (y * width + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; };
  const line = (x: number, y: number, ex: number, ey: number) => {
    const n = Math.max(Math.abs(ex - x), Math.abs(ey - y));
    for (let i = 0; i <= n; i++) ink(Math.round(x + (ex - x) * i / (n || 1)), Math.round(y + (ey - y) * i / (n || 1)));
  };
  const polygon = (points: number[][]) => points.forEach((p, i) => { const q = points[(i + 1) % points.length]; line(p[0], p[1], q[0], q[1]); });
  return { image: { width, height, data } as DetectionImage, line, polygon };
}
const area = (p: number[][]) => Math.abs(p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]; return n + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);

describe('isolated furniture footprints', () => {
  it('retains the recess of an L-shaped desk rather than making a bounding box', () => {
    const d = drawing(); d.polygon([[20, 20], [100, 20], [100, 45], [50, 45], [50, 100], [20, 100]]);
    const result = extractFurniture(d.image, { metresPerPixel: .02 });
    expect(result.items).toHaveLength(1);
    const p = result.items[0].points;
    expect(p.length).toBeGreaterThanOrEqual(6);
    expect(area(p)).toBeGreaterThan(3500); expect(area(p)).toBeLessThan(4700);
    expect(result.items[0]).not.toHaveProperty('category');
  });
  it('does not turn an internal monitor symbol into another furniture footprint', () => {
    const d = drawing(); d.polygon([[20, 20], [100, 20], [100, 80], [20, 80]]);
    d.polygon([[45, 40], [70, 40], [70, 55], [45, 55]]);
    expect(extractFurniture(d.image, { metresPerPixel: .02 }).items).toHaveLength(1);
  });
  it('rejects a miniature two-row five-column finish-description box while keeping a nearby chair', () => {
    const d = drawing();
    for (let x = 20; x <= 70; x += 10) d.line(x, 20, x, 40);
    for (let y = 20; y <= 40; y += 10) d.line(20, y, 70, y);
    d.polygon([[130, 40], [150, 40], [155, 45], [155, 65], [150, 70], [130, 70], [125, 65], [125, 45]]);
    const result = extractFurniture(d.image, { metresPerPixel: .02 });
    expect(result.items).toHaveLength(1); expect(Math.min(...result.items[0].points.map(p => p[0]))).toBeGreaterThan(100);
    expect(result.notes.join(' ')).toMatch(/grid|description/i);
  });
  it('omits an ambiguous cabinet outline touching a description grid instead of importing the annotation as furniture', () => {
    const d = drawing();
    // The supplied sheet's finish tag touches the upper corner of a cabinet.
    for (let x = 50; x <= 100; x += 10) d.line(x, 20, x, 40);
    for (let y = 20; y <= 40; y += 10) d.line(50, y, 100, y);
    d.polygon([[20, 40], [50, 40], [50, 115], [20, 115]]);
    d.polygon([[145, 40], [180, 40], [180, 75], [145, 75]]);
    const result = extractFurniture(d.image, { metresPerPixel: .02 });
    expect(result.items).toHaveLength(1);
    expect(Math.min(...result.items[0].points.map(p => p[0]))).toBeGreaterThan(130);
    expect(result.notes.join(' ')).toMatch(/joined.*description|description.*joined/i);
  });
  it('keeps separate desks separate and joins only a tiny broken outline', () => {
    const d = drawing(); d.polygon([[20, 20], [70, 20], [70, 60], [20, 60]]);
    d.polygon([[90, 20], [140, 20], [140, 60], [90, 60]]);
    for (let y = 40; y < 42; y++) { const i = (y * d.image.width + 20) * 4; d.image.data[i] = d.image.data[i + 1] = d.image.data[i + 2] = 255; }
    expect(extractFurniture(d.image, { metresPerPixel: .02 }).items).toHaveLength(2);
  });
  it('rejects invalid scale and oversized input without allocating a detector grid', () => {
    expect(extractFurniture(drawing().image, { metresPerPixel: NaN }).items).toEqual([]);
    expect(extractFurniture({ width: 5000, height: 5000, data: new Uint8ClampedArray() }, { metresPerPixel: .02 }).items).toEqual([]);
  });
});

describe('supplied architectural PDF furniture regressions', () => {
  const read = (id: string) => {
    const crop = actualCrops.cases.find(item => item.id === id)!;
    const grey = inflateSync(Buffer.from(crop.pixels, 'base64'));
    expect(grey.length).toBe(crop.width * crop.height);
    const data = new Uint8ClampedArray(grey.length * 4);
    grey.forEach((value, i) => { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value; data[i * 4 + 3] = 255; });
    return extractFurniture({ width: crop.width, height: crop.height, data }, { metresPerPixel: actualCrops.metresPerPixel });
  };
  it('retains the actual concave paired workstation and keeps its two chairs separate', () => {
    const result = read('concave-workstation');
    expect(result.items).toHaveLength(3);
    const desk = [...result.items].sort((a, b) => area(b.points) - area(a.points))[0].points;
    expect(pointInPolygon([200, 135], desk)).toBe(true);
    expect(pointInPolygon([100, 135], desk)).toBe(false);
    expect(pointInPolygon([300, 135], desk)).toBe(false);
    expect(area(desk)).toBeGreaterThan(35_000); expect(area(desk)).toBeLessThan(45_000);
  });
  it('retains the actual chair outline as one unclassified furniture object', () => {
    const result = read('chair');
    expect(result.items).toHaveLength(1);
    expect(pointInPolygon([58, 75], result.items[0].points)).toBe(true);
    expect(result.items[0]).not.toHaveProperty('category');
  });
  it('does not import the actual finish-description grid', () => {
    const result = read('finish-grid');
    expect(result.items).toEqual([]); expect(result.notes.join(' ')).toMatch(/description grids were excluded/);
  });
  it('omits the actual grid joined to a cabinet instead of importing the annotation', () => {
    const result = read('joined-grid-cabinet');
    expect(result.items).toEqual([]); expect(result.notes.join(' ')).toMatch(/joined to a description grid/);
  });
});
