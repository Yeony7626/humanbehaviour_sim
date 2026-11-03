// Directional flow and destination trips (P6 legibility fix "animated flow", owner 2026-10-19). Pure: fed with actor
// positions by an observer (the worker adapter, read-only, once per recorded frame), no RNG, no clock, no model state.
//
// Directional flow grid (A): square cells of `cell_m` (default 2 m) per level from the walk-grid origin. A walking
// person moving from one observation to the next is traversed through the cells; every cell it ENTERS is counted once
// in the 45° heading sector of that move (0 = +x, 2 = +y, 4 = −x, 6 = −y), in `bin_s` bins (default 300 s). A cell's
// count in sector k is therefore "people passing through this cell heading k" — an exact count over the window,
// never smoothed. The mean heading per cell and sector (whole run) is kept so lines are drawn in the true direction.
//
// Trips (A): a trip starts when an actor leaves a dwell (or spawns) and ends at its next dwell (or when it leaves the
// floor). Its purpose is the last non-core purpose seen on the way (`core` only if it never had another), `out` when it
// ends by leaving.
import { pointInPolygon, type Pt } from '../geom';
import type { Plan } from '../plan/schema';
import { TAG_DEFAULTS } from '../plan/schema';
import type { Actor } from '../actor/fsm';
import type { EventRecord } from '../record/events';
import type { LevelMeta } from '../protocol';
import { PURPOSE, purposeOfTag } from './purpose';
import { anchorsOf } from './design';

export const FLOW_CELL_M = 2;
export const FLOW_BIN_S = 300;
export const SECTORS = 8;

export interface FlowLevel {
  id: string; x0: number; y0: number; cols: number; rows: number;
  /** [bin][cell][sector] cell entries (row-major cells). */
  counts: Uint16Array;
  /** [cell][sector][2] sum of unit headings (whole run), for the drawn direction. */
  dir: Float32Array;
  /** [cell][sector][2] sum of the points where those passes ran (middle of the move inside the cell), and [cell][sector]
   *  their number (whole run): the line is drawn through the mean point, i.e. where people actually walked in the cell. */
  pos: Float32Array; tot: Float32Array;
}

export interface TripLog {
  n: number;
  actor: Uint16Array; purpose: Uint8Array;
  /** 0 = started from a dwell, 1 = from spawn (arrival). */
  from: Uint8Array;
  /** 0 = ended at a dwell, 1 = left the floor. */
  end: Uint8Array;
  t0: Float32Array; t1: Float32Array;
  lv0: Uint8Array; x0: Float32Array; y0: Float32Array;
  lv1: Uint8Array; x1: Float32Array; y1: Float32Array;
  /** Last point on the start level (= end point when the trip stays on its level). */
  vx: Float32Array; vy: Float32Array;
}

export interface MovementRecord {
  version: 1; cell_m: number; bin_s: number; nbins: number;
  levels: FlowLevel[];
  /** Total cell entries per bin over all levels (walking volume; peak-hour search). */
  walk: Float64Array;
  trips: TripLog;
}

const TRANSIT = (s: number) => (s >= 1 && s <= 5) || s === 8;
const DWELL = (s: number) => s === 6 || s === 7;
const WALKS = (s: number) => s === 1 || s === 2 || s === 3 || s === 5; // riding a lift car is not walking

export const sectorOf = (dx: number, dy: number) => ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % SECTORS) + SECTORS) % SECTORS;

/** Records directional cell entries and trips from successive observations of all actors. */
export class MovementRecorder {
  readonly cell_m: number; readonly bin_s: number; readonly nbins: number;
  readonly levels: FlowLevel[];
  private walk: Float64Array;
  private lastLv: Int16Array; private lastX: Float64Array; private lastY: Float64Array; private lastS: Uint8Array; private lastCell: Int32Array;
  // Open trips per actor.
  private open: Uint8Array; private oT0: Float64Array; private oLv: Int16Array; private oX: Float64Array; private oY: Float64Array;
  private oVX: Float64Array; private oVY: Float64Array; private oP: Uint8Array; private oFrom: Uint8Array;
  private tr: number[][] = Array.from({ length: 15 }, () => []);

