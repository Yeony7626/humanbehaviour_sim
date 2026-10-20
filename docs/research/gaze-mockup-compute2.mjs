// Gaze mockup compute: G (gaze heat: floor + wall faces + people hits) and E (exposure of workspaces / rooms / lounge
// zones) from the recorded 1 s frames. Deterministic cone integration (fixed ray fan, fixed elevation steps, no RNG).
// Usage: node --import ./register.mjs compute.mjs <a|b>
import { readFileSync, writeFileSync } from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const R = HERE + 'repo/';
const C = await import('file:///' + R + 'packages/sim-core/src/index.ts');
const Geo = await import('file:///' + R + 'packages/sim-core/src/geom.ts');
const which = process.argv[2];
const fit = which === 'a' ? 'arch540-a-private-offices' : 'arch540-b-open-benching';
const raw = JSON.parse(readFileSync(R + `fixtures/plans/${fit}.json`, 'utf8'));
const plan = C.loadPlan(raw);
const LV = 'L02';
const D2R = Math.PI / 180;

// ---------- parameters (gaze-research.md §1) ----------
const P = {
  eyeStand: 1.6, eyeSeat: 1.2, ceiling: 2.7, maxD: 30,
  walk: { sigma: 15, cut: 60, elevMean: -10, elevSd: 8, active: 1.0 },
  stand: { sigma: 30, cut: 60, elevMean: -10, elevSd: 8, active: 0.7 }, // T2 σ 30°, T3 phone-down 0.3
  seat: { sigma: 30, cut: 60, elevMean: 0, elevSd: 8, active: 0.2 }, // D2 p_task 0.8 → 0.2 look-up, D3 σ 30°
  meetSeat: { active: 0.0 }, // M1: gaze on participants / table, nothing leaves the room
  rayStep: 2, elevStep: 0.25, elevLo: -40, elevHi: 35,
  inView: 100, // C3 ±100°
  faceLen: 2.0, floorCell: 0.5, rasterCell: 0.25,
  headR: 0.25, bodyTop: 1.7,
};

// ---------- geometry: room faces (room boundaries minus doors), blocking furniture ----------
const rooms = plan.rooms.filter((r) => r.level === LV);
const roomIdx = new Map(plan.rooms.map((r, i) => [r.id, i]));
const doors = plan.doors.filter((d) => d.level === LV).map((d) => d.segment);
const eps = plan.epsilon_m;
const faces = []; // {a,b,room,len,nx,ny (normal into room), facade}
for (const r of rooms) {
  const ri = roomIdx.get(r.id);
  const ccw = Geo.signedArea(r.polygon) > 0;
  for (const e of Geo.edges(r.polygon)) {
    for (const s of Geo.subtractSegs(e, doors, eps)) {
      const L = Geo.segLength(s); if (L < 0.05) continue;
      const n = Math.max(1, Math.round(L / P.faceLen));
      const dx = (s[1][0] - s[0][0]) / L, dy = (s[1][1] - s[0][1]) / L;
      const nx = ccw ? -dy : dy, ny = ccw ? dx : -dx; // inward normal
      for (let k = 0; k < n; k++) {
        const a = [s[0][0] + dx * L * k / n, s[0][1] + dy * L * k / n], b = [s[0][0] + dx * L * (k + 1) / n, s[0][1] + dy * L * (k + 1) / n];
        faces.push({ a, b, room: ri, len: L / n, nx, ny, facade: false });
      }
    }
  }
}
const blockers = plan.obstacles.filter((o) => o.level === LV && /pod|cabinet|screen|planter/.test(o.id));
const xs = rooms.flatMap((r) => r.polygon.map((p) => p[0])), ys = rooms.flatMap((r) => r.polygon.map((p) => p[1]));
const X0 = Math.min(...xs) - 1, Y0 = Math.min(...ys) - 1, X1 = Math.max(...xs) + 1, Y1 = Math.max(...ys) + 1;

