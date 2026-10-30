// The UI supply of a placement rule's ctx (spec §11.2 "Generic placement rules": `ctx.edgeTraffic`, `ctx.edgeCrossing`;
// owner 2026-10-29, add-opening at the crossing points). For each edge of a room polygon (polygon edge order, as the
// rules index them): the count of base quick-look frame chords passing within 2 m on the non-room side, and the sum and
// count of those same chords' crossing points projected onto the edge, in metres along it from its first vertex.
// Readings (A, coding agent; reported):
// - frame chords: the UI keeps the quick-look seed's 1 s trajectory store (`SeedSet.store`), not the raw record-tick
//   frames; a chord is one actor's walker rows in two consecutive store samples, both on the room's level;
// - "within 2 m on the non-room side": the chord's part on the outward side of the edge line (the side away from the
//   room; a chord through the line is cut at it) comes within 2 m of the edge segment;
// - "crossing point": that nearest-approach point on the chord, projected onto the edge line (unclamped; the rule limits
//   the mean to the stretch);
// - no chord near any edge: no ctx at all (the rule's geometry fallback), not an all-zero array.
// Pure and deterministic: samples in time order, actors in ascending id, edges in polygon order.
import { pointInPolygon, polygonEdges, type Plan, type Pt, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { PlacementCtx } from './templates';

export const EDGE_NEAR_M = 2;

/** Closest points between segments p0p1 and a b: [point on p, point on ab, distance]. */
function closest(p0: Pt, p1: Pt, a: Pt, b: Pt): [Pt, Pt, number] {
  const d1: Pt = [p1[0] - p0[0], p1[1] - p0[1]], d2: Pt = [b[0] - a[0], b[1] - a[1]], r: Pt = [p0[0] - a[0], p0[1] - a[1]];
  const A = d1[0] * d1[0] + d1[1] * d1[1], E = d2[0] * d2[0] + d2[1] * d2[1], F = d2[0] * r[0] + d2[1] * r[1];
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  let s: number, t: number;
  if (A <= 1e-18 && E <= 1e-18) { s = 0; t = 0; }
  else if (A <= 1e-18) { s = 0; t = clamp(F / E); }
  else {
    const C = d1[0] * r[0] + d1[1] * r[1];
    if (E <= 1e-18) { t = 0; s = clamp(-C / A); }
    else {
      const B = d1[0] * d2[0] + d1[1] * d2[1], den = A * E - B * B;
      s = den > 1e-18 ? clamp((B * F - C * E) / den) : 0;
      t = (B * s + F) / E;
      if (t < 0) { t = 0; s = clamp(-C / A); } else if (t > 1) { t = 1; s = clamp((B - C) / A); }
    }
  }
  const P: Pt = [p0[0] + d1[0] * s, p0[1] + d1[1] * s], Q: Pt = [a[0] + d2[0] * t, a[1] + d2[1] * t];
  return [P, Q, Math.hypot(P[0] - Q[0], P[1] - Q[1])];
}

/**
 * `edgeTraffic` and `edgeCrossing` of a room polygon on level index `lv` from a trajectory store; null when the store is
 * absent or no chord passes any edge (the rule then uses its geometry fallback).
 */
export function edgeCtx(polygon: readonly Pt[], lv: number, store: TrajectoryStore | null | undefined): PlacementCtx | null {
  if (!store || lv < 0) return null;
  const es = polygonEdges(polygon as Pt[]).map(([a, b]) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u: Pt = L ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L] : [0, 0];
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let n: Pt = [-u[1], u[0]];
    if (pointInPolygon([m[0] + n[0] * 0.05, m[1] + n[1] * 0.05], polygon as Pt[])) n = [-n[0], -n[1]]; // outward
    return { a, b, u, n, L };
  });
  const traffic = es.map(() => 0), sum = es.map(() => 0);
  const K = store.t.length;
  for (let k = 0; k + 1 < K; k++) {
    // Actors in both samples (rows ascending by id): a two-pointer merge.
    let i = store.off[k], j = store.off[k + 1];
    const iEnd = store.off[k + 1], jEnd = store.off[k + 2] ?? store.id.length;
    while (i < iEnd && j < jEnd) {
      const ai = store.id[i], aj = store.id[j];
      if (ai < aj) { i++; continue; }
      if (aj < ai) { j++; continue; }
      if (store.lv[i] === lv && store.lv[j] === lv) {
        const q0: Pt = [store.x[i], store.y[i]], q1: Pt = [store.x[j], store.y[j]];
        es.forEach((e, ei) => {
          if (!e.L) return;
          // The chord's part on the non-room side (outward offset ≥ 0); a chord through the edge line is cut there.
          const o0 = (q0[0] - e.a[0]) * e.n[0] + (q0[1] - e.a[1]) * e.n[1], o1 = (q1[0] - e.a[0]) * e.n[0] + (q1[1] - e.a[1]) * e.n[1];
          if (o0 <= 0 && o1 <= 0) return;
          const cut = (o0 - o1) !== 0 ? o0 / (o0 - o1) : 0, at: Pt = [q0[0] + (q1[0] - q0[0]) * cut, q0[1] + (q1[1] - q0[1]) * cut];
          const p0 = o0 < 0 ? at : q0, p1 = o1 < 0 ? at : q1;
          const [P, , d] = closest(p0, p1, e.a, e.b);
          if (d > EDGE_NEAR_M) return;
          traffic[ei]++;
          sum[ei] += (P[0] - e.a[0]) * e.u[0] + (P[1] - e.a[1]) * e.u[1];
        });
      }
      i++; j++;
    }
  }
  if (!traffic.some((c) => c > 0)) return null;
  return { edgeTraffic: traffic, edgeCrossing: traffic.map((c, i) => (c > 0 ? { sum: sum[i], count: c } : null)) };
}

/**
 * The ctx of a preloaded plan-edit move: for `add-opening` (the one rule that reads it), the edges of its room (`params.polygon`
 * when stated, else the stated room's polygon) on the room's level, from the base run set's quick-look store; null otherwise.
 */
export function placementCtxFor(template: string, params: Record<string, unknown>, stated: unknown, plan: Plan, store: TrajectoryStore | null | undefined): PlacementCtx | null {
  if (template !== 'add-opening' || !store) return null;
  const room = ((stated as { rooms?: { id: string; level: string; polygon: Pt[] }[] } | null)?.rooms ?? []).find((r) => r.id === params.room);
  const poly = (params.polygon as Pt[] | undefined) ?? room?.polygon, level = (params.level as string | undefined) ?? room?.level;
  if (!poly || !level) return null;
  return edgeCtx(poly, plan.levels.findIndex((l) => l.id === level), store);
}