  constructor(levels: readonly LevelMeta[], maxActors: number, duration_s: number, opts: { cell_m?: number; bin_s?: number } = {}) {
    this.cell_m = opts.cell_m ?? FLOW_CELL_M; this.bin_s = opts.bin_s ?? FLOW_BIN_S;
    this.nbins = Math.max(1, Math.ceil(duration_s / this.bin_s));
    this.levels = levels.map((l) => {
      const cols = Math.max(1, Math.ceil((l.cols * l.cell_m) / this.cell_m)), rows = Math.max(1, Math.ceil((l.rows * l.cell_m) / this.cell_m));
      return { id: l.id, x0: l.origin_xy[0], y0: l.origin_xy[1], cols, rows, counts: new Uint16Array(this.nbins * cols * rows * SECTORS), dir: new Float32Array(cols * rows * SECTORS * 2), pos: new Float32Array(cols * rows * SECTORS * 2), tot: new Float32Array(cols * rows * SECTORS) };
    });
    this.walk = new Float64Array(this.nbins);
    const M = maxActors;
    this.lastLv = new Int16Array(M).fill(-1); this.lastX = new Float64Array(M); this.lastY = new Float64Array(M); this.lastS = new Uint8Array(M); this.lastCell = new Int32Array(M).fill(-1);
    this.open = new Uint8Array(M); this.oT0 = new Float64Array(M); this.oLv = new Int16Array(M); this.oX = new Float64Array(M); this.oY = new Float64Array(M);
    this.oVX = new Float64Array(M); this.oVY = new Float64Array(M); this.oP = new Uint8Array(M); this.oFrom = new Uint8Array(M);
  }

  private cellOf(L: FlowLevel, x: number, y: number): number {
    const c = Math.floor((x - L.x0) / this.cell_m), r = Math.floor((y - L.y0) / this.cell_m);
    return c < 0 || r < 0 || c >= L.cols || r >= L.rows ? -1 : r * L.cols + c;
  }

