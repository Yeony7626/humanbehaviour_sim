// Day stories (owner 2026-11-03, row "Owner reorder": the quiet front door "with day stories"; mockup
// docs/design/mockups/day-stories.html): one person's simulated day written by fixed rules from the run's own event log
// (dwell, queue, encounter, event, door_crossing) and its 1 s trajectory store. No AI: the same run always gives the same
// story, and every line is a logged record. Roles and arrival entrances are the §8 population the sim itself generated.
import { createStreams, generatePopulation, isBoundedOfficeEmployee, officeDaySchedule, type OfficeDaySchedule, type EventRecord, type LevelMeta, type Plan, type RunConfig, type TrajectoryStore } from '@behavior-sim/sim-core';
import { hhmm } from '../../charts/core';
import { elementName } from '../design/model';
import { roomLabel, verticalName } from '../names';
import { howLong, roomAt } from './derive';

export type Role = 'occupant' | 'visitor' | 'staff' | 'customer';
export interface Person { id: number; role?: Role; entrance?: string; impaired?: boolean; always_lift?: boolean; stepFreeRequired?: boolean; /** Planned clock schedule; actual moments remain in the event/trajectory record. */ officeDay?: OfficeDaySchedule }

/** The run's people in actor-id order (§5): the scripted list, else the §8 generator on fresh streams of the run seed,
 *  the call the sim makes and `populationHash` repeats (read-only, as the What-if pairing already does in the UI). */
export function roster(plan: Plan, cfg: RunConfig): Person[] {
  const actors = cfg.population.actors.length ? cfg.population.actors : generatePopulation(plan, cfg, createStreams(cfg.run.seed)).actors;
  return actors.map((a, id) => {
    const officeDay = isBoundedOfficeEmployee(plan, cfg, a) ? officeDaySchedule(cfg, id) : null;
    return { id, role: a.role, entrance: a.entrance, impaired: !!a.impaired, always_lift: !!a.always_lift,
      stepFreeRequired: !!a.always_lift || (!!a.impaired && cfg.parameters.vertical.stair_share.impaired_always_lift), ...(officeDay ? { officeDay } : {}) };
  });
}

type Dwell = Extract<EventRecord, { kind: 'dwell' }>;
type Queue = Extract<EventRecord, { kind: 'queue' }>;
type Encounter = Extract<EventRecord, { kind: 'encounter' }>;
type Planned = Extract<EventRecord, { kind: 'event' }>;
type Crossing = Extract<EventRecord, { kind: 'door_crossing' }>;
/** One person's records. */
export interface PersonLog { dwell: Dwell[]; queue: Queue[]; enc: Encounter[]; ev: Planned[]; crossings?: Crossing[] }

/** Every person's records, indexed once (copresence and candidate encounters are not story lines). */
export function indexLog(events: readonly EventRecord[]): Map<number, PersonLog> {
  const m = new Map<number, PersonLog>();
  const of = (id: number) => m.get(id) ?? m.set(id, { dwell: [], queue: [], enc: [], ev: [] }).get(id)!;
  for (const e of events) {
    if (e.kind === 'dwell') of(e.actor).dwell.push(e);
    else if (e.kind === 'queue') of(e.actor).queue.push(e);
    else if (e.kind === 'encounter' && (e.encounter === 'chance' || e.encounter === 'planned')) { of(e.a).enc.push(e); of(e.b).enc.push(e); }
    else if (e.kind === 'event') for (const p of e.participants) of(p).ev.push(e);
    else if (e.kind === 'door_crossing') (of(e.actor).crossings ??= []).push(e);
  }
  return m;
}

