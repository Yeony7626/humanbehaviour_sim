// Coding-agent unit tests for the element library (not gate files; the gate is p6-elements / p6-whatif): raised and
// translucent polygon prisms in the gaze pass, the E transmission of a frosted band, the streaming sample store, and
// variant moves / refusals.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyVariant, classifyVariant, createGaze, createSampleStoreWriter, decodeSampleStore, encodeSampleStore, hashOf, loadPlan,
  resolveConfig, walkHash, type GazeOutput, type GazeSample, type LoaderError, type Plan,
} from '../src/index';

const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, import.meta.url), 'utf8'));
const load = (j: unknown): Plan => { const p = loadPlan(j); if (Array.isArray(p)) throw new Error((p as LoaderError[]).map((e) => e.code).join()); return p; };
const BUCKETS = ['floor', 'wall', 'facade', 'ceiling', 'furniture', 'worksurface', 'people_near', 'people_far', 'void', 'task', 'phone', 'meeting'] as const;
const KINDS = ['walk', 'seek', 'stand', 'seat', 'meeting'] as const;
const total = (o: GazeOutput) => KINDS.reduce((s, k) => s + BUCKETS.reduce((u, b) => u + o.levels[0].G.totals[k][b], 0), 0);

const hall = fx('elements/frosted.json');
const ticks: { t_s: number; samples: GazeSample[] }[] = fx('elements/frosted.samples.json').ticks;
const withEls = (obstacles: object[]) => load({ ...structuredClone(hall), obstacles });
const gaze = (p: Plan, t = ticks) => { const g = createGaze(p, resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, seek: { p_regular: 0 } } })); for (const k of t) g.observe(k.t_s, k.samples); return g.result(); };
const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

describe('element prisms in the gaze pass (coding agent)', () => {
  it('a raised canopy over the walker catches upward looks on its underside and conserves mass', () => {
    const none = gaze(withEls([]));
    const canopy = gaze(withEls([{ id: 'c', level: 'L00', polygon: box(18, 7, 22, 11), walk: 'passable', bottom_m: 2.2, height_m: 2.5 }]));
    expect(Math.abs(total(canopy) - 1)).toBeLessThan(1e-12);
    const fur = canopy.levels[0].G.obstacles.c;
    expect(fur).toBeGreaterThan(0);
    const ceil = (o: GazeOutput) => Object.values(o.levels[0].G.ceiling).reduce((a, b) => a + b, 0);
    expect(ceil(canopy)).toBeLessThan(ceil(none));
    // The floor under the canopy is still seen (it is raised).
    const fl = (o: GazeOutput) => o.levels[0].G.floor.look_s.reduce((a, b) => a + b, 0);
    expect(Math.abs(fl(canopy) - fl(none))).toBeLessThan(1e-9);
  });

  it('a perforated polygon is linear in t between solid (t = 0) and glazed (t = 1), and a legacy box equals a stated solid one', () => {
    const poly = box(19, 10, 21, 10.5);
    const at = (o: object) => gaze(withEls([{ id: 'p', level: 'L00', polygon: poly, height_m: 1.5, ...o }]));
    const solid = at({}), glazed = at({ see_through: 'glazed' }), half = at({ see_through: 'perforated', transmission: 0.5 });
    const none = gaze(withEls([]));
    expect(Math.abs(total(half) - 1)).toBeLessThan(1e-12);
    for (const k of KINDS) for (const b of BUCKETS) expect(glazed.levels[0].G.totals[k][b]).toBeCloseTo(none.levels[0].G.totals[k][b], 12);
    // The raised / translucent path vs the legacy fast path: furniture of t = 0.5 is half the solid box's.
    expect(half.levels[0].G.obstacles.p).toBeCloseTo(0.5 * solid.levels[0].G.obstacles.p, 6);
    const stated = at({ see_through: 'solid', walk: 'blocks', use: 'none', bottom_m: 0 });
    expect(Buffer.compare(Buffer.from(JSON.stringify(stated.levels)), Buffer.from(JSON.stringify(solid.levels)))).toBe(0);
  });

  it('E: a frosted band hides a target only when the line crosses it at band heights', () => {
    const base = { ...structuredClone(hall), rooms: [{ ...hall.rooms[0], tag: 'open-plan' }], targets: [{ id: 'k', level: 'L00', point: [20, 11], type: 'desk', assignment: 'assigned' }] };
    const run = (o: object | null) => {
      const p = load({ ...base, obstacles: o ? [{ id: 's', level: 'L00', segment: [[0, 10], [40, 10]], height_m: 2.7, ...o }] : [] });
      return gaze(p).levels[0].E.desks.k.passers.in_view;
    };
    // Eye 1.6 m → target 1.2 m: at y = 10 (2/3 of the way) the line is at ≈ 1.33 m.
    expect(run(null)).toBeGreaterThan(0);
    expect(run({ see_through: 'frosted', band_m: [0.9, 1.8] })).toBe(0);
    expect(run({ see_through: 'frosted', band_m: [1.5, 1.8] })).toBe(run(null));
  });
});

