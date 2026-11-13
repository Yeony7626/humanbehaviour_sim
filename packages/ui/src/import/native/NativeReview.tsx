import {NativeDiagnostics} from './NativeDiagnostics';
import { NativeReadingReport } from './NativeReadingReport';
import { readingDrawList } from './readingReport';
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { PROGRAMME_TAGS, TAG_DEFAULTS, pointInPolygon, polygonEdges, polygonArea, type ProgrammeTag, type Pt, type Seg } from '@behavior-sim/sim-core';
import type { OpenedPlan } from '../OpenPlan';
import { interiorLabelPoint } from '../pdf/importReview';
import { nativeApplication, type NativeCandidate } from './client';
import { applyDraftEdit, boundaryRooms, checkDoorEdit, editNativeRoom, nativeArrivalSources, nativeServiceFixtures, nativeFurnitureSources, nativeWalkingSurfaces, prepareNativeReview, setArrival, type ArrivalEdit, type NativeDoor, type NativeDraft, type NativeRoom } from './review';
import { proposeNativeDoor,type DoorProposal } from './doorPlacement';
import { BuildingUsesPanel } from './BuildingUsesPanel';
import {isPublicStudyRoom,publicStudyDefaults,type PublicStudySettings} from './publicStudy';
import { AiReadPanel } from '../ai/AiReadPanel';
import type { AiReadRequest } from '../ai/request';

type Selection = { kind: 'room' | 'door' | 'arrival'; id: string };
type Mode = 'select' | 'door' | 'door-endpoints' | 'arrival';
const roomName = (room: NativeRoom) => room.label || room.id;
const round = (number: number) => Math.round(number * 1000) / 1000;
const blankDoor = (draft: NativeDraft): NativeDoor => ({ id: `web-door-${draft.doors.length + 1}`, level: draft.levels[0].id,
  kind: 'door', segment: [[0, 0], [0, 0]], rooms: ['', ''] });
const doorName=(door:NativeDoor,index:number,draft:NativeDraft)=>(door.label || `${door.kind==='opening'?'Opening':'Door'} ${index+1}`)+(door.rooms ? ' · '+door.rooms.map(id=>draft.rooms.find(room=>room.id===id)?.label ?? id).join(' ↔ ') : '');

