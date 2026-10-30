// P6 housing gate (R14 step 3) (owner 2026-10-22, D1–D10, step 3; spec §13 P6 "Housing (R14 step 3)"; references §1.2 zones /
// places, §1.3 rule 15, §1.4 access groups, §2.3 `residential`, §5, §8, §9, §11, §11.4 S3, §11.5; tolerances §12). Lines here:
// housing.office_unchanged (sim-core part; the ui part is packages/ui/test/p6-housing-diagnosis.test.ts under the same name,
// and the line passes only when both pass), residential.residents_start_at_home, residential.activity_rates_match_library,
// residential.trips_complete_at_destination, residential.parcel_room_little_law, zones.programme_zone_destination_in_open_room,
// egress.residential_origins_non_empty, layout.residential_kits_clearances. (access.* is p6-access.test.ts;
// placement.* is packages/ui/test/p6-placement.test.ts; diagnosis.generic_problems_worded_by_programme is
// packages/ui/test/p6-housing-diagnosis.test.ts.)
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/housing/*`.
//
// API assumed (spec §6 / §1.2 / §1.4 / §2.3 / §9 names; shapes are the gate author's readings, recorded in the report):
//   Exported from src/index.ts (read through `import * as core` so that each line fails on its own until built):
//     admits(space, actor, invitations, plan): boolean (as p6-access.test.ts); placesOf(plan, space): (Pt | {point})[] with
//     space = {kind: 'room' | 'zone', id} (§1.2 "Places of a destination space").
//   resolveConfig(...).residential = { start_at_home, activities, visitors, couriers } (§2.3); every activity, visitor and
//     courier record keyed by its §9 table id, with `per_unit_day` (the rate), `dwell_s` and `profile: {weekday: number[24],
//     weekend: number[24]}` (hour shares; W_a = the share of the hours inside the run window ÷ the day total); laundry adds
//     `washer_s` and `dryer_s` (§9 rule column). Rates, dwells and profiles are read from the resolved config, never literals.
//   generatePopulation(plan, config, streams) adds `residential: { drawn: {[id]: number} }` (Σ of the Poisson draws K per
//     activity, §9 rule step 1) and reports dropped trips as warnings starting `W_TRIP_DROPPED` that name the activity id;
//     W_NO_DESTINATION likewise (generation warnings or sim.warnings).
//   A residential trip is an agenda Goal carrying `activity: <id>` (a laundry session = three such goals); it starts when the
//     preceding goal's `until_s` passes. A mail check merged with a parcel pickup (§9) is one goal and one dwell (A). A residential visitor or courier is a ScriptedActor carrying `activity: <id>` (ids
//     after every legacy actor, §5). The anchor (legacy) actors are the prefix of `actors`.
//   dwell records gain `zone?` (§9). A desk / home dwell has no `zone` key.
//   egressPlaces(plan, config) rows {level, point, exit: {m, ...} | null}: residential origins = unit entry doors + the
//     farthest point of each shared room (§11 "Residential egress origins"); exit null on a level with no exit point.
//   generateLayouts(stated, {kind: 'room', id}, opts) for the residential kits (§11.4 S3), as p6-layout.test.ts.
// Pins: office values are read from the existing pins (fixtures/thresholds/legacy-pins.json, fixtures/programmes/pins.json, as
// re-pinned by amendment B f97eb00); fixtures/housing/pins.json holds the layout bytes of fixtures/layout/rooms.json and the
// residential-floor egress hand values.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as core from '../src/index';
import {
  applyVariant, buildGrid, canonicalJson, cellOf, configHash, createGaze, createSim, createStreams, decodeFrame, encodeGaze,
  exitPoints, designSpatial, egressPlaces, gazeSamples, generateLayouts, generatePopulation, hashOf, isBlocking, isPassable,
  loadPlan, reachable, resolveConfig, resolveElement, walkHash,
  type EventRecord, type LoaderError, type Obstacle, type Plan, type ScriptedActor, type Sim,
} from '../src/index';

// ---------- fixtures ----------
const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const LPINS = fx('thresholds/legacy-pins.json');
const PPINS = fx('programmes/pins.json');
const HPINS = fx('housing/pins.json');
const LE = fx('housing/legacy-equivalent.json');
const RT = fx('housing/residential-typical.json');
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const runAll = (s: Sim) => { while (!s.done) s.step(); return s; };
const dec = (v: unknown) => JSON.parse(JSON.stringify(v), (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && typeof x.$nonfinite === 'string' ? Number(x.$nonfinite) : x));
function load(json: unknown): Plan {
  const p = loadPlan(structuredClone(json));
  if (isErrors(p)) throw new Error(`loader rejected: ${errText(p)}`);
  return p as Plan;
}
const fn = (name: string) => (...a: unknown[]): any => {
  const f = (core as any)[name];
  if (typeof f !== 'function') throw new Error(`${name} is not exported from sim-core src/index.ts`);
  return f(...a);
};
const admits = fn('admits');
const placesOf = fn('placesOf');

/** Pins retired or pending (as the amended gate files): a marked value is skipped, every other value is checked. */
const skipPin = (v: unknown) => isObj(v) && ('retired_pending_repin' in v || 'pending_housing_build' in v);
const checkPin = (actual: unknown, pin: unknown, msg: string) => { if (!skipPin(pin)) expect(actual, msg).toEqual(pin); };

const DT = 0.1;
const RECORD_DROP = ['run_id', 'started_at', 'finished_at', 'build_hash', 'engine'];
const OFFICE_RUNS = ['office-floor.json', 'office-floor-cafe-moved.json', 'typical-floor-no-entrance.json', 'typical-floor-single.json', 'arch540-a-private-offices.json', 'arch540-b-open-benching.json'];
/** NECB Schedule G (residential, weekday), hand-copied from brief §2b (T9): 0.9 x 7, 0.7, 0.4, 0.3 x 8, 0.5, 0.9 x 6. */
const G = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.7, 0.4, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.5, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
const RES_GROUPS = { access: 'invited', groups: ['invited', 'resident'] };
const COURIER_GROUPS = { access: 'public', groups: ['public', 'courier'] };
const VISITOR_GROUPS = { access: 'public', groups: ['public', 'visitor'] };
/** §9 destination tag of each activity (the spec table). */
const DEST: Record<string, string> = {
  'parcel-pickup': 'parcel-room', 'mail-check': 'parcel-room', garbage: 'garbage-room', laundry: 'laundry', gym: 'amenity',
  'amenity-lounge': 'amenity', bike: 'bike-room', 'parcel-courier': 'parcel-room',
};
const IDS: Record<'activities' | 'visitors' | 'couriers', string[]> = LE.ids;
const ALL_IDS = [...IDS.activities, ...IDS.visitors, ...IDS.couriers];
const groupOf = (id: string) => (IDS.activities.includes(id) ? 'activities' : IDS.visitors.includes(id) ? 'visitors' : 'couriers');

