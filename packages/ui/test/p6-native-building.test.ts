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
