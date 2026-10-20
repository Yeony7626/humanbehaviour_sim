// "Held in a crowd" (owner decision 2026-10-20, item 3): time people spend stopped because the next density cell is full
// (movement/queue Q.blocked). The fsm never logs these stops (`release` writes spec §10 `queue` records for doors and
// stairs only), so a read-only observer samples them: fed with the actors by the worker adapter once per recorded frame,
// like MovementRecorder. No RNG, no clock, no model state; the event log is unchanged (test held-recorder.test.ts).
//
// Sampling (A): an actor that is queued with q_kind = blocked at an observation counts `interval_s` (= the frame cadence,
// record_every_steps × dt) held at its walk-grid cell. The figure is therefore quantised to the frame cadence (0.5 s by
// default), the same rule the earlier hand analysis used on recorded frames.
import type { Actor } from '../actor/fsm';
import { STATE } from '../actor/fsm';
import { Q } from '../movement/queue';
import type { Plan } from '../plan/schema';
import type { LevelMeta } from '../protocol';
import type { WalkGrid } from '../spatial/grid';

export const HELD_BIN_S = 900;

export interface HeldLevel { id: string; x0: number; y0: number; cell_m: number; cols: number; rows: number; /** Held seconds per walk-grid cell (row-major). */ s: Float32Array }
export interface HeldRecord {
  version: 1; interval_s: number; bin_s: number;
  levels: HeldLevel[];
  /** Held seconds per actor id. */
  actor: Float32Array;
  /** Held seconds per `bin_s` bin of sim time, all levels. */
  bins: Float64Array;
}

export class HeldRecorder {
  private levels: HeldLevel[]; private actor: Float32Array; private bins: Float64Array;
  readonly interval_s: number; readonly bin_s: number;
  // No parameter properties: the Node worker gate loads sim-core with strip-only type stripping.
  constructor(levels: readonly LevelMeta[], maxActors: number, duration_s: number, interval_s: number, bin_s = HELD_BIN_S) {
    this.interval_s = interval_s; this.bin_s = bin_s;
    this.levels = levels.map((l) => ({ id: l.id, x0: l.origin_xy[0], y0: l.origin_xy[1], cell_m: l.cell_m, cols: l.cols, rows: l.rows, s: new Float32Array(l.cols * l.rows) }));
    this.actor = new Float32Array(maxActors);
    this.bins = new Float64Array(Math.max(1, Math.ceil(duration_s / bin_s)));
  }

  /** One observation at sim time t of every actor. */
  observe(t: number, actors: readonly Actor[]) {
    const bin = Math.min(this.bins.length - 1, Math.max(0, Math.floor(t / this.bin_s)));
    for (const a of actors) {
      if (a.state !== STATE.queued || a.q_kind !== Q.blocked) continue;
      const L = this.levels[a.level];
      if (!L) continue;
      const c = Math.floor((a.x - L.x0) / L.cell_m), r = Math.floor((a.y - L.y0) / L.cell_m);
      if (c >= 0 && r >= 0 && c < L.cols && r < L.rows) L.s[r * L.cols + c] += this.interval_s;
      this.actor[a.id] += this.interval_s;
      this.bins[bin] += this.interval_s;
    }
  }

  result(): HeldRecord { return { version: 1, interval_s: this.interval_s, bin_s: this.bin_s, levels: this.levels, actor: this.actor, bins: this.bins }; }
}

/** Typed-array buffers of a record (postMessage transfer list). */
export const heldBuffers = (h: HeldRecord): ArrayBuffer[] => [...h.levels.map((l) => l.s.buffer), h.actor.buffer, h.bins.buffer] as ArrayBuffer[];

/** Held time of one run by room (walk-grid room of the cell; `null` = a cell outside every room) and in total. */
export interface HeldRun {
  total_s: number;
  rooms: { room: string | null; level: string; s: number }[];
  /** People held at least once, and held seconds per bin of sim time. */
  people: number; bins: number[]; bin_s: number;
}

export function heldByRoom(plan: Plan, grids: readonly WalkGrid[], h: HeldRecord): HeldRun {
  const by = new Map<string, { room: string | null; level: string; s: number }>();
  let total = 0;
  for (const L of h.levels) {
    const g = grids.find((x) => x.level === L.id);
    for (let i = 0; i < L.s.length; i++) {
      const s = L.s[i];
      if (!s) continue;
      total += s;
      // Same grid as the sim (LevelMeta = walk grid), so the cell index reads the grid's room directly.
      const ri = g && g.nx === L.cols && g.ny === L.rows ? g.room[i] : -1, room = ri >= 0 ? plan.rooms[ri].id : null, k = `${L.id}:${room ?? ''}`;
      const b = by.get(k) ?? by.set(k, { room, level: L.id, s: 0 }).get(k)!;
      b.s += s;
    }
  }
  let people = 0;
  for (const s of h.actor) if (s > 0) people++;
  return { total_s: total, rooms: [...by.values()].sort((a, b) => b.s - a.s || ((a.room ?? '') < (b.room ?? '') ? -1 : 1)), people, bins: [...h.bins], bin_s: h.bin_s };
}
