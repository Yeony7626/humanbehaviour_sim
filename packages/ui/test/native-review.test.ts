import { describe, expect, it } from 'vitest';
import { readNativeDraft, prepareNativeReview, setArrival, applyDraftEdit, checkDoorEdit, editNativeRoom } from '../src/import/native/review';
import { buildGrid, cellOf } from '@behavior-sim/sim-core';
import { nativeRawPlan } from './native-fixture';

const upper = () => {
  const raw = nativeRawPlan() as any;
  raw.levels[0] = { id: 'floor-1', name: 'Level 3', elevation_m: 9, kind: 'typical', grade: false };
  raw.entrances = []; raw.doors = []; raw.targets = []; raw.rooms[0].tag = 'other'; raw.rooms[0].capacity = 0;
  return raw;
};
describe('native review draft', () => {
  it('retains an upper unit volume without a household or required corridor door',()=>{
    const raw=nativeRawPlan();raw.rooms.push({id:'upper204',level:'floor-1',polygon:[[12,0],[16,0],[16,5],[12,5]],label:'204 upper portion',tag:'other',capacity:0,reviewRole:'upper-unit-volume',sourceUse:{kind:'upper-unit-volume',label:'Entry on L2',evidence:'Owning level L2'}} as any);
    const draft=readNativeDraft(raw,'floor-1'),ready=prepareNativeReview(draft,'context test');
    expect(ready.issues).toEqual([]);
    expect(ready.opened!.plan.rooms.find(room=>room.id==='upper204')).toMatchObject({tag:'other',capacity:0});
  });
  it('asks for exterior-door evidence on a ground floor rather than an upper-floor arrival',()=>{
    const raw=nativeRawPlan();raw.entrances=[];raw.doors=[];
    const review=prepareNativeReview(readNativeDraft(raw,'floor-1'),'ground test');
    expect(review.issues.join(' ')).toMatch(/outdoor entrance/);
    expect(review.issues.join(' ')).not.toMatch(/upper.floor/);
  });
  it('requires moving an existing arrival when its room becomes a shaft',()=>{
    const draft=setArrival(readNativeDraft(upper(),'floor-1'),{point:[1,1],kind:'elevator',width:1.2,rise:3.3,capacity:8});
    const shaft=applyDraftEdit(draft,next=>editNativeRoom(next,next.rooms[0].id,{reviewRole:'elevator-shaft'}));
    expect(prepareNativeReview(shaft,'lift test').issues.join(' ')).toMatch(/Move the arrival out of the lift shaft/);
    const corrupt=structuredClone(shaft); corrupt.obstacles=corrupt.obstacles.filter(o=>!o.id.startsWith('web-review-lift-shaft-'));
    expect(()=>readNativeDraft(corrupt,'floor-1')).toThrow(/blocking footprint/);
  });
  it('blocks a reviewed lift shaft, prevents shaft arrival, and reversibly restores a lobby',()=>{
    const raw=upper(); raw.rooms[0].tag='open-plan'; raw.rooms[0].capacity=2;
    raw.rooms.push({id:'lift',level:'floor-1',polygon:[[10,0],[13,0],[13,6],[10,6]],sourceUse:{kind:'elevator',label:'Lift',evidence:'Revit room name: Elevator'}});
    raw.doors=[{id:'lift-door',level:'floor-1',segment:[[10,2],[10,3]],rooms:[raw.rooms[0].id,'lift'],kind:'door'}];
    const draft=readNativeDraft(raw,'floor-1');
    const shaft=applyDraftEdit(draft,next=>editNativeRoom(next,'lift',{reviewRole:'elevator-shaft'}));
    expect(shaft.rooms[1]).toMatchObject({tag:'other',capacity:0,reviewRole:'elevator-shaft'});
    expect(shaft.obstacles).toHaveLength(draft.obstacles.length+1);
    expect(()=>setArrival(shaft,{point:[11,2],kind:'elevator',width:1.2,rise:3.3,capacity:8})).toThrow(/clear/);
    const withArrival=setArrival(shaft,{point:[1,1],kind:'stair',width:1.2,rise:3.3,capacity:8});
    const ready=prepareNativeReview(withArrival,'lift test'); expect(ready.issues).toEqual([]);
    const grid=buildGrid(ready.opened!.plan,'floor-1',.25);
    expect(cellOf(grid,[11,2])).toBe(-1);
    const lobby=applyDraftEdit(shaft,next=>editNativeRoom(next,'lift',{tag:'elevator-lobby',reviewRole:undefined}));
    expect(lobby.obstacles).toEqual(draft.obstacles);
    expect(()=>setArrival(lobby,{point:[11,2],kind:'elevator',width:1.2,rise:3.3,capacity:8})).not.toThrow();
    expect(draft.rooms[1].tag).toBeUndefined();
  });
  it('stages an incomplete upper floor without inventing access or an occupied room', () => {
    const draft = readNativeDraft(upper(), 'floor-1');
    expect(draft.vertical_links).toEqual([]); expect(draft.entrances).toEqual([]);
    const review = prepareNativeReview(draft, 'Rhino');
    expect(review.opened).toBeNull(); expect(review.issues.join(' ')).toMatch(/arrival/i);
    expect(draft.levels[0].kind).toBe('typical');
  });
  it('rejects unsupported or invalid outlines instead of synthesizing rooms', () => {
    const raw = upper(); raw.rooms[0].polygon = [[0,0],[5,5],[0,5],[5,0]];
    expect(() => readNativeDraft(raw, 'floor-1')).toThrow(/outline/i);
    raw.rooms = []; expect(() => readNativeDraft(raw, 'floor-1')).toThrow(/room/i);
  });
  it('requires meaningful occupancy and a reachable destination after explicit upper-floor access', () => {
    let draft = readNativeDraft(upper(), 'floor-1');
    draft = setArrival(draft, { point: [1, 1], kind: 'stair', width: 1.2, rise: 3.3, capacity: 8 });
    expect(prepareNativeReview(draft, 'Rhino').issues.join(' ')).toMatch(/occupied|office|unit/i);
    draft = applyDraftEdit(draft, next => { Object.assign(next.rooms[0], { tag: 'open-plan', capacity: 3, density_m2_per_person: 10 }); });
    const review = prepareNativeReview(draft, 'Rhino');
    expect(review.issues).toEqual([]); expect(review.population).toBeGreaterThan(0);
    expect(review.opened?.plan.entrances[0].kind).toBe('stair');
    expect(review.opened?.plan.levels[0].kind).toBe('typical');
    expect(review.opened?.plan.targets.length).toBeGreaterThan(0);
    expect(review.opened?.plan.targets.every(target => target.id.startsWith('native-estimated-'))).toBe(true);
    expect(draft.entrances).toEqual([]);
  });
  it('rejects an invalid edit and leaves the accepted draft unchanged', () => {
    const draft = readNativeDraft(nativeRawPlan(), 'floor-1'), before = JSON.stringify(draft);
    expect(() => applyDraftEdit(draft, next => { next.doors[0].segment = [[1,1],[1,1]]; })).toThrow(/width|length/i);
    expect(JSON.stringify(draft)).toBe(before);
    expect(() => setArrival(readNativeDraft(upper(), 'floor-1'), { point: [90,90], kind: 'stair', width: 1.2, rise: 3.3, capacity: 8 })).toThrow(/inside/i);
  });
  it('blocks occupied rooms disconnected from arrival, without requiring empty rooms to be occupied', () => {
    const raw = upper(); raw.rooms.push({ ...raw.rooms[0], id: 'office-2', label: 'Office 2', polygon: [[10,0],[15,0],[15,6],[10,6]], tag: 'open-plan', capacity: 2, density_m2_per_person: 10 });
    let draft = setArrival(readNativeDraft(raw, 'floor-1'), { point: [1,1], kind: 'elevator', width: 1.2, rise: 3.3, capacity: 8 });
    expect(prepareNativeReview(draft, 'Rhino').issues.join(' ')).toMatch(/reach/i);
    draft = applyDraftEdit(draft, next => next.doors.push({ id: 'review-door', level: 'floor-1', segment: [[10,2],[10,3]], rooms: ['room-native-guid', 'office-2'], kind: 'door' }));
    expect(prepareNativeReview(draft, 'Rhino').issues).toEqual([]);
  });
  it('rejects graph-only door edits across a wall gap and accepts the actual shared edge', () => {
    const raw = upper(); raw.rooms.push({ ...raw.rooms[0], id: 'room-2', polygon: [[10,0],[15,0],[15,6],[10,6]] });
    const draft = readNativeDraft(raw, 'floor-1');
    expect(() => checkDoorEdit(draft, { id: 'door-new', level: 'floor-1', segment: [[9.8,2],[9.8,3]], rooms: ['room-native-guid', 'room-2'] })).toThrow(/boundary/);
    expect(() => checkDoorEdit(draft, { id: 'door-new', level: 'floor-1', segment: [[10,2],[10,3]], rooms: ['room-native-guid', 'room-2'] })).not.toThrow();
  });
});
