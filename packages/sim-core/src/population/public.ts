// Public population at generation (spec §11.8 W5; owner 2026-11-03, whole-building Snowdon; owner 2026-11-04 "No staff if no
// demand", "After closing"). Customers and staff of every public room (a `retail` room, or a `cafe-kitchen` room whose stated
// access is "public"), drawn before the run from the hashed sub-stream "pub:" + room id (the §5 residential construction), in
// plan order. Only with the stated run-config block `public`; the `generator` / `arrivals` draws of every other actor are
// unchanged in order and count, the new actors take ids after every other actor, and no stream or keyframed field is added.
//
// Customers (role `customer`, access public): per clock hour h of the window, K ~ Poisson(λ_r(h)) with
//   retail λ = A ÷ m2_per_person × s_C(h) × k ÷ dwell_s × 3600 (Little's law, D),
//   café   λ = arrivals_per_m2_h × A × s_B(h) ÷ max_h s_B (A shape),
// times uniform in the hour; the entrance by the effective arrival share renormalised over the street entrances from which a
// public route reaches the room (none → W_NO_PUBLIC_ENTRANCE, the room's customers are dropped). Agenda: retail → a place of
// the room for dwell_s, standing; café → takeaway (p = takeaway_share) at a source counter for takeaway_s, standing (no
// counter → a place of the room), else dine-in at a free seat for dine_in_s. They leave through the nearest public street
// entrance. No intermediate trip (WB9). A customer refused at the 62.1 ceiling (run time, actor/fsm.ts) leaves and is
// counted `W_PUBLIC_TURNED_AWAY`.
//
// Staff (role `staff`, access staff, anchor = the room): café `staff`, shop max(1, ⌈A ÷ m2_per_staff⌉); none when λ_r(h) = 0
// in every hour. Arrive 1800 s before the room's first hour with s > 0 in the window, leave 1800 s after the end of its last
// such hour, through the street entrance nearest the counter by a staff route. They stand at the room's source counter (else a
// place of the room, `W_PUBLIC_NO_COUNTER`), with one 60 s back-of-house visit every 1800 s only when a source back-of-house
// target is reachable both ways (else `W_PUBLIC_NO_BACKROOM`). No counter, backroom or service point is generated.
import type { Goal, PublicConfig, RunConfig, ScriptedActor } from '../config';
import { centroid, dist, type Pt } from '../geom';
import type { Entrance, Plan, Room, Target } from '../plan/schema';
import { roomGroups } from '../plan/access';
import { placesOf } from '../plan/places';
import { isPassable } from '../plan/thresholds';
import { isPublicRoom } from '../programmes/labels';
import { hashedStream, type Xoshiro128 } from '../rng';
import { NECB } from './schedules';
import { hourToSim } from './scenario';

/** Back-of-house visit (§11.8 W5, A): one 60 s visit every 1800 s. */
export const BACKROOM_VISIT_S = 60;
export const BACKROOM_EVERY_S = 1800;
/** Staff hours (§11.8 W5, owner 2026-11-04): arrive 1800 s before the first trading hour, leave 1800 s after the last one ends. */
export const STAFF_MARGIN_S = 1800;
/** A staff member leaves the counter this long before a booked back-of-house visit (A, coding agent; as the laundry `lead_s`). */
export const BACKROOM_LEAD_S = 60;
/** Generation-time seat hold beyond the dwell (A, coding agent): walking time, so a seat is not given to two diners at once. */
export const SEAT_MARGIN_S = 120;

const isSource = (t: Target) => !t.auto_generated && t.fixture === undefined;

/** Hourly fraction of an NECB letter on the config's day type (clock hour, wraps at 24). */
function sOf(config: RunConfig, letter: string, h: number): number {
  const s = (NECB as Record<string, { weekday: number[]; saturday: number[]; sunday: number[] } | undefined>)[letter];
  if (!s) throw new RangeError(`public: schedule ${letter} is not an NECB schedule`);
  return s[config.scenario.day_type][((Math.floor(h) % 24) + 24) % 24] ?? 0;
}

/** λ_r(h) of a public room (§11.8 W5), per clock hour. */
export function publicRate(room: Room, pub: PublicConfig, config: RunConfig, h: number): number {
  if (room.tag === 'retail') {
    const r = pub.retail;
    return (room.area_m2 / r.m2_per_person) * sOf(config, r.schedule, h) * r.k / r.dwell_s * 3600;
  }
  const c = pub.cafe;
  let max = 0;
  for (let k = 0; k < 24; k++) max = Math.max(max, sOf(config, c.schedule, k));
  return max > 0 ? (c.arrivals_per_m2_h * room.area_m2 * sOf(config, c.schedule, h)) / max : 0;
}

