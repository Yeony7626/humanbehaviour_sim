// Gaze maps G (gaze heat with wall heights) and E (exposure) — spec §11.1, parameters §2.7 (owner 2026-10-20, gaze).
// A read-only pass over `GazeSample` batches (one per frame tick, §5 step 4) and the run's event records: it holds no
// keyframed state, draws from no stream (the seeking choice is the §5 hash), reads no clock, and changes no byte of the
// sim's frames, events, keyframes or run record. Same samples + events + plan + `gaze` block ⇒ byte-identical
// `encodeGaze` output. Reference method: docs/research/gaze-mockup-compute2.mjs (non-normative where it differs).
//
// First hit, exact elevation integration (D): per fan ray the vertical plane holds the floor (z = 0), the ceiling
// (z = ceiling_m), grounded boxes (obstacle prisms of height_m, other viewers' body cylinders) and the wall face that
// ends the ray. Every elevation line e (z = h + r tan e) meets them in distance order, so the still-free set at distance
// r is one interval (e_lo, e_hi): grounded boxes and the floor raise e_lo, the ceiling lowers e_hi. The truncated-normal
// mass of each captured interval goes to its surface (CDF differences, telescoping, so a sample's buckets sum to its
// person-s). Numerical guard (builder, not a model change): a floor split ends at r < r_hit, and a floor piece shorter
// than 1e-9 m is folded into the previous cell, so no float sliver lands beyond the wall that ends the ray.
//
// Elements (owner 2026-10-20, elements; §1.2, §11.1): legacy solid grounded polygons stay on that fast path (byte-
// identical). A ray that crosses any other element — a segment plane, a raised or non-solid prism — is swept piecewise:
// its elevation window is split where a crossing's τ can change, so τ is constant per piece, and each crossing is a
// distance-ordered event that ends (1 − τ) of the still-free mass on the element and passes τ on (`sweepRay`).
import { configHash, type RunConfig } from '../config';
import { centroid, edges, pointInPolygon, type Pt } from '../geom';
import { hashOf } from '../hash';
import type { Plan, Room } from '../plan/schema';
import type { EventRecord } from '../record/events';
import type { Sim } from '../sim';
import { buildGrid } from '../spatial/grid';
import { buildDensity, losClass, type DensityGrid } from '../movement/density';
import { remaining, walkAlong } from '../movement/steering';
import { Q } from '../movement/queue';
import { fan, seekU, truncCdf, type TruncCdf } from './gazeMath';
import { buildLevelGeom, castRay, obstaclesAt, roomAt, sightLine, type LevelGeom, type RayStatic } from './gazeGeom';
import { resolveElement, tauAt, tauBreaks } from '../plan/elements';
import { isPassable, thresholdElement } from '../plan/thresholds';
import { wcLocator } from '../plan/fixtures';

// ---------- public types ----------

/** One viewer at a sample tick (§11.1): the §3.1 frame record (level as its level id) + role, lead point, route left. */
export interface GazeSample {
  id: number; x: number; y: number; level: string; heading_rad: number; state: number;
  role: 'occupant' | 'visitor' | 'staff' | 'customer';
  /** States 1–2: the route point walk.lead_s × speed ahead (the position when the route is done). */
  lead_xy?: [number, number];
  /** Route length left to the current goal [m]. */
  remaining_m?: number;
  /** Frame speed (carried from the §3.1 record; not read by the pass). */
  speed_mps?: number;
  /**
   * Held in an elevator's queue (the hold that later yields its elevator `queue` record), wherever it stands; absent =
   * false (§11.1 (iii)(a); owner 2026-10-21, gaze: lift-lobby trigger option d).
   */
  lift_wait?: boolean;
}

export const GAZE_KINDS = ['walk', 'seek', 'stand', 'seat', 'meeting'] as const;
export type GazeKind = (typeof GAZE_KINDS)[number];
export const GAZE_BUCKETS = ['floor', 'wall', 'facade', 'ceiling', 'furniture', 'worksurface', 'people_near', 'people_far', 'void', 'task', 'phone', 'meeting'] as const;
export type GazeBucket = (typeof GAZE_BUCKETS)[number];

export interface GazeFace {
  id: string; room: string; a: Pt; b: Pt; len: number; facade: boolean;
  /** Look-s per 0.1 m height bin (0 … ceiling_m), all viewers / movers only. */
  z_bins: Float64Array; z_bins_movers: Float64Array;
  /** Movers: look-s per along-face bin (u_bin_m) × height bin, index u × n_z + z. */
  n_u: number; u_bins: Float64Array;
  /** Shortest run of contiguous height bins holding ≥ 50 % of the face's mover look-s (ties: lowest) [m]; null = none. */
  peak_band: [number, number] | null;
}
export interface GazeG {
  floor: { x0: number; y0: number; cell_m: number; cols: number; rows: number; look_s: Float64Array };
  z_bin_m: number; n_z: number; u_bin_m: number;
  faces: GazeFace[];
  ceiling: Record<string, number>;
  obstacles: Record<string, number>;
  totals: Record<GazeKind, Record<GazeBucket, number>>;
  /** Non-facade faces ≥ 0.5 m by mover look-s per m² (ties: face id), top 5 (§11.1 signage ranking). */
  signage: { face: string; look_s_per_m2: number; peak_band: [number, number] | null }[];
}
export interface ExposurePair { in_view: number; looked_toward: number }
export interface ExposureEntry { passers: ExposurePair; seated: ExposurePair }
export interface GazeE {
  target_z_m: number;
  /** Every desk target on the level [person-s]. */
  desks: Record<string, ExposureEntry>;
  /** Means over the desks of each `cellular` room and the seat targets of each `meeting` room. */
  rooms: Record<string, ExposureEntry & { tag: 'cellular' | 'meeting'; n: number }>;
  /** zone_cell_m cells of `cafe-kitchen` / `amenity` rooms, seen by walkers (states 1–2) outside the room. */
  zones: { room: string; x: number; y: number; in_view: number; looked_toward: number }[];
}
/** §11.1 displayed validation check (not a gate): value (null = no data), the person-s behind it, the literature band. */
export interface GazeCheck { value: number | null; person_s: number; band: [number, number] }
export interface GazeLevel {
  id: string;
  person_s: Record<GazeKind, number>;
  /** Multiply any G / E value by this to get it per 100 person-h of sampled presence on the level (§11.1). */
  per_100_person_h: number;
  G: GazeG; E: GazeE;
  checks: { people_share_los_ab: GazeCheck; people_share_los_ef: GazeCheck; floor_furniture_share: GazeCheck; visitor_seek_share: GazeCheck };
}
export interface GazeOutput {
  gaze_version: '1.0';
  run: { plan_hash: string; config_hash: string; seed: number; build_hash: string };
  gaze_hash: string; sample_s: number;
  levels: GazeLevel[];
}
export interface Gaze { observe(t_s: number, samples: readonly GazeSample[]): void; event(rec: EventRecord): void; result(): GazeOutput }

// ---------- samples from a sim (read-only) ----------

/** One sample per active actor on a level in the run (§11.1), read without writing sim state. */
export function gazeSamples(sim: Sim): GazeSample[] {
  const plan = sim.plan, inRun = new Set(sim.config.scenario.levels_in_run);
  const leadS = sim.config.gaze.walk.lead_s;
  const out: GazeSample[] = [];
  const inWc = wcLocator(plan); // §9.1 C5 privacy (owner 2026-11-03, A): no sample of an actor located in a wc room
  for (const a of sim.actors) {
    if (a.state === 0 || a.state === 8) continue;
    if (inWc && inWc(a.level, a.x, a.y)) continue;
    const level = plan.levels[a.level].id;
    if (inRun.size && !inRun.has(level)) continue;
    const s: GazeSample = {
      id: a.id, x: Math.fround(a.x), y: Math.fround(a.y), level, heading_rad: Math.fround(a.heading), state: a.state,
      speed_mps: Math.fround(a.speed), role: a.script.role ?? 'occupant',
    };
    if (a.q_kind === Q.elevator) s.lift_wait = true; // held in an elevator queue, wherever it stands (§11.1 (iii)(a))
    if ((a.state === 1 || a.state === 2) && a.route) {
      const legs = a.route.legs, leg = legs[a.leg_i];
      let rest = 0;
      for (let i = a.leg_i + 1; i < legs.length; i++) { const l = legs[i]; if (l.kind !== 'steps' && l.kind !== 'ramp') rest += l.length_m; } // a crossing's run is in its walk legs
      if (!leg) { s.lead_xy = [a.x, a.y]; s.remaining_m = 0; }
      else if (leg.kind === 'walk') {
        const m = walkAlong(leg.polyline, a.seg_i, a.s, leadS * Math.max(0, a.speed), a.x, a.y, a.heading);
        s.lead_xy = [m.x, m.y];
        s.remaining_m = remaining(leg.polyline, a.seg_i, a.s) + rest;
      } else { s.lead_xy = [a.x, a.y]; s.remaining_m = leg.length_m + rest; }
    }
    out.push(s);
  }
  return out;
}

