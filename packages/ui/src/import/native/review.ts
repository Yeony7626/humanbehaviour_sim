import {
  PROGRAMME_TAGS, THRESHOLD_KINDS, anchorPopulation, checkElements, checkThreshold, defaultConfig,
  distPointSeg, isAnchor, isPassable, isSimplePolygon, overlapArea, pointInPolygon, polygonEdges,
  signedArea, type Door, type Entrance, type Level, type Obstacle, type ProgrammeTag, type Pt,
  type Room, type Seg, type Target, type VerticalLink, type Zone, type ServicePoint,
} from '@behavior-sim/sim-core';
import { importPlanText, errorLine } from '../importPlan';
import type { OpenedPlan } from '../OpenPlan';
import { isPublicStudyRoom,publicStudyConfig,type PublicStudySettings } from './publicStudy';

export interface NativeSourceUse { kind: string; label: string; evidence: string; needsBedrooms?: boolean }
export type NativeRoom = Pick<Room, 'id' | 'level' | 'polygon'> & Partial<Omit<Room, 'id' | 'level' | 'polygon'>> & { sourceUse?: NativeSourceUse; reviewRole?: 'elevator-shaft' | 'upper-unit-volume' };
export type NativeDoor = Pick<Door, 'id' | 'level' | 'segment'> & Partial<Omit<Door, 'id' | 'level' | 'segment'>> & {label?:string;reviewNote?:string};
export interface NativeDraft {
  schema_version: '1.0'; id: string; name?: string; units: 'm'; frame: 'rhino-world-xy-zup'; epsilon_m?: number;
  levels: Level[]; rooms: NativeRoom[]; doors: NativeDoor[]; obstacles: Obstacle[];
  entrances: Entrance[]; vertical_links: VerticalLink[]; targets: Target[]; zones: Zone[]; service_points: ServicePoint[];
  [key: string]: unknown;
}
const fail = (message: string): never => { throw new Error(message); };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 4096;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const finitePoint = (value: unknown): value is Pt => Array.isArray(value) && value.length === 2 && value.every(x => finite(x) && Math.abs(x) < 10_000_000);
export function nativeServiceFixtures(draft: NativeDraft): { id: string; name: string; point: Pt; evidence: string }[] {
  const source = draft.native_source;
  if (!record(source) || !Array.isArray(source.serviceFixtures) || source.serviceFixtures.length > 1000) return [];
  return source.serviceFixtures.filter((item): item is { id: string; name: string; point: Pt; evidence: string } =>
    record(item) && text(item.id) && text(item.name) && finitePoint(item.point) && text(item.evidence));
}
export interface NativeFurnitureSource {
  id:string; nativeId:string; name:string; family:string; category:string; level:string;
  sourceAnchor:Pt|null; sourceZ_m:number|null; heading_deg:number|null; obstacleIds:string[];
  geometrySource:'Native instance solid triangles'; targetId?:string; approachPoint?:Pt; targetType?:'seat'|'counter'; requiresReview:true; evidence:string;
}
/** Only geometry-backed rows belonging to this reviewed plan are presented as native furniture. */
export function nativeFurnitureSources(draft:NativeDraft):NativeFurnitureSource[] {
  const source=draft.native_source;
  if(!record(source)||!Array.isArray(source.furnishingProvenance)||source.furnishingProvenance.length>10000)return [];
  return source.furnishingProvenance.filter((item):item is NativeFurnitureSource=>record(item)&&text(item.id)&&item.nativeId===item.id&&text(item.name)&&text(item.family)&&text(item.category)&&text(item.level)&&draft.levels.some(l=>l.id===item.level)&&
    item.geometrySource==='Native instance solid triangles'&&item.requiresReview===true&&text(item.evidence)&&
    (item.sourceAnchor===null||finitePoint(item.sourceAnchor))&&(item.sourceZ_m===null||finite(item.sourceZ_m))&&(item.heading_deg===null||finite(item.heading_deg))&&
    Array.isArray(item.obstacleIds)&&item.obstacleIds.length>0&&item.obstacleIds.length<=100&&item.obstacleIds.every(id=>text(id)&&draft.obstacles.some(o=>o.id===id&&o.level===item.level&&o.polygon))&&
    (item.targetId===undefined||text(item.targetId)&&item.targetId.startsWith('revit-approach-')&&finitePoint(item.approachPoint)&&['seat','counter'].includes(item.targetType as string)&&draft.targets.some(t=>t.id===item.targetId&&t.level===item.level&&JSON.stringify(t.point)===JSON.stringify(item.approachPoint))));
}

