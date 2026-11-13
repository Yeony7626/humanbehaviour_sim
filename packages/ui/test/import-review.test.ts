// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfIntake } from '../src/import/pdf/PdfIntake';
import { applyUseToUnspecifiedRooms, confirmAssignedRoomUses, type ReviewRoom } from '../src/import/pdf/RoomCorrections';
import { interiorLabelPoint, makeReviewIssues, openingDescription } from '../src/import/pdf/importReview';
import { pointInPolygon } from '@behavior-sim/sim-core';
import type { Point } from '../src/import/pdf/pdfDraft';

const mocks = vi.hoisted(() => ({ loadPdf: vi.fn(), analyseDrawing: vi.fn() }));
vi.mock('../src/import/pdf/pdfDocument', () => ({ loadPdf: mocks.loadPdf }));
vi.mock('../src/import/pdf/analysisWorker', () => ({ analyseDrawing: mocks.analyseDrawing }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root, finishAreas: (value: unknown) => void;
const points: [number, number][] = [[100, 100], [300, 100], [300, 300], [100, 300]];
const wall = { a: [100, 100], b: [300, 100] };
const button = (name: string) => {
  const found = [...container.querySelectorAll('button')].find(b => b.textContent === name);
  if (!found) throw new Error(`Missing button: ${name}`);
  return found;
};
const click = async (name: string) => { await act(async () => button(name).click()); };
const key = async (value: string) => { await act(async () => container.querySelector('svg[role=application]')!.dispatchEvent(new KeyboardEvent('keydown', { key: value, shiftKey: true, bubbles: true }))); };
const select = async (element: HTMLSelectElement, value: string) => { await act(async () => { element.value = value; element.dispatchEvent(new Event('change', { bubbles: true })); }); };
async function openPdf() {
  await act(async () => {
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['local fixture'], 'floor.pdf', { type: 'application/pdf' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function detect() {
  await click('Use this page'); await key('Enter'); await key('ArrowRight'); await key('Enter');
  await click('Set scale & find rooms');
}

beforeEach(() => {
  mocks.analyseDrawing.mockReset(); mocks.loadPdf.mockReset();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
  const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 800;
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,iVBORw0KGgo=');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getImageData: () => ({ width: 1000, height: 800, data: new Uint8ClampedArray(1000 * 800 * 4) }) } as unknown as CanvasRenderingContext2D);
  const rendered = { canvas, width: 1000, height: 800 };
  const texts = [{ text: 'Office', x: 150, y: 150, width: 40, height: 15, source: 'pdf' }];
  mocks.loadPdf.mockResolvedValue({ pageCount: 1, renderPage: vi.fn().mockResolvedValue(rendered), getText: vi.fn().mockResolvedValue(texts),
    getLayers: vi.fn().mockResolvedValue([]), getVectors: vi.fn().mockResolvedValue({ paths: [{}], notes: [] }), dispose: vi.fn().mockResolvedValue(undefined) });
  mocks.analyseDrawing.mockImplementation((task: { kind: string }) => task.kind === 'regions' ? new Promise(resolve => { finishAreas = resolve; }) :
    Promise.resolve({ method: 'vector', rooms: [{ points, areaM2: 16 }], walls: [wall, wall, wall, wall], doors: [], columns: [], notes: [] }));
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  act(() => root.render(createElement(PdfIntake, { onOpen: vi.fn(), onCancel: vi.fn() })));
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('PDF import review workflow', () => {
  it('starts with missing uses, moves between them, and keeps saved choices when revisiting', async () => {
    const second = points.map(([x,y]) => [x+250,y]);
    const third = points.map(([x,y]) => [x+500,y]);
    const pdf = await mocks.loadPdf();
    pdf.getText.mockResolvedValue([{text:'Office',x:150,y:150,width:40,height:15,source:'pdf'}, {text:'AREA',x:400,y:150,width:40,height:15,source:'pdf'}, {text:'AREA',x:650,y:150,width:40,height:15,source:'pdf'}]);
    mocks.analyseDrawing.mockImplementation((task: {kind:string}) => task.kind === 'regions' ? new Promise(resolve => {finishAreas=resolve;}) : Promise.resolve({method:'vector',rooms:[{points,areaM2:16},{points:second,areaM2:16},{points:third,areaM2:16}],walls:[wall,wall,wall,wall],doors:[],columns:[],notes:[]}));
    await openPdf(); await detect(); await click('Use these room outlines');
    const chooser = () => container.querySelector<HTMLSelectElement>('[aria-label="Selected room"]')!;
    const use = () => container.querySelector<HTMLSelectElement>('[aria-label="Room use"]')!;
    const firstMissing = chooser().value;
    expect(use().value).toBe('');
    expect(container.querySelectorAll('.room-needs-use')).toHaveLength(2);
    await select(use(),'electrical');
    expect(chooser().value).toBe(firstMissing); // Saving never jumps away unexpectedly.
    await click('Next room needing a use');
    expect(chooser().value).not.toBe(firstMissing); expect(use().value).toBe('');
    expect(button('Next room needing a use').disabled).toBe(true);
    await select(use(),'corridor');
    expect(container.querySelectorAll('.room-needs-use')).toHaveLength(0);
    expect(container.querySelector('.room-use-progress')!.textContent).toContain('Every room has a use');
    await select(chooser(),firstMissing); expect(use().value).toBe('electrical');
    await click('Confirm assigned room uses');
    expect(container.querySelector('.intake-readiness')!.textContent).toContain('3 room uses set');
  });
  it('marks detected stairs and accepts their arrival without manual placement',async()=>{
    const pdf=await mocks.loadPdf();pdf.getText.mockResolvedValue([{text:'STAIR',x:150,y:150,width:40,height:15,source:'pdf'}]);
    await openPdf();await detect();await click('Use these room outlines');await click('Confirm assigned room uses');await click('Access');
    expect(container.querySelectorAll('.suggested-arrival')).toHaveLength(1);
    await click('Use these arrival points');
    expect(container.querySelectorAll('.traced-access')).toHaveLength(1);
    expect(container.querySelectorAll('.suggested-arrival')).toHaveLength(0);
    await click('Check access & continue');expect(container.textContent).toContain('Your plan is ready to review.');
  });
  it('offers maintenance uses and preserves an explicit service-room selection',async()=>{
    await openPdf();await detect();await click('Use these room outlines');
    const use=container.querySelector<HTMLSelectElement>('[aria-label="Room use"]')!;
    expect([...use.options].map(o=>o.textContent)).toContain('Mechanical / maintenance');
    expect([...use.options].map(o=>o.textContent)).toContain('Electrical / services');
    await select(use,'electrical');await click('Furniture');await click('Rooms');
    await act(async()=>container.querySelector<HTMLButtonElement>('.room-list-name')!.click());
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Room use"]')!.value).toBe('electrical');
  });
  it('guides stair placement after choosing access and can continue to the review step',async()=>{
    await openPdf(); await detect(); await click('Use these room outlines'); await click('Confirm assigned room uses');
    await click('Access'); await select(container.querySelector<HTMLSelectElement>('.intake-controls select')!,'upper');
    expect(container.textContent).toContain('Next: click inside a stairwell on the drawing');
    // Calibration leaves the keyboard cursor at [510,400]; place inside Office at [200,200].
    for(let i=0;i<31;i++)await key('ArrowLeft');
    for(let i=0;i<20;i++)await key('ArrowUp');
    await key('Enter');
    expect(container.querySelectorAll('.traced-access')).toHaveLength(1);
    expect(container.textContent).toContain('Arrival location added');
    await click('Check access & continue');
    expect(container.textContent).toContain('Your plan is ready to review.');
  });

  it('reactivates stair placement when returning from a missing-access issue',async()=>{
    await openPdf(); await detect(); await click('Use these room outlines'); await click('Confirm assigned room uses');
    await click('Access'); await select(container.querySelector<HTMLSelectElement>('.intake-controls select')!,'upper');
    await click('Check this plan'); await click('Mark arrival on drawing');
    expect(button('Stair access').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[aria-label="Place arrival on drawing"]')).not.toBeNull();
    expect(container.textContent).toContain('Click once inside the stairwell');
    await key('Escape');
    expect(container.querySelector('[aria-label="Place arrival on drawing"]')).toBeNull();
  });
  it('shows a movable arrival marker and rejects clicks outside rooms before placing',async()=>{
    await openPdf(); await detect(); await click('Use these room outlines');
    await click('Access'); await select(container.querySelector<HTMLSelectElement>('.intake-controls select')!,'upper');
    const svg=container.querySelector<SVGSVGElement>('svg[role=application]')!;
    Object.defineProperty(svg,'viewBox',{configurable:true,value:{baseVal:{x:0,y:0,width:1000,height:800}}});
    vi.spyOn(svg,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:1000,height:800} as DOMRect);
    const pointer=async(type:string,x:number,y:number)=>act(async()=>svg.dispatchEvent(new MouseEvent(type,{clientX:x,clientY:y,button:0,bubbles:true})));
    await pointer('pointermove',200,200);
    expect(container.querySelector('.arrival-preview circle')?.getAttribute('cx')).toBe('200');
    await pointer('pointerdown',600,600);
    expect(container.querySelectorAll('.traced-access')).toHaveLength(0);
    await pointer('pointerdown',200,200);
    expect(container.querySelectorAll('.traced-access')).toHaveLength(1);
    expect(container.querySelector('[aria-label="Place arrival on drawing"]')).toBeNull();
  });
  it('prefills Office and confirms assigned uses together while keeping final adjustments editable', async () => {
    await openPdf(); await detect(); await click('Use these room outlines');
    const use=container.querySelector<HTMLSelectElement>('[aria-label="Room use"]')!;
    expect(use.value).toBe('cellular');
    expect(container.textContent).toContain('Assigned from room names');
    await click('Confirm assigned room uses');
    expect(container.querySelector('.intake-readiness')!.textContent).toContain('1 room uses set');
    await select(use, 'meeting');
    await click('Furniture'); await click('Rooms');
    await act(async () => container.querySelector<HTMLButtonElement>('.room-list-name')!.click());
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Room use"]')!.value).toBe('meeting');
  });

  it('confirms only assigned suggestions and preserves user adjustments and unspecified rooms',()=>{
    const office:ReviewRoom={id:'office',name:'Office',points,tag:'cellular',suggested:true,programmeSuggested:true,programmeReviewed:false};
    const edited:ReviewRoom={...office,id:'edited',tag:'meeting',programmeReviewed:true};
    const area:ReviewRoom={...office,id:'area',name:'AREA',tag:'other',programmeSuggested:false};
    const before=structuredClone([office,edited,area]);
    const result=confirmAssignedRoomUses([office,edited,area]);
    expect(result[0]).toMatchObject({tag:'cellular',programmeReviewed:true});
    expect(result[1]).toBe(edited);expect(result[2]).toBe(area);
    expect([office,edited,area]).toEqual(before);
  });
  it('lets the user continue before area suggestions finish and never applies their late crop', async () => {
    await openPdf();
    expect(button('Use this page').disabled).toBe(false);
    expect(button('Adjust plan area').disabled).toBe(false);
    expect(button('Skip area suggestions')).toBeTruthy();
    await click('Use this page');
    await act(async () => finishAreas({ regions: [{ x: 200, y: 200, width: 300, height: 300 }] }));
    expect(container.querySelector('svg[role=application]')!.getAttribute('viewBox')).toBe('0 0 1000 800');
    await click('Back to pages');
    expect(container.querySelector('.chosen-plan-area')!.getAttribute('width')).toBe('1000');
  });

  it('shows the whole sheet for scale even after a suggested floor area is selected', async () => {
    await openPdf();
    await act(async () => finishAreas({ regions: [{ x: 200, y: 200, width: 300, height: 300 }] }));
    await click('Use this page');
    expect(container.querySelector('svg[role=application]')!.getAttribute('viewBox')).toBe('0 0 1000 800');
    const whole = container.querySelector<HTMLInputElement>('.intake-view-choice input')!;
    expect(whole.checked).toBe(true);
    await act(async () => whole.click());
    expect(container.querySelector('svg[role=application]')!.getAttribute('viewBox')).toBe('200 200 300 300');
  });

  it('preserves suggestions across furniture review and wall evidence after accepting rooms', async () => {
    await openPdf(); await detect();
    expect(button('Use these room outlines')).toBeTruthy();
    await click('Furniture'); expect(container.textContent).toContain('Furniture & objects');
    await click('Rooms'); expect(button('Use these room outlines')).toBeTruthy();
    const count = container.querySelectorAll('.suggested-wall').length;
    await click('Use these room outlines');
    expect(count).toBe(4); expect(container.querySelectorAll('.suggested-wall')).toHaveLength(count);
    await click('Access');
    expect(container.querySelector<HTMLSelectElement>('.intake-controls select')!.value).toBe('');
    expect(container.querySelector('[aria-label="Plan readiness"]')!.textContent).toContain('Choose floor access');
  });

  it('provides a clean model view without discarding the reference or geometry', async () => {
    await openPdf(); await detect();
    const toggle = container.querySelector<HTMLInputElement>('.intake-layers input')!;
    await act(async () => toggle.click());
    expect(container.querySelector('.intake-sheet img')).toBeNull();
    expect(container.querySelectorAll('.suggested-room')).toHaveLength(1);
    await act(async () => toggle.click());
    expect(container.querySelector('.intake-sheet img')).not.toBeNull();
  });

  it('bulk assigns only unspecified uses while preserving recognised room programmes', () => {
    const office: ReviewRoom = { id: 'office', name: 'Office', tag: 'open-plan', points, programmeReviewed: true };
    const unknown: ReviewRoom = { id: 'unknown', name: 'Room 2', tag: 'other', points, suggested: true, programmeReviewed: false };
    const toilet: ReviewRoom = { id: 'wc', name: 'WC', tag: 'wc', points, suggested: true, programmeReviewed: false, programmeSuggested: true };
    const result = applyUseToUnspecifiedRooms([office, unknown, toilet], office);
    expect(result[1].tag).toBe('open-plan'); expect(result[1].programmeReviewed).toBe(true);
    expect(result[2]).toBe(toilet); expect(result[2].programmeReviewed).toBe(false);
  });

  it('keeps validation issues across inspector changes and links to the required correction', async () => {
    await openPdf(); await detect(); await click('Use these room outlines');
    await click('Check this plan');
    expect(container.querySelector('.intake-errors')!.textContent).toContain('Choose how people reach this floor');
    await click('Furniture'); await click('Rooms');
    expect(container.querySelector('.intake-errors')!.textContent).toContain('Choose how people reach this floor');
    await click('Show Floor access');
    expect(button('Access').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.intake-errors')!.textContent).toContain('Choose how people reach this floor');
  });

  it('selects the exact furniture footprint referenced by a validation issue', async () => {
    const pdf = await mocks.loadPdf();
    pdf.getLayers.mockResolvedValue([{ id: 'furniture', name: 'Furniture', visible: true, kind: 'furniture' }]);
    pdf.renderFurnitureRegion = pdf.renderPage;
    const originalAnalysis = mocks.analyseDrawing.getMockImplementation()!;
    mocks.analyseDrawing.mockImplementation((task: { kind: string }) => task.kind === 'furniture' ? Promise.resolve({ items: [{ points: [[10, 10], [20, 10], [20, 20], [10, 20]] }], notes: [] }) : originalAnalysis(task));
    await openPdf(); await detect(); await click('Use these room outlines');
    await select(container.querySelector<HTMLSelectElement>('[aria-label="Room use"]')!, 'cellular');
    await click('Access'); await select(container.querySelector<HTMLSelectElement>('.intake-controls select')!, 'ground');
    await click('Check this plan');
    expect(container.querySelector('.intake-errors')!.textContent).toContain('Furniture "Object 1"');
    await click('Show Object 1');
    expect(button('Furniture').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelectorAll('.selected-furniture')).toHaveLength(1);
    expect(container.querySelector('.intake-errors')!.textContent).toContain('Furniture "Object 1"');
  });

  it('gives a suggested door a selectable room connection and visible highlight', async () => {
    const pdf = await mocks.loadPdf();
    pdf.getText.mockResolvedValue([{ text: 'Office', x: 150, y: 150, width: 40, height: 15, source: 'pdf' }, { text: 'WC', x: 350, y: 150, width: 20, height: 15, source: 'pdf' }]);
    const originalAnalysis = mocks.analyseDrawing.getMockImplementation()!;
    mocks.analyseDrawing.mockImplementation((task: { kind: string }) => task.kind === 'vector-plan' ? Promise.resolve({ method: 'vector', rooms: [{ points, areaM2: 16 }, { points: [[300, 100], [500, 100], [500, 300], [300, 300]], areaM2: 16 }],
      walls: [wall, wall, wall, wall], doors: [{ a: [300, 150], b: [300, 230] }], columns: [], notes: [] }) : originalAnalysis(task));
    await openPdf(); await detect(); await click('Use these room outlines'); await click('Access');
    const connection = container.querySelector<HTMLButtonElement>('.connection-list-name')!;
    expect(connection.textContent).toContain('Office ↔ WC');
    await act(async () => connection.click());
    expect(connection.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelectorAll('.selected-opening')).toHaveLength(1);
    const hit = container.querySelector<SVGElement>('.opening-hit-target')!;
    await act(async () => hit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(container.querySelectorAll('.selected-opening')).toHaveLength(1);
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label^="Remove connection:"]')!;
    await act(async () => remove.click());
    expect(container.querySelectorAll('.traced-door')).toHaveLength(0);
  });

  it('hides room creation fields while detection suggestions await acceptance', async () => {
    await openPdf(); await detect();
    expect(container.querySelector('select[aria-label="Programme"]')).toBeNull();
    await click('Draw rooms manually');
    expect(container.querySelector('select[aria-label="Programme"]')).not.toBeNull();
  });
});

describe('review geometry and issue references', () => {
  it('keeps labels inside a concave room and preserves a valid source label point', () => {
    const concave: Point[] = [[0, 0], [100, 0], [100, 20], [20, 20], [20, 100], [0, 100]];
    const average: Point = [40, 40];
    expect(pointInPolygon(average, concave)).toBe(false);
    expect(pointInPolygon(interiorLabelPoint(concave)!, concave)).toBe(true);
    expect(interiorLabelPoint(concave, [10, 80])).toEqual([10, 80]);
    expect(pointInPolygon(interiorLabelPoint(concave, average)!, concave)).toBe(true);
  });

  it('describes doors by shared room boundaries and calibrated width', () => {
    const rooms: ReviewRoom[] = [{ id: 'a', name: 'Corridor', tag: 'corridor', points: [[0, 0], [100, 0], [100, 100], [0, 100]] },
      { id: 'b', name: 'WC', tag: 'wc', points: [[100, 0], [200, 0], [200, 100], [100, 100]] }];
    expect(openingDescription({ id: 'door', kind: 'door', points: [[100, 30], [100, 50]] }, rooms, .04)).toBe('Corridor ↔ WC · 0.80 m');
    expect(openingDescription({ id: 'door', kind: 'door', points: [[50, 30], [50, 50]] }, rooms, .04)).toContain('Check room connection');
  });

  it('matches quoted item names exactly, retaining stable correction targets', () => {
    const issues = makeReviewIssues(['Furniture "Object 2" must fit inside one confirmed room.'], {
      rooms: [], openings: [], access: [], furniture: [{ id: 'f2', name: 'Object 2', points, height_m: .75 }, { id: 'f20', name: 'Object 20', points, height_m: .75 }],
    });
    expect(issues[0].targets).toEqual([{ kind: 'furniture', id: 'f2', label: 'Object 2' }]);
  });
});
