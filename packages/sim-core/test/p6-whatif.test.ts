// P6 what-if gate (spec §13 P6 "Elements and what-if", owner 2026-10-20, elements; contract §11.2 variants, tiers, sample
// store; §11.1; §5 determinism; tolerances §12 "Tier-1 identity: byte-identical"; API §6).
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/whatif/*`.
//
// API assumed (spec §6 names; shapes as read here):
//   applyVariant(base: Plan, variant: Variant): Plan | LoaderError[]
//     Variant = { variant_version: '1.0', id, name?, base: { plan_id, plan_hash }, edits: Edit[] } (§11.2 variant file)
//     refuses base.plan_hash ≠ plan.hash of `base` (E_VARIANT_BASE) and an unknown id (E_VARIANT_ID); does not mutate `base`
//   classifyVariant(base: Plan, applied: Plan): { tier: 0|1|2|3, sim_tier: 0|1|2, reasons: string[] }
//     each reason names the changed element id (and, for a changed field, the field name) as plain text
//   walkHash(plan: Plan): string
//   plan.hash = hashOf(loaded plan) (sim.ts; = runRecord().plan.hash, checked below)
//   encodeSampleStore(ticks: { t_s: number; samples: GazeSample[] }[], events: EventRecord[], header: StoreHeader): Uint8Array
//   decodeSampleStore(buf: Uint8Array): { header: StoreHeader; ticks: { t_s; samples: GazeSample[] }[]; events: EventRecord[] }
//     StoreHeader = { store_version: '1.0', run_id, plan_hash, walk_hash, config_hash, seed, build_hash, sample_s, roles }
//     (the decoded header holds at least these fields; the store may add e.g. a level-id table)
//   Re-gaze = createGaze(variant plan, config), fed the decoded store's events (in store order), then its ticks in order.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyVariant, canonicalJson, classifyVariant, createGaze, createSim, decodeSampleStore, encodeGaze, encodeSampleStore, gazeSamples,
  hashOf, loadPlan, resolveConfig, walkHash,
  type EventRecord, type GazeOutput, type GazeSample, type LoaderError, type PartialRunConfig, type Plan, type Sim,
} from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}

type Expect = { tier?: 0 | 1 | 2 | 3; sim_tier?: 0 | 1 | 2; changed?: string[]; fields?: string[]; gaze_changes?: boolean; log_changes?: boolean; error?: string };
type List = { name: string; why: string; edits: any[]; base_plan_hash?: string; expect: Expect };
const LISTS: { base: string; lists: List[] } = fx('whatif/edit-lists.json');
const BASE_RAW = fx(LISTS.base);
const BASE = load(structuredClone(BASE_RAW));
const BASE_CANON = canonicalJson(BASE);
const BASE_HASH = hashOf(BASE);
const variantOf = (l: List) => ({
  variant_version: '1.0', id: l.name, name: l.why, base: { plan_id: BASE.id, plan_hash: l.base_plan_hash ?? BASE_HASH }, edits: structuredClone(l.edits),
});
function applied(l: List): Plan {
  const r = applyVariant(BASE, variantOf(l));
  if (Array.isArray(r)) throw new Error(`${l.name}: applyVariant refused: ${(r as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return r;
}
const byName = (n: string) => LISTS.lists.find((l) => l.name === n)!;
/** The id appears in the text as a whole token (ids contain '-', so '-' counts as part of a token). */
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const names = (text: string, id: string) => new RegExp('(^|[^A-Za-z0-9_-])' + escapeRe(id) + '($|[^A-Za-z0-9_-])').test(text);