export interface NativeWalkingSurface {roomId:string;level:string;nativeLevelId:string;levelElevation_m:number;sourcePoint:Pt;topElevations_m:number[];sourceObjectIds:string[];status:'supported'|'offset-surface'|'unverified';message:string}
export function nativeWalkingSurfaces(draft:NativeDraft):NativeWalkingSurface[]{const source=draft.native_source;if(!record(source)||!Array.isArray(source.walkingSurfaceAudit)||source.walkingSurfaceAudit.length>1000)return [];return source.walkingSurfaceAudit.filter((item):item is NativeWalkingSurface=>record(item)&&text(item.roomId)&&text(item.level)&&draft.rooms.some(r=>r.id===item.roomId&&r.level===item.level)&&text(item.nativeLevelId)&&finite(item.levelElevation_m)&&finitePoint(item.sourcePoint)&&Array.isArray(item.topElevations_m)&&item.topElevations_m.length<=100&&item.topElevations_m.every(finite)&&Array.isArray(item.sourceObjectIds)&&item.sourceObjectIds.length<=1000&&item.sourceObjectIds.every(text)&&['supported','offset-surface','unverified'].includes(item.status as string)&&text(item.message));}

export interface NativeArrivalSource { id: string; type: 'stair' | 'elevator' | 'street'; coreRoomId?: string; landingRoomId?: string; locationEvidence: string; assumptions: string[] }
export function nativeArrivalSources(draft: NativeDraft): NativeArrivalSource[] {
  const source=draft.native_source;
  if (!record(source) || !Array.isArray(source.arrivalProvenance) || source.arrivalProvenance.length>1000) return [];
  return source.arrivalProvenance.filter((item): item is NativeArrivalSource => record(item) && text(item.id) && ['stair','elevator','street'].includes(item.type as string) && text(item.locationEvidence) && Array.isArray(item.assumptions) && item.assumptions.length<=20 && item.assumptions.every(text) && (item.coreRoomId===undefined || text(item.coreRoomId)) && (item.landingRoomId===undefined || text(item.landingRoomId)));
}
const positive = (value: unknown): value is number => finite(value) && value > 0;
const arrays = ['levels', 'rooms', 'doors', 'obstacles', 'entrances', 'vertical_links', 'targets', 'zones', 'service_points'] as const;
const polygon = (value: unknown, noun: string, minimumArea = .001): Pt[] => {
  if (!Array.isArray(value) || value.length < 3 || value.length > 2048 || !value.every(finitePoint) ||
    Math.abs(signedArea(value)) < minimumArea || !isSimplePolygon(value)) return fail(`${noun} needs a simple, non-zero outline. Correct it in the source model.`);
  return value;
};

