// Shared geometry + drawing for the three direction mockups. Same data, same 2D and 3D builders, so the boards differ
// only in drawing language and layout. Plan frame: metres, x east, y north (Rhino world XY).
const D = window.SEAGRAM;

// ---------- geometry ----------
export const rooms = D.rooms;
export const roomById = new Map(rooms.map((r) => [r.id, r]));
export const roomByLabel = (s) => rooms.find((r) => r.label === s);

export function inPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const inAnyRoom = (x, y) => rooms.some((r) => inPoly(r.poly, x, y));
export const centroid = (poly) => {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    a += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
  }
  return [cx / (3 * a), cy / (3 * a)];
};
export const bbox = (() => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rooms) for (const [x, y] of r.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
})();

const OPEN_EDGE = 3; // m: a wider opening is an open edge, as the tool draws it

// Wall pieces: every room edge, minus door openings, tagged exterior when one side is outside every room.
export const walls = (() => {
  const out = [], seen = new Set();
  for (const r of rooms) {
    const P = r.poly;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.05) continue;
      const key = [a, b].map((p) => p.map((v) => v.toFixed(2)).join(',')).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const ext = !inAnyRoom(mx + nx * 0.3, my + ny * 0.3) || !inAnyRoom(mx - nx * 0.3, my - ny * 0.3);
      const gaps = [];
      for (const d of D.doors) {
        const t = d.seg.map(([x, y]) => [(x - a[0]) * ux + (y - a[1]) * uy, Math.abs((x - a[0]) * nx + (y - a[1]) * ny)]);
        if (t[0][1] < 0.08 && t[1][1] < 0.08 && Math.max(t[0][0], t[1][0]) > 0.05 && Math.min(t[0][0], t[1][0]) < L - 0.05)
          gaps.push([Math.max(0, Math.min(t[0][0], t[1][0])), Math.min(L, Math.max(t[0][0], t[1][0]))]);
      }
      gaps.sort((g, h) => g[0] - h[0]);
      let s = 0;
      const piece = (t0, t1) => t1 - t0 > 0.02 && out.push({ a: [a[0] + ux * t0, a[1] + uy * t0], b: [a[0] + ux * t1, a[1] + uy * t1], ext });
      for (const [g0, g1] of gaps) { piece(s, g0); s = Math.max(s, g1); }
      piece(s, L);
    }
  }
  return mergeRuns(out);
})();

// Neighbouring rooms each draw their side of a shared wall, and doors split walls into pieces. Merge collinear
// pieces that touch or overlap into one run, so a wall face carries no seams except at real ends (corners, jambs).
function mergeRuns(pieces) {
  const lines = new Map();
  for (const w of pieces) {
    let ux = w.b[0] - w.a[0], uy = w.b[1] - w.a[1]; const L = Math.hypot(ux, uy); ux /= L; uy /= L;
    if (ux < -1e-6 || (Math.abs(ux) < 1e-6 && uy < 0)) { ux = -ux; uy = -uy; }
    const off = -uy * w.a[0] + ux * w.a[1], key = `${Math.round(Math.atan2(uy, ux) * 360)}|${Math.round(off / 0.03)}`;
    const t0 = ux * w.a[0] + uy * w.a[1], t1 = ux * w.b[0] + uy * w.b[1];
    if (!lines.has(key)) lines.set(key, { ux, uy, off, iv: [] });
    lines.get(key).iv.push([Math.min(t0, t1), Math.max(t0, t1), w.ext]);
  }
  const out = [];
  for (const { ux, uy, off, iv } of lines.values()) {
    iv.sort((p, q) => p[0] - q[0]);
    let cur = null;
    const flush = () => cur && out.push({ a: [ux * cur[0] - uy * off, uy * cur[0] + ux * off], b: [ux * cur[1] - uy * off, uy * cur[1] + ux * off], ext: cur[2] });
    for (const [s, e, ext] of iv) {
      if (cur && s <= cur[1] + 0.03) { cur[1] = Math.max(cur[1], e); cur[2] = cur[2] || ext; } else { flush(); cur = [s, e, ext]; }
    }
    flush();
  }
  return out;
}

