// P6 step-1 gate: thresholds, grade levels, exits (spec §13 P6 "Thresholds, grade levels, exits, counting lines, import",
// owner 2026-10-22, D1–D10, step 1; contract §1.2 Thresholds / levels[].grade / entrances[].exit / count_lines, §1.3 rules 2,
// 4, 6, 13, §7, §10, §11 egress exit points, §11.1; tolerances §12). Lines here: thresholds.legacy_plans_unchanged,
// thresholds.loader_rules, thresholds.walk_crossing_by_kind, thresholds.opening_no_cap, thresholds.steps_ramp_time_and_wheelchair,
// thresholds.sight_by_kind, levels.multi_grade_loader, egress.street_exits_counted. (countline.* is p6-countlines.test.ts,
// import.* is packages/ui/test/p6-import.test.ts, analyzer.* is tools/rhino/test_thresholds.py.)
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/thresholds/*`.
// Housing amendment 1 (owner 2026-10-27; spec §13 "Housing (R14 step 3)", "Gate-author amendments" 1): the residential-floor
// frames + events pin is kept, re-pointed to the legacy-equivalent config (fixtures/housing/legacy-equivalent.json:
// `residential.start_at_home: false`, every residential rate 0), which reproduces the pre-step-3 population, agenda and
// journeys; its plan.hash and walkHash pins stay.
//
// API assumed (spec §6 names; shapes as read here, recorded in the gate-author report):
//   loadPlan(json): Plan | LoaderError[]  — rule 13: `kind`, kind-only fields, levels[].grade, entrances[].exit and
//     `count_lines` are on the loaded plan only when the file states them (as stated); the four legacy door defaults
//     (width_m, swing, leaf_into_path, access_controlled) and `rooms` are still written into every door entry.
//   resolveThreshold(door).kind — the resolved kind ("door" when unstated).
//   isGrade(level: Level): boolean · isExit(entrance: Entrance): boolean
//   exitPoints(plan, spatial, level): { exit, threshold, point }[] — `spatial` = designSpatial(plan, config) (grids, graph,
//     router; the object `exitDoors` takes today).
//   Walk grid, room graph, gaze, VGA, sim and run records as in the P1–P6 gates (buildGrid, reachable, buildSpatial().graph,
//   createGaze / encodeGaze, vga(grid1m), lineOfSight, createSim, sim.events / sim.snapshots / sim.warnings / sim.log).
//   Unreachable destination (unmet precondition): as built, a `W_NO_ROUTE actor <id> …` warning and the actor leaves the run.
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DIRS, accessRank, applyVariant, buildGrid, buildSpatial, cellOf, centre, coreAccess, createGaze, createSim, createStreams,
  decodeFrame, designSpatial, encodeGaze, exitPoints, gazeSamples, generatePopulation, hashOf, isExit, isGrade, isTransit,
  isDwelling, lineOfSight, loadPlan, reachable, resolveConfig, resolveThreshold, tripOf, variantHash, vga, walkHash,
  type GazeOutput, type GazeSample, type LoaderError, type PartialRunConfig, type Plan, type Sim, type WalkGrid,
} from '../src/index';

// ---------- fixtures ----------
const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const codesOf = (r: unknown) => (isErrors(r) ? r.map((e) => e.code) : []);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const frameBytes = (s: Sim) => Buffer.from(s.log.bytes());
const eventBytes = (s: Sim) => Buffer.from(JSON.stringify(s.events));

/** Pins retired pending re-pin: a marked value is skipped, every other value is still checked; a later gate-author amendment
 * re-pins it on the head that passes gate-run. First used for the vertical correction (owner 2026-10-24, correction to ca51906,
 * re-pinned in f97eb00); now the model fixes (owner 2026-11-03; spec §13 P6 "Model fixes", gate-author amendment 1). */
const RETIRED_REASON = 'model fixes (owner 2026-11-03)';
const retiredPin = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || !('retired_pending_repin' in v)) return false;
  expect((v as any).retired_pending_repin, 'retired pin reason').toBe(RETIRED_REASON);
  return true;
};
const checkPin = (actual: unknown, pin: unknown, msg: string) => { if (!retiredPin(pin)) expect(actual, msg).toEqual(pin); };
const runAll = (s: Sim) => { while (!s.done) s.step(); return s; };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Legacy-equivalent config (spec §2.3; housing amendment 1): `residential.start_at_home: false` and every residential rate
 * (`rate_keys` of fixtures/housing/legacy-equivalent.json) 0 at the path where the resolved config holds it. Before the
 * housing build the resolved config has no `residential` block, so only start_at_home is added (inert). */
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
const runConfigOf = (f: string, pin: any) => (LE.runs.includes(f) ? legacyEquivalent(pin.config) : structuredClone(pin.config));
type P = [number, number];
const DT = 0.1;
const PASSABLE = new Set(['door', 'opening', 'steps', 'ramp']);
/** Passable by the stated file (§1.2): no kind (a door) or a passable kind. Read from the JSON, not from the implementation. */
const statedPassable = (d: any) => d.kind === undefined || PASSABLE.has(d.kind);

