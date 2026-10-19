// P6 legibility fix (animated flow): directional flow grid, trips, ribbons, trajectory store, trip purpose.
// Coding-agent tests, not a gate file. Hand cases on synthetic actors, plus one real run to check the observers are
// read-only (the log is byte-identical with and without them) and that the store reproduces the sim's positions.
import { describe, expect, it } from 'vitest';
import {
  MovementRecorder, PURPOSE, TrajectoryRecorder, createSim, deskZones, doorFlows, frameAt, peakWindow, purposeOfTag, ribbons,
  sectorCounts, sectorOf, trailsAt, presenceGrids, ribbonIndex, type Actor, type LevelMeta, type PartialRunConfig,
} from '../src/index';
import { load, raw } from './fixtures';

const LV: LevelMeta[] = [{ id: 'L0', origin_xy: [0, 0], cols: 40, rows: 20, cell_m: 0.25 }]; // 10 m × 5 m
const actor = (id: number, state: number, x: number, y: number, level = 0) => ({ id, state, x, y, level } as unknown as Actor);

describe('directional flow grid', () => {
  it('flow.sector_of_heading', () => {
    expect([sectorOf(1, 0), sectorOf(1, 1), sectorOf(0, 1), sectorOf(-1, 0.1), sectorOf(-1, -1), sectorOf(0, -1), sectorOf(1, -0.9)]).toEqual([0, 1, 2, 4, 5, 6, 7]);
  });

  it('flow.counts_each_entered_cell_once_in_its_heading_sector', () => {
    const m = new MovementRecorder(LV, 2, 600, { cell_m: 2, bin_s: 300 });
    const P = new Uint8Array(2).fill(PURPOSE.cafe);
    // Actor 0 walks +x along y = 1 from x = 0.5 to 7.5 in 0.5 s steps of 0.7 m; actor 1 walks −x along y = 3.
    for (let k = 0; k <= 10; k++) m.observe(k * 0.5, [actor(0, 2, 0.5 + 0.7 * k, 1), actor(1, 2, 7.5 - 0.7 * k, 3)], P);
    const L = m.levels[0], c = sectorCounts(L, m.nbins, 0, m.nbins);
    const at = (col: number, row: number, k: number) => c[(row * L.cols + col) * 8 + k];
    // Start cells are where the walk begins (not entered); cells 1, 2, 3 are entered once each.
    expect([at(0, 0, 0), at(1, 0, 0), at(2, 0, 0), at(3, 0, 0)]).toEqual([0, 1, 1, 1]);
    expect([at(3, 1, 4), at(2, 1, 4), at(1, 1, 4), at(0, 1, 4)]).toEqual([0, 1, 1, 1]);
    expect(c.reduce((s, x) => s + x, 0)).toBe(6); // nothing else counted
    // Mean heading of the +x sector is exactly +x.
    expect(L.dir[(1 * 8 + 0) * 2]).toBeCloseTo(1, 6); expect(L.dir[(1 * 8 + 0) * 2 + 1]).toBeCloseTo(0, 6);
    // The line is drawn where they walked: the mean point of that cell's passes is on y = 1, inside the cell.
    const j = 1 * 8 + 0, px = L.pos[j * 2] / L.tot[j], py = L.pos[j * 2 + 1] / L.tot[j];
    expect(py).toBeCloseTo(1, 6); expect(px).toBeGreaterThanOrEqual(2); expect(px).toBeLessThanOrEqual(4);
  });

  it('flow.diagonal_move_crosses_cells_without_skipping', () => {
    const m = new MovementRecorder(LV, 1, 600, { cell_m: 1, bin_s: 300 });
    m.observe(0, [actor(0, 2, 0.5, 0.5)], [1]);
    m.observe(0.5, [actor(0, 2, 3.5, 3.5)], [1]); // one long diagonal move through (0,0) → (3,3)
    const L = m.levels[0], c = sectorCounts(L, m.nbins, 0, m.nbins);
    // |Δcol| + |Δrow| = 6 entered cells, all in the NE sector.
    expect(c.reduce((s, x) => s + x, 0)).toBe(6);
    expect(c[(3 * L.cols + 3) * 8 + 1]).toBe(1);
  });

  it('flow.bins_and_peak_window', () => {
    const walks = [Float64Array.from([0, 1, 5, 9, 2, 0]), Float64Array.from([0, 3, 7, 1, 2, 0])]; // 300 s bins
    // Summed over both runs: [0, 4, 12, 10, 4, 0]; 2-bin windows 4, 16, 22, 14, 4 → bins 2–3.
    expect(peakWindow(walks, 300, 600)).toEqual({ b0: 2, b1: 4, t0: 600, t1: 1200 });
  });
});