// Room-index raster (0.125 m) for "which room is this point in".
const RC = 0.125, RNX = Math.ceil((X1 - X0) / RC), RNY = Math.ceil((Y1 - Y0) / RC);
const roomR = new Int16Array(RNX * RNY).fill(-1);
for (const r of rooms) {
  const ri = roomIdx.get(r.id);
  const rx = r.polygon.map((p) => p[0]), ry = r.polygon.map((p) => p[1]);
  for (let iy = Math.floor((Math.min(...ry) - Y0) / RC); iy <= Math.ceil((Math.max(...ry) - Y0) / RC); iy++)
    for (let ix = Math.floor((Math.min(...rx) - X0) / RC); ix <= Math.ceil((Math.max(...rx) - X0) / RC); ix++) {
      if (ix < 0 || iy < 0 || ix >= RNX || iy >= RNY) continue;
      if (Geo.pointInPolygon([X0 + (ix + 0.5) * RC, Y0 + (iy + 0.5) * RC], r.polygon)) roomR[iy * RNX + ix] = ri;
    }
}
const roomAt = (x, y) => { const ix = Math.floor((x - X0) / RC), iy = Math.floor((y - Y0) / RC); return ix < 0 || iy < 0 || ix >= RNX || iy >= RNY ? -1 : roomR[iy * RNX + ix]; };
// Facade faces: marching outward from the face never enters a room.
for (const f of faces) {
  const mx = (f.a[0] + f.b[0]) / 2, my = (f.a[1] + f.b[1]) / 2;
  let inside = false;
  for (let d = 0.2; d < 70; d += 0.2) { const x = mx - f.nx * d, y = my - f.ny * d; if (x < X0 || y < Y0 || x > X1 || y > Y1) break; if (roomAt(x, y) >= 0) { inside = true; break; } }
  f.facade = !inside;
}

// Segment raster: per 0.25 m cell, list of segment ids. Segments: faces (id ≥ 0) and blocker edges (id = -(k+1)).
const SC = P.rasterCell, NX = Math.ceil((X1 - X0) / SC), NY = Math.ceil((Y1 - Y0) / SC);
const blockSegs = blockers.flatMap((o) => Geo.edges(o.polygon));
function rasterize(segList, idOf) {
  const cells = new Map();
  segList.forEach((s, k) => {
    const L = Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]); const n = Math.max(2, Math.ceil(L / (SC * 0.25)));
    const seen = new Set();
    for (let i = 0; i <= n; i++) {
      const x = s[0][0] + (s[1][0] - s[0][0]) * i / n, y = s[0][1] + (s[1][1] - s[0][1]) * i / n;
      const cx = Math.floor((x - X0) / SC), cy = Math.floor((y - Y0) / SC);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { // pad 1 cell for robustness
        const c = (cy + oy) * NX + cx + ox; if (seen.has(c)) continue; seen.add(c);
        if (!cells.has(c)) cells.set(c, []); cells.get(c).push(idOf(k));
      }
    }
  });
  return cells;
}
const faceSegs = faces.map((f) => [f.a, f.b]);
const cellFaces = rasterize(faceSegs, (k) => k);
const cellBlock = rasterize(blockSegs, (k) => k);

function rayHitT(ox, oy, dx, dy, s) { // param t along unit ray, or Infinity
  const sx = s[1][0] - s[0][0], sy = s[1][1] - s[0][1];
  const den = dx * sy - dy * sx; if (Math.abs(den) < 1e-12) return Infinity;
  const qx = s[0][0] - ox, qy = s[0][1] - oy;
  const t = (qx * sy - qy * sx) / den, u = (qx * dy - qy * dx) / den;
  return t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}
/** March a ray; returns {t, face} of the first face hit (blockers stop the ray with face -1 when seated=true). */
function cast(ox, oy, dx, dy, maxD, seated) {
  let cx = Math.floor((ox - X0) / SC), cy = Math.floor((oy - Y0) / SC);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tdx = Math.abs(SC / (dx || 1e-12)), tdy = Math.abs(SC / (dy || 1e-12));
  let tmx = (((dx > 0 ? cx + 1 : cx) * SC + X0) - ox) / (dx || 1e-12), tmy = (((dy > 0 ? cy + 1 : cy) * SC + Y0) - oy) / (dy || 1e-12);
  let best = Infinity, bestF = -2, tCell = 0;
  const cand = [];
  while (tCell <= maxD) {
    const c = cy * NX + cx;
    const fl = cellFaces.get(c);
    if (fl) for (const k of fl) { const t = rayHitT(ox, oy, dx, dy, faceSegs[k]); if (t < best - 1e-5) { best = t; cand.length = 0; cand.push(k); } else if (Math.abs(t - best) <= 1e-5 && t < Infinity) cand.push(k); }
    if (seated) { const bl = cellBlock.get(c); if (bl) for (const k of bl) { const t = rayHitT(ox, oy, dx, dy, blockSegs[k]); if (t < best - 1e-5) { best = t; cand.length = 0; bestF = -1; } } }
    if (best < Infinity && best <= Math.min(tmx, tmy)) break; // padded raster: a hit within the next cell is final
    if (tmx < tmy) { tCell = tmx; tmx += tdx; cx += stepX; } else { tCell = tmy; tmy += tdy; cy += stepY; }
    if (cx < 0 || cy < 0 || cx >= NX || cy >= NY) break;
  }
  if (best > maxD) return { t: Infinity, face: -2 };
  if (!cand.length) return { t: best, face: bestF };
  if (cand.length === 1) return { t: best, face: cand[0] };
  const r = roomAt(ox + dx * (best - 0.03), oy + dy * (best - 0.03));
  return { t: best, face: cand.find((k) => faces[k].room === r) ?? cand[0] };
}
const losFree = (ax, ay, bx, by, seated) => { const d = Math.hypot(bx - ax, by - ay); if (d < 1e-6) return true; const h = cast(ax, ay, (bx - ax) / d, (by - ay) / d, d, seated); return h.t >= d - 1e-4; };

