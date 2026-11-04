// Try a change (navigation design 2026-11-03): three ways in; compare only with a partner option.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChangeChooser } from '../src/app/ChangeChooser';

const render = (over: Partial<Parameters<typeof ChangeChooser>[0]> = {}) =>
  renderToStaticMarkup(createElement(ChangeChooser, { mode: 'move', onPick() {}, ...over }));

describe('Try a change', () => {
  it('offers three ways in when the plan has a partner', () => {
    const html = render({ partner: 'B · open-plan benching' });
    for (const t of ['Try a move from a finding', 'Compare with option B', 'Draw your own change']) expect(html).toContain(t);
    expect(html).toContain('B · open-plan benching');
  });
  it('leaves compare out without a partner', () => {
    const html = render();
    expect(html).not.toContain('Compare with option');
    expect(html).toContain('Draw your own change');
  });
  it('marks the current way in', () => {
    expect(render({ mode: 'draw' })).toMatch(/aria-current="true"[^>]*>(<[^>]+>)*Draw your own change/);
  });
  it('names the finding a move came from', () => {
    expect(render({ fromFinding: 'Screen the seated people from the walkway' })).toContain('Screen the seated people from the walkway');
  });
});
