// Rectangle and strip helpers for the layout generator (spec §11.4.2 clearance tests; §12 "Layout geometry ≤ 1e-9 m / m²"). Pure.
import type { Pt } from '../geom';

export interface R { x0: number; x1: number; y0: number; y1: number }
export const rectPoly = (r: R): Pt[] => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
export const rArea = (r: R) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
export const rInter = (a: R, b: R) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
export const bbox = (p: Pt[]): R => ({ x0: Math.min(...p.map((q) => q[0])), x1: Math.max(...p.map((q) => q[0])), y0: Math.min(...p.map((q) => q[1])), y1: Math.max(...p.map((q) => q[1])) });
const shoelace = (p: Pt[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - a[1] * b[0]; } return Math.abs(s) / 2; };

/** Area of polygon ∩ rect (Sutherland–Hodgman with the rect as clipper). */
export function polyRectArea(poly: Pt[], r: R): number {
  let out = [...poly];
  const planes: [(p: Pt) => boolean, (p: Pt, q: Pt) => Pt][] = [
    [(p) => p[0] >= r.x0, (p, q) => [r.x0, p[1] + ((r.x0 - p[0]) * (q[1] - p[1])) / (q[0] - p[0])]],
    [(p) => p[0] <= r.x1, (p, q) => [r.x1, p[1] + ((r.x1 - p[0]) * (q[1] - p[1])) / (q[0] - p[0])]],
    [(p) => p[1] >= r.y0, (p, q) => [p[0] + ((r.y0 - p[1]) * (q[0] - p[0])) / (q[1] - p[1]), r.y0]],
    [(p) => p[1] <= r.y1, (p, q) => [p[0] + ((r.y1 - p[1]) * (q[0] - p[0])) / (q[1] - p[1]), r.y1]],
  ];
  for (const [inside, hit] of planes) {
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) {
      const p = inp[j], q = inp[(j + 1) % inp.length];
      if (inside(q)) { if (!inside(p)) out.push(hit(p, q)); out.push(q); } else if (inside(p)) out.push(hit(p, q));
    }
    if (!out.length) return 0;
  }
  return out.length < 3 ? 0 : shoelace(out);
}
export const rectInPoly = (poly: Pt[], r: R) => polyRectArea(poly, r) >= rArea(r) - 1e-9;

/** Intervals of the line {axis-coordinate v = c} inside the polygon, along the other axis. axis 'x': rows along x, v = y. */
export function intervalsAt(poly: Pt[], axis: 'x' | 'y', c: number): [number, number][] {
  const U = axis === 'x' ? 0 : 1, V = 1 - U, xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    if ((p[V] <= c && c < q[V]) || (q[V] <= c && c < p[V])) xs.push(p[U] + ((c - p[V]) / (q[V] - p[V])) * (q[U] - p[U]));
  }
  xs.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}
/** u-intervals where the whole strip v ∈ [va, vb] is inside the polygon (rectilinear polygons). */
export function stripIntervals(poly: Pt[], axis: 'x' | 'y', va: number, vb: number): [number, number][] {
  const V = axis === 'x' ? 1 : 0, eps = 1e-7;
  const cs = [va + eps, vb - eps, ...poly.map((p) => p[V]).filter((v) => v > va + eps && v < vb - eps).flatMap((v) => [v - eps, v + eps])];
  let cur = intervalsAt(poly, axis, cs[0]);
  for (const c of cs.slice(1)) {
    const nx = intervalsAt(poly, axis, c), out: [number, number][] = [];
    for (const a of cur) for (const b of nx) { const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]); if (hi - lo > 1e-9) out.push([lo, hi]); }
    cur = out;
  }
  return cur;
}