/** Legacy-equivalent config (spec §2.3), as the amended gate files. */
function legacyEquivalent(partial: any): any {
  const base = structuredClone(partial);
  const res = (resolveConfig(structuredClone(base)) as any).residential;
  const zero = (o: any): any => {
    const out: Record<string, any> = {};
    if (!isObj(o)) return out;
    for (const [k, v] of Object.entries(o)) {
      if (LE.rate_keys.includes(k) && typeof v === 'number') out[k] = 0;
      else if (isObj(v)) { const z = zero(v); if (Object.keys(z).length) out[k] = z; }
    }
    return out;
  };
  return { ...base, residential: { ...zero(res), ...structuredClone(LE.partial.residential) } };
}
/** The config with every residential rate 0 except activity `keep` (its resolved rate). */
function only(partial: any, keep: string): any {
  const le = legacyEquivalent(partial), res = (resolveConfig(structuredClone(partial)) as any).residential;
  const g = groupOf(keep);
  le.residential[g] = { ...(le.residential[g] ?? {}), [keep]: { per_unit_day: res[g][keep].per_unit_day } };
  delete le.residential.start_at_home;
  return le;
}
const recOf = (rc: any, id: string) => rc.residential?.[groupOf(id)]?.[id];
/** W_a: the profile share inside the window (hour shares, normalised by the day total; weekday profile). */
function windowShare(rec: any, startH: number, endH: number): number | null {
  const prof = rec?.profile?.weekday;
  if (!Array.isArray(prof) || prof.length !== 24) return null;
  const tot = prof.reduce((s: number, v: number) => s + v, 0);
  let w = 0;
  for (let h = Math.floor(startH); h < Math.ceil(endH); h++) w += prof[h] * (Math.min(h + 1, endH) - Math.max(h, startH));
  return w / tot;
}
const actorsOf = (pop: any) => pop.actors as (ScriptedActor & Record<string, any>)[];
const isNew = (a: any) => a.activity !== undefined;
const tripGoals = (a: any) => (a.agenda as any[]).filter((g) => g.activity !== undefined);
/** Presence intervals [t0, t1) of a legacy actor in sim seconds, from its agenda (trip goals skipped, they stay in the building). */
function presence(a: any, windowLen: number): [number, number][] {
  const out: [number, number][] = [];
  if (!a.agenda.length || a.arrive_s >= windowLen) return out;
  let start = a.arrive_s, until = Infinity;
  for (const g of a.agenda as any[]) {
    if (g.activity !== undefined) continue;
    if (g.exit) { out.push([start, until]); start = g.until_s ?? Infinity; until = Infinity; continue; }
    until = g.until_s ?? Infinity;
  }
  out.push([start, until]);
  return out.map(([s, e]) => [Math.max(0, s), Math.min(windowLen, e)] as [number, number]).filter(([s, e]) => e > s);
}
const warnCount = (ws: unknown[], code: string, id: string) =>
  ws.filter((w) => (typeof w === 'string' ? w.startsWith(code) && new RegExp(`(^|[^a-z-])${id}([^a-z-]|$)`).test(w) : (w as any)?.code === code && (w as any)?.activity === id)).length;
