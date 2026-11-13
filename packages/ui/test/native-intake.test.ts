// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NativeIntake } from '../src/import/native/NativeIntake';
import { validateSnapshot } from '../src/import/native/client';
import { disconnectNative, nativeSession } from '../src/import/native/session';
import { nativeConnection, nativeSnapshot, nativeStatus } from './native-fixture';
const mocks = vi.hoisted(() => ({ status: vi.fn(), snapshot: vi.fn() }));
vi.mock('../src/import/native/client', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/import/native/client')>();
  return { ...actual, NativeClient: class {
    constructor(public connection: unknown) {}
    status = mocks.status; snapshot = mocks.snapshot;
  } };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
const button = (name: string) => {
  const element = [...container.querySelectorAll('button')].find(item => item.textContent === name);
  if (!element) throw new Error(`Missing button ${name}`);
  return element;
};
const click = async (name: string) => { await act(async () => button(name).click()); };
const changeInput = async (label: string, value: string) => {
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const changeSelect = async (label: string, value: string) => {
  const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); });
};
const onOpen = vi.fn(), onCancel = vi.fn(), onPdf = vi.fn();
const candidate = () => validateSnapshot(nativeSnapshot(), { documentId: 'doc-1', levelId: 'floor-1' });
async function mount() { await act(async () => root.render(createElement(NativeIntake, { onOpen, onCancel, onPdf }))); }
beforeEach(() => {
  disconnectNative(); mocks.status.mockReset(); mocks.snapshot.mockReset(); onOpen.mockReset(); onCancel.mockReset(); onPdf.mockReset();
  mocks.status.mockResolvedValue(nativeStatus()); mocks.snapshot.mockResolvedValue(candidate());
  window.history.replaceState({}, '', '/?panel=connect#rhino=' + encodeURIComponent(JSON.stringify(nativeConnection)));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); disconnectNative(); vi.restoreAllMocks(); });
