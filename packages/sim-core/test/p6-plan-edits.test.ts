// P6 tier-2 plan-edit gate (spec §13 P6 "Tier-2 what-if": planedit.apply_exact, planedit.validation_errors,
// planedit.grow_room_targets_follow_section1; contract §1.3 rule 12, §6 plan edits, §11.2 "Plan edits", "Apply order and
// derived rules", "Validation"; §8 anchor population; tolerances §12 "Plan-edit geometry ≤ 1e-9 m").
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/plan-edits/*`.
//
// API assumed (spec §6 names; shapes as read here, recorded in the gate-author report):
//   applyEditsStated(stated: unknown, edits: Edit[]): unknown | LoaderError[]
//     — the edited stated file. Either the object or its canonical JSON text is accepted (the What-if exports
//       canonicalJson(object) = that text). An array result is the error list. The input is never modified.
//   applyVariant(plan: Plan, variant: Variant, stated?: unknown): Plan | LoaderError[]
//   classifyVariant(base: Plan, applied: Plan): { tier, sim_tier, reasons: string[] } — the dropped-target list is a
//     reason that contains `W_VARIANT_TARGET_DROPPED` and names each dropped id (never in plan.warnings).
//   populationHash(plan: Plan, config: RunConfig): { hash: string; anchors: { room: string; P: number }[] }
// Plan-edit ops as spec §11.2 (`kind` on every plan op): move_edge, carve, split, merge, regenerate_targets, room modify,
// door / target add / remove / modify.
//
// Readings (gate author): a polygon produced by carve / split / merge / a yielding neighbour has no defined start vertex,
// so polygons compare as counter-clockwise (§1.1) cyclic sequences after dropping collinear vertices; a move_edge keeps
// the edited room's vertex order (edge i = vertices i → i+1; "both ends move"), so those rooms (expect.strict) compare
// index by index. Arrays compare by id (the position of a new entry is not specified). "Returns exactly its code": that
// code is in the list and no other E_VARIANT_* code is; a loader case returns the loader's code and no E_VARIANT_* code.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyEditsStated, applyVariant, canonicalJson, classifyVariant, hashOf, loadPlan, populationHash, resolveConfig,
  type LoaderError, type PartialRunConfig, type Plan,
} from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const CASES = fx('plan-edits/edit-cases.json');
const TOL = 1e-9; // §12 plan-edit geometry
const ARRAYS = ['levels', 'rooms', 'zones', 'targets', 'obstacles', 'doors', 'entrances', 'service_points', 'vertical_links'];
type Pt = [number, number];

function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
const stated = (rel: string) => fx(rel);
const BASES = new Map<string, { raw: any; plan: Plan; hash: string }>();
function base(rel: string) {
  let b = BASES.get(rel);
  if (!b) { const raw = stated(rel); const plan = load(structuredClone(raw)); b = { raw, plan, hash: hashOf(plan) }; BASES.set(rel, b); }
  return b;
}
const variantOf = (c: any) => ({ variant_version: '1.0', id: c.name, name: c.name, base: { plan_id: base(c.base).plan.id, plan_hash: base(c.base).hash }, edits: structuredClone(c.edits) });
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const codes = (r: unknown) => (isErrors(r) ? r.map((e) => e.code) : []);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
/** The edited stated file as an object (the API may return the object or its canonical JSON text). */
function asStated(r: unknown, what: string): any {
  if (isErrors(r)) throw new Error(`${what}: refused: ${errText(r)}`);
  if (typeof r === 'string') { expect(canonicalJson(JSON.parse(r)), `${what}: returned text is canonical JSON`).toBe(r); return JSON.parse(r); }
  return r;
}
function applyStated(c: any): any {
  const input = structuredClone(base(c.base).raw), before = canonicalJson(input);
  const r = applyEditsStated(input, structuredClone(c.edits));
  expect(canonicalJson(input), `${c.name}: applyEditsStated leaves its input unchanged`).toBe(before);
  return asStated(r, c.name);
}

