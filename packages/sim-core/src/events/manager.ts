// Event manager v1 (spec §9): planned events (meetings that wait for all participants), rule-triggered intermediate
// trips, spontaneous events fired at step n + 1, skeleton-over-spontaneous priority, lunch, visitor collection. Runs as
// step-order phase 1.
import { stepsOf, timeAt } from '../clock';
import { claimActor, doorMid, endDwell, isDwelling, levelIndex, placeGoal, releaseActor, routeOpts, STATE, type Actor, type ResolvedGoal, type World } from '../actor/fsm';
import { kitchenParams, wcParams } from '../config';
import { pointInPolygon } from '../geom';
import { Q } from '../movement/queue';
import { hasWcFixtures, wcUse } from '../plan/fixtures';
import { placesOf } from '../plan/places';
import { isPassable } from '../plan/thresholds';
import { PROGRAMME_TAGS, TAG_DEFAULTS, type ProgrammeTag } from '../plan/schema';
import { isOfficeAnchor } from '../population/occupancy';
import { isPublicRoom } from '../programmes/labels';
import type { Xoshiro128 } from '../rng';
import { resolveSpace, roomOfActor, seatClaims } from './planned';
import { EVENT_KINDS, EVENT_STATES, PRIORITY, CHAT_DURATION_S, type EventKind, type PlannedEvent, type SimEvent, type SpawnRequest } from './types';

const TRIP_TAGS: EventKind[] = ['wc', 'cafe-kitchen', 'print-aux', 'amenity', 'parcel-room'];
const PRESENCE_S_PER_DAY = 8 * 3600; // A: `intermediate.per_day` counts are per 8 present hours
const MIN_PARTICIPANTS: Partial<Record<EventKind, number>> = { meeting: 2, chat: 2 };
/** Out of the building for good (departed or removed), as opposed to not yet arrived or temporarily out. */
const hasLeft = (a: Actor) => a.state === STATE.inactive && a.arrive_step === Infinity;
const isLive = (e: SimEvent) => e.state === 'pending' || e.state === 'gathering' || e.state === 'running';
/** §9.1 C5 (A): a fixture line forms back from the point this far inside the threshold the route enters by. */
export const LINE_HEAD_INSET_M = 0.6;

/** One intermediate-trip timer per tag (§2.1 `intermediate`, §9 trip timing). */
interface TripTimer { tag: ProgrammeTag; mean_s: number; gap_s: number; cafe: boolean; first_s: number; next_s: number; shape: number }

export class EventManager {
  readonly events = new Map<number, SimEvent>();
  /** Pending / gathering / running events in creation order: the per-step scan skips finished ones (audit item 6). */
  private live: SimEvent[] = [];
  nextId = 0;
  dropped = 0;
  private w: World;
  private actors: Actor[];
  private rng: Xoshiro128;
  private anchorRoom: Int32Array;
  /** §11.8 W12: 1 = W5 public staff (wc timer only). Plan-derived, not keyframed. */
  private wcOnly: Uint8Array;
  private trips: TripTimer[];
  /** Per actor × trip tag: step the next trip is due (−1 = not drawn yet) and trips taken so far (keyframed). */
  private due: Float64Array;
  private taken: Float64Array;
  /** Generated visitors with a host (§9 visitor wait). */
  private visitors: number[];
  /** Participants of each planned event as planned (index = event id; §9.1 C3 drop record). */
  private plannedParticipants: number[][];
  /** §9.1 C5: fixture-group service index per fixture target index, and the group service indices per room (plan-derived). */
  private groupOfTarget = new Map<number, number>();
  private roomGroups = new Map<number, number[]>();

