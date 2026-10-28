// P6 gate, "Programme library" (owner 2026-10-22, D1–D10, step 2; spec §13 P6, §1.2 `synonyms`, §1.3 rules 9 and 14,
// §1.4, §11.5 "Synonyms and collisions"). Lines here: synonyms.fixture_labels_reproduced,
// synonyms.collisions_resolved_warned_chosen. (library.* is p6-library.test.ts and packages/ui/test/p6-library-diagnosis.test.ts.)
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/programmes/*`.
// Housing amendment 6 (owner 2026-10-27; spec §13 "Housing (R14 step 3)", "Gate-author amendments" 6): the fixtures/housing/*
// labels are in the frozen matchLabel pin (pins.json labels, first_seen housing/...); their rooms state tags, so the
// resolveLabel clause does not meet them.
//
// API assumed (spec §6 names; shapes as read here, recorded in the gate-author report):
//   resolveLabel(label, { planSynonyms, level, levelAnchors: { office, residential } }, lib?) →
//     { tag, rule: "plan"|"single"|"context"|"majority"|"legacy", senses: { entry, tag, step2_tag }[] } — senses in library
//     entry order; an active sense has tag = step2_tag, a skeleton sense tag null (A).
//   labelReport(stated, lib?) → W_SYNONYM_AMBIGUOUS[] = { room, label, senses, chosen, rule } (code field optional; when
//     present it is "W_SYNONYM_AMBIGUOUS"); `chosen` = the step-2 tag the room loads with (A).
//   LIBRARY legacy list = the synonyms carrying `legacy_index` on space records with a non-null tag, ordered by
//     legacy_index; each gives [pattern, the record's tag].
//   levelAnchors for a fixture room (computed here, §11.5 rule 3): rooms on the room's level whose tag is stated or comes
//     from a non-colliding label (resolveLabel gives ≤ 1 sense), counting open-plan / cellular as office and unit as
//     residential; colliding rooms never count.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIBRARY, PRESET_SYNONYMS, matchLabel, resolveLabel, labelReport, loadPlan, type LoaderError, type Plan } from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const PINS = fx('programmes/pins.json');
const CC = fx('programmes/collision-cases.json');
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const OFFICE_ANCHORS = new Set(['open-plan', 'cellular']);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const senseOf = (s: any) => ({ entry: s.entry, tag: s.tag ?? null, step2_tag: s.step2_tag });
const synWarnings = (p: Plan) => p.warnings.filter((w) => /W_SYNONYM_AMBIGUOUS/.test(w));
function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (isErrors(p)) throw new Error(`loader rejected: ${errText(p)}`);
  return p;
}

function walkFiles(dir: URL, rel = ''): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir).sort()) {
    const u = new URL(f, dir);
    if (statSync(u).isDirectory()) out.push(...walkFiles(new URL(f + '/', dir), rel + f + '/'));
    else if (f.endsWith('.json')) out.push(rel + f);
  }
  return out;
}
/** Every object holding a `rooms` array (a plan document, whole file or nested). */
function planDocs(j: unknown, cb: (doc: any) => void) {
  if (Array.isArray(j)) j.forEach((x) => planDocs(x, cb));
  else if (isObj(j)) { if (Array.isArray(j.rooms)) cb(j); for (const v of Object.values(j)) planDocs(v, cb); }
}
const tryJson = (rel: string) => { try { return fx(rel); } catch { return undefined; } };
/** Whole-file plans (top-level schema_version + rooms) that load. */
function loadablePlans(): { rel: string; raw: any; plan: Plan }[] {
  const out: { rel: string; raw: any; plan: Plan }[] = [];
  for (const rel of walkFiles(FX)) {
    const j = tryJson(rel);
    if (!isObj(j) || !j.schema_version || !Array.isArray(j.rooms)) continue;
    const r = loadPlan(structuredClone(j));
    if (!isErrors(r)) out.push({ rel, raw: j, plan: r });
  }
  return out;
}
/** §11.5 rule 3 counts on a level, from the stated file: stated tags, or tags of non-colliding labels. */
function levelAnchors(raw: any, level: string): { office: number; residential: number } {
  const syn = raw.synonyms ?? {};
  let office = 0, residential = 0;
  for (const r of raw.rooms as any[]) {
    if (r.level !== level) continue;
    let tag: string | undefined = r.tag;
    if (tag === undefined && typeof r.label === 'string') {
      const probe = resolveLabel(r.label, { planSynonyms: syn, level, levelAnchors: { office: 0, residential: 0 } });
      if (probe.rule === 'plan' || probe.senses.length <= 1) tag = probe.tag;
    }
    if (tag && OFFICE_ANCHORS.has(tag)) office++;
    if (tag === 'unit') residential++;
  }
  return { office, residential };
}

