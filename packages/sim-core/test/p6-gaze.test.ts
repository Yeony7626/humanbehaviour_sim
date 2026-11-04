// P6 gaze gate (spec §13 P6 "Gaze", owner 2026-10-20; contract §11.1, parameters §2.7, tolerances §12, API §6).
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/gaze/*`.
//
// API assumed (spec §6 names; the shapes below are what this file reads — the spec names G / E contents, not field names):
//   gazeSamples(sim: Sim): GazeSample[]                       read-only, one per active actor on a level in the run
//   createGaze(plan: Plan, config: RunConfig): { observe(t_s, samples), event(rec: EventRecord), result(): GazeOutput }
//   encodeGaze(out: GazeOutput): Uint8Array
//   GazeSample = { id: number; x: number; y: number; level: string /* level id */; heading_rad: number; state: number;
//                  role: 'occupant' | 'visitor' | 'staff'; lead_xy?: [number, number]; remaining_m?: number }
//   GazeOutput = { gaze_version: '1.0'; run: {plan_hash, config_hash, seed, build_hash}; gaze_hash; sample_s;
//                  levels: { id; person_s: Record<Kind, number>; G; E; checks }[] }
//     Kind   = 'walk' | 'seek' | 'stand' | 'seat' | 'meeting'
//     G.floor     = { x0, y0, cell_m, cols, rows, look_s: ArrayLike<number> }   row-major, cell (col, row) covers
//                   [x0 + col·cell_m, x0 + (col+1)·cell_m] × [y0 + row·cell_m, y0 + (row+1)·cell_m], index row·cols + col
//     G.faces     = { id; room; a: [x, y]; b: [x, y]; facade: boolean; z_bins: ArrayLike<number> /* all viewers, 0.1 m bins 0..ceiling_m */ }[]
//     G.ceiling   = Record<room_id, number>      G.obstacles = Record<obstacle_id, number>
//     G.totals    = Record<Kind, Record<Bucket, number>>, Bucket = floor wall facade ceiling furniture worksurface
//                   people_near people_far void task phone meeting (§11.1 "totals and shares per viewer kind")
//     E.desks     = Record<target_id, { passers: { in_view; looked_toward }; seated: { in_view; looked_toward } }>
//   config: RunConfig.gaze (§2.7 names: enabled, sample_s, max_m, head_pitch_deg, seek.p_regular, seat.p_task, …).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildGrid, configHash, createGaze, createSim, encodeGaze, gazeSamples, lineOfSight, loadPlan, resolveConfig, roomAt,
  type EventRecord, type GazeOutput, type GazeSample, type LoaderError, type PartialRunConfig, type Plan, type RunConfig, type Sim,
} from '../src/index';

// ---------- fixtures ----------
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, import.meta.url), 'utf8'));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
type Tick = { t_s: number; samples: GazeSample[] };

/** Fixture runs: default `gaze` block (§2.7) with the gaze pass on, plus the overrides a gate line states. */
const gazeConfig = (gaze: Record<string, unknown> = {}): RunConfig => resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, ...gaze } });

function runTicks(plan: Plan, config: RunConfig, ticks: Tick[]): GazeOutput {
  const g = createGaze(plan, config);
  for (const t of ticks) g.observe(t.t_s, t.samples);
  return g.result();
}
const levelOf = (out: GazeOutput, id: string) => {
  const l = out.levels.find((x) => x.id === id);
  if (!l) throw new Error(`no gaze level ${id} in output (levels: ${out.levels.map((x) => x.id).join(', ')})`);
  return l;
};
const sum = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
const sumValues = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((s, x) => s + x, 0);

const KINDS = ['walk', 'seek', 'stand', 'seat', 'meeting'] as const;
const BUCKETS = ['floor', 'wall', 'facade', 'ceiling', 'furniture', 'worksurface', 'people_near', 'people_far', 'void', 'task', 'phone', 'meeting'] as const;
const SAMPLED_STATES = new Set([1, 2, 3, 6, 7]); // §11.1 viewers; 0, 4, 5 are not sampled
const SAMPLE_S = 0.5; // §2.7 gaze.sample_s default = every recorded frame (dt 0.1 × record_every_steps 5)
const P_TASK = 0.8; // §2.7 gaze.seat.p_task
const D2R = Math.PI / 180;

