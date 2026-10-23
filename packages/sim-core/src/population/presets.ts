// Building-type presets (spec §2.3): profiles per role, elevator interval, and the stair-vs-lift share used by loader rule 4.
import type { Preset, Profile } from '../config';
import { LIBRARY } from '../programmes/library';
import { entranceShares, entryProfiles, presetProfiles } from '../programmes/views';

// Owner 2026-10-22, D1–D10, step 2: views of the programme library (§11.5): the office entry's populations, the
// residential resident profile and the §2.3 preset records. Values unchanged.
export const OFFICE_PROFILES: Profile[] = entryProfiles(LIBRARY, 'office');

/** Residential (A): residents only in v1; a resident's access is `invited` (unit rooms are `invited`, §1.4). */
export const RESIDENTIAL_PROFILES: Profile[] = entryProfiles(LIBRARY, 'residential');

export const PRESET_PROFILES: Record<Preset, Profile[]> = {
  office: presetProfiles(LIBRARY, 'office'),
  residential: presetProfiles(LIBRARY, 'residential'),
  'mixed-use': presetProfiles(LIBRARY, 'mixed-use'), // units take `invited` from their anchor tag (generator), the rest follow the office profiles (A)
};

/** Mixed-use entrance shares by kind when the plan declares none (spec §2.3, A; the mixed-use preset record). */
export const MIXED_USE_ENTRANCE_SHARE: Record<string, number> = entranceShares(LIBRARY);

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