// ---------- internals ----------

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const K_WALK = 0, K_SEEK = 1, K_STAND = 2, K_SEAT = 3, K_MEET = 4;
const B = { floor: 0, wall: 1, facade: 2, ceiling: 3, furniture: 4, worksurface: 5, people_near: 6, people_far: 7, void: 8, task: 9, phone: 10, meeting: 11 } as const;
const NB = GAZE_BUCKETS.length;
// Deposit codes of a ray's capture list (stride 4: code, a, b, unit mass).
const C_FLOOR = 0, C_FACE = 1, C_CEIL = 2, C_OBST = 3, C_NEAR = 4, C_FAR = 5, C_VOID = 6, C_WORK = 7;
/**
 * §11.1 "movers" — the viewers behind the mover face bins, along bins, peak band and top-5 signage ranking. Owner decision
 * 2026-10-20, verbatim: "Signage ranking: exclude staff; count only walkers and visitors (and standing/queuing people who
 * are not staff)." So: walking / seeking viewers (states 1–2) anywhere and standing / queuing viewers (states 3, 7) in a
 * room this rule names, role 'staff' never (`staff: false`). Staff still count in every all-viewer G value and in E.
 * ONE switch: change a field here to change the rule everywhere.
 */
export const GAZE_MOVERS = { staff: false, circulation: true, public: true, tags: ['cafe-kitchen', 'print-aux'] as readonly string[] } as const;
/** A viewer of this role can be a mover (GAZE_MOVERS.staff). */
export const isMoverRole = (role: string) => GAZE_MOVERS.staff || role !== 'staff';
/** Standing viewers in this room count as movers (GAZE_MOVERS). */
export const isMoverRoom = (r: Pick<Room, 'is_circulation' | 'access' | 'tag'>) =>
  (GAZE_MOVERS.circulation && r.is_circulation) || (GAZE_MOVERS.public && r.access === 'public') || GAZE_MOVERS.tags.includes(r.tag);
const CACHE_CAP = 6_000_000; // A: numbers held by the stationary-viewer cache before it is cleared (deterministic)

interface Kernel { fanO: Float64Array; fanW: Float64Array; F: TruncCdf; mu: number; sv: number; sh: number; cut: number; lo: number; hi: number; share: number }

interface Body { x: number; y: number; H: number; id: number }
interface ETarget { x: number; y: number; room: number; outsideOnly: boolean; walkersOnly: boolean }
/**
 * A stationary viewer (same level, position, azimuth centre, kind, room): its static rays, the no-body capture list
 * per ray, the current list per ray (for the bodies now on it) with the person-s not yet applied, and its E list.
 */
interface CacheEntry {
  ls: LevelState; kind: number; mover: boolean; eGroup: number;
  /** Viewer identity (position, azimuth centre, kind, room) and the fan's unit directions. */
  x: number; y: number; theta: number; room: number; rc: Float64Array; rsn: Float64Array; key: string;
  /** Per-ray body lists of the level tick `bodTick` (reused while no body near the viewer moved). */
  bodLast: (number[] | null)[] | null; bodTick: number;
  rays: RayStatic[]; lists: (number[] | null)[]; rmax: number;
  cur: (number[] | null)[]; curBod: (number[] | null)[]; pend: Float64Array;
  e: number[]; ePend: number;
}

interface LevelState {
  geom: LevelGeom;
  fx0: number; fy0: number; fc: number; cols: number; rows: number; floor: Float64Array;
  nZ: number; faceZ: Float64Array; faceZM: Float64Array; uOff: Int32Array; faceU: Float64Array; nU: Int32Array;
  ceil: Float64Array; obst: Float64Array; totals: Float64Array; personS: Float64Array;
  targets: ETarget[]; deskOf: Map<number, number>; eAcc: Float64Array;
  tb: { x0: number; y0: number; c: number; nx: number; ny: number; start: Int32Array; items: Int32Array };
  ptb: Map<number, number[]>; // plan targets of the level per 1 m cell (seat lookup)
  bodies: Body[]; bodyCells: Map<number, number[]>;
  density: DensityGrid | null; dcount: Int32Array | null; dtouched: number[];
  chk: Float64Array; // [walk AB total, AB people, walk EF total, EF people, visitor seek, visitor walk+seek]
  cache: Map<string, CacheEntry>;
  /** Fast path: the entry each actor used at its last stationary sample (checked by identity before the string key). */
  last: Map<number, CacheEntry>;
  /** Observe ticks on this level; bodies of the previous tick; points (x, y pairs) where a body moved, appeared or left. */
  tick: number; prevBodies: Map<number, Body>; moved: number[];
}

interface SeekState {
  seen: boolean; prevState: number; prevLift: boolean; px: number; py: number; plevel: string;
  entry: { t0: number; n: number; walked: number } | null;
  win: number[]; // triples t0, t1, n
  /** Lift-lobby windows (iii a), triples t0, t1, n: inside one, the actor's state-3 lift_wait samples seek too. */
  lobby: number[];
  lastRem: number; walkRem: boolean; armed: boolean;
}

/**
 * The gaze pass for one run (§11.1). `config` is the resolved run config (§6); `env.build_hash` as `createSim`'s env.
 * Feed every event record (unused kinds are ignored) before the tick's `observe`.
 */
