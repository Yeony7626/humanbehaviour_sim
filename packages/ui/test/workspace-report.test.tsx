// @vitest-environment jsdom
// Non-gate regression tests for the printable live workspace review sheet.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { configHash, createSim, hashOf, loadPlan, resolveConfig, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { SeedSet } from '../src/app/design/seedSet';
import type { DesignModel } from '../src/app/design/model';
import type { RunSession } from '../src/app/session';
import { StudyComparisons, type StudyRun } from '../src/app/diagnosis/studyComparison';
import { ReviewSheet } from '../src/app/workspace/ReviewSheet';
import { matchesSession, MODEL_LIMIT, reviewComparison, reviewModel, reviewOptions, reviewWarnings } from '../src/app/workspace/reviewEvidence';
import * as diagnosisModule from '../src/app/diagnosis/derive';
import * as comparisonModule from '../src/app/diagnosis/variantCards';
import type { LayerState, Legend } from '../src/view/PlanRenderer';
import { matchesRunConfigHash } from '../src/app/workspace/evidenceContext';
import type { WhatIfCtl } from '../src/whatif/run';

vi.mock('../src/app/diagnosis/StudyCanvas', () => ({ StudyCanvas: (p: { plan: Plan; label: string; levels: string[]; layers: LayerState; session?: RunSession; onLegend?: (legend: Legend) => void }) => {
  useEffect(() => p.onLegend?.({ field: p.layers.field, ...(p.layers.field === 'flow' ? { scale: { max: 12, unit: 'passes per 0.5 m cell', ramp: ['white', 'blue'] } } : {}) }), [p.layers, p.onLegend]);
  return <canvas aria-label={p.label} data-plan-hash={hashOf(p.plan)} data-levels={p.levels.join(',')} data-field={p.layers.field} data-session={!!p.session} data-actors={p.layers.actors} />;
} }));
const raw = JSON.parse(readFileSync(resolve(process.cwd(), '../../fixtures/layout/rooms.json'), 'utf8'));
const plan = loadPlan(raw) as Plan;
const config = { run: { seed: 7, duration_s: 60 } };
const resolved = resolveConfig(config);
let root: Root | undefined;
afterEach(async () => { if (root) await act(() => root!.unmount()); root = undefined; document.body.innerHTML = ''; localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function session() { return { plan, resolved, config, state: { phase: 'running', message: '', t_s: 0 }, record: null, onChange: () => () => {} } as unknown as RunSession; }
function model(p: Plan = plan): DesignModel {
  return { plan: p, config: resolved, n: 1, seeds: [7], records: [{ seed: 7, plan: { id: p.id, hash: hashOf(p) }, config: { hash: configHash(resolved) }, build_hash: 'build-a', run_id: 'run-a', warnings: [] } as unknown as RunRecord] } as DesignModel;
}
function set(p: Plan = plan) { const s = new SeedSet(raw, config, [7]); s.plan = p; s.model = model(p); s.state.phase = 'done'; return s; }
function study(base: SeedSet) {
  const proposed = structuredClone(plan); proposed.name = 'Different drawing'; proposed.rooms[0].capacity += 1;
  const proposedSet = set(proposed);
  const r: StudyRun = { key: hashOf(proposed), name: 'Proposed arrangement', plan: proposed, set: proposedSet, cancelled: false, pairing: 'same headcount', merged: {}, history: new Map(), unstable: new Map() };
  const comparisons = new StudyComparisons(base); comparisons.runs.set(r.key, r);
  return { proposed, proposedSet, r, comparisons };
}
function emptyDiagnosis() { vi.spyOn(diagnosisModule, 'diagnose').mockReturnValue({ capacity: { desks: 0, nia_m2: 0, m2PerDesk: 0, noun: 'desks' }, problems: [], works: [], seeds: '1 seed', simulated: true }); }
function checkbox(el: HTMLElement, text: string) { return [...el.querySelectorAll('label')].find(label => label.textContent?.includes(text))!.querySelector('input')!; }
async function mount(props = { session: session(), baseSet: null as SeedSet | null, comparisons: null as StudyComparisons | null, whatIf: null, onClose: vi.fn() }) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(() => root!.render(<ReviewSheet {...props} />)); return container;
}

it('renders a plan-only report with no invented benefit, exact source geometry, and model limitations', async () => {
  const el = await mount();
  expect(el.textContent).toContain('Plan only. Simulation results are pending.');
  expect(el.textContent).toContain(MODEL_LIMIT);
  expect(el.querySelector('canvas')?.dataset.planHash).toBe(hashOf(plan));
  expect(el.textContent).toContain('No completed run record is attached.');
  expect(el.querySelector('button.review-print')?.textContent).toContain('Print / save PDF');
});

it('withholds report export and no-decision claims while matching saved evidence is restoring', async () => {
  emptyDiagnosis();
  const base = set(), comparisons = new StudyComparisons(base);
  comparisons.persistenceStatus = 'loading';
  const props = { session: session(), baseSet: base, comparisons, whatIf: null, onClose: vi.fn() };
  const el = await mount(props);
  const download = () => [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Download review summary'))!;
  expect(el.textContent).toContain('Restoring the saved review decision');
  expect(el.textContent).not.toContain('No decision kept yet');
  expect(download().disabled).toBe(true);
  expect(el.querySelector<HTMLButtonElement>('.review-print')!.disabled).toBe(true);
  comparisons.persistenceStatus = 'invalid';
  await act(() => root!.render(<ReviewSheet {...props} />));
  expect(download().disabled).toBe(false);
  expect(el.querySelector<HTMLButtonElement>('.review-print')!.disabled).toBe(false);
  expect(el.textContent).toContain(comparisons.persistenceMessage);
});

it('renders and downloads the applied scenario independently of changed draft settings', async () => {
  const s = session();
  s.config = { scenario: { weekday: 'fri', occupancy_fraction: .5 }, run: { seed: 99, duration_s: 10800 } };
  const el = await mount({ session: s, baseSet: null, comparisons: null, whatIf: null, onClose: vi.fn() });
  const visible = el.querySelector('.review-scenario')!.textContent!;
  for (const text of ['Wednesday', '100% attendance', '07:00–07:01', '60 s per run', 'office preset', 'seeds 7']) expect(visible).toContain(text);
  expect(visible).not.toContain('Friday'); expect(visible).not.toContain('50% attendance');
  let exported = '';
  const NativeURL = URL;
  vi.stubGlobal('URL', class extends NativeURL { static createObjectURL = vi.fn(() => 'blob:review'); static revokeObjectURL = vi.fn(); });
  vi.stubGlobal('Blob', class { constructor(parts: unknown[]) { exported = parts.join(''); } });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await act(() => checkbox(el, 'Include full run provenance').click());
  await act(() => [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Download review summary'))!.click());
  for (const text of ['Wednesday', '100% attendance', '07:00–07:01', 'seeds 7', 'does not impose an eight-hour workday']) expect(exported).toContain(text);
  expect(exported).not.toContain('Friday');
});

it('restores the authored review note in a fresh matching session and isolates changed evidence scopes', async () => {
  emptyDiagnosis();
  const base = set(), comparisons = new StudyComparisons(base, { build_hash: 'build-a' });
  const props = { session: session(), baseSet: base, comparisons, whatIf: null, onClose: vi.fn() };
  const el = await mount(props), note = el.querySelector('textarea')!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'Review actual workstation loss before adopting the walkway.');
    note.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(el.textContent).toContain('Review note saved in this browser');
  await act(() => root!.render(<div />));
  const restored = new StudyComparisons(base, { build_hash: 'build-a' });
  await act(() => root!.render(<ReviewSheet {...props} session={session()} comparisons={restored} />));
  expect(el.querySelector('textarea')?.value).toBe('Review actual workstation loss before adopting the walkway.');
  await act(() => root!.render(<ReviewSheet {...props} session={session()} comparisons={new StudyComparisons(base, { build_hash: 'build-other' })} />));
  expect(el.querySelector('textarea')?.value).toBe('');
});

it('does not attach baseline measurements to a pending comparison and keeps the exact drawing pair', async () => {
  emptyDiagnosis(); const base = set(), { comparisons, proposedSet, proposed } = study(base);
  proposedSet.state.phase = 'running'; proposedSet.model = null;
  const el = await mount({ session: session(), baseSet: base, comparisons, whatIf: null, onClose: vi.fn() });
  expect(el.textContent).toContain('No decision kept yet.');
  expect(el.querySelectorAll('canvas')).toHaveLength(1);
  await act(() => { const pair = el.querySelector('select')!; pair.value = `study:${hashOf(proposed)}`; pair.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(el.textContent).toContain('No measured comparison is attached.');
  expect([...el.querySelectorAll('canvas')].map(c => c.dataset.planHash)).toEqual([hashOf(plan), hashOf(proposed)]);
  expect(el.textContent).not.toContain('Measured consequences of the selected drawing.');
});

it('rejects a different base plan, configuration, first seed, and run evidence from another drawing', () => {
  const base = set(), s = session(), { comparisons, proposed } = study(base);
  expect(matchesSession(base, s)).toBe(true);
  expect(matchesSession(base, { ...s, plan: proposed } as RunSession)).toBe(false);
  expect(matchesSession(base, { ...s, resolved: resolveConfig({ run: { seed: 7, duration_s: 120 } }) } as RunSession)).toBe(false);
  expect(matchesSession(base, { ...s, resolved: resolveConfig({ run: { seed: 8, duration_s: 60 } }) } as RunSession)).toBe(false);
  expect(reviewOptions({ session: { ...s, plan: proposed } as RunSession, baseSet: base, comparisons, whatIf: null })).toEqual([]);
  expect(reviewModel(base, plan)).toBe(base.model);
  base.model!.records[0].plan.hash = hashOf(proposed);
  expect(reviewModel(base, plan)).toBeNull();
});

it('requires matching build and configuration before deriving measured consequences', () => {
  const base = set(), { comparisons, proposedSet } = study(base);
  const option = reviewOptions({ session: session(), baseSet: base, comparisons, whatIf: null })[0];
  const compare = vi.spyOn(comparisonModule, 'compareDiagnoses').mockReturnValue({ statuses: new Map(), added: [], n: 1, variant: {} as never });
  expect(reviewComparison(base.model, option)?.n).toBe(1);
  expect(compare).toHaveBeenCalledOnce();
  proposedSet.model!.records[0].build_hash = 'other-build';
  expect(reviewComparison(base.model, option)).toBeNull();
  expect(compare).toHaveBeenCalledOnce();
});

it('accepts an actual completed background run with the exact runHeadless configuration transform', () => {
  const backgroundConfig = { ...config, run: { ...config.run, headless: true } };
  const sim = createSim(plan, backgroundConfig, { build_hash: 'build-a' });
  sim.step(sim.total_steps);
  const record = sim.runRecord(), base = set(); base.model!.records = [record];
  expect(record.headless).toBe(true);
  expect(record.config.hash).not.toBe(configHash(resolved));
  expect(record.config.hash).toBe(configHash(resolveConfig(backgroundConfig)));
  expect(matchesRunConfigHash(record.config.hash, resolved)).toBe(true);
  expect(reviewModel(base, plan)).toBe(base.model);
});

it('accepts only the exact configuration or its headless execution form, rejecting changed attendance and duration', () => {
  const base = set();
  expect(matchesRunConfigHash(configHash(resolved), resolved)).toBe(true);
  const headless = resolveConfig({ ...config, run: { ...config.run, headless: true } });
  expect(matchesRunConfigHash(configHash(headless), resolved)).toBe(true);
  for (const changed of [
    resolveConfig({ ...config, run: { ...config.run, headless: true }, scenario: { occupancy_fraction: .37 } }),
    resolveConfig({ ...config, run: { ...config.run, headless: true, duration_s: 120 } }),
    resolveConfig({ ...config, run: { ...config.run, headless: true, walk_cell_m: .25 } }),
  ]) {
    const hash = configHash(changed);
    expect(matchesRunConfigHash(hash, resolved)).toBe(false);
    base.model!.records[0].config.hash = hash;
    expect(reviewModel(base, plan)).toBeNull();
  }
  expect(matchesRunConfigHash('unrecognized-hash', resolved)).toBe(false);
});

it('labels a cancelled What-if as stopped and withholds comparison even if its set still says done', () => {
  const base = set(), { proposed, proposedSet } = study(base);
  const run = { key: hashOf(proposed), name: 'Current design', plan: proposed, set: proposedSet, seeds: [7], edits: [], pairing: new Map([[7, 'same people']]) };
  const whatIf = { base: plan, config, ev: { applied: proposed }, variant: { name: 'Current design', edits: [{ op: 'remove', id: 'example' }] }, tier2Run: () => run } as unknown as WhatIfCtl;
  proposedSet.cancel(); expect(proposedSet.state.phase).toBe('done');
  const [option] = reviewOptions({ session: session(), baseSet: base, comparisons: null, whatIf });
  expect(option.status).toContain('Stopped'); expect(option.completed).toBe(false);
  expect(reviewComparison(base.model, option)).toBeNull();
});

it('renders the review note as text, and retains model limits when provenance is hidden', async () => {
  const el = await mount(), note = el.querySelector('textarea')!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, '<img src=x onerror=alert(1)> Keep this option.');
    note.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(el.querySelector('.review-note')?.textContent).toContain('<img src=x onerror=alert(1)> Keep this option.');
  expect(el.querySelector('.review-note img')).toBeNull();
  await act(() => checkbox(el, 'Include full run provenance').click());
  expect(el.textContent).not.toContain('Evidence and run provenance');
  expect(el.querySelector('.review-model-limit')?.textContent).toBe(MODEL_LIMIT);
});

it('preserves authored review settings across navigation and clears them for a new session', async () => {
  const s = session(), p = structuredClone(plan);
  p.levels.push({ ...p.levels[0], id: 'L01', name: 'Upper floor', elevation_m: 4 });
  s.plan = p; s.state.phase = 'done'; s.record = model(p).records[0];
  const props = { session: s, baseSet: null, comparisons: null, whatIf: null, onClose: vi.fn() };
  const el = await mount(props), note = el.querySelector('textarea')!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'Keep the original; check the entrance on the map.');
    note.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const floorSelect = () => [...el.querySelectorAll('label')].find(l => l.textContent?.startsWith('Drawing floor'))!.querySelector('select')!;
  await act(() => { floorSelect().value = '1'; floorSelect().dispatchEvent(new Event('change', { bubbles: true })); });
  await act(() => checkbox(el, 'Include full run provenance').click());
  await act(() => checkbox(el, 'Include existing-plan movement heatmap').click());
  await act(() => root!.render(<div>Map workspace</div>));
  await act(() => root!.render(<ReviewSheet {...props} />));
  expect(el.querySelector('textarea')?.value).toBe('Keep the original; check the entrance on the map.');
  expect(floorSelect().value).toBe('1');
  expect(checkbox(el, 'Include full run provenance').checked).toBe(false);
  expect(checkbox(el, 'Include existing-plan movement heatmap').checked).toBe(true);
  await act(() => root!.render(<ReviewSheet {...props} session={session()} />));
  expect(el.querySelector('textarea')?.value).toBe('');
  expect(floorSelect().value).toBe('0');
  expect(checkbox(el, 'Include full run provenance').checked).toBe(true);
  expect(checkbox(el, 'Include existing-plan movement heatmap').checked).toBe(false);
});

it('captures live canvases for the A3 print sheet instead of referencing archived drawings', async () => {
  const el = await mount(); vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,live');
  await act(() => window.dispatchEvent(new Event('beforeprint')));
  expect(el.querySelector('.review-print-drawing')?.getAttribute('src')).toBe('data:image/png;base64,live');
  const css = readFileSync(resolve(process.cwd(), 'src/app/workspace/review-sheet.css'), 'utf8');
  expect(css).toContain('size: A3 landscape');
  expect(css).toContain('.review-print-drawing');
  await act(() => window.dispatchEvent(new Event('afterprint')));
  expect(el.querySelector('.review-print-drawing')).toBeNull();
});

it('groups repeated event warnings by code while retaining counts and underlying details', () => {
  const warnings = ['W_GRIDLOCK actor 1 at t=30', 'W_GRIDLOCK actor 2 at t=40', 'W_NO_ROUTE actor 3'];
  const groups = reviewWarnings(warnings);
  expect(groups).toHaveLength(2); expect(groups[0].count).toBe(2);
  expect(groups[0].details).toEqual(warnings.slice(0, 2));
});

it('exports the current note and mandatory limits when optional provenance is disabled', async () => {
  const el = await mount();
  let exported = '';
  const NativeURL = URL;
  vi.stubGlobal('URL', class extends NativeURL { static createObjectURL = vi.fn(() => 'blob:review'); static revokeObjectURL = vi.fn(); });
  vi.stubGlobal('Blob', class { constructor(parts: unknown[]) { exported = parts.join(''); } });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await act(() => checkbox(el, 'Include full run provenance').click());
  await act(() => [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Download review summary'))!.click());
  expect(exported).toContain(MODEL_LIMIT);
  expect(exported).toContain('Plan only. Simulation results are pending.');
  expect(exported).toContain('No review note added.');
  expect(exported).not.toContain('\n\nEvidence\n');
});

it('opens and exports the retained original with its tested alternative, even after an unkept draft is browsed', async () => {
  emptyDiagnosis(); const base = set(), { comparisons, r, proposed } = study(base);
  vi.spyOn(comparisonModule, 'compareDiagnoses').mockReturnValue({ statuses: new Map(), added: [], n: 1, variant: {} as never });
  comparisons.keepOriginal({ findingId: 'held:op', roomIds: ['op'] }, r);
  const later = structuredClone(proposed); later.rooms[1].capacity += 2;
  comparisons.runs.set(hashOf(later), { ...r, key: hashOf(later), name: 'Unkept later option', plan: later });
  const props = { session: session(), baseSet: base, comparisons, whatIf: null, onClose: vi.fn() };
  const el = await mount(props);
  expect(el.querySelector('.review-retained-decision')?.textContent).toContain('Decision: keep original.');
  expect([...el.querySelectorAll('canvas')].map(c => c.dataset.planHash)).toEqual([hashOf(plan), hashOf(proposed)]);
  let exported = '';
  const NativeURL = URL;
  vi.stubGlobal('URL', class extends NativeURL { static createObjectURL = vi.fn(() => 'blob:review'); static revokeObjectURL = vi.fn(); });
  vi.stubGlobal('Blob', class { constructor(parts: unknown[]) { exported = parts.join(''); } });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await act(() => [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Download review summary'))!.click());
  expect(exported).toContain('Decision: keep original.');
  expect(exported).toContain('not the chosen design');
  expect(exported).toContain(hashOf(proposed));
  expect(exported).not.toContain('Unkept later option');
  await act(() => root!.render(<div />));
  await act(() => root!.render(<ReviewSheet {...props} />));
  expect([...el.querySelectorAll('canvas')].map(c => c.dataset.planHash)).toEqual([hashOf(plan), hashOf(proposed)]);
});

it('keeps split-level members together and lets the reader change to a different floor', async () => {
  const s = session(), p = structuredClone(plan), first = p.levels[0];
  p.levels = [{ ...first, id: 'l1a', name: 'L1 - Block A' }, { ...first, id: 'l1b', name: 'L1 - Block B' }, { ...first, id: 'l2', name: 'L2', elevation_m: 4 }];
  s.plan = p;
  const el = await mount({ session: s, baseSet: null, comparisons: null, whatIf: null, onClose: vi.fn() });
  expect(el.querySelector('canvas')?.dataset.levels).toBe('l1a,l1b');
  const select = [...el.querySelectorAll('label')].find(l => l.textContent?.startsWith('Drawing floor'))!.querySelector('select')!;
  await act(() => { select.value = '1'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(el.querySelector('canvas')?.dataset.levels).toBe('l2');
  expect(el.textContent).toContain('Facts and diagnosis below cover all modelled floors.');
});

it('adds the matching completed movement map only to A, with seed and units, without replay', async () => {
  emptyDiagnosis(); const base = set(), { comparisons, r } = study(base), s = session();
  expect(comparisons.keep(r)).toBe(true);
  vi.spyOn(comparisonModule, 'compareDiagnoses').mockReturnValue({ statuses: new Map(), added: [], n: 1, variant: {} as never });
  s.state.phase = 'done'; s.record = model().records[0];
  const el = await mount({ session: s, baseSet: base, comparisons, whatIf: null, onClose: vi.fn() });
  const input = checkbox(el, 'Include existing-plan movement heatmap');
  expect(input.checked).toBe(false); expect(input.disabled).toBe(false);
  await act(() => input.click());
  const canvases = [...el.querySelectorAll('canvas')];
  expect(canvases.map(c => c.dataset.field)).toEqual(['flow', 'none']);
  expect(canvases.map(c => c.dataset.session)).toEqual(['true', 'false']);
  expect(canvases.every(c => c.dataset.actors === 'false')).toBe(true);
  expect(el.querySelector('.review-map-legend')?.textContent).toContain('seed 7');
  expect(el.querySelector('.review-map-legend')?.textContent).toContain('passes per 0.5 m cell');
  expect(el.textContent).toContain('Proposed plan B remains geometry only. Diagnosis findings may aggregate multiple days.');
  expect(el.textContent).toContain('This static sheet contains no replay.');
});

it.each(['pending', 'plan', 'config', 'seed'] as const)('withholds the existing-plan heatmap for %s evidence', async mismatch => {
  const s = session(); s.state.phase = 'done'; s.record = model().records[0];
  if (mismatch === 'pending') s.state.phase = 'running';
  if (mismatch === 'plan') s.record.plan.hash = 'another-plan';
  if (mismatch === 'config') s.record.config.hash = 'another-config';
  if (mismatch === 'seed') s.record.seed = 99;
  const el = await mount({ session: s, baseSet: null, comparisons: null, whatIf: null, onClose: vi.fn() });
  const input = checkbox(el, 'Include existing-plan movement heatmap');
  expect(input.disabled).toBe(true);
  await act(() => input.click());
  expect(el.querySelector('canvas')?.dataset.field).toBe('none');
  expect(el.querySelector('canvas')?.dataset.session).toBe('false');
  expect(el.querySelector('.review-map-legend')).toBeNull();
});