describe('native connection staging', () => {
  it('shows the status capture version in a local, collapsed reading report without changing review tabs', async () => {
    mocks.status.mockResolvedValueOnce({ ...nativeStatus(), captureVersion: 7 });
    await mount(); await click('Sync floor');
    const report = container.querySelector('[aria-label="Capture report"]')!;
    expect(report.textContent).toContain('Read by levels: capture version 7');
    expect(report.querySelector('details')?.open).toBe(false);
    expect(report.querySelector('summary')?.textContent).toBe('What was read');
    expect([...container.querySelectorAll('[role=tab]')].map(tab => tab.textContent)).toEqual(['Rooms', 'Doors', 'Arrival']);
    expect(onOpen).not.toHaveBeenCalled();
  });
  it('guides new interior door placement with room choices and width before enabling apply',async()=>{
    const snapshot=nativeSnapshot(),raw=snapshot.plan as any;
    raw.rooms.push({id:'next-room',level:'floor-1',polygon:[[10.3,0],[15,0],[15,6],[10.3,6]],tag:'other'});
    mocks.snapshot.mockResolvedValueOnce(validateSnapshot(snapshot,{documentId:'doc-1',levelId:'floor-1'}));
    await mount();await click('Sync floor');await click('Doors');await click('Add opening');
    expect(button('Preview door on plan').disabled).toBe(true);expect(button('Apply opening').disabled).toBe(true);
    await changeSelect('From room','room-native-guid');await changeSelect('To room','next-room');
    expect(button('Preview door on plan').disabled).toBe(false);
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Opening width"]')!.value).toBe('0.9');
    await click('Preview door on plan');expect(container.textContent).toContain('Click the wall once to preview');
  });
  it('reviews a detected lift without manually placing it or creating a duplicate',async()=>{
    const snapshot=nativeSnapshot(),raw=snapshot.plan as any;
    raw.levels[0].kind='typical';raw.entrances=[];raw.doors=[];
    raw.vertical_links=[{id:'source-lift',level:'floor-1',type:'elevator',stops:[{level:'floor-1',point:[1,1]}],elevator:{car_capacity:8},exit:true}];
    raw.native_source={arrivalProvenance:[{id:'source-lift',type:'elevator',locationEvidence:'Native lift door and supported lobby.',assumptions:['Capacity 8 is assumed.']}]};
    mocks.snapshot.mockResolvedValueOnce(validateSnapshot(snapshot,{documentId:'doc-1',levelId:'floor-1'}));
    await mount();await click('Sync floor');await click('Arrival');
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="Existing arrival"]')!.value).toBe('source-lift');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Arrival X"]')!.value).toBe('1');
    expect(button('Apply arrival correction').disabled).toBe(false);
    await click('Apply arrival correction');
    await act(async()=>container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click('Open and run');
    expect(onOpen.mock.calls[0][0].plan.vertical_links).toHaveLength(1);
    expect(onOpen.mock.calls[0][0].plan.vertical_links[0].id).toBe('source-lift');
  });
  it('accepts a source stair rise with sub-centimetre precision', async () => {
    const snapshot=nativeSnapshot(), raw=snapshot.plan as any;
    raw.levels[0].kind='typical'; raw.entrances=[]; raw.targets=[];
    mocks.snapshot.mockResolvedValueOnce(validateSnapshot(snapshot,{documentId:'doc-1',levelId:'floor-1'}));
    await mount(); await click('Sync floor'); await click('Arrival');
    await changeInput('Arrival X','1'); await changeInput('Arrival Y','1'); await changeInput('Stair rise','3.2766');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Stair rise"]')!.checkValidity()).toBe(true);
    await click('Confirm arrival');
    expect(container.textContent).not.toContain('No supported stair or lift arrival was found');
  });
  it('consumes pairing credentials and reviews a snapshot before explicitly opening it', async () => {
    await mount();
    expect(window.location.hash).toBe('');
    expect(mocks.status).toHaveBeenCalledOnce(); expect(mocks.snapshot).not.toHaveBeenCalled(); expect(onOpen).not.toHaveBeenCalled();
    await click('Sync floor');
    expect(container.querySelector('.native-plan')).not.toBeNull();
    expect(container.textContent).toContain('1 rooms · 1 openings · 1 objects');
    expect(button('Open and run').disabled).toBe(true); expect(onOpen).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await click('Open and run');
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onOpen.mock.calls[0][0].plan.obstacles[0].id).toBe('furniture-native-guid');
    expect(JSON.stringify(onOpen.mock.calls[0][0])).not.toContain(nativeConnection.token);
    expect(nativeSession()?.lastHash).toBe(candidate().sourceHash);
  });
  it('ignores a late cancelled sync without opening or replacing a plan', async () => {
    let finish!: (value: ReturnType<typeof candidate>) => void;
    mocks.snapshot.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await mount(); await click('Sync floor'); await click('Cancel');
    await act(async () => finish(candidate()));
    expect(container.querySelector('.native-plan')).toBeNull(); expect(onOpen).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Your open plan has not changed');
  });
  it('shows a failed resync and leaves the previous active plan untouched', async () => {
    await mount(); await click('Sync floor');
    mocks.snapshot.mockRejectedValueOnce(new Error('Rhino was closed.'));
    await click('Sync floor');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Rhino was closed.');
    expect(container.querySelector('.native-plan')).toBeNull(); expect(onOpen).not.toHaveBeenCalled();
    await click('Back'); expect(onCancel).toHaveBeenCalledOnce();
  });
  it('edits programme assumptions locally and requires a fresh confirmation', async () => {
    await mount(); await click('Sync floor');
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    const use = container.querySelector<HTMLSelectElement>('select[aria-label="Use for Office"]')!;
    await act(async () => { use.value = 'cellular'; use.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(button('Open and run').disabled).toBe(true);
    await click('Apply room');
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await click('Open and run');
    expect(onOpen.mock.calls[0][0].plan.rooms[0].tag).toBe('cellular');
    expect(onOpen.mock.calls[0][0].plan.obstacles[0].id).toBe('furniture-native-guid');
    expect((nativeSnapshot().plan as { rooms: { tag: string }[] }).rooms[0].tag).toBe('open-plan');
  });
  it('disconnects without altering saved plans and keeps the PDF entry available', async () => {
    await mount(); await click('Sync floor'); await click('Disconnect');
    expect(nativeSession()).toBeNull(); expect(container.querySelector('.native-plan')).toBeNull(); expect(onOpen).not.toHaveBeenCalled();
    await click('Open a PDF or plan file instead'); expect(onPdf).toHaveBeenCalledOnce();
  });
  it('explains missing floor definitions without offering a runnable snapshot', async () => {
    mocks.status.mockResolvedValueOnce({ ...nativeStatus(), floors: [], ready: false });
    await mount();
    expect(container.textContent).toContain('No floor definitions found.');
    expect(mocks.snapshot).not.toHaveBeenCalled(); expect(onOpen).not.toHaveBeenCalled();
  });
  it('requires arrival evidence, occupied programme and review when no source arrival exists', async () => {
    const snapshot = nativeSnapshot(), raw = snapshot.plan as any;
    raw.levels[0].kind = 'typical'; raw.levels[0].elevation_m = 9; raw.entrances = []; raw.doors = []; raw.targets = [];
    raw.rooms[0].tag = 'other'; raw.rooms[0].capacity = 0;
    mocks.snapshot.mockResolvedValueOnce(validateSnapshot(snapshot, { documentId: 'doc-1', levelId: 'floor-1' }));
    await mount(); await click('Sync floor');
    expect(container.textContent).toContain('No supported stair or lift arrival was found'); expect(button('Open and run').disabled).toBe(true);
    await click('Arrival'); expect(button('Confirm arrival').disabled).toBe(true);
    await changeInput('Arrival X', '1'); await changeInput('Arrival Y', '1'); await click('Confirm arrival');
    expect(container.textContent).toContain('currently generates no occupants'); expect(onOpen).not.toHaveBeenCalled();
    await click('Rooms'); await changeSelect('Use for Office', 'open-plan');
    await changeInput('Capacity for Office', '3'); await changeInput('Area per person for Office', '10'); await click('Apply room');
    expect(container.querySelector<HTMLInputElement>('input[type=checkbox]')!.disabled).toBe(false);
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()); await click('Open and run');
    const opened = onOpen.mock.calls[0][0];
    expect(opened.plan.levels[0].kind).toBe('typical'); expect(opened.plan.entrances[0].kind).toBe('stair');
    expect(opened.plan.targets.length).toBeGreaterThan(0); expect(opened.rawPlan.entrances).toEqual([]);
  });
  it('retains accepted geometry on a failed door edit and resets review on resync', async () => {
    await mount(); await click('Sync floor'); await click('Doors');
    await changeSelect('To room', 'room-native-guid'); await click('Apply opening');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Correction not applied');
    expect(container.querySelector('.native-door')?.getAttribute('x1')).toBe('0'); expect(onOpen).not.toHaveBeenCalled();
    await click('Rooms'); await changeInput('Name for Office', 'Renamed room'); await click('Apply room');
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await click('Sync floor');
    expect(container.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(false);
    expect(container.querySelector('input[aria-label="Name for Office"]')).not.toBeNull();
    expect(button('Open and run').disabled).toBe(true); expect(onOpen).not.toHaveBeenCalled();
  });
  it('adds and removes an opening only through explicit web review actions', async () => {
    const snapshot = nativeSnapshot(), raw = snapshot.plan as any;
    raw.levels[0].kind = 'typical'; raw.entrances = []; raw.targets = [];
    raw.rooms.push({ id: 'room-2', level: 'floor-1', label: 'Second space', tag: 'other', polygon: [[10,0],[15,0],[15,6],[10,6]] });
    raw.doors = [{ id: 'native-door', level: 'floor-1', segment: [[10,2],[10,3]] }];
    mocks.snapshot.mockResolvedValueOnce(validateSnapshot(snapshot, { documentId: 'doc-1', levelId: 'floor-1' }));
    await mount(); await click('Sync floor'); await click('Doors'); await click('Remove opening');
    expect(container.querySelectorAll('line.native-door')).toHaveLength(0);
    await click('Add opening');
    await changeInput('Endpoint 1 X', '10'); await changeInput('Endpoint 1 Y', '2');
    await changeInput('Endpoint 2 X', '10'); await changeInput('Endpoint 2 Y', '3');
    await changeSelect('From room', 'room-native-guid'); await changeSelect('To room', 'room-2');
    await changeSelect('Connection type', 'opening'); await click('Apply opening');
    expect(container.querySelector('[role=alert]')).toBeNull(); expect(container.querySelectorAll('line.native-door')).toHaveLength(1);
    expect(container.textContent).toContain('web correction'); expect(onOpen).not.toHaveBeenCalled();
  });
});