  constructor(w: World, actors: Actor[], rng: Xoshiro128, planned: PlannedEvent[]) {
    this.w = w; this.actors = actors; this.rng = rng;
    // Trip gate (§9, audit M3; step 3): a population makes only its own activities' trips, so a unit anchor makes no office trip.
    this.anchorRoom = Int32Array.from(actors, (a) => {
      const i = a.script.anchor ? w.plan.rooms.findIndex((r) => r.id === a.script.anchor) : -1;
      return i >= 0 && w.plan.rooms[i].tag === 'unit' ? -1 : i;
    });
    // §11.8 W12 (2026-11-06): a `staff` actor anchored at a W5 public room makes the office `wc` trip only; its other timers
    // are skipped and draw nothing.
    this.wcOnly = Uint8Array.from(actors, (a) => {
      const i = this.anchorRoom[a.id];
      return a.script.role === 'staff' && i >= 0 && isPublicRoom(w.plan.rooms[i]) ? 1 : 0;
    });
    const im = w.config.parameters.intermediate, per = im.per_day;
    this.trips = (Object.keys(per) as ProgrammeTag[])
      .filter((tag) => (per[tag] ?? 0) > 0 && TRIP_TAGS.includes(tag as EventKind) && w.plan.rooms.some((r) => r.tag === tag))
      .map((tag) => {
        const pd = per[tag]!, mean_s = PRESENCE_S_PER_DAY / pd, cafe = tag === 'cafe-kitchen';
        // Café urge (A): first visit mean m1 after reaching the desk, later gaps mean M with m1 + (per_day − 1) × M = 8 h, so an
        // 8-hour present day expects per_day visits (D); the Gamma(shape) gap has a hazard rising with the time since the last visit.
        const first_s = cafe && pd > 1 ? Math.min(im.cafe_urge.first_mean_s, mean_s) : mean_s;
        const next_s = cafe && pd > 1 ? (PRESENCE_S_PER_DAY - first_s) / (pd - 1) : mean_s;
        return { tag, mean_s, gap_s: Math.min(im.min_gap_s[tag] ?? 0, mean_s), cafe, first_s, next_s, shape: Math.max(1, Math.round(im.cafe_urge.gamma_shape)) };
      });
    this.due = new Float64Array(actors.length * this.trips.length).fill(-1);
    this.taken = new Float64Array(actors.length * this.trips.length);
    this.visitors = actors.filter((a) => a.script.host !== undefined && a.script.agenda.some((g) => g.collect)).map((a) => a.id);
    const svc = w.mv.svc;
    svc.groups.forEach((g, k) => {
      const si = svc.points.length + k;
      for (const t of g.fixtures) this.groupOfTarget.set(t, si);
      (this.roomGroups.get(g.room) ?? this.roomGroups.set(g.room, []).get(g.room)!).push(si);
    });
    // Planned events take ids 0 … planned.length − 1 in order; their participants are derived from the config, not keyframed.
    this.plannedParticipants = planned.map((p) => [...p.participants]);
    for (const p of planned)this.add(p.kind, p.participants, stepsOf(p.t_start_s, w.dt), p.duration_s, p.space ?? null, p.priority ?? PRIORITY.skeleton);
  }

  private add(kind: EventKind, participants: number[], t_start_step: number, duration_s: number, space: SimEvent['space'], priority: number): SimEvent {
    for (const id of participants) if (!this.actors[id]) throw new RangeError(`event participant ${id} is not an actor`);
    const nearest_to = space?.nearest_to !== undefined ? this.w.plan.rooms.findIndex((r) => r.id === space.nearest_to) : -1;
    if (space?.nearest_to !== undefined && nearest_to < 0) throw new RangeError(`event space.nearest_to ${space.nearest_to} not in plan`);
    if (space?.target !== undefined && !this.w.plan.targets.some((t) => t.id === space.target)) throw new RangeError(`event space.target ${space.target} not in plan`);
    const ev: SimEvent = {
      id: this.nextId++, kind, priority, participants: [...participants], seats: participants.map(() => -1), space, room: -1, nearest_to,
      state: 'pending', t_start_step, duration_steps: stepsOf(duration_s, this.w.dt), t0_step: -1, t_end_step: -1, guest: -1, point: null,
    };
    this.events.set(ev.id, ev);
    this.live.push(ev);
    return ev;
  }

  /** Rule-triggered event queued at step `step`: fires at step + 1, t0 = (n + 1) × dt (§9). */
  spawn(req: SpawnRequest, step: number): number {
    // §9.1 C5: a wc visit lasts its use time, stall 155 s for men's use, 155 × 1.22 s for women's use (T17); a urinal is set at fire.
    const dur = req.duration_s ?? (req.kind === 'wc' && req.participants.length === 1 ? this.stallS(this.actors[req.participants[0]])
      : req.kind === 'chat' ? CHAT_DURATION_S : this.w.config.parameters.dwell_per_visit[req.kind as ProgrammeTag] ?? CHAT_DURATION_S);
    return this.add(req.kind, req.participants, step + 1, dur, req.space ?? null, req.priority ?? PRIORITY.spontaneous).id;
  }