// ---------- kernels ----------
const gauss = (x, s) => Math.exp(-0.5 * (x / s) ** 2);
function azWeights(sigma, cut) { const o = [], w = []; for (let a = -cut; a <= cut + 1e-9; a += P.rayStep) { o.push(a); w.push(gauss(a, sigma)); } const s = w.reduce((p, q) => p + q, 0); return { o, w: w.map((v) => v / s) }; }
function elWeights(mean, sd) { const e = [], w = []; for (let a = P.elevLo; a <= P.elevHi + 1e-9; a += P.elevStep) { e.push(a); w.push(gauss(a - mean, sd)); } const s = w.reduce((p, q) => p + q, 0); return { e, w: w.map((v) => v / s) }; }
const K = {
  walk: { az: azWeights(P.walk.sigma, P.walk.cut), el: elWeights(P.walk.elevMean, P.walk.elevSd), eye: P.eyeStand, active: P.walk.active, sigma: P.walk.sigma },
  stand: { az: azWeights(P.stand.sigma, P.stand.cut), el: elWeights(P.stand.elevMean, P.stand.elevSd), eye: P.eyeStand, active: P.stand.active, sigma: P.stand.sigma },
  seat: { az: azWeights(P.seat.sigma, P.seat.cut), el: elWeights(P.seat.elevMean, P.seat.elevSd), eye: P.eyeSeat, active: P.seat.active, sigma: P.seat.sigma },
};

// ---------- frames ----------
const fb = readFileSync(HERE + `out/frames-${which}.f32`);
const F = new Float32Array(fb.buffer, fb.byteOffset, fb.length / 4);
const N = F.length / 8;
const T0 = 3600, T1 = 23400, NT = T1 - T0 + 1;
const tOff = new Int32Array(NT + 1); { let k = 0; for (let s = 0; s < NT; s++) { tOff[s] = k; while (k < N && F[k * 8] === T0 + s) k++; } tOff[NT] = N; }
const maxId = 400;
const posAt = (s, id) => { if (s < 0 || s >= NT) return null; for (let k = tOff[s]; k < tOff[s + 1]; k++) if (F[k * 8 + 1] === id) return k; return null; };
// Index of each actor's row per second (for look-ahead): build id→row map per second lazily via arrays.
const rowOf = new Int32Array(NT * maxId).fill(-1);
for (let s = 0; s < NT; s++) for (let k = tOff[s]; k < tOff[s + 1]; k++) rowOf[s * maxId + F[k * 8 + 1]] = k;

