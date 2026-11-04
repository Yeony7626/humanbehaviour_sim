// P6 gate, "Programme library" (owner 2026-10-22, D1–D10, step 2; spec §13 P6, §11, §11.5 "Diagnosis, thresholds,
// wording" and "Generic part"; tolerances §12). Lines here: library.office_unchanged (ui part: diagnose output,
// THRESHOLDS, robustness variants with variantConfig, ADD_ROOM; the sim-core part is
// packages/sim-core/test/p6-library.test.ts under the same name, and the line passes only when both pass),
// diagnosis.trip_rates_from_library.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/programmes/*`.
// Housing amendment 2 (owner 2026-10-27; spec §13 "Housing (R14 step 3)", "Gate-author amendments" 2): the `diagnose` pins
// take the `housing.office_unchanged` exception — `moves[].action` / `manual` of the moves that were `manual` equal the
// template expansions in fixtures/housing/pins.json `manual_moves` (`Move.manual` is retired, §11.2 "Generic placement
// rules"), every other field deep-equals the pin, and no move has a `manual` key; diagnosis.trip_rates_from_library takes
// the same exception; residential-floor selects the applies_to "all" variants plus the six residential ones (§11.5
// "Step-3 library changes"), ARCH540 A / B still exactly the nine.
//
// API assumed (spec §6 / §11.5 names; shapes as read here, recorded in the gate-author report):
//   LIBRARY from @behavior-sim/sim-core (§11.5 shape; the office entry is entries[id = "office"]).
//   tripRate(config, kind, lib = LIBRARY): TripRate { perDay, oneWay, source, assumption } (derive.ts, §11.5).
//   diagnose(input) with the optional field `input.library` (default LIBRARY): the library whose diagnosis-only rates the
//     cards use (A: §11.5 names the library argument of tripRate only).
//   ADD_ROOM exported from ui/src/app/diagnosis/derive.ts (today a module const; §13 pins it).
//   variantsFor(planA, planB, config: RunConfig): Variant[] exported from ui/src/ab/robustness.ts — the §11.5 selection
//     (applies_to "all" or in programmesOf(A) ∪ programmesOf(B), list order) (A: the spec names no function).
//   The diagnosis-only rates are the office records whose `id` is meeting_visits_per_day / other_visits_per_day /
//     core_walks_base; their value is the record's `per_day` Val, or its only Val when it has no `per_day` (A).
//   diagnose inputs = the app pipeline in Node (pins.json meta.diagnosis): createSim, HeldRecorder on every recorded frame,
//     computeDesign, buildModel, findings default; A / B pair as App.tsx (other + scorecardRows(other, this)).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LIBRARY, createSim, loadPlan, resolveConfig, HeldRecorder, type Plan, type RunConfig } from '@behavior-sim/sim-core';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel, presentPeak, type DesignModel } from '../src/app/design/model';
import { scorecardRows } from '../src/ab/scorecard';
import { THRESHOLDS } from '../src/app/design/thresholds';
import * as robustnessModule from '../src/ab/robustness';
import * as deriveModule from '../src/app/diagnosis/derive';
import { diagnose, tripRate, walksPerDay, type Diagnosis } from '../src/app/diagnosis/derive';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const PINS = fx('programmes/pins.json');
const HPINS = fx('housing/pins.json');

/** Pins retired pending re-pin: a marked value is skipped, every other value is still checked; a later gate-author amendment
 * re-pins it on the head that passes gate-run. First used for the vertical correction (owner 2026-10-24, correction to ca51906,
 * re-pinned in f97eb00); now the model fixes (owner 2026-11-03; spec §13 P6 "Model fixes", gate-author amendments 1 and 5). */
const RETIRED_REASON = 'model fixes (owner 2026-11-03)';
const retiredPin = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || !('retired_pending_repin' in v)) return false;
  expect((v as any).retired_pending_repin, 'retired pin reason').toBe(RETIRED_REASON);
  return true;
};
const checkPin = (actual: unknown, pin: unknown, msg: string) => { if (!retiredPin(pin)) expect(actual, msg).toEqual(pin); };
const enc = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isFinite(x) ? { $nonfinite: String(x) } : x)));
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isVal = (o: unknown): o is Record<string, any> => isObj(o) && Object.prototype.hasOwnProperty.call(o, 'v');
const CARD = ['id', 'kind', 'findings', 'title', 'tag', 'short', 'where', 'why', 'people', 'perPerson_s', 'score', 'code', 'rankBasis', 'bench', 'moves', 'seeds', 'level', 'pin', 'rooms', 'desks', 'rowKeys', 'rank'] as const;
const cards = (d: Diagnosis) => enc({ capacity: d.capacity, works: d.works, seeds: d.seeds, simulated: d.simulated, problems: d.problems.map((p: any) => Object.fromEntries(CARD.map((k) => [k, p[k]]))) });
const hasKey = (o: unknown, k: string) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
/**
 * Housing amendment 2: the pinned cards with the `manual`-move exception. Every move that was `manual` in the pin must now
 * carry the plan-edit action of `manual_moves` (template; params.room one of the listed rooms — the spec does not say which
 * room a two-room or tied move takes, sent back to the owner; params N / capacity when stated) and no `manual` key; for the
 * deep-equal its action / manual are then taken from the pin. No move of any card has a `manual` key.
 */