  /** Goal for a held actor: the meeting point of a visit, its seat (or the room centroid) in the claimed room; null for in-place events. */
  goalFor(a: Actor): ResolvedGoal | null {
    const ev = this.events.get(a.event);
    if (!ev || ev.room < 0) return null;
    // §9.1 C5 fixture phase: the seat is a fixture of the chosen group. Served → the fixture of its server slot (stall users
    // sit; urinal, drink and microwave users stand); else the line, formed back from the line head (ev.point).
    const seat = ev.seats[ev.participants.indexOf(a.id)] ?? -1;
    const si = seat >= 0 ? this.groupOfTarget.get(seat) : undefined;
    if (si !== undefined) {
      const svc = this.w.mv.svc, g = svc.groupOf(si)!;
      if (a.q_kind === Q.served) { const k = svc.servers[si].indexOf(a.id); if (k >= 0) return placeGoal(this.w, g.fixtures[k], ev.room, g.kind === 'wc' ? 'sitting' : 'standing'); }
      const t = this.w.plan.targets[seat], head = ev.point ?? { level: levelIndex(this.w.plan, t.level), p: t.point };
      return { place: { level: head.level, p: head.p }, room: ev.room, target: seat, posture: 'standing', dwell_steps: Infinity, depart: false };
    }
    // A visit's meeting point (standing), or a programme-zone place without a target (§9 step 3; seated where the
    // programme's places are seats).
    if (ev.point) return { place: { level: ev.point.level, p: ev.point.p }, room: ev.room, target: -1, posture: ev.guest < 0 && ev.space && TAG_DEFAULTS[ev.space.tag]?.target === 'seat' ? 'sitting' : 'standing', dwell_steps: Infinity, depart: false };
    return placeGoal(this.w, ev.seats[ev.participants.indexOf(a.id)] ?? -1, ev.room);
  }

  /** Phase 1 of step n: intermediate-trip rule, visitor collection, then every event due. */
  step(n: number) {
    if (this.trips.length) for (const a of this.actors) this.tripRule(a, n);
    for (const v of this.visitors) this.collectRule(this.actors[v], n);
    for (const ev of this.live) {
      if (ev.state === 'pending' && ev.t_start_step <= n) this.fire(ev, n);
      if (ev.state === 'gathering') { this.fixtureRule(ev, n); this.gather(ev, n); }
      if (ev.state === 'running' && n >= ev.t_end_step) this.finish(ev, n, false);
    }
    this.live = this.live.filter(isLive);
  }

  /** Trip gap [s]: wc / print-aux constant rate with the §2.1 minimum gap; cafe-kitchen by the urge (Gamma gaps). */
  private gap(t: TripTimer, first: boolean): number {
    const exp = (mean: number) => -Math.log(1 - this.rng.float()) * mean;
    if (t.cafe) {
      const mean = first ? t.first_s : t.next_s;
      let s = 0;
      for (let j = 0; j < t.shape; j++) s += exp(mean / t.shape);
      return s;
    }
    return first ? exp(t.mean_s) : t.gap_s + exp(t.mean_s - t.gap_s);
  }

  /**
   * §9 trip rule: an anchored actor dwelling at its desk (its anchor room or another office anchor room — a touchdown), held by
   * no event, takes a trip of each configured tag when that tag's timer is due. Timers run from the first such moment of the
   * day and restart at every trip, so the time since the last visit drives the next one; a trip due while the actor is
   * away, in a meeting or at lunch starts once it is back at the desk (suppression, §2.1 `cafe_urge`).
   */
  private tripRule(a: Actor, n: number) {
    const anchor = this.anchorRoom[a.id];
    // next_trip_step marks a trip spawned at the previous step that fires now (one trip at a time; claimActor clears it).
    if (anchor < 0 || a.script.trips === false || a.event >= 0 || !isDwelling(a.state) || a.dwell_room < 0 || a.next_trip_step >= n) return;
    if (a.dwell_room !== anchor && !isOfficeAnchor(this.w.plan.rooms[a.dwell_room])) return;
    const K = this.trips.length;
    for (let k = 0; k < K; k++) {
      const i = a.id * K + k, t = this.trips[k];
      if (this.wcOnly[a.id] && t.tag !== 'wc') continue;
      if (this.due[i] < 0) { this.due[i] = n + stepsOf(this.gap(t, this.taken[i] === 0), this.w.dt); continue; }
      if (n < this.due[i]) continue;
      this.taken[i]++;
      this.due[i] = n + stepsOf(this.gap(t, false), this.w.dt);
      this.spawn({ kind: t.tag as EventKind, participants: [a.id], space: { tag: t.tag, nearest_to: this.w.plan.rooms[a.dwell_room].id } }, n);
      a.next_trip_step = n + 1;
      return; // one trip at a time
    }
  }