// Door leaves, following the tool's own rule (layers/plan.ts drawSwing): hinge at the segment's first end, leaf opens
// into the room `swing` names; "both"/missing open into the non-circulation room; over 3 m is an open edge.
export const doors = D.doors.map((d) => {
  const [p, q] = d.seg, w = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const ra = roomById.get(d.rooms[0]), rb = roomById.get(d.rooms[1]);
  const into = d.swing === 'into-a' ? ra : d.swing === 'into-b' ? rb : rb && !rb.circ ? rb : ra && !ra.circ ? ra : rb ?? ra;
  const tx = (q[0] - p[0]) / (w || 1), ty = (q[1] - p[1]) / (w || 1);
  let nx = -ty, ny = tx;
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (into && !inPoly(into.poly, m[0] + nx * 0.3, m[1] + ny * 0.3)) { nx = -nx; ny = -ny; }
  const leaves = w > 1.6 ? [[p, tx, ty, w / 2], [q, -tx, -ty, w / 2]] : [[p, tx, ty, w]];
  return { ...d, w, open: w > OPEN_EDGE, arc: d.swing !== 'none', nx, ny, leaves, mid: m };
});

// ---------- the finding (real: plan diagnosis on this build, 5 simulated days, seeds 1–5) ----------
export const FINDINGS = [
  { n: 1, room: 'Open Plan (east wing north)', title: 'The east-wing open plan works as a through-route', line: 'People going to the 19 rooms beyond walk through the desks and get held up: 28 person-minutes a day, 18 s per person, the most on the floor.', move: 'Keep a clear 1.5–1.8 m walkway, or screen the desks with 1.5 m screens.', basis: 'sourced behaviour · 5-seed mean' },
  { n: 2, room: 'Coffee Bar', tag: 'cafe-kitchen', title: 'The coffee bar has seats to spare, yet people still stop in it', line: 'Peak 16 people for 26 seats, still 17 person-minutes a day held inside: a layout issue around the counter and entry.', move: 'Keep a clear 1.5–1.8 m path from the door past the counter.', basis: 'assumption-driven · 5-seed mean' },
  { n: 3, room: 'Open Plan (west wing, west half)', title: 'The west-wing open plan is also a through-route', line: '5 person-minutes a day, about 3 s for each person who comes in.', move: 'Same moves as 1, smaller payoff.', basis: 'sourced behaviour · 5-seed mean' },
  { n: 4, rooms: ['Open Plan (west wing, west half)', 'Open Plan (west wing, east half)', 'Open Plan (east wing south)', 'Open Plan (east wing north)'], title: '4 open plans hold more people than places at peak', line: 'e.g. east wing south: 17.4 people for 16 places.', move: 'Add 2–3 touch-down places next to each room.', basis: 'assumption-driven · 5-seed mean' },
];
export const findingRooms = (f) => {
  const ids = (f.rooms ?? [f.room]).map((l) => (rooms.find((r) => r.label === l) ?? rooms.find((r) => f.tag && r.tag === f.tag))?.id).filter(Boolean);
  return ids;
};
export const doorsOnto = (roomId) => doors.filter((d) => d.rooms.includes(roomId) && d.rooms.some((x) => x !== roomId));

