// P6 visual review round 3 (R3-FIX3): the per-person denominator is the number of distinct people who arrived (actor ids
// in the seed's event log), not the entries (re-entries counted) nor the generated population (no-shows counted).
// Coding-agent test, not a gate file.
import { describe, expect, it } from 'vitest';
import { arrivedDistinct, type EventRecord } from '../src/index';

describe('R3-FIX3 arrived_distinct', () => {
  it('design.arrived_distinct_counts_people_not_entries', () => {
    // Actor 0: occupant, enters 08:00, leaves for lunch 12:00, re-enters 13:00 (two entries).
    // Actor 1: visitor, one entry, queues at reception, one planned encounter with actor 0.
    // Actor 2: occupant seen only as an encounter partner (sitting next to actor 0 all day).
    // Actor 3: in a meeting (event participants) only.
    // Actor 4: generated but a no-show: never in the log.
    const ev: EventRecord[] = [
      { kind: 'door_crossing', door: 'entry', actor: 0, t: 0, dir: 'ab' },
      { kind: 'dwell', actor: 0, room: 'office', target: 'desk-0', t0: 60, t1: 14400, posture: 'sitting' },
      { kind: 'door_crossing', door: 'entry', actor: 0, t: 14460, dir: 'ba' },
      { kind: 'door_crossing', door: 'entry', actor: 0, t: 18000, dir: 'ab' },
      { kind: 'door_crossing', door: 'entry', actor: 1, t: 3600, dir: 'ab' },
      { kind: 'queue', queue: 'reception', actor: 1, t_join: 3620, t_served: 3680 },
      { kind: 'encounter', encounter: 'planned', a: 0, b: 1, t0: 3700, t1: 3760, cell: 12, level: 'L00', posture_a: 'standing', posture_b: 'standing' },
      { kind: 'encounter', encounter: 'copresence', a: 0, b: 2, t0: 4000, t1: 4300, cell: 13, level: 'L00', posture_a: 'sitting', posture_b: 'sitting' },
      { kind: 'event', event_id: 'm1', event_kind: 'meeting', participants: [0, 3], t0: 5000, t1: 6800, space: 'meeting' },
      { kind: 'occupancy', room: 'office', t: 0, n: 2 },
    ];
    const entries = ev.filter((e) => e.kind === 'door_crossing' && e.dir === 'ab').length;
    expect(entries).toBe(3); // what population.arrived counts (re-entry included)
    expect(arrivedDistinct(ev)).toBe(4); // actors 0, 1, 2, 3; the no-show 4 is not in the log
    expect(arrivedDistinct([])).toBe(0);
  });
});