/** Per person: metres walked (1 s walker samples on one level, gaps not bridged) and first / last moment on the floor. */
export function walkedBy(traj: TrajectoryStore): Map<number, { m: number; first: number; last: number }> {
  const out = new Map<number, { m: number; first: number; last: number }>(), prev = new Map<number, [number, number, number, number]>();
  for (let k = 0; k < traj.t.length && k + 1 < traj.off.length; k++) for (let i = traj.off[k]; i < traj.off[k + 1]; i++) {
    const id = traj.id[i], t = traj.t[k], x = traj.x[i], y = traj.y[i], lv = traj.lv[i];
    const o = out.get(id) ?? out.set(id, { m: 0, first: t, last: t }).get(id)!, p = prev.get(id);
    if (p && p[3] === lv && t - p[0] <= 1.5 * traj.sample_s) o.m += Math.hypot(x - p[1], y - p[2]);
    o.last = t; prev.set(id, [t, x, y, lv]);
  }
  const d = traj.dwell;
  for (let j = 0; j < d.n; j++) {
    const o = out.get(d.id[j]) ?? out.set(d.id[j], { m: 0, first: d.t0[j], last: d.t1[j] }).get(d.id[j])!;
    o.first = Math.min(o.first, d.t0[j]); o.last = Math.max(o.last, d.t1[j]);
  }
  return out;
}

export type LineKind = 'arrive' | 'leave' | 'desk' | 'wc' | 'cafe' | 'print' | 'lunch' | 'meeting' | 'visit' | 'stay' | 'wait' | 'chance' | 'planned';
export interface Line { t: number; clock: string; kind: LineKind; text: string; room?: string; /** Back to the desk after this. */ back?: boolean }

export interface Story {
  id: number; role?: Role;
  desk?: { target: string; room: string };
  lines: Line[];
  /** Rooms stayed in other than the desk room, in the order first visited. */
  visited: string[];
  /** Rooms passed through without stopping, most first. */
  through: [string, number][];
  walked_m: number; trips: number; waited_s: number; chance: number; planned: number;
  /** A few words for the list of people; one sentence on what stands out in this day ('' when no rule fires). */
  hook: string; shows: string;
}

export interface StoryCtx {
  plan: Plan; start_s: number; duration_s: number; levels: readonly LevelMeta[]; people: readonly Person[];
  log: Map<number, PersonLog>; throughBy: Map<number, Map<string, number>>; walked: Map<number, { m: number; first: number; last: number }>;
}

/** A wait this long gets its own line (shorter door-token waits only count towards "waiting"). */
const WAIT_LINE_S = 5;
const ROLE_NAME: Record<Role, string> = { occupant: 'Occupant', visitor: 'Visitor', staff: 'Staff', customer: 'Customer' };
/** "Person 0 · Occupant"; "Person 0" for a scripted person without a role. */
export const personName = (id: number, r?: Role) => (r ? `Person ${id} · ${ROLE_NAME[r]}` : `Person ${id}`);

/** A room in a sentence: "PO-EN-N1 (private office)", "Women's WC", "Coffee Bar". */
export function prose(plan: Plan, id: string): string {
  const r = plan.rooms.find((x) => x.id === id);
  if (!r) return id;
  const l = roomLabel(r);
  return l.code ? `${l.code} (${l.name.toLowerCase()})` : l.name;
}

const kindOf = (plan: Plan, id: string) => (plan.doors.some((d) => d.id === id) ? 'door' : plan.service_points.some((p) => p.id === id) ? 'service' : id.includes(':') ? 'lift' : 'stair');
/** The plain name of a queue point: "lift A3", "Coffee Bar door", "Reception service point". */
export const queueName = (plan: Plan, id: string) => elementName(plan, { id, kind: kindOf(plan, id), label: id });
/** "for lift A3", "at the Coffee Bar door", "at the Reception service point". */
function waitPlace(plan: Plan, id: string): string {
  const k = kindOf(plan, id);
  return k === 'lift' || k === 'stair' ? `for ${queueName(plan, id)}` : `at the ${queueName(plan, id)}`;
}
/** " by lift A2", " through the Lobby door", '' (the entrance the person arrived by). */
function arrivedBy(plan: Plan, entrance?: string): string {
  const e = entrance ? plan.entrances.find((x) => x.id === entrance) : undefined;
  if (e?.vertical_link) return ` by ${verticalName(plan, e.vertical_link, e.level)}`;
  if (e?.door) return ` through the ${elementName(plan, { id: e.door, kind: 'door', label: e.door })}`;
  return '';
}
/** Centre of walk-grid cell i of a level (row-major from the grid origin, spec §3). */
const cellPoint = (m: LevelMeta, i: number): [number, number] => [m.origin_xy[0] + ((i % m.cols) + 0.5) * m.cell_m, m.origin_xy[1] + (Math.floor(i / m.cols) + 0.5) * m.cell_m];