// ---------- truncated-normal oracle (§13 flat-wall and seated formulas; §12 "the tol covers Φ / erf approximations") ----------
/** erfc to ~1e-15 relative: positive-term series for 0 ≤ x < 2.5, Lentz continued fraction beyond; erfc(−x) = 2 − erfc(x). */
function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2.5) {
    // erf(x) = 2/√π · e^{−x²} · Σ_{n≥0} 2ⁿ x^{2n+1} / (1·3·…·(2n+1))
    let term = x, s = x;
    for (let n = 1; n < 200; n++) { term *= (2 * x * x) / (2 * n + 1); s += term; if (term < 1e-17 * s) break; }
    return 1 - (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * s;
  }
  // erfc(x) = e^{−x²}/√π · 1 / (x + (1/2) / (x + 1 / (x + (3/2) / (x + …))))
  const tiny = 1e-300;
  let f = x, C = x, D = 0;
  for (let n = 1; n < 500; n++) {
    const a = n / 2;
    D = x + a * D; if (Math.abs(D) < tiny) D = tiny; D = 1 / D;
    C = x + a / C; if (Math.abs(C) < tiny) C = tiny;
    const delta = C * D; f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / f;
}
const Phi = (z: number) => 0.5 * erfc(-z / Math.SQRT2);
/** CDF (in degrees) of N(mu, sd) truncated to [lo, hi] and renormalised (§2.7 `elev_window_deg`). */
function truncCdf(mu: number, sd: number, lo: number, hi: number) {
  const pLo = Phi((lo - mu) / sd), Z = Phi((hi - mu) / sd) - pLo;
  return (eDeg: number) => (eDeg <= lo ? 0 : eDeg >= hi ? 1 : (Phi((eDeg - mu) / sd) - pLo) / Z);
}
/** §2.7 fan: offsets −cut … +cut in az_step_deg steps, weights ∝ exp(−o² / 2σ_h²) normalised over the fan. */
function fan(stepDeg: number, cutDeg: number, sigmaHDeg: number) {
  const a: number[] = [];
  for (let k = -Math.round(cutDeg / stepDeg); k <= Math.round(cutDeg / stepDeg); k++) a.push(k * stepDeg);
  const w = a.map((o) => Math.exp(-(o * o) / (2 * sigmaHDeg * sigmaHDeg)));
  const W = w.reduce((s, x) => s + x, 0);
  return { a, w: w.map((x) => x / W) };
}

// ---------- office-floor, seed 1, 1 h: a plain run and a run observed by the gaze pass (shared by two gate lines) ----------
type Call = { kind: 'event'; rec: EventRecord } | { kind: 'observe'; t_s: number; samples: GazeSample[] };
interface OfficeHour {
  plan: Plan; plain: Sim; gazed: Sim; out: GazeOutput; calls: Call[];
  /** Σ sample_s over frame actors in states 1–3, 6, 7, per level id (from the frames, not from gazeSamples). */
  framePersonS: Record<string, number>;
  /** Frame ticks where gazeSamples' sampled-state actors (id, level, state) differ from the frame's. */
  sampleMismatches: string[];
  /**
   * Model-fixes gate-author amendment 4 (owner 2026-11-03; spec §13 P6 "Model fixes", §9.1 C5 privacy): as framePersonS and
   * sampleMismatches, with frame actors located in a `wc` room (roomAt on the frame position) left out — gazeSamples never
   * holds them. gaze.mass_conserved reads these two.
   */
  framePersonSNoWc: Record<string, number>;
  sampleMismatchesNoWc: string[];
}
const OFFICE_RAW = fx('plans/office-floor.json');
/**
 * 09:00–10:00 (a 1 h window inside the occupied day, arrivals at the window start), k_meas 1 and the fixture's k_user
 * (`meta.p3`, P = 20, as the P3 / P4 office tests) so both levels have walkers, standers and sitters; dt 0.1 ×
 * record_every_steps 5 = sample_s 0.5. The plain run has no `gaze` block; the observed run has `gaze.enabled`.
 */
const officeConfig = (gaze?: Record<string, unknown>): PartialRunConfig => ({
  preset: 'office',
  run: { seed: 1, dt_s: 0.1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 10 * 3600 } },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: OFFICE_RAW.meta.p3.k_user },
  ...(gaze ? { gaze } : {}),
});
let officeCache: OfficeHour | undefined;
function officeHour(): OfficeHour {
  if (officeCache) return officeCache;
  const plan = load(OFFICE_RAW);
  const plain = createSim(plan, officeConfig());
  while (!plain.done) plain.step();

  const gazed = createSim(plan, officeConfig({ enabled: true }));
  const gaze = createGaze(plan, gazed.config);
  const calls: Call[] = [];
  const framePersonS: Record<string, number> = {};
  const sampleMismatches: string[] = [];
  const framePersonSNoWc: Record<string, number> = {};
  const sampleMismatchesNoWc: string[] = [];
  const levelIds = gazed.levels.map((l) => l.id);
  let seen = 0, frames = gazed.log.count;
  while (!gazed.done) {
    gazed.step(); // one step at a time: observe at every frame tick (§3 `gaze` message: the adapter observes at each sample_s tick)
    for (; seen < gazed.events.length; seen++) {
      const rec = gazed.events[seen];
      gaze.event(rec);
      calls.push({ kind: 'event', rec: structuredClone(rec) });
    }
    if (gazed.log.count === frames) continue;
    frames = gazed.log.count;
    const samples = gazeSamples(gazed);
    gaze.observe(gazed.t, samples);
    calls.push({ kind: 'observe', t_s: gazed.t, samples: structuredClone(samples) });
    // Truth from the §3.1 frame: [t, active, (x, y, level_index, speed, heading, state) × max_actors].
    const f = gazed.frame(), fromFrame: string[] = [], fromFrameNoWc: string[] = [];
    for (let i = 0; i < gazed.max_actors; i++) {
      const o = 2 + 6 * i, state = f[o + 5];
      if (!SAMPLED_STATES.has(state)) continue;
      const lv = levelIds[f[o + 2]];
      framePersonS[lv] = (framePersonS[lv] ?? 0) + SAMPLE_S;
      fromFrame.push(`${i}@${lv}:${state}`);
      if (plan.rooms[roomAt(plan, f[o + 2], f[o], f[o + 1])]?.tag === 'wc') continue;
      framePersonSNoWc[lv] = (framePersonSNoWc[lv] ?? 0) + SAMPLE_S;
      fromFrameNoWc.push(`${i}@${lv}:${state}`);
    }
    const fromSamples = samples.filter((s) => SAMPLED_STATES.has(s.state)).map((s) => `${s.id}@${s.level}:${s.state}`);
    if (fromFrame.sort().join() !== fromSamples.sort().join()) sampleMismatches.push(`t=${gazed.t}: frame [${fromFrame.join(' ')}] vs samples [${fromSamples.join(' ')}]`);
    if (fromFrameNoWc.sort().join() !== fromSamples.join()) sampleMismatchesNoWc.push(`t=${gazed.t}: frame outside wc rooms [${fromFrameNoWc.join(' ')}] vs samples [${fromSamples.join(' ')}]`);
  }
  officeCache = { plan, plain, gazed, out: gaze.result(), calls, framePersonS, sampleMismatches, framePersonSNoWc, sampleMismatchesNoWc };
  return officeCache;
}
const eventBytes = (s: Sim) => Buffer.from(JSON.stringify(s.events));

