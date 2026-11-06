// Maps (navigation design 2026-11-03): every map named by the question it answers, with the findings that use it, and an
// honest state before the day is simulated.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MapsGallery } from '../src/app/MapsGallery';
import { MAP_CARDS, type MapId } from '../src/app/places';

const none = Object.fromEntries(MAP_CARDS.map((c) => [c.id, []])) as unknown as Record<MapId, number[]>;
const render = (over: Partial<Parameters<typeof MapsGallery>[0]> = {}) =>
  renderToStaticMarkup(createElement(MapsGallery, { ready: true, gazeReady: true, usedBy: none, onOpen() {}, ...over }));

describe('maps gallery', () => {
  it('shows all seven questions', () => {
    const html = render();
    for (const c of MAP_CARDS) expect(html).toContain(c.title.replace("'", '&#x27;'));
  });
  it('says which findings use a map', () => {
    expect(render({ usedBy: { ...none, walk: [3, 4] } })).toContain('used by findings 3, 4');
    expect(render({ usedBy: { ...none, stay: [2] } })).toContain('used by finding 2');
  });
  it('shows each card a preview of its own map, from the host', () => {
    const html = render({ preview: (id) => createElement('i', { 'data-preview': id }) });
    for (const c of MAP_CARDS) expect(html).toContain(`data-preview="${c.id}"`);
    expect(render({ ready: false, preview: (id) => createElement('i', { 'data-preview': id }) })).not.toContain('data-preview="walk"');
  });
  it('waits honestly before the day is simulated', () => {
    const html = render({ ready: false });
    expect(html).toContain('available when the day is simulated');
    expect((html.match(/aria-disabled="true"/g) ?? []).length).toBe(MAP_CARDS.filter((c) => c.needs === 'run').length);
  });
  it('keeps the sightlines card open while its own pass is pending', () => {
    const html = render({ gazeReady: false });
    expect(html).toContain('takes its own pass over the day');
    expect(html).not.toContain('aria-disabled');
  });
});