/** Review geometry is distinct from a runnable Plan. Missing access never causes invented access. */
export function readNativeDraft(value: unknown, levelId: string): NativeDraft {
  if (!record(value) || value.schema_version !== '1.0' || !text(value.id) || value.units !== 'm' || value.frame !== 'rhino-world-xy-zup')
    return fail('The snapshot is not a supported plan in metres.');
  const source = record(value.native_source) ? value.native_source : null;
  const ground = source && record(source.groundAssembly) ? source.groundAssembly : null;
  const levels = Array.isArray(value.levels) ? value.levels : [];
  if (ground && (ground.id !== levelId || !text(ground.phaseId) || ground.id !== 'ground:'+ground.phaseId ||
    !Array.isArray(ground.levelIds) || ground.levelIds.length !== 3 || new Set(ground.levelIds).size !== 3 || levels.length !== 3 ||
    !ground.levelIds.every(id => text(id) && levels.some(l => record(l) && l.id === id+':'+ground.phaseId && (l.kind === 'ground' || l.grade === true)))))
    return fail('The ground assembly needs exactly its three native ground levels and one matching phase.');
  // Whole-building assembly (spec §11.8 W1): every native level of one phase with rooms, each id `<native id>:<phase id>`.
  const building = !ground && source && record(source.buildingAssembly) ? source.buildingAssembly : null;
  if (building && (building.id !== levelId || !text(building.phaseId) || building.id !== 'building:'+building.phaseId ||
    !Array.isArray(building.levelIds) || building.levelIds.length < 2 || building.levelIds.length > 200 || new Set(building.levelIds).size !== building.levelIds.length ||
    levels.length !== building.levelIds.length || !building.levelIds.every(id => text(id) && levels.some(l => record(l) && l.id === id+':'+building.phaseId))))
    return fail('The building assembly needs each of its native levels once and one matching phase.');
  const assembly = ground ?? building;
  const allowedLevels = new Set(assembly ? (assembly.levelIds as string[]).map(id=>id+':'+assembly.phaseId) : [levelId]);
  for (const key of arrays) {
    const rows = value[key];
    if (!Array.isArray(rows) || rows.length > 10_000) return fail(`The snapshot needs a bounded ${key} array.`);
    const ids = new Set<string>();
    for (const item of rows) {
      if (!record(item) || !text(item.id) || ids.has(item.id)) return fail(`${key} contains a missing or repeated identifier.`);
      ids.add(item.id);
      if (key !== 'levels' && !allowedLevels.has(item.level as string)) return fail(`${key}/${item.id} is not on the selected floor.`);
    }
  }
  const draft = structuredClone(value) as unknown as NativeDraft;
  if (!assembly && (draft.levels.length !== 1 || draft.levels[0].id !== levelId)) return fail('The received plan does not contain only the selected floor.');
  for (const level of building ? draft.levels : [draft.levels[0]])
    if (!finite(level.elevation_m) || !['ground', 'typical', 'parkade', 'roof'].includes(level.kind)) return fail('The floor needs its source elevation and floor type.');
  // A whole building may hold up to 300 room outlines per level (A); a floor or the ground assembly up to 300.
  const maxRooms = building ? 300 * draft.levels.length : 300;
  if (!draft.rooms.length || draft.rooms.length > maxRooms) return fail(`The snapshot needs between 1 and ${maxRooms} supported room outlines.`);
  const roomIds = new Set(draft.rooms.map(room => room.id));
  let points = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const room of draft.rooms) {
    polygon(room.polygon, `Room ${room.label || room.id}`); points += room.polygon.length;
    for (const [x, y] of room.polygon) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    if (room.tag !== undefined && !PROGRAMME_TAGS.includes(room.tag)) return fail(`Room ${room.label || room.id} has an unsupported use.`);
    if (room.reviewRole !== undefined && (!['elevator-shaft','upper-unit-volume'].includes(room.reviewRole) || room.tag !== 'other' || room.capacity !== 0)) return fail('A shaft or upper unit context cannot generate an independent activity population.');
    if (room.reviewRole === 'elevator-shaft' && !draft.obstacles.some(item => item.id === shaftObstacleId(room.id) && item.walk === 'blocks' && JSON.stringify(item.polygon) === JSON.stringify(room.polygon)))
      return fail('A reviewed lift shaft needs its full blocking footprint and no activity capacity.');
    if (room.tag==='unit' && !room.unit) room.unit={bedrooms:0};
    if (room.sourceUse !== undefined && (!record(room.sourceUse) || !text(room.sourceUse.kind) || !text(room.sourceUse.label) || !text(room.sourceUse.evidence) || room.sourceUse.needsBedrooms !== undefined && typeof room.sourceUse.needsBedrooms !== 'boolean')) return fail('The source use suggestion is invalid.');
    if (room.capacity !== undefined && (!Number.isInteger(room.capacity) || room.capacity < 0 || room.capacity > 100_000)) return fail('Destination capacity must be a whole number from 0 to 100,000.');
    if (room.density_m2_per_person !== undefined && !positive(room.density_m2_per_person)) return fail('Office area per person must be greater than zero.');
    if (room.label !== undefined && !text(room.label)) return fail('A room name cannot be empty.');
  }
  if (points > (building ? 20_000 * draft.levels.length : 20_000) || maxX - minX > 2000 || maxY - minY > 2000) return fail('This floor is too large for review. Select one smaller floor.');
  for (let a = 0; a < draft.rooms.length; a++) for (let b = a + 1; b < draft.rooms.length; b++)
    if (draft.rooms[a].level === draft.rooms[b].level && overlapArea(draft.rooms[a].polygon, draft.rooms[b].polygon) > .0001) return fail(`Room outlines ${draft.rooms[a].label || draft.rooms[a].id} and ${draft.rooms[b].label || draft.rooms[b].id} overlap. Correct them in the source model.`);
  for (const door of draft.doors) {
    if(door.label!==undefined&&!text(door.label))return fail('An opening label must be bounded non-empty text.');
    if(door.reviewNote!==undefined&&!text(door.reviewNote))return fail('An opening review note must be bounded non-empty text.');
    if (!Array.isArray(door.segment) || door.segment.length !== 2 || !door.segment.every(finitePoint) || Math.hypot(door.segment[0][0] - door.segment[1][0], door.segment[0][1] - door.segment[1][1]) <= .01)
      return fail(`Opening ${door.id} needs two different endpoints and a positive width.`);
    if (door.kind !== undefined && !THRESHOLD_KINDS.includes(door.kind)) return fail(`Opening ${door.id} has an unsupported kind.`);
    if (door.rooms && (door.rooms.length !== 2 || door.rooms[0] === door.rooms[1] || door.rooms.some(id => id !== 'outside' && !roomIds.has(id)))) return fail(`Opening ${door.id} must connect two different known rooms.`);
    if (door.rooms?.some(id => id !== 'outside' && draft.rooms.find(room => room.id === id)?.level !== door.level)) return fail('An opening cannot join different floor levels.');
    const invalid = checkThreshold(door); if (invalid) return fail(`Opening ${door.id}: ${invalid.message}`);
  }
  const provenFurniture = new Set(nativeFurnitureSources(draft).flatMap(row=>row.obstacleIds.map(id=>row.level+'|'+id)));
  for (const item of draft.obstacles) {
    if (item.polygon) polygon(item.polygon, 'Object '+(item.name||item.id), provenFurniture.has(item.level+'|'+item.id)?1e-8:.001);
    else if (!item.segment || item.segment.length !== 2 || !item.segment.every(finitePoint)) return fail(`Object ${item.id} needs a supported footprint or segment.`);
  }
  const elements = checkElements(draft.obstacles, draft.rooms as Room[], draft.epsilon_m ?? .01);
  if (elements.errors.length) return fail(elements.errors.slice(0, 6).map(error => error.message).join('\n'));
  for (const target of draft.targets) if (!finitePoint(target.point) || target.room && !roomIds.has(target.room)) return fail(`Destination ${target.id} has an invalid point or room.`);
  for (const zone of draft.zones) polygon(zone.polygon, `Zone ${zone.id}`);
  for (const link of draft.vertical_links) if (!['stair', 'elevator', ...(assembly ? ['ramp'] : [])].includes(link.type) || !Array.isArray(link.stops) || !link.stops.length || link.stops.some(stop => !allowedLevels.has(stop.level) || !finitePoint(stop.point))) return fail(`Arrival ${link.id} needs a valid point on this floor.`);
  return structuredClone(draft);
}

