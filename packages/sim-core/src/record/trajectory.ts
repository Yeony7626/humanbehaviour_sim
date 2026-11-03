// Trajectory store (P6 legibility fix: walker trails and the day time-lapse, owner 2026-10-19). Observed read-only by the
// worker adapter (opt-in, `init.movement.trajectories`) at a fixed sample interval: walking people as samples (position,
// level, state, purpose), dwelling people as intervals (one row per stay). Pure: no RNG, no clock. Lets the UI replay
// a whole day at 60–600× and draw the last ~20 s of each walk without re-simulating.
import type { Actor } from '../actor/fsm';
import { ACTOR_FLOATS, frameStride, type LevelMeta } from '../protocol';

export const TRAJ_SAMPLE_S = 1;

export interface TrajectoryStore {
  sample_s: number; max_actors: number;
  /** Sample times; walker rows of sample k are off[k] … off[k+1]−1, in ascending actor id. */
  t: Float32Array; off: Uint32Array;
  id: Uint16Array; x: Float32Array; y: Float32Array; lv: Uint8Array; st: Uint8Array; pur: Uint8Array;
  /** Dwell intervals (state 6 / 7 at one point), sorted by t0. */
  dwell: { n: number; id: Uint16Array; x: Float32Array; y: Float32Array; lv: Uint8Array; st: Uint8Array; pur: Uint8Array; t0: Float32Array; t1: Float32Array };
}

const TRANSIT = (s: number) => (s >= 1 && s <= 5) || s === 8;
const DWELL = (s: number) => s === 6 || s === 7;

class Grow<T extends Float32Array | Uint32Array | Uint16Array | Uint8Array> {
  a: T; n = 0; private make: (n: number) => T;
  constructor(make: (n: number) => T, cap = 1024) { this.make = make; this.a = make(cap); }
  push(v: number) { if (this.n === this.a.length) { const b = this.make(this.a.length * 2); b.set(this.a as never); this.a = b; } this.a[this.n++] = v; }
  done(): T { return this.a.slice(0, this.n) as T; }
}

export class TrajectoryRecorder {
  private next = -Infinity;
  private t = new Grow((n) => new Float32Array(n)); private off = new Grow((n) => new Uint32Array(n));
  private id = new Grow((n) => new Uint16Array(n)); private x = new Grow((n) => new Float32Array(n)); private y = new Grow((n) => new Float32Array(n));
  private lv = new Grow((n) => new Uint8Array(n)); private st = new Grow((n) => new Uint8Array(n)); private pur = new Grow((n) => new Uint8Array(n));
  private openRow: Int32Array;
  private d = { id: [] as number[], x: [] as number[], y: [] as number[], lv: [] as number[], st: [] as number[], pur: [] as number[], t0: [] as number[], t1: [] as number[] };

  readonly maxActors: number; readonly sample_s: number;
  constructor(maxActors: number, sample_s = TRAJ_SAMPLE_S) { this.maxActors = maxActors; this.sample_s = sample_s; this.openRow = new Int32Array(maxActors).fill(-1); }

  observe(t: number, actors: readonly Actor[], purposes: ArrayLike<number>) {
    if (t < this.next - 1e-6) return;
    this.next = Math.floor(t / this.sample_s + 1e-6) * this.sample_s + this.sample_s;
    this.t.push(t); this.off.push(this.id.n);
    const d = this.d;
    for (const a of actors) {
      const s = a.state, i = a.id;
      if (DWELL(s)) {
        const r = this.openRow[i];
        if (r >= 0 && d.lv[r] === a.level && Math.abs(d.x[r] - a.x) < 1e-3 && Math.abs(d.y[r] - a.y) < 1e-3 && d.st[r] === s) { d.t1[r] = t; continue; }
        this.openRow[i] = d.id.length;
        d.id.push(i); d.x.push(a.x); d.y.push(a.y); d.lv.push(a.level); d.st.push(s); d.pur.push(purposes[i]); d.t0.push(t); d.t1.push(t);
        continue;
      }
      this.openRow[i] = -1;
      if (!TRANSIT(s)) continue;
      this.id.push(i); this.x.push(a.x); this.y.push(a.y); this.lv.push(a.level); this.st.push(s); this.pur.push(purposes[i]);
    }
  }