const ptOf = (x: any): P => (Array.isArray(x) ? x : x.point) as P;
const inPoly = ([x, y]: P, poly: P[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
/** Position of actor `id` during [t0, t1] from the recorded frames (the middle frame of the interval). */
function posDuring(sim: Sim, id: number, t0: number, t1: number): { p: P; level: number } | null {
  const step = sim.config.run.record_every_steps * sim.config.run.dt_s;
  const i = Math.round(((t0 + t1) / 2) / step);
  if (i < 0 || i >= sim.log.count) return null;
  const a = decodeFrame(sim.log.frames, i, sim.max_actors).actors[id];
  return Number.isNaN(a.x) ? null : { p: [a.x, a.y], level: a.level };
}

// ---------- layout geometry and clause helpers (copied verbatim from p6-layout.test.ts, a gate file not amended here) ----------
let ROOMS: any = null;
let KR: any = null;
const space = (id: string) => ({ kind: 'room' as const, id });
const gen = (stated: unknown, id: string, opts?: object): any => (generateLayouts as any)(structuredClone(stated), space(id), opts === undefined ? undefined : structuredClone(opts));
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
/** The layout.clearances_exact clauses for one candidate (copied from p6-layout.test.ts; place count checked by the caller). */
function CLEARANCE_CLAUSES(c: any, tag: string, id: string, room: P[], level: string, base: Plan, META: any) {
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
        if (META.cafe_counter?.room === id) {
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

/** Laundry sessions of a run (§9 laundry rule): per resident, its dwells in laundry rooms in time order, three per session;
 * gap load -> move = visit dwell + washer_s, move -> collect = visit dwell + dryer_s, each ± dt (§12); at its unit target
 * (a recorded frame within 0.05 m) between visits. Returns the number of complete sessions. */
function laundrySessions(sim: Sim, plan: Plan, ldw: any, label: string): number {
  const step = sim.config.run.record_every_steps * DT;
  const laundryRooms = new Set(plan.rooms.filter((r) => (r.tag as string) === 'laundry').map((r) => r.id));
  let n = 0;
  sim.actors.forEach((x, i) => {
    const a: any = x.script;
    if (a.activity !== undefined) return;
    const visits = (a.agenda as any[]).filter((g) => g.activity === 'laundry').length;
    if (!visits) return;
    expect(visits % 3, `${label}: resident ${i}: laundry goals come in sessions of 3 visits`).toBe(0);
    const homeTarget = plan.targets.find((t) => t.id === (a.agenda.find((g: any) => g.target !== undefined) as any)?.target)!;
    const lk = (sim.events.filter((e: any) => e.kind === 'dwell' && e.actor === i && laundryRooms.has(e.room)) as any[]).sort((p, q) => p.t0 - q.t0);
    for (let s = 0; s + 2 < lk.length; s += 3) {
      const [v1, v2, v3] = lk.slice(s, s + 3);
      n++;
      expect(Math.abs(v2.t0 - v1.t0 - (ldw.dwell_s + ldw.washer_s)), `${label}: resident ${i}: laundry load -> move gap ${v2.t0 - v1.t0}`).toBeLessThanOrEqual(DT + 1e-9);
      expect(Math.abs(v3.t0 - v2.t0 - (ldw.dwell_s + ldw.dryer_s)), `${label}: resident ${i}: laundry move -> collect gap ${v3.t0 - v2.t0}`).toBeLessThanOrEqual(DT + 1e-9);
      for (const [p, q] of [[v1, v2], [v2, v3]]) {
        let home = false;
        for (let f = Math.ceil(p.t1 / step); f * step < q.t0 && f < sim.log.count && !home; f++) {
          const fa = decodeFrame(sim.log.frames, f, sim.max_actors).actors[i];
          home = Math.hypot(fa.x - homeTarget.point[0], fa.y - homeTarget.point[1]) <= 0.05;
        }
        expect(home, `${label}: resident ${i}: at its unit target between laundry visits ${p.t0}–${q.t0} s`).toBe(true);
      }
    }
  });
  return n;
}

describe('P6 housing (spec §13 P6 "Housing (R14 step 3)")', () => {
  it('housing.office_unchanged', { timeout: 1_800_000 }, () => {
    // The six office runs, seed 1, 1 h: plan.hash, walkHash, SHA-256 of frames + events, the canonical run record and
    // office-floor encodeGaze equal the pins; the office preset resolveConfig deep-equals its pin with no residential key and
    // configHash equals its pin. Tolerance 0 (§12 "Office pins after step 3").
    for (const f of OFFICE_RUNS) {
      const plan = load(fx('plans/' + f)), pp = PPINS.plans[f];
      expect(hashOf(plan), `${f}: plan.hash`).toBe(pp.plan_hash);
      expect(walkHash(plan), `${f}: walkHash`).toBe(pp.walk_hash);
      const pin = PPINS.runs[f], rc = resolveConfig(structuredClone(pin.config));
      expect(has(rc, 'residential'), `${f}: no residential block in an office run config`).toBe(false);
      expect(rc, `${f}: resolved run config`).toEqual(dec(pin.resolved));
      checkPin(configHash(rc), pin.config_hash, `${f}: config.hash`);
      const sim = runAll(createSim(plan, structuredClone(pin.config)));
      checkPin(sha(Buffer.from(sim.log.bytes())), pin.frames_sha256, `${f}: SHA-256 of frames`);
      checkPin(sha(Buffer.from(JSON.stringify(sim.events))), pin.events_sha256, `${f}: SHA-256 of events`);
      if (LPINS.runs[f]) {
        checkPin(sha(Buffer.from(sim.log.bytes())), LPINS.runs[f].frames_sha256, `${f}: SHA-256 of frames (legacy pin)`);
        checkPin(sha(Buffer.from(JSON.stringify(sim.events))), LPINS.runs[f].events_sha256, `${f}: SHA-256 of events (legacy pin)`);
      }
      const rec: any = structuredClone(sim.runRecord());
      for (const k of RECORD_DROP) delete rec[k];
      const canon = canonicalJson(rec);
      if (!skipPin(pin.run_record_sha256) && sha(canon) !== pin.run_record_sha256) checkPin(JSON.parse(canon), pin.run_record, `${f}: canonical run record`);
      checkPin(sha(canon), pin.run_record_sha256, `${f}: SHA-256 of the canonical run record`);
    }
    {
      const f = 'office-floor.json', pin = LPINS.gaze[f], plan = load(fx('plans/' + f));
      const sim = createSim(plan, structuredClone(pin.config)), g = createGaze(plan, sim.config);
      let seen = 0, frames = sim.log.count;
      while (!sim.done) {
        sim.step();
        for (; seen < sim.events.length; seen++) g.event(sim.events[seen]);
        if (sim.log.count === frames) continue;
        frames = sim.log.count;
        g.observe(sim.t, gazeSamples(sim));
      }
      checkPin(sha(encodeGaze(g.result())), pin.encode_gaze_sha256, 'office-floor: SHA-256 of encodeGaze');
    }
    const op = PPINS.presets.office, rc = resolveConfig(structuredClone(op.partial));
    expect(has(rc, 'residential'), 'office preset: no residential block (§2.3)').toBe(false);
    expect(rc, 'office preset: resolved config').toEqual(dec(op.resolved));
    checkPin(configHash(rc), op.config_hash, 'office preset: config.hash');
  });

  it('residential.residents_start_at_home', { timeout: 1_800_000 }, () => {
    // residential-floor (population_surge 10, so Σ N_r(h) is an integer at every Schedule G fraction: P = 150) and
    // residential-typical (P = 96), 07:00–12:00, seeds 1–3, default config (start_at_home true).
    const cases = [
      { name: 'residential-floor', raw: fx('plans/residential-floor.json'), P: 150, surge: 10, present0: 105 },
      { name: 'residential-typical', raw: RT, P: RT.meta.residents, surge: 1, present0: RT.meta.present_at_0700.value },
    ];
    for (const c of cases) {
      const plan = load(c.raw);
      for (const seed of [1, 2, 3]) {
        const cfg = { preset: 'residential', run: { seed, dt_s: DT, walk_cell_m: 0.25, record_every_steps: 50 }, scenario: { window: { start_s: 25200, end_s: 43200 }, population_surge: c.surge } };
        const rcT = resolveConfig(structuredClone(cfg) as any) as any;
        expect(rcT.residential?.start_at_home, `${c.name}: start_at_home defaults to true`).toBe(true);
        const cfgF = { ...structuredClone(cfg), residential: { start_at_home: false } };
        const popT: any = generatePopulation(plan, rcT, createStreams(seed));
        const popF: any = generatePopulation(plan, resolveConfig(structuredClone(cfgF) as any), createStreams(seed));
        const resT = actorsOf(popT).filter((a) => !isNew(a)), resF = actorsOf(popF).filter((a) => !isNew(a));
        expect(resT.length, `${c.name} seed ${seed}: residents`).toBe(c.P);
        expect(actorsOf(popT).slice(0, c.P).every((a) => !isNew(a)), `${c.name} seed ${seed}: residents come first`).toBe(true);
        // Each actor's drawn entrance and arrive_s equal those of the same run with start_at_home false.
        expect(resT.map((a) => [a.entrance, a.arrive_s]), `${c.name} seed ${seed}: entrance and arrive_s as with start_at_home false`).toEqual(resF.map((a) => [a.entrance, a.arrive_s]));
        // The count present at t = 0 equals the §8 allocation exactly (hand: round(P x G[7])).
        const at0 = resT.map((a, i) => ({ a, i })).filter(({ a }) => a.arrive_s === 0 && a.agenda.length > 0);
        expect(at0.length, `${c.name} seed ${seed}: present at 07:00 = round(${c.P} x ${G[7]})`).toBe(c.present0);
        // The run: first active frame at t = 0 within ε of the unit target; no door_crossing before the first departure.
        const sim = createSim(plan, structuredClone(cfg) as any);
        const hours: [number, number, number][] = [];
        for (let h = 7; h < 12; h++) {
          const target = Math.round(((h - 7) * 3600) / DT);
          while (sim.steps <= target && !sim.done) sim.step();
          const leaving = (x: Sim['actors'][number]) => x.goal_i >= x.script.agenda.length || !!x.script.agenda[x.goal_i].exit;
          const present = sim.actors.slice(0, c.P).filter((x) => x.state !== 0 && !leaving(x)).length;
          hours.push([h, present, c.P * G[h]]);
        }
        runAll(sim);
        const fr0 = decodeFrame(sim.log.frames, 0, sim.max_actors);
        expect(fr0.t_s, `${c.name} seed ${seed}: frame 0 is t = 0`).toBe(0);
        for (const { a, i } of at0) {
          const tgt = plan.targets.find((t) => t.id === (a.agenda.find((g: any) => g.target !== undefined) as any)?.target);
          expect(tgt && plan.rooms.find((r) => r.id === tgt.room)?.tag, `${c.name} seed ${seed}: actor ${i} home target is in a unit`).toBe('unit');
          const p = fr0.actors[i];
          expect(Number.isNaN(p.x), `${c.name} seed ${seed}: actor ${i} active at t = 0`).toBe(false);
          expect(Math.hypot(p.x - tgt!.point[0], p.y - tgt!.point[1]), `${c.name} seed ${seed}: actor ${i} at its unit target at t = 0`).toBeLessThanOrEqual(0.01);
          const firstDeparture = (a.agenda[0] as any).until_s ?? Infinity;
          const early = sim.events.filter((e: any) => e.kind === 'door_crossing' && e.actor === i && e.t < firstDeparture);
          expect(early.map((e: any) => e.t), `${c.name} seed ${seed}: actor ${i} has no door_crossing before its first departure ${firstDeparture} s`).toEqual([]);
        }
        // Present per hour = Σ N_r(h) ± 10 % (§12).
        for (const [h, n, want] of hours) expect(Math.abs(n - want), `${c.name} seed ${seed}: present at ${h}:00 ${n} vs ${want}`).toBeLessThanOrEqual(0.1 * want + 1e-9);
      }
    }
  });

  it('residential.activity_rates_match_library', { timeout: 1_800_000 }, () => {
    // Generation only, residential-typical, 07:00–19:00. Each activity alone (every other residential rate 0), seeds 1, 2, …
    // until its expected count Σ_seeds Σ_u r_a x W_a x 1[u has a fitting home interval] is >= 1000 (r_a, W_a, dwell from the
    // resolved config; no literal research value here).
    const plan = load(RT), base = { preset: 'residential', run: { seed: 1 }, scenario: { window: { start_s: 25200, end_s: 68400 } } };
    const rc0: any = resolveConfig(structuredClone(base) as any);
    // The §2.3 block holds every §9 id with a per_unit_day; the legacy-equivalent setting zeroes every rate.
    expect(isObj(rc0.residential), 'residential preset: the residential block (§2.3)').toBe(true);
    for (const id of ALL_IDS) expect(typeof recOf(rc0, id)?.per_unit_day, `residential.${groupOf(id)}.${id}.per_unit_day`).toBe('number');
    const leRc: any = resolveConfig(legacyEquivalent(base));
    expect(leRc.residential.start_at_home, 'legacy-equivalent start_at_home').toBe(false);
    for (const id of ALL_IDS) expect(recOf(leRc, id).per_unit_day, `legacy-equivalent ${id} rate`).toBe(0);
    const windowLen = base.scenario.window.end_s - base.scenario.window.start_s, units = plan.rooms.filter((r) => r.tag === 'unit');
    // Owner 2026-10-29 amendment 1 (answers 2 and 5; spec §9 bike row, §13 bike clause): bike is checked like every other
    // activity, with W_bike = window hours ÷ 24, capped at 1, and the indicator 1[a resident of u has a departure or return
    // inside the window]. Read off a resident's presence intervals (clipped to the window): an interval that starts after
    // t = 0 is a return (an arrival at arrive_s > 0 counts as one, gate-author reading), one that ends before the window end
    // is a departure. r_a is still read from the resolved config.
    const W_BIKE = Math.min(1, windowLen / 86400);
    const homeTripInWindow = (a: any) => presence(a, windowLen).some(([s, e]) => s > 0 || e < windowLen);
    for (const id of ALL_IDS) {
      const cfgA = only(base, id), rec = recOf(rc0, id);
      const W = id === 'bike' ? W_BIKE : windowShare(rec, 7, 19);
      if (id !== 'bike') expect(W, `${id}: weekday hour profile in the resolved config`).not.toBeNull();
      const span = id === 'laundry' ? 3 * rec.dwell_s + rec.washer_s + rec.dryer_s : rec.dwell_s;
      if (id === 'laundry') expect([rec.washer_s, rec.dryer_s].every((x: unknown) => typeof x === 'number'), 'laundry washer_s / dryer_s').toBe(true);
      let expected = 0, generated = 0, seed = 0;
      while (expected < 1000 && seed < 6000) { // Owner 2026-10-29 amendment 1: every activity, bike included, to >= 1000
        seed++;
        const rc: any = resolveConfig({ ...structuredClone(cfgA), run: { seed } });
        const pop: any = generatePopulation(plan, rc, createStreams(seed));
        const acts = actorsOf(pop), legacy = acts.filter((a) => !isNew(a));
        // Generated trips + W_TRIP_DROPPED = Σ of the Poisson draws.
        const gen = groupOf(id) === 'activities'
          ? legacy.reduce((s, a) => s + tripGoals(a).filter((g) => g.activity === id).length, 0) / (id === 'laundry' ? 3 : 1)
          : acts.filter((a) => a.activity === id).length;
        const drawn = pop.residential?.drawn?.[id];
        expect(typeof drawn, `${id} seed ${seed}: generation report residential.drawn`).toBe('number');
        expect(gen + warnCount(pop.warnings, 'W_TRIP_DROPPED', id), `${id} seed ${seed}: generated + W_TRIP_DROPPED = Σ Poisson draws`).toBe(drawn);
        for (const a of acts) if (a.activity !== undefined) expect(a.activity, `${id} seed ${seed}: only ${id} generated`).toBe(id);
        for (const a of legacy) for (const g of tripGoals(a)) expect(g.activity, `${id} seed ${seed}: only ${id} generated`).toBe(id);
        expect(pop.events, `${id} seed ${seed}: events stay []`).toEqual([]);
        generated += gen;
        // Expected: Σ_u r_a x W_a x 1[u has a fitting home interval] (couriers need nobody home).
        // Owner 2026-10-29 amendment 1: for bike the indicator is 1[a resident of u has a departure or return inside the window].
        const needsHome = groupOf(id) !== 'couriers';
        for (const u of units) {
          const mine = legacy.filter((a) => a.anchor === u.id);
          const fits = id === 'bike' ? mine.some(homeTripInWindow) : !needsHome || mine.some((a) => presence(a, windowLen).some(([s, e]) => e - s >= span));
          if (fits) expected += rec.per_unit_day * W!;
        }
      }
      expect(expected, `${id}: expected count over ${seed} seeds`).toBeGreaterThanOrEqual(1000);
      expect(Math.abs(generated / expected - 1), `${id}: generated ${generated} vs Σ r W 1[fits] ${expected.toFixed(1)} over ${seed} seeds`).toBeLessThanOrEqual(0.1);
    }
    // A plan with no garbage room raises W_NO_DESTINATION and generates no garbage trip.
    const noG = structuredClone(RT);
    noG.rooms.find((r: any) => r.id === 'L00-garbage').tag = 'storage';
    const pn = load(noG), rcN = resolveConfig({ ...structuredClone(base), run: { seed: 1 } } as any);
    const popN: any = generatePopulation(pn, rcN, createStreams(1));
    const simN = createSim(pn, { ...structuredClone(base), run: { seed: 1, dt_s: DT, duration_s: 1 } } as any);
    const nNoDest = warnCount(popN.warnings, 'W_NO_DESTINATION', 'garbage') + warnCount(simN.warnings, 'W_NO_DESTINATION', 'garbage');
    expect(nNoDest, 'no garbage room: W_NO_DESTINATION {garbage} raised').toBeGreaterThan(0);
    expect(warnCount(simN.warnings, 'W_NO_DESTINATION', 'garbage'), 'W_NO_DESTINATION once per run').toBeLessThanOrEqual(1);
    expect(actorsOf(popN).some((a) => tripGoals(a).some((g) => g.activity === 'garbage')), 'no garbage room: no garbage trip').toBe(false);
  });

  it('residential.trips_complete_at_destination', { timeout: 1_800_000 }, () => {
    // residential-typical, seed 1, 07:00–19:00, default config.
    const plan = load(RT), cfg = { preset: 'residential', run: { seed: 1, dt_s: DT, walk_cell_m: 0.5, record_every_steps: 20 }, scenario: { window: { start_s: 25200, end_s: 68400 } } };
    const rc: any = resolveConfig(structuredClone(cfg) as any), end = 43200;
    const pop: any = generatePopulation(plan, rc, createStreams(1));
    expect(pop.events, "the generator's events list is []").toEqual([]);
    const sim = runAll(createSim(plan, structuredClone(cfg) as any));
    const dwells = sim.events.filter((e: any) => e.kind === 'dwell') as any[];
    const roomById = new Map(plan.rooms.map((r) => [r.id, r]));
    const zoneById = new Map(plan.zones.map((z) => [z.id, z]));
    const units = plan.rooms.filter((r) => r.tag === 'unit');
    const ldw = recOf(rc, 'laundry');
    let checked = 0;
    const atPlace = (d: any, who: string) => {
      const space = d.zone !== undefined ? { kind: 'zone', id: d.zone } : { kind: 'room', id: d.room };
      const pos = posDuring(sim, d.actor, d.t0, d.t1);
      expect(pos, `${who}: a frame during the dwell`).not.toBeNull();
      const pts = (placesOf(plan, space) as any[]).map(ptOf);
      const dmin = Math.min(...pts.map((q) => Math.hypot(q[0] - pos!.p[0], q[1] - pos!.p[1])));
      expect(dmin, `${who}: dwell at a placesOf point of ${space.kind} ${space.id}`).toBeLessThanOrEqual(0.05);
      return space;
    };
    // Owner 2026-10-29 amendment 2 (answer 3, "every trip"; spec §13 "would start" clause, §7): the end − 1800 s cut is
    // dropped. A trip must have exactly one dwell when its would-start < the window end, with no margin.
    // Owner 2026-10-29 amendment 5 (answer 7, spec §13 at d3f9f08): would-start = start + its free-flow route time, or, for
    // a goal with a booked time `at_s` (laundry visits, §9), max(start + route time, at_s). A trip booked at or after the
    // window end is therefore exempt even when the actor leaves home before the end. The test reads each goal's `at_s`.
    // Route time = the §7 route of the core's own Router (A* + string pulling over the walk grid, the room graph with the
    // §7 vertical link costs; `Router`, `buildSpatial`, `sim.graph` are public): Σ walk / threshold-crossing leg length_m ÷
    // the actor's own free speed (`sim.actors[i].free_speed`) + Σ stair / elevator links at their room-graph edge cost_s
    // (stair: length ÷ stair.free_mps; elevator: expected wait 0.55 × interval + door cycle + travel, §7). Gate-author
    // readings, recorded in the report: (a) origin = where the trip starts: the preceding goal's target point, or the
    // actor's entrance spawn point (its door midpoint, as fsm `spawnPlace`) for a first goal or a goal after an `exit`
    // (re-entry); (b) "that destination" = the destination of the trip's tag admitting the actor whose places give the
    // shortest route time (a goal that states its target / point uses exactly it); (c) the route takes the cheapest §7
    // vertical link (no §7.1 stair/lift draw), so the time is the free-flow minimum.
    const grids = (core as any).buildSpatial(plan, { walk_cell_m: rc.run.walk_cell_m, stair_free_mps: rc.parameters.stair.free_mps, walk_mps: rc.parameters.speed.free_mean_mps }).grids;
    const router = new (core as any).Router({ plan, grids, graph: sim.graph }, rc.parameters.speed.free_mean_mps, rc.parameters.stair.free_mps);
    const lvIdx = (id: string) => plan.levels.findIndex((l) => l.id === id);
    const roomIdx = new Map(plan.rooms.map((r, k) => [r.id, k]));
    const targetPlace = (id: string) => { const t = plan.targets.find((x) => x.id === id)!; return { level: lvIdx(roomById.get(t.room)!.level), p: t.point as P }; };
    const entrancePlace = (act: any) => {
      const e = act.entrance;
      if (e.door) { const d = plan.doors.find((x) => x.id === e.door)!; const [[x1, y1], [x2, y2]] = d.segment as [P, P]; return { level: lvIdx(d.level), p: [(x1 + x2) / 2, (y1 + y2) / 2] as P }; }
      const link = plan.vertical_links.find((v) => v.id === e.vertical_link)! as any, stop = link.stops.find((s: any) => s.level === e.level) ?? link.stops[0];
      return { level: lvIdx(stop.level), p: stop.point as P };
    };
    const linkCost = (leg: any, who: string) => {
      const ends = [`stop:${leg.link}:${plan.levels[leg.from_level].id}`, `stop:${leg.link}:${plan.levels[leg.to_level].id}`].sort().join('|');
      const e = sim.graph.edges.find((x: any) => x.kind === leg.kind && x.via === leg.link && [x.a, x.b].sort().join('|') === ends);
      expect(e && typeof e.cost_s === 'number', `${who}: §7 cost of the ${leg.kind} ${leg.link} (${ends})`).toBe(true);
      return e!.cost_s as number;
    };
    /** Free-flow §7 route time [s] from `from` to the cheapest of `dests` ({level, p, room}); Infinity if none is reachable. */
    const routeTime = (i: number, from: { level: number; p: P }, dests: { level: number; p: P; room: number }[], who: string) => {
      const act: any = sim.actors[i];
      expect(act.free_speed > 0, `${who}: the actor's own free speed is drawn (${act.free_speed})`).toBe(true);
      let best = Infinity;
      for (const d of dests) {
        const r = router.route(from, { level: d.level, p: d.p }, { access: act.access, groups: act.groups, no_stair: !!act.script.impaired, dest: d.room });
        if (!r) continue;
        let t = 0;
        for (const leg of r.legs) t += leg.kind === 'stair' || leg.kind === 'elevator' ? linkCost(leg, who) : leg.length_m / act.free_speed;
        best = Math.min(best, t);
      }
      expect(Number.isFinite(best), `${who}: a §7 route to a destination exists`).toBe(true);
      return best;
    };
    /** The places of every destination of `tag` that admits `groups` (rooms by tag, programme zones by programme). */
    const destsOf = (tag: string, groups: object) => [
      ...plan.rooms.filter((r) => r.tag === tag && admits(r, groups, [], plan)).map((r) => ({ kind: 'room', id: r.id, room: r.id, level: r.level })),
      ...plan.zones.filter((z: any) => z.programme === tag && admits(z, groups, [], plan)).map((z: any) => ({ kind: 'zone', id: z.id, room: z.room, level: roomById.get(z.room)!.level })),
    ].flatMap((s) => (placesOf(plan, { kind: s.kind, id: s.id }) as any[]).map((q) => ({ level: lvIdx(s.level), p: ptOf(q), room: roomIdx.get(s.room)! })));
    const goalDests = (g: any, tag: string, groups: object) =>
      g.target !== undefined ? [{ ...targetPlace(g.target), room: roomIdx.get(plan.targets.find((x) => x.id === g.target)!.room)! }]
        : g.point !== undefined ? [{ level: lvIdx(g.level), p: g.point as P, room: router.roomOf(lvIdx(g.level), g.point) }]
          : destsOf(tag, groups);
    sim.actors.forEach((x, i) => {
      const a: any = x.script;
      if (a.activity === undefined) {
        // A resident: its trip goals in agenda order ↔ its dwells away from home, in time order.
        const trips = (a.agenda as any[]).map((g, k) => ({ g, k, start: k === 0 ? a.arrive_s : (a.agenda[k - 1].until_s ?? null) })).filter(({ g }) => g.activity !== undefined);
        if (!trips.length) return;
        const homeTarget = plan.targets.find((t) => t.id === (a.agenda.find((g: any) => g.target !== undefined) as any)?.target)!;
        const away = dwells.filter((d) => d.actor === i && !(d.room === homeTarget.room && d.zone === undefined)).sort((p, q) => p.t0 - q.t0);
        const may = trips.filter((t) => t.start === null || t.start < end).length;
        // Owner 2026-10-29 amendments 2 and 5: `must` = through the last trip whose would-start (start + free-flow route
        // time; for a booked goal max(that, at_s)) is before the window end (dwells follow agenda order, so trip j ↔ the
        // j-th away dwell). Computed only when fewer dwells than `may` exist; otherwise every trip that can start has its
        // dwell and the bound holds as is.
        let must = 0;
        if (away.length < may) trips.forEach((t, j) => {
          if (t.start === null || t.start >= end) return;
          const booked: number | undefined = t.g.at_s;
          const who = `resident ${i} trip ${j} (${t.g.activity}, starts ${t.start.toFixed(1)} s${booked !== undefined ? `, at_s ${booked}` : ''})`, prev = t.k === 0 ? null : a.agenda[t.k - 1];
          // Amendment 5: booked at or after the window end → exempt (max(start + T, at_s) ≥ end), no route needed.
          if (booked !== undefined && booked >= end) return;
          const from = prev === null || prev.exit ? entrancePlace(x) : prev.target !== undefined ? targetPlace(prev.target) : null;
          expect(from, `${who}: origin (the preceding goal ${JSON.stringify(prev)} states no target and is no exit)`).not.toBeNull();
          const T = routeTime(i, from!, goalDests(t.g, DEST[t.g.activity], RES_GROUPS), who);
          if (Math.max(t.start + T, booked ?? -Infinity) < end) must = j + 1;
        });
        expect(away.length >= must && away.length <= may, `resident ${i}: ${away.length} dwells away from home for ${trips.length} trips (${must} must complete)`).toBe(true);
        away.forEach((d, k) => {
          const act = trips[k].g.activity, who = `resident ${i} trip ${k} (${act})`;
          const space = atPlace(d, who);
          const tag = space.kind === 'zone' ? (zoneById.get(space.id) as any).programme : roomById.get(space.id)!.tag;
          expect(tag, `${who}: destination tag`).toBe(DEST[act]);
          const sp = space.kind === 'zone' ? zoneById.get(space.id) : roomById.get(space.id);
          expect(admits(sp, RES_GROUPS, [], plan), `${who}: the destination admits a resident`).toBe(true);
          checked++;
        });
      } else {
        // A residential visitor or courier.
        const mine = dwells.filter((d) => d.actor === i), who = `${a.activity} actor ${i}`;
        // Owner 2026-10-29 amendment 2: exactly one dwell when arrive_s + the free-flow route time from its entrance to its
        // destination (its stated target / point, else the cheapest admitting place of its tag) < the window end; no margin.
        let required = mine.length === 1; // one dwell meets either branch, so the route time is computed only otherwise
        // Owner 2026-10-29 amendment 5: a booked goal (`at_s`) would start at max(arrive_s + route time, at_s).
        if (!required && a.arrive_s < end && !(a.agenda[0].at_s !== undefined && a.agenda[0].at_s >= end)) {
          const g = a.agenda[0], groups = a.activity === 'parcel-courier' ? COURIER_GROUPS : VISITOR_GROUPS;
          required = Math.max(a.arrive_s + routeTime(i, entrancePlace(x), goalDests(g, a.activity === 'parcel-courier' ? 'parcel-room' : 'unit', groups), who), g.at_s ?? -Infinity) < end;
        }
        if (required) expect(mine.length, `${who}: exactly one dwell (arrives ${a.arrive_s.toFixed(1)} s)`).toBe(1);
        else expect(mine.length, `${who}: at most one dwell`).toBeLessThanOrEqual(1);
        for (const d of mine) {
          if (a.activity === 'food-courier') {
            // Dwell at the point 0.6 m outside a unit door, corridor side.
            const pos = posDuring(sim, i, d.t0, d.t1)!;
            const ok = plan.doors.some((dr) => dr.rooms.some((r) => roomById.get(r)?.tag === 'unit') && [1, -1].some((sgn) => {
              const [[x1, y1], [x2, y2]] = dr.segment as [P, P], L = Math.hypot(x2 - x1, y2 - y1), m: P = [(x1 + x2) / 2, (y1 + y2) / 2];
              const q: P = [m[0] + sgn * 0.6 * -(y2 - y1) / L, m[1] + sgn * 0.6 * (x2 - x1) / L];
              const side = plan.rooms.find((r) => r.level === dr.level && inPoly(q, r.polygon as P[]));
              return side && side.tag !== 'unit' && Math.hypot(pos.p[0] - q[0], pos.p[1] - q[1]) <= 0.05;
            }));
            expect(ok, `${who}: dwell 0.6 m outside a unit door, corridor side`).toBe(true);
          } else if (a.activity === 'parcel-courier') {
            const space = atPlace(d, who);
            expect(roomById.get(space.id)?.tag ?? (zoneById.get(space.id) as any)?.programme, `${who}: parcel room`).toBe('parcel-room');
            expect(admits(space.kind === 'zone' ? zoneById.get(space.id) : roomById.get(space.id), COURIER_GROUPS, [], plan), `${who}: admitted`).toBe(true);
          } else {
            // Social / service visitor: its host unit, admitted by invitation.
            const r = roomById.get(d.room)!;
            expect(r.tag, `${who}: dwell in its host unit`).toBe('unit');
            expect(admits(r, VISITOR_GROUPS, [r.id], plan), `${who}: the host unit admits it by invitation`).toBe(true);
          }
          checked++;
        }
        // Food couriers never enter a unit.
        if (a.activity === 'food-courier')
          for (let f = 0; f < sim.log.count; f++) {
            const fa = decodeFrame(sim.log.frames, f, sim.max_actors).actors[i];
            if (Number.isNaN(fa.x)) continue;
            const lv = plan.levels[fa.level]?.id;
            const inUnit = units.some((u) => u.level === lv && inPoly([fa.x, fa.y], u.polygon as P[]));
            expect(inUnit, `${who}: frame ${f} inside a unit`).toBe(false);
          }
      }
    });
    expect(checked, 'residential trips checked').toBeGreaterThan(20);
    // Laundry sessions of this run (3 visits; gaps = washer / dryer time + visit dwell ± dt; at the unit target between visits).
    laundrySessions(sim, plan, ldw, 'seed 1');
    // The same check on a run with sessions certain (same fixture, seed and window): laundry alone at 10 x its rate on a
    // Saturday (weekend profile 09–18 h; on a weekday the 18–22 h profile leaves about 2 sessions in the window).
    const cfgL: any = only(cfg, 'laundry');
    cfgL.residential.activities.laundry.per_unit_day *= 10;
    cfgL.scenario = { ...cfgL.scenario, day_type: 'saturday' };
    const nL = laundrySessions(runAll(createSim(plan, structuredClone(cfgL))), plan, recOf(resolveConfig(structuredClone(cfgL)), 'laundry'), 'laundry run');
    expect(nL, 'laundry run: completed sessions').toBeGreaterThanOrEqual(3);
  });

  it('residential.parcel_room_little_law', { timeout: 1_800_000 }, () => {
    // residential-typical, mail check 0: only parcel pickups (derived, RM-1 [v]) and parcel couriers (derived, RM-3 [v]).
    const plan = load(RT), base = { preset: 'residential', run: { seed: 1, dt_s: DT, walk_cell_m: 0.5, record_every_steps: 100 }, scenario: { window: { start_s: 25200, end_s: 68400 } } };
    const rc0: any = resolveConfig(structuredClone(base) as any);
    const cfg: any = { ...structuredClone(base), residential: { activities: { 'mail-check': { per_unit_day: 0 } } } };
    const rc: any = resolveConfig(structuredClone(cfg));
    expect(recOf(rc, 'mail-check').per_unit_day, 'mail check set to 0').toBe(0);
    expect(recOf(rc, 'parcel-pickup').per_unit_day, 'parcel pickups at the library rate').toBe(recOf(rc0, 'parcel-pickup').per_unit_day);
    const sim = runAll(createSim(plan, structuredClone(cfg)));
    const acts = sim.actors.map((x) => x.script as any);
    const nPick = acts.filter((a) => a.activity === undefined).reduce((s, a) => s + tripGoals(a).filter((g) => g.activity === 'parcel-pickup').length, 0);
    const nMail = acts.filter((a) => a.activity === undefined).reduce((s, a) => s + tripGoals(a).filter((g) => g.activity === 'mail-check').length, 0);
    const nCour = acts.filter((a) => a.activity === 'parcel-courier').length;
    expect(nMail, 'no mail check').toBe(0);
    expect(nPick + nCour, 'parcel trips generated').toBeGreaterThan(0);
    const T = 43200, W1 = recOf(rc, 'parcel-pickup').dwell_s, W2 = recOf(rc, 'parcel-courier').dwell_s;
    const little = (nPick * W1 + nCour * W2) / T; // Σ λ_a W_a, λ from the generated trips, W from the config
    const occ = (sim.runRecord() as any).summary.per_space['L00-parcel'].mean_occupancy;
    expect(Math.abs(occ - little), `parcel room mean occupancy ${occ} vs Σ λ W ${little} (${nPick} pickups x ${W1} s + ${nCour} couriers x ${W2} s over ${T} s)`).toBeLessThanOrEqual(0.2 * little);
  });

  it('zones.programme_zone_destination_in_open_room', { timeout: 600_000 }, () => {
    const F = fx('housing/open-plan-no-doors.json'), M = F.meta;
    const variant = (name: 'base' | 'full' | 'targets') => {
      const j = structuredClone(F), z = j.zones.find((x: any) => x.id === 'Z1');
      if (name === 'full') z.capacity = 1;
      if (name === 'targets') { delete z.capacity; M.zone_seats.forEach((p: P, k: number) => j.targets.push({ id: `z-seat-${k + 1}`, level: 'L00', point: p, type: 'seat', assignment: 'shared' })); }
      return j;
    };
    const run = (name: 'base' | 'full' | 'targets') => {
      const plan = load(variant(name));
      const sim = runAll(createSim(plan, structuredClone(M.config)));
      const desks = new Set(plan.targets.filter((t) => t.type === 'desk').map((t) => t.id));
      const dw = sim.events.filter((e: any) => e.kind === 'dwell') as any[];
      const cafe = dw.filter((d) => !(d.target !== undefined && desks.has(d.target)));
      for (const d of dw.filter((d) => d.target !== undefined && desks.has(d.target))) expect(has(d, 'zone'), `${name}: a desk dwell has no zone key`).toBe(false);
      return { plan, sim, dw, cafe };
    };
    const Z1 = (F.zones.find((z: any) => z.id === 'Z1').polygon) as P[];
    // Base: every café visit's dwell point lies inside the zone polygon and dwell.zone = Z1; no door_crossing between
    // leaving the desk and the dwell.
    {
      const { sim, dw, cafe } = run('base');
      expect(cafe.length, 'base: café visits').toBeGreaterThanOrEqual(5);
      for (const d of cafe) {
        expect(d.zone, `base: actor ${d.actor} café dwell at ${d.t0} s: dwell.zone`).toBe('Z1');
        const pos = posDuring(sim, d.actor, d.t0, d.t1)!;
        expect(inPoly(pos.p, Z1), `base: actor ${d.actor} café dwell at ${pos.p} inside Z1`).toBe(true);
        const prev = dw.filter((x) => x.actor === d.actor && x.t1 <= d.t0).sort((a, b) => b.t1 - a.t1)[0];
        const from = prev ? prev.t1 : 0;
        const crossings = sim.events.filter((e: any) => e.kind === 'door_crossing' && e.actor === d.actor && e.t > from && e.t < d.t0);
        expect(crossings.length, `base: actor ${d.actor}: no door_crossing between leaving the desk (${from} s) and the dwell (${d.t0} s)`).toBe(0);
      }
    }
    // A zone with stated targets uses exactly them.
    {
      const { sim, cafe } = run('targets');
      const inZ = cafe.filter((d) => d.zone === 'Z1');
      expect(inZ.length, 'targets: café visits in Z1').toBeGreaterThan(0);
      for (const d of inZ) {
        const pos = posDuring(sim, d.actor, d.t0, d.t1)!;
        const dmin = Math.min(...M.zone_seats.map((q: P) => Math.hypot(q[0] - pos.p[0], q[1] - pos.p[1])));
        expect(dmin, `targets: actor ${d.actor} dwells at a stated zone target`).toBeLessThanOrEqual(0.05);
        if (d.target !== undefined) expect(['z-seat-1', 'z-seat-2'], 'targets: dwell.target').toContain(d.target);
      }
    }
    // When the zone is full, the next nearest feasible space (R2) is used; Z1 never holds two visitors.
    {
      const { cafe } = run('full');
      const inZ = cafe.filter((d) => d.zone === 'Z1').sort((a, b) => a.t0 - b.t0), inR2 = cafe.filter((d) => d.room === 'R2' && d.zone === undefined);
      expect(inR2.length, 'full: café visits overflow to R2').toBeGreaterThan(0);
      expect(inZ.length + inR2.length, 'full: every café visit is in Z1 or R2').toBe(cafe.length);
      for (let k = 1; k < inZ.length; k++) expect(inZ[k].t0, `full: Z1 (capacity 1) visits do not overlap`).toBeGreaterThanOrEqual(inZ[k - 1].t1 - 1e-9);
    }
  });

  it('egress.residential_origins_non_empty', { timeout: 300_000 }, () => {
    const E = HPINS.egress_residential_floor;
    const plan = load(fx('plans/residential-floor.json')), rc = resolveConfig(structuredClone(E.config));
    const rows: any[] = egressPlaces(plan, rc) as any[];
    expect(rows.length, 'residential-floor: the egress row is non-empty').toBeGreaterThan(0);
    const key = (l: string, p: P) => `${l}@${p[0].toFixed(6)},${p[1].toFixed(6)}`;
    expect(rows.map((r) => key(r.level, r.point)).sort(), 'origins = the unit entry doors + the shared-room farthest points (meta)').toEqual(E.origins.map((o: any) => key(o.level, o.point)).sort());
    for (const o of E.origins) {
      const r = rows.find((x) => Math.hypot(x.point[0] - o.point[0], x.point[1] - o.point[1]) <= 1e-6 && x.level === o.level);
      expect(r, `origin ${o.level} ${o.point}`).toBeTruthy();
      if (o.level === 'L00') {
        expect(r.exit, `${o.where}: has a distance`).toBeTruthy();
        if (o.los) expect(Math.abs(r.exit.m - o.route_m), `${o.where}: route ${r.exit.m} m vs hand ${o.route_m} m (line of sight)`).toBeLessThanOrEqual(1e-6);
        else expect(r.exit.m, `${o.where}: route >= the Euclidean lower bound ${o.euclid_m}`).toBeGreaterThanOrEqual(o.euclid_m - 1e-9);
      } else expect(r.exit, `${o.where}: "no exit on this level", no distance`).toBeNull();
    }
    const sp = designSpatial(plan, rc);
    expect(exitPoints(plan, sp, 'L01'), 'L01 has no exit point').toEqual([]);
    expect(exitPoints(plan, sp, 'L00').map((e) => e.point), 'L00 exit point (meta)').toEqual([E.exit_point]);
  });

  it('layout.residential_kits_clearances', () => {
    KR = fx('housing/kit-rooms.json');
    ROOMS = KR;
    const KM = KR.meta, kbase = load(KR);
    let candidatesChecked = 0;
    const kits = new Map<string, Set<string>>();
    for (const id of Object.keys(KM.rooms)) {
      const m = KM.rooms[id];
      const res = gen(KR, id, m.opts);
      expect(res.candidates.length, `${id}: at least one candidate`).toBeGreaterThan(0);
      kits.set(id, new Set(res.candidates.map((c: any) => c.kit)));
      const room = roomPoly(kbase, id);
      const level = kbase.rooms.find((r) => r.id === id)!.level;
      for (const c of res.candidates) {
        const tag = `${id} ${c.id}`;
        candidatesChecked++;
        // Place count = meta n (the stated capacity): the targets the candidate adds (equipment or seats).
        expect(addedTargets(c).length, `${tag}: targets added`).toBe(m.n);
        CLEARANCE_CLAUSES(c, tag, id, room, level, kbase, KM);
      }
    }
    expect(candidatesChecked).toBeGreaterThanOrEqual(Object.keys(KM.rooms).length);
    // Every residential kit of §11.4 S3 is generated for its tag.
    const want: Record<string, string[]> = { kparcel: ['parcel-shelves'], klaundry: ['laundry-bank'], kgarbage: ['bins'], kbike: ['bike-racks'], kamenity: ['gym-floor', 'sofa-group'] };
    for (const [id, ks] of Object.entries(want)) for (const k of ks) expect([...kits.get(id)!], `${id}: kit ${k} has candidates`).toContain(k);
    // layout.generator_deterministic bytes on fixtures/layout/rooms.json are unchanged with the lounge kit moved.
    const LR = fx('layout/rooms.json');
    expect(Object.keys(HPINS.layout_rooms).sort(), 'every rooms.json space is pinned').toEqual(Object.keys(LR.meta.rooms).sort());
    for (const [id, pin] of Object.entries<any>(HPINS.layout_rooms)) {
      const c = canonicalJson(gen(LR, id, LR.meta.rooms[id].opts));
      expect(sha(c), `rooms.json ${id}: generateLayouts bytes unchanged (pin ${pin.bytes} bytes)`).toBe(pin.sha256);
    }
  });
});
