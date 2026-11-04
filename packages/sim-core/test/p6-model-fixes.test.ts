// P6 gate, "Model fixes" (owner 2026-11-03 reorder, step 1; spec §13 P6 "Model fixes"; references §1.2 "Washroom use and
// fixtures", §2 "New run-config fields", §5 "Model-fix draws", §9.1 C1–C5, §10, §11.7; tolerances §12, model-fix rows).
// Lines here: meetings.per_person_rate, meetings.no_room_recorded, lunch.out_of_building_recorded, headcount.in_people,
// wc.use_and_room_choice, wc.fixture_lines_and_use_times, wc.places_without_fixtures, wc.privacy, kitchen.appliance_lines,
// wc.code_minimum, model_fixes.deterministic_and_restorable, model_fixes.untouched_unchanged. (peak.* is p6-peak.test.ts.)
// Gate-author file (test agent): the coding agent builds against it and may not edit it or fixtures/model-fixes/*.
//
// API assumed (spec names; shapes are the gate author's readings, recorded in the gate-author report):
//   Exported from src/index.ts, read through `import * as core` so that each line fails on its own until built:
//     wcUse(room): "women" | "men" | "all" (§1.2, src/plan/fixtures.ts).
//     codeMinimum(plan): one row per level with office-anchor rooms, { level, L, persons_per_sex, wcs_per_sex, urinals_max,
//       lavatories_per_sex } (§11.7 "Code minimum", src/plan/fixtures.ts); wcsPerSex(persons): Table 3.7.2.2.-B. Extra row
//       fields are allowed; these six are compared.
//   Run config (§2): parameters.meeting.per_person_day, parameters.wc, parameters.kitchen and scenario.headcount, stated-only.
//   An actor's washroom use: sim.actors[i].wc_use, else sim.actors[i].script.wc_use ("women" | "men", §9.1 C5); a scripted
//     actor states it as ScriptedActor.wc_use.
//   Goal.lunch: true on the out-of-building lunch exit (§9.1 C2); `event` records gain the optional key `dropped` and the
//     space "outside" (C2, C3).
//   Fixture groups: `queue` records and snapshot `queues` keys are "<room id>/<kind>"; a fixture use is a `dwell` record
//     whose `target` is the fixture's target id (C5).
//   As built and unchanged by the amendment: W_MEETING_SKIPPED keeps its text "W_MEETING_SKIPPED at <clock s>s: …" (the slot
//     is read from it); drops keep "W_EVENT_DROPPED event <id> (<kind>) at t=<t>: …"; a trip cut by a higher-priority event
//     keeps its `event` record with interrupted: true, and its cut dwell is exempt from the use-time clauses only; trips
//     are requested with sim.spawn({ kind, participants, space: { tag } }).
// Runs: the wc-rooms configs and seeds are in fixtures/model-fixes/wc-rooms.json `meta.configs` (W, D, R2) with their reasons.
// Run time after the build is long (about 13 min on the gate author's machine): ARCH540 A full days, seeds 1–3 plus a
// second seed-1 run and two restores; 30 wc-rooms runs of 2.5 h. Shared runs are memoised in this file.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as core from '../src/index';
import {
  canonicalJson, ceilingCapacity, configHash, createSim, createStreams, fraction, gazeSamples, generatePopulation, hashOf,
  hourToSim, isOfficeAnchor, KEYFRAME_VERSION, loadPlan, placesOf, pointInPolygon, populationHash, presentAt, resolveConfig,
  STATE, walkHash,
  type EventRecord, type LoaderError, type Plan, type ScriptedActor, type Sim,
} from '../src/index';

// ---------- fixtures ----------
const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const WC_RAW = fx('model-fixes/wc-rooms.json');
const M = WC_RAW.meta;
const ARCH_A = fx('plans/arch540-a-private-offices.json');
const OFFICE = fx('plans/office-floor.json');
const LPINS = fx('thresholds/legacy-pins.json');
const PPINS = fx('programmes/pins.json');
const LE = fx('housing/legacy-equivalent.json');