  /** Count the cells entered along p → q (grid traversal), heading of the move. */
  private traverse(L: FlowLevel, id: number, x0: number, y0: number, x1: number, y1: number, bin: number) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const k = sectorOf(dx, dy), ux = dx / len, uy = dy / len, C = this.cell_m;
    let cx = Math.floor((x0 - L.x0) / C), cy = Math.floor((y0 - L.y0) / C);
    const ex = Math.floor((x1 - L.x0) / C), ey = Math.floor((y1 - L.y0) / C);
    const sx = Math.sign(dx), sy = Math.sign(dy);
    const tdx = sx ? C / Math.abs(dx) : Infinity, tdy = sy ? C / Math.abs(dy) : Infinity;
    let tmx = sx > 0 ? ((cx + 1) * C + L.x0 - x0) / dx : sx < 0 ? (cx * C + L.x0 - x0) / dx : Infinity;
    let tmy = sy > 0 ? ((cy + 1) * C + L.y0 - y0) / dy : sy < 0 ? (cy * C + L.y0 - y0) / dy : Infinity;
    const enter = (c: number, r: number, tIn: number) => {
      if (c < 0 || r < 0 || c >= L.cols || r >= L.rows) { this.lastCell[id] = -1; return; }
      const cell = r * L.cols + c;
      if (cell === this.lastCell[id]) return;
      this.lastCell[id] = cell;
      const o = (bin * L.cols * L.rows + cell) * SECTORS + k;
      if (L.counts[o] < 65535) L.counts[o]++;
      const j = cell * SECTORS + k, tm = (tIn + Math.min(tmx, tmy, 1)) / 2;
      L.dir[j * 2] += ux; L.dir[j * 2 + 1] += uy;
      L.pos[j * 2] += x0 + dx * tm; L.pos[j * 2 + 1] += y0 + dy * tm; L.tot[j]++;
      this.walk[bin]++;
    };
    enter(cx, cy, 0);
    // Amanatides–Woo: exactly |Δcol| + |Δrow| cell steps from the start cell to the end cell.
    const steps = Math.abs(ex - cx) + Math.abs(ey - cy);
    for (let i = 0; i < steps; i++) {
      let tIn: number;
      if (tmx < tmy ? cx !== ex : cy === ey) { tIn = tmx; cx += sx; tmx += tdx; } else { tIn = tmy; cy += sy; tmy += tdy; }
      enter(cx, cy, Math.min(1, tIn));
    }
  }

  /** One observation at sim time t of every actor (`purposes[id]` from `purposeOf`). */
  observe(t: number, actors: readonly Actor[], purposes: ArrayLike<number>) {
    const bin = Math.min(this.nbins - 1, Math.max(0, Math.floor(t / this.bin_s)));
    for (const a of actors) {
      const id = a.id, s = a.state, ps = this.lastS[id], lv = a.level;
      if (s === 0) {
        if (this.open[id] && this.lastLv[id] >= 0) this.closeTrip(id, t, this.lastLv[id], this.lastX[id], this.lastY[id], 1);
        this.lastS[id] = 0; this.lastLv[id] = -1; this.lastCell[id] = -1;
        continue;
      }
      const L = this.levels[lv];
      // Flow: a walking move on one level since the previous observation.
      if (L && this.lastLv[id] === lv && WALKS(s) && ps !== 0 && ps !== 8) this.traverse(L, id, this.lastX[id], this.lastY[id], a.x, a.y, bin);
      else if (L) this.lastCell[id] = this.cellOf(L, a.x, a.y);
      // Trips.
      if (TRANSIT(s)) {
        if (!this.open[id]) {
          const fromDwell = DWELL(ps) && this.lastLv[id] >= 0;
          this.open[id] = 1; this.oT0[id] = t; this.oFrom[id] = fromDwell ? 0 : 1; this.oP[id] = 0;
          this.oLv[id] = fromDwell ? this.lastLv[id] : lv; this.oX[id] = fromDwell ? this.lastX[id] : a.x; this.oY[id] = fromDwell ? this.lastY[id] : a.y;
          this.oVX[id] = this.oX[id]; this.oVY[id] = this.oY[id];
        }
        const p = purposes[id];
        if (p !== PURPOSE.none && p !== PURPOSE.core) this.oP[id] = p;
        if (s !== 8 && lv === this.oLv[id]) { this.oVX[id] = a.x; this.oVY[id] = a.y; }
      } else if (DWELL(s) && this.open[id]) this.closeTrip(id, t, lv, a.x, a.y, 0);
      this.lastS[id] = s; this.lastLv[id] = lv; this.lastX[id] = a.x; this.lastY[id] = a.y;
    }
  }

  private closeTrip(id: number, t: number, lv: number, x: number, y: number, end: 0 | 1) {
    this.open[id] = 0;
    const p = end === 1 ? PURPOSE.out : this.oP[id] || PURPOSE.core;
    const row = [id, p, this.oFrom[id], end, this.oT0[id], t, this.oLv[id], this.oX[id], this.oY[id], lv, x, y, this.oVX[id], this.oVY[id]];
    row.forEach((v, i) => this.tr[i].push(v));
  }

  result(): MovementRecord {
    const c = this.tr;
    const trips: TripLog = {
      n: c[0].length, actor: Uint16Array.from(c[0]), purpose: Uint8Array.from(c[1]), from: Uint8Array.from(c[2]), end: Uint8Array.from(c[3]),
      t0: Float32Array.from(c[4]), t1: Float32Array.from(c[5]), lv0: Uint8Array.from(c[6]), x0: Float32Array.from(c[7]), y0: Float32Array.from(c[8]),
      lv1: Uint8Array.from(c[9]), x1: Float32Array.from(c[10]), y1: Float32Array.from(c[11]), vx: Float32Array.from(c[12]), vy: Float32Array.from(c[13]),
    };
    return { version: 1, cell_m: this.cell_m, bin_s: this.bin_s, nbins: this.nbins, levels: this.levels, walk: this.walk, trips };
  }
}

/** Typed-array buffers of a record (postMessage transfer list). */
export function movementBuffers(m: MovementRecord): ArrayBuffer[] {
  const t = m.trips;
  return [...m.levels.flatMap((l) => [l.counts.buffer, l.dir.buffer, l.pos.buffer, l.tot.buffer]), m.walk.buffer, ...[t.actor, t.purpose, t.from, t.end, t.t0, t.t1, t.lv0, t.x0, t.y0, t.lv1, t.x1, t.y1, t.vx, t.vy].map((a) => a.buffer)] as ArrayBuffer[];
}

// ---------------------------------------------------------------------------------------------------------------
// Windows

/** Bins [b0, b1) covering sim time [t0, t1) (whole bins). */
export const binsOf = (m: Pick<MovementRecord, 'bin_s' | 'nbins'>, t0: number, t1: number): [number, number] =>
  [Math.max(0, Math.floor(t0 / m.bin_s + 1e-9)), Math.min(m.nbins, Math.ceil(t1 / m.bin_s - 1e-9))];

