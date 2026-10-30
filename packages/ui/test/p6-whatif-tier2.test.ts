// P6 tier-2 what-if gate, UI side (spec §13 P6 "Tier-2 what-if": whatif.tier2_pairing_reported,
// runset.paired_difference_ci, diagnosis.move_templates_and_variant_cards; contract §11.2 "Run semantics", "Paired
// difference", "Compare on the diagnosis", "Preloaded moves"; §14 E2 files; tolerances §12 "Paired-difference CI vs hand
// calculation ≤ 1e-12 relative", "Plan-edit geometry ≤ 1e-9 m").
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/plan-edits/*`.
// Housing amendment 5 (owner 2026-10-27; spec §13 "Housing (R14 step 3)", "Gate-author amendments" 5):
// fixtures/plan-edits/move-templates.json gains the five generic placement rules of §11.2 (add-opening, add-places,
// split-space, grow-room with unstated targets, add-amenity; cases on fixtures/housing/placement-cases.json plans, named by
// `plan` + `plan_key`), and no move carries `manual` (retired, §11.2 "Generic placement rules").
//
// API assumed (files from spec §14 E2; function names and shapes are the gate author's, recorded in the report):
//   src/whatif/pairing.ts
//     pairingLevel(base: PopulationHash, variant: PopulationHash): 'same people' | 'same headcount' | 're-drawn'
//       (PopulationHash = sim-core populationHash(...) result: hashes equal → same people; else anchors (room ids, order,
//       P) equal → same headcount; else re-drawn)
//     tier2RunPlan(base: { seeds: number[]; quick_seed: number }): { quick_seed: number; seeds: number[] }
//       — the variant's quick look seed and run-set seed list (= the base run set's)
//   src/whatif/run.ts (amendment, owner option a 2026-10-22: the seed-list clause is checked on the run path)
//     new WhatIfCtl(base, baseRaw, config, env, gazeRun, gazePorts, simPorts, clock, debounce_ms); setVariant(v);
//     runTier2(baseSet) → { seeds, quick_seed, pairing: Map<seed, level>, … } | null; pairing(); dispose()
//     The run executes through SeedSet → runHeadless (src/ab/runHeadless.ts), plus designInWorker for the geometry
//     tier. Both are replaced below by worker-transport doubles that only record the call and wait for cancel (Node has
//     no Web Worker); they compute nothing, so no behaviour under test is implemented here.
//   src/runset/aggregate.ts
//     pairedDifference(base: RunRecord[], variant: RunRecord[]): { n: number; seeds: number[]; unpaired: number[];
//       metrics: Record<string, { n: number; mean: number; sd: number; ci: number }> }
//       — Δ = variant − base per seed present on both sides (ascending seeds); `unpaired` names the seeds left out
//   src/whatif/templates.ts
//     expandTemplate(template: string, stated: unknown, params: object): Edit[]
//     preloadEdits(action: MoveAction, stated: unknown): Edit[] | null — what "Test this →" puts in the What-if for a
//       plan-edit move (the expanded list); null for a new-plan move
//   src/app/diagnosis/derive.ts: MoveAction = { kind: 'element', … } | { kind: 'plan-edit', template, params }
//       | { kind: 'new-plan', note: 'needs a new plan option (not a what-if)' }
//   src/app/diagnosis/compare.ts
//     compareCards(base: CardSide, variant: CardSide): { id: string; status: CardStatus }[]
//       CardSide = { cards: { id: string; exact: boolean; score: number | null; per_seed?: Record<string, number> }[] }
//       CardStatus = 'gone' | 'smaller' | 'larger' | 'unchanged' | 'within noise' | '1 seed — direction only' | 'new'
//       — one entry per base card in base order, then the variant-only cards ("new")
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  anchorsOf, applyEditsStated, applyVariant, centroid, distOf, hashOf, loadPlan, populationHash, resolveConfig, AMENITY_TAGS,
  type DesignRun, type DesignStatic, type LoaderError, type Plan, type Pt, type RunRecord,
} from '@behavior-sim/sim-core';
import { pairingLevel, tier2RunPlan } from '../src/whatif/pairing';
import { pairedDifference } from '../src/runset/aggregate';
import { expandTemplate, preloadEdits } from '../src/whatif/templates';
import { compareCards } from '../src/app/diagnosis/compare';
import { diagnose } from '../src/app/diagnosis/derive';
import { buildModel, type DesignModel } from '../src/app/design/model';
import { WhatIfCtl } from '../src/whatif/run';
import { GazeRun } from '../src/gaze/store';

// Worker-transport doubles for the tier-2 run path: every headless run the run set starts is recorded (its plan and seed)
// and waits until the set is cancelled. seedLanes is raised so every seed of the set starts at once and is recorded.
const RUNS = vi.hoisted(() => ({ calls: [] as { seed: number; plan: unknown }[] }));
const untilAbort = (signal?: AbortSignal) => new Promise<never>((_, reject) => {
  if (signal?.aborted) { reject(new Error('cancelled')); return; }
  signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
});
vi.mock('../src/ab/runHeadless', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ab/runHeadless')>()),
  seedLanes: () => 16,
  runHeadless: (plan: unknown, config: { run?: { seed?: number } }, _id: string, _p?: unknown, _env?: unknown, opts: { signal?: AbortSignal } = {}) => {
    RUNS.calls.push({ seed: config.run!.seed!, plan });
    return untilAbort(opts.signal);
  },
}));
vi.mock('../src/app/design/designWorker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/app/design/designWorker')>()),
  designInWorker: (_plan: unknown, _cfg: unknown, _runs: unknown, opts: { signal?: AbortSignal } = {}) => untilAbort(opts.signal),
}));

// Base URL held in a variable (Vite rewrites `new URL(literal, import.meta.url)` under some environments).
const HERE = import.meta.url;
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, HERE), 'utf8'));
const CASES = fx('plan-edits/edit-cases.json');
const OFFICE = 'plan-edits/office-floor-stated.json';
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (isErrors(p)) throw new Error(`loader rejected: ${errText(p)}`);
  return p as Plan;
}
const relClose = (got: number, exp: number) => Math.abs(got - exp) <= 1e-12 * Math.abs(exp);

// ---------- edit-list comparison (multiset of edits; numbers ≤ 1e-9; polygons cyclic CCW; door segments either way) ----------
const TOL = 1e-9;
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
type P2 = [number, number];
const samePt = (a: P2, b: P2) => near(a[0], b[0]) && near(a[1], b[1]);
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

describe('P6 tier-2 what-if, UI (spec §13 P6 Tier-2 what-if)', () => {
  it('whatif.tier2_pairing_reported', async () => {
    const raw = fx(OFFICE), plan = load(structuredClone(raw)), h = hashOf(plan);
    const cfg = resolveConfig({
      preset: 'office', run: { seed: 1, dt_s: 0.1, walk_cell_m: 0.25, record_every_steps: 5 },
      scenario: { window: { start_s: 9 * 3600, end_s: 10 * 3600 } }, occupancy: { k_meas: { default: 1, peak: 1 }, k_user: raw.meta.p3.k_user },
    });
    const applied = (name: string) => {
      const c = CASES.valid.find((x: any) => x.name === name);
      expect(c.base).toBe(OFFICE);
      const r = applyVariant(plan, { variant_version: '1.0', id: name, base: { plan_id: plan.id, plan_hash: h }, edits: structuredClone(c.edits) } as any, structuredClone(raw));
      if (isErrors(r)) throw new Error(`${name}: ${errText(r)}`);
      return r as Plan;
    };
    const ph0 = populationHash(plan, cfg);
    expect(ph0.anchors.length).toBeGreaterThan(0);
    expect(typeof ph0.hash).toBe('string');
    expect(populationHash(plan, cfg)).toEqual(ph0); // read-only, repeatable
    // A second coffee point carved from a non-anchor room (print): no anchor room, entrance or reception changes.
    const same = populationHash(applied('carve-coffee-from-print'), cfg);
    expect(same.hash, 'coffee point from the print room: same population').toBe(ph0.hash);
    expect(pairingLevel(ph0, same)).toBe('same people');
    // Only an anchor room's targets change (one drawn desk removed): headcount kept, desks drawn differently.
    const headcount = populationHash(applied('remove-desk'), cfg);
    expect(headcount.hash, 'desk removed: population differs').not.toBe(ph0.hash);
    expect(headcount.anchors).toEqual(ph0.anchors);
    expect(pairingLevel(ph0, headcount)).toBe('same headcount');
    // A carve from the open-plan anchor that lowers P (12 → 11, fixture meta).
    const redrawn = populationHash(applied('carve-meeting'), cfg);
    expect(redrawn.anchors).not.toEqual(ph0.anchors);
    expect(redrawn.anchors).toEqual(CASES.grow.carve.anchors);
    expect(pairingLevel(ph0, redrawn)).toBe('re-drawn');
    // Anchors compare by room ids, order and P.
    const swapped = { hash: 'x', anchors: [...ph0.anchors].reverse() };
    expect(pairingLevel(ph0, swapped)).toBe('re-drawn');
    expect(pairingLevel(ph0, { hash: 'y', anchors: structuredClone(ph0.anchors) })).toBe('same headcount');
    // All three variants run on the base run set's seed list (quick look on the base's quick-look seed).
    const baseSet = { seeds: [3, 7, 11, 19, 23], quick_seed: 7 };
    for (const name of ['carve-coffee-from-print', 'remove-desk', 'carve-meeting']) {
      void name;
      expect(tier2RunPlan(structuredClone(baseSet))).toEqual({ quick_seed: 7, seeds: [3, 7, 11, 19, 23] });
    }
    expect(tier2RunPlan({ seeds: [1, 2, 3, 4, 5], quick_seed: 1 })).toEqual({ quick_seed: 1, seeds: [1, 2, 3, 4, 5] });
    // On the run path (owner option a, 2026-10-22): the runs a tier-2 variant executes are the base's quick-look seed, then
    // the rest of the base run set's seed list in its order (the quick look is seed 7 of the set, never re-run), each on
    // the variant's edited stated file; the pairing level is reported for every base seed; a seed one side lacks is named.
    const LEVEL = { 'carve-coffee-from-print': 'same people', 'remove-desk': 'same headcount', 'carve-meeting': 're-drawn' } as const;
    const ENV = { build_hash: 'p6-tier2-gate', engine: 'node' };
    const gazePorts = () => ({ post: () => {}, onMessage: () => {}, terminate: () => {} });
    for (const [name, level] of Object.entries(LEVEL)) {
      const c = CASES.valid.find((x: any) => x.name === name);
      const ctl = new WhatIfCtl(plan, structuredClone(raw), cfg, ENV, new GazeRun(raw, cfg, ENV), gazePorts, undefined, () => 0, 0);
      try {
        ctl.setVariant({ variant_version: '1.0', id: name, base: { plan_id: plan.id, plan_hash: h }, edits: structuredClone(c.edits) } as any);
        expect(ctl.ev.cls?.sim_tier, `${name}: tier 2`).toBe(2);
        RUNS.calls.length = 0;
        const run = ctl.runTier2(structuredClone(baseSet));
        expect(run, `${name}: runTier2 starts a run`).not.toBeNull();
        await new Promise((r) => setTimeout(r, 0));
        const ran = RUNS.calls.map((x) => x.seed);
        expect(ran, `${name}: executed seeds = quick-look seed, then the base list in order`).toEqual([7, 3, 11, 19, 23]);
        expect([...ran].sort((a, b) => a - b), `${name}: exactly the base run set's seeds, once each`).toEqual([...baseSet.seeds].sort((a, b) => a - b));
        const appliedHash = hashOf(ctl.ev.applied!);
        for (const x of RUNS.calls) expect(hashOf(load(structuredClone(x.plan))), `${name}: seed ${x.seed} runs the variant plan`).toBe(appliedHash);
        expect(run!.quick_seed).toBe(7);
        expect(run!.seeds).toEqual([3, 7, 11, 19, 23]);
        expect([...run!.pairing.keys()], `${name}: pairing reported for every base seed`).toEqual([3, 7, 11, 19, 23]);
        expect(ctl.pairing(), `${name}: reported pairing level`).toBe(level);
        // Paired over the executed seeds: none left out; a seed the variant lacks is named.
        const rec = (seed: number) => ({ seed, summary: { metrics: { m: seed }, per_space: {} } }) as unknown as RunRecord;
        const both = pairedDifference(baseSet.seeds.map(rec), ran.map(rec));
        expect(both.seeds).toEqual([3, 7, 11, 19, 23]);
        expect(both.unpaired).toEqual([]);
        expect(pairedDifference(baseSet.seeds.map(rec), ran.filter((x) => x !== 19).map(rec)).unpaired).toEqual([19]);
      } finally {
        ctl.dispose();
      }
    }
  });

  it('runset.paired_difference_ci', () => {
    const F = fx('plan-edits/paired-runs.json');
    expect(F.base.length).toBe(6);
    expect(F.variant.length).toBe(5);
    const r = pairedDifference(F.base as RunRecord[], F.variant as RunRecord[]);
    expect(r.n).toBe(5);
    expect(r.seeds).toEqual(F.expect.seeds);
    expect(r.unpaired, 'the unpaired seed is left out and named').toEqual(F.expect.unpaired);
    expect(Object.keys(r.metrics).sort()).toEqual(Object.keys(F.expect.metrics).sort());
    for (const [k, e] of Object.entries<any>(F.expect.metrics)) {
      const m = r.metrics[k];
      expect(m.n, `${k}: n`).toBe(5);
      expect(relClose(m.mean, e.mean), `${k}: Δ̄ ${m.mean} vs hand ${e.mean}`).toBe(true);
      expect(relClose(m.ci, e.ci), `${k}: CI half-width ${m.ci} vs hand ${e.ci} (${e.hand})`).toBe(true);
    }
    // Record order does not matter (pairs are by seed).
    const r2 = pairedDifference([...F.base].reverse() as RunRecord[], [...F.variant].reverse() as RunRecord[]);
    for (const k of Object.keys(F.expect.metrics)) expect([r2.metrics[k].mean, r2.metrics[k].ci]).toEqual([r.metrics[k].mean, r.metrics[k].ci]);
  });

  it('diagnosis.move_templates_and_variant_cards', () => {
    const T = fx('plan-edits/move-templates.json');
    // (1) Each (problem kind, move, params) on its fixture plan expands to its expected edit list and applies with no error.
    for (const c of T.cases) {
      const stated = c.plan_key ? fx(c.plan).plans[c.plan_key] : fx(c.plan), before = JSON.stringify(stated);
      const got = expandTemplate(c.template, stated, structuredClone(c.params));
      expect(JSON.stringify(stated), `${c.name}: the stated plan is not modified`).toBe(before);
      expect(sameEdits(got, c.expected), `${c.name}: ${JSON.stringify(got)} vs expected ${JSON.stringify(c.expected)} (${c.hand})`).toBe(true);
      const applied = applyEditsStated(structuredClone(stated), structuredClone(got) as any);
      expect(isErrors(applied), `${c.name}: applies with no error (${errText(applied)})`).toBe(false);
      // (2) "Test this →" on that template move preloads that list.
      const pre = preloadEdits({ kind: 'plan-edit', template: c.template, params: structuredClone(c.params) } as any, stated);
      expect(sameEdits(pre, c.expected), `${c.name}: Test this → preloads the expanded list`).toBe(true);
    }
    expect(preloadEdits({ kind: 'new-plan', note: T.new_plan.note } as any, fx(OFFICE))).toBeNull();
    // Amendment 5: the five generic placement rules are among the cases.
    expect([...new Set(T.cases.map((c: any) => c.template))], 'the template cases include the five §11.2 placement rules').toEqual(expect.arrayContaining(['add-opening', 'add-places', 'split-space', 'grow-room', 'add-amenity']));

    // (3) On a real plan (ARCH540 B, synthetic run numbers as the coder's diagnosis tests): every new-plan move carries the
    // note and no list; every plan-edit move carries its §11.2 template and preloads its expansion.
    const rawB = fx('plans/arch540-b-open-benching.json'), planB = load(structuredClone(rawB));
    const moves = [synthModel(planB, synthStatic(planB), SPEC), synthModel(planB, synthStatic(planB, { core: 3 }), SPEC)]
      .flatMap((m) => diagnose({ model: m, name: 'B' }).problems.flatMap((p) => p.moves.map((mv) => ({ p, mv }))));
    let newPlan = 0, grow = 0;
    for (const { p, mv } of moves) {
      const a = mv.action as any;
      expect(Object.prototype.hasOwnProperty.call(mv, 'manual'), `${p.id}: "${mv.title}" has no manual key (retired, amendment 5)`).toBe(false);
      if (T.new_plan.titles.some((re: string) => new RegExp(re).test(mv.title))) {
        newPlan++;
        expect(a, `${p.id}: "${mv.title}" is a new-plan move with the note and no list`).toEqual({ kind: 'new-plan', note: T.new_plan.note });
        expect(preloadEdits(a, rawB)).toBeNull();
        continue;
      }
      const row = T.title_templates.find(([re]: [string]) => new RegExp(re).test(mv.title));
      if (!a || a.kind === 'element') continue;
      if (row) expect(a.kind, `${p.id}: "${mv.title}" is a plan-edit move`).toBe('plan-edit');
      if (a.kind === 'new-plan') { expect(a, `${p.id}: "${mv.title}" new-plan shape`).toEqual({ kind: 'new-plan', note: T.new_plan.note }); continue; }
      expect(a.kind, `${p.id}: "${mv.title}" action kind`).toBe('plan-edit');
      expect(typeof a.template, `${p.id}: "${mv.title}" names its template`).toBe('string');
      expect(a.params && typeof a.params === 'object', `${p.id}: "${mv.title}" carries params`).toBe(true);
      if (row) expect(row[1], `${p.id}: "${mv.title}" template ${a.template}`).toContain(a.template);
      const pre = preloadEdits(a, rawB);
      expect(Array.isArray(pre), `${p.id}: "${mv.title}" preloads an edit list`).toBe(true);
      expect(sameEdits(pre, expandTemplate(a.template, rawB, structuredClone(a.params)) as any[]), `${p.id}: preload = expansion`).toBe(true);
      if (/^Grow the /.test(mv.title)) {
        grow++;
        expect(a.template).toBe('grow-room');
        expect(a.params.N, 'grow-room N = the seats named in the move').toBe(Number(/about (\d+) seats/.exec(mv.title)![1]));
        expect((pre as any[]).length).toBeGreaterThan(0);
      }
    }
    expect(newPlan, 'at least one new-plan move on the synthetic diagnosis').toBeGreaterThan(0);
    expect(grow, 'the café grow move is present').toBeGreaterThan(0);

    // (4) Card statuses on base + variant diagnosis fixtures.
    const C = fx('plan-edits/diagnosis-cards.json');
    const pairs = (r: { id: string; status: string }[]) => r.map((x) => [x.id, x.status]);
    expect(pairs(compareCards(C.base, C.variant)), 'full run set (5 seeds)').toEqual(C.expect.full);
    expect(pairs(compareCards(C.base, C.quick)), 'quick look (1 seed)').toEqual(C.expect.quick);

    // (5) Owner 2026-10-29 amendment 6 (answer 8; spec §13 split-room clause at d3f9f08, §11.2 split row): the
    // split-space move's room is the meeting room with the largest `capacity` — not the most seats, no minimum-size
    // filter — and on equal capacities the lower index in `rooms`. Fixture fixtures/plan-edits/split-room-cases.json
    // (hand values in its `meta` / `hand`); synthetic straight-line walks as (3), scaled so amenity-far-meeting fires.
    const S = fx('plan-edits/split-room-cases.json');
    const SPLIT_SPEC: Spec = { arrived: 4, cafePeak: 0, held: {}, lift: 0, door: 0, doorWaits: 1 };
    for (const c of S.cases) {
      const raw = S.plans[c.plan_key], loaded = loadPlan(structuredClone(raw));
      expect(isErrors(loaded), `${c.name}: loads with no error (${errText(loaded)})`).toBe(false);
      const plan = loaded as Plan, seats = (id: string) => plan.targets.filter((t) => t.room === id && t.type === 'seat').length;
      // Self-check: the loaded meeting rooms keep the stated capacity and the drawn seat count the hand text uses.
      for (const r of raw.rooms.filter((x: any) => x.tag === 'meeting')) {
        expect(plan.rooms.find((x) => x.id === r.id)!.capacity, `${c.name}: ${r.id} capacity as stated`).toBe(r.capacity);
        expect(seats(r.id), `${c.name}: ${r.id} seats as drawn`).toBe(raw.targets.filter((t: any) => t.type === 'seat' && t.id.startsWith(`${r.id}-s`)).length);
      }
      const d = diagnose({ model: synthModel(plan, synthStatic(plan, { meeting: 2 }), SPLIT_SPEC), name: c.name });
      const card = d.problems.find((p) => p.id === 'amenity-meeting');
      expect(card, `${c.name}: the amenity-meeting card is raised (cards: ${d.problems.map((p) => p.id).join(', ')})`).toBeTruthy();
      const split = card!.moves.filter((mv) => (mv.action as any)?.template === 'split-space');
      const desc = plan.rooms.filter((r) => r.tag === 'meeting').map((r) => `${r.id} cap ${r.capacity} seats ${seats(r.id)}`).join('; ');
      expect(split.length, `${c.name}: exactly one split-space move (${desc})`).toBe(1);
      expect((split[0].action as any).params.room, `${c.name}: split room (${desc}; ${c.hand})`).toBe(c.expect_room);
    }
  });
});

// ---------- synthetic diagnosis input (straight-line walks, hand-set per-seed behaviour; as the coder's diagnosis tests) ----------
const CFG = resolveConfig({ preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 12 * 3600 }, occupancy: { k_meas: { default: 1, peak: 1 } } });
const V = 1.34;
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function synthStatic(plan: Plan, scale: Record<string, number> = {}): DesignStatic {
  const anchors = anchorsOf(plan), lv = plan.levels[0].id;
  const stops = plan.vertical_links.map((v) => ({ id: v.id, type: v.type, p: v.stops[0].point as Pt }));
  const stairs = stops.filter((s) => s.type === 'stair');
  const rows = anchors.map((a) => {
    const near = stops.reduce((b, s) => (dist(a.point, s.p) < dist(a.point, b.p) ? s : b), stops[0]), m = dist(a.point, near.p) * (scale.core ?? 1);
    const ex = stairs.reduce((b, s) => (dist(a.point, s.p) < dist(a.point, b.p) ? s : b), stairs[0]);
    const trip = { m, s: m / V, levels: 0, via: [] as string[] };
    return { anchor: a.id, level: a.level, point: a.point, room: a.room, stair: { ...trip, ref: ex.id }, lift: null, core: { ...trip, ref: near.id, type: near.type as 'stair' | 'elevator' }, crosses_plate: false, exit: { m: dist(a.point, ex.p), s: dist(a.point, ex.p) / V, levels: 0, via: [], ref: ex.id, door: 'x' } };
  });
  const s = rows.map((r) => r.core.s), mm = rows.map((r) => r.core.m);
  const amenity = AMENITY_TAGS.flatMap((tag) => {
    const rooms = plan.rooms.filter((r) => r.tag === tag);
    if (!rooms.length) return [];
    const ar = anchors.map((a) => { const best = rooms.reduce((b, r) => (dist(a.point, centroid(r.polygon)) < dist(a.point, centroid(b.polygon)) ? r : b), rooms[0]); const m = dist(a.point, centroid(best.polygon)) * (scale[tag] ?? 1); return { anchor: a.id, level: a.level, point: a.point, trip: { m, s: m / V, levels: 0, via: [], ref: best.id } }; });
    return [{ tag, rooms: rooms.map((r) => r.id), rows: ar, s: distOf(ar.map((r) => r.trip.s)), m: distOf(ar.map((r) => r.trip.m)), other_level_share: 0, unreachable: 0 }];
  });
  return { anchors, core: { rows, levels: [{ level: lv, anchors: rows.length, plate_len_m: 60, core_s: distOf(s), core_m: distOf(mm), stair_s: distOf(s), lift_s: distOf([]), crosses_plate_share: 0, exit_m: distOf(rows.map((r) => r.exit.m)) }] }, amenity } as unknown as DesignStatic;
}
interface Spec { arrived: number; cafePeak: number; held: Record<string, number>; lift: number; door: number; doorWaits: number }
const SPEC: Spec = { arrived: 270, cafePeak: 29, held: { 'L02-cafe': 5700, 'L02-wc-women': 9000, 'L02-open-e-n': 900 }, lift: 4000, door: 600, doorWaits: 50 };
function synthModel(plan: Plan, st: DesignStatic, s: Spec): DesignModel {
  const cafe = plan.rooms.find((r) => r.tag === 'cafe-kitchen')!.id, lv = plan.levels[0].id;
  const lifts = plan.vertical_links.filter((v) => v.type === 'elevator' && v.id.startsWith('el-a'));
  const door = plan.doors[1];
  const runs: DesignRun[] = [1, 2, 3, 4, 5].map((seed, i) => {
    const f = 1 + 0.01 * (i - 2);
    const el = (id: string, kind: 'lift' | 'door', at: Pt, ps: number, waits: number) => ({ id, kind, label: id, at: [{ level: lv, point: at }], waits, delay_ps: ps, mean_s: ps / waits, p95_s: 0, max_queue: 3, max_queue_t: 18000, ...(kind === 'door' ? { width_m: 0.9 } : {}) });
    return {
      seed, arrived_distinct: s.arrived,
      delays: [...lifts.map((v) => el(`${v.id}:${lv}`, 'lift', v.stops[0].point as Pt, (s.lift / lifts.length) * f, 40)), el(door.id, 'door', door.segment[0] as Pt, s.door * f, s.doorWaits)],
      vertical: { lift_trips: 0, stair_trips: 0, stair_share: NaN, lift_wait: { n: 0, mean: NaN, p90: NaN, max: NaN, p95: NaN } },
      encounters: { cells: [], totals: { planned: 0, chance: 0, copresence: 0 }, by_category: {} as never, person_hours: 1000 },
      crowding: plan.rooms.map((r) => { const peak = r.id === cafe ? s.cafePeak * f : 0; return { room: r.id, tag: r.tag, level: r.level, peak, capacity: r.capacity, ratio: r.capacity ? peak / r.capacity : NaN, time_of_use_s: 0 }; }),
      metrics: {},
      held: { total_s: Object.values(s.held).reduce((a, b) => a + b, 0) * f, rooms: Object.entries(s.held).map(([room, sec]) => ({ room, level: lv, s: sec * f })), people: 10, bins: [], bin_s: 900 },
    } as unknown as DesignRun;
  });
  const records = runs.map((r) => ({ seed: r.seed, duration_s: 43200, summary: { per_space: {}, metrics: {} }, population: { arrived: s.arrived } })) as unknown as RunRecord[];
  return buildModel(plan, CFG, st, runs, records);
}
