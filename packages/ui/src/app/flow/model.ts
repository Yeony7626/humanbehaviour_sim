// Flow model for the animated flow views (P6 legibility fix, owner 2026-10-19). Turns the movement records of a run set
// (N headless seeds) into what the plan draws, in one of two windows (owner: "Toggle between both"):
//   peak  — the busiest 60 min of walking, common to the set (sim-core peakWindow): people per hour;
//   day   — the whole run window: people per day.
// Directional cell entries are the mean over seeds; door crossings and ribbon trips carry mean ± 95 % CI.
// `ClockFlow` gives the replay seed's flows cumulated up to a clock time (time-lapse "flow builds up as it plays").
import {
  binsOf, doorFlows, peakWindow, presenceGrids, ribbonIndex, ribbons, sectorCounts, SECTORS,
  type EventRecord, type LevelMeta, type MovementRecord, type Plan, type PresenceGrid, type Ribbon, type RibbonIndex, type TrajectoryStore,
} from '@behavior-sim/sim-core';
import { statOf, type Stat } from '../design/stats';
import { positiveQuantile } from '../../layers/grid';

export type FlowWindow = 'peak' | 'day';

export interface FlowLevelView { id: string; x0: number; y0: number; cols: number; rows: number; cell: number; /** [cell][sector] people. */ counts: ArrayLike<number>; /** [cell][sector][2] heading sums. */ dir: Float32Array; /** [cell][sector][2] point sums and [cell][sector] pass totals (whole run, all seeds). */ pos: Float32Array; tot: Float32Array }
export interface DoorFlow {
  ab: Stat; ba: Stat;
  /** Both directions, from per-seed sums so its range is exact (owner 2026-11-03, the plain door callout). */
  all?: Stat;
  /** Waits of at least `DOOR_WAIT_S` at the door in the window: people per seed, and the longest wait of any seed [s]. */
  wait?: { n: Stat; longest: number };
}
/** A door-token hold shorter than this is not waiting (ARCH540 A holds stay under 1 s). */
export const DOOR_WAIT_S = 1;
/** Waits at least `DOOR_WAIT_S` long that started in [t0, t1), per queue id (doors are the ids the caller keeps). */
export function doorWaits(events: readonly EventRecord[], t0: number, t1: number): Map<string, { n: number; longest: number }> {
  const m = new Map<string, { n: number; longest: number }>();
  for (const e of events) {
    if (e.kind !== 'queue' || e.t_join < t0 || e.t_join >= t1 || e.t_served - e.t_join < DOOR_WAIT_S) continue;
    const w = m.get(e.queue) ?? m.set(e.queue, { n: 0, longest: 0 }).get(e.queue)!;
    w.n++; w.longest = Math.max(w.longest, e.t_served - e.t_join);
  }
  return m;
}
export interface RibbonView extends Ribbon { stat: Stat; /** Per-seed trips (seed order). */ v: number[] }

export interface FlowView {
  window: FlowWindow | 'clock';
  /** Sim-time window [t0, t1). */
  t0: number; t1: number;
  /** "per hour" (peak), "per day" (day), "so far" (clock). */
  per: 'hour' | 'day' | 'so far';
  n: number; seeds: number[];
  levels: FlowLevelView[];
  doors: Map<string, DoorFlow>;
  ribbons: RibbonView[];
  /** Largest cell-sector or door count (one width scale for lines and door arrows) and largest ribbon. */
  flowMax: number; ribbonMax: number;
  /** Clock window: cell entries are counted up to this time (last completed bin); doors and ribbons up to t1. */
  cellsTo?: number;
}

export interface FlowSet { n: number; seeds: number[]; cell_m: number; bin_s: number; peak: { t0: number; t1: number }; views: Record<FlowWindow, FlowView> }

export interface FlowRun { movement: MovementRecord; events: readonly EventRecord[] }

const stat1 = (v: number): Stat => ({ n: 1, mean: v, sd: 0, ci: NaN, exact: false });

function levelViews(runs: readonly FlowRun[], b0: number, b1: number): FlowLevelView[] {
  const m0 = runs[0].movement;
  return m0.levels.map((L, li) => {
    const per = L.cols * L.rows * SECTORS, counts = new Float64Array(per), dir = new Float32Array(per * 2), pos = new Float32Array(per * 2), tot = new Float32Array(per);
    for (const r of runs) {
      const RL = r.movement.levels[li];
      const c = sectorCounts(RL, r.movement.nbins, b0, b1);
      for (let i = 0; i < per; i++) counts[i] += c[i] / runs.length;
      for (let i = 0; i < per * 2; i++) { dir[i] += RL.dir[i]; pos[i] += RL.pos[i]; }
      for (let i = 0; i < per; i++) tot[i] += RL.tot[i];
    }
    return { id: L.id, x0: L.x0, y0: L.y0, cols: L.cols, rows: L.rows, cell: m0.cell_m, counts, dir, pos, tot };
  });
}

