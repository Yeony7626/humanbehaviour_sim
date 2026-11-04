// P6 gate, "Programme library" (owner 2026-10-22, D1–D10, step 2; spec §13 P6, §1.3 rules 9 and 14, §1.4, §2, §2.3,
// §2.6, §11, §11.5; tolerances §12). Lines here: library.office_unchanged (sim-core part), library.schema_valid,
// library.provenance_on_every_value. The ui part of library.office_unchanged (diagnose, THRESHOLDS, robustness variants,
// ADD_ROOM) and diagnosis.trip_rates_from_library are packages/ui/test/p6-library-diagnosis.test.ts; the synonym lines are
// p6-synonyms.test.ts. library.office_unchanged passes only when BOTH of its tests (same name, two packages) pass.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/programmes/*`.
//
// Housing amendments (owner 2026-10-27, "Approve the seven housing gate amendments"; spec §13 "Housing (R14 step 3)",
// "Gate-author amendments due with this block" 1, 2 and 4; test agent, gate-author):
//   1. residential-floor's frames + events pin is kept and re-pointed to the legacy-equivalent config (fixtures/housing/
//      legacy-equivalent.json: `residential.start_at_home: false`, every residential rate 0); its plan.hash / walkHash stay.
//   2. residential and mixed-use resolveConfig / configHash re-pinned: the resolved config without its `residential` block
//      still deep-equals the step-2 pin; the block and the config hash are "pending housing build" (recorded after the build
//      by a later gate-author amendment; a pending value is skipped, every other value is checked). The "non-legacy values
//      x 2" clause runs on the six office runs only.
//   4. library.schema_valid: 22 tags; `who_may_enter` non-null and schema-checked; L_READ_BY restated (a non-legacy record of
//      an active entry may be read by sim / config / loader; a skeleton entry's may not).
//
// API assumed (spec §6 names; shapes as read here, recorded in the gate-author report):
//   LIBRARY: ProgrammeLibrary (§11.5 shape: library_version, sources [{id, cite, read?}], entries [{id, name, status, who,
//     what_where: {spaces}, when: {activities}, who_may_enter, judge, decision_points?}], presets, generic).
//   validateLibrary(lib): LibraryError[] with LibraryError = { code: string, ... }.
//   resolveConfig(partial, lib?) · loadPlan(json, lib?) — optional last argument, default LIBRARY.
//   A "record" (§11.5) = an object carrying a `read_by` array; `legacy: true` marks a legacy record. A `Val` = an object
//   with a `v` key. Numbers allowed outside a Val's `v`: identifier keys `legacy_index` and `id` only (A).
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  LIBRARY, validateLibrary, PURPOSES, PURPOSE_LABEL, purposeOfTag, loadPlan, hashOf, walkHash, resolveConfig, configHash,
  createSim, canonicalJson, type LoaderError, type Plan, type Sim,
} from '../src/index';

// ---------- fixtures ----------
const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
/** Pins decode: {"$nonfinite": "Infinity"} → Infinity (JSON cannot hold non-finite numbers). */
const dec = (v: unknown) => JSON.parse(JSON.stringify(v), (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && typeof x.$nonfinite === 'string' ? Number(x.$nonfinite) : x));
const PINS = fx('programmes/pins.json');
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const runAll = (s: Sim) => { while (!s.done) s.step(); return s; };
const LIB = () => LIBRARY as any;

/** Pins retired pending re-pin: a marked value is skipped, every other value is still checked; a later gate-author amendment
 * re-pins it on the head that passes gate-run. First used for the vertical correction (owner 2026-10-24, correction to ca51906,
 * re-pinned in f97eb00); now the model fixes (owner 2026-11-03; spec §13 P6 "Model fixes", gate-author amendment 1). */
const RETIRED_REASON = 'model fixes (owner 2026-11-03)';
const retiredPin = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || !('retired_pending_repin' in v)) return false;
  expect((v as any).retired_pending_repin, 'retired pin reason').toBe(RETIRED_REASON);
  return true;
};
/** Pins pending the housing build (spec §13 "Housing (R14 step 3)" amendment 2): skipped until a later gate-author amendment
 * records them on the housing build; `was` keeps the step-2 value for that amendment's old / new table. */