// ---------- illustrative people (NOT a simulation result) ----------
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const roomOf = (x, y) => rooms.find((r) => inPoly(r.poly, x, y));
// furniture clearance: nearest point on any obstacle outline, so people are not placed inside desks or tables
const nearestOnSeg = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)); return [a[0] + dx * t, a[1] + dy * t]; };
export function nearestObstacle([x, y]) {
  let best = null, bd = Infinity;
  for (const o of D.obstacles) {
    if (inPoly(o.poly, x, y)) return { p: [x, y], d: 0 };
    for (let i = 0; i < o.poly.length; i++) { const q = nearestOnSeg(x, y, o.poly[i], o.poly[(i + 1) % o.poly.length]), d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = q; } }
  }
  return { p: best, d: bd };
}
const clearOf = (p, buf) => nearestObstacle(p).d >= buf;
const segClear = (a, b, buf) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25); for (let i = 1; i < n; i++) if (!clearOf([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], buf)) return false; return true; };
// ---------- routes, from plan geometry (not simulation flows) ----------
// A room on a 0.25 m grid: a cell is walkable when it is 0.35 m clear of furniture and 0.3 m clear of the room's own
// walls. Paths are shortest walks (a small pull toward open floor); clear width is measured across the path, wall or
// furniture on both sides.
const CIRC = new Set(['corridor', 'elevator-lobby', 'reception']);
const isCirc = (r) => r && (r.circ || CIRC.has(r.tag));
const segDist = (x, y, a, b) => { const q = nearestOnSeg(x, y, a, b); return Math.hypot(q[0] - x, q[1] - y); };
function roomGrid(roomId) {
  const P = roomById.get(roomId).poly, cell = 0.25;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell), N = nx * ny;
  const cx = (i) => x0 + (i % nx + 0.5) * cell, cy = (i) => y0 + (Math.floor(i / nx) + 0.5) * cell;
  const at = (x, y) => { const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; };
  const furn = new Float32Array(N), wall = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!inPoly(P, cx(i), cy(i))) { furn[i] = wall[i] = -1; continue; }
    furn[i] = Math.min(nearestObstacle([cx(i), cy(i)]).d, 3);
    let w = 3; for (let k = 0; k < P.length; k++) w = Math.min(w, segDist(cx(i), cy(i), P[k], P[(k + 1) % P.length])); wall[i] = w;
  }
  const ok = (i) => i >= 0 && furn[i] >= 0.35 && wall[i] >= 0.3;
  const solid = (x, y) => { const i = at(x, y); return i < 0 || furn[i] <= 0; }; // outside the room (-1) or inside furniture (0), at grid resolution
  const snap = ([x, y]) => { let best = -1, bd = Infinity; for (let i = 0; i < N; i++) if (ok(i)) { const d = (cx(i) - x) ** 2 + (cy(i) - y) ** 2; if (d < bd) { bd = d; best = i; } } return best; };
  function astar(s, g) {
    const gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), open = [[0, s]], done = new Uint8Array(N);
    gs[s] = 0;
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, c] = open.splice(bi, 1)[0]; if (c === g) break; if (done[c]) continue; done[c] = 1;
      const ci = c % nx, cj = Math.floor(c / nx);
      for (const [di, dj, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]) {
        const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        const n = nj * nx + ni; if (!ok(n) || done[n]) continue;
        const t = gs[c] + w * (1 + 0.12 / Math.max(0.35, Math.min(furn[n], wall[n])));
        if (t < gs[n]) { gs[n] = t; from[n] = c; open.push([t + Math.hypot(cx(n) - cx(g), cy(n) - cy(g)) / cell, n]); }
      }
    }
    if (from[g] < 0 && g !== s) return null;
    const path = []; for (let c = g; c >= 0; c = from[c]) path.push(c); return path.reverse();
  }
  // one shortest-path tree from the source doors (no loops); walking near a wall costs more, so paths centre in the aisles
  function tree(sources) {
    const dist = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N), open = sources.filter((s) => s >= 0).map((s) => [0, s]);
    for (const [, s] of open) dist[s] = 0;
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, c] = open.splice(bi, 1)[0]; if (done[c]) continue; done[c] = 1;
      const ci = c % nx, cj = Math.floor(c / nx);
      for (const [di, dj, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]) {
        const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        const n = nj * nx + ni; if (!ok(n) || done[n]) continue;
        const t = dist[c] + w * (1 + (wall[n] < 0.5 ? 2 : 0) + 0.12 / Math.max(0.35, furn[n]));
        if (t < dist[n]) { dist[n] = t; from[n] = c; open.push([t, n]); }
      }
    }
    return { dist, from };
  }
  const visible = (a, b) => { const n = Math.ceil(Math.hypot(cx(b) - cx(a), cy(b) - cy(a)) / (cell * 0.5)); for (let k = 1; k < n; k++) if (!ok(at(cx(a) + ((cx(b) - cx(a)) * k) / n, cy(a) + ((cy(b) - cy(a)) * k) / n))) return false; return true; };
  const pull = (p) => { const pts = [p[0]]; for (let k = 1; k < p.length; k++) if (!visible(pts[pts.length - 1], p[k])) pts.push(p[k - 1]); pts.push(p[p.length - 1]); return pts.map((c) => [cx(c), cy(c)]); };
  // clear width across the walking direction at a point: march both ways to furniture or wall
  // also returns the two faces it hit, for a dimension string across the gap
  const width = (x, y, dx, dy) => { const L = Math.hypot(dx, dy) || 1, ux = -dy / L, uy = dx / L, ends = []; let w = 0; for (const s of [1, -1]) { let t = 0; while (t < 3 && !solid(x + s * ux * t, y + s * uy * t)) t += 0.05; w += t; ends.push([x + s * ux * t, y + s * uy * t]); } return { w, a: ends[0], b: ends[1] }; };
  const inward = (d) => { const s = inPoly(P, d.mid[0] + d.nx * 0.4, d.mid[1] + d.ny * 0.4) ? 1 : -1; return [d.mid[0] + s * d.nx * 0.4, d.mid[1] + s * d.ny * 0.4]; };
  return { snap, astar, tree, pull, width, inward, ok, cx, cy };
}
// pinch points along polylines: the narrowest spots under 1.5 m clear (the Move's lower bound), at least 1.6 m apart
function pinches(G, polylines) {
  const c = [];
  for (const pts of polylines) for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 0.25));
    for (let s = 1; s < n; s++) { const x = a[0] + ((b[0] - a[0]) * s) / n, y = a[1] + ((b[1] - a[1]) * s) / n, m = G.width(x, y, b[0] - a[0], b[1] - a[1]); if (m.w < 1.5) c.push({ p: [x, y], w: m.w, a: m.a, b: m.b }); }
  }
  c.sort((p, q) => p.w - q.w);
  const out = []; for (const q of c) if (!out.some((o) => Math.hypot(o.p[0] - q.p[0], o.p[1] - q.p[1]) < 1.6)) out.push(q);
  return out.slice(0, 6);
}
// rooms that lose every way to circulation when this room is taken away (door graph)
export function onlyThrough(roomId) {
  const adj = new Map(rooms.map((r) => [r.id, []]));
  for (const d of doors) if (d.rooms.length === 2 && d.rooms.every((r) => adj.has(r))) { adj.get(d.rooms[0]).push(d.rooms[1]); adj.get(d.rooms[1]).push(d.rooms[0]); }
  const seen = new Set(rooms.filter(isCirc).map((r) => r.id)), q = [...seen];
  while (q.length) { const r = q.shift(); for (const n of adj.get(r)) if (n !== roomId && !seen.has(n)) { seen.add(n); q.push(n); } }
  return rooms.filter((r) => r.id !== roomId && !seen.has(r.id) && adj.get(r.id).length).map((r) => r.id);
}
// the through-route: corridor-side door to every door into the rooms beyond
export function throughRoute(roomId) {
  const G = roomGrid(roomId), other = (d) => roomById.get(d.rooms.find((r) => r !== roomId));
  const ds = doorsOnto(roomId), entries = ds.filter((d) => isCirc(other(d))), dests = ds.filter((d) => !entries.includes(d));
  // one tree from the entry doors; each destination follows it back toward an entry
  const seeds = entries.map((en) => G.snap(G.inward(en))), T = G.tree(seeds);
  const entryOf = new Map(seeds.map((s, k) => [s, entries[k]]));
  const paths = [], branches = [], used = new Set();
  const order = dests.map((d) => ({ d, g: G.snap(G.inward(d)) })).filter((o) => o.g >= 0 && T.dist[o.g] < Infinity).sort((p, q) => T.dist[q.g] - T.dist[p.g]);
  for (const { d: dst, g } of order) {
    const chain = []; for (let c = g; c >= 0; c = T.from[c]) chain.push(c);
    const root = chain[chain.length - 1], en = entryOf.get(root);
    paths.push({ pts: [en.mid, ...G.pull(chain.slice().reverse()), dst.mid], dest: other(dst)?.id, door: dst });
    // drawn branch: from the door back to where it joins an already drawn branch (a dot marks the join) or to the entry
    const own = []; let join = null;
    for (const c of chain) { own.push(c); if (used.has(c)) { join = c; break; } }
    own.forEach((c) => used.add(c));
    const pts = [dst.mid, ...G.pull(own)];
    branches.push({ pts: join === null ? [...pts, en.mid] : pts, join: join === null ? null : [G.cx(join), G.cy(join)] });
  }
  // the Move follows the longest straight-line crossing (entry to the farthest door), not the most winding path
  const span = (p) => Math.hypot(p.pts[0][0] - p.pts[p.pts.length - 1][0], p.pts[0][1] - p.pts[p.pts.length - 1][1]);
  const longest = paths.reduce((a, b) => (!a || span(b) > span(a) ? b : a), null);
  return { paths, branches, pinches: pinches(G, paths.map((p) => p.pts.slice(1, -1))), only: onlyThrough(roomId), doorsBeyond: paths.map((p) => p.door), trunk: longest?.pts ?? [] };
}
// a service route: from the room's circulation door to the front of a counter (finding 2)
function nearestEdge(poly, [x, y]) { let best, bd = Infinity; for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length], d = segDist(x, y, a, b); if (d < bd) { bd = d; best = [a, b]; } } return best; }
export function serviceRoute(roomId, counterId) {
  const G = roomGrid(roomId), other = (d) => roomById.get(d.rooms.find((r) => r !== roomId));
  const en = doorsOnto(roomId).find((d) => isCirc(other(d))) ?? doorsOnto(roomId)[0], ctr = D.obstacles.find((o) => o.id === counterId);
  const front = nearestOnSeg(en.mid[0], en.mid[1], ...nearestEdge(ctr.poly, en.mid)), d = Math.hypot(front[0] - en.mid[0], front[1] - en.mid[1]);
  const goal = [front[0] + ((en.mid[0] - front[0]) / d) * 0.6, front[1] + ((en.mid[1] - front[1]) / d) * 0.6];
  const s = G.snap(G.inward(en)), g = G.snap(goal), p = s >= 0 && g >= 0 ? G.astar(s, g) : null;
  const pts = p ? [en.mid, ...G.pull(p)] : [en.mid, goal];
  return { paths: [{ pts }], branches: [{ pts: pts.slice().reverse(), join: null }], trunk: pts, pinches: pinches(G, [pts.slice(1)]), counter: ctr, door: en, front, only: [], doorsBeyond: [] };
}
export const routeF1 = throughRoute(findingRooms(FINDINGS[0])[0]);

