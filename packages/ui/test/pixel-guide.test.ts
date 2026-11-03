// @vitest-environment jsdom
// Real navigation and follow callbacks for the authored guide; not a phase gate.
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PixelGuide } from '../src/app/PixelGuide';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, save() {}, translate() {}, scale() {}, fillRect() {}, restore() {} } as unknown as CanvasRenderingContext2D);
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });
const click = (text: string) => {
  const button = [...container.querySelectorAll('button')].find(item => item.textContent === text);
  if (!button) throw new Error(`No button named ${text}`);
  act(() => button.click());
};
describe('studio guide', () => {
  it('follows an actual person and connects its other actions to real app contexts', () => {
    const onNavigate = vi.fn(), onFollow = vi.fn();
    act(() => root.render(createElement(PixelGuide, { context: 'landing', onNavigate, onFollow })));
    click('Follow a person'); expect(onFollow).toHaveBeenCalledOnce(); expect(onNavigate).not.toHaveBeenCalled();
    click('Compare'); click('Compare plans'); expect(onNavigate).toHaveBeenLastCalledWith('ab');
    click('Replay'); click('Open replay'); expect(onNavigate).toHaveBeenLastCalledWith('replay');
  });
  it('uses the active context and offers review when person following is unavailable', () => {
    const onNavigate = vi.fn();
    act(() => root.render(createElement(PixelGuide, { context: 'compare', onNavigate })));
    expect(container.querySelector('button[aria-pressed=true]')?.textContent).toBe('Compare');
    click('Explore'); click('Review this plan'); expect(onNavigate).toHaveBeenLastCalledWith('diagnosis');
    act(() => root.render(createElement(PixelGuide, { context: 'replay', onNavigate })));
    expect(container.querySelector('button[aria-pressed=true]')?.textContent).toBe('Replay');
  });
  it('frames the selected finding in review instead of promising to follow a person', () => {
    const onFollow = vi.fn();
    act(() => root.render(createElement(PixelGuide, { context: 'review', onNavigate: vi.fn(), onFollow })));
    click('Show me the area'); expect(onFollow).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('selected finding');
    expect(container.textContent).not.toContain('Follow a person');
  });
});