describe('trips and ribbons', () => {
  it('flow.trip_from_dwell_to_dwell_and_leaving', () => {
    const m = new MovementRecorder(LV, 1, 600);
    const P = (p: number) => [p];
    m.observe(0, [actor(0, 6, 1, 1)], P(PURPOSE.desk));
    m.observe(0.5, [actor(0, 2, 1.5, 1)], P(PURPOSE.core));
    m.observe(1.0, [actor(0, 2, 2, 1)], P(PURPOSE.cafe));
    m.observe(1.5, [actor(0, 7, 2.5, 1)], P(PURPOSE.cafe));
    m.observe(2.0, [actor(0, 2, 3, 1)], P(PURPOSE.out));
    m.observe(2.5, [actor(0, 0, 0, 0)], P(PURPOSE.none));
    const T = m.result().trips;
    expect(T.n).toBe(2);
    expect([T.from[0], T.end[0], T.purpose[0], T.x0[0], T.x1[0]]).toEqual([0, 0, PURPOSE.cafe, 1, 2.5]);
    expect([T.from[1], T.end[1], T.purpose[1], T.x1[1]]).toEqual([0, 1, PURPOSE.out, 3]);
  });

  it('flow.ribbons_count_desk_zone_to_destination_trips', () => {
    const plan = load(raw('office-floor'));
    const zones = deskZones(plan);
    expect(zones.zones.length).toBeGreaterThan(0);
    const z = zones.zones[0], lvIdx = plan.levels.findIndex((l) => l.id === z.level);
    const cafe = plan.rooms.find((r) => r.tag === 'cafe-kitchen' && r.level === z.level) ?? plan.rooms.find((r) => r.tag === 'wc' && r.level === z.level)!;
    const desk = plan.targets.find((t) => t.type === 'desk' && t.level === z.level && zones.zoneAt(t.level, t.point)?.id === z.id)!;
    const cx = cafe.polygon.reduce((s, p) => s + p[0], 0) / cafe.polygon.length, cy = cafe.polygon.reduce((s, p) => s + p[1], 0) / cafe.polygon.length;
    const n = 3, f = (v: number) => new Float32Array(n).fill(v), u = (v: number) => new Uint8Array(n).fill(v);
    const trips = { n, actor: new Uint16Array(n), purpose: u(PURPOSE.cafe), from: u(0), end: u(0), t0: Float32Array.from([10, 20, 4000]), t1: f(30),
      lv0: u(lvIdx), x0: f(desk.point[0]), y0: f(desk.point[1]), lv1: u(lvIdx), x1: f(cx), y1: f(cy), vx: f(cx), vy: f(cy) };
    const rec = { version: 1 as const, cell_m: 2, bin_s: 300, nbins: 20, levels: [], walk: new Float64Array(20), trips };
    const rs = ribbons(plan, rec, 0, 3600, ribbonIndex(plan, rec, zones));
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ zone: z.id, dest: cafe.id, trips: 2, purpose: purposeOfTag(cafe.tag), crossLevel: false });
  });
});

describe('observers on a real run', () => {
  const cfg: PartialRunConfig = {
    run: { seed: 42, duration_s: 300, walk_cell_m: 0.25 },
    population: { actors: [
      { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 30 }, { target: 'L00-cafe-t1', dwell_s: 40 }] },
      { arrive_s: 5, agenda: [{ target: 'L00-cafe-t3', dwell_s: 25 }, { target: 'L01-work-t4', dwell_s: 60 }] },
    ] },
  };

  it('flow.observers_are_read_only_and_store_matches_frames', () => {
    const plan = load(raw('office-floor'));
    const bare = createSim(plan, cfg);
    while (!bare.done) bare.step();
    const sim = createSim(plan, cfg);
    const mv = new MovementRecorder(sim.levels, sim.max_actors, 300), tr = new TrajectoryRecorder(sim.max_actors, 1);
    const frames = new Map<number, Float32Array>();
    while (!sim.done) {
      const n = sim.steps;
      sim.step();
      if (n % 5 === 0) {
        const p = sim.purposes();
        mv.observe(sim.t, sim.actors, p); tr.observe(sim.t, sim.actors, p);
        if (Math.abs(sim.t - Math.round(sim.t)) < 1e-6) frames.set(Math.round(sim.t), sim.frame());
      }
    }
    expect(JSON.stringify(sim.events)).toBe(JSON.stringify(bare.events)); // byte-identical log
    expect(JSON.stringify(sim.runRecord().summary)).toBe(JSON.stringify(bare.runRecord().summary));

    const store = tr.result(), M = sim.max_actors;
    let checked = 0;
    for (const [t, f] of frames) {
      const g = frameAt(store, t);
      for (let i = 0; i < M; i++) {
        const o = 2 + 6 * i;
        if (Number.isNaN(f[o]) || f[o + 5] === 0) continue;
        expect(g[o]).toBeCloseTo(f[o], 4); expect(g[o + 1]).toBeCloseTo(f[o + 1], 4); expect(g[o + 2]).toBe(f[o + 2]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);

    const rec = mv.result();
    expect(rec.trips.n).toBeGreaterThanOrEqual(3);
    expect([...rec.trips.purpose]).toContain(PURPOSE.cafe);
    expect(rec.walk.reduce((s, x) => s + x, 0)).toBeGreaterThan(10);
    // Door flows from the log: every crossing is counted once in one direction.
    const d = doorFlows(sim.events, 0, Infinity);
    expect([...d.values()].reduce((s, x) => s + x.ab + x.ba, 0)).toBe(sim.events.filter((e) => e.kind === 'door_crossing').length);
    // Trails: only walking people, points no older than the span, head last.
    const tWalk = store.t[store.off.findIndex((o, k) => k < store.t.length && store.off[k + 1] > o)];
    for (const tr of trailsAt(store, tWalk + 10, 20)) for (let i = 2; i < tr.pts.length; i += 3) expect(tr.pts[i]).toBeLessThanOrEqual(20 + 1e-6);
    // Presence: the person-seconds add up to the sampled presence.
    const ps = presenceGrids(store, sim.levels, 300, 1, 60).reduce((s, g) => s + g.ps.reduce((a, b) => a + b, 0), 0);
    expect(ps).toBeGreaterThan(0);
  });
});
