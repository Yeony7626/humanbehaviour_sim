// P6 gate, "Whole-building Snowdon" (owner 2026-11-03; spec OK 2026-11-04, "Spec OK both, defaults"; spec §13 P6, §11.8 W4,
// WB5 / WB6; "Read provided plans faithfully"). Line here: building.review_prefills_editable. (The other whole-building lines
// are packages/sim-core/test/p6-whole-building.test.ts and tools/revit/bridge/test_building_assembly.py.)
// Gate-author file (test agent): the coding agent builds against it and may not edit it or fixtures/whole-building/*.
//
// API assumed (as built, src/import/native/review.ts; readings recorded in the gate-author report):
//   The meta draft = fixtures/whole-building/native-capture.json meta.plan: the building: assembly's plan as the bridge
//     must give it, W4 prefills included (W4 is a connector part, §11.8 "What comes under spec"), with
//     native_source.buildingAssembly {id 'building:<phase>', levelIds, phaseId} beside the as-built groundAssembly.
//   readNativeDraft(draft, 'building:ph') accepts it; applyDraftEdit / editNativeRoom edit it; prepareNativeReview(draft,
//     file) returns { opened: null, issues } while any required detail is open, and an opened plan when none is.
//   A prefill's evidence and label are its sourceUse { label, evidence } (shown in the review as today).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyDraftEdit, editNativeRoom, prepareNativeReview, readNativeDraft, type NativeDraft } from '../src/import/native/review';

const NC = JSON.parse(readFileSync(new URL('../../../fixtures/whole-building/native-capture.json', import.meta.url), 'utf8'));
const E = NC.meta.expected;
const SEL: string = E.selection;
const PF = E.prefills;
const room = (d: NativeDraft, id: string) => d.rooms.find((r) => r.id === id)!;
/** Everything a prefill edit must leave alone: polygons, doors, links and their stops, targets (fixtures are targets), obstacles
 * other than a managed shaft footprint, levels and entrances. */
const geometry = (d: NativeDraft) => ({
  polygons: d.rooms.map((r) => [r.id, r.level, r.polygon]), doors: d.doors, links: d.vertical_links, targets: d.targets,
  obstacles: d.obstacles, levels: d.levels, entrances: d.entrances,
});

describe('P6 whole-building review (spec §13 P6 "Whole-building Snowdon")', () => {
  it('building.review_prefills_editable', () => {
    const draft = readNativeDraft(structuredClone(NC.meta.plan), SEL);
    // Prefills with their evidence (W4): Office Unit → open-plan; a unit with no count → 0 bedrooms, assumed; the kitchen
    // behind the public café → access staff (WB6), labelled "from the room name".
    const office = room(draft, PF.office.room), unit = room(draft, PF.unit_no_count.room), kitchen = room(draft, PF.kitchen.room);
    expect(office.tag, 'Office Unit → open-plan').toBe(PF.office.tag);
    expect(office.sourceUse?.evidence ?? '', 'the office prefill carries its source evidence').toContain(PF.office.evidence_includes);
    expect([unit.tag, unit.unit?.bedrooms], 'unit with no bedroom count → studio').toEqual(['unit', PF.unit_no_count.bedrooms]);
    expect(`${unit.sourceUse?.label ?? ''} ${unit.sourceUse?.evidence ?? ''}`, 'labelled assumed').toMatch(new RegExp(PF.unit_no_count.label, 'i'));
    expect(kitchen.access, 'kitchen behind the public café → WB6 staff').toBe(PF.kitchen.access);
    expect(`${kitchen.sourceUse?.label ?? ''} ${kitchen.sourceUse?.evidence ?? ''}`, 'WB6 prefill labelled').toMatch(new RegExp(PF.kitchen.label, 'i'));
    // Every prefill is editable and changes no polygon, door, link, stop, target or fixture.
    const before = geometry(draft);
    const edits: [string, Partial<NativeDraft['rooms'][number]>, (d: NativeDraft) => unknown, unknown][] = [
      [PF.office.room, { tag: 'cellular' }, (d) => room(d, PF.office.room).tag, 'cellular'],
      [PF.unit_no_count.room, { unit: { bedrooms: 1 } }, (d) => room(d, PF.unit_no_count.room).unit?.bedrooms, 1],
      [PF.kitchen.room, { access: 'occupant' }, (d) => room(d, PF.kitchen.room).access, 'occupant'],
    ];
    for (const [id, change, read, want] of edits) {
      const next = applyDraftEdit(draft, (n) => editNativeRoom(n, id, change));
      expect(read(next), `${id}: the edit is applied`).toEqual(want);
      expect(geometry(next), `${id}: the edit changes no polygon, door, link, stop, target or fixture`).toEqual(before);
    }
    // With every prefill in place no required detail is open: the review opens.
    const ready = prepareNativeReview(draft, 'whole-building fixture');
    expect(ready.issues, 'no required detail is open in the prefilled draft').toEqual([]);
    expect(ready.opened, 'the prefilled whole building opens for a run').not.toBeNull();
    // The run stays blocked while a required detail is open (the office layout, as today's review asks).
    const open = applyDraftEdit(draft, (n) => { delete room(n, PF.office.room).tag; });
    const blocked = prepareNativeReview(open, 'whole-building fixture');
    expect(blocked.opened, 'an open office layout blocks the run').toBeNull();
    expect(blocked.issues.join(' '), 'the issue names the office').toContain(office.label!);
  });
});
// ---------- Public space review (owner 2026-11-05; spec OK 2026-11-05, "Spec OK, defaults") ----------
// P6 gate, spec §13 P6 "Whole-building Snowdon" → "Public space"; rules §11.8 W8 (review), W6 / W7 ceilings, WB14, WB19,
// WB21. Line here: building.public_space_review_prefills. Gate-author block (test agent, 2026-11-05); appended, the test above
// is unchanged. Fixture fixtures/whole-building/native-public-space.json: `draft` = the native draft of public-space.json as
// the bridge's building: assembly gives it (sourceUse.outdoorUse from W8, no review prefill yet); hand values in `meta`.
//
// API assumed (gate-author readings; the one invented handle is `publicUse`, isolated in setUse below):
//   readNativeDraft(draft, 'building:ph') writes the W8 prefill into the draft, W4 style, on each passing outdoor room:
//     `publicUse: { use: 'dining' | 'open-space', cafe: <café room id>, label, evidence }` (label includes "from the room
//     name") and `ceiling_m2_per_person: 1.5`. The user removes a use with editNativeRoom(…, { publicUse: null }) (kept
//     removed on re-read) and edits it by editNativeRoom with a changed record or ceiling.
//   prepareNativeReview(draft, file).opened.runConfig.public holds outdoor_dining.links / open_space.rooms built from them;
//     the opened plan's rooms carry the ceiling. "not used: …" notes are in opened.warnings with the room's label; a linked
//     dining room with no source seat raises an issue naming the room and OUTDOOR_SEATS_UNPLACED (blocking).
//   Single-level mode: the ground floor of the same draft with no assembly. today's public-study selection is observed through
//     the study run config, which must equal publicStudyConfig(plan, cafés, { …study, diningRoomIds: today's rule }).
import { publicStudyConfig, publicStudyDefaults } from '../src/import/native/publicStudy';