function view(plan: Plan, runs: readonly FlowRun[], seeds: number[], idx: RibbonIndex[], window: FlowWindow, t0: number, t1: number): FlowView {
  const m0 = runs[0].movement, [b0, b1] = binsOf(m0, t0, t1);
  const levels = levelViews(runs, b0, b1);
  // Doors: per seed counts in the same window (records at t ∈ [t0, t1)).
  const per = runs.map((r) => doorFlows(r.events, t0, t1)), waits = runs.map((r) => doorWaits(r.events, t0, t1));
  const ids = new Set(per.flatMap((m) => [...m.keys()]));
  const doors = new Map<string, DoorFlow>();
  for (const id of ids) {
    const ab = per.map((m) => m.get(id)?.ab ?? 0), ba = per.map((m) => m.get(id)?.ba ?? 0), w = waits.map((m) => m.get(id));
    doors.set(id, { ab: statOf(ab), ba: statOf(ba), all: statOf(ab.map((x, i) => x + ba[i])), wait: { n: statOf(w.map((x) => x?.n ?? 0)), longest: Math.max(0, ...w.map((x) => x?.longest ?? 0)) } });
  }
  // Ribbons: union of keys over seeds, 0 where a seed has none.
  const rs = runs.map((r, i) => ribbons(plan, r.movement, t0, t1, idx[i]));
  const byKey = new Map<string, { r: Ribbon; v: number[] }>();
  rs.forEach((list, i) => { for (const r of list) { const g = byKey.get(r.key) ?? byKey.set(r.key, { r, v: new Array(runs.length).fill(0) }).get(r.key)!; g.v[i] = r.trips; } });
  const ribbonViews = [...byKey.values()].map(({ r, v }) => { const s = statOf(v); return { ...r, trips: s.mean, stat: s, v }; });
  let flowMax = 0, ribbonMax = 0;
  for (const L of levels) for (let i = 0; i < L.counts.length; i++) flowMax = Math.max(flowMax, L.counts[i]);
  for (const d of doors.values()) flowMax = Math.max(flowMax, d.ab.mean, d.ba.mean);
  for (const r of ribbonViews) ribbonMax = Math.max(ribbonMax, r.trips);
  return { window, t0, t1, per: window === 'peak' ? 'hour' : 'day', n: runs.length, seeds, levels, doors, ribbons: ribbonViews, flowMax, ribbonMax };
}

/** Flow set of N seeds of one plan option (the seeds' movement records share the plan's geometry). A comparison passes
 *  one peak window for both options (`peakOverride`), so both are read over the same clock hour. */
export function buildFlowSet(plan: Plan, runs: readonly FlowRun[], seeds: number[], peakOverride?: { t0: number; t1: number }): FlowSet | null {
  if (!runs.length) return null;
  const m0 = runs[0].movement, end = m0.nbins * m0.bin_s;
  const pk = peakOverride ?? peakWindow(runs.map((r) => r.movement.walk), m0.bin_s, 3600);
  const idx = runs.map((r) => ribbonIndex(plan, r.movement));
  return {
    n: runs.length, seeds, cell_m: m0.cell_m, bin_s: m0.bin_s, peak: { t0: pk.t0, t1: pk.t1 },
    views: { peak: view(plan, runs, seeds, idx, 'peak', pk.t0, pk.t1), day: view(plan, runs, seeds, idx, 'day', 0, end) },
  };
}

/** Shared scales for a side-by-side comparison: the larger of both options (identical widths for equal counts). */
export function sharedMax(a: FlowView | null | undefined, b: FlowView | null | undefined) {
  return { flowMax: Math.max(a?.flowMax ?? 0, b?.flowMax ?? 0), ribbonMax: Math.max(a?.ribbonMax ?? 0, b?.ribbonMax ?? 0) };
}

/**
 * Cumulative flows of one run up to a clock time (time-lapse). Cell entries and presence advance by whole bins (the
 * records are binned at `bin_s`); door crossings and ribbon trips are exact to the clock. Scales stay those of the whole
 * day of this run, so lines and heat visibly grow as the day plays.
 */
export class ClockFlow {
  readonly bin_s: number; readonly seed: number;
  private prefix: Float32Array[]; private per: number[];
  private doorEv: { t: number; door: string; dir: 'ab' | 'ba' }[];
  private waitEv: { t: number; door: string; s: number }[];
  private trips: { t: number; k: number }[];
  private idx: RibbonIndex;
  readonly full: FlowView;
  readonly presence: PresenceGrid[] | null;
  private presencePrefix: Float32Array[] = [];
  /** Whole-day 98th percentile of presence (person-seconds per occupied cell): the fixed heat scale top. */
  readonly presenceMax: number;

