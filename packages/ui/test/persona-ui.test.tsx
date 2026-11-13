// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { PersonaDay } from '../src/app/persona/PersonaDay';
import type { RunSession } from '../src/app/session';

vi.mock('../src/app/persona/PixelPerson', () => ({ PixelPerson: ({ id }: { id: number }) => createElement('span', null, `Pixel ${id}`) }));
vi.mock('../src/app/persona/PersonaPlan', () => ({ PersonaPlan: () => createElement('div', null, 'Recorded plan') }));
vi.mock('../src/app/persona/PersonaEye', () => ({ default: () => createElement('div', null, 'Recorded eyes') }));
vi.mock('../src/app/persona/data', async importOriginal => {
  const original = await importOriginal<typeof import('../src/app/persona/data')>();
  return { ...original, buildBrief: (session: RunSession) => {
    const story = { id: 0, role: 'visitor', trips: 2, walked_m: 30, waited_s: 4, chance: 1, visited: [], lines: [{ t: 10, clock: '07:00', kind: 'arrive', text: 'Arrives.' }, { t: 90.1, clock: '07:01', kind: 'leave', text: 'Leaves.' }] };
    const empty = session.events?.length === 0;
    return { people: empty ? 0 : 1, atDesks: 0, peak: empty ? 0 : 1, peakTime: 10, meetings: 0, stories: empty ? [] : [story], candidates: empty ? [] : [{ key: 'visitor', title: 'A visitor', count: 1, story }], ctx: { plan: { rooms: [] }, people: [{ id: 0, stepFreeRequired: false }, { id: 1, stepFreeRequired: true }], start_s: 25200, duration_s: 100, walked: new Map(), log: new Map() } };
  } };
});
const roots: ReturnType<typeof createRoot>[] = [];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(async () => { await act(async () => roots.splice(0).forEach(r => r.unmount())); document.body.innerHTML = ''; vi.useRealTimers(); });
function makeSession(phase = 'done') {
  let t = 0; const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(fn => fn());
  const replay = { time: () => t, frame: () => new Float32Array([t, 1, 2, 3, 0, 0, 0, 1]), onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
    seek: vi.fn(async (x: number) => { t = x; emit(); return { t_s: x, source: 'ring' }; }), advance: vi.fn(async () => { t += 1; emit(); return new Float32Array(); }), info: () => ({ frame_dt_s: 0.5 }) };
  const s = { replay, state: { phase, message: 'Worker failed', t_s: 0 }, onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); }, plan: { levels: [{ id: 'L0' }], rooms: [] }, resolved: { run: { duration_s: 43200 }, scenario: { day_type: 'weekday', weekday: 'wed', window: { start_s: 25200 } } } } as unknown as RunSession;
  return { s, replay, emit };
}
async function mount(s: RunSession) { const host = document.createElement('div'); document.body.append(host); const r = createRoot(host); roots.push(r); await act(async () => r.render(createElement(PersonaDay, { session: s }))); return host; }
async function click(host: HTMLElement, text: string) { const b = [...host.querySelectorAll('button')].find(b => b.textContent?.includes(text))!; expect(b).toBeTruthy(); await act(async () => b.click()); }

it('opens the selected actual person, seeks moments, returns to selection, and stops playback on unmount', async () => {
  vi.useFakeTimers(); const { s, replay } = makeSession(); const host = await mount(s);
  expect(host.textContent).toContain('1 person'); expect(host.textContent).toContain('Pixel 0');
  await click(host, 'Follow this person'); expect(replay.seek).toHaveBeenLastCalledWith(10);
  expect(host.textContent).toContain('Their day');
  await click(host, 'Next moment'); expect(replay.seek).toHaveBeenLastCalledWith(90.5);
  expect([...host.querySelectorAll('button')].find(b => b.textContent === 'Next moment →')?.getAttribute('aria-disabled')).toBe('true');
  await click(host, 'Restart'); await click(host, 'Play their day');
  await act(async () => vi.advanceTimersByTimeAsync(110)); expect(replay.advance).toHaveBeenCalledTimes(1);
  await act(async () => roots.pop()!.unmount());
  await act(async () => vi.advanceTimersByTimeAsync(1000)); expect(replay.advance).toHaveBeenCalledTimes(1);
});
it('moves focus deliberately, restores the same run paused, and discards another run’s selection', async () => {
  const { s, replay } = makeSession(); let host = await mount(s);
  const origin = host.querySelector<HTMLButtonElement>('.persona-card')!;
  origin.focus(); await click(host, 'Follow this person');
  expect(document.activeElement?.tagName).toBe('H1');
  expect(host.querySelector('input[type=range]')?.getAttribute('aria-valuetext')).toMatch(/07:00/);
  await act(async () => roots.pop()!.unmount());
  host = await mount(s);
  expect(host.querySelector('[data-testid=persona-replay]')).not.toBeNull();
  expect(replay.advance).not.toHaveBeenCalled();
  await click(host, 'Choose another person');
  expect(document.activeElement).toBe(host.querySelector('.persona-card'));
  await click(host, 'Follow this person');
  await act(async () => roots.pop()!.unmount());
  s.resolved = { ...s.resolved, run: { ...s.resolved.run, seed: 99 } };
  host = await mount(s);
  expect(host.querySelector('[data-testid=persona-brief]')).not.toBeNull();
  expect(host.textContent).toContain('0 recorded');
  expect(host.textContent).toContain('1 configured');
});

