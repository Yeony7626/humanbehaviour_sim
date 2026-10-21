// @vitest-environment jsdom
// P6 what-if A/B gate (spec §13 P6 "Elements and what-if": `ab.variant_vs_base_shared_scale`; §11.1 "Normalisation and
// A/B"; §11.2 "Compare" and "UI contract"). Gate-author file (test agent): the coding agent builds against it and may not
// edit it or `fixtures/whatif/*`.
//
// API assumed (spec §14: `ui/src/whatif/*`; names are the gate author's, recorded in the gate-author report):
//   variantScale(a: GazeSide, b: GazeSide): { G: Record<string, [number, number]>; E: Record<string, [number, number]> }
//     — from `src/whatif/compare.ts`. GazeSide = { plan: Plan; level: GazeLevel } (A = base, B = variant, one level).
//     One colour-scale domain [lo, hi] per channel of each map (the builder names the channels, e.g. floor / wall for G,
//     desks / zones for E), used for BOTH sides; computed from both sides' normalised values (per 100 person-h, §11.1):
//     the shared domain of (A, B) = the union of the one-side domains (lo = min, hi = max), never a per-side min–max.
//   TierBadge — React component from `src/whatif/TierBadge.tsx`, props { cls: { tier, sim_tier, reasons } }
//     (classifyVariant's result); its text carries the §11.2 badge: tier 0 "same as base", 1 "sight only — instant
//     re-gaze", 2 "re-run needed", 3 adds "use not simulated yet" to its sim_tier's text.
//   "Renders" is read as: the view model the A/B renderer draws with (the shared domain) and the badge markup
//   (renderToStaticMarkup: no canvas, which jsdom lacks).
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  applyVariant, classifyVariant, createGaze, hashOf, loadPlan, resolveConfig,
  type GazeLevel, type GazeOutput, type GazeSample, type LoaderError, type Plan,
} from '@behavior-sim/sim-core';
import { variantScale } from '../src/whatif/compare';
import { TierBadge } from '../src/whatif/TierBadge';

// Base URL held in a variable: under the jsdom environment Vite rewrites `new URL(literal, import.meta.url)` into a dev-server asset path.
const HERE = import.meta.url;
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, HERE), 'utf8'));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
type Tick = { t_s: number; samples: GazeSample[] };
type Cls = { tier: 0 | 1 | 2 | 3; sim_tier: 0 | 1 | 2; reasons: string[] };

const RAW = fx('whatif/ab-corridor.json');
const META = RAW.meta;
const TICKS: Tick[] = fx(META.samples).ticks;
// seek.p_regular 0: occupants never seek, so duplicating the walks (normalisation check) duplicates every sample exactly.
const CONFIG = resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, seek: { p_regular: 0 } } });
const gazeOf = (plan: Plan, ticks: Tick[]): GazeOutput => {
  const g = createGaze(plan, CONFIG);
  for (const t of ticks) g.observe(t.t_s, t.samples);
  return g.result();
};
const levelOf = (out: GazeOutput): GazeLevel => {
  const l = out.levels.find((x) => x.id === META.level);
  if (!l) throw new Error(`no gaze level ${META.level}`);
  return l;
};
/** A copy of a gaze level with every look-s value (G and E) times k and the same sampled presence: its normalised
 *  values are k times the original's. */
