import type { ProgrammeTag } from './schema';
import { legacyList } from '../programmes/labels';

// Preset label → tag table (spec §1.4). Keys: case-insensitive regex on the trimmed label; first match wins.
// Owner 2026-10-22, D1–D10, step 2: a view of the programme library's legacy synonym list (§11.5): the 17 patterns
// carrying `legacy_index`, in that order, frozen. Context-aware resolution is `resolveLabel` (programmes/labels.ts).
export const PRESET_SYNONYMS: Record<string, ProgrammeTag> = Object.fromEntries(legacyList());

/** Plan-level synonyms are merged over the preset table: plan entries are tried first. The legacy sense of a label. */
export function matchLabel(label: string, planSynonyms: Record<string, ProgrammeTag> = {}): ProgrammeTag | undefined {
  const s = label.trim();
  for (const table of [planSynonyms, PRESET_SYNONYMS])
    for (const [pat, tag] of Object.entries(table)) if (new RegExp(pat, 'i').test(s)) return tag;
  return undefined;
}
