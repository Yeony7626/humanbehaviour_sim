import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson, createSim, createStreams, sha256Hex, splitmix32, stepsOf, Xoshiro128, type PartialRunConfig } from '../src/index';
import { load, raw } from './fixtures';

const cfg = (seed: number): PartialRunConfig => ({
  run: { seed, duration_s: 200, walk_cell_m: 0.25, snapshot_every_s: 60, snapshot_offset_s: 30 },
  population: {
    actors: [
      { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 40 }, { level: 'L01', point: [27.5, 3], dwell_s: 10 }] },
      { arrive_s: 5, role: 'visitor', agenda: [{ target: 'L00-counter', dwell_s: 30 }, { target: 'L01-office-t0', dwell_s: 60 }] },
      { arrive_s: 12.5, agenda: [{ target: 'L00-cafe-t2', dwell_s: 25 }, { target: 'L01-work-t3', dwell_s: 50 }] },
    ],
  },
});

const run = (seed: number) => { const s = createSim(load(raw('office-floor')), cfg(seed)); while (!s.done) s.step(); return s; };
const eventBytes = (s: { events: unknown[] }) => Buffer.from(JSON.stringify(s.events));

describe('P2 determinism', () => {
  it('determinism.same_seed_byte_identical_log', () => {
    const a = run(42), b = run(42);
    expect(a.log.count).toBeGreaterThan(100);
    expect(a.events.length).toBeGreaterThan(5);
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes()))).toBe(0);
    expect(Buffer.compare(eventBytes(a), eventBytes(b))).toBe(0);
    expect(a.runRecord()).toEqual(b.runRecord());
  });

  it('determinism.different_seed_differs', () => {
    const a = run(42), b = run(43);
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes()))).not.toBe(0);
    expect(a.runRecord().config.hash).toBe(b.runRecord().config.hash); // §2.6: config.hash leaves out run.seed (owner 2026-10-18, (j) option 1)
  });

  it('keyframe.resume_equals_continuous', () => {
    const a = run(42);
    const b = createSim(load(raw('office-floor')), cfg(42));
    b.step(stepsOf(60, b.dt));
    const kf = b.keyframe();
    b.step(stepsOf(30, b.dt)); // wander on to 90 s, then rewind
    b.restore(kf);
    expect(b.t).toBeCloseTo(60 - b.dt, 9);
    while (!b.done) b.step();
    expect(Buffer.compare(Buffer.from(a.log.bytes()), Buffer.from(b.log.bytes()))).toBe(0);
    expect(Buffer.compare(eventBytes(a), eventBytes(b))).toBe(0);
    expect(b.snapshots).toEqual(a.snapshots);
  });

  it('rng streams are xoshiro128** seeded by splitmix32 (reference values)', () => {
    // Published xoshiro128** vector from state {1,2,3,4} and literal splitmix32(0) outputs (decisions.md 2026-10-17 carry-over 1).
    const x = new Xoshiro128(1, 2, 3, 4);
    expect(Array.from({ length: 10 }, () => x.next())).toEqual([11520, 0, 5927040, 70819200, 2031721883, 1637235492, 1287239034, 3734860849, 3729100597, 4258142804]);
    const sm = splitmix32(0);
    expect([sm(), sm(), sm()]).toEqual([1684164658, 3653269916, 2939563536]);
    // Stream k takes the next four splitmix32 outputs in STREAMS order: the generator stream of seed 0 starts with those literals.
    const s = createStreams(0);
    expect(s.generator.state().slice(0, 3)).toEqual([1684164658, 3653269916, 2939563536]);
    expect(s.generator.state().slice(0, 4).every((x) => Number.isInteger(x) && x >= 0 && x < 2 ** 32)).toBe(true);
    const f = s.dwell.float();
    expect(f).toBeGreaterThanOrEqual(0); expect(f).toBeLessThan(1);
    // Two seeds give different first draws; same seed, same stream, same draw.
    expect(createStreams(1).arrivals.next()).not.toBe(createStreams(2).arrivals.next());
    expect(createStreams(1).arrivals.next()).toBe(createStreams(1).arrivals.next());
  });

  it('config / plan hash is SHA-256 of canonical JSON', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    const long = 'behaviour-sim ✓ '.repeat(97);
    expect(sha256Hex(long)).toBe(createHash('sha256').update(long).digest('hex'));
    expect(canonicalJson({ b: 1, a: [2, { d: null, c: 'x' }] })).toBe('{"a":[2,{"c":"x","d":null}],"b":1}');
  });
});