export const people = (() => {
  const rnd = mulberry(540), out = [];
  for (const t of D.targets) {
    const r = roomOf(t.p[0], t.p[1]);
    const p = t.type === 'desk' ? 0.64 : r?.tag === 'meeting' ? (['meeting'].includes(r.tag) && r.id.charCodeAt(r.id.length - 1) % 3 === 0 ? 0.85 : 0) : r?.tag === 'cafe-kitchen' ? 0.3 : 0;
    if (rnd() < p) out.push({ kind: 'seated', p: t.p, h: rnd() * Math.PI * 2 });
  }
  const route = (roomId, k) => {
    const ds = doorsOnto(roomId); if (ds.length < 2) return [];
    const res = [];
    for (let i = 0; i < k; i++) {
      const a = ds[Math.floor(rnd() * ds.length)], b = ds[Math.floor(rnd() * ds.length)];
      if (a === b) continue;
      // a turning point inside the room whose two legs keep clear of the furniture; no clear route, no walker
      const poly = roomById.get(roomId).poly, c = centroid(poly), j = () => (rnd() - 0.5) * 7;
      let m = null;
      for (let k = 0; k < 40 && !m; k++) { const q = [c[0] + j(), c[1] + j()]; if (inPoly(poly, q[0], q[1]) && clearOf(q, 0.4) && segClear(a.mid, q, 0.3) && segClear(q, b.mid, 0.3)) m = q; }
      if (!m) continue;
      const path = [a.mid, m, b.mid], f = 0.25 + rnd() * 0.6;
      res.push({ kind: 'walking', path, f, through: true });
    }
    return res;
  };
  // three walkers on the finding room's routes, the same density as a corridor: illustrative, not extra evidence
  routeF1.paths.filter((_, k) => k % 6 === 0).slice(0, 3).forEach((r) => out.push({ kind: 'walking', path: r.pts, f: 0.3 + rnd() * 0.4, through: true }));
  for (const r of rooms.filter((r) => r.tag === 'corridor' || r.tag === 'elevator-lobby')) out.push(...route(r.id, 3).map((w) => ({ ...w, through: false })));
  for (const r of rooms.filter((r) => r.tag === 'open-plan' || r.tag === 'cafe-kitchen')) {
    const c = centroid(r.poly);
    for (let tries = 0; tries < 60; tries++) { // both people inside the room and clear of the furniture
      const x = c[0] + (rnd() - 0.5) * 7, y = c[1] + (rnd() - 0.5) * 5, h = rnd() * Math.PI, w = [x + Math.cos(h) * 1.1, y + Math.sin(h) * 1.1];
      if (inPoly(r.poly, x, y) && inPoly(r.poly, ...w) && clearOf([x, y], 0.35) && clearOf(w, 0.35)) { out.push({ kind: 'talking', pair: [[x, y], w] }); break; }
    }
  }
  for (const w of out.filter((o) => o.kind === 'walking')) {
    const seg = [], P = w.path; let tot = 0;
    for (let i = 1; i < P.length; i++) { const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); seg.push(l); tot += l; }
    w.len = tot; w.at = (f) => { let d = f * tot; for (let i = 0; i < seg.length; i++) { if (d <= seg[i]) { const u = d / seg[i]; return [P[i][0] + (P[i + 1][0] - P[i][0]) * u, P[i][1] + (P[i + 1][1] - P[i][1]) * u]; } d -= seg[i]; } return P[P.length - 1]; };
    w.p = w.at(w.f);
    w.trail = (f) => { const pts = [P[0]]; let d = f * tot; for (let i = 0; i < seg.length && d > seg[i]; i++) { pts.push(P[i + 1]); d -= seg[i]; } pts.push(w.at(f)); return pts; };
  }
  return out;
})();