describe('P6 public space review (spec §13 P6 "Whole-building Snowdon" → "Public space", §11.8 W8)', () => {
  const NPS = JSON.parse(readFileSync(new URL('../../../fixtures/whole-building/native-public-space.json', import.meta.url), 'utf8'));
  const X = NPS.meta.expected, SELP: string = NPS.meta.selection;
  const r = (d: NativeDraft, id: string) => d.rooms.find((x) => x.id === id)! as NativeDraft['rooms'][number] & Record<string, any>;
  const setUse = (d: NativeDraft, id: string, value: unknown) => applyDraftEdit(d, (n) => editNativeRoom(n, id, { publicUse: value } as any));
  const pub = (o: ReturnType<typeof prepareNativeReview>) => (o.opened?.runConfig as any)?.public ?? {};
  const ceilingOf = (o: ReturnType<typeof prepareNativeReview>, id: string) => o.opened?.plan.rooms.find((x) => x.id === id)?.ceiling_m2_per_person;

  it('building.public_space_review_prefills', () => {
    const raw = structuredClone(NPS.draft);
    const draft = readNativeDraft(structuredClone(raw), SELP);
    // Prefills: the café link and the ceiling on each passing room, labelled, with evidence; no geometry change.
    const dining = r(draft, 'g-dining'), park = r(draft, 'g-park');
    expect([dining.publicUse?.use, dining.publicUse?.cafe], 'Outdoor Covered Dining → dining, linked to the café').toEqual(['dining', X.outdoor_dining_links[0].cafe]);
    expect([park.publicUse?.use, park.publicUse?.cafe], 'Pocket Park → open space, linked to the café').toEqual(['open-space', X.open_space_rooms[0].cafe]);
    for (const id of X.ceiling_rooms) {
      expect(r(draft, id).ceiling_m2_per_person, `${id}: ceiling_m2_per_person prefill`).toBe(X.ceiling_m2_per_person);
      expect(`${r(draft, id).publicUse?.label ?? ''} ${r(draft, id).publicUse?.evidence ?? ''}`, `${id}: labelled ${X.label_includes}`).toContain(X.label_includes);
    }
    for (const id of ['g-plaza', 'l2-courtyard', 'g-cafe']) expect([r(draft, id).publicUse, r(draft, id).ceiling_m2_per_person], `${id}: no prefill`).toEqual([undefined, undefined]);
    expect(geometry(draft), 'the prefills change no polygon, door, link, stop, target or fixture').toEqual(geometry(raw as NativeDraft));
    // The reviewed config.
    const ready = prepareNativeReview(draft, 'public-space fixture');
    expect(ready.issues, 'no required detail open').toEqual([]);
    expect(ready.opened, 'the prefilled draft opens').not.toBeNull();
    expect(pub(ready).outdoor_dining?.links, 'reviewed config: public.outdoor_dining.links').toEqual(X.outdoor_dining_links);
    expect(pub(ready).open_space?.rooms, 'reviewed config: public.open_space.rooms').toEqual(X.open_space_rooms);
    for (const id of X.ceiling_rooms) expect(ceilingOf(ready, id), `${id}: ceiling on the opened plan`).toBe(X.ceiling_m2_per_person);
    // "not used" notes.
    const notes = ready.opened?.warnings ?? [];
    for (const n of X.not_used) expect(notes.some((w) => w.includes(n.label) && w.includes('not used') && w.includes(n.reason)), `${n.label}: listed "not used: ${n.reason}" (${notes.join(' | ')})`).toBe(true);
    // Editable: a changed ceiling and a removed use; removing a use removes its ceiling prefill. No geometry change.
    const edited = applyDraftEdit(draft, (n) => editNativeRoom(n, 'g-park', { ceiling_m2_per_person: 2 } as any));
    expect([r(edited, 'g-park').ceiling_m2_per_person, ceilingOf(prepareNativeReview(edited, 'f'), 'g-park')], 'the ceiling prefill is editable').toEqual([2, 2]);
    expect(geometry(edited), 'editing changes no geometry').toEqual(geometry(draft));
    const noDining = setUse(draft, 'g-dining', null);
    const o1 = prepareNativeReview(noDining, 'f');
    expect([r(noDining, 'g-dining').ceiling_m2_per_person, ceilingOf(o1, 'g-dining')], 'removing the dining use removes its ceiling prefill').toEqual([undefined, undefined]);
    expect(pub(o1).outdoor_dining, 'removing the dining use removes it from the config').toBeUndefined();
    expect(pub(o1).open_space?.rooms, 'the open space stays').toEqual(X.open_space_rooms);
    expect(geometry(noDining), 'removing changes no geometry').toEqual(geometry(draft));
    const noPark = setUse(draft, 'g-park', null), o2 = prepareNativeReview(noPark, 'f');
    expect([r(noPark, 'g-park').ceiling_m2_per_person, ceilingOf(o2, 'g-park'), pub(o2).open_space], 'removing the open space removes its ceiling and its key').toEqual([undefined, undefined, undefined]);
    expect(pub(o2).outdoor_dining?.links, 'the dining use stays').toEqual(X.outdoor_dining_links);
    // OUTDOOR_SEATS_UNPLACED: the dining room's seats removed → blocks until the dining use is removed.
    const unseated = applyDraftEdit(draft, (n) => { n.targets = n.targets.filter((t) => t.room !== 'g-dining'); });
    const blocked = prepareNativeReview(unseated, 'f');
    expect(blocked.opened, 'no seat in the linked dining room blocks the run').toBeNull();
    expect(blocked.issues.some((i) => i.includes(X.seats_unplaced.code) && i.includes(X.seats_unplaced.label)), `issue ${X.seats_unplaced.code} names ${X.seats_unplaced.label} (${blocked.issues.join(' | ')})`).toBe(true);
    const cleared = prepareNativeReview(setUse(unseated, 'g-dining', null), 'f');
    expect([cleared.issues, cleared.opened !== null], 'removing the dining use clears it').toEqual([[], true]);
    // ground: / single-level mode: no outdoor_dining or open_space key, no ceiling prefill, today's diningRoomIds.
    const G = X.ground_level;
    const single: any = structuredClone(raw);
    single.levels = single.levels.filter((l: any) => l.id === G);
    for (const k of ['rooms', 'doors', 'targets', 'entrances', 'obstacles', 'zones', 'service_points']) single[k] = single[k].filter((x: any) => x.level === G);
    single.vertical_links = [];
    single.native_source = { application: 'Revit', documentId: 'doc-ps', phaseId: 'ph' };
    const sd = readNativeDraft(single, G);
    expect(sd.rooms.filter((x: any) => x.publicUse !== undefined || x.ceiling_m2_per_person !== undefined).map((x) => x.id), 'single level: no public-space prefill or ceiling').toEqual([]);
    const plain = prepareNativeReview(sd, 'f');
    expect(['outdoor_dining', 'open_space'].filter((k) => k in pub(plain)), 'single level: no outdoor_dining / open_space key').toEqual([]);
    const study = { ...publicStudyDefaults, cafeStaff: 0, shopStaff: 0 };
    const st = prepareNativeReview(sd, 'f', [], study);
    expect(st.issues, 'single level public study opens').toEqual([]);
    const today = sd.rooms.filter((x) => x.access === 'public' && (x.tag === 'other' || x.tag === 'amenity') && x.sourceUse?.kind === 'outdoor' && /dining/i.test(x.label ?? '')).map((x) => x.id);
    expect(today, "today's diningRoomIds rule (hand)").toEqual(X.study_dining_room_ids);
    expect(['outdoor_dining', 'open_space'].filter((k) => k in pub(st)), 'study: no outdoor_dining / open_space key').toEqual([]);
    expect(st.opened!.plan.rooms.filter((x) => x.ceiling_m2_per_person !== undefined).map((x) => x.id), 'study: no ceiling prefill').toEqual([]);
    expect(st.opened!.runConfig, "study run config = today's selection").toEqual(publicStudyConfig(st.opened!.plan, ['g-cafe'], { ...study, diningRoomIds: X.study_dining_room_ids }));
  });
});
// ---------- Open edges of outdoor rooms: review (owner 2026-11-05; spec OK 2026-11-05, "Spec OK, defaults") ----------
// P6 gate, spec §13 P6 "Whole-building Snowdon" → "Open edges of outdoor rooms"; rule §11.8 W10 "Review" (W4 / W8 pattern),
// WB30, WB31, WB35; §11.8 W8 (the "not used" notes). Line here: building.open_edge_review. Gate-author block (test agent,
// 2026-11-06); appended, the tests above are unchanged. Fixture fixtures/whole-building/native-open-edge.json: meta.draft = the
// native draft as the W10 bridge must give it (hand-written), meta.review = hand values.
//
// API assumed (gate-author readings, A; the invented handles are looked up at run time so this file loads before the build):
//   nativeOpenEdges(draft): { door, entrance, room, label, evidence }[] — one row per W10 opening, label containing
//     "from the room boundary: no wall", evidence naming the separation line, the run length in m and the blocked parts
//     removed (read from the draft's native_source.doorProvenance rows {id, openEdge, nativeBoundaryId, runLengthM,
//     removedSpansM}, the gate author's reading of the bridge → review carrier).
//   removeOpenEdge(draft, doorId): NativeDraft — deletes the threshold and its entrance and renormalises the equal split.
//   The door edit is the existing checkDoorEdit + applyDraftEdit. The W8 prefill handle is `publicUse` (as the block above).
//   "not used: …" notes: in opened.warnings (as the block above), or, when the review cannot open, in its issues or a
//   `notes` array of the review result (the W8 checks run on the draft, W10 "Review"; a blocked review still lists them).
//   W11 applies to this draft (units + office / café / outdoor rooms): the opened plan drops Lobby B, Unit B1 and E-B. Reading:
//   "after one removal the remaining shares are equal again (1/2 each)" is checked on the draft (E-B + one park entrance); the
//   opened plan's remaining entrance then has share 1 (checked as "equal, summing to 1"). With both openings removed the office
//   has no route and, E-B being residential context, no entrance is left: the review cannot open, so the park's "not used: no
//   street door" note is read from the blocked review result (any channel above).
import * as review from '../src/import/native/review';

