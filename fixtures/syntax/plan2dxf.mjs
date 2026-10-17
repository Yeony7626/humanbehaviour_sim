// office-floor level → DXF R12 LINE entities: room polygon edges minus door segments, plus obstacle edges.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , planPath, level, out, shift = '0'] = process.argv;
const S = Number(shift); // translate so depthmapX's grid (centres on multiples of the spacing) lands on our cell centres
const f = JSON.parse(readFileSync(planPath, 'utf8'));
// Exterior doors (segment on one room's boundary only) stay closed: no outside cells exist, and a straight sight line
// cannot leave and re-enter through one opening, so indoor visibility is unchanged and the fill cannot leak outside.
const rooms = f.rooms.filter((r) => r.level === level);
const onEdge = (poly, [p, q]) => poly.some((a, i) => { const b = poly[(i + 1) % poly.length], c = (r) => (b[0] - a[0]) * (r[1] - a[1]) - (b[1] - a[1]) * (r[0] - a[0]); const w = (r) => Math.min(a[0], b[0]) - 1e-9 <= r[0] && r[0] <= Math.max(a[0], b[0]) + 1e-9 && Math.min(a[1], b[1]) - 1e-9 <= r[1] && r[1] <= Math.max(a[1], b[1]) + 1e-9; return Math.abs(c(p)) < 1e-9 && Math.abs(c(q)) < 1e-9 && w(p) && w(q); });
const doors = f.doors.filter((d) => d.level === level && rooms.filter((r) => onEdge(r.polygon, d.segment)).length >= 2).map((d) => d.segment);
const segs = [];
const key = (a, b) => [a, b].map((p) => p.join(',')).sort().join(';');
const seen = new Set();
function addEdge(a, b) {
  // split [a,b] by collinear overlapping door segments
  const d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d), u = [d[0] / L, d[1] / L];
  let cuts = [];
  for (const [p, q] of doors) {
    const cross = (r) => (r[0] - a[0]) * u[1] - (r[1] - a[1]) * u[0];
    if (Math.abs(cross(p)) > 1e-9 || Math.abs(cross(q)) > 1e-9) continue;
    const t = (r) => (r[0] - a[0]) * u[0] + (r[1] - a[1]) * u[1];
    const t0 = Math.max(0, Math.min(t(p), t(q))), t1 = Math.min(L, Math.max(t(p), t(q)));
    if (t1 > t0 + 1e-9) cuts.push([t0, t1]);
  }
  cuts.sort((x, y) => x[0] - y[0]);
  let s = 0;
  const pt = (t) => [a[0] + u[0] * t, a[1] + u[1] * t].map((v) => Math.round(v * 1e9) / 1e9);
  for (const [c0, c1] of [...cuts, [L, L]]) {
    if (c0 > s + 1e-9) { const A = pt(s), B = pt(c0), k = key(A, B); if (!seen.has(k)) { seen.add(k); segs.push([A, B]); } }
    s = Math.max(s, c1);
  }
}
const polys = [...f.rooms.filter((r) => r.level === level).map((r) => r.polygon), ...(f.obstacles ?? []).filter((o) => o.level === level).map((o) => o.polygon)];
for (const poly of polys) for (let i = 0; i < poly.length; i++) addEdge(poly[i], poly[(i + 1) % poly.length]);
const lines = ['0', 'SECTION', '2', 'ENTITIES'];
for (const [A, B] of segs) lines.push('0', 'LINE', '8', 'walls', '10', A[0] + S, '20', A[1] + S, '30', 0, '11', B[0] + S, '21', B[1] + S, '31', 0);
lines.push('0', 'ENDSEC', '0', 'EOF');
writeFileSync(out, lines.join('\r\n') + '\r\n');
console.log(`${segs.length} wall segments, ${doors.length} door openings → ${out}`);
