// P6 tier-2 what-if gate (spec §13 P6 "Tier-2 what-if": whatif.tier2_classification, whatif.tier2_run_equals_fresh_plan,
// whatif.tier2_neutral_edit_zero_difference; contract §1.3 rule 12, §6, §11.2 "Tier", "Run semantics", "Paired difference";
// §5 determinism; tolerances §12 "Tier-2 identity: byte-identical; paired Δ = 0 exactly").
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/plan-edits/*`.
//
// API assumed (spec §6; shapes as in p6-plan-edits.test.ts):
//   applyEditsStated(stated, edits): unknown | LoaderError[] (object or its canonical JSON text)
//   applyVariant(plan, variant, stated?): Plan | LoaderError[] — element-only variants ignore `stated`
//   classifyVariant(base: Plan, applied: Plan): { tier, sim_tier, reasons } — reasons name `<array>/<id>.<field>`
//     (an added or removed entity as `<array>/<id>`; targets as counts under `targets/`)
//   variantHash({ base, edits }) (exported since the element build), populationHash(plan, config)
// Runs: the p6-whatif office hour (seed 1, 09:00–10:00, 0.25 m, every 5 steps, k_meas 1, meta.p3.k_user of
// office-floor) on every base. "Same people" = equal populationHash(...).hash (spec §11.2 pairing levels).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyEditsStated, applyVariant, canonicalJson, classifyVariant, createSim, hashOf, loadPlan, populationHash, resolveConfig, variantHash,
  type LoaderError, type PartialRunConfig, type Plan, type Sim,
} from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const CASES = fx('plan-edits/edit-cases.json');
const PINS = fx('plan-edits/whatif-pins.json');
const OFFICE = 'plan-edits/office-floor-stated.json';
const K_USER = fx('plans/office-floor.json').meta.p3.k_user;

function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const BASES = new Map<string, { raw: any; plan: Plan; hash: string }>();
function base(rel: string) {
  let b = BASES.get(rel);
  if (!b) { const raw = fx(rel); const plan = load(structuredClone(raw)); b = { raw, plan, hash: hashOf(plan) }; BASES.set(rel, b); }
  return b;
}
const variantOf = (c: any) => ({ variant_version: '1.0', id: c.name, name: c.name, base: { plan_id: base(c.base).plan.id, plan_hash: base(c.base).hash }, edits: structuredClone(c.edits) });
function appliedPlan(c: any): Plan {
  const r = applyVariant(base(c.base).plan, variantOf(c) as any, structuredClone(base(c.base).raw));
  if (isErrors(r)) throw new Error(`${c.name}: applyVariant refused: ${errText(r)}`);
  return r;
}
/** The exported bytes: canonical JSON of the edited stated file. */
function exportedBytes(stated: unknown, edits: unknown[], what: string): string {
  const r = applyEditsStated(structuredClone(stated), structuredClone(edits) as any);
  if (isErrors(r)) throw new Error(`${what}: applyEditsStated refused: ${errText(r)}`);
  if (typeof r === 'string') { expect(canonicalJson(JSON.parse(r)), `${what}: returned text is canonical JSON`).toBe(r); return r; }
  return canonicalJson(r);
}
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
/** `token` appears in `text` not followed by an id character (so rooms/B does not match rooms/B2). */
const names = (text: string, token: string) => new RegExp('(^|[^A-Za-z0-9_-])' + escapeRe(token) + '($|[^A-Za-z0-9_-])').test(text);

const officeConfig = (seed = 1): PartialRunConfig => ({
  preset: 'office',
  run: { seed, dt_s: 0.1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 10 * 3600 } },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: K_USER },
});
function run(plan: Plan, seed = 1): Sim {
  const sim = createSim(plan, officeConfig(seed));
  while (!sim.done) sim.step();
  return sim;
}
const frameBytes = (s: Sim) => Buffer.from(s.log.bytes());
const eventBytes = (s: Sim) => Buffer.from(JSON.stringify(s.events));