/** The clock hours of the window, with the covered part [a, b) of each in clock seconds. */
function windowHours(config: RunConfig): { h: number; a: number; b: number }[] {
  const { start_s, end_s } = config.scenario.window, out: { h: number; a: number; b: number }[] = [];
  for (let h = Math.floor(start_s / 3600); h < Math.ceil(end_s / 3600); h++) {
    const a = Math.max(h * 3600, start_s), b = Math.min((h + 1) * 3600, end_s);
    if (b > a) out.push({ h, a, b });
  }
  return out;
}

/** Poisson(λ) by products of uniforms, in chunks of ≤ 30 so exp(−λ) never underflows (A). */
function poisson(rng: Xoshiro128, lambda: number): number {
  let n = 0, left = lambda;
  while (left > 0) {
    const l = Math.min(left, 30), L = Math.exp(-l);
    let k = 0, p = 1;
    do { k++; p *= rng.float(); } while (p > L && k < 10_000);
    n += k - 1; left -= l;
  }
  return n;
}

/**
 * Portal graph of the plan (doors, link stops, entrance thresholds) for reachability and "nearest" by walking length (A:
 * portal-to-portal straight lines inside a room, a link at its free-speed length). `admit` decides which rooms may be crossed.
 */
interface Portal { id: string; level: string; p: Pt; rooms: string[] }
function portals(plan: Plan): Portal[] {
  const out: Portal[] = [];
  const mid = (s: [Pt, Pt]): Pt => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
  for (const d of plan.doors) if (isPassable(d)) out.push({ id: 'door:' + d.id, level: d.level, p: mid(d.segment), rooms: d.rooms.filter((r) => r !== 'outside') });
  for (const v of plan.vertical_links) for (const s of v.stops) out.push({ id: `stop:${v.id}:${s.level}`, level: s.level, p: s.point, rooms: [s.room] });
  return out;
}
function linkCost(plan: Plan, a: string, b: string): number | undefined {
  const [, la, lva] = a.split(':'), [, lb, lvb] = b.split(':');
  if (!a.startsWith('stop:') || !b.startsWith('stop:') || la !== lb || lva === lvb) return undefined;
  const v = plan.vertical_links.find((x) => x.id === la);
  if (!v) return undefined;
  if (v.type === 'stair') return v.stair?.length_m ?? 0;
  if (v.type === 'ramp') return v.ramp?.length_m ?? 0;
  return 10; // A: a lift ride counted as 10 m of walking
}
/** Shortest walking length from an entrance's door to a point in a room, through admitted rooms; Infinity if unreachable. */
function walkLength(plan: Plan, ps: Portal[], entrance: Entrance, room: Room, at: Pt, admit: (r: Room) => boolean): number {
  if (!entrance.door) return Infinity;
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const ok = (id: string) => { const r = rooms.get(id); return !!r && (r.id === room.id || admit(r)); };
  const start = 'door:' + entrance.door;
  if (!ps.some((p) => p.id === start)) return Infinity;
  const D = new Map<string, number>([[start, 0]]), done = new Set<string>();
  let best = Infinity;
  for (;;) {
    let u: string | undefined, du = Infinity;
    for (const [k, v] of D) if (!done.has(k) && v < du) { u = k; du = v; }
    if (u === undefined || du >= best) break;
    done.add(u);
    const pu = ps.find((p) => p.id === u)!;
    if (pu.rooms.includes(room.id) && pu.level === room.level) best = Math.min(best, du + dist(pu.p, at));
    for (const q of ps) {
      if (done.has(q.id)) continue;
      const shared = pu.level === q.level && pu.rooms.some((r) => q.rooms.includes(r) && ok(r));
      const c = shared ? dist(pu.p, q.p) : linkCost(plan, pu.id, q.id);
      if (c === undefined) continue;
      if (du + c < (D.get(q.id) ?? Infinity)) D.set(q.id, du + c);
    }
  }
  return best;
}

export interface PublicContext { shares: { entrance: Entrance; share: number }[] }

