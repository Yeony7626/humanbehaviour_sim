// @vitest-environment jsdom
// Non-gate interaction regression; no simulation claims are made by this focus fixture.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ComparisonControl } from '../src/app/diagnosis/ComparisonControl';
import type { StudyComparisons, StudyRun } from '../src/app/diagnosis/studyComparison';
import type { MovePreview } from '../src/app/diagnosis/movePreview';

it.each([false, true])('keeps focus on the comparison while its start control disappears (compact=%s)', async compact => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  const run = { key: 'focus-only', name: 'Screen', cancelled: false, unstable: new Map(), set: { stageK: 0, seeds: [1], state: { phase: 'running', finished: 0, progress: 0 } } } as unknown as StudyRun;
  const controller = { base: { stageK: 1, seeds: [1] }, active: undefined, retained: null, run: vi.fn(() => run), canKeep: () => false } as unknown as StudyComparisons;
  const preview = { plan: {}, variant: { edits: [{}] } } as unknown as MovePreview;
  const props = { controller, preview, name: 'Screen', comparison: null, findingId: 'finding', compact };
  try {
    await act(() => root.render(<ComparisonControl {...props} />));
    const button = el.querySelector<HTMLButtonElement>('.study-run-start')!;
    button.focus();
    await act(() => button.click());
    expect(document.activeElement).toBe(el.querySelector('section.study-run'));
    Object.defineProperty(controller, 'active', { value: run, writable: true });
    await act(() => root.render(<ComparisonControl {...props} run={run} />));
    expect(el.querySelector('.study-run-start')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('section.study-run'));
    run.set.state.phase = 'done'; Object.defineProperty(controller, 'active', { value: undefined });
    await act(() => root.render(<ComparisonControl {...props} run={run} />));
    expect(document.activeElement).toBe(el.querySelector('section.study-run'));
  } finally { await act(() => root.unmount()); el.remove(); vi.unstubAllGlobals(); }
});