export function nativeSelectionId(draft: NativeDraft): string {
  const source = draft.native_source;
  if (record(source) && record(source.groundAssembly) && text(source.groundAssembly.id)) return source.groundAssembly.id;
  if (record(source) && record(source.buildingAssembly) && text(source.buildingAssembly.id)) return source.buildingAssembly.id;
  return draft.levels[0].id;
}

export function applyDraftEdit(draft: NativeDraft, edit: (next: NativeDraft) => void): NativeDraft {
  const next = structuredClone(draft); edit(next); return readNativeDraft(next, nativeSelectionId(draft));
}
const shaftObstacleId = (roomId: string) => `web-review-lift-shaft-${roomId}`;
/** A whole-building draft (spec §11.8): `native_source.buildingAssembly`. */
export const isBuildingDraft = (draft: NativeDraft): boolean => record(draft.native_source) && record(draft.native_source.buildingAssembly) && !record(draft.native_source.groundAssembly);
/** Open AI-read proposals of a draft (spec §11.9): each blocks the run as a missing detail does until decided. */
export function openAiProposals(draft: NativeDraft): { id: string; path: string; label: string }[] {
  const source = draft.native_source;
  if (!record(source) || !Array.isArray(source.ai_proposals)) return [];
  return source.ai_proposals.filter((p): p is { id: string; path: string; label?: string; state: string } => record(p) && text(p.id) && text(p.path) && p.state === 'open')
    .map(p => ({ id: p.id, path: p.path, label: typeof p.label === 'string' ? p.label : p.path }));
}
/** Called inside applyDraftEdit so role, programme and blocking geometry change together. */
export function editNativeRoom(draft: NativeDraft, id: string, change: Partial<NativeRoom>): void {
  const room = draft.rooms.find(item => item.id === id);
  if (!room) return fail('The selected room is missing.');
  const obstacleId = shaftObstacleId(id);
  if (room.reviewRole === 'elevator-shaft') draft.obstacles = draft.obstacles.filter(item => item.id !== obstacleId);
  else if (change.reviewRole === 'elevator-shaft' && draft.obstacles.some(item => item.id === obstacleId)) return fail('The shaft footprint identifier is already in use.');
  Object.assign(room, change);
  if (room.tag !== 'unit') delete room.unit;
  if (room.reviewRole === 'elevator-shaft') {
    room.tag = 'other'; room.capacity = 0; delete room.unit;
    const level = isBuildingDraft(draft) ? draft.levels.find(l => l.id === room.level) ?? draft.levels[0] : draft.levels[0];
    draft.obstacles.push({ id: obstacleId, level: room.level, polygon: structuredClone(room.polygon), walk: 'blocks', height_m: level.floor_to_floor_m ?? 3, name: 'Lift / elevator shaft (web review)' });
  }
  if (room.reviewRole==='upper-unit-volume') { room.tag='other';room.capacity=0;delete room.unit; }
}
export interface ArrivalEdit { id?: string; point: Pt; kind: 'stair' | 'elevator'; width: number; rise: number; capacity: number }
export function setArrival(draft: NativeDraft, edit: ArrivalEdit): NativeDraft {
  if (draft.levels.length !== 1) return fail('An assembly arrival must trace to a verified source entrance; select a single floor for manual arrival edits.');
  if (draft.levels[0].kind === 'ground' || draft.levels[0].grade) return fail('This floor has street access. Keep its confirmed exterior entrance.');
  if (!finitePoint(edit.point) || draft.rooms.filter(room => pointInPolygon(edit.point, room.polygon)).length !== 1 ||
    draft.rooms.some(room => polygonEdges(room.polygon).some(edge => distPointSeg(edit.point, edge) <= .01)) ||
    draft.obstacles.some(item => item.walk !== 'passable' && item.polygon && pointInPolygon(edit.point, item.polygon)))
    return fail('Place arrival inside one room, clear of walls and furniture.');
  if (edit.kind === 'stair' && (!positive(edit.width) || !positive(edit.rise))) return fail('Stair width and rise must be greater than zero.');
  if (edit.kind === 'elevator' && (!Number.isInteger(edit.capacity) || edit.capacity < 1)) return fail('Lift car capacity must be a whole number greater than zero.');
  return applyDraftEdit(draft, next => {
    const id = edit.id ?? 'web-review-arrival', level = next.levels[0].id;
    const link = { id, level, type: edit.kind, stops: [{ level, point: edit.point }], exit: true,
      ...(edit.kind === 'stair' ? { stair: { width_m: edit.width, rise_m: edit.rise } } : { elevator: { car_capacity: edit.capacity } }) } as VerticalLink;
    next.vertical_links = [...next.vertical_links.filter(item => item.id !== id), link];
  });
}