function PlanDrawing({ draft, selection, onSelect, mode, onPoint, pending, arrival }: {
  draft: NativeDraft; selection: Selection | null; onSelect: (selection: Selection) => void; mode: Mode;
  onPoint: (point: Pt) => void; pending: Pt[]; arrival: ArrivalEdit;
}) {
  const svg = useRef<SVGSVGElement>(null), [size, setSize] = useState({ width: 800, height: 550 }), [zoom, setZoom] = useState(1);
  useEffect(() => {
    if (!svg.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width && entry.contentRect.height) setSize(entry.contentRect); });
    observer.observe(svg.current); return () => observer.disconnect();
  }, []);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const room of draft.rooms) for (const [x, y] of room.polygon) { minX = Math.min(minX, x); minY = Math.min(minY, -y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, -y); }
  const width = Math.max(1, maxX - minX), height = Math.max(1, maxY - minY), margin = Math.max(width, height) * .06;
  const selectedRoom = selection?.kind === 'room' ? draft.rooms.find(room => room.id === selection.id) : null;
  const selectedDoor = selection?.kind === 'door' ? draft.doors.find(door => door.id === selection.id) : null;
  const markerLevel = selectedRoom?.level ?? selectedDoor?.level ?? (selection?.kind === 'arrival' ? draft.vertical_links.find(link => link.id === selection.id)?.stops[0].level : undefined) ?? draft.levels[0].id;
  const dropped = readingDrawList(draft, markerLevel);
  const selectedArrival=selection?.kind==='arrival' ? draft.vertical_links.find(link=>link.id===selection.id)?.stops[0].point : null;
  const lastCenter=useRef<Pt>([(minX+maxX)/2,-(minY+maxY)/2]);
  const selectedCenter: Pt | null = selectedRoom ? interiorLabelPoint(selectedRoom.polygon) ?? [(minX + maxX) / 2, -(minY + maxY) / 2]
    : selectedDoor ? [(selectedDoor.segment[0][0] + selectedDoor.segment[1][0]) / 2, (selectedDoor.segment[0][1] + selectedDoor.segment[1][1]) / 2]
      : selectedArrival ?? null;
  if(selectedCenter)lastCenter.current=selectedCenter;
  const center=lastCenter.current;
  const vw = (width + margin * 2) / zoom, vh = (height + margin * 2) / zoom;
  const origin: Pt = zoom === 1 ? [minX - margin, minY - margin] : [center[0] - vw / 2, -center[1] - vh / 2];
  const scale = Math.min(size.width / vw, size.height / vh), fontSize = 12 / scale;
  const outline = (points: Pt[]) => points.map(([x, y]) => `${x},${-y}`).join(' ');
  const click = (event: MouseEvent<SVGSVGElement>) => {
    if (mode === 'select' || !svg.current) return;
    const matrix = svg.current.getScreenCTM(); if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    let world: Pt = [point.x, -point.y];
    if (mode === 'door-endpoints') {
      let closest = 12 / scale;
      for (const room of draft.rooms) for (const [a, b] of polygonEdges(room.polygon)) {
        const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
        const t = length ? Math.max(0, Math.min(1, ((world[0] - a[0]) * dx + (world[1] - a[1]) * dy) / length)) : 0;
        const snapped: Pt = [a[0] + t * dx, a[1] + t * dy], distance = Math.hypot(world[0] - snapped[0], world[1] - snapped[1]);
        if (distance < closest) { closest = distance; world = snapped; }
      }
    }
    onPoint([round(world[0]), round(world[1])]);
  };
  const choose = (event: MouseEvent, selected: Selection) => { if (mode === 'select') { event.stopPropagation(); onSelect(selected); } };
  return <>
    <div className="native-plan-tools"><span>{mode === 'door' ? 'Click the wall once to preview the opening.' : mode==='door-endpoints' ? pending.length ? 'Click the other end of the opening.' : 'Click both ends of the opening; nearby edges snap.' : mode === 'arrival' ? 'Click inside the room where people arrive.' : 'Select a room or opening on the plan.'}</span><div role="group" aria-label="Plan zoom"><button onClick={() => setZoom(value => Math.max(1, value / 1.7))} disabled={zoom === 1} aria-label="Zoom out">−</button><button onClick={() => setZoom(value => Math.min(8, value * 1.7))} disabled={zoom >= 8} aria-label="Zoom in">+</button><button onClick={() => setZoom(1)}>Fit</button></div></div>
    <svg ref={svg} className={`native-plan native-plan-${mode}`} role="img" aria-label="Synced floor preview: select rooms, furniture and door openings" viewBox={`${origin[0]} ${origin[1]} ${vw} ${vh}`} onClick={click}>
      {draft.rooms.map(room => <polygon key={room.id} points={outline(room.polygon)} className={`native-room ${selection?.id === room.id ? 'native-selected' : ''}`} onClick={event => choose(event, { kind: 'room', id: room.id })}><title>{`${roomName(room)} · ${room.tag ?? 'Unassigned'}`}</title></polygon>)}
      {draft.obstacles.map(item => item.polygon ? <polygon key={item.id} points={outline(item.polygon)} className="native-object" pointerEvents={item.id.startsWith('web-review-lift-shaft-') ? 'none' : undefined}><title>{item.name || item.id}</title></polygon> : item.segment ? <line key={item.id} x1={item.segment[0][0]} y1={-item.segment[0][1]} x2={item.segment[1][0]} y2={-item.segment[1][1]} className="native-object" /> : null)}
      {draft.doors.map((door, i) => <g key={door.id} onClick={event => choose(event, { kind: 'door', id: door.id })}><line x1={door.segment[0][0]} y1={-door.segment[0][1]} x2={door.segment[1][0]} y2={-door.segment[1][1]} className={`native-door ${selection?.id === door.id ? 'native-selected' : ''}`} /><line x1={door.segment[0][0]} y1={-door.segment[0][1]} x2={door.segment[1][0]} y2={-door.segment[1][1]} className="native-door-hit"><title>{`${door.kind === 'opening' ? 'Opening' : 'Door'} ${i + 1} · select to review connection`}</title></line></g>)}
      {draft.rooms.map((room, i) => {
        const point = interiorLabelPoint(room.polygon); if (!point) return null;
        const nearArrival = draft.vertical_links.some(link => link.stops.some(stop => Math.hypot(stop.point[0] - point[0], stop.point[1] - point[1]) < 32 / scale));
        const shifted: Pt = [point[0], point[1] + 24 / scale], labelPoint = nearArrival && pointInPolygon(shifted, room.polygon) ? shifted : point;
        return <text key={room.id} x={labelPoint[0]} y={-labelPoint[1]} textAnchor="middle" dominantBaseline="middle" fontSize={fontSize}>{roomName(room).split('::').at(-1)?.slice(0,25)}</text>;
      })}
      {nativeServiceFixtures(draft).map(item => <g key={item.id} aria-label={`${item.name} · service fixture`}><title>{`${item.name} · service fixture. ${item.evidence}`}</title><circle cx={item.point[0]} cy={-item.point[1]} r={4 / scale} className="native-object" vectorEffect="non-scaling-stroke" /><text x={item.point[0] + 7 / scale} y={-item.point[1] - 8 / scale} fontSize={fontSize}>{item.name}</text></g>)}
      {nativeFurnitureSources(draft).map(item=><g key={'furniture-proof-'+item.id}><title>{item.name+' · Native solid footprint. '+item.evidence}</title>{item.sourceAnchor&&<circle cx={item.sourceAnchor[0]} cy={-item.sourceAnchor[1]} r={2/scale} fill="currentColor"/>}{item.approachPoint&&<><line x1={item.sourceAnchor?.[0]??item.approachPoint[0]} y1={-(item.sourceAnchor?.[1]??item.approachPoint[1])} x2={item.approachPoint[0]} y2={-item.approachPoint[1]} stroke="currentColor" strokeWidth={1/scale} strokeDasharray={(3/scale)+' '+(3/scale)}/><circle cx={item.approachPoint[0]} cy={-item.approachPoint[1]} r={4/scale} fill="none" stroke="currentColor" strokeWidth={1/scale}><title>Inferred clear approach target; review required. Not a measured seated pose or service queue.</title></circle></>}</g>)}
      {draft.vertical_links.flatMap(link => link.stops.map((stop, i) => <g key={`${link.id}-${i}`} onClick={event => choose(event, { kind: 'arrival', id: link.id })}><circle cx={stop.point[0]} cy={-stop.point[1]} r={9 / scale} className="native-arrival-mark"><title>{link.type === 'stair' ? 'Stair arrival' : (link.type as string)==='ramp' ? 'Verified ramp connector' : 'Lift arrival'}</title></circle><text className="native-arrival-letter" x={stop.point[0]} y={-stop.point[1]} fontSize={10 / scale} textAnchor="middle" dominantBaseline="middle">{link.type === 'stair' ? 'S' : (link.type as string)==='ramp' ? 'R' : 'L'}</text></g>))}
      {mode === 'arrival' && <circle cx={arrival.point[0]} cy={-arrival.point[1]} r={8 / scale} className="native-pending-mark" />}
      {pending.map((point, i) => <circle key={i} cx={point[0]} cy={-point[1]} r={5 / scale} className="native-pending-mark" />)}
      {dropped.filter(item => item.point).map(item => <g key={`dropped-${item.nativeId}`} pointerEvents="none" aria-label={`Dropped: ${item.name}`}>
        <title>{`${item.name} · Dropped · ${item.reason}`}</title>
        <circle cx={item.point![0]} cy={-item.point![1]} r={7 / scale} fill="none" stroke={item.style.stroke} strokeWidth={2 / scale} />
        <text x={item.point![0] + 10 / scale} y={-item.point![1]} fontSize={fontSize} style={{ fill: item.style.color }}>{`Dropped: ${item.name}`}</text>
      </g>)}
    </svg>
    {dropped.length > 0 && <p className="native-field-note">Dropped items on {draft.levels.find(level => level.id === markerLevel)?.name ?? markerLevel}: {dropped.filter(item => item.point).length} marked in red. {dropped.filter(item => !item.point).length > 0 && 'Items without a source position are listed under “What was read”.'}</p>}
  </>;
}