describe('sample store (coding agent)', () => {
  it('streams, holds repeated records, keeps absent fields absent and round-trips bit-equal', () => {
    const s0: GazeSample = { id: 3, x: 1.1, y: 2.2, level: 'L01', heading_rad: -0, state: 6, speed_mps: 0, role: 'staff' };
    const s1: GazeSample = { id: 7, x: 0.1 + 0.2, y: 5, level: 'L00', heading_rad: 1, state: 2, speed_mps: 1.3, role: 'visitor', lead_xy: [Math.PI, Math.E], remaining_m: 12.5 };
    const T = Array.from({ length: 50 }, (_, i) => ({ t_s: i * 0.5, samples: i % 2 ? [s0, { ...s1, x: s1.x + i }] : [s0] }));
    const header = { store_version: '1.0', run_id: 'r', plan_hash: 'p', walk_hash: 'w', config_hash: 'c', seed: 1, build_hash: 'b', sample_s: 0.5, roles: ['occupant'] };
    const w = createSampleStoreWriter(header);
    for (const t of T) w.tick(t.t_s, t.samples);
    const a = w.finish(), b = encodeSampleStore(T, [], header);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).toBe(0);
    const d = decodeSampleStore(a);
    expect(d.header.roles).toEqual(['occupant', 'staff', 'visitor']);
    expect(d.header.levels).toEqual(['L01', 'L00']);
    expect(d.ticks).toEqual(T);
    for (const t of d.ticks) { expect('lead_xy' in t.samples[0]).toBe(false); expect(Object.is(t.samples[0].heading_rad, -0)).toBe(true); }
    // Seated s0 is written once: 49 holds cost a bit each, not a record.
    const one = encodeSampleStore([T[0]], [], header).length;
    expect(a.length).toBeLessThan(one + 49 * (8 + 4 + 1 + 1) + 25 * (8 * 8 + 6) + 200);
  });
});

describe('variants (coding agent)', () => {
  const base = load(fx('whatif/office-floor-furnished.json'));
  const v = (edits: any[]) => ({ variant_version: '1.0', id: 'x', base: { plan_id: base.id, plan_hash: hashOf(base) }, edits });
  it('move rotates about the footprint centroid, then translates; the applied plan equals a reload of its file', () => {
    const id = base.obstacles.find((o) => o.polygon)!.id;
    const r = applyVariant(base, v([{ op: 'move', id, translate: [0, 0], rotate_deg: 90 }])) as Plan;
    const before = base.obstacles.find((o) => o.id === id)!.polygon!, after = r.obstacles.find((o) => o.id === id)!.polygon!;
    const c = (p: number[][]) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
    expect(c(after)[0]).toBeCloseTo(c(before)[0], 9); expect(c(after)[1]).toBeCloseTo(c(before)[1], 9);
    const raw = { ...fx('whatif/office-floor-furnished.json'), obstacles: r.obstacles };
    expect(hashOf(load(raw))).toBe(hashOf(r));
    expect(classifyVariant(base, r).reasons.some((s) => s.includes(id) && s.includes('polygon'))).toBe(true);
  });
  it('refuses geometry in modify, unknown ids and duplicate adds; a passable low element keeps walkHash (warnings are not in it)', () => {
    const id = base.obstacles[0].id;
    expect((applyVariant(base, v([{ op: 'modify', id, set: { polygon: [[0, 0], [1, 0], [1, 1]] } }])) as LoaderError[])[0].code).toBe('E_VARIANT_EDIT');
    expect((applyVariant(base, v([{ op: 'remove', id: 'nope' }])) as LoaderError[])[0].code).toBe('E_VARIANT_ID');
    expect((applyVariant(base, v([{ op: 'add', element: { ...base.obstacles[0] } }])) as LoaderError[])[0].code).toBe('E_VARIANT_ID');
    const low = applyVariant(base, v([{ op: 'add', element: { id: 'rug', level: 'L00', polygon: [[22, 7], [23, 7], [23, 8], [22, 8]], walk: 'passable', height_m: 0.02 } }])) as Plan;
    expect(low.warnings.some((w) => w.startsWith('W_PASSABLE_LOW') && w.includes('rug'))).toBe(true);
    expect(walkHash(low)).toBe(walkHash(base));
    expect(classifyVariant(base, low).sim_tier).toBe(1);
  });
});

