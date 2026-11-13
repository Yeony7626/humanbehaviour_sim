// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PixelPerson } from '../src/app/persona/PixelPerson';
import { PersonaPlan } from '../src/app/persona/PersonaPlan';
import PersonaEye from '../src/app/persona/PersonaEye';
import { drawPixelPerson, drawPlanPerson } from '../src/app/landing/pixelPeople';
import type { RunSession } from '../src/app/session';

vi.mock('../src/app/landing/pixelPeople', () => ({ drawPixelPerson: vi.fn(), drawPlanPerson: vi.fn() }));
vi.mock('../src/app/quiet/draw', () => ({ paintQuietPlan: vi.fn() }));
vi.mock('../src/view/transform', () => ({ fitView: () => ({}), levelBox: () => ({}), toScreen: (_v: unknown, x: number, y: number) => [x, y] }));
vi.mock('../src/view3d/model', () => ({ buildLevelModel: () => ({}) }));
vi.mock('../src/view3d/geometry', () => ({ buildLevelMeshes: () => [] }));
vi.mock('three', async original => ({ ...await original<typeof import('three')>(), WebGLRenderer: class {
  setPixelRatio() {} setSize() {} render() {} dispose() {} forceContextLoss() {}
} }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, reduced = false;
const listeners = new Set<() => void>();
beforeEach(() => {
  vi.useFakeTimers(); reduced = false; listeners.clear();
  vi.stubGlobal('matchMedia', () => ({ get matches() { return reduced; },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn) }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() {} } as unknown as CanvasRenderingContext2D);
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
async function changePreference(value: boolean) { await act(async () => { reduced = value; listeners.forEach(fn => fn()); }); }

it('stops portrait timers on live reduced-motion changes and cleans up subscriptions', async () => {
  await act(async () => root.render(createElement(PixelPerson, { id: 12, moving: true })));
  expect(vi.mocked(drawPixelPerson).mock.lastCall?.[5]).toBe(true);
  expect(vi.getTimerCount()).toBe(1);
  await changePreference(true);
  expect(vi.mocked(drawPixelPerson).mock.lastCall?.[5]).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  const count = vi.mocked(drawPixelPerson).mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(drawPixelPerson).toHaveBeenCalledTimes(count);
  await changePreference(false); expect(vi.getTimerCount()).toBe(1);
  await act(async () => root.render(null));
  expect(vi.getTimerCount()).toBe(0); expect(listeners.size).toBe(0);
});

it('disables decorative limbs in plan and eye views while continuing to show changed recorded poses', async () => {
  const pose = { id: 0, x: 2, y: 3, level: 0, heading: 0, state: 1 };
  const session = { plan: { levels: [{ id: 'L0' }] }, replay: { time: () => 20,
    frame: () => new Float32Array([20, 2, 2, 3, 0, 0, 0, 1, 8, 9, 0, 0, 0, 1]) } } as unknown as RunSession;
  const render = (x: number) => createElement('div', null,
    createElement(PersonaPlan, { session, person: 0, pose: { ...pose, x }, time: x, fallbackLevel: 0 }),
    createElement(PersonaEye, { session, pose: { ...pose, x }, time: x }));
  await act(async () => root.render(render(2)));
  expect(vi.mocked(drawPlanPerson).mock.lastCall?.[5]).toBe(true);
  expect(vi.mocked(drawPixelPerson).mock.lastCall?.[5]).toBe(true);
  await changePreference(true);
  expect(vi.mocked(drawPlanPerson).mock.lastCall?.[5]).toBe(false);
  expect(vi.mocked(drawPixelPerson).mock.lastCall?.[5]).toBe(false);
  const eyeDraws = vi.mocked(drawPixelPerson).mock.calls.length;
  await act(async () => root.render(render(5)));
  expect(vi.mocked(drawPlanPerson).mock.lastCall?.[1]).toBe(5);
  expect(vi.mocked(drawPlanPerson).mock.lastCall?.[5]).toBe(false);
  expect(vi.mocked(drawPixelPerson).mock.calls.length).toBeGreaterThan(eyeDraws);
  await act(async () => root.render(null)); expect(listeners.size).toBe(0);
});
