import { describe, expect, it } from 'vitest';
import { pointInPolygon, type Plan } from '@behavior-sim/sim-core';
import { buildPdfPlan, type PdfDraft, type DraftFurniture } from '../src/import/pdf/pdfDraft';
import { exportPlanJson, importPlanText } from '../src/import/importPlan';
import { buildLevelModel } from '../src/view3d/model';

const furniture = (): DraftFurniture => ({ id: 'desk-a', name: 'Reviewed desk', category: 'desk', height_m: .72,
  points: [[35, 35], [60, 35], [60, 45], [45, 45], [45, 60], [35, 60]] });
const draft = (): PdfDraft => ({ name: 'Furnished plan.pdf', width: 100, height: 100, metresPerPixel: .1, floor: 'ground',
  rooms: [{ id: 'office', name: 'Office', tag: 'open-plan', points: [[10, 10], [90, 10], [90, 90], [10, 90]] }],
  openings: [{ id: 'front', kind: 'entrance', points: [[10, 40], [10, 50]] }], access: [], furniture: [furniture()] });

describe('reviewed PDF furniture to existing plan elements', () => {
  it('preserves a concave footprint and explicit height through import/export and the 3D model', () => {
    const d = draft(), original = structuredClone(d), result = buildPdfPlan(d);
    expect(result.ok).toBe(true); if (!result.ok) throw new Error(result.errors.join('\n'));
    const obstacle = result.opened.plan.obstacles[0];
    expect(obstacle).toMatchObject({ id: 'desk-a', name: 'Reviewed desk', category: 'desk', height_m: .72, walk: 'blocks', see_through: 'solid' });
    expect(obstacle.polygon).toHaveLength(6);
    expect(obstacle.polygon).toContainEqual([3.5, 6.5]);
    expect(buildLevelModel(result.opened.plan, result.opened.rawPlan, 0).furniture[0]).toMatchObject({ id: 'desk-a', polygon: obstacle.polygon, z1: .72 });
    expect(result.opened.plan.targets.length).toBeGreaterThan(0);
    expect(buildLevelModel(result.opened.plan, result.opened.rawPlan, 0).chairs).toEqual([]);
    const reload = importPlanText(exportPlanJson(result.opened.rawPlan));
    expect(reload.ok && reload.plan.obstacles).toEqual(result.opened.plan.obstacles);
    expect(reload.ok && buildLevelModel(reload.plan, reload.rawPlan, 0).chairs).toEqual([]);
    expect(d).toEqual(original);
  });
  it('does not place estimated room targets inside reviewed furniture', () => {
    const d = draft(); d.furniture = [{ ...furniture(), points: [[20, 20], [75, 20], [75, 65], [20, 65]] }];
    const result = buildPdfPlan(d); expect(result.ok).toBe(true); if (!result.ok) throw new Error(result.errors.join('\n'));
    expect(result.opened.plan.targets.length).toBeGreaterThan(0);
    expect(result.opened.plan.targets.every(t => !pointInPolygon(t.point, result.opened.plan.obstacles[0].polygon!))).toBe(true);
    expect((result.opened.rawPlan as Plan).targets.length).toBe(result.opened.plan.targets.length);
    expect(result.opened.warnings.join(' ')).toMatch(/estimated|not read/i);
  });
  it('rejects an arrangement that blocks every estimated destination instead of regenerating targets in furniture', () => {
    const d = draft(); d.furniture = [{ ...furniture(), points: [[10, 10], [90, 10], [90, 90], [10, 90]] }];
    const result = buildPdfPlan(d); expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/destination|target/i);
  });
  it.each([
    { height_m: 0 }, { height_m: NaN }, { height_m: Infinity },
    { points: [[5, 5], [15, 5], [15, 15], [5, 15]] },
    { points: [[20, 20], [70, 70], [70, 20], [20, 70]] },
  ])('rejects invalid furniture geometry or height: %o', changes => {
    const d = draft(); d.furniture = [{ ...furniture(), ...changes } as DraftFurniture];
    const result = buildPdfPlan(d); expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/furniture|desk/i);
  });
});
