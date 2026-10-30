// Residential activities at generation (spec §9 "Residential activities", §5 "Residential draws", §2.3 `residential`;
// owner 2026-10-22, D1–D10, step 3, D6: trips outside the unit only). Every residential trip, visitor and courier is
// drawn here, before the run, from hashed sub-streams s(seed ⊕ hash("res:" + id)) — one per activity and population —
// with units in plan order. The legacy `generator` / `arrivals` draws are untouched; no stream and no keyframed state are
// added. Generation rule (D), for each unit u and activity a:
//   1. K ~ Poisson(r_a × W_a), W_a = the profile share inside the run window;
//   2. K times from the profile restricted to the window (uniform within the hour);
//   3. the executor: a resident of u home at t for the trip's span, chosen uniformly (A: "home at t" read as home for the
//      span from t, so a placed trip fits its home interval, §9);
//   4. nobody: chain the trip if the activity has a chaining rule, else move it to the nearest instant (ties: the earlier) at
//      which a resident of u is home and the span fits; nothing fits → dropped, `W_TRIP_DROPPED {activity, unit}`;
//   5. visitors and couriers are new actors (ids after every legacy actor); a visitor's time lies inside a host-home interval.
// Trips join the resident's agenda as goals carrying `activity` (§9); a residential plan's planned `events` stay [].
import type { Goal, ResidentialActivity, RunConfig, ScriptedActor } from '../config';
import { centroid, type Pt } from '../geom';
import { PROGRAMME_TAGS, type Door, type Plan, type ProgrammeTag, type Room } from '../plan/schema';
import { isPassable } from '../plan/thresholds';
import { programmeZones } from '../plan/zones';
import { LIBRARY } from '../programmes/library';
import { residentialActivities } from '../programmes/views';
import { splitmix32, Xoshiro128 } from '../rng';

const ACTS = residentialActivities(LIBRARY);
/** §9 destination tag of an activity (null for a host unit or a unit door: those goals name their place). */
export function destinationTag(id: string): ProgrammeTag | null {
  const a = ACTS.find((x) => x.id === id);
  return a && a.kind !== 'visitor' && (PROGRAMME_TAGS as readonly string[]).includes(a.to) ? (a.to as ProgrammeTag) : null;
}
const chainOf = (id: string) => ACTS.find((x) => x.id === id)?.chain;

/** FNV-1a 32-bit of a string (the "hash" of §5 residential sub-streams, A). */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** The §5 residential sub-stream of an id: xoshiro128** seeded by splitmix32 of s(seed ⊕ hash("res:" + id)). */
export function residentialStream(seed: number, id: string): Xoshiro128 {
  const s = splitmix32((seed ^ fnv1a('res:' + id)) >>> 0)();
  const sm = splitmix32(s);
  return new Xoshiro128(sm(), sm(), sm(), sm());
}

function poisson(rng: Xoshiro128, lambda: number): number {
  if (!(lambda > 0)) return 0;
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rng.float(); } while (p > L && k < 10_000);
  return k - 1;
}

export interface ResidentialReport { drawn: Record<string, number> }
/** Walking and lift time kept free before a home stretch ends (A, coding agent): a placed trip's dwell ends in the stretch. */
export const MARGIN_S = 300;

type Iv = [number, number];
interface Resident { id: number; a: ScriptedActor; home: Iv[]; busy: Iv[] }

/** Window share of an hour profile and a sampler over it (clock hours h0..h1, uniform within the hour). */
function profileWindow(prof: number[] | undefined, h0: number, h1: number) {
  const parts: { h: number; a: number; b: number; w: number }[] = [];
  let tot = 0, win = 0;
  if (prof) {
    for (const v of prof) tot += v;
    for (let h = Math.floor(h0); h < Math.ceil(h1); h++) {
      const a = Math.max(h, h0), b = Math.min(h + 1, h1), w = (prof[((h % 24) + 24) % 24] ?? 0) * (b - a);
      if (w > 0) { parts.push({ h, a, b, w }); win += w; }
    }
  }
  return {
    W: tot > 0 ? win / tot : 0,
    /** Clock hour (fractional) of one draw. */
    sample(rng: Xoshiro128): number {
      let u = rng.float() * win;
      for (const p of parts) { if (u < p.w) return p.a + (u / p.w) * (p.b - p.a); u -= p.w; }
      const p = parts[parts.length - 1];
      return p.b;
    },
  };
}