// ---------- geometry comparison ----------
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
const samePt = (a: Pt, b: Pt) => near(a[0], b[0]) && near(a[1], b[1]);
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Drop repeated vertices and vertices collinear with their neighbours (the point lies between them). */
function reduce(poly: Pt[]): Pt[] {
  let p = poly.slice();
  for (let changed = true; changed && p.length > 3;) {
    changed = false;
    for (let i = 0; i < p.length && p.length > 3; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (samePt(a, b) || (Math.abs(cross(a, b, c)) <= 1e-9 && dot >= 0)) { p.splice(i, 1); changed = true; break; }
    }
  }
  return p;
}
function samePolygon(got: Pt[], exp: Pt[], strict: boolean): boolean {
  if (!Array.isArray(got)) return false;
  if (strict) return got.length === exp.length && got.every((p, i) => samePt(p, exp[i]));
  const g = reduce(got), e = reduce(exp);
  if (g.length !== e.length) return false;
  for (let r = 0; r < g.length; r++) if (e.every((p, i) => samePt(g[(i + r) % g.length], p))) return true;
  return false;
}
const signedArea = (p: Pt[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
function properCross(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross(q1, q2, p1), d2 = cross(q1, q2, p2), d3 = cross(p1, p2, q1), d4 = cross(p1, p2, q2);
  return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12));
}
const isSimple = (p: Pt[]) => p.every((a, i) => p.every((c, j) => {
  if (Math.abs(i - j) <= 1 || (i === 0 && j === p.length - 1) || (j === 0 && i === p.length - 1)) return true;
  return !properCross(a, p[(i + 1) % p.length], c, p[(j + 1) % p.length]);
}));

/** Deep comparison of two stated entries: numbers ≤ 1e-9, `polygon` by samePolygon, missing ≡ undefined. */
function diffValue(got: any, exp: any, path: string, out: string[], strictPoly: boolean) {
  if (out.length > 8) return;
  if (path.endsWith('.polygon')) { if (!samePolygon(got, exp, strictPoly)) out.push(`${path}: ${JSON.stringify(got)} vs expected ${JSON.stringify(exp)}`); return; }
  if (typeof exp === 'number') { if (typeof got !== 'number' || !near(got, exp)) out.push(`${path}: ${JSON.stringify(got)} vs expected ${exp}`); return; }
  if (Array.isArray(exp)) {
    if (!Array.isArray(got) || got.length !== exp.length) { out.push(`${path}: ${JSON.stringify(got)} vs expected ${JSON.stringify(exp)}`); return; }
    exp.forEach((e, i) => diffValue(got[i], e, `${path}[${i}]`, out, strictPoly));
    return;
  }
  if (exp && typeof exp === 'object') {
    if (!got || typeof got !== 'object' || Array.isArray(got)) { out.push(`${path}: ${JSON.stringify(got)} vs expected object`); return; }
    for (const k of new Set([...Object.keys(exp), ...Object.keys(got)])) {
      if (exp[k] === undefined && got[k] === undefined) continue;
      if (exp[k] === undefined) { out.push(`${path}.${k}: stated as ${JSON.stringify(got[k])}, expected absent`); continue; }
      if (got[k] === undefined) { out.push(`${path}.${k}: absent, expected ${JSON.stringify(exp[k])}`); continue; }
      diffValue(got[k], exp[k], `${path}.${k}`, out, strictPoly);
    }
    return;
  }
  if (got !== exp) out.push(`${path}: ${JSON.stringify(got)} vs expected ${JSON.stringify(exp)}`);
}
/** The expected stated file of a valid case: the base with expect.set entries (by id) and without expect.removed ids. */
function expectedStated(c: any): any {
  const doc = structuredClone(base(c.base).raw);
  for (const [arr, byId] of Object.entries<any>(c.expect.set ?? {}))
    for (const [id, entry] of Object.entries<any>(byId)) {
      const i = doc[arr].findIndex((e: any) => e.id === id);
      if (i >= 0) doc[arr][i] = entry; else doc[arr].push(entry);
    }
  for (const [arr, ids] of Object.entries<any>(c.expect.removed ?? {})) doc[arr] = doc[arr].filter((e: any) => !ids.includes(e.id));
  return doc;
}
function diffStated(got: any, exp: any, strict: string[]): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(exp), ...Object.keys(got)])) {
    if (ARRAYS.includes(k)) {
      const g = new Map<string, any>((got[k] ?? []).map((e: any) => [e.id, e])), e = new Map<string, any>((exp[k] ?? []).map((x: any) => [x.id, x]));
      if (!Array.isArray(got[k]) || g.size !== got[k].length) out.push(`${k}: not an array of unique ids`);
      for (const id of new Set([...g.keys(), ...e.keys()])) {
        if (!e.has(id)) { out.push(`${k}/${id}: present, expected absent`); continue; }
        if (!g.has(id)) { out.push(`${k}/${id}: absent, expected present`); continue; }
        diffValue(g.get(id), e.get(id), `${k}/${id}`, out, k === 'rooms' && strict.includes(id));
      }
    } else diffValue(got[k], exp[k], k, out, false);
  }
  return out;
}

