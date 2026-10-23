// P6 step-1 gate: counting lines (spec §13 P6 "Thresholds, grade levels, exits, counting lines, import", owner 2026-10-22,
// D1–D10, step 1: countline.flow_equals_hand_count; contract §1.2 count_lines[], §3 `done.count_lines`, §6, §11 "Counting
// lines"; tolerances §12 "Count-line crossings vs hand count: exact; ≤ 1e-12 relative").
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/thresholds/*`.
//
// API assumed (spec §6; shapes as read here, recorded in the gate-author report):
//   createCountLines(plan): { observe(t_s, frame: Float32Array), event(rec: EventRecord), result(): CountLineOutput }
//   CountLineOutput = { lines: [{ id, level, kind: 'threshold' | 'drawn', length_m, bin_s: 60, plus: Uint32Array,
//     minus: Uint32Array }] } — one line per passable threshold and per count_lines[] entry; bin b = [60 b, 60 (b + 1)) s
//     from run start; bins past the last one listed by the fixture must be 0.
//   countLineBuffers(out): ArrayBuffer[] — the transferable buffers (every plus / minus buffer among them).
//   p/min = plus + minus of a bin (bin_s 60); p/min/m = p/min ÷ length_m (spec §11 "Displayed as p/min and p/min/m").
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countLineBuffers, createCountLines, createSim, loadPlan, type EventRecord, type LoaderError, type PartialRunConfig, type Plan, type Sim } from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}
const rel = (got: number, want: number) => (want === 0 ? Math.abs(got) : Math.abs(got - want) / Math.abs(want));
/** Bin b of a count array (0 beyond its length). */
const bin = (a: ArrayLike<number>, b: number) => (b < a.length ? a[b] : 0);

