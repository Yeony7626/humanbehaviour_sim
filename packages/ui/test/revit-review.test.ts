// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { NativeReview } from '../src/import/native/NativeReview';
import { validateSnapshot } from '../src/import/native/client';
import { nativeSnapshot } from './native-fixture';

it('offers visible public visit assumptions instead of an office population for a cafe floor',()=>{
  const snapshot=nativeSnapshot(),raw=snapshot.plan as any;
  Object.assign(raw.rooms[0],{tag:'cafe-kitchen',access:'public',sourceUse:{kind:'public-cafe',label:'Public café',evidence:'Native name'}});
  Object.assign(raw.targets[0],{type:'seat',assignment:'shared'});
  const candidate=validateSnapshot(snapshot,{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toContain('Public visit study');expect(html).toContain('Visits per hour per public room');
  expect(html).toContain('scripted customer visits');expect(html).not.toContain('Under the default office scenario');
});

it('opens detected arrivals ready for review rather than requiring manual placement',()=>{
  const snapshot=nativeSnapshot(); const raw=snapshot.plan as any;
  raw.levels[0].kind='typical'; raw.levels[0].elevation_m=6;raw.entrances=[];raw.doors=[];
  raw.vertical_links=[{id:'auto-lift',level:'floor-1',type:'elevator',stops:[{level:'floor-1',point:[1,1]}],elevator:{car_capacity:8},exit:true}];
  raw.native_source={arrivalProvenance:[{id:'auto-lift',type:'elevator',coreRoomId:'source-shaft',landingRoomId:raw.rooms[0].id,point:[1,1],locationEvidence:'Native elevator door and supported lobby floor.',assumptions:['Lift capacity 8 is an editable assumption.']}]};
  const candidate=validateSnapshot({...snapshot,protocol:'behavior-sim-revit/1'},{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toContain('1 arrival detected from your model');
  expect(html).not.toContain('Mark a stair or lift arrival');
});

it('offers distinct lift lobby and non-walkable shaft choices',()=>{
  const snapshot=nativeSnapshot(); const raw=snapshot.plan as any;
  delete raw.rooms[0].tag; raw.rooms[0].sourceUse={kind:'elevator',label:'Lift / elevator',evidence:'Revit room name: Elevator E1'};
  const candidate=validateSnapshot({...snapshot,protocol:'behavior-sim-revit/1'},{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toContain('Lift / elevator lobby');
  expect(html).toContain('Lift / elevator shaft — not walkable');
  expect(html).toContain('Arrival tab');
});
it('shows an upper unit portion as its own context role rather than a lift shaft',()=>{
  const snapshot=nativeSnapshot();const raw=snapshot.plan as any;
  Object.assign(raw.rooms[0],{tag:'other',capacity:0,reviewRole:'upper-unit-volume',sourceUse:{kind:'upper-unit-volume',label:'Entry on L2',evidence:'Native owning level L2'}});
  const candidate=validateSnapshot({...snapshot,protocol:'behavior-sim-revit/1'},{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toMatch(/option value="upper-unit-volume" selected=""/);
  expect(html).toContain('creates no separate household');
});

it('shows a native chute as a service marker without creating another room', () => {
  const snapshot=nativeSnapshot(); const raw=snapshot.plan as any;
  raw.native_source={serviceFixtures:[{id:'chute',name:'Trash chute',point:[2,3],evidence:'Native Revit equipment'}, {id:'bad',name:'Invalid',point:[null,3]}]};
  const candidate=validateSnapshot({...snapshot,protocol:'behavior-sim-revit/1'},{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toContain('Trash chute · service fixture');
  expect(html).toContain('cx="2" cy="-3"');
  expect(html).not.toContain('Invalid · service fixture');
  expect(candidate.draft.rooms).toHaveLength(raw.rooms.length);
});

it('prefills a known office use while asking only for its missing layout', () => {
  const snapshot=nativeSnapshot(); const raw=snapshot.plan as any;
  delete raw.rooms[0].tag;
  raw.rooms[0].sourceUse={kind:'office',label:'Office',evidence:'Revit room name: Office'};
  const candidate=validateSnapshot({...snapshot,protocol:'behavior-sim-revit/1'},{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toContain('Office — choose layout');
  expect(html).toContain('Choose the office layout for Office');
});

it('defaults an unpartitioned unit to open plan without asking for bedroom input', () => {
  const snapshot=nativeSnapshot(); const raw=snapshot.plan as any;
  raw.rooms[0].tag='unit'; raw.rooms[0].sourceUse={kind:'unit',label:'Residential unit',evidence:'Revit room name: Live/Work Unit',needsBedrooms:true};
  const candidate=validateSnapshot({...snapshot,protocol:'behavior-sim-revit/1'},{documentId:'doc-1',levelId:'floor-1'});
  const html=renderToStaticMarkup(createElement(NativeReview,{candidate,busy:false,onOpen(){}}));
  expect(html).toContain('Open plan · 0 bedrooms');
  expect(html).not.toContain('Confirm the bedroom count');
  expect(html).not.toMatch(/aria-label="Bedrooms for Office"[^>]*required/);
  expect(candidate.draft.rooms[0].unit).toEqual({bedrooms:0});
});

it('identifies Revit geometry throughout the room review', () => {
  const candidate = validateSnapshot({ ...nativeSnapshot(), protocol: 'behavior-sim-revit/1' }, { documentId: 'doc-1', levelId: 'floor-1' });
  const html = renderToStaticMarkup(createElement(NativeReview, { candidate, busy: false, onOpen() {} }));
  expect(html).toContain('from Revit');
  expect(html).not.toContain('Rhino');
});
