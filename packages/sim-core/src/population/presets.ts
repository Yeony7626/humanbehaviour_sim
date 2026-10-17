// Building-type presets (spec §2.3): profiles per role, elevator interval, and the stair-vs-lift share used by loader rule 4.
import type { Preset, Profile } from '../config';

export const OFFICE_PROFILES: Profile[] = [
  { role: 'occupant', share: 0.9, mobility: { impaired_share: 0 }, speed_class: 'mixed', presence: { own: 0.85, other: 0.01, aux: 0.02, out: 0.02 }, access: 'occupant', host_required: false },
  { role: 'visitor', share: 0.08, mobility: { impaired_share: 0 }, speed_class: 'mixed', presence: { own: 0, other: 0, aux: 0, out: 1 }, access: 'public', host_required: true },
  { role: 'staff', share: 0.02, mobility: { impaired_share: 0 }, speed_class: 'mixed', presence: { own: 0.5, other: 0.3, aux: 0.1, out: 0.1 }, access: 'staff', host_required: false },
];

/** Residential (A): residents only in v1; a resident's access is `invited` (unit rooms are `invited`, §1.4). */
export const RESIDENTIAL_PROFILES: Profile[] = [
  { role: 'occupant', share: 1, mobility: { impaired_share: 0 }, speed_class: 'mixed', presence: { own: 0.9, other: 0, aux: 0.05, out: 0.05 }, access: 'invited', host_required: false },
];

export const PRESET_PROFILES: Record<Preset, Profile[]> = {
  office: OFFICE_PROFILES,
  residential: RESIDENTIAL_PROFILES,
  'mixed-use': OFFICE_PROFILES, // units take `invited` from their anchor tag (generator), the rest follow the office profiles (A)
};

/** Elevator interval per preset (spec §2.1 S10 S12). */
export const PRESET_ELEVATOR_INTERVAL_S: Record<Preset, number> = { office: 25, residential: 60, 'mixed-use': 25 };

/** Mixed-use entrance shares by kind when the plan declares none (spec §2.3, A). */
export const MIXED_USE_ENTRANCE_SHARE: Record<string, number> = { street: 0.6, 'parkade-elevator': 0.3, loading: 0.1 };

/**
 * Stair-vs-lift share for a typical-floor plan (spec §1.3 rule 4): the +1-floor stair share of `vertical.stair_share.up`
 * (S10, 0.50) is split across exit stairs, the remainder across elevators. A plan with only one kind gives it everything.
 */
export const STAIR_SHARE_PLUS_ONE = 0.5;

export function splitPromotedShares(kinds: ('stair' | 'elevator')[], stairShare = STAIR_SHARE_PLUS_ONE): number[] {
  const nStair = kinds.filter((k) => k === 'stair').length, nLift = kinds.length - nStair;
  const stair = nLift === 0 ? 1 : nStair === 0 ? 0 : stairShare;
  return kinds.map((k) => (k === 'stair' ? stair / nStair : (1 - stair) / nLift));
}
