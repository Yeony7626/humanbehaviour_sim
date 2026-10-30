// P6 housing gate (R14 step 3), UI side (owner 2026-10-22, D1–D10, step 3; spec §13 P6 "Housing (R14 step 3)", §11.2
// "Generic placement rules", §11.5 "Step-3 library changes", §11.5.1; tolerances §12). Lines here: housing.office_unchanged
// (ui part: diagnose pins with the manual-move exception, no `manual` key, ADD_ROOM, THRESHOLDS, the ARCH540 A / B robustness
// selection; the sim-core part is packages/sim-core/test/p6-housing.test.ts under the same name, and the line passes only
// when both pass) and diagnosis.generic_problems_worded_by_programme.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/housing/*`.
//
// API assumed (gate author's readings, recorded in the report):
//   diagnose / buildModel / computeDesign / HeldRecorder pipeline as packages/ui/test/p6-library-diagnosis.test.ts
//     (pins.json meta.diagnosis), for residential-typical with its default residential config (seed 1, 07:00–19:00).
//   LIBRARY residential entry: judge.problems = the §11.5.1 problem types it lists (strings, or objects with `type` / `id`);
//     judge.moves = { id, problem_kind, text, template? }[] with problem_kind a problem type or one of its card kinds.
//   A card's problem type: its `kind` is the type or one of the type's "today's kinds" (§11.5.1 table).
//   "No verdict" on an encounter card: score null (not quantified), code false and no benchmark (bench []).
//   MoveAction forms (§11.2): element · plan-edit {template, params} · new-plan · suggest-layouts {space}.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LIBRARY, createSim, loadPlan, resolveConfig, HeldRecorder, type Plan, type RunConfig } from '@behavior-sim/sim-core';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel, presentPeak, type DesignModel } from '../src/app/design/model';
import { scorecardRows } from '../src/ab/scorecard';
import { THRESHOLDS } from '../src/app/design/thresholds';
import * as robustnessModule from '../src/ab/robustness';
import * as deriveModule from '../src/app/diagnosis/derive';
import { diagnose, type Diagnosis } from '../src/app/diagnosis/derive';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const PINS = fx('programmes/pins.json');
const HPINS = fx('housing/pins.json');
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const hasKey = (o: unknown, k: string) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
const skipPin = (v: unknown) => isObj(v) && ('retired_pending_repin' in v || 'pending_housing_build' in v);
const enc = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isFinite(x) ? { $nonfinite: String(x) } : x)));
const CARD = ['id', 'kind', 'findings', 'title', 'tag', 'short', 'where', 'why', 'people', 'perPerson_s', 'score', 'code', 'rankBasis', 'bench', 'moves', 'seeds', 'level', 'pin', 'rooms', 'desks', 'rowKeys', 'rank'] as const;
const cards = (d: Diagnosis) => enc({ capacity: d.capacity, works: d.works, seeds: d.seeds, simulated: d.simulated, problems: d.problems.map((p: any) => Object.fromEntries(CARD.map((k) => [k, p[k]]))) });

/** The pinned cards with the `manual`-move exception (as amended p6-library-diagnosis.test.ts). */
function checkCards(d: Diagnosis, pin: any, key: string) {
  for (const p of d.problems as any[]) for (const mv of p.moves ?? []) expect(hasKey(mv, 'manual'), `diagnose ${key} ${p.id}: "${mv.title}" has no manual key (retired)`).toBe(false);
  if (skipPin(pin)) return;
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
    // Owner 2026-10-29 amendment 4: the split move's rooms list is pinned to ["L02-conf-n"] in fixtures/housing/pins.json
    // (§11.2 split row: rank by capacity, no minimum filter; ties: the lower index in `rooms`, row 229 (3)).
    expect(m.rooms, `${key} ${pp.id}: "${pm.title}" params.room`).toContain(a?.params?.room);
    for (const [k, v] of Object.entries<any>(m.params ?? {})) if (a?.params?.[k] !== undefined) expect(a.params[k], `${key} ${pp.id}: params.${k}`).toEqual(v);
    if (gm) { gm.action = pm.action; gm.manual = pm.manual; }
  }));
  expect(got, `diagnose ${key}`).toEqual(pin);
}

