// Quiet plan-first front door (owner 2026-11-03, row "Presentation tone: quiet and plan-first"): the whole-day facts of
// one simulated day per room and threshold, read from its event log only (dwell, queue, door_crossing). Counts, times
// and places; nothing graded. Pure: the same log gives the same facts.
import type { EventRecord, Plan } from '@behavior-sim/sim-core';

/** One room's day. */
export interface RoomDay {
  /** Stays (dwell records) started in the room. */
  visits: number;
  /** Different people who stayed. */
  people: number;
  /** Person-seconds stayed. */
  stay_s: number;
  /** Most people staying at once, exact from the dwell intervals (not the 15-min snapshots), and when first reached. */
  peak: number; peak_t: number;
  /** Median stay [s]; 0 without stays. */
  typical_s: number;
  /** Stays started per clock hour; index 0 is the hour the window starts in. */
  byHour: number[];
  /** Walk-throughs (`throughPasses`). */
  through: number;
}

/** One room's walk-throughs. */
export interface Through {
  n: number;
  people: Set<number>;
  /** Entry → exit rooms, either order ("a|b", ids sorted): where the people walking through are going. */
  pairs: Map<string, number>;
}

export interface QuietDay {
  rooms: Map<string, RoomDay>;
  /** Crossings per threshold id, both directions, whole day. */
  doors: Map<string, number>;
  /** Clock hour of `byHour[0]`. */
  hour0: number;
  /** Walk-throughs per room, and per person and room (the day stories). */
  passes: Map<string, Through>;
  throughBy: Map<number, Map<string, number>>;
}

/** A crossing into a room is a walk-through when that person starts no stay there within this long (owner 2026-11-03,
 *  the note-rule refinements sent with "Send them"). */
export const THROUGH_STAY_S = 60;

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };

/** Walk-throughs: a crossing into a room with no stay of that person starting there within `THROUGH_STAY_S`; the
 *  person's next crossing out of the room gives where they went. */
export function throughPasses(plan: Plan, events: readonly EventRecord[]): { byRoom: Map<string, Through>; byPerson: Map<number, Map<string, number>> } {
  const doors = new Map(plan.doors.map((d) => [d.id, d]));
  const cross = new Map<number, { t: number; from: string; to: string }[]>(), stays = new Map<number, { room: string; t0: number }[]>();
  for (const e of events) {
    if (e.kind === 'door_crossing') {
      const d = doors.get(e.door);
      if (d) push(cross, e.actor, { t: e.t, from: e.dir === 'ab' ? d.rooms[0] : d.rooms[1], to: e.dir === 'ab' ? d.rooms[1] : d.rooms[0] });
    } else if (e.kind === 'dwell') push(stays, e.actor, { room: e.room, t0: e.t0 });
  }
  const byRoom = new Map<string, Through>(), byPerson = new Map<number, Map<string, number>>();
  for (const [actor, cs] of cross) {
    cs.sort((p, q) => p.t - q.t);
    const st = stays.get(actor) ?? [];
    cs.forEach((c, i) => {
      const room = c.to;
      if (st.some((s) => s.room === room && s.t0 >= c.t && s.t0 <= c.t + THROUGH_STAY_S)) return;
      const r = byRoom.get(room) ?? byRoom.set(room, { n: 0, people: new Set(), pairs: new Map() }).get(room)!;
      r.n++; r.people.add(actor);
      const next = cs[i + 1];
      if (next && next.from === room) { const k = [c.from, next.to].sort().join('|'); r.pairs.set(k, (r.pairs.get(k) ?? 0) + 1); }
      const m = byPerson.get(actor) ?? byPerson.set(actor, new Map()).get(actor)!;
      m.set(room, (m.get(room) ?? 0) + 1);
    });
  }
  return { byRoom, byPerson };
}

/** Most intervals open at once and when first reached; one closing at t frees its place before one opening at t. A
 *  zero-length stay still counts at its instant. */
export function peakOf(iv: readonly { t0: number; t1: number }[]): { peak: number; peak_t: number } {
  const ev = iv.flatMap((s) => [[s.t0, 1], [Math.max(s.t1, s.t0 + 1e-6), -1]] as [number, number][]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0, peak = 0, peak_t = 0;
  for (const [t, d] of ev) { n += d; if (n > peak) { peak = n; peak_t = t; } }
  return { peak, peak_t };
}

export const median = (xs: readonly number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The day of every room and threshold; `start_s` is the window start (clock), `duration_s` the run length. */
export function quietDay(plan: Plan, events: readonly EventRecord[], start_s: number, duration_s: number): QuietDay {
  const hour0 = Math.floor(start_s / 3600), nH = Math.max(1, Math.ceil((start_s + duration_s) / 3600) - hour0);
  const stays = new Map<string, { t0: number; t1: number; actor: number }[]>(), doors = new Map<string, number>();
  for (const e of events) {
    if (e.kind === 'dwell') push(stays, e.room, e);
    else if (e.kind === 'door_crossing') doors.set(e.door, (doors.get(e.door) ?? 0) + 1);
  }
  const { byRoom: passes, byPerson: throughBy } = throughPasses(plan, events);
  const rooms = new Map<string, RoomDay>();
  for (const r of plan.rooms) {
    const ss = stays.get(r.id) ?? [], byHour = new Array<number>(nH).fill(0);
    let stay_s = 0;
    for (const s of ss) {
      stay_s += s.t1 - s.t0;
      const h = Math.floor((start_s + s.t0) / 3600) - hour0;
      if (h >= 0 && h < nH) byHour[h]++;
    }
    rooms.set(r.id, { visits: ss.length, people: new Set(ss.map((s) => s.actor)).size, stay_s, ...peakOf(ss), typical_s: median(ss.map((s) => s.t1 - s.t0)), byHour, through: passes.get(r.id)?.n ?? 0 });
  }
  return { rooms, doors, hour0, passes, throughBy };
}

/** Where people stay (the approved mockup's rule): minutes stayed per m² in the rooms of a level that are not
 *  circulation; 1–4 = below the median, to the 80th, to the 95th percentile, above (this plan's own rooms). */
export function stayLevels(plan: Plan, day: QuietDay, level: string): Map<string, number> {
  const dens = plan.rooms.filter((r) => r.level === level && !r.is_circulation && r.area_m2 > 0)
    .map((r) => [r.id, (day.rooms.get(r.id)?.stay_s ?? 0) / 60 / r.area_m2] as const).filter(([, v]) => v > 0);
  const s = dens.map(([, v]) => v).sort((a, b) => a - b), q = (p: number) => s[Math.floor(p * (s.length - 1))];
  return new Map(dens.map(([id, v]) => [id, v < q(0.5) ? 1 : v < q(0.8) ? 2 : v < q(0.95) ? 3 : 4]));
}

/** A stay or wait in story words: "24 s", "3 min", "1 h 05 min" (whole units, unlike the Flow tab's "2.6 min"). */
export function howLong(s: number): string {
  if (s < 90) return `${Math.max(1, Math.round(s))} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** Point in polygon (even-odd). */
export function inPolygon(p: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

/** The room of a level that holds (x, y), if any. */
export const roomAt = (plan: Plan, level: string, x: number, y: number) => plan.rooms.find((r) => r.level === level && inPolygon(r.polygon, x, y));