function checkCards(d: Diagnosis, pin: any, key: string) {
  for (const p of d.problems as any[]) for (const mv of p.moves ?? []) expect(hasKey(mv, 'manual'), `diagnose ${key} ${p.id}: "${mv.title}" has no manual key (retired)`).toBe(false);
  if (retiredPin(pin)) return;
  const got = cards(d);
  (pin.problems as any[]).forEach((pp: any, i: number) => (pp.moves ?? []).forEach((pm: any, j: number) => {
    if (!hasKey(pm, 'manual')) return;
    const m = (HPINS.manual_moves as any[]).find((x) => x.output === key && x.card === pp.id && x.move === j);
    expect(m, `manual_moves names ${key} ${pp.id} move ${j}`).toBeTruthy();
    const gm = got.problems?.[i]?.moves?.[j];
    expect(gm?.title, `${key} ${pp.id} move ${j}: title`).toBe(pm.title);
    const a = gm?.action;
    expect(a?.kind, `${key} ${pp.id}: "${pm.title}" is a plan-edit move`).toBe('plan-edit');
    expect(a?.template, `${key} ${pp.id}: "${pm.title}" template`).toBe(m.template);
    expect(m.rooms, `${key} ${pp.id}: "${pm.title}" params.room`).toContain(a?.params?.room);
    for (const [k, v] of Object.entries<any>(m.params ?? {})) if (a?.params?.[k] !== undefined) expect(a.params[k], `${key} ${pp.id}: params.${k}`).toEqual(v);
    if (gm) { gm.action = pm.action; if (hasKey(pm, 'manual')) gm.manual = pm.manual; }
  }));
  expect(got, `diagnose ${key}`).toEqual(pin);
}
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
/** A text with every number replaced by # and visit(s) / walk(s) singular: the wording (incl. its provenance words)
 *  without the values (a builder may pluralise "2 meeting-room visits"). */
