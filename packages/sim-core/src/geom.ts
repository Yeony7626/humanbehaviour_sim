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

// ---------------------------------------------------------------------------------------------------------------------
// Plan-edit geometry (spec §11.2 tier 2, owner 2026-10-22): polygon difference / union of rooms that share boundary
// stretches, split by a line, simplicity, exact overlap area. Inputs are counter-clockwise simple polygons (§1.1).

const cross3 = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const samePt = (a: Pt, b: Pt, eps: number) => dist(a, b) <= eps;

/** Segments p1p2 and q1q2 cross at one interior point of both (touching or collinear overlap is not a crossing). */
export function properCrossing(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross3(q1, q2, p1), d2 = cross3(q1, q2, p2), d3 = cross3(p1, p2, q1), d4 = cross3(p1, p2, q2);
  const T = 1e-12;
  return ((d1 > T && d2 < -T) || (d1 < -T && d2 > T)) && ((d3 > T && d4 < -T) || (d3 < -T && d4 > T));
}

/** ≥ 3 vertices, non-zero area, no repeated vertex, no two non-adjacent edges crossing. */
export function isSimplePolygon(p: Pt[]): boolean {
  if (!Array.isArray(p) || p.length < 3 || Math.abs(signedArea(p)) < 1e-12) return false;
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (samePt(p[i], p[j], 1e-12)) return false;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (properCrossing(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false;
    }
  return true;
}

/** Split each edge at the points of `pts` lying on it (within eps, not at its ends). */
function splitAt(es: Seg[], pts: Pt[], eps: number): Seg[] {
  const out: Seg[] = [];
  for (const [a, b] of es) {
    const on = pts.filter((p) => distPointSeg(p, [a, b]) <= eps && !samePt(p, a, eps) && !samePt(p, b, eps)).sort((p, q) => dist(a, p) - dist(a, q));
    let prev = a;
    for (const p of on) if (dist(prev, p) > eps) { out.push([prev, p]); prev = p; }
    out.push([prev, b]);
  }
  return out;
}

/** Drop repeated vertices and vertices lying between collinear neighbours, except those in `keep` (drawn vertices). */
export function dropCollinear(p: Pt[], keep: Pt[] = [], eps = 1e-9): Pt[] {
  const q = p.slice();
  const kept = (v: Pt) => keep.some((k) => samePt(k, v, eps));
  for (let changed = true; changed && q.length > 3;) {
    changed = false;
    for (let i = 0; i < q.length && q.length > 3; i++) {
      const a = q[(i + q.length - 1) % q.length], b = q[i], c = q[(i + 1) % q.length];
      const between = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) >= 0;
      if (samePt(a, b, eps) || (Math.abs(cross3(a, b, c)) <= eps * Math.max(1, dist(a, c)) && between && !kept(b))) { q.splice(i, 1); changed = true; break; }
    }
  }
  return q;
}

/**
 * Chain directed edges into one closed boundary after cancelling coincident opposite pairs (a shared wall). Null when
 * the remaining edges do not form exactly one cycle. `start` = the preferred first vertex.
 */
function chainBoundary(es: Seg[], eps: number, start?: Pt): Pt[] | null {
  const left = es.filter(([a, b]) => dist(a, b) > eps);
  for (let i = 0; i < left.length; i++)
    for (let j = i + 1; j < left.length; j++)
      if (samePt(left[i][0], left[j][1], eps) && samePt(left[i][1], left[j][0], eps)) { left.splice(j, 1); left.splice(i, 1); i--; break; }
  if (!left.length) return null;
  let k = start ? left.findIndex((e) => samePt(e[0], start, eps)) : 0;
  if (k < 0) k = 0;
  let cur = left.splice(k, 1)[0];
  const poly: Pt[] = [cur[0]];
  while (left.length) {
    const nexts = left.filter((e) => samePt(e[0], cur[1], eps));
    if (nexts.length !== 1) return null;
    cur = nexts[0];
    left.splice(left.indexOf(cur), 1);
    poly.push(cur[0]);
  }
  return samePt(cur[1], poly[0], eps) ? poly : null;
}

/** Length of boundary two polygons share (collinear overlapping edge stretches, either direction). */
export function sharedBoundary(a: Pt[], b: Pt[], eps: number): number {
  let s = 0;
  for (const [p, q] of edges(a)) {
    const L = dist(p, q);
    if (L === 0) continue;
    const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
    const off = (r: Pt) => Math.abs((r[0] - p[0]) * uy - (r[1] - p[1]) * ux), along = (r: Pt) => (r[0] - p[0]) * ux + (r[1] - p[1]) * uy;
    for (const [c, d] of edges(b)) {
      if (off(c) > eps || off(d) > eps) continue;
      const lo = Math.max(0, Math.min(along(c), along(d))), hi = Math.min(L, Math.max(along(c), along(d)));
      if (hi > lo) s += hi - lo;
    }
  }
  return s;
}

/**
 * `outer − inner` for `inner` inside `outer` and sharing boundary with it (a carve against a wall): one simple
 * counter-clockwise polygon, or null (an island needs a hole; a pinch leaves two pieces).
 */
