// Builder's unit tests for the step-2 programme library (not a gate file; the gate is p6-library / p6-synonyms).
import { describe, expect, it } from 'vitest';
import {
  LIBRARY, LIBRARY_HASH, hashOf, resolveLabel, labelReport, loadPlan, programmesOf, choiceEntry, sensesOf,
  TAG_DEFAULTS, CEILING_M2_PER_PERSON, SCHEDULE_OF_TAG, resolveConfig, configHash, type Plan,
} from '../src/index';

const none = { office: 0, residential: 0 };

describe('programme library (step 2, builder unit tests)', () => {
  it('library hash is the canonical hash and stays out of config.hash', () => {
    expect(LIBRARY_HASH).toBe(hashOf(LIBRARY));
    const c = resolveConfig({ run: { seed: 1 } });
    expect(JSON.stringify(c)).not.toContain(LIBRARY_HASH);
    expect(configHash(resolveConfig({ run: { seed: 1 } }, structuredClone(LIBRARY)))).toBe(configHash(c));
  });

  it('views keep the tables', () => {
    expect(TAG_DEFAULTS.unit).toEqual({ access: 'invited', circ: false, bookable: false, role: 'anchor', target: 'seat', density: 25 });
    expect(TAG_DEFAULTS.other).toEqual({ access: 'occupant', circ: false, bookable: false, role: 'transient', density: 100 });
    expect(CEILING_M2_PER_PERSON.wc).toBe(5);
    expect(CEILING_M2_PER_PERSON.stair).toBeUndefined();
    expect(SCHEDULE_OF_TAG['parcel-room']).toBe('A');
  });

  it('collisions: residential context reads the non-office sense; step 3 activates the laundry sense (numbered suffix)', () => {
    expect(resolveLabel('Café', { levelAnchors: { office: 0, residential: 3 } })).toMatchObject({ tag: 'other', rule: 'context' });
    expect(resolveLabel('Lounge', { levelAnchors: { office: 0, residential: 3 } })).toMatchObject({ tag: 'amenity', rule: 'context' });
    expect(resolveLabel('Kitchen', { levelAnchors: none })).toMatchObject({ tag: 'cafe-kitchen', rule: 'single' });
    expect(sensesOf('Laundry 2')).toEqual([{ entry: 'residential', tag: 'laundry', step2_tag: 'laundry' }]);
    const plan = {
      schema_version: '1.0', id: 'x', units: 'm', frame: 'rhino-world-xy-zup', levels: [{ id: 'L0', elevation_m: 0, kind: 'ground' }],
      rooms: [{ id: 'a', level: 'L0', label: 'Laundry', polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }, { id: 'b', level: 'L0', label: 'Lobby', polygon: [[4, 0], [8, 0], [8, 4], [4, 4]] }],
      zones: [], targets: [], obstacles: [], doors: [{ id: 'd', level: 'L0', segment: [[8, 1], [8, 2]] }], entrances: [{ id: 'e', level: 'L0', door: 'd', kind: 'street', arrival_share: 1 }], service_points: [], vertical_links: [],
    };
    const p = loadPlan(plan) as Plan;
    expect(Array.isArray(p)).toBe(false);
    expect(p.rooms.find((r) => r.id === 'a')!.tag).toBe('laundry');
    expect(p.warnings.some((w) => w.startsWith('W_UNKNOWN_LABEL rooms/a'))).toBe(false);
    expect(labelReport(plan)).toEqual([]);
  });

  it('a choice entry escapes the label', () => {
    expect(choiceEntry(' Café (L1) ', 'retail')).toEqual(['^Café \\(L1\\)$', 'retail']);
  });

  it('programmesOf: anchors ∪ preset entries, in library order', () => {
    const p = { rooms: [{ level: 'L1', tag: 'unit' }, { level: 'L2', tag: 'open-plan' }] };
    expect(programmesOf(p, { preset: 'residential' })).toEqual(['office', 'residential']);
    expect(programmesOf(p, { preset: 'residential', scenario: { levels_in_run: ['L1'] } })).toEqual(['residential']);
    expect(programmesOf({ rooms: [] }, { preset: 'mixed-use' })).toEqual(['office', 'residential']);
  });
});