/**
 * Peak hour (A): the `span_s` window (whole bins, sliding by one bin) with the most walking (cell entries summed over
 * levels), maximising the MEAN over the given runs, so every run of a set is read over the same clock window.
 */
export function peakWindow(walks: readonly Float64Array[], bin_s: number, span_s = 3600): { b0: number; b1: number; t0: number; t1: number } {
  const n = walks[0]?.length ?? 0, w = Math.max(1, Math.round(span_s / bin_s));
  if (n <= w) return { b0: 0, b1: n, t0: 0, t1: n * bin_s };
  let best = -1, b0 = 0;
  for (let b = 0; b + w <= n; b++) {
    let s = 0;
    for (const x of walks) for (let k = b; k < b + w; k++) s += x[k];
    if (s > best + 1e-9) { best = s; b0 = b; }
  }
  return { b0, b1: b0 + w, t0: b0 * bin_s, t1: (b0 + w) * bin_s };
}

/** Cell entries per [cell][sector] summed over bins [b0, b1). */
export function sectorCounts(L: FlowLevel, nbins: number, b0: number, b1: number): Float64Array {
  const per = L.cols * L.rows * SECTORS, out = new Float64Array(per);
  for (let b = Math.max(0, b0); b < Math.min(nbins, b1); b++) {
    const o = b * per;
    for (let i = 0; i < per; i++) out[i] += L.counts[o + i];
  }
  return out;
}

/** Door crossings in [t0, t1) per door: ab = into room b (rooms[1]), ba = into room a (rooms[0]) (fsm door_crossing rule). */
export function doorFlows(events: readonly EventRecord[], t0: number, t1: number): Map<string, { ab: number; ba: number }> {
  const out = new Map<string, { ab: number; ba: number }>();
  for (const e of events) {
    if (e.kind !== 'door_crossing' || e.t < t0 || e.t >= t1) continue;
    const d = out.get(e.door) ?? out.set(e.door, { ab: 0, ba: 0 }).get(e.door)!;
    d[e.dir]++;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Destination ribbons

export interface DeskZone { id: string; level: string; point: Pt; desks: number; tile: [number, number] }

/** Tile size for desk zones (A): a quarter of the longest plate side, clamped to 8–16 m. */
export function zoneTile(plan: Plan): number {
  let side = 0;
  for (const l of plan.levels) {
    const ps = plan.rooms.filter((r) => r.level === l.id).flatMap((r) => r.polygon);
    if (!ps.length) continue;
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    side = Math.max(side, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }
  return Math.max(8, Math.min(16, side / 4));
}

const levelOrigin = (plan: Plan, level: string): Pt => {
  const ps = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon);
  return ps.length ? [Math.min(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1]))] : [0, 0];
};

/**
 * Desk zones (A): desks (anchor targets: spec §1.4 anchor rooms) grouped by square tiles of `zoneTile` metres from the
 * level's lower-left corner; the zone point is the mean of its desks. Open-plan bays and groups of cellular offices both
 * become zones of comparable size; a zone never spans levels.
 */
export function deskZones(plan: Plan): { zones: DeskZone[]; tile: number; zoneAt: (level: string, p: Pt) => DeskZone | undefined } {
  const tile = zoneTile(plan), byKey = new Map<string, { level: string; sx: number; sy: number; n: number; t: [number, number] }>();
  const origins = new Map(plan.levels.map((l) => [l.id, levelOrigin(plan, l.id)]));
  const keyOf = (level: string, p: Pt): [string, [number, number]] => {
    const o = origins.get(level) ?? [0, 0], t: [number, number] = [Math.floor((p[0] - o[0]) / tile), Math.floor((p[1] - o[1]) / tile)];
    return [`${level}:${t[0]},${t[1]}`, t];
  };
  for (const a of anchorsOf(plan)) {
    const [k, t] = keyOf(a.level, a.point);
    const z = byKey.get(k) ?? byKey.set(k, { level: a.level, sx: 0, sy: 0, n: 0, t }).get(k)!;
    z.sx += a.point[0]; z.sy += a.point[1]; z.n++;
  }
  const zones = [...byKey.entries()].map(([id, z]) => ({ id, level: z.level, point: [z.sx / z.n, z.sy / z.n] as Pt, desks: z.n, tile: z.t }));
  const map = new Map(zones.map((z) => [z.id, z]));
  return { zones, tile, zoneAt: (level, p) => map.get(keyOf(level, p)[0]) };
}