/**
 * Free home stretches of a resident inside the window (home intervals minus placed trips). The third value is true when the
 * stretch ends at a placed trip (a hard end: a trip placed in it must end before it, A).
 */
function freeStretches(r: Resident): [number, number, boolean][] {
  let out: [number, number, boolean][] = r.home.map(([s, e]) => [s, e, false]);
  for (const [b0, b1] of r.busy) out = out.flatMap(([s, e, h]): [number, number, boolean][] => (b1 <= s || b0 >= e ? [[s, e, h]] : [...(b0 > s ? [[s, b0, true] as [number, number, boolean]] : []), ...(b1 < e ? [[b1, e, h] as [number, number, boolean]] : [])]));
  return out.filter(([s, e]) => e > s);
}

/** Home intervals [start, end) of a legacy anchor actor in sim seconds, clipped to the window (activity goals skipped). */
function homeIntervals(a: ScriptedActor, windowLen: number): Iv[] {
  const out: Iv[] = [];
  if (!a.agenda.length || a.arrive_s >= windowLen) return out;
  let start = a.arrive_s, until = Infinity;
  for (const g of a.agenda) {
    if (g.activity !== undefined) continue;
    if (g.exit) { out.push([start, until]); start = g.until_s ?? Infinity; until = Infinity; continue; }
    until = g.until_s ?? Infinity;
  }
  out.push([start, until]);
  return out.map(([s, e]): Iv => [Math.max(0, s), Math.min(windowLen, e)]).filter(([s, e]) => e > s);
}

/** Split the home goal holding t: home until t, the trip goals, home again until its old end. */
function insertAt(a: ScriptedActor, t: number, goals: Goal[]): boolean {
  let start = a.arrive_s;
  for (let i = 0; i < a.agenda.length; i++) {
    const g = a.agenda[i];
    if (g.exit) { start = g.until_s ?? Infinity; continue; }
    if (g.activity !== undefined) continue;
    const end = g.until_s ?? Infinity;
    if (t >= start && t < end) {
      const rest: Goal = { ...g };
      a.agenda.splice(i, 1, { ...g, until_s: t }, ...goals, rest);
      return true;
    }
    start = end;
  }
  return false;
}
/** Insert trip goals right after the exit goal returning at `ret` (a stop on the way in). */
function insertAfterReturn(a: ScriptedActor, ret: number, goals: Goal[]): boolean {
  const i = a.agenda.findIndex((g) => g.exit && g.until_s === ret);
  if (i < 0) return false;
  a.agenda.splice(i + 1, 0, ...goals);
  return true;
}
/**
 * Departures and returns of a resident strictly inside the window (0 < t < windowLen), in agenda order, each with the agenda
 * index where a stop is inserted (§9 bike: "chained to a departure or return"):
 * - a first arrival at arrive_s > 0 is a return (a stop on the way in, before the first goal);
 * - an `exit` goal is a departure at the end of the home goal before it (trip goals skipped; the stop goes right before the
 *   `exit`) and a return at its `until_s` (the stop goes right after it);
 * - the last home goal's `until_s` of an actor with `depart` is its final departure (the stop is appended).
 */
function homeTrips(a: ScriptedActor, windowLen: number): { t: number; at: number }[] {
  const out: { t: number; at: number }[] = [];
  const inside = (t: number | undefined): t is number => t !== undefined && t > 0 && t < windowLen;
  if (!a.agenda.length || a.arrive_s >= windowLen) return out;
  if (inside(a.arrive_s)) out.push({ t: a.arrive_s, at: 0 });
  let homeUntil: number | undefined;
  a.agenda.forEach((g, i) => {
    if (g.activity !== undefined) return;
    if (g.exit) {
      if (inside(homeUntil)) out.push({ t: homeUntil, at: i });
      if (inside(g.until_s)) out.push({ t: g.until_s, at: i + 1 });
      homeUntil = undefined;
      return;
    }
    homeUntil = g.until_s;
  });
  if (a.depart && inside(homeUntil)) out.push({ t: homeUntil, at: a.agenda.length });
  return out;
}