function RoomEditor({ room, onApply, onDirty, application }: { room: NativeRoom; onApply: (change: Partial<NativeRoom>) => void; onDirty: () => void; application: string }) {
  type ReviewUse = ProgrammeTag | 'source-unresolved' | 'elevator-shaft' | 'upper-unit-volume';
  const [name, setName] = useState(roomName(room)), [tag, setTag] = useState<ReviewUse>(room.reviewRole ?? room.tag ?? (room.sourceUse && ['office','elevator'].includes(room.sourceUse.kind) ? 'source-unresolved' : 'other'));
  const defaults = TAG_DEFAULTS[tag === 'source-unresolved' || tag === 'elevator-shaft' || tag === 'upper-unit-volume' ? 'other' : tag];
  const [capacity, setCapacity] = useState(String(room.capacity ?? Math.floor(polygonArea(room.polygon) / defaults.density)));
  const [density, setDensity] = useState(String(room.density_m2_per_person ?? defaults.density)), [bedrooms, setBedrooms] = useState(room.unit ? String(room.unit.bedrooms) : '0');
  const office = tag === 'open-plan' || tag === 'cellular';
  const submit = (event: FormEvent) => { event.preventDefault(); if (tag === 'source-unresolved') return; onApply({ label: name.trim(), tag: tag === 'elevator-shaft' || tag === 'upper-unit-volume' ? 'other' : tag, reviewRole: tag === 'elevator-shaft' || tag === 'upper-unit-volume' ? tag : undefined, capacity: tag === 'elevator-shaft' || tag === 'upper-unit-volume' ? 0 : Number(capacity),
    ...(office ? { density_m2_per_person: Number(density) } : {}), ...(tag === 'unit' ? { unit: { bedrooms: Number(bedrooms) } } : {}) }); };
  return <form className="native-editor" onSubmit={submit} onChange={onDirty}>
    <label>Room name<input aria-label={`Name for ${roomName(room)}`} value={name} maxLength={150} required onChange={event => setName(event.target.value)} /></label>
    <div className="native-field-pair"><label>Use<select aria-label={`Use for ${roomName(room)}`} value={tag} onChange={event => { const value = event.target.value as ReviewUse; setTag(value); setDensity(String(room.density_m2_per_person ?? TAG_DEFAULTS[value === 'source-unresolved' || value === 'elevator-shaft' || value === 'upper-unit-volume' ? 'other' : value].density)); }}>{room.sourceUse && ['office','elevator'].includes(room.sourceUse.kind) && <option value="source-unresolved">{room.sourceUse.kind === 'office' ? 'Office — choose layout' : 'Lift / elevator — confirm role'}</option>}<option value="elevator-shaft">Lift / elevator shaft — not walkable</option><option value="upper-unit-volume">Upper part of unit - entry on another level</option>{PROGRAMME_TAGS.map(value => <option key={value} value={value}>{value === 'other' ? 'Unassigned / no activities' : value === 'elevator-lobby' ? 'Lift / elevator lobby' : value.replaceAll('-', ' ')}</option>)}</select></label>{tag === 'unit' ? <label>Detected unit layout<output>{Number(bedrooms)===0 ? 'Open plan · 0 bedrooms' : `${bedrooms} bedrooms`}</output></label> : <label>Destination capacity<input aria-label={`Capacity for ${roomName(room)}`} type="number" min={0} max={100000} step={1} required disabled={tag === 'elevator-shaft' || tag === 'upper-unit-volume'} value={tag === 'elevator-shaft' || tag === 'upper-unit-volume' ? '0' : capacity} onChange={event=>setCapacity(event.target.value)} /></label>}</div>
    {room.sourceUse && <p className="native-field-note" title={room.sourceUse.evidence}>Suggested use: {room.sourceUse.label}. You can correct this use.</p>}
    {(room.sourceUse?.kind === 'elevator' || tag === 'elevator-shaft' || tag === 'elevator-lobby') && <p className="native-field-note">Choose lobby for the space where people wait, or shaft for the non-walkable lift enclosure. Use the Arrival tab to place a lift arrival in the lobby.</p>}
    {tag==='unit' && <details className="native-diagnostics"><summary>Correct detected layout</summary><label>Bedrooms<input aria-label={`Bedrooms for ${roomName(room)}`} type="number" min={0} max={100000} step={1} value={bedrooms} onChange={event=>setBedrooms(event.target.value)} /></label></details>}
    {tag==='upper-unit-volume' && <p className="native-field-note">This is part of a unit entered on another level. It remains visible as context and creates no separate household or entry requirement on this floor.</p>}
    {office && <label>Office area per person (m²)<input aria-label={`Area per person for ${roomName(room)}`} type="number" min={.1} step={.1} required value={density} onChange={event => setDensity(event.target.value)} /></label>}
    <p className="native-field-note">{polygonArea(room.polygon).toFixed(1)} m² from {application}. {office ? 'Office population uses area per person and scenario settings. Destination capacity supplies estimated desk places.' : 'Room use controls activities. Destination capacity is not a measured headcount.'}</p>
    <button type="submit" disabled={tag === 'source-unresolved'}>Apply room</button>
  </form>;
}

