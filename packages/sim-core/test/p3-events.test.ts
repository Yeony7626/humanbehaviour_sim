import { describe, expect, it } from 'vitest';
import { createSim, isDwelling, type EventRecord, type PartialRunConfig, type Plan, type Sim } from '../src/index';
import { load, raw } from './fixtures';

const DT = 0.1;
type EventRec = Extract<EventRecord, { kind: 'event' }>;
type DwellRec = Extract<EventRecord, { kind: 'dwell' }>;
const eventRecords = (sim: Sim) => sim.events.filter((e): e is EventRec => e.kind === 'event');
const roomIndex = (plan: Plan, id: string) => plan.rooms.findIndex((r) => r.id === id);

/** Three occupants seated at their desks all day; the third arrives `late_s` later. */
function meetingConfig(late_s: number, extra: Partial<PartialRunConfig> = {}): PartialRunConfig {
  return {
    run: { seed: 3, dt_s: DT, duration_s: 600, walk_cell_m: 0.25, record_every_steps: 1 },
    parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } }, // no spontaneous trips: the test spawns its own events
    population: {
      actors: [
        { arrive_s: 0, agenda: [{ target: 'L01-work-t0' }], depart: false },
        { arrive_s: 0, agenda: [{ target: 'L01-work-t1' }], depart: false },
        { arrive_s: late_s, agenda: [{ target: 'L01-work-t2' }], depart: false },
      ],
      events: [{ kind: 'meeting', participants: [0, 1, 2], t_start_s: 10, duration_s: 120, space: { tag: 'meeting', nearest_to: 'L01-work' } }],
    },
    ...extra,
  };
}

/** Step until every listed actor dwells in `room`; returns the arrival step of each (first step dwelling there). */
function arrivalsIn(sim: Sim, ids: number[], room: number): number[] {
  const at = ids.map(() => -1);
  while (!sim.done && at.some((x) => x < 0)) {
    sim.step();
    ids.forEach((id, k) => { const a = sim.actors[id]; if (at[k] < 0 && isDwelling(a.state) && a.dwell_room === room) at[k] = sim.steps - 1; });
  }
  return at;
}