export function polygonDifference(outer: Pt[], inner: Pt[], eps: number): Pt[] | null {
  const es = [...splitAt(edges(outer), inner, eps), ...splitAt(edges(inner), outer, eps).map(([p, q]) => [q, p] as Seg)];
  const start = outer.find((v) => !inner.some((w) => samePt(v, w, eps)) && !pointInPolygon(v, inner));
  const poly = chainBoundary(es, eps, start);
  if (!poly) return null;
  const out = dropCollinear(poly, outer);
  return isSimplePolygon(out) && signedArea(out) > 0 ? out : null;
}

/** `a ∪ b` for two polygons sharing a boundary stretch: one simple counter-clockwise polygon, or null. */
export function polygonUnion(a: Pt[], b: Pt[], eps: number): Pt[] | null {
  const es = [...splitAt(edges(a), b, eps), ...splitAt(edges(b), a, eps)];
  const start = a.find((v) => !b.some((w) => samePt(v, w, eps)));
  const poly = chainBoundary(es, eps, start);
  if (!poly) return null;
  const out = dropCollinear(poly, a);
  return isSimplePolygon(out) && signedArea(out) > 0 ? out : null;
}

/**
 * Split a polygon by the segment `line`. The line must cross the boundary exactly twice; otherwise `crossings` says how
 * often it does. `left` = the part left of the line direction.
 */
export function splitPolygon(p: Pt[], [s0, s1]: Seg): { left: Pt[]; right: Pt[] } | { crossings: number } {
  const hits: { k: number; p: Pt }[] = [];
  const rx = s1[0] - s0[0], ry = s1[1] - s0[1];
  for (let k = 0; k < p.length; k++) {
    const c = p[k], d = p[(k + 1) % p.length], sx = d[0] - c[0], sy = d[1] - c[1];
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-15) continue;
    const t = ((c[0] - s0[0]) * sy - (c[1] - s0[1]) * sx) / den, u = ((c[0] - s0[0]) * ry - (c[1] - s0[1]) * rx) / den;
    if (t >= -1e-12 && t <= 1 + 1e-12 && u >= -1e-12 && u < 1 - 1e-12) hits.push({ k, p: [s0[0] + t * rx, s0[1] + t * ry] });
  }
  if (hits.length !== 2) return { crossings: hits.length };
  const [h1, h2] = hits[0].k <= hits[1].k ? hits : [hits[1], hits[0]];
  const dedupe = (q: Pt[]) => q.filter((v, i) => !samePt(v, q[(i + q.length - 1) % q.length], 1e-12));
  const A = dedupe([h1.p, ...p.slice(h1.k + 1, h2.k + 1), h2.p]);
  const B = dedupe([h2.p, ...p.slice(h2.k + 1), ...p.slice(0, h1.k + 1), h1.p]);
  if (A.length < 3 || B.length < 3) return { crossings: 1 };
  const c = centroid(A), leftA = rx * (c[1] - s0[1]) - ry * (c[0] - s0[0]) > 0;
  return leftA ? { left: dropCollinear(A, p), right: dropCollinear(B, p) } : { left: dropCollinear(B, p), right: dropCollinear(A, p) };
}

/** Triangles of a simple polygon by ear clipping (collinear vertices skipped); counter-clockwise. */
function triangulate(poly: Pt[]): [Pt, Pt, Pt][] {
  const p = signedArea(poly) < 0 ? [...poly].reverse() : poly.slice();
  const out: [Pt, Pt, Pt][] = [];
  for (let guard = 0; p.length > 3 && guard < 100_000; guard++) {
    let cut = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const cr = cross3(a, b, c);
      if (Math.abs(cr) <= 1e-14) { p.splice(i, 1); cut = true; break; }
      if (cr < 0) continue;
      if (p.some((q) => q !== a && q !== b && q !== c && cross3(a, b, q) > 0 && cross3(b, c, q) > 0 && cross3(c, a, q) > 0)) continue;
      out.push([a, b, c]); p.splice(i, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (p.length === 3 && Math.abs(cross3(p[0], p[1], p[2])) > 1e-14) out.push([p[0], p[1], p[2]]);
  return out;
}

/** Clip a polygon by a convex counter-clockwise polygon (Sutherland–Hodgman); the signed area of the result is exact. */
function clipConvex(subject: Pt[], clip: Pt[]): Pt[] {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length], inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const P = inp[k], Q = inp[(k + 1) % inp.length], sp = cross3(a, b, P), sq = cross3(a, b, Q);
      if (sp >= 0) out.push(P);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]); }
    }
  }
  return out;
}

/** Area of the intersection of two simple polygons. */
export function overlapArea(a: Pt[], b: Pt[]): number {
  const box = (p: Pt[]) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))];
  const [ax0, ax1, ay0, ay1] = box(a), [bx0, bx1, by0, by1] = box(b);
  if (ax1 <= bx0 || bx1 <= ax0 || ay1 <= by0 || by1 <= ay0) return 0;
  const subj = signedArea(b) < 0 ? [...b].reverse() : b;
  let s = 0;
  for (const t of triangulate(a)) { const c = clipConvex(subj, t); if (c.length >= 3) s += signedArea(c); }
  return Math.max(0, s);
}