export function createGaze(plan: Plan, config: RunConfig, env: { build_hash?: string } = {}): Gaze {
  const gc = config.gaze;
  const dt = config.run.dt_s, seed = config.run.seed >>> 0;
  const [lo, hi] = gc.elev_window_deg;
  const eyeStand = gc.eye_m.stand, eyeSeat = gc.eye_m.seat, C = gc.ceiling_m;
  const nZ = Math.max(1, Math.round(gc.ceiling_m / gc.z_bin_m));
  const kernel = (k: { elev_deg: number; sigma_v_deg: number; sigma_h_deg: number; cut_deg: number }, pitch: number, share: number): Kernel => {
    const f = fan(gc.az_step_deg, k.cut_deg, k.sigma_h_deg);
    const mu = k.elev_deg + pitch;
    return { fanO: f.o, fanW: f.w, F: truncCdf(mu, k.sigma_v_deg, lo, hi), mu, sv: k.sigma_v_deg, sh: k.sigma_h_deg, cut: k.cut_deg, lo, hi, share };
  };
  const KER: Kernel[] = [];
  KER[K_WALK] = kernel(gc.walk, gc.head_pitch_deg, 1);
  KER[K_SEEK] = kernel(gc.seek, 0, 1);
  KER[K_STAND] = kernel(gc.stand, gc.head_pitch_deg, 1 - gc.stand.phone_down);
  KER[K_SEAT] = kernel(gc.seat, 0, 1 - gc.seat.p_task);
  KER[K_MEET] = { ...KER[K_SEAT], share: 0 };

  const inRun = new Set(config.scenario.levels_in_run);
  const levelIds = plan.levels.map((l) => l.id).filter((id) => !inRun.size || inRun.has(id));
  const roomIdx = new Map(plan.rooms.map((r, i) => [r.id, i]));
  const moverRoom = plan.rooms.map(isMoverRoom);
  // Room-graph degree (passable thresholds + link stops) for the branch trigger.
  const degree = new Map<string, number>();
  for (const d of plan.doors) if (isPassable(d)) for (const r of new Set(d.rooms)) degree.set(r, (degree.get(r) ?? 0) + 1);
  for (const v of plan.vertical_links) for (const s of v.stops) degree.set(s.room, (degree.get(s.room) ?? 0) + 1);
  // Entrance points (door midpoints, link stops) per level for the entry trigger.
  const entryPts = new Map<string, Pt[]>();
  for (const e of plan.entrances) {
    if (e.door) {
      const d = plan.doors.find((x) => x.id === e.door);
      if (d) (entryPts.get(d.level) ?? entryPts.set(d.level, []).get(d.level)!).push([(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2]);
    } else if (e.vertical_link) {
      const v = plan.vertical_links.find((x) => x.id === e.vertical_link);
      for (const s of v?.stops ?? []) (entryPts.get(s.level) ?? entryPts.set(s.level, []).get(s.level)!).push(s.point);
    }
  }
  const entryR = plan.epsilon_m + 0.5;

  // ---------- per level state ----------
  const levels = new Map<string, LevelState>();
  for (const id of levelIds) {
    const li = plan.levels.findIndex((l) => l.id === id);
    const geom = buildLevelGeom(plan, li, gc.face_chunk_m, gc.furniture_top_m, gc.ceiling_m);
    const fc = gc.floor_cell_m;
    const cols = Math.max(1, Math.ceil((geom.bx1 - geom.bx0) / fc - 1e-9)), rows = Math.max(1, Math.ceil((geom.by1 - geom.by0) / fc - 1e-9));
    const nF = geom.faces.length;
    const nU = Int32Array.from(geom.faces, (f) => Math.max(1, Math.ceil(f.len / gc.u_bin_m - 1e-9)));
    const uOff = new Int32Array(nF + 1);
    for (let i = 0; i < nF; i++) uOff[i + 1] = uOff[i] + nU[i];
    // E targets: desks, meeting-room seats, café / amenity zone cells.
    const targets: ETarget[] = [], deskOf = new Map<number, number>();
    plan.targets.forEach((t, ti) => {
      if (t.level !== id) return;
      const ri = roomIdx.get(t.room) ?? -1, tag = ri >= 0 ? plan.rooms[ri].tag : '';
      if (t.type === 'desk' || (t.type === 'seat' && tag === 'meeting')) {
        deskOf.set(ti, targets.length);
        targets.push({ x: t.point[0], y: t.point[1], room: ri, outsideOnly: tag === 'cellular' || tag === 'meeting', walkersOnly: false });
      }
    });
    for (const ri of geom.rooms) {
      const r = plan.rooms[ri];
      if (r.tag !== 'cafe-kitchen' && r.tag !== 'amenity') continue;
      const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]), zc = gc.zone_cell_m;
      const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
      for (let y = y0 + zc / 2; y < y1; y += zc) for (let x = x0 + zc / 2; x < x1; x += zc)
        if (pointInPolygon([x, y], r.polygon)) targets.push({ x, y, room: ri, outsideOnly: true, walkersOnly: true });
    }
    const tbC = 5, tbx0 = geom.gx0, tby0 = geom.gy0;
    const tnx = Math.max(1, Math.ceil((geom.gnx * geom.gc) / tbC)), tny = Math.max(1, Math.ceil((geom.gny * geom.gc) / tbC));
    const tl: number[][] = Array.from({ length: tnx * tny }, () => []);
    targets.forEach((t, k) => {
      const i = Math.min(tnx - 1, Math.max(0, Math.floor((t.x - tbx0) / tbC))), j = Math.min(tny - 1, Math.max(0, Math.floor((t.y - tby0) / tbC)));
      tl[j * tnx + i].push(k);
    });
    const tStart = new Int32Array(tnx * tny + 1);
    for (let i = 0; i < tnx * tny; i++) tStart[i + 1] = tStart[i] + tl[i].length;
    const tItems = new Int32Array(tStart[tnx * tny]);
    tl.forEach((l, i) => tItems.set(l, tStart[i]));
    const ptb = new Map<number, number[]>();
    plan.targets.forEach((t, ti) => {
      if (t.level !== id) return;
      const key = Math.floor(t.point[0]) * 100003 + Math.floor(t.point[1]);
      (ptb.get(key) ?? ptb.set(key, []).get(key)!).push(ti);
    });
    let density: DensityGrid | null = null;
    try { density = buildDensity(buildGrid(plan, id, config.run.walk_cell_m), config.run.density_cell_m); } catch { density = null; }
    levels.set(id, {
      geom, fx0: geom.bx0, fy0: geom.by0, fc, cols, rows, floor: new Float64Array(cols * rows),
      nZ, faceZ: new Float64Array(nF * nZ), faceZM: new Float64Array(nF * nZ), uOff, faceU: new Float64Array(uOff[nF] * nZ), nU,
      ceil: new Float64Array(geom.rooms.length), obst: new Float64Array(geom.obstacles.length),
      totals: new Float64Array(GAZE_KINDS.length * NB), personS: new Float64Array(GAZE_KINDS.length),
      targets, deskOf, eAcc: new Float64Array(targets.length * 4),
      tb: { x0: tbx0, y0: tby0, c: tbC, nx: tnx, ny: tny, start: tStart, items: tItems }, ptb,
      bodies: [], bodyCells: new Map(), density, dcount: density ? new Int32Array(density.nx * density.ny) : null, dtouched: [],
      chk: new Float64Array(6), cache: new Map(), last: new Map(), tick: 0, prevBodies: new Map(), moved: [],
    });
  }
  let cacheNumbers = 0;

  // ---------- seated facing (§11.1, mockup rule, A) ----------
  const seatDir = new Map<number, number>();
  const defaultHeading = (p: Pt, ri: number) => { // the loader's default (plan/loader.ts): toward the room centroid
    const c = centroid(plan.rooms[ri].polygon);
    return p[0] === c[0] && p[1] === c[1] ? 0 : (Math.atan2(c[1] - p[1], c[0] - p[0]) * 180) / Math.PI;
  };
  function seatHeading(ls: LevelState, ti: number): number {
    const v = seatDir.get(ti);
    if (v !== undefined) return v;
    const t = plan.targets[ti], ri = roomIdx.get(t.room) ?? -1;
    let h = t.heading_deg * D2R;
    const stated = !t.auto_generated && ri >= 0 && t.heading_deg !== defaultHeading(t.point, ri);
    if (!stated && ri >= 0) {
      const [x, y] = t.point, poly = plan.rooms[ri].polygon;
      // Nearest edge point of a blocking element within 1.0 m in the same room (owner 2026-10-20, elements): polygon
      // edges, then blocking segments; passable elements (a canopy, a hung screen) do not turn a seat.
      let bd = 1.0, bp: Pt | null = null;
      const consider = ([[ax, ay], [bx, by]]: [Pt, Pt]) => {
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        const s = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
        const px = ax + s * dx, py = ay + s * dy, d = Math.hypot(px - x, py - y);
        if (d < bd && d > 0.05 && pointInPolygon([px - ((px - x) * 0.05) / d, py - ((py - y) * 0.05) / d], poly)) { bd = d; bp = [px, py]; }
      };
      for (const o of ls.geom.obstacles) {
        if (!o.blocks || o.x0 > x + 1 || o.x1 < x - 1 || o.y0 > y + 1 || o.y1 < y - 1) continue;
        for (const e of edges(o.poly)) consider(e);
      }
      for (const sg of ls.geom.segs) if (sg.blocks) consider([sg.a, sg.b]);
      if (bp) h = Math.atan2(bp[1] - y, bp[0] - x);
    }
    seatDir.set(ti, h);
    return h;
  }
  function targetNear(ls: LevelState, x: number, y: number): number {
    let best = -1, bd = 0.3;
    const cx = Math.floor(x), cy = Math.floor(y);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
      for (const ti of ls.ptb.get(i * 100003 + j) ?? []) {
        const p = plan.targets[ti].point, d = Math.hypot(p[0] - x, p[1] - y);
        if (d <= bd && (best < 0 || d < bd || ti < best)) { if (d < bd) bd = d; best = ti; }
      }
    }
    return best;
  }

  // ---------- seeking (§11.1, §5 hash) ----------
  const seekers = new Map<number, SeekState>();
  const seekOf = (id: number): SeekState => {
    let s = seekers.get(id);
    if (!s) { s = { seen: false, prevState: 0, prevLift: false, px: 0, py: 0, plevel: '', entry: null, win: [], lobby: [], lastRem: 0, walkRem: false, armed: false }; seekers.set(id, s); }
    return s;
  };
  const decide = (role: string, id: number, n: number) => role === 'visitor' || (gc.seek.p_regular > 0 && seekU(seed, id, n) < gc.seek.p_regular);
  const dur = gc.seek.duration_s;
  function seekStep(s: GazeSample, t: number): boolean {
    const st = seekOf(s.id), n = Math.round(t / dt);
    if (!st.seen) {
      st.seen = true;
      for (const p of entryPts.get(s.level) ?? []) if (Math.hypot(p[0] - s.x, p[1] - s.y) <= entryR) { st.entry = { t0: t, n, walked: 0 }; break; }
    } else if (st.entry && st.plevel === s.level) st.entry.walked += Math.hypot(s.x - st.px, s.y - st.py);
    // (iii) lift (owner 2026-10-21, option d), both from samples, so none fires before its sample (§5): (a) lobby — the
    // first sample of each lift wait (state 3 with lift_wait, the previous sample lacking either, or the first sample);
    // (b) exit — the first sample after the actor leaves state 4.
    const lift = s.state === 3 && s.lift_wait === true;
    if (lift && !(st.seen && st.prevLift)) { st.win.push(t, t + dur, n); st.lobby.push(t, t + dur, n); }
    if (st.prevState === 4 && s.state !== 4) st.win.push(t, t + dur, n);
    const walking = s.state === 1 || s.state === 2;
    // Final approach: once per route goal; a new goal shows as the remaining route jumping up (> 0.5 m, A), so a wait
    // (door queue, lift) on the way does not re-arm it.
    if (walking && s.remaining_m !== undefined) {
      if (!st.walkRem || s.remaining_m > st.lastRem + 0.5) st.armed = true;
      if (st.armed && s.remaining_m <= gc.seek.final_m) { st.win.push(t, t + dur, n); st.armed = false; }
      st.lastRem = s.remaining_m; st.walkRem = true;
    }
    let seek = false;
    if (walking) {
      const e = st.entry;
      if (e && (e.walked < gc.seek.entry_m || t < e.t0 + dur - 1e-9) && decide(s.role, s.id, e.n)) seek = true;
      for (let i = 0; !seek && i < st.win.length; i += 3) if (st.win[i] <= t + 1e-9 && t < st.win[i + 1] - 1e-9 && decide(s.role, s.id, st.win[i + 2])) seek = true;
    } else if (lift) {
      // Inside a lift-lobby window the queued person seeks too (§11.1; owner 2026-10-21, option d clarification).
      for (let i = 0; !seek && i < st.lobby.length; i += 3) if (st.lobby[i] <= t + 1e-9 && t < st.lobby[i + 1] - 1e-9 && decide(s.role, s.id, st.lobby[i + 2])) seek = true;
    }
    if (st.entry && st.entry.walked >= gc.seek.entry_m && t >= st.entry.t0 + dur - 1e-9) st.entry = null;
    if (st.win.length) {
      const keep: number[] = [];
      for (let i = 0; i < st.win.length; i += 3) if (st.win[i + 1] - 1e-9 > t) keep.push(st.win[i], st.win[i + 1], st.win[i + 2]);
      st.win = keep;
    }
    if (st.lobby.length) {
      const keep: number[] = [];
      for (let i = 0; i < st.lobby.length; i += 3) if (st.lobby[i + 1] - 1e-9 > t) keep.push(st.lobby[i], st.lobby[i + 1], st.lobby[i + 2]);
      st.lobby = keep;
    }
    st.prevState = s.state; st.prevLift = lift; st.px = s.x; st.py = s.y; st.plevel = s.level;
    return seek;
  }

  // ---------- G: one ray's capture list ----------
  // Sweep state (not re-entrant; shared to avoid per-ray allocation).
  let FL = 0, FH = 1, elo = 0, ehi = 0, done = false, wkS = 0, FS: (e: number) => number = () => 0, outS: number[] = [];
  /** Seated viewer's own desk(s): local polygon elements whose footprint's nearest point is within 1.0 m; mass ending on them goes to `worksurface` only. */
  let ownS: ReadonlySet<number> | null = null;
  let gS: LevelGeom | null = null;
  const iR: number[] = [], iO: number[] = [], iH: number[] = [], iC: number[] = [], iA: number[] = [];
  const evR: number[] = [], evT: number[] = [], evI: number[] = [], ord: number[] = [], active: number[] = [];
  const push = (code: number, a: number, b: number, dF: number) => { if (dF > 0) outS.push(code, a, b, dF * wkS); };
  function low(e: number, code: number, a: number) {
    if (!(e > elo)) return;
    if (e > ehi) e = ehi;
    let v = FS(e);
    if (v > FH) v = FH;
    if (v > FL) { push(code, a, 0, v - FL); FL = v; }
    elo = e;
    if (FL >= FH) done = true;
  }
  function high(e: number, room: number) {
    if (!(e < ehi)) return;
    if (e < elo) e = elo;
    let v = FS(e);
    if (v < FL) v = FL;
    if (v < FH) { const l = room >= 0 ? gS!.roomLocal.get(room) ?? -1 : -1; push(l >= 0 ? C_CEIL : C_VOID, l, 0, FH - v); FH = v; }
    ehi = e;
    if (FL >= FH) done = true;
  }
  function floorPart(ls: LevelState, ox: number, oy: number, dx: number, dy: number, h: number, ra: number, rb: number) {
    if (elo >= 0) return;
    const rs = elo <= -90 ? 0 : h / Math.tan(-elo * D2R);
    let r0 = Math.max(ra, rs);
    if (r0 >= rb) return;
    const fc = ls.fc, fx0 = ls.fx0, fy0 = ls.fy0;
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    let ix = 0, iy = 0, rx = Infinity, ry = Infinity;
    if (dx !== 0) { const p = ox + dx * r0; ix = dx > 0 ? Math.floor((p - fx0) / fc) + 1 : Math.ceil((p - fx0) / fc) - 1; rx = (fx0 + ix * fc - ox) / dx; while (rx <= r0) { ix += sx; rx = (fx0 + ix * fc - ox) / dx; } }
    if (dy !== 0) { const p = oy + dy * r0; iy = dy > 0 ? Math.floor((p - fy0) / fc) + 1 : Math.ceil((p - fy0) / fc) - 1; ry = (fy0 + iy * fc - oy) / dy; while (ry <= r0) { iy += sy; ry = (fy0 + iy * fc - oy) / dy; } }
    let prev = -2;
    for (;;) {
      let r1 = Math.min(rx, ry, rb);
      if (r1 >= rb - 1e-9) r1 = rb;
      let cell: number;
      if (r1 - r0 < 1e-9 && prev !== -2) cell = prev; // fold a sliver into the previous cell
      else {
        const m = (r0 + r1) / 2, x = ox + dx * m, y = oy + dy * m;
        const c = Math.floor((x - fx0) / fc), r = Math.floor((y - fy0) / fc);
        cell = c < 0 || r < 0 || c >= ls.cols || r >= ls.rows ? -1 : r * ls.cols + c;
      }
      low(Math.atan2(-h, r1) * R2D, cell >= 0 ? C_FLOOR : C_VOID, cell);
      prev = cell;
      if (r1 >= rb || done) return;
      if (rx <= r1 + 1e-12) { ix += sx; rx = (fx0 + ix * fc - ox) / dx; }
      if (ry <= r1 + 1e-12) { iy += sy; ry = (fy0 + iy * fc - oy) / dy; }
      r0 = r1;
    }
  }
  function segment(ls: LevelState, ox: number, oy: number, dx: number, dy: number, h: number, ra: number, rb: number, room: number) {
    if (done || rb <= ra) return;
    let G = -1, gi = -1;
    for (let q = 0; q < active.length; q++) { const k = active[q]; if (iH[k] > G) { G = iH[k]; gi = k; } }
    if (gi < 0) floorPart(ls, ox, oy, dx, dy, h, ra, rb);
    else if (G < h) low(Math.atan2(G - h, rb) * R2D, iC[gi], iA[gi]);
    if (!done) high(Math.atan2(C - h, rb) * R2D, room);
  }
  /**
   * Element crossing c of the ray at distance r (owner 2026-10-20, elements; §11.1 "First hit"): the still-free mass
   * (FL, FH) meets the element with transmission tau (constant over the elevation piece being swept): (1 − tau) of it
   * ends there — a polygon on its obstacle record (furniture), a segment on the viewer-side face's height bins (and
   * along bin) — and tau of it passes on, keeping its elevation interval.
   */
  function crossing(ls: LevelState, ray: RayStatic, c: number, tau: number, ox: number, oy: number, dx: number, dy: number, h: number) {
    if (FH > FL && tau < 1) {
      const g = ls.geom, dep = 1 - tau, i = ray.cxI[c];
      if (ray.cxK[c] === 1) push(ownS?.has(i) ? C_WORK : C_OBST, i, 0, (FH - FL) * dep);
      else {
        const s = g.segs[i], t = ray.cxR[c], u = ray.cxU[c];
        const side = (s.b[0] - s.a[0]) * (oy - s.a[1]) - (s.b[1] - s.a[1]) * (ox - s.a[0]) >= 0 ? 0 : 1; // viewer left of a→b: side a
        const chunk = Math.min(s.n - 1, Math.max(0, Math.floor(u * s.n))), fi = s.base + side * s.n + chunk, f = g.faces[fi];
        const ub = Math.min(ls.nU[fi] - 1, Math.max(0, Math.floor((u * s.len - chunk * f.len) / gc.u_bin_m)));
        let cum = FL;
        for (let k = 1; k < nZ; k++) {
          let v = FS(Math.atan2(k * gc.z_bin_m - h, t) * R2D);
          if (v < cum) v = cum;
          if (v > FH) v = FH;
          push(C_FACE, fi, k - 1 + nZ * ub, (v - cum) * dep);
          cum = v;
        }
        push(C_FACE, fi, nZ - 1 + nZ * ub, (FH - cum) * dep);
      }
    }
    wkS *= tau;
    if (tau === 0) done = true;
  }
  /**
   * τ of crossing c for the elevation line e (degrees) — constant over a piece between the breakpoints of `sweepRay`.
   * A segment at the height where e meets its plane; a polygon prism at the height where e enters it (side, top or
   * underside); 1 when e passes it by.
   */
  function crossingTau(ls: LevelState, ray: RayStatic, c: number, e: number, h: number): number {
    const tm = Math.tan(e * D2R), i = ray.cxI[c];
    if (ray.cxK[c] === 0) return tauAt(ls.geom.segs[i].el, h + ray.cxR[c] * tm);
    const el = ls.geom.obstacles[i].el, z0 = h + ray.cxR[c] * tm, z1 = h + ray.cxR1[c] * tm;
    if (z0 >= el.bottom_m && z0 <= el.height_m) return tauAt(el, z0);
    if (z0 > el.height_m && z1 <= el.height_m) return tauAt(el, el.height_m);
    if (z0 < el.bottom_m && z1 >= el.bottom_m) return tauAt(el, el.bottom_m);
    return 1;
  }
  /**
   * One ray's capture list. With no element crossing, the single sweep over the kernel's elevation window (the pass as
   * before elements). With crossings, the window is split where a crossing's τ can change (each of its τ heights —
   * bottom, top, band ends — at its entry and exit distances), so τ is constant on each piece; consecutive pieces with
   * the same τ list are merged and each piece is swept with its crossings as distance-ordered events (D: exact, closed
   * form; mass conserved per piece).
   */
  function sweepRay(ls: LevelState, ox: number, oy: number, dx: number, dy: number, ray: RayStatic, bod: number[] | null, K: Kernel, h: number, seat: boolean, wk: number, room0: number, out: number[]) {
    const nC = ray.cxR.length;
    if (!nC) { sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, K.lo, K.hi, 0, 1, null); return; }
    const g = ls.geom, bps: number[] = [];
    for (let c = 0; c < nC; c++) {
      const el = ray.cxK[c] === 0 ? g.segs[ray.cxI[c]].el : g.obstacles[ray.cxI[c]].el;
      for (const z of tauBreaks(el))
        for (const r of ray.cxK[c] === 0 ? [ray.cxR[c]] : [ray.cxR[c], ray.cxR1[c]]) {
          const e = Math.atan2(z - h, r) * R2D;
          if (e > K.lo && e < K.hi) bps.push(e);
        }
    }
    bps.sort((a, b) => a - b);
    const cuts = [K.lo];
    for (const e of bps) if (e > cuts[cuts.length - 1]) cuts.push(e);
    cuts.push(K.hi);
    let pa = cuts[0], prev: Float64Array | null = null;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const em = (cuts[i] + cuts[i + 1]) / 2, taus = new Float64Array(nC);
      for (let c = 0; c < nC; c++) taus[c] = crossingTau(ls, ray, c, em, h);
      if (prev && !taus.every((v, c) => v === prev![c])) {
        sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, pa, cuts[i], pa === K.lo ? 0 : K.F.F(pa), K.F.F(cuts[i]), prev);
        pa = cuts[i];
      }
      prev = taus;
    }
    sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, pa, K.hi, pa === K.lo ? 0 : K.F.F(pa), 1, prev);
  }
  function sweep(ls: LevelState, ox: number, oy: number, dx: number, dy: number, ray: RayStatic, bod: number[] | null, K: Kernel, h: number, seat: boolean, wk: number, room0: number, out: number[],
    ea: number, eb: number, fa: number, fb: number, taus: Float64Array | null) {
    if (!(fb > fa)) return;
    const g = ls.geom;
    gS = g; FS = K.F.F; outS = out; wkS = wk; ownS = seat ? seatOwn : null;
    FL = fa; FH = fb; elo = ea; ehi = eb; done = false;
    // Seated look-up mass is ray-cast like every viewer's (owner 2026-10-21, seated geometric); own-desk hits → worksurface.
    // (ownS, set above, sends mass ending on the seated viewer's own desk to worksurface.)
    // Interval events: obstacles (static) and bodies.
    iR.length = 0; iO.length = 0; iH.length = 0; iC.length = 0; iA.length = 0;
    for (let k = 0; k < ray.obI.length; k++) { iR.push(ray.obIn[k]); iO.push(ray.obOut[k]); iH.push(g.obstacles[ray.obI[k]].H); iC.push(ownS?.has(ray.obI[k]) ? C_WORK : C_OBST); iA.push(ray.obI[k]); }
    if (bod) for (let k = 0; k < bod.length; k += 4) { iR.push(bod[k]); iO.push(bod[k + 1]); iH.push(bod[k + 2]); iC.push(bod[k + 3]); iA.push(0); }
    // Events: type 0 exit, 1 door, 2 entry (ties in that order), then by index; insertion sort (lists are short).
    evR.length = 0; evT.length = 0; evI.length = 0; ord.length = 0; active.length = 0;
    for (let k = 0; k < iR.length; k++) { evR.push(iR[k], iO[k]); evT.push(2, 0); evI.push(k, k); }
    for (let k = 0; k < ray.doorT.length; k++) { evR.push(ray.doorT[k]); evT.push(1); evI.push(ray.doorI[k]); }
    if (taus) for (let c = 0; c < taus.length; c++) if (taus[c] < 1) { evR.push(ray.cxR[c]); evT.push(3); evI.push(c); }
    for (let i = 0; i < evR.length; i++) {
      if (!(evR[i] < ray.R)) continue;
      let j = ord.length;
      ord.push(i);
      while (j > 0) {
        const a = ord[j - 1];
        const before = evR[a] < evR[i] || (evR[a] === evR[i] && (evT[a] < evT[i] || (evT[a] === evT[i] && evI[a] <= evI[i])));
        if (before) break;
        ord[j] = a; j--;
      }
      ord[j] = i;
    }
    let room = room0, rPrev = 0;
    for (let q = 0; q < ord.length; q++) {
      if (done) break;
      const e = ord[q], r = evR[e];
      segment(ls, ox, oy, dx, dy, h, rPrev, r, room);
      if (done) break;
      rPrev = Math.max(rPrev, r);
      const ty = evT[e], k = evI[e];
      if (ty === 0) { const p = active.indexOf(k); if (p >= 0) active.splice(p, 1); }
      else if (ty === 1) {
        const d = g.doors[k];
        if (room === d.a) room = d.b;
        else if (room === d.b) room = d.a;
        else room = roomAt(g, plan, ox + dx * (r + 0.05), oy + dy * (r + 0.05));
      } else if (ty === 3) crossing(ls, ray, k, taus![k], ox, oy, dx, dy, h);
      else { active.push(k); low(Math.atan2(iH[k] - h, r) * R2D, iC[k], iA[k]); }
    }
    if (!done) segment(ls, ox, oy, dx, dy, h, rPrev, ray.R, room);
    if (done || !(FH > FL)) return;
    if (ray.face < 0) { push(C_VOID, 0, 0, FH - FL); return; }
    const f = g.faces[ray.face], R = ray.R, F = FS;
    const hx = ox + dx * R - f.a[0], hy = oy + dy * R - f.a[1];
    const nU = ls.nU[ray.face];
    const ub = Math.min(nU - 1, Math.max(0, Math.floor((hx * (f.b[0] - f.a[0]) + hy * (f.b[1] - f.a[1])) / f.len / gc.u_bin_m)));
    let cum = FL;
    for (let k = 1; k < nZ; k++) {
      let v = F(Math.atan2(k * gc.z_bin_m - h, R) * R2D);
      if (v < cum) v = cum;
      if (v > FH) v = FH;
      push(C_FACE, ray.face, k - 1 + nZ * ub, v - cum);
      cum = v;
    }
    push(C_FACE, ray.face, nZ - 1 + nZ * ub, FH - cum);
  }

  function apply(ls: LevelState, list: number[], scale: number, kind: number, mover: boolean, acc: Float64Array) {
    const tot = ls.totals, o = kind * NB;
    for (let i = 0; i < list.length; i += 4) {
      const code = list[i], a = list[i + 1], b = list[i + 2], m = list[i + 3] * scale;
      switch (code) {
        case C_FLOOR: ls.floor[a] += m; tot[o + B.floor] += m; acc[0] += m; break;
        case C_FACE: {
          const z = b % nZ, u = (b - z) / nZ;
          ls.faceZ[a * nZ + z] += m;
          tot[o + (ls.geom.faces[a].facade ? B.facade : B.wall)] += m;
          if (mover) { ls.faceZM[a * nZ + z] += m; ls.faceU[(ls.uOff[a] + u) * nZ + z] += m; }
          break;
        }
        case C_CEIL: ls.ceil[a] += m; tot[o + B.ceiling] += m; break;
        case C_OBST: ls.obst[a] += m; tot[o + B.furniture] += m; acc[0] += m; break;
        case C_NEAR: tot[o + B.people_near] += m; acc[1] += m; break;
        case C_FAR: tot[o + B.people_far] += m; acc[1] += m; break;
        case C_VOID: tot[o + B.void] += m; break;
        case C_WORK: tot[o + B.worksurface] += m; break;
      }
    }
  }

  const sampleAcc = new Float64Array(2); // floor + furniture, people of the current sample
  const scratch: number[] = [];

  function bodiesOnRays(ls: LevelState, s: GazeSample, theta: number, K: Kernel, rc: Float64Array, rsn: Float64Array, rmax: number, rays: readonly RayStatic[]): (number[] | null)[] {
    const n = K.fanO.length, out: (number[] | null)[] = new Array(n).fill(null);
    const rb = gc.body.r_m, reach = rmax + rb, step = gc.az_step_deg, reach2 = reach * reach;
    const bodies = ls.bodies; // in sample order (deterministic)
    const cT = Math.cos(theta), sT = Math.sin(theta);
    // Cheap reject before any trig: beyond ±(cut + 14.5°) of the centre a body ≥ 1 m away meets no fan ray (asin(r / 1 m)).
    const cosLim = Math.cos(Math.min(Math.PI, (K.cut + Math.asin(Math.min(1, rb)) * R2D + 0.5) * D2R));
    for (let bi = 0; bi < bodies.length; bi++) {
      const b = bodies[bi];
      if (b.id === s.id) continue;
      const vx = b.x - s.x, vy = b.y - s.y, d2 = vx * vx + vy * vy;
      if (d2 >= reach2 || d2 <= rb * rb) continue;
      const dot = vx * cT + vy * sT;
      if (d2 >= 1 && dot < Math.sqrt(d2) * cosLim) continue;
      const d = Math.sqrt(d2);
      const half = Math.asin(rb / d) * R2D;
      const off = Math.atan2(cT * vy - sT * vx, dot) * R2D; // offset from the azimuth centre, (−180°, 180°]
      const k0 = Math.max(0, Math.ceil((off - half - K.fanO[0]) / step - 1e-9)), k1 = Math.min(n - 1, Math.floor((off + half - K.fanO[0]) / step + 1e-9));
      for (let k = k0; k <= k1; k++) {
        const dx = rc[k], dy = rsn[k];
        const proj = vx * dx + vy * dy, perp2 = d2 - proj * proj;
        if (proj <= 0 || perp2 >= rb * rb) continue;
        const q = Math.sqrt(rb * rb - perp2), rin = proj - q;
        if (!(rin > 0) || rin >= rays[k].R) continue; // beyond the ray's wall hit it changes nothing (same result, fewer re-sweeps)
        (out[k] ??= []).push(rin, proj + q, b.H, rin < gc.near_m ? C_NEAR : C_FAR);
      }
    }
    return out;
  }

  // ---------- E for one viewer ----------
  function exposure(ls: LevelState, s: GazeSample, theta: number, K: Kernel, h: number, room: number, walker: boolean, out: number[]) {
    const tb = ls.tb, R = gc.max_m, zt = gc.target_z_m;
    const i0 = Math.max(0, Math.floor((s.x - R - tb.x0) / tb.c)), i1 = Math.min(tb.nx - 1, Math.floor((s.x + R - tb.x0) / tb.c));
    const j0 = Math.max(0, Math.floor((s.y - R - tb.y0) / tb.c)), j1 = Math.min(tb.ny - 1, Math.floor((s.y + R - tb.y0) / tb.c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * tb.nx + i;
      for (let q = tb.start[c]; q < tb.start[c + 1]; q++) {
        const k = tb.items[q], t = ls.targets[k];
        if (t.walkersOnly && !walker) continue;
        if (t.outsideOnly && t.room === room) continue;
        const vx = t.x - s.x, vy = t.y - s.y, D = Math.hypot(vx, vy);
        if (D <= 0.3 || D > R) continue;
        let o = (Math.atan2(vy, vx) - theta) * R2D;
        o = ((o % 360) + 540) % 360 - 180;
        if (Math.abs(o) > gc.in_view_deg) continue;
        // Line of sight × Π τ of the elements it crosses (owner 2026-10-20, elements): in view and looked toward are each × T.
        const T = sightLine(ls.geom, s.x, s.y, h, t.x, t.y, zt);
        if (!(T > 0)) continue;
        let look = 0;
        if (K.share > 0 && Math.abs(o) <= K.cut) {
          const e = Math.atan2(zt - h, D) * R2D;
          if (e >= K.lo && e <= K.hi) look = Math.exp(-(o * o) / (2 * K.sh * K.sh)) * Math.exp(-((e - K.mu) * (e - K.mu)) / (2 * K.sv * K.sv)) * K.share;
        }
        out.push(k, T, look * T);
      }
    }
  }

  const noAcc = new Float64Array(2);
  const newEntry = (ls: LevelState, rays: RayStatic[], rmax: number, kind: number, mover: boolean, nR: number, v: { x: number; y: number; theta: number; room: number; rc: Float64Array; rsn: Float64Array }): CacheEntry => ({
    ls, kind, mover, eGroup: 0, ...v, key: '', bodLast: null, bodTick: -2, rays, lists: new Array(nR).fill(null), rmax,
    cur: new Array(nR).fill(null), curBod: new Array(nR).fill(null), pend: new Float64Array(nR), e: [], ePend: 0,
  });
  function sameBodies(a: number[] | null, b: number[] | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function flushEntry(en: CacheEntry) {
    const ls = en.ls;
    for (let k = 0; k < en.pend.length; k++) {
      if (en.pend[k] > 0 && en.cur[k]) apply(ls, en.cur[k]!, en.pend[k], en.kind, en.mover, noAcc);
      en.pend[k] = 0;
    }
    if (en.ePend > 0) {
      const e = en.e, w = en.ePend;
      for (let i = 0; i < e.length; i += 3) { const p = e[i] * 4 + en.eGroup; ls.eAcc[p] += e[i + 1] * w; ls.eAcc[p + 1] += e[i + 2] * w; }
      en.ePend = 0;
    }
  }
  /** Apply every pending accumulation (levels in run order, entries in insertion order); optionally drop the cache. */
  function flushAll(clear: boolean) {
    for (const id of levelIds) {
      const l = levels.get(id)!;
      for (const en of l.cache.values()) flushEntry(en);
      if (clear) { l.cache.clear(); l.last.clear(); }
    }
  }

  /** Seated viewer's own desk elements (§11.1, seated geometric): seen polygon elements whose footprint's nearest point is within 1.0 m. */
  let seatOwn: ReadonlySet<number> | null = null;
  function ownDesks(g: LevelGeom, x: number, y: number): Set<number> {
    const out = new Set<number>();
    g.obstacles.forEach((o, k) => {
      if (!o.seen || o.x0 > x + 1 || o.x1 < x - 1 || o.y0 > y + 1 || o.y1 < y - 1) return;
      if (pointInPolygon([x, y], o.poly)) { out.add(k); return; }
      for (const [[ax, ay], [bx, by]] of edges(o.poly)) {
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
        if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= 1.0) { out.add(k); return; }
      }
    });
    return out;
  }
  function view(ls: LevelState, s: GazeSample, seek: boolean) {
    const g = ls.geom, sample_s = gc.sample_s;
    // An unmoved stationary viewer keeps its room and seat facing (both depend on the position only).
    const prev = s.state === 3 || s.state === 6 || s.state === 7 ? ls.last.get(s.id) : undefined;
    const unmoved = !!prev && prev.x === s.x && prev.y === s.y && (s.state === 6) === (prev.kind === K_SEAT || prev.kind === K_MEET);
    const room = unmoved ? prev!.room : roomAt(g, plan, s.x, s.y);
    let kind: number, theta = s.heading_rad;
    if (s.state === 1 || s.state === 2) {
      kind = seek ? K_SEEK : K_WALK;
      if (s.lead_xy && Math.hypot(s.lead_xy[0] - s.x, s.lead_xy[1] - s.y) > 0.15) theta = Math.atan2(s.lead_xy[1] - s.y, s.lead_xy[0] - s.x);
    } else if (s.state === 6) {
      kind = room >= 0 && plan.rooms[room].tag === 'meeting' ? K_MEET : K_SEAT;
      if (unmoved) theta = prev!.theta;
      else { const ti = targetNear(ls, s.x, s.y); if (ti >= 0) theta = seatHeading(ls, ti); }
    } else kind = s.state === 3 && seek ? K_SEEK : K_STAND; // a queued person seeking at a lift (frame heading)
    const tot = ls.totals, o = kind * NB;
    ls.personS[kind] += sample_s;
    if (s.role === 'visitor' && (kind === K_WALK || kind === K_SEEK)) { ls.chk[5] += sample_s; if (kind === K_SEEK) ls.chk[4] += sample_s; }
    const K = KER[kind];
    const seated = s.state === 6, walker = s.state === 1 || s.state === 2;
    const h = seated ? eyeSeat : eyeStand;
    const eGroup = seated ? 2 : 0;
    const stationary = kind === K_STAND || kind === K_SEAT || kind === K_MEET;
    // Stationary viewers: the actor's last entry when it still matches (no string building), else the keyed cache.
    const lastE = stationary ? ls.last.get(s.id) : undefined;
    // Movers (GAZE_MOVERS; owner 2026-10-20: never staff): part of a stationary viewer's cache identity.
    const mover = isMoverRole(s.role) && (walker || ((s.state === 3 || s.state === 7) && room >= 0 && moverRoom[room]));
    const same = !!lastE && lastE.x === s.x && lastE.y === s.y && lastE.theta === theta && lastE.kind === kind && lastE.room === room && lastE.mover === mover && ls.cache.get(lastE.key) === lastE;
    const key = stationary ? (same ? lastE!.key : `${s.x},${s.y},${theta},${kind},${room},${mover ? 1 : 0}`) : '';
    let entry = same ? lastE : stationary ? ls.cache.get(key) : undefined;
    const fresh = stationary && !entry;
    sampleAcc[0] = 0; sampleAcc[1] = 0;
    if (kind === K_MEET) tot[o + B.meeting] += sample_s;
    else {
      if (kind === K_STAND) tot[o + B.phone] += sample_s * gc.stand.phone_down;
      if (kind === K_SEAT) tot[o + B.task] += sample_s * gc.seat.p_task;
      const scale = sample_s * K.share;
      seatOwn = kind === K_SEAT ? ownDesks(g, s.x, s.y) : null;
      const nR = K.fanO.length;
      let rc: Float64Array, rsn: Float64Array;
      if (entry && entry.rc.length === nR) { rc = entry.rc; rsn = entry.rsn; }
      else {
        rc = new Float64Array(nR); rsn = new Float64Array(nR);
        for (let k = 0; k < nR; k++) { const a = theta + K.fanO[k] * D2R; rc[k] = Math.cos(a); rsn[k] = Math.sin(a); }
      }
      let rays: RayStatic[], rmax = 0;
      if (entry) { rays = entry.rays; rmax = entry.rmax; }
      else {
        const inside = obstaclesAt(g, s.x, s.y);
        rays = new Array(nR);
        for (let k = 0; k < nR; k++) {
          rays[k] = castRay(g, s.x, s.y, rc[k], rsn[k], gc.max_m, inside);
          if (rays[k].R > rmax) rmax = rays[k].R;
        }
        if (fresh) entry = newEntry(ls, rays, rmax, kind, mover, nR, { x: s.x, y: s.y, theta, room, rc, rsn });
      }
      let bodies: (number[] | null)[] | null;
      const reach = rmax + gc.body.r_m, reach2 = reach * reach;
      let near = false;
      if (entry && entry.bodTick === ls.tick - 1) for (let i = 0; i < ls.moved.length && !near; i += 2) { const dx = ls.moved[i] - s.x, dy = ls.moved[i + 1] - s.y; near = dx * dx + dy * dy < reach2; }
      if (entry && entry.bodTick === ls.tick - 1 && !near) bodies = entry.bodLast; // no body near moved: the same lists
      else bodies = ls.bodies.length > 1 ? bodiesOnRays(ls, s, theta, K, rc, rsn, rmax, rays) : null;
      if (entry) { entry.bodLast = bodies; entry.bodTick = ls.tick; }
      for (let k = 0; k < nR; k++) {
        const bod = bodies ? bodies[k] : null;
        if (entry) {
          // Stationary viewer: while this ray's bodies are unchanged its capture list is unchanged; accumulate the
          // person-s and apply the list once when it changes (or at a cache clear / result()).
          if (entry.cur[k] && sameBodies(entry.curBod[k], bod)) { entry.pend[k] += scale; continue; }
          if (entry.pend[k] > 0 && entry.cur[k]) apply(ls, entry.cur[k]!, entry.pend[k], kind, mover, noAcc);
          let list = !bod ? entry.lists[k] : null;
          if (!list) {
            list = [];
            sweepRay(ls, s.x, s.y, rc[k], rsn[k], rays[k], bod, K, h, kind === K_SEAT, K.fanW[k], room, list);
            if (!bod) { entry.lists[k] = list; cacheNumbers += list.length; }
          }
          entry.cur[k] = list; entry.curBod[k] = bod; entry.pend[k] = scale;
          continue;
        }
        scratch.length = 0;
        sweepRay(ls, s.x, s.y, rc[k], rsn[k], rays[k], bod, K, h, kind === K_SEAT, K.fanW[k], room, scratch);
        apply(ls, scratch, scale, kind, mover, sampleAcc);
      }
    }
    // E: in view / looked toward (person-s), passers (1–3, 7) and seated (6) kept apart; a stationary viewer's list is
    // cached and its person-s accumulated (applied at a cache clear / result()).
    if (stationary) {
      if (fresh) {
        entry ??= newEntry(ls, [], 0, kind, false, 0, { x: s.x, y: s.y, theta, room, rc: new Float64Array(0), rsn: new Float64Array(0) });
        entry.key = key;
        entry.eGroup = eGroup;
        exposure(ls, s, theta, K, h, room, walker, entry.e);
        cacheNumbers += entry.e.length;
        if (cacheNumbers > CACHE_CAP) { flushAll(true); cacheNumbers = 0; }
        ls.cache.set(key, entry);
      }
      entry!.ePend += sample_s;
      ls.last.set(s.id, entry!);
    } else {
      scratch.length = 0;
      exposure(ls, s, theta, K, h, room, walker, scratch);
      for (let i = 0; i < scratch.length; i += 3) { const p = scratch[i] * 4 + eGroup; ls.eAcc[p] += scratch[i + 1] * sample_s; ls.eAcc[p + 1] += scratch[i + 2] * sample_s; }
    }
    // Displayed checks: walker look mass by walkway LOS at the viewer (§7 ρ rule), floor + furniture share.
    if (kind === K_WALK && ls.density && ls.dcount) {
      const d = ls.density, ix = Math.floor((s.x - d.x0) / d.cell), iy = Math.floor((s.y - d.y0) / d.cell);
      let n = 0, A = 0;
      for (let y = iy - 1; y <= iy + 1; y++) for (let x = ix - 1; x <= ix + 1; x++) {
        if (x < 0 || y < 0 || x >= d.nx || y >= d.ny) continue;
        n += ls.dcount[y * d.nx + x]; A += d.area[y * d.nx + x];
      }
      n = Math.max(0, n - 1); // self excluded (as the sim's ρ, A)
      const cls = losClass(n > 0 && A > 0 ? A / n : Infinity, config.parameters.los.walkway);
      if (cls === 'A' || cls === 'B') { ls.chk[0] += sample_s; ls.chk[1] += sampleAcc[1]; }
      else if (cls === 'E' || cls === 'F') { ls.chk[2] += sample_s; ls.chk[3] += sampleAcc[1]; }
    }
  }

  return {
    observe(t_s, samples) {
      const byLevel = new Map<string, GazeSample[]>();
      for (const s of samples) {
        const ls = levels.get(s.level);
        if (!ls) continue;
        (byLevel.get(s.level) ?? byLevel.set(s.level, []).get(s.level)!).push(s);
      }
      for (const [id, list] of byLevel) {
        const ls = levels.get(id)!;
        ls.bodies = []; ls.bodyCells = new Map();
        for (const s of list) {
          if (s.state === 1 || s.state === 2 || s.state === 3 || s.state === 7 || s.state === 6) {
            const k = ls.bodies.length, key = Math.floor(s.x / 2) * 100003 + Math.floor(s.y / 2);
            ls.bodies.push({ x: s.x, y: s.y, H: s.state === 6 ? gc.body.h_seat_m : gc.body.h_stand_m, id: s.id });
            (ls.bodyCells.get(key) ?? ls.bodyCells.set(key, []).get(key)!).push(k);
          }
          if (ls.density && ls.dcount && s.state !== 4 && s.state !== 5 && s.state !== 8) {
            const d = ls.density, ix = Math.floor((s.x - d.x0) / d.cell), iy = Math.floor((s.y - d.y0) / d.cell);
            if (ix >= 0 && iy >= 0 && ix < d.nx && iy < d.ny) { ls.dcount[iy * d.nx + ix]++; ls.dtouched.push(iy * d.nx + ix); }
          }
        }
        // Bodies that moved, appeared or left since this level's last tick (their old and new positions).
        ls.tick++; ls.moved.length = 0;
        const now = new Map<number, Body>();
        for (const b of ls.bodies) {
          now.set(b.id, b);
          const p = ls.prevBodies.get(b.id);
          if (!p || p.x !== b.x || p.y !== b.y || p.H !== b.H) { ls.moved.push(b.x, b.y); if (p) ls.moved.push(p.x, p.y); }
        }
        for (const [id, p] of ls.prevBodies) if (!now.has(id)) ls.moved.push(p.x, p.y);
        ls.prevBodies = now;
        for (const s of list) {
          const seek = seekStep(s, t_s);
          if (s.state === 1 || s.state === 2 || s.state === 3 || s.state === 6 || s.state === 7) view(ls, s, seek);
        }
        if (ls.dcount) { for (const c of ls.dtouched) ls.dcount[c] = 0; ls.dtouched.length = 0; }
        ls.bodies = []; ls.bodyCells = new Map();
      }
    },
    event(rec) {
      if (rec.kind === 'door_crossing') {
        const d = plan.doors.find((x) => x.id === rec.door);
        if (!d) return;
        const into = rec.dir === 'ab' ? d.rooms[1] : d.rooms[0];
        if (into === 'outside' || (degree.get(into) ?? 0) < gc.seek.branch_degree) return;
        seekOf(rec.actor).win.push(rec.t, rec.t + dur, Math.round(rec.t / dt));
      }
      // Elevator `queue` records fire no trigger (§11.1 (iii); owner 2026-10-21): the lift-lobby trigger is sample-based.
    },
    result() {
      flushAll(false);
      const out: GazeOutput = {
        gaze_version: '1.0',
        run: { plan_hash: hashOf(plan), config_hash: configHash(config), seed: config.run.seed, build_hash: env.build_hash ?? 'dev' },
        gaze_hash: hashOf(gc), sample_s: gc.sample_s, levels: [],
      };
      for (const id of levelIds) out.levels.push(levelResult(levels.get(id)!, id));
      return out;
    },
  };

  function levelResult(ls: LevelState, id: string): GazeLevel {
    const g = ls.geom;
    const person_s = Object.fromEntries(GAZE_KINDS.map((k, i) => [k, ls.personS[i]])) as Record<GazeKind, number>;
    const sumP = ls.personS.reduce((a, b) => a + b, 0);
    const totals = Object.fromEntries(GAZE_KINDS.map((k, i) => [k, Object.fromEntries(GAZE_BUCKETS.map((b, j) => [b, ls.totals[i * NB + j]]))])) as GazeG['totals'];
    const faces: GazeFace[] = g.faces.map((f, i) => {
      const zm = ls.faceZM.slice(i * nZ, (i + 1) * nZ);
      return {
        id: f.id, room: f.roomId, a: f.a, b: f.b, len: f.len, facade: f.facade,
        z_bins: ls.faceZ.slice(i * nZ, (i + 1) * nZ), z_bins_movers: zm,
        n_u: ls.nU[i], u_bins: ls.faceU.slice(ls.uOff[i] * nZ, ls.uOff[i + 1] * nZ), peak_band: gazePeakBand(zm, gc.z_bin_m),
      };
    });
    const signage = gazeSignage(faces, gc.ceiling_m, 5, (f) => gazeFaceArea(plan, f, gc.ceiling_m, gc.furniture_top_m));
    const ceiling: Record<string, number> = {};
    g.rooms.forEach((ri, k) => { ceiling[plan.rooms[ri].id] = ls.ceil[k]; });
    const obstacles: Record<string, number> = {};
    g.obstacles.forEach((o, k) => { obstacles[o.id] = ls.obst[k]; });
    // E.
    const pair = (k: number, grp: number): ExposurePair => ({ in_view: ls.eAcc[k * 4 + grp], looked_toward: ls.eAcc[k * 4 + grp + 1] });
    const desks: Record<string, ExposureEntry> = {};
    const roomsE: GazeE['rooms'] = {};
    for (const [ti, k] of ls.deskOf) {
      const t = plan.targets[ti], e = { passers: pair(k, 0), seated: pair(k, 2) };
      if (t.type === 'desk') desks[t.id] = e;
      const ri = roomIdx.get(t.room) ?? -1, tag = ri >= 0 ? plan.rooms[ri].tag : '';
      if ((tag === 'cellular' && t.type === 'desk') || (tag === 'meeting' && t.type === 'seat')) {
        const r = (roomsE[t.room] ??= { tag: tag as 'cellular' | 'meeting', n: 0, passers: { in_view: 0, looked_toward: 0 }, seated: { in_view: 0, looked_toward: 0 } });
        r.n++; r.passers.in_view += e.passers.in_view; r.passers.looked_toward += e.passers.looked_toward; r.seated.in_view += e.seated.in_view; r.seated.looked_toward += e.seated.looked_toward;
      }
    }
    for (const r of Object.values(roomsE)) { r.passers.in_view /= r.n; r.passers.looked_toward /= r.n; r.seated.in_view /= r.n; r.seated.looked_toward /= r.n; }
    const zones: GazeE['zones'] = [];
    ls.targets.forEach((t, k) => { if (t.walkersOnly) zones.push({ room: plan.rooms[t.room].id, x: t.x, y: t.y, in_view: ls.eAcc[k * 4], looked_toward: ls.eAcc[k * 4 + 1] }); });
    const walkMass = ls.personS[K_WALK];
    const tw = (b: number) => ls.totals[K_WALK * NB + b];
    const chk = (num: number, den: number, band: [number, number]): GazeCheck => ({ value: den > 0 ? num / den : null, person_s: den, band });
    return {
      id, person_s, per_100_person_h: sumP > 0 ? 360000 / sumP : 0,
      G: {
        floor: { x0: ls.fx0, y0: ls.fy0, cell_m: ls.fc, cols: ls.cols, rows: ls.rows, look_s: ls.floor.slice() },
        z_bin_m: gc.z_bin_m, n_z: nZ, u_bin_m: gc.u_bin_m, faces, ceiling, obstacles, totals, signage,
      },
      E: { target_z_m: gc.target_z_m, desks, rooms: roomsE, zones },
      checks: {
        people_share_los_ab: chk(ls.chk[1], ls.chk[0], [0.15, 0.25]),
        people_share_los_ef: chk(ls.chk[3], ls.chk[2], [0.5, 0.6]),
        floor_furniture_share: chk(tw(B.floor) + tw(B.furniture), walkMass, [0.35, 0.5]),
        visitor_seek_share: chk(ls.chk[4], ls.chk[5], [0.01, 0.05]),
      },
    };
  }
}

