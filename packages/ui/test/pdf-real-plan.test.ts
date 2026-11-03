import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ProgrammeTag } from '@behavior-sim/sim-core';
import { evaluateScopedDetection, type BenchmarkReference } from '../src/import/pdf/benchmarkMetrics';
import { buildPdfPlan, type PdfDraft, type Point } from '../src/import/pdf/pdfDraft';
import type { TextBox } from '../src/import/pdf/pdfDocument';
import type { VectorPath } from '../src/import/pdf/pdfVector';
import { detectVectorPlan, reviewVectorRoomLabels, sharedDoorThresholds } from '../src/import/pdf/vectorPlan';
import { reviewFurniture } from '../src/import/pdf/reviewFurniture';

interface SourceFixture {
  page: number; width: number; height: number;
  crop: { x: number; y: number; width: number; height: number };
  metresPerPixel: number;
  selection: { pathCount: number; fullPageTextCount: number; beforeFurnitureCount?: number };
  payload: { encoding: 'zlib-deflate-base64'; uncompressedBytes: number; sha256: string; data: string };
}
interface SourcePayload {
  paths: VectorPath[]; texts: TextBox[]; extractionNotes: string[];
  beforeFurniture?: { points: Point[] }[];
}
const fixtureUrl = (name: string) => new URL(`./fixtures/pdf-benchmark/${name}`, import.meta.url);

function sourcePage(page: 4 | 6) {
  const fixture: SourceFixture = JSON.parse(readFileSync(fixtureUrl(`vector-source-page-${page}.json`), 'utf8'));
  const bytes = inflateSync(Buffer.from(fixture.payload.data, 'base64'));
  if (bytes.length !== fixture.payload.uncompressedBytes || createHash('sha256').update(bytes).digest('hex') !== fixture.payload.sha256)
    throw new Error(`Page ${page} source payload does not match its provenance digest.`);
  const source: SourcePayload = JSON.parse(bytes.toString('utf8'));
  if (source.paths.length !== fixture.selection.pathCount || source.texts.length !== fixture.selection.fullPageTextCount)
    throw new Error(`Page ${page} source payload counts do not match its manifest.`);
  // Only extracted paint paths, page crop/scale and full-page PDF text enter the detector.
  const detected = detectVectorPlan(source.paths, { crop: fixture.crop, metresPerPixel: fixture.metresPerPixel });
  const reviewed = reviewVectorRoomLabels(detected, source.texts);
  return { fixture, source, detected, reviewed };
}

type DetectedPage = ReturnType<typeof sourcePage>;

