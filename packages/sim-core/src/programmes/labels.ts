// Labels → tags through the programme library (spec §11.5 "Synonyms and collisions", §1.3 rules 9 and 14; owner
// 2026-10-22, D1–D10, step 2). Pure.
//
// The legacy list (the patterns carrying `legacy_index`, in that order) reproduces PRESET_SYNONYMS. A label's senses are
// the entries whose patterns match it; ≥ 2 senses is a collision, resolved: 1 plan · 2 single · 3 context · 4 majority ·
// 5 legacy. Collisions are reported beside the plan by `labelReport`, never in `plan.warnings`.
import type { ProgrammeTag } from '../plan/schema';
import type { EntryId, LabelResolution, ProgrammeLibrary, Sense, SynonymAmbiguous } from './types';
import { LIBRARY } from './library';

interface Compiled { legacy: [RegExp, ProgrammeTag][]; legacyTable: [string, ProgrammeTag][]; pats: { re: RegExp; entry: EntryId; tag: ProgrammeTag | null; step2: ProgrammeTag; li: number; order: number }[] }
const cache = new WeakMap<object, Compiled>();

function compile(lib: ProgrammeLibrary): Compiled {
  const hit = cache.get(lib);
  if (hit) return hit;
  const pats: Compiled['pats'] = [], legacy: [number, string, ProgrammeTag][] = [];
  let order = 0;
  for (const e of lib.entries)
    for (const s of e.what_where.spaces)
      for (const p of s.synonyms ?? []) {
        const step2 = (s.tag ?? s.step2_tag ?? 'other') as ProgrammeTag;
        pats.push({ re: new RegExp(p.pattern, 'i'), entry: e.id, tag: s.tag, step2, li: p.legacy_index ?? Infinity, order: order++ });
        if (p.legacy_index !== undefined && s.tag !== null) legacy.push([p.legacy_index, p.pattern, s.tag]);
      }
  legacy.sort((a, b) => a[0] - b[0]);
  const c: Compiled = { pats, legacyTable: legacy.map(([, p, t]) => [p, t]), legacy: legacy.map(([, p, t]) => [new RegExp(p, 'i'), t]) };
  cache.set(lib, c);
  return c;
}

/** The library's legacy synonym list, [pattern, tag] in `legacy_index` order (= PRESET_SYNONYMS). */
export const legacyList = (lib: ProgrammeLibrary = LIBRARY): [string, ProgrammeTag][] => compile(lib).legacyTable.map(([p, t]) => [p, t]);

/** Legacy sense of a label: plan synonyms, then the legacy list, first match (today's `matchLabel`). */
export function legacyMatch(label: string, planSynonyms: Record<string, ProgrammeTag> = {}, lib: ProgrammeLibrary = LIBRARY): ProgrammeTag | undefined {
  const s = label.trim();
  for (const [pat, tag] of Object.entries(planSynonyms)) if (new RegExp(pat, 'i').test(s)) return tag;
  for (const [re, tag] of compile(lib).legacy) if (re.test(s)) return tag;
  return undefined;
}

/** The senses of a label: per entry (library order) its best match (lowest legacy_index, then file order). */
export function sensesOf(label: string, lib: ProgrammeLibrary = LIBRARY): Sense[] {
  const s = label.trim(), best = new Map<EntryId, Compiled['pats'][number]>();
  for (const p of compile(lib).pats) {
    if (!p.re.test(s)) continue;
    const b = best.get(p.entry);
    if (!b || p.li < b.li || (p.li === b.li && p.order < b.order)) best.set(p.entry, p);
  }
  return lib.entries.filter((e) => best.has(e.id)).map((e) => { const p = best.get(e.id)!; return { entry: e.id, tag: p.tag, step2_tag: p.step2 }; });
}

export interface LabelContext { planSynonyms?: Record<string, ProgrammeTag>; level?: string; levelAnchors: { office: number; residential: number } }

