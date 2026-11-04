// "What the plan does" (navigation design 2026-11-03): one findings list beside the quiet plan. The compact page carries no
// drawing; the A/B toggle and tier-2 statuses stay; "See it on the map" sits under the selected finding; "Test this →" stays.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiagnosisPage, type DiagnosisPageProps } from '../src/app/diagnosis/DiagnosisPage';
import type { Diagnosis, Problem } from '../src/app/diagnosis/derive';
import { mergeModelNotes, noteToProblem } from '../src/app/places';

const problem = (id: string, rank: number, rooms: string[]): Problem => ({
  id, kind: 'held', rank, rooms: rooms.map((r) => ({ id: r, role: 'selected' })), title: `Problem ${id}`, tag: id, short: id, level: 'L02', where: 'here', why: 'because', people: 10, perPerson_s: 6,
  score: 60, code: false, rankBasis: 'test', bench: [], findings: [], seeds: 'exact (plan geometry)', robust: null,
  confidence: { cls: 'geometry', word: 'High', tip: 'from the plan', assumptions: [] },
  moves: [{ title: 'Screen the seated people', effect: 'separates traffic', action: { kind: 'plan-edit', template: 'screen', params: {} } }],
} as unknown as Problem);

const props = (over: Partial<DiagnosisPageProps> = {}): DiagnosisPageProps => {
  const side = { key: 'self' as const, name: 'A', diag: { simulated: true, problems: [problem('p1', 1, ['R1'])], works: [] } as unknown as Diagnosis,
    header: { capacity: '91 desks', recommendation: 'r', levels: [], trades: [] }, model: { records: [] } };
  return { title: 'Review', subtitle: 'A', shown: 'self', selected: null, sides: { self: side, other: { ...side, key: 'other', name: 'B' } },
    setShown() {}, onSelect() {}, onTest() {}, onDetails() {}, onWhatIf() {}, plan: createElement('span', null, 'Axonometric'), planHead: 'Plan',
    start_s: 25200, duration_s: 43200, foot: '', ...over } as DiagnosisPageProps;
};

describe('compact findings column', () => {
  it('drops the drawing, keeps the A/B toggle and Test this →', () => {
    const full = renderToStaticMarkup(createElement(DiagnosisPage, props()));
    expect(full).toContain('Axonometric');
    expect(full).toContain('aria-label="Plan shown"');
    const html = renderToStaticMarkup(createElement(DiagnosisPage, props({ compact: true })));
    expect(html).not.toContain('Axonometric');
    expect(html).toContain('aria-label="Plan shown"');
    expect(html).toContain('Test this →');
  });
  it('renders the map link under the selected finding', () => {
    const html = renderToStaticMarkup(createElement(DiagnosisPage, props({ compact: true, mapLink: () => createElement('a', null, 'See it on the map: Where do people walk? →') })));
    expect(html).toContain('See it on the map: Where do people walk? →');
  });
});

describe('pencil note → finding', () => {
  const ps = [problem('late', 3, ['R1', 'R2']), problem('first', 1, ['R1']), problem('other', 2, ['R9'])];
  it('picks the highest-ranked finding listing the room', () => expect(noteToProblem('R1', ps)).toBe('first'));
  it('falls back to null when no finding lists the room', () => expect(noteToProblem('R5', ps)).toBeNull());
});

describe('one model-notes line', () => {
  it('merges quiet-plan notes and findings notes without repeats', () => {
    expect(mergeModelNotes([['WCs not split', 'no men / women split yet'], ['2 meetings all day', 'meeting generation']], ['wcs not split', 'lift bank excluded']))
      .toEqual(['WCs not split', '2 meetings all day', 'lift bank excluded']);
  });
});

describe('pencil notes on the first tab', () => {
  it('show on a plain plan when the host asks for them, and follow the layer otherwise', async () => {
    const { notesShown } = await import('../src/app/quiet/QuietPlan');
    expect(notesShown('off', true, 3)).toBe(true);
    expect(notesShown('off', undefined, 3)).toBe(false);
    expect(notesShown('stay', undefined, 3)).toBe(true);
    expect(notesShown('off', true, 0)).toBe(false);
  });
});