  /**
   * §9 visitor wait: once a visitor dwells at its wait goal, its host's collection (`visit`, skeleton) is queued to leave so
   * that it arrives at the end of the drawn wait (host walk = room-graph cost from where the host is now, §7); a longer walk
   * stretches the wait.
   */
  private collectRule(a: Actor, n: number) {
    const g = a.script.agenda[a.goal_i];
    if (!g?.collect || a.event >= 0 || !isDwelling(a.state) || a.dwell_left !== Infinity) return;
    for (const e of this.live) if (e.kind === 'visit' && e.guest === a.id) return;
    const host = this.actors[a.script.host!], from = roomOfActor(this.w, host);
    const walk = from < 0 || a.dwell_room < 0 ? 0 : this.w.router.graphCost(from, a.dwell_room, routeOpts(this.w, host));
    const leave = Math.max(n + 1, a.dwell_t0 + stepsOf(g.dwell_s ?? 0, this.w.dt) - stepsOf(Number.isFinite(walk) ? walk : 0, this.w.dt));
    const ev = this.add('visit', [host.id], leave, 0, null, PRIORITY.skeleton);
    ev.guest = a.id; ev.room = a.dwell_room; ev.point = { level: a.level, p: [a.x, a.y] };
  }

  private fire(ev: SimEvent, n: number) {
    const w = this.w;
    const keep: number[] = [];
    for (const id of ev.participants) {
      const a = this.actors[id];
      if (hasLeft(a)) { w.warnings.push(`W_EVENT_PARTICIPANT_ABSENT event ${ev.id} (${ev.kind}) actor ${id} at t=${timeAt(n, w.dt)}`); continue; } // a late arrival is waited for
      // A host who is out of the building cannot collect its visitor (A): the visitor goes up alone.
      if (ev.kind === 'visit' && a.state === STATE.inactive) continue;
      if (a.event >= 0) {
        const other = this.events.get(a.event)!;
        // §9.1 C5 (A): a fixture use whose user already sits or stands at the fixture has started (t0 = its arrival), so a
        // higher-priority event cuts it (recorded, interrupted) rather than dropping it unrecorded. Fixture events only, so
        // plans without fixtures keep every byte.
        if (other.state === 'gathering' && ev.priority > other.priority && other.kind === 'wc' && other.seats[0] >= 0 && this.groupOfTarget.has(other.seats[0])) this.gather(other, n);
        if (ev.priority > other.priority) {
          // Skeleton beats spontaneous: a running event is cut (recorded, interrupted); one still gathering never started
          // (t0 unset), so it is dropped rather than recorded with t0 < 0 (audit item 1).
          if (other.state === 'running') this.finish(other, n, true);
          else this.drop(other, n, `pre-empted by event ${ev.id} (${ev.kind}) before it started`);
        }
        else if (ev.priority < other.priority || ev.priority === PRIORITY.spontaneous) { this.drop(ev, n, `actor ${id} busy with event ${other.id} (${other.kind})`); return; }
        else continue; // two events of one rank: the earlier one keeps the actor (A)
      }
      keep.push(id);
    }
    ev.seats = keep.map((id) => ev.seats[ev.participants.indexOf(id)]);
    ev.participants = keep;
    if (keep.length < (MIN_PARTICIPANTS[ev.kind] ?? 1)) { this.drop(ev, n, `${keep.length} participant(s) left`); return; }
    if (ev.kind === 'visit') {
      ev.state = 'gathering';
      claimActor(w, this.actors[keep[0]], ev.id, n);
      this.gather(ev, n);
    } else if (ev.space) {
      let s: { room: number; seats: number[]; point?: [number, number] } | null = ev.space.target !== undefined ? this.fixedSeat(ev.space.target, keep.length)
        : ev.kind === 'wc' && ev.space.tag === 'wc' && keep.length === 1 ? this.resolveWc(ev) : resolveSpace(w, this.actors, this.live, ev);
      // A lunch with no free cafe-kitchen is eaten at the actor's desk (A).
      if (!s && ev.kind === 'lunch') { const a = this.actors[keep[0]], t = a.script.agenda[a.goal_i]?.target; if (t !== undefined) s = this.fixedSeat(t, keep.length); }
      if (!s) { this.drop(ev, n, `no free ${ev.space.tag} reachable (W_EVENT_NO_SPACE)`); return; }
      ev.room = s.room; ev.seats = s.seats; ev.state = 'gathering';
      if (s.point) ev.point = { level: levelIndex(w.plan, w.plan.rooms[s.room].level), p: s.point }; // a programme-zone or WC place (§9, §9.1 C5)
      this.fixtureChoice(ev);
      for (const id of keep) claimActor(w, this.actors[id], ev.id, n);
      this.gather(ev, n);
    } else {
      for (const id of keep) { const a = this.actors[id]; a.event = ev.id; a.next_trip_step = -1; }
      ev.room = roomOfActor(w, this.actors[keep[0]]);
      ev.t0_step = n; ev.t_end_step = n + ev.duration_steps; ev.state = 'running';
    }
  }

