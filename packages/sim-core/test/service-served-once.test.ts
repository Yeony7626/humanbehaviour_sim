// Coding-agent regression test (not a gate file): a served service-queue customer keeps its server while its walk to the
// counter is stopped (full cell / door token / speed 0), so each visit is queued and served exactly once (spec §10
// `queue`, movement/service.ts header). Defect: the stop overwrote Q.served with Q.blocked, the world pass freed the
// server, the join rule re-queued the customer, and it cycled queued → served → queued every 0.2 s (arch540 B, open-plan benching:
// ~290k reception records a day); the gridlock escape never fired because each cycle reset its timer.
import { describe, expect, it } from 'vitest';
import { createSim, Q, stepsOf, type EventRecord, type PartialRunConfig, type ScriptedActor, type Sim } from '../src/index';
import { load, raw } from './fixtures';

type QueueRec = Extract<EventRecord, { kind: 'queue' }>;
const SITTING = 6, STANDING = 7, QUEUED = 3;

/** Step to the end, counting every step on which an actor left Q.served other than by finishing its counter dwell (or an event claim / release). */
function run(s: Sim, until = Infinity) {
  const prevQ = new Int32Array(s.actors.length), prevSt = new Int32Array(s.actors.length), prevEv = new Int32Array(s.actors.length).fill(-1);
  let lost = 0, stalled = 0;
  while (!s.done && s.steps < until) {
    s.step();
    for (const a of s.actors) {
      const dwelt = prevSt[a.id] === SITTING || prevSt[a.id] === STANDING;
      if (prevQ[a.id] === Q.served && a.q_kind !== Q.served && !(a.q_kind === Q.none && (dwelt || a.event !== prevEv[a.id]))) lost++;
      if (a.q_kind === Q.served && a.state === QUEUED) stalled++;
      prevQ[a.id] = a.q_kind; prevSt[a.id] = a.state; prevEv[a.id] = a.event;
    }
  }
  return { lost, stalled };
}

const recordsAt = (s: Sim, sp: string) => {
  const per = new Map<number, number>();
  for (const e of s.events) if (e.kind === 'queue' && (e as QueueRec).queue === sp) per.set(e.actor, (per.get(e.actor) ?? 0) + 1);
  return per;
};

/** office-floor, 10 min: six staff stand on the one-server counter (its 1 m density cell full), eight visitors queue. */
function packedCounter(seed: number): PartialRunConfig {
  const actors: ScriptedActor[] = [];
  for (let i = 0; i < 6; i++) actors.push({ role: 'staff', arrive_s: 0, agenda: [{ target: 'L00-counter', posture: 'standing' }], depart: false });
  for (let i = 0; i < 8; i++) actors.push({ role: 'visitor', arrive_s: 20 + i * 15, agenda: [{ target: 'L00-counter' }, { level: 'L00', point: [5, 8], dwell_s: 10 }], depart: true });
  return { run: { seed, dt_s: 0.1, duration_s: 600, walk_cell_m: 0.25, record_every_steps: 1 }, population: { actors } };
}

describe('service queue: served once per visit', () => {
  it('packed_counter_minimal_scenario', () => {
    const s = createSim(load(raw('office-floor')), packedCounter(7));
    const { lost, stalled } = run(s);
    expect(lost, 'served customers that lost their server before the counter dwell').toBe(0);
    expect(stalled, 'the scenario must stop a served customer short of the counter').toBeGreaterThan(0);
    const per = recordsAt(s, 'sp-reception');
    const visitors = s.actors.filter((a) => a.script.role === 'visitor');
    expect(per.size).toBeGreaterThanOrEqual(4);
    for (const a of visitors) {
      expect(per.get(a.id) ?? 0, `visitor ${a.id}`).toBeLessThanOrEqual(1);
      if (a.goal_i >= 1) expect(per.get(a.id), `visitor ${a.id} passed the counter`).toBe(1);
    }
    // The stopped customer reaches the counter by the existing gridlock escape (30 s), not by cycling.
    expect(s.warnings.some((w) => w.startsWith('W_GRIDLOCK'))).toBe(true);
  });

  it('packed_counter_deterministic_and_resumes_mid_stop', () => {
    const a = createSim(load(raw('office-floor')), packedCounter(7)); run(a);
    const b = createSim(load(raw('office-floor')), packedCounter(7)); run(b);
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes()))).toBe(0);
    expect(JSON.stringify(b.events)).toBe(JSON.stringify(a.events));
    // Keyframe while a served customer is stopped (its stop timer lives in q_join), step on, restore, finish.
    expect(a.warnings.filter((w) => w.startsWith('W_GRIDLOCK')).length).toBeGreaterThan(0);
    const probe = createSim(load(raw('office-floor')), packedCounter(7));
    while (!probe.done && !probe.actors.some((x) => x.q_kind === Q.served && x.state === QUEUED)) probe.step();
    expect(probe.done).toBe(false);
    for (const lag of [0, stepsOf(10, probe.dt)]) {
      const c = createSim(load(raw('office-floor')), packedCounter(7));
      c.step(probe.steps + lag);
      const kf = c.keyframe();
      c.step(stepsOf(45, c.dt));
      c.restore(kf);
      while (!c.done) c.step();
      expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(c.log.bytes())), `lag ${lag}`).toBe(0);
      expect(JSON.stringify(c.events), `lag ${lag}`).toBe(JSON.stringify(a.events));
    }
  });

  // arch540 B, open-plan benching (scene arch540-b: office preset, k_meas 1), 09:00–10:30: the generated staff stand on the reception
  // counter and fill its cell; before the fix both walk cells cycled.
  for (const cell of [0.25, 0.5]) {
    it(`arch540_b_benching_reception_once_per_visit_walk_cell_${cell}`, { timeout: 600_000 }, () => {
      const cfg: PartialRunConfig = {
        preset: 'office', run: { seed: 1, walk_cell_m: cell, snapshot_every_s: 900, snapshot_offset_s: 450 },
        scenario: { window: { start_s: 32400, end_s: 37800 } }, occupancy: { k_meas: { default: 1, peak: 1 } },
      };
      const s = createSim(load(raw('arch540-b-open-benching')), cfg);
      const { lost } = run(s);
      expect(lost).toBe(0);
      const per = recordsAt(s, 'L02-sp-reception');
      expect(per.size).toBeGreaterThan(0);
      for (const a of s.actors.filter((x) => x.script.role === 'visitor')) {
        expect(per.get(a.id) ?? 0, `visitor ${a.id}`).toBeLessThanOrEqual(1);
        if (a.goal_i >= 1) expect(per.get(a.id), `visitor ${a.id} passed the counter`).toBe(1);
      }
    });
  }
});