// ---------- independent 2D geometry ----------
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Intersection point of segments a–b and c–d, endpoints inclusive (±1e-9), or null (parallel ⇒ null). */
function hit(a: P, b: P, c: P, d: P): P | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-15) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? [a[0] + t * rx, a[1] + t * ry] : null;
}
function distPointSeg(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}
function moves(g: WalkGrid): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < g.nx * g.ny; i++)
    for (let d = 0; d < 8; d++) if (g.nbr[i] & (1 << d)) out.push([i, i + DIRS[d][1] * g.nx + DIRS[d][0]]);
  return out;
}

// ---------- gaze helpers (as p6-elements.test.ts) ----------
type Tick = { t_s: number; samples: GazeSample[] };
const gazeConfig = () => resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, seek: { p_regular: 0 } } } as any);
function runTicks(plan: Plan, ticks: Tick[]): GazeOutput {
  const g = createGaze(plan, gazeConfig());
  for (const t of ticks) g.observe(t.t_s, t.samples);
  return g.result();
}
const level0 = (out: GazeOutput) => {
  const l = out.levels.find((x) => x.id === 'L00');
  if (!l) throw new Error(`no gaze level L00 (levels: ${out.levels.map((x) => x.id).join(', ')})`);
  return l;
};

// ---------- threshold-cases plans ----------
const TC = fx('thresholds/threshold-cases.json');
const caseByName = (n: string) => TC.cases.find((c: any) => c.name === n);
const twoRoom = (c: any) => ({ ...structuredClone(TC.base), doors: [...structuredClone(TC.base.doors), { ...structuredClone(TC.threshold), ...structuredClone(c.fields) }] });
const plainWall = () => structuredClone(TC.base);