export function NativeReview({ candidate, busy, onOpen, aiSend, captureVersion }: { candidate: NativeCandidate; busy: boolean; onOpen: (opened: OpenedPlan) => void; aiSend?: (request: AiReadRequest) => Promise<string>; captureVersion?: number }) {
  const application = nativeApplication(candidate.snapshot.protocol);
  const [draft, setDraft] = useState(candidate.draft), [selection, setSelection] = useState<Selection | null>({ kind: 'room', id: candidate.draft.rooms[0].id });
  const publicFloor=(draft.levels[0].kind==='ground'||draft.levels[0].grade)&&draft.rooms.some(isPublicStudyRoom)&&!draft.rooms.some(r=>r.tag==='unit'||r.tag==='open-plan'||r.tag==='cellular');
  const [visitStudy,setVisitStudy]=useState(!!publicFloor),[visitSettings,setVisitSettings]=useState<PublicStudySettings>({...publicStudyDefaults,cafeStaff:3,shopStaff:1,venueRoomIds:candidate.draft.rooms.filter(isPublicStudyRoom).map(r=>r.id),includeOutdoorDining:true});
  const [tab, setTab] = useState<'rooms' | 'doors' | 'arrival'>('rooms'), [mode, setMode] = useState<Mode>('select');
  const [doorForm, setDoorForm] = useState<NativeDoor | null>(null), [pending, setPending] = useState<Pt[]>([]);
  const [doorProposal,setDoorProposal]=useState<DoorProposal|null>(null),[doorWidth,setDoorWidth]=useState('0.9');
  const newDoor=!!doorForm&&!draft.doors.some(door=>door.id===doorForm.id);
  let sharedEndpointsReady=false;
  if(newDoor&&doorForm&&!doorProposal) {try{checkDoorEdit(draft,doorForm);sharedEndpointsReady=true;}catch{/* A wall-gap placement needs its preview first. */}}
  const [checked, setChecked] = useState(false), [dirty, setDirty] = useState(false), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const initialLink=draft.vertical_links[0];
  const initialPoint = initialLink?.stops[0].point ?? interiorLabelPoint(draft.rooms[0].polygon) ?? draft.rooms[0].polygon[0];
  const [arrival, setArrivalForm] = useState<ArrivalEdit>({ id:initialLink?.id, point: initialPoint, kind: initialLink?.type === 'elevator' ? 'elevator' : 'stair', width: initialLink?.stair?.width_m ?? 1.2, rise: initialLink?.stair?.rise_m ?? draft.levels[0].floor_to_floor_m ?? 3.3, capacity: initialLink?.elevator?.car_capacity ?? 8 });
  const [arrivalPlaced, setArrivalPlaced] = useState(!!initialLink);
  const furnitureSources=nativeFurnitureSources(draft);
  const furnitureFamilies=[...new Set(furnitureSources.map(f=>f.family))].sort().map(family=>({family,count:furnitureSources.filter(f=>f.family===family).length}));
  const arrivalSources=nativeArrivalSources(draft);
  const detected=arrivalSources.filter(source=>draft.vertical_links.some(link=>link.id===source.id) || draft.entrances.some(entry=>entry.id===source.id));
  const selectedArrivalSource=arrivalSources.find(source=>source.id===arrival.id && source.type===arrival.kind);
  const arrivalName=(id:string,index:number) => {
    const source=arrivalSources.find(item=>item.id===id),link=draft.vertical_links.find(item=>item.id===id)!;
    const core=draft.rooms.find(room=>room.id===source?.coreRoomId),landing=draft.rooms.find(room=>room.id===source?.landingRoomId);
    return core ? roomName(core)+(landing && landing.id!==core.id ? ` → ${roomName(landing)}` : ' · landing') : `${link.type==='stair'?'Stair':'Lift'} ${index+1}`;
  };
  const sourceWarnings = candidate.snapshot.diagnostics.map(item => item.message);
  const ready = useMemo(() => prepareNativeReview(draft, `${candidate.snapshot.document.name} · ${application}`, sourceWarnings,visitStudy&&publicFloor?visitSettings:undefined), [draft,visitStudy,visitSettings]);
  const upper = draft.levels[0].kind !== 'ground' && !draft.levels[0].grade;
  const selectedRoom = draft.rooms.find(room => selection?.kind === 'room' && room.id === selection.id) ?? draft.rooms[0];
  const invalidate = () => { setChecked(false); setDirty(true); setError(''); };
  const commit = (edit: (next: NativeDraft) => void) => {
    try { setDraft(applyDraftEdit(draft, edit)); setDoorProposal(null); setChecked(false); setDirty(false); setError(''); setMode('select'); setPending([]); setRevision(value => value + 1); return true; }
    catch (failure) { setError((failure as Error).message); setChecked(false); return false; }
  };
  const select = (next: Selection) => {
    setDoorProposal(null);
    setSelection(next); setMode('select'); setPending([]); setDirty(false); setError('');
    if (next.kind === 'room') setTab('rooms');
    if (next.kind === 'door') {
      setTab('doors'); const door = draft.doors.find(item => item.id === next.id)!;
      const inferred = candidate.opened?.plan.doors.find(item => item.id === next.id)?.rooms ?? boundaryRooms(draft, door.segment, door.level);
      setDoorForm({ ...structuredClone(door), rooms: door.rooms ?? [inferred[0] ?? '', inferred[1] ?? ''] });
    }
    if (next.kind === 'arrival') {
      setTab('arrival'); const link = draft.vertical_links.find(item => item.id === next.id)!;
      setArrivalForm({ id: link.id, point: link.stops[0].point, kind: link.type === 'elevator' ? 'elevator' : 'stair', width: link.stair?.width_m ?? 1.2, rise: link.stair?.rise_m ?? 3.3, capacity: link.elevator?.car_capacity ?? 8 });
      setArrivalPlaced(true);
    }
  };
  const chooseTab = (next: typeof tab) => { setDoorProposal(null); setTab(next); setMode('select'); setPending([]); if (next === 'doors' && draft.doors[0] && !doorForm) select({ kind: 'door', id: draft.doors[0].id }); };
  const addArrival = () => { setArrivalForm({...arrival,id:undefined}); setArrivalPlaced(false); setSelection(null); setMode('arrival'); invalidate(); };
  const removeArrival = () => {
    if (!arrival.id) return;
    if (commit(next=>{ next.vertical_links=next.vertical_links.filter(link=>link.id!==arrival.id); next.entrances=next.entrances.filter(entry=>entry.vertical_link!==arrival.id); })) {
      setArrivalForm({...arrival,id:undefined}); setArrivalPlaced(false); setSelection(null);
    }
  };
  const addDoor = () => {
    const next = {...blankDoor(draft),level:selectedRoom.level}; let count = draft.doors.length + 1;
    while (draft.doors.some(item => item.id === next.id)) next.id = `web-door-${++count}`;
    setDoorForm(next); setDoorProposal(null); setDoorWidth('0.9'); setSelection({ kind: 'door', id: next.id }); setTab('doors'); setMode('select'); setPending([]); invalidate();
  };
  const placePoint = (point: Pt) => {
    invalidate();
    if (mode === 'arrival') { setArrivalForm(value => ({ ...value, point })); setArrivalPlaced(true); setMode('select'); return; }
    if (mode === 'door' && doorForm) {
      setDoorProposal(null);
      try {const proposal=proposeNativeDoor(draft,doorForm,point,Number(doorWidth));setDoorProposal(proposal);setDoorForm(proposal.door);setSelection({kind:'door',id:proposal.door.id});setMode('select');setError('');}
      catch(failure){setDoorForm({...doorForm,segment:[[0,0],[0,0]]});setError((failure as Error).message);}
      return;
    }
    if (mode === 'door-endpoints' && doorForm) {
      const points = [...pending, point]; setPending(points);
      if (points.length === 2) {
        const segment = points as Seg, pair = boundaryRooms(draft, segment, doorForm.level);
        setDoorForm({ ...doorForm, segment, ...(pair.length === 2 ? { rooms: pair as [string, string] } : {}) });
        setMode('select');
      }
    }
  };
  const applyDoor = (event: FormEvent) => {
    event.preventDefault(); if (!doorForm) return;
    try {
      const next = { ...doorForm, width_m: Math.hypot(doorForm.segment[1][0] - doorForm.segment[0][0], doorForm.segment[1][1] - doorForm.segment[0][1]) };
      checkDoorEdit(doorProposal?.draft ?? draft, next);
      if (commit(value => { if(doorProposal)value.rooms=structuredClone(doorProposal.draft.rooms); value.doors = [...value.doors.filter(item => item.id !== next.id), next]; })) {setDoorForm(next);setSelection({kind:'door',id:next.id});}
    } catch (failure) { setError((failure as Error).message); setChecked(false); }
  };
  const applyArrival = (event: FormEvent) => {
    event.preventDefault();
    if (!arrivalPlaced) return;
    try { setDraft(setArrival(draft, arrival)); setChecked(false); setDirty(false); setError(''); setMode('select'); setSelection({ kind: 'arrival', id: arrival.id ?? 'web-review-arrival' }); }
    catch (failure) { setError((failure as Error).message); setChecked(false); }
  };
  return <section className="native-review" aria-label="Review synced floor">
    <div className="native-drawing"><div className="native-drawing-heading"><h2>{draft.levels.length>1 ? 'Whole ground floor' : draft.levels[0].name?.split('::').at(-1) || draft.name || candidate.snapshot.document.name}</h2><p>{draft.rooms.length} rooms · {draft.doors.length} openings · {draft.obstacles.length} objects</p></div>
      <NativeReadingReport draft={candidate.draft} diagnostics={candidate.snapshot.diagnostics} captureVersion={captureVersion} />
      {draft.levels.length>1 && <p className="native-field-note">{draft.levels.map(l=>`${l.name?.replaceAll('::',' · ')||'Ground block'} · ${l.elevation_m.toFixed(3)} m`).join(' / ')} · Shared source coordinates. Missing connections block affected journeys.</p>}
      {detected.length>0 && <p className="native-field-note">{`${detected.length} arrival${detected.length===1?'':'s'} detected from your model. Review the markers in the Arrival tab.`}</p>}
      <PlanDrawing draft={doorProposal?.draft ?? draft} selection={selection} onSelect={select} mode={mode} onPoint={placePoint} pending={pending} arrival={arrival} />
      {doorProposal && <p className="native-field-note">Preview: {Number(doorWidth).toFixed(2)} m opening through a {doorProposal.gapM.toFixed(2)} m wall gap. Check the threshold is walkable, then apply. Your original floor is retained until you apply.</p>}
      <p className="native-legend"><span>Green: rooms</span><span>Rust: objects</span><span>Blue: openings</span>{draft.vertical_links.length > 0 && <span>S / L / R: stair / lift / ramp</span>}</p><p>Web review only. Your {application} model and open simulation stay unchanged until you choose Open and run. Sync starts a fresh review.</p>
      {furnitureSources.length>0&&<details className="native-diagnostics"><summary>Native furniture · {furnitureSources.length} source objects · {furnitureSources.filter(f=>f.targetId).length} inferred approach targets</summary><p>Footprints and heights come from native instance solids; orientation comes from the source instance. Filled dots mark source anchors; hollow circles and dashed leaders mark inferred clear approach positions. Review these positions before running: they are not measured seated poses, seating capacity or service queues.</p><ul>{furnitureFamilies.map(f=><li key={f.family}>{f.count} × {f.family}</li>)}</ul><details><summary>Source geometry and target evidence</summary><ul>{furnitureSources.map(f=><li key={f.id}><strong>{f.name}</strong> · {f.geometrySource}{f.heading_deg!==null?' · heading '+f.heading_deg.toFixed(1)+'°':''}{f.targetId?' · inferred '+f.targetType+' approach; review required':' · geometry only; no destination inferred'}. {f.evidence}</li>)}</ul></details></details>}
      {nativeWalkingSurfaces(draft).length>0&&<details className="native-diagnostics"><summary>Native walking surfaces · review source support</summary><p>Room datums and room outlines do not establish a flat walkable surface. Raised patches remain source geometry; unsupported regions cannot supply a successful journey.</p><ul>{nativeWalkingSurfaces(draft).map(row=><li key={row.roomId}><strong>{roomName(draft.rooms.find(r=>r.id===row.roomId)!)} · {row.status}</strong> · room {row.levelElevation_m.toFixed(3)} m; actual tops {row.topElevations_m.map(z=>z.toFixed(3)+' m').join(', ')||'unverified'}. {row.message}</li>)}</ul></details>}
      <NativeDiagnostics items={candidate.snapshot.diagnostics}/>
    </div>
    <div className="native-review-controls">
      <div className="native-review-tabs" role="tablist" aria-label="Floor review"><button role="tab" aria-selected={tab === 'rooms'} onClick={() => chooseTab('rooms')}>Rooms</button><button role="tab" aria-selected={tab === 'doors'} onClick={() => chooseTab('doors')}>Doors</button><button role="tab" aria-selected={tab === 'arrival'} onClick={() => chooseTab('arrival')}>Arrival</button></div>
      <div className="native-inspector" role="tabpanel" aria-label={`${tab} review`}>
        {tab === 'rooms' && <><h2>Check room uses</h2><label className="native-selection">Selected room<select aria-label="Selected room" value={selectedRoom.id} onChange={event => select({ kind: 'room', id: event.target.value })}>{draft.rooms.map((room, i) => <option key={room.id} value={room.id}>{i + 1}. {roomName(room)}</option>)}</select></label><RoomEditor key={`${selectedRoom.id}-${revision}`} room={selectedRoom} application={application} onDirty={invalidate} onApply={change => commit(next => { editNativeRoom(next, selectedRoom.id, change); })} /></>}
        {tab === 'doors' && <><h2>Check connections</h2><div className="native-inline-actions"><button onClick={addDoor}>Add opening</button></div>{draft.doors.length > 0 && <label className="native-selection">Selected opening<select aria-label="Selected opening" value={draft.doors.some(item => item.id === doorForm?.id) ? doorForm!.id : ''} onChange={event => select({ kind: 'door', id: event.target.value })}><option value="" disabled>New opening</option>{draft.doors.map((door, i) => <option key={door.id} value={door.id}>{doorName(door,i,draft)}{door.id.startsWith('web-') ? ' · web correction' : ''}</option>)}</select></label>}
          {doorForm ? <form className="native-editor" onSubmit={applyDoor} onChange={invalidate}>
            {doorForm.reviewNote && <p className="native-field-note">{doorForm.reviewNote}</p>}
            <label>Connection type<select aria-label="Connection type" value={doorForm.kind ?? 'door'} onChange={event => setDoorForm({ ...doorForm, kind: event.target.value as NativeDoor['kind'] })}><option value="door">Door</option><option value="opening">Open passage / partition seam</option>{doorForm.kind && !['door', 'opening'].includes(doorForm.kind) && <option value={doorForm.kind}>{doorForm.kind}</option>}</select></label>
            {[0, 1].map(index => <label key={index}>{index ? 'To room' : 'From room'}<select aria-label={index ? 'To room' : 'From room'} value={doorForm.rooms?.[index] ?? ''} onChange={event => { const rooms = [...doorForm.rooms ?? ['', '']] as [string, string]; rooms[index] = event.target.value; setDoorForm({ ...doorForm, rooms }); setDoorProposal(null);setMode('select'); if(draft.rooms.some(room=>room.id===event.target.value))setSelection({kind:'room',id:event.target.value}); }}><option value="" disabled>Choose room</option>{draft.rooms.map(room => <option key={room.id} value={room.id} disabled={room.id===doorForm.rooms?.[1-index] || !!room.reviewRole || room.level!==doorForm.level}>{roomName(room)}{room.reviewRole ? ' · context / not walkable' : ''}</option>)}{!upper && <option value="outside">Outside</option>}</select></label>)}
            {newDoor && !doorForm.rooms?.includes('outside') && <label>Opening width (m)<input aria-label="Opening width" type="number" min={.1} max={4} step="any" required value={sharedEndpointsReady&&!doorProposal ? Math.hypot(doorForm.segment[1][0]-doorForm.segment[0][0],doorForm.segment[1][1]-doorForm.segment[0][1]) : doorWidth} onChange={event=>{setDoorWidth(event.target.value);setDoorForm({...doorForm,segment:[[0,0],[0,0]]});setDoorProposal(null);}} /></label>}
            {newDoor && !doorForm.rooms?.includes('outside') ? <><p className="native-field-note">Choose both rooms and a width, then click their wall once. The preview joins the opposite wall faces; no precision endpoint tracing is needed.</p><button type="button" disabled={!doorForm.rooms?.every(id=>draft.rooms.some(room=>room.id===id))} onClick={()=>{setMode('door');setPending([]);invalidate();}}>Preview door on plan</button></> : <button type="button" onClick={() => { setMode('door-endpoints'); setPending([]); invalidate(); }}>Place endpoints on plan</button>}
            <details className="native-diagnostics"><summary>Advanced endpoint coordinates</summary><div className="native-coordinate-grid">{[0, 1].map(index => <fieldset key={index}><legend>Endpoint {index + 1} (m)</legend>{[0, 1].map(axis => <label key={axis}>{axis ? 'Y' : 'X'}<input aria-label={`Endpoint ${index + 1} ${axis ? 'Y' : 'X'}`} type="number" step="any" required value={doorForm.segment[index][axis]} onChange={event => { const segment = structuredClone(doorForm.segment); segment[index][axis] = event.target.valueAsNumber; setDoorForm({ ...doorForm, segment }); }} /></label>)}</fieldset>)}</div></details>
            {doorForm.kind === 'opening' && <p className="native-field-note">An open passage joins two areas without a door leaf. Artificial partition seams must remain open passages.</p>}
            <div className="native-inline-actions"><button type="submit" disabled={newDoor&&!doorForm.rooms?.includes('outside')&&!doorProposal&&!sharedEndpointsReady}>Apply opening</button>{draft.doors.some(item => item.id === doorForm.id) && <button type="button" className="native-remove" onClick={() => { if (commit(next => { next.doors = next.doors.filter(item => item.id !== doorForm.id); next.entrances = next.entrances.filter(item => item.door !== doorForm.id); })) { setDoorForm(null); setSelection(null); } }}>Remove opening</button>}</div>
          </form> : <p>Select a connection on the plan or add one where a door is missing. Added connections are your review assumptions.</p>}</>}
        {tab === 'arrival' && <><h2>How people arrive</h2>{upper ? <><p>{draft.vertical_links.length ? 'Review the stair landing and lift lobby markers. Source-backed locations are filled in; you can adjust or remove them.' : 'No supported arrival was found in the model. Add one here, or complete the source stair/lift geometry and sync again.'}</p>
          <div className="native-inline-actions"><button onClick={addArrival}>Add arrival</button>{arrival.id && <button onClick={removeArrival}>Remove selected arrival</button>}</div>
          {draft.vertical_links.length > 0 && <label className="native-selection">Existing arrival<select aria-label="Existing arrival" value={arrival.id ?? ''} onChange={event => select({ kind: 'arrival', id: event.target.value })}><option value="" disabled>Select to review</option>{draft.vertical_links.map((link, i) => <option key={link.id} value={link.id}>{arrivalName(link.id,i)}</option>)}</select></label>}
          {selectedArrivalSource && <details className="native-diagnostics"><summary>Source and assumptions</summary><p>{selectedArrivalSource.locationEvidence}</p><ul>{selectedArrivalSource.assumptions.map((item,i)=><li key={i}>{item}</li>)}</ul></details>}
          <form className="native-editor" onSubmit={applyArrival} onChange={invalidate}><label>Arrival type<select aria-label="Arrival type" value={arrival.kind} onChange={event => setArrivalForm({ ...arrival, kind: event.target.value as 'stair' | 'elevator' })}><option value="stair">Stair</option><option value="elevator">Lift</option></select></label><button type="button" onClick={() => { setMode('arrival'); invalidate(); }}>Place arrival on plan</button><div className="native-field-pair">{[0,1].map(axis => <label key={axis}>{axis ? 'Y' : 'X'} position (m)<input aria-label={`Arrival ${axis ? 'Y' : 'X'}`} type="number" step="any" required value={arrival.point[axis]} onChange={event => { const point = [...arrival.point] as Pt; point[axis] = event.target.valueAsNumber; setArrivalForm({ ...arrival, point }); setArrivalPlaced(true); }} /></label>)}</div>
          {arrival.kind === 'stair' ? <div className="native-field-pair"><label>Stair width (m)<input aria-label="Stair width" type="number" min={.1} step="any" required value={arrival.width} onChange={event => setArrivalForm({ ...arrival, width: event.target.valueAsNumber })} /></label><label>Rise to this floor (m)<input aria-label="Stair rise" type="number" min={.1} step="any" required value={arrival.rise} onChange={event => setArrivalForm({ ...arrival, rise: event.target.valueAsNumber })} /></label></div> : <label>People per lift car<input aria-label="Lift car capacity" type="number" min={1} step={1} required value={arrival.capacity} onChange={event => setArrivalForm({ ...arrival, capacity: event.target.valueAsNumber })} /></label>}
          <p className="native-field-note">{selectedArrivalSource ? 'Review the source evidence and parameter assumptions above.' : 'Starting values are editable assumptions: 1.2 m stair width, 3.3 m rise or 8 people per lift.'} The arrival represents access from levels outside this single-floor model.</p>{!arrivalPlaced && <p className="native-field-note">Place the arrival on the plan or enter its position before confirming.</p>}<button type="submit" disabled={!arrivalPlaced}>{arrival.id ? 'Apply arrival correction' : 'Confirm arrival'}</button></form></> : <p>{draft.entrances.length ? 'Outdoor entrances are filled in. Review the exterior connections in the Doors tab.' : 'No verified outdoor entrance was found. Complete the exterior-door and ground-level information in the source model, then sync again.'}</p>}</>}
      </div>
      {error && <div className="native-edit-error" role="alert"><strong>Correction not applied</strong><p>{error}</p><span>The previous reviewed geometry is retained.</span></div>}
      {publicFloor&&<fieldset className="native-editor"><legend>Public visit study</legend><label><input type="checkbox" checked={visitStudy} onChange={e=>{setVisitStudy(e.target.checked);setChecked(false);}}/>Use explicit customer and staff journeys</label>{visitStudy&&<><p>Choose participating venues explicitly; excluded rooms remain visible as source context.</p>{draft.rooms.filter(isPublicStudyRoom).map(room=><label key={room.id}><input type="checkbox" checked={visitSettings.venueRoomIds?.includes(room.id)??true} onChange={e=>{const current=visitSettings.venueRoomIds??draft.rooms.filter(isPublicStudyRoom).map(r=>r.id);setVisitSettings({...visitSettings,venueRoomIds:e.target.checked?[...current,room.id]:current.filter(id=>id!==room.id)});setChecked(false);}}/>Include {roomName(room)}</label>)}<label><input type="checkbox" checked={visitSettings.includeOutdoorDining!==false} onChange={e=>{setVisitSettings({...visitSettings,includeOutdoorDining:e.target.checked});setChecked(false);}}/>Include onward cafe to dining journeys (requires verified surfaces, connection and targets)</label><p>Test assumptions, not measured demand. Customers enter, dwell at reviewed seats or counters, and leave. Dining receives onward cafe visits. Staff require source counter, kitchen/storage and dining service destinations. Estimated targets are labelled; purchase queues and staffing forecasts are not modeled.</p>{([['visitsPerHour','Customer visits per hour per cafe/shop',1,120],['dwellMinutes','Visit dwell (minutes)',1,60],['durationHours','Study duration (hours)',1,4],['cafeStaff','Cafe staff (assumed)',0,20],['shopStaff','Staff per shop (assumed)',0,20]] as const).map(([key,label,min,max])=><label key={key}>{label}<input type="number" aria-label={label} min={min} max={max} step={1} value={visitSettings[key]} onChange={e=>{setVisitSettings({...visitSettings,[key]:e.target.valueAsNumber});setChecked(false);}}/></label>)}</>}</fieldset>}
      <BuildingUsesPanel draft={draft} ready={ready} commit={commit} replace={next => { setDraft(next); setChecked(false); setDirty(false); setError(''); setRevision(value => value + 1); }} onError={setError} />
      <div className="native-readiness" aria-live="polite">{ready.issues.length > 0 ? <><strong>Before running</strong><ul>{ready.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul></> : visitStudy&&publicFloor?<><strong>{ready.population} scripted customers / staff</strong><p>Reviewed outdoor entries connect to the public destinations. Arrival rate and dwell follow the assumptions above; the final dwell and five-minute departure allowance are reserved at the end.</p></>:<><strong>{ready.population} estimated occupants</strong><p>Under the default {ready.opened?.runConfig?.preset ?? (draft.rooms.some(room => room.tag === 'unit') ? 'residential' : 'office')} scenario. {ready.arrival && ready.arrival.reaching < ready.arrival.entrances ? `Only ${ready.arrival.reaching} of ${ready.arrival.entrances} entrances reach every occupied room; office workers and residents arrive only by entrances that reach their room; visitors and couriers may still use the others.` : 'Arrival connects to the occupied rooms.'}</p></>}</div>
      <label className="native-confirm"><input type="checkbox" checked={checked} disabled={dirty || !ready.opened} onChange={event => setChecked(event.target.checked)} />I checked room uses, capacity, native furniture, inferred approach targets and access.</label>
      <button className="native-primary native-open" disabled={!checked || dirty || !ready.opened || busy} onClick={() => ready.opened && onOpen(ready.opened)}>Open and run</button>
      <p className="native-run-note">{dirty ? 'Apply the correction before confirming the review.' : 'Run settings and occupancy schedules can be adjusted in the studio.'}</p>
      {/* AI read (spec §11.9): optional, off by default, after the rules-only review controls. */}
      <AiReadPanel draft={draft} send={aiSend} onDraft={next => { setDraft(next); setChecked(false); setRevision(value => value + 1); }} />
    </div>
  </section>;
}