it('puts playback before the views and moments and returns focus without starting playback', async () => {
  const { s, replay } = makeSession(); const host = await mount(s);
  await click(host, 'Follow this person');
  const controls = host.querySelector('[aria-label="Playback controls"]')!;
  const play = controls.querySelector('button')!;
  expect(play.textContent).toBe('Play their day');
  expect(controls.compareDocumentPosition(host.querySelector('.persona-replay-grid')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const seeks = replay.seek.mock.calls.length;
  await click(host, 'Back to playback controls');
  expect(document.activeElement).toBe(play);
  expect(replay.seek).toHaveBeenCalledTimes(seeks);
  expect(replay.advance).not.toHaveBeenCalled();
});
it('keeps filters and keyboard focus when the complete recorded list has no matches', async () => {
  const { s } = makeSession(); let host = await mount(s);
  const details = host.querySelector('details')!;
  await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle')); });
  const route = host.querySelector<HTMLSelectElement>('[aria-label="Route requirement"]')!;
  expect(route).not.toBeNull(); route.focus();
  await act(async () => { route.value = 'step-free'; route.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(host.textContent).toContain('No recorded people match');
  expect(document.activeElement).toBe(route);
  await act(async () => roots.pop()!.unmount()); host = await mount(s);
  expect(host.querySelector<HTMLSelectElement>('[aria-label="Route requirement"]')?.value).toBe('step-free');
  expect(host.querySelectorAll('.persona-person-list button')).toHaveLength(0);
});
it('does not invent a candidate when configured people have no recorded journey', async () => {
  const { s } = makeSession(); s.events = [];
  const host = await mount(s);
  expect(host.textContent).toContain('No people were recorded');
  expect(host.textContent).toContain('0 recorded of 1 configured');
  expect(host.querySelector('.persona-card')).toBeNull();
  expect(host.querySelector('.persona-everyone')).toBeNull();
  expect(host.querySelector('[data-testid=persona-replay]')).toBeNull();
});
it('keeps the slider focus through a delayed seek and accepts subsequent Home and Arrow keys', async () => {
  const { s, replay } = makeSession(); const host = await mount(s); await click(host, 'Follow this person');
  const input = host.querySelector<HTMLInputElement>('input[type=range]')!; input.focus();
  const original = replay.seek.getMockImplementation()!;
  let finish!: () => Promise<void>;
  replay.seek.mockImplementationOnce(t => new Promise(resolve => { finish = async () => { resolve(await original(t)); }; }));
  await act(async () => { input.value = input.max; input.dispatchEvent(new KeyboardEvent('keyup', { key: 'End', bubbles: true })); });
  expect(input.disabled).toBe(false); expect(input.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(input);
  const calls = replay.seek.mock.calls.length;
  const blocked = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true });
  await act(async () => { input.dispatchEvent(blocked); input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true })); });
  expect(blocked.defaultPrevented).toBe(true); expect(replay.seek).toHaveBeenCalledTimes(calls);
  await act(async () => finish());
  expect(document.activeElement).toBe(input); expect(input.getAttribute('aria-disabled')).toBe('false');
  await act(async () => { input.value = input.min; input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Home', bubbles: true })); });
  expect(replay.seek).toHaveBeenLastCalledWith(10); expect(document.activeElement).toBe(input);
  await act(async () => { input.value = '11'; input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true })); });
  expect(replay.seek).toHaveBeenLastCalledWith(11); expect(document.activeElement).toBe(input);
});
it.each(['Next moment', 'Previous moment', 'Restart', 'Leaves.'])('keeps %s focus through loading and guards unavailable actions', async label => {
  const { s, replay } = makeSession(); const host = await mount(s); await click(host, 'Follow this person');
  if (label === 'Previous moment') await act(async () => { await replay.seek(50); });
  const button = [...host.querySelectorAll('button')].find(button => button.textContent?.includes(label))!; button.focus();
  const original = replay.seek.getMockImplementation()!; let finish!: () => Promise<void>;
  replay.seek.mockImplementationOnce(t => new Promise(resolve => { finish = async () => { resolve(await original(t)); }; }));
  await act(async () => button.click());
  expect(button.disabled).toBe(false); expect(button.getAttribute('aria-disabled')).toBe('true'); expect(document.activeElement).toBe(button);
  const calls = replay.seek.mock.calls.length; await act(async () => button.click()); expect(replay.seek).toHaveBeenCalledTimes(calls);
  await act(async () => finish()); expect(document.activeElement).toBe(button);
  if (label === 'Next moment' || label === 'Previous moment') {
    expect(button.getAttribute('aria-disabled')).toBe('true'); await act(async () => button.click()); expect(replay.seek).toHaveBeenCalledTimes(calls);
  }
  const play = [...host.querySelectorAll('button')].find(button => button.textContent === 'Play their day')!;
  await act(async () => { await replay.seek(100); }); play.focus();
  expect(play.disabled).toBe(false); expect(play.getAttribute('aria-disabled')).toBe('true');
  await act(async () => play.click()); expect(replay.advance).not.toHaveBeenCalled(); expect(document.activeElement).toBe(play);
});
it('pauses immediately while a playback advance is pending and schedules no follow-up advance', async () => {
  vi.useFakeTimers(); const { s, replay } = makeSession(); const host = await mount(s); await click(host, 'Follow this person');
  const original = replay.advance.getMockImplementation()!; let finish!: () => Promise<void>;
  replay.advance.mockImplementationOnce(() => new Promise(resolve => { finish = async () => { resolve(await original()); }; }));
  await click(host, 'Play their day');
  await act(async () => { vi.advanceTimersByTime(110); });
  expect(replay.advance).toHaveBeenCalledTimes(1);
  await click(host, 'Pause');
  expect([...host.querySelectorAll('button')].some(button => button.textContent === 'Play their day')).toBe(true);
  await act(async () => finish());
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(replay.advance).toHaveBeenCalledTimes(1);
});
it('allows retry after a failed seek and gives a real failure message', async () => {
  const { s, replay } = makeSession(); replay.seek.mockRejectedValueOnce(new Error('missing frame'));
  const host = await mount(s); await click(host, 'Follow this person'); expect(host.querySelector('[role=alert]')?.textContent).toContain('missing frame');
  await click(host, 'Restart'); expect(replay.seek).toHaveBeenCalledTimes(2); expect(host.querySelector('[role=alert]')).toBeNull();
  await click(host, 'Choose another person'); expect(host.querySelector('[data-testid=persona-brief]')).not.toBeNull();
});
it('withholds characters and numbers until recording completes and reports failed recording', async () => {
  const running = await mount(makeSession('running').s); expect(running.textContent).toContain('when the recorded day is ready'); expect(running.querySelector('.persona-card')).toBeNull();
  const failed = await mount(makeSession('error').s); expect(failed.textContent).toContain('Worker failed'); expect(failed.querySelector('.persona-card')).toBeNull();
});
it('shows real recording progress, updates it, and opens characters automatically on completion', async () => {
  const { s, emit } = makeSession('running'); s.state.t_s = 10800;
  const host = await mount(s);
  expect(host.querySelector('progress')?.value).toBe(25);
  expect(host.textContent).toContain('10:00');
  await act(async () => { s.state.t_s = 21600; emit(); });
  expect(host.querySelector('progress')?.value).toBe(50);
  await act(async () => { s.state.phase = 'done'; emit(); });
  expect(host.querySelector('[data-testid=persona-brief]')).not.toBeNull();
});