const isMeetRoom = (ri) => ri >= 0 && plan.rooms[ri].tag === 'meeting';
// Seated heading override (mockup assumption): face the nearest point of the nearest furniture piece in the same room
// within 1.0 m (bench / table / pod) — the plan has no heading_deg, so the loader faces every desk to the room centroid.
const obsSame = plan.obstacles.filter((o) => o.level === LV);
const facing = new Map();
function seatDir(x, y, ri, h) {
  const key = x.toFixed(3) + ',' + y.toFixed(3);
  if (facing.has(key)) return facing.get(key) ?? h;
  let bd = 1.0, bp = null;
  for (const o of obsSame) for (const e of Geo.edges(o.polygon)) {
    const [[ax, ay], [bx, by]] = e; const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0; const px = ax + t * dx, py = ay + t * dy;
    const d = Math.hypot(px - x, py - y); if (d < bd && roomAt(px - (px - x) * 0.05, py - (py - y) * 0.05) === ri) { bd = d; bp = [px, py]; }
  }
  const v = bp && bd > 0.05 ? Math.atan2(bp[1] - y, bp[0] - x) : null; facing.set(key, v); return v ?? h;
}
const PUBLIC_STAND = new Set(['corridor', 'elevator-lobby', 'reception', 'lobby', 'cafe-kitchen', 'print-aux', 'open-plan']);
let seatOverride = 0;
// Viewer samples: {x,y,dir(rad),kind,w,id,room,tgt,t}. Stationary rows are merged into intervals.
const viewers = [];
const last = new Map();
for (let s = 0; s < NT; s++) {
  for (let k = tOff[s]; k < tOff[s + 1]; k++) {
    const id = F[k * 8 + 1], x = F[k * 8 + 2], y = F[k * 8 + 3], h = F[k * 8 + 4], st = F[k * 8 + 5], dr = F[k * 8 + 6], dt = F[k * 8 + 7];
    if (st === 4 || st === 5 || st === 0) { last.delete(id); continue; }
    if (st === 1 || st === 2) {
      let dir = h; const nk = s + 1 < NT ? rowOf[(s + 1) * maxId + id] : -1; // W1: aim at the path point ~1 s ahead
      if (nk >= 0) { const ddx = F[nk * 8 + 2] - x, ddy = F[nk * 8 + 3] - y; if (Math.hypot(ddx, ddy) > 0.15) dir = Math.atan2(ddy, ddx); }
      viewers.push({ x, y, dir, kind: 'walk', w: 1, id, room: roomAt(x, y), tgt: -1, t: s, t1: s });
      last.delete(id); continue;
    }
    const kind = st === 6 ? (isMeetRoom(dr) ? 'meet' : 'seat') : 'stand';
    const L = last.get(id);
    if (L && L.kind === kind && L.t1 === s - 1 && Math.abs(L.x - x) < 1e-3 && Math.abs(L.y - y) < 1e-3 && Math.abs(L.h - h) < 1e-4) { L.w++; L.t1 = s; continue; }
    const rr = roomAt(x, y); let dir = h;
    if (kind === 'seat') { const nd = seatDir(x, y, rr, h); if (nd !== h) seatOverride++; dir = nd; }
    const v = { x, y, dir, kind, w: 1, id, room: rr, tgt: dt, t: s, t1: s, h };
    viewers.push(v); last.set(id, v);
  }
}
const cnt = {}; for (const v of viewers) { cnt[v.kind] = (cnt[v.kind] || 0) + v.w; }
console.log(which, 'seat heading overrides', seatOverride, 'furniture-facing seats', [...facing.values()].filter((v) => v !== null).length, '/', facing.size);
console.log(which, 'viewer records', viewers.length, 'person-s by kind', cnt);

