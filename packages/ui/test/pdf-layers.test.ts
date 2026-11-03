import { describe, expect, it, vi } from 'vitest';
import { classifyPdfLayer, filterAnalysisLayers, listPageLayers, pageLayerIds, selectedLayerPaintMask } from '../src/import/pdf/pdfLayers';

describe('PDF drawing-layer evidence', () => {
  it('separates explicit clutter from structural and unknown names without a wall-only whitelist', () => {
    for (const name of ['Furniture', '50_FURNITURE', 'A-FURN-NEW']) expect(classifyPdfLayer(name)).toBe('furniture');
    for (const name of ['SANITARI', 'Plumbing Fixtures', 'Equipment']) expect(classifyPdfLayer(name)).toBe('fixture');
    for (const name of ['hatch', 'A-WALL-HATCH']) expect(classifyPdfLayer(name)).toBe('hatch');
    for (const name of ['DIM', 'Structural Grid', 'Axis', 'text', 'A-ANNO-NOTE', 'title block']) expect(classifyPdfLayer(name)).toBe('annotation');
    for (const name of ['Structural - Bearing', 'EX-WALL', 'Internal wall', 'WINDOW', 'DOOR', 'Column']) expect(classifyPdfLayer(name)).toBe('structure');
    // This actual drawing's General layer contains the office partitions.
    for (const name of ['2D Drafting - General', 'OBJECT', 'CON', 'A-01']) expect(classifyPdfLayer(name)).toBe('other');
  });

  it('reports only used page layers and leaves unknown or initially hidden layers untouched', () => {
    const entries = new Map([
      ['wall', { name: 'Wall', visible: true }], ['furn', { name: 'Furniture', visible: true }],
      ['draft', { name: '2D Drafting - General', visible: true }], ['other-page', { name: 'Hatch', visible: true }],
      ['off', { name: 'Wall - demolition', visible: false }],
    ]);
    const setVisibility = vi.fn();
    const config = { [Symbol.iterator]: () => entries.entries(), setVisibility };
    expect(filterAnalysisLayers(config, new Set(['wall', 'furn', 'draft', 'off']))).toEqual({
      used: true, kept: ['2D Drafting - General', 'Wall'], hidden: ['Furniture'],
    });
    expect(setVisibility.mock.calls).toEqual([['furn', false, false]]);
  });

  it('does not claim filtering for a scanned or unlayered page', () => {
    const setVisibility = vi.fn();
    const config = { [Symbol.iterator]: () => new Map([['furn', { name: 'Furniture', visible: true }]]).entries(), setVisibility };
    expect(filterAnalysisLayers(config, new Set())).toEqual({ used: false, kept: [], hidden: [] });
    expect(setVisibility).not.toHaveBeenCalled();
  });

  it('allows an explicit exclusion of ambiguous drawing layers without changing their classification', () => {
    const setVisibility = vi.fn();
    const config = { [Symbol.iterator]: () => new Map([
      ['objects', { name: 'OBJECT', visible: true }], ['general', { name: '2D Drafting - General', visible: true }],
      ['off', { name: 'Furniture', visible: false }],
    ]).entries(), setVisibility };
    expect(listPageLayers(config, new Set(['objects', 'off']))).toEqual([
      { id: 'off', name: 'Furniture', kind: 'furniture', visible: false },
      { id: 'objects', name: 'OBJECT', kind: 'other', visible: true },
    ]);
    expect(filterAnalysisLayers(config, new Set(['objects', 'general']), new Set(['objects']))).toEqual({
      used: true, kept: ['2D Drafting - General'], hidden: ['OBJECT'],
    });
    expect(setVisibility).toHaveBeenCalledWith('objects', false, false);
  });

  it('marks selected nested layer content but not unlayered titleblock paint', () => {
    const ops = { beginMarkedContent: 69, beginMarkedContentProps: 70, endMarkedContent: 71 };
    const fn = [20, 70, 20, 69, 20, 71, 20, 71, 20, 70, 20, 71];
    const args = [[], ['OC', { type: 'OCG', id: 'furn' }], [], ['Span'], [], [], [], [], [], ['OC', { type: 'OCG', id: 'wall' }], [], []];
    expect(selectedLayerPaintMask(fn, args, new Set(['furn']), ops)).toEqual([false, true, true, true, true, true, true, false, false, false, false, false]);
  });

  it('reads page references from OCG markers and nested membership expressions', () => {
    expect([...pageLayerIds([70, 70, 70, 70, 20], [
      ['OC', { type: 'OCG', id: 'wall' }],
      ['OC', { type: 'OCMD', ids: ['furn'], expression: ['And', 'wall', ['Not', 'hatch']] }],
      ['Span', { type: 'OCG', id: 'not-content' }], ['OC', null], [],
    ], 70)]).toEqual(['wall', 'furn', 'hatch']);
  });
});