const PENDING_REASON = 'R14 step 3 housing build';
const pendingPin = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || !('pending_housing_build' in v)) return false;
  expect((v as any).pending_housing_build, 'pending pin reason').toBe(PENDING_REASON);
  return true;
};
const checkPin = (actual: unknown, pin: unknown, msg: string) => { if (!retiredPin(pin) && !pendingPin(pin)) expect(actual, msg).toEqual(pin); };

/** Legacy-equivalent config (spec §2.3; amendment 1): the run config plus `residential.start_at_home: false` and every
 * residential rate (`rate_keys` of fixtures/housing/legacy-equivalent.json) set to 0 at the path where the resolved config
 * holds it. Before the housing build the resolved config has no `residential` block, so only start_at_home is added (inert).
 * The byte pin itself proves that the setting is legacy-equivalent. */
const LE = fx('housing/legacy-equivalent.json');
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
const LEGACY_EQUIVALENT = new Set<string>(LE.runs);
const omitResidential = (rc: any) => { const { residential: _r, ...rest } = rc; return rest; };
const omitConfigHash = (rec: any) => { const r = structuredClone(rec); if (r.config) delete r.config.hash; return r; };

const TAGS = ['lobby', 'reception', 'open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'print-aux', 'wc', 'corridor', 'stair', 'elevator-lobby', 'parcel-room', 'amenity', 'unit', 'retail', 'parkade-lobby', 'loading', 'other'];
/** Step 3 (spec §1.4, §11.5 "Step-3 library changes"): the four new residential tags; 22 tags in all (amendment 4). */
const NEW_TAGS = ['laundry', 'garbage-room', 'bike-room', 'storage'];
const TAGS22 = [...TAGS, ...NEW_TAGS];
const GROUPS = ['public', 'occupant', 'invited', 'staff', 'resident', 'visitor', 'courier'];
/** §11.5 "what_where": each §1.4 tag is owned by exactly this entry. */
const OWNER: Record<string, string> = {
  'open-plan': 'office', cellular: 'office', meeting: 'office', 'cafe-kitchen': 'office', 'print-aux': 'office', wc: 'office', reception: 'office',
  unit: 'residential', 'parcel-room': 'residential', amenity: 'residential',
  laundry: 'residential', 'garbage-room': 'residential', 'bike-room': 'residential', storage: 'residential',
  retail: 'retail-food',
  lobby: 'shared', 'elevator-lobby': 'shared', corridor: 'shared', stair: 'shared', 'parkade-lobby': 'shared', other: 'shared',
  loading: 'service',
};
const ENTRY_ORDER = ['office', 'residential', 'retail-food', 'shared', 'service'];
const RUNS = ['office-floor.json', 'office-floor-cafe-moved.json', 'typical-floor-no-entrance.json', 'typical-floor-single.json', 'arch540-a-private-offices.json', 'arch540-b-open-benching.json', 'residential-floor.json'];
const RECORD_DROP = ['run_id', 'started_at', 'finished_at', 'build_hash', 'engine'];
/** Amendment 2: the "non-legacy values x 2" clause runs on the six office runs only. */
const OFFICE_RUNS = RUNS.filter((f) => f !== 'residential-floor.json');

// ---------- the patch format of fixtures/programmes/library-invalid/*.json (meta.format) ----------
type Seg = { key: string; sel?: { k: string; v: string; neg: boolean } | { i: number } };
function parsePath(path: string): Seg[] {
  return path.split('.').map((s) => {
    const m = /^([^[\]]+)(?:\[(.+)\])?$/.exec(s);
    if (!m) throw new Error(`bad path segment ${s}`);
    if (m[2] === undefined) return { key: m[1] };
    if (/^-?\d+$/.test(m[2])) return { key: m[1], sel: { i: Number(m[2]) } };
    const q = /^([^!=]+)(!?)=(.*)$/.exec(m[2]);
    if (!q) throw new Error(`bad selector ${m[2]}`);
    return { key: m[1], sel: { k: q[1], v: q[3], neg: q[2] === '!' } };
  });
}
function pick(arr: unknown, sel: NonNullable<Seg['sel']>, path: string): number {
  if (!Array.isArray(arr)) throw new Error(`${path}: not an array`);
  const i = 'i' in sel ? (sel.i < 0 ? arr.length + sel.i : sel.i)
    : arr.findIndex((e) => isObj(e) && (sel.neg ? String(e[sel.k]) !== sel.v : String(e[sel.k]) === sel.v));
  if (i < 0 || i >= arr.length) throw new Error(`${path}: no element matches`);
  return i;
}
/** The container and key / index of the last segment. */
function locate(root: any, path: string): { parent: any; key: string | number } {
  const segs = parsePath(path);
  let cur = root;
  segs.forEach((s, n) => {
    const last = n === segs.length - 1;
    if (!isObj(cur)) throw new Error(`${path}: ${s.key} on a non-object`);
    if (!s.sel) { if (last) { cur = { parent: cur, key: s.key }; return; } if (!has(cur, s.key)) throw new Error(`${path}: no field ${s.key}`); cur = cur[s.key]; return; }
    const arr = cur[s.key], i = pick(arr, s.sel, path);
    if (last) { cur = { parent: arr, key: i }; return; }
    cur = arr[i];
  });
  return cur as any;
}
function applyOps(lib: any, ops: any[]): any {
  for (const op of ops) {
    const { parent, key } = locate(lib, op.path);
    if (op.op === 'set') parent[key] = structuredClone(op.value);
    else if (op.op === 'remove') {
      if (Array.isArray(parent)) parent.splice(key as number, 1);
      else { if (!has(parent, key as string)) throw new Error(`${op.path}: nothing to remove`); delete parent[key]; }
    } else if (op.op === 'push' || op.op === 'push-copy') {
      const arr = parent[key];
      if (!Array.isArray(arr)) throw new Error(`${op.path}: not an array`);
      if (op.op === 'push') arr.push(structuredClone(op.value));
      else { const f = locate(lib, op.from); arr.push(structuredClone(f.parent[f.key])); }
    } else throw new Error(`unknown op ${op.op}`);
  }
  return lib;
}
const invalid = (name: string) => fx(`programmes/library-invalid/${name}.json`);
const codesOfLib = (errs: unknown) => [...new Set((errs as { code: string }[]).map((e) => e.code))].sort();

// ---------- library walks ----------
const isVal = (o: unknown): o is Record<string, any> => isObj(o) && has(o, 'v');
/** Every Val in the library with its path. */
function vals(root: unknown): { path: string; val: Record<string, any> }[] {
  const out: { path: string; val: Record<string, any> }[] = [];
  const go = (o: unknown, p: string) => {
    if (isVal(o)) { out.push({ path: p, val: o }); return; }
    if (Array.isArray(o)) o.forEach((x, i) => go(x, `${p}[${i}]`));
    else if (isObj(o)) for (const [k, x] of Object.entries(o)) go(x, `${p}.${k}`);
  };
  go(root, '');
  return out;
}
/** Every number outside the `v` of a Val (identifier keys legacy_index and id exempt). */
function bareNumbers(root: unknown): string[] {
  const out: string[] = [];
  const go = (o: unknown, p: string, key: string) => {
    if (typeof o === 'number') { if (key !== 'legacy_index' && key !== 'id') out.push(p); return; }
    if (isVal(o)) { for (const [k, x] of Object.entries(o)) if (k !== 'v') go(x, `${p}.${k}`, k); const v = o.v; if (!(typeof v === 'number' || (Array.isArray(v) && v.every((x) => typeof x === 'number')))) out.push(`${p}.v (not a number or number[])`); return; }
    if (Array.isArray(o)) o.forEach((x, i) => go(x, `${p}[${i}]`, key));
    else if (isObj(o)) for (const [k, x] of Object.entries(o)) go(x, `${p}.${k}`, k);
  };
  go(root, '', '');
  return out;
}
/** A copy of the library with every number inside a record without `legacy: true` changed (×2, or +1 where 0). */
/**
 * Model-fixes gate-author amendment 2 (owner 2026-11-03; spec §13 P6 "Model fixes"): the new office Vals of §2 reach the run by
 * design and are excluded by id — the record `meeting_visits_per_day` (now read by the sim), a record with id `wc` or `kitchen`,
 * and the Vals named in §2 (`meeting.per_person_day`, `wc.{women_share, women_factor, urinal_share, urinal_s}`,
 * `kitchen.{drink_s, heat_share, heat_s}`) wherever they sit. Every other value of a non-legacy record is still changed.
 */
const MF_IDS = new Set(['meeting_visits_per_day', 'wc', 'kitchen']);
const MF_KEYS = new Set(['per_person_day', 'women_share', 'women_factor', 'urinal_share', 'urinal_s', 'drink_s', 'heat_share', 'heat_s']);
function mutateNonLegacy(lib: any): { lib: any; changed: number; records: number } {
  const out = structuredClone(lib);
  let changed = 0, records = 0;
  const bump = (x: number) => { changed++; return x === 0 ? 1 : 2 * x; };
  const go = (o: any, inNonLegacy: boolean, key: string): any => {
    if (typeof o === 'number') return inNonLegacy && key !== 'legacy_index' && key !== 'id' ? bump(o) : o;
    if (Array.isArray(o)) return o.map((x) => go(x, inNonLegacy, key));
    if (!isObj(o)) return o;
    let nl = inNonLegacy;
    if (Array.isArray(o.read_by)) { nl = o.legacy !== true && !MF_IDS.has(o.id); if (nl) records++; }
    for (const k of Object.keys(o)) o[k] = go(o[k], nl && !MF_KEYS.has(k), k);
    return o;
  };
  go(out, false, '');
  return { lib: out, changed, records };
}

describe('P6 programme library (spec §13 P6, §11.5)', () => {
  it('library.office_unchanged', { timeout: 1_800_000 }, () => {
    // (a) Every fixtures/plans/*.json: plan.hash and walkHash equal the pins (no-entrance keeps its error list).
    const dir = new URL('plans/', FX);
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    expect(files, 'every fixtures/plans/*.json is pinned (a new plan needs a gate-author amendment)').toEqual(Object.keys(PINS.plans).sort());
    for (const f of files) {
      const pin = PINS.plans[f], r = loadPlan(fx('plans/' + f));
      if (pin.errors) { expect(isErrors(r) ? r.map((e) => e.code) : [], `${f}: error list`).toEqual(pin.errors); continue; }
      expect(isErrors(r), `${f}: loads (${errText(r)})`).toBe(false);
      expect(hashOf(r as Plan), `${f}: plan.hash`).toBe(pin.plan_hash);
      expect(walkHash(r as Plan), `${f}: walkHash`).toBe(pin.walk_hash);
      // The built-in library passed explicitly gives the same plan.
      const r2 = loadPlan(fx('plans/' + f), LIBRARY);
      expect(isErrors(r2) ? errText(r2) : hashOf(r2 as Plan), `${f}: loadPlan(json, LIBRARY) plan.hash`).toBe(pin.plan_hash);
    }

    // (b) Presets and each pinned run config: resolveConfig deep-equals the pinned resolved config; configHash equals its pin.
    for (const [p, pin] of Object.entries<any>(PINS.presets)) {
      const rc = resolveConfig(structuredClone(pin.partial));
      if (p === 'office') expect(has(rc, 'residential'), 'office preset: no `residential` block (spec §2.3)').toBe(false);
      else {
        // Amendment 2: the residential and mixed-use presets carry the `residential` block (spec §2.3); the rest is unchanged.
        expect(isObj((rc as any).residential), `preset ${p}: carries the residential block`).toBe(true);
        checkPin((rc as any).residential, pin.residential, `preset ${p}: residential block`);
      }
      expect(omitResidential(rc), `preset ${p}: resolved config (without the residential block)`).toEqual(dec(pin.resolved));
      checkPin(configHash(rc), pin.config_hash, `preset ${p}: config.hash`);
      checkPin(configHash(resolveConfig(structuredClone(pin.partial), LIBRARY)), pin.config_hash, `preset ${p}: config.hash with LIBRARY passed`);
      expect(configHash(resolveConfig(structuredClone(pin.partial), LIBRARY)), `preset ${p}: config.hash with LIBRARY passed = without`).toBe(configHash(rc));
    }
    expect(Object.keys(PINS.presets).sort()).toEqual(['mixed-use', 'office', 'residential']);
    expect(Object.keys(PINS.runs).sort(), 'the seven §13 runs are pinned').toEqual([...RUNS].sort());
    const cfgOf = (f: string) => (LEGACY_EQUIVALENT.has(f) ? legacyEquivalent(PINS.runs[f].config) : structuredClone(PINS.runs[f].config));
    expect([...LEGACY_EQUIVALENT], 'the legacy-equivalent runs (amendment 1)').toEqual(['residential-floor.json']);
    for (const f of RUNS) {
      const pin = PINS.runs[f], rc = resolveConfig(cfgOf(f));
      if (LEGACY_EQUIVALENT.has(f)) {
        expect((rc as any).residential?.start_at_home, `${f}: legacy-equivalent start_at_home`).toBe(false);
        checkPin((rc as any).residential, pin.residential, `${f}: residential block (legacy-equivalent)`);
      } else expect(has(rc, 'residential'), `${f}: an office run config has no residential block`).toBe(false);
      expect(omitResidential(rc), `${f}: resolved run config (without the residential block)`).toEqual(dec(pin.resolved));
      checkPin(configHash(rc), pin.config_hash, `${f}: config.hash`);
    }

    // (c) Seed 1, 1 h: frames + events and the canonical run record (without run_id, started_at, finished_at, build_hash,
    // engine) equal the pins.
    const today: Record<string, [string, string]> = {}; // this head's logs: (e) compares against them while a pin is retired
    for (const f of RUNS) {
      const pin = PINS.runs[f];
      const sim = runAll(createSim(loadPlan(fx('plans/' + f)) as Plan, cfgOf(f)));
      today[f] = [sha(Buffer.from(sim.log.bytes())), sha(Buffer.from(JSON.stringify(sim.events)))];
      checkPin(sim.log.count, pin.frames, `${f}: frames`);
      checkPin(sim.events.length, pin.events, `${f}: events`);
      checkPin(sha(Buffer.from(sim.log.bytes())), pin.frames_sha256, `${f}: SHA-256 of frames`);
      checkPin(sha(Buffer.from(JSON.stringify(sim.events))), pin.events_sha256, `${f}: SHA-256 of events`);
      const rec: any = structuredClone(sim.runRecord());
      for (const k of RECORD_DROP) delete rec[k];
      const canon = canonicalJson(rec);
      // Amendment 2: the legacy-equivalent run's record differs only by its config.hash (pending); every other field holds.
      if (LEGACY_EQUIVALENT.has(f)) expect(omitConfigHash(JSON.parse(canon)), `${f}: canonical run record without config.hash`).toEqual(omitConfigHash(pin.run_record));
      else if (!retiredPin(pin.run_record_sha256) && sha(canon) !== pin.run_record_sha256) checkPin(JSON.parse(canon), pin.run_record, `${f}: canonical run record`);
      checkPin(sha(canon), pin.run_record_sha256, `${f}: SHA-256 of the canonical run record`);
    }

    // (d) PURPOSES, PURPOSE_LABEL and purposeOfTag of every §1.4 tag equal the pins.
    expect([...PURPOSES]).toEqual(PINS.purposes);
    expect(PURPOSE_LABEL).toEqual(PINS.purpose_label);
    expect(Object.keys(PINS.purpose_of_tag).sort()).toEqual([...TAGS].sort());
    for (const t of TAGS) expect(purposeOfTag(t as any), `purposeOfTag(${t})`).toBe(PINS.purpose_of_tag[t]);

    // (e) Every numeric value on a record without `legacy: true` changed (×2, or +1 where 0): the six office runs' frames +
    // events still equal the pins (amendment 2: residential records are read by the sim from step 3). A library enters a
    // run only through loadPlan and resolveConfig (§2.6 rule 1). Model-fixes amendment 2: the §2 model-fix Vals are excluded
    // by id (MF_IDS, MF_KEYS above).
    expect(LIBRARY, 'LIBRARY is exported').toBeTruthy();
    const M = mutateNonLegacy(LIB());
    expect(M.records, 'the library has records without legacy: true (skeleton values, §11.5)').toBeGreaterThan(0);
    expect(M.changed, 'numbers changed on non-legacy records').toBeGreaterThan(0);
    for (const f of OFFICE_RUNS) {
      const pin = PINS.runs[f];
      const plan = loadPlan(fx('plans/' + f), M.lib);
      expect(isErrors(plan), `${f}: loads with the changed library (${errText(plan)})`).toBe(false);
      const sim = runAll(createSim(plan as Plan, resolveConfig(structuredClone(pin.config), M.lib)));
      checkPin(sha(Buffer.from(sim.log.bytes())), pin.frames_sha256, `${f}, non-legacy values changed: SHA-256 of frames`);
      checkPin(sha(Buffer.from(JSON.stringify(sim.events))), pin.events_sha256, `${f}, non-legacy values changed: SHA-256 of events`);
      expect([sha(Buffer.from(sim.log.bytes())), sha(Buffer.from(JSON.stringify(sim.events)))], `${f}, non-legacy values changed: frames, events = unchanged library`).toEqual(today[f]);
    }
  });

  it('library.schema_valid', () => {
    const lib = LIB();
    expect(lib, 'LIBRARY is exported').toBeTruthy();
    expect(validateLibrary(LIBRARY), 'validateLibrary(LIBRARY)').toEqual([]);
    expect(lib.library_version).toBe('1.0');
    // Entries in D8 order.
    expect(lib.entries.map((e: any) => e.id), 'entries in D8 order').toEqual(ENTRY_ORDER);
    // The 22 §1.4 tags (step 3, amendment 4), each owned by exactly one entry (the §11.5 table; the four new ones by
    // residential).
    const owners: Record<string, string[]> = {};
    for (const e of lib.entries) for (const s of e.what_where.spaces) if (s.tag !== null && s.tag !== undefined) (owners[s.tag] ??= []).push(e.id);
    expect(Object.keys(owners).sort(), 'the tags owned by space records are exactly the 22 §1.4 tags').toEqual([...TAGS22].sort());
    for (const t of TAGS22) expect(owners[t], `owner of ${t}`).toEqual([OWNER[t]]);
    // Skeleton space records carry a step2_tag.
    for (const e of lib.entries) for (const s of e.what_where.spaces) if (s.tag === null) expect(TAGS22, `${e.id} ${s.name}: step2_tag`).toContain(s.step2_tag);
    // Step 3: the residential entry is active (§11.5 "Step-3 library changes").
    expect(lib.entries.find((e: any) => e.id === 'residential')?.status, 'residential entry status').toBe('active');
    // who_may_enter non-null and schema-checked (§11.5 "Step-3 library changes", §1.4 access groups); decision_points stays
    // reserved (absent).
    const extra: Record<string, string[]> = {};
    for (const e of lib.entries) {
      const w = e.who_may_enter;
      expect(isObj(w), `${e.id}: who_may_enter is a {extra_groups, population_groups} object`).toBe(true);
      expect(isObj(w?.extra_groups) && isObj(w?.population_groups), `${e.id}: who_may_enter has extra_groups and population_groups`).toBe(true);
      for (const [tag, gs] of Object.entries<any>(w?.extra_groups ?? {})) {
        expect(TAGS22, `${e.id}: extra_groups tag ${tag}`).toContain(tag);
        expect(Array.isArray(gs) && gs.every((g: string) => GROUPS.includes(g)), `${e.id}: extra_groups[${tag}] are access groups`).toBe(true);
        (extra[tag] ??= []).push(...gs);
      }
      const pops = new Set((e.who?.populations ?? []).map((p: any) => p.id));
      for (const [pid, gs] of Object.entries<any>(w?.population_groups ?? {})) {
        expect(pops.has(pid), `${e.id}: population_groups key ${pid} is a population of the entry`).toBe(true);
        expect(Array.isArray(gs) && gs.every((g: string) => GROUPS.includes(g)), `${e.id}: population_groups[${pid}] are access groups`).toBe(true);
      }
      expect(has(e, 'decision_points'), `${e.id}: decision_points absent`).toBe(false);
    }
    // §1.4: step 3 has exactly one extra group, parcel-room + courier.
    expect(extra, 'extra groups over all entries').toEqual({ 'parcel-room': ['courier'] });
    // The office populations hold exactly their class (§1.4 "Actor groups"): no extra population group.
    const office = lib.entries.find((e: any) => e.id === 'office');
    for (const [pid, gs] of Object.entries<any>(office.who_may_enter?.population_groups ?? {})) expect(gs, `office population ${pid}: no group beyond its class`).toEqual([]);
    // Each invalid case returns exactly its code.
    // Amendment 4: `reserved-who-may-enter` (who_may_enter set → L_RESERVED) is legal from step 3 and is replaced by two
    // schema cases; `read-by-sim-not-legacy` now targets a skeleton entry (retail-food), and an active entry's non-legacy
    // record may be read by sim (restated L_READ_BY, checked below).
    const CASES: Record<string, string> = {
      'schema-missing-field': 'L_SCHEMA', 'dup-entry-id': 'L_DUP_ID', 'tag-in-two-entries': 'L_TAG_OWNER', 'tag-in-no-entry': 'L_TAG_OWNER',
      'synonym-regex-invalid': 'L_SYNONYM_REGEX', 'who-may-enter-null': 'L_SCHEMA', 'who-may-enter-unknown-group': 'L_SCHEMA',
      'reserved-decision-points': 'L_RESERVED', 'read-by-sim-not-legacy': 'L_READ_BY',
    };
    for (const [name, code] of Object.entries(CASES)) {
      const c = invalid(name);
      expect(c.code, `${name}: fixture code`).toBe(code);
      const bad = applyOps(structuredClone(lib), c.ops);
      expect(codesOfLib(validateLibrary(bad)), `${name}: ${c.meta.why}`).toEqual([code]);
    }
    // Restated L_READ_BY: the active residential entry may hold non-legacy records read by sim / config / loader.
    const nonLegacySim = (e: any) => { let n = 0; const go = (o: any) => { if (Array.isArray(o)) o.forEach(go); else if (isObj(o)) { if (Array.isArray(o.read_by) && o.legacy !== true && o.read_by.some((r: string) => ['sim', 'config', 'loader'].includes(r))) n++; Object.values(o).forEach(go); } }; go(e); return n; };
    expect(nonLegacySim(lib.entries.find((e: any) => e.id === 'residential')), 'residential (active): non-legacy records read by sim / config / loader').toBeGreaterThan(0);
    for (const e of lib.entries) if (e.status !== 'active') expect(nonLegacySim(e), `${e.id} (skeleton): no non-legacy record read by sim / config / loader`).toBe(0);
  });

  it('library.provenance_on_every_value', () => {
    const lib = LIB();
    expect(lib, 'LIBRARY is exported').toBeTruthy();
    // Every number is inside the `v` of a Val.
    expect(bareNumbers(lib), 'numbers outside a Val (legacy_index and id exempt)').toEqual([]);
    const all = vals(lib);
    expect(all.length, 'the library holds Vals').toBeGreaterThan(0);
    const srcIds: string[] = lib.sources.map((s: any) => s.id);
    const names = (ref: string) => srcIds.filter((id) => new RegExp(`(^|[^A-Za-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^0-9])`).test(ref));
    const RM = fx('programmes/rm-sources.json');
    const rmIds = new Set<string>(RM.sources.map((s: any) => s.id));
    const rmRead = new Map<string, string>(RM.sources.map((s: any) => [s.id, s.read]));
    const usedRm = new Set<string>();
    for (const { path, val } of all) {
      expect(typeof val.unit === 'string', `${path}: unit`).toBe(true);
      expect(['sourced', 'derived', 'assumption'], `${path}: prov`).toContain(val.prov);
      const ref = typeof val.ref === 'string' ? val.ref : '';
      for (const m of ref.matchAll(/RM-\d+/g)) usedRm.add(m[0]);
      if (val.prov === 'sourced') {
        expect(ref.trim().length > 0, `${path}: sourced has a ref`).toBe(true);
        expect(names(ref).length > 0, `${path}: sourced ref "${ref}" names an id in LIBRARY.sources`).toBe(true);
        const rms = [...ref.matchAll(/RM-\d+/g)].map((m) => m[0]);
        if (rms.length) {
          expect(val.read, `${path}: sourced RM ref has read "v"`).toBe('v');
          for (const id of rms) expect(rmRead.get(id), `${path}: ${id} was read on the page ([v]) in the research note`).toBe('v');
        }
      }
      if (val.prov === 'derived') expect(ref.trim().length > 0, `${path}: derived has a non-empty ref`).toBe(true);
      if (val.read === 's') expect(val.prov, `${path}: a read "s" value is never sourced`).not.toBe('sourced');
    }
    for (const id of srcIds) if (/^RM-/.test(id)) usedRm.add(id);
    for (const id of usedRm) expect(rmIds.has(id), `${id} is listed in fixtures/programmes/rm-sources.json`).toBe(true);
    // The three provenance cases each return L_PROVENANCE.
    for (const name of ['provenance-bare-number', 'provenance-sourced-no-ref', 'provenance-sourced-read-s']) {
      const c = invalid(name);
      expect(c.code).toBe('L_PROVENANCE');
      const bad = applyOps(structuredClone(lib), c.ops);
      expect(codesOfLib(validateLibrary(bad)), `${name}: ${c.meta.why}`).toEqual(['L_PROVENANCE']);
    }
  });
});
