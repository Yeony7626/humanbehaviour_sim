// Phase 4 gate — crowd: Kladek speed–density, corridor density cap, 1 m door throughput (spec §13 P4, §12).
import { describe, expect, it } from 'vitest';
import { decodeFrame } from '../src/index';
import { raw } from './fixtures';
import { pinchRun } from './p4-scenarios';


/** ρ of the others in the 3 × 3 block of 1 m cells around (x, y): corridor-pinch is 20 × 10 m of whole walkable 1 m² cells from (0, 0). */
function blockRho(pts: [number, number][], self: number, x: number, y: number): number {
  const cx = Math.floor(x), cy = Math.floor(y);
  let n = 0, A = 0;
  for (let gy = cy - 1; gy <= cy + 1; gy++) for (let gx = cx - 1; gx <= cx + 1; gx++) if (gx >= 0 && gy >= 0 && gx < 20 && gy < 10) A++;
  pts.forEach(([px, py], j) => { if (j !== self && Math.abs(Math.floor(px) - cx) <= 1 && Math.abs(Math.floor(py) - cy) <= 1) n++; });
  return n / A;
}

const kladek = (rho: number) => (rho <= 0 ? 1.34 : 1.34 * (1 - Math.exp(-1.913 * (1 / rho - 1 / 5.4)))); // S4 S5, written out

describe('P4 crowd', () => {
  const sim = pinchRun();
  const frames = Array.from({ length: sim.log.count }, (_, i) => decodeFrame(sim.log.frames, i, sim.max_actors));
  // Actors on the floor grid in a frame: active and not riding / on a stair (no links in this fixture).
  const floor = (k: number) => frames[k].actors.map((a, id) => ({ ...a, id })).filter((a) => a.state !== 0 && a.state !== 4 && a.state !== 5);

  it('door.throughput_1m_100_actors', () => {
    const f = raw('corridor-pinch');
    const t = sim.events.filter((e) => e.kind === 'door_crossing' && e.door === f.meta.pinch_door).map((e) => (e as { t: number }).t);
    expect(t.length).toBe(100); // every actor crossed once
    const rate = (t.length - 1) / (t[t.length - 1] - t[0]); // first to last crossing (spec §12: 2.0–2.25 p/s for 1 m)
    const [lo, hi] = f.meta.expected_throughput_p_per_s_per_m;
    expect(rate * f.meta.pinch_width_m).toBeGreaterThanOrEqual(lo);
    expect(rate * f.meta.pinch_width_m).toBeLessThanOrEqual(hi);
    // The door was the bottleneck: a queue formed (door waits were recorded).
    expect(sim.events.filter((e) => e.kind === 'queue' && e.queue === f.meta.pinch_door).length).toBeGreaterThan(50);
  });

  it('density.corridor_never_exceeds_5_4', () => {
    let max = 0;
    for (let k = 0; k < frames.length; k++) {
      const fl = floor(k), pts = fl.map((a) => [a.x, a.y] as [number, number]);
      // ρ including the actor itself, 3 × 3 block: the density an observer would measure around each person.
      fl.forEach((a, j) => { max = Math.max(max, blockRho(pts, -1, a.x, a.y)); void j; });
    }
    expect(max).toBeGreaterThan(2); // the run is crowded enough to test the cap
    expect(max).toBeLessThanOrEqual(5.4);
  });

  it('kladek.speed_at_2_per_m2', () => {
    // Speed of a moving actor in frame k is set from the density of the others in frame k − 1 (spec §5).
    const bins = new Map<number, number[]>();
    for (let k = 1; k < frames.length; k++) {
      const prev = floor(k - 1), pts = prev.map((a) => [a.x, a.y] as [number, number]), idx = new Map(prev.map((a, j) => [a.id, j]));
      frames[k].actors.forEach((a, id) => {
        if (a.state !== 2 || !idx.has(id)) return;
        const p = prev[idx.get(id)!];
        const rho = blockRho(pts, idx.get(id)!, p.x, p.y);
        const key = Math.round(rho * 9) / 9;
        (bins.get(key) ?? bins.set(key, []).get(key)!).push(a.speed);
      });
    }
    const at2 = [...bins].filter(([rho]) => rho >= 1.9 && rho <= 2.1).flatMap(([, v]) => v);
    expect(at2.length).toBeGreaterThan(20);
    const mean = at2.reduce((s, v) => s + v, 0) / at2.length;
    expect(Math.abs(mean - 0.61) / 0.61).toBeLessThanOrEqual(0.1); // spec §12 speeds ± 10 %
    expect(Math.abs(mean - kladek(2))).toBeLessThan(1e-3); // and the formula itself (0.606)
  });
});
