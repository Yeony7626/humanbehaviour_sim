// Pencil notes (owner 2026-11-03: "Four, scaled by people", and the three refinements sent with "Send them"; mockup
// docs/design/mockups/notes-rule.html): at most five plain facts beside the plan, one per room, the ones involving the
// most people first. Each says what happened, never a grade, with a model note where a known model gap applies. The
// count thresholds grow with the people on the floor that day, so small and large plans behave alike.
import type { EventRecord, Plan, Room } from '@behavior-sim/sim-core';
import { roomLabel } from '../names';
import { howLong, type QuietDay } from './derive';
import { queueName } from './stories';

/** The four kinds' thresholds, per person on the floor (A: the parent session's suggested values; the owner set the
 *  kinds, the scaling, at most five and one per room). */
export const NOTE_RULE = { throughPerPerson: 1, throughVsStays: 2, visitsPerPerson: 0.5, pairRatio: 1.8, wait_s: 60, max: 5 } as const;

export interface Note {
  room: string;
  /** 1 walked through, not stayed in · 2 shared room at its busiest · 3 uneven pair · 4 a wait over a minute. */
  kind: 1 | 2 | 3 | 4;
  /** People the fact involves (the ranking). */
  people: number;
  text: string; sub: string;
}

/** Rooms judged at their busiest (kind 2): shared rooms people go to (owner 2026-11-03: at peak, never "underused"). */
const SHARED = new Set(['cafe-kitchen', 'meeting', 'amenity']);
/** Rooms people arrive through: passing through is their job, so never a kind-1 note (as in the approved mockup). */
const ARRIVAL = new Set(['reception', 'lobby', 'parkade-lobby']);

/** A room in a note: its code, else its name without the "(…)" place words: "Coffee Bar", "Women's WC", "Open Plan". */
export const noteName = (r: Room) => { const l = roomLabel(r); return l.code || l.name.replace(/\s*\([^)]*\)/g, ''); };

/** The room a queue point stands in: a door's room that is not circulation, a service point's, a lift or stair stop's. */
function queueRoom(plan: Plan, id: string): string | undefined {
  const d = plan.doors.find((x) => x.id === id);
  if (d) return d.rooms.find((r) => plan.rooms.some((x) => x.id === r && !x.is_circulation)) ?? d.rooms[0];
  const sp = plan.service_points.find((x) => x.id === id);
  if (sp) return plan.targets.find((t) => t.id === sp.target)?.room;
  const [link, level] = id.split(':'), v = plan.vertical_links.find((x) => x.id === link);
  return (v?.stops.find((s) => s.level === level) ?? v?.stops[0])?.room;
}

/** The notes of one level; `people` = everyone who arrived on the floor that day. */
export function pencilNotes(plan: Plan, day: QuietDay, events: readonly EventRecord[], level: string, people: number): Note[] {
  const R = NOTE_RULE, n = Math.max(1, people), byId = new Map(plan.rooms.map((r) => [r.id, r]));
  const rooms = plan.rooms.filter((r) => r.level === level), cands: Note[] = [];
  const name = (id: string) => { const r = byId.get(id); return r ? noteName(r) : id; };
  for (const r of rooms) {
    const f = day.rooms.get(r.id), p = day.passes.get(r.id);
    if (!f) continue;
    // 1 · Walked through, not stayed in: a room that is not circulation, crossed without a stay ≥ 1 per person and ≥ 2× its stays.
    if (!r.is_circulation && !ARRIVAL.has(r.tag) && p && p.n >= R.throughPerPerson * n && p.n >= R.throughVsStays * f.visits) {
      const top = [...p.pairs].filter(([k]) => { const [a, b] = k.split('|'); return a !== b; }).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      const where = top ? ` · mostly between ${top[0].split('|').map(name).join(' and ')}` : '';
      cands.push({ room: r.id, kind: 1, people: p.people.size, text: `walked through ${p.n}× a day, nobody stopping`,
        sub: `${p.people.size} people, ${f.visits} stays${where}${r.tag === 'wc' ? ' · model note: real people may avoid cutting through a washroom' : ''}` });
    }
    // 2 · A shared room at its busiest: ≥ 0.5 visits per person; its busiest hour and most people at once.
    if (SHARED.has(r.tag) && f.visits >= R.visitsPerPerson * n) {
      const h = day.hour0 + f.byHour.indexOf(Math.max(...f.byHour));
      cands.push({ room: r.id, kind: 2, people: f.people, text: `busiest ${h}–${h + 1}, at most ${f.peak}${r.capacity > 0 ? ` of ${r.capacity} places` : ' at once'}`,
        sub: `${f.visits} visits by ${f.people} people${r.tag === 'meeting' ? ' · model note: few meetings generated yet' : ''}` });
    }
  }
  // 3 · Uneven pair: a kind with exactly two rooms on the level, the busier ≥ 1.8× the other and ≥ 0.5 visits per person.
  const byTag = new Map<string, Room[]>();
  for (const r of rooms) byTag.set(r.tag, [...(byTag.get(r.tag) ?? []), r]);
  for (const [tag, rs] of byTag) {
    if (rs.length !== 2) continue;
    const [a, b] = rs.map((r) => ({ r, f: day.rooms.get(r.id)! })).sort((x, y) => y.f.visits - x.f.visits);
    if (a.f.visits < R.visitsPerPerson * n || a.f.visits < R.pairRatio * b.f.visits) continue;
    cands.push({ room: a.r.id, kind: 3, people: a.f.people, text: `${a.f.visits} visits here, ${b.f.visits} to ${noteName(b.r)}`,
      sub: tag === 'wc' ? 'model note: no men / women split yet' : `${a.f.people} people` });
  }
  // 4 · A wait over a minute in one queue (lift, door, counter), on the room the queue stands in.
  const waits = new Map<string, { k: number; longest: number; people: Set<number>; at: string }>();
  for (const e of events) {
    if (e.kind !== 'queue' || e.t_served - e.t_join <= R.wait_s) continue;
    const room = queueRoom(plan, e.queue);
    if (!room || byId.get(room)?.level !== level) continue;
    const w = waits.get(room) ?? waits.set(room, { k: 0, longest: 0, people: new Set(), at: queueName(plan, e.queue) }).get(room)!;
    w.k++; w.longest = Math.max(w.longest, e.t_served - e.t_join); w.people.add(e.actor);
  }
  for (const [room, w] of waits) cands.push({ room, kind: 4, people: w.people.size, text: `waited over a minute ${w.k} time${w.k === 1 ? '' : 's'}, longest ${howLong(w.longest)}`, sub: `${w.people.size} people · at ${w.at}` });
  // At most five, one per room, the most people first.
  cands.sort((a, b) => b.people - a.people || a.kind - b.kind || (a.room < b.room ? -1 : 1));
  const out: Note[] = [];
  for (const c of cands) if (out.length < R.max && !out.some((o) => o.room === c.room)) out.push(c);
  return out;
}