/** §11.5 resolver. Zero senses → "other" (rule 9, unknown label); one skeleton-only sense → "other" too (rule 9). */
export function resolveLabel(label: string, ctx: LabelContext, lib: ProgrammeLibrary = LIBRARY): LabelResolution {
  const s = label.trim(), senses = sensesOf(s, lib);
  for (const [pat, tag] of Object.entries(ctx.planSynonyms ?? {})) if (new RegExp(pat, 'i').test(s)) return { tag, rule: 'plan', senses };
  if (senses.length === 0) return { tag: 'other', rule: 'legacy', senses };
  if (senses.length === 1) return { tag: senses[0].tag ?? 'other', rule: 'single', senses };
  const legacy = { tag: legacyMatch(s, {}, lib) ?? 'other', rule: 'legacy' as const, senses };
  const O = ctx.levelAnchors.office, R = ctx.levelAnchors.residential;
  const office = senses.find((x) => x.entry === 'office'), other = senses.find((x) => x.entry !== 'office');
  const side = (which: 'office' | 'other') => (which === 'office' ? office : other);
  if (O > 0 && R === 0) { const x = side('office'); return x ? { tag: x.step2_tag, rule: 'context', senses } : legacy; }
  if (R > 0 && O === 0) { const x = side('other'); return x ? { tag: x.step2_tag, rule: 'context', senses } : legacy; }
  if (O > 0 && R > 0 && O !== R) { const x = side(O > R ? 'office' : 'other'); return x ? { tag: x.step2_tag, rule: 'majority', senses } : legacy; }
  return legacy;
}

/** Whether a label matches an ACTIVE synonym (a record that owns a tag) or the plan's synonyms (§1.3 rule 9). */
export function hasActiveMatch(label: string, planSynonyms: Record<string, ProgrammeTag> = {}, lib: ProgrammeLibrary = LIBRARY): boolean {
  const s = label.trim();
  for (const pat of Object.keys(planSynonyms)) if (new RegExp(pat, 'i').test(s)) return true;
  return compile(lib).pats.some((p) => p.tag !== null && p.re.test(s));
}

const OFFICE_ANCHORS = new Set<string>(['open-plan', 'cellular']);
/** §11.5 rule 3 counts per level from the stated file: stated tags, or tags of non-colliding labels; colliding rooms never count. */
export function levelAnchorsOf(stated: any, lib: ProgrammeLibrary = LIBRARY): Map<string, { office: number; residential: number }> {
  const syn = stated?.synonyms ?? {}, out = new Map<string, { office: number; residential: number }>();
  for (const r of (Array.isArray(stated?.rooms) ? stated.rooms : []) as any[]) {
    if (!r || typeof r !== 'object') continue;
    const c = out.get(r.level) ?? { office: 0, residential: 0 };
    out.set(r.level, c);
    let tag: string | undefined = r.tag;
    if (tag === undefined && typeof r.label === 'string') {
      const probe = resolveLabel(r.label, { planSynonyms: syn, levelAnchors: { office: 0, residential: 0 } }, lib);
      if (probe.rule === 'plan' || probe.senses.length <= 1) tag = probe.tag;
    }
    if (tag && OFFICE_ANCHORS.has(tag)) c.office++;
    if (tag === 'unit') c.residential++;
  }
  return out;
}

/** Tag of every untagged, labelled room of a stated plan by `resolveLabel` (the loader's rule 9 / §11.5). */
export function resolveRooms(stated: any, lib: ProgrammeLibrary = LIBRARY): Map<string, LabelResolution> {
  const syn = stated?.synonyms ?? {}, anchors = levelAnchorsOf(stated, lib), out = new Map<string, LabelResolution>();
  for (const r of (Array.isArray(stated?.rooms) ? stated.rooms : []) as any[]) {
    if (!r || typeof r !== 'object' || r.tag !== undefined || typeof r.label !== 'string') continue;
    out.set(r.id, resolveLabel(r.label, { planSynonyms: syn, level: r.level, levelAnchors: anchors.get(r.level) ?? { office: 0, residential: 0 } }, lib));
  }
  return out;
}