/** Shortest run of contiguous bins holding ≥ 50 % of the mass (ties: lowest) as [z0, z1] m; null with no mass (§11.1). */
export function gazePeakBand(z: Float64Array, zBin: number): [number, number] | null {
  const total = z.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  for (let len = 1; len <= z.length; len++) {
    let s = 0;
    for (let i = 0; i < len; i++) s += z[i];
    for (let i = 0; ; i++) {
      if (s >= 0.5 * total) return [i * zBin, (i + len) * zBin];
      if (i + len >= z.length) break;
      s += z[i + len] - z[i];
    }
  }
  return [0, z.length * zBin];
}

/**
 * §11.1 signage ranking: non-facade faces ≥ 0.5 m long by mover look-s per m² (ties: face id), the top `n`. A face's
 * area is length × ceiling_m, or `areaOf(face)` (a segment element's face spans [bottom_m, min(height_m, ceiling_m)]).
 */
export function gazeSignage(faces: readonly Pick<GazeFace, 'id' | 'facade' | 'len' | 'z_bins_movers' | 'peak_band'>[], ceiling_m: number, n = 5,
  areaOf: (f: Pick<GazeFace, 'id' | 'len'>) => number = (f) => f.len * ceiling_m): GazeG['signage'] {
  return faces
    .filter((f) => !f.facade && f.len >= 0.5)
    .map((f) => ({ face: f.id, look_s_per_m2: f.z_bins_movers.reduce((a, b) => a + b, 0) / areaOf(f), peak_band: f.peak_band }))
    .filter((x) => x.look_s_per_m2 > 0)
    .sort((a, b) => b.look_s_per_m2 - a.look_s_per_m2 || (a.face < b.face ? -1 : a.face > b.face ? 1 : 0))
    .slice(0, n);
}

