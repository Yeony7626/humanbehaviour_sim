// Contract 3 — worker protocol (spec §3): message types and frame codecs. Transport-agnostic; adapters inject {post, onMessage}.
import type { PartialRunConfig } from './config';
import type { EventRecord } from './record/events';
import type { RunRecord } from './record/runRecord';
import type { MovementRecord } from './metrics/flow';
import type { TrajectoryStore } from './record/trajectory';
import type { HeldRecord } from './metrics/held';
import type { GazeOutput } from './metrics/gaze';
import type { CountLineOutput } from './metrics/countLines';

export type AccumulatorName = 'dwell' | 'flow' | 'density' | 'occupancy';

export interface SimEnv { run_id?: string; build_hash?: string; engine?: string }

export type ToWorker =
  /** `movement` (optional, P6 animated flow): record the directional flow grid and trips (default on) and the 1 s trajectory store (default off); returned on `done`. Read-only observers: the run and its log are unchanged. */
  | { type: 'init'; runId: string; plan: unknown; config: PartialRunConfig; env?: SimEnv; movement?: { flow?: boolean; trajectories?: boolean; /** Held-in-a-crowd observer (owner decision 2026-10-20, item 3), on unless false. */ held?: boolean; /** Counting lines (§11; owner 2026-10-22, D1–D10, step 1), on unless false. */ count_lines?: boolean } }
  | { type: 'start'; runId: string; headless?: boolean }
  | { type: 'pause'; runId: string }
  | { type: 'step'; runId: string; n: number }
  | { type: 'abort'; runId: string }
  | { type: 'speed'; runId: string; factor: number }
  | { type: 'seek'; runId: string; t_s: number }
  | { type: 'snapshot'; runId: string; which: AccumulatorName[] };

export interface LevelMeta { id: string; origin_xy: [number, number]; cols: number; rows: number; cell_m: number }

export type FromWorker =
  | { type: 'ready'; runId: string; levels: LevelMeta[]; max_actors: number; frame_stride: number; dt_s: number; duration_s: number }
  | { type: 'frames'; runId: string; t0_s: number; count: number; buffer: Float32Array }
  | { type: 'keyframe'; runId: string; index: number; t_s: number; state: ArrayBuffer }
  | { type: 'events'; runId: string; t0_s: number; t1_s: number; records: EventRecord[] }
  /** §3, §10: `queues` absent key = 0; `visiting` / `chatting` = actor-id groups (owner 2026-10-18, questions (d), (n)). */
  | { type: 'snapshot'; runId: string; t_s: number; codes: Uint8Array; per_space: Record<string, number>; queues?: Record<string, number>; visiting?: number[][]; chatting?: number[][] }
  | { type: 'accumulators'; runId: string; which: AccumulatorName[]; t_s: number; buffers: Record<string, Float32Array> }
  | { type: 'progress'; runId: string; t_s: number; steps_per_wall_s: number }
  | { type: 'seeked'; runId: string; t_s: number }
  | { type: 'done'; runId: string; runRecord: RunRecord; movement?: MovementRecord; trajectories?: TrajectoryStore; held?: HeldRecord; /** §3, §11 counting lines (owner 2026-10-22, D1–D10, step 1): read-only observer of the first forward pass; headless runs too. */ count_lines?: CountLineOutput }
  /** §3, §11.1 (owner 2026-10-20, gaze): posted once after `done` when `config.gaze.enabled`, headless runs too. */
  | { type: 'gaze'; runId: string; output: GazeOutput }
  /** §3, §11.2 (owner 2026-10-20, elements): the run's gaze sample store (gazeStore.ts), posted once after `done` when `config.gaze.enabled` (headless too), transferred; read-only like `gaze`. */
  | { type: 'gaze_samples'; runId: string; store: ArrayBuffer }
  | { type: 'error'; runId: string; code: string; message: string };

/** §3.1: frame = [t_s, active_count, actor_0 … actor_{M−1}], actor = [x, y, level_index, speed, heading, state]. */
export const ACTOR_FLOATS = 6;
export const frameStride = (maxActors: number) => 2 + ACTOR_FLOATS * maxActors;

export interface ActorFrame { x: number; y: number; level: number; speed: number; heading: number; state: number }

export function encodeFrame(t_s: number, actors: readonly ActorFrame[], maxActors: number, out = new Float32Array(frameStride(maxActors))): Float32Array {
  let active = 0;
  for (let i = 0; i < maxActors; i++) {
    const a = actors[i], o = 2 + ACTOR_FLOATS * i;
    if (!a || a.state === 0) { out[o] = NaN; out[o + 1] = out[o + 2] = out[o + 3] = out[o + 4] = out[o + 5] = 0; continue; }
    active++;
    out[o] = a.x; out[o + 1] = a.y; out[o + 2] = a.level; out[o + 3] = a.speed; out[o + 4] = a.heading; out[o + 5] = a.state;
  }
  out[0] = t_s; out[1] = active;
  return out;
}

export function decodeFrame(buf: Float32Array, frameIndex: number, maxActors: number): { t_s: number; active: number; actors: ActorFrame[] } {
  const stride = frameStride(maxActors), base = frameIndex * stride;
  const actors: ActorFrame[] = [];
  for (let i = 0; i < maxActors; i++) {
    const o = base + 2 + ACTOR_FLOATS * i;
    actors.push({ x: buf[o], y: buf[o + 1], level: buf[o + 2], speed: buf[o + 3], heading: buf[o + 4], state: buf[o + 5] });
  }
  return { t_s: buf[base], active: buf[base + 1], actors };
}

/** Concatenate frames into one transferable batch buffer. */
export function batchFrames(frames: Float32Array[], stride: number): Float32Array {
  const out = new Float32Array(frames.length * stride);
  frames.forEach((f, i) => out.set(f, i * stride));
  return out;
}
