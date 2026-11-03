import { describe, expect, it, vi } from 'vitest';
import { readNativeDraft, prepareNativeReview } from '../src/import/native/review';
import { buildLevelModel } from '../src/view3d/model';
import { drawWalls } from '../src/layers/plan';
import { nativeRawPlan } from './native-fixture';

describe('native destination estimates', () => {
  it('retains simulation destinations without drawing furniture absent from Rhino', () => {
    const raw = nativeRawPlan(); raw.targets = []; raw.obstacles = [];
    const opened = prepareNativeReview(readNativeDraft(raw, 'floor-1'), 'Test.3dm').opened;
    expect(opened).not.toBeNull();
    expect(opened!.plan.targets.length).toBeGreaterThan(0);
    expect(opened!.plan.targets.every(target => target.id.startsWith('native-estimated-'))).toBe(true);
    expect(buildLevelModel(opened!.plan, opened!.rawPlan, 0).chairs).toEqual([]);
    const strokeRect = vi.fn();
    const ctx = new Proxy({ strokeRect }, { get: (target, key) => key in target ? target[key as keyof typeof target] : () => undefined }) as unknown as CanvasRenderingContext2D;
    drawWalls(ctx, { scale: 10, ox: 0, oy: 6 }, opened!.plan, 'floor-1', { labels: false, targets: true, conventions: true });
    expect(strokeRect).not.toHaveBeenCalled();
  });

  it('keeps explicitly supplied native seat locations visible', () => {
    const raw = nativeRawPlan();
    const opened = prepareNativeReview(readNativeDraft(raw, 'floor-1'), 'Test.3dm').opened;
    expect(opened).not.toBeNull();
    expect(buildLevelModel(opened!.plan, opened!.rawPlan, 0).chairs).toEqual([[3, 3]]);
  });
});
