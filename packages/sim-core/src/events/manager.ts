// Event manager v1 (spec §9): planned events (meetings that wait for all participants), rule-triggered intermediate
// trips, spontaneous events fired at step n + 1, skeleton-over-spontaneous priority. Runs as step-order phase 1.
import { stepsOf, timeAt } from '../clock';
import { claimActor, isDwelling, placeGoal, releaseActor, STATE, type Actor, type ResolvedGoal, type World } from '../actor/fsm';
import { PROGRAMME_TAGS, type ProgrammeTag } from '../plan/schema';
import type { Xoshiro128 } from '../rng';
import { resolveSpace, roomOfActor } from './planned';
import { EVENT_KINDS, EVENT_STATES, PRIORITY, CHAT_DURATION_S, type EventKind, type PlannedEvent, type SimEvent, type SpawnRequest } from './types';

const TRIP_TAGS: EventKind[] = ['wc', 'cafe-kitchen', 'print-aux', 'amenity', 'parcel-room'];
const PRESENCE_HOURS_PER_DAY = 8; // A: `intermediate.per_day` counts are per 8 present hours
const MIN_PARTICIPANTS: Partial<Record<EventKind, number>> = { meeting: 2, chat: 2 };
/** Out of the building for good (departed or removed), as opposed to not yet arrived or temporarily out. */
const hasLeft = (a: Actor) => a.state === STATE.inactive && a.arrive_step === Infinity;
const isLive = (e: SimEvent) => e.state === 'pending' || e.state === 'gathering' || e.state === 'running';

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
  private tripWeights: { tag: ProgrammeTag; w: number }[];
  private tripRate: number; // trips per second while at the anchor

  constructor(w: World, actors: Actor[], rng: Xoshiro128, planned: PlannedEvent[]) {
    this.w = w; this.actors = actors; this.rng = rng;
    this.anchorRoom = Int32Array.from(actors, (a) => (a.script.anchor ? w.plan.rooms.findIndex((r) => r.id === a.script.anchor) : -1));
    const per = w.config.parameters.intermediate.per_day;
    this.tripWeights = (Object.keys(per) as ProgrammeTag[])
      .filter((tag) => (per[tag] ?? 0) > 0 && TRIP_TAGS.includes(tag as EventKind) && w.plan.rooms.some((r) => r.tag === tag))
      .map((tag) => ({ tag, w: per[tag]! }));
    this.tripRate = this.tripWeights.reduce((s, x) => s + x.w, 0) / (PRESENCE_HOURS_PER_DAY * 3600);
    for (const p of planned) this.add(p.kind, p.participants, stepsOf(p.t_start_s, w.dt), p.duration_s, p.space ?? null, PRIORITY.skeleton);
  }

  private add(kind: EventKind, participants: number[], t_start_step: number, duration_s: number, space: SimEvent['space'], priority: number): SimEvent {
    for (const id of participants) if (!this.actors[id]) throw new RangeError(`event participant ${id} is not an actor`);
    const nearest_to = space?.nearest_to !== undefined ? this.w.plan.rooms.findIndex((r) => r.id === space.nearest_to) : -1;
    if (space?.nearest_to !== undefined && nearest_to < 0) throw new RangeError(`event space.nearest_to ${space.nearest_to} not in plan`);
    const ev: SimEvent = {
      id: this.nextId++, kind, priority, participants: [...participants], seats: participants.map(() => -1), space, room: -1, nearest_to,
      state: 'pending', t_start_step, duration_steps: stepsOf(duration_s, this.w.dt), t0_step: -1, t_end_step: -1,
    };
    this.events.set(ev.id, ev);
    this.live.push(ev);
    return ev;
  }

  /** Rule-triggered event queued at step `step`: fires at step + 1, t0 = (n + 1) × dt (§9). */
  spawn(req: SpawnRequest, step: number): number {
    const dur = req.duration_s ?? (req.kind === 'chat' ? CHAT_DURATION_S : this.w.config.parameters.dwell_per_visit[req.kind as ProgrammeTag] ?? CHAT_DURATION_S);
    return this.add(req.kind, req.participants, step + 1, dur, req.space ?? null, req.priority ?? PRIORITY.spontaneous).id;
  }

  /** Goal for a held actor: its seat (or the room centroid) in the claimed room; null for in-place events. */
  goalFor(a: Actor): ResolvedGoal | null {
    const ev = this.events.get(a.event);
    if (!ev || ev.room < 0) return null;
    return placeGoal(this.w, ev.seats[ev.participants.indexOf(a.id)] ?? -1, ev.room);
  }

  /** Phase 1 of step n: intermediate-trip rule, then every event due. */
  step(n: number) {
    if (this.tripRate > 0) for (const a of this.actors) this.tripRule(a, n);
    for (const ev of this.live) {
      if (ev.state === 'pending' && ev.t_start_step <= n) this.fire(ev, n);
      if (ev.state === 'gathering') this.gather(ev, n);
      if (ev.state === 'running' && n >= ev.t_end_step) this.finish(ev, n, false);
    }
    this.live = this.live.filter(isLive);
  }

  private tripRule(a: Actor, n: number) {
    const anchor = this.anchorRoom[a.id];
    if (anchor < 0 || a.script.trips === false || a.event >= 0 || !isDwelling(a.state) || a.dwell_room !== anchor) return;
    if (a.next_trip_step < 0) { a.next_trip_step = n + stepsOf(-Math.log(1 - this.rng.float()) / this.tripRate, this.w.dt); return; }
    if (n < a.next_trip_step) return;
    let u = this.rng.float() * this.tripWeights.reduce((s, x) => s + x.w, 0), tag = this.tripWeights[this.tripWeights.length - 1].tag;
    for (const t of this.tripWeights) { u -= t.w; if (u < 0) { tag = t.tag; break; } }
    a.next_trip_step = -1;
    this.spawn({ kind: tag as EventKind, participants: [a.id], space: { tag, nearest_to: this.w.plan.rooms[anchor].id } }, n);
  }

  private fire(ev: SimEvent, n: number) {
    const w = this.w;
    const keep: number[] = [];
    for (const id of ev.participants) {
      const a = this.actors[id];
      if (hasLeft(a)) { w.warnings.push(`W_EVENT_PARTICIPANT_ABSENT event ${ev.id} (${ev.kind}) actor ${id} at t=${timeAt(n, w.dt)}`); continue; } // a late arrival is waited for
      if (a.event >= 0) {
        const other = this.events.get(a.event)!;
        if (ev.priority > other.priority) {
          // Skeleton beats spontaneous: a running event is cut (recorded, interrupted); one still gathering never started
          // (t0 unset), so it is dropped rather than recorded with t0 < 0 (audit item 1).
          if (other.state === 'running') this.finish(other, n, true);
          else this.drop(other, n, `pre-empted by event ${ev.id} (${ev.kind}) before it started`);
        }
        else if (ev.priority < other.priority || ev.priority === PRIORITY.spontaneous) { this.drop(ev, n, `actor ${id} busy with event ${other.id} (${other.kind})`); return; }
        else continue; // two skeleton events: the earlier one keeps the actor (A)
      }
      keep.push(id);
    }
    ev.seats = keep.map((id) => ev.seats[ev.participants.indexOf(id)]);
    ev.participants = keep;
    if (keep.length < (MIN_PARTICIPANTS[ev.kind] ?? 1)) { this.drop(ev, n, `${keep.length} participant(s) left`); return; }
    if (ev.space) {
      const s = resolveSpace(w, this.actors, this.live, ev);
      if (!s) { this.drop(ev, n, `no free ${ev.space.tag} reachable (W_EVENT_NO_SPACE)`); return; }
      ev.room = s.room; ev.seats = s.seats; ev.state = 'gathering';
      for (const id of keep) claimActor(w, this.actors[id], ev.id, n);
      this.gather(ev, n);
    } else {
      for (const id of keep) { const a = this.actors[id]; a.event = ev.id; a.next_trip_step = -1; }
      ev.room = roomOfActor(w, this.actors[keep[0]]);
      ev.t0_step = n; ev.t_end_step = n + ev.duration_steps; ev.state = 'running';
    }
  }

  /** A space event starts when every participant dwells at it; t0 = the last arrival (§13 P3). */
  private gather(ev: SimEvent, n: number) {
    const w = this.w;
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
      kind: 'event', event_id: `${ev.kind}-${ev.id}`, event_kind: ev.kind, participants: [...ev.participants],
      t0: timeAt(ev.t0_step, w.dt), t1: timeAt(n, w.dt), space: w.plan.rooms[ev.room]?.id ?? '', ...(interrupted ? { interrupted: true } : {}),
    });
    for (const id of ev.participants) {
      const a = this.actors[id];
      if (a.event !== ev.id) continue;
      if (ev.space) releaseActor(w, a, n); else a.event = -1;
    }
    ev.state = 'done';
  }

  private drop(ev: SimEvent, n: number, why: string) {
    for (const id of ev.participants) { const a = this.actors[id]; if (a.event === ev.id) releaseActor(this.w, a, n); }
    ev.state = 'dropped'; this.dropped++;
    this.w.warnings.push(`W_EVENT_DROPPED event ${ev.id} (${ev.kind}) at t=${timeAt(n, this.w.dt)}: ${why}`);
  }

  /** Keyframe payload: live events only (done / dropped ones are already in the event log). */
  serialize(): number[] {
    const out: number[] = [this.nextId, this.dropped];
    const live = this.live.filter(isLive);
    out.push(live.length);
    for (const e of live) {
      out.push(
        e.id, EVENT_KINDS.indexOf(e.kind), e.priority, EVENT_STATES.indexOf(e.state), e.room, e.nearest_to,
        e.t_start_step, e.duration_steps, e.t0_step, e.t_end_step,
        e.space ? PROGRAMME_TAGS.indexOf(e.space.tag) : -1, e.space?.capacity ?? -1, e.participants.length,
        ...e.participants, ...e.seats,
      );
    }
    return out;
  }

  restore(v: ArrayLike<number>, o = 0) {
    this.nextId = v[o++]; this.dropped = v[o++];
    const count = v[o++];
    this.events.clear();
    for (let k = 0; k < count; k++) {
      const id = v[o++], kind = EVENT_KINDS[v[o++]], priority = v[o++], state = EVENT_STATES[v[o++]], room = v[o++], nearest_to = v[o++];
      const t_start_step = v[o++], duration_steps = v[o++], t0_step = v[o++], t_end_step = v[o++];
      const tagI = v[o++], cap = v[o++], n = v[o++];
      const participants = Array.from({ length: n }, () => v[o++]), seats = Array.from({ length: n }, () => v[o++]);
      const space = tagI < 0 ? null : { tag: PROGRAMME_TAGS[tagI], ...(cap >= 0 ? { capacity: cap } : {}), ...(nearest_to >= 0 ? { nearest_to: this.w.plan.rooms[nearest_to].id } : {}) };
      this.events.set(id, { id, kind, priority, participants, seats, space, room, nearest_to, state, t_start_step, duration_steps, t0_step, t_end_step });
    }
    this.live = [...this.events.values()];
  }
}