// ---------- 2D plan (SVG) ----------
// Screen = metres; y flipped so north is up. `s` is everything about drawing language.
export function planSVG(s) {
  const pad = s.pad ?? 3, W = bbox.w + 2 * pad, H = bbox.h + 2 * pad;
  const X = (x) => +(x - bbox.x0 + pad).toFixed(3), Y = (y) => +(bbox.y1 - y + pad).toFixed(3);
  const pts = (P) => P.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
  const hi = new Set(s.highlight?.rooms ?? []), hiDoors = new Set((s.highlight?.rooms ?? []).flatMap((id) => doorsOnto(id).map((d) => d.id)));
  let g = '';
  // room fills
  for (const r of rooms) {
    const fill = (hi.has(r.id) && s.highlight.fill ? s.highlight.fill : s.fill?.(r)) ?? 'transparent';
    g += `<polygon data-room="${r.id}" points="${pts(r.poly)}" fill="${fill}"/>`;
  }
  // furniture (obstacles) and seats
  if (s.furniture) for (const o of D.obstacles) g += `<polygon points="${pts(o.poly)}" fill="${s.furniture.fill ?? 'none'}" stroke="${s.furniture.stroke}" stroke-width="${s.furniture.w}"/>`;
  if (s.seats) for (const t of D.targets) if (t.type === 'seat' || t.type === 'desk') g += `<circle cx="${X(t.p[0])}" cy="${Y(t.p[1])}" r="${t.type === 'desk' ? 0.32 : 0.24}" fill="none" stroke="${s.seats.stroke}" stroke-width="${s.seats.w}"/>`;
  // walls: poché
  const wl = (w) => (w.ext ? s.walls.ext : s.walls.int);
  for (const w of walls) g += `<line x1="${X(w.a[0])}" y1="${Y(w.a[1])}" x2="${X(w.b[0])}" y2="${Y(w.b[1])}" stroke="${s.walls.color}" stroke-width="${wl(w)}" stroke-linecap="square"/>`;
  // doors
  for (const d of doors) {
    const c = hiDoors.has(d.id) && s.highlight?.door ? s.highlight.door : s.doors.color;
    if (d.open) { g += `<line x1="${X(d.seg[0][0])}" y1="${Y(d.seg[0][1])}" x2="${X(d.seg[1][0])}" y2="${Y(d.seg[1][1])}" stroke="${c}" stroke-width="${s.doors.w}" stroke-dasharray="0.4 0.3"/>`; continue; }
    for (const [h, ux, uy, w] of d.leaves) {
      const lx = h[0] + d.nx * w, ly = h[1] + d.ny * w, cx = h[0] + ux * w, cy = h[1] + uy * w;
      g += `<line x1="${X(h[0])}" y1="${Y(h[1])}" x2="${X(lx)}" y2="${Y(ly)}" stroke="${c}" stroke-width="${s.doors.leaf ?? s.doors.w * 1.6}"/>`;
      if (d.arc) {
        const cross = (lx - h[0]) * (cy - h[1]) - (ly - h[1]) * (cx - h[0]); // y flip inverts sweep
        g += `<path d="M${X(lx)},${Y(ly)} A${w},${w} 0 0 ${cross > 0 ? 0 : 1} ${X(cx)},${Y(cy)}" fill="none" stroke="${c}" stroke-width="${s.doors.w}"${s.doors.dash ? ` stroke-dasharray="${s.doors.dash}"` : ''}/>`;
      }
    }
  }
  // vertical circulation symbols
  if (s.links) for (const l of D.links) {
    const [x, y] = [X(l.p[0]), Y(l.p[1])];
    g += l.type === 'elevator'
      ? `<g stroke="${s.links}" stroke-width="0.06" fill="none"><rect x="${x - 0.9}" y="${y - 0.9}" width="1.8" height="1.8"/><line x1="${x - 0.9}" y1="${y - 0.9}" x2="${x + 0.9}" y2="${y + 0.9}"/><line x1="${x + 0.9}" y1="${y - 0.9}" x2="${x - 0.9}" y2="${y + 0.9}"/></g>`
      : '';
  }
  // people
  if (s.people) g += peopleSVG(s.people, X, Y);
  // labels
  if (s.labels) for (const r of rooms) {
    if (!s.labels.filter(r)) continue;
    const [cx, cy] = centroid(r.poly);
    g += `<text x="${X(cx)}" y="${Y(cy)}" class="${s.labels.cls}" text-anchor="middle" dominant-baseline="middle">${s.labels.text(r)}</text>`;
  }
  if (s.extra) g += s.extra({ X, Y, pts });
  return { svg: `<svg viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" class="${s.cls ?? ''}">${g}</svg>`, X, Y, W, H };
}

