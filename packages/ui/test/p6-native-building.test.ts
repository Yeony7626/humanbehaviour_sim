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