describe('walk grid warnings (coding agent)', () => {
  it('W_ELEMENT_NO_CELL names a blocking footprint too thin for the grid; the sim carries it; the fixture plans have none at 0.25 m', async () => {
    const { buildGrid, createSim } = await import('../src/index');
    const raw = fx('elements/elements-grid.json');
    const thin = load({ ...structuredClone(raw), obstacles: [{ id: 'sliver', level: 'L00', polygon: [[6.01, 1], [6.09, 1], [6.09, 5], [6.01, 5]] }] });
    expect(buildGrid(thin, 'L00', 0.25).warnings.some((w) => w.startsWith('W_ELEMENT_NO_CELL') && w.includes('sliver'))).toBe(true);
    const sim = createSim(thin, { run: { seed: 1, duration_s: 1, walk_cell_m: 0.25 }, population: { actors: [] } });
    expect(sim.warnings.some((w) => w.startsWith('W_ELEMENT_NO_CELL'))).toBe(true);
    for (const f of ['plans/arch540-a-private-offices.json', 'plans/arch540-b-open-benching.json', 'elements/office-floor-legacy.json', 'whatif/office-floor-furnished.json']) {
      const p = load(fx(f));
      expect(p.levels.flatMap((l) => buildGrid(p, l.id, 0.25).warnings), f).toEqual([]);
    }
  });
});

describe('lift-lobby seeking from samples (coding agent; owner 2026-10-21, option d)', () => {
  it('a run with lift waits: lift_wait samples fire the lobby trigger; gaze alongside ≡ re-gaze from the store', { timeout: 600_000 }, async () => {
    const { createSim, gazeSamples, encodeGaze, walkHash } = await import('../src/index');
    const plan = load(fx('plans/typical-floor-single.json'));
    const cfg = { preset: 'office' as const, run: { seed: 1, walk_cell_m: 0.25, record_every_steps: 5 }, scenario: { window: { start_s: 16.5 * 3600, end_s: 17.5 * 3600 } }, occupancy: { k_meas: { default: 1, peak: 1 } }, gaze: { enabled: true, seek: { p_regular: 1 } } };
    const sim = createSim(plan, cfg), g = createGaze(plan, sim.config);
    const w = createSampleStoreWriter({ store_version: '1.0', run_id: 'lift', plan_hash: hashOf(plan), walk_hash: walkHash(plan), config_hash: 'c', seed: 1, build_hash: 'dev', sample_s: 0.5, roles: ['occupant', 'visitor', 'staff'] });
    let seen = 0, frames = sim.log.count, lifts = 0;
    while (!sim.done) {
      sim.step();
      for (; seen < sim.events.length; seen++) { g.event(sim.events[seen]); w.event(sim.events[seen]); }
      if (sim.log.count === frames) continue;
      frames = sim.log.count;
      const s = gazeSamples(sim);
      lifts += s.filter((x) => x.lift_wait).length;
      g.observe(sim.t, s); w.tick(sim.t, s);
    }
    expect(sim.events.some((e) => e.kind === 'queue' && e.queue.includes(':'))).toBe(true); // elevator queue records exist
    expect(lifts).toBeGreaterThan(0);
    const alongside = encodeGaze(g.result());
    const d = decodeSampleStore(w.finish());
    expect(d.ticks.flatMap((t) => t.samples).filter((x) => x.lift_wait).length).toBe(lifts);
    const g2 = createGaze(plan, sim.config);
    for (const e of d.events) g2.event(e);
    for (const t of d.ticks) g2.observe(t.t_s, t.samples);
    expect(Buffer.compare(Buffer.from(encodeGaze(g2.result())), Buffer.from(alongside))).toBe(0);
    // Seeking happened (lobby wait start or exit or other triggers with p_regular 1).
    expect(g2.result().levels[0].person_s.seek).toBeGreaterThan(0);
    // Inside a lift-lobby window the queued person seeks (spec 22f69b9): without lift_wait the output differs.
    const g3 = createGaze(plan, sim.config);
    for (const e of d.events) g3.event(e);
    for (const t of d.ticks) g3.observe(t.t_s, t.samples.map(({ lift_wait: _l, ...x }) => x));
    expect(Buffer.compare(Buffer.from(encodeGaze(g3.result())), Buffer.from(alongside))).not.toBe(0);
    expect(g2.result().levels[0].person_s.seek).toBeGreaterThan(g3.result().levels[0].person_s.seek);
  });
});
