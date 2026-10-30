// P6 housing gate (R14 step 3), generic placement rules (owner 2026-10-22, D1–D10, step 3, D9; spec §13 P6 "Housing (R14
// step 3)", §11.2 "Generic placement rules"; tolerance §12 "Placement-rule geometry vs hand values <= 1e-9 m"). Line here:
// placement.generic_rules_hand_computed.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/housing/*`.
//
// Package: §13 lists this file under packages/sim-core/test, but §14 puts "the five rules" in ui/src/whatif/templates.ts
// (beside the existing templates, whose gate already imports expandTemplate from there). The rules are UI code, so the test
// lives in packages/ui/test (a sim-core test cannot import the UI); the inconsistency is reported to the owner.
//
// API assumed (gate author's reading; recorded in fixtures/housing/placement-cases.json meta.readings and the report):
//   expandTemplate(rule, stated, params, ctx?): Edit[] | null — rule ∈ add-opening, add-places, split-space, grow-room,
//     add-amenity; ctx = { edgeTraffic?: number[], warnings: string[] }: the rule pushes W_PLACEMENT / W_TARGETS (a string
//     starting with the code) into ctx.warnings. null (or []) = no edit list (add-amenity's new-plan fallback).
//   Owner 2026-10-29 amendment 3 (answer 4; spec §11.2 `ctx.edgeCrossing`, add-opening Order): ctx also carries
//     edgeCrossing?: ({sum, count} | null)[] per room edge, metres along the edge from its first vertex; add-opening centres
//     at sum ÷ count on the chosen edge → limited to the stretch → Clamp (ties: lower), else at the stretch midpoint.
//   Each case: the Edit[] deep-equals meta (multiset of edits; numbers <= 1e-9; polygons cyclic CCW; door segments either
//   way: the comparison of fixtures/plan-edits/move-templates.json), applies with no error (applyEditsStated + loadPlan),
//   and the same input twice gives equal bytes (canonical JSON).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyEditsStated, canonicalJson, loadPlan, type LoaderError } from '@behavior-sim/sim-core';
import * as templates from '../src/whatif/templates';

const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, import.meta.url), 'utf8'));
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r) && r.every((e) => e && typeof e === 'object' && 'code' in e);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const expand = (rule: string, stated: unknown, params: unknown, ctx: unknown): unknown => (templates as any).expandTemplate(rule, stated, params, ctx);

