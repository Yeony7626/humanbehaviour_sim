// Coding-agent unit test (not a gate file): the UI supply of `ctx.edgeTraffic` / `ctx.edgeCrossing` (spec §11.2) from a
// trajectory store, and its use by add-opening.
import { describe, expect, it } from 'vitest';
import type { Pt, TrajectoryStore } from '@behavior-sim/sim-core';
import { edgeCtx, placementCtxFor } from '../src/whatif/edgeCtx';
import { expandTemplate } from '../src/whatif/templates';

/** A store from per-sample walker rows [id, x, y, lv] (ids ascending within a sample). */
function storeOf(samples: [number, number, number, number][][]): TrajectoryStore {
  const rows = samples.flat(), off = new Uint32Array(samples.length + 1);
  samples.forEach((s, k) => { off[k + 1] = off[k] + s.length; });
  const z = (n: number) => new Uint8Array(n);
  return {
    sample_s: 1, max_actors: 16, t: Float32Array.from(samples.map((_, k) => k)), off,
    id: Uint16Array.from(rows.map((r) => r[0])), x: Float32Array.from(rows.map((r) => r[1])), y: Float32Array.from(rows.map((r) => r[2])),
    lv: Uint8Array.from(rows.map((r) => r[3])), st: z(rows.length).fill(1), pur: z(rows.length),
    dwell: { n: 0, id: new Uint16Array(0), x: new Float32Array(0), y: new Float32Array(0), lv: z(0), st: z(0), pur: z(0), t0: new Float32Array(0), t1: new Float32Array(0) },
  };
}
// Room K 0..12 × 0..6 (CCW): e0 y = 0 (x 0→12), e1 x = 12, e2 y = 6 (x 12→0), e3 x = 0.
const K: Pt[] = [[0, 0], [12, 0], [12, 6], [0, 6]];

describe('edgeCtx (UI supply of §11.2 edgeTraffic / edgeCrossing)', () => {
  it('counts chords within 2 m on the non-room side and sums their nearest points along the edge', () => {
    // Actor 1 walks along y = 7 (1 m outside e2) from x 2 to x 4: two chords, nearest points x 2..3 → (closest to the
    // segment: every point is 1 m away; the first such point of each chord, s = 0) — along e2 t = 12 − x.
    // Actor 2 walks inside the room (y = 5): no chord counts. Actor 3 walks at y = 9 (3 m out): no chord counts.
    const st = storeOf([
      [[1, 2, 7, 0], [2, 2, 5, 0], [3, 2, 9, 0]],
      [[1, 3, 7, 0], [2, 3, 5, 0], [3, 3, 9, 0]],
      [[1, 4, 7, 0], [2, 4, 5, 0], [3, 4, 9, 0]],
    ]);
    const c = edgeCtx(K, 0, st)!;
    expect(c.edgeTraffic).toEqual([0, 0, 2, 0]);
    expect(c.edgeCrossing![0]).toBeNull();
    expect(c.edgeCrossing![2]!.count).toBe(2);
    // A parallel chord: the closest-point solver takes s = 0 on the degenerate (parallel) case → x 2 and x 3 → t 10 + 9.
    expect(c.edgeCrossing![2]!.sum).toBeCloseTo(19, 9);
  });
  it('a chord crossing the edge counts at its crossing point', () => {
    const st = storeOf([[[1, 5, 8, 0]], [[1, 5, 4, 0]]]); // crosses e2 at x 5 (t 7)
    const c = edgeCtx(K, 0, st)!;
    expect(c.edgeTraffic![2]).toBe(1);
    expect(c.edgeCrossing![2]!.sum).toBeCloseTo(7, 9);
  });
  it('other levels, no store or no chord near: no ctx', () => {
    expect(edgeCtx(K, 0, storeOf([[[1, 5, 7, 1]], [[1, 6, 7, 1]]]))).toBeNull();
    expect(edgeCtx(K, 0, null)).toBeNull();
    expect(edgeCtx(K, 0, storeOf([[[1, 5, 3, 0]], [[1, 6, 3, 0]]]))).toBeNull();
  });
  it('placementCtxFor feeds add-opening: the opening centres at the mean crossing point', () => {
    const stated = {
      rooms: [
        { id: 'K', level: 'L0', label: 'Kitchenette', tag: 'cafe-kitchen', polygon: K },
        { id: 'C', level: 'L0', label: 'Corridor', tag: 'corridor', polygon: [[0, 6], [12, 6], [12, 9], [0, 9]] },
      ],
      doors: [], targets: [], obstacles: [], service_points: [], levels: [{ id: 'L0', elevation_m: 0 }],
    };
    const plan = { levels: [{ id: 'L0' }] } as any;
    const st = storeOf([[[1, 4, 8, 0]], [[1, 4, 7, 0]]]); // perpendicular chord at x 4, 1–2 m out of e2 → t 8
    const ctx = placementCtxFor('add-opening', { room: 'K' }, stated, plan, st)!;
    expect(ctx.edgeTraffic![2]).toBe(1);
    expect(placementCtxFor('split-space', { room: 'K' }, stated, plan, st)).toBeNull();
    const [e] = expandTemplate('add-opening', stated, { room: 'K', id: 'K-op' }, { ...ctx }) as any[];
    const xs = e.entity.segment.map((p: Pt) => p[0]).sort((a: number, b: number) => a - b);
    expect(xs[0]).toBeCloseTo(3.4, 9); expect(xs[1]).toBeCloseTo(4.6, 9);
  });
});