/** `W_SYNONYM_AMBIGUOUS` per colliding room of a stated plan (§11.5; beside the plan, never in `plan.warnings`). */
export function labelReport(stated: unknown, lib: ProgrammeLibrary = LIBRARY): SynonymAmbiguous[] {
  const out: SynonymAmbiguous[] = [];
  const rooms = (Array.isArray((stated as any)?.rooms) ? (stated as any).rooms : []) as any[];
  const res = resolveRooms(stated, lib);
  for (const r of rooms) {
    const x = r && res.get(r.id);
    if (!x || x.rule === 'plan' || x.senses.length < 2) continue;
    out.push({ code: 'W_SYNONYM_AMBIGUOUS', room: r.id, level: r.level, label: r.label, senses: x.senses, chosen: x.tag, rule: x.rule });
  }
  return out;
}

/** Text of a collision for the UI: "‹label› read as ‹space› (‹rule›); other meaning: ‹…›" (§11.5). */
export function collisionText(w: SynonymAmbiguous, lib: ProgrammeLibrary = LIBRARY): string {
  const nameOf = (s: Sense) => lib.entries.find((e) => e.id === s.entry)?.what_where.spaces.find((x) => (x.tag ?? x.step2_tag) === s.step2_tag && (s.tag === null) === (x.tag === null))?.name ?? s.step2_tag;
  const chosen = w.senses.find((s) => s.step2_tag === w.chosen) ?? w.senses[0];
  const others = w.senses.filter((s) => s !== chosen).map((s) => `${nameOf(s)} (${s.entry})`);
  return `${w.label} read as ${nameOf(chosen)} (${w.rule}); other meaning: ${others.join(', ')}`;
}

/** The plan-level synonym entry that stores a one-time collision choice: `"^‹escaped label›$": tag` (§11.5). */
export const choiceEntry = (label: string, tag: ProgrammeTag): [string, ProgrammeTag] => [`^${label.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, tag];

/** §11.8 W5: a public room is a `retail` room, or a `cafe-kitchen` room whose stated access is "public". */
export const isPublicRoom = (r: { tag: string; access?: unknown }) => r.tag === 'retail' || (r.tag === 'cafe-kitchen' && r.access === 'public');

/**
 * `programmesOf(plan, config)` (§11.5): the entries owning an anchor tag of a room on `levels_in_run` (all levels when
 * empty), in library order, ∪ the preset record's entries.
 */
export function programmesOf(plan: { rooms: readonly { level: string; tag: string; access?: unknown }[] }, config: { preset?: string; scenario?: { levels_in_run?: readonly string[] } } = {}, lib: ProgrammeLibrary = LIBRARY): EntryId[] {
  const lv = config.scenario?.levels_in_run ?? [], on = (l: string) => !lv.length || lv.includes(l);
  const tags = new Set(plan.rooms.filter((r) => on(r.level)).map((r) => r.tag));
  const preset = (lib.presets as Record<string, { entries: EntryId[] }>)[config.preset ?? 'office'];
  const want = new Set<EntryId>(preset?.entries ?? []);
  for (const e of lib.entries) if (e.what_where.spaces.some((s) => s.tag !== null && s.role === 'anchor' && tags.has(s.tag))) want.add(e.id);
  // §11.8 W5: retail-food owns no anchor tag; it applies iff the plan has a public room (a retail room, or a cafe-kitchen room
  // whose stated access is "public").
  if (lib.entries.some((e) => e.id === 'retail-food') && plan.rooms.some((r) => on(r.level) && isPublicRoom(r))) want.add('retail-food');
  return lib.entries.map((e) => e.id).filter((id) => want.has(id));
}
