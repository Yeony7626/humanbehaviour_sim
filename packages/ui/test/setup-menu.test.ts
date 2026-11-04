import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SetupMenu } from '../src/app/SetupMenu';

const stub = (s: string) => createElement('span', null, s);
const base = {
  onOpenPlan: () => {}, onConnect: () => {}, connectLabel: 'Connect Rhino / Revit', onSettings: () => {},
  exports: stub('design metrics CSV'), jobs: stub('Jobs: none running'), glossary: stub('Glossary'), library: stub('Programme library 1.0'),
  running: false, defaultOpen: true,
};

describe('Plan & setup menu', () => {
  it('holds every setup action, in order, behind one button', () => {
    const html = renderToStaticMarkup(createElement(SetupMenu, base));
    expect(html).toContain('Plan &amp; setup');
    const order = ['Open your plan', 'Connect Rhino / Revit', 'Who is in the building', 'Export', 'Jobs', 'Words used here', 'Programme library'];
    const at = order.map((s) => html.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it('shows a running dot while jobs run, and none otherwise', () => {
    expect(renderToStaticMarkup(createElement(SetupMenu, { ...base, running: true }))).toContain('data-testid="setup-running"');
    expect(renderToStaticMarkup(createElement(SetupMenu, base))).not.toContain('setup-running');
  });
  it('leaves out open / connect when the host gives no handler', () => {
    const html = renderToStaticMarkup(createElement(SetupMenu, { ...base, onOpenPlan: undefined, onConnect: undefined }));
    expect(html).not.toContain('Open your plan');
    expect(html).not.toContain('Connect Rhino');
  });
});
