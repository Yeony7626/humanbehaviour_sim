// Drawing presentation regressions; not phase gate files.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { fitView, toScreen } from '../src/view/transform';
import { drawStudyBearings, SOURCE_ORIENTATION, studyBounds, studyDrawingHeight, studyScaleBar } from '../src/app/diagnosis/studyBearings';

const plan = loadPlan(JSON.parse(readFileSync(new URL('../../../fixtures/plans/arch540-a-private-offices.json', import.meta.url), 'utf8'))) as Plan;
const levels = plan.levels.map(l => l.id), room = plan.rooms.find(r => !r.is_circulation)!;

it('withholds metric labels for invalid scales and unavailable bar widths', () => {
  for (const scale of [0, -1, NaN, Infinity, -Infinity]) expect(studyScaleBar(scale)).toBeNull();
  for (const width of [0, -24, NaN, Infinity, -Infinity]) expect(studyScaleBar(6, width)).toBeNull();
  expect(studyScaleBar(Number.MIN_VALUE, Number.MAX_VALUE)).toBeNull();
  expect(studyScaleBar(Number.MAX_VALUE, Number.MIN_VALUE)).toBeNull();
});

it('skips bearings while a canvas is hidden or narrower than its annotation margins', () => {
  // No canvas methods should be called, and no fallback distance should be invented.
  const ctx = {} as CanvasRenderingContext2D;
  for (const [width, height] of [[0, 450], [338, 0], [1, 450], [24, 450], [NaN, 450]]) {
    expect(drawStudyBearings(ctx, {width, height, view:{scale:6, ox:0, oy:0}, plan, base:plan, proposed:plan, levels, roomIds:[room.id], focused:true})).toBeNull();
  }
});

it('uses real metric distances at desktop and mobile sizes, focused and whole-floor', () => {
  for (const [width, height] of [[620, 450], [338, 450], [160, 315]]) for (const focused of [true, false]) {
    const drawingHeight = studyDrawingHeight(width, height, focused);
    const bounds = studyBounds(plan, plan, levels, [room.id], focused);
    const view = fitView(bounds, width, drawingHeight, 1.5), bar = studyScaleBar(view.scale)!;
    const a = toScreen(view, bounds.x0, bounds.y0), b = toScreen(view, bounds.x0 + bar.metres, bounds.y0);
    expect(b[0] - a[0]).toBeCloseTo(bar.pixels, 10);
    expect(bar.pixels).toBeLessThanOrEqual(90);
    expect(bar.pixels).toBeGreaterThan(30);
    // The fitted geometry is above, never behind, the reserved annotation band.
    expect(toScreen(view, bounds.x0, bounds.y0)[1]).toBeLessThan(drawingHeight);
    expect(toScreen(view, bounds.x1, bounds.y1)[1]).toBeGreaterThan(0);
  }
});

it('fits original and changed room geometry to the same union in either comparison direction', () => {
  const proposed = { ...plan, rooms: plan.rooms.map(r => r.id === room.id ? { ...r, polygon: r.polygon.map(([x, y]) => [x + 14, y + 7]) } : r) } as Plan;
  for (const focused of [true, false]) {
    const a = studyBounds(plan, proposed, levels, [room.id], focused), b = studyBounds(proposed, plan, levels, [room.id], focused);
    expect(a).toEqual(b);
    const height = studyDrawingHeight(338, 450, focused);
    expect(fitView(a, 338, height, 1.5)).toEqual(fitView(b, 338, height, 1.5));
    for (const shape of [room, proposed.rooms.find(r => r.id === room.id)!]) for (const [x, y] of shape.polygon) {
      expect(x).toBeGreaterThanOrEqual(a.x0); expect(x).toBeLessThanOrEqual(a.x1);
      expect(y).toBeGreaterThanOrEqual(a.y0); expect(y).toBeLessThanOrEqual(a.y1);
    }
  }
});

it('draws readable orientation and the true selected room in a separate whole-floor locator', () => {
  const labels: { text: string; y: number; font: string }[] = [], paths: number[][] = [];
  const ctx = { font: '', fillText(this: { font: string }, text: string, _x: number, y: number) { labels.push({text, y, font:this.font}); },
    measureText: (text: string) => ({width: text.length * 6}), moveTo: (...p: number[]) => paths.push(p), lineTo: (...p: number[]) => paths.push(p),
    save() {}, restore() {}, fillRect() {}, beginPath() {}, stroke() {}, closePath() {}, fill() {}, rect() {}, clip() {},
  } as unknown as CanvasRenderingContext2D;
  const width = 338, height = 450, top = studyDrawingHeight(width, height, true);
  const view = fitView(studyBounds(plan, plan, levels, [room.id], true), width, top, 1.5);
  drawStudyBearings(ctx, {width, height, view, plan, base:plan, proposed:plan, levels, roomIds:[room.id], focused:true});
  expect(labels.map(l => l.text).join(' ')).toContain(SOURCE_ORIENTATION);
  expect(labels.map(l => l.text)).toContain('Whole-floor locator');
  expect(labels.map(l => l.text)).toContain('Selected area outlined');
  expect(labels.every(l => l.font.startsWith('12px') && l.y >= top && l.y + 12 <= height)).toBe(true);
  const local = fitView(studyBounds(plan, plan, levels, [], false), 118, 72, 1.5);
  const expected = toScreen({...local, ox:local.ox - (width - 130) / local.scale, oy:local.oy + (top + 26) / local.scale}, ...room.polygon[0]);
  expect(paths.some(p => p[0] === expected[0] && p[1] === expected[1])).toBe(true);
});