describe('P6 tier-2 what-if (spec §13 P6 Tier-2 what-if)', () => {
  it('whatif.tier2_classification', () => {
    for (const c of CASES.valid) {
      const b = base(c.base), v = appliedPlan(c);
      const cls = classifyVariant(b.plan, v);
      expect(cls.sim_tier, `${c.name}: sim_tier (reasons: ${cls.reasons.join(' | ')})`).toBe(2);
      for (const r of c.reasons) {
        const said = r.endsWith('/') ? cls.reasons.some((x) => x.includes(r)) : cls.reasons.some((x) => names(x, r));
        expect(said, `${c.name}: reasons name ${r}: [${cls.reasons.join(' | ')}]`).toBe(true);
      }
      for (const id of c.expect.dropped_targets ?? [])
        expect(cls.reasons.some((x) => x.includes('W_VARIANT_TARGET_DROPPED') && names(x, id)), `${c.name}: W_VARIANT_TARGET_DROPPED names ${id}: [${cls.reasons.join(' | ')}]`).toBe(true);
    }
    // A label-only room rename is sim_tier 2 (the neutral fixture).
    const rename = CASES.valid.find((c: any) => c.name === 'rename-label-only');
    expect(Object.keys(rename.edits[0].set)).toEqual(['label']);
    expect(classifyVariant(base(rename.base).plan, appliedPlan(rename)).sim_tier).toBe(2);

    // Every fixtures/whatif/edit-lists.json list keeps its 5ac67b7 tier, sim_tier and variant_hash; `stated` is ignored.
    const L = fx('whatif/edit-lists.json');
    const B = load(fx(L.base));
    expect(hashOf(B), 'plan.hash of the element base').toBe(PINS.base_plan_hash);
    expect(Object.keys(PINS.lists).sort()).toEqual(L.lists.map((l: any) => l.name).sort());
    for (const l of L.lists) {
      const pin = PINS.lists[l.name];
      const v = { variant_version: '1.0', id: l.name, name: l.why, base: { plan_id: B.id, plan_hash: l.base_plan_hash ?? PINS.base_plan_hash }, edits: structuredClone(l.edits) };
      expect(variantHash(v as any), `${l.name}: variant_hash`).toBe(pin.variant_hash);
      for (const stated of [undefined, {}, structuredClone(fx('plans/office-floor.json'))]) {
        const r = stated === undefined ? applyVariant(B, v as any) : applyVariant(B, v as any, stated);
        if (pin.error) { expect(isErrors(r) ? r.map((e) => e.code) : r, `${l.name}: error`).toEqual(pin.error); continue; }
        expect(isErrors(r), `${l.name}: applies (${errText(r)})`).toBe(false);
        const cls = classifyVariant(B, r as Plan);
        expect([cls.tier, cls.sim_tier], `${l.name}: [tier, sim_tier]`).toEqual([pin.tier, pin.sim_tier]);
      }
    }
  });

  it('whatif.tier2_run_equals_fresh_plan', { timeout: 900_000 }, () => {
    expect(CASES.valid.length).toBeGreaterThanOrEqual(15);
    for (const c of CASES.valid) {
      const b = base(c.base);
      const bytes = exportedBytes(b.raw, c.edits, c.name);
      const viaVariant = appliedPlan(c);
      const fresh = load(JSON.parse(bytes));
      expect(hashOf(viaVariant), `${c.name}: plan.hash of applyVariant = of loadPlan(exported bytes)`).toBe(hashOf(fresh));
      expect(canonicalJson(viaVariant) === canonicalJson(fresh), `${c.name}: applied plan ≡ loadPlan(exported bytes)`).toBe(true);
      expect(hashOf(viaVariant), `${c.name}: a plan edit changes plan.hash`).not.toBe(b.hash);
      // Reloaded and re-exported: byte-equal (canonical, and an empty edit list on the exported file is the identity).
      expect(canonicalJson(JSON.parse(bytes)), `${c.name}: re-export`).toBe(bytes);
      expect(exportedBytes(JSON.parse(bytes), [], `${c.name} re-export`), `${c.name}: re-export through applyEditsStated`).toBe(bytes);
      // Full run, seed 1, 1 h: the applied plan vs a fresh run of the reloaded file.
      const s1 = run(viaVariant), s2 = run(load(JSON.parse(bytes)));
      expect(s1.log.count, `${c.name}: frames recorded`).toBeGreaterThan(7000);
      expect(Buffer.compare(frameBytes(s1), frameBytes(s2)), `${c.name}: frames`).toBe(0);
      expect(Buffer.compare(eventBytes(s1), eventBytes(s2)), `${c.name}: events`).toBe(0);
      expect(s1.runRecord().plan.hash).toBe(hashOf(fresh));
    }
  });

  it('whatif.tier2_neutral_edit_zero_difference', { timeout: 600_000 }, () => {
    const c = CASES.valid.find((x: any) => x.name === 'rename-label-only');
    const b = base(c.base);
    expect(c.base).toBe(OFFICE);
    const room = b.raw.rooms.find((r: any) => r.id === c.edits[0].id);
    expect(room.tag, 'the renamed room states its tag').toBe('meeting');
    expect(c.edits).toEqual([{ op: 'modify', kind: 'room', id: room.id, set: { label: 'Meeting Room 3' } }]);
    const v = appliedPlan(c);
    expect(v.rooms.find((r) => r.id === room.id)!.tag).toBe('meeting');
    expect(classifyVariant(b.plan, v).sim_tier).toBe(2);
    expect(hashOf(v)).not.toBe(b.hash);
    const deltas: Record<string, number[]> = {};
    for (const seed of [1, 2]) {
      const sb = run(b.plan, seed), sv = run(v, seed);
      expect(sb.log.count).toBeGreaterThan(7000);
      expect(Buffer.compare(frameBytes(sv), frameBytes(sb)), `seed ${seed}: frames vs base`).toBe(0);
      expect(Buffer.compare(eventBytes(sv), eventBytes(sb)), `seed ${seed}: events vs base`).toBe(0);
      const mb = sb.runRecord().summary.metrics, mv = sv.runRecord().summary.metrics;
      expect(Object.keys(mv).sort(), `seed ${seed}: same summary metrics`).toEqual(Object.keys(mb).sort());
      expect(Object.keys(mb).length).toBeGreaterThan(3);
      for (const k of Object.keys(mb)) (deltas[k] ??= []).push(mv[k] - mb[k]);
      // Pairing "same people": the populations are identical for the seed.
      const cfg = resolveConfig(officeConfig(seed));
      const pb = populationHash(b.plan, cfg), pv = populationHash(v, cfg);
      expect(pv.hash, `seed ${seed}: populationHash equal (same people)`).toBe(pb.hash);
      expect(pv.anchors).toEqual(pb.anchors);
    }
    // Paired Δ per summary metric over seeds 1, 2: every Δ is exactly 0, so Δ̄ = 0 and s_Δ = 0, CI half-width = t × 0 / √2 = 0.
    for (const [k, d] of Object.entries(deltas)) {
      expect(d.length).toBe(2);
      for (const x of d) expect(Object.is(x, 0), `${k}: Δ = ${x}`).toBe(true);
    }
  });
});