/** The day of person `id`, line by line. */
export function dayStory(ctx: StoryCtx, id: number): Story {
  const { plan } = ctx, r = ctx.log.get(id) ?? { dwell: [], queue: [], enc: [], ev: [] }, person = ctx.people[id];
  const rooms = new Map(plan.rooms.map((x) => [x.id, x])), targets = new Map(plan.targets.map((x) => [x.id, x]));
  const lines: (Line & { ret?: boolean })[] = [];
  const add = (t: number, kind: LineKind, text: string, room?: string, ret?: boolean) => lines.push({ t, clock: hhmm(ctx.start_s + t), kind, text, room, ret });
  // The desk: the desk this person sits at most often (assigned by default; hot-desk days may vary). A visitor sits at
  // the host's desk, which is not theirs.
  const sits = new Map<string, number>();
  if (person?.role !== 'visitor') for (const d of r.dwell) if (d.target && targets.get(d.target)?.type === 'desk') sits.set(d.target, (sits.get(d.target) ?? 0) + 1);
  const deskId = [...sits].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  const desk = deskId ? { target: deskId, room: targets.get(deskId)!.room } : undefined;
  const w = ctx.walked.get(id);
  if (w) add(w.first, 'arrive', person?.officeDay && person.officeDay.arrival_clock_s < ctx.start_s
    ? w.first <= 1.5 ? 'Already present when recording begins.' : 'First observed on the floor; the planned arrival was before recording began.'
    : `Arrives on the floor${arrivedBy(plan, person?.entrance)}.`);
  const lunches = r.ev.filter(event => event.event_kind === 'lunch' && !event.dropped && event.t1 > event.t0);
  for (const lunch of lunches) {
    const start = Math.max(0, lunch.t0), end = Math.min(ctx.duration_s, lunch.t1);
    if (end <= start) continue;
    const room = rooms.has(lunch.space) ? lunch.space : undefined;
    const where = room ? `in ${prose(plan, room)}` : lunch.space === 'outside' ? 'outside the building' : 'at the recorded location';
    const planned = person?.officeDay;
    const partial = lunch.t0 < 0 || lunch.t1 > ctx.duration_s || !!planned && (planned.lunch_start_clock_s < ctx.start_s || planned.lunch_end_clock_s > ctx.start_s + ctx.duration_s);
    add(start, 'lunch', `Lunch ${where}, ${howLong(end - start)} recorded${partial ? ' (partial interval; recording does not cover the whole lunch)' : ''}${lunch.interrupted ? ' (interrupted)' : ''}.`, room);
  }
  let trips = 0, seenDesk = false;
  const visited: string[] = [], meetings: { room: string; t0: number; t1: number }[] = [];
  for (const d of r.dwell) {
    const name = prose(plan, d.room), long = howLong(d.t1 - d.t0), seat = d.posture === 'sitting' ? 'seated' : 'standing';
    if (lunches.some(lunch => lunch.space === d.room && d.t0 >= lunch.t0 && d.t0 < lunch.t1)) continue;
    if (desk && d.target === desk.target) { add(d.t0, 'desk', `Sits down at the desk in ${name}.`, d.room, seenDesk); seenDesk = true; continue; }
    trips++;
    if (d.room !== desk?.room && !visited.includes(d.room)) visited.push(d.room);
    const ev = r.ev.find((e) => e.space === d.room && e.t0 < d.t1 && e.t1 > d.t0);
    const kind = ev?.event_kind ?? rooms.get(d.room)?.tag;
    if (kind === 'wc') add(d.t0, 'wc', `Washroom (${name}), ${long}.`, d.room);
    else if (kind === 'cafe-kitchen') add(d.t0, 'cafe', `${name}, ${long}, ${seat}.`, d.room);
    else if (kind === 'print-aux') add(d.t0, 'print', `Printer at ${name}, ${long}.`, d.room);
    else if (kind === 'lunch') continue; // The event above owns the recorded lunch interval, including desk/outside lunch.
    else if (kind === 'meeting') { const o = (ev?.participants.length ?? 1) - 1; meetings.push({ room: d.room, t0: d.t0, t1: d.t1 }); add(d.t0, 'meeting',`Meeting in ${name}${o > 0 ? ` with ${o} other${o > 1 ? 's' : ''}` : ''}, ${long}.`, d.room); }
    else if (kind === 'visit') add(d.t0, 'visit', `Visit in ${name}, ${long}.`, d.room);
    else add(d.t0, 'stay', `${d.posture === 'sitting' ? 'Sits' : 'Stands'} in ${name}, ${long}.`, d.room);
  }
  let waited_s = 0;
  for (const q of r.queue) {
    const s = q.t_served - q.t_join;
    waited_s += s;
    if (s >= WAIT_LINE_S) add(q.t_join, 'wait', `Waits ${howLong(s)} ${waitPlace(plan, q.queue)}.`);
  }
  let chance = 0, planned = 0;
  const metIn = new Map<string, number>();
  for (const e of r.enc) {
    const other = e.a === id ? e.b : e.a, meta = ctx.levels.find((l) => l.id === e.level);
    const room = meta ? roomAt(plan, e.level, ...cellPoint(meta, e.cell)) : undefined;
    const where = room ? ` in ${prose(plan, room.id)}` : '', who = `Person ${other}${ctx.people[other]?.role ? ` (${ctx.people[other].role})` : ''}`;
    if (e.encounter === 'chance') { chance++; if (room) metIn.set(room.id, (metIn.get(room.id) ?? 0) + 1); add(e.t0, 'chance', `Bumps into ${who}${where}, ${howLong(e.t1 - e.t0)}.`, room?.id); }
    else {
      planned++;
      // A planned encounter inside one of this person's meetings is that meeting: counted, no line of its own.
      if (!(room && meetings.some((m) => m.room === room.id && e.t0 < m.t1 && e.t1 > m.t0))) add(e.t0, 'planned', `Meets ${who} as planned${where}, ${howLong(e.t1 - e.t0)}.`, room?.id);
    }
  }
  if (person?.officeDay) {
    // A disappearing trajectory can be a missing route; it does not prove an exit. Typical-floor lift exits
    // have no dedicated ordinary event, so only an actual outward entrance crossing confirms departure here.
    const exits = (r.crossings ?? []).filter(crossing => {
      const door = plan.doors.find(door => door.id === crossing.door);
      return door?.rooms[crossing.dir === 'ab' ? 1 : 0] === 'outside' && plan.entrances.some(entry => entry.door === crossing.door)
        && ctx.start_s + crossing.t >= person.officeDay!.departure_clock_s - 2 && crossing.t <= ctx.duration_s;
    });
    const lastExit = exits.sort((a, b) => a.t - b.t).at(-1);
    if (lastExit) add(lastExit.t, 'leave', 'Leaves through the recorded exit.');
    else if (w) {
      if (w.last < ctx.duration_s - 60) add(w.last, 'stay', 'Last observed on the floor. A final exit is not confirmed by the recorded events.');
      else add(ctx.duration_s, 'stay', 'Recording ends. Departure not observed.');
    }
  } else if (w && w.last < ctx.duration_s - 60) add(w.last, 'leave', 'Leaves the floor.');
  const order = (k: LineKind) => (k === 'arrive' ? -1 : k === 'leave' ? 1 : 0);
  lines.sort((a, b) => a.t - b.t || order(a.kind) - order(b.kind));
  // A return to the desk folds into the line before it ("→ back to desk", as in the mockup).
  const out: Line[] = [];
  for (const l of lines) {
    if (l.ret) { if (out.length && out[out.length - 1].kind !== 'desk') out[out.length - 1].back = true; continue; }
    const { ret: _, ...line } = l;
    out.push(line);
  }
  const through = [...(ctx.throughBy.get(id) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const top = through.find(([room]) => !rooms.get(room)?.is_circulation);
  const metTop = [...metIn].sort((a, b) => b[1] - a[1])[0];
  const walked_m = Math.round(w?.m ?? 0);
  const hook = top && top[1] >= 10 ? `crosses ${prose(plan, top[0])} ${top[1]}×` : chance >= 8 ? `${chance} chance meetings`
    : waited_s >= 30 ? `waits ${howLong(waited_s)} in all` : person?.role === 'visitor' ? 'a short visit' : `${trips} trip${trips === 1 ? '' : 's'}`;
  const shows = top && top[1] >= 10 && desk ? `To reach the desk in ${prose(plan, desk.room)}, this person walks through ${prose(plan, top[0])} ${top[1]} times a day without stopping.${rooms.get(top[0])?.tag === 'wc' ? ' Model note: real people may avoid cutting through a washroom.' : ''}`
    : chance >= 8 && metTop ? `${chance} chance meetings, ${metTop[1]} of them in ${prose(plan, metTop[0])}.`
    : person?.role === 'visitor' && visited.length ? `A visit that stays in ${visited.map((v) => prose(plan, v)).join(' and ')}.`
    : waited_s >= 60 ? `${howLong(waited_s)} of waiting in all.` : '';
  return { id, role: person?.role, desk, lines: out, visited, through, walked_m, trips, waited_s, chance, planned, hook, shows };
}

/** People who stayed in a room, most stays there first. */
export function cameTo(log: Map<number, PersonLog>, room: string): number[] {
  const n = new Map<number, number>();
  for (const [id, r] of log) for (const d of r.dwell) if (d.room === room) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
}

/**
 * Model notes kept on screen (owner 2026-11-03: "model caveats stay visible"): the known model gaps of the reorder row,
 * counted on this run where the log can count them. Each is [short, sentence].
 */
export function modelNotes(plan: Plan, people: readonly Person[], log: Map<number, PersonLog>): [string, string][] {
  const out: [string, string][] = [];
  const came = people.filter((p) => p.role === 'occupant' && log.has(p.id));
  const meetings = new Set<string>(), lunch = new Set<number>();
  for (const [id, r] of log) for (const e of r.ev) { if (e.event_kind === 'meeting') meetings.add(e.event_id); if (e.event_kind === 'lunch') lunch.add(id); }
  if (came.length) {
    out.push([`${meetings.size} meeting${meetings.size === 1 ? '' : 's'} all day`, `Only ${meetings.size} meeting${meetings.size === 1 ? '' : 's'} all day for ${came.length} people at desks: meeting generation is a known model gap, so meeting rooms read emptier than they are.`]);
    const boundedMissing = came.filter(p => p.officeDay && !lunch.has(p.id)).length;
    if (boundedMissing) out.push([`${boundedMissing} planned lunches not recorded`, `${boundedMissing} people at desks have a planned lunch that is not recorded here. Check the observation window and run warnings before inferring that they skipped lunch.`]);
    const none = came.filter((p) => !p.officeDay && !lunch.has(p.id)).length;
    if (none) out.push([`${none} of ${came.length} without lunch`, `${none} of ${came.length} people at desks have no lunch in this day: lunch is a known model gap, so midday use of the café is low.`]);
  }
  if (plan.rooms.some((r) => r.tag === 'wc')) out.push(['WCs not split', 'WCs: the model has no men / women split and one standing point per washroom, so WC visits and chance meetings there are not reliable yet.']);
  if (plan.rooms.some((r) => r.tag === 'cafe-kitchen' || r.tag === 'wc')) out.push(['no stalls or appliances', 'WC stalls and kitchen appliances are not yet places people wait for, so no queue forms there.']);
  return out;
}