  result(): TrajectoryStore {
    const off = new Uint32Array(this.off.n + 1); off.set(this.off.done()); off[this.off.n] = this.id.n;
    const d = this.d;
    return {
      sample_s: this.sample_s, max_actors: this.maxActors, t: this.t.done(), off,
      id: this.id.done(), x: this.x.done(), y: this.y.done(), lv: this.lv.done(), st: this.st.done(), pur: this.pur.done(),
      dwell: { n: d.id.length, id: Uint16Array.from(d.id), x: Float32Array.from(d.x), y: Float32Array.from(d.y), lv: Uint8Array.from(d.lv), st: Uint8Array.from(d.st), pur: Uint8Array.from(d.pur), t0: Float32Array.from(d.t0), t1: Float32Array.from(d.t1) },
    };
  }
}

export function trajectoryBuffers(s: TrajectoryStore): ArrayBuffer[] {
  const d = s.dwell;
  return [s.t, s.off, s.id, s.x, s.y, s.lv, s.st, s.pur, d.id, d.x, d.y, d.lv, d.st, d.pur, d.t0, d.t1].map((a) => a.buffer as ArrayBuffer);
}

/** Index of the last sample at or before t (−1 before the first). */
export function sampleAt(s: TrajectoryStore, t: number): number {
  let lo = 0, hi = s.t.length - 1;
  if (hi < 0 || t < s.t[0] - 1e-6) return -1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s.t[m] <= t + 1e-6) lo = m; else hi = m - 1; }
  return lo;
}

/** Row of actor `id` in sample k (rows are in ascending id), −1 if not walking then. */
export function rowOf(s: TrajectoryStore, k: number, id: number): number {
  if (k < 0 || k >= s.t.length) return -1;
  let lo = s.off[k], hi = s.off[k + 1] - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, v = s.id[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; }
  return -1;
}

/**
 * Synthetic frame (spec §3.1 layout) at time t: walkers linearly interpolated between the two samples around t
 * (heading and speed from that move), dwellers at their stay point. Same layout as a worker frame, so the 2D actor
 * layer and the 3D people draw it unchanged.
 */
export function frameAt(s: TrajectoryStore, t: number, out = new Float32Array(frameStride(s.max_actors))): Float32Array {
  const M = s.max_actors;
  for (let i = 0; i < M; i++) { const o = 2 + ACTOR_FLOATS * i; out[o] = NaN; out[o + 1] = out[o + 2] = out[o + 3] = out[o + 4] = out[o + 5] = 0; }
  let active = 0;
  const k = sampleAt(s, t);
  if (k >= 0) {
    const k1 = Math.min(k + 1, s.t.length - 1), span = s.t[k1] - s.t[k], f = span > 0 ? Math.max(0, Math.min(1, (t - s.t[k]) / span)) : 0;
    let j = s.off[k1];
    const j1 = s.off[k1 + 1];
    for (let r = s.off[k]; r < s.off[k + 1]; r++) {
      const id = s.id[r];
      while (j < j1 && s.id[j] < id) j++;
      const next = j < j1 && s.id[j] === id && s.lv[j] === s.lv[r] && k1 !== k ? j : -1;
      const nx = next >= 0 ? s.x[next] : s.x[r], ny = next >= 0 ? s.y[next] : s.y[r];
      const o = 2 + ACTOR_FLOATS * id;
      out[o] = s.x[r] + (nx - s.x[r]) * f; out[o + 1] = s.y[r] + (ny - s.y[r]) * f; out[o + 2] = s.lv[r];
      const dx = nx - s.x[r], dy = ny - s.y[r];
      out[o + 3] = span > 0 ? Math.hypot(dx, dy) / span : 0; out[o + 4] = Math.atan2(dy, dx); out[o + 5] = s.st[r];
      active++;
    }
  }
  const D = s.dwell;
  for (let r = 0; r < D.n && D.t0[r] <= t + 1e-6; r++) {
    if (t > D.t1[r] + s.sample_s - 1e-6) continue;
    const o = 2 + ACTOR_FLOATS * D.id[r];
    if (!Number.isNaN(out[o]) && out[o + 5] !== 0) continue; // walking at t (the stay starts at the next sample)
    out[o] = D.x[r]; out[o + 1] = D.y[r]; out[o + 2] = D.lv[r]; out[o + 3] = 0; out[o + 4] = 0; out[o + 5] = D.st[r];
    active++;
  }
  out[0] = t; out[1] = active;
  return out;
}

