// Phase 4 gate — service queue at reception, and café-move sensitivity (spec §13 P4).
import { describe, expect, it } from 'vitest';
import { decodeFrame, type Sim } from '../src/index';
import { raw } from './fixtures';
import { officeDay, receptionRun } from './p4-scenarios';

describe('P4 queues', () => {
  it('queue.reception_matches_queueing_theory', { timeout: 600_000 }, () => {
    // sp-reception at a stated load (fixture meta.reception_load): Poisson λ = 1/90 s, exp 45 s, 1 server ⇒ ρ = 0.5,
    // M/M/1 Lq = ρ²/(1 − ρ) = 0.5. Time-average queue length (snapshots every 10 s after the warm-up) pooled over 64 runs
    // must match Lq ± 20 % (spec §12 Little tolerance), and Little's law Lq = λ·Wq from the `queue` records ± 20 %.
    const L = raw('office-floor').meta.reception_load;
    expect(L.rho).toBeCloseTo(L.lambda_per_s * L.service_mean_s * 1 / L.servers, 12);
    expect(L.lq_mm1).toBeCloseTo(L.rho ** 2 / (1 - L.rho), 12);
    let qSum = 0, qN = 0, wSum = 0, wN = 0;
    for (let seed = 1; seed <= L.runs; seed++) {
      const sim = receptionRun(L, seed);
      const recs = sim.events.filter((e) => e.kind === 'queue' && e.queue === 'sp-reception') as { t_join: number; t_served: number; actor: number }[];
      for (const s of sim.snapshots) if (s.t_s >= L.warmup_s) { qSum += s.queues['sp-reception']; qN++; }
      for (const r of recs) if (r.t_join >= L.warmup_s) { wSum += r.t_served - r.t_join; wN++; }
      if (seed > 1) continue;
      // Run 1: the snapshot count agrees with an independent count from the log at every tick (joined, not yet served).
      const unserved = sim.actors.filter((a) => a.q_kind === 6);
      for (const s of sim.snapshots) {
        const waiting = recs.filter((r) => r.t_join <= s.t_s + 1e-9 && r.t_served > s.t_s + 1e-9).length + unserved.filter((a) => a.q_join * sim.dt <= s.t_s + 1e-9).length;
        expect(waiting, `t ${s.t_s}`).toBe(s.queues['sp-reception']);
      }
      // FIFO: service order follows join order.
      const served = [...recs].sort((a, b) => a.t_served - b.t_served);
      for (let i = 1; i < served.length; i++) expect(served[i].t_join).toBeGreaterThanOrEqual(served[i - 1].t_join);
      // One server: no two services overlap (next start ≥ previous start + its dwell at the counter).
      const dwell = sim.events.filter((e) => e.kind === 'dwell' && e.target === 'L00-counter' && sim.actors[e.actor].script.role === 'visitor') as { t0: number; t1: number }[];
      const byStart = [...dwell].sort((a, b) => a.t0 - b.t0);
      for (let i = 1; i < byStart.length; i++) expect(byStart[i].t0).toBeGreaterThanOrEqual(byStart[i - 1].t1);
      expect(dwell.length).toBeGreaterThan(100);
    }
    const lq = qSum / qN, window = L.runs * (L.run_s - L.warmup_s);
    const little = (wN / window) * (wSum / wN); // λ̂ × Ŵq over the same windows
    expect(Math.abs(lq - L.lq_mm1) / L.lq_mm1, `Lq ${lq} vs M/M/1 ${L.lq_mm1}`).toBeLessThanOrEqual(L.tolerance);
    expect(Math.abs(little - lq) / lq, `λ·Wq ${little} vs Lq ${lq}`).toBeLessThanOrEqual(L.tolerance);
  });

  /** Route shares (spec §11): stair traversals and crossings of the gain line, each ÷ trips (dwell records, A). */
  function shares(sim: Sim, meta: any) {
    expect(sim.warnings.filter((w) => /GRIDLOCK|NO_ROUTE/.test(w))).toEqual([]); // movement never jammed or stranded anyone
    const line = meta.segments[meta.gain_segment], lvl = sim.plan.levels.findIndex((l) => l.id === line.level);
    const [[x0, y], [x1]] = line.line as [[number, number], [number, number]];
    let stair = 0, cross = 0;
    let prev = decodeFrame(sim.log.frames, 0, sim.max_actors).actors;
    for (let k = 1; k < sim.log.count; k++) {
      const cur = decodeFrame(sim.log.frames, k, sim.max_actors).actors;
      cur.forEach((a, i) => {
        const p = prev[i];
        if (a.state === 5 && p.state !== 5) stair++;
        if (a.state && p.state && a.level === lvl && p.level === lvl && (p.y - y) * (a.y - y) < 0) {
          const x = p.x + ((a.x - p.x) * (y - p.y)) / (a.y - p.y);
          if (x >= x0 && x <= x1) cross++;
        }
      });
      prev = cur;
    }
    const trips = sim.events.filter((e) => e.kind === 'dwell').length;
    return { lose: stair / trips, gain: cross / trips };
  }

  it('sensitivity.move_cafe_shifts_flow', { timeout: 300_000 }, () => {
    const meta = raw('office-floor-cafe-moved').meta;
    expect(meta.segments[meta.lose_segment].link).toBe('s1');
    for (const seed of meta.seeds as number[]) {
      const base = shares(officeDay('office-floor', seed), meta), moved = shares(officeDay('office-floor-cafe-moved', seed), meta);
      expect((moved.lose - base.lose) / base.lose, `seed ${seed} stair share ${base.lose} → ${moved.lose}`).toBeLessThanOrEqual(-meta.relative_change_min);
      expect((moved.gain - base.gain) / base.gain, `seed ${seed} line share ${base.gain} → ${moved.gain}`).toBeGreaterThanOrEqual(meta.relative_change_min);
    }
  });
});