/** Element id of a segment-element face id `el:{id}:{a|b}:{chunk}` (§11.1 "Faces"); null for a room wall face. */
export function gazeFaceElement(faceId: string): string | null {
  const m = /^el:(.*):[ab]:\d+$/.exec(faceId);
  return m ? m[1] : null;
}
/**
 * Height span [z0, z1] of a face: [0, ceiling_m] for a room wall, [bottom_m, min(height_m, ceiling_m)] for an element
 * face. Element faces keep the wall's absolute height bins (bin b = [b·z_bin_m, (b + 1)·z_bin_m]); bins outside the
 * span hold 0 (A).
 */
export function gazeFaceSpan(plan: Plan, faceId: string, ceiling_m: number, furnitureTop = 0.75): [number, number] {
  const th = /^th:(.*):[ab]:\d+$/.exec(faceId), td = th ? plan.doors.find((x) => x.id === th[1]) : undefined;
  const id = gazeFaceElement(faceId), o = td ? thresholdElement(td, ceiling_m) ?? undefined : id === null ? undefined : plan.obstacles.find((x) => x.id === id);
  if (!o) return [0, ceiling_m];
  const e = resolveElement(o, furnitureTop);
  return [Math.min(e.bottom_m, ceiling_m), Math.min(e.height_m, ceiling_m)];
}
/** Face area [m²] behind look-s per m²: length × height span (§11.1). */
export function gazeFaceArea(plan: Plan, f: Pick<GazeFace, 'id' | 'len'>, ceiling_m: number, furnitureTop = 0.75): number {
  const [z0, z1] = gazeFaceSpan(plan, f.id, ceiling_m, furnitureTop);
  return f.len * Math.max(1e-9, z1 - z0);
}