/** The point 0.6 m outside a unit's entry door, on the non-unit side (§9 food courier), or null. */
function outsideDoor(plan: Plan, u: Room, offset: number): { level: string; point: Pt } | null {
  const units = new Set(plan.rooms.filter((r) => r.tag === 'unit').map((r) => r.id));
  const d: Door | undefined = plan.doors.find((x) => isPassable(x) && x.rooms.includes(u.id) && x.rooms.some((r) => r !== u.id && r !== 'outside' && !units.has(r)));
  if (!d) return null;
  const [[x1, y1], [x2, y2]] = d.segment, L = Math.hypot(x2 - x1, y2 - y1), m: Pt = [(x1 + x2) / 2, (y1 + y2) / 2];
  const other = plan.rooms.find((r) => r.id === d.rooms.find((x) => x !== u.id))!;
  const c = centroid(other.polygon);
  const n: Pt = [-(y2 - y1) / L, (x2 - x1) / L];
  const s = (c[0] - m[0]) * n[0] + (c[1] - m[1]) * n[1] >= 0 ? 1 : -1;
  // The non-unit side: toward the other room (A: its centroid side of the door line).
  return { level: d.level, point: [m[0] + s * offset * n[0], m[1] + s * offset * n[1]] };
}

/**
 * Residential trips, visitors and couriers (§9). Mutates the legacy actors' agendas (trip goals) and returns the new
 * actors (visitors, couriers) to append after every legacy actor, plus the generation report.
 */
