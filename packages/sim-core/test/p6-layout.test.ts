// P6 layout generator gate, sim-core side (spec §13 P6 "Layout generator and suggest layouts": layout.clearances_exact,
// layout.generator_deterministic, layout.candidates_bounded_tier, layout.baseline_rule_not_sim; contract §6 "layout
// generator", §11.2 "Suggested layouts as variants", §11.4.1–11.4.3, §11.4.7; tolerances §12 "Layout geometry ≤ 1e-9 m / m²",
// "Layout generator … bytes … exact"). The two suggest.* lines are packages/ui/test/p6-suggest.test.ts.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/layout/*`.
//
// API assumed (spec §6 names and shapes; readings recorded in the gate-author report):
//   generateLayouts(stated: PlanFile, space: { kind: 'room', id }, opts?: { max_candidates?, replace_drawn? })
//     → { candidates: LayoutCandidate[], places_required, places_fit, notes }
//   LayoutCandidate = { id, space, tag, kit, variant, edits, places: { desk, seat, counter }, aisles: Rect[],
//     keep_clear: KeepClear[], assumed }; Rect = { level, polygon: [x,y][4], class: 'primary'|'secondary'|'egress', width_m };
//     KeepClear = { level, polygon, reason: 'door'|'swing'|'counter'|'window', source_id }
//   edits use only existing ops (§11.2): element add { op: 'add', element } (no `kind`), element remove (replace_drawn),
//     target add { op: 'add', kind: 'target', entity } / remove / modify { set: { point, heading_deg } }, service_point modify.
//   furnishBaseline(stated, space) → Edit[]
// Readings (gate author's; listed for the owner):
//   * "place count" of a candidate = its target `add` edits of type desk or seat; it must also equal places.desk + places.seat.
//   * "generated target" = a target the candidate adds or moves (target add / target modify edits).
//   * Access point (spec clarification 2026-10-22): the target's `point`, reached when it lies within 0.7 m (the chair zone)
//     of the connected union of aisle and keep-clear polygons, and that union contains the midpoint of a passable threshold
//     of the room (in or on one of its polygons, ≤ 1e-9 m). The union is connected through positive-area overlap or a shared
//     boundary of positive length.
//   * reasons (spec clarification): added elements named by id; added targets as the §11.2 `targets/*: N added` count.
//   * Door keep-clear: besides the generator's own `keep_clear` (which must exist per door, reason "door"), the hand
//     rectangle in `meta.doors_room_side` (width + 0.3 m each side × 1.5 m, room side; it contains the into-room leaf
//     sector since every width ≤ 1.5 m) must be free of blocking footprints, so an empty or shrunken keep-clear cannot pass.
//   * Window band: every element in the room, generated or kept, with resolved height_m > 1.1 m keeps ≥ 1.0 m from the
//     glazed threshold to outside.
//   * "distinct applied plan.hash": entity ids embed the candidate index (lay-<space>-<k>-<n>, §11.4.3 step 5), which alone
//     makes hashes differ, so distinctness is also checked with the candidate's own id prefix replaced by one neutral token.
//   * The cafe is generated with replace_drawn: true (its counter target is stated, so §11.4.1 read literally calls it
//     drawn); the counter target must then be moved, not removed (kit rule).
//   * Module graph (spec clarification 2026-10-22): every import specifier (incl. `import type`, `export … from`, dynamic
//     import) of src/layout/*.ts must resolve inside src/plan/, src/geom.ts, src/layout/, or the pure, run-independent
//     src/hash.ts and src/programmes/*. Transitively nothing that reads run results is reachable: src/sim.ts, src/record/*
//     (run records, logs, keyframes, trajectories) and src/metrics/* (run metrics) except metrics/gazeConfig.ts (config
//     defaults, no run data; reached through plan/loader → config.ts today), and nothing outside sim-core/src (no ui
//     design-worker output).
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyEditsStated, applyVariant, buildGrid, canonicalJson, cellOf, classifyVariant, furnishBaseline, generateLayouts, hashOf,
  isBlocking, isPassable, loadPlan, reachable, resolveElement, walkHash,
  type LoaderError, type Obstacle, type Plan,
} from '../src/index';