describe('P6 gaze (spec §13 P6 Gaze)', () => {
  it('gaze.deterministic_and_read_only', { timeout: 900_000 }, () => {
    // (a) Same samples + events + plan + gaze block computed twice ⇒ encodeGaze bytes equal (hand-written batches).
    const two = load(fx('gaze/two-rooms-wall.json'));
    const ticks: Tick[] = fx('gaze/two-rooms-wall.samples.json').ticks;
    const b1 = encodeGaze(runTicks(two, gazeConfig(), ticks)), b2 = encodeGaze(runTicks(two, gazeConfig(), ticks));
    expect(b1.length).toBeGreaterThan(0);
    expect(Buffer.compare(Buffer.from(b1), Buffer.from(b2))).toBe(0);

    // (b) office-floor, seed 1, 1 h: gazeSamples + observe at every frame tick change no byte of frames or events.
    const h = officeHour();
    expect(h.plain.log.count).toBeGreaterThan(7000); // 3600 s / 0.5 s frames
    expect(h.gazed.log.count).toBe(h.plain.log.count);
    expect(Buffer.compare(Buffer.from(h.gazed.log.bytes()), Buffer.from(h.plain.log.bytes()))).toBe(0);
    expect(Buffer.compare(eventBytes(h.gazed), eventBytes(h.plain))).toBe(0);
    expect(h.plain.events.length).toBeGreaterThan(100);
    // …and the observed run's gaze output is itself reproducible: the same calls into a fresh pass give the same bytes.
    const replay = createGaze(h.plan, h.gazed.config);
    for (const c of h.calls) { if (c.kind === 'event') replay.event(c.rec); else replay.observe(c.t_s, c.samples); }
    const e1 = encodeGaze(h.out), e2 = encodeGaze(replay.result());
    expect(h.out.levels.reduce((s, l) => s + KINDS.reduce((t, k) => t + l.person_s[k], 0), 0)).toBeGreaterThan(0);
    expect(e1.length).toBeGreaterThan(0);
    expect(Buffer.compare(Buffer.from(e1), Buffer.from(e2))).toBe(0);

    // (c) config.hash equal with no gaze block, the default one and a non-default one (§2.6: the gaze block is left out).
    expect(h.gazed.runRecord().config.hash).toBe(h.plain.runRecord().config.hash);
    const none = configHash(resolveConfig(officeConfig()));
    const resolvedDefault = resolveConfig(officeConfig()).gaze; // the full default block as resolved
    const explicitDefault = {
      enabled: false, sample_s: 0.5, max_m: 30, ceiling_m: 2.7, furniture_top_m: 0.75, az_step_deg: 2, elev_window_deg: [-40, 35],
      head_pitch_deg: 0, near_m: 4, in_view_deg: 100, floor_cell_m: 0.5, face_chunk_m: 2, z_bin_m: 0.1, u_bin_m: 0.25,
      zone_cell_m: 0.5, target_z_m: 1.2, walk: { lead_s: 1.0 }, stand: { phone_down: 0.3 }, seat: { p_task: 0.8 },
      seek: { duration_s: 1.5, p_regular: 0.1, entry_m: 5, final_m: 10, branch_degree: 3 },
    };
    const nonDefault = { enabled: true, max_m: 20, head_pitch_deg: -5, walk: { lead_s: 0.5 }, seat: { p_task: 0.6 }, seek: { p_regular: 0.5, duration_s: 3 } };
    expect(resolvedDefault).toBeDefined();
    expect(configHash(resolveConfig(officeConfig(resolvedDefault as Record<string, unknown>)))).toBe(none);
    expect(configHash(resolveConfig(officeConfig(explicitDefault)))).toBe(none);
    expect(configHash(resolveConfig(officeConfig(nonDefault)))).toBe(none);
  });

  it('gaze.flat_wall_height_distribution', () => {
    // Oracle self-check against published values (erf(1), erfc(3), Φ(−5)).
    expect(Math.abs(1 - erfc(1) - 0.8427007929497149)).toBeLessThan(1e-15);
    expect(Math.abs(erfc(3) / 2.209049699858544e-5 - 1)).toBeLessThan(1e-13);
    expect(Math.abs(Phi(-5) / 2.866515718791939e-7 - 1)).toBeLessThan(1e-12);

    const raw = fx('gaze/flat-wall.json'), plan = load(raw);
    const cases: { d: number; ticks: Tick[] }[] = fx('gaze/flat-wall.samples.json').cases;
    const F = truncCdf(-10, 8, -40, 35); // walk: eye elevation −10° + head_pitch 0, σ_v 8°, window [−40°, +35°]
    const { a, w } = fan(2, 60, 15); // walk: az_step 2°, cut ±60°, σ_h 15°
    expect(a.length).toBe(61);
    const eye = 1.6, ceiling = 2.7, zBin = 0.1, nBins = Math.round(ceiling / zBin); // 27 bins
    const entrance = raw.doors.find((d: any) => d.id === raw.entrances[0].door).segment;
    const mid = [(entrance[0][0] + entrance[1][0]) / 2, (entrance[0][1] + entrance[1][1]) / 2];
    expect(cases.map((c) => c.d)).toEqual([2, 4, 8]);

    for (const { d, ticks } of cases) {
      // The batch is what the line describes: one occupant walker, heading = azimuth centre, d from the wall y = 12.
      const all = ticks.flatMap((t) => t.samples);
      expect(new Set(all.map((s) => s.id)).size).toBe(1);
      for (const s of all) {
        expect(s.state).toBe(2); expect(s.role).toBe('occupant');
        expect(12 - s.y).toBeCloseTo(d, 12);
        expect(Math.atan2(s.lead_xy![1] - s.y, s.lead_xy![0] - s.x)).toBeCloseTo(s.heading_rad, 12);
        expect(Math.hypot(s.x - mid[0], s.y - mid[1])).toBeGreaterThan(0.51);
      }
      const mass = all.length * SAMPLE_S;
      const L = levelOf(runTicks(plan, gazeConfig({ seek: { p_regular: 0 } }), ticks), 'L00');

      // Expected shares from the §13 closed form.
      const fl = a.reduce((s, ak, k) => s + w[k] * F(Math.atan((-eye * Math.cos(ak * D2R)) / d) / D2R), 0);
      const ce = a.reduce((s, ak, k) => s + w[k] * (1 - F(Math.atan(((ceiling - eye) * Math.cos(ak * D2R)) / d) / D2R)), 0);
      const bins = Array.from({ length: nBins }, (_, b) => {
        const z0 = b * zBin, z1 = (b + 1) * zBin;
        return a.reduce((s, ak, k) => {
          const c = Math.cos(ak * D2R);
          return s + w[k] * (F(Math.atan(((z1 - eye) * c) / d) / D2R) - F(Math.atan(((z0 - eye) * c) / d) / D2R));
        }, 0);
      });
      // The in-test oracle agrees with the fixture's independent hand calc (Simpson, 6 decimals).
      const hand = raw.meta.expected[String(d)];
      expect(Math.abs(fl - hand.floor)).toBeLessThan(1e-6);
      expect(Math.abs(ce - hand.ceiling)).toBeLessThan(1e-6);
      bins.forEach((x, b) => expect(Math.abs(x - hand.bins[b]), `hand bin ${b}`).toBeLessThan(1e-6));
      expect(Math.abs(fl + ce + bins.reduce((s, x) => s + x, 0) - 1)).toBeLessThan(1e-12);

      // Measured: every wall face of the level summed per height bin (the fan only reaches the north wall), floor cells, ceilings.
      const wall = new Float64Array(nBins);
      for (const f of L.G.faces) {
        expect(f.z_bins.length, `face ${f.id} bins`).toBe(nBins);
        for (let b = 0; b < nBins; b++) wall[b] += f.z_bins[b];
      }
      for (let b = 0; b < nBins; b++) {
        expect(Math.abs(wall[b] / mass - bins[b]), `d=${d} m, bin [${(b * zBin).toFixed(1)}, ${((b + 1) * zBin).toFixed(1)}] m: share ${wall[b] / mass} vs ${bins[b]}`).toBeLessThanOrEqual(1e-4);
      }
      const floor = sum(L.G.floor.look_s) / mass, ceil = sumValues(L.G.ceiling) / mass;
      expect(Math.abs(floor - fl), `d=${d} m floor share ${floor} vs ${fl}`).toBeLessThanOrEqual(1e-4);
      expect(Math.abs(ceil - ce), `d=${d} m ceiling share ${ceil} vs ${ce}`).toBeLessThanOrEqual(1e-4);
    }
  });

  it('gaze.no_look_through_walls', () => {
    const raw = fx('gaze/two-rooms-wall.json'), plan = load(raw);
    const ticks: Tick[] = fx('gaze/two-rooms-wall.samples.json').ticks;
    const A = raw.rooms.find((r: any) => r.id === 'A').polygon as [number, number][];
    const B = raw.rooms.find((r: any) => r.id === 'B').polygon as [number, number][];
    const box = (p: [number, number][]) => ({ x0: Math.min(...p.map((q) => q[0])), x1: Math.max(...p.map((q) => q[0])), y0: Math.min(...p.map((q) => q[1])), y1: Math.max(...p.map((q) => q[1])) });
    const bA = box(A), bB = box(B); // both rooms are axis-aligned rectangles; the shared wall is x = bA.x1 = bB.x0 = 10
    expect(bA.x1).toBe(10); expect(bB.x0).toBe(10);
    expect(raw.doors.some((d: any) => d.segment.every((p: number[]) => Math.abs(p[0] - 10) < 1e-9))).toBe(false); // no door on the shared wall
    // Walkers (1–2) and standers (3, 7) in A, facing the shared wall (+x); nobody in B.
    const all = ticks.flatMap((t) => t.samples);
    expect(all.some((s) => s.state === 2) && all.some((s) => s.state === 3 || s.state === 7)).toBe(true);
    for (const s of all) {
      expect([1, 2, 3, 7]).toContain(s.state);
      expect(s.x > bA.x0 && s.x < bA.x1 && s.y > bA.y0 && s.y < bA.y1).toBe(true);
      const centre = s.lead_xy ? Math.atan2(s.lead_xy[1] - s.y, s.lead_xy[0] - s.x) : s.heading_rad;
      expect(Math.cos(centre)).toBeGreaterThan(0.9);
    }

    const G = levelOf(runTicks(plan, gazeConfig(), ticks), 'L00').G;
    // Floor cells lying inside B hold 0 (cells straddling the wall, if the grid origin makes any, are not B's).
    const fl = G.floor, tol = 1e-9;
    let cellsInB = 0, massInB = 0;
    for (let row = 0; row < fl.rows; row++) for (let col = 0; col < fl.cols; col++) {
      const x0 = fl.x0 + col * fl.cell_m, y0 = fl.y0 + row * fl.cell_m, x1 = x0 + fl.cell_m, y1 = y0 + fl.cell_m;
      if (x0 >= bB.x0 - tol && x1 <= bB.x1 + tol && y0 >= bB.y0 - tol && y1 <= bB.y1 + tol) { cellsInB++; massInB += Math.abs(fl.look_s[row * fl.cols + col]); }
    }
    expect(cellsInB).toBeGreaterThanOrEqual(700); // B is 20 × 10 m = 800 cells of 0.5 m; the check is not vacuous
    expect(massInB, 'look-s on floor cells of B').toBe(0);
    // Every face of B (incl. B's side of x = 10), B's ceiling and both B obstacles hold 0.
    const facesB = G.faces.filter((f) => f.room === 'B');
    expect(facesB.length).toBeGreaterThan(0);
    for (const f of facesB) expect(sum(f.z_bins), `face ${f.id}`).toBe(0);
    expect(G.ceiling.B ?? 0, 'ceiling of B').toBe(0);
    for (const id of raw.meta.b_elements.obstacles) expect(G.obstacles[id] ?? 0, `obstacle ${id}`).toBe(0);
    // A's face(s) of the shared wall hold > 0.
    const sharedA = G.faces.filter((f) => f.room === 'A' && Math.abs(f.a[0] - 10) < 1e-6 && Math.abs(f.b[0] - 10) < 1e-6);
    expect(sharedA.length).toBeGreaterThan(0);
    expect(sharedA.reduce((s, f) => s + sum(f.z_bins), 0)).toBeGreaterThan(0);
  });

  it('gaze.exposure_only_through_door_sightline', () => {
    const raw = fx('gaze/office-corridor.json');
    const ticks: Tick[] = fx('gaze/office-corridor.samples.json').ticks;
    const K = raw.rooms.find((r: any) => r.tag === 'cellular');
    const desks = raw.targets.filter((t: any) => t.type === 'desk' && t.level === 'L00') as { id: string; point: [number, number] }[];
    expect(desks.length).toBe(8);
    expect(raw.obstacles).toEqual([]);
    const inK = (x: number, y: number) => x > 8 && x < 16 && y > 3 && y < 9; // K = 8..16 × 3..9 (fixture)
    expect(K.polygon).toEqual([[8, 3], [16, 3], [16, 9], [8, 9]]);
    const passers = ticks.flatMap((t) => t.samples);
    for (const s of passers) { expect([1, 2, 3, 7]).toContain(s.state); expect(inK(s.x, s.y)).toBe(false); }

    // No door between corridor and room: passers neither see nor look toward any desk.
    const noDoor = load({ ...raw, id: `${raw.id}-no-door`, doors: raw.doors.filter((d: any) => d.id !== raw.meta.door_between) });
    expect(noDoor.doors.some((d) => d.rooms.includes('C') && d.rooms.includes('K'))).toBe(false);
    const E0 = levelOf(runTicks(noDoor, gazeConfig(), ticks), 'L00').E;
    for (const t of desks) {
      expect(E0.desks[t.id], `E entry for desk ${t.id}`).toBeDefined();
      expect(E0.desks[t.id].passers.in_view, `no door: in view at ${t.id}`).toBe(0);
      expect(E0.desks[t.id].passers.looked_toward, `no door: looked toward at ${t.id}`).toBe(0);
    }

    // One door: the desks with passer "in view" > 0 are exactly those with a §7 lineOfSight from at least one passer
    // sample within ±100° of its azimuth centre (walk: direction to lead_xy, or the heading within 0.15 m; stand: heading).
    const plan = load(raw);
    expect(plan.doors.some((d) => d.id === raw.meta.door_between && d.rooms.includes('C') && d.rooms.includes('K'))).toBe(true);
    const grid = buildGrid(plan, 'L00', 0.25);
    const centreOf = (s: GazeSample) =>
      (s.state === 1 || s.state === 2) && s.lead_xy && Math.hypot(s.lead_xy[0] - s.x, s.lead_xy[1] - s.y) > 0.15
        ? Math.atan2(s.lead_xy[1] - s.y, s.lead_xy[0] - s.x) : s.heading_rad;
    const expected = desks.filter((t) => passers.some((s) => {
      const dx = t.point[0] - s.x, dy = t.point[1] - s.y, r = Math.hypot(dx, dy);
      if (r <= 0.3 || r > 30) return false; // own seat skipped; max_m 30
      const o = Math.atan2(Math.sin(Math.atan2(dy, dx) - centreOf(s)), Math.cos(Math.atan2(dy, dx) - centreOf(s)));
      return Math.abs(o) <= 100 * D2R && lineOfSight(grid, [s.x, s.y], t.point);
    })).map((t) => t.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(expected).toEqual(raw.meta.visible_desks_with_door); // in-test oracle = fixture hand calc
    const E1 = levelOf(runTicks(plan, gazeConfig(), ticks), 'L00').E;
    for (const t of desks) expect(E1.desks[t.id], `E entry for desk ${t.id}`).toBeDefined();
    const seen = desks.filter((t) => E1.desks[t.id].passers.in_view > 0).map((t) => t.id);
    expect(seen).toEqual(expected);
    for (const t of desks) if (!expected.includes(t.id)) expect(E1.desks[t.id].passers.looked_toward, `looked toward at ${t.id}`).toBe(0);
  });

  it('gaze.seated_downward_hits_desk_only_over_footprint', () => {
    // Owner 2026-10-21 (gaze; seated geometric), replaces gaze.seated_looks_never_reach_floor: seated look-up mass is
    // ray-cast; below horizontal it ends on the own desk (→ worksurface) only where it crosses the desk footprint at
    // heights ≤ height_m, else it continues to the floor / wall. Four geometries D ∈ {0.75, 1.5} × d ∈ {4, 8}.
    const ticks: Tick[] = fx('gaze/seated.samples.json').ticks;
    const all = ticks.flatMap((t) => t.samples);
    // The batch is what the line describes: one state-6 occupant at the origin, heading +y, no other actor.
    expect(new Set(all.map((s) => s.id)).size).toBe(1);
    for (const s of all) {
      expect(s.state).toBe(6); expect(s.role).toBe('occupant');
      expect(s.x).toBe(0); expect(s.y).toBe(0); expect(s.heading_rad).toBeCloseTo(Math.PI / 2, 15);
    }
    const personS = all.length * SAMPLE_S, L = personS * (1 - P_TASK);
    const F0 = truncCdf(0, 8, -40, 35); // seat look-up: elevation 0° (head_pitch applies to walk / stand only), σ_v 8°
    const { a, w } = fan(2, 60, 30); // seat: az_step 2°, cut ±60°, σ_h 30°
    expect(a.length).toBe(61);
    const eye = 1.2, top = 0.75, ceiling = 2.7, zBin = 0.1, nBins = Math.round(ceiling / zBin), s0 = 0.3;
    const at = (x: number) => Math.atan(x) / D2R;
    const cases = [[0.75, 4], [0.75, 8], [1.5, 4], [1.5, 8]] as const;
    for (const [D, d] of cases) {
      const tag = `D=${D} m, d=${d} m`;
      const raw = fx(`gaze/seated-D${D}-d${d}.json`), plan = load(raw);
      // Fixture geometry = the line: room W (not a meeting room) with its north wall at y = d, wide enough for the fan;
      // target at the origin with heading_deg 90 stated; one solid blocking desk, bottom 0, height 0.75, wall to wall
      // in x over y ∈ [s, s + D]; the only door is behind the viewer.
      expect(raw.rooms.length).toBe(1);
      const W = raw.rooms[0];
      expect(W.tag).not.toBe('meeting');
      const xs: number[] = W.polygon.map((p: number[]) => p[0]), ys: number[] = W.polygon.map((p: number[]) => p[1]);
      expect(Math.max(...ys)).toBe(d); expect(Math.min(...ys)).toBeLessThan(0);
      expect(Math.min(...xs)).toBeLessThan(-d * Math.tan(60 * D2R)); expect(Math.max(...xs)).toBeGreaterThan(d * Math.tan(60 * D2R));
      expect(raw.targets).toEqual([{ id: 't0', level: 'L00', point: [0, 0], type: 'desk', assignment: 'assigned', heading_deg: 90 }]);
      expect(raw.obstacles.length).toBe(1);
      const desk = raw.obstacles[0];
      expect([desk.height_m, desk.bottom_m ?? 0, desk.see_through ?? 'solid', desk.walk ?? 'blocks']).toEqual([top, 0, 'solid', 'blocks']);
      expect(desk.polygon).toEqual([[Math.min(...xs), s0], [Math.max(...xs), s0], [Math.max(...xs), s0 + D], [Math.min(...xs), s0 + D]]);
      for (const door of raw.doors) for (const p of door.segment) expect(p[1]).toBeLessThan(0);

      // Expected shares of L from the §13 closed form.
      let ws = 0, fl = 0, ce = 0;
      const bins = new Array<number>(nBins).fill(0);
      a.forEach((ak, k) => {
        const c = Math.cos(ak * D2R);
        const eS = at((-eye * c) / s0), eD = at((-(eye - top) * c) / (s0 + D)), eF = at((-eye * c) / d);
        ws += w[k] * (F0(eD) - F0(eS));
        fl += w[k] * (F0(eS) + Math.max(0, F0(eF) - F0(eD)));
        ce += w[k] * (1 - F0(at(((ceiling - eye) * c) / d)));
        for (let b = 0; b < nBins; b++) {
          const z0 = b * zBin, z1 = (b + 1) * zBin;
          bins[b] += w[k] * Math.max(0, F0(at(((z1 - eye) * c) / d)) - F0(Math.max(at(((z0 - eye) * c) / d), eD)));
        }
      });
      // The in-test oracle agrees with the fixture's independent hand calc (Simpson, 6 decimals); the shares cover L.
      const hand = raw.meta.expected;
      expect(Math.abs(ws - hand.worksurface), `${tag} hand worksurface`).toBeLessThan(1e-6);
      expect(Math.abs(fl - hand.floor), `${tag} hand floor`).toBeLessThan(1e-6);
      expect(Math.abs(ce - hand.ceiling), `${tag} hand ceiling`).toBeLessThan(1e-6);
      bins.forEach((x, b) => expect(Math.abs(x - hand.bins[b]), `${tag} hand bin ${b}`).toBeLessThan(1e-6));
      expect(Math.abs(ws + fl + ce + bins.reduce((t, x) => t + x, 0) - 1)).toBeLessThan(1e-12);
      expect(ws).toBeGreaterThan(1e-3); // the desk takes a real share in every case, so the check is not vacuous

      const G = levelOf(runTicks(plan, gazeConfig({ seek: { p_regular: 0 } }), ticks), 'L00').G;
      const tot = (b: (typeof BUCKETS)[number]) => KINDS.reduce((t, k) => t + G.totals[k][b], 0);
      // worksurface, floor, each wall bin (all faces summed per bin; the fan only reaches the north wall), ceiling: ≤ 1e-4.
      const gotWs = tot('worksurface') / L;
      expect(Math.abs(gotWs - ws), `${tag} worksurface share ${gotWs} vs ${ws}`).toBeLessThanOrEqual(1e-4);
      const gotFl = sum(G.floor.look_s) / L;
      expect(Math.abs(gotFl - fl), `${tag} floor share ${gotFl} vs ${fl}`).toBeLessThanOrEqual(1e-4);
      const wall = new Float64Array(nBins);
      for (const f of G.faces) {
        expect(f.z_bins.length, `face ${f.id} bins`).toBe(nBins);
        for (let b = 0; b < nBins; b++) wall[b] += f.z_bins[b];
      }
      for (let b = 0; b < nBins; b++) {
        expect(Math.abs(wall[b] / L - bins[b]), `${tag} bin [${(b * zBin).toFixed(1)}, ${((b + 1) * zBin).toFixed(1)}] m: share ${wall[b] / L} vs ${bins[b]}`).toBeLessThanOrEqual(1e-4);
      }
      const gotCe = sumValues(G.ceiling) / L;
      expect(Math.abs(gotCe - ce), `${tag} ceiling share ${gotCe} vs ${ce}`).toBeLessThanOrEqual(1e-4);
      // Implied by the closed forms summing to L: own-desk mass is not also on the desk's obstacle entry (§11.1).
      expect(Math.abs(G.obstacles[desk.id] ?? 0) / L, `${tag} desk obstacle entry`).toBeLessThanOrEqual(1e-4);

      // task = Σ person-s × p_task; Σ buckets = sample_s per sample (whole batch and one sample alone): ≤ 1e-9 relative.
      const task = tot('task'), wantTask = personS * P_TASK;
      expect(Math.abs(task - wantTask) / wantTask, `${tag} task ${task} vs ${wantTask}`).toBeLessThanOrEqual(1e-9);
      const allB = BUCKETS.reduce((t, b) => t + tot(b), 0);
      expect(Math.abs(allB - personS) / personS, `${tag} Σ buckets ${allB} vs ${personS}`).toBeLessThanOrEqual(1e-9);
      const one = levelOf(runTicks(plan, gazeConfig({ seek: { p_regular: 0 } }), ticks.slice(0, 1)), 'L00').G;
      const oneB = KINDS.reduce((t, k) => t + BUCKETS.reduce((u, b) => u + one.totals[k][b], 0), 0);
      expect(Math.abs(oneB - SAMPLE_S) / SAMPLE_S, `${tag} one sample: Σ buckets ${oneB} vs ${SAMPLE_S}`).toBeLessThanOrEqual(1e-9);
    }
  });

  it('gaze.mass_conserved', { timeout: 900_000 }, () => {
    const h = officeHour();
    expect(h.out.sample_s).toBe(SAMPLE_S);
    // Model-fixes amendment 4: the sampled person-seconds exclude actors located in a wc room (§9.1 C5 privacy).
    expect(h.sampleMismatchesNoWc.slice(0, 3), `${h.sampleMismatchesNoWc.length} frame ticks where gazeSamples ≠ frame actors outside wc rooms`).toEqual([]);
    const levels = h.plan.levels.map((l) => l.id);
    for (const id of levels) {
      const want = h.framePersonSNoWc[id] ?? 0;
      expect(want, `sampled person-s on ${id}`).toBeGreaterThan(0); // both office-floor levels are occupied 09:00–10:00
      const L = levelOf(h.out, id), rel = (x: number) => Math.abs(x - want) / want;
      // Σ of all buckets = Σ sampled person-s of states 1–3, 6, 7 (≤ 1e-9 relative).
      const buckets = KINDS.reduce((s, k) => s + BUCKETS.reduce((t, b) => t + L.G.totals[k][b], 0), 0);
      expect(rel(buckets), `${id}: Σ buckets ${buckets} vs sampled ${want}`).toBeLessThanOrEqual(1e-9);
      const personS = KINDS.reduce((s, k) => s + L.person_s[k], 0);
      expect(rel(personS), `${id}: Σ person_s ${personS} vs sampled ${want}`).toBeLessThanOrEqual(1e-9);
      // Per viewer kind, its buckets hold its person-s (each sample sums to sample_s, §11.1).
      for (const k of KINDS) {
        const kb = BUCKETS.reduce((t, b) => t + L.G.totals[k][b], 0);
        expect(Math.abs(kb - L.person_s[k]) / want, `${id}: kind ${k} buckets ${kb} vs person_s ${L.person_s[k]}`).toBeLessThanOrEqual(1e-9);
      }
      // The per-element maps hold exactly their buckets' mass (floor cells, faces, ceilings, obstacles).
      const tot = (b: (typeof BUCKETS)[number]) => KINDS.reduce((s, k) => s + L.G.totals[k][b], 0);
      const faces = L.G.faces.reduce((s, f) => s + sum(f.z_bins), 0);
      expect(Math.abs(sum(L.G.floor.look_s) - tot('floor')) / want, `${id}: floor cells vs floor bucket`).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(faces - tot('wall') - tot('facade')) / want, `${id}: faces vs wall + facade buckets`).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(sumValues(L.G.ceiling) - tot('ceiling')) / want, `${id}: ceilings vs ceiling bucket`).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(sumValues(L.G.obstacles) - tot('furniture')) / want, `${id}: obstacles vs furniture bucket`).toBeLessThanOrEqual(1e-9);
    }
  });
});
