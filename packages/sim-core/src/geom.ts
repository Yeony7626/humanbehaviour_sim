export type Pt = [number, number];
export type Seg = [Pt, Pt];

export function signedArea(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

export const area = (p: Pt[]) => Math.abs(signedArea(p));

export function centroid(p: Pt[]): Pt {
  const a = signedArea(p);
  let cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    const k = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * k;
    cy += (y1 + y2) * k;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export function edges(p: Pt[]): Seg[] {
  return p.map((v, i) => [v, p[(i + 1) % p.length]] as Seg);
}

export function pointInPolygon([x, y]: Pt, p: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distPointSeg([px, py]: Pt, [[ax, ay], [bx, by]]: Seg): number {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const segLength = ([a, b]: Seg) => dist(a, b);

/** Intersection point of segments p and q (endpoints inclusive), or null. Parallel segments → null. */
export function segIntersect([p1, p2]: Seg, [q1, q2]: Seg): Pt | null {
  const rx = p2[0] - p1[0], ry = p2[1] - p1[1];
  const sx = q2[0] - q1[0], sy = q2[1] - q1[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qpx = q1[0] - p1[0], qpy = q1[1] - p1[1];
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  if (t < -1e-12 || t > 1 + 1e-12 || u < -1e-12 || u > 1 + 1e-12) return null;
  return [p1[0] + t * rx, p1[1] + t * ry];
}

/** Segment `s` lies on segment `e` within eps (both endpoints within eps of e). */
export const segOnSeg = (s: Seg, e: Seg, eps: number) =>
  distPointSeg(s[0], e) <= eps && distPointSeg(s[1], e) <= eps;

/** Parts of edge e not covered by any of the collinear cut segments (within eps). */
export function subtractSegs(e: Seg, cuts: Seg[], eps: number): Seg[] {
  const [a, b] = e;
  const L = segLength(e);
  if (L === 0) return [];
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const proj = (p: Pt) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const iv = cuts
    .filter((c) => segOnSeg(c, e, eps))
    .map((c) => [proj(c[0]), proj(c[1])].sort((m, n) => m - n) as [number, number])
    .sort((m, n) => m[0] - n[0]);
  const out: Seg[] = [];
  let cur = 0;
  const at = (s: number): Pt => [a[0] + ux * s, a[1] + uy * s];
  for (const [s0, s1] of iv) {
    if (s0 > cur + eps) out.push([at(cur), at(s0)]);
    cur = Math.max(cur, s1);
  }
  if (cur < L - eps) out.push([at(cur), b]);
  return out;
}