describe('P6 programme library: synonyms (spec §13 P6, §11.5)', () => {
  it('synonyms.fixture_labels_reproduced', () => {
    // (a) PRESET_SYNONYMS (pattern strings, tags, order) and the library's legacy list equal the pin.
    expect(Object.entries(PRESET_SYNONYMS), 'PRESET_SYNONYMS').toEqual(PINS.preset_synonyms);
    const lib = LIBRARY as any;
    expect(lib, 'LIBRARY is exported').toBeTruthy();
    const legacy: [number, string, string][] = [];
    for (const e of lib.entries) for (const s of e.what_where.spaces) for (const p of s.synonyms ?? [])
      if (p.legacy_index !== undefined) { expect(s.tag, `legacy pattern ${p.pattern} sits on an active record`).not.toBeNull(); legacy.push([p.legacy_index, p.pattern, s.tag]); }
    legacy.sort((a, b) => a[0] - b[0]);
    expect(new Set(legacy.map((x) => x[0])).size, 'legacy_index values are unique').toBe(legacy.length);
    expect(legacy.map(([, p, t]) => [p, t]), 'the library legacy list').toEqual(PINS.preset_synonyms);

    // (b) Every distinct room label in fixtures/**/*.json: matchLabel(label, its document's synonyms) equals its pin
    // (null = undefined). A label first seen after the pin date is checked against the pinned table read in order
    // (document synonyms first, then the pinned PRESET_SYNONYMS, first match).
    const pinned = new Map<string, string | null>(PINS.labels.map((l: any) => [JSON.stringify([l.label, l.synonyms]), l.tag]));
    const refMatch = (label: string, syn: Record<string, string>) => {
      const s = label.trim();
      for (const [pat, tag] of [...Object.entries(syn), ...(PINS.preset_synonyms as [string, string][])]) if (new RegExp(pat, 'i').test(s)) return tag;
      return null;
    };
    let n = 0;
    for (const rel of walkFiles(FX)) {
      const j = tryJson(rel);
      if (j === undefined) continue;
      planDocs(j, (doc) => {
        const syn = doc.synonyms ?? {};
        for (const r of doc.rooms) {
          if (!isObj(r) || typeof r.label !== 'string') continue;
          const key = JSON.stringify([r.label, syn]);
          if (rel.startsWith('housing/')) expect(pinned.has(key), `${rel}: label ${JSON.stringify(r.label)} is in the frozen pin (amendment 6)`).toBe(true);
          const want = pinned.has(key) ? pinned.get(key)! : refMatch(r.label, syn);
          expect(matchLabel(r.label, syn) ?? null, `${rel}: matchLabel(${JSON.stringify(r.label)})`).toBe(want);
          n++;
        }
      });
    }
    expect(n, 'labels checked').toBeGreaterThanOrEqual(PINS.labels.length);

    // (c) resolveLabel on each loadable fixture plan room without a stated tag gives the pinned tag (= the loaded tag);
    // W_SYNONYM_AMBIGUOUS never appears in any plan.warnings.
    const plans = loadablePlans();
    const byRel = new Map(plans.map((p) => [p.rel, p]));
    for (const [rel, tags] of Object.entries<Record<string, string>>(PINS.resolved_tags)) {
      const p = byRel.get(rel);
      expect(p, `${rel}: still a loadable fixture plan`).toBeTruthy();
      for (const [id, tag] of Object.entries(tags)) {
        const r = (p!.raw.rooms as any[]).find((x) => x.id === id);
        expect(r && r.tag === undefined, `${rel} rooms/${id}: no stated tag`).toBe(true);
        const ctx = { planSynonyms: p!.raw.synonyms ?? {}, level: r.level, levelAnchors: levelAnchors(p!.raw, r.level) };
        expect(resolveLabel(r.label, ctx).tag, `${rel} rooms/${id}: resolveLabel(${JSON.stringify(r.label)})`).toBe(tag);
        expect(p!.plan.rooms.find((x) => x.id === id)!.tag, `${rel} rooms/${id}: loaded tag`).toBe(tag);
      }
    }
    for (const p of plans) {
      expect(synWarnings(p.plan), `${p.rel}: no W_SYNONYM_AMBIGUOUS in plan.warnings`).toEqual([]);
      if (PINS.resolved_tags[p.rel]) continue;
      // A loadable plan added after the pin date: resolveLabel agrees with the loader on every untagged room.
      for (const r of p.raw.rooms as any[]) {
        if (r.tag !== undefined || typeof r.label !== 'string') continue;
        const ctx = { planSynonyms: p.raw.synonyms ?? {}, level: r.level, levelAnchors: levelAnchors(p.raw, r.level) };
        expect(p.plan.rooms.find((x) => x.id === r.id)!.tag, `${p.rel} rooms/${r.id}: loaded tag = resolveLabel`).toBe(resolveLabel(r.label, ctx).tag);
      }
    }
  });

  it('synonyms.collisions_resolved_warned_chosen', () => {
    // (a) The contexts plan: loaded tags per the §11.5 table; plan.warnings holds no synonym warning.
    const stated = CC.plan, plan = load(structuredClone(stated));
    expect(synWarnings(plan), 'plan.warnings: no W_SYNONYM_AMBIGUOUS').toEqual([]);
    for (const e of CC.expected) {
      expect(plan.rooms.find((r) => r.id === e.room)!.tag, `${e.room} "${e.label}" (${e.context}, O ${e.O}, R ${e.R}): loaded tag`).toBe(e.tag);
      // resolveLabel directly, with the stated counts of the level.
      expect(levelAnchors(stated, e.level), `${e.room}: level counts`).toEqual({ office: e.O, residential: e.R });
      const res = resolveLabel(e.label, { planSynonyms: {}, level: e.level, levelAnchors: { office: e.O, residential: e.R } });
      expect({ tag: res.tag, rule: res.rule }, `${e.room}: resolveLabel`).toEqual({ tag: e.tag, rule: e.rule });
      expect(res.senses.map(senseOf), `${e.room}: senses`).toEqual(e.senses);
    }
    // (b) labelReport: exactly one W_SYNONYM_AMBIGUOUS per colliding room, with the expected senses, chosen and rule.
    const rep = labelReport(structuredClone(stated)) as any[];
    expect(rep.map((w) => w.room).sort(), 'one warning per colliding room').toEqual(CC.expected.map((e: any) => e.room).sort());
    for (const e of CC.expected) {
      const w = rep.find((x) => x.room === e.room);
      if (w.code !== undefined) expect(w.code).toBe('W_SYNONYM_AMBIGUOUS');
      expect({ label: w.label, chosen: w.chosen, rule: w.rule, senses: w.senses.map(senseOf) }, `${e.room}: warning`).toEqual({ label: e.label, chosen: e.chosen, rule: e.rule, senses: e.senses });
    }
    // (c) Writing the chosen sense as a plan-level entry and reloading: same tag, no warning for that label.
    for (const e of CC.expected) {
      const s2 = structuredClone(stated);
      s2.synonyms = { [`^${escapeRe(e.label)}$`]: e.chosen };
      const p2 = load(structuredClone(s2));
      expect(p2.rooms.find((r) => r.id === e.room)!.tag, `${e.room}: tag after writing the choice`).toBe(e.chosen);
      expect(synWarnings(p2), `${e.room}: plan.warnings after the choice`).toEqual([]);
      expect((labelReport(s2) as any[]).filter((w) => w.label === e.label), `${e.room}: no warning for "${e.label}" after the choice`).toEqual([]);
    }
    // (d) The plan-entry case: every colliding room takes its plan tag (rule 1); no warning anywhere.
    const pe = load(structuredClone(CC.plan_entry));
    expect(synWarnings(pe)).toEqual([]);
    expect(labelReport(structuredClone(CC.plan_entry)), 'plan entry: labelReport').toEqual([]);
    for (const e of CC.plan_entry_expected) {
      expect(pe.rooms.find((r) => r.id === e.room)!.tag, `${e.room}: plan-entry tag`).toBe(e.tag);
      const room = (CC.plan_entry.rooms as any[]).find((r) => r.id === e.room);
      const res = resolveLabel(e.label, { planSynonyms: CC.plan_entry.synonyms, level: room.level, levelAnchors: levelAnchors(CC.plan_entry, room.level) });
      expect({ tag: res.tag, rule: res.rule }, `${e.room}: resolveLabel with the plan entry`).toEqual({ tag: e.tag, rule: 'plan' });
    }
    // (e) The live fixture cases (§11.5): office-floor L00 "Café" (no anchors → legacy) and office-floor-cafe-moved L01
    // "Café" (office context): cafe-kitchen, one warning beside the plan, none in plan.warnings.
    for (const [rel, room, rule] of [['plans/office-floor.json', 'L00-cafe', 'legacy'], ['plans/office-floor-cafe-moved.json', 'L01-cafe', 'context']] as const) {
      const raw = fx(rel), p = load(structuredClone(raw));
      expect(p.rooms.find((r) => r.id === room)!.tag, `${rel}: ${room} tag`).toBe('cafe-kitchen');
      expect(synWarnings(p)).toEqual([]);
      const w = (labelReport(raw) as any[]).filter((x) => x.room === room);
      expect(w.map((x) => ({ label: x.label, chosen: x.chosen, rule: x.rule, senses: x.senses.map(senseOf) })), `${rel}: labelReport for ${room}`)
        .toEqual([{ label: 'Café', chosen: 'cafe-kitchen', rule, senses: CC.expected.find((e: any) => e.label === 'Café').senses }]);
    }
  });
});
