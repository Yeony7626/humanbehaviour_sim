// Phase 4 gate — encounter classifier, observer codes, LOS bands (spec §10, §13 P4).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODE, createSim, defaultConfig, EncounterDetector, losClass, losClassGrid, observerCodes, type EncActor, type EventRecord, type Sim } from '../src/index';
import { load, raw } from './fixtures';
import { pinchRun } from './p4-scenarios';

const log = JSON.parse(readFileSync(new URL('../../../fixtures/logs/synthetic-3-actor.json', import.meta.url), 'utf8'));
const P = { r_m: 1.5, T_s: 20, facing_deg: 60 }; // spec §2.1 encounter defaults

interface Key { t: number; x: number; y: number; heading_deg: number; state: number; event: number }
type Track = { id: number; track: Key[] }[];

/** Expand piecewise-constant tracks to per-step actor states and run the detector over them. */
function replay(tracks: Track, dt: number, duration_s: number, los?: (l: number, a: EncActor, b: EncActor) => boolean, onStep?: (n: number, d: EncounterDetector, actors: EncActor[]) => void) {
  const d = new EncounterDetector(P, dt, ['L00'], los);
  const out: EventRecord[] = [];
  const steps = Math.round(duration_s / dt);
  for (let n = 0; n <= steps; n++) {
    const t = n * dt;
    const actors = tracks.map(({ id, track }) => {
      const k = [...track].reverse().find((s) => s.t <= t + 1e-9)!;
      return { id, x: k.x, y: k.y, level: 0, heading: (k.heading_deg * Math.PI) / 180, state: k.state, event: k.event };
    });
    d.step(n, actors, out);
    onStep?.(n, d, actors);
    if (n === steps) d.flush(n, out);
  }
  return out.filter((e): e is Extract<EventRecord, { kind: 'encounter' }> => e.kind === 'encounter');
}

const still = (id: number, x: number, y: number, heading_deg: number, state = 7, event = -1): Track[number] => ({ id, track: [{ t: 0, x, y, heading_deg, state, event }] });