function peopleSVG(st, X, Y) {
  let g = '';
  for (const p of people) {
    if (p.kind === 'walking') {
      g += `<polyline points="${p.trail(p.f).map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}" fill="none" stroke="${p.through ? st.through : st.trail}" stroke-width="${st.trailW}" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>`;
      g += `<circle cx="${X(p.p[0])}" cy="${Y(p.p[1])}" r="${st.r}" fill="${p.through ? st.through : st.walking}" stroke="${st.ring}" stroke-width="0.08"/>`;
    } else if (p.kind === 'seated') {
      g += `<circle cx="${X(p.p[0])}" cy="${Y(p.p[1])}" r="${st.r * 0.85}" fill="${st.seated}" stroke="${st.ring}" stroke-width="0.06"/>`;
    } else {
      const [a, b] = p.pair;
      g += `<line x1="${X(a[0])}" y1="${Y(a[1])}" x2="${X(b[0])}" y2="${Y(b[1])}" stroke="${st.talking}" stroke-width="0.14" stroke-dasharray="0.18 0.14"/>`;
      g += `<circle cx="${X(a[0])}" cy="${Y(a[1])}" r="${st.r}" fill="${st.talking}" stroke="${st.ring}" stroke-width="0.08"/><circle cx="${X(b[0])}" cy="${Y(b[1])}" r="${st.r}" fill="${st.talking}" stroke="${st.ring}" stroke-width="0.08"/>`;
    }
  }
  return g;
}