// ---------- office-floor-furnished, seed 1, 1 h (the p6-gaze office hour: 09:00–10:00, k_meas 1, meta.p3.k_user) ----------
const officeConfig = (gaze?: Record<string, unknown>): PartialRunConfig => ({
  preset: 'office',
  run: { seed: 1, dt_s: 0.1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 10 * 3600 } },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: BASE_RAW.meta.p3.k_user },
  ...(gaze ? { gaze } : {}),
});
const GAZE = { enabled: true };
type Tick = { t_s: number; samples: GazeSample[] };
interface Run { sim: Sim; ticks: Tick[]; consumed: EventRecord[]; out: GazeOutput }
/** Full run with the gaze pass observing at every frame tick (events fed as they appear, then the tick's samples). */
function gazedRun(plan: Plan): Run {
  const sim = createSim(plan, officeConfig(GAZE));
  const gaze = createGaze(plan, sim.config);
  const ticks: Tick[] = [], consumed: EventRecord[] = [];
  let seen = 0, frames = sim.log.count;
  while (!sim.done) {
    sim.step();
    for (; seen < sim.events.length; seen++) {
      const e = sim.events[seen];
      gaze.event(e);
      if (e.kind === 'door_crossing' || e.kind === 'queue') consumed.push(structuredClone(e)); // what the pass consumes (§11.2)
    }
    if (sim.log.count === frames) continue;
    frames = sim.log.count;
    const samples = gazeSamples(sim);
    gaze.observe(sim.t, samples);
    ticks.push({ t_s: sim.t, samples: structuredClone(samples) });
  }
  return { sim, ticks, consumed, out: gaze.result() };
}
function plainRun(plan: Plan): Sim {
  const sim = createSim(plan, officeConfig());
  while (!sim.done) sim.step();
  return sim;
}
const frameBytes = (s: Sim) => Buffer.from(s.log.bytes());
const eventBytes = (s: Sim) => Buffer.from(JSON.stringify(s.events));
let baseCache: Run | undefined;
const baseRun = () => (baseCache ??= gazedRun(BASE));

/** Field-by-field equality with Object.is on numbers (bit-equal up to NaN payloads; −0 ≠ 0), over the union of keys. */
function bitEqual(a: unknown, b: unknown, path: string, out: string[]) {
  if (out.length > 5) return;
  if (typeof a === 'number' || typeof b === 'number') { if (!Object.is(a, b)) out.push(`${path}: ${String(a)} vs ${String(b)}`); return; }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) { out.push(`${path}: array ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`); return; }
    a.forEach((x, i) => bitEqual(x, b[i], `${path}[${i}]`, out));
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) bitEqual((a as any)[k], (b as any)[k], `${path}.${k}`, out);
    return;
  }
  if (a !== b) out.push(`${path}: ${String(a)} vs ${String(b)}`);
}