// ---------- G: gaze heat ----------
const FC = P.floorCell, FNX = Math.ceil((X1 - X0) / FC), FNY = Math.ceil((Y1 - Y0) / FC);
const Gfloor = new Float64Array(FNX * FNY), Gface = new Float64Array(faces.length);
const GfaceWalk = new Float64Array(faces.length);
let Gceil = 0, Gvoid = 0, Gblock = 0, Gtot = 0;
const tally = { walk: { env: 0, people: 0, ps: 0 }, stand: { env: 0, people: 0, ps: 0 } };
// v2: wall looks resolved by hit height (0.1 m bins, 0–2.7 m) and along the face (0.25 m); furniture tops at 0.75 m.
const ZB = 27, ZH = 0.1, UB = 0.25, FURN_Z = 0.75;
const gzAll = new Float64Array(faces.length * ZB), gzMove = new Float64Array(faces.length * ZB);
const uOff = new Int32Array(faces.length + 1); faces.forEach((f, i) => { uOff[i + 1] = uOff[i] + Math.max(1, Math.ceil(f.len / UB)); });
const gzuMove = new Float64Array(uOff[faces.length] * ZB);
const hHist = { walk: new Float64Array(ZB), stand: new Float64Array(ZB), seat: new Float64Array(ZB), walk2to10: new Float64Array(ZB) };
let Gfurn = 0, Gscreen = 0;
const furnR = new Uint8Array(RNX * RNY);
for (const o of plan.obstacles.filter((o) => o.level === LV)) {
  const ox = o.polygon.map((p) => p[0]), oy = o.polygon.map((p) => p[1]);
  for (let iy = Math.floor((Math.min(...oy) - Y0) / RC); iy <= Math.ceil((Math.max(...oy) - Y0) / RC); iy++)
    for (let ix = Math.floor((Math.min(...ox) - X0) / RC); ix <= Math.ceil((Math.max(...ox) - X0) / RC); ix++) {
      if (ix < 0 || iy < 0 || ix >= RNX || iy >= RNY) continue;
      if (Geo.pointInPolygon([X0 + (ix + 0.5) * RC, Y0 + (iy + 0.5) * RC], o.polygon)) furnR[iy * RNX + ix] = 1;
    }
}
const furnAt = (x, y) => { const ix = Math.floor((x - X0) / RC), iy = Math.floor((y - Y0) / RC); return ix >= 0 && iy >= 0 && ix < RNX && iy < RNY && furnR[iy * RNX + ix] === 1; };
function deposit(v) {
  const k = v.kind === 'walk' ? K.walk : v.kind === 'stand' ? K.stand : v.kind === 'seat' ? K.seat : null;
  if (!k) return;
  const W = v.w * k.active; if (W <= 0) return;
  Gtot += W;
  for (let i = 0; i < k.az.o.length; i++) {
    const a = v.dir + k.az.o[i] * D2R, dx = Math.cos(a), dy = Math.sin(a), wa = W * k.az.w[i];
    const hit = cast(v.x, v.y, dx, dy, P.maxD, v.kind === 'seat');
    const d = Math.min(hit.t, P.maxD);
    for (let j = 0; j < k.el.e.length; j++) {
      const el = k.el.e[j], w = wa * k.el.w[j];
      if (el < 0 && (v.kind === 'seat')) { Gfurn += w; continue; } // seated downward gaze lands on the worksurface (Assump)
      if (el < 0) {
        const rt = (k.eye - FURN_Z) / Math.tan(-el * D2R); // crosses the 0.75 m furniture-top plane
        if (rt < d && furnAt(v.x + dx * rt, v.y + dy * rt)) { Gfurn += w; continue; }
        const r = k.eye / Math.tan(-el * D2R);
        if (r < d) { const fx = Math.floor((v.x + dx * r - X0) / FC), fy = Math.floor((v.y + dy * r - Y0) / FC); Gfloor[fy * FNX + fx] += w; continue; }
      }
      if (hit.face === -2) { Gvoid += w; continue; }
      const z = k.eye + d * Math.tan(el * D2R);
      if (z > P.ceiling) { Gceil += w; continue; }
      if (hit.face === -1) { Gscreen += w; Gblock += w; continue; }
      const mv = v.kind === 'walk' || (v.kind === 'stand' && v.room >= 0 && PUBLIC_STAND.has(plan.rooms[v.room].tag));
      Gface[hit.face] += w; if (mv) GfaceWalk[hit.face] += w;
      const zb = Math.min(ZB - 1, Math.max(0, Math.floor(z / ZH)));
      gzAll[hit.face * ZB + zb] += w; hHist[v.kind][zb] += w; if (v.kind === 'walk' && d >= 2 && d <= 10) hHist.walk2to10[zb] += w;
      if (mv) {
        gzMove[hit.face * ZB + zb] += w;
        const f = faces[hit.face], fl = f.len, px = v.x + dx * d - f.a[0], py = v.y + dy * d - f.a[1];
        const u = Math.min(uOff[hit.face + 1] - uOff[hit.face] - 1, Math.max(0, Math.floor((px * (f.b[0] - f.a[0]) + py * (f.b[1] - f.a[1])) / fl / UB)));
        gzuMove[(uOff[hit.face] + u) * ZB + zb] += w;
      }
    }
  }
}
let tg = performance.now();
for (const v of viewers) deposit(v);
console.log(which, 'G done', ((performance.now() - tg) / 1000).toFixed(1), 's; mass', Gtot.toFixed(0), 'ceil', Gceil.toFixed(0), 'void', Gvoid.toFixed(0), 'blocked', Gblock.toFixed(0));

