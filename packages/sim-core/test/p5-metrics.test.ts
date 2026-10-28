// Phase 5 gate — simulated metrics (spec §4 summary.metrics, §10, §11, §12, §13 P5).
// Written by the test agent (gate-author) before the build; the coding agent may not edit this file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CODE, copresence, createSim, createStreams, encodeFrame, frameStride, resolveConfig, utilisation,
  type ActorFrame, type EventRecord, type ScriptedActor, type Snapshot,
} from '../src/index';
import { load, raw } from './fixtures';

const log = (name: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/logs/${name}.json`, import.meta.url), 'utf8'));
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Legacy-equivalent config (spec §2.3; housing amendment 7): `residential.start_at_home: false` and every residential rate
 * (`rate_keys` of fixtures/housing/legacy-equivalent.json) 0 at the path where the resolved config holds it. */
const LE = JSON.parse(readFileSync(new URL('../../../fixtures/housing/legacy-equivalent.json', import.meta.url), 'utf8'));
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

describe('P5 metrics', () => {
  it('metrics.utilisation_on_synthetic_log', () => {
    // Utilisation = occupied desk-minutes / desk-minutes over the window (average) and in the busiest hour (peak_hour);
    // hand calc in fixtures/logs/synthetic-utilisation.json (11 desks, 2 h window, 340 / 1320 and 210 / 660).
    const f = log('synthetic-utilisation');
    const plan = load(raw(f.meta.plan));
    const desks = plan.targets.filter((t) => t.type === 'desk').map((t) => t.id).sort();
    expect(desks, 'fixture precondition: desk targets after loading').toEqual([...f.meta.desks].sort());

    const u = utilisation(plan, f.events as EventRecord[], f.meta.window);
    expect(Math.abs(u.average - f.meta.expected.average), `average ${u.average}`).toBeLessThanOrEqual(f.meta.tolerance);
    expect(Math.abs(u.peak_hour - f.meta.expected.peak_hour), `peak_hour ${u.peak_hour}`).toBeLessThanOrEqual(f.meta.tolerance);
  });

  it('metrics.copresence_snapshot_on_synthetic_log', () => {
    // Per snapshot and space: interacting ÷ present and interacting per 100 m² (§11 headline). Input = the run's own
    // contract types: Snapshot[] (codes per actor) + a contract-3 frame batch holding a frame at each snapshot tick
    // (actor → room by position and level). Hand calc in fixtures/logs/synthetic-copresence.json.
    const f = log('synthetic-copresence');
    const plan = load(raw(f.meta.plan));
    const M: number = f.meta.max_actors, stride = frameStride(M);
    const frames = new Float32Array(stride * f.snapshots.length);
    const snapshots: Snapshot[] = f.snapshots.map((s: any, k: number) => {
      const actors: ActorFrame[] = Array.from({ length: M }, (_, id) => {
        const a = s.actors.find((x: any) => x.id === id);
        return a ? { x: a.x, y: a.y, level: a.level, speed: a.state === 2 ? 1.34 : 0, heading: 0, state: a.state } : { x: NaN, y: NaN, level: 0, speed: 0, heading: 0, state: 0 };
      });
      encodeFrame(s.t_s, actors, M, frames.subarray(k * stride, (k + 1) * stride));
      const codes = new Uint8Array(M);
      for (const a of s.actors) codes[a.id] = CODE[a.code as keyof typeof CODE];
      const per_space: Record<string, number> = Object.fromEntries(plan.rooms.map((r) => [r.id, 0]));
      for (const a of s.actors) per_space[a.room]++;
      return { t_s: s.t_s, codes, per_space, queues: {}, visiting: s.visiting, chatting: s.chatting };
    });

    const rows = copresence(plan, snapshots, frames, M);
    const tol: number = f.meta.tolerance;
    for (const e of f.meta.expected) {
      const r = rows.find((x) => x.t_s === e.t_s && x.room === e.room);
      expect(r, `row t ${e.t_s} ${e.room}`).toBeDefined();
      expect(r!.present, `present t ${e.t_s} ${e.room}`).toBe(e.present);
      expect(r!.interacting, `interacting t ${e.t_s} ${e.room}`).toBe(e.interacting);
      expect(Math.abs(r!.share - e.share), `share t ${e.t_s} ${e.room}: ${r!.share}`).toBeLessThanOrEqual(tol);
      expect(Math.abs(r!.per_100m2 - e.per_100m2), `per_100m2 t ${e.t_s} ${e.room}: ${r!.per_100m2}`).toBeLessThanOrEqual(tol);
    }
    // Nobody else is present anywhere: any other row reports an empty room.
    for (const r of rows)
      if (!f.meta.expected.some((e: any) => e.t_s === r.t_s && e.room === r.room)) expect(r.present, `unexpected row t ${r.t_s} ${r.room}`).toBe(0);
  });

  it('metrics.residential_lift_awt', { timeout: 300_000 }, () => {
    // §11 Lift AWT (residential) = mean elevator wait (t_served − t_join of el1 queue records), reported in the run record
    // as summary.metrics.lift_awt_s (§4: one value per §11 metric). residential-floor: el1 interval 60 s, car 8, no stair,
    // so every L01 trip rides el1. 500 residents arrive at the street door as a Poisson process λ = 1/30 s (test-side
    // stream; ≈ 2 riders per 60 s interval each way, well below the car's 8), walk to the L01 corridor, stand 5 s, ride down
    // and leave ⇒ ≈ 1000 waits. Bands: §12 elevator mean wait 0.55 × 60 ± 0.05 × 60 = [30, 36] s; §11 benchmark 25–42 s (S12).
    // Housing amendment 7 (owner 2026-10-27; spec §13 "Housing (R14 step 3)", "Gate-author amendments" 7): run under the
    // legacy-equivalent config (fixtures/housing/legacy-equivalent.json: start_at_home false, every residential rate 0), so
    // the line keeps testing the lift wait model alone; the bands are unchanged. The with-trips lift wait is the
    // vertical-wait card's number vs S12, displayed and not gated.
    const N = 500, lambda = 1 / 30, rng = createStreams(4242).generator;
    let t = 0;
    const actors: ScriptedActor[] = Array.from({ length: N }, (_, i) => {
      t += -Math.log(1 - rng.float()) / lambda;
      return { arrive_s: Math.round(t * 10) / 10, agenda: [{ level: 'L01', point: [2 + (i % 26), 10.5 + (i % 3) * 0.5] as [number, number], dwell_s: 5 }], depart: true };
    });
    const sim = createSim(load(raw('residential-floor')), legacyEquivalent({
      preset: 'residential',
      run: { seed: 1, dt_s: 0.1, duration_s: Math.ceil(t) + 300, walk_cell_m: 0.5, record_every_steps: 1000 },
      population: { actors },
    }));
    while (!sim.done) sim.step();

    const waits = sim.events
      .filter((e): e is Extract<EventRecord, { kind: 'queue' }> => e.kind === 'queue' && e.queue.startsWith('el1:'))
      .map((e) => e.t_served - e.t_join);
    expect(waits.length).toBeGreaterThanOrEqual(900);
    const mean = waits.reduce((s, w) => s + w, 0) / waits.length;
    const awt = sim.runRecord().summary.metrics.lift_awt_s;
    expect(typeof awt, 'summary.metrics.lift_awt_s reported').toBe('number');
    expect(Math.abs(awt - mean), `lift_awt_s ${awt} vs mean el1 wait ${mean} over ${waits.length}`).toBeLessThanOrEqual(1e-9);
    expect(awt).toBeGreaterThanOrEqual(30); // §12: 0.55 × interval ± 0.05 × interval, interval 60 s
    expect(awt).toBeLessThanOrEqual(36);
    expect(awt).toBeGreaterThanOrEqual(25); // §11: S12 residential AWT benchmark 25–42 s
    expect(awt).toBeLessThanOrEqual(42);
  });
});