describe('P6 what-if (spec §13 P6 Elements and what-if)', () => {
  it('whatif.tier_classification', { timeout: 300_000 }, () => {
    // The base is office-floor with elements: every array but obstacles equals office-floor's (fixture).
    const office = fx('plans/office-floor.json');
    expect(office.obstacles).toEqual([]);
    for (const k of ['levels', 'rooms', 'zones', 'targets', 'doors', 'entrances', 'service_points', 'vertical_links']) expect(BASE_RAW[k], `base ${k} = office-floor ${k}`).toEqual(office[k]);
    expect(BASE_RAW.meta.p3.k_user).toEqual(office.meta.p3.k_user);
    // plan.hash as the run record states it.
    expect(createSim(BASE, officeConfig()).runRecord().plan.hash).toBe(BASE_HASH);

    // The §13 minimum set is in the fixture with the line's tiers, and each list edits the kind of element it names.
    const required: [string, Expect][] = [
      ['height-blocking', { tier: 1 }], ['solid-to-glazed', { tier: 1 }], ['add-passable-raised-screen', { tier: 1 }], ['move-passable', { tier: 1 }],
      ['name-only', { tier: 1 }], ['add-then-remove', { tier: 0 }], ['move-blocking', { tier: 2 }], ['blocks-to-passable', { tier: 2 }],
      ['add-blocking-couch', { tier: 2 }], ['add-seat', { tier: 3 }], ['wrong-base-hash', { error: 'E_VARIANT_BASE' }],
    ];
    for (const [n, e] of required) expect(byName(n)?.expect, `fixture list ${n}`).toMatchObject(e);
    const raw = (id: string) => BASE_RAW.obstacles.find((o: any) => o.id === id);
    const blocks = (o: any) => (o.walk ?? 'blocks') === 'blocks';
    expect(blocks(raw(byName('height-blocking').edits[0].id))).toBe(true);
    expect(Object.keys(byName('height-blocking').edits[0].set)).toEqual(['height_m']);
    expect(raw(byName('solid-to-glazed').edits[0].id).see_through ?? 'solid').toBe('solid');
    expect(byName('add-passable-raised-screen').edits[0].element).toMatchObject({ walk: 'passable' });
    expect(byName('add-passable-raised-screen').edits[0].element.bottom_m).toBeGreaterThan(0);
    expect(blocks(raw(byName('move-passable').edits[0].id))).toBe(false);
    expect(Object.keys(byName('name-only').edits[0].set)).toEqual(['name']);
    expect(blocks(raw(byName('move-blocking').edits[0].id))).toBe(true);
    expect(blocks(raw(byName('blocks-to-passable').edits[0].id))).toBe(true);
    expect(blocks(byName('add-blocking-couch').edits[0].element)).toBe(true);
    expect(byName('add-seat').edits[0].element).toMatchObject({ use: 'seat' });

    for (const l of LISTS.lists) {
      const ex = l.expect;
      if (ex.error) {
        const r = applyVariant(BASE, variantOf(l));
        expect(Array.isArray(r), `${l.name}: refused`).toBe(true);
        expect((r as LoaderError[]).map((e) => e.code), `${l.name}: error code`).toContain(ex.error);
        continue;
      }
      const v = applied(l);
      const c = classifyVariant(BASE, v);
      expect([c.tier, c.sim_tier], `${l.name}: [tier, sim_tier] (reasons: ${c.reasons.join(' | ')})`).toEqual([ex.tier, ex.sim_tier]);
      // The tier rule on the applied plan (§11.2): plan.hash equal ⇔ sim_tier 0; walkHash equal ⇔ sim_tier ≤ 1.
      expect(hashOf(v) === BASE_HASH, `${l.name}: plan.hash equal`).toBe(ex.sim_tier === 0);
      expect(walkHash(v) === walkHash(BASE), `${l.name}: walkHash equal`).toBe(ex.sim_tier! <= 1);
      // Changed ids: reasons name exactly the expected ones among every id in base, variant and edits.
      const ids = new Set<string>([...BASE.obstacles.map((o) => o.id), ...v.obstacles.map((o) => o.id)]);
      for (const e of l.edits) ids.add(e.id ?? e.element.id);
      for (const id of ids) {
        const said = c.reasons.some((r) => names(r, id));
        expect(said, `${l.name}: reasons name ${id}: [${c.reasons.join(' | ')}]`).toBe(ex.changed!.includes(id));
      }
      if (ex.changed!.length) expect(c.reasons.length, `${l.name}: reasons`).toBeGreaterThan(0);
      for (const f of ex.fields ?? []) expect(c.reasons.some((r) => names(r, ex.changed![0]) && r.includes(f)), `${l.name}: a reason names ${ex.changed![0]} and field ${f}: [${c.reasons.join(' | ')}]`).toBe(true);
    }
    // applyVariant never modifies the base.
    expect(canonicalJson(BASE)).toBe(BASE_CANON);
  });

  it('whatif.tier1_run_identical', { timeout: 900_000 }, () => {
    // Every tier-1 list (and, stronger, every list whose sim_tier is 1, e.g. tier 3 handled as its sim_tier 1 in v1):
    // full run of the applied plan, seed 1, 1 h ⇒ frames + events byte-equal the base run.
    const base = plainRun(BASE);
    expect(base.log.count).toBeGreaterThan(7000);
    expect(base.events.length).toBeGreaterThan(100);
    const lists = LISTS.lists.filter((l) => l.expect.sim_tier === 1);
    expect(lists.filter((l) => l.expect.tier === 1).length).toBeGreaterThanOrEqual(5);
    for (const l of lists) {
      const s = plainRun(applied(l));
      expect(s.log.count, l.name).toBe(base.log.count);
      expect(Buffer.compare(frameBytes(s), frameBytes(base)), `${l.name}: frames vs base`).toBe(0);
      expect(Buffer.compare(eventBytes(s), eventBytes(base)), `${l.name}: events vs base`).toBe(0);
    }
    // Not vacuous: a movement (tier-2) edit of the same base does change the log.
    for (const l of LISTS.lists.filter((x) => x.expect.log_changes)) {
      const s = plainRun(applied(l));
      expect(Buffer.compare(frameBytes(s), frameBytes(base)) !== 0 || Buffer.compare(eventBytes(s), eventBytes(base)) !== 0, `${l.name}: a tier-2 edit changes the run`).toBe(true);
    }
  });

  it('whatif.tier1_regaze_equals_fresh', { timeout: 900_000 }, () => {
    const b = baseRun();
    const rr = b.sim.runRecord();
    expect(b.ticks.length).toBeGreaterThan(7000);
    expect(b.consumed.some((e) => e.kind === 'door_crossing')).toBe(true);
    const header = {
      store_version: '1.0', run_id: rr.run_id, plan_hash: rr.plan.hash, walk_hash: walkHash(BASE), config_hash: rr.config.hash,
      seed: rr.seed, build_hash: rr.build_hash, sample_s: 0.5, roles: ['occupant', 'visitor', 'staff'],
    };
    const store = encodeSampleStore(b.ticks, b.consumed, header);
    expect(store.length).toBeGreaterThan(0);
    // Snapshots of the base run and its store, compared after every re-gaze.
    const before = { frames: frameBytes(b.sim), events: eventBytes(b.sim), record: JSON.stringify(rr), store: Buffer.from(store) };

    // decode(encode(store)) returns the per-tick gazeSamples lists bit-equal (full precision, not the Float32 frames),
    // and the consumed records.
    const dec = decodeSampleStore(store);
    expect(dec.header).toMatchObject(header);
    expect(dec.ticks.length).toBe(b.ticks.length);
    const diffs: string[] = [];
    bitEqual(dec.ticks, b.ticks, 'ticks', diffs);
    expect(diffs, 'decoded ticks vs gazeSamples lists').toEqual([]);
    const ediffs: string[] = [];
    bitEqual(dec.events, b.consumed, 'events', ediffs);
    expect(ediffs, 'decoded events').toEqual([]);
    // Full precision: some sample coordinate is not a Float32 value (so the store is not written from the frames).
    expect(b.ticks.some((t) => t.samples.some((s) => s.lead_xy && Math.fround(s.lead_xy[0]) !== s.lead_xy[0])), 'samples carry Float64 values').toBe(true);

    const regaze = (v: Plan, buf: Uint8Array): Buffer => {
      const d = decodeSampleStore(buf);
      const g = createGaze(v, resolveConfig(officeConfig(GAZE)));
      for (const e of d.events) g.event(e);
      for (const t of d.ticks) g.observe(t.t_s, t.samples);
      return Buffer.from(encodeGaze(g.result()));
    };
    const tier1 = LISTS.lists.filter((l) => l.expect.tier === 1);
    expect(tier1.length).toBeGreaterThanOrEqual(5);
    let changed = 0;
    for (const l of tier1) {
      const v = applied(l);
      // Fresh: gaze observed alongside a fresh run of the variant plan (its walks are the base's, by the line above).
      const f = gazedRun(v);
      expect(Buffer.compare(frameBytes(f.sim), before.frames), `${l.name}: fresh variant run = base run`).toBe(0);
      const fresh = Buffer.from(encodeGaze(f.out));
      const re = regaze(v, store);
      expect(re.length).toBeGreaterThan(0);
      expect(Buffer.compare(re, fresh), `${l.name}: re-gaze on the base store ≡ gaze alongside a fresh run`).toBe(0);
      // Same base + variant twice ⇒ equal bytes.
      expect(Buffer.compare(regaze(v, store), re), `${l.name}: re-gaze twice`).toBe(0);
      // The re-gaze used the variant plan: where the edit changes sight, the bytes differ from the base's gaze.
      const baseSameHash = Buffer.from(encodeGaze({ ...b.out, run: { ...b.out.run, plan_hash: hashOf(v) } }));
      if (l.expect.gaze_changes) {
        expect(Buffer.compare(re, baseSameHash), `${l.name}: the edit changes G or E`).not.toBe(0);
        changed++;
      }
    }
    expect(changed).toBeGreaterThanOrEqual(3);
    // The base run's log, run record and store are never modified.
    expect(Buffer.compare(frameBytes(b.sim), before.frames), 'base frames unchanged').toBe(0);
    expect(Buffer.compare(eventBytes(b.sim), before.events), 'base events unchanged').toBe(0);
    expect(JSON.stringify(b.sim.runRecord()), 'base run record unchanged').toBe(before.record);
    expect(Buffer.compare(Buffer.from(store), before.store), 'store bytes unchanged').toBe(0);
  });
});
