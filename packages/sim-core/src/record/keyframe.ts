// Keyframe (spec §3.2): full sim state as one Float64Array — numbers only, so restore is exact and transferable.
import { ACTOR_FIELDS, type Actor } from '../actor/fsm';
import { STREAMS, type Streams } from '../rng';

export const KEYFRAME_VERSION = 6; // 6: Phase 6 behaviour build — event-manager payload gains per-actor trip timers (due step, trips taken per tag) and lunch / visit event fields (fixed seat, guest, meeting point); 5: Phase 6 audit item 7 — actor served route target (route_to_*, route_dest, route_target); 2: Phase 3 — actor event fields + event-manager payload (`extra`); 3: warnings cursor, Float64 buffers; 4: Phase 4 — actor stair speed + queue fields, movement (door credits, elevator cars, servers) and encounter payloads, density buffers
const HEADER = 9; // version, step, frames, events, snapshots, actors, arrived, departed, warnings

export interface KeyframeState {
  step: number; frames: number; events: number; snapshots: number; warnings: number;
  counts: { arrived: number; departed: number };
  actors: Actor[]; streams: Streams; buffers: Float64Array[];
  /** Variable-length payload of the event manager (length-prefixed). */
  extra: number[];
}

export function encodeKeyframe(s: KeyframeState): ArrayBuffer {
  const n = HEADER + STREAMS.length * 6 + s.actors.length * ACTOR_FIELDS.length + 1 + s.extra.length + s.buffers.reduce((k, b) => k + b.length, 0);
  const out = new Float64Array(n);
  out.set([KEYFRAME_VERSION, s.step, s.frames, s.events, s.snapshots, s.actors.length, s.counts.arrived, s.counts.departed, s.warnings]);
  let o = HEADER;
  for (const name of STREAMS) { out.set(s.streams[name].state(), o); o += 6; }
  for (const a of s.actors) for (const f of ACTOR_FIELDS) out[o++] = a[f];
  out[o++] = s.extra.length;
  out.set(s.extra, o); o += s.extra.length;
  for (const b of s.buffers) { out.set(b, o); o += b.length; }
  return out.buffer;
}

/** Writes into the given actors / streams / buffers (same sim, same plan + config) and returns the cursors + payload. */
export function decodeKeyframe(buf: ArrayBuffer, s: KeyframeState): Pick<KeyframeState, 'step' | 'frames' | 'events' | 'snapshots' | 'warnings' | 'extra'> {
  const v = new Float64Array(buf);
  if (v[0] !== KEYFRAME_VERSION) throw new RangeError(`keyframe version ${v[0]} ≠ ${KEYFRAME_VERSION}`);
  if (v[5] !== s.actors.length) throw new RangeError(`keyframe has ${v[5]} actors, sim has ${s.actors.length}`);
  s.counts.arrived = v[6]; s.counts.departed = v[7];
  let o = HEADER;
  for (const name of STREAMS) { s.streams[name].setState(v, o); o += 6; }
  for (const a of s.actors) for (const f of ACTOR_FIELDS) a[f] = v[o++];
  const len = v[o++];
  const extra = Array.from(v.subarray(o, o + len)); o += len;
  for (const b of s.buffers) { b.set(v.subarray(o, o + b.length)); o += b.length; }
  return { step: v[1], frames: v[2], events: v[3], snapshots: v[4], warnings: v[8], extra };
}