// ---------- the app pipeline in Node (pins.json meta.diagnosis) ----------
function modelOf(raw: any, cfg: any): { plan: Plan; model: DesignModel } {
  const plan = loadPlan(structuredClone(raw)) as Plan;
  if (Array.isArray(plan)) throw new Error(`loader rejected: ${(plan as any[]).map((e) => e.code).join(', ')}`);
  const sim = createSim(plan, structuredClone(cfg));
  const hd = new HeldRecorder(sim.levels, sim.max_actors, sim.config.run.duration_s!, sim.config.run.record_every_steps * sim.config.run.dt_s);
  let frames = sim.log.count;
  while (!sim.done) { sim.step(); if (sim.log.count !== frames) { frames = sim.log.count; hd.observe(sim.t, sim.actors); } }
  const rec = sim.runRecord();
  const d = computeDesign(structuredClone(raw), structuredClone(cfg), [{ record: rec, events: [...sim.events], held: hd.result() }]);
  return { plan, model: buildModel(plan, resolveConfig(structuredClone(cfg)), d.static, d.runs, [rec], [presentPeak(sim.snapshots)]) };
}
const NAMES = ['arch540-a-private-offices.json', 'arch540-b-open-benching.json', 'office-floor.json'];
const office: Record<string, DesignModel> = {};