  private fixedSeat(target: string, n: number): { room: number; seats: number[] } {
    const ti = this.w.plan.targets.findIndex((t) => t.id === target);
    return { room: this.w.plan.rooms.findIndex((r) => r.id === this.w.plan.targets[ti].room), seats: new Array<number>(n).fill(ti) };
  }

  /** Use time of a stall for the actor's washroom use (§9.1 C5): dwell_per_visit.wc, × women_factor for women's use. */
  private stallS(a: Actor): number {
    const base = this.w.config.parameters.dwell_per_visit.wc ?? CHAT_DURATION_S;
    return a.wc_use === 'women' ? base * wcParams(this.w.config).women_factor : base;
  }

  /**
   * §9.1 C5 WC room choice: the nearest feasible wc room whose wcUse is the actor's use or "all" and that offers it a fixture
   * it may use (women: stalls; men: stalls or urinals); a room without stated stalls / urinals needs a free place (and keeps
   * its 62.1 ceiling). With no such room reachable: the nearest WC of any use, W_WC_USE_FALLBACK once per actor (A: "reachable"
   * = admitted with a finite graph cost; a reachable room that is only full drops the trip as built).
   */
  private resolveWc(ev: SimEvent): { room: number; seats: number[]; point?: [number, number] } | null {
    const w = this.w, a = this.actors[ev.participants[0]], use = a.wc_use, svc = w.mv.svc;
    const offers = (i: number) => {
      const k = (this.roomGroups.get(i) ?? []).map((si) => svc.groupOf(si)!.kind).filter((x) => x === 'wc' || x === 'urinal');
      return !k.length || k.includes('wc') || (use === 'men' && k.includes('urinal'));
    };
    const placeOk = (i: number) => hasWcFixtures(w.plan, w.plan.rooms[i]) || this.freeWcPlace(i) !== null;
    const own = (i: number) => { const u = wcUse(w.plan.rooms[i]); return u === 'all' || u === use; };
    let s = resolveSpace(w, this.actors, this.live, ev, (i) => own(i) && offers(i) && placeOk(i));
    if (!s && !this.wcReachable(ev, a, (i) => own(i) && offers(i))) {
      s = resolveSpace(w, this.actors, this.live, ev, (i) => offers(i) && placeOk(i));
      const tag = `W_WC_USE_FALLBACK actor ${a.id}:`;
      if (s && !w.warnings.some((x) => x.startsWith(tag))) w.warnings.push(`${tag} no reachable WC for ${use}'s use; the nearest WC of any use`);
    }
    if (s && !hasWcFixtures(w.plan, w.plan.rooms[s.room])) { const p = this.freeWcPlace(s.room); s = { room: s.room, seats: [-1], ...(p ? { point: p } : {}) }; }
    return s;
  }

  private wcReachable(ev: SimEvent, a: Actor, ok: (i: number) => boolean): boolean {
    const w = this.w, from = ev.nearest_to >= 0 ? ev.nearest_to : roomOfActor(w, a), mask = (1 << a.access) | a.groups, opts = routeOpts(w, a);
    return w.plan.rooms.some((r, i) => r.tag === 'wc' && ok(i) && (w.router.roomMask(i) & mask) !== 0 && (from < 0 || Number.isFinite(w.router.graphCost(from, i, opts))));
  }

