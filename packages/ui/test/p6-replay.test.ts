// @vitest-environment jsdom
// Phase 6 gate — replay (spec §3.2 seek semantics, §12 replay tolerance = byte-identical, §13 P6).
// Written by the test agent (gate-author) before the build; the coding agent may not edit this file.
//
// API the test assumes (spec §14: `ui/src/replay/{Timeline,Replay}.tsx`; assumption A, see the gate-author report):
//   createReplay(client: Client, opts?: { ring_s?: number }): Replay      — exported from `src/replay/Replay.tsx`
//     Subscribes to the client (create it before `client.init`, so it sees `ready`), keeps every received frame of the
//     last ring_s seconds (default 600 s, §3.2) and every keyframe.
//   replay.ring(): { t0_s: number; t1_s: number }       — times of the oldest and newest buffered frame
//   replay.seek(t_s): Promise<{ t_s: number; source: 'ring' | 'worker' }>
//     inside the ring: playhead jumps to the nearest recorded frame, worker not involved;
//     outside: sends worker `seek{t_s}`, waits for `seeked`, then gets frames from t (asks the worker to step or start).
//     Resolves once frame() is the frame at the new playhead; t_s = that frame's time.
//   replay.frame(): Float32Array                         — the frame at the playhead (§3.1 layout, frame_stride floats)
//   replay.advance(n = 1): Promise<Float32Array>        — moves the playhead n recorded frames forward and returns frame();
//     past the newest buffered frame it gets more frames from the worker (step or start; the test sets speed 1e6).
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, type FromWorker, type PartialRunConfig, type Plan, type ToWorker } from '@behavior-sim/sim-core';
import { createClient } from '../src/worker/workerClient';
import { createReplay } from '../src/replay/Replay';

// Base URL held in a variable: under the jsdom environment Vite rewrites `new URL(literal, import.meta.url)` into a dev-server asset path.
const HERE = import.meta.url;
const fx = JSON.parse(readFileSync(new URL('../../../fixtures/replay/p6-replay.json', HERE), 'utf8'));
const raw = JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${fx.plan}.json`, HERE), 'utf8'));
const config = fx.config as PartialRunConfig;
type Seek = { name: string; t_s: number; source: 'ring' | 'worker'; frame_index: number; frame_t_s: number; play_to_index: number; keyframe_index?: number; seeked_t_s?: number };
const seeks = fx.meta.seeks as Seek[];

/** Same worker_threads transport as the P2 gate; every UI → worker message is recorded so seek routing can be checked. */
function spawn() {
  const w = new Worker(new URL('./simWorkerNode.ts', HERE), { execArgv: ['--import', new URL('./ts-register.mjs', HERE).href] });
  const sent: ToWorker[] = [];
  const port = { post: (m: ToWorker) => { sent.push(m); w.postMessage(m); }, onMessage: (cb: (m: FromWorker) => void) => w.on('message', cb) };
  return { w, port, sent };
}

/** Bytes of one frame (copied, so a view into a ring buffer cannot change under the comparison). */
const bytes = (f: Float32Array) => Buffer.from(f.slice().buffer);

describe('P6 replay', () => {
  it('replay.scrub_then_play_equals_continuous', { timeout: 120_000 }, async () => {
    // Continuous reference run, in process.
    const direct = createSim(loadPlan(raw) as Plan, config, { run_id: 'p6-replay' });
    while (!direct.done) direct.step();
    const stride = direct.frame_stride;
    expect(direct.log.count, 'fixture: frames_total (hand calc)').toBe(fx.meta.frames_total);
    expect(direct.config.run.record_every_steps * direct.dt, 'fixture: frame interval').toBeCloseTo(fx.meta.frame_interval_s, 12);
    const logFrame = (i: number) => direct.log.frames.subarray(i * stride, (i + 1) * stride);
    const logRange = (i0: number, i1: number) => Buffer.from(direct.log.frames.slice(i0 * stride, (i1 + 1) * stride).buffer);

    const { w, port, sent } = spawn();
    const errors: string[] = [];
    w.on('error', (e) => errors.push(String(e)));
    try {
      const client = createClient(port, 'p6-replay');
      const replay = createReplay(client); // default ring_s (600 s, §3.2)
      const seeked: number[] = [];
      client.on((m) => { if (m.type === 'seeked') seeked.push(m.t_s); });
      const ready = await client.init(raw, config);
      expect(ready.frame_stride).toBe(stride);
      client.speed(1e6); // any worker-side play runs flat out; the test paces playback through advance()

      // Fill: continuous play to step 7000 (frames 0 … 699.5 s) through the worker.
      client.step(fx.meta.fill_steps);
      const t1 = fx.meta.ring_after_fill.t1_s;
      for (let i = 0; i < 600 && !(replay.ring().t1_s >= t1); i++) await new Promise((r) => setTimeout(r, 50));
      const ring = replay.ring();
      expect(ring.t1_s, 'ring head after the fill').toBe(t1);
      expect(ring.t0_s, `ring tail after the fill = t1 − ring_s (got ${ring.t0_s})`).toBeGreaterThanOrEqual(fx.meta.ring_after_fill.t0_min_s);
      expect(ring.t0_s, `ring tail after the fill = t1 − ring_s (got ${ring.t0_s})`).toBeLessThanOrEqual(fx.meta.ring_after_fill.t0_max_s);

      for (const s of seeks) {
        const before = sent.length, seekedBefore = seeked.length;
        const res = await replay.seek(s.t_s);
        const msgs = sent.slice(before);
        const workerSeeks = msgs.filter((m) => m.type === 'seek');
        expect(res.source, `${s.name}: seek source`).toBe(s.source);
        if (s.source === 'ring') expect(workerSeeks, `${s.name}: a seek inside the ring buffer never reaches the worker (§3.2)`).toEqual([]);
        else {
          expect(workerSeeks.map((m) => (m as Extract<ToWorker, { type: 'seek' }>).t_s), `${s.name}: one worker seek to t`).toEqual([s.t_s]);
          expect(seeked.length - seekedBefore, `${s.name}: one seeked reply`).toBe(1);
          expect(seeked[seekedBefore], `${s.name}: seeked t (keyframe ${s.keyframe_index} + silent steps)`).toBeCloseTo(s.seeked_t_s!, 9);
        }
        expect(res.t_s, `${s.name}: playhead time = nearest recorded frame`).toBe(s.frame_t_s);

        // Frames from the seek target on, as the replay presents them while playing, against the continuous log.
        const got: Buffer[] = [bytes(replay.frame())];
        expect(Buffer.compare(got[0], bytes(logFrame(s.frame_index))), `${s.name}: frame at the playhead = continuous frame ${s.frame_index}`).toBe(0);
        for (let i = s.frame_index + 1; i <= s.play_to_index; i++) got.push(bytes(await replay.advance(1)));
        const played = Buffer.concat(got), want = logRange(s.frame_index, s.play_to_index);
        let first = -1;
        for (let k = 0; k < got.length && first < 0; k++) if (Buffer.compare(got[k], bytes(logFrame(s.frame_index + k))) !== 0) first = s.frame_index + k;
        expect(first, `${s.name}: first frame index differing from the continuous run (−1 = none)`).toBe(-1);
        expect(played.length).toBe(want.length);
        expect(Buffer.compare(played, want), `${s.name}: frames ${s.frame_index}…${s.play_to_index} byte-equal to the continuous run`).toBe(0);
      }
      expect(errors).toEqual([]);
    } finally {
      await w.terminate();
    }
  });
});