export interface Ribbon {
  key: string; zone: string; level: string; from: Pt;
  /** Destination room ('leave' = the trip ends by leaving the floor) and its level. */
  dest: string; destLevel: string; purpose: number;
  /** Room on the start level the trip ends in or passes last (core room for leaving and level-changing trips). */
  via: string;
  /** Mean end point on the start level (the last point on it when the destination is on another level or outside). */
  to: Pt; crossLevel: boolean;
  /** Trips in the window asked for (whole run in a RibbonIndex). */
  trips: number;
}

export interface RibbonIndex { ribbons: Ribbon[]; /** Ribbon index per trip, −1 = not a desk-zone → destination trip. */ tripKey: Int32Array }

/**
 * Assign every trip to a ribbon (zone → destination), once per run (A): a trip counts when it starts from a dwell inside
 * an anchor room (spec §1.4 role anchor: a desk zone) and ends outside the anchor rooms (café, WC, meeting, core / out
 * …); desk → desk trips are not ribbons. Trips that leave the floor or change level are grouped by the room they last
 * pass on the start level (the core they use), so each ribbon ends at one place.
 */
export function ribbonIndex(plan: Plan, m: MovementRecord, zones = deskZones(plan)): RibbonIndex {
  const T = m.trips, out = new Map<string, { r: Ribbon; sx: number; sy: number; i: number }>();
  const tripKey = new Int32Array(T.n).fill(-1);
  const lv = (i: number) => plan.levels[i]?.id ?? '';
  const roomAt = (level: string, p: Pt) => plan.rooms.find((r) => r.level === level && pointInPolygon(p, r.polygon));
  for (let i = 0; i < T.n; i++) {
    if (T.from[i] !== 0) continue;
    const L0 = lv(T.lv0[i]), p0: Pt = [T.x0[i], T.y0[i]];
    const r0 = roomAt(L0, p0);
    if (!r0 || TAG_DEFAULTS[r0.tag]?.role !== 'anchor') continue;
    const z = zones.zoneAt(L0, p0);
    if (!z) continue;
    const L1 = lv(T.lv1[i]), p1: Pt = [T.x1[i], T.y1[i]];
    const r1 = T.end[i] === 1 ? undefined : roomAt(L1, p1);
    if (r1 && TAG_DEFAULTS[r1.tag]?.role === 'anchor') continue; // desk → desk
    const cross = !!r1 && L1 !== L0, onLevel = !cross && !!r1;
    const to: Pt = onLevel ? p1 : [T.vx[i], T.vy[i]];
    const via = onLevel ? r1!.id : roomAt(L0, to)?.id ?? '';
    const dest = r1?.id ?? 'leave', key = `${z.id}>${dest}@${via}`;
    let g = out.get(key);
    if (!g) {
      g = { r: { key, zone: z.id, level: L0, from: z.point, dest, destLevel: r1 ? L1 : L0, purpose: r1 ? purposeOfTag(r1.tag) : PURPOSE.out, via, to: [0, 0], crossLevel: cross, trips: 0 }, sx: 0, sy: 0, i: out.size };
      out.set(key, g);
    }
    g.r.trips++; g.sx += to[0]; g.sy += to[1]; tripKey[i] = g.i;
  }
  const ribbons = [...out.values()].map(({ r, sx, sy }) => ({ ...r, to: [sx / r.trips, sy / r.trips] as Pt }));
  return { ribbons, tripKey };
}

/** Ribbon trip counts in [t0, t1) (by trip start); ribbons with no trip in the window are dropped. */
export function ribbons(plan: Plan, m: MovementRecord, t0: number, t1: number, idx: RibbonIndex = ribbonIndex(plan, m)): Ribbon[] {
  const n = new Float64Array(idx.ribbons.length);
  for (let i = 0; i < m.trips.n; i++) { const k = idx.tripKey[i]; if (k >= 0 && m.trips.t0[i] >= t0 && m.trips.t0[i] < t1) n[k]++; }
  return idx.ribbons.map((r, k) => ({ ...r, trips: n[k] })).filter((r) => r.trips > 0);
}