/** Generate the public population (§11.8 W5); `warnings` receives the generation warnings. */
export function generatePublic(plan: Plan, config: RunConfig, ctx: PublicContext, warnings: string[]): ScriptedActor[] {
  const pub = config.public;
  if (!pub) return [];
  const rooms = plan.rooms.filter(isPublicRoom), hours = windowHours(config), out: ScriptedActor[] = [];
  if (!rooms.length) return out;
  const ps = portals(plan);
  const street = ctx.shares.filter((s) => s.entrance.kind === 'street' && s.entrance.door !== undefined);
  const publicOk = (r: Room) => roomGroups(r).includes('public');
  const staffOk = (r: Room) => roomGroups(r).includes('staff');
  const toSim = (clock: number) => clock - config.scenario.window.start_s;
  for (const room of rooms) {
    const rates = hours.map(({ h, a, b }) => publicRate(room, pub, config, h) * (b - a) / 3600);
    if (!rates.some((x) => x > 0)) continue; // no demand in any hour: no customer and no staff (owner 2026-11-04)
    const cafe = room.tag === 'cafe-kitchen';
    const own = plan.targets.filter((t) => t.room === room.id && t.fixture === undefined);
    const counters = own.filter((t) => t.type === 'counter' && isSource(t));
    const places = placesOf(plan, { kind: 'room', id: room.id });
    const placeGoal = (i: number): Goal => {
      if (!places.length) { const c = centroid(room.polygon); return { level: room.level, point: [c[0], c[1]] }; }
      const p = places[i % places.length];
      return p.target !== undefined ? { target: p.target } : { level: room.level, point: [p.point[0], p.point[1]] };
    };
    const goalPoint = (g: Goal): Pt => (g.target !== undefined ? plan.targets.find((t) => t.id === g.target)!.point : g.point!);
    const rng = hashedStream(config.run.seed, 'pub:' + room.id);

    // ---- customers ----
    const reach = street.map((s) => ({ ...s, len: walkLength(plan, ps, s.entrance, room, centroid(room.polygon), publicOk) })).filter((s) => s.len < Infinity);
    const total = reach.reduce((s, x) => s + x.share, 0);
    if (!reach.length || !(total > 0)) warnings.push(`W_NO_PUBLIC_ENTRANCE rooms/${room.id}: no street entrance with a public route to the room; its customers are dropped`);
    else {
      const leave = [...reach].sort((x, y) => x.len - y.len)[0].entrance.id; // nearest reachable public street entrance (A)
      const seats = own.filter((t) => t.type === 'seat');
      const seatFree = new Map<string, number>();
      const drawn: { t: number; actor: ScriptedActor }[] = [];
      hours.forEach(({ a, b }, hi) => {
        const K = poisson(rng, rates[hi]);
        for (let k = 0; k < K; k++) {
          const t = toSim(a + rng.float() * (b - a));
          let u = rng.float() * total, entrance = reach[reach.length - 1].entrance.id;
          for (const s of reach) { u -= s.share; if (u < 0) { entrance = s.entrance.id; break; } }
          const pick = rng.float(), kind = rng.float();
          let goal: Goal;
          if (!cafe) goal = { ...placeGoal(Math.floor(pick * Math.max(1, places.length))), dwell_s: pub.retail.dwell_s, posture: 'standing' };
          else if (kind < pub.cafe.takeaway_share) {
            goal = counters.length ? { target: counters[Math.floor(pick * counters.length)].id } : placeGoal(Math.floor(pick * Math.max(1, places.length)));
            goal = { ...goal, dwell_s: pub.cafe.takeaway_s, posture: 'standing' };
          } else if (seats.length) {
            const free = seats.filter((s) => (seatFree.get(s.id) ?? -Infinity) <= t);
            if (!free.length) { warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${room.id} t=${t}: no free seat (dine-in)`); continue; }
            const seat = free[Math.floor(pick * free.length)];
            seatFree.set(seat.id, t + pub.cafe.dine_in_s + SEAT_MARGIN_S);
            goal = { target: seat.id, dwell_s: pub.cafe.dine_in_s, posture: 'sitting' };
          } else goal = { ...placeGoal(Math.floor(pick * Math.max(1, places.length))), dwell_s: pub.cafe.dine_in_s };
          drawn.push({ t, actor: { role: 'customer', arrive_s: t, entrance, leave_by: leave, agenda: [goal], depart: true, trips: false, access: 'public', impaired: false } });
        }
      });
      // Arrival order within the room (stable on equal times, A); ids follow.
      drawn.sort((x, y) => x.t - y.t);
      out.push(...drawn.map((d) => d.actor));
    }

    // ---- staff ----
    const letter = cafe ? pub.cafe.schedule : pub.retail.schedule;
    const open = hours.filter(({ h }) => sOf(config, letter, h) > 0);
    if (!open.length) continue;
    const n = cafe ? pub.cafe.staff : Math.max(1, Math.ceil(room.area_m2 / pub.retail.m2_per_staff));
    if (!(n > 0)) continue;
    const arrive_s = Math.max(0, hourToSim(config, open[0].h) - STAFF_MARGIN_S);
    const leave_s = hourToSim(config, open[open.length - 1].h + 1) + STAFF_MARGIN_S;
    if (!counters.length) warnings.push(`W_PUBLIC_NO_COUNTER rooms/${room.id}: no counter drawn; staff stand at a place of the room`);
    const posts: Goal[] = counters.length ? counters.map((c) => ({ target: c.id })) : [placeGoal(0)];
    const at = goalPoint(posts[0]);
    // Back-of-house: a source target in a cafe-kitchen (café) / storage (shop) room with stated access "staff", reachable
    // both ways from the counter with staff access (the portal graph is undirected).
    const backTag = cafe ? 'cafe-kitchen' : 'storage';
    const back = plan.rooms.filter((r) => r.tag === backTag && r.access === 'staff').flatMap((r) => plan.targets.filter((t) => t.room === r.id && isSource(t)))
      .find((t) => reachable(plan, ps, room, plan.rooms.find((r) => r.id === t.room)!, staffOk));
    if (!back) warnings.push(`W_PUBLIC_NO_BACKROOM rooms/${room.id}: no source back-of-house target reachable with staff access; no visit`);
    const entrances = street.map((s) => ({ e: s.entrance, len: walkLength(plan, ps, s.entrance, room, at, staffOk) })).filter((x) => x.len < Infinity).sort((x, y) => x.len - y.len);
    if (!entrances.length) { warnings.push(`W_NO_PUBLIC_ENTRANCE rooms/${room.id}: no street entrance with a staff route to the counter; staff dropped`); continue; }
    for (let i = 0; i < n; i++) {
      const post = posts[i % posts.length], agenda: Goal[] = [];
      if (back) {
        // Visits staggered across the cycle by staff index (A): T = arrive + 1800 + i × 1800 ÷ n, then every 1800 s.
        for (let T = arrive_s + BACKROOM_EVERY_S + (i * BACKROOM_EVERY_S) / n; T + BACKROOM_VISIT_S <= leave_s - BACKROOM_LEAD_S; T += BACKROOM_EVERY_S) {
          agenda.push({ ...post, until_s: T - BACKROOM_LEAD_S, posture: 'standing' }, { target: back.id, at_s: T, dwell_s: BACKROOM_VISIT_S, posture: 'standing' });
        }
      } else {
        // No backroom: the counter stint is recorded in 1800 s pieces at the same place (A, coding agent: no movement, the
        // `dwell` records of a staff member at work are written through the day, not only when it leaves).
        for (let T = arrive_s + BACKROOM_EVERY_S; T < leave_s; T += BACKROOM_EVERY_S) agenda.push({ ...post, until_s: T, posture: 'standing' });
      }
      agenda.push({ ...post, until_s: leave_s, posture: 'standing' });
      out.push({ role: 'staff', arrive_s, entrance: entrances[0].e.id, anchor: room.id, agenda, depart: true, trips: false, access: 'staff', impaired: false });
    }
  }
  return out;
}

/** Whether room b is reachable from room a through admitted rooms (doors and link stops). */
function reachable(plan: Plan, ps: Portal[], a: Room, b: Room, admit: (r: Room) => boolean): boolean {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const seen = new Set([a.id]), queue = [a.id];
  const linked = (id: string) => ps.filter((p) => p.rooms.includes(id));
  while (queue.length) {
    const id = queue.shift()!;
    if (id === b.id) return true;
    const next = new Set<string>();
    for (const p of linked(id)) {
      for (const r of p.rooms) next.add(r);
      if (p.id.startsWith('stop:')) { const link = p.id.split(':')[1]; for (const q of ps) if (q.id.startsWith(`stop:${link}:`)) for (const r of q.rooms) next.add(r); }
    }
    for (const r of [...next].sort()) {
      const room = rooms.get(r);
      if (!room || seen.has(r) || (r !== b.id && !admit(room))) continue;
      seen.add(r); queue.push(r);
    }
  }
  return false;
}

/** §11.8 W5 occupant entrance reach: ids of the entrances whose door rooms or link stop rooms reach the room (any access). */
export function entrancesReaching(plan: Plan, room: Room): Set<string> {
  const ps = portals(plan), rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const starts = (e: Entrance): string[] => e.door ? (plan.doors.find((d) => d.id === e.door)?.rooms ?? []).filter((r) => r !== 'outside') : (plan.vertical_links.find((v) => v.id === e.vertical_link)?.stops ?? []).map((st) => st.room);
  return new Set(plan.entrances.filter((e) => starts(e).some((id) => rooms.has(id) && reachable(plan, ps, rooms.get(id)!, room, () => true))).map((e) => e.id));
}
