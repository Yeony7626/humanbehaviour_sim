// Shared rooms judged at peak (spec §11.7; owner 2026-11-03, shared rooms at peak; model fixes C6). Read-only: no stream,
// no log byte, no run-record field (the counting-lines pattern, §11). Fed like createCountLines: observe(sim.t, frame) for
// every recorded frame; the three owner checks and the fixture-group peaks read the run set's logs.
import type { Plan } from '../plan/schema';
import type { EventRecord } from '../record/events';
import { fixtureGroups, hasWcFixtures } from '../plan/fixtures';
import { roomAt } from './simulated';

/** One clock hour of one room: most people at once, the first observed time it is reached, person-seconds. */
export interface PeakRow { hour: number; max: number; first_s: number; person_s: number }
/** Room id → its hourly rows (hours with nobody in the room are left out). */
export type RoomPeaks = Record<string, PeakRow[]>;

export interface RoomPeakObserver { observe(t_s: number, frame: ArrayLike<number>): void; result(): RoomPeaks }

/**
 * `createRoomPeaks(plan)` (§11.7 "Room presence by hour"): in every observed §3.1 frame each actor that is not inactive
 * (state 0) and not on a ramp (state 8) counts in the room containing its position on its level (`roomAt`). Hour bin =
 * ⌊t_s ÷ 3600⌋ (every window starts on a clock hour, so the bins are clock hours). Person-seconds = count × the frame
 * interval `frame_s` (default 0.5 s, the default record interval).
 */
export function createRoomPeaks(plan: Plan, frame_s = 0.5): RoomPeakObserver {
  const rows = plan.rooms.map(() => new Map<number, PeakRow>());
  const counts = new Int32Array(plan.rooms.length);
  return {
    observe(t_s, frame) {
      counts.fill(0);
      const n = Math.floor((frame.length - 2) / 6);
      for (let i = 0; i < n; i++) {
        const o = 2 + 6 * i, st = frame[o + 5];
        if (st === 0 || st === 8) continue;
        const r = roomAt(plan, frame[o + 2], frame[o], frame[o + 1]);
        if (r >= 0) counts[r]++;
      }
      const hour = Math.floor(t_s / 3600);
      for (let r = 0; r < counts.length; r++) {
        const c = counts[r];
        if (c === 0) continue;
        let row = rows[r].get(hour);
        if (!row) { row = { hour, max: 0, first_s: t_s, person_s: 0 }; rows[r].set(hour, row); }
        if (c > row.max) { row.max = c; row.first_s = t_s; }
        row.person_s += c * frame_s;
      }
    },
    result() {
      const out: RoomPeaks = {};
      plan.rooms.forEach((r, i) => { out[r.id] = [...rows[i].values()].sort((a, b) => a.hour - b.hour).map((x) => ({ ...x })); });
      return out;
    },
  };
}

/** One day of a run set (one seed, in seed-list order): its room peaks and its event log. */
export interface PeakDay { peaks: RoomPeaks; events: readonly EventRecord[] }

export interface MeetingDay { hour: number; demand: number; dropped_in_hour: number; in_use: number; dropped: number }
export interface GroupPeak { day: number; hour: number; longest_wait_s: number; p_wait_over_60: number; spare: number }
export interface PeakChecks {
  rooms: Record<string, { hours: number[]; day: number }>;
  meetings: { days: MeetingDay[]; day: number; hour: number; rooms: number };
  fill: Record<string, number[]>;
  spare: string[];
  groups: Record<string, GroupPeak>;
  /** WC rooms and cafés without drawn fixtures: room presence only ("fixtures not drawn"). */
  fixtures_not_drawn: string[];
  /** SHASE-S206 level-2 targets, shown beside the fixture-group numbers as text, never as a verdict (WK6, tentative, A). */
  shase_level2: string;
}

export const SHASE_LEVEL2 = 'SHASE-S206 level 2 (WK6, tentative mapping, A): men WC P(wait > 60 s) < 0.05 · urinal P(wait > 10 s) < 0.01 · women WC P(wait > 60 s) < 0.01';

type Ev = Extract<EventRecord, { kind: 'event' }>;
const H = 3600;
const overlapsHour = (t0: number, t1: number, h: number) => t0 < (h + 1) * H && t1 > h * H;
const inHour = (t: number, h: number) => t >= h * H && t < (h + 1) * H;
/** Index of the best entry: higher score, ties → the earlier index (A: an all-zero day picks the first). */
function argBest(scores: number[]): number { let b = 0; for (let i = 1; i < scores.length; i++) if (scores[i] > scores[b]) b = i; return b; }
/** Hours touched by intervals [a, b) (and instants), else [0] (the window's first hour, A). */
function hoursOf(iv: [number, number][], pts: number[] = []): number[] {
  const s = new Set<number>();
  for (const [a, b] of iv) for (let h = Math.floor(a / H); h <= Math.max(Math.floor(a / H), Math.ceil(b / H) - 1); h++) s.add(h);
  for (const t of pts) s.add(Math.floor(t / H));
  return s.size ? [...s].sort((x, y) => x - y) : [0];
}
/** Most half-open intervals [a, b) holding one instant inside hour h. */
function mostAt(iv: [number, number][], h: number): number {
  const pts = [h * H, ...iv.map(([a]) => a).filter((a) => inHour(a, h))];
  let best = 0;
  for (const p of pts) { let c = 0; for (const [a, b] of iv) if (a <= p && p < b) c++; if (c > best) best = c; }
  return best;
}

