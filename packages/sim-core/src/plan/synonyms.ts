import type { ProgrammeTag } from './schema';

// Preset label → tag table (spec §1.4). Keys: case-insensitive regex on the trimmed label; first match wins.
export const PRESET_SYNONYMS: Record<string, ProgrammeTag> = {
  '^(open ?plan|open office|workstations?|office)$': 'open-plan',
  '^(private office|cellular|enclosed office)( \\d+)?$': 'cellular',
  '^(meeting|meeting room|conference|conference room|boardroom)( \\d+)?$': 'meeting',
  '^(caf[eé]|kitchen|kitchenette|break ?room|pantry|lounge)$': 'cafe-kitchen',
  '^(print|copy|print ?room|copy ?room|aux)$': 'print-aux',
  '^(wc|washrooms?|toilets?|restrooms?|bathrooms?)$': 'wc',
  '^(corridor|hall|hallway)$': 'corridor',
  '^(stairs?|stairwell|exit stair)( \\d+)?$': 'stair',
  '^(elevator|lift) lobby$': 'elevator-lobby',
  '^(lobby|entrance|foyer)$': 'lobby',
  '^reception$': 'reception',
  '^(parcel|parcel room|mail ?room)$': 'parcel-room',
  '^(amenity|amenity room|gym|party room)$': 'amenity',
  '^(unit|suite|apartment|studio)( \\w+)?$': 'unit',
  '^(retail|shop|store)$': 'retail',
  '^parkade lobby$': 'parkade-lobby',
  '^(loading|loading bay|loading dock)$': 'loading',
};

/** Plan-level synonyms are merged over the preset table: plan entries are tried first. */
export function matchLabel(label: string, planSynonyms: Record<string, ProgrammeTag> = {}): ProgrammeTag | undefined {
  const s = label.trim();
  for (const table of [planSynonyms, PRESET_SYNONYMS])
    for (const [pat, tag] of Object.entries(table)) if (new RegExp(pat, 'i').test(s)) return tag;
  return undefined;
}