export function generateResidential(plan: Plan, config: RunConfig, legacy: ScriptedActor[], unitRooms: Room[], windowLen: number, warnings: string[]): { actors: ScriptedActor[]; report: ResidentialReport } {
  const rc = config.residential!, report: ResidentialReport = { drawn: {} }, out: ScriptedActor[] = [];
  const startClock = config.scenario.window.start_s, h0 = startClock / 3600, h1 = (startClock + windowLen) / 3600;
  const weekend = config.scenario.day_type !== 'weekday';
  const residents = new Map<string, Resident[]>();
  legacy.forEach((a, id) => {
    if (!a.anchor || !unitRooms.some((u) => u.id === a.anchor)) return;
    const list = residents.get(a.anchor) ?? residents.set(a.anchor, []).get(a.anchor)!;
    list.push({ id, a, home: homeIntervals(a, windowLen), busy: [] });
  });
  const hasDest = (tag: ProgrammeTag) => plan.rooms.some((r) => r.tag === tag) || programmeZones(plan, tag).length > 0;
  const street = plan.entrances.find((e) => e.kind === 'street') ?? plan.entrances[0];
  const lane = plan.entrances.find((e) => e.kind === 'loading') ?? street;
  const pickups = new Map<number, number[]>(); // resident id → parcel-pickup times (mail-check merge)
  const drop = (id: string, unit: string) => warnings.push(`W_TRIP_DROPPED {activity: ${id}, unit: ${unit}}: no resident home for the trip's span`);

  /**
   * The start in a home stretch [s, e) nearest t for a span: the stretch fits when e - s >= span (the §9 rule); the start
   * also keeps `margin` before the stretch end when the stretch allows it, so the dwell ends inside the interval after the
   * walk there (A: MARGIN_S of walking and lift time). null = the span does not fit.
   */
  const fitIn = (s: number, e: number, t: number, span: number, margin: number, hard = false): number | null => {
    if (e - s < span + (hard ? margin : 0)) return null;
    const hi = e - span - (e - s >= span + margin ? margin : 0);
    return Math.min(Math.max(t, s), hi);
  };
  /** Nearest instant (ties: the earlier) at which a resident of the unit is home with the span free; null = none. */
  const nearest = (rs: Resident[], t: number, span: number, free: boolean, margin: number): { r: Resident; t: number } | null => {
    let best: { r: Resident; t: number } | null = null;
    for (const r of rs) for (const [s, e, hard] of free ? freeStretches(r) : r.home.map(([a, b]) => [a, b, false] as const)) {
      const tt = fitIn(s, e, t, span, margin, hard);
      if (tt === null) continue;
      if (!best || Math.abs(tt - t) < Math.abs(best.t - t) || (Math.abs(tt - t) === Math.abs(best.t - t) && tt < best.t)) best = { r, t: tt };
    }
    return best;
  };
  const homeFor = (rs: Resident[], t: number, span: number, margin: number) => rs.filter((r) => freeStretches(r).some(([s, e, hard]) => fitIn(s, e, t, span, margin, hard) === t));

  const groups: ['activities' | 'visitors' | 'couriers', Record<string, ResidentialActivity>][] = [['activities', rc.activities], ['visitors', rc.visitors], ['couriers', rc.couriers]];
  for (const [group, recs] of groups) for (const [id, rec] of Object.entries(recs ?? {})) {
    report.drawn[id] = 0;
    const r_a = rec.per_unit_day;
    if (!(r_a > 0)) continue;
    const tag = destinationTag(id);
    if (tag && !hasDest(tag)) { warnings.push(`W_NO_DESTINATION {activity: ${id}}: the plan has no ${tag} space`); continue; }
    const rng = residentialStream(config.run.seed, id);
    const prof = rec.profile ? profileWindow(weekend ? rec.profile.weekend : rec.profile.weekday, h0, h1) : null;
    // Bike (no hour profile, §9): chained to a departure or return; W = the window's share of the day (A).
    const W = prof ? prof.W : Math.max(0, Math.min(1, (h1 - h0) / 24));
    const dwell = rec.dwell_s;
    const laundry = id === 'laundry';
    const washer = Number(rec.washer_s ?? 0), dryer = Number(rec.dryer_s ?? 0), lead = Number(rec.lead_s ?? 0), visits = Number(rec.visits ?? 1);
    const span = laundry ? visits * dwell + washer + dryer : dwell;
    for (const u of unitRooms) {
      const rs = residents.get(u.id) ?? [];
      const K = poisson(rng, r_a * W);
      report.drawn[id] += K;
      for (let k = 0; k < K; k++) {
        if (group === 'activities' && chainOf(id) === 'departure-or-return') {
          // Bike: one of the unit residents' departures or returns inside the window, chosen uniformly.
          // Residents in id order, each one's trips in agenda order; recomputed per draw (earlier stops shift the indices).
          const evs: { r: Resident; t: number; at: number }[] = [];
          for (const r of rs) for (const e of homeTrips(r.a, windowLen)) evs.push({ r, ...e });
          if (!evs.length) { warnings.push(`W_TRIP_DROPPED {activity: ${id}, unit: ${u.id}}: no departure or return of the unit's residents inside the window`); continue; }
          const e = evs[Math.floor(rng.float() * evs.length)];
          e.r.a.agenda.splice(e.at, 0, { activity: id, dwell_s: dwell });
          e.r.busy.push([e.t, e.t + dwell]);
          continue;
        }
        const t0 = (prof ? prof.sample(rng) : h0) * 3600 - startClock;
        if (group === 'couriers') {
          // Couriers need nobody home (food couriers wait outside the door; parcel couriers go to the parcel room).
          if (id === 'food-courier') {
            const at = outsideDoor(plan, u, Number(rec.door_offset_m ?? 0.6));
            if (!at) { drop(id, u.id); continue; }
            out.push({ role: 'visitor', population: id, activity: id, arrive_s: t0, entrance: street.id, access: 'public', depart: true, impaired: false,
              agenda: [{ level: at.level, point: at.point, dwell_s: dwell, posture: 'standing', activity: id }] });
          } else {
            out.push({ role: 'visitor', population: id, activity: id, arrive_s: t0, entrance: lane.id, access: 'public', depart: true, impaired: false,
              agenda: [{ activity: id, dwell_s: dwell, posture: 'standing' }] });
          }
          continue;
        }
        if (group === 'visitors') {
          // A visitor's stay lies inside a host-home interval (§9 step 5), by the same rule.
          const host = rs.some((r) => r.home.some(([s, e]) => fitIn(s, e, t0, span, MARGIN_S) === t0)) ? { t: t0 } : nearest(rs, t0, span, false, MARGIN_S);
          if (!host) { drop(id, u.id); continue; }
          const tgt = plan.targets.find((t) => t.room === u.id);
          const place: Goal = tgt ? { target: tgt.id } : { level: u.level, point: centroid(u.polygon) };
          out.push({ role: 'visitor', population: id, activity: id, arrive_s: host.t, entrance: street.id, access: 'public', depart: true, impaired: false, invited: [u.id],
            agenda: [{ ...place, dwell_s: dwell, posture: 'sitting', activity: id }] });
          continue;
        }
        // A resident's trip.
        const margin = MARGIN_S + (laundry ? lead : 0);
        let who = homeFor(rs, t0, span, margin), t = t0, r: Resident | undefined;
        if (who.length) r = who[Math.floor(rng.float() * who.length)];
        else if (chainOf(id) === 'next-return') {
          // Parcel pickup with nobody home: a stop on the way in at the next return (chained), else the nearest fit.
          let best: { r: Resident; t: number } | null = null;
          for (const x of rs) for (const g of x.a.agenda) if (g.exit && g.until_s !== undefined && g.until_s > t0 && g.until_s < windowLen && (!best || g.until_s < best.t)) best = { r: x, t: g.until_s };
          if (best && !best.r.busy.some(([b0, b1]) => best!.t < b1 && best!.t + span > b0) && insertAfterReturn(best.r.a, best.t, [{ activity: id, dwell_s: dwell }])) {
            best.r.busy.push([best.t, best.t + span]);
            (pickups.get(best.r.id) ?? pickups.set(best.r.id, []).get(best.r.id)!).push(best.t);
            continue;
          }
        }
        if (!r) { const n = nearest(rs, t0, span, true, margin); if (n) { r = n.r; t = n.t; } }
        if (!r) { drop(id, u.id); continue; }
        if (id === 'mail-check' && (pickups.get(r.id) ?? []).some((p) => Math.abs(p - t) <= Number(rec.merge_s ?? 3600))) continue; // merged with a pickup (one goal, one dwell, A)
        const goals: Goal[] = laundry ? laundryGoals(r.a, t, dwell, washer, dryer, lead, visits, id) : [{ activity: id, dwell_s: dwell }];
        if (!insertSession(r.a, t, goals)) { drop(id, u.id); continue; }
        r.busy.push([t, t + span + (laundry ? lead : 0)]);
        if (id === 'parcel-pickup') (pickups.get(r.id) ?? pickups.set(r.id, []).get(r.id)!).push(t);
      }
    }
  }
  return { actors: out, report };
}

/**
 * Laundry session (§9 return trip): load at s1 → home → move at s2 = s1 + dwell + washer → home → collect at s3 = s2 + dwell
 * + dryer → home. Each visit is scheduled (`at_s`); the resident leaves home `lead_s` before it (A) and an early arrival
 * waits at the machines. Returned as the visits with the home goals between them (inserted after the home goal ending at t).
 */
function laundryGoals(a: ScriptedActor, t: number, dwell: number, washer: number, dryer: number, lead: number, visits: number, id: string): Goal[] {
  const home = a.agenda.find((g) => g.target !== undefined && !g.exit && g.activity === undefined);
  const gaps = [washer, dryer];
  const out: Goal[] = [];
  let at = t + lead;
  for (let v = 0; v < visits; v++) {
    out.push({ activity: id, dwell_s: dwell, at_s: at });
    if (v + 1 < visits) {
      const next = at + dwell + (gaps[v] ?? 0);
      out.push({ ...(home ? { target: home.target } : {}), until_s: next - lead });
      at = next;
    }
  }
  return out;
}

/** Insert a resident trip (one goal or a laundry session) into the home goal holding t. */
function insertSession(a: ScriptedActor, t: number, goals: Goal[]): boolean {
  return insertAt(a, t, goals);
}