// ---------- fixtures ----------
const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const ROOMS = fx('layout/rooms.json');
const META = ROOMS.meta;
const SPACES: string[] = Object.keys(META.rooms);
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
function load(json: unknown): Plan {
  const p = loadPlan(structuredClone(json));
  if (isErrors(p)) throw new Error(`loader rejected: ${errText(p)}`);
  return p as Plan;
}
const space = (id: string) => ({ kind: 'room' as const, id });
const gen = (stated: unknown, id: string, opts?: object): any => (generateLayouts as any)(structuredClone(stated), space(id), opts === undefined ? undefined : structuredClone(opts));
const optsOf = (id: string) => META.rooms[id].opts as object;

// ---------- verification geometry (exact arithmetic on polygons; tol §12) ----------
type P = [number, number];
const TOL = 1e-9;
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
const len = (a: P) => Math.hypot(a[0], a[1]);
const signedArea = (p: P[]) => { let s = 0; for (let i = 0; i < p.length; i++) s += cross(p[i], p[(i + 1) % p.length]); return s / 2; };
const area = (p: P[]) => Math.abs(signedArea(p));
const ccw = (p: P[]) => (signedArea(p) < 0 ? [...p].reverse() : [...p]);
function isConvex(p: P[]): boolean {
  const q = ccw(p);
  for (let i = 0; i < q.length; i++) if (cross(sub(q[(i + 1) % q.length], q[i]), sub(q[(i + 2) % q.length], q[(i + 1) % q.length])) < -TOL) return false;
  return true;
}
/** Sutherland–Hodgman: `subject` (any simple polygon) clipped by the convex `clip`; the result's area is the intersection area. */
function clipConvex(subject: P[], clip: P[]): P[] {
  let out = [...subject];
  const c = ccw(clip);
  for (let i = 0; i < c.length && out.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length], e = sub(b, a);
    const inside = (p: P) => cross(e, sub(p, a)) >= 0;
    const hit = (p: P, q: P): P => { const d = sub(q, p), t = cross(e, sub(a, p)) / cross(e, d); return [p[0] + t * d[0], p[1] + t * d[1]]; };
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) {
      const p = inp[j], q = inp[(j + 1) % inp.length];
      if (inside(q)) { if (!inside(p)) out.push(hit(p, q)); out.push(q); } else if (inside(p)) out.push(hit(p, q));
    }
  }
  return out;
}
function interArea(a: P[], b: P[]): number {
  if (isConvex(b)) return out3(clipConvex(a, b));
  if (isConvex(a)) return out3(clipConvex(b, a));
  throw new Error('verification needs one convex polygon of each pair');
}
const out3 = (p: P[]) => (p.length < 3 ? 0 : area(p));
function pointIn(p: P, poly: P[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function distPtSeg(p: P, a: P, b: P): number {
  const d = sub(b, a), L2 = dot(d, d);
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / L2));
  return len(sub(p, [a[0] + t * d[0], a[1] + t * d[1]]));
}
const edgesOf = (p: P[]): [P, P][] => p.map((v, i) => [v, p[(i + 1) % p.length]] as [P, P]);
const distPtPoly = (p: P, poly: P[]) => (pointIn(p, poly) ? 0 : Math.min(...edgesOf(poly).map(([a, b]) => distPtSeg(p, a, b))));
function segsCross(a: P, b: P, c: P, d: P): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a)), d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return ((d1 > TOL && d2 < -TOL) || (d1 < -TOL && d2 > TOL)) && ((d3 > TOL && d4 < -TOL) || (d3 < -TOL && d4 > TOL));
}
function distSegSeg(a: P, b: P, c: P, d: P): number {
  if (segsCross(a, b, c, d)) return 0;
  return Math.min(distPtSeg(a, c, d), distPtSeg(b, c, d), distPtSeg(c, a, b), distPtSeg(d, a, b));
}
function distSegPoly(a: P, b: P, poly: P[]): number {
  if (pointIn(a, poly) || pointIn(b, poly)) return 0;
  return Math.min(...edgesOf(poly).map(([c, d]) => distSegSeg(a, b, c, d)));
}
/** Length of segment ab strictly inside the convex polygon (Cyrus–Beck, then the piece must not lie on the boundary). */
function segInsideLen(a: P, b: P, poly: P[]): number {
  const q = ccw(poly), d = sub(b, a);
  let t0 = 0, t1 = 1;
  for (const [u, v] of edgesOf(q)) {
    const e = sub(v, u), num = cross(e, sub(a, u)), den = cross(e, d); // inside: cross(e, p − u) ≥ 0
    if (Math.abs(den) < 1e-15) { if (num < 0) return 0; continue; }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return 0;
  }
  const m: P = [a[0] + ((t0 + t1) / 2) * d[0], a[1] + ((t0 + t1) / 2) * d[1]];
  const onBoundary = Math.min(...edgesOf(q).map(([u, v]) => distPtSeg(m, u, v))) <= TOL;
  return onBoundary ? 0 : (t1 - t0) * len(d);
}
/** Total length along which an edge of a lies on an edge of b (collinear overlap). */
function sharedBoundary(a: P[], b: P[]): number {
  let s = 0;
  for (const [p, q] of edgesOf(a)) {
    const e = sub(q, p), L = len(e);
    if (L === 0) continue;
    const u: P = [e[0] / L, e[1] / L];
    for (const [r, t] of edgesOf(b)) {
      if (Math.abs(cross(u, sub(r, p))) > TOL || Math.abs(cross(u, sub(t, p))) > TOL) continue;
      const r1 = dot(sub(r, p), u), t1 = dot(sub(t, p), u);
      s += Math.max(0, Math.min(L, Math.max(r1, t1)) - Math.max(0, Math.min(r1, t1)));
    }
  }
  return s;
}
/** Two polygons overlap with positive area or share a boundary of positive length (no convexity needed). */
function polygonsJoin(a: P[], b: P[]): boolean {
  for (const [p, q] of edgesOf(a)) for (const [r, t] of edgesOf(b)) if (segsCross(p, q, r, t)) return true;
  const strictlyIn = (v: P, poly: P[]) => pointIn(v, poly) && Math.min(...edgesOf(poly).map(([u, w]) => distPtSeg(v, u, w))) > TOL;
  if (a.some((v) => strictlyIn(v, b)) || b.some((v) => strictlyIn(v, a))) return true;
  if (sharedBoundary(a, b) > TOL) return true;
  // Identical / nested polygons with every vertex on the other's boundary: the centroid of one lies inside the other.
  const c = (p: P[]): P => [p.reduce((s, v) => s + v[0], 0) / p.length, p.reduce((s, v) => s + v[1], 0) / p.length];
  return strictlyIn(c(a), b) || strictlyIn(c(b), a);
}
/** 4 vertices, right angles; returns the two side lengths. */
function rectSides(p: P[]): [number, number] | null {
  if (!Array.isArray(p) || p.length !== 4) return null;
  for (let i = 0; i < 4; i++) {
    const e1 = sub(p[(i + 1) % 4], p[i]), e2 = sub(p[(i + 2) % 4], p[(i + 1) % 4]);
    if (Math.abs(dot(e1, e2)) > TOL * Math.max(1, len(e1) * len(e2))) return null;
  }
  return [len(sub(p[1], p[0])), len(sub(p[2], p[1]))];
}