const RV = review as any;
const fxWB = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/whole-building/${name}`, import.meta.url), 'utf8'));
const tryImport = async (rel: string): Promise<any> => {
  try { return await import(/* @vite-ignore */ new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')); } catch { return {}; }
};
/** An invented W11 handle: on review.ts, else on the optional helper module import/native/residentialContext.ts (§14). */
const w11 = async (name: string) => RV[name] ?? (await tryImport('../src/import/native/residentialContext.ts'))[name];

describe('P6 open edges review (spec §13 P6 "Whole-building Snowdon" → "Open edges of outdoor rooms", §11.8 W10)', () => {
  const NOE = fxWB('native-open-edge.json'), X = NOE.meta.review, SELO: string = NOE.meta.expected.selection;
  const r = (d: NativeDraft, id: string) => d.rooms.find((x) => x.id === id)! as NativeDraft['rooms'][number] & Record<string, any>;
  const sharesOf = (es: { id: string; arrival_share: number }[]) => Object.fromEntries(es.map((e) => [e.id, e.arrival_share]));
  const notes = (o: ReturnType<typeof prepareNativeReview>): string[] => [...(o.opened?.warnings ?? []), ...o.issues, ...(((o as any).notes ?? []) as string[])];
  const notUsed = (o: ReturnType<typeof prepareNativeReview>, label: string) => notes(o).filter((w) => w.includes(label) && w.includes('not used'));

  it('building.open_edge_review', () => {
    const raw = structuredClone(NOE.meta.draft);
    const draft = readNativeDraft(structuredClone(raw), SELO);
    const ids = Object.keys(X.openings).sort();
    expect([typeof RV.nativeOpenEdges, typeof RV.removeOpenEdge], 'review handles nativeOpenEdges, removeOpenEdge (A)').toEqual(['function', 'function']);
    // Both entrances are listed "from the room boundary: no wall" with their evidence.
    const before = structuredClone(draft);
    const list: { door: string; entrance: string; room: string; label: string; evidence: string }[] = RV.nativeOpenEdges(draft);
    expect(list.map((x) => x.door).sort(), 'one listing row per W10 opening').toEqual(ids);
    for (const row of list) {
      const want = X.openings[row.door];
      expect(row.entrance, `${row.door}: its entrance`).toBe(draft.entrances.find((e) => e.door === row.door)?.id);
      expect(row.room, `${row.door}: the outdoor room`).toBe(X.park);
      expect(row.label, `${row.door}: labelled`).toContain(X.label);
      expect(row.evidence, `${row.door}: evidence names the separation line`).toContain(want.separator);
      expect(row.evidence, `${row.door}: evidence gives the run length ${want.length_m} m`).toMatch(new RegExp(`\\b${want.length_m}(\\.0+)?\\s?m\\b`));
      if (want.removed_m !== undefined) expect(row.evidence, `${row.door}: evidence gives the blocked part removed (${want.removed_m} m)`).toMatch(new RegExp(`\\b${String(want.removed_m).replace('.', '\\.')}0*\\s?m\\b`));
    }
    expect(draft, 'listing changes nothing in the draft').toEqual(before);
    expect(geometry(draft), 'the prefills change no polygon, door, link, stop, target or fixture').toEqual(geometry(raw as NativeDraft));
    // Editable through the door edit (kind → steps / ramp), changing nothing else.
    for (const id of ids) {
      for (const kind of ['steps', 'ramp'] as const) {
        const door = { ...structuredClone(draft.doors.find((d) => d.id === id)!), kind, rise_m: 0.15, ...(kind === 'ramp' ? { length_m: 1.8 } : {}) } as any;
        expect(() => review.checkDoorEdit(draft, door), `${id}: the door edit accepts kind ${kind}`).not.toThrow();
        const next = applyDraftEdit(draft, (n) => { n.doors = n.doors.map((d) => (d.id === id ? door : d)); });
        expect(next.doors.find((d) => d.id === id)?.kind, `${id}: kind ${kind} applied`).toBe(kind);
        const g0 = geometry(draft), g1 = geometry(next);
        expect({ ...g1, doors: g1.doors.filter((d) => d.id !== id) }, `${id} → ${kind}: no polygon, other door, link, stop, target or fixture changes`).toEqual({ ...g0, doors: g0.doors.filter((d) => d.id !== id) });
      }
    }
    // The park is prefilled as an open space linked to Café (W8), not "not used"; Courtyard reads "not used: no street door".
    expect([r(draft, X.park).publicUse?.use, r(draft, X.park).publicUse?.cafe], 'the park: open space linked to Café').toEqual(['open-space', X.cafe]);
    const ready = prepareNativeReview(draft, 'open-edge fixture');
    expect(ready.issues, 'the draft opens (office reached through the park entrances)').toEqual([]);
    expect(notUsed(ready, X.park_label), 'the park is not listed "not used"').toEqual([]);
    expect(notUsed(ready, X.courtyard_label).some((w) => w.includes(X.not_used_no_street_door)), `Courtyard reads "not used: no street door" (${notes(ready).join(' | ')})`).toBe(true);
    // Removable: one removal → the threshold and its entrance are gone, the remaining shares equal again (draft: 1/2 each).
    const one = RV.removeOpenEdge(draft, ids[0]) as NativeDraft;
    expect([one.doors.some((d) => d.id === ids[0]), one.entrances.some((e) => e.door === ids[0])], 'removal deletes the threshold and its entrance').toEqual([false, false]);
    const g0 = geometry(draft), g1 = geometry(one);
    expect({ ...g1, doors: g1.doors, entrances: undefined }, 'removal changes no polygon, other door, link, stop, target or fixture').toEqual({ ...g0, doors: g0.doors.filter((d) => d.id !== ids[0]), entrances: undefined });
    for (const [id, s] of Object.entries(sharesOf(one.entrances))) expect(Math.abs(s - X.shares_after_one_removal), `draft after one removal: ${id} share 1/2 (${X.shares_why})`).toBeLessThanOrEqual(1e-9);
    const oneOpen = prepareNativeReview(one, 'open-edge fixture');
    const os = Object.values(sharesOf((oneOpen.opened?.rawPlan as any)?.entrances ?? []));
    expect([os.length > 0, os.every((s) => Math.abs(s - os[0]) <= 1e-9), Math.abs(os.reduce((a, b) => a + b, 0) - 1) <= 1e-9], 'opened after one removal (W11 applied): the remaining shares are equal and sum to 1').toEqual([true, true, true]);
    // Both removed: the park reads "not used: no street door".
    const both = RV.removeOpenEdge(one, ids[1]) as NativeDraft;
    expect(both.doors.filter((d) => d.kind === 'opening').map((d) => d.id), 'both openings removed').toEqual([]);
    const bothReview = prepareNativeReview(both, 'open-edge fixture');
    expect(notUsed(bothReview, X.park_label).some((w) => w.includes(X.not_used_no_street_door)), `both removed: the park reads "not used: no street door" (${notes(bothReview).join(' | ')})`).toBe(true);
  });
});

// ---------- Residential as context: review and views (owner 2026-11-05 / spec OK 2026-11-06, "Spec OK, defaults") ----------
// P6 gate, spec §13 P6 "Whole-building Snowdon" → "Residential as context"; rule §11.8 W11 (WB36–WB43); §14 "Amendment,
// residential as context". Lines here (ui): context.classified_from_stops_served, context.opened_plan_drops_residential,
// context.no_grade_reported_not_bypassed (ui part), context.views_and_findings_skip_context, context.untouched_unchanged (ui
// part). Their sim-core parts are in packages/sim-core/test/p6-whole-building.test.ts. Gate-author block (test agent,
// 2026-11-06); appended. Fixtures fixtures/whole-building/resi-context.json (meta.plan = the native draft, meta = hand
// classification), resi-context-open.json (the expected opened plan), resi-context-gap.json, resi-only.json (meta.pins = the
// pre-amendment opened plan at this commit), native-open-edge.json meta.ground_draft (the `ground:` draft).
//
// API assumed (gate-author readings, A; looked up at run time):
//   classifyResidentialContext(draft): { rooms: string[]; links: string[]; levels: string[]; reasons: { id, rule, evidence,
//     label }[] } — pure (the §14 helper import/native/residentialContext.ts, or review.ts).
//   answerCoreNoGrade(draft, 'run-anyway'): NativeDraft — the W11 answer (2) "run anyway".
//   prepareNativeReview(draft).opened.rawPlan = the opened plan (stated); LINK_CONTEXT_ONLY notes in opened.warnings;
//     CORE_NO_GRADE in issues (blocking), naming the group "commercial", the link id and its gap text.
//   src/view/residentialContext.ts: CONTEXT_STYLE (the one hatch style: angle_deg 45, spacing_px 6, opacity 0.25, WB42),
//     contextStyleOf('plan' | 'movement' | '3d') (the style object each view draws with), contextFloors(opened) (level ids with
//     a floor button), contextNote(opened) (the Plan-tab note), contextDrawList(opened, level): { rooms: { id, style }[];
//     labels: { text }[] }.
//   Level ids are `<native id>:<phase id>` (readNativeDraft); §13's "L3" is level L3:ph (name "L3").
//   Findings / room peaks / flows: findings(buildModel(...)) of the opened plan's seed-1 run with the review's run config, as
//     design-review.test.ts builds them; "names no context id" = no context id occurs in the JSON of the findings or the model.
import { createHash } from 'node:crypto';
import { createSim, loadPlan, programmesOf, resolveConfig } from '@behavior-sim/sim-core';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel } from '../src/app/design/model';
import { findings } from '../src/app/design/findings';

describe('P6 residential as context (spec §13 P6 "Whole-building Snowdon" → "Residential as context", §11.8 W11)', () => {
  const RC = fxWB('resi-context.json'), RO = fxWB('resi-context-open.json'), GAPF = fxWB('resi-context-gap.json'), ONLY = fxWB('resi-only.json');
  const CM = RC.meta, SELR: string = CM.selection, LABEL = 'Residential (not simulated)';
  const CTX_ROOMS = CM.context.rooms as Record<string, number>, CTX_LINKS = CM.context.links as Record<string, number>;
  const CTX_IDS = [...Object.keys(CTX_ROOMS), ...Object.keys(CTX_LINKS)];
  const draftOf = (plan: unknown) => readNativeDraft(structuredClone(plan), SELR);
  const strip = (p: any) => { const q = structuredClone(p); delete q.meta; if (q.native_source) delete q.native_source.residential_context; return q; };
  const sortById = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
  const opened = () => {
    const o = prepareNativeReview(draftOf(CM.plan), 'resi-context fixture');
    expect(o.issues, 'resi-context opens').toEqual([]);
    return o.opened!;
  };

  it('context.classified_from_stops_served', async () => {
    const classify = await w11('classifyResidentialContext');
    expect(typeof classify, 'W11 handle classifyResidentialContext (A)').toBe('function');
    const draft = draftOf(CM.plan), before = structuredClone(draft);
    const c = classify(draft);
    // Context = exactly the units, the residential lobby, parcel room, corridors 2 / 3, R's shafts, R and both RS flights.
    expect([...c.rooms].sort(), `context rooms (${CM.context_why})`).toEqual(Object.keys(CTX_ROOMS).sort());
    expect([...c.links].sort(), 'context links: R and both RS flights').toEqual(Object.keys(CTX_LINKS).sort());
    expect(c.levels, 'context levels').toEqual(CM.context.levels);
    for (const id of CM.not_context) expect([...c.rooms, ...c.links], `${id} is not context`).not.toContain(id);
    // Each context element carries its W11 rule number and evidence, labelled "Residential (not simulated)".
    expect(c.reasons.map((x: any) => x.id).sort(), 'one reason per context element').toEqual([...CTX_IDS].sort());
    for (const x of c.reasons) {
      expect(x.rule, `${x.id}: W11 rule number`).toBe(CTX_ROOMS[x.id] ?? CTX_LINKS[x.id]);
      expect(typeof x.evidence === 'string' && x.evidence.trim().length > 0, `${x.id}: evidence`).toBe(true);
      expect(x.label, `${x.id}: label`).toBe(LABEL);
    }
    // The draft (rooms, doors, links, stops, targets, obstacles, levels, entrances and W4 prefills) is deep-equal before and
    // after classification (and after opening the review).
    expect(draft, 'the draft is unchanged by classification').toEqual(before);
    prepareNativeReview(draft, 'resi-context fixture');
    expect(draft, 'the draft is unchanged by opening the review').toEqual(before);
    // No switch per building, level or run: no exported handle and no review text that turns the rule on or off.
    const helper = await tryImport('../src/import/native/residentialContext.ts');
    const names = [...Object.keys(review), ...Object.keys(helper)].filter((k) => /resid|context/i.test(k) && /toggle|switch|enable|disable|include|exclude|simulate|mode/i.test(k));
    expect(names, 'no exported switch for residential context').toEqual([]);
    const src = ['../src/import/native/review.ts', '../src/import/native/NativeReview.tsx', '../src/import/native/residentialContext.ts']
      .map((rel) => { try { return readFileSync(new URL(rel, import.meta.url), 'utf8'); } catch { return ''; } }).join('\n');
    expect(src.match(/(simulate|include|show)\s+(the\s+)?residential|residential[^\n]{0,40}(toggle|switch|checkbox)/gi) ?? [], 'no review control to simulate / include residential').toEqual([]);
  });

  it('context.opened_plan_drops_residential', () => {
    const draft = draftOf(CM.plan), o = opened(), raw: any = o.rawPlan, want = RO;
    // `opened` deep-equals resi-context-open.json (residential_context checked below, its evidence wording is the builder's).
    expect(strip(raw), 'opened plan deep-equals resi-context-open.json').toEqual(strip(want));
    // No room, door, link, stop, target, zone, obstacle, service point or entrance names a context id; D-short and E-res absent.
    const body = JSON.stringify({ ...raw, native_source: undefined });
    for (const id of [...CTX_IDS, ...CM.opened.absent]) expect(body.includes(`"${id}"`), `the opened plan does not name ${id}`).toBe(false);
    // C keeps its G and L2 stops; its L3 stop is dropped.
    expect(raw.vertical_links.find((l: any) => l.id === 'lift-C')?.stops.map((s: any) => s.level), 'lift-C stops').toEqual(CM.opened.lift_c_stops);
    // M is removed with one LINK_CONTEXT_ONLY {M} note, the only one; issues = [].
    expect(raw.vertical_links.some((l: any) => l.id === 'stair-M'), 'stair-M removed').toBe(false);
    const notes = o.warnings.filter((w) => w.includes('LINK_CONTEXT_ONLY'));
    expect([notes.length, notes.every((w) => w.includes('stair-M'))], `one LINK_CONTEXT_ONLY note, naming stair-M (${notes.join(' | ')})`).toEqual([1, true]);
    // E-cafe and E-lobby share 1/2 each ± 1e-9.
    for (const [id, s] of Object.entries<number>(CM.opened.entrances)) expect(Math.abs(raw.entrances.find((e: any) => e.id === id).arrival_share - s), `${id} share`).toBeLessThanOrEqual(1e-9);
    expect(raw.entrances.map((e: any) => e.id).sort(), 'remaining entrances').toEqual(Object.keys(CM.opened.entrances).sort());
    // levels = G, L2, L3 with no room on L3; every kept entity deep-equals the draft's.
    expect(raw.levels, 'levels G, L2, L3 kept').toEqual(draft.levels);
    expect(raw.rooms.filter((x: any) => x.level === CM.context.levels[0]).map((x: any) => x.id), 'no room on L3').toEqual([]);
    for (const key of ['rooms', 'doors', 'targets', 'obstacles', 'zones', 'service_points'] as const)
      for (const item of raw[key]) expect(item, `kept ${key}/${item.id} deep-equals the draft's`).toEqual((draft as any)[key].find((x: any) => x.id === item.id));
    for (const l of raw.vertical_links) {
      const d0: any = draft.vertical_links.find((x) => x.id === l.id);
      expect({ ...l, stops: undefined }, `kept link ${l.id}`).toEqual({ ...d0, stops: undefined });
      for (const s of l.stops) expect(d0.stops, `kept link ${l.id}: stop on ${s.level} as drawn`).toContainEqual(s);
    }
    for (const e of raw.entrances) expect({ ...e, arrival_share: 0 }, `kept entrance ${e.id}`).toEqual({ ...draft.entrances.find((x) => x.id === e.id), arrival_share: 0 });
    // native_source.residential_context lists every context element, geometry deep-equal to the draft's, levels [L3].
    const rcx = raw.native_source?.residential_context;
    expect(rcx, 'native_source.residential_context written').toBeTruthy();
    expect(rcx.levels, 'residential_context.levels').toEqual(CM.context.levels);
    expect(sortById(rcx.rooms), 'residential_context.rooms (id, level, label, polygon as drawn)').toEqual(sortById(draft.rooms.filter((x) => CTX_ROOMS[x.id] !== undefined).map((x) => ({ id: x.id, level: x.level, label: x.label, polygon: x.polygon }))));
    expect(sortById(rcx.doors), 'residential_context.doors (every door with a context room)').toEqual(sortById(draft.doors.filter((d) => CM.opened.removed_doors.includes(d.id)).map((d) => ({ id: d.id, level: d.level, kind: d.kind, segment: d.segment }))));
    const ctxLinks = rcx.links.filter((l: any) => l.id !== 'stair-M');
    expect(sortById(ctxLinks), 'residential_context.links (R, RS flights; stops as drawn)').toEqual(sortById(draft.vertical_links.filter((l) => CTX_LINKS[l.id] !== undefined).map((l) => ({ id: l.id, type: l.type, stops: l.stops.map((s) => ({ level: s.level, point: s.point })) }))));
    expect(rcx.entrances, 'residential_context.entrances').toEqual(['E-res']);
    expect(Object.fromEntries(rcx.reasons.map((x: any) => [x.id, x.rule])), 'residential_context.reasons: rule per element').toEqual({ ...CTX_ROOMS, ...CTX_LINKS });
    // loadPlan returns no error.
    const lp = loadPlan(structuredClone(raw));
    expect(Array.isArray(lp) ? lp.map((e: any) => e.code + ' ' + e.message) : [], 'loadPlan of the opened plan').toEqual([]);
  });

  it('context.no_grade_reported_not_bypassed', async () => {
    const G = GAPF.meta, draft = draftOf(G.plan), N = G.core_no_grade;
    // CORE_NO_GRADE {group: "commercial"} names C and "no captured door on G" and blocks the run.
    const r1 = prepareNativeReview(draft, 'resi-context-gap fixture');
    expect(r1.opened, `CORE_NO_GRADE blocks the run (${N.why})`).toBeNull();
    expect(r1.issues.some((i) => i.includes(N.code) && i.includes(N.group) && i.includes(N.link) && i.includes(N.gap)), `an issue ${N.code} {${N.group}} naming ${N.link} and "${N.gap}" (${r1.issues.join(' | ')})`).toBe(true);
    // Adding a door C Hall ↔ Lobby with the existing door edit clears it.
    expect(() => review.checkDoorEdit(draft, G.fix_door), 'the door edit accepts C Hall ↔ Lobby').not.toThrow();
    const fixed = applyDraftEdit(draft, (n) => { n.doors = [...n.doors, structuredClone(G.fix_door)]; });
    const r2 = prepareNativeReview(fixed, 'resi-context-gap fixture');
    expect([r2.issues, r2.opened !== null], 'the door clears CORE_NO_GRADE').toEqual([[], true]);
    // "Run anyway" opens a plan with no R, RS, D-short or context room.
    const answer = await w11('answerCoreNoGrade');
    expect(typeof answer, 'W11 handle answerCoreNoGrade (A)').toBe('function');
    const r3 = prepareNativeReview(answer(draft, 'run-anyway'), 'resi-context-gap fixture');
    expect(r3.opened, 'run anyway opens the plan').not.toBeNull();
    const raw: any = r3.opened!.rawPlan, body = JSON.stringify({ ...raw, native_source: undefined });
    for (const id of G.run_anyway_absent) expect(body.includes(`"${id}"`), `run anyway: ${id} absent`).toBe(false);
    // The plan the sim-core half runs (meta.run_anyway_plan) has the same rooms, doors, links and entrances.
    const ids = (p: any) => ['rooms', 'doors', 'vertical_links', 'entrances'].map((k) => p[k].map((x: any) => x.id).sort());
    expect(ids(raw), 'run anyway: the ids of meta.run_anyway_plan').toEqual(ids(G.run_anyway_plan));
  });

  it('context.views_and_findings_skip_context', { timeout: 1_800_000 }, async () => {
    const o = opened();
    const V = await tryImport('../src/view/residentialContext.ts');
    expect(['CONTEXT_STYLE', 'contextStyleOf', 'contextFloors', 'contextNote', 'contextDrawList'].filter((k) => V[k] === undefined), 'view handles (A)').toEqual([]);
    // The floor list is [G, L2]; the Plan tab note reads "Residential (not simulated): L3".
    expect(V.contextFloors(o), 'floor buttons').toEqual(CM.views.floors);
    expect(V.contextNote(o), 'Plan tab note').toBe(CM.views.note);
    // The context draw list of G and L2: each context room once, one hatch style; one label per contiguous context area.
    expect(V.CONTEXT_STYLE, 'the one hatch style (WB42)').toMatchObject(CM.views.hatch);
    const ctxRooms = RC.meta.plan.rooms.filter((x: any) => CTX_ROOMS[x.id] !== undefined);
    for (const [level, labels] of Object.entries<number>(CM.views.labels_per_level)) {
      const dl = V.contextDrawList(o, level);
      expect(dl.rooms.map((x: any) => x.id).sort(), `${level}: each context room once`).toEqual(ctxRooms.filter((x: any) => x.level === level).map((x: any) => x.id).sort());
      expect(dl.rooms.every((x: any) => x.style === V.CONTEXT_STYLE), `${level}: one hatch style`).toBe(true);
      expect(dl.labels.map((x: any) => x.text), `${level}: one label per contiguous context area`).toEqual(Array(labels).fill(LABEL));
    }
    for (const view of ['plan', 'movement', '3d']) expect(V.contextStyleOf(view), `${view}: the same style object`).toBe(V.CONTEXT_STYLE);
    // Findings, §11.7 room peaks, flows and cards name no context id; programmesOf holds no residential entry.
    const cfg: any = { ...(o.runConfig ?? {}), run: { ...((o.runConfig as any)?.run ?? {}), seed: 1, headless: true } };
    const sim = createSim(o.plan, structuredClone(cfg));
    sim.step(sim.total_steps);
    const runs = [{ record: sim.runRecord(), events: [...sim.events] }];
    const d = computeDesign(o.rawPlan, structuredClone(cfg), runs);
    const model = buildModel(o.plan, resolveConfig(structuredClone(cfg)), d.static, d.runs, runs.map((x) => x.record));
    const text = JSON.stringify({ findings: findings(model), model });
    expect(CTX_IDS.filter((id) => text.includes(id)), 'findings, peaks, flows and cards name no context id').toEqual([]);
    expect(programmesOf(o.plan, o.runConfig as any), 'programmesOf holds no residential entry').not.toContain('residential');
  });

  it('context.untouched_unchanged', () => {
    // resi-only.json: the opened plan has no residential_context key and is byte-equal to the pre-amendment pin.
    const P = ONLY.meta.pins;
    const a = prepareNativeReview(draftOf(ONLY.meta.plan), 'resi-only fixture');
    expect(a.issues, 'resi-only opens').toEqual([]);
    const raw: any = a.opened!.rawPlan, text = JSON.stringify(raw);
    expect(raw.native_source && 'residential_context' in raw.native_source, 'resi-only: no residential_context key').toBe(false);
    expect([createHash('sha256').update(text).digest('hex'), a.opened!.hash], `resi-only: byte-equal to the pin (${P.why})`).toEqual([P.raw_plan_sha256, P.plan_hash]);
    // A `ground:` draft (native-open-edge.json) opens with no residential_context key.
    const NOE = fxWB('native-open-edge.json');
    let g: ReturnType<typeof prepareNativeReview> | undefined, err = '';
    try { g = prepareNativeReview(readNativeDraft(structuredClone(NOE.meta.ground_draft), NOE.meta.expected.ground_selection), 'open-edge ground fixture'); } catch (e) { err = (e as Error).message; }
    expect(err, 'the ground: draft is read').toBe('');
    expect(g?.issues, 'the ground: draft opens').toEqual([]);
    const graw: any = g?.opened?.rawPlan;
    expect(!!graw && !(graw.native_source && 'residential_context' in graw.native_source), 'ground: no residential_context key').toBe(true);
    // building.review_prefills_editable passes unchanged: the prefilled native-capture draft still opens with no issue.
    const NC2 = fxWB('native-capture.json');
    const nc = prepareNativeReview(readNativeDraft(structuredClone(NC2.meta.plan), NC2.meta.expected.selection), 'whole-building fixture');
    expect([nc.issues, nc.opened !== null], 'native-capture: the prefilled whole building still opens').toEqual([[], true]);
  });
});

