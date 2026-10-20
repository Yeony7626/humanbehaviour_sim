// @vitest-environment jsdom
// Coding-agent test (not a gate file): the ARCH540 options follow the owner's PDF (owner correction 2026-10-20):
// A = private offices (left half of the page), B = open-plan benching (right half). The app opens on A, its A/B
// partner is B (so Δ = B − A = benching − private offices), and the scene names parse with the option holding " · ".
import { describe, expect, it } from 'vitest';
import { PLANS, SCENES, sceneNameParts } from '../src/app/scenes';
import { planPair, scenarioLabel } from '../src/ab/AbView';
import { planShort } from '../src/ab/AbFlow';

type P = { id: string; name: string; targets: { type: string }[] };
const desks = (key: string) => (PLANS[key].json as P).targets.filter((t) => t.type === 'desk').length;

describe('ARCH540 option order', () => {
  it('plan keys, ids and desk counts match the content', () => {
    const a = PLANS['arch540-a-private-offices'].json as P, b = PLANS['arch540-b-open-benching'].json as P;
    expect(a.id).toBe('arch540-a-private-offices');
    expect(b.id).toBe('arch540-b-open-benching');
    expect(desks('arch540-a-private-offices')).toBe(91);
    expect(desks('arch540-b-open-benching')).toBe(268);
    expect(a.name).toBe('ARCH540 Seagram floors 2–4 · A · private offices (91 desks)');
    expect(b.name).toBe('ARCH540 Seagram floors 2–4 · B · open-plan benching (268 desks)');
  });

  it('A first, A → B partners, default compare A = private offices, B = benching', () => {
    expect(SCENES[0].id).toBe('arch540-a');
    expect(SCENES[0].plan).toBe(PLANS['arch540-a-private-offices'].json);
    expect(SCENES[1].plan).toBe(PLANS['arch540-b-open-benching'].json);
    expect(planPair('arch540-a')).toEqual({ a: 'arch540-a-private-offices', b: 'arch540-b-open-benching' });
    expect(planPair('arch540-b')).toEqual({ a: 'arch540-b-open-benching', b: 'arch540-a-private-offices' });
    expect(planShort('arch540-a-private-offices')).toBe('A · private offices (91 desks)');
    expect(planShort('arch540-b-open-benching')).toBe('B · open-plan benching (268 desks)');
  });

  it('scene names: project · option · scenario, the option may hold " · "', () => {
    const parts = sceneNameParts(SCENES[0].name);
    expect(parts).toEqual({ project: 'ARCH540 Seagram floors 2–4', option: 'A · private offices (91 desks)', scenario: 'office day' });
    expect(sceneNameParts(SCENES[1].name).option).toBe('B · open-plan benching (268 desks)');
    // Both ARCH540 scenes are one scenario in the A/B dropdown.
    expect(scenarioLabel(SCENES[0].name)).toBe('office day');
    expect(scenarioLabel(SCENES[1].name)).toBe('office day');
    // Three-part and two-part names read as before.
    expect(sceneNameParts('Office day 07:00–19:00 · office-floor · one person per desk')).toEqual({ project: 'Office day 07:00–19:00', option: 'office-floor', scenario: 'one person per desk' });
    expect(sceneNameParts('Residential floor · day 07:00–19:00').option).toBe('day 07:00–19:00');
    expect(scenarioLabel('Residential floor · day 07:00–19:00')).toBe('Residential floor · day 07:00–19:00');
  });
});
