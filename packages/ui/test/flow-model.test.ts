// P6 animated flow: run-set flow model (coding-agent tests, not a gate file). Synthetic movement records of two seeds on
// office-floor: peak window common to the set, mean per cell and sector, door mean ± CI, cumulative clock flows.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPlan, SECTORS, type EventRecord, type MovementRecord, type Plan } from '@behavior-sim/sim-core';
import { buildFlowSet, ClockFlow, sharedMax } from '../src/app/flow/model';

const plan = loadPlan(JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'))) as Plan;

function record(perBin: number[]): MovementRecord {
  const nbins = perBin.length, cols = 3, rows = 2, per = cols * rows * SECTORS;
  const counts = new Uint16Array(nbins * per);
  perBin.forEach((n, b) => { counts[b * per + 0 * SECTORS + 0] = n; }); // cell 0, heading +x
  const dir = new Float32Array(per * 2), pos = new Float32Array(per * 2), tot = new Float32Array(per);
  const z = (k: number) => new Float32Array(k), u = (k: number) => new Uint8Array(k);
  return {
    version: 1, cell_m: 2, bin_s: 300, nbins, levels: [{ id: 'L00', x0: 0, y0: 0, cols, rows, counts, dir, pos, tot }], walk: Float64Array.from(perBin),
    trips: { n: 0, actor: new Uint16Array(0), purpose: u(0), from: u(0), end: u(0), t0: z(0), t1: z(0), lv0: u(0), x0: z(0), y0: z(0), lv1: u(0), x1: z(0), y1: z(0), vx: z(0), vy: z(0) },
  };
}
const door = (t: number, dir: 'ab' | 'ba'): EventRecord => ({ kind: 'door_crossing', door: 'd1', actor: 0, t, dir });

describe('flow model', () => {
  // 24 bins of 5 min = 2 h; seed 1 busiest in bins 12–23, seed 2 too (the common peak hour is 3600–7200).
  const r1 = { movement: record([...Array(12).fill(1), ...Array(12).fill(4)]), events: [door(100, 'ab'), door(4000, 'ab'), door(4100, 'ba')] };
  const r2 = { movement: record([...Array(12).fill(1), ...Array(12).fill(2)]), events: [door(5000, 'ab'), door(5100, 'ab'), door(6000, 'ab')] };

  it('flowset.peak_window_mean_and_door_ci', () => {
    const fs = buildFlowSet(plan, [r1, r2], [1, 2])!;
    expect(fs.peak).toEqual({ t0: 3600, t1: 7200 });
    const pk = fs.views.peak, day = fs.views.day;
    expect(pk.per).toBe('hour'); expect(day.per).toBe('day');
    expect(pk.levels[0].counts[0]).toBe((48 + 24) / 2); // mean of the seeds' peak-hour entries
    expect(day.levels[0].counts[0]).toBe((60 + 36) / 2);
    const d = pk.doors.get('d1')!;
    expect(d.ab.mean).toBe(2); expect(d.ab.n).toBe(2); expect(d.ab.ci).toBeGreaterThan(0); // seeds: 1 and 3
    expect(d.ba.mean).toBe(0.5);
    expect(pk.flowMax).toBe(36);
    expect(sharedMax(pk, { ...pk, flowMax: 50, ribbonMax: 3 })).toEqual({ flowMax: 50, ribbonMax: 3 });
  });

  it('clockflow.cumulative_to_the_clock', () => {
    const cf = new ClockFlow(plan, r1, 1, null, []);
    expect(cf.full.levels[0].counts[0]).toBe(60);
    const a = cf.at(1500), b = cf.at(4050), c = cf.at(7200);
    expect(a.levels[0].counts[0]).toBe(5); // 5 completed bins
    expect(b.levels[0].counts[0]).toBe(12 + 4 * 1); // 13 completed bins: 12 × 1 + 1 × 4
    expect(c.levels[0].counts[0]).toBe(60);
    expect(b.doors.get('d1')!.ab.mean).toBe(2); // exact to the second: t = 100 and 4000 < 4050
    expect(b.doors.get('d1')!.ba.mean).toBe(0);
    expect(c.per).toBe('so far');
  });
});