// ---------- Snowdon follow-ups (a)–(f) (owner 2026-11-06, "Yes, all five"; (f) "you missed some resi. unit. check all") ----------
// P6 gate, spec §13 P6 "Whole-building Snowdon" → "Snowdon follow-ups (a)–(f)"; rules §11.8 W10 step 2 (a), W8 "Seats on the
// room's own floor" (e), W11 parking levels (d), rules 6 / 7 and the section rule (f). Spec OK 2026-11-06 (proxy for Yeony;
// (f2) owner "Yes, both"). Lines here (ui): building.open_edge_obstacles_removed (ui part), building.seats_on_room_floor (ui
// part), context.parking_level_simulated, context.named_sections_and_homes, context.amendments_untouched. Their python parts are
// tools/revit/bridge/test_open_edges.py and test_seat_datum.py. Gate-author block (test agent, 2026-11-06); appended, the tests
// above are unchanged. Fixtures fixtures/whole-building/native-open-edge-blocked.json (meta.draft), native-raised-dining.json
// (meta.draft, draft_v1, draft_v2), resi-context-more.json (meta.plan + hand classification), resi-context-more-open.json.
//
// API assumed (gate-author readings, A; the W11 / view handles are the ones the blocks above already use):
//   - building.open_edge_obstacles_removed: the west run removed entirely is carried in the draft as a
//     native_source.doorProvenance row with openEdge true, no `id`, and `removed` {from_m, to_m, length_m, obstacleId}[] (the
//     fixture's draft). "The review lists the west run …" = some text in the review's channels (opened.warnings, issues, a
//     `notes` array) or in a nativeOpenEdges(draft) row (label + evidence) that holds every meta.review.west_note_includes part:
//     "open edge under", the obstacle's name, "no entrance", the removed length "9.4 m" and the obstacle id.
//   - building.seats_on_room_floor: "review of the base output" = prepareNativeReview(readNativeDraft(meta.draft)); v1 / v2 =
//     meta.draft_v1 / draft_v2 (the bridge outputs of the variants). OUTDOOR_SEATS_UNPLACED is a blocking issue naming the room
//     label (as building.public_space_review_prefills reads it).
//   - context lines: classifyResidentialContext(draft).reasons[].{id, rule, evidence}; contextFloors(opened) = the floor list;
//     opened.rawPlan.native_source.residential_context as the block above. "Context levels" = classify(...).levels and
//     residential_context.levels. A LINK_CONTEXT_ONLY link may appear in residential_context.links without a reason (as
//     stair-M above).
//   - context.amendments_untouched: "the six 'Residential as context' lines … pass unchanged" are those tests themselves
//     (this file and p6-whole-building.test.ts), run in their own right; this test re-checks resi-context.json and the resi-only pin.
describe('P6 Snowdon follow-ups (spec §13 P6 "Whole-building Snowdon" → "Snowdon follow-ups (a)–(f)", §11.8 W8, W10, W11)', () => {
  const allNotes = (o: ReturnType<typeof prepareNativeReview>): string[] => [...(o.opened?.warnings ?? []), ...o.issues, ...(((o as any).notes ?? []) as string[])];
  const pubOf = (o: ReturnType<typeof prepareNativeReview>) => (o.opened?.runConfig as any)?.public ?? {};
  const stripRcx = (p: any) => { const q = structuredClone(p); delete q.meta; if (q.native_source) delete q.native_source.residential_context; return q; };
  const sortById = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));

  it('building.open_edge_obstacles_removed', () => {
    const F = fxWB('native-open-edge-blocked.json'), X = F.meta.review, E = F.meta.expected;
    const draft = readNativeDraft(structuredClone(F.meta.draft), E.selection);
    const o = prepareNativeReview(draft, 'open-edge-blocked fixture');
    const rows: { label: string; evidence: string }[] = typeof RV.nativeOpenEdges === 'function' ? RV.nativeOpenEdges(draft) : [];
    const texts = [...allNotes(o), ...rows.map((r) => `${r.label} ${r.evidence}`)];
    const hit = texts.filter((t) => (X.west_note_includes as string[]).every((part) => t.includes(part)));
    expect(hit.length, `the review lists the west run "open edge under ‹raised surface name›, no entrance" with 9.4 m and the obstacle id (${X.why}); texts: ${texts.join(' | ')}`).toBeGreaterThan(0);
    // The park is still an open space linked to Café (W8).
    const park = draft.rooms.find((r) => r.id === X.park) as any;
    expect([park?.publicUse?.use, park?.publicUse?.cafe], 'the park: open space linked to Café').toEqual(['open-space', X.cafe]);
    expect(o.issues, 'the draft opens').toEqual([]);
    expect(pubOf(o).open_space?.rooms, 'reviewed config: the park is an open space linked to Café').toEqual([{ room: X.park, cafe: X.cafe }]);
    expect(allNotes(o).filter((w) => w.includes(X.park_label) && w.includes('not used')), 'the park is not listed "not used"').toEqual([]);
  });

  it('building.seats_on_room_floor', () => {
    const F = fxWB('native-raised-dining.json'), E = F.meta.expected, SEL: string = F.meta.selection;
    const open = (d: unknown, what: string) => prepareNativeReview(readNativeDraft(structuredClone(d), SEL), what);
    const base = open(F.meta.draft, 'raised-dining fixture');
    expect(base.issues.filter((i) => i.includes(E.seats_unplaced.code)), 'base: no OUTDOOR_SEATS_UNPLACED').toEqual([]);
    expect(base.issues, 'base: the review opens').toEqual([]);
    expect(pubOf(base).outdoor_dining?.links, `base: public.outdoor_dining.links (${E.links_why})`).toEqual(E.outdoor_dining_links);
    for (const v of ['draft_v1', 'draft_v2']) {
      const r = open(F.meta[v], `raised-dining ${v}`);
      expect(r.opened, `${v}: the run is blocked`).toBeNull();
      expect(r.issues.some((i) => i.includes(E.seats_unplaced.code) && i.includes(E.seats_unplaced.label)), `${v}: OUTDOOR_SEATS_UNPLACED {${E.seats_unplaced.label}} blocks (${r.issues.join(' | ')})`).toBe(true);
    }
  });

  const RCM = fxWB('resi-context-more.json'), RCMO = fxWB('resi-context-more-open.json'), MM = RCM.meta;
  const MCTX = { ...(MM.context.rooms as Record<string, number>), ...(MM.context.links as Record<string, number>) };
  const moreDraft = (plan: unknown = MM.plan) => readNativeDraft(structuredClone(plan), MM.selection);

  it('context.parking_level_simulated', async () => {
    const classify = await w11('classifyResidentialContext');
    expect(typeof classify, 'W11 handle classifyResidentialContext (A)').toBe('function');
    const V = await tryImport('../src/view/residentialContext.ts');
    expect(typeof V.contextFloors, 'view handle contextFloors (A)').toBe('function');
    const P: string = MM.parking_variant.level;
    const c = classify(moreDraft());
    expect(c.rooms, '"Parkade" is not context').not.toContain('parkade');
    expect(c.levels, 'P is not a context level').not.toContain(P);
    const o = prepareNativeReview(moreDraft(), 'resi-context-more fixture');
    expect(o.issues, 'resi-context-more opens').toEqual([]);
    const raw: any = o.opened?.rawPlan;
    expect(raw?.rooms.some((r: any) => r.id === 'parkade'), 'Parkade is in the opened plan').toBe(true);
    expect(o.opened ? V.contextFloors(o.opened) : [], 'the floor list holds P').toContain(P);
    // C keeps its P stop; R and RS (every RS flight) are removed whole, their P stops with them; R's P shaft room is rule 3.
    expect(raw?.vertical_links.find((l: any) => l.id === 'lift-C')?.stops.map((s: any) => s.level), 'lift-C keeps P, G, L2').toEqual(MM.opened.lift_c_stops);
    for (const id of ['lift-R', 'stair-RS-0', 'stair-RS-1', 'stair-RS-2']) expect(raw?.vertical_links.some((l: any) => l.id === id), `${id} removed whole`).toBe(false);
    expect(raw?.vertical_links.flatMap((l: any) => l.stops.filter((s: any) => s.level === P).map(() => l.id)), 'the only stop on P is lift-C\'s').toEqual(['lift-C']);
    expect(c.reasons.find((r: any) => r.id === 'res-shaft-p')?.rule, "R's P shaft room is context by rule 3").toBe(3);
    // Renamed "Parking Garage", kind typical (no grade): still not context (the name test alone keeps it).
    const PV = MM.parking_variant, renamed = structuredClone(MM.plan);
    renamed.levels = renamed.levels.map((l: any) => (l.id === PV.level ? { ...l, name: PV.name, kind: PV.kind } : l));
    const c2 = classify(moreDraft(renamed));
    expect([c2.rooms.includes('parkade'), c2.levels.includes(P)], `renamed P: Parkade not context, P not a context level (${PV.why})`).toEqual([false, false]);
  });

  it('context.named_sections_and_homes', async () => {
    const classify = await w11('classifyResidentialContext');
    expect(typeof classify, 'W11 handle classifyResidentialContext (A)').toBe('function');
    const draft = moreDraft(), c = classify(draft);
    const rule = Object.fromEntries(c.reasons.map((r: any) => [r.id, r.rule]));
    const ev = Object.fromEntries(c.reasons.map((r: any) => [r.id, String(r.evidence ?? '')]));
    expect(rule['res-lobby'], 'Residential Lobby: rule 6').toBe(6);
    expect([rule['res-parcel'], rule['res-bike']], 'Parcel Room and Bike Room: rule 7').toEqual([7, 7]);
    expect(c.rooms, '"Lobby" (unnamed) stays simulated').not.toContain('lobby');
    expect([rule['res-lobby@L2'], rule['res-unit-202@L3']], 'res-lobby@L2 rule 6, res-unit-202@L3 rule 1').toEqual([6, 1]);
    // Aligned 2026-11-06 (gate-author D2, spec OK proxy for Yeony, 787ed48; §11.8 W11 "Which rule claims a section"): rule 6
    // claims res-lobby@L2 first, with its own name evidence; "section of …" applies only to the pieces the section rule decides.
    // Reading (A): rule-6 name evidence = names the native room name "Residential Lobby" and is not section-rule evidence.
    expect(ev['res-lobby@L2'], 'res-lobby@L2: rule 6\'s own name evidence').toContain('Residential Lobby');
    expect(ev['res-lobby@L2'], 'res-lobby@L2: not section-rule evidence').not.toMatch(/section of/i);
    for (const id of ['res-unit-202@L3', 'res-patio-302a']) expect(ev[id], `${id}: evidence "section of …"`).toMatch(/section of/i);
    expect([rule['res-patio-302a@L3'], rule['res-patio-302a']], 'res-patio-302a@L3 rule 4; the RF base by the section rule (its source piece\'s 4)').toEqual([4, 4]);
    expect(c.levels, 'context levels [L3, RF]').toEqual(MM.context.levels);
    expect([...c.rooms].sort(), `context rooms (${MM.context_why})`).toEqual(Object.keys(MM.context.rooms).sort());
    expect([...c.links].sort(), 'context links').toEqual(Object.keys(MM.context.links).sort());
    expect(c.reasons.map((r: any) => r.id).sort(), 'one reason per context element').toEqual(Object.keys(MCTX).sort());
    for (const r of c.reasons) {
      expect(r.rule, `${r.id}: rule as meta`).toBe(MCTX[r.id]);
      expect(r.rule >= 1 && r.rule <= 7, `${r.id}: rule in 1–7`).toBe(true);
    }
    // The opened plan.
    const o = prepareNativeReview(draft, 'resi-context-more fixture');
    expect(o.issues, 'issues = []').toEqual([]);
    const raw: any = o.opened?.rawPlan;
    expect(raw, 'the review opens').toBeTruthy();
    if (!raw) return;
    expect(stripRcx(raw), `opened deep-equals resi-context-more-open.json (${RCMO.meta.derived})`).toEqual(stripRcx(RCMO));
    const body = JSON.stringify({ ...raw, native_source: undefined });
    for (const id of MM.opened.absent) expect(body.includes(`"${id}"`), `${id} is absent from the opened plan`).toBe(false);
    expect(raw.entrances.find((e: any) => e.id === MM.opened.cafe_entrance)?.door, 'Café keeps E-cafe').toBe('D-cafe-street');
    expect(raw.rooms.some((r: any) => r.id === MM.opened.lobby), '"Lobby" stays in the opened plan').toBe(true);
    const rcx = raw.native_source?.residential_context;
    expect(rcx?.levels, 'residential_context.levels [L3, RF]').toEqual(MM.context.levels);
    expect(Object.fromEntries((rcx?.reasons ?? []).map((x: any) => [x.id, x.rule])), 'residential_context.reasons: rule per element as meta').toEqual(MCTX);
    expect(sortById(rcx?.rooms ?? []), 'residential_context.rooms').toEqual(sortById(RCMO.native_source.residential_context.rooms));
    expect(sortById(rcx?.doors ?? []), 'residential_context.doors').toEqual(sortById(RCMO.native_source.residential_context.doors));
    const only = MM.opened.link_context_only as string[];
    expect(sortById((rcx?.links ?? []).filter((l: any) => !only.includes(l.id))), 'residential_context.links (context links; LINK_CONTEXT_ONLY links may also be listed)').toEqual(sortById(RCMO.native_source.residential_context.links.filter((l: any) => !only.includes(l.id))));
    const lco = o.opened!.warnings.filter((w) => w.includes('LINK_CONTEXT_ONLY'));
    expect(only.every((id) => lco.some((w) => w.includes(id))), `LINK_CONTEXT_ONLY notes name ${only.join(', ')} (${lco.join(' | ')})`).toBe(true);
    const lp = loadPlan(structuredClone(raw));
    expect(Array.isArray(lp) ? lp.map((e: any) => e.code + ' ' + e.message) : [], 'loadPlan returns no error').toEqual([]);
  });

  it('context.amendments_untouched', async () => {
    const RC = fxWB('resi-context.json'), RO = fxWB('resi-context-open.json'), ONLY = fxWB('resi-only.json'), CM = RC.meta;
    const classify = await w11('classifyResidentialContext');
    expect(typeof classify, 'W11 handle classifyResidentialContext (A)').toBe('function');
    const draft = readNativeDraft(structuredClone(CM.plan), CM.selection);
    const o = prepareNativeReview(draft, 'resi-context fixture');
    expect(o.issues, 'resi-context opens').toEqual([]);
    expect(stripRcx(o.opened?.rawPlan), 'resi-context.json still opens deep-equal to resi-context-open.json').toEqual(stripRcx(RO));
    const want = { ...CM.context.rooms, ...CM.context.links };
    expect(Object.fromEntries(classify(draft).reasons.map((x: any) => [x.id, x.rule])), 'every reasons[].rule unchanged (classification)').toEqual(want);
    expect(Object.fromEntries(((o.opened?.rawPlan as any)?.native_source?.residential_context?.reasons ?? []).map((x: any) => [x.id, x.rule])), 'every reasons[].rule unchanged (opened plan)').toEqual(want);
    // The resi-only.json pin.
    const P = ONLY.meta.pins;
    const a = prepareNativeReview(readNativeDraft(structuredClone(ONLY.meta.plan), CM.selection), 'resi-only fixture');
    expect(a.issues, 'resi-only opens').toEqual([]);
    const text = JSON.stringify(a.opened?.rawPlan);
    expect([createHash('sha256').update(text).digest('hex'), a.opened?.hash], `resi-only: byte-equal to the pin (${P.why})`).toEqual([P.raw_plan_sha256, P.plan_hash]);
  });
});

