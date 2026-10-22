// Coding-agent tests (not a gate file), P6 visual review round 1: CI-precision formatting, data-driven walk bins, room
// label fallbacks and anchors, door codes / widths / sides, present-people peak, lift-bank merge of pinch findings.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { fmtMeanCi, fmtStat, statOf } from '../src/app/design/stats';
import { walkScale, walkColour, coreGroups } from '../src/layers/design';
import { labelAnchor, labelCandidates, roomCode } from '../src/layers/plan';
import { doorGeom } from '../src/layers/movement';
import { presentPeak } from '../src/app/design/model';
import { bankName } from '../src/app/design/findings';

const HERE = import.meta.url;
const plan = (name: string) => loadPlan(JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, HERE), 'utf8'))) as Plan;

describe('review round 1', () => {
  it('format.mean_at_ci_precision', () => {
    expect(fmtMeanCi(2031.4, 456)).toEqual(['2030', '460']);
    expect(fmtMeanCi(13.7512, 0.4234)).toEqual(['13.75', '0.42']);
    expect(fmtMeanCi(0.03123, 0.00812)).toEqual(['0.0312', '0.0081']);
    expect(fmtMeanCi(-0.004, 0.5)).toEqual(['0.00', '0.50']);
    expect(fmtStat(statOf([5]), 's')).toBe('5 s (1 day)'); // single day unchanged (UX loop 1, R6a: "1 day", not "1 seed")
    expect(fmtStat({ n: 5, mean: 48.26, sd: 2, ci: 3.1, exact: false }, 's')).toBe('48.3 ± 3.1 s');
  });

  it('walk.bins_from_data', () => {
    const v = Array.from({ length: 100 }, (_, i) => 10 + i * 0.3); // 10 … 39.7 s
    const sc = walkScale(v);
    expect(sc.edges).toEqual([16, 22, 28, 34]);
    expect(sc.colours.length).toBe(5);
    expect(sc.labels[0]).toBe('< 16');
    expect(sc.labels[4]).toBe('≥ 34');
    // Each bin holds about a fifth of the desks.
    const counts = sc.colours.map((c) => v.filter((x) => walkColour(sc, x) === c).length);
    for (const n of counts) expect(n).toBeGreaterThanOrEqual(15);
    expect(walkScale([]).colours.length).toBeGreaterThan(0);
  });

  it('labels.fallbacks_and_anchor', () => {
    expect(roomCode('Private Office W1 (west wing)', 'L02-office-w-w1')).toBe('W1');
    // Round 4 (R4-FIX9a): one name per room — the code alone or code + name, never another word; codes by wing.
    expect(labelCandidates({ id: 'L02-office-w-w1', label: 'Private Office W1 (west wing)', tag: 'cellular' })).toEqual(['PO-W-W1 · Private office', 'PO-W-W1']);
    expect(labelCandidates({ id: 'L02-wc-women', label: "Proposed Women's Room", tag: 'wc' })).toEqual(["Women's WC"]);
    expect(labelCandidates({ id: 'L02-conf-n', label: 'Conference (north)', tag: 'meeting' })).toEqual(['Conference (north)']);
    // L-shape: the area centroid (1.8, 1.8) is close to the inner corner; the anchor moves into a leg, inside the room.
    const L: [number, number][] = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]];
    const [x, y] = labelAnchor(L);
    expect(x < 2 || y < 2).toBe(true);
    expect(x > 0 && y > 0 && x < 6 && y < 6).toBe(true);
  });

  it('doors.code_width_side', () => {
    const p = plan('arch540-b-open-benching'), g = doorGeom(p);
    const codes = [...g.values()].filter((d) => p.doors.find((x) => x.id === d.id)!.level === 'L02').map((d) => d.code);
    expect(new Set(codes).size).toBe(codes.length); // unique titles on a level
    const w = g.get('L02-d-wc-women-n')!;
    expect(w.width).toBeCloseTo(39.980255 - 39.140548, 6);
    expect(w.name).toMatch(/Women/);
    expect(w.side).toBe('+y side'); // the north door sits on the room's +y edge (plan frame)
  });

  it('people.present_peak_from_snapshots', () => {
    expect(presentPeak([{ per_space: { a: 2, b: 3 } }, { per_space: { a: 4, b: 0 } }, { per_space: { a: 1, b: 1 } }])).toBe(5);
    expect(presentPeak([])).toBeNaN();
  });

  it('lifts.bank_name_and_groups', () => {
    expect(bankName(['el-a1:L02', 'el-a2:L02', 'el-b3:L02'])).toBe('A–B');
    expect(bankName(['el-a1:L02', 'el-a3:L02'])).toBe('A');
    expect(bankName(['el-service:L02'])).toBe('');
    const gs = coreGroups(plan('arch540-b-open-benching'), 'L02');
    const bank = gs.find((x) => x.kind === 'lift' && x.links.length > 1)!;
    expect(bank.links.sort()).toEqual(['el-a1', 'el-a2', 'el-a3', 'el-b1', 'el-b2', 'el-b3']);
    expect(gs.filter((x) => x.kind === 'stair').length).toBe(4);
    expect(gs.some((x) => x.links[0] === 'el-service' && x.links.length === 1)).toBe(true); // 8.6 m away: its own group
  });
});