// ---------- the p6-whatif office hour (seed 1, 09:00–10:00, k_meas 1, meta.p3.k_user) ----------
const OFFICE = 'plan-edits/office-floor-stated.json';
const officeConfig = (seed = 1): PartialRunConfig => ({
  preset: 'office',
  run: { seed, dt_s: 0.1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 10 * 3600 } },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: base(OFFICE).raw.meta.p3.k_user },
});
const byName = (n: string) => CASES.valid.find((c: any) => c.name === n);
function appliedPlan(c: any): Plan {
  const r = applyVariant(base(c.base).plan, variantOf(c) as any, structuredClone(base(c.base).raw));
  if (isErrors(r)) throw new Error(`${c.name}: applyVariant refused: ${errText(r)}`);
  return r;
}
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const names = (text: string, id: string) => new RegExp('(^|[^A-Za-z0-9_-])' + escapeRe(id) + '($|[^A-Za-z0-9_-])').test(text);

describe('P6 tier-2 plan edits (spec §13 P6 Tier-2 what-if)', () => {
  it('planedit.apply_exact', () => {
    // The §13 minimum set is in the fixture.
    const covered = new Set<string>(CASES.valid.flatMap((c: any) => c.covers));
    for (const k of ['move_edge shared wall', 'move_edge shared wall with inserted vertices', 'door on the wall translated', 'move_edge outside wall', 'carve against a wall',
      'split', 'merge', 'joining door removed', 'door add', 'door modify segment', 'door remove', 'target add', 'target remove', 'regenerate_targets',
      'room modify tag', 'room modify capacity', 'rule 1', 'rule 2']) expect(covered.has(k), `fixture covers ${k}`).toBe(true);
    expect(new Set(CASES.valid.map((c: any) => c.base))).toEqual(new Set(['plan-edits/two-rooms-corridor.json', OFFICE]));
    // Every base is a valid plan, states what rules 1–2 unset, and its rooms are counter-clockwise (§1.1).
    for (const rel of ['plan-edits/two-rooms-corridor.json', OFFICE]) {
      const b = base(rel);
      for (const r of b.raw.rooms) expect(signedArea(r.polygon), `${rel} rooms/${r.id} counter-clockwise`).toBeGreaterThan(0);
    }
    expect(base('plan-edits/two-rooms-corridor.json').raw.doors.every((d: any) => d.rooms && d.width_m === 1)).toBe(true);

    for (const c of CASES.valid) {
      const got = applyStated(c);
      const diffs = diffStated(got, expectedStated(c), c.expect.strict ?? []);
      expect(diffs, `${c.name}: applyEditsStated vs the hand-computed stated file`).toEqual([]);
      // §1.1: every room of the result is a simple counter-clockwise polygon.
      for (const r of got.rooms) {
        expect(signedArea(r.polygon), `${c.name}: rooms/${r.id} counter-clockwise`).toBeGreaterThan(0);
        expect(isSimple(r.polygon), `${c.name}: rooms/${r.id} simple`).toBe(true);
      }
      // The result loads (rule 12: the applied plan is loadPlan of the edited stated file).
      const p = loadPlan(structuredClone(got));
      expect(isErrors(p), `${c.name}: edited file loads: ${errText(p)}`).toBe(false);
    }
  });

  it('planedit.validation_errors', () => {
    const required = ['E_VARIANT_STATED', 'E_VARIANT_GEOMETRY', 'E_VARIANT_OVERLAP', 'E_VARIANT_CARVE', 'E_VARIANT_SPLIT', 'E_VARIANT_MERGE', 'E_VARIANT_DOOR', 'E_VARIANT_UNREACHABLE', 'E_VARIANT_REF', 'E_VARIANT_ID'];
    for (const code of required) expect(CASES.invalid.some((c: any) => c.code === code), `fixture has a ${code} case`).toBe(true);
    expect(CASES.invalid.filter((c: any) => c.code === 'E_VARIANT_CARVE').map((c: any) => c.name)).toEqual(['carve-island', 'carve-outside-parent']);
    expect(CASES.invalid.filter((c: any) => c.code === 'E_VARIANT_SPLIT').map((c: any) => c.name)).toEqual(['split-crosses-once', 'split-crosses-three-times']);
    expect(CASES.invalid.some((c: any) => c.loader)).toBe(true);

    const check = (c: any, r: unknown, via: string) => {
      expect(isErrors(r), `${c.name} (${via}): refused`).toBe(true);
      const cs = codes(r);
      expect(cs, `${c.name} (${via}): returns ${c.code} [${errText(r)}]`).toContain(c.code);
      const other = cs.filter((x) => x.startsWith('E_VARIANT_') && x !== c.code);
      expect(other, `${c.name} (${via}): no other E_VARIANT_* code [${errText(r)}]`).toEqual([]);
      if (c.loader) expect(cs.filter((x) => x.startsWith('E_VARIANT_')), `${c.name} (${via}): a loader case returns the loader's code only`).toEqual([]);
    };
    for (const c of CASES.invalid) {
      const b = base(c.base), v = variantOf(c);
      if (c.stated === 'none') { check(c, applyVariant(b.plan, v as any), 'applyVariant, no stated file'); continue; }
      if (c.stated === 'mismatch') {
        const other = structuredClone(b.raw);
        other.rooms.find((r: any) => r.id === 'A').capacity = 5;
        expect(hashOf(load(structuredClone(other)))).not.toBe(b.hash);
        check(c, applyVariant(b.plan, v as any, other), 'applyVariant, stated file of another plan');
        // The same edit with the matching stated file is valid (so the code is about the stated file, not the edit).
        expect(isErrors(applyVariant(b.plan, v as any, structuredClone(b.raw))), `${c.name}: valid with the matching stated file`).toBe(false);
        continue;
      }
      const input = structuredClone(b.raw), before = canonicalJson(input);
      check(c, applyEditsStated(input, structuredClone(c.edits)), 'applyEditsStated');
      expect(canonicalJson(input), `${c.name}: input unchanged`).toBe(before);
      check(c, applyVariant(b.plan, v as any, structuredClone(b.raw)), 'applyVariant');
    }
  });

  it('planedit.grow_room_targets_follow_section1', () => {
    const G = CASES.grow;
    const insideBox = (p: Pt, box: Pt[]) => {
      const xs = box.map((q) => q[0]), ys = box.map((q) => q[1]);
      return p[0] >= Math.min(...xs) - TOL && p[0] <= Math.max(...xs) + TOL && p[1] >= Math.min(...ys) - TOL && p[1] <= Math.max(...ys) + TOL;
    };
    // (a) office-floor café with no stated targets grown by move_edge; (b) stated targets + regenerate_targets capacity N.
    const cafe = base(OFFICE).raw.rooms.find((r: any) => r.id === 'L00-cafe');
    expect(cafe.capacity).toBeUndefined();
    expect(base(OFFICE).raw.targets.some((t: any) => base(OFFICE).plan.targets.find((x) => x.id === t.id)?.room === 'L00-cafe')).toBe(false);
    expect(base(OFFICE).plan.targets.filter((t) => t.room === 'L00-cafe').length, 'base café: ⌊60 / 10⌋ auto seats').toBe(6);
    for (const g of G.auto) {
      const c = byName(g.case), p = appliedPlan(c);
      const room = p.rooms.find((r) => r.id === g.room)!;
      expect(room.area_m2, `${g.case}: area`).toBeCloseTo(g.area_m2, 9);
      if (g.rho_m2_per_person) expect(g.count, `${g.case}: meta count = ⌊A_new ÷ ρ⌋`).toBe(Math.floor(g.area_m2 / g.rho_m2_per_person));
      if (g.N) expect(g.count).toBe(g.N);
      const ts = p.targets.filter((t) => t.room === g.room);
      expect(ts.length, `${g.case}: target count`).toBe(g.count);
      for (const t of ts) {
        expect(t.auto_generated, `${g.case}: ${t.id} auto_generated`).toBe(true);
        expect(insideBox(t.point as Pt, g.inset), `${g.case}: ${t.id} ${JSON.stringify(t.point)} inside the 0.6 m inset`).toBe(true);
      }
      expect(p.warnings.some((w) => w.startsWith('W_TARGETS') && names(w, `rooms/${g.room}`)), `${g.case}: no W_TARGETS`).toBe(false);
    }
    for (const g of G.fewer) {
      const p = appliedPlan(byName(g.case));
      expect(p.rooms.find((r) => r.id === g.room)!.area_m2).toBeCloseTo(g.area_m2, 9);
      const ts = p.targets.filter((t) => t.room === g.room);
      expect(ts.length, `${g.case}: fewer than N`).toBeLessThan(g.N);
      expect(ts.every((t) => t.auto_generated === true)).toBe(true);
      expect(p.warnings.some((w) => w.startsWith(g.warning) && names(w, `rooms/${g.room}`)), `${g.case}: ${g.warning} rooms/${g.room} in [${p.warnings.join(' | ')}]`).toBe(true);
    }
    // (c) a carve from the open-plan room drops exactly the meta desks, listed beside the plan, never in plan.warnings;
    // populationHash anchors give P = ⌊A × ρ × k⌋.
    const k = G.carve, c = byName(k.case), b = base(c.base), p = appliedPlan(c);
    expect(p.rooms.find((r) => r.id === k.room)!.area_m2).toBeCloseTo(k.area_m2, 9);
    const stated = new Set<string>(b.raw.targets.map((t: any) => t.id));
    const gone = [...stated].filter((id) => !p.targets.some((t) => t.id === id));
    expect(gone.sort(), 'stated targets absent from the applied plan').toEqual([...k.dropped].sort());
    const cls = classifyVariant(b.plan, p);
    const listed = cls.reasons.filter((r) => r.includes('W_VARIANT_TARGET_DROPPED'));
    expect(listed.length, `W_VARIANT_TARGET_DROPPED in the apply result [${cls.reasons.join(' | ')}]`).toBeGreaterThan(0);
    for (const id of stated) expect(listed.some((r) => names(r, id)), `W_VARIANT_TARGET_DROPPED names ${id}`).toBe(k.dropped.includes(id));
    expect(p.warnings.filter((w) => w.includes('W_VARIANT') || k.dropped.some((id: string) => names(w, id))), 'plan.warnings never carries the dropped list').toEqual([]);
    const cfg = resolveConfig(officeConfig(1));
    expect(populationHash(b.plan, cfg).anchors, 'base anchors').toEqual(k.anchors_base);
    expect(populationHash(p, cfg).anchors, 'applied anchors').toEqual(k.anchors);
  });
});
