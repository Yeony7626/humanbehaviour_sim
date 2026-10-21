// P6 elements gate (spec §13 P6 "Elements and what-if", owner 2026-10-20, elements; contract §1.2 obstacles[], §1.3 rules
// 10–11, §7 walk grid, §11.1 first hit / E / legacy equivalence; tolerances §12; API §6).
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/elements/*`.
//
// API assumed (spec §6 names; shapes as read here):
//   loadPlan(json): Plan | LoaderError[]      Plan.obstacles = the stated entries, exactly as in the file (rule 10)
//   Plan.warnings: string[]                   a loader warning starts with its code (as `W_UNKNOWN_LABEL rooms/…`) and
//                                             names the element id
//   buildGrid(plan, level, cell): WalkGrid    { x0, y0, cell, nx, ny, walkable: Uint8Array, nbr: Uint8Array } (P1–P5 shape)
//   reachable(grid, cell), cellOf, centre, DIRS, findPath(grid, from, to): polyline | null
//   createSim / createGaze / gazeSamples / encodeGaze as in p6-gaze.test.ts
//   GazeOutput faces of a segment element: id `el:{element id}:{a|b}:{chunk}` (§11.1 "Faces"), z_bins of z_bin_m over
//   [bottom_m, min(height_m, ceiling_m)]; all other faces are room-wall faces (room boundaries minus doors).
//   E.desks[target_id].passers = { in_view, looked_toward } [person-s] (as p6-gaze.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DIRS, buildGrid, canonicalJson, cellOf, centre, createGaze, createSim, decodeFrame, encodeGaze, findPath, gazeSamples, loadPlan,
  reachable, resolveConfig,
  type GazeOutput, type GazeSample, type LoaderError, type PartialRunConfig, type Plan, type RunConfig, type Sim, type WalkGrid,
} from '../src/index';

// ---------- fixtures ----------
const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
type P = [number, number];
type Tick = { t_s: number; samples: GazeSample[] };

const SAMPLE_S = 0.5; // §2.7 gaze.sample_s default
const D2R = Math.PI / 180;
const KINDS = ['walk', 'seek', 'stand', 'seat', 'meeting'] as const;
const BUCKETS = ['floor', 'wall', 'facade', 'ceiling', 'furniture', 'worksurface', 'people_near', 'people_far', 'void', 'task', 'phone', 'meeting'] as const;
const sum = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
const sumValues = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((s, x) => s + x, 0);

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

// ---------- truncated-normal oracle (as p6-gaze.test.ts; §12 "the tol covers Φ / erf approximations") ----------
function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2.5) {
    let term = x, s = x;
    for (let n = 1; n < 200; n++) { term *= (2 * x * x) / (2 * n + 1); s += term; if (term < 1e-17 * s) break; }
    return 1 - (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * s;
  }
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
function truncCdf(mu: number, sd: number, lo: number, hi: number) {
  const pLo = Phi((lo - mu) / sd), Z = Phi((hi - mu) / sd) - pLo;
  return (eDeg: number) => (eDeg <= lo ? 0 : eDeg >= hi ? 1 : (Phi((eDeg - mu) / sd) - pLo) / Z);
}
function fan(stepDeg: number, cutDeg: number, sigmaHDeg: number) {
  const a: number[] = [];
  for (let k = -Math.round(cutDeg / stepDeg); k <= Math.round(cutDeg / stepDeg); k++) a.push(k * stepDeg);
  const raw = a.map((o) => Math.exp(-(o * o) / (2 * sigmaHDeg * sigmaHDeg)));
  const W = raw.reduce((s, x) => s + x, 0);
  return { a, w: raw.map((x) => x / W) };
}

// ---------- office-floor, seed 1, 1 h (as p6-gaze.test.ts: 09:00–10:00, k_meas 1, meta.p3.k_user, 0.25 m, every 5 steps) ----------
const officeConfig = (raw: any, gaze?: Record<string, unknown>): PartialRunConfig => ({
  preset: 'office',
  run: { seed: 1, dt_s: 0.1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 10 * 3600 } },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: raw.meta.p3.k_user },
  ...(gaze ? { gaze } : {}),
});
/** One full run with the gaze pass observing at every frame tick (events fed as they appear, then the tick's samples). */
function officeRun(plan: Plan, raw: any): { sim: Sim; out: GazeOutput } {
  const sim = createSim(plan, officeConfig(raw, { enabled: true }));
  const gaze = createGaze(plan, sim.config);
  let seen = 0, frames = sim.log.count;
  while (!sim.done) {
    sim.step();
    for (; seen < sim.events.length; seen++) gaze.event(sim.events[seen]);
    if (sim.log.count === frames) continue;
    frames = sim.log.count;
    gaze.observe(sim.t, gazeSamples(sim));
  }
  return { sim, out: gaze.result() };
}
const frameBytes = (s: Sim) => Buffer.from(s.log.bytes());
const eventBytes = (s: Sim) => Buffer.from(JSON.stringify(s.events));
/** encodeGaze with run.plan_hash set to one value (the restated plan file hashes differently by design). */
const gazeBytesSameHash = (out: GazeOutput) => Buffer.from(encodeGaze({ ...out, run: { ...out.run, plan_hash: 'same' } }));