// ---------- candidate helpers ----------
const isPlanEdit = (e: any) => e && e.kind !== undefined;
const addedElements = (c: any): Obstacle[] => c.edits.filter((e: any) => !isPlanEdit(e) && e.op === 'add').map((e: any) => e.element);
const addedTargets = (c: any): any[] => c.edits.filter((e: any) => e.kind === 'target' && e.op === 'add').map((e: any) => e.entity);
const movedTargetIds = (c: any): string[] => c.edits.filter((e: any) => e.kind === 'target' && e.op === 'modify').map((e: any) => e.id);
const placeCount = (c: any) => addedTargets(c).filter((t) => t.type === 'desk' || t.type === 'seat').length;
function applied(base: Plan, c: any): Plan {
  const v = { variant_version: '1.0', id: c.id, base: { plan_id: base.id, plan_hash: hashOf(base) }, edits: structuredClone(c.edits) };
  const r = applyVariant(base, v as any, structuredClone(ROOMS));
  if (isErrors(r)) throw new Error(`${c.id}: applyVariant rejected: ${errText(r)}`);
  return r as Plan;
}
const roomPoly = (p: Plan, id: string) => p.rooms.find((r) => r.id === id)!.polygon as P[];
const mid = (s: [P, P]): P => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
/** Blocking elements of the applied plan that touch the room (generated or kept). */
function blockingInRoom(p: Plan, room: P[]): Obstacle[] {
  return p.obstacles.filter((o) => isBlocking(o) && (o.polygon ? interArea(room, o.polygon as P[]) > TOL || (o.polygon as P[]).some((v) => distPtPoly(v, room) <= TOL) : distSegPoly(o.segment![0] as P, o.segment![1] as P, room) <= TOL));
}
/** Overlap measure of a blocking element with a polygon: area (footprint) or length strictly inside (segment). */
function overlapWith(o: Obstacle, poly: P[]): number {
  if (o.polygon) return interArea(poly, o.polygon as P[]);
  return isConvex(poly) ? segInsideLen(o.segment![0] as P, o.segment![1] as P, poly) : 0;
}