// ---------- edit-list comparison (as p6-whatif-tier2.test.ts: multiset; numbers ≤ 1e-9; polygons cyclic; segments either way) ----------
const TOL = 1e-9;
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
type P2 = [number, number];
const samePt = (a: P2, b: P2) => Array.isArray(a) && near(a[0], b[0]) && near(a[1], b[1]);
function cyclicSame(g: P2[], e: P2[]) {
  if (!Array.isArray(g) || g.length !== e.length) return false;
  for (let r = 0; r < g.length; r++) if (e.every((p, i) => samePt(g[(i + r) % g.length], p))) return true;
  return false;
}
function sameValue(got: any, exp: any, key = ''): boolean {
  if (key === 'polygon') return cyclicSame(got, exp);
  if (key === 'segment') return Array.isArray(got) && got.length === 2 && ((samePt(got[0], exp[0]) && samePt(got[1], exp[1])) || (samePt(got[0], exp[1]) && samePt(got[1], exp[0])));
  if (typeof exp === 'number') return typeof got === 'number' && near(got, exp);
  if (Array.isArray(exp)) return Array.isArray(got) && got.length === exp.length && exp.every((e, i) => sameValue(got[i], e));
  if (exp && typeof exp === 'object') {
    if (!got || typeof got !== 'object' || Array.isArray(got)) return false;
    const keys = new Set([...Object.keys(exp), ...Object.keys(got)].filter((k) => exp[k] !== undefined || got[k] !== undefined));
    return [...keys].every((k) => sameValue(got[k], exp[k], k));
  }
  return got === exp;
}
function sameEdits(got: unknown, exp: any[]): boolean {
  if (!Array.isArray(got) || got.length !== exp.length) return false;
  const left = [...got];
  for (const e of exp) {
    const i = left.findIndex((g) => sameValue(g, e));
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}
const codes = (ws: unknown[]) => ws.map((w) => (typeof w === 'string' ? w.split(/[\s:{]/)[0] : (w as any)?.code)).sort();

describe('P6 housing: generic placement rules (spec §13 P6 "Housing (R14 step 3)", §11.2)', () => {
  it('placement.generic_rules_hand_computed', () => {
    const F = fx('housing/placement-cases.json');
    expect(typeof (templates as any).expandTemplate, 'expandTemplate is exported from ui/src/whatif/templates.ts').toBe('function');
    for (const c of F.cases) {
      const stated = c.plan_key ? F.plans[c.plan_key] : fx(c.plan), before = JSON.stringify(stated);
      const ctx = { ...structuredClone(c.ctx ?? {}), warnings: [] as unknown[] };
      const got = expand(c.rule, stated, structuredClone(c.params), ctx);
      expect(JSON.stringify(stated), `${c.name}: the stated plan is not modified`).toBe(before);
      if (c.expected === null) expect(got === null || (Array.isArray(got) && got.length === 0), `${c.name}: no edit list (${JSON.stringify(got)}) — ${c.hand}`).toBe(true);
      else expect(sameEdits(got, c.expected), `${c.name}: ${JSON.stringify(got)} vs expected ${JSON.stringify(c.expected)} — ${c.hand}`).toBe(true);
      expect(codes(ctx.warnings), `${c.name}: warnings`).toEqual([...c.warnings].sort());
      // Applies with no error.
      if (Array.isArray(got) && got.length) {
        const applied = applyEditsStated(structuredClone(stated), structuredClone(got) as any);
        expect(isErrors(applied), `${c.name}: applyEditsStated (${errText(applied)})`).toBe(false);
        const plan = loadPlan(applied);
        expect(isErrors(plan), `${c.name}: loadPlan of the applied file (${errText(plan)})`).toBe(false);
        // grow-room with unstated targets: the count is re-derived by §1.2 at load.
        if (c.rederived) {
          const r = (plan as any).rooms.find((x: any) => x.id === c.rederived.room);
          expect(r.capacity, `${c.name}: re-derived capacity`).toBe(c.rederived.capacity);
          expect((plan as any).targets.filter((t: any) => t.room === r.id).length, `${c.name}: re-derived targets`).toBe(c.rederived.targets);
        }
      }
      // The same input twice gives equal bytes.
      const again = expand(c.rule, structuredClone(stated), structuredClone(c.params), { ...structuredClone(c.ctx ?? {}), warnings: [] });
      expect(canonicalJson(again ?? null), `${c.name}: same input twice, equal bytes`).toBe(canonicalJson(got ?? null));
    }
    // Every clause of the §13 line has a case.
    const by = (rule: string) => F.cases.filter((c: any) => c.rule === rule);
    const ao = by('add-opening');
    expect(ao.some((c: any) => c.ctx?.edgeTraffic) && ao.some((c: any) => !c.ctx), 'add-opening with and without edgeTraffic').toBe(true);
    expect(ao.some((c: any) => c.warnings.includes('W_PLACEMENT')) && ao.some((c: any) => /clamp/.test(c.name)), 'add-opening: both clamps').toBe(true);
    // Owner 2026-10-29 amendment 3: with and without edgeCrossing (the mean crossing point vs the stretch midpoint), incl. a
    // null entry, a missing entry and count 0, and a mean that differs from the midpoint by more than the clamp.
    const crossing = (c: any) => Array.isArray(c.ctx?.edgeCrossing);
    expect(ao.some((c: any) => crossing(c) && c.ctx.edgeCrossing.some((e: any) => e && e.count > 0)), 'add-opening with edgeCrossing (mean crossing point)').toBe(true);
    expect(ao.some((c: any) => c.ctx?.edgeTraffic && !crossing(c)), 'add-opening with edgeTraffic and without edgeCrossing').toBe(true);
    expect(['null-entry', 'missing-entry', 'count-zero', 'beyond-stretch-clamp', 'clamp-tie-lower'].every((k) => ao.some((c: any) => crossing(c) && c.name.endsWith(k))), 'add-opening edgeCrossing fallbacks, clamp and tie cases').toBe(true);
    const kinds = ao.flatMap((c: any) => (c.expected ?? []).map((e: any) => e.entity.kind ?? 'door'));
    expect(new Set(kinds), 'add-opening: door and opening by programme').toEqual(new Set(['door', 'opening']));
    expect(by('add-places').some((c: any) => c.warnings.includes('W_TARGETS')), 'add-places: W_TARGETS').toBe(true);
    expect(by('split-space').length && by('grow-room').length, 'split-space and grow-room cases').toBeTruthy();
    const am = by('add-amenity');
    expect(am.map((c: any) => c.params.programme).sort(), 'add-amenity: one office X, two residential X, the new-plan fallback').toEqual(['garbage-room', 'laundry', 'parcel-room', 'wc']);
  });
});