// People hits (walking + standing viewers, every 2 s ×2): body column 0–1.7 m, r 0.25 m, LOS through walls.
const PH_STEP = 2;
const normPdf = (k) => { // kernel density per degree at offset o (for azimuth-mass integration)
  return (o) => (Math.abs(o) > 60 ? 0 : gauss(o, k.sigma) / k.az.w.reduce((p, q, i) => p + gauss(k.az.o[i], k.sigma), 0) / P.rayStep);
};
const pdfWalk = normPdf(K.walk), pdfStand = normPdf(K.stand);
const Phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
for (const v of viewers) {
  if (v.kind !== 'walk' && v.kind !== 'stand') continue;
  const k = v.kind === 'walk' ? K.walk : K.stand, pdf = v.kind === 'walk' ? pdfWalk : pdfStand, kk = v.kind === 'walk' ? P.walk : P.stand;
  for (let s = v.t; s <= v.t1; s++) {
    if ((s % PH_STEP) !== 0) continue;
    tally[v.kind].ps += PH_STEP * k.active;
    let mass = 0;
    for (let r = tOff[s]; r < tOff[s + 1]; r++) {
      const id = F[r * 8 + 1]; if (id === v.id) continue;
      const st = F[r * 8 + 5]; if (st === 4 || st === 5) continue;
      const ox = F[r * 8 + 2] - v.x, oy = F[r * 8 + 3] - v.y, d = Math.hypot(ox, oy);
      if (d > P.maxD || d < 0.3) continue;
      let o = (Math.atan2(oy, ox) - v.dir) / D2R; o = ((o + 540) % 360) - 180;
      if (Math.abs(o) > 60) continue;
      if (!losFree(v.x, v.y, F[r * 8 + 2], F[r * 8 + 3], false)) continue;
      const half = Math.atan(P.headR / d) / D2R;
      const az = pdf(o) * 2 * half;
      const top = (st === 6 ? 1.3 : P.bodyTop) - k.eye;
      const vert = Phi((Math.atan(top / d) / D2R - kk.elevMean) / kk.elevSd) - Phi((Math.atan(-k.eye / d) / D2R - kk.elevMean) / kk.elevSd);
      mass += az * vert;
    }
    tally[v.kind].people += PH_STEP * k.active * Math.min(1, mass);
  }
}
console.log(which, 'people-hit share', JSON.stringify(Object.fromEntries(Object.entries(tally).map(([kk, t]) => [kk, (t.people / t.ps).toFixed(3)]))));