// ---------- module graph (src/layout/*) ----------
function specifiers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|[\s;])(?:import|export)\s[^'";]*?\sfrom\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of text.matchAll(/(?:^|[\s;])import\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of text.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  for (const m of text.matchAll(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}
function resolveTs(from: string, spec: string): string | null {
  const p = normalize(join(dirname(from), spec));
  for (const c of [p, `${p}.ts`, join(p, 'index.ts')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}
function checkLayoutModuleGraph() {
  const dir = join(SRC, 'layout');
  expect(existsSync(dir), 'src/layout/ exists').toBe(true);
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f));
  expect(files.length, 'src/layout/*.ts is not empty').toBeGreaterThan(0);
  const rel = (f: string) => relative(SRC, f).split(sep).join('/');
  const allowed = (r: string) => r.startsWith('plan/') || r === 'geom.ts' || r.startsWith('layout/') || r === 'hash.ts' || r.startsWith('programmes/');
  for (const f of files) {
    for (const s of specifiers(readFileSync(f, 'utf8'))) {
      expect(s.startsWith('.'), `${rel(f)} imports the package "${s}" (only src/plan, src/geom, src/layout, src/hash, src/programmes allowed)`).toBe(true);
      const r = resolveTs(f, s);
      expect(r, `${rel(f)}: import "${s}" resolves to a file`).not.toBeNull();
      expect(allowed(rel(r!)), `${rel(f)} imports ${rel(r!)} (only src/plan, src/geom, src/layout, src/hash, src/programmes allowed)`).toBe(true);
    }
  }
  // Transitively: nothing that reads run results is reachable.
  const seen = new Set<string>(), stack = [...files];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const s of specifiers(readFileSync(f, 'utf8'))) if (s.startsWith('.')) { const r = resolveTs(f, s); if (r) stack.push(r); }
  }
  const runResult = (r: string) => r.startsWith('..') || r === 'sim.ts' || r.startsWith('record/') || (r.startsWith('metrics/') && r !== 'metrics/gazeConfig.ts');
  for (const f of seen) expect(runResult(rel(f)), `src/layout reaches ${rel(f)} (reads run results)`).toBe(false);
}

