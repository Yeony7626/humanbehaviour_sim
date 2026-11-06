// Polygon helpers shared by the plan layer and the residential-context labels (no view or layer imports, so both can use
// them without an import cycle). Plan metres, [x, y] points.
export function polyArea(p: readonly (readonly [number, number])[]) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }
export function inPoly(p: readonly (readonly [number, number])[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
export function edgeDist(p: readonly (readonly [number, number])[], x: number, y: number) {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const u = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0;
    d = Math.min(d, Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy));
  }
  return d;
}
const anchorCache = new WeakMap<object, [number, number]>();
/** Label anchor: the area centroid when it lies well inside the room, else a coarse pole of inaccessibility (the
 *  sampled interior point farthest from the walls). Cached per polygon. */
export function labelAnchor(poly: readonly (readonly [number, number])[]): [number, number] {
  const c = anchorCache.get(poly);
  if (c) return c;
  const A = polyArea(poly);
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], k = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
  let best: [number, number] = A ? [cx / (6 * A), cy / (6 * A)] : [poly[0][0], poly[0][1]];
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const need = 0.25 * Math.min(x1 - x0, y1 - y0);
  if (!inPoly(poly, best[0], best[1]) || edgeDist(poly, best[0], best[1]) < need) {
    let bd = inPoly(poly, best[0], best[1]) ? edgeDist(poly, best[0], best[1]) : -1;
    const N = 16;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
      if (!inPoly(poly, x, y)) continue;
      const d = edgeDist(poly, x, y);
      if (d > bd) { bd = d; best = [x, y]; }
    }
  }
  anchorCache.set(poly, best);
  return best;
}
