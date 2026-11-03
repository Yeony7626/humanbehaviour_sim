// Trip purpose (P6 legibility fix "walker trails", owner 2026-10-19): what the actor is walking for, read from the
// route it is following and the event holding it. Read-only: field reads only, no goal resolution (goalOf / the event
// manager's goalFor may claim space), no RNG, so observing purposes never changes a run.
import type { Plan, ProgrammeTag } from '../plan/schema';
import { STATE, type Actor } from '../actor/fsm';
import { Q } from '../movement/queue';
import type { EventKind } from '../events/types';
import { LIBRARY } from '../programmes/library';
import { entryOf, purposeNames } from '../programmes/views';

/** Purpose codes (index = code). 0 = not on the floor. */
export const PURPOSES = ['none', 'desk', 'cafe', 'wc', 'meeting', 'core', 'out', 'visitor', 'other'] as const;
export type Purpose = (typeof PURPOSES)[number];
export const PURPOSE = Object.fromEntries(PURPOSES.map((p, i) => [p, i])) as Record<Purpose, number>;

/** Legend wording per purpose: the office entry's `purpose_label` (owner 2026-10-22, D1–D10, step 2; §11.5: PURPOSE_LABEL
 *  stays the office table). */
export const PURPOSE_LABEL: Record<Purpose, string> = Object.fromEntries(PURPOSES.map((p) => [p, entryOf(LIBRARY, 'office').judge.purpose_label[p]])) as Record<Purpose, string>;

/** Purpose per tag from the built-in library's space records (A; today's map). */
const TAG_PURPOSE = purposeNames(LIBRARY);
/** Destination room tag → purpose (A). */
export function purposeOfTag(tag: ProgrammeTag | undefined): number {
  if (tag === undefined) return PURPOSE.out;
  const p = TAG_PURPOSE[tag];
  return p !== undefined && p in PURPOSE ? PURPOSE[p as Purpose] : PURPOSE.other;
}

/** Event kind → purpose (A): lunch counts as "out / lunch" wherever it is eaten; a host's `visit` as visitor. */
export function purposeOfEvent(kind: EventKind | undefined): number {
  switch (kind) {
    case 'wc': return PURPOSE.wc;
    case 'cafe-kitchen': return PURPOSE.cafe;
    case 'meeting': return PURPOSE.meeting;
    case 'lunch': return PURPOSE.out;
    case 'visit': return PURPOSE.visitor;
    case undefined: return PURPOSE.none;
    default: return PURPOSE.other;
  }
}

/**
 * Purpose of one actor now (A):
 * - not on the floor → none; a visitor → visitor (all its trips);
 * - in a vertical element (riding, on a stair, waiting at a lift stop) → core;
 * - held by an event → the event's purpose;
 * - else the destination room of the route it follows (`route_dest`, −1 = leaving the building → out);
 * - walking on a level other than the destination's (an inter-floor trip inside the building) → core.
 */
export function purposeOf(plan: Plan, a: Actor, eventKind?: EventKind): number {
  if (a.state === STATE.inactive) return PURPOSE.none;
  if ((a.script.role ?? 'occupant') === 'visitor') return PURPOSE.visitor;
  if (a.state === STATE.ramp || a.state === STATE.riding || a.state === STATE.stair || (a.state === STATE.queued && (a.q_kind === Q.elevator || a.q_kind === Q.stair))) return PURPOSE.core;
  const ev = a.event >= 0 ? purposeOfEvent(eventKind) : PURPOSE.none;
  if (ev !== PURPOSE.none) return ev;
  if (a.route_dest < 0) return PURPOSE.out;
  const room = plan.rooms[a.route_dest];
  const p = purposeOfTag(room?.tag);
  if (a.route_to_level !== a.level && (a.state === STATE.moving || a.state === STATE.routing || a.state === STATE.queued)) return PURPOSE.core;
  return p;
}