// ---------- 3D reading (owner 2026-11-06, `51138a4`; spec OK 2026-11-06, owner, "Spec OK, defaults"; §11.8 W14) ----------
// P6 gate, spec §13 P6 "Whole-building Snowdon" → "3D reading". Lines here (ui): reading3d.stair_room_read_together,
// reading3d.untouched (ui part). The other ui parts are packages/ui/test/p6-reading-report.test.ts; python parts
// tools/revit/bridge/test_reading_3d.py; sim-core part packages/sim-core/test/p6-whole-building.test.ts. Gate-author block (test
// agent, 2026-11-06); appended, the tests above are unchanged. Fixture fixtures/whole-building/native-3d.json: meta.draft_3d and
// meta.draft_3d_s1_l2_door (the `building:` drafts W14 implies for the capture and its variant s1-l2-door, hand-written; see
// meta.draft_3d_why).
//
// Readings (A): S1's links are found by their stops (G stop in g-s1, L2 stop in g-s1@lv-l2; L2 stop in g-s1@lv-l2, L3 stop in
// g-s1@lv-l3), not by id; "in the opened plan" = in opened.rawPlan.vertical_links; "S1@L2 is kept" = room g-s1@lv-l2 is in
// opened.rawPlan.rooms. reading3d.untouched (ui) = the ui checks of context.untouched_unchanged (above), re-run here.
describe('P6 3D reading, residential context (spec §13 P6 "Whole-building Snowdon" → "3D reading", §11.8 W14.4, W11)', () => {
  const N3 = fxWB('native-3d.json'), U3 = N3.meta.ui, SEL3: string = N3.meta.expected.selection;
  const s1Links = (raw: any) => (raw?.vertical_links ?? [])
    .filter((l: any) => l.type === 'stair' && l.stops.every((s: any) => s.room.split('@')[0] === 'g-s1'))
    .map((l: any) => l.stops.map((s: any) => `${s.level}/${s.room}`).sort().join(' – ')).sort();
  const WANT = ['lv-g:ph/g-s1 – lv-l2:ph/g-s1@lv-l2', 'lv-l2:ph/g-s1@lv-l2 – lv-l3:ph/g-s1@lv-l3'];

  it('reading3d.stair_room_read_together', () => {
    // Variant s1-l2-door: S1 holds an office stop on L3, so no S1 link is residential (W14.4: the links of one stair room are read
    // on the union of the anchors they serve): G–L2 and L2–L3 are both in the opened plan, and S1@L2 is kept.
    const o = prepareNativeReview(readNativeDraft(structuredClone(N3.meta.draft_3d_s1_l2_door), SEL3), 'native-3d s1-l2-door');
    expect(o.issues, 'variant s1-l2-door opens (no CORE_NO_GRADE: no S1 link is residential)').toEqual([]);
    const raw: any = o.opened?.rawPlan;
    expect(s1Links(raw), 'variant: S1 G–L2 and L2–L3 in the opened plan').toEqual(WANT);
    expect((raw?.rooms ?? []).map((r: any) => r.id), `variant: ${U3.s1_l2_piece} is kept`).toContain(U3.s1_l2_piece);
    expect((raw?.native_source?.residential_context?.links ?? []).filter((id: string) => U3.s1_links.includes(id)), 'variant: no S1 link is context').toEqual([]);
    // The base fixture (no L2 door) gives the same opened S1 links.
    const b = prepareNativeReview(readNativeDraft(structuredClone(N3.meta.draft_3d), SEL3), 'native-3d');
    expect(b.issues, 'base draft opens').toEqual([]);
    expect(s1Links(b.opened?.rawPlan), 'base: the same opened S1 links').toEqual(WANT);
  });

  it('reading3d.untouched (ui part)', () => {
    // context.untouched_unchanged (ui part): the resi-only pin, the ground: draft, the prefilled native-capture draft.
    const ONLY = fxWB('resi-only.json'), P = ONLY.meta.pins;
    const a = prepareNativeReview(readNativeDraft(structuredClone(ONLY.meta.plan), ONLY.meta.selection), 'resi-only fixture');
    expect(a.issues, 'resi-only opens').toEqual([]);
    const text = JSON.stringify(a.opened?.rawPlan);
    expect([createHash('sha256').update(text).digest('hex'), a.opened?.hash], `resi-only: byte-equal to the pin (${P.why})`).toEqual([P.raw_plan_sha256, P.plan_hash]);
    const NOE = fxWB('native-open-edge.json');
    const g = prepareNativeReview(readNativeDraft(structuredClone(NOE.meta.ground_draft), NOE.meta.expected.ground_selection), 'open-edge ground fixture');
    expect(g.issues, 'the ground: draft opens').toEqual([]);
    const graw: any = g.opened?.rawPlan;
    expect(!!graw && !(graw.native_source && 'residential_context' in graw.native_source), 'ground: no residential_context key').toBe(true);
    const NC3 = fxWB('native-capture.json');
    const nc = prepareNativeReview(readNativeDraft(structuredClone(NC3.meta.plan), NC3.meta.expected.selection), 'whole-building fixture');
    expect([nc.issues, nc.opened !== null], 'native-capture: the prefilled whole building still opens').toEqual([[], true]);
  });
});