describe('P6 step 1: counting lines (spec §13 P6)', () => {
  it('countline.flow_equals_hand_count', { timeout: 600_000 }, () => {
    // (a) Hand-written frames and lines.
    const CL = fx('thresholds/countline-frames.json'), M = CL.max_actors, X = CL.meta.expected;
    const plan = load(structuredClone(CL.plan));
    const counter = createCountLines(plan);
    const events: EventRecord[] = [...CL.events].sort((a: any, b: any) => (a.t ?? a.t1 ?? a.t_served) - (b.t ?? b.t1 ?? b.t_served));
    const tOf = (e: any) => e.t ?? e.t1 ?? e.t_served;
    let ei = 0;
    for (const f of CL.frames) {
      while (ei < events.length && tOf(events[ei]) <= f.t_s) counter.event(events[ei++]);
      const buf = new Float32Array(2 + 6 * M);
      buf[0] = f.t_s;
      buf[1] = f.actors.filter((a: any) => a).length;
      f.actors.forEach((a: any, i: number) => {
        const o = 2 + 6 * i;
        if (a) { buf[o] = a[0]; buf[o + 1] = a[1]; buf[o + 2] = a[2]; buf[o + 3] = 0; buf[o + 4] = 0; buf[o + 5] = a[3]; }
        else { buf[o] = NaN; buf[o + 1] = NaN; buf[o + 2] = 0; buf[o + 5] = 0; }
      });
      counter.observe(f.t_s, buf);
    }
    for (; ei < events.length; ei++) counter.event(events[ei]);
    const out = counter.result();
    expect(out.lines.map((l: any) => l.id).sort(), 'one line per passable threshold and per count_lines entry').toEqual(Object.keys(X).sort());
    for (const [id, x] of Object.entries<any>(X)) {
      const l: any = out.lines.find((y: any) => y.id === id);
      expect([l.kind, l.level, l.bin_s], `${id}: kind, level, bin_s`).toEqual([x.kind, x.level, 60]);
      expect(rel(l.length_m, x.length_m), `${id}: length_m ${l.length_m} vs ${x.length_m}`).toBeLessThanOrEqual(1e-12);
      expect(l.plus).toBeInstanceOf(Uint32Array);
      expect(l.minus).toBeInstanceOf(Uint32Array);
      const n = x.plus.length;
      expect([...Array(n).keys()].map((b) => bin(l.plus, b)), `${id}: + per minute`).toEqual(x.plus);
      expect([...Array(n).keys()].map((b) => bin(l.minus, b)), `${id}: − per minute`).toEqual(x.minus);
      for (let b = n; b < Math.max(l.plus.length, l.minus.length); b++) expect([bin(l.plus, b), bin(l.minus, b)], `${id}: bin ${b} beyond the frames`).toEqual([0, 0]);
      for (let b = 0; b < n; b++) {
        const pm = (bin(l.plus, b) + bin(l.minus, b)) * (60 / l.bin_s);
        expect(rel(pm, x.p_per_min[b]), `${id}: p/min bin ${b}`).toBeLessThanOrEqual(1e-12);
        expect(rel(pm / l.length_m, x.p_per_min_per_m[b]), `${id}: p/min/m bin ${b}: ${pm / l.length_m} vs ${x.p_per_min_per_m[b]}`).toBeLessThanOrEqual(1e-12);
      }
    }
    const bufs = countLineBuffers(out);
    for (const l of out.lines as any[]) for (const a of [l.plus, l.minus]) expect(bufs.includes(a.buffer), `${l.id}: count buffer is transferable`).toBe(true);

    // (b) office-floor, seed 1, 1 h: every threshold line = its door_crossing records by dir, per minute; the counter
    // observing changes no byte of frames or events.
    const pin = fx('thresholds/legacy-pins.json').runs['office-floor.json'];
    const office = load(fx('plans/office-floor.json'));
    const run = (observe: boolean) => {
      const sim = createSim(office, structuredClone(pin.config) as PartialRunConfig);
      const c = observe ? createCountLines(office) : null;
      let seen = 0, frames = sim.log.count;
      while (!sim.done) {
        sim.step();
        if (!c) continue;
        for (; seen < sim.events.length; seen++) c.event(sim.events[seen]);
        if (sim.log.count === frames) continue;
        frames = sim.log.count;
        c.observe(sim.t, sim.frame());
      }
      return { sim, out: c?.result() };
    };
    const a = run(true), b = run(false);
    expect(a.sim.log.count).toBeGreaterThan(7000);
    expect(Buffer.compare(Buffer.from(a.sim.log.bytes()), Buffer.from(b.sim.log.bytes())), 'frames with the counter ≡ without').toBe(0);
    expect(Buffer.compare(Buffer.from(JSON.stringify(a.sim.events)), Buffer.from(JSON.stringify(b.sim.events))), 'events with the counter ≡ without').toBe(0);
    const recs = (a.sim as Sim).events.filter((e: any) => e.kind === 'door_crossing') as any[];
    expect(recs.length, 'office hour has door crossings').toBeGreaterThan(50);
    expect(office.doors.length).toBeGreaterThan(10);
    for (const d of office.doors) {
      const l: any = a.out!.lines.find((y: any) => y.id === d.id);
      expect(l, `doors/${d.id} is a threshold line`).toBeDefined();
      expect(l.kind).toBe('threshold');
      const want = { plus: [] as number[], minus: [] as number[] };
      for (const r of recs.filter((x) => x.door === d.id)) {
        const k = Math.floor(r.t / 60), arr = r.dir === 'ab' ? want.plus : want.minus;
        while (arr.length <= k) arr.push(0);
        arr[k]++;
      }
      const n = Math.max(want.plus.length, want.minus.length, l.plus.length, l.minus.length);
      for (let k = 0; k < n; k++)
        expect([bin(l.plus, k), bin(l.minus, k)], `doors/${d.id} minute ${k}: + / − vs door_crossing records`).toEqual([bin(want.plus, k), bin(want.minus, k)]);
    }
  });
});