  constructor(plan: Plan, run: FlowRun, seed: number, store: TrajectoryStore | null, levels: readonly LevelMeta[]) {
    const m = run.movement;
    this.bin_s = m.bin_s; this.seed = seed;
    this.per = m.levels.map((L) => L.cols * L.rows * SECTORS);
    this.prefix = m.levels.map((L, li) => {
      const per = this.per[li], out = new Float32Array((m.nbins + 1) * per);
      for (let b = 0; b < m.nbins; b++) for (let i = 0; i < per; i++) out[(b + 1) * per + i] = out[b * per + i] + L.counts[b * per + i];
      return out;
    });
    this.doorEv = run.events.filter((e): e is Extract<EventRecord, { kind: 'door_crossing' }> => e.kind === 'door_crossing').map((e) => ({ t: e.t, door: e.door, dir: e.dir })).sort((a, b) => a.t - b.t);
    this.waitEv = run.events.filter((e): e is Extract<EventRecord, { kind: 'queue' }> => e.kind === 'queue' && e.t_served - e.t_join >= DOOR_WAIT_S).map((e) => ({ t: e.t_join, door: e.queue, s: e.t_served - e.t_join })).sort((a, b) => a.t - b.t);
    this.idx = ribbonIndex(plan, m);
    this.trips = [];
    for (let i = 0; i < m.trips.n; i++) if (this.idx.tripKey[i] >= 0) this.trips.push({ t: m.trips.t0[i], k: this.idx.tripKey[i] });
    this.trips.sort((a, b) => a.t - b.t);
    this.full = view(plan, [run], [seed], [this.idx], 'day', 0, m.nbins * m.bin_s);
    this.presence = store ? presenceGrids(store, levels, m.nbins * m.bin_s, 1, m.bin_s) : null;
    let pmax = 0;
    for (const g of this.presence ?? []) {
      const per = g.cols * g.rows, out = new Float32Array((g.nbins + 1) * per);
      for (let b = 0; b < g.nbins; b++) for (let i = 0; i < per; i++) out[(b + 1) * per + i] = out[b * per + i] + g.ps[b * per + i];
      pmax = Math.max(pmax, positiveQuantile(out.subarray(g.nbins * per), 0.98));
      this.presencePrefix.push(out);
    }
    this.presenceMax = pmax;
  }

  /** Flows from the start of the run up to t (cell entries to the last completed bin). */
  at(t: number): FlowView {
    const b = Math.max(0, Math.min(this.prefix[0] ? this.prefix[0].length / this.per[0] - 1 : 0, Math.floor(t / this.bin_s + 1e-9)));
    const levels = this.full.levels.map((L, li) => ({ ...L, counts: this.prefix[li].subarray(b * this.per[li], (b + 1) * this.per[li]) }));
    const doors = new Map<string, DoorFlow>(), raw = new Map<string, { ab: number; ba: number }>();
    for (const e of this.doorEv) { if (e.t >= t) break; const d = raw.get(e.door) ?? raw.set(e.door, { ab: 0, ba: 0 }).get(e.door)!; d[e.dir]++; }
    const waited = new Map<string, { n: number; longest: number }>();
    for (const e of this.waitEv) { if (e.t >= t) break; const w = waited.get(e.door) ?? waited.set(e.door, { n: 0, longest: 0 }).get(e.door)!; w.n++; w.longest = Math.max(w.longest, e.s); }
    for (const [k, d] of raw) { const w = waited.get(k); doors.set(k, { ab: stat1(d.ab), ba: stat1(d.ba), all: stat1(d.ab + d.ba), wait: { n: stat1(w?.n ?? 0), longest: w?.longest ?? 0 } }); }
    const n = new Float64Array(this.idx.ribbons.length);
    for (const x of this.trips) { if (x.t >= t) break; n[x.k]++; }
    const rbs = this.idx.ribbons.map((r, k) => ({ ...r, trips: n[k], stat: stat1(n[k]), v: [n[k]] })).filter((r) => r.trips > 0);
    return { ...this.full, window: 'clock', t0: 0, t1: t, per: 'so far', levels, doors, ribbons: rbs, cellsTo: b * this.bin_s };
  }

  /** Presence person-seconds per 1 m cell up to the last completed bin before t, per level. */
  presenceAt(t: number): { grid: PresenceGrid; ps: Float32Array }[] {
    if (!this.presence) return [];
    return this.presence.map((g, li) => {
      const per = g.cols * g.rows, b = Math.max(0, Math.min(g.nbins, Math.floor(t / g.bin_s + 1e-9)));
      return { grid: g, ps: this.presencePrefix[li].subarray(b * per, (b + 1) * per) };
    });
  }
}