  /** The first place (placesOf, §1.2) of a WC room without fixtures that no live event holds (§9.1 C5), else null. */
  private freeWcPlace(i: number): [number, number] | null {
    const taken: [number, number][] = [];
    for (const e of this.live) if ((e.state === 'gathering' || e.state === 'running') && e.room === i && e.point && e.guest < 0) taken.push(e.point.p);
    const p = placesOf(this.w.plan, { kind: 'room', id: this.w.plan.rooms[i].id }).find((q) => !taken.some((t) => t[0] === q.point[0] && t[1] === q.point[1]));
    return p ? [p.point[0], p.point[1]] : null;
  }

  /**
   * §9.1 C5 fixture group of a one-person event in a room with groups, set at fire: a wc visit takes the stall group (a
   * men's-use actor takes the urinal group with p = wc.urinal_share when both exist, one `events` draw); a café trip with a
   * drink fixture queues for it; a café luncher heats with p = kitchen.heat_share when the café has a microwave (one draw).
   * The event's seat becomes the group's first fixture and ev.point the line head.
   */
  private fixtureChoice(ev: SimEvent) {
    if (ev.participants.length !== 1 || ev.room < 0) return;
    const gs = this.roomGroups.get(ev.room);
    if (!gs) return;
    const svc = this.w.mv.svc, a = this.actors[ev.participants[0]], dt = this.w.dt;
    const of = (k: string) => gs.find((si) => svc.groupOf(si)!.kind === k) ?? -1;
    let si = -1;
    if (ev.kind === 'wc') {
      const stall = of('wc'), urinal = of('urinal'), wc = wcParams(this.w.config);
      if (a.wc_use === 'women') si = stall;
      else if (stall >= 0 && urinal >= 0) si = this.rng.float() < wc.urinal_share ? urinal : stall;
      else si = stall >= 0 ? stall : urinal;
      // A visit spawned with the default use time takes the urinal's (a stated duration is kept, A).
      if (si >= 0 && si === urinal && ev.duration_steps === stepsOf(this.stallS(a), dt)) ev.duration_steps = stepsOf(wc.urinal_s, dt);
    } else if (ev.kind === 'cafe-kitchen') si = of('drink');
    else if (ev.kind === 'lunch' && ev.space?.target === undefined) {
      const mw = of('microwave');
      if (mw >= 0 && this.rng.float() < kitchenParams(this.w.config).heat_share) si = mw;
    }
    if (si < 0) return;
    const g = svc.groupOf(si)!;
    ev.seats[0] = g.fixtures[0];
    ev.point = this.lineHead(a, ev.room, g.fixtures[0]);
  }

  /** The line head (§9.1 C5, A): LINE_HEAD_INSET_M inside the threshold the actor's route into the room enters by. */
  private lineHead(a: Actor, ri: number, ti: number): { level: number; p: [number, number] } {
    const w = this.w, room = w.plan.rooms[ri], level = levelIndex(w.plan, room.level), t = w.plan.targets[ti];
    const doors = w.plan.doors.map((d, i) => [d, i] as const).filter(([d]) => d.level === room.level && d.rooms.includes(room.id) && isPassable(d));
    let pick = doors[0];
    if (doors.length > 1 && !Number.isNaN(a.x)) {
      const route = w.router.route({ level: a.level, p: [a.x, a.y] }, { level, p: t.point }, routeOpts(w, a, ri));
      let last = -1;
      for (const leg of route?.legs ?? []) if (leg.kind === 'walk' && leg.level === level) for (const [di] of w.mv.doors.crossed(level, leg.polyline)) if (doors.some(([, i]) => i === di)) last = di;
      if (last >= 0) pick = doors.find(([, i]) => i === last)!;
    }
    if (!pick) return { level, p: [t.point[0], t.point[1]] };
    const d = pick[0], m = doorMid(d), dx = d.segment[1][0] - d.segment[0][0], dy = d.segment[1][1] - d.segment[0][1], L = Math.hypot(dx, dy) || 1;
    const at = (s: number): [number, number] => [m[0] - (s * LINE_HEAD_INSET_M * dy) / L, m[1] + (s * LINE_HEAD_INSET_M * dx) / L];
    return { level, p: pointInPolygon(at(1), room.polygon) ? at(1) : at(-1) };
  }