export function boundaryRooms(draft: NativeDraft, segment: Seg, level?: string): string[] {
  const epsilon = draft.epsilon_m ?? .01;
  return draft.rooms.filter(room => (!level || room.level === level) && polygonEdges(room.polygon).some(edge => segment.every(point => distPointSeg(point, edge) <= epsilon))).map(room => room.id);
}
export function checkDoorEdit(draft: NativeDraft, door: NativeDoor): void {
  const next = applyDraftEdit(draft, value => { value.doors = [...value.doors.filter(item => item.id !== door.id), door]; });
  const connected = door.rooms ?? boundaryRooms(next, door.segment, door.level);
  if (connected.length !== 2 || connected.includes('outside') && !((next.levels.find(l => l.id === door.level) ?? next.levels[0]).grade || (next.levels.find(l => l.id === door.level) ?? next.levels[0]).kind === 'ground')) fail('Choose two rooms on this upper floor. Arrival is placed separately as a stair or lift.');
  const on = boundaryRooms(next, door.segment, door.level), expected = connected.filter(id => id !== 'outside');
  if (on.length !== expected.length || expected.some(id => !on.includes(id)))
    fail('Both endpoints must lie on the same shared boundary edge of the chosen rooms. Place the opening on that boundary; its position cannot create a connection across a wall gap.');
}

