// P6 gate, "Whole-building Snowdon" → "3D reading" (owner 2026-11-06, `51138a4`, "it should look at 3d if it is available to
// understand the relationship between floors and rooms"; spec OK 2026-11-06, owner, "Spec OK, defaults"; clarifications 8ef4a13,
// fa3d820; spec §13 P6, §11.8 W14.3, W14.5, WB59). Lines here (ui parts): reading3d.voids_from_slabs, reading3d.report_every_element,
// reading3d.fallback_when_absent. Their python parts are tools/revit/bridge/test_reading_3d.py; reading3d.stair_room_read_together
// and the ui part of reading3d.untouched are in p6-native-building.test.ts. Gate-author file (test agent, 2026-11-06): the coding
// agent builds against it and may not edit it or fixtures/whole-building/*.
//
// Fixtures: fixtures/whole-building/native-3d.json meta.draft_3d (the `building:` draft of the v8 capture as W14 implies it,
// hand-written by the gate author, with native_source.readingReport in the W14.5 carrier) and native-3d-v7.json meta.plan (the
// by-levels draft: the pre-amendment bridge output of the v7 capture, byte-equal to its pin).
//
// API assumed (gate-author readings, A; looked up at run time on src/import/native/readingReport.ts (§14), else review.ts):
//   readingHeader(draft, source?: { captureVersion?: number }): string — "Read in 3D" for a draft with a 3D readingReport, else
//     "Read by levels: ‹reason›"; the capture version comes from the import's capture (`source`), as the v7 bridge output carries
//     none (WB59: v7 bridge output unchanged).
//   readingReportOf(draft): { mode: '3d' | 'levels'; rows: {nativeId, kind, name, level, used?, dropped?, reason, objectIds}[];
//     counts } — the bridge's report in 3D mode, else the level-mode report the UI builds (WB59).
//   readingCountLines(report): string[] — the "What was read" list, one line per kind, "‹n› ‹kinds›: ‹u› used, ‹d› dropped — ‹reasons›";
//     ‹reasons› names each reason code of the kind (A).
//   readingDrawList(draft, level): { nativeId: string; style: unknown }[] — the dropped elements drawn on that level of the review
//     plan, and DROPPED_STYLE, the one red style. "With a location" = a row with a non-null `level` (A).
//   Level-mode "a row for every element" (A): every room, door, vertical link, target and obstacle id of the draft is the nativeId
//     of a row or in a row's objectIds.
//   Open to below in the review plan: the opened plan's raw plan registered with registerContext (as the import does), loaded,
//     and isOpenToBelow(plan, id) (src/view/contextRegistry.ts, the test the plan layer draws with).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import * as review from '../src/import/native/review';
import { prepareNativeReview, readNativeDraft } from '../src/import/native/review';
import { registerContext } from '../src/view/residentialContext';
import { isOpenToBelow } from '../src/view/contextRegistry';

