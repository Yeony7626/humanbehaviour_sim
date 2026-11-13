// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BoxGeometry, MeshLambertMaterial, SpriteMaterial, Texture } from 'three';
import PersonaEye from '../src/app/persona/PersonaEye';
import type { RunSession } from '../src/app/session';

const gpu = vi.hoisted(() => ({
  lost: new WeakSet<HTMLCanvasElement>(), fail: false,
  renderers: [] as { canvas: HTMLCanvasElement; disposed: number; draws: number }[],
  geometries: [] as { dispose(): void }[],
}));
vi.mock('three', async original => ({ ...await original<typeof import('three')>(), WebGLRenderer: class {
  record: typeof gpu.renderers[number];
  constructor({ canvas }: { canvas: HTMLCanvasElement }) {
    // A canvas keeps its context identity; creating another renderer cannot revive a lost context.
    if (gpu.fail || gpu.lost.has(canvas)) throw new Error('WebGL context unavailable');
    this.record = { canvas, disposed: 0, draws: 0 }; gpu.renderers.push(this.record);
  }
  setPixelRatio() {} setSize() {}
  render() { this.record.draws++; }
  dispose() { this.record.disposed++; }
  forceContextLoss() { gpu.lost.add(this.record.canvas); }
} }));
vi.mock('../src/view3d/model', () => ({ buildLevelModel: () => ({}) }));
vi.mock('../src/view3d/geometry', () => ({ buildLevelMeshes: () => {
  const geometry = new BoxGeometry(); vi.spyOn(geometry, 'dispose'); gpu.geometries.push(geometry);
  return [{ key: 'slab', geometry }];
} }));
vi.mock('../src/app/landing/pixelPeople', () => ({ drawPixelPerson: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement, currentLevel = 0;
const session = { plan: { levels: [{ id: 'L0' }, { id: 'L1' }] }, replay: {
  time: () => 20, frame: () => new Float32Array([20, 2, 2, 3, currentLevel, 0, 0, 1, 8, 9, currentLevel, 0, 0, 1]),
} } as unknown as RunSession;
beforeEach(() => {
  gpu.lost = new WeakSet(); gpu.fail = false; gpu.renderers.length = 0; gpu.geometries.length = 0;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {} } as unknown as CanvasRenderingContext2D);
  vi.spyOn(MeshLambertMaterial.prototype, 'dispose'); vi.spyOn(SpriteMaterial.prototype, 'dispose'); vi.spyOn(Texture.prototype, 'dispose');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function show(level: number | null, strict = false, study = session) {
  currentLevel = level ?? -1;
  const element = createElement(PersonaEye, { session: study, pose: level === null ? null : { id: 0, x: 2, y: 3, level, heading: 0, state: 1 }, time: 20 });
  await act(async () => root.render(strict ? createElement(StrictMode, null, element) : element));
}
function expectVisibleReplay() {
  expect(host.textContent).not.toContain('unavailable on this device');
  expect(host.querySelector('canvas')?.style.display).toBe('block');
  expect(gpu.renderers.at(-1)?.draws).toBeGreaterThan(0);
}

it('renders repeated floor changes, outside/return, and changed study without losing the reused canvas context', async () => {
  for (const level of [0, 1, 0, 1, null, 0]) {
    await show(level);
    if (level !== null) expectVisibleReplay();
    else expect(host.textContent).toContain('outside the plan');
  }
  await show(1, false, { ...session } as RunSession); expectVisibleReplay();
  await act(async () => root.render(null));
  expect(gpu.renderers.every(renderer => renderer.disposed === 1)).toBe(true);
  for (const geometry of gpu.geometries) expect(geometry.dispose).toHaveBeenCalledTimes(1);
  expect(MeshLambertMaterial.prototype.dispose).toHaveBeenCalledTimes(gpu.geometries.length);
  expect(SpriteMaterial.prototype.dispose).toHaveBeenCalledTimes(gpu.renderers.length);
  expect(Texture.prototype.dispose).toHaveBeenCalledTimes(gpu.renderers.length);
});

it('survives React strict effect cleanup and recreation', async () => {
  await show(0, true); expectVisibleReplay();
  await show(1, true); expectVisibleReplay();
});

it('keeps the truthful fallback for genuine context-creation failure', async () => {
  gpu.fail = true; await show(0);
  expect(host.textContent).toContain('unavailable on this device');
  expect(host.querySelector('canvas')?.style.display).toBe('none');
  expect(gpu.renderers).toHaveLength(0);
});
