// Simulated metrics (spec §11) computed from the run's own contract types: EventRecord[], Snapshot[], frame batches.
import { pointInPolygon } from '../geom';
import type { Plan } from '../plan/schema';
import { decodeFrame, frameStride } from '../protocol';
import type { EventRecord } from '../record/events';
import { CODE } from '../encounter/codes';

type Dwell = Extract<EventRecord, { kind: 'dwell' }>;
type QueueRec = Extract<EventRecord, { kind: 'queue' }>;

export interface Utilisation { average: number; peak_hour: number }

/**
 * Utilisation (§11) = occupied desk-seconds / desk-seconds. A desk is a plan target of type `desk`; it is occupied while
 * a `dwell` record names it as `target` (dwells clipped to [t0_s, t1_s]; no target or a non-desk target do not count).
 * `peak_hour` = the busiest of the clock-hour bins [t0_s + 3600 b, t0_s + 3600 (b + 1)) that lie wholly inside the
 * window; a window shorter than one hour is its own bin (A). No desks or an empty window ⇒ 0 (A).
 */
export function utilisation(plan: Plan, events: readonly EventRecord[], window: { t0_s: number; t1_s: number }): Utilisation {
  const { t0_s, t1_s } = window;
  const desks = new Set(plan.targets.filter((t) => t.type === 'desk').map((t) => t.id));
  const span = t1_s - t0_s;
  if (!desks.size || !(span > 0)) return { average: 0, peak_hour: 0 };
  const dwells = events.filter((e): e is Dwell => e.kind === 'dwell' && e.target !== undefined && desks.has(e.target));
  const occupied = (a: number, b: number) => dwells.reduce((s, d) => s + Math.max(0, Math.min(d.t1, b) - Math.max(d.t0, a)), 0);
  const average = occupied(t0_s, t1_s) / (desks.size * span);
  const hours = Math.floor(span / 3600 + 1e-9);
  if (hours < 1) return { average, peak_hour: average };
  let peak = 0;
  for (let b = 0; b < hours; b++) peak = Math.max(peak, occupied(t0_s + 3600 * b, t0_s + 3600 * (b + 1)));
  return { average, peak_hour: peak / (desks.size * 3600) };
}

export interface CopresenceRow { t_s: number; room: string; present: number; interacting: number; share: number; per_100m2: number }

/**
 * Co-presence rows for one snapshot (§11 headline): per room, people present, people interacting (observer code
 * `CODE.interacting`), share = interacting ÷ present (0 for an empty room, A) and interacting per 100 m² of room area.
 * `roomOf(id)` = room index into plan.rooms or -1; actors with code `absent` are nowhere. One row per plan room.
 */
export function copresenceAt(plan: Plan, t_s: number, codes: ArrayLike<number>, roomOf: (id: number) => number): CopresenceRow[] {
  const present = new Int32Array(plan.rooms.length), interacting = new Int32Array(plan.rooms.length);
  for (let id = 0; id < codes.length; id++) {
    if (codes[id] === CODE.absent) continue;
    const r = roomOf(id);
    if (r < 0) continue;
    present[r]++;
    if (codes[id] === CODE.interacting) interacting[r]++;
  }
  return plan.rooms.map((room, r) => ({
    t_s, room: room.id, present: present[r], interacting: interacting[r],
    share: present[r] ? interacting[r] / present[r] : 0,
    per_100m2: room.area_m2 > 0 ? (interacting[r] / room.area_m2) * 100 : 0,
  }));
}

/** Room index (into plan.rooms) whose polygon contains (x, y) on level `levelIndex` (into plan.levels), else -1. */
export function roomAt(plan: Plan, levelIndex: number, x: number, y: number): number {
  const level = plan.levels[levelIndex]?.id;
  if (level === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return -1;
  return plan.rooms.findIndex((r) => r.level === level && pointInPolygon([x, y], r.polygon));
}

/**
 * Co-presence per space per snapshot (§11) from a run's Snapshot[] and a contract-3 frame batch that holds a frame at
 * each snapshot tick (actor → room by frame position and level index; inactive actors, state 0, are nowhere).
 */
export function copresence(plan: Plan, snapshots: readonly { t_s: number; codes: Uint8Array }[], frames: Float32Array, max_actors: number): CopresenceRow[] {
  const stride = frameStride(max_actors), count = Math.floor(frames.length / stride);
  const byTime = new Map<number, number>();
  for (let k = 0; k < count; k++) if (!byTime.has(frames[k * stride])) byTime.set(frames[k * stride], k);
  const rows: CopresenceRow[] = [];
  for (const s of snapshots) {
    const k = byTime.get(Math.fround(s.t_s));
    if (k === undefined) throw new RangeError(`copresence: no frame at snapshot t ${s.t_s} s`);
    const { actors } = decodeFrame(frames, k, max_actors);
    rows.push(...copresenceAt(plan, s.t_s, s.codes, (id) => {
      const a = actors[id];
      return a && a.state !== 0 && a.state !== 8 ? roomAt(plan, a.level, a.x, a.y) : -1;
    }));
  }
  return rows;
}

/** Mean and p95 (nearest rank, A) of `t_served − t_join` over queue records; undefined when there are none. */
export function queueWait(events: readonly EventRecord[], select: (q: QueueRec) => boolean = () => true): { mean: number; p95: number } | undefined {
  const w: number[] = [];
  for (const e of events) if (e.kind === 'queue' && select(e)) w.push(e.t_served - e.t_join);
  if (!w.length) return undefined;
  const mean = w.reduce((s, x) => s + x, 0) / w.length;
  const sorted = [...w].sort((a, b) => a - b);
  return { mean, p95: sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] };
}