const shape = (s: string) => s.replace(/\d+(?:\.\d+)?/g, '#').replace(/\bvisits\b/g, 'visit').replace(/\bwalks\b/g, 'walk');
/** The numbers written in a text. */
const numbersIn = (s: string) => [...s.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
const hasNumber = (s: string, x: number) => numbersIn(s).some((y) => Math.abs(y - x) <= 1e-9);
const KINDS = ['core', 'wc', 'cafe-kitchen', 'print-aux', 'meeting', 'amenity', 'reception', 'parcel-room'];
const OTHER_KINDS = ['amenity', 'reception', 'parcel-room'];

/** The Val of an office diagnosis-only rate (see header), with a setter on a copy. */
function rateVal(lib: any, id: string): Record<string, any> {
  const office = lib.entries.find((e: any) => e.id === 'office');
  const hits: any[] = [];
  const go = (o: unknown) => { if (Array.isArray(o)) o.forEach(go); else if (isObj(o)) { if (o.id === id && !isVal(o)) hits.push(o); for (const v of Object.values(o)) go(v); } };
  go(office);
  expect(hits.length, `office entry: exactly one record with id ${id}`).toBe(1);
  const rec = hits[0];
  if (isVal(rec.per_day)) return rec.per_day;
  const vs = Object.values(rec).filter(isVal);
  expect(vs.length, `${id}: one Val`).toBe(1);
  return vs[0] as Record<string, any>;
}
function libWith(changes: Record<string, [number, number]>): any {
  const lib = structuredClone(LIBRARY as any);
  for (const [id, [from, to]] of Object.entries(changes)) {
    const v = rateVal(lib, id);
    expect(v.v, `${id}: library value before the change`).toBe(from);
    v.v = to;
  }
  return lib;
}

// ---------- the seed-1 inputs (shared by both lines) ----------
const NAMES = ['arch540-a-private-offices.json', 'arch540-b-open-benching.json', 'office-floor.json'];
const models: Record<string, DesignModel> = {};
function modelOf(f: string): DesignModel {
  const raw = fx('plans/' + f), cfg = PINS.runs[f].config, plan = loadPlan(structuredClone(raw)) as Plan;
  const sim = createSim(plan, structuredClone(cfg));
  const hd = new HeldRecorder(sim.levels, sim.max_actors, sim.config.run.duration_s!, sim.config.run.record_every_steps * sim.config.run.dt_s);
  let frames = sim.log.count;
  while (!sim.done) { sim.step(); if (sim.log.count !== frames) { frames = sim.log.count; hd.observe(sim.t, sim.actors); } }
  const rec = sim.runRecord();
  const d = computeDesign(structuredClone(raw), structuredClone(cfg), [{ record: rec, events: [...sim.events], held: hd.result() }]);
  return buildModel(plan, resolveConfig(structuredClone(cfg)), d.static, d.runs, [rec], [presentPeak(sim.snapshots)]);
}
/** The pinned outputs: single-plan per file, and the A / B pair as the app runs it. */
function outputs(library?: unknown): Record<string, Diagnosis> {
  const lib = library === undefined ? {} : { library };
  const A = models['arch540-a-private-offices.json'], B = models['arch540-b-open-benching.json'];
  const out: Record<string, Diagnosis> = {};
  for (const f of NAMES) out[f] = diagnose({ model: models[f], name: f.replace(/\.json$/, ''), ...lib } as any);
  out['ab:B-vs-A'] = diagnose({ model: B, name: 'B', other: { model: A, name: 'A' }, rows: scorecardRows(A, B), ...lib } as any);
  out['ab:A-vs-B'] = diagnose({ model: A, name: 'A', other: { model: B, name: 'B' }, rows: scorecardRows(B, A), ...lib } as any);
  return out;
}

describe('P6 programme library: diagnosis, thresholds, robustness (spec §13 P6, §11.5)', () => {
  beforeAll(() => { for (const f of NAMES) models[f] = modelOf(f); }, 1_800_000);

  it('library.office_unchanged', { timeout: 1_800_000 }, () => {
    // (a) diagnose on ARCH540 A, B and office-floor from the seed-1 runs (and the A / B pair): cards deep-equal the pins.
    const out = outputs();
    expect(Object.keys(PINS.diagnosis).sort()).toEqual(Object.keys(out).sort());
    for (const [k, d] of Object.entries(out)) checkCards(d, PINS.diagnosis[k], k);
    // The built-in library passed explicitly gives the same cards.
    const outL = outputs(LIBRARY);
    for (const [k, d] of Object.entries(outL)) checkCards(d, PINS.diagnosis[k], k);
    for (const [k, d] of Object.entries(outL)) expect(cards(d), `diagnose ${k}: LIBRARY passed = not passed`).toEqual(cards(out[k]));

    // (b) THRESHOLDS and ADD_ROOM deep-equal their pins.
    expect(enc(THRESHOLDS), 'THRESHOLDS').toEqual(PINS.thresholds);
    expect((deriveModule as any).ADD_ROOM, 'ADD_ROOM is exported from derive.ts').toBeTruthy();
    expect(enc((deriveModule as any).ADD_ROOM), 'ADD_ROOM').toEqual(PINS.add_room);

    // (c) Robustness variants selected for the ARCH540 A / B pair (ids, labels, order) and each variantConfig output;
    // residential-floor selects only the applies_to "all" variants.
    const variantsFor = (robustnessModule as any).variantsFor as (a: Plan, b: Plan, c: RunConfig) => { id: string; assumption: string; label: string }[];
    expect(typeof variantsFor, 'variantsFor is exported from ab/robustness.ts').toBe('function');
    const base = PINS.robustness.base_config, rc = resolveConfig(structuredClone(base));
    const pA = models['arch540-a-private-offices.json'].plan, pB = models['arch540-b-open-benching.json'].plan;
    const sel = variantsFor(pA, pB, rc);
    expect(sel.map((v) => ({ id: v.id, assumption: v.assumption, label: v.label })), 'ARCH540 A / B variants').toEqual(PINS.robustness.variants);
    for (const v of sel) expect(enc(robustnessModule.variantConfig(structuredClone(base), v as any)), `variantConfig ${v.id}`).toEqual(PINS.robustness.variant_configs[v.id]);
    const res = loadPlan(fx('plans/residential-floor.json')) as Plan, rcRes = resolveConfig(structuredClone(PINS.runs['residential-floor.json'].config));
    // Housing amendment 2: residential-floor selects "all" + the six residential variants, which follow today's nine in the
    // library list (§11.5 "Step-3 library changes").
    const list = (LIBRARY as any).generic.robustness as { id: string; applies_to: string }[];
    expect(list.slice(0, 9).map((v) => v.id), 'library robustness list: today\'s nine first').toEqual(PINS.robustness.variants.map((v: any) => v.id));
    const six = list.slice(9);
    expect(six.map((v) => v.applies_to), 'six residential variants after the nine').toEqual(Array(6).fill('residential'));
    expect(variantsFor(res, res, rcRes).map((v) => v.id), 'residential-floor: the applies_to "all" variants + the six residential ones').toEqual([...PINS.robustness.residential_all, ...six.map((v) => v.id)]);
  });

  it('diagnosis.trip_rates_from_library', { timeout: 1_800_000 }, () => {
    const META = PINS.meta.trip_rate_cases;
    // (a) diagnose with LIBRARY equals the pin.
    const base = outputs(LIBRARY);
    for (const k of META.outputs) checkCards(base[k], PINS.diagnosis[k], k);

    // (b) A library copy with office meeting_visits_per_day 1 → 2 and core_walks_base 2 → 3 (not in the run config).
    const lib2 = libWith({ meeting_visits_per_day: [1, 2], core_walks_base: [2, 3] });
    const changed = outputs(lib2);
    const rc = resolveConfig(structuredClone(PINS.runs['arch540-b-open-benching.json'].config));
    expect(resolveConfig(structuredClone(PINS.runs['office-floor.json'].config)).parameters, 'office-floor and ARCH540 share the trip parameters').toEqual(rc.parameters);
    const w = (lib: unknown, kind: string) => walksPerDay(tripRate(rc, kind, lib as any));
    // Hand values (meta.hand): core 2.45 → 3.45, meeting 2 → 4.
    expect([w(LIBRARY, 'core'), w(lib2, 'core'), w(LIBRARY, 'meeting'), w(lib2, 'meeting')].map((x) => Math.round(x * 1e9) / 1e9), 'walks a day (hand)').toEqual([2.45, 3.45, 2, 4]);
    const ratio: Record<string, number> = { core: w(lib2, 'core') / w(LIBRARY, 'core'), meeting: w(lib2, 'meeting') / w(LIBRARY, 'meeting') };
    const usesChanged = (p: any) => (p.kind === 'core' ? 'core' : p.id === 'amenity-meeting' ? 'meeting' : null);
    // At least one card per changed value exists in the pinned output (meta pairs).
    for (const pr of META.pairs) {
      // With the diagnosis pin retired, the meta pair is checked against today's output (same card, level and score).
      const pinCard = (retiredPin(PINS.diagnosis[pr.output]) ? cards(base[pr.output]) : PINS.diagnosis[pr.output]).problems.find((p: any) => p.id === pr.card);
      // Model-fixes amendment 5 (owner 2026-11-03): the pair's score and expected_score are copies of diagnose-pin scores and
      // are retired with them; then the pinned score is today's and the expected score is today's × the walksPerDay ratio.
      const pinScore = retiredPin(pr.score) ? pinCard?.score : pr.score;
      expect(pinCard && pinCard.level === pr.level && pinCard.score === pinScore, `${pr.output}: pinned card ${pr.card} on ${pr.level}`).toBe(true);
      const c = changed[pr.output].problems.find((p) => p.id === pr.card)!;
      expect(c, `${pr.output}: card ${pr.card} after the change`).toBeTruthy();
      const want = retiredPin(pr.expected_score) ? pinCard.score * (pr.value === 'meeting_visits_per_day' ? ratio.meeting : ratio.core) : pr.expected_score;
      expect(rel(c.score!, want), `${pr.output} ${pr.card}: score vs ${retiredPin(pr.expected_score) ? 'today × ratio' : 'hand'} ${want}`).toBeLessThanOrEqual(1e-9);
    }
    expect(new Set(META.pairs.map((p: any) => p.value)), 'a pair per changed value').toEqual(new Set(['meeting_visits_per_day', 'core_walks_base']));
    for (const k of META.outputs) {
      const before = new Map(base[k].problems.map((p) => [p.id, p])), after = new Map(changed[k].problems.map((p) => [p.id, p]));
      for (const [id, a] of after) {
        const b = before.get(id);
        if (!b) continue;
        const u = usesChanged(b);
        if (u) {
          // score × (walksPerDay′ ÷ walksPerDay), ≤ 1e-9 relative; the source text shows the new rate and the same
          // (library) provenance wording.
          expect(rel(a.score!, b.score! * ratio[u]), `${k} ${id}: score × ${ratio[u]}`).toBeLessThanOrEqual(1e-9);
          expect(shape(a.rankBasis), `${k} ${id}: rank basis wording unchanged except the numbers`).toBe(shape(b.rankBasis));
          expect(hasNumber(a.rankBasis, u === 'core' ? 3 : 2), `${k} ${id}: rank basis shows the new rate ("${a.rankBasis}")`).toBe(true);
          expect(hasNumber(a.rankBasis, u === 'core' ? 3.45 : 4),`${k} ${id}: rank basis shows the new walks a day ("${a.rankBasis}")`).toBe(true);
          expect(a.rankBasis, `${k} ${id}: a library value is not "run config"`).not.toMatch(/run config/);
        } else expect(a.score, `${k} ${id}: rate unchanged → equal score`).toBe(b.score);
      }
    }

    // (c) tripRate for every kind: the library value, or (intermediate.per_day, lunch) the resolved-config value, with the
    // library Val's provenance; "run config" shown only for an overridden value.
    for (const [n, tc] of Object.entries<any>(PINS.trip_rates)) {
      const c = resolveConfig(structuredClone(tc.config));
      for (const k of KINDS) {
        const r = tripRate(c, k, LIBRARY as any), pin = tc.rates[k];
        expect({ perDay: r.perDay, oneWay: r.oneWay, assumption: r.assumption, walks: walksPerDay(r) }, `${n} ${k}: tripRate`).toEqual({ perDay: pin.perDay, oneWay: pin.oneWay, assumption: pin.assumption, walks: pin.walks_per_day });
        if (n === 'arch540') expect(r.source, `${n} ${k}: source text (office wording verbatim)`).toBe(pin.source);
        else if (k === 'wc' || k === 'print-aux') expect(hasNumber(r.source, k === 'wc' ? 4 : 2), `${n} ${k}: source shows the run-config rate ("${r.source}")`).toBe(true);
      }
    }
    const ov = PINS.trip_rates.override, cOv = resolveConfig(structuredClone(ov.config));
    // Hand values: wc 4, print-aux 2, core 2 + 2 × 0.5 × 0.25 = 2.25, café 3.8 + 0.5 × 0.30 = 3.95.
    expect(['wc', 'print-aux', 'core', 'cafe-kitchen'].map((k) => Math.round(tripRate(cOv, k, LIBRARY as any).perDay * 1e9) / 1e9), 'override (hand)').toEqual([4, 2, 2.25, 3.95]);
    for (const k of ['wc', 'print-aux']) expect(tripRate(cOv, k, LIBRARY as any).source, `override ${k}: "run config" shown for an overridden rate`).toMatch(/run config/);
    const cA = resolveConfig(structuredClone(PINS.trip_rates.arch540.config));
    for (const k of KINDS) expect(tripRate(cA, k, LIBRARY as any).source, `arch540 ${k}: no "run config" without an override`).not.toMatch(/run config/);
    // Library values for the diagnosis-only rates (a copy with all three changed; the config cannot change them).
    const lib3 = libWith({ meeting_visits_per_day: [1, 2], core_walks_base: [2, 3], other_visits_per_day: [1, 3] });
    const vMeet = rateVal(lib3, 'meeting_visits_per_day'), vOther = rateVal(lib3, 'other_visits_per_day');
    for (const c of [cA, cOv]) {
      const L = c.parameters.lunch;
      expect(tripRate(c, 'meeting', lib3).perDay, 'meeting: library value').toBe(2);
      expect(Math.abs(tripRate(c, 'core', lib3).perDay - (3 + 2 * L.p * (L.location.out ?? 0))), 'core: library base + lunch out').toBeLessThanOrEqual(1e-12);
      for (const k of OTHER_KINDS) expect(tripRate(c, k, lib3).perDay, `${k}: library other_visits_per_day`).toBe(3);
      for (const k of ['wc', 'print-aux', 'cafe-kitchen']) expect(tripRate(c, k, lib3).perDay, `${k}: resolved-config value, not the library`).toBe(tripRate(c, k, LIBRARY as any).perDay);
      expect(tripRate(c, 'meeting', lib3).assumption, 'meeting: provenance from the library Val').toBe(vMeet.prov === 'assumption');
      for (const k of OTHER_KINDS) expect(tripRate(c, k, lib3).assumption, `${k}: provenance from the library Val`).toBe(vOther.prov === 'assumption');
      if (vMeet.prov === 'assumption') expect(tripRate(c, 'meeting', lib3).source).toMatch(/assumption/);
    }
  });
});