  /**
   * §9.1 C5: a drink or heating use ends after kitchen.drink_s / heat_s at the fixture (a constant; nothing drawn); the actor
   * then goes to a free café place (as built) for the rest of its visit (a drink trip: its 166 s less the drink time) or its lunch.
   */
  private fixtureRule(ev: SimEvent, n: number) {
    if (ev.kind === 'wc' || ev.participants.length !== 1) return;
    const seat = ev.seats[0], si = seat >= 0 ? this.groupOfTarget.get(seat) : undefined;
    if (si === undefined) return;
    const a = this.actors[ev.participants[0]];
    if (a.event !== ev.id || a.q_kind !== Q.served || !isDwelling(a.state) || this.groupOfTarget.get(a.dwell_target) !== si) return;
    const k = kitchenParams(this.w.config), use = stepsOf(this.w.mv.svc.groupOf(si)!.kind === 'drink' ? k.drink_s : k.heat_s, this.w.dt);
    if (n - a.dwell_t0 < use) return;
    endDwell(this.w, a, n);
    const held = seatClaims(this.live);
    ev.seats[0] = this.w.plan.targets.findIndex((t, i) => t.room === this.w.plan.rooms[ev.room].id && t.fixture === undefined && !held.has(i));
    ev.point = null;
    if (ev.kind === 'cafe-kitchen') ev.duration_steps = Math.max(0, ev.duration_steps - use);
  }

  /** A space event starts when every participant dwells at it; t0 = the last arrival (§13 P3). */
  private gather(ev: SimEvent, n: number) {
    const w = this.w;
    // §9.1 C5: a drink or heating use comes first; the event starts at the café place (a wc use is the event itself).
    if (ev.kind !== 'wc' && ev.seats[0] >= 0 && this.groupOfTarget.has(ev.seats[0])) return;
    const present = ev.participants.filter((id) => !hasLeft(this.actors[id]));
    if (present.length < ev.participants.length) {
      for (const id of ev.participants) if (!present.includes(id)) w.warnings.push(`W_EVENT_PARTICIPANT_LEFT event ${ev.id} (${ev.kind}) actor ${id} at t=${timeAt(n, w.dt)}`);
      ev.seats = present.map((id) => ev.seats[ev.participants.indexOf(id)]);
      ev.participants = present;
      if (present.length < (MIN_PARTICIPANTS[ev.kind] ?? 1)) { this.drop(ev, n, 'participants left the building'); return; }
    }
    const parts = ev.participants.map((id) => this.actors[id]);
    if (!parts.every((a) => a.event === ev.id && isDwelling(a.state))) return;
    ev.t0_step = Math.max(...parts.map((a) => a.dwell_t0));
    ev.t_end_step = ev.t0_step + ev.duration_steps;
    ev.state = 'running';
  }

  private finish(ev: SimEvent, n: number, interrupted: boolean) {
    const w = this.w;
    w.events.push({
      kind: 'event', event_id: `${ev.kind}-${ev.id}`, event_kind: ev.kind, participants: ev.guest >= 0 ? [...ev.participants, ev.guest] : [...ev.participants],
      t0: timeAt(ev.t0_step, w.dt), t1: timeAt(n, w.dt), space: w.plan.rooms[ev.room]?.id ?? '', ...(interrupted ? { interrupted: true } : {}),
    });
    for (const id of ev.participants) {
      const a = this.actors[id];
      if (a.event !== ev.id) continue;
      if (ev.space || ev.kind === 'visit') releaseActor(w, a, n); else a.event = -1;
    }
    // The host has reached its visitor: the wait ends and both walk to the host's desk (§9).
    if (ev.guest >= 0 && !interrupted) { const g = this.actors[ev.guest]; if (this.waiting(g)) { endDwell(w, g, n); g.goal_i++; } }
    else if (ev.guest >= 0) this.unwait(ev, n);
    ev.state = 'done';
  }

