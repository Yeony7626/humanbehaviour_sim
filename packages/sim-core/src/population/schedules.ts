// Hourly presence fractions (spec §8, brief §2b T9): NECB 2015 schedules A / B / C / G / H by programme tag.
import type { ProgrammeTag } from '../plan/schema';
import type { RunConfig } from '../config';

export type DayType = 'weekday' | 'saturday' | 'sunday';
export interface Schedule { weekday: number[]; saturday: number[]; sunday: number[] }

// Hours 12–13: the NECB 0.5 noon dip is replaced by the §2.1 lunch rule (owner 2026-10-18) — they take the adjacent 0.9 (D).
const A_WEEKDAY = [0, 0, 0, 0, 0, 0, 0, 0.1, 0.7, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.7, 0.3, 0.1, 0.1, 0.1, 0.1, 0];
const A_SATURDAY = [0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0, 0, 0, 0, 0, 0]; // A: NECB A weekend not in brief
const C_DAY = [0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.2, 0.5, 0.5, 0.7, 0.7, 0.7, 0.7, 0.8, 0.7, 0.5, 0.3, 0.3, 0, 0, 0];
const B_DAY = [0.3, 0.1, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.2, 0.5, 0.9, 0.8, 0.5, 0.2, 0.2, 0.3, 0.6, 0.9, 0.9, 0.9, 0.6, 0.4];
const G_WEEKDAY = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.7, 0.4, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.5, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
const G_WEEKEND = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.7, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
const H_DAY = new Array<number>(24).fill(0.9);

/** NECB schedule letters per tag (spec §8: A office · C lobby/retail/conference · B dining · G residential · H 24/7). */
export const NECB: Record<'A' | 'B' | 'C' | 'G' | 'H', Schedule> = {
  A: { weekday: A_WEEKDAY, saturday: A_SATURDAY, sunday: new Array<number>(24).fill(0) },
  B: { weekday: B_DAY, saturday: B_DAY, sunday: B_DAY },
  C: { weekday: C_DAY, saturday: C_DAY, sunday: C_DAY },
  G: { weekday: G_WEEKDAY, saturday: G_WEEKEND, sunday: G_WEEKEND },
  H: { weekday: H_DAY, saturday: H_DAY, sunday: H_DAY },
};

export const SCHEDULE_OF_TAG: Record<ProgrammeTag, keyof typeof NECB> = {
  'open-plan': 'A', cellular: 'A', 'print-aux': 'A', wc: 'A', other: 'A', 'parcel-room': 'A',
  lobby: 'C', reception: 'C', meeting: 'C', 'elevator-lobby': 'C', 'parkade-lobby': 'C', retail: 'C', amenity: 'C', loading: 'C',
  'cafe-kitchen': 'B',
  unit: 'G',
  corridor: 'H', stair: 'H',
};

/** Hourly fraction s_tag,d(h); `occupancy.schedules[tag]` overrides the NECB default. */
export function fraction(config: RunConfig, tag: ProgrammeTag, hour: number): number {
  const s = config.occupancy.schedules[tag] ?? NECB[SCHEDULE_OF_TAG[tag]];
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return s[config.scenario.day_type][h] ?? 0;
}