describe('actual PDF development regressions (provisional reference; not a phase gate)', () => {
  const pages = new Map<4 | 6, DetectedPage>();
  beforeAll(() => {
    pages.set(4, sourcePage(4));
    pages.set(6, sourcePage(6));
  }, 30_000);

  it.each([{ page: 4 as const, expectedRooms: 4 }, { page: 6 as const, expectedRooms: 6 }])(
    'page $page recovers all $expectedRooms clear rooms at IoU >= 0.5 with no extra named rooms',
    ({ page, expectedRooms }) => {
      const { fixture, reviewed } = pages.get(page)!;
      // Hand annotations are expected values only and are loaded after source-only detection.
      const reference: BenchmarkReference = JSON.parse(readFileSync(fixtureUrl(`architectural-final-page-0${page}-left.json`), 'utf8'));
      expect(reference.rooms.filter(room => room.certainty !== 'uncertain')).toHaveLength(expectedRooms);
      const score = evaluateScopedDetection(
        { rooms: reviewed.rooms, walls: [], furniture: [] },
        { rooms: reference.rooms, walls: [], furniture: [] },
        { metresPerPixel: fixture.metresPerPixel, polygonIouThreshold: .5 },
      ).rooms;
      expect({
        matches: score.matches.length,
        missed: score.missedReferenceIndices.map(index => reference.rooms[index].name),
        extra: score.extraPredictionIndices.map(index => reviewed.rooms[index].name),
        namedRooms: reviewed.rooms.length,
      }).toEqual({ matches: expectedRooms, missed: [], extra: [], namedRooms: expectedRooms });
      expect(score.matches.every(match => match.iou >= .5)).toBe(true);
      expect(score.precision).toBe(1);
      expect(score.recall).toBe(1);
    },
  );

  it('page 4 leaves its unnamed shaft unresolved and supplies three shared internal doors', () => {
    const { fixture, detected, reviewed } = pages.get(4)!;
    expect(reviewed.rooms.map(room => room.name?.replace(/\s+\d+$/, '')).sort()).toEqual(['Corridor', 'Office', 'Pool Office', 'WC']);
    expect(reviewed.unresolvedEnclosures).toHaveLength(1);
    expect(reviewed.unresolvedEnclosures[0].name).toBeUndefined();
    expect(sharedDoorThresholds(detected.doors, reviewed.rooms, fixture.metresPerPixel)).toHaveLength(3);
  });

  it('page 4 builds with all 46 original furniture suggestions and explicit programme/access assumptions', () => {
    const { fixture, source, detected, reviewed } = pages.get(4)!;
    const tags: Record<string, ProgrammeTag> = { Corridor: 'corridor', WC: 'wc', Office: 'cellular', 'Pool Office': 'open-plan' };
    const furniture = source.beforeFurniture!;
    expect(furniture).toHaveLength(46);
    expect(fixture.selection.beforeFurnitureCount).toBe(46);
    const draft: PdfDraft = {
      name: 'Architectural final page 4 development regression',
      width: fixture.width, height: fixture.height, metresPerPixel: fixture.metresPerPixel, floor: 'upper',
      rooms: reviewed.rooms.map((room, index) => {
        const name = room.name!.replace(/\s+\d+$/, '');
        const tag = tags[name];
        if (!tag) throw new Error(`No stated programme assumption for ${room.name}.`);
        return { id: `room-${index + 1}`, name: room.name!, tag, points: room.points };
      }),
      openings: sharedDoorThresholds(detected.doors, reviewed.rooms, fixture.metresPerPixel)
        .map((points, index) => ({ id: `door-${index + 1}`, kind: 'door', points })),
      // Review assumptions, not inferred facts: one upper-floor stair and 0.75 m object heights.
      access: [{ id: 'assumed-stair', kind: 'stair', point: [330, 500], width_m: 1.2, rise_m: 3.6 }],
      furniture: furniture.map((item, index) => ({ id: `furniture-${index + 1}`, name: `Object ${index + 1}`, points: item.points, height_m: .75 })),
    };
    const result = buildPdfPlan(draft);
    expect(result.ok, result.ok ? undefined : result.errors.join('\n')).toBe(true);
    if (!result.ok) throw new Error(result.errors.join('\n'));
    expect(result.opened.plan.rooms).toHaveLength(4);
    expect(result.opened.plan.doors).toHaveLength(3);
    expect(result.opened.plan.obstacles.map(obstacle => obstacle.id)).toEqual(draft.furniture!.map(item => item.id));
    // Every original footprint survives conversion; no failed object is removed to make import pass.
    for (const [index, obstacle] of result.opened.plan.obstacles.entries()) {
      const expected = furniture[index].points.map(([x, y]) => [x * fixture.metresPerPixel, (fixture.height - y) * fixture.metresPerPixel]);
      expect(obstacle.polygon).toHaveLength(expected.length);
      expect(obstacle.polygon).toEqual(expect.arrayContaining(expected));
    }
  });

  it('page 6 separates two structural strokes from furniture and imports all 44 retained objects', () => {
    const { fixture, source, detected, reviewed } = pages.get(6)!;
    const furniture = reviewFurniture(source.beforeFurniture!, reviewed.rooms, [...detected.walls, ...detected.doors], {
      metresPerPixel: fixture.metresPerPixel, analysisPixelSize: Math.max(fixture.crop.width, fixture.crop.height) / 1800,
    });
    expect(source.beforeFurniture).toHaveLength(46);
    expect(furniture.withheld).toEqual([source.beforeFurniture![36], source.beforeFurniture![44]]);
    expect(furniture.adjusted).toHaveLength(0);
    const draft: PdfDraft = {
      name: 'Page 6 furniture review regression', width: fixture.width, height: fixture.height,
      metresPerPixel: fixture.metresPerPixel, floor: 'upper',
      rooms: reviewed.rooms.map((room, index) => ({ id: `room-${index + 1}`, name: room.name!, points: room.points,
        tag: room.name === 'Corridor' ? 'corridor' : room.name === 'WC' ? 'wc' : room.name === 'Pool Office' ? 'open-plan' : 'cellular' })),
      openings: sharedDoorThresholds(detected.doors, reviewed.rooms, fixture.metresPerPixel)
        .map((points, index) => ({ id: `door-${index + 1}`, kind: 'door', points })),
      access: [{ id: 'assumed-stair', kind: 'stair', point: [330, 500], width_m: 1.2, rise_m: 3.6 }],
      furniture: furniture.items.map((item, index) => ({ ...item, id: `object-${index + 1}`, name: `Object ${index + 1}`, height_m: .75 })),
    };
    const built = buildPdfPlan(draft);
    expect(built.ok, built.ok ? undefined : built.errors.join('\n')).toBe(true);
    if (!built.ok) throw new Error(built.errors.join('\n'));
    expect(built.opened.plan.obstacles).toHaveLength(44);
  });
});