  private drop(ev: SimEvent, n: number, why: string) {
    for (const id of ev.participants) { const a = this.actors[id]; if (a.event === ev.id) releaseActor(this.w, a, n); }
    ev.state = 'dropped'; this.dropped++;
    this.w.warnings.push(`W_EVENT_DROPPED event ${ev.id} (${ev.kind}) at t=${timeAt(n, this.w.dt)}: ${why}`);
    // §9.1 C3 (owner 2026-11-03): a dropped meeting is recorded beside its warning, with its planned participants (a
    // spawned meeting: those it still had, A); no_space = W_EVENT_NO_SPACE, too_few = fewer than 2 participants left.
    if (ev.kind === 'meeting') {
      const t = timeAt(n, this.w.dt);
      this.w.events.push({
        kind: 'event', event_id: `${ev.kind}-${ev.id}`, event_kind: ev.kind, participants: [...(this.plannedParticipants[ev.id] ?? ev.participants)],
        t0: t, t1: t, space: '', dropped: why.includes('W_EVENT_NO_SPACE') ? 'no_space' : 'too_few',
      });
    }
    if (ev.guest >= 0) this.unwait(ev, n);
  }

  private waiting(g: Actor): boolean {
    return isDwelling(g.state) && g.event < 0 && !!g.script.agenda[g.goal_i]?.collect && g.dwell_left === Infinity;
  }

  /** The host cannot come (A): the visitor waits out its drawn wait, then walks to the host's desk alone. */
  private unwait(ev: SimEvent, n: number) {
    const g = this.actors[ev.guest];
    if (!this.waiting(g)) return;
    this.w.warnings.push(`W_HOST_UNAVAILABLE visitor ${g.id} host ${g.script.host} at t=${timeAt(n, this.w.dt)}: the visitor goes alone`);
    g.dwell_left = Math.max(1, g.dwell_t0 + stepsOf(g.script.agenda[g.goal_i].dwell_s ?? 0, this.w.dt) - n);
  }

  /** Keyframe payload: live events (done / dropped ones are already in the event log), then the trip timers. */
  serialize(): number[] {
    const out: number[] = [this.nextId, this.dropped];
    const live = this.live.filter(isLive);
    out.push(live.length);
    const targetIndex = (id: string | undefined) => (id === undefined ? -1 : this.w.plan.targets.findIndex((t) => t.id === id));
    for (const e of live) {
      out.push(
        e.id, EVENT_KINDS.indexOf(e.kind), e.priority, EVENT_STATES.indexOf(e.state), e.room, e.nearest_to,
        e.t_start_step, e.duration_steps, e.t0_step, e.t_end_step,
        e.space ? PROGRAMME_TAGS.indexOf(e.space.tag) : -1, e.space?.capacity ?? -1, targetIndex(e.space?.target),
        e.guest, e.point ? e.point.level : -1, e.point ? e.point.p[0] : 0, e.point ? e.point.p[1] : 0,
        e.participants.length, ...e.participants, ...e.seats,
      );
    }
    out.push(...this.due, ...this.taken);
    return out;
  }

  restore(v: ArrayLike<number>, o = 0) {
    this.nextId = v[o++]; this.dropped = v[o++];
    const count = v[o++];
    this.events.clear();
    for (let k = 0; k < count; k++) {
      const id = v[o++], kind = EVENT_KINDS[v[o++]], priority = v[o++], state = EVENT_STATES[v[o++]], room = v[o++], nearest_to = v[o++];
      const t_start_step = v[o++], duration_steps = v[o++], t0_step = v[o++], t_end_step = v[o++];
      const tagI = v[o++], cap = v[o++], ti = v[o++], guest = v[o++], pl = v[o++], px = v[o++], py = v[o++], n = v[o++];
      const participants = Array.from({ length: n }, () => v[o++]), seats = Array.from({ length: n }, () => v[o++]);
      const space = tagI < 0 ? null : {
        tag: PROGRAMME_TAGS[tagI], ...(cap >= 0 ? { capacity: cap } : {}), ...(nearest_to >= 0 ? { nearest_to: this.w.plan.rooms[nearest_to].id } : {}),
        ...(ti >= 0 ? { target: this.w.plan.targets[ti].id } : {}),
      };
      const point = pl >= 0 ? { level: pl, p: [px, py] as [number, number] } : null;
      this.events.set(id, { id, kind, priority, participants, seats, space, room, nearest_to, state, t_start_step, duration_steps, t0_step, t_end_step, guest, point });
    }
    this.live = [...this.events.values()];
    for (let i = 0; i < this.due.length; i++) this.due[i] = v[o++];
    for (let i = 0; i < this.taken.length; i++) this.taken[i] = v[o++];
  }
}
