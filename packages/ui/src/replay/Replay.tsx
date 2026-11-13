// Replay (spec §3.2 seek semantics, §12 replay tolerance = byte-identical, §13 P6 `replay.scrub_then_play_equals_continuous`).
// UI side of the worker protocol: keeps the last `ring_s` seconds of received frames (one contiguous segment) and every
// keyframe; seeks inside the ring are UI-only (nearest recorded frame), seeks outside go to the worker (`seek{t}` →
// restore keyframe ⌊t / keyframe_every_s⌋, silent steps, `seeked`), after which frames are pulled with `step`.
// Pure TypeScript (no React); the Timeline component drives it.
import type { FromWorker } from '@behavior-sim/sim-core';
import type { Client } from '../worker/workerClient';
import { orderedReplay } from './orderedReplay';

export interface ReplayOpts {
  /** Seconds of frames kept for UI-side seeks (spec §3.2 A: 600 s). */
  ring_s?: number;
  /** Frames asked from the worker per `step` request when playing past the ring head (default 20 = batch_frames). */
  pull_frames?: number;
}

export interface SeekResult { t_s: number; source: 'ring' | 'worker' }

export interface Replay {
  /** Restore exact frames of a completed local recording; no worker re-simulation. */
  restoreRecording(ready: Extract<FromWorker, { type: 'ready' }>, chunks: Float32Array[]): void;
  /** Times of the oldest and newest buffered frame (NaN, NaN before the first frame). */
  ring(): { t0_s: number; t1_s: number };
  seek(t_s: number): Promise<SeekResult>;
  /** The frame at the playhead (§3.1 layout, frame_stride floats); empty before the first frame. */
  frame(): Float32Array;
  /** Moves the playhead n recorded frames forward (pulling frames from the worker past the ring head) and returns frame().
   *  At the end of the run the playhead stays on the last frame. */
  advance(n?: number): Promise<Float32Array>;
  /** Pull frames from the worker until the head reaches t_s or the run ends (no playhead change). */
  pullTo(t_s: number): Promise<void>;
  /** Time of the playhead frame (NaN before the first frame). */
  time(): number;
  /** Playhead follows every newly received frame (live view) until the next seek / advance. */
  follow(on: boolean): void;
  keyframes(): { index: number; t_s: number }[];
  info(): { frame_stride: number; max_actors: number; dt_s: number; duration_s: number; frame_dt_s: number; ended: boolean };
  /** Called whenever the playhead frame or the ring changes. */
  onChange(cb: () => void): () => void;
  dispose(): void;
}

const EMPTY = new Float32Array(0);

