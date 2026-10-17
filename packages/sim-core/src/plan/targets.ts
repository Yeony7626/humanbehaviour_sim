import { area, distPointSeg, edges, pointInPolygon, type Pt } from '../geom';

/**
 * `n` points on a hexagonal lattice inside `poly` offset inward by `inset` (spec §1.2, offset 0.6 m A).
 * Spacing starts at the hex spacing for n points over the area and shrinks until n fit; points are then
 * picked evenly from the lattice in row order. Returns fewer than n only if the inset polygon is too small.
 */
export function hexLattice(poly: Pt[], n: number, inset = 0.6): Pt[] {
  if (n <= 0) return [];
  let s = Math.sqrt((2 * area(poly)) / (Math.sqrt(3) * n));
  let best: Pt[] = [];
  for (let k = 0; k < 40 && best.length < n; k++, s *= 0.9) {
    const pts = latticePoints(poly, s, inset);
    if (pts.length > best.length) best = pts;
  }
  if (best.length <= n) return best;
  return Array.from({ length: n }, (_, i) => best[Math.floor((i * best.length) / n)]);
}

function latticePoints(poly: Pt[], s: number, inset: number): Pt[] {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const es = edges(poly), dy = (s * Math.sqrt(3)) / 2, out: Pt[] = [];
  for (let r = 0, y = y0 + inset; y <= y1 - inset + 1e-9; r++, y += dy)
    for (let x = x0 + inset + (r % 2 ? s / 2 : 0); x <= x1 - inset + 1e-9; x += s) {
      const p: Pt = [x, y];
      if (pointInPolygon(p, poly) && es.every((e) => distPointSeg(p, e) >= inset - 1e-9)) out.push(p);
    }
  return out;
}