export function prepareNativeReview(draft: NativeDraft, file: string, sourceWarnings: string[] = [],study?:PublicStudySettings): { opened: OpenedPlan | null; issues: string[]; population: number; arrival?: { entrances: number; reaching: number } } {
  const issues: string[] = [];
  if (draft.vertical_links.some(link => link.stops.some(stop => draft.rooms.some(room => room.level === stop.level && room.reviewRole === 'elevator-shaft' && pointInPolygon(stop.point, room.polygon)))))
    issues.push('Move the arrival out of the lift shaft and into its lobby or landing.');
  const liftRooms=draft.rooms.filter(room => !room.tag && room.sourceUse?.kind === 'elevator');
  for (const room of draft.rooms) {
    if (!room.tag && room.sourceUse?.kind === 'office') issues.push(`Choose the office layout for ${room.label || room.id}: open plan or cellular.`);
  }
  if (liftRooms.length) issues.push(`Confirm lift lobby or shaft for ${liftRooms.map(room => room.label || room.id).join(', ')}.`);
  for (const p of openAiProposals(draft)) issues.push(`Decide the AI suggestion for ${p.label}: accept, edit or reject it.`);
  if (!draft.entrances.length && !draft.vertical_links.length) issues.push(draft.levels[0].kind==='ground' || draft.levels[0].grade
    ? 'No verified outdoor entrance was found. Review the exterior door and ground-level information in the source model.'
    : 'No supported stair or lift arrival was found. Review the source connection or add an arrival in the Arrival tab.');
  if (issues.length) return { opened:null,issues,population:0 };
  const raw = structuredClone(draft);
  // Missing programme remains explicitly inactive; no label heuristic can create occupants during review.
  for (const room of raw.rooms) if (!room.tag) room.tag = 'other';
  let result = importPlanText(JSON.stringify(raw));
  if (!result.ok) return { opened: null, issues: result.errors.slice(0, 8).map(errorLine), population: 0 };
  const blocked = (point: Pt, level:string) => raw.obstacles.some(item => item.level===level && item.walk !== 'passable' && (item.bottom_m ?? 0) < 1.8 && item.polygon &&
    (pointInPolygon(point, item.polygon) || polygonEdges(item.polygon).some(edge => distPointSeg(point, edge) <= .01)));
  const estimates = result.plan.targets.filter(target => target.auto_generated && !blocked(target.point,target.level));
  if (result.plan.targets.some(target => target.auto_generated)) {
    raw.targets.push(...estimates.map(({ id, level, point, room, type, assignment, heading_deg }) => ({ id: `native-estimated-${id}`, level, point, room, type, assignment, heading_deg })));
    const lost = result.plan.rooms.filter(room => result.ok && result.plan.targets.some(target => target.auto_generated && target.room === room.id) && !estimates.some(target => target.room === room.id));
    if (lost.length) issues.push(`Furniture blocks all estimated destinations in ${lost.map(room => room.label || room.id).join(', ')}. Correct the occupancy or geometry.`);
    result = importPlanText(JSON.stringify(raw));
    if (!result.ok) return { opened: null, issues: result.errors.map(errorLine), population: 0 };
  }
  const plan = result.plan, config = defaultConfig(plan.rooms.some(room => room.tag === 'unit') ? 'residential' : 'office');
  const occupied = plan.rooms.filter(room => isAnchor(room) && anchorPopulation(room, config) > 0);
  let population = occupied.reduce((sum, room) => sum + anchorPopulation(room, config), 0);
  let runConfig:OpenedPlan['runConfig'];
  if(study)try {
    const roomIds=draft.rooms.filter(isPublicStudyRoom).filter(r=>!study.venueRoomIds||study.venueRoomIds.includes(r.id)).map(r=>r.id);
    const unsupported=nativeWalkingSurfaces(draft).filter(row=>roomIds.includes(row.roomId)&&row.status!=='supported');
    if(unsupported.length)throw new Error(unsupported.map(row=>(draft.rooms.find(r=>r.id===row.roomId)?.label||row.roomId)+': walking surface requires source review. '+row.message).join(' '));
    const diningRoomIds=study.includeOutdoorDining===false?[]:draft.rooms.filter(r=>r.access==='public'&&(r.tag==='other'||r.tag==='amenity')&&r.sourceUse?.kind==='outdoor'&&/dining/i.test(r.label??'')).map(r=>r.id);
    const diningUnsupported=nativeWalkingSurfaces(draft).filter(row=>diningRoomIds.includes(row.roomId)&&row.status!=='supported');
    if(roomIds.some(id=>draft.rooms.find(r=>r.id===id)?.tag==='cafe-kitchen')&&diningUnsupported.length)throw new Error('Onward dining walking surface requires source review: '+diningUnsupported.map(row=>row.message).join(' '));
    runConfig=publicStudyConfig(plan,roomIds,{...study,diningRoomIds});population=runConfig.population!.actors!.length;
  }catch(error){issues.push((error as Error).message);}
  if (!population&&!study) issues.push('Assign an occupied office or unit and its occupancy assumptions. This plan currently generates no occupants.');
  // A whole building is reached through its source vertical links too (spec §11.8 W2): a reached stop room reaches every stop.
  const follow = isBuildingDraft(draft);
  const reachFrom = (entrances: typeof plan.entrances): Set<string> => {
    const reached = new Set<string>();
    for (const entrance of entrances) {
      if (entrance.door) plan.doors.find(door => door.id === entrance.door)?.rooms.filter(id => id !== 'outside').forEach(id => reached.add(id));
      if (entrance.vertical_link) plan.vertical_links.find(link => link.id === entrance.vertical_link)?.stops.forEach(stop => reached.add(stop.room));
    }
    const queue = [...reached];
    for (const id of queue) {
      for (const door of plan.doors.filter(door => isPassable(door) && door.rooms.includes(id))) for (const other of door.rooms)
        if (other !== 'outside' && !reached.has(other)) { reached.add(other); queue.push(other); }
      if (follow) for (const link of plan.vertical_links.filter(link => link.stops.some(stop => stop.room === id))) for (const stop of link.stops)
        if (!reached.has(stop.room)) { reached.add(stop.room); queue.push(stop.room); }
    }
    return reached;
  };
  const reached = reachFrom(plan.entrances);
  const unreachable = (study ? [] : occupied).filter(room => !reached.has(room.id));
  // Occupants draw only entrances that reach their anchor (spec §11.8 W5); visitors, couriers and reception staff do not,
  // so a dead-end entrance still loses those to W_NO_ROUTE and usually means a missing door in the source.
  // Reported per entrance (the union above can pass while most entrances are dead ends; Snowdon 2026-11-05: 8 of 10).
  const deadEnds = study || !occupied.length || unreachable.length ? [] : plan.entrances.filter(entrance => { const r = reachFrom([entrance]); return occupied.some(room => !r.has(room.id)); });
  const arrival = { entrances: plan.entrances.length, reaching: plan.entrances.length - deadEnds.length };
  const entranceName = (entrance: (typeof plan.entrances)[number]): string => {
    const room = entrance.door ? plan.doors.find(door => door.id === entrance.door)?.rooms.find(id => id !== 'outside') : plan.vertical_links.find(link => link.id === entrance.vertical_link)?.stops[0]?.room;
    const r = plan.rooms.find(item => item.id === room);
    return r ? r.label || r.id : entrance.id;
  };
  const tally = (names: string[]): string => [...new Set(names)].map(name => { const n = names.filter(x => x === name).length; return n > 1 ? `${name} ×${n}` : name; }).join(', ');
  if (unreachable.length) issues.push(`Arrival cannot reach ${unreachable.map(room => room.label || room.id).join(', ')}. Review connecting doors.`);
  const noTargets = (study ? [] : occupied).filter(room => !plan.targets.some(target => target.room === room.id && target.assignment === 'assigned' && !blocked(target.point,target.level)));
  if (noTargets.length) issues.push(`Add destination capacity for ${noTargets.map(room => room.label || room.id).join(', ')}. Occupants need an available desk or home destination.`);
  const warnings = [...sourceWarnings, ...result.warnings];
  if (deadEnds.length) warnings.push(`${deadEnds.length} of ${plan.entrances.length} entrances cannot reach every occupied room: ${tally(deadEnds.map(entranceName))}. ` +
    'Office workers and residents arrive only by entrances that reach their room (spec §11.8 W5); residential visitors, couriers and office visitors are not filtered and may still fail to route there (W_NO_ROUTE). ' +
    (arrival.reaching ? `Entrances that reach every occupied room: ${tally(plan.entrances.filter(entrance => !deadEnds.includes(entrance)).map(entranceName))}. ` : '') +
    'Check the source for a missing door, stair or ramp (for example between ground blocks).');
  if(study?.venueRoomIds){const excluded=draft.rooms.filter(isPublicStudyRoom).filter(r=>!study.venueRoomIds!.includes(r.id));if(excluded.length)warnings.push('Explicitly excluded from customer/staff demand, retained as source context: '+excluded.map(r=>r.label||r.id).join(', ')+'. Exclusion does not verify a walking surface or a connected whole-floor study.');}
  if(study?.includeOutdoorDining===false)warnings.push('Onward dining journeys explicitly excluded; dining remains visible and no independent dining population is generated.');
  const inferredFurniture = nativeFurnitureSources(draft).filter(item=>item.targetId);
  if(inferredFurniture.length)warnings.push(inferredFurniture.length+' furniture destinations use reviewed inferred clear approach positions beside native solid footprints, not measured seated poses, seating capacity or service queues. Source anchors and orientation remain in native provenance.');
  if(study)warnings.push(`Scripted public visit study: ${study.visitsPerHour} visits/hour per public room, ${study.dwellMinutes} minutes dwell, ${study.durationHours} hours. Demand and dwell are assumptions; estimated destinations are not measured furniture. Staff settings: ${study.cafeStaff??0} per cafe, ${study.shopStaff??0} per shop. Staff journeys require source-supported destinations. Purchase/service queues, takeaway demand and staffing forecasts are not modeled.`);
  if (estimates.length) warnings.push('Destinations are estimates from room uses and capacity, not measured furniture seats. Office population uses area per person and the run scenario.');
  // Whole building (spec §11.8 W5): preset mixed-use when offices and homes share the building, and the stated `public: {}`
  // block (every W5 default) when it has a public room. A public visit study keeps its own config.
  if (!runConfig && isBuildingDraft(draft)) {
    const office = plan.rooms.some(room => room.tag === 'open-plan' || room.tag === 'cellular'), homes = plan.rooms.some(room => room.tag === 'unit');
    const publicRoom = plan.rooms.some(room => room.tag === 'retail' || (room.tag === 'cafe-kitchen' && room.access === 'public'));
    const building: OpenedPlan['runConfig'] = { preset: office && homes ? 'mixed-use' : homes ? 'residential' : 'office', run: { seed: 1, walk_cell_m: .25, snapshot_every_s: 900, snapshot_offset_s: 450 }, ...(publicRoom ? { public: {} } : {}) };
    return { opened: issues.length ? null : { plan, rawPlan: result.rawPlan, hash: result.hash, file, warnings, runConfig: building, runLabel: 'whole-building day' }, issues, population, arrival };
  }
  return { opened: issues.length ? null : { plan, rawPlan: result.rawPlan, hash: result.hash, file, warnings,...(runConfig?{runConfig,runLabel:'public visit study'}:{}) }, issues, population, arrival };
}