/** §11.5.1: problem type -> today's card kinds. */
const TYPES: Record<string, string[]> = {
  overfull: ['cafe', 'rooms'], far: ['amenity', 'core'], 'through-dwell': ['through-dwell'], exposed: ['exposed'],
  pinch: ['held', 'queue'], egress: ['egress'], 'vertical-wait': ['vertical-wait'], encounter: ['encounter'],
};
const typeOf = (kind: string) => Object.keys(TYPES).find((t) => t === kind || TYPES[t].includes(kind));
const FORMS = ['element', 'plan-edit', 'new-plan', 'suggest-layouts'];
/** A library move text as a pattern: ‹…› / {…} placeholders and numbers match anything. */
const pattern = (text: string) => new RegExp('^' + text.split(/‹[^›]*›|\{[^}]*\}|\d+(?:\.\d+)?/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?') + '$');
const TABOO = /\b(race|races|racial|ethnic\w*|ethnicit\w*|cultur\w*)\b/i;
function keysDeep(o: unknown, out: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach((x) => keysDeep(x, out));
  else if (isObj(o)) for (const [k, v] of Object.entries(o)) { out.push(k); keysDeep(v, out); }
  return out;
}

describe('P6 housing: diagnosis (spec §13 P6 "Housing (R14 step 3)")', () => {
  beforeAll(() => { for (const f of NAMES) office[f] = modelOf(fx('plans/' + f), PINS.runs[f].config).model; }, 1_800_000);

  it('housing.office_unchanged', { timeout: 1_800_000 }, () => {
    // diagnose on ARCH540 A / B and office-floor (and the A / B pair as the app runs it) deep-equals its pin in every field,
    // except moves[].action / manual of the moves that were manual (equal to fixtures/housing/pins.json manual_moves);
    // no card has a manual key.
    const A = office['arch540-a-private-offices.json'], B = office['arch540-b-open-benching.json'];
    const out: Record<string, Diagnosis> = {};
    for (const f of NAMES) out[f] = diagnose({ model: office[f], name: f.replace(/\.json$/, '') } as any);
    out['ab:B-vs-A'] = diagnose({ model: B, name: 'B', other: { model: A, name: 'A' }, rows: scorecardRows(A, B) } as any);
    out['ab:A-vs-B'] = diagnose({ model: A, name: 'A', other: { model: B, name: 'B' }, rows: scorecardRows(B, A) } as any);
    expect(Object.keys(PINS.diagnosis).sort()).toEqual(Object.keys(out).sort());
    for (const [k, d] of Object.entries(out)) checkCards(d, PINS.diagnosis[k], k);
    // ADD_ROOM, THRESHOLDS and the ARCH540 A / B robustness selection (the nine, in order) equal their pins.
    expect(enc(THRESHOLDS), 'THRESHOLDS').toEqual(PINS.thresholds);
    expect(enc((deriveModule as any).ADD_ROOM), 'ADD_ROOM').toEqual(PINS.add_room);
    const variantsFor = (robustnessModule as any).variantsFor as (a: Plan, b: Plan, c: RunConfig) => { id: string; assumption: string; label: string }[];
    expect(typeof variantsFor, 'variantsFor is exported from ab/robustness.ts').toBe('function');
    const rc = resolveConfig(structuredClone(PINS.robustness.base_config));
    const sel = variantsFor(A.plan, B.plan, rc);
    expect(sel.map((v) => ({ id: v.id, assumption: v.assumption, label: v.label })), 'ARCH540 A / B: the nine variants, in order').toEqual(PINS.robustness.variants);
    for (const v of sel) expect(enc(robustnessModule.variantConfig(structuredClone(PINS.robustness.base_config), v as any)), `variantConfig ${v.id}`).toEqual(PINS.robustness.variant_configs[v.id]);
  });

  it('diagnosis.generic_problems_worded_by_programme', { timeout: 1_800_000 }, () => {
    // residential-typical, seed 1, default residential config (07:00–19:00).
    const RT = fx('housing/residential-typical.json');
    const cfg = { preset: 'residential', run: { seed: 1, dt_s: 0.1, walk_cell_m: 0.5, record_every_steps: 5 } };
    const { plan, model } = modelOf(RT, cfg);
    const d = diagnose({ model, name: 'residential-typical' } as any);
    const lib = LIBRARY as any, res = lib.entries.find((e: any) => e.id === 'residential');
    const types = (res.judge?.problems ?? []).map((p: any) => (typeof p === 'string' ? p : p.type ?? p.id));
    expect([...types].sort(), 'residential judge.problems: the eight §11.5.1 types').toEqual(Object.keys(TYPES).sort());
    const moves: any[] = res.judge?.moves ?? [];
    const movesOf = (t: string) => moves.filter((m) => m.problem_kind === t || TYPES[t].includes(m.problem_kind));
    // Each residential problem type yields >= 1 card with its library move texts and template.
    for (const t of types) {
      const cs = d.problems.filter((p: any) => typeOf(p.kind) === t);
      expect(cs.length, `type ${t}: at least one card (trigger: ${RT.meta.diagnosis_triggers[t]})`).toBeGreaterThan(0);
      for (const c of cs as any[]) for (const mv of c.moves) {
        const lm = movesOf(t);
        expect(lm.some((m) => pattern(m.text).test(mv.title)), `${c.id}: move "${mv.title}" is a library move text of ${t} (${lm.map((m) => m.text).join(' | ')})`).toBe(true);
        if (mv.action?.kind === 'plan-edit') expect(lm.map((m) => m.template).filter(Boolean), `${c.id}: "${mv.title}" template`).toContain(mv.action.template);
      }
      if (t === 'encounter') for (const c of cs as any[]) {
        // encounter cards carry no verdict (descriptive; no residential benchmark).
        expect([c.score, c.code, c.bench], `${c.id}: no verdict (score null, code false, no benchmark)`).toEqual([null, false, []]);
        expect(c.moves, `${c.id}: no move ("none")`).toEqual([]);
      }
    }
    // No residential card text says "desk", "desks" or "working day"; none names race, ethnicity or culture.
    for (const c of d.problems as any[]) {
      const texts = [c.title, c.tag, c.short, c.where, c.why, c.rankBasis, ...(c.bench ?? []), ...c.moves.flatMap((m: any) => [m.title, m.effect])].filter((x) => typeof x === 'string');
      for (const s of texts) {
        expect(/\bdesks?\b/i.test(s) || /working day/i.test(s), `${c.id}: "${s}" names desks / working day`).toBe(false);
        expect(TABOO.test(s), `${c.id}: "${s}" names race, ethnicity or culture`).toBe(false);
      }
      // Every move's action is one of the four §11.2 forms; no move carries manual.
      for (const mv of c.moves) {
        expect(hasKey(mv, 'manual'), `${c.id}: "${mv.title}" has no manual key`).toBe(false);
        expect(FORMS, `${c.id}: "${mv.title}" action form`).toContain(mv.action?.kind);
      }
    }
    for (const w of [...d.works.flatMap((x) => [x.head, x.detail]), d.capacity.noun]) {
      expect(/\bdesks?\b/i.test(w) || /working day/i.test(w), `works / capacity "${w}" names desks / working day`).toBe(false);
      expect(TABOO.test(w), `works / capacity "${w}" names race, ethnicity or culture`).toBe(false);
    }
    // No person attribute names race, ethnicity or culture: the generated actors' fields and the residential config block.
    const sim = createSim(plan, structuredClone(cfg) as any);
    const attrs = new Set(keysDeep(sim.actors.map((a: any) => a.script)));
    for (const k of attrs) expect(TABOO.test(k), `actor attribute "${k}"`).toBe(false);
    for (const k of keysDeep((sim.config as any).residential)) expect(TABOO.test(k), `residential config key "${k}"`).toBe(false);
  });
});