// ---------- helpers ----------
type P = [number, number];
type DwellRec = Extract<EventRecord, { kind: 'dwell' }>;
type QueueRec = Extract<EventRecord, { kind: 'queue' }>;
type EventRec = Extract<EventRecord, { kind: 'event' }> & { dropped?: string };
type EncRec = Extract<EventRecord, { kind: 'encounter' }>;
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const dec = (v: unknown) => JSON.parse(JSON.stringify(v), (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && typeof x.$nonfinite === 'string' ? Number(x.$nonfinite) : x));
function load(json: unknown): Plan {
  const p = loadPlan(structuredClone(json));
  if (isErrors(p)) throw new Error(`loader rejected: ${p.map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p as Plan;
}
const codesOf = (json: unknown) => { const r = loadPlan(structuredClone(json)); return isErrors(r) ? r.map((e) => e.code) : []; };
const fn = (name: string) => (...a: unknown[]): any => {
  const f = (core as any)[name];
  if (typeof f !== 'function') throw new Error(`${name} is not exported from sim-core src/index.ts`);
  return f(...a);
};
const wcUse = fn('wcUse');
const codeMinimum = fn('codeMinimum');
const wcsPerSex = fn('wcsPerSex');
/** Deep merge of plain objects; arrays and scalars of `b` replace. */
function merge(a: any, b: any): any {
  if (!isObj(a) || !isObj(b)) return structuredClone(b);
  const out: any = structuredClone(a);
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : structuredClone(v);
  return out;
}
const withSeed = (base: any, seed: number, extra: any = {}) => merge(merge(base, { run: { seed } }), extra);
/** The ARCH540 A UI scene config (packages/ui/src/app/scenes.ts, `arch540-a`): office, 07:00–19:00, 0.25 m cells, 900 s snapshots. */
const SCENE = { preset: 'office', run: { walk_cell_m: 0.25, snapshot_every_s: 900, snapshot_offset_s: 450 }, occupancy: { k_meas: { default: 1, peak: 1 } } };
const runAll = (s: Sim) => { while (!s.done) s.step(); return s; };
const stepTo = (s: Sim, t: number) => { while (s.t < t - 1e-9 && !s.done) s.step(); return s; };
const ofKind = <K extends EventRecord['kind']>(evs: readonly EventRecord[], k: K) => evs.filter((e): e is Extract<EventRecord, { kind: K }> => e.kind === k);
const eventsOf = (evs: readonly EventRecord[]) => ofKind(evs, 'event') as EventRec[];
const frameS = (s: Sim) => s.config.run.dt_s * s.config.run.record_every_steps;
/** Actor i in recorded frame k (§3.1: [t, active, (x, y, level index, speed, heading, state) × max_actors]). */
const slot = (s: Sim, k: number, i: number) => { const f = s.log.frame(k), o = 2 + 6 * i; return { t: f[0], x: f[o], y: f[o + 1], level: f[o + 2], state: f[o + 5] }; };
/** The recorded frame nearest the middle of a dwell, checked to lie strictly inside it. */
function midSlot(s: Sim, d: { actor: number; t0: number; t1: number }) {
  const k = Math.round((d.t0 + d.t1) / 2 / frameS(s));
  const p = slot(s, k, d.actor);
  expect(p.t > d.t0 && p.t < d.t1, `frame ${k} (t ${p.t}) inside dwell ${d.t0}–${d.t1} of actor ${d.actor}`).toBe(true);
  return p;
}
const ptOf = (q: any): P => (Array.isArray(q) ? q : q.point) as P;
const useOf = (s: Sim, i: number): unknown => (s.actors[i] as any).wc_use ?? (s.actors[i] as any).script?.wc_use;
const range = ([a, b]: [number, number]) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** The `wc` rooms of a plan, with level index and polygon, and a point test (an actor "located in a wc room", §9.1 C5). */
function wcLocator(plan: Plan) {
  const lv = new Map(plan.levels.map((l, i) => [l.id, i]));
  const rooms = plan.rooms.filter((r) => r.tag === 'wc').map((r) => ({ id: r.id, level: lv.get(r.level)!, poly: r.polygon as P[] }));
  const at = (level: number, x: number, y: number) => (Number.isFinite(x) && Number.isFinite(y) ? rooms.find((r) => r.level === level && pointInPolygon([x, y], r.poly))?.id : undefined);
  return { rooms, at, levelIndex: (id: string) => lv.get(id)! };
}
/** gazeSamples(sim) entries located in a wc room (C5 privacy), as text. */
function gazeInWc(s: Sim, loc: ReturnType<typeof wcLocator>): string[] {
  return gazeSamples(s).flatMap((g) => { const r = loc.at(loc.levelIndex(g.level), g.x, g.y); return r ? [`t=${s.t}: gaze sample of actor ${g.id} in ${r}`] : []; });
}
/** Encounter records with an actor located in a wc room at a recorded frame strictly inside (t0, t1) (C5 privacy). */
function encountersInWc(s: Sim, loc: ReturnType<typeof wcLocator>): string[] {
  const out: string[] = [], fs = frameS(s);
  for (const e of ofKind(s.events, 'encounter') as EncRec[]) {
    for (let k = Math.max(0, Math.floor(e.t0 / fs)); k < s.log.count; k++) {
      const f = s.log.frame(k);
      if (f[0] >= e.t1) break;
      if (f[0] <= e.t0) continue;
      const hit = [e.a, e.b].find((id) => { const o = 2 + 6 * id; return loc.at(f[o + 2], f[o], f[o + 1]) !== undefined; });
      if (hit !== undefined) { out.push(`encounter ${e.encounter} ${e.a}–${e.b} (${e.t0}–${e.t1}): actor ${hit} in a wc room at t=${f[0]}`); break; }
    }
  }
  return out;
}

// ---------- shared runs ----------
interface Day { sim: Sim; arrivals: number[][]; gaze: string[] }
/** One run, stepped singly: arrival times per actor (inactive → active, §9.1 C2 re-entry) and gaze samples in wc rooms. */
function runDay(plan: Plan, cfg: any, o: { arrivals?: boolean; gaze?: boolean } = {}): Day {
  const sim = createSim(plan, cfg), loc = wcLocator(plan);
  const arrivals: number[][] = [], on: boolean[] = [], gaze: string[] = [];
  let frames = sim.log.count;
  while (!sim.done) {
    sim.step();
    if (o.arrivals) sim.actors.forEach((a, i) => { const act = a.state !== STATE.inactive; if (act && !on[i]) (arrivals[i] ??= []).push(sim.t); on[i] = act; });
    if (o.gaze && sim.log.count !== frames) { frames = sim.log.count; gaze.push(...gazeInWc(sim, loc)); }
  }
  return { sim, arrivals, gaze };
}
let ARCH1: Day | undefined;
/** ARCH540 A, scene config, seed 1, 07:00–19:00 (lunch seed 1, places, privacy and the first deterministic run). */
const arch1 = () => (ARCH1 ??= runDay(load(ARCH_A), withSeed(SCENE, 1), { arrivals: true, gaze: true }));

interface WDay {
  seed: number; dt: number; end: number;
  actors: { use: unknown; anchor?: string; role?: string }[];
  dwells: DwellRec[]; queues: QueueRec[]; events: EventRec[];
  washroom: { actor: number; t0: number; t1: number; at: P }[];
  plannedLunch: number; lunchDrops: number; cut: (d: DwellRec) => boolean; privacy: string[];
}
let WDAYS: WDay[] | undefined;
/** wc-rooms, config W (meta.configs.W), seeds meta.w_seeds: the generated runs, summarised (frames are not kept). */
function wDays(): WDay[] {
  if (WDAYS) return WDAYS;
  const plan = load(WC_RAW), loc = wcLocator(plan);
  WDAYS = range(M.w_seeds).map((seed) => {
    const cfg = withSeed(M.configs.W, seed);
    const d = runDay(plan, cfg, { gaze: seed === 1 });
    const s = d.sim, dt = s.config.run.dt_s, end = s.config.run.duration_s!;
    const dwells = ofKind(s.events, 'dwell'), events = eventsOf(s.events);
    const cutAt = new Set(events.filter((e) => e.interrupted).flatMap((e) => e.participants.map((a) => `${a}@${Math.round(e.t1 / dt)}`)));
    const cut = (x: DwellRec) => x.t1 >= end - dt - 1e-9 || [-1, 0, 1].some((k) => cutAt.has(`${x.actor}@${Math.round(x.t1 / dt) + k}`));
    const pop = generatePopulation(plan, resolveConfig(cfg), createStreams(seed));
    return {
      seed, dt, end,
      actors: s.actors.map((a, i) => ({ use: useOf(s, i), anchor: a.script.anchor, role: a.script.role })),
      dwells, queues: ofKind(s.events, 'queue'), events,
      washroom: dwells.filter((x) => x.room === 'wc-all').map((x) => { const p = midSlot(s, x); return { actor: x.actor, t0: x.t0, t1: x.t1, at: [p.x, p.y] as P }; }),
      plannedLunch: pop.events.filter((e) => e.kind === 'lunch').length,
      lunchDrops: s.warnings.filter((w) => /^W_EVENT_DROPPED event \d+ \(lunch\)/.test(w)).length,
      cut, privacy: seed === 1 ? [...d.gaze, ...encountersInWc(s, loc)] : [],
    };
  });
  return WDAYS;
}
const fixtureOf = (plan: Plan, target: string | undefined) => (plan.targets.find((t) => t.id === target) as any)?.fixture as string | undefined;
/** FIFO (join step, then id): ordered by (t_join, actor), t_served never decreases. */
function expectFifo(qs: QueueRec[], what: string) {
  const o = [...qs].sort((a, b) => a.t_join - b.t_join || a.actor - b.actor);
  for (let i = 1; i < o.length; i++) expect(o[i].t_served, `${what}: actor ${o[i].actor} (joined ${o[i].t_join}) served before actor ${o[i - 1].actor} (joined ${o[i - 1].t_join})`).toBeGreaterThanOrEqual(o[i - 1].t_served - 1e-9);
}

/** Legacy-equivalent config (spec §2.3; housing amendment 1), as p6-library.test.ts. */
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
const omitResidential = (rc: any) => { const { residential: _r, ...rest } = rc; return rest; };
const RECORD_DROP = ['run_id', 'started_at', 'finished_at', 'build_hash', 'engine'];
const canonRecord = (s: Sim) => { const r: any = structuredClone(s.runRecord()); for (const k of RECORD_DROP) delete r[k]; return canonicalJson(r); };

describe('P6 model fixes (spec §13 P6 "Model fixes")', () => {
  it('meetings.per_person_rate', { timeout: 600_000 }, () => {
    // Generation only; ARCH540 A with the UI scene config; seeds 1–20; r ∈ {0, 0.5, 1, 2} read from the resolved config.
    const plan = load(ARCH_A);
    const office = new Set(plan.rooms.filter(isOfficeAnchor).map((r) => r.id));
    for (const rate of [0, 0.5, 1, 2]) {
      let parts = 0, demand = 0;
      for (const seed of range([1, 20])) {
        const c = resolveConfig(withSeed(SCENE, seed, { parameters: { meeting: { per_person_day: rate } } }));
        const r = (c.parameters.meeting as any).per_person_day, m = c.parameters.meeting;
        expect(r, 'meeting.per_person_day in the resolved config').toBe(rate);
        const pop = generatePopulation(plan, c, createStreams(seed));
        const tag = `r ${r}, seed ${seed}`;
        // N = generated office occupants who come in (non-empty agenda); s̄ = mean of meeting.size (5).
        const N = pop.actors.filter((a) => a.role === 'occupant' && office.has(a.anchor ?? '') && a.agenda.length > 0).length;
        const sBar = (m.size[0] + m.size[1]) / 2;
        const Mn = Math.floor((r * N) / sBar + 0.5);
        const meetings = pop.events.filter((e) => e.kind === 'meeting');
        const skipped = pop.warnings.filter((w) => w.startsWith('W_MEETING_SKIPPED'));
        expect(meetings.length + skipped.length, `${tag}: planned meetings + W_MEETING_SKIPPED = M = ⌊r × N ÷ ${sBar} + 0.5⌋ (N ${N})`).toBe(Mn);
        // Slots: ⌈M/2⌉ in random_window, ⌊M/2⌋ at fixed_s (a skipped meeting's slot is read from its warning).
        const clockOf = (w: string) => { const x = /at (-?[\d.e+]+)s/.exec(w); expect(x, `${tag}: slot in "${w}"`).not.toBeNull(); return Number(x![1]); };
        const clocks = [...meetings.map((e) => e.t_start_s + c.scenario.window.start_s), ...skipped.map(clockOf)];
        const inRandom = clocks.filter((t) => t >= m.random_window[0] - 1e-6 && t <= m.random_window[1] + 1e-6).length;
        const atFixed = clocks.filter((t) => Math.abs(t - m.fixed_s) <= 1e-6).length;
        expect([inRandom, atFixed], `${tag}: meetings in [09:00, 11:30] and at 14:00`).toEqual([Math.ceil(Mn / 2), Math.floor(Mn / 2)]);
        for (const e of meetings) {
          expect(e.participants.length, `${tag}: meeting size`).toBeGreaterThanOrEqual(m.size[0]);
          expect(e.participants.length, `${tag}: meeting size`).toBeLessThanOrEqual(m.size[1]);
          for (const id of e.participants) {
            expect(presentAt(pop.actors[id], e.t_start_s) && presentAt(pop.actors[id], e.t_start_s + (e.duration_s ?? m.duration_s)), `${tag}: participant ${id} present at its meeting's start and end`).toBe(true);
          }
          parts += e.participants.length;
        }
        for (let i = 0; i < meetings.length; i++) for (let j = i + 1; j < meetings.length; j++) {
          const a = meetings[i], b = meetings[j], da = a.duration_s ?? m.duration_s, db = b.duration_s ?? m.duration_s;
          if (!overlaps(a.t_start_s, a.t_start_s + da, b.t_start_s, b.t_start_s + db)) continue;
          expect(a.participants.filter((p) => b.participants.includes(p)), `${tag}: no occupant in two overlapping meetings`).toEqual([]);
        }
        if (r === 0) expect(skipped, `${tag}: r = 0 raises no W_MEETING_SKIPPED`).toEqual([]);
        demand += r * N;
      }
      if (rate > 0) expect(Math.abs(parts / demand - 1), `r ${rate}: Σ participants ${parts} ÷ Σ r × N ${demand} over seeds 1–20 (± 10 %)`).toBeLessThanOrEqual(0.1);
    }
  });

  it('meetings.no_room_recorded', { timeout: 1_200_000 }, () => {
    // wc-rooms.json (one meeting room, capacity 4), r = 2 (meta.configs.R2), seeds 1–5, 07:00–19:00.
    const plan = load(WC_RAW);
    const meetRooms = new Set(plan.rooms.filter((r) => r.tag === 'meeting').map((r) => r.id));
    const noSpace: Record<number, number> = {};
    for (const seed of range([1, 5])) {
      const cfg = withSeed(M.configs.R2, seed);
      const s = runAll(createSim(plan, cfg)), dt = s.config.run.dt_s;
      const planned = generatePopulation(plan, resolveConfig(cfg), createStreams(seed)).events.filter((e) => e.kind === 'meeting');
      const ev = eventsOf(s.events);
      const drops = s.warnings.map((w) => /^W_EVENT_DROPPED event (\d+) \(meeting\) at t=([^:]+): (.*)$/.exec(w)).filter((x): x is RegExpExecArray => !!x).map((x) => ({ t: Number(x[2]), why: x[3] }));
      const wNo = drops.filter((d) => d.why.includes('W_EVENT_NO_SPACE'));
      noSpace[seed] = wNo.length;
      // No record carries `dropped` except a dropped meeting.
      for (const e of s.events) if (has(e, 'dropped')) expect(e.kind === 'event' && (e as EventRec).event_kind === 'meeting', `seed ${seed}: only a dropped meeting carries dropped (${JSON.stringify(e)})`).toBe(true);
      const recs = ev.filter((e) => has(e, 'dropped'));
      for (const r of recs) {
        expect(['no_space', 'too_few'], `seed ${seed}: dropped value`).toContain(r.dropped);
        expect([r.space, r.t1], `seed ${seed}: ${r.event_id}: space "" and t0 = t1`).toEqual(['', r.t0]);
        const key = [...r.participants].sort((a, b) => a - b).join();
        const match = planned.filter((p) => [...p.participants].sort((a, b) => a - b).join() === key && (r.dropped === 'no_space' ? Math.abs(p.t_start_s - r.t0) <= dt + 1e-9 : r.t0 >= p.t_start_s - dt - 1e-9));
        expect(match.length, `seed ${seed}: ${r.event_id} (${r.dropped} at ${r.t0}) carries a planned meeting's participants`).toBe(1);
      }
      // Every meeting dropped for no room: exactly one record with dropped "no_space" at its drop time, beside its warning.
      const rNo = recs.filter((r) => r.dropped === 'no_space').map((r) => r.t0).sort((a, b) => a - b);
      expect(rNo.length, `seed ${seed}: no_space records vs ${wNo.length} W_EVENT_DROPPED … W_EVENT_NO_SPACE warnings`).toBe(wNo.length);
      wNo.map((d) => d.t).sort((a, b) => a - b).forEach((t, i) => expect(Math.abs(rNo[i] - t), `seed ${seed}: no_space record ${i} at its drop time ${t}`).toBeLessThanOrEqual(1e-6));
      const tooFew = drops.filter((d) => !d.why.includes('W_EVENT_NO_SPACE'));
      expect(recs.filter((r) => r.dropped === 'too_few').length, `seed ${seed}: too_few records vs participant-count drop warnings`).toBe(tooFew.length);
      // The meeting room never holds two meetings at once.
      for (const id of meetRooms) {
        const held = ev.filter((e) => e.event_kind === 'meeting' && !has(e, 'dropped') && e.space === id).sort((a, b) => a.t0 - b.t0);
        for (let i = 1; i < held.length; i++) expect(held[i].t0, `seed ${seed}: ${id} holds ${held[i - 1].event_id} and ${held[i].event_id} at once`).toBeGreaterThanOrEqual(held[i - 1].t1 - 1e-9);
      }
    }
    expect(noSpace[M.no_room_seed], `meta.no_room_seed ${M.no_room_seed}: at least one meeting dropped for no room`).toBeGreaterThanOrEqual(1);
  });

  it('lunch.out_of_building_recorded', { timeout: 1_800_000 }, () => {
    // ARCH540 A scene config, seeds 1–3, 07:00–19:00.
    const plan = load(ARCH_A);
    for (const seed of [1, 2, 3]) {
      const d = seed === 1 ? arch1() : runDay(plan, withSeed(SCENE, seed), { arrivals: true });
      const s = d.sim, dt = s.config.run.dt_s;
      const lunches = eventsOf(s.events).filter((e) => e.event_kind === 'lunch');
      const out = lunches.filter((e) => e.space === 'outside');
      let marked = 0, back = 0;
      s.actors.forEach((a, i) => (a.script.agenda as any[]).forEach((g, k, ag) => {
        if (!g.lunch) return;
        marked++;
        expect(g.exit, `seed ${seed}: actor ${i} goal ${k}: lunch: true is on an exit goal`).toBe(true);
        const t0 = ag[k - 1]?.until_s as number;
        expect(Number.isFinite(t0), `seed ${seed}: actor ${i}: the goal before its lunch exit has until_s`).toBe(true);
        const t1 = (d.arrivals[i] ?? []).find((t) => t > t0);
        const recs = out.filter((e) => e.participants.includes(i));
        if (t1 === undefined) { expect(recs, `seed ${seed}: actor ${i} never re-entered: no record`).toEqual([]); return; }
        back++;
        expect(recs.length, `seed ${seed}: actor ${i}: one lunch record with space "outside"`).toBe(1);
        const r = recs[0];
        expect([r.event_id, r.participants], `seed ${seed}: actor ${i}: event_id and participants`).toEqual([`lunch-out-${i}`, [i]]);
        expect(Math.abs(r.t0 - t0), `seed ${seed}: actor ${i}: t0 ${r.t0} vs the preceding goal's until_s ${t0}`).toBeLessThanOrEqual(dt + 1e-9);
        expect(Math.abs(r.t1 - t1), `seed ${seed}: actor ${i}: t1 ${r.t1} vs its next arrival at an entrance ${t1}`).toBeLessThanOrEqual(dt + 1e-9);
      }));
      expect(marked, `seed ${seed}: out-of-building lunches whose exit goal carries lunch: true`).toBeGreaterThan(0);
      expect(out.length, `seed ${seed}: "outside" records = lunch: true exits whose actor re-entered`).toBe(back);
      // Occupants with a lunch record of any space = desk and café lunch events that ran + lunch: true exits re-entered.
      const planned = generatePopulation(plan, resolveConfig(withSeed(SCENE, seed)), createStreams(seed)).events.filter((e) => e.kind === 'lunch').length;
      const dropped = s.warnings.filter((w) => /^W_EVENT_DROPPED event \d+ \(lunch\)/.test(w)).length;
      expect(lunches.length - out.length, `seed ${seed}: desk / café lunch records = ${planned} planned − ${dropped} dropped at fire`).toBe(planned - dropped);
      const who = lunches.flatMap((e) => e.participants);
      expect(new Set(who).size, `seed ${seed}: one lunch record per occupant`).toBe(who.length);
      expect(who.length, `seed ${seed}: occupants with a lunch record`).toBe(planned - dropped + back);
    }
  });

  it('headcount.in_people', { timeout: 600_000 }, () => {
    // ARCH540 A, generation only, seeds 1–5. lunch.p 0 here (A, test config) so that presence at an hour instant is the §8
    // presence model itself (an out-of-building lunch would split it).
    const plan = load(ARCH_A);
    const anchors = plan.rooms.filter(isOfficeAnchor);
    const cellular = new Set(anchors.filter((r) => r.tag === 'cellular').map((r) => r.id));
    // Design population w_r = A_r × ρ_r × k_user (every ARCH540 A anchor states density_m2_per_person; no k_user).
    const w = new Map(anchors.map((r) => [r.id, r.area_m2 / (r as any).density_m2_per_person]));
    const sumW = [...w.values()].reduce((a, b) => a + b, 0); // 91.0020…
    /** Rooms of equal weight (gate-author reading: equal within 1e-3 relative; the 47 offices weigh 1.00001–1.00006). */
    const groups = (val: Map<string, number>) => {
      const out: string[][] = [];
      for (const [id, v] of val) { const g = out.find((x) => Math.abs(val.get(x[0])! - v) <= 1e-3 * Math.max(v, 1e-12)); if (g) g.push(id); else out.push([id]); }
      return out;
    };
    const gen = (seed: number, extra: any) => {
      const c = resolveConfig(withSeed(SCENE, seed, merge({ parameters: { lunch: { p: 0 } } }, extra)));
      const pop = generatePopulation(plan, c, createStreams(seed));
      const occ = pop.actors.filter((a) => a.role === 'occupant' && w.has(a.anchor ?? ''));
      const per = new Map(anchors.map((r) => [r.id, occ.filter((a) => a.anchor === r.id).length]));
      return { c, occ, per };
    };
    const HOURS = range([7, 19]);
    const s = (c: any, h: number) => fraction(c, 'open-plan', h);
    const present = (c: any, occ: ScriptedActor[]) => HOURS.map((h) => occ.filter((a) => presentAt(a, hourToSim(c, h))).length);
    {
      const c = resolveConfig(withSeed(SCENE, 1));
      expect(HOURS.map((h) => fraction(c, 'cellular', h)), 'NECB A for both office anchor tags').toEqual(HOURS.map((h) => s(c, h)));
      expect(Math.max(...HOURS.map((h) => s(c, h))), 's_max (NECB A)').toBe(0.9);
    }
    const offices: Record<number, string> = {};
    for (const H of [0, 16, 37, 62, 82, 91, 120]) for (const seed of range([1, 5])) {
      const tag = `H ${H}, seed ${seed}`;
      const b = gen(seed, { scenario: { headcount: H } });
      expect(b.occ.length, `${tag}: office occupants generated`).toBe(H);
      expect(b.occ.every((a) => a.agenda.length > 0), `${tag}: each with a non-empty agenda`).toBe(true);
      expect(present(b.c, b.occ), `${tag}: present at 07:00 … 19:00 = ⌊H × s(h) ÷ 0.9 + 0.5⌋`).toEqual(HOURS.map((h) => Math.floor((H * s(b.c, h)) / 0.9 + 0.5)));
      expect([...b.per.values()].reduce((x, y) => x + y, 0), `${tag}: Σ pop_r`).toBe(H);
      for (const g of groups(w)) { const v = g.map((id) => b.per.get(id)!); expect(Math.max(...v) - Math.min(...v), `${tag}: rooms of equal w_r (${g.length}) differ by ≤ 1`).toBeLessThanOrEqual(1); }
      if (H === 37 && seed <= 2) offices[seed] = [...b.per].filter(([id, n]) => cellular.has(id) && n > 0).map(([id]) => id).sort().join();
      // The same population with scenario.hybrid on and weekday "fri", and with any k_meas.
      for (const v of [{ scenario: { hybrid: true, weekday: 'fri' } }, { occupancy: { k_meas: { default: 0.41, peak: 0.68 } } }, { occupancy: { k_meas: { default: 0.68, peak: 0.68 } } }]) {
        const x = gen(seed, merge({ scenario: { headcount: H } }, v));
        expect([[...x.per], present(x.c, x.occ)], `${tag}: same population with ${JSON.stringify(v)}`).toEqual([[...b.per], present(b.c, b.occ)]);
      }
      expect(gen(seed, { scenario: { headcount: H, population_surge: 1.3 } }).occ.length, `${tag}: population_surge 1.3`).toBe(Math.floor(1.3 * H + 0.5));
    }
    expect(offices[1], 'H 37: the occupied private offices differ between seeds 1 and 2').not.toBe(offices[2]);
    // Without headcount: P_o = ⌊Σ_r x_r + 0.5⌋, x_r = A_r × ρ_r × k_meas × m_d × k_user × scenarioFactor (m_d 1 on "wed").
    const want: Record<string, number> = { '0.41': 37, '0.68': 62, '1': 91 }; // hand: 0.41 × 91.002 = 37.31; 0.68 × 91.002 = 61.88
    for (const k of [0.41, 0.68, 1]) for (const seed of range([1, 5])) {
      const tag = `k_meas ${k}, seed ${seed}`;
      const b = gen(seed, { occupancy: { k_meas: { default: k, peak: k } } });
      expect(has(b.c.scenario, 'headcount'), `${tag}: no headcount key in the resolved config`).toBe(false);
      const P = Math.floor(k * sumW + 0.5);
      expect([P, b.occ.length], `${tag}: office occupants = ⌊Σ x_r + 0.5⌋`).toEqual([want[String(k)], P]);
      const x = new Map([...w].map(([id, v]) => [id, v * k]));
      for (const g of groups(x)) { const v = g.map((id) => b.per.get(id)!); expect(Math.max(...v) - Math.min(...v), `${tag}: rooms of equal x_r (${g.length}) differ by ≤ 1`).toBeLessThanOrEqual(1); }
      expect(present(b.c, b.occ), `${tag}: present at each hour instant = the allocate total of pop_r × s(h)`).toEqual(HOURS.map((h) => Math.floor(P * s(b.c, h) + 0.5)));
    }
  });

  it('wc.use_and_room_choice', { timeout: 1_800_000 }, () => {
    // wcUse: the label rule and a stated override (§1.2).
    const A = load(ARCH_A), OF = load(OFFICE), plan = load(WC_RAW);
    const byLabel = (p: Plan, label: string) => p.rooms.find((r) => r.label === label)!;
    expect(wcUse(byLabel(A, "Proposed Women's Room")), 'ARCH540 A "Proposed Women\'s Room"').toBe('women');
    expect(wcUse(byLabel(A, "Proposed Men's Room")), 'ARCH540 A "Proposed Men\'s Room"').toBe('men');
    expect(wcUse(byLabel(OF, 'WC')), 'office-floor "WC"').toBe('all');
    expect(wcUse(byLabel(OF, 'Washroom')), 'office-floor "Washroom"').toBe('all');
    expect(plan.rooms.filter((r) => r.tag === 'wc').map((r) => [r.id, wcUse(r)]), 'wc-rooms by label').toEqual([['wc-men', 'men'], ['wc-all', 'all'], ['wc-women', 'women']]);
    const stated = structuredClone(OFFICE);
    stated.rooms.find((r: any) => r.id === 'L00-wc').wc_use = 'women';
    expect(wcUse(load(stated).rooms.find((r) => r.id === 'L00-wc')), 'a stated wc_use overrides the label').toBe('women');
    // E_WC_USE on a non-wc room; E_FIXTURE for a fixture on a desk target and a urinal in a café.
    const badUse = structuredClone(OFFICE);
    badUse.rooms.find((r: any) => r.id === 'L01-work').wc_use = 'men';
    expect(codesOf(badUse), 'wc_use on an open-plan room').toContain('E_WC_USE');
    const onDesk = structuredClone(WC_RAW);
    onDesk.targets.find((t: any) => t.id === 'east-d1').fixture = 'wc';
    expect(codesOf(onDesk), 'a fixture on a desk target').toContain('E_FIXTURE');
    const urinalCafe = structuredClone(WC_RAW);
    urinalCafe.targets.find((t: any) => t.id === 'cafe-drink').fixture = 'urinal';
    expect(codesOf(urinalCafe), 'a urinal in a café').toContain('E_FIXTURE');
    // plan.hash and walkHash of every fixtures/plans/*.json equal the pins.
    const dir = new URL('plans/', FX);
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    expect(files, 'every fixtures/plans/*.json is pinned').toEqual(Object.keys(LPINS.plans).sort());
    for (const f of files) {
      const pin = LPINS.plans[f];
      if (pin.errors) { expect(codesOf(JSON.parse(readFileSync(new URL(f, dir), 'utf8'))), `${f}: error list`).toEqual(pin.errors); continue; }
      const p = load(JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
      expect([hashOf(p), walkHash(p)], `${f}: plan.hash, walkHash`).toEqual([pin.plan_hash, pin.walk_hash]);
    }
    // populationHash of office-floor, seed 1, with wc.women_share 0 and 1.
    const base = PPINS.runs['office-floor.json'].config;
    expect(populationHash(OF, resolveConfig(merge(base, { parameters: { wc: { women_share: 0 } } }))), 'populationHash, women_share 0 vs 1').toEqual(populationHash(OF, resolveConfig(merge(base, { parameters: { wc: { women_share: 1 } } }))));
    // Generated runs (meta.configs.W, seeds 1–30): the women's-use share and the room of every WC dwell and line wait.
    const W = wDays();
    let n = 0, women = 0;
    for (const d of W) for (const [i, a] of d.actors.entries()) {
      expect(['women', 'men'], `seed ${d.seed}: actor ${i} has a washroom use`).toContain(a.use);
      n++; if (a.use === 'women') women++;
    }
    expect(n, 'generated actors over seeds 1–30').toBeGreaterThanOrEqual(1000);
    expect(Math.abs(women / n - 0.5), `women's-use share ${women} / ${n}`).toBeLessThanOrEqual(0.03);
    const wcAll = plan.rooms.find((r) => r.id === 'wc-all')!;
    const wcIds = new Set(plan.rooms.filter((r) => r.tag === 'wc').map((r) => r.id));
    const seen: Record<string, number> = {};
    for (const d of W) {
      // Preconditions of meta.expected_room_note (the 62.1 fallback cannot be reached): Open Plan West holds at most the
      // Washroom's ceiling, and there are no visitors.
      expect(d.actors.filter((a) => a.anchor === 'op-west').length, `seed ${d.seed}: Open Plan West ≤ the Washroom ceiling ${ceilingCapacity(wcAll)}`).toBeLessThanOrEqual(ceilingCapacity(wcAll));
      expect(d.actors.filter((a) => a.role === 'visitor').length, `seed ${d.seed}: no visitors`).toBe(0);
      const check = (actor: number, room: string, what: string) => {
        const a = d.actors[actor], exp = a.anchor ? M.expected_room[a.anchor]?.[a.use as string] : undefined;
        if (exp !== undefined) { expect(room, `seed ${d.seed}: ${what} of actor ${actor} (${a.anchor}, ${a.use})`).toBe(exp); seen[`${a.anchor}/${a.use}`] = (seen[`${a.anchor}/${a.use}`] ?? 0) + 1; }
        else expect([a.use, 'all'], `seed ${d.seed}: ${what} of actor ${actor} (no anchor) in a room it may use`).toContain(wcUse(plan.rooms.find((r) => r.id === room)));
      };
      for (const x of d.dwells) if (wcIds.has(x.room)) check(x.actor, x.room, `WC dwell at ${x.t0}`);
      for (const q of d.queues) { const room = q.queue.split('/')[0]; if (wcIds.has(room)) check(q.actor, room, `line wait ${q.queue} at ${q.t_join}`); }
    }
    expect(Object.keys(seen).sort(), 'WC visits seen for every (anchor room, use)').toEqual(['op-east/men', 'op-east/women', 'op-west/men', 'op-west/women']);
  });

  it('wc.fixture_lines_and_use_times', { timeout: 1_800_000 }, () => {
    const plan = load(WC_RAW);
    // (a) Scripted: 6 women's-use actors at Open Plan East desks, one WC trip each at 90, 92, …, 100 s into the 2-stall Women's
    // Room (nearest for women from Open Plan East, meta.expected_room). Snapshots every second.
    const desks = ['east-d14', 'east-d15', 'east-d16', 'east-d17', 'east-d18', 'east-d19'];
    const actors = desks.map((t) => ({ role: 'occupant', arrive_s: 0, entrance: 'e-street', agenda: [{ target: t }], depart: false, trips: false, wc_use: 'women' })) as ScriptedActor[];
    const s = createSim(plan, { preset: 'office', run: { seed: 1, duration_s: 1500, snapshot_every_s: 1, snapshot_offset_s: 0 }, population: { actors } } as any);
    desks.forEach((_, k) => { stepTo(s, 90 + 2 * k); s.spawn({ kind: 'wc', participants: [k], space: { tag: 'wc' } }); });
    runAll(s);
    const dt = s.config.run.dt_s, group = 'wc-women/wc', stalls = ['women-stall-1', 'women-stall-2'];
    expect(desks.map((_, k) => useOf(s, k)), 'stated wc_use').toEqual(Array(6).fill('women'));
    const qs = ofKind(s.events, 'queue').filter((q) => q.queue === group);
    expect(qs.map((q) => q.actor).sort(), `one ${group} queue record per actor`).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ofKind(s.events, 'queue').filter((q) => q.queue.includes('/') && q.queue !== group).map((q) => q.queue), 'no other fixture line').toEqual([]);
    expectFifo(qs, group);
    const uses = ofKind(s.events, 'dwell').filter((x) => x.room === 'wc-women');
    for (let k = 0; k < 6; k++) {
      const u = uses.filter((x) => x.actor === k);
      expect(u.length, `actor ${k}: one use of the Women's Room`).toBe(1);
      expect([stalls.includes(u[0].target ?? ''), u[0].posture], `actor ${k}: at a stall target, sitting (${u[0].target})`).toEqual([true, 'sitting']);
      expect(Math.abs(u[0].t1 - u[0].t0 - 189.1), `actor ${k}: women's-use stall time ${u[0].t1 - u[0].t0} vs 189.1 s`).toBeLessThanOrEqual(dt + 1e-9);
      expect(u[0].t0, `actor ${k}: uses its stall after it is served`).toBeGreaterThanOrEqual(qs.find((q) => q.actor === k)!.t_served - 1e-9);
    }
    for (const st of stalls) {
      const on = uses.filter((x) => x.target === st).sort((a, b) => a.t0 - b.t0);
      for (let i = 1; i < on.length; i++) expect(on[i].t0, `${st}: one user at a time`).toBeGreaterThanOrEqual(on[i - 1].t1 - 1e-9);
    }
    // Snapshots: the "<room id>/wc" key equals the number waiting (joined, not yet served); instants within dt of a join or a
    // service are skipped.
    const edges = qs.flatMap((q) => [q.t_join, q.t_served]);
    let most = 0, compared = 0;
    for (const snap of s.snapshots) {
      if (edges.some((t) => Math.abs(snap.t_s - t) <= dt + 1e-9)) continue;
      const waiting = qs.filter((q) => q.t_join <= snap.t_s && snap.t_s < q.t_served).length;
      expect(snap.queues[group] ?? 0, `snapshot at ${snap.t_s}: ${group}`).toBe(waiting);
      most = Math.max(most, waiting); compared++;
    }
    expect([compared > 0, most >= 1], 'snapshots taken during the wait').toEqual([true, true]);
    // (b) Generated (meta.configs.W, seeds 1–30, n ≥ 1000): men's-use visits to the Men's Room.
    const W = wDays();
    let n = 0, urinal = 0;
    for (const d of W) for (const x of d.dwells.filter((x) => x.room === 'wc-men')) {
      const kind = fixtureOf(plan, x.target);
      expect([d.actors[x.actor].use, ['wc', 'urinal'].includes(kind ?? '')], `seed ${d.seed}: Men's Room dwell of actor ${x.actor} at ${x.t0} (target ${x.target})`).toEqual(['men', true]);
      n++; if (kind === 'urinal') urinal++;
      if (d.cut(x)) continue;
      const use = x.t1 - x.t0;
      if (kind === 'urinal') expect([Math.abs(use - 45) <= d.dt + 1e-9, x.posture], `seed ${d.seed}: urinal dwell ${use} s, standing`).toEqual([true, 'standing']);
      else expect(Math.abs(use - 155), `seed ${d.seed}: men's-use stall dwell ${use} vs 155 s`).toBeLessThanOrEqual(d.dt + 1e-9);
    }
    expect(n, "men's-use visits to the Men's Room over seeds 1–30").toBeGreaterThanOrEqual(1000);
    expect(Math.abs(urinal / n - 0.57), `urinal share ${urinal} / ${n}`).toBeLessThanOrEqual(0.03);
    // "Washroom" (no fixture): dwells at its placesOf points, no two concurrent ones at a point, no line.
    const places = (placesOf(plan, { kind: 'room', id: 'wc-all' } as any) as any[]).map(ptOf);
    expect(places.length, 'Washroom places: max(1, ⌊10 / 5⌋)').toBe(2);
    let visits = 0;
    for (const d of W) {
      expect(d.queues.filter((q) => q.queue.startsWith('wc-all/')).map((q) => q.queue), `seed ${d.seed}: no line names the Washroom`).toEqual([]);
      const at = d.washroom.map((x) => {
        const j = places.findIndex((p) => Math.hypot(p[0] - x.at[0], p[1] - x.at[1]) <= 1e-3);
        expect(j, `seed ${d.seed}: Washroom dwell of actor ${x.actor} at ${x.t0} stands at (${x.at}), a place of ${JSON.stringify(places)}`).toBeGreaterThanOrEqual(0);
        return { ...x, j };
      });
      for (const a of at) for (const b of at) if (a !== b && a.j === b.j) expect(overlaps(a.t0, a.t1, b.t0, b.t1), `seed ${d.seed}: actors ${a.actor} and ${b.actor} share Washroom place ${a.j}`).toBe(false);
      visits += at.length;
    }
    expect(visits, 'Washroom dwells over seeds 1–30').toBeGreaterThan(0);
  });

  it('wc.places_without_fixtures', { timeout: 1_800_000 }, () => {
    // ARCH540 A scene config, seed 1, 07:00–19:00 (its WC rooms draw no fixtures, owner Q5).
    const s = arch1().sim, plan = s.plan;
    const wcs = plan.rooms.filter((r) => r.tag === 'wc');
    expect(wcs.map((r) => r.id).sort(), 'ARCH540 A WC rooms').toEqual(['L02-wc-men', 'L02-wc-women']);
    const places = new Map(wcs.map((r) => [r.id, (placesOf(plan, { kind: 'room', id: r.id } as any) as any[]).map(ptOf)]));
    // Hand: Women's 58.29 m² → 11 points, Men's 61.42 m² → 12 points (place_m2 5).
    for (const r of wcs) expect(places.get(r.id)!.length, `${r.id}: max(1, ⌊${r.area_m2.toFixed(2)} ÷ 5⌋) places`).toBe(Math.max(1, Math.floor(r.area_m2 / 5)));
    const dw = ofKind(s.events, 'dwell').filter((x) => places.has(x.room));
    expect(dw.length, 'WC dwells on the day').toBeGreaterThan(0);
    const at = dw.map((x) => {
      const p = midSlot(s, x), pts = places.get(x.room)!;
      const j = pts.findIndex((q) => Math.hypot(q[0] - p.x, q[1] - p.y) <= 1e-3);
      expect(j, `WC dwell of actor ${x.actor} in ${x.room} at ${x.t0} stands at (${p.x}, ${p.y}), a placesOf point`).toBeGreaterThanOrEqual(0);
      return { ...x, j };
    });
    const byPlace = new Map<string, typeof at>();
    for (const a of at) (byPlace.get(`${a.room}#${a.j}`) ?? byPlace.set(`${a.room}#${a.j}`, []).get(`${a.room}#${a.j}`)!).push(a);
    for (const [k, v] of byPlace) {
      v.sort((a, b) => a.t0 - b.t0);
      for (let i = 1; i < v.length; i++) expect(v[i].t0, `${k}: two concurrent WC dwells at one point`).toBeGreaterThanOrEqual(v[i - 1].t1 - 1e-9);
    }
    const named = new Set([...wcs, ...plan.rooms.filter((r) => r.tag === 'cafe-kitchen')].map((r) => r.id));
    expect(ofKind(s.events, 'queue').filter((q) => named.has(q.queue.split('/')[0])).map((q) => q.queue), 'no queue record names a WC room or the café').toEqual([]);
  });

  it('wc.privacy', { timeout: 1_800_000 }, () => {
    // ARCH540 A seed 1 (that run) and wc-rooms seed 1 (meta.configs.W): no encounter record of any kind involves an actor
    // located in a wc room at a recorded frame strictly inside its (t0, t1); gazeSamples never holds such an actor.
    const a = arch1();
    expect(a.gaze.slice(0, 5), `ARCH540 A: ${a.gaze.length} gaze samples in a wc room`).toEqual([]);
    const enc = encountersInWc(a.sim, wcLocator(a.sim.plan));
    expect(enc.slice(0, 5), `ARCH540 A: ${enc.length} encounter records with an actor in a wc room`).toEqual([]);
    const w1 = wDays()[0];
    expect(w1.seed).toBe(1);
    expect(w1.privacy.slice(0, 5), `wc-rooms seed 1: ${w1.privacy.length} gaze samples or encounters in a wc room`).toEqual([]);
  });

  it('kitchen.appliance_lines', { timeout: 1_800_000 }, () => {
    const plan = load(WC_RAW);
    // (a) Scripted drink trips: 5 actors at Open Plan East desks, one café trip each at 90, 92, …, 98 s (one drink fixture).
    const desks = ['east-d40', 'east-d41', 'east-d42', 'east-d43', 'east-d44'];
    const actors = desks.map((t) => ({ role: 'occupant', arrive_s: 0, entrance: 'e-street', agenda: [{ target: t }], depart: false, trips: false })) as ScriptedActor[];
    const s = createSim(plan, { preset: 'office', run: { seed: 1, duration_s: 1200 }, population: { actors } } as any);
    desks.forEach((_, k) => { stepTo(s, 90 + 2 * k); s.spawn({ kind: 'cafe-kitchen', participants: [k], space: { tag: 'cafe-kitchen' } }); });
    runAll(s);
    const dt = s.config.run.dt_s, group = 'cafe/drink';
    const qs = ofKind(s.events, 'queue').filter((q) => q.queue === group);
    expect(qs.map((q) => q.actor).sort(), `one ${group} queue record per drink trip`).toEqual([0, 1, 2, 3, 4]);
    expectFifo(qs, group);
    for (let k = 0; k < 5; k++) {
      const mine = ofKind(s.events, 'dwell').filter((x) => x.actor === k && x.t0 >= qs.find((q) => q.actor === k)!.t_served - 1e-9).sort((a, b) => a.t0 - b.t0);
      expect(mine.length, `actor ${k}: dwells after its drink line`).toBeGreaterThanOrEqual(2);
      const [drink, rest] = mine;
      expect([drink.target, drink.posture], `actor ${k}: first at the drink fixture, standing`).toEqual(['cafe-drink', 'standing']);
      expect(Math.abs(drink.t1 - drink.t0 - 30), `actor ${k}: drink ${drink.t1 - drink.t0} vs 30 s`).toBeLessThanOrEqual(dt + 1e-9);
      expect([rest.room, fixtureOf(plan, rest.target)], `actor ${k}: then a café place (target ${rest.target})`).toEqual(['cafe', undefined]);
      expect(Math.abs(rest.t1 - rest.t0 - 136), `actor ${k}: café place ${rest.t1 - rest.t0} vs 166 − 30 = 136 s`).toBeLessThanOrEqual(dt + 1e-9);
    }
    // (b) Generated (meta.configs.W, seeds 1–30, n ≥ 1000 café lunchers): heating share, 150 s at the microwave before the
    // lunch dwell, FIFO on "cafe/microwave".
    const W = wDays();
    let lunchers = 0, heated = 0;
    for (const d of W) {
      const lunches = d.events.filter((e) => e.event_kind === 'lunch');
      expect(lunches.length + d.lunchDrops, `seed ${d.seed}: every planned lunch ended inside the window (no lunch cut by the run end)`).toBe(d.plannedLunch);
      const microwave = d.dwells.filter((x) => x.target === 'cafe-microwave');
      let matched = 0;
      for (const e of lunches.filter((e) => e.space === 'cafe')) {
        const a = e.participants[0];
        // The lunch dwell: the actor's first café dwell away from a fixture that starts at or after the record's t0 (− dt);
        // its heating, if any, is the dwell right before it.
        const mine = d.dwells.filter((x) => x.actor === a).sort((p, q) => p.t0 - q.t0);
        const li = mine.findIndex((x) => x.room === 'cafe' && fixtureOf(plan, x.target) === undefined && x.t0 >= e.t0 - d.dt - 1e-9);
        expect(li, `seed ${d.seed}: actor ${a}: the lunch dwell of ${e.event_id} (t0 ${e.t0})`).toBeGreaterThanOrEqual(0);
        lunchers++;
        const prev = li > 0 ? mine[li - 1] : undefined;
        if (prev?.target !== 'cafe-microwave') continue;
        heated++; matched++;
        expect(prev.t1, `seed ${d.seed}: actor ${a}: heats before its lunch dwell`).toBeLessThanOrEqual(mine[li].t0 + 1e-9);
        if (!d.cut(prev)) expect([Math.abs(prev.t1 - prev.t0 - 150) <= d.dt + 1e-9, prev.posture], `seed ${d.seed}: actor ${a}: heating ${prev.t1 - prev.t0} s vs 150 s, standing`).toEqual([true, 'standing']);
      }
      expect(matched, `seed ${d.seed}: every microwave use comes right before a café lunch dwell`).toBe(microwave.length);
      expectFifo(d.queues.filter((q) => q.queue === 'cafe/microwave'), `seed ${d.seed}: cafe/microwave`);
    }
    expect(lunchers, 'café lunchers over seeds 1–30').toBeGreaterThanOrEqual(1000);
    expect(Math.abs(heated / lunchers - 0.5), `heating share ${heated} / ${lunchers}`).toBeLessThanOrEqual(0.03);
  });

  it('wc.code_minimum', () => {
    const K = ['level', 'L', 'persons_per_sex', 'wcs_per_sex', 'urinals_max', 'lavatories_per_sex'];
    const pick = (rows: any[]) => rows.map((r) => Object.fromEntries(K.map((k) => [k, r[k]])));
    const table = M.code_minimum.per_sex_table as Record<string, number>;
    expect(Object.keys(table).map(Number), 'persons in the table check').toEqual([0, 1, 25, 26, 50, 51, 100, 101, 150, 151]);
    for (const [p, n] of Object.entries(table)) expect(wcsPerSex(Number(p)), `WCs per sex for ${p} persons`).toBe(n);
    expect(pick(codeMinimum(load(WC_RAW))), 'wc-rooms.json').toEqual(M.code_minimum['wc-rooms']);
    expect(pick(codeMinimum(load(ARCH_A))), 'ARCH540 A').toEqual(M.code_minimum['arch540-a-private-offices']);
  });

  it('model_fixes.deterministic_and_restorable', { timeout: 1_800_000 }, () => {
    expect(KEYFRAME_VERSION, 'keyframe version').toBe(7);
    // Instants come from the first run's records; the second run takes the keyframes on its way (keyframe() is read-only,
    // §3.2) and must equal the first byte for byte; each keyframe restored into a new createSim that has run the same prefix
    // (stepped to the keyframe's instant) gives the rest exactly. Same-prefix restore (owner 2026-11-03, "Same-prefix
    // restore"): §3.2, keyframe option A, promises identity within the producing Sim or one that has run the same prefix,
    // not in a fresh Sim, where the §7 route cache can differ.
    const cases: { name: string; plan: Plan; cfg: any; first: Sim; at: [string, number | undefined][] }[] = [];
    {
      const first = arch1().sim, ev = eventsOf(first.events);
      const out = ev.find((e) => e.event_kind === 'lunch' && e.space === 'outside');
      const meet = ev.find((e) => e.event_kind === 'meeting' && !has(e, 'dropped') && e.t0 >= hourToSim(first.config, 14) - 1e-9 && e.t1 - e.t0 > 600);
      cases.push({ name: 'ARCH540 A', plan: first.plan, cfg: withSeed(SCENE, 1), first, at: [['during a lunch out', out && (out.t0 + out.t1) / 2], ['during a 14:00 meeting', meet && meet.t0 + 300]] });
    }
    {
      const plan = load(WC_RAW), cfg = withSeed(M.configs.D, 1), first = runAll(createSim(plan, cfg));
      const line = ofKind(first.events, 'queue').find((q) => /\/(wc|urinal|drink|microwave)$/.test(q.queue) && q.t_served - q.t_join >= 2);
      const heat = ofKind(first.events, 'dwell').find((x) => x.target === 'cafe-microwave');
      cases.push({ name: 'wc-rooms', plan, cfg, first, at: [['while an actor waits in a fixture line', line && line.t_join + 1], ['during heating', heat && (heat.t0 + heat.t1) / 2]] });
    }
    for (const c of cases) {
      for (const [what, t] of c.at) expect(t, `${c.name}: an instant ${what}`).toBeDefined();
      const second = createSim(c.plan, c.cfg), keys: [string, number, ArrayBuffer][] = [];
      for (const [what, t] of [...c.at].sort((a, b) => a[1]! - b[1]!)) {
        stepTo(second, t!);
        const kf = second.keyframe();
        expect(new Float64Array(kf.slice(0))[0], `${c.name}: keyframe version ${what}`).toBe(7);
        keys.push([what, t!, kf]);
      }
      runAll(second);
      expect(Buffer.compare(Buffer.from(second.log.bytes()), Buffer.from(c.first.log.bytes())), `${c.name}: two runs, frames byte-identical`).toBe(0);
      expect(Buffer.compare(Buffer.from(JSON.stringify(second.events)), Buffer.from(JSON.stringify(c.first.events))), `${c.name}: two runs, events byte-identical`).toBe(0);
      const fb = c.first.frame_stride * Float32Array.BYTES_PER_ELEMENT, bytesA = c.first.log.bytes();
      for (const [what, t, kf] of keys) {
        const k = new Float64Array(kf.slice(0)), y = createSim(c.plan, c.cfg);
        expect(y, `${c.name} ${what}: a new Sim object`).not.toBe(second);
        stepTo(y, t); // the same prefix as the Sim that produced the keyframe (§3.2, keyframe option A)
        y.restore(kf);
        runAll(y);
        // y keeps its own prefix frames, so the whole log has the continuous run's count; the frames after the keyframe are
        // compared.
        expect(y.log.count, `${c.name} ${what}: frame count after restore`).toBe(c.first.log.count);
        expect(Buffer.compare(Buffer.from(y.log.bytes().subarray(k[2] * fb)), Buffer.from(bytesA.subarray(k[2] * fb))), `${c.name} ${what}: frames after the keyframe`).toBe(0);
        expect(y.events.slice(k[3]), `${c.name} ${what}: events after the keyframe`).toEqual(c.first.events.slice(k[3]));
        expect(y.snapshots.slice(k[4]), `${c.name} ${what}: snapshots after the keyframe`).toEqual(c.first.snapshots.slice(k[4]));
        expect(y.accumulators, `${c.name} ${what}: accumulators`).toEqual(c.first.accumulators);
      }
    }
  });

  it('model_fixes.untouched_unchanged', { timeout: 1_800_000 }, () => {
    // (a) typical-floor-single and residential-floor (legacy-equivalent config), seed 1, 1 h: SHA-256 of frames + events and
    // of the canonical run record equal the pins (fixtures/programmes/pins.json, the baselines at this gate-author commit).
    for (const f of ['typical-floor-single.json', 'residential-floor.json']) {
      const pin = PPINS.runs[f], cfg = f === 'residential-floor.json' ? legacyEquivalent(pin.config) : structuredClone(pin.config);
      const s = runAll(createSim(load(fx('plans/' + f)), cfg));
      expect([sha(Buffer.from(s.log.bytes())), sha(Buffer.from(JSON.stringify(s.events))), sha(canonRecord(s))], `${f}: SHA-256 of frames, events, canonical run record`)
        .toEqual([pin.frames_sha256, pin.events_sha256, pin.run_record_sha256]);
    }
    // (b) resolveConfig / configHash of every preset and pinned run config equal the pins.
    for (const [p, pin] of Object.entries<any>(PPINS.presets)) {
      const rc = resolveConfig(structuredClone(pin.partial));
      expect(omitResidential(rc), `preset ${p}: resolved config`).toEqual(dec(pin.resolved));
      if (pin.residential !== undefined) expect((rc as any).residential, `preset ${p}: residential block`).toEqual(pin.residential);
      expect(configHash(rc), `preset ${p}: config.hash`).toBe(pin.config_hash);
    }
    for (const [f, pin] of Object.entries<any>(PPINS.runs)) {
      const rc = resolveConfig(f === 'residential-floor.json' ? legacyEquivalent(pin.config) : structuredClone(pin.config));
      expect(omitResidential(rc), `${f}: resolved run config`).toEqual(dec(pin.resolved));
      expect(configHash(rc), `${f}: config.hash`).toBe(pin.config_hash);
    }
    // (c) meeting.per_person_day, wc or kitchen stated at their library values (§2: 1; 0.5, 1.22, 0.57, 45; 30, 0.5, 150):
    // frames + events equal the unstated run's; only config.hash differs.
    const LIB_VALUES = [
      { meeting: { per_person_day: 1 } },
      { wc: { women_share: 0.5, women_factor: 1.22, urinal_share: 0.57, urinal_s: 45 } },
      { kitchen: { drink_s: 30, heat_share: 0.5, heat_s: 150 } },
    ];
    for (const f of ['office-floor.json', 'arch540-a-private-offices.json']) {
      const plan = load(fx('plans/' + f)), base = PPINS.runs[f].config;
      const s0 = runAll(createSim(plan, structuredClone(base)));
      const rec0 = JSON.parse(canonRecord(s0));
      for (const v of LIB_VALUES) {
        const cfg = merge(base, { parameters: v }), s1 = runAll(createSim(plan, cfg)), tag = `${f} with ${JSON.stringify(v)}`;
        expect(Buffer.compare(Buffer.from(s1.log.bytes()), Buffer.from(s0.log.bytes())), `${tag}: frames`).toBe(0);
        expect(Buffer.compare(Buffer.from(JSON.stringify(s1.events)), Buffer.from(JSON.stringify(s0.events))), `${tag}: events`).toBe(0);
        const rec1 = JSON.parse(canonRecord(s1));
        expect(rec1.config.hash, `${tag}: config.hash differs`).not.toBe(rec0.config.hash);
        delete rec1.config.hash;
        expect(rec1, `${tag}: run record apart from config.hash`).toEqual({ ...rec0, config: (({ hash: _h, ...r }) => r)(rec0.config) });
        expect(configHash(resolveConfig(cfg)), `${tag}: configHash`).not.toBe(configHash(resolveConfig(structuredClone(base))));
      }
    }
  });
});