/** The typed-array buffers of a gaze output, for a transfer list (§3 `gaze` message: buffers transferred). */
export function gazeBuffers(out: GazeOutput): ArrayBuffer[] {
  const bufs = new Set<ArrayBuffer>();
  const add = (a: Float64Array) => { if (a.buffer instanceof ArrayBuffer) bufs.add(a.buffer); };
  for (const l of out.levels) { add(l.G.floor.look_s); for (const f of l.G.faces) { add(f.z_bins); add(f.z_bins_movers); add(f.u_bins); } }
  return [...bufs];
}

// ---------- canonical bytes ----------

/** Canonical bytes of a gaze output (§6): fixed field order, records by sorted key, numbers as Float64 little-endian. */
export function encodeGaze(out: GazeOutput): Uint8Array {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const enc = new TextEncoder();
  const num = (x: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x, true); chunks.push(b); size += 8; };
  const str = (s: string) => { const b = enc.encode(s); num(b.length); chunks.push(b); size += b.length; };
  const arr = (a: ArrayLike<number>) => { num(a.length); const b = new Uint8Array(a.length * 8), v = new DataView(b.buffer); for (let i = 0; i < a.length; i++) v.setFloat64(i * 8, a[i], true); chunks.push(b); size += b.length; };
  const keys = (r: object) => Object.keys(r).sort();
  const pair = (p: ExposurePair) => { num(p.in_view); num(p.looked_toward); };
  const check = (c: GazeCheck) => { num(c.value ?? NaN); num(c.person_s); num(c.band[0]); num(c.band[1]); };
  str(out.gaze_version); str(out.run.plan_hash); str(out.run.config_hash); num(out.run.seed); str(out.run.build_hash);
  str(out.gaze_hash); num(out.sample_s); num(out.levels.length);
  for (const l of out.levels) {
    str(l.id);
    for (const k of GAZE_KINDS) num(l.person_s[k]);
    num(l.per_100_person_h);
    const G = l.G;
    num(G.floor.x0); num(G.floor.y0); num(G.floor.cell_m); num(G.floor.cols); num(G.floor.rows); arr(G.floor.look_s);
    num(G.z_bin_m); num(G.n_z); num(G.u_bin_m);
    num(G.faces.length);
    for (const f of G.faces) {
      str(f.id); str(f.room); num(f.a[0]); num(f.a[1]); num(f.b[0]); num(f.b[1]); num(f.len); num(f.facade ? 1 : 0);
      arr(f.z_bins); arr(f.z_bins_movers); num(f.n_u); arr(f.u_bins); arr(f.peak_band ?? []);
    }
    const ck = keys(G.ceiling); num(ck.length); for (const k of ck) { str(k); num(G.ceiling[k]); }
    const ok = keys(G.obstacles); num(ok.length); for (const k of ok) { str(k); num(G.obstacles[k]); }
    for (const k of GAZE_KINDS) for (const b of GAZE_BUCKETS) num(G.totals[k][b]);
    num(G.signage.length); for (const s of G.signage) { str(s.face); num(s.look_s_per_m2); arr(s.peak_band ?? []); }
    const E = l.E;
    num(E.target_z_m);
    const dk = keys(E.desks); num(dk.length); for (const k of dk) { str(k); pair(E.desks[k].passers); pair(E.desks[k].seated); }
    const rk = keys(E.rooms); num(rk.length); for (const k of rk) { const r = E.rooms[k]; str(k); str(r.tag); num(r.n); pair(r.passers); pair(r.seated); }
    num(E.zones.length); for (const z of E.zones) { str(z.room); num(z.x); num(z.y); num(z.in_view); num(z.looked_toward); }
    check(l.checks.people_share_los_ab); check(l.checks.people_share_los_ef); check(l.checks.floor_furniture_share); check(l.checks.visitor_seek_share);
  }
  const res = new Uint8Array(size);
  let p = 0;
  for (const c of chunks) { res.set(c, p); p += c.length; }
  return res;
}
