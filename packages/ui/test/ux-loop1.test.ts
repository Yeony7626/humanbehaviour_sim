// UX loop 1 — the coding agent's own tests (not a gate): the job manager's ETA from measured throughput (R3b), the
// What-if plain words (R8b / R8e / R8f), the caption wrap of the PNG export (R10a), plurals (R6f) and the frame-hold of
// the animation clock (R1c).
import { describe, expect, it } from 'vitest';
import type { Plan } from '@behavior-sim/sim-core';
import { JobManager, minText, workOf } from '../src/app/jobs';
import { beforeLookup, editText, headlineOf, overlapWarnings } from '../src/whatif/describe';
import { wrapText } from '../src/export/download';
import { nounN } from '../src/app/design/findings';
import { AnimClock, holdVisible } from '../src/app/flow/clock';
import { variantName } from '../src/whatif/WhatIf';

describe('R3 job manager', () => {
  it('jobs.eta_from_measured_throughput', () => {
    let now = 0, p = 0;
    const m = new JobManager(() => now);
    m.throughput = 1000; // person-s per wall-s (prior)
    const job = m.add({ id: 'a', kind: 'review', name: 'Simulating 5 days of X in parallel', work: 600_000, progress: () => p, phase: () => (p >= 1 ? 'done' : 'running') });
    // Before a rate settles: the learnt throughput (600 000 / 1000 s).
    expect(job.eta).toBeCloseTo(600, 0);
    // The job actually does 2000 p·s per second: after 20 s the smoothed rate takes over.
    for (let t = 1; t <= 20; t++) { now = t * 1000; p = (2000 * t) / 600_000; m.sample(); }
    expect(job.rate).toBeGreaterThan(1900);
    expect(job.eta).toBeCloseTo((600_000 - 40_000) / job.rate, 0);
    expect(m.headline()).toMatch(/^Simulating 5 days of X in parallel: ≈ \d+ min$/);
    // Finishing teaches the throughput.
    now = 300_000; p = 1; m.sample();
    expect(job.state).toBe('done');
    expect(m.throughput).toBeGreaterThan(1000);
    expect(m.running().length).toBe(0);
  });

  it('jobs.cancel_and_estimates', () => {
    const m = new JobManager(() => 0);
    m.throughput = 100;
    let stopped = false;
    m.add({ id: 'b', kind: 'ab', name: 'Comparing A vs B', work: 6000, progress: () => 0, phase: () => 'running', cancel: () => { stopped = true; } });
    expect(m.estimateMin(6000)).toBeCloseTo(2, 5); // its own 60 s + the 60 s already queued ahead
    m.cancel('b');
    expect(stopped).toBe(true);
    expect(m.jobs[0].state).toBe('cancelled');
    expect(minText(0.5)).toBe('< 1 min');
    expect(minText(80)).toBe('≈ 1 h 20 min');
    expect(workOf(10, 3600, 5)).toBe(180_000);
  });
});

describe('R8 What-if in plain words', () => {
  const base = {
    id: 'p', levels: [{ id: 'L01' }], rooms: [], doors: [{ id: 'D-1', level: 'L01', segment: [[5, 0], [5, 2]], rooms: ['a', 'b'], width_m: 1, swing: 'none', leaf_into_path: false, access_controlled: false }],
    targets: [{ id: 'd1', level: 'L01', type: 'desk', point: [2, 2] }], obstacles: [{ id: 't1', level: 'L01', polygon: [[0, 0], [1, 0], [1, 1], [0, 1]], height_m: 0.75, name: 'Meeting table', see_through: 'frosted' }],
  } as unknown as Plan;

  it('whatif.edit_log_sentences', () => {
    const edits = [{ op: 'modify' as const, id: 't1', set: { height_m: 1.8, see_through: 'glazed' as const } }];
    expect(editText(edits[0], beforeLookup(base, edits, 0))).toBe('Meeting table: height 0.75 m → 1.8 m, frosted glass → clear glass');
    expect(editText({ op: 'remove', id: 't1' }, beforeLookup(base, [], 0))).toBe('Removed meeting table');
  });

  it('whatif.overlap_warnings', () => {
    const wall = { id: 'v-wall-1', level: 'L01', segment: [[2, 0], [2, 4]] as [[number, number], [number, number]], name: 'Wall' };
    const applied = { ...base, obstacles: [...base.obstacles, wall] } as unknown as Plan;
    const w = overlapWarnings(base, applied, [{ op: 'add', element: wall as never }]);
    expect(w.some((x) => x.startsWith('Wall sits on 1 desk'))).toBe(true);
    const door = { ...wall, id: 'v-wall-2', segment: [[4, 1], [6, 1]] as [[number, number], [number, number]] };
    const w2 = overlapWarnings(base, { ...base, obstacles: [door] } as unknown as Plan, [{ op: 'add', element: door as never }]);
    expect(w2).toEqual(['Wall blocks a door (D-1).']);
  });

  it('whatif.headline_sentence', () => {
    const ch = [{ id: 'a', name: 'A', a: 600, b: 300 }, { id: 'b', name: 'B', a: 600, b: 420 }];
    // 1200 → 720 s per 100 person-h = −40 %; per day with 200 person-h: 12 → 7.2 min each on average.
    expect(headlineOf(ch, true, 'The added screen', (v) => v * 2)).toBe("The added screen cuts passers' view of 2 desks or rooms by about 40 % (20 → 12 min a day each, on average); walking unchanged (same walks).");
    expect(headlineOf([], false, 'The added screen', (v) => v)).toMatch(/no desk or room changes/);
    expect(variantName('What-if 1')).toBe('Variant 1');
  });
});

describe('R10 / R6 / R1 small rules', () => {
  it('export.caption_wraps_inside_width', () => {
    const lines = wrapText('Found: the farthest desk is 30.3 m from an exit-stair door, within the 45 m limit.', 120, (t) => 6 * t.length);
    expect(lines.every((l) => 6 * l.length <= 120 || !l.includes(' '))).toBe(true);
    expect(lines.join(' ')).toBe('Found: the farthest desk is 30.3 m from an exit-stair door, within the 45 m limit.');
  });
  it('copy.plurals', () => {
    expect(nounN(1, 'desks')).toBe('desk');
    expect(nounN(3, 'units')).toBe('units');
  });
  it('clock.dashes_off_and_hold_without_observer', () => {
    const c = new AnimClock();
    expect(c.dashes).toBe(false);
    const release = holdVisible(c, null);
    expect(c.holderCount).toBe(1);
    release();
    expect(c.holderCount).toBe(0);
  });
});