describe('P6 layout generator (spec §13 P6 Layout generator and suggest layouts)', () => {
  const base = load(ROOMS);

  it('layout.clearances_exact', () => {
    let candidatesChecked = 0;
    for (const id of SPACES) {
      const m = META.rooms[id];
      const res = gen(ROOMS, id, optsOf(id));
      expect(res.candidates.length, `${id}: at least one candidate`).toBeGreaterThan(0);
      const room = roomPoly(base, id);
      const level = base.rooms.find((r) => r.id === id)!.level;
      for (const c of res.candidates) {
        const tag = `${id} ${c.id}`;
        candidatesChecked++;
        // Place count = meta n (hand: fixtures/layout/rooms.json meta.rooms.*.note).
        expect(placeCount(c), `${tag}: desk / seat targets added`).toBe(m.n);
        expect(c.places.desk + c.places.seat, `${tag}: places.desk + places.seat`).toBe(m.n);
        const p = applied(base, c);
        const gen0 = new Set(addedElements(c).map((e) => e.id));
        const blocking = blockingInRoom(p, room);
        for (const e of addedElements(c)) expect(e.level, `${tag}: ${e.id} level`).toBe(level);
        // Generated blocking footprints: inside the room polygon (area outside ≤ 1e-9 m²).
        for (const o of blocking.filter((o) => gen0.has(o.id))) {
          if (o.polygon) {
            expect(isConvex(o.polygon as P[]), `${tag}: ${o.id} footprint is convex (kits are rectangles)`).toBe(true);
            const out = area(o.polygon as P[]) - interArea(room, o.polygon as P[]);
            expect(out, `${tag}: ${o.id} lies inside room ${id} (area outside ${out} m²)`).toBeLessThanOrEqual(TOL);
          } else {
            const [a, b] = o.segment as [P, P];
            expect(pointIn(mid([a, b]), room) || distPtPoly(mid([a, b]), room) <= TOL, `${tag}: segment ${o.id} inside room`).toBe(true);
            expect(distPtPoly(a, room) <= TOL && distPtPoly(b, room) <= TOL, `${tag}: segment ${o.id} ends inside room`).toBe(true);
          }
        }
        // No generated footprint overlaps another footprint or a kept obstacle.
        for (const o of blocking) for (const q of blocking) {
          if (o.id >= q.id || (!gen0.has(o.id) && !gen0.has(q.id))) continue;
          let ov = 0;
          if (o.polygon && q.polygon) ov = interArea(o.polygon as P[], q.polygon as P[]);
          else if (o.polygon) ov = overlapWith(q, o.polygon as P[]);
          else if (q.polygon) ov = overlapWith(o, q.polygon as P[]);
          expect(ov, `${tag}: ${o.id} overlaps ${q.id} by ${ov}`).toBeLessThanOrEqual(TOL);
        }
        // Aisles: rectangles, width ≥ class minimum, clear of every blocking footprint.
        const MIN: Record<string, number> = { secondary: 1.0, primary: 1.2, egress: 1.1 };
        expect(Array.isArray(c.aisles), `${tag}: aisles[]`).toBe(true);
        for (const [k, a] of c.aisles.entries()) {
          expect(Object.keys(MIN), `${tag}: aisle ${k} class`).toContain(a.class);
          expect(a.level, `${tag}: aisle ${k} level`).toBe(level);
          const sides = rectSides(a.polygon);
          expect(sides, `${tag}: aisle ${k} is a rectangle`).not.toBeNull();
          expect(a.width_m, `${tag}: aisle ${k} (${a.class}) width_m`).toBeGreaterThanOrEqual(MIN[a.class] - TOL);
          expect(sides!.some((s) => Math.abs(s - a.width_m) <= TOL), `${tag}: aisle ${k} width_m ${a.width_m} is a side of its rectangle ${sides}`).toBe(true);
          for (const o of blocking) expect(overlapWith(o, a.polygon), `${tag}: aisle ${k} overlaps ${o.id}`).toBeLessThanOrEqual(TOL);
        }
        // Keep-clear: the generator's door / swing / counter rectangles and the hand door rectangle are free of footprints.
        expect(Array.isArray(c.keep_clear), `${tag}: keep_clear[]`).toBe(true);
        for (const [k, kc] of c.keep_clear.entries())
          if (kc.reason === 'door' || kc.reason === 'swing' || kc.reason === 'counter')
            for (const o of blocking) {
              const ov = o.polygon ? interArea(kc.polygon, o.polygon as P[]) : isConvex(kc.polygon) ? segInsideLen(o.segment![0] as P, o.segment![1] as P, kc.polygon) : 0;
              expect(ov, `${tag}: keep_clear ${k} (${kc.reason} ${kc.source_id}) overlaps ${o.id}`).toBeLessThanOrEqual(TOL);
            }
        const hand = META.doors_room_side[id];
        expect(c.keep_clear.some((kc: any) => kc.reason === 'door' && kc.source_id === hand.door), `${tag}: a door keep-clear for ${hand.door}`).toBe(true);
        for (const o of blocking) expect(overlapWith(o, hand.rect), `${tag}: ${o.id} in the hand keep-clear of ${hand.door} (width + 0.3 m each side × 1.5 m, incl. the leaf sector)`).toBeLessThanOrEqual(TOL);
        // Counter front: 1.5 m deep × counter length, on a long side of the counter, where a counter target exists.
        if (META.cafe_counter.room === id) {
          const counters = addedElements(c).filter((e) => resolveElement(e).use === 'counter' && e.polygon);
          expect(counters.length, `${tag}: the kit adds a counter`).toBeGreaterThan(0);
          const fronts = c.keep_clear.filter((kc: any) => kc.reason === 'counter');
          expect(fronts.length, `${tag}: a counter-front keep-clear`).toBeGreaterThan(0);
          for (const ct of counters) {
            const L = Math.max(...rectSides(ct.polygon as P[])!);
            const ok = fronts.some((f: any) => Math.abs(area(f.polygon) - 1.5 * L) <= TOL && sharedBoundary(f.polygon, ct.polygon as P[]) >= L - TOL);
            expect(ok, `${tag}: counter ${ct.id} has a 1.5 × ${L} m front keep-clear along its long side`).toBe(true);
          }
        }
        // Window band: nothing taller than 1.1 m within 1.0 m of a glazed threshold to outside.
        for (const d of p.doors.filter((d) => d.kind === 'glazed' && d.rooms.includes(id) && d.rooms.includes('outside'))) {
          const [ga, gb] = d.segment as [P, P];
          for (const o of p.obstacles.filter((o) => o.level === level)) {
            const r = resolveElement(o);
            if (r.height_m <= 1.1 + TOL) continue;
            const dist = o.polygon ? distSegPoly(ga, gb, o.polygon as P[]) : distSegSeg(o.segment![0] as P, o.segment![1] as P, ga, gb);
            expect(dist, `${tag}: ${o.id} (${r.height_m} m tall) is ${dist} m from glazed ${d.id}`).toBeGreaterThanOrEqual(1.0 - TOL);
          }
        }
        // Generated targets (added or moved) of the applied plan.
        const tIds = new Set([...addedTargets(c).map((t) => t.id), ...movedTargetIds(c)]);
        const targets = p.targets.filter((t) => tIds.has(t.id));
        expect(targets.length, `${tag}: every added / moved target is on the applied plan`).toBe(tIds.size);
        for (const t of targets) expect(t.room, `${tag}: target ${t.id} lies in room ${id}`).toBe(id);
        // Aisle + keep-clear union connects every generated target's access point to a passable threshold of the room.
        const polys: P[][] = [...c.aisles.map((a: any) => a.polygon), ...c.keep_clear.map((k: any) => k.polygon)];
        const thresholds = p.doors.filter((d) => d.rooms.includes(id) && isPassable(d));
        const reached = new Set<number>(), stack: number[] = [];
        polys.forEach((q, i) => { if (thresholds.some((d) => distPtPoly(mid(d.segment as [P, P]), q) <= TOL)) { reached.add(i); stack.push(i); } });
        expect(reached.size, `${tag}: an aisle or keep-clear touches a passable threshold of ${id}`).toBeGreaterThan(0);
        while (stack.length) {
          const i = stack.pop()!;
          polys.forEach((q, j) => { if (!reached.has(j) && polygonsJoin(polys[i], q)) { reached.add(j); stack.push(j); } });
        }
        for (const t of targets) {
          const d = Math.min(...[...reached].map((i) => distPtPoly(t.point as P, polys[i])));
          expect(d, `${tag}: target ${t.id} at ${t.point} is ${d} m from the connected aisle + keep-clear union (chair zone 0.7 m)`).toBeLessThanOrEqual(0.7 + TOL);
        }
        // Walk-grid BFS from the main threshold reaches every generated target.
        const grid = buildGrid(p, level, 0.25);
        const main = p.doors.find((d) => d.id === META.main_threshold[id])!;
        const start = cellOf(grid, mid(main.segment as [P, P]));
        expect(start, `${tag}: main threshold ${main.id} has a walk cell`).toBeGreaterThanOrEqual(0);
        const seen = reachable(grid, start);
        for (const t of targets) {
          const cell = cellOf(grid, t.point as P);
          expect(cell >= 0 && seen[cell] === 1, `${tag}: walk-grid BFS from ${main.id} reaches target ${t.id} at ${t.point}`).toBe(true);
        }
      }
    }
    expect(candidatesChecked).toBeGreaterThanOrEqual(SPACES.length);
  });

  it('layout.generator_deterministic', () => {
    const first = new Map<string, string>();
    for (const id of SPACES) {
      const a = canonicalJson(gen(ROOMS, id, optsOf(id)));
      const b = canonicalJson(gen(structuredClone(ROOMS), id, optsOf(id)));
      expect(b === a, `${id}: generateLayouts twice gives equal canonical-JSON bytes`).toBe(true);
      expect(JSON.parse(a).candidates.length, `${id}: candidates`).toBeGreaterThan(0);
      first.set(id, a);
    }
    // A label change on another room (tags are stated, so no tag, R or threshold changes) leaves each room's candidates.
    for (const other of ROOMS.rooms.map((r: any) => r.id as string)) {
      const changed = structuredClone(ROOMS);
      const r = changed.rooms.find((x: any) => x.id === other);
      r.label = `${r.label} (renamed)`;
      expect(hashOf(load(changed)) === hashOf(base), `label change on ${other} changes the plan`).toBe(false);
      for (const id of SPACES) {
        if (id === other) continue;
        expect(canonicalJson(gen(changed, id, optsOf(id))) === first.get(id), `${id}: candidates byte-equal after relabelling ${other}`).toBe(true);
      }
    }
    checkLayoutModuleGraph();
  });

  it('layout.candidates_bounded_tier', () => {
    const baseHash = hashOf(base);
    for (const id of SPACES) {
      const m = META.rooms[id];
      const res = gen(ROOMS, id, optsOf(id));
      const n = res.candidates.length;
      expect(n, `${id}: 1 ≤ candidates`).toBeGreaterThanOrEqual(1);
      expect(n, `${id}: candidates ≤ max_candidates (default 6)`).toBeLessThanOrEqual(6);
      const two = gen(ROOMS, id, { ...optsOf(id), max_candidates: 2 }).candidates.length;
      expect(two, `${id}: 1 ≤ candidates with max_candidates 2`).toBeGreaterThanOrEqual(1);
      expect(two, `${id}: candidates ≤ 2 with max_candidates 2`).toBeLessThanOrEqual(2);
      const hashes = new Set<string>(), neutralHashes = new Set<string>();
      const counts = new Set<number>();
      for (const c of res.candidates) {
        const tag = `${id} ${c.id}`;
        counts.add(placeCount(c));
        const p = applied(base, c);
        const direct = loadPlan(structuredClone(applyEditsStated(structuredClone(ROOMS), structuredClone(c.edits)) as object));
        expect(isErrors(direct), `${tag}: loadPlan(applyEditsStated(...)) (${errText(direct)})`).toBe(false);
        expect(hashOf(p), `${tag}: applyVariant ≡ loadPlan(applyEditsStated(...))`).toBe(hashOf(direct as Plan));
        hashes.add(hashOf(p));
        // Candidate ids are lay-<space>-<k>, so the applied hashes differ by id alone; distinctness is also required with
        // the candidate's own id prefix replaced by one neutral token (duplicates collapse before ids are given, §11.4.3).
        const neutral = JSON.parse(JSON.stringify(c.edits).split(`"${c.id}-`).join('"lay-neutral-'));
        const np = loadPlan(structuredClone(applyEditsStated(structuredClone(ROOMS), neutral) as object));
        expect(isErrors(np), `${tag}: neutral-id edits load (${errText(np)})`).toBe(false);
        neutralHashes.add(hashOf(np as Plan));
        expect(hashOf(p), `${tag}: changes the plan`).not.toBe(baseHash);
        const cls = classifyVariant(base, p);
        expect(cls.sim_tier, `${tag}: sim_tier`).toBe(2);
        const usesSomething = addedElements(c).some((e) => resolveElement(e).use !== 'none');
        expect(cls.tier, `${tag}: tier 3 iff an added element has use ≠ "none" (added use: ${usesSomething})`).toBe(usesSomething ? 3 : 2);
        expect(cls.tier, `${tag}: tier for the ${id} kit (meta)`).toBe(m.tier);
        // reasons name each added element by id and the added targets in the §11.2 form (`targets/*` added count).
        for (const e of addedElements(c)) expect(cls.reasons.some((r) => r.includes(e.id)), `${tag}: reasons name added element ${e.id}`).toBe(true);
        const ts = addedTargets(c);
        if (ts.length) {
          const byCount = cls.reasons.some((r) => r.startsWith('targets/*') && new RegExp(`\\b${ts.length} added\\b`).test(r));
          expect(byCount, `${tag}: reasons name the ${ts.length} added targets (${cls.reasons.join(' | ')})`).toBe(true);
        }
        // Cafe: no service point added; the existing counter target is moved (same id, new point), none added.
        if (META.cafe_counter.room === id) {
          const cc = META.cafe_counter;
          expect(c.edits.some((e: any) => e.kind === 'service_point' && e.op === 'add'), `${tag}: adds no service point`).toBe(false);
          expect(p.service_points.map((s) => s.id).sort(), `${tag}: service points`).toEqual(base.service_points.map((s) => s.id).sort());
          expect(p.service_points.find((s) => s.id === cc.service_point)!.target, `${tag}: ${cc.service_point} still serves ${cc.target}`).toBe(cc.target);
          expect(addedTargets(c).some((t) => t.type === 'counter'), `${tag}: adds no counter target`).toBe(false);
          expect(c.edits.some((e: any) => e.kind === 'target' && e.op === 'remove' && e.id === cc.target), `${tag}: does not remove ${cc.target}`).toBe(false);
          const before = base.targets.find((t) => t.id === cc.target)!, after = p.targets.find((t) => t.id === cc.target);
          expect(after, `${tag}: ${cc.target} kept`).toBeDefined();
          expect(after!.room, `${tag}: ${cc.target} stays in ${id}`).toBe(id);
          expect(after!.type, `${tag}: ${cc.target} type`).toBe('counter');
          expect(canonicalJson(after!.point) === canonicalJson(before.point), `${tag}: ${cc.target} moved onto the counter`).toBe(false);
        }
      }
      expect(hashes.size, `${id}: distinct applied plan.hash`).toBe(n);
      expect(neutralHashes.size, `${id}: distinct applied plan.hash with candidate ids neutralised (no duplicate layouts)`).toBe(n);
      expect([...counts], `${id}: equal place counts`).toEqual([m.n]);
    }
    // A room with drawn targets yields no candidate unless replace_drawn.
    for (const id of SPACES.filter((s) => META.rooms[s].drawn)) {
      expect(gen(ROOMS, id).candidates.length, `${id} (drawn targets): no candidate without replace_drawn`).toBe(0);
      expect(gen(ROOMS, id, { replace_drawn: false }).candidates.length, `${id}: none with replace_drawn false`).toBe(0);
      expect(gen(ROOMS, id, { replace_drawn: true }).candidates.length, `${id}: candidates with replace_drawn`).toBeGreaterThan(0);
    }
  });

  it('layout.baseline_rule_not_sim', () => {
    // furnishBaseline takes the stated plan and the space only (no run, diagnosis or score argument).
    expect(typeof furnishBaseline).toBe('function');
    expect((furnishBaseline as (...a: unknown[]) => unknown).length, 'furnishBaseline(stated, space): two parameters').toBe(2);
    let compared = 0;
    for (const id of SPACES) {
      const cands = gen(ROOMS, id).candidates;
      if (!META.rooms[id].drawn && Object.keys(optsOf(id)).length === 0) expect(cands.length, `${id}: candidates without opts`).toBeGreaterThan(0);
      if (!cands.length) continue;
      const fb = (furnishBaseline as any)(structuredClone(ROOMS), space(id));
      expect(fb, `${id}: furnishBaseline = candidates[0].edits`).toEqual(cands[0].edits);
      compared++;
    }
    expect(compared, 'rooms compared').toBeGreaterThanOrEqual(4);
    checkLayoutModuleGraph();
    // No furnish at load: rooms.json loads with only its stated obstacle and the §1.2 lattice in every layout-not-drawn room.
    expect(base.obstacles.map((o) => o.id), 'rooms.json obstacles at load').toEqual(['col-1']);
    for (const id of SPACES.filter((s) => !META.rooms[s].drawn && s !== META.cafe_counter.room)) {
      const ts = base.targets.filter((t) => t.room === id);
      expect(ts.length, `${id}: lattice targets at load`).toBe(ROOMS.rooms.find((r: any) => r.id === id).capacity);
      expect(ts.every((t) => t.auto_generated === true), `${id}: every target auto_generated at load`).toBe(true);
    }
    // loadPlan of every fixtures/plans/*.json is unchanged (pins of thresholds.legacy_plans_unchanged).
    const PINS = fx('thresholds/legacy-pins.json');
    const dir = new URL('plans/', FX);
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    expect(files, 'every fixtures/plans/*.json is pinned').toEqual(Object.keys(PINS.plans).sort());
    for (const f of files) {
      const pin = PINS.plans[f], r = loadPlan(JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
      if (pin.errors) { expect(isErrors(r) ? r.map((e) => e.code) : [], `${f}: error list`).toEqual(pin.errors); continue; }
      expect(isErrors(r), `${f}: loads (${errText(r)})`).toBe(false);
      expect(hashOf(r as Plan), `${f}: plan.hash`).toBe(pin.plan_hash);
      expect(walkHash(r as Plan), `${f}: walkHash`).toBe(pin.walk_hash);
    }
  });
});