/**
 * The owner's three checks and the fixture-group peaks (§11.7), from a run set's days in seed-list order. Busiest hour of
 * a room on a day: the highest `max`, ties → more person-seconds, then the earlier hour; busiest day: the highest
 * busiest-hour max, ties → the lower index. Meeting demand of an hour = held meetings overlapping it + meetings dropped in
 * it (§9.1 C3). Fixture groups: people at once using its fixtures (dwells at them) or waiting in its line ([t_join,
 * t_served)); waits are those joined in the busiest hour of the busiest day; spare = fixtures − most in use at once in that
 * day's busiest hour, the minimum over days.
 */
export function peakChecks(plan: Plan, days: readonly PeakDay[]): PeakChecks {
  // Rooms.
  const rooms: PeakChecks['rooms'] = {};
  for (const r of plan.rooms) {
    const best = days.map((d) => {
      let b: PeakRow | undefined;
      for (const x of d.peaks[r.id] ?? []) if (!b || x.max > b.max || (x.max === b.max && (x.person_s > b.person_s || (x.person_s === b.person_s && x.hour < b.hour)))) b = x;
      return b ?? { hour: 0, max: 0, first_s: 0, person_s: 0 };
    });
    rooms[r.id] = { hours: best.map((b) => b.hour), day: argBest(best.map((b) => b.max)) };
  }
  // Meetings.
  const meetingRooms = plan.rooms.filter((r) => r.tag === 'meeting');
  const evs = days.map((d) => d.events.filter((e): e is Ev => e.kind === 'event' && e.event_kind === 'meeting'));
  const held = evs.map((es) => es.filter((e) => e.dropped === undefined));
  const dropped = evs.map((es) => es.filter((e) => e.dropped !== undefined));
  const mdays: MeetingDay[] = days.map((_, d) => {
    const hours = hoursOf(held[d].map((e) => [e.t0, e.t1] as [number, number]), dropped[d].map((e) => e.t0));
    const demand = hours.map((h) => held[d].filter((e) => overlapsHour(e.t0, e.t1, h)).length + dropped[d].filter((e) => inHour(e.t0, h)).length);
    const hour = hours[argBest(demand)];
    return {
      hour, demand: Math.max(0, ...demand), dropped_in_hour: dropped[d].filter((e) => inHour(e.t0, hour)).length,
      in_use: new Set(held[d].filter((e) => overlapsHour(e.t0, e.t1, hour)).map((e) => e.space)).size, dropped: dropped[d].length,
    };
  });
  const mday = days.length ? argBest(mdays.map((x) => x.demand)) : 0;
  const fill: PeakChecks['fill'] = {};
  for (const r of meetingRooms) fill[r.id] = held.flatMap((es) => es.filter((e) => e.space === r.id).sort((a, b) => a.t0 - b.t0).map((e) => e.participants.length / r.capacity));
  const spare = meetingRooms.filter((r) => held.every((es, d) => !es.some((e) => e.space === r.id && overlapsHour(e.t0, e.t1, mdays[d].hour)))).map((r) => r.id);
  // Fixture groups.
  const groups: PeakChecks['groups'] = {};
  for (const g of fixtureGroups(plan)) {
    const ids = new Set(g.fixtures.map((i) => plan.targets[i].id));
    const per = days.map((d) => {
      const uses = d.events.filter((e): e is Extract<EventRecord, { kind: 'dwell' }> => e.kind === 'dwell' && e.target !== undefined && ids.has(e.target)).map((e) => [e.t0, e.t1] as [number, number]);
      const qs = d.events.filter((e): e is Extract<EventRecord, { kind: 'queue' }> => e.kind === 'queue' && e.queue === g.id);
      const both = [...uses, ...qs.map((q) => [q.t_join, q.t_served] as [number, number])];
      const hours = hoursOf(both), at = hours.map((h) => mostAt(both, h));
      const k = argBest(at), hour = hours[k];
      return { hour, most: at[k], inUse: mostAt(uses, hour), qs };
    });
    const day = argBest(per.map((x) => x.most)), p = per[day];
    const waits = (p?.qs ?? []).filter((q) => inHour(q.t_join, p.hour)).map((q) => q.t_served - q.t_join);
    groups[g.id] = {
      day, hour: p?.hour ?? 0, longest_wait_s: waits.length ? Math.max(...waits) : 0, p_wait_over_60: waits.length ? waits.filter((w) => w > 60).length / waits.length : 0,
      spare: per.length ? Math.min(...per.map((x) => g.fixtures.length - x.inUse)) : g.fixtures.length,
    };
  }
  const withGroups = new Set(fixtureGroups(plan).map((g) => g.room));
  const fixtures_not_drawn = plan.rooms.filter((r, i) => (r.tag === 'wc' && !hasWcFixtures(plan, r)) || (r.tag === 'cafe-kitchen' && !withGroups.has(i))).map((r) => r.id);
  return { rooms, meetings: { days: mdays, day: mday, hour: mdays[mday]?.hour ?? 0, rooms: meetingRooms.length }, fill, spare, groups, fixtures_not_drawn, shase_level2: SHASE_LEVEL2 };
}