// Scalloped redline cloud around a polygon's bbox (architects' revision cloud).
export function cloudPath(poly, X, Y, grow = 1.2, bump = 1.4) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, X(x)); x1 = Math.max(x1, X(x)); y0 = Math.min(y0, Y(y)); y1 = Math.max(y1, Y(y)); }
  x0 -= grow; y0 -= grow; x1 += grow; y1 += grow;
  const side = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(L / bump)); let d = ''; for (let i = 1; i <= n; i++) d += ` A${(L / n) * 0.62},${(L / n) * 0.62} 0 0 1 ${(ax + ((bx - ax) * i) / n).toFixed(2)},${(ay + ((by - ay) * i) / n).toFixed(2)}`; return d; };
  return { d: `M${x0},${y0}` + side(x0, y0, x1, y0) + side(x1, y0, x1, y1) + side(x1, y1, x0, y1) + side(x0, y1, x0, y0) + 'Z', box: [x0, y0, x1, y1] };
}

// ---------- 3D model ----------
// Builds the floor as a model in a z-up scene. `s` = materials and figure style.
export function buildModel(THREE, s) {
  const root = new THREE.Group();
  const H = s.wallH ?? 2.8, mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.rough ?? 0.85, metalness: 0, ...o.extra });
  const wallMat = { int: mat(s.wallInt), ext: mat(s.wallExt) }, cap = s.wallCap ? mat(s.wallCap) : null;
  const hi = new Set(s.highlight?.rooms ?? []);
  // slab
  const slab = new THREE.Mesh(new THREE.BoxGeometry(bbox.w + 4, bbox.h + 4, 0.3), mat(s.slab));
  slab.position.set(bbox.cx, bbox.cy, -0.15); slab.receiveShadow = true; root.add(slab);
  // floors per room
  for (const r of rooms) {
    const shape = new THREE.Shape(r.poly.map(([x, y]) => new THREE.Vector2(x, y)));
    const c = hi.has(r.id) && s.highlight.floor ? s.highlight.floor : s.floor(r);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat(c, { rough: 0.95 }));
    m.position.z = 0.005; m.receiveShadow = true; m.userData.room = r.id; root.add(m);
  }
  // walls
  for (const w of walls) {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), t = w.ext ? 0.3 : 0.12, h = w.ext ? (s.extH ?? H) : H;
    const geo = new THREE.BoxGeometry(L + t * 0.5, t, h);
    const mats = cap ? [wallMat[w.ext ? 'ext' : 'int'], wallMat[w.ext ? 'ext' : 'int'], wallMat[w.ext ? 'ext' : 'int'], wallMat[w.ext ? 'ext' : 'int'], cap, wallMat[w.ext ? 'ext' : 'int']] : wallMat[w.ext ? 'ext' : 'int'];
    const m = new THREE.Mesh(geo, mats);
    m.position.set((w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2, h / 2);
    m.rotation.z = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]);
    m.castShadow = m.receiveShadow = true; root.add(m);
    if (s.edges) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: s.edges })); e.position.copy(m.position); e.rotation.copy(m.rotation); root.add(e); }
  }
  // furniture
  const fMat = mat(s.furniture);
  for (const o of D.obstacles) {
    const shape = new THREE.Shape(o.poly.map(([x, y]) => new THREE.Vector2(x, y)));
    const h = Math.min(o.h ?? 0.74, 1.6);
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    const m = new THREE.Mesh(g, fMat); m.castShadow = m.receiveShadow = true; root.add(m);
    if (s.edges) root.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: s.edges })));
  }
  // people
  const figs = new THREE.Group(); root.add(figs); // figures and trails, so a view can hide people in one switch
  const fig = (x, y, colour, seated) => {
    const g = new THREE.Group(), m = mat(colour, { rough: 0.6 });
    const bodyH = seated ? 0.75 : 1.32, body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, bodyH - 0.34, 4, 10), m);
    body.rotation.x = Math.PI / 2; body.position.z = (seated ? 0.45 : 0) + bodyH / 2; body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), m); head.position.z = (seated ? 0.45 : 0) + bodyH + 0.14; head.castShadow = true;
    g.add(body, head); g.position.set(x, y, 0); figs.add(g); return g;
  };
  const walkers = [];
  for (const p of people) {
    if (p.kind === 'seated') fig(p.p[0], p.p[1], s.fig.seated, true);
    else if (p.kind === 'talking') { for (const q of p.pair) fig(q[0], q[1], s.fig.talking, false); }
    else {
      const g = fig(p.p[0], p.p[1], p.through ? s.fig.through : s.fig.walking, false);
      const trailGeo = new THREE.BufferGeometry();
      const line = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: p.through ? s.fig.through : s.fig.trail, transparent: true, opacity: 0.85 }));
      figs.add(line); walkers.push({ p, g, line });
    }
  }
  const setTime = (u) => { // u in [0,1): walkers loop along their paths
    for (const { p, g, line } of walkers) {
      const f = (p.f + u) % 1, [x, y] = p.at(f); g.position.set(x, y, 0);
      line.geometry.setFromPoints(p.trail(f).map(([x, y]) => new THREE.Vector3(x, y, 0.04)));
    }
  };
  setTime(0);
  return { root, setTime, people: figs };
}

export function lights(THREE, scene, o = {}) {
  scene.add(new THREE.HemisphereLight(o.sky ?? 0xffffff, o.ground ?? 0xd8d2c8, o.hemi ?? 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, o.sun ?? 1.6);
  sun.position.set(bbox.cx - 30, bbox.cy - 40, 60); sun.target.position.set(bbox.cx, bbox.cy, 0);
  sun.castShadow = !!o.shadows;
  if (o.shadows) { sun.shadow.mapSize.set(4096, 4096); const c = sun.shadow.camera; c.left = c.bottom = -45; c.right = c.top = 45; c.near = 1; c.far = 200; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; }
  scene.add(sun, sun.target);
}