/** Purpose of actor `id` at t: its walking sample at or before t, else its stay, else 0. */
export function purposeAt(s: TrajectoryStore, t: number, id: number): number {
  const r = rowOf(s, sampleAt(s, t), id);
  return r >= 0 ? s.pur[r] : 0;
}

export interface Trail { id: number; lv: number; purpose: number; /** x, y, age_s triples, oldest first. */ pts: number[] }

/** Trails of the people walking at t: their samples in [t − span_s, t], plus the interpolated head at t. */
export function trailsAt(s: TrajectoryStore, t: number, span_s = 20): Trail[] {
  const k1 = sampleAt(s, t);
  if (k1 < 0) return [];
  const k0 = Math.max(0, sampleAt(s, t - span_s));
  const live = new Map<number, Trail>();
  for (let r = s.off[k1]; r < s.off[k1 + 1]; r++) live.set(s.id[r], { id: s.id[r], lv: s.lv[r], purpose: s.pur[r], pts: [] });
  for (let k = k0; k <= k1; k++) {
    const age = t - s.t[k];
    if (age > span_s + 1e-6) continue;
    for (let r = s.off[k]; r < s.off[k + 1]; r++) {
      const tr = live.get(s.id[r]);
      if (!tr) continue;
      if (s.lv[r] !== tr.lv) { tr.pts.length = 0; continue; } // changed level: the trail starts again
      tr.pts.push(s.x[r], s.y[r], age);
    }
  }
  // Head: interpolated position at t (as frameAt).
  if (k1 + 1 < s.t.length) {
    const f = Math.max(0, Math.min(1, (t - s.t[k1]) / (s.t[k1 + 1] - s.t[k1])));
    for (const tr of live.values()) {
      const r = rowOf(s, k1 + 1, tr.id), r0 = rowOf(s, k1, tr.id);
      if (r >= 0 && r0 >= 0 && s.lv[r] === tr.lv) tr.pts.push(s.x[r0] + (s.x[r] - s.x[r0]) * f, s.y[r0] + (s.y[r] - s.y[r0]) * f, 0);
    }
  }
  return [...live.values()];
}

export interface PresenceGrid { level: string; x0: number; y0: number; cols: number; rows: number; cell_m: number; bin_s: number; nbins: number; /** [bin][cell] person-seconds. */ ps: Float32Array }

/**
 * Presence (person-seconds) per square cell per time bin from the store: each walking sample adds `sample_s` at its
 * cell, each stay adds its overlap with every bin at its point. For the time-lapse "heat builds up" layer.
 */
export function presenceGrids(s: TrajectoryStore, levels: readonly LevelMeta[], duration_s: number, cell_m = 1, bin_s = 300): PresenceGrid[] {
  const nbins = Math.max(1, Math.ceil(duration_s / bin_s));
  const gs = levels.map((l) => {
    const cols = Math.ceil((l.cols * l.cell_m) / cell_m), rows = Math.ceil((l.rows * l.cell_m) / cell_m);
    return { level: l.id, x0: l.origin_xy[0], y0: l.origin_xy[1], cols, rows, cell_m, bin_s, nbins, ps: new Float32Array(nbins * cols * rows) };
  });
  const add = (lv: number, x: number, y: number, b: number, v: number) => {
    const g = gs[lv]; if (!g || b < 0 || b >= nbins) return;
    const c = Math.floor((x - g.x0) / cell_m), r = Math.floor((y - g.y0) / cell_m);
    if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return;
    g.ps[b * g.cols * g.rows + r * g.cols + c] += v;
  };
  for (let k = 0; k < s.t.length; k++) {
    const b = Math.floor(s.t[k] / bin_s);
    for (let r = s.off[k]; r < s.off[k + 1]; r++) add(s.lv[r], s.x[r], s.y[r], b, s.sample_s);
  }
  const D = s.dwell;
  for (let r = 0; r < D.n; r++) {
    const a = D.t0[r], z = D.t1[r] + s.sample_s;
    for (let b = Math.floor(a / bin_s); b * bin_s < z && b < nbins; b++) add(D.lv[r], D.x[r], D.y[r], b, Math.min(z, (b + 1) * bin_s) - Math.max(a, b * bin_s));
  }
  return gs;
}