export function createReplay(client: Client, opts: ReplayOpts = {}): Replay {
  const ringS = opts.ring_s ?? 600, pullFrames = opts.pull_frames ?? 20;
  let stride = 0, maxActors = 0, dt = 0.1, duration = Infinity, frameDt = NaN;
  // One contiguous segment of frames: absolute index k ↦ frames[k − base] (frames before `base` are trimmed).
  let frames: Float32Array[] = [], times: number[] = [], base = 0;
  let ph = -1, cur: Float32Array = EMPTY, following = false;
  /** The worker has reported `done` with nothing after it (cleared by any worker seek). */
  let ended = false;
  let recorded = false;
  const kfs = new Map<number, number>();
  const listeners = new Set<() => void>();
  let waiters: (() => void)[] = [];
  let lastError: string | null = null;
  const changed = () => { for (const l of listeners) l(); };
  const wake = () => { const w = waiters; waiters = []; for (const f of w) f(); };

  const count = () => base + frames.length; // one past the newest absolute index
  const at = (k: number) => frames[k - base];
  const t0 = () => (frames.length ? times[0] : NaN);
  const t1 = () => (frames.length ? times[times.length - 1] : NaN);

  function trim() {
    if (recorded) return;
    if (!frames.length) return;
    const cut = t1() - ringS;
    let i = 0;
    while (i < frames.length - 1 && times[i] < cut - 1e-9) i++;
    if (i) { frames = frames.slice(i); times = times.slice(i); base += i; }
  }

  function setPlayhead(k: number) {
    ph = k;
    const f = at(k);
    if (f) cur = f;
  }

  function ingest(m: Extract<FromWorker, { type: 'frames' }>) {
    if (!stride) stride = m.buffer.length / m.count;
    for (let i = 0; i < m.count; i++) {
      const f = m.buffer.subarray(i * stride, (i + 1) * stride);
      const t = f[0];
      if (times.length) {
        if (!(t > times[times.length - 1])) continue; // never out of order within one segment
        if (Number.isNaN(frameDt)) frameDt = t - times[times.length - 1];
      }
      frames.push(f); times.push(t);
    }
    if (following && count()) setPlayhead(count() - 1);
    trim();
    if (ph < 0 && count()) setPlayhead(base);
  }

  const off = client.on((m) => {
    switch (m.type) {
      case 'ready':
        recorded = false;
        stride = m.frame_stride; maxActors = m.max_actors; dt = m.dt_s; duration = m.duration_s;
        frames = []; times = []; base = 0; ph = -1; cur = EMPTY; ended = false; kfs.clear(); frameDt = NaN;
        break;
      case 'frames': ingest(m); ended = false; break;
      case 'keyframe': kfs.set(m.index, m.t_s); break;
      case 'seeked':
        // A worker seek starts a new segment: frames after it continue from t, not from the old head.
        frames = []; times = []; base = 0; ph = -1; ended = false;
        break;
      case 'done': ended = true; break;
      case 'error': lastError = `${m.code}: ${m.message}`; break;
      default: return;
    }
    wake(); changed();
  });

  const next = () => new Promise<void>((r) => waiters.push(r));
  const stepsPerFrame = () => (Number.isFinite(frameDt) && frameDt > 0 ? Math.max(1, Math.round(frameDt / dt)) : 5);

  /** Ask the worker for more frames until `enough()` holds or the run ends; true if enough. */
  async function pull(enough: () => boolean, want: number): Promise<boolean> {
    while (!enough()) {
      if (ended) return false;
      lastError = null;
      const before = count();
      client.step(stepsPerFrame() * Math.max(1, want));
      // A step request yields one `frames` message (≥ 1 frame, since it spans ≥ one frame interval) and/or `done`.
      while (count() === before && !ended && lastError === null) await next();
      if (lastError !== null) throw new Error(`replay: worker error while pulling frames — ${lastError}`);
    }
    return true;
  }

  function nearest(t: number): number {
    let lo = 0, hi = times.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
    const k = Math.abs(times[hi] - t) < Math.abs(times[lo] - t) ? hi : lo;
    return base + k;
  }

  const kfEvery = () => {
    const ks = [...kfs.entries()].filter(([i]) => i > 0);
    return ks.length ? ks[0][1] / ks[0][0] : 60;
  };

  return orderedReplay({
    restoreRecording(ready, chunks) {
      recorded = true; stride = ready.frame_stride; maxActors = ready.max_actors; dt = ready.dt_s; duration = ready.duration_s;
      frames = []; times = []; base = 0; ph = -1; cur = EMPTY; frameDt = NaN; following = false; kfs.clear();
      for (const buffer of chunks) ingest({ type: 'frames', runId: ready.runId, t0_s: buffer[0], count: buffer.length / stride, buffer });
      ended = true; changed();
    },
    ring: () => ({ t0_s: t0(), t1_s: t1() }),
    frame: () => cur,
    time: () => (cur.length ? cur[0] : NaN),
    follow(on) { following = on; if (on && count()) { setPlayhead(count() - 1); changed(); } },
    keyframes: () => [...kfs.entries()].sort((a, b) => a[0] - b[0]).map(([index, t_s]) => ({ index, t_s })),
    info: () => ({ frame_stride: stride, max_actors: maxActors, dt_s: dt, duration_s: duration, frame_dt_s: frameDt, ended }),
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    dispose() { off(); listeners.clear(); },

    async seek(t_s) {
      following = false;
      if (recorded && frames.length) { setPlayhead(nearest(t_s)); changed(); return { t_s: cur[0], source: 'ring' }; }
      if (frames.length && t_s >= t0() - 1e-9 && t_s <= t1() + 1e-9) {
        setPlayhead(nearest(t_s));
        changed();
        return { t_s: cur[0], source: 'ring' };
      }
      // Ahead of everything the worker has simulated and no keyframe there yet: play forward to it (continuous).
      const k = Math.floor(t_s / kfEvery() + 1e-9);
      if (frames.length && t_s > t1() && !kfs.has(k)) {
        await pull(() => t1() >= t_s - 1e-9, Math.ceil((t_s - t1()) / (Number.isFinite(frameDt) ? frameDt : 0.5)) + 1);
        setPlayhead(nearest(Math.min(t_s, t1())));
        changed();
        return { t_s: cur[0], source: 'worker' };
      }
      // Outside the ring: worker seek (§3.2), then frames from t on.
      await client.seek(t_s);
      frames = []; times = []; base = 0; ph = -1;
      await pull(() => frames.length > 0 && t1() >= t_s - 1e-9, 1);
      let i = times.findIndex((t) => t >= t_s - 1e-9);
      if (i < 0) i = times.length - 1;
      setPlayhead(base + i);
      changed();
      return { t_s: cur[0], source: 'worker' };
    },

    async advance(n = 1) {
      following = false;
      if (ph < 0) { await pull(() => frames.length > 0, n); if (count()) setPlayhead(base); }
      const target = ph + n;
      if (target >= count()) await pull(() => target < count(), Math.max(pullFrames, target - count() + 1));
      setPlayhead(Math.min(target, count() - 1));
      changed();
      return cur;
    },

    async pullTo(t_s) {
      await pull(() => frames.length > 0 && t1() >= Math.min(t_s, duration) - 1e-9, Math.max(pullFrames, Number.isFinite(frameDt) && frames.length ? Math.ceil((t_s - t1()) / frameDt) : pullFrames));
      changed();
    },
  });
}