function scaleLooks(l: GazeLevel, k: number): GazeLevel {
  const c = structuredClone(l);
  const mul = (a: { length: number; [i: number]: number }) => { for (let i = 0; i < a.length; i++) a[i] *= k; };
  mul(c.G.floor.look_s);
  for (const f of c.G.faces) { mul(f.z_bins); if (f.z_bins_movers) mul(f.z_bins_movers); if (f.u_bins) mul(f.u_bins); }
  for (const r of [c.G.ceiling, c.G.obstacles]) for (const key of Object.keys(r)) r[key] *= k;
  for (const kind of Object.keys(c.G.totals)) for (const b of Object.keys(c.G.totals[kind as keyof typeof c.G.totals])) (c.G.totals as any)[kind][b] *= k;
  for (const s of c.G.signage ?? []) s.look_s_per_m2 *= k;
  for (const e of [...Object.values(c.E.desks), ...Object.values(c.E.rooms)]) { e.passers.in_view *= k; e.passers.looked_toward *= k; e.seated.in_view *= k; e.seated.looked_toward *= k; }
  for (const z of c.E.zones) { z.in_view *= k; z.looked_toward *= k; }
  return c;
}
const text = (cls: Cls) => renderToStaticMarkup(createElement(TierBadge, { cls })).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('P6 what-if A/B (packages/ui)', () => {
  it('ab.variant_vs_base_shared_scale', () => {
    // A tier-1 variant of the base: the glazed partition becomes solid.
    const base = load(structuredClone(RAW));
    const r = applyVariant(base, { variant_version: '1.0', id: 'ab-solid-partition', base: { plan_id: base.id, plan_hash: hashOf(base) }, edits: structuredClone(META.variant_edits) });
    expect(Array.isArray(r), 'variant applies').toBe(false);
    const variant = r as Plan;
    const cls = classifyVariant(base, variant) as Cls;
    expect([cls.tier, cls.sim_tier]).toEqual([META.expect.tier, META.expect.sim_tier]);

    // Both sides gazed on the same walks (tier-1 re-gaze).
    const A = levelOf(gazeOf(base, TICKS)), B = levelOf(gazeOf(variant, TICKS));
    for (const k of META.expect.hidden_desks) {
      expect(A.E.desks[k].passers.in_view, `base: ${k} in view`).toBeGreaterThan(0);
      expect(B.E.desks[k].passers.in_view, `variant: ${k} hidden`).toBe(0);
    }
    for (const k of META.expect.still_in_view) expect(B.E.desks[k].passers.in_view, `variant: ${k} in view`).toBeGreaterThan(0);

    const a = { plan: base, level: A }, b = { plan: variant, level: B };
    // One domain for both sides, from both sides: symmetric, and the union of the one-side domains.
    const union = (x: typeof a, y: typeof a, label: string) => {
      const xy = variantScale(x, y), xx = variantScale(x, x), yy = variantScale(y, y), yx = variantScale(y, x);
      for (const map of ['G', 'E'] as const) {
        const ch = Object.keys(xy[map]);
        expect(ch.length, `${label} ${map}: at least one colour channel`).toBeGreaterThan(0);
        expect(Object.keys(xx[map]).sort(), `${label} ${map}: same channels`).toEqual([...ch].sort());
        for (const c of ch) {
          const [lo, hi] = xy[map][c];
          expect(Number.isFinite(lo) && Number.isFinite(hi) && lo <= hi, `${label} ${map}.${c}: domain [${lo}, ${hi}]`).toBe(true);
          expect(yx[map][c], `${label} ${map}.${c}: same domain whichever side is A`).toEqual([lo, hi]);
          expect(lo, `${label} ${map}.${c}: lo = min of the sides' lo`).toBe(Math.min(xx[map][c][0], yy[map][c][0]));
          expect(hi, `${label} ${map}.${c}: hi = max of the sides' hi`).toBe(Math.max(xx[map][c][1], yy[map][c][1]));
        }
        expect(ch.some((c) => xy[map][c][1] > 0), `${label} ${map}: some channel has a non-zero domain`).toBe(true);
      }
      return { xy, xx, yy };
    };
    const real = union(a, b, 'base vs variant');
    // The variant's own domain differs from the base's on some channel (the solid partition hides four desks).
    const differs = (['G', 'E'] as const).flatMap((m) => Object.keys(real.xy[m]).filter((c) => real.xx[m][c][1] !== real.yy[m][c][1]));
    expect(differs.length, 'some channel of the variant differs from the base').toBeGreaterThan(0);
    // The B side drives the shared domain on every map: B with 1000 times the look-s at the same presence.
    const Bk = { plan: variant, level: scaleLooks(B, 1000) };
    const sk = union(a, Bk, 'base vs B x1000');
    for (const map of ['G', 'E'] as const) {
      const moved = Object.keys(sk.xy[map]).filter((c) => sk.xy[map][c][1] !== real.xx[map][c][1]);
      expect(moved.length, `${map}: the shared domain follows the B side (×1000 look-s)`).toBeGreaterThan(0);
    }
    // Normalised values (per 100 person-h): twice the sampled presence on both sides leaves every domain unchanged.
    const twice = [...TICKS, ...TICKS.map((t) => ({ ...t, t_s: t.t_s + 1000 }))];
    const A2 = levelOf(gazeOf(base, twice)), B2 = levelOf(gazeOf(variant, twice));
    const ab2 = variantScale({ plan: base, level: A2 }, { plan: variant, level: B2 });
    for (const map of ['G', 'E'] as const) for (const c of Object.keys(real.xy[map])) {
      const [lo, hi] = real.xy[map][c], [lo2, hi2] = ab2[map][c];
      const tol = 1e-9 * Math.max(Math.abs(hi), 1e-300);
      expect(Math.abs(lo2 - lo), `${map}.${c}: lo with twice the presence`).toBeLessThanOrEqual(tol);
      expect(Math.abs(hi2 - hi), `${map}.${c}: hi with twice the presence`).toBeLessThanOrEqual(tol);
    }

    // The tier badge text of §11.2.
    const badges = META.badges as Record<string, string>;
    const t1 = text(cls);
    expect(t1, 'tier-1 badge').toContain(badges['1']);
    expect(t1).not.toContain(badges['2']);
    expect(t1).not.toContain(badges['3']);
    expect(text({ tier: 0, sim_tier: 0, reasons: [] }), 'tier-0 badge').toContain(badges['0']);
    const t2 = text({ tier: 2, sim_tier: 2, reasons: ['x moved'] });
    expect(t2, 'tier-2 badge').toContain(badges['2']);
    expect(t2).not.toContain(badges['1']);
    const t31 = text({ tier: 3, sim_tier: 1, reasons: ['x use'] }), t32 = text({ tier: 3, sim_tier: 2, reasons: ['x use'] });
    expect(t31, 'tier-3 badge, sight only').toContain(badges['1']);
    expect(t31).toContain(badges['3']);
    expect(t32, 'tier-3 badge, re-run').toContain(badges['2']);
    expect(t32).toContain(badges['3']);
  });
});
