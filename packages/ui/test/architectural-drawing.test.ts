import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { referenceCores, cutCoreDoors } from '../src/drawing/referenceCores';
import { buildLevelModel } from '../src/view3d/model';

const raw = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, import.meta.url), 'utf8'));
const load = (r: unknown): Plan => { const p = loadPlan(r); if (Array.isArray(p)) throw new Error(JSON.stringify(p)); return p; };

describe('live architectural drawing', () => {
  for (const name of ['arch540-a-private-offices', 'arch540-b-open-benching']) {
    it(`${name}: uses seven traced lifts, four stairs and real door openings in 3D`, () => {
      const r = raw(name), p = load(r), trace = referenceCores(p, 'L02');
      expect(trace?.lifts).toHaveLength(7); expect(trace?.stairs).toHaveLength(4);
      const m = buildLevelModel(p, r, 0);
      expect(m.cores.filter(c => c.kind === 'elevator').map(c => c.polygon)).toEqual(trace!.lifts.map(l => l.poly));
      expect(m.cores.some(c => c.kind === 'stair')).toBe(false); // no opaque full-height stair blocks
      for (const { door: [a, b] } of trace!.lifts) {
        const x = (a[0] + b[0]) / 2, y = a[1];
        expect(m.walls.some(w => Math.abs(w.a[1] - y) < 0.01 && Math.abs(w.b[1] - y) < 0.01 && x > Math.min(w.a[0], w.b[0]) && x < Math.max(w.a[0], w.b[0]))).toBe(false);
      }
    });
  }
  it('rejects reference traces after a core is moved or on an unrelated plan', () => {
    const p = load(raw('arch540-a-private-offices'));
    p.rooms.find(x => x.id === 'L02-stair-w1')!.polygon[0][0] += 1;
    expect(referenceCores(p, 'L02')).toBeNull();
    expect(referenceCores(load(raw('office-floor')), 'L00')).toBeNull();
  });
  it('cuts only the opening and preserves shaft jambs', () => {
    const t = referenceCores(load(raw('arch540-a-private-offices')), 'L02')!;
    const [a,b] = t.lifts[0].door;
    const result = cutCoreDoors([{ a: [a[0]-1,a[1]], b: [b[0]+1,b[1]], glass: false }], t);
    expect(result).toHaveLength(2);
    expect(result.map(w => Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]))).toEqual([1,1]);
  });
});
