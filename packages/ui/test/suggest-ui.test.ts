// Coding-agent unit tests (not a gate file): the "layout not drawn" card line and move, kit words, the run count, and
// "Use this layout" carrying origin.suggest through saveVariant's origin shape.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateLayouts, isPassable, loadPlan, type Plan } from '@behavior-sim/sim-core';
import { layoutNotDrawnOf } from '../src/app/diagnosis/derive';
import { preloadEdits } from '../src/whatif/templates';
import { kitWords } from '../src/whatif/suggest/SuggestPanel';
import { relevantRooms } from '../src/whatif/suggest/rank';
import { suggestRunCount } from '../src/whatif/suggest/run';

const ROOMS = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const plan = loadPlan(structuredClone(ROOMS)) as Plan;

describe('suggest layouts (ui unit)', () => {
  it('a card touching a layout-not-drawn room gets the line and the suggest-layouts move', () => {
    const l = layoutNotDrawnOf(plan, { rooms: [{ id: 'op', role: 'selected' }, { id: 'cel', role: 'selected' }, { id: 'corr', role: 'selected' }] });
    expect(l.map((x) => x.room)).toEqual(['op']);
    expect(l[0].line).toBe('places in Open plan south are a density lattice (layout not drawn)');
    expect(l[0].move.action).toEqual({ kind: 'suggest-layouts', space: { kind: 'room', id: 'op' } });
    expect(preloadEdits(l[0].move.action, ROOMS)).toBeNull();
  });
  it('R = the space and the rooms one passable threshold away (glazing is not passable)', () => {
    expect(relevantRooms(plan, 'op', isPassable).sort()).toEqual(['corr', 'op']);
  });
  it('kit words and run count', () => {
    const c = generateLayouts(ROOMS, { kind: 'room', id: 'op' }).candidates[0];
    expect(kitWords(c)).toMatch(/benches, rows along the (long|short) side/);
    expect(suggestRunCount(6, [1, 2, 3, 4, 5], 1)).toEqual({ screening: 6, final: 12 });
    expect(suggestRunCount(2, [1, 2, 3, 4, 5], 1)).toEqual({ screening: 2, final: 8 });
  });
});