// ---------- E: exposure ----------
// Targets: desks (head point 1.2 m), meeting-room seats, café / lounge cells.
const T = plan.targets.filter((t) => t.level === LV);
const deskT = T.filter((t) => t.type === 'desk');
const meetT = T.filter((t) => plan.rooms[roomIdx.get(t.room)].tag === 'meeting');
const loungeRooms = rooms.filter((r) => r.tag === 'cafe-kitchen' || /lounge|wellness/i.test(r.label ?? '')).map((r) => roomIdx.get(r.id));
const loungeCells = [];
for (const ri of loungeRooms) {
  const r = plan.rooms[ri]; const rx = r.polygon.map((p) => p[0]), ry = r.polygon.map((p) => p[1]);
  for (let y = Math.min(...ry) + 0.25; y < Math.max(...ry); y += 0.5) for (let x = Math.min(...rx) + 0.25; x < Math.max(...rx); x += 0.5)
    if (Geo.pointInPolygon([x, y], r.polygon)) loungeCells.push({ x, y, room: ri });
}
const tIndex = new Map(plan.targets.map((t, i) => [t.id, i]));
function exposure(points, opts) {
  // points: [{x,y,room,ti}]. Returns per point {inView, looked, lookedWalk} person-seconds.
  const res = points.map(() => ({ inView: 0, looked: 0, lookedWalk: 0, inViewWalk: 0 }));
  const memo = new Map();
  // spatial bucket of points (5 m)
  const B = 5, bk = new Map();
  points.forEach((p, i) => { const key = Math.floor(p.x / B) + ',' + Math.floor(p.y / B); if (!bk.has(key)) bk.set(key, []); bk.get(key).push(i); });
  const R5 = Math.ceil(P.maxD / B);
  for (const v of viewers) {
    if (opts.walkersOnly && v.kind !== 'walk') continue;
    const k = v.kind === 'walk' ? K.walk : v.kind === 'stand' ? K.stand : K.seat;
    const active = v.kind === 'meet' ? 0 : k.active, sigma = k.sigma;
    const seated = v.kind === 'seat' || v.kind === 'meet';
    const bx = Math.floor(v.x / B), by = Math.floor(v.y / B);
    const vc = Math.floor((v.x - X0) / SC) + Math.floor((v.y - Y0) / SC) * NX;
    for (let gy = by - R5; gy <= by + R5; gy++) for (let gx = bx - R5; gx <= bx + R5; gx++) {
      const list = bk.get(gx + ',' + gy); if (!list) continue;
      for (const i of list) {
        const p = points[i];
        if (opts.excludeSameRoom && p.room === v.room) continue;
        if (p.ti >= 0 && p.ti === v.tgt) continue; // own desk / seat
        const ox = p.x - v.x, oy = p.y - v.y, d = Math.hypot(ox, oy);
        if (d > P.maxD || d < 0.3) continue;
        let o = (Math.atan2(oy, ox) - v.dir) / D2R; o = ((o + 540) % 360) - 180;
        if (Math.abs(o) > P.inView) continue;
        const key = vc * 4096 + i + (seated ? 0.5 : 0);
        let los = memo.get(key);
        if (los === undefined) { los = losFree(v.x, v.y, p.x, p.y, seated); memo.set(key, los); }
        if (!los) continue;
        res[i].inView += v.w; if (v.kind === 'walk' || v.kind === 'stand') res[i].inViewWalk += v.w;
        if (Math.abs(o) <= 60 && active > 0) { const lw = v.w * active * gauss(o, sigma); res[i].looked += lw; if (v.kind === 'walk' || v.kind === 'stand') res[i].lookedWalk += lw; }
      }
    }
  }
  return res;
}
tg = performance.now();
const deskPts = deskT.map((t) => ({ x: t.point[0], y: t.point[1], room: roomIdx.get(t.room), ti: tIndex.get(t.id) }));
// Open-plan desks: neighbours count (same-room viewers included); cellular desks: only viewers outside the office.
const isCell = (ri) => plan.rooms[ri].tag === 'cellular';
const eOpen = exposure(deskPts.map((p) => (isCell(p.room) ? { ...p, room: -99 } : p)), { excludeSameRoom: false });
const eCell = exposure(deskPts, { excludeSameRoom: true });
const deskE = deskPts.map((p, i) => ({ id: deskT[i].id, x: p.x, y: p.y, room: plan.rooms[p.room].id, roomLabel: plan.rooms[p.room].label, tag: plan.rooms[p.room].tag, ...(isCell(p.room) ? eCell[i] : eOpen[i]) }));
const meetPts = meetT.map((t) => ({ x: t.point[0], y: t.point[1], room: roomIdx.get(t.room), ti: tIndex.get(t.id) }));
const eMeet = exposure(meetPts, { excludeSameRoom: true });
const meetE = meetPts.map((p, i) => ({ id: meetT[i].id, x: p.x, y: p.y, room: plan.rooms[p.room].id, ...eMeet[i] }));
const eLounge = exposure(loungeCells.map((c) => ({ ...c, ti: -1 })), { excludeSameRoom: true, walkersOnly: true });
const loungeE = loungeCells.map((c, i) => ({ x: c.x, y: c.y, room: plan.rooms[c.room].id, ...eLounge[i] }));
console.log(which, 'E done', ((performance.now() - tg) / 1000).toFixed(1), 's');

// Room-level summaries.
const byRoom = (arr) => { const m = {}; for (const e of arr) { (m[e.room] ??= { n: 0, inView: 0, looked: 0, lookedWalk: 0 }); m[e.room].n++; m[e.room].inView += e.inView; m[e.room].looked += e.looked; m[e.room].lookedWalk += e.lookedWalk; } for (const k in m) { for (const f of ['inView', 'looked', 'lookedWalk']) m[k][f] /= m[k].n; } return m; };

// ---------- first-person sample ----------
// Walking sample 08:30–09:15 in circulation (corridor / lobby / reception) whose ±45° view holds the most wall-face G.
const circ = new Set(rooms.filter((r) => ['corridor', 'elevator-lobby', 'reception', 'lobby'].includes(r.tag) && !/vestibule/i.test(r.label ?? '')).map((r) => roomIdx.get(r.id)));
let best = null, bestScore = -1;
for (const v of viewers) {
  if (v.kind !== 'walk' || v.t < 1800 || v.t > 4500 || !circ.has(v.room)) continue;
  let sc = 0, depth = 0;
  for (let a = -45; a <= 45; a += 5) { const h = cast(v.x, v.y, Math.cos(v.dir + a * D2R), Math.sin(v.dir + a * D2R), P.maxD, false); if (h.face >= 0 && !faces[h.face].facade) { sc += GfaceWalk[h.face] / faces[h.face].len; }  if (h.face >= 0) { depth += Math.min(h.t, 30); } }
  sc *= Math.min(1, depth / 19 / 10); // prefer views with some depth (≥ 8 m mean)
  if (sc > bestScore) { bestScore = sc; best = v; }
}
const W = 960, FOV = 90;
const fpCols = [];
for (let c = 0; c < W; c++) {
  const a = Math.atan(Math.tan(FOV / 2 * D2R) * ((c + 0.5) / W * 2 - 1)); // perspective column angle
  const ang = best.dir - a; // screen x right = clockwise
  const h = cast(best.x, best.y, Math.cos(ang), Math.sin(ang), 60, false);
  fpCols.push({ off: -a / D2R, t: h.t, face: h.face });
}
// Other people visible at that second (for silhouettes).
const fpPeople = [];
for (let r = tOff[best.t]; r < tOff[best.t + 1]; r++) {
  const id = F[r * 8 + 1]; if (id === best.id) continue; const st = F[r * 8 + 5]; if (st === 4 || st === 5) continue;
  const x = F[r * 8 + 2], y = F[r * 8 + 3]; if (Math.hypot(x - best.x, y - best.y) > 40) continue;
  if (losFree(best.x, best.y, x, y, false)) fpPeople.push({ x, y, st });
}