describe('P3 events', () => {
  it('events.meeting_waits_for_all_participants', () => {
    const plan = load(raw('office-floor')), meet = roomIndex(plan, 'L01-meet');
    const config = meetingConfig(60);
    // Keep this meeting-timing fixture on one travel mode; stochastic lift waits are a separate vertical gate.
    config.parameters!.vertical = { stair_share: { up: { '1': 1 } } };
    const sim = createSim(plan, config);
    const at = arrivalsIn(sim, [0, 1, 2], meet);
    expect(at.every((x) => x >= 0)).toBe(true);
    expect(at[2]).toBeGreaterThan(Math.max(at[0], at[1]) + 500); // the late one arrives ≥ 50 s after the others
    // Early participants wait in the room (dwelling, not released) until the last arrives; the manager sees the last arrival at the next step's phase 1.
    const ev = [...sim.manager.events.values()].find((e) => e.kind === 'meeting')!;
    expect(ev.state).toBe('gathering');
    sim.step();
    expect(ev.state).toBe('running');
    expect(ev.t0_step).toBe(at[2]); // t0 = arrival of the last participant
    while (!sim.done && ev.state === 'running') sim.step();
    const rec = eventRecords(sim).find((e) => e.event_kind === 'meeting')!;
    expect(rec).toBeDefined();
    expect(rec.participants).toEqual([0, 1, 2]);
    expect(rec.space).toBe('L01-meet');
    expect(rec.t0).toBeCloseTo(at[2] * DT, 9);
    expect(rec.t1 - rec.t0).toBeCloseTo(120, 9);
    expect(rec.interrupted).toBeUndefined();
    // All three were held in the meeting room from t0 to t1 (dwell records in L01-meet spanning the event).
    for (const id of [0, 1, 2]) {
      const d = sim.events.find((e): e is DwellRec => e.kind === 'dwell' && e.actor === id && e.room === 'L01-meet')!;
      expect(d, `actor ${id}`).toBeDefined();
      expect(d.t0).toBeLessThanOrEqual(rec.t0 + 1e-9);
      expect(d.t1).toBeCloseTo(rec.t1, 9);
    }
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE') || w.startsWith('W_EVENT_DROPPED'))).toEqual([]);
  });

  it('events.spontaneous_chat_dropped_when_meeting_has_priority', () => {
    const plan = load(raw('office-floor')), meet = roomIndex(plan, 'L01-meet');
    const sim = createSim(plan, meetingConfig(0));
    const at = arrivalsIn(sim, [0, 1, 2], meet);
    sim.step();
    const meeting = [...sim.manager.events.values()].find((e) => e.kind === 'meeting')!;
    expect(meeting.state).toBe('running');
    // A chat between two meeting participants spawned while the meeting runs: dropped (skeleton event wins, §9).
    sim.step(100);
    const dropped0 = sim.manager.dropped;
    const chatId = sim.spawn({ kind: 'chat', participants: [0, 1], duration_s: 30 });
    sim.step(2);
    expect(sim.manager.events.get(chatId)!.state).toBe('dropped');
    expect(sim.manager.dropped).toBe(dropped0 + 1);
    while (!sim.done && meeting.state === 'running') sim.step();
    const m = eventRecords(sim).find((e) => e.event_kind === 'meeting')!;
    expect(m.t0).toBeCloseTo(Math.max(...at) * DT, 9);
    // No chat record for actor 0 overlaps the meeting.
    const chats = eventRecords(sim).filter((e) => e.event_kind === 'chat' && e.participants.includes(0));
    expect(chats.filter((c) => c.t0 < m.t1 && c.t1 > m.t0)).toEqual([]);
    // Control: the same chat after the meeting (both back at their desks) runs and is recorded.
    while (!sim.done && !(isDwelling(sim.actors[0].state) && isDwelling(sim.actors[1].state) && sim.actors[0].event < 0 && sim.actors[1].event < 0)) sim.step();
    const okId = sim.spawn({ kind: 'chat', participants: [0, 1], duration_s: 30 });
    sim.step(320);
    const ok = eventRecords(sim).find((e) => e.event_id === `chat-${okId}`)!;
    expect(ok).toBeDefined();
    expect(ok.t0).toBeGreaterThanOrEqual(m.t1);
    expect(ok.t1 - ok.t0).toBeCloseTo(30, 9);
  });

  it('events.spontaneous_event_interrupted_by_skeleton_event (priority rule, complement of the gate line)', () => {
    const plan = load(raw('office-floor'));
    const sim = createSim(plan, meetingConfig(0));
    sim.step(20); // t = 2 s: both occupants are walking in (an in-place chat does not move anyone)
    const chatId = sim.spawn({ kind: 'chat', participants: [0, 1], duration_s: 600 }); // would outlast the meeting start at t = 10
    sim.step();
    expect(sim.manager.events.get(chatId)!.state).toBe('running');
    while (!sim.done && !eventRecords(sim).some((e) => e.event_id === `chat-${chatId}`)) sim.step();
    const chat = eventRecords(sim).find((e) => e.event_id === `chat-${chatId}`)!;
    expect(chat.interrupted).toBe(true);
    expect(chat.t1).toBeCloseTo(10, 9); // cut at the meeting's t_start
  });

  it('events.spontaneous_event_fires_next_step', () => {
    const plan = load(raw('office-floor'));
    const sim = createSim(plan, meetingConfig(0, { population: { actors: meetingConfig(0).population!.actors, events: [] } }));
    arrivalsIn(sim, [0, 1], roomIndex(plan, 'L01-work'));
    sim.step(5);
    const n = sim.steps - 1; // the step just executed: the event is spawned "at n"
    const id = sim.spawn({ kind: 'chat', participants: [0, 1], duration_s: 20 });
    expect(sim.manager.events.get(id)!.state).toBe('pending');
    sim.step(); // step n + 1
    const ev = sim.manager.events.get(id)!;
    expect(ev.state).toBe('running');
    expect(ev.t0_step).toBe(n + 1);
    sim.step(250);
    const rec = eventRecords(sim).find((e) => e.event_id === `chat-${id}`)!;
    expect(rec.t0).toBeCloseTo((n + 1) * DT, 9);
    expect(rec.t1).toBeCloseTo((n + 1) * DT + 20, 9);
    // A space event (wc trip) also fires at n + 1: it starts gathering then; t0 is the arrival (§9).
    const m = sim.steps - 1;
    const trip = sim.spawn({ kind: 'wc', participants: [0], space: { tag: 'wc', nearest_to: 'L01-work' } });
    sim.step();
    expect(sim.manager.events.get(trip)!.state).toBe('gathering');
    expect(sim.manager.events.get(trip)!.t_start_step).toBe(m + 1);
    expect(sim.actors[0].event).toBe(trip);
  });

  it('events.full_bookable_room_goes_next_nearest_free', () => {
    // office-floor with the L01 washroom re-labelled as a second meeting room (farther from the workstations than L01-meet).
    const f = raw('office-floor');
    f.rooms.find((r: any) => r.id === 'L01-wc').label = 'Meeting Room 2';
    const plan = load(f);
    expect(plan.rooms.find((r) => r.id === 'L01-wc')!.tag).toBe('meeting');
    expect(plan.rooms.find((r) => r.id === 'L01-wc')!.bookable).toBe(true);
    // Hand calc (spec §7 graph cost = centroid distance / 1.34 over door edges): work → corr → meet = (15 + 7.07) / 1.34 = 16.47 s;
    // work → corr → wc-as-meeting = (15 + 9.01) / 1.34 = 17.92 s ⇒ L01-meet is nearest, L01-wc next.
    const cfg: PartialRunConfig = {
      run: { seed: 5, dt_s: DT, duration_s: 900, walk_cell_m: 0.25, record_every_steps: 10 },
      parameters: { speed: { free_sd_mps: 0 }, intermediate: { per_day: {} } },
      population: {
        actors: Array.from({ length: 8 }, (_, i) => ({ arrive_s: 0, agenda: [{ target: `L01-work-t${i}` }], depart: false })),
        events: [
          { kind: 'meeting', participants: [0, 1, 2], t_start_s: 5, duration_s: 600, space: { tag: 'meeting', nearest_to: 'L01-work' } },
          { kind: 'meeting', participants: [3, 4, 5], t_start_s: 20, duration_s: 600, space: { tag: 'meeting', nearest_to: 'L01-work' } },
          { kind: 'meeting', participants: [6, 7], t_start_s: 40, duration_s: 60, space: { tag: 'meeting', nearest_to: 'L01-work' } },
        ],
      },
    };
    const sim = createSim(plan, cfg);
    while (!sim.done) sim.step();
    const recs = eventRecords(sim).filter((e) => e.event_kind === 'meeting' && !('dropped' in e)).sort((a, b) => a.participants[0] - b.participants[0]);
    expect(recs.map((r) => r.space)).toEqual(['L01-meet', 'L01-wc']); // first takes the nearest; second goes to the next nearest free
    expect(recs.map((r) => r.participants)).toEqual([[0, 1, 2], [3, 4, 5]]);
    // Both rooms held ⇒ the third meeting finds no free bookable room and is dropped (unmet precondition, §9).
    const third = [...sim.manager.events.values()].find((e) => e.participants.includes(6))!;
    expect(third.state).toBe('dropped');
    expect(sim.warnings.some((w) => w.includes('W_EVENT_NO_SPACE'))).toBe(true);
    expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE'))).toEqual([]);
  });

  it('events.v2_toggle_throws_E_V2_NOT_BUILT', () => {
    const plan = load(raw('office-floor'));
    expect(() => createSim(plan, { ...meetingConfig(0), run: { ...meetingConfig(0).run, event_manager: 'v2' } })).toThrow(/E_V2_NOT_BUILT/);
  });
});