// ---------- independent 2D geometry (not src/geom) ----------
/** Segment a–b meets c–d, endpoints inclusive (±1e-9). */
function crossIncl(a: P, b: P, c: P, d: P): boolean {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (den === 0) return false;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9;
}
/** Proper crossing: a–b passes from one side of c–d to the other through its interior (touching an end is going round it). */
function crossProper(a: P, b: P, c: P, d: P): boolean {
  const side = (p: P) => (d[0] - c[0]) * (p[1] - c[1]) - (d[1] - c[1]) * (p[0] - c[0]);
  const s1 = side(a), s2 = side(b);
  if (!(s1 * s2 < 0)) return false;
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return u > 1e-9 && u < 1 - 1e-9;
}
/** Even–odd point in polygon (cell centres never lie on the fixture's polygon edges). */
function pip(p: P, poly: P[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Every legal grid move i → j (bit d of nbr[i]). */
function moves(g: WalkGrid): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < g.nx * g.ny; i++)
    for (let d = 0; d < 8; d++) if (g.nbr[i] & (1 << d)) out.push([i, i + DIRS[d][1] * g.nx + DIRS[d][0]]);
  return out;
}

describe('P6 elements (spec §13 P6 Elements and what-if)', () => {
  it('elements.legacy_obstacles_unchanged', { timeout: 900_000 }, () => {
    // (a) Every fixtures/plans/*.json: the loaded obstacles deep-equal the file's (rule 10: no default written into them),
    // so plan.hash depends only on the file. no-entrance.json is the one plan the loader rejects (P1 gate).
    const dir = new URL('plans/', FX);
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    expect(files.length).toBeGreaterThanOrEqual(12);
    let withObstacles = 0;
    for (const f of files) {
      const raw = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
      const p = loadPlan(structuredClone(raw));
      if (Array.isArray(p)) {
        expect(f, `${f} rejected: ${p.map((e) => e.code).join(', ')}`).toBe('no-entrance.json');
        expect(p.map((e) => e.code)).toContain('E_NO_ENTRANCE');
        continue;
      }
      expect(p.obstacles, `${f}: loaded obstacles = file obstacles`).toEqual(raw.obstacles);
      expect(canonicalJson(p.obstacles), `${f}: canonical JSON of obstacles`).toBe(canonicalJson(raw.obstacles));
      if (raw.obstacles.length) withObstacles++;
    }
    expect(withObstacles, 'the ARCH540 plans carry legacy obstacles').toBeGreaterThanOrEqual(2);
    // Rule 10 on the element fixtures too (stated element fields kept, nothing added).
    for (const f of ['elements/office-floor-legacy.json', 'elements/elements-grid.json', 'elements/frosted.json', 'elements/screen.json', 'whatif/office-floor-furnished.json', 'whatif/ab-corridor.json']) {
      const raw = fx(f);
      expect(load(structuredClone(raw)).obstacles, `${f}: loaded obstacles = file obstacles`).toEqual(raw.obstacles);
    }

    // (b) office-floor with each obstacle restated as solid / blocks / none / bottom 0 ⇒ frames + events (seed 1, 1 h)
    // byte-equal the unrestated plan's, and encodeGaze bytes equal once run.plan_hash is one value on both. office-floor
    // has no obstacles (its restatement is the identity), so the same check runs on office-floor-legacy (office-floor
    // plus six legacy polygon obstacles, fixture).
    const office = fx('plans/office-floor.json'), legacy = fx('elements/office-floor-legacy.json');
    expect(office.obstacles).toEqual([]);
    for (const k of ['levels', 'rooms', 'zones', 'targets', 'doors', 'entrances', 'service_points', 'vertical_links']) expect(legacy[k], `office-floor-legacy.${k} = office-floor.${k}`).toEqual(office[k]);
    expect(legacy.meta.p3.k_user).toEqual(office.meta.p3.k_user);
    expect(legacy.obstacles.length).toBe(6);
    for (const o of legacy.obstacles) for (const key of Object.keys(o)) expect(['id', 'level', 'polygon', 'height_m'], `legacy obstacle ${o.id} field ${key}`).toContain(key);
    const R = legacy.meta.restated_fields;
    expect(R).toEqual({ see_through: 'solid', walk: 'blocks', use: 'none', bottom_m: 0 });

    for (const raw of [office, legacy]) {
      const restatedRaw = { ...structuredClone(raw), obstacles: raw.obstacles.map((o: object) => ({ ...o, ...R })) };
      const plain = load(structuredClone(raw)), restated = load(restatedRaw);
      expect(restated.obstacles, `${raw.id}: restated fields kept as stated`).toEqual(restatedRaw.obstacles);
      const a = officeRun(plain, raw), b = officeRun(restated, raw);
      expect(a.sim.log.count).toBeGreaterThan(7000); // 3600 s / 0.5 s frames
      expect(a.sim.events.length).toBeGreaterThan(100);
      expect(Buffer.compare(frameBytes(b.sim), frameBytes(a.sim)), `${raw.id}: frames, restated vs unrestated`).toBe(0);
      expect(Buffer.compare(eventBytes(b.sim), eventBytes(a.sim)), `${raw.id}: events, restated vs unrestated`).toBe(0);
      expect(Buffer.compare(gazeBytesSameHash(b.out), gazeBytesSameHash(a.out)), `${raw.id}: encodeGaze, restated vs unrestated`).toBe(0);
      if (raw === legacy) {
        // Non-vacuous: the legacy obstacles are seen (furniture look-s) on both levels.
        for (const l of a.out.levels) expect(sumValues(l.G.obstacles), `${raw.id} ${l.id}: look-s on obstacles`).toBeGreaterThan(0);
      }
    }
  });

  it('elements.loader_rules', () => {
    const lc = fx('elements/loader-cases.json');
    const base = load(structuredClone(lc.base));
    expect(base.obstacles).toEqual([]);
    const codes = (r: Plan | LoaderError[]) => (Array.isArray(r) ? r.map((e) => e.code) : []);
    const seen = new Set<string>();
    for (const c of lc.cases as { name: string; element: any; expect: 'ok' | { error?: string; rejected?: string; warning?: string } }[]) {
      const json = { ...structuredClone(lc.base), obstacles: [structuredClone(c.element)] };
      const r = loadPlan(json);
      const ex = c.expect;
      if (ex !== 'ok' && ex.error) {
        expect(Array.isArray(r), `${c.name}: rejected`).toBe(true);
        expect(codes(r), `${c.name}: error codes`).toContain(ex.error);
        seen.add(ex.error);
        continue;
      }
      if (ex !== 'ok' && ex.rejected) {
        expect(Array.isArray(r), `${c.name}: rejected`).toBe(true);
        expect(codes(r).some((k) => k.startsWith(ex.rejected!)), `${c.name}: an ${ex.rejected}* code in [${codes(r).join(', ')}]`).toBe(true);
        continue;
      }
      expect(Array.isArray(r), `${c.name}: loads (got ${codes(r).join(', ')})`).toBe(false);
      const p = r as Plan;
      expect(p.obstacles, `${c.name}: obstacle kept as stated (rule 10)`).toEqual([c.element]);
      const low = p.warnings.filter((w) => w.startsWith('W_PASSABLE_LOW'));
      if (ex === 'ok') expect(low, `${c.name}: no W_PASSABLE_LOW`).toEqual([]);
      else {
        expect(low.some((w) => w.includes(c.element.id)), `${c.name}: W_PASSABLE_LOW naming ${c.element.id} in [${p.warnings.join(' | ')}]`).toBe(true);
        seen.add(ex.warning!);
      }
    }
    // Every rule of the §13 line is exercised by the fixture.
    for (const k of ['E_ELEMENT_GEOMETRY', 'E_ELEMENT_OUTSIDE', 'E_ELEMENT_FIELD', 'W_PASSABLE_LOW']) expect([...seen], `fixture exercises ${k}`).toContain(k);
  });

  it('elements.walk_grid_blocks_only_blocking', { timeout: 300_000 }, () => {
    const raw = fx('elements/elements-grid.json'), E = raw.meta.elements;
    const withEls = (els: object[]) => load({ ...structuredClone(raw), obstacles: structuredClone(els) });
    const W = raw.meta.west as P, Ea = raw.meta.east as P;
    for (const cell of [0.25, 0.5]) {
      const grid = (els: object[]) => buildGrid(withEls(els), 'L00', cell);
      const base = grid([]);
      expect([base.x0, base.y0, base.nx, base.ny], `base grid @ ${cell}`).toEqual([0, 0, 12 / cell, 6 / cell]);
      expect(sum(base.walkable)).toBe(base.nx * base.ny);
      // Passable polygon + passable segment: no walkable cell and no grid edge changes.
      const pass = grid(E.passable);
      expect(Buffer.compare(Buffer.from(pass.walkable), Buffer.from(base.walkable)), `passable: walkable cells @ ${cell}`).toBe(0);
      expect(Buffer.compare(Buffer.from(pass.nbr), Buffer.from(base.nbr)), `passable: grid edges @ ${cell}`).toBe(0);
      // …while the same two elements as blocking do change it (the check is not vacuous).
      const asBlocking = grid(E.passable.map((e: object) => ({ ...e, walk: 'blocks' })));
      expect(Buffer.compare(Buffer.from(asBlocking.nbr), Buffer.from(base.nbr)), `same elements blocking change the grid @ ${cell}`).not.toBe(0);

      const westCell = cellOf(base, W), eastCell = cellOf(base, Ea);
      const noEdgeCrosses = (g: WalkGrid, s: [P, P], label: string) => {
        const bad = moves(g).filter(([i, j]) => crossIncl(centre(g, i) as P, centre(g, j) as P, s[0], s[1]));
        expect(bad.slice(0, 3).map(([i, j]) => `${centre(g, i)}→${centre(g, j)}`), `${label} @ ${cell}: grid edges crossing the blocking segment`).toEqual([]);
      };
      // A blocking wall-to-wall segment disconnects the two halves of its room (BFS).
      for (const w of E.wall_to_wall) {
        const g = grid([w]);
        noEdgeCrosses(g, w.segment, w.id);
        const seen = reachable(g, westCell);
        expect(seen[eastCell], `${w.id} @ ${cell}: east half reachable from the west half`).toBe(0);
        // Nothing east of the line is reached; every walkable cell west of it is.
        const [a, b] = w.segment as [P, P];
        const side = (p: P) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        const sW = Math.sign(side(W));
        let west = 0;
        for (let i = 0; i < g.nx * g.ny; i++) {
          if (!g.walkable[i]) continue;
          const onWest = Math.sign(side(centre(g, i) as P)) === sW;
          expect(seen[i], `${w.id} @ ${cell}: cell ${centre(g, i)} reached = west side`).toBe(onWest ? 1 : 0);
          if (onWest) west++;
        }
        expect(west).toBeGreaterThan(0);
      }
      // With a 1 m gap it does not; and no route polyline crosses it.
      for (const s of E.gapped) {
        const g = grid([s]);
        noEdgeCrosses(g, s.segment, s.id);
        expect(reachable(g, westCell)[eastCell], `${s.id} @ ${cell}: east reachable through the 1 m gap`).toBe(1);
        const path = findPath(g, W, Ea);
        expect(path, `${s.id} @ ${cell}: route west → east`).not.toBeNull();
        for (let k = 0; k + 1 < path!.length; k++)
          expect(crossProper(path![k] as P, path![k + 1] as P, s.segment[0], s.segment[1]), `${s.id} @ ${cell}: route leg ${path![k]}→${path![k + 1]} crosses the segment`).toBe(false);
        expect(Math.max(...path!.map((p) => p[1])), `${s.id} @ ${cell}: the route goes through the north gap`).toBeGreaterThan(s.segment[1][1] - 1e-9);
      }
      // A blocking polygon removes exactly the cells whose centres it contains; the moves between the remaining cells
      // are the legacy ones (polygon edges are not added to the crossing test, §7).
      const bp = E.blocking_polygon;
      const gp = grid([bp]);
      let removed = 0;
      for (let i = 0; i < gp.nx * gp.ny; i++) {
        const inside = pip(centre(gp, i) as P, bp.polygon);
        if (inside) removed++;
        expect(gp.walkable[i], `b-poly @ ${cell}: cell ${centre(gp, i)} (centre inside: ${inside})`).toBe(base.walkable[i] && !inside ? 1 : 0);
      }
      expect(removed, `b-poly @ ${cell}: cells removed`).toBeGreaterThan(cell === 0.25 ? 40 : 10);
      const ok = (ix: number, iy: number) => ix >= 0 && iy >= 0 && ix < gp.nx && iy < gp.ny && gp.walkable[iy * gp.nx + ix] === 1;
      for (let iy = 0; iy < gp.ny; iy++) for (let ix = 0; ix < gp.nx; ix++) {
        const i = iy * gp.nx + ix;
        for (let d = 0; d < 8; d++) {
          const [dx, dy] = DIRS[d];
          const want = ok(ix, iy) && ok(ix + dx, iy + dy) && (!(dx && dy) || (ok(ix + dx, iy) && ok(ix, iy + dy))) && (base.nbr[i] & (1 << d)) !== 0;
          if (((gp.nbr[i] & (1 << d)) !== 0) !== want) expect.fail(`b-poly @ ${cell}: move ${centre(gp, i)} dir ${DIRS[d]} is ${!want}, legacy rule says ${want}`);
        }
      }
    }

    // No frame-to-frame step crosses a blocking segment: one scripted actor from the street door to the east point,
    // past each gapped segment, frames every step.
    for (const s of E.gapped) {
      const plan = withEls([s]);
      const sim = createSim(plan, {
        run: { seed: 7, duration_s: 120, walk_cell_m: raw.meta.walk_cell_m, record_every_steps: 1 },
        population: { actors: [{ arrive_s: 0, agenda: [{ level: 'L00', point: Ea, dwell_s: 5 }] }] },
      });
      while (!sim.done) sim.step();
      expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE')), s.id).toEqual([]);
      let prev: { x: number; y: number; state: number } | undefined, steps = 0, reached = false;
      for (let i = 0; i < sim.log.count; i++) {
        const a = decodeFrame(sim.log.frames, i, sim.max_actors).actors[0];
        if (a.state !== 0 && Math.hypot(a.x - Ea[0], a.y - Ea[1]) < 0.3) reached = true;
        if (prev && prev.state !== 0 && a.state !== 0) {
          steps++;
          expect(crossProper([prev.x, prev.y], [a.x, a.y], s.segment[0], s.segment[1]), `${s.id} frame ${i}: step ${[prev.x, prev.y]}→${[a.x, a.y]} crosses the segment`).toBe(false);
        }
        prev = a;
      }
      expect(steps, s.id).toBeGreaterThan(50);
      expect(reached, `${s.id}: the actor reaches the east point (through the gap)`).toBe(true);
    }
  });

  it('gaze.frosted_band_blocks_exactly_band', () => {
    const raw = fx('elements/frosted.json'), plan = load(raw);
    const ticks: Tick[] = fx('elements/frosted.samples.json').ticks;
    // The batch and the element are what the line describes.
    const fr = raw.obstacles.find((o: any) => o.id === 'fr');
    expect(raw.obstacles.length).toBe(1);
    expect(fr).toMatchObject({ segment: [[0, 10], [40, 10]], see_through: 'frosted', band_m: [0.9, 1.8] });
    expect(fr.height_m).toBeGreaterThanOrEqual(2.7);
    expect(fr.bottom_m ?? 0).toBe(0);
    expect(raw.rooms).toEqual(fx('gaze/flat-wall.json').rooms); // the flat-wall room, not edited
    const all = ticks.flatMap((t) => t.samples);
    for (const s of all) {
      expect(s).toMatchObject({ x: 20, y: 8, state: 2, role: 'occupant' });
      expect(Math.atan2(s.lead_xy![1] - s.y, s.lead_xy![0] - s.x)).toBeCloseTo(s.heading_rad, 12);
    }
    const mass = all.length * SAMPLE_S;
    const L = levelOf(runTicks(plan, gazeConfig({ seek: { p_regular: 0 } }), ticks), 'L00');

    // Closed form (§13): walk kernel, fan 2° / ±60° / σ_h 15°, F = N(−10°, 8°) truncated to [−40°, +35°].
    const F = truncCdf(-10, 8, -40, 35), { a, w } = fan(2, 60, 15);
    const eye = 1.6, C = 2.7, zBin = 0.1, nBins = Math.round(C / zBin), d = 4, dEl = d / 2, z0b = 0.9, z1b = 1.8;
    const el = (dz: number, r: number) => Math.atan(dz / r) / D2R; // elevation [deg] of height offset dz at distance r
    const Fm = (e0: number, e1: number) => (e1 > e0 ? F(e1) - F(e0) : 0); // kernel mass of the elevation interval
    let faces = 0, floor = 0, ceil = 0;
    const bins = new Array<number>(nBins).fill(0), elBins = new Array<number>(nBins).fill(0);
    a.forEach((ak, k) => {
      const c = Math.cos(ak * D2R), r1 = dEl / c, r2 = d / c;
      const b0 = el(z0b - eye, r1), b1 = el(z1b - eye, r1); // the band's elevation interval on this ray
      const shadow = (e0: number, e1: number) => Fm(Math.max(e0, b0), Math.min(e1, b1));
      faces += w[k] * Fm(b0, b1);
      // floor / ceiling beyond the plane (shadowable part) and in front of it
      floor += w[k] * (F(el(-eye, r2)) - shadow(el(-eye, r1), el(-eye, r2)));
      ceil += w[k] * (1 - F(el(C - eye, r2)) - shadow(el(C - eye, r2), el(C - eye, r1)));
      for (let b = 0; b < nBins; b++) {
        const e0 = el(b * zBin - eye, r2), e1 = el((b + 1) * zBin - eye, r2);
        bins[b] += w[k] * (Fm(e0, e1) - shadow(e0, e1));
        const f0 = el(b * zBin - eye, r1), f1 = el((b + 1) * zBin - eye, r1); // element face bin b (bottom 0)
        elBins[b] += w[k] * shadow(f0, f1);
      }
    });
    // Oracle = the fixture's independent Simpson hand calc (6 decimals); mass is conserved.
    const hand = raw.meta.expected;
    expect(Math.abs(faces - hand.faces)).toBeLessThan(1e-6);
    expect(Math.abs(floor - hand.floor)).toBeLessThan(1e-6);
    expect(Math.abs(ceil - hand.ceiling)).toBeLessThan(1e-6);
    bins.forEach((x, b) => expect(Math.abs(x - hand.bins[b]), `hand bin ${b}`).toBeLessThan(1e-6));
    expect(Math.abs(faces + floor + ceil + bins.reduce((s, x) => s + x, 0) - 1)).toBeLessThan(1e-12);
    expect(Math.abs(elBins.reduce((s, x) => s + x, 0) - faces)).toBeLessThan(1e-12);

    // Measured. The segment's two faces (ids el:fr:{a|b}:{chunk}) together; every other face is a room wall.
    const elFaces = L.G.faces.filter((f) => f.id.startsWith('el:fr:'));
    const wallFaces = L.G.faces.filter((f) => !f.id.startsWith('el:'));
    expect(elFaces.length, 'faces of the segment element').toBeGreaterThanOrEqual(2);
    expect(new Set(elFaces.map((f) => f.id.split(':')[2])), 'both sides a and b').toEqual(new Set(['a', 'b']));
    const elSum = elFaces.reduce((s, f) => s + sum(f.z_bins), 0) / mass;
    expect(Math.abs(elSum - faces), `segment faces hold ${elSum} vs ${faces}`).toBeLessThanOrEqual(1e-4);
    // Element face height bins: z_bin_m over [bottom 0, min(height, ceiling) = 2.7]; mass only inside the band.
    const elMeasured = new Float64Array(nBins);
    for (const f of elFaces) { expect(f.z_bins.length, `element face ${f.id} bins`).toBe(nBins); for (let b = 0; b < nBins; b++) elMeasured[b] += f.z_bins[b]; }
    for (let b = 0; b < nBins; b++) expect(Math.abs(elMeasured[b] / mass - elBins[b]), `element face bin [${(b * zBin).toFixed(1)}, ${((b + 1) * zBin).toFixed(1)}] m`).toBeLessThanOrEqual(1e-4);
    // Each wall bin = flat-wall value minus its shadowed part (0 where wholly shadowed: bins 0.2–2.0 m).
    const wall = new Float64Array(nBins);
    for (const f of wallFaces) { expect(f.z_bins.length).toBe(nBins); for (let b = 0; b < nBins; b++) wall[b] += f.z_bins[b]; }
    for (let b = 0; b < nBins; b++) expect(Math.abs(wall[b] / mass - bins[b]), `wall bin [${(b * zBin).toFixed(1)}, ${((b + 1) * zBin).toFixed(1)}] m: ${wall[b] / mass} vs ${bins[b]}`).toBeLessThanOrEqual(1e-4);
    const [s0, s1] = hand.shadowed_bins;
    for (let b = s0; b <= s1; b++) expect(bins[b], `bin ${b} wholly shadowed`).toBe(0);
    const fl = sum(L.G.floor.look_s) / mass, ce = sumValues(L.G.ceiling) / mass;
    expect(Math.abs(fl - floor), `floor share ${fl} vs ${floor}`).toBeLessThanOrEqual(1e-4);
    expect(Math.abs(ce - ceil), `ceiling share ${ce} vs ${ceil}`).toBeLessThanOrEqual(1e-4);
    // Element faces join the wall (non-facade) bucket (§11.1 "Faces").
    const wallBucket = KINDS.reduce((s, k) => s + L.G.totals[k].wall, 0), facadeBucket = KINDS.reduce((s, k) => s + L.G.totals[k].facade, 0);
    const wallFacesNonFacade = wallFaces.filter((f) => !f.facade).reduce((s, f) => s + sum(f.z_bins), 0);
    expect(Math.abs(wallBucket - (elSum * mass + wallFacesNonFacade)) / mass, 'wall bucket = element faces + non-facade wall faces').toBeLessThanOrEqual(1e-9);
    expect(Math.abs(facadeBucket - wallFaces.filter((f) => f.facade).reduce((s, f) => s + sum(f.z_bins), 0)) / mass).toBeLessThanOrEqual(1e-9);
  });

  it('gaze.perforated_transmits_fraction', () => {
    const raw = fx('elements/screen.json');
    const ticks: Tick[] = fx('elements/screen.samples.json').ticks;
    const scr = raw.obstacles.find((o: any) => o.id === 'scr');
    expect(raw.obstacles.length).toBe(1);
    expect(scr.segment).toEqual([[0, 10], [40, 10]]); // across the room at d/2 = 2 m from the walker
    expect(scr.height_m).toBeGreaterThanOrEqual(2.7); // full height
    expect(scr.bottom_m ?? 0).toBe(0);
    expect(raw.rooms.map((r: any) => r.tag)).toEqual(['open-plan']);
    const k1 = raw.targets.find((t: any) => t.id === 'k1');
    expect(k1).toMatchObject({ type: 'desk', point: [20, 11] }); // behind the screen
    const mass = ticks.flatMap((t) => t.samples).length * SAMPLE_S;
    expect(mass).toBe(1);

    const variant = (o: object | null) => load({ ...structuredClone(raw), obstacles: o ? [{ id: 'scr', level: 'L00', segment: scr.segment, height_m: scr.height_m, ...o }] : [] });
    const run = (o: object | null) => levelOf(runTicks(variant(o), gazeConfig({ seek: { p_regular: 0 } }), ticks), 'L00');
    const none = run(null), glazed = run({ see_through: 'glazed' });
    const T = [0, 0.25, 1] as const;
    const perf = T.map((t) => run({ see_through: 'perforated', transmission: t }));
    const fixtureT = levelOf(runTicks(load(structuredClone(raw)), gazeConfig({ seek: { p_regular: 0 } }), ticks), 'L00');
    expect(scr).toMatchObject({ see_through: 'perforated', transmission: 0.25 });

    type L = typeof none;
    const elF = (l: L) => l.G.faces.filter((f) => f.id.startsWith('el:scr:'));
    const wallF = (l: L) => l.G.faces.filter((f) => !f.id.startsWith('el:'));
    // Every scalar of the output, keyed (element faces summed per bin across faces: absent in the no-element run = 0).
    function scalars(l: L): Map<string, number> {
      const m = new Map<string, number>();
      l.G.floor.look_s.forEach((v, i) => m.set(`floor:${i}`, v));
      for (const f of wallF(l)) f.z_bins.forEach((v, b) => m.set(`face:${f.id}:${b}`, v));
      const nZ = Math.round(2.7 / 0.1);
      for (let b = 0; b < nZ; b++) m.set(`elface:${b}`, elF(l).reduce((s, f) => s + (f.z_bins[b] ?? 0), 0));
      for (const [k, v] of Object.entries(l.G.ceiling)) m.set(`ceiling:${k}`, v);
      for (const [k, v] of Object.entries(l.G.obstacles)) m.set(`obstacle:${k}`, v);
      for (const k of KINDS) for (const b of BUCKETS) m.set(`total:${k}.${b}`, l.G.totals[k][b]);
      m.set('E:k1:in_view', l.E.desks.k1.passers.in_view);
      m.set('E:k1:looked_toward', l.E.desks.k1.passers.looked_toward);
      return m;
    }
    const S = { none: scalars(none), glazed: scalars(glazed), p: perf.map(scalars), fixture: scalars(fixtureT) };
    const tol = 1e-9 * mass; // §12: ≤ 1e-9 relative (sample mass 1.0 person-s; E values ≤ 1.0 person-s)
    const close = (got: number, want: number, label: string) => expect(Math.abs(got - want), `${label}: ${got} vs ${want}`).toBeLessThanOrEqual(tol);
    expect(S.none.size).toBe(S.p[0].size);

    // Σ buckets = sample_s per sample, in every case.
    for (const [label, l] of [['none', none], ['glazed', glazed], ...T.map((t, i) => [`t=${t}`, perf[i]] as const)] as const) {
      close(KINDS.reduce((s, k) => s + BUCKETS.reduce((u, b) => u + l.G.totals[k][b], 0), 0), mass, `${label}: Σ buckets`);
      close(KINDS.reduce((s, k) => s + l.person_s[k], 0), mass, `${label}: Σ person_s`);
    }
    // No-element reference: the desk is in view of every sample, looked toward per the walk kernel (hand calc).
    close(S.none.get('E:k1:in_view')!, raw.meta.expected.e_in_view_none, 'no element: E in view of k1');
    expect(Math.abs(S.none.get('E:k1:looked_toward')! - raw.meta.expected.e_looked_toward_none)).toBeLessThan(1e-6);
    // The mass reaching the plane = the faces' mass at t = 0 (closed form, §12 element shadow tol 1e-4).
    const F = truncCdf(-10, 8, -40, 35), { a, w } = fan(2, 60, 15);
    const plane = a.reduce((s, ak, k) => { const c = Math.cos(ak * D2R); return s + w[k] * (F(Math.atan((1.1 * c) / 2) / D2R) - F(Math.atan((-1.6 * c) / 2) / D2R)); }, 0);
    expect(Math.abs(plane - raw.meta.expected.plane)).toBeLessThan(1e-6);
    const faces0 = elF(perf[0]).reduce((s, f) => s + sum(f.z_bins), 0);
    expect(Math.abs(faces0 / mass - plane), `t = 0: faces hold the mass reaching the plane ${faces0} vs ${plane}`).toBeLessThanOrEqual(1e-4);

    // Glazed ≡ t = 1 ≡ no element, on every bucket (and the element's faces hold 0).
    for (const [k, v] of S.none) { close(S.glazed.get(k)!, v, `glazed ≡ none: ${k}`); close(S.p[2].get(k)!, v, `t = 1 ≡ none: ${k}`); }
    // Faces hold (1 − t) × the mass reaching the plane; every bucket is linear in t between t = 0 and none:
    // Q(t) = Q(0) + t (Q(none) − Q(0)) — buckets behind the plane are t × their no-element value, those in front unchanged.
    T.forEach((t, i) => {
      close(elF(perf[i]).reduce((s, f) => s + sum(f.z_bins), 0), (1 - t) * faces0, `t = ${t}: faces = (1 − t) × faces(t = 0)`);
      for (const [k, v] of S.none) close(S.p[i].get(k)!, S.p[0].get(k)! + t * (v - S.p[0].get(k)!), `t = ${t}: ${k}`);
    });
    // Behind the plane at t = 0: nothing (north wall, floor cells beyond y = 10, desk k1); in front: unchanged.
    const fl = none.G.floor, yEdge = 10;
    let behind = 0, front = 0;
    for (let row = 0; row < fl.rows; row++) for (let col = 0; col < fl.cols; col++) {
      const i = row * fl.cols + col, y0 = fl.y0 + row * fl.cell_m, y1 = y0 + fl.cell_m;
      if (y0 >= yEdge - 1e-9) { behind++; close(S.p[0].get(`floor:${i}`)!, 0, `t = 0: floor cell ${i} behind`); T.forEach((t, j) => close(S.p[j].get(`floor:${i}`)!, t * S.none.get(`floor:${i}`)!, `t = ${t}: floor cell ${i} behind = t × none`)); }
      if (y1 <= yEdge + 1e-9) { front++; T.forEach((t, j) => close(S.p[j].get(`floor:${i}`)!, S.none.get(`floor:${i}`)!, `t = ${t}: floor cell ${i} in front`)); }
    }
    expect(behind).toBeGreaterThan(0); expect(front).toBeGreaterThan(0);
    const north = wallF(none).filter((f) => f.a[1] === 12 && f.b[1] === 12);
    expect(north.length).toBeGreaterThan(0);
    const northMass = (l: L) => wallF(l).filter((f) => f.a[1] === 12 && f.b[1] === 12).reduce((s, f) => s + sum(f.z_bins), 0);
    expect(northMass(none), 'the north wall is seen with no element').toBeGreaterThan(0.5 * mass);
    T.forEach((t, j) => close(northMass(perf[j]), t * northMass(none), `t = ${t}: north wall = t × none`));
    // E "in view" (and looked toward, §11.1 "each × Π τ") of the desk behind it = t × no-element value.
    T.forEach((t, j) => {
      close(S.p[j].get('E:k1:in_view')!, t * S.none.get('E:k1:in_view')!, `t = ${t}: E in view of k1`);
      close(S.p[j].get('E:k1:looked_toward')!, t * S.none.get('E:k1:looked_toward')!, `t = ${t}: E looked toward k1`);
    });
    // The fixture as stated (perforated 0.25) is the t = 0.25 case.
    for (const [k, v] of S.p[1]) close(S.fixture.get(k)!, v, `fixture (t = 0.25): ${k}`);
  });
});