// ---------- export ----------
const out = {
  which, fit, name: raw.name ?? fit, params: P, bbox: [X0, Y0, X1, Y1],
  rooms: rooms.map((r) => ({ id: r.id, label: r.label ?? r.id, tag: r.tag, polygon: r.polygon, circ: r.is_circulation })),
  obstacles: plan.obstacles.filter((o) => o.level === LV).map((o) => ({ id: o.id, polygon: o.polygon, blocks: /pod|cabinet|screen|planter/.test(o.id) })),
  doors: plan.doors.filter((d) => d.level === LV).map((d) => d.segment),
  faces: faces.map((f, i) => ({ a: f.a, b: f.b, room: plan.rooms[f.room].id, len: f.len, nx: f.nx, ny: f.ny, facade: f.facade, g: Gface[i], gWalk: GfaceWalk[i],
    gz: Array.from(gzAll.subarray(i * ZB, (i + 1) * ZB), (x) => +x.toFixed(3)), gzMove: Array.from(gzMove.subarray(i * ZB, (i + 1) * ZB), (x) => +x.toFixed(3)),
    gzu: GfaceWalk[i] > 0 ? Array.from(gzuMove.subarray(uOff[i] * ZB, uOff[i + 1] * ZB), (x) => +x.toFixed(3)) : null, nu: uOff[i + 1] - uOff[i] })),
  zbins: { n: ZB, h: ZH, ub: UB, furnZ: FURN_Z }, hHist: Object.fromEntries(Object.entries(hHist).map(([k, a]) => [k, Array.from(a)])),
  floor: { x0: X0, y0: Y0, cell: FC, nx: FNX, ny: FNY, g: Array.from(Gfloor, (v) => +v.toFixed(3)) },
  gTotals: { mass: Gtot, ceiling: Gceil, void: Gvoid, blocked: Gblock, furnTop: Gfurn, screen: Gscreen, floor: Gfloor.reduce((p, q) => p + q, 0), wall: Gface.reduce((p, q) => p + q, 0), facade: faces.reduce((p, f, i) => p + (f.facade ? Gface[i] : 0), 0) },
  personSeconds: cnt, peopleShare: Object.fromEntries(Object.entries(tally).map(([kk, t]) => [kk, t.people / t.ps])),
  headcount: new Set(viewers.map((v) => v.id)).size,
  desks: deskE, meetSeats: meetE, meetRooms: byRoom(meetE), cellRooms: byRoom(deskE.filter((d) => d.tag === 'cellular')), lounge: loungeE, loungeRooms: byRoom(loungeE),
  fp: { x: best.x, y: best.y, dir: best.dir, t: best.t, clock: 8 + best.t / 3600, room: plan.rooms[best.room]?.label, fov: FOV, cols: fpCols, people: fpPeople, eye: P.eyeStand, ceiling: P.ceiling, kernel: { sigma: P.walk.sigma, cut: P.walk.cut, elevMean: P.walk.elevMean, elevSd: P.walk.elevSd } },
};
writeFileSync(HERE + `out/gaze2-${which}.json`, JSON.stringify(out));
console.log(which, 'wrote', 'faces', faces.length, 'facade', faces.filter((f) => f.facade).length, 'desks', deskE.length, 'meet seats', meetE.length, 'lounge cells', loungeE.length, 'fp', out.fp.room, out.fp.clock.toFixed(2));
console.log(which, 'gTotals', JSON.stringify(out.gTotals, (k, v) => typeof v === 'number' ? +v.toFixed(0) : v));