describe('P4 encounters', () => {
  it('encounter.classifier_planned_chance_copresence', () => {
    const recs = replay(log.actors, log.meta.dt_s, log.meta.duration_s);
    const got = recs.map((r) => ({ encounter: r.encounter, a: r.a, b: r.b, t0: Math.round(r.t0 * 1e6) / 1e6, t1: Math.round(r.t1 * 1e6) / 1e6 }));
    const sort = (xs: typeof got) => [...xs].sort((p, q) => p.a - q.a || p.b - q.b);
    expect(sort(got)).toEqual(sort(log.meta.expected.encounters));
    expect(recs.filter((r) => r.encounter === 'planned').length).toBe(1);
    expect(recs.filter((r) => r.encounter === 'chance').length).toBe(1);
    expect(recs.filter((r) => r.encounter === 'copresence').length).toBe(1);
  });

  it('snapshot.observer_codes_match_hand_labels', () => {
    let snap: ReturnType<typeof observerCodes> | null = null;
    const tick = Math.round(log.meta.snapshot_t_s / log.meta.dt_s);
    replay(log.actors, log.meta.dt_s, log.meta.duration_s, undefined, (n, d, actors) => {
      if (n === tick) snap = observerCodes(actors, d.interacting, (id) => log.actors[id].target_type === 'desk');
    });
    const name = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
    expect([...snap!.codes].map((c) => name[c])).toEqual(log.meta.expected.codes);
    expect(snap!.visiting).toEqual(log.meta.expected.visiting);
    expect(snap!.chatting).toEqual(log.meta.expected.chatting);
  });

  it('encounter.queued_and_riding_excluded', () => {
    // Two actors 1 m apart, facing each other for 40 s; one queued (3), then riding (4), then on a stair (5): no record at all.
    for (const s of [3, 4, 5]) expect(replay([still(0, 0, 0, 0), still(1, 1, 0, 180, s)], 0.1, 40)).toEqual([]);
    // Control: both standing ⇒ chance at 20 s.
    expect(replay([still(0, 0, 0, 0), still(1, 1, 0, 180)], 0.1, 40).map((r) => [r.encounter, r.t0])).toEqual([['chance', 20]]);
  });

  it('encounter.facing_required', () => {
    // Back to back for 40 s ⇒ co-presence only; one turns at 10 s to face the other ⇒ chance at 10 + 20 = 30 s. The 20 s of
    // facing contact before recognition belong to the chance encounter, not to co-presence (A), so co-presence ends at 10 s.
    const back = replay([still(0, 0, 0, 180), still(1, 1, 0, 0)], 0.1, 40);
    expect(back.map((r) => r.encounter)).toEqual(['copresence']);
    const turn = replay([still(0, 0, 0, 0), { id: 1, track: [{ t: 0, x: 1, y: 0, heading_deg: 0, state: 7, event: -1 }, { t: 10, x: 1, y: 0, heading_deg: 180, state: 7, event: -1 }] }], 0.1, 40);
    expect(turn.map((r) => [r.encounter, Math.round(r.t0 * 10) / 10, Math.round(r.t1 * 10) / 10])).toEqual([['copresence', 0, 10], ['chance', 30, 40]]);
    // 61° off is not facing (limit 60°).
    const off = replay([still(0, 0, 0, 61), still(1, 1, 0, 180)], 0.1, 40);
    expect(off.map((r) => r.encounter)).toEqual(['copresence']);
  });

  it('encounter.recruitment_candidate_counted', () => {
    // Actor 1 walks past seated actor 0 along y = 1 (closest 1 m) at 1 m/s: one candidate record while within 1.5 m.
    const walk = { id: 1, track: Array.from({ length: 81 }, (_, i) => ({ t: i * 0.1, x: -4 + i * 0.1, y: 1, heading_deg: 0, state: 2, event: -1 })) };
    const recs = replay([still(0, 0, 0, 90, 6), walk], 0.1, 8);
    const cand = recs.filter((r) => r.encounter === 'candidate');
    expect(cand.length).toBe(1);
    // In range while |x| ≤ √(1.5² − 1²) = 1.118 m ⇒ about 2.2 s.
    expect(Math.abs(cand[0].t1 - cand[0].t0 - 2 * Math.sqrt(1.5 ** 2 - 1))).toBeLessThanOrEqual(0.2);
    expect(recs.filter((r) => r.encounter === 'copresence').length).toBe(1); // the passing pair is also co-presence (§10 rule 3)
    // A wall between them (no line of sight) ⇒ no candidate.
    expect(replay([still(0, 0, 0, 90, 6), walk], 0.1, 8, () => false).filter((r) => r.encounter === 'candidate')).toEqual([]);
  });

  it('encounter.detector_runs_in_the_sim_world_pass', () => {
    const sim = pinchRun();
    const enc = sim.events.filter((e) => e.kind === 'encounter');
    expect(enc.length).toBeGreaterThan(0);
    expect(enc.every((e) => e.kind === 'encounter' && e.a < e.b && e.t1 >= e.t0)).toBe(true);
  });

  it('snapshot.sim_codes_match_actor_states', { timeout: 120_000 }, () => {
    // Not a gate line (P4 report G5): codes read off `sim.snapshots` agree with the actor states and the detector's
    // `interacting` flags at the snapshot step (taken after that step's world pass). Two runs: a generated office morning
    // (07:00–10:00, 22 actors) for sitting / standing / interacting groups, and 10 lift riders for queued (3) and riding (4).
    const want = (s: number) => (s === 6 ? CODE.sitting : s === 7 || s === 3 ? CODE.standing : CODE.walking);
    const bad: string[] = [], seen = new Set<number>();
    const check = (sim: Sim) => {
      while (!sim.done) {
        const k = sim.snapshots.length;
        sim.step();
        if (sim.snapshots.length === k) continue;
        const { codes, t_s } = sim.snapshots[k];
        expect(codes.length).toBe(sim.actors.length);
        for (const a of sim.actors) {
          const c = codes[a.id], int = sim.encounters.interacting[a.id] === 1;
          seen.add(a.state);
          const ok = a.state === 0 ? c === CODE.absent
            : c === CODE.interacting ? (a.state === 6 || a.state === 7) && int
            : !int && c === want(a.state);
          if (!ok) bad.push(`t ${t_s} actor ${a.id} state ${a.state} code ${c}`);
        }
      }
      return sim;
    };
    const day = check(createSim(load(raw('office-floor')), {
      preset: 'office', run: { seed: 1, duration_s: 3 * 3600, record_every_steps: 1000, snapshot_every_s: 600, snapshot_offset_s: 0 },
      occupancy: { k_meas: { default: 1, peak: 1 }, k_user: { 'L01-work': 1.5, 'L01-office': 8 / 3 } }, // 20 occupants, as the P3 tests
    }));
    check(createSim(load(raw('office-floor')), {
      run: { seed: 1, duration_s: 120, walk_cell_m: 0.5, record_every_steps: 1000, snapshot_every_s: 1, snapshot_offset_s: 0 },
      population: { actors: Array.from({ length: 10 }, (_, i) => ({ arrive_s: 3 * i, impaired: true, agenda: [{ level: 'L01', point: [12 + i, 7] as [number, number] }] })) },
    }));
    expect(day.snapshots.length).toBe(19);
    expect(bad).toEqual([]);
    expect([0, 2, 3, 4, 6, 7].filter((s) => !seen.has(s)), 'states never seen at a snapshot').toEqual([]);
    expect(day.snapshots.some((s) => s.codes.some((c) => c === CODE.interacting))).toBe(true);
    expect(day.snapshots.some((s) => s.visiting.length > 0 || s.chatting.length > 0)).toBe(true);
  });

  it('los.class_per_cell_matches_bands', () => {
    // Fruin bands (spec §2.1, S6), written out: walkway A ≥ 12 · B 3.7–12 · C 2.2–3.7 · D 1.4–2.2 · E 0.6–1.4 · F < 0.6 m²/p;
    // stair A ≥ 1.9 · B 1.6–1.9 · C 1.1–1.6 · D 0.7–1.1 · E 0.5–0.7 · F < 0.5.
    const walk: [number, string][] = [[20, 'A'], [12, 'A'], [11.99, 'B'], [3.7, 'B'], [3.69, 'C'], [2.2, 'C'], [2.19, 'D'], [1.4, 'D'], [1.39, 'E'], [0.6, 'E'], [0.59, 'F'], [0.1, 'F']];
    const stair: [number, string][] = [[5, 'A'], [1.9, 'A'], [1.89, 'B'], [1.6, 'B'], [1.59, 'C'], [1.1, 'C'], [1.09, 'D'], [0.7, 'D'], [0.69, 'E'], [0.5, 'E'], [0.49, 'F']];
    const c = defaultConfig().parameters.los;
    for (const [m2, cls] of walk) expect(losClass(m2, c.walkway), `walkway ${m2}`).toBe(cls);
    for (const [m2, cls] of stair) expect(losClass(m2, c.stair), `stair ${m2}`).toBe(cls);
    // Per cell: mean ρ of a cell = person-seconds ÷ (cell² × window); 0.25 m cell over 100 s.
    const ps = Float64Array.from([0, 0.0625 * 100 / 20, 0.0625 * 100 / 3, 0.0625 * 100 / 1, 0.0625 * 100 / 0.5]); // 20, 3, 1, 0.5 m²/p
    expect(losClassGrid(ps, 0.25, 100, c.walkway)).toEqual(['', 'A', 'C', 'E', 'F']);
  });
});