describe('P6 step 1: thresholds, grade levels, exits (spec §13 P6)', () => {
  it('thresholds.legacy_plans_unchanged', { timeout: 1_800_000 }, () => {
    const PINS = fx('thresholds/legacy-pins.json');
    // (a) Every fixtures/plans/*.json is pinned; plan.hash and walkHash equal the pins; no-entrance keeps its error list;
    // nothing gains kind / grade / exit / count_lines.
    const dir = new URL('plans/', FX);
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    expect(files, 'every fixtures/plans/*.json is pinned (a new plan needs a gate-author amendment)').toEqual(Object.keys(PINS.plans).sort());
    let loaded = 0;
    for (const f of files) {
      const raw = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
      const pin = PINS.plans[f], r = loadPlan(structuredClone(raw));
      if (pin.errors) { expect(codesOf(r), `${f}: error list`).toEqual(pin.errors); continue; }
      expect(isErrors(r), `${f}: loads (${errText(r)})`).toBe(false);
      const p = r as Plan;
      loaded++;
      expect(hashOf(p), `${f}: plan.hash`).toBe(pin.plan_hash);
      expect(walkHash(p), `${f}: walkHash`).toBe(pin.walk_hash);
      for (const d of p.doors) expect(has(d, 'kind'), `${f}: doors/${d.id} gains no kind`).toBe(false);
      for (const l of p.levels) expect(has(l, 'grade'), `${f}: levels/${l.id} gains no grade`).toBe(false);
      for (const e of p.entrances) expect(has(e, 'exit'), `${f}: entrances/${e.id} gains no exit`).toBe(false);
      expect(has(p, 'count_lines'), `${f}: gains no count_lines`).toBe(false);
    }
    expect(loaded, 'every pinned plan without an error list loaded').toBe(Object.values<any>(PINS.plans).filter((x) => !x.errors).length);

    // (b) Seed 1, 1 h: SHA-256 of frames and of events equal the pins (config read from the pins file; residential-floor
    // under the legacy-equivalent config, housing amendment 1).
    expect(Object.keys(PINS.runs).sort()).toEqual(['arch540-a-private-offices.json', 'arch540-b-open-benching.json', 'office-floor.json',
      'residential-floor.json', 'typical-floor-no-entrance.json', 'typical-floor-single.json']);
    const today: Record<string, [string, string]> = {}; // this head's logs: (c) compares against them while a pin is retired
    for (const [f, pin] of Object.entries<any>(PINS.runs)) {
      const sim = runAll(createSim(load(fx('plans/' + f)), runConfigOf(f, pin)));
      today[f] = [sha(frameBytes(sim)), sha(eventBytes(sim))];
      checkPin(sim.log.count, pin.frames, `${f}: frames`);
      checkPin(sim.events.length, pin.events, `${f}: events`);
      checkPin(sha(frameBytes(sim)), pin.frames_sha256, `${f}: SHA-256 of frames`);
      checkPin(sha(eventBytes(sim)), pin.events_sha256, `${f}: SHA-256 of events`);
    }

    // (c) office-floor encodeGaze (gaze pass observing every recorded frame) equals the pin.
    {
      const f = 'office-floor.json', pin = PINS.gaze[f], plan = load(fx('plans/' + f));
      const sim = createSim(plan, structuredClone(pin.config)), g = createGaze(plan, sim.config);
      let seen = 0, frames = sim.log.count;
      while (!sim.done) {
        sim.step();
        for (; seen < sim.events.length; seen++) g.event(sim.events[seen]);
        if (sim.log.count === frames) continue;
        frames = sim.log.count;
        g.observe(sim.t, gazeSamples(sim));
      }
      checkPin(sha(frameBytes(sim)), pin.frames_sha256, 'office-floor with gaze: frames');
      checkPin(sha(eventBytes(sim)), pin.events_sha256, 'office-floor with gaze: events');
      // The gaze pin's config is the run pin's config plus gaze.enabled; observing changes no byte (both pins were equal).
      const { gaze: _g, ...plain } = pin.config;
      expect(plain, 'gaze pin config = run pin config + gaze').toEqual(PINS.runs[f].config);
      expect([sha(frameBytes(sim)), sha(eventBytes(sim))], 'office-floor with gaze: frames, events = the run without gaze').toEqual(today[f]);
      checkPin(sha(encodeGaze(g.result())), pin.encode_gaze_sha256, 'office-floor: SHA-256 of encodeGaze');
    }

    // (d) Every variant_hash and base.plan_hash of fixtures/whatif/edit-lists.json and fixtures/plan-edits/edit-cases.json
    // still resolves: the bases hash as pinned, the variant hashes are unchanged, and no variant is refused for its base.
    for (const [rel, b] of Object.entries<any>(PINS.edit_bases)) expect(hashOf(load(fx(rel))), `${rel}: plan.hash`).toBe(b.plan_hash);
    const L = fx('whatif/edit-lists.json'), WP = fx('plan-edits/whatif-pins.json');
    const B = load(fx(L.base));
    expect(hashOf(B)).toBe(WP.base_plan_hash);
    for (const l of L.lists) {
      const pin = WP.lists[l.name];
      const v = { variant_version: '1.0', id: l.name, name: l.why, base: { plan_id: B.id, plan_hash: l.base_plan_hash ?? WP.base_plan_hash }, edits: structuredClone(l.edits) };
      expect(variantHash(v as any), `edit-lists ${l.name}: variant_hash`).toBe(pin.variant_hash);
      const r = applyVariant(B, v as any);
      if (pin.error) expect(codesOf(r), `edit-lists ${l.name}: error`).toEqual(pin.error);
      else expect(isErrors(r), `edit-lists ${l.name}: applies (${errText(r)})`).toBe(false);
    }
    const C = fx('plan-edits/edit-cases.json');
    for (const c of [...C.valid, ...C.invalid]) {
      const b = PINS.edit_bases[c.base], raw = fx(c.base), base = load(structuredClone(raw));
      const v = { variant_version: '1.0', id: c.name, name: c.name, base: { plan_id: b.plan_id, plan_hash: b.plan_hash }, edits: structuredClone(c.edits) };
      expect(variantHash(v as any), `edit-cases ${c.name}: variant_hash`).toBe(PINS.edit_cases[c.name].variant_hash);
      if (c.stated === 'none' || c.stated === 'mismatch') continue; // those cases are about the stated file, not the base
      const r = applyVariant(base, v as any, structuredClone(raw));
      expect(codesOf(r).filter((x) => x === 'E_VARIANT_BASE' || x === 'E_VARIANT_STATED'), `edit-cases ${c.name}: resolves against its base (${errText(r)})`).toEqual([]);
      if (C.valid.includes(c)) expect(isErrors(r), `edit-cases ${c.name}: applies (${errText(r)})`).toBe(false);
    }
  });

  it('thresholds.loader_rules', () => {
    const LC = fx('thresholds/loader-cases.json');
    const build = (c: any) => {
      const doc = structuredClone(LC[c.base]);
      for (const [k, v] of Object.entries<any>(c.add ?? {})) doc[k] = [...(doc[k] ?? []), ...structuredClone(v)];
      for (const [k, v] of Object.entries<any>(c.set ?? {})) doc[k] = structuredClone(v);
      for (const [arr, byId] of Object.entries<any>(c.merge ?? {}))
        for (const [id, f] of Object.entries<any>(byId)) {
          const e = doc[arr].find((x: any) => x.id === id);
          if (!e) throw new Error(`${c.name}: no ${arr}/${id} in ${c.base}`);
          Object.assign(e, structuredClone(f));
        }
      return doc;
    };
    // Both bases load as they are.
    for (const b of ['base', 'base_typical']) expect(isErrors(loadPlan(structuredClone(LC[b]))), `${b} loads`).toBe(false);
    const required = ['E_THRESHOLD_KIND', 'E_THRESHOLD_FIELD', 'E_DANGLING_DOOR', 'E_GRADE', 'E_EXIT', 'E_COUNT_LINE', 'E_DUPLICATE_ID', 'E_REF'];
    for (const k of required) expect(LC.invalid.some((c: any) => c.code === k), `fixture has a ${k} case`).toBe(true);
    expect(LC.invalid.filter((c: any) => c.code === 'E_THRESHOLD_FIELD').length).toBe(3);

    // Each invalid case returns exactly its code.
    for (const c of LC.invalid) {
      const r = loadPlan(build(c));
      expect(isErrors(r), `${c.name}: rejected`).toBe(true);
      expect([...new Set(codesOf(r))], `${c.name}: exactly ${c.code} [${errText(r)}]`).toEqual([c.code]);
    }

    // Valid cases: one-room glazed / half on a non-grade level get [a, "outside"]; stated fields loaded as stated, no default
    // written in (only `rooms` and the four legacy door defaults are written into a door entry).
    const written = new Set<string>(LC.meta.loader_written_door_keys);
    for (const c of LC.valid) {
      const doc = build(c), p = load(structuredClone(doc));
      for (const d of doc.doors) {
        const got: any = p.doors.find((x) => x.id === d.id);
        expect(got, `${c.name}: doors/${d.id} loaded`).toBeDefined();
        for (const [k, v] of Object.entries(d)) if (k !== 'rooms') expect(got[k], `${c.name}: doors/${d.id}.${k} as stated`).toEqual(v);
        for (const k of Object.keys(got)) expect(has(d, k) || written.has(k), `${c.name}: doors/${d.id}.${k} written by the loader`).toBe(true);
        expect(resolveThreshold(got).kind, `${c.name}: doors/${d.id} resolved kind`).toBe(d.kind ?? 'door');
      }
      for (const [id, rooms] of Object.entries<any>(c.outside)) expect(p.doors.find((x) => x.id === id)!.rooms, `${c.name}: doors/${id}.rooms`).toEqual(rooms);
      for (const l of doc.levels) {
        const got: any = p.levels.find((x) => x.id === l.id);
        for (const k of Object.keys(got)) expect(has(l, k), `${c.name}: levels/${l.id}.${k} written by the loader`).toBe(true);
        expect(got.grade, `${c.name}: levels/${l.id}.grade as stated`).toEqual(l.grade);
      }
      for (const e of doc.entrances) {
        const got: any = p.entrances.find((x) => x.id === e.id);
        expect(has(got, 'exit'), `${c.name}: entrances/${e.id}.exit present only when stated`).toBe(has(e, 'exit'));
        if (has(e, 'exit')) expect(got.exit).toBe(e.exit);
      }
      if (doc.count_lines) expect((p as any).count_lines, `${c.name}: count_lines as stated`).toEqual(doc.count_lines);
      else expect(has(p, 'count_lines'), `${c.name}: no count_lines key`).toBe(false);
    }
  });

  it('thresholds.walk_crossing_by_kind', { timeout: 600_000 }, () => {
    const cell = TC.meta.walk_cell_m, tol = 0.01 + cell / 2; // ε + cell/2 (§7)
    expect(TC.cases.map((c: any) => c.name)).toEqual(['door', 'opening', 'steps', 'ramp', 'glazed', 'half']);
    for (const c of TC.cases) {
      const raw = twoRoom(c), p = load(structuredClone(raw)), passable = TC.passable.includes(c.name);
      expect(passable, `${c.name}: fixture passable list = §1.2`).toBe(PASSABLE.has(c.fields.kind));
      // BFS A → B on the walk grid.
      const g = buildGrid(p, 'L00', cell);
      const seen = reachable(g, cellOf(g, TC.meta.a_point));
      expect(seen[cellOf(g, TC.meta.b_point)] === 1, `${c.name}: B reachable from A`).toBe(passable);
      // Every grid edge that crosses a room boundary does so within ε + cell/2 of a passable threshold joining its two rooms.
      const rooms = p.rooms.filter((r) => r.level === 'L00');
      const pass = raw.doors.filter(statedPassable).map((d: any) => ({ seg: d.segment as [P, P], rooms: p.doors.find((x) => x.id === d.id)!.rooms }));
      let crossing = 0;
      for (const [i, j] of moves(g)) {
        const a = centre(g, i) as P, b = centre(g, j) as P;
        const ra = p.rooms[g.room[i]].id, rb = p.rooms[g.room[j]].id;
        for (const r of rooms)
          for (let k = 0; k < r.polygon.length; k++) {
            const q = hit(a, b, r.polygon[k] as P, r.polygon[(k + 1) % r.polygon.length] as P);
            if (!q) continue;
            crossing++;
            const ok = pass.some((t: any) => ((t.rooms[0] === ra && t.rooms[1] === rb) || (t.rooms[0] === rb && t.rooms[1] === ra)) && distPointSeg(q, t.seg[0], t.seg[1]) <= tol + 1e-9);
            if (!ok) expect.fail(`${c.name}: move ${a}→${b} (${ra}→${rb}) crosses the boundary of ${r.id} at ${q} away from a passable threshold joining them`);
          }
      }
      expect(crossing > 0, `${c.name}: some move crosses the shared wall`).toBe(passable);
      // Room-graph edges between A and B = the passable thresholds.
      const graph = buildSpatial(p, { walk_cell_m: cell }).graph;
      const ab = graph.edges.filter((e) => [e.a, e.b].sort().join() === 'A,B').map((e) => e.via);
      expect(ab, `${c.name}: room-graph edges A–B`).toEqual(passable ? ['t'] : []);
      // Crowd A → B: door_crossing records only for passable kinds; door queue records only for kind "door".
      const actors = Array.from({ length: 30 }, (_, i) => ({ arrive_s: i * 0.1, agenda: [{ level: 'L00', point: [12 + (i % 6), 1 + (i % 5)] as P, dwell_s: 5 }], depart: false }));
      const sim = runAll(createSim(p, { run: { seed: 1, dt_s: DT, duration_s: 120, walk_cell_m: cell, record_every_steps: 50 }, parameters: { speed: { free_sd_mps: 0 }, stair: { free_sd_mps: 0 } }, population: { actors } } as PartialRunConfig));
      const crossings = sim.events.filter((e: any) => e.kind === 'door_crossing' && e.door === 't');
      const queues = sim.events.filter((e: any) => e.kind === 'queue' && e.queue === 't');
      if (passable) expect(new Set(crossings.map((e: any) => e.actor)).size, `${c.name}: every actor has a door_crossing record of t`).toBe(30);
      else expect(crossings.length, `${c.name}: no door_crossing record of t`).toBe(0);
      if (c.name === 'door') expect(queues.length, 'door: the crowd queues at the 1.0 m door').toBeGreaterThan(0);
      else expect(queues.length, `${c.name}: no door queue record for t`).toBe(0);
    }
  });

  it('thresholds.opening_no_cap', { timeout: 600_000 }, () => {
    const OP = fx('thresholds/opening-pinch.json'), M = OP.meta, id = M.threshold;
    expect(OP.door.doors.find((d: any) => d.id === id)).toMatchObject({ segment: [[10, 4.5], [10, 5.5]], kind: 'door' });
    expect(OP.opening.doors.find((d: any) => d.id === id)).toMatchObject({ segment: [[10, 4.5], [10, 5.5]], kind: 'opening' });
    for (const y of [4.5, 5.5]) expect(Number.isInteger(y / M.walk_cell_m), `pinch end y = ${y} on a walk-cell boundary`).toBe(true);
    expect(OP.one_room.rooms.length).toBe(1);
    expect(OP.one_room.obstacles.map((o: any) => o.segment)).toEqual([[[10, 0], [10, 4.5]], [[10, 5.5], [10, 10]]]);
    const pinch = (raw: any) => {
      const actors = Array.from({ length: M.actors }, (_, i) => ({
        arrive_s: i * 0.1,
        agenda: [{ level: 'L00', point: [5 + (i % 4), 1 + (Math.floor(i / 4) % 9)] as P, dwell_s: 0 }, { level: 'L00', point: [11 + (i % 9), 1 + (Math.floor(i / 9) % 9)] as P }],
        depart: false,
      }));
      return runAll(createSim(load(structuredClone(raw)), {
        run: { seed: 1, dt_s: DT, duration_s: 150, walk_cell_m: M.walk_cell_m, record_every_steps: 1, snapshot_every_s: 5, snapshot_offset_s: 0 },
        parameters: { speed: { free_sd_mps: 0 } }, population: { actors },
      } as PartialRunConfig));
    };
    /** Rate from the frames: each actor's first recorded step from x < 10 to x >= 10 (active in both frames). */
    const frameRate = (sim: Sim, what: string) => {
      const first = new Map<number, number>();
      let prev = decodeFrame(sim.log.frames, 0, sim.max_actors);
      for (let k = 1; k < sim.log.count; k++) {
        const cur = decodeFrame(sim.log.frames, k, sim.max_actors);
        cur.actors.forEach((q, a) => { const p = prev.actors[a]; if (p.state !== 0 && q.state !== 0 && !first.has(a) && p.x < 10 && q.x >= 10) first.set(a, cur.t_s); });
        prev = cur;
      }
      const t = [...first.values()].sort((x, y) => x - y);
      expect(t.length, `${what}: every actor passes the pinch`).toBe(M.actors);
      return (t.length - 1) / (t[t.length - 1] - t[0]);
    };
    // Door: P4 rate from its door_crossing records, in [2.0, 2.25] p/s; the cap is active (queue records, a snapshot key).
    const d = pinch(OP.door);
    const t = d.events.filter((e: any) => e.kind === 'door_crossing' && e.door === id).map((e: any) => e.t as number);
    expect(t.length).toBe(M.actors);
    const doorRate = ((t.length - 1) / (t[t.length - 1] - t[0])) * M.pinch_width_m;
    expect(doorRate, 'door flow [p/s]').toBeGreaterThanOrEqual(M.door_band_p_per_s[0]);
    expect(doorRate, 'door flow [p/s]').toBeLessThanOrEqual(M.door_band_p_per_s[1]);
    expect(d.events.filter((e: any) => e.kind === 'queue' && e.queue === id).length, 'door: queue records').toBeGreaterThan(0);
    expect(d.snapshots.some((s) => has(s.queues, id)), 'door: a snapshot queues key').toBe(true);
    // Opening: no door queue record, no snapshot queues key; flow = the one-room pinch's ± 10 %.
    const o = pinch(OP.opening);
    expect(o.events.filter((e: any) => e.kind === 'queue' && e.queue === id), 'opening: no door queue record').toEqual([]);
    expect(o.snapshots.length).toBeGreaterThan(20);
    expect(o.snapshots.filter((s) => has(s.queues, id)).map((s) => s.t_s), 'opening: no snapshot queues key').toEqual([]);
    const one = pinch(OP.one_room);
    const ro = frameRate(o, 'opening'), r1 = frameRate(one, 'one room');
    expect(Math.abs(ro - r1), `opening ${ro.toFixed(3)} p/s vs one-room pinch ${r1.toFixed(3)} p/s`).toBeLessThanOrEqual(M.tolerance_rel * r1);
  });

  it('thresholds.steps_ramp_time_and_wheelchair', { timeout: 300_000 }, () => {
    const raw = fx('thresholds/steps-ramp.json'), M = raw.meta;
    const without = (id: string) => ({ ...structuredClone(raw), doors: raw.doors.filter((d: any) => d.id !== id) });
    const variants: Record<string, any> = { 'steps-only': without('t-ramp'), 'ramp-only': without('t-steps'), both: structuredClone(raw) };
    const config = (actors: object[]): PartialRunConfig => ({
      run: { seed: 1, dt_s: DT, duration_s: 120, walk_cell_m: M.walk_cell_m, record_every_steps: 1 },
      parameters: { speed: { free_sd_mps: 0 }, stair: { free_sd_mps: 0 } }, // 1.34 m/s walking, 0.48 m/s stair speed exactly
      population: { actors },
    } as PartialRunConfig);
    const actor0 = (s: Sim) => decodeFrame(s.frame(), 0, s.max_actors).actors[0];
    for (const kind of ['steps', 'ramp'] as const) {
      const k = M[kind];
      expect(k.horiz_m).toBeCloseTo(dist(k.from, k.goal), 12);
      const sim = createSim(load(variants[k.plan]), config([{ arrive_s: 0, entrance: k.entrance, agenda: [{ level: 'L00', point: k.goal, dwell_s: 10 }] }]));
      // Travel time = steps whose end state is a transit state (1–5) until the actor first dwells (P2 method).
      let n = 0, arrived = false;
      while (!sim.done && !arrived) { sim.step(); const a = actor0(sim); if (isTransit(a.state)) n++; if (isDwelling(a.state)) arrived = true; }
      expect(arrived, `${kind}: the actor arrives`).toBe(true);
      expect(Math.abs(n * DT - k.time_s), `${kind}: travel time ${n * DT} s vs ${k.time_s} s`).toBeLessThanOrEqual(DT + 1e-9);
      expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
      if (kind === 'steps') {
        // State 5 frames at the crossing point, for length_m / 0.48 ± dt.
        let held = 0;
        for (let i = 0; i < sim.log.count; i++) {
          const a = decodeFrame(sim.log.frames, i, sim.max_actors).actors[0];
          if (a.state !== 5) continue;
          held++;
          expect(dist([a.x, a.y], k.crossing_point), `steps: state-5 frame ${i} at (${a.x}, ${a.y}), the crossing point`).toBeLessThanOrEqual(0.01);
          expect(a.level, 'steps: same level').toBe(0);
        }
        expect(Math.abs(held * DT - k.length_m / k.stair_mps), `steps: ${held} state-5 frames vs ${k.length_m} / 0.48 s`).toBeLessThanOrEqual(DT + 1e-9);
      }
    }
    // Wheelchair: takes the ramp when both exist (an unimpaired actor on the same trip takes the steps).
    const goal = M.steps.goal as P;
    const both = runAll(createSim(load(variants.both), config([
      { arrive_s: 0, entrance: 'eS', impaired: true, agenda: [{ level: 'L00', point: goal, dwell_s: 10 }], depart: false },
      { arrive_s: 5, entrance: 'eS', agenda: [{ level: 'L00', point: goal, dwell_s: 10 }], depart: false },
    ])));
    const via = (s: Sim, actor: number) => s.events.filter((e: any) => e.kind === 'door_crossing' && e.actor === actor).map((e: any) => e.door as string);
    expect(both.warnings.filter((w) => w.startsWith('W_NO_ROUTE')), 'both: every route found').toEqual([]);
    expect(via(both, 0), 'wheelchair crosses the ramp').toContain('t-ramp');
    expect(via(both, 0), 'wheelchair never crosses the steps').not.toContain('t-steps');
    expect(via(both, 1), 'control actor crosses the steps').toContain('t-steps');
    let reached = false;
    for (let i = 0; i < both.log.count; i++) { const a = decodeFrame(both.log.frames, i, both.max_actors).actors[0]; if (a.state !== 0 && dist([a.x, a.y], goal) < 0.3) reached = true; }
    expect(reached, 'wheelchair reaches the goal in B').toBe(true);
    // Steps the only link: the wheelchair's destination is unreachable (unmet precondition).
    const only = runAll(createSim(load(variants['steps-only']), config([{ arrive_s: 0, entrance: 'eS', impaired: true, agenda: [{ level: 'L00', point: goal, dwell_s: 10 }], depart: false }])));
    expect(only.warnings.some((w) => /^W_NO_ROUTE actor 0 /.test(w)), `steps only: W_NO_ROUTE for the wheelchair actor [${only.warnings.join(' | ')}]`).toBe(true);
    expect(via(only, 0), 'steps only: no crossing').toEqual([]);
    for (let i = 0; i < only.log.count; i++) { const a = decodeFrame(only.log.frames, i, only.max_actors).actors[0]; if (a.state !== 0) expect(a.x, `steps only: frame ${i} stays in A`).toBeLessThan(10); }
  });

  it('thresholds.sight_by_kind', () => {
    const ticks: Tick[] = TC.samples.ticks;
    const mass = ticks.reduce((s, t) => s + t.samples.length, 0) * 0.5; // sample_s 0.5 (§2.7 default)
    expect(mass).toBe(1);
    const merged = (kind: string) => load({ ...structuredClone(TC.merged), obstacles: [...structuredClone(TC.merged.obstacles), ...structuredClone(TC.equivalent[kind])] });
    const bCells = (fl: any) => {
      const out: number[] = [];
      for (let row = 0; row < fl.rows; row++) for (let col = 0; col < fl.cols; col++) if (fl.x0 + col * fl.cell_m >= 10 - 1e-9) out.push(row * fl.cols + col);
      return out;
    };
    const sumAt = (a: ArrayLike<number>, idx: number[]) => idx.reduce((s, i) => s + a[i], 0);
    // Plain wall: B holds 0 look-s.
    const plain = level0(runTicks(load(plainWall()), ticks));
    const bIdx = bCells(plain.G.floor);
    expect(bIdx.length).toBeGreaterThan(0);
    for (const i of bIdx) expect(plain.G.floor.look_s[i], `plain wall: B floor cell ${i}`).toBe(0);
    expect(sumAt(plain.G.floor.look_s, [...plain.G.floor.look_s.keys()]), 'plain wall: A floor is looked at').toBeGreaterThan(0);
    // Each kind vs the one-room drawing with the equivalent element: per floor cell ≤ 1e-4 of sample mass; E in view ≤ 1e-9.
    for (const c of TC.cases) {
      const a = level0(runTicks(load(twoRoom(c)), ticks)), b = level0(runTicks(merged(c.name), ticks));
      const fa = a.G.floor, fb = b.G.floor;
      expect([fa.x0, fa.y0, fa.cols, fa.rows, fa.cell_m], `${c.name}: same floor grid`).toEqual([fb.x0, fb.y0, fb.cols, fb.rows, fb.cell_m]);
      let worst = 0, at = -1;
      for (let i = 0; i < fa.look_s.length; i++) { const d = Math.abs(fa.look_s[i] - fb.look_s[i]) / mass; if (d > worst) { worst = d; at = i; } }
      expect(worst, `${c.name}: worst floor cell ${at}: ${fa.look_s[at]} vs ${fb.look_s[at]}`).toBeLessThanOrEqual(1e-4);
      const ea = a.E.desks.k1.passers.in_view, eb = b.E.desks.k1.passers.in_view;
      expect(Math.abs(ea - eb), `${c.name}: E in view of k1 ${ea} vs ${eb}`).toBeLessThanOrEqual(1e-9 * mass);
      // Non-vacuous: through the threshold the walker looks into B in the one-room drawing (every kind but half's low part).
      expect(sumAt(fb.look_s, bIdx), `${c.name}: B floor seen in the one-room drawing`).toBeGreaterThan(0);
    }
    // VGA (1.0 m grid, §7): B cells visible from A cells for passable kinds only.
    const vgaOf = (raw: any) => {
      const g = buildGrid(load(raw), 'L00', 1.0);
      let pairs = 0;
      const ids = [...Array(g.nx * g.ny).keys()].filter((i) => g.walkable[i]);
      for (const i of ids) for (const j of ids) { const p = centre(g, i), q = centre(g, j); if (p[0] < 10 && q[0] > 10 && lineOfSight(g, p, q)) pairs++; }
      return { pairs, hh: vga(g) };
    };
    const wall = vgaOf(plainWall());
    expect(wall.pairs, 'plain wall: no B cell visible from A').toBe(0);
    for (const c of TC.cases) {
      const v = vgaOf(twoRoom(c)), passable = TC.passable.includes(c.name);
      if (passable) {
        expect(v.pairs, `${c.name}: B cells visible from A`).toBeGreaterThan(0);
        expect(Buffer.compare(Buffer.from(v.hh.buffer), Buffer.from(wall.hh.buffer)), `${c.name}: VGA differs from the plain wall`).not.toBe(0);
      } else {
        expect(v.pairs, `${c.name}: no B cell visible from A`).toBe(0);
        expect(Buffer.compare(Buffer.from(v.hh.buffer), Buffer.from(wall.hh.buffer)), `${c.name}: VGA equals the plain wall's`).toBe(0);
      }
    }
  });

  it('levels.multi_grade_loader', { timeout: 600_000 }, () => {
    const raw = fx('thresholds/two-grade.json'), M = raw.meta;
    expect(raw.levels.map((l: any) => [l.id, l.kind, l.grade])).toEqual([['L00', 'ground', undefined], ['L01', 'typical', true]]);
    const r = loadPlan(structuredClone(raw));
    expect(isErrors(r), `two-grade loads with no error (${errText(r)})`).toBe(false);
    const p = r as Plan;
    for (const l of p.levels) expect(isGrade(l), `levels/${l.id} is a grade level`).toBe(true);
    for (const [id, rooms] of Object.entries<any>(M.outside_doors)) expect(p.doors.find((d) => d.id === id)!.rooms, `doors/${id}.rooms`).toEqual(rooms);
    // 1000 arrivals split by arrival_share ± 10 % per entrance.
    const cfg = resolveConfig(structuredClone(M.arrivals.config));
    const { actors } = generatePopulation(p, cfg, createStreams(cfg.run.seed));
    expect(actors.length).toBeGreaterThanOrEqual(M.arrivals.min_actors);
    const count: Record<string, number> = {};
    for (const a of actors) count[a.entrance!] = (count[a.entrance!] ?? 0) + 1;
    expect(Object.keys(count).sort()).toEqual(Object.keys(M.arrivals.shares).sort());
    for (const [id, share] of Object.entries<number>(M.arrivals.shares)) {
      const want = share * actors.length;
      expect(Math.abs(count[id] - want), `${id}: ${count[id]} arrivals vs ${want}`).toBeLessThanOrEqual(0.1 * want);
    }
    // Each actor's first active frame is on its entrance's level.
    const levelOfEntrance = (id: string) => p.entrances.find((e) => e.id === id)!.level;
    const scripted = actors.map((a, i) => ({ arrive_s: i * 1.0, entrance: a.entrance, agenda: [{ level: levelOfEntrance(a.entrance!), point: [2 + (i % 16), 1 + (i % 8)] as P, dwell_s: 1 }], depart: true }));
    const sim = createSim(p, { preset: 'office', run: { seed: 3, dt_s: DT, duration_s: actors.length + 120, walk_cell_m: 0.5, record_every_steps: 100_000 }, parameters: { speed: { free_sd_mps: 0 } }, population: { actors: scripted } } as PartialRunConfig);
    const first = new Int32Array(sim.max_actors).fill(-1);
    let pending = scripted.length;
    while (!sim.done && pending > 0) {
      sim.step();
      const f = sim.frame();
      for (let i = 0; i < scripted.length; i++) if (first[i] < 0 && f[2 + 6 * i + 5] !== 0) { first[i] = f[2 + 6 * i + 2]; pending--; }
    }
    const levelIds = p.levels.map((l) => l.id);
    const wrong = scripted.map((a, i) => ({ i, want: levelOfEntrance(a.entrance!), got: first[i] < 0 ? '(never active)' : levelIds[first[i]] })).filter((x) => x.got !== x.want);
    expect(wrong.slice(0, 5), `actors first active off their entrance's level (${wrong.length} of ${scripted.length})`).toEqual([]);
    // The same file without grade on L01: its one-room street door is dangling.
    const noGrade = structuredClone(raw);
    delete noGrade.levels[1].grade;
    expect(codesOf(loadPlan(noGrade)), 'without grade on L01').toContain('E_DANGLING_DOOR');
  });

  it('egress.street_exits_counted', { timeout: 600_000 }, () => {
    const raw = fx('thresholds/two-grade.json'), E = raw.meta.egress;
    const cfg = resolveConfig(structuredClone(E.config));
    const pointKey = (x: any) => `${x.exit}|${x.threshold}|${x.point[0].toFixed(9)},${x.point[1].toFixed(9)}`;
    /** Route length from every target to the nearest exit point of its level (walk-grid route, §11). */
    const egress = (plan: Plan) => {
      const sp = designSpatial(plan, cfg), out: Record<string, number> = {}, pts: Record<string, any[]> = {};
      for (const l of plan.levels) pts[l.id] = exitPoints(plan, sp, l.id);
      for (const t of plan.targets) {
        const li = plan.levels.findIndex((l) => l.id === t.level);
        let best = Infinity;
        for (const x of pts[t.level]) {
          const r = sp.router.route({ level: li, p: t.point }, { level: li, p: x.point }, { access: accessRank('occupant'), no_stair: false });
          if (r) best = Math.min(best, tripOf(r, cfg, sp.graph).m);
        }
        out[t.id] = best;
      }
      return { out, pts };
    };
    const check = (plan: Plan, hand: Record<string, number>, exits: Record<string, any[]>, label: string) => {
      const { out, pts } = egress(plan);
      for (const l of Object.keys(exits)) expect(pts[l].map(pointKey).sort(), `${label}: exitPoints on ${l}`).toEqual(exits[l].map(pointKey).sort());
      expect(Object.keys(out).sort()).toEqual(Object.keys(hand).sort());
      for (const [id, m] of Object.entries(hand)) expect(Math.abs(out[id] - m), `${label}: ${id} egress ${out[id]} m vs hand ${m} m`).toBeLessThanOrEqual(1e-6);
    };
    // Street entrances are exits (kind street ⇒ exit true by default).
    const p = load(structuredClone(raw));
    for (const e of p.entrances) expect(isExit(e), `entrances/${e.id} is an exit`).toBe(true);
    check(p, E.hand_m, E.exit_points, 'street + stair exits');
    // exit: false on both street entrances ⇒ the exit-stair-only values.
    const closed = structuredClone(raw);
    for (const e of closed.entrances) e.exit = false;
    const q = load(closed);
    for (const e of q.entrances) expect(isExit(e), `entrances/${e.id} with exit: false`).toBe(false);
    const stairOnly = Object.fromEntries(Object.entries<any[]>(E.exit_points).map(([l, xs]) => [l, xs.filter((x) => x.exit === 'st')]));
    check(q, E.stair_only_m, stairOnly, 'exit stair only');
    // ARCH540 A / B: egress keys (per-level exit_m, per-desk exit.m) and exit points equal their pins.
    const PINS = fx('thresholds/legacy-pins.json').egress;
    for (const [f, pin] of Object.entries<any>(PINS)) {
      const plan = load(fx('plans/' + f)), c = resolveConfig(structuredClone(pin.config)), sp = designSpatial(plan, c);
      const ca = coreAccess(plan, c, sp);
      expect(ca.levels.map((l) => ({ level: l.level, exit_m: l.exit_m })), `${f}: per-level egress`).toEqual(pin.levels);
      expect(Object.fromEntries(ca.rows.map((r) => [r.anchor, r.exit ? r.exit.m : null])), `${f}: per-desk egress`).toEqual(pin.rows);
      for (const [l, xs] of Object.entries<any[]>(pin.exit_points))
        expect(exitPoints(plan, sp, l).map(pointKey).sort(), `${f}: exitPoints on ${l}`).toEqual(xs.map((x) => pointKey({ exit: x.link, threshold: x.door, point: x.point })).sort());
    }
  });
});