const fxWB = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/whole-building/${name}`, import.meta.url), 'utf8'));
const tryImport = async (rel: string): Promise<any> => {
  try { return await import(/* @vite-ignore */ new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')); } catch { return {}; }
};
const handle = async (name: string) => (await tryImport('../src/import/native/readingReport.ts'))[name] ?? (review as any)[name];
const isErrors = (x: unknown): x is { code: string }[] => Array.isArray(x);

const N3 = fxWB('native-3d.json'), N7 = fxWB('native-3d-v7.json');
const SEL: string = N3.meta.expected.selection, UI = N3.meta.ui;

describe('P6 3D reading, review (spec §13 P6 "Whole-building Snowdon" → "3D reading", §11.8 W14)', () => {
  it('reading3d.voids_from_slabs', () => {
    const draft = readNativeDraft(structuredClone(N3.meta.draft_3d), SEL);
    const o = prepareNativeReview(draft, 'native-3d fixture');
    expect(o.issues, 'the 3D draft of native-3d.json opens').toEqual([]);
    const raw: any = o.opened!.rawPlan;
    registerContext(raw);
    const plan = loadPlan(structuredClone(raw));
    expect(isErrors(plan) ? plan.map((e) => e.code) : [], 'the opened plan loads').toEqual([]);
    if (isErrors(plan)) return;
    expect(isOpenToBelow(plan as Plan, UI.open_to_below), `${UI.open_to_below} (openToBelow true) drawn with the open-to-below symbol`).toBe(true);
    expect(isOpenToBelow(plan as Plan, UI.not_open_to_below), `${UI.not_open_to_below} (openToBelow false: an upper storey) not drawn open to below`).toBe(false);
  });

  it('reading3d.report_every_element', async () => {
    const [header, reportOf, countLines, drawList, style] = await Promise.all(['readingHeader', 'readingReportOf', 'readingCountLines', 'readingDrawList', 'DROPPED_STYLE'].map(handle));
    for (const [n, h] of [['readingHeader', header], ['readingReportOf', reportOf], ['readingCountLines', countLines], ['readingDrawList', drawList]] as const)
      expect(typeof h, `W14.5 handle ${n} (A)`).toBe('function');
    expect(style, 'W14.5 handle DROPPED_STYLE (A)').toBeDefined();
    if (typeof reportOf !== 'function' || typeof countLines !== 'function' || typeof drawList !== 'function') return;
    const draft = readNativeDraft(structuredClone(N3.meta.draft_3d), SEL);
    const want = N3.meta.draft_3d.native_source.readingReport;
    expect(header(draft), 'review header').toBe(UI.header_3d);
    const rep = reportOf(draft);
    expect(rep.mode, 'report mode').toBe('3d');
    // One count line per kind, as meta: "‹n› ‹kinds›: ‹u› used, ‹d› dropped — ‹reasons›".
    const lines: string[] = countLines(rep);
    const parsed = lines.map((l) => /^(\d+) [^:]+: (\d+) used, (\d+) dropped/.exec(l)).map((m) => (m ? `${m[1]}|${m[2]}|${m[3]}` : 'unparsed'));
    const counts = Object.values<any>(want.counts).map((c) => `${c.captured}|${c.used}|${c.dropped}`);
    expect(parsed.sort(), 'one count line per kind with the meta counts').toEqual(counts.sort());
    const stairs = lines.filter((l) => l.startsWith(UI.stairs_count_line_prefix));
    expect(stairs.length, `the stairs line starts "${UI.stairs_count_line_prefix}"`).toBe(1);
    for (const code of UI.stairs_reasons) expect(stairs[0] ?? '', `stairs line names ${code}`).toContain(code);
    for (const [kind, c] of Object.entries<any>(want.counts)) {
      const line = lines.find((l) => l.startsWith(`${c.captured} `) && l.includes(`: ${c.used} used, ${c.dropped} dropped`) && Object.keys(c.byReason).every((r) => l.includes(r)));
      expect(line, `${kind}: a count line naming its reasons ${Object.keys(c.byReason).join(', ') || '(none)'}`).toBeDefined();
    }
    // Each dropped element with a location is drawn once in the red style on its level.
    const levels: string[] = draft.levels.map((l: any) => l.id);
    const drawn = new Map<string, { level: string; style: unknown }[]>();
    for (const level of levels) for (const x of drawList(draft, level) as { nativeId: string; style: unknown }[]) drawn.set(x.nativeId, [...(drawn.get(x.nativeId) ?? []), { level, style: x.style }]);
    const located = want.rows.filter((r: any) => r.dropped && r.level);
    expect(located.length, 'the fixture has dropped elements with a location').toBeGreaterThan(0);
    for (const r of located) {
      expect(drawn.get(r.nativeId)?.map((x) => x.level), `${r.nativeId}: drawn once, on ${r.level}`).toEqual([r.level]);
      expect(drawn.get(r.nativeId)?.[0]?.style, `${r.nativeId}: in the red style`).toEqual(style);
    }
    const usedIds = new Set(want.rows.filter((r: any) => r.used).map((r: any) => r.nativeId));
    expect([...drawn.keys()].filter((id) => usedIds.has(id) && !located.some((r: any) => r.nativeId === id)), 'no used element is drawn red').toEqual([]);
    // The review issues deep-equal those of the same draft with readingReport removed.
    const bare = structuredClone(N3.meta.draft_3d);
    delete bare.native_source.readingReport;
    expect(prepareNativeReview(readNativeDraft(structuredClone(N3.meta.draft_3d), SEL), 'with').issues, 'the report blocks nothing new')
      .toEqual(prepareNativeReview(readNativeDraft(bare, SEL), 'without').issues);
  });

  it('reading3d.fallback_when_absent', async () => {
    const [header, reportOf] = await Promise.all(['readingHeader', 'readingReportOf'].map(handle));
    expect(typeof header, 'W14.5 handle readingHeader (A)').toBe('function');
    expect(typeof reportOf, 'W14.5 handle readingReportOf (A)').toBe('function');
    if (typeof header !== 'function' || typeof reportOf !== 'function') return;
    // native-3d-v7.json: no readingReport key; the review header reads "Read by levels: capture version 7".
    const plan7 = N7.meta.plan;
    expect('readingReport' in (plan7.native_source ?? {}), 'the v7 draft carries no readingReport').toBe(false);
    const draft = readNativeDraft(structuredClone(plan7), N7.meta.selection);
    expect(String(header(draft, { captureVersion: N7.meta.capture_version })), 'by-levels header').toMatch(new RegExp('^' + N7.meta.header));
    // Its level-mode report has a row for every element (A: rooms, doors, links, targets, obstacles of the draft).
    const rep = reportOf(draft);
    expect(rep.mode, 'level-mode report').toBe('levels');
    const named = new Set<string>();
    for (const r of rep.rows ?? []) { named.add(r.nativeId); for (const o of r.objectIds ?? []) named.add(o); }
    const ids = [...plan7.rooms, ...plan7.doors, ...plan7.vertical_links, ...plan7.targets, ...plan7.obstacles].map((x: any) => x.id);
    expect(ids.filter((id: string) => !named.has(id)), 'every element of the by-levels draft has a row').toEqual([]);
    expect((rep.rows ?? []).filter((r: any) => !!r.used === !!r.dropped).map((r: any) => r.nativeId), 'every row: used xor dropped').toEqual([]);
  });
});
