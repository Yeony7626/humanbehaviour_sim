// Access groups (spec §1.4 "Access groups"; owner 2026-10-22, D1–D10, step 3, D3). One derived function decides admission:
// `admits(space, actor, invitations)`. Routing feasibility (actor/route.ts), the §9 space query (events/planned.ts), the
// access-controlled door and the §11.4.5 relevant set all read it. The ladder `room.access ≤ actor.access` is its exact
// legacy case: a legacy actor holds exactly {its class}; a legacy room's groups are {classes ≥ L} ∪ extra_groups[tag], and
// no legacy actor holds an extra group. Pure; writes nothing into the plan.
import { ACCESS_CLASSES, ACCESS_GROUPS, type AccessClass, type AccessGroup, type Plan, type ProgrammeTag, type Room, type Zone } from './schema';
import { LIBRARY } from '../programmes/library';
import type { ProgrammeLibrary } from '../programmes/types';
import { spaceRecords } from '../programmes/views';

/** An actor for admission: its class, and its groups (absent = exactly {its class}, a legacy actor). */
export interface AccessActor { access: AccessClass; groups?: readonly AccessGroup[] }

interface Tables { extra: Map<ProgrammeTag, AccessGroup[]>; tagGroups: Map<ProgrammeTag, { access: AccessClass; groups: AccessGroup[] }>; pop: Map<string, AccessGroup[]> }
const cache = new WeakMap<object, Tables>();
function tables(lib: ProgrammeLibrary): Tables {
  let t = cache.get(lib);
  if (t) return t;
  t = { extra: new Map(), tagGroups: new Map(), pop: new Map() };
  for (const e of lib.entries) {
    for (const [tag, gs] of Object.entries(e.who_may_enter?.extra_groups ?? {})) t.extra.set(tag as ProgrammeTag, [...(t.extra.get(tag as ProgrammeTag) ?? []), ...(gs ?? [])]);
    for (const [pid, gs] of Object.entries(e.who_may_enter?.population_groups ?? {})) t.pop.set(pid, [...gs]);
  }
  for (const [tag, s] of spaceRecords(lib)) if (s.groups) t.tagGroups.set(tag, { access: s.access, groups: [...s.groups] });
  cache.set(lib, t);
  return t;
}

const rank = (c: string) => ACCESS_CLASSES.indexOf(c as AccessClass);

/**
 * The groups of a room (§1.4 "Room groups"): a stated array as stated; for a tag whose library record names groups (the four
 * new residential tags) and whose class is the record's default, those groups (A: a class stated equal to the default reads
 * as the default); otherwise the classes ≥ L plus the library `extra_groups[tag]`.
 */
export function roomGroups(room: Pick<Room, 'tag' | 'access'>, lib: ProgrammeLibrary = LIBRARY): AccessGroup[] {
  if (Array.isArray(room.access)) return [...room.access];
  const T = tables(lib), tg = T.tagGroups.get(room.tag);
  if (tg && tg.access === room.access) return [...tg.groups];
  const L = rank(room.access as string);
  return [...ACCESS_CLASSES.filter((c) => rank(c) >= L), ...(T.extra.get(room.tag) ?? [])];
}

/** The extra groups of a library population (§1.4 "Actor groups": the class of its profile plus these). */
export const populationGroups = (population: string, lib: ProgrammeLibrary = LIBRARY): AccessGroup[] => [...(tables(lib).pop.get(population) ?? [])];

const isZone = (s: unknown): s is Zone => !!s && typeof (s as Zone).room === 'string';

/**
 * Admission (§1.4): the space's groups and the actor's groups intersect, or the actor holds an invitation for the room
 * (room ids). A zone uses its room's groups (`plan` names the room).
 */
export function admits(space: Room | Zone, actor: AccessActor, invitations: readonly string[] = [], plan?: Pick<Plan, 'rooms'>, lib: ProgrammeLibrary = LIBRARY): boolean {
  const room = isZone(space) ? plan?.rooms.find((r) => r.id === space.room) : space;
  if (!room) return false;
  if (invitations.includes(room.id)) return true;
  const mine = actor.groups ?? [actor.access];
  return roomGroups(room, lib).some((g) => mine.includes(g));
}

/** Bit mask of groups (ACCESS_GROUPS order); the router's forbidden test is `(roomMask & actorMask) === 0`. */
export const groupMask = (gs: readonly string[]): number => gs.reduce((m, g) => { const i = ACCESS_GROUPS.indexOf(g as AccessGroup); return i < 0 ? m : m | (1 << i); }, 0);
export const roomMask = (room: Pick<Room, 'tag' | 'access'>, lib: ProgrammeLibrary = LIBRARY) => groupMask(roomGroups(room, lib));

/**
 * The ladder rank a legacy reader may still use for a room (lowest class among its groups; a room with no class group ranks
 * above staff). Equal to `rank(room.access)` for every class room.
 */
export function roomRank(room: Pick<Room, 'tag' | 'access'>, lib: ProgrammeLibrary = LIBRARY): number {
  if (!Array.isArray(room.access)) return rank(room.access);
  const rs = room.access.map(rank).filter((x) => x >= 0);
  return rs.length ? Math.min(...rs) : ACCESS_CLASSES.length;
}
