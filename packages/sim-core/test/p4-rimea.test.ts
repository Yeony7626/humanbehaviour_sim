// Phase 4 gate — RiMEA 4.1.1 verification subset (spec §13 P4 addendum; RiMEA guideline 4.1.1, 2025-09-11).
// Selected (coding agent, recorded as an assumption): Test 1 corridor speed, Tests 2/3 stair up/down, Test 4 fundamental
// diagram (measured sweep, not the 1000 m periodic corridor), Test 6 corner, Test 7 speed distribution (adapted to the
// configured S1 normal, not RiMEA's Weidmann age table), Test 12d bottleneck width. Excluded: 5 premovement, 8 parameter
// study (documentation), 9–11 evacuation and escape-route choice, 12a/12b goal position and bottleneck length (the door
// model has no length), 13 stair up ≠ down (one stair speed in v1), 14 route choice (documented: always "short", the
// cheapest graph cost), 15 large crowd, 16 1D fundamental diagram.
import { describe, expect, it } from 'vitest';
import { createSim, decodeFrame, loadPlan, type Plan, type ScriptedActor, type Sim } from '../src/index';
import { raw } from './fixtures';
import { DT, pinchRun, runAll } from './p4-scenarios';

type P2 = [number, number];
/** Proper segment intersection, endpoints touching excluded (a frame segment may end on a wall-free door line). */
function segIntersectForTest([a, b]: [P2, P2], [c, d]: [P2, P2]): boolean {
  const o = (p: P2, q: P2, r: P2) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

const kladek = (rho: number) => (rho <= 0 ? 1.34 : 1.34 * (1 - Math.exp(-1.913 * (1 / rho - 1 / 5.4))));

const base = (id: string, levels: object[], rooms: object[], doors: object[], links: object[] = []): Plan => {
  const p = loadPlan({
    schema_version: '1.0', id, units: 'm', frame: 'rhino-world-xy-zup', levels, rooms, zones: [], targets: [], obstacles: [], doors,
    entrances: [{ id: 'e', level: 'L00', door: 'd-in', kind: 'street', arrival_share: 1 }], service_points: [], vertical_links: links,
  });
  if (Array.isArray(p)) throw new Error(JSON.stringify(p));
  return p;
};
const L00 = { id: 'L00', elevation_m: 0, floor_to_floor_m: 3.5, kind: 'ground' };

function transit(sim: Sim, id = 0) {
  let n = 0, stair: number[] = [], run = 0;
  for (let k = 0; k < sim.log.count; k++) {
    const a = decodeFrame(sim.log.frames, k, sim.max_actors).actors[id];
    if (a.state >= 1 && a.state <= 5) n++;
    if (a.state === 5) run++; else if (run) { stair.push(run); run = 0; }
  }
  return { t: n * DT, stair: stair.map((s) => s * DT) };
}

describe('P4 RiMEA 4.1.1 subset', () => {
  it('rimea.test1_corridor_speed', () => {
    // 2 m × 40 m corridor, 1.33 m/s ⇒ 26–34 s (RiMEA Test 1); hand calc 40 / 1.33 = 30.08 s.
    const plan = base('rimea-1', [L00], [{ id: 'c', level: 'L00', tag: 'corridor', polygon: [[0, 0], [40, 0], [40, 2], [0, 2]] }], [{ id: 'd-in', level: 'L00', segment: [[0, 0.5], [0, 1.5]] }]);
    const sim = runAll(createSim(plan, { run: { seed: 1, dt_s: DT, duration_s: 40, walk_cell_m: 0.25, record_every_steps: 1 }, population: { actors: [{ arrive_s: 0, speed_mps: 1.33, agenda: [{ level: 'L00', point: [40 - 0.01, 1] }], depart: false }] } }));
    const { t } = transit(sim);
    expect(t).toBeGreaterThanOrEqual(26); expect(t).toBeLessThanOrEqual(34);
    expect(Math.abs(t - 39.99 / 1.33)).toBeLessThanOrEqual(DT);
  });

  it('rimea.test2_test3_stair_up_and_down', () => {
    // 2 m wide, 10 m along slope; stair speed 0.48 (S7, sd 0) ⇒ 10 / 0.48 = 20.83 s each way (RiMEA Tests 2, 3).
    const room = (lv: string) => ({ id: `r-${lv}`, level: lv, tag: 'lobby', polygon: [[0, 0], [6, 0], [6, 4], [0, 4]] });
    const plan = base('rimea-2-3', [L00, { id: 'L01', elevation_m: 3.5, floor_to_floor_m: 3.5, kind: 'typical' }], [room('L00'), room('L01')],
      [{ id: 'd-in', level: 'L00', segment: [[0, 1.5], [0, 2.5]] }],
      [{ id: 's', level: 'L00', type: 'stair', stops: [{ level: 'L00', point: [5, 2] }, { level: 'L01', point: [5, 2] }], stair: { width_m: 2, length_m: 10 } }]);
    const sim = runAll(createSim(plan, {
      run: { seed: 1, dt_s: DT, duration_s: 80, walk_cell_m: 0.25, record_every_steps: 1 }, parameters: { stair: { free_sd_mps: 0 } },
      population: { actors: [{ arrive_s: 0, speed_mps: 1.34, agenda: [{ level: 'L01', point: [2, 2], dwell_s: 2 }, { level: 'L00', point: [2, 2] }], depart: false }] },
    }));
    const { stair } = transit(sim);
    expect(stair.length).toBe(2); // up, then down
    for (const s of stair) expect(Math.abs(s - 10 / 0.48)).toBeLessThanOrEqual(DT);
  });

  it('rimea.test4_fundamental_diagram', () => {
    // Speed–density pairs from the corridor-pinch crowd (ρ of the others, previous frame, §5): every density value
    // sampled ≥ 20 times has mean speed within ± 10 % of Kladek (spec §12), from free flow up to the queue in front of the door.
    const sim = pinchRun();
    const fr = Array.from({ length: sim.log.count }, (_, k) => decodeFrame(sim.log.frames, k, sim.max_actors).actors);
    const bins = new Map<number, number[]>();
    for (let k = 1; k < fr.length; k++) {
      const prev = fr[k - 1].map((a, id) => ({ ...a, id })).filter((a) => a.state !== 0);
      fr[k].forEach((a, id) => {
        const p = fr[k - 1][id];
        if (a.state !== 2 || p.state === 0) return;
        const cx = Math.floor(p.x), cy = Math.floor(p.y);
        let n = 0, A = 0;
        for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) if (x >= 0 && y >= 0 && x < 20 && y < 10) A++;
        for (const q of prev) if (q.id !== id && Math.abs(Math.floor(q.x) - cx) <= 1 && Math.abs(Math.floor(q.y) - cy) <= 1) n++;
        const rho = n / A;
        (bins.get(rho) ?? bins.set(rho, []).get(rho)!).push(a.speed);
      });
    }
    const tested = [...bins].filter(([, v]) => v.length >= 20);
    expect(Math.max(...tested.map(([r]) => r))).toBeGreaterThan(3); // the sweep reaches dense flow
    for (const [rho, v] of tested) {
      const mean = v.reduce((s, x) => s + x, 0) / v.length;
      expect(Math.abs(mean - kladek(rho)) / kladek(rho), `ρ ${rho.toFixed(3)}`).toBeLessThanOrEqual(0.1);
    }
  });

  it('rimea.test6_corner', () => {
    // 20 persons walk a left-turning corner (2 m wide legs, 12 m) and never pass through a wall (RiMEA Test 6).
    const poly = [[0, 0], [12, 0], [12, 12], [10, 12], [10, 2], [0, 2]];
    const plan = base('rimea-6', [L00], [{ id: 'c', level: 'L00', tag: 'corridor', polygon: poly }], [{ id: 'd-in', level: 'L00', segment: [[0, 0.5], [0, 1.5]] }]);
    const actors: ScriptedActor[] = Array.from({ length: 20 }, (_, i) => ({ arrive_s: i * 0.5, agenda: [{ level: 'L00', point: [10.5 + (i % 2), 2.5 + Math.floor(i / 2)] as [number, number] }], depart: false }));
    const sim = runAll(createSim(plan, { run: { seed: 1, dt_s: DT, duration_s: 60, walk_cell_m: 0.25, record_every_steps: 1 }, population: { actors } }));
    const walls = poly.map((p, i) => [p, poly[(i + 1) % poly.length]] as [[number, number], [number, number]]).filter(([a, b]) => !(a[0] === 0 && b[0] === 0)); // west edge holds the entrance door
    let prev = decodeFrame(sim.log.frames, 0, sim.max_actors).actors;
    for (let k = 1; k < sim.log.count; k++) {
      const cur = decodeFrame(sim.log.frames, k, sim.max_actors).actors;
      cur.forEach((a, i) => {
        const p = prev[i];
        if (!a.state || !p.state) return;
        for (const w of walls) expect(segIntersectForTest([[p.x, p.y], [a.x, a.y]], w), `actor ${i} frame ${k}`).toBe(false);
      });
      prev = cur;
    }
    expect(sim.actors.every((a) => a.state === 6 || a.state === 7)).toBe(true); // all 20 arrived
  });

  it('rimea.test7_speed_distribution', () => {
    // 50 persons: free speeds follow the configured normal (S1: 1.34 ± 0.26, clipped to [0.5, 2.2]).
    const plan = base('rimea-7', [L00], [{ id: 'c', level: 'L00', tag: 'lobby', polygon: [[0, 0], [20, 0], [20, 20], [0, 20]] }], [{ id: 'd-in', level: 'L00', segment: [[0, 5], [0, 15]] }]);
    const run = () => runAll(createSim(plan, {
      run: { seed: 11, dt_s: DT, duration_s: 30, walk_cell_m: 0.5 },
      population: { actors: Array.from({ length: 50 }, (_, i) => ({ arrive_s: i * 0.1, agenda: [{ level: 'L00', point: [10, 10] as [number, number] }] })) },
    })).actors.map((a) => a.free_speed);
    const v = run();
    expect(v.filter((x) => x > 0).length).toBe(50); // all spawned (speed drawn at spawn)
    const mean = v.reduce((s, x) => s + x, 0) / v.length, sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1));
    expect(v.every((x) => x >= 0.5 && x <= 2.2)).toBe(true);
    expect(Math.abs(mean - 1.34)).toBeLessThanOrEqual(3 * 0.26 / Math.sqrt(50)); // ± 3 standard errors
    expect(sd).toBeGreaterThan(0.18); expect(sd).toBeLessThan(0.34);
  });

  it('rimea.test7b_age_sex_modifier_scales_speeds', () => {
    // Carry-over: speed.age_sex_modifier[profile.speed_class] multiplies the free speed (default class 'mixed').
    const plan = base('rimea-7b', [L00], [{ id: 'c', level: 'L00', tag: 'lobby', polygon: [[0, 0], [20, 0], [20, 20], [0, 20]] }], [{ id: 'd-in', level: 'L00', segment: [[0, 5], [0, 15]] }]);
    const run = (mod: number) => runAll(createSim(plan, {
      run: { seed: 11, dt_s: DT, duration_s: 30, walk_cell_m: 0.5 },
      parameters: { speed: { age_sex_modifier: { mixed: mod } } },
      population: { actors: Array.from({ length: 10 }, (_, i) => ({ arrive_s: i * 0.1, agenda: [{ level: 'L00', point: [10, 10] as [number, number] }] })) },
    })).actors.map((a) => a.free_speed);
    const a = run(1), b = run(0.8);
    a.forEach((x, i) => expect(b[i]).toBeCloseTo(Math.min(2.2, Math.max(0.5, 0.8 * x)), 12)); // scaled, then clipped (S1)
  });

  it('rimea.test12d_bottleneck_width', { timeout: 60_000 }, () => {
    // Flow through the pinch rises with its width 0.8 → 1.0 → 1.2 m (RiMEA Test 12d) and never exceeds 2.25 P/m/s (S8).
    const rate = (w: number) => {
      const f = raw('corridor-pinch');
      const d = f.doors.find((x: any) => x.id === 'd-pinch');
      d.segment = [[10, 5 - w / 2], [10, 5 + w / 2]]; d.width_m = w;
      const t = pinchRun(1, f).events.filter((e) => e.kind === 'door_crossing' && e.door === 'd-pinch').map((e) => (e as { t: number }).t);
      expect(t.length).toBe(100);
      return (t.length - 1) / (t[t.length - 1] - t[0]);
    };
    const r = [0.8, 1.0, 1.2].map(rate);
    expect(r[0]).toBeLessThan(r[1]); expect(r[1]).toBeLessThan(r[2]);
    [0.8, 1.0, 1.2].forEach((w, i) => expect(r[i] / w).toBeLessThanOrEqual(2.25 + 1e-9));
  });
});
