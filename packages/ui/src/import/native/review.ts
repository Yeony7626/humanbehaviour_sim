import {
  PROGRAMME_TAGS, THRESHOLD_KINDS, anchorPopulation, checkElements, checkThreshold, defaultConfig,
  distPointSeg, isAnchor, isPassable, isSimplePolygon, overlapArea, pointInPolygon, polygonEdges,
  signedArea, type Door, type Entrance, type Level, type Obstacle, type ProgrammeTag, type Pt,
  type Room, type Seg, type Target, type VerticalLink, type Zone, type ServicePoint,
} from '@behavior-sim/sim-core';
import { importPlanText, errorLine } from '../importPlan';
import type { OpenedPlan } from '../OpenPlan';
import { isPublicStudyRoom,publicStudyConfig,type PublicStudySettings } from './publicStudy';
import { classifyResidentialContext, openWithoutContext, residentialContextApplies } from './residentialContext';

export interface NativeSourceUse { kind: string; label: string; evidence: string; needsBedrooms?: boolean; outdoorUse?: 'dining' | 'open-space'; openToBelow?: boolean }
/** Spec §11.8 W8 review prefill on a recognised outdoor room (`building:` mode): its use and café link. `null` = removed by the user. */
export interface NativePublicUse { use: 'dining' | 'open-space'; cafe?: string; label: string; evidence: string }
export type NativeRoom = Pick<Room, 'id' | 'level' | 'polygon'> & Partial<Omit<Room, 'id' | 'level' | 'polygon'>> & { sourceUse?: NativeSourceUse; reviewRole?: 'elevator-shaft' | 'upper-unit-volume'; publicUse?: NativePublicUse | null };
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
  // Spec §11.8 W1 (clarification 2026-11-06, D1): 2–4 distinct native grade levels of one phase, the bridge's bound.
  if (ground && (ground.id !== levelId || !text(ground.phaseId) || ground.id !== 'ground:'+ground.phaseId ||
    !Array.isArray(ground.levelIds) || ground.levelIds.length < 2 || ground.levelIds.length > 4 || new Set(ground.levelIds).size !== ground.levelIds.length || levels.length !== ground.levelIds.length ||
    !ground.levelIds.every(id => text(id) && levels.some(l => record(l) && l.id === id+':'+ground.phaseId && (l.kind === 'ground' || l.grade === true)))))
    return fail('The ground assembly needs each of its two to four native ground levels once and one matching phase.');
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
    if (room.ceiling_m2_per_person !== undefined && !positive(room.ceiling_m2_per_person)) return fail('Area per person at the room ceiling must be greater than zero.');
    if (room.publicUse !== undefined && room.publicUse !== null && (!record(room.publicUse) || !['dining', 'open-space'].includes(room.publicUse.use) || (room.publicUse.cafe !== undefined && !roomIds.has(room.publicUse.cafe)) || !text(room.publicUse.label) || !text(room.publicUse.evidence)))
      return fail(`The public space use of ${room.label || room.id} is invalid.`);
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
  // Spec §11.8 W8 (building: mode only): prefill each passing recognised outdoor room once, W4 style; a use the user removed
  // (`publicUse: null`) and a stated ceiling are never overwritten.
  if (building) for (const row of publicSpaceStatus(draft)) {
    const room = draft.rooms.find(r => r.id === row.room)!;
    if (row.reason || room.publicUse !== undefined) continue;
    room.publicUse = { use: row.use, ...(row.cafe ? { cafe: row.cafe } : {}), label: row.label, evidence: row.evidence };
    if (room.ceiling_m2_per_person === undefined) room.ceiling_m2_per_person = OUTDOOR_CEILING_M2_PER_PERSON;
  }
  return structuredClone(draft);
}

/** Spec §11.8 W6 / W7 ceiling prefill on a used outdoor room (A, WB21; the retail-food Val `outdoor-ceiling`). */
export const OUTDOOR_CEILING_M2_PER_PERSON = 1.5;
const isGradeLevel = (draft: NativeDraft, id: string) => draft.levels.some(l => l.id === id && (l.kind === 'ground' || l.grade === true));
const isPublicCafe = (r: NativeRoom) => r.tag === 'cafe-kitchen' && r.access === 'public';
export interface PublicSpaceRow { room: string; roomLabel: string; use: 'dining' | 'open-space'; cafe?: string; doors?: number; reason?: 'no street door' | 'not on a grade level' | 'no public café reached'; label: string; evidence: string }
/**
 * Spec §11.8 W8 checks on the draft (after W10 and after every edit): an open space needs a grade level and an own street
 * entrance; an outdoor dining room needs a grade level and a public route from a café on its level crossing only recognised
 * outdoor rooms through ≤ 2 passable doors (several cafés: fewest doors, then plan order). A café links to at most one open
 * space, the nearest by the same rule.
 */
export function publicSpaceStatus(draft: NativeDraft): PublicSpaceRow[] {
  const rooms = new Map(draft.rooms.map(r => [r.id, r]));
  const outdoor = (id: string) => rooms.get(id)?.sourceUse?.kind === 'outdoor';
  /** Fewest passable doors from a café to each recognised outdoor room, crossing only recognised outdoor rooms (≤ 2). */
  const fromCafe = (cafe: NativeRoom): Map<string, number> => {
    const out = new Map<string, number>(); let front = [cafe.id];
    for (let n = 1; n <= 2 && front.length; n++) {
      const next: string[] = [];
      for (const id of front) for (const d of draft.doors) {
        if (d.level !== cafe.level || !d.rooms?.includes(id) || !isPassable({ kind: d.kind ?? 'door' } as Door)) continue;
        for (const o of d.rooms) if (o !== 'outside' && o !== cafe.id && outdoor(o) && !out.has(o)) { out.set(o, n); next.push(o); }
      }
      front = next;
    }
    return out;
  };
  const cafes = draft.rooms.filter(isPublicCafe).map(c => ({ c, reach: fromCafe(c) }));
  const nearestCafe = (id: string) => cafes.filter(x => x.reach.has(id)).sort((a, b) => a.reach.get(id)! - b.reach.get(id)!)[0];
  const ownStreet = (id: string) => draft.entrances.some(e => e.kind === 'street' && e.door !== undefined && draft.doors.some(d => d.id === e.door && d.rooms?.includes(id) && d.rooms.includes('outside')));
  const rows: PublicSpaceRow[] = [];
  for (const r of draft.rooms) {
    const use = r.sourceUse?.kind === 'outdoor' ? r.sourceUse.outdoorUse : undefined;
    if (use !== 'dining' && use !== 'open-space') continue;
    const name = r.label || r.id;
    const base = { room: r.id, roomLabel: name, use, evidence: `${r.sourceUse!.evidence} Use from the room name, editable.` };
    if (!isGradeLevel(draft, r.level)) { rows.push({ ...base, reason: 'not on a grade level', label: `${name}: not used: not on a grade level` }); continue; }
    if (use === 'dining') {
      const c = nearestCafe(r.id);
      if (!c) { rows.push({ ...base, reason: 'no public café reached', label: `${name}: not used: no public café reached` }); continue; }
      const via = c.reach.get(r.id)!;
      rows.push({ ...base, cafe: c.c.id, doors: via, label: `Outdoor dining of ${c.c.label || c.c.id} (from the room name)`, evidence: `${base.evidence} Linked to ${c.c.label || c.c.id}: public route through ${via} door${via === 1 ? '' : 's'} crossing only outdoor rooms.` });
    } else {
      if (!ownStreet(r.id)) { rows.push({ ...base, reason: 'no street door', label: `${name}: not used: no street door` }); continue; }
      rows.push({ ...base, label: 'Public open space (from the room name)' });
    }
  }
  // A café links to at most one open space: the nearest passing one (fewest doors, then plan order).
  for (const { c, reach } of cafes) {
    const best = rows.filter(x => x.use === 'open-space' && !x.reason && !x.cafe && reach.has(x.room)).sort((a, b) => reach.get(a.room)! - reach.get(b.room)!)[0];
    if (!best) continue;
    const via = reach.get(best.room)!;
    best.cafe = c.id; best.doors = via;
    best.label = `Public open space, linked to ${c.label || c.id} (from the room name)`;
    best.evidence += ` Linked to ${c.label || c.id}: takeaway customers may sit here (public route through ${via} door${via === 1 ? '' : 's'}).`;
  }
  return rows;
}

/** Captured chair families inside a room's outline (native furnishing locations), for OUTDOOR_SEATS_UNPLACED. */
function chairsIn(draft: NativeDraft, room: NativeRoom): number {
  const ns = draft.native_source;
  if (!record(ns) || !Array.isArray(ns.furnishingLocations)) return 0;
  const native = room.level.split(':')[0]; // the room's native level (`<native id>:<phase id>`)
  return ns.furnishingLocations.filter(f => record(f) && (f.levelId === undefined || f.levelId === native) && /chair|seat|bench|stool/i.test(`${f.family ?? ''} ${f.name ?? ''}`) &&
    Array.isArray(f.point) && f.point.length >= 2 && finitePoint([Number(f.point[0]), Number(f.point[1])]) && pointInPolygon([Number(f.point[0]), Number(f.point[1])], room.polygon)).length;
}

/**
 * Spec §11.8 W10 review rows: each opening on an outdoor room's open edge with its street entrance and evidence. A run removed
 * entirely under blocking plan obstacles (amendment (a), 2026-11-06) is listed with `door` '' and `removedEntirely` true.
 */
export interface NativeOpenEdge { door: string; entrance?: string; room: string; label: string; evidence: string; removedEntirely?: true }
const meters = (v: number) => `${Math.round(v * 1000) / 1000} m`;
interface RemovedSpan { from_m: number; to_m: number; length_m: number; obstacleId: string }
const removedSpans = (row: Record<string, unknown>): RemovedSpan[] => Array.isArray(row.removed)
  ? row.removed.filter((r): r is RemovedSpan => record(r) && finite(r.from_m) && finite(r.to_m) && finite(r.length_m) && text(r.obstacleId)) : [];
const obstacleName = (draft: NativeDraft, id: string) => { const o = draft.obstacles.find((x) => x.id === id) as { name?: unknown } | undefined; return o && text(o.name) ? o.name : id; };
const underObstacles = (draft: NativeDraft, spans: RemovedSpan[]) =>
  spans.map((r) => `${meters(r.length_m)} under ${obstacleName(draft, r.obstacleId)} (${r.obstacleId}; at ${meters(r.from_m)}–${meters(r.to_m)} along the line)`).join(', ');
export function nativeOpenEdges(draft: NativeDraft): NativeOpenEdge[] {
  const ns = draft.native_source;
  if (!record(ns) || !Array.isArray(ns.doorProvenance)) return [];
  const out: NativeOpenEdge[] = [];
  for (const row of ns.doorProvenance) {
    if (!record(row) || row.openEdge !== true) continue;
    if (!text(row.id)) {
      const gone = removedSpans(row);
      if (!gone.length) continue;
      const names = [...new Set(gone.map((r) => obstacleName(draft, r.obstacleId)))];
      const shorts = Array.isArray(row.shortPartsM) ? row.shortPartsM.filter((s): s is [number, number] => Array.isArray(s) && s.length === 2 && finite(s[0]) && finite(s[1])) : [];
      out.push({ door: '', room: text(row.roomId) ? row.roomId : '', removedEntirely: true, label: `Open edge under ${names.join(', ')}, no entrance`,
        evidence: [`Separation line ${text(row.nativeBoundaryId) ? row.nativeBoundaryId : '(unknown)'}: open edge under ${names.join(', ')}, no entrance. Removed: ${underObstacles(draft, gone)}.`,
          ...(shorts.length ? [`Open edge < 1.0 m, no entrance: ${shorts.map(([a, b]) => meters(b - a)).join(', ')}.`] : []),
          'Fix it in the model (move the obstacle) or draw the entrance with the door edit.'].join(' ') });
      continue;
    }
    const door = draft.doors.find(d => d.id === row.id);
    if (!door) continue;
    const room = text(row.roomId) ? row.roomId : door.rooms?.find(id => id !== 'outside') ?? '';
    const spans = Array.isArray(row.removedSpansM) ? row.removedSpansM.filter((s): s is [number, number] => Array.isArray(s) && s.length === 2 && finite(s[0]) && finite(s[1])) : [];
    const shorts = Array.isArray(row.shortPartsM) ? row.shortPartsM.filter((s): s is [number, number] => Array.isArray(s) && s.length === 2 && finite(s[0]) && finite(s[1])) : [];
    const run = finite(row.runLengthM) ? row.runLengthM : Math.hypot(door.segment[1][0] - door.segment[0][0], door.segment[1][1] - door.segment[0][1]);
    const evidence = [`Separation line ${text(row.nativeBoundaryId) ? row.nativeBoundaryId : '(unknown)'}, open run ${meters(run)}.`,
      spans.length ? `Blocked parts removed: ${spans.map(([a, b]) => `${meters(b - a)} (at ${meters(a)}–${meters(b)} along the line)`).join(', ')}.` : 'No blocked part removed.',
      ...(removedSpans(row).length ? [`Under plan obstacles: ${underObstacles(draft, removedSpans(row))}.`] : []),
      ...(shorts.length ? [`Open edge < 1.0 m, no entrance: ${shorts.map(([a, b]) => meters(b - a)).join(', ')}.`] : [])].join(' ');
    out.push({ door: door.id, entrance: draft.entrances.find(e => e.door === door.id)?.id, room, label: 'Street entrance from the room boundary: no wall', evidence });
  }
  return out;
}
/** Remove a W10 opening: its threshold and its entrance go, and the remaining street entrances take the equal split again. */
export function removeOpenEdge(draft: NativeDraft, doorId: string): NativeDraft {
  if (!doorId || !nativeOpenEdges(draft).some(row => row.door === doorId)) return fail('Only an open edge from the room boundary can be removed here.');
  return applyDraftEdit(draft, next => {
    next.doors = next.doors.filter(d => d.id !== doorId);
    next.entrances = next.entrances.filter(e => e.door !== doorId);
    if (next.entrances.length && next.entrances.every(e => e.kind === 'street')) next.entrances = next.entrances.map(e => ({ ...e, arrival_share: 1 / next.entrances.length }));
  });
}
/** Spec §11.8 W11 `CORE_NO_GRADE` answer (2) "run anyway": the office occupants with no route get W_NO_ROUTE. Recorded in the draft. */
export function answerCoreNoGrade(draft: NativeDraft, answer: 'run-anyway'): NativeDraft {
  if (answer !== 'run-anyway') return fail('Answer CORE_NO_GRADE by fixing the source or the door / stop edit, or run anyway.');
  return applyDraftEdit(draft, next => { next.native_source = { ...(record(next.native_source) ? next.native_source : {}), coreNoGrade: 'run-anyway' }; });
}
const runAnyway = (draft: NativeDraft) => record(draft.native_source) && draft.native_source.coreNoGrade === 'run-anyway';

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
  // Spec §11.8 W8: removing a public space use removes its ceiling prefill too.
  if ('publicUse' in change && change.publicUse === null) delete room.ceiling_m2_per_person;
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

export type NativeReviewResult = { opened: OpenedPlan | null; issues: string[]; population: number; arrival?: { entrances: number; reaching: number }; notes?: string[] };
export function prepareNativeReview(draft: NativeDraft, file: string, sourceWarnings: string[] = [],study?:PublicStudySettings): NativeReviewResult {
  if (study || !isBuildingDraft(draft)) return prepareReview(draft, file, sourceWarnings, study);
  // Spec §11.8 W8 / W10 / W11, building: mode. The W8 checks run on the draft (after W10 and every edit); their "not used"
  // notes are returned with every result (also when the run is blocked) and shown in the opened plan's warnings.
  const status = publicSpaceStatus(draft);
  const notes = [...status.filter(r => r.reason).map(r => r.label)];
  const r = prepareReview(draft, file, sourceWarnings, undefined, status, notes);
  if (r.opened) r.opened.warnings = [...r.opened.warnings, ...notes.filter(n => !r.opened!.warnings.includes(n))];
  return { ...r, notes };
}

function prepareReview(draft: NativeDraft, file: string, sourceWarnings: string[], study: PublicStudySettings | undefined, status?: PublicSpaceRow[], notes: string[] = []): NativeReviewResult {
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
  // Spec §11.8 W8: a linked outdoor dining room with no source seat is a missing detail (OUTDOOR_SEATS_UNPLACED, WB14).
  const used = (status ?? []).filter(row => !row.reason && draft.rooms.find(r => r.id === row.room)?.publicUse);
  for (const row of used) {
    const room = draft.rooms.find(r => r.id === row.room)!, pu = room.publicUse!;
    if (pu.use !== 'dining' || !pu.cafe) continue;
    if (!draft.targets.some(t => t.room === room.id && t.type === 'seat' && !t.auto_generated && t.fixture === undefined))
      issues.push(`OUTDOOR_SEATS_UNPLACED ${room.label || room.id}: no seat is placed (${chairsIn(draft, room)} captured chairs inside the outline). Place seats with the target edit, or remove the outdoor dining use.`);
  }
  if (issues.length) return { opened:null,issues,population:0 };
  // Spec §11.8 W11: residential as context — the review opens the draft without its context elements (the draft is kept).
  const context = !study && residentialContextApplies(draft) ? classifyResidentialContext(draft) : undefined;
  const opening = context ? openWithoutContext(draft, context) : undefined;
  const raw = opening ? opening.raw : structuredClone(draft);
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
  // Spec §11.8 W5 (clarification 2026-11-06, D3): in building: mode public demand counts as occupancy (a public room or a
  // listed open space); single-level, ground: and public-study reviews keep today's check.
  const publicDemand = isBuildingDraft(draft) && (plan.rooms.some(room => room.tag === 'retail' || (room.tag === 'cafe-kitchen' && room.access === 'public')) || used.some(row => row.use === 'open-space'));
  if (!population&&!study&&!publicDemand) issues.push('Assign an occupied office or unit and its occupancy assumptions. This plan currently generates no occupants.');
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
  // Spec §11.8 W11 office reach (CORE_NO_GRADE, re-homed from W9): after removal, an office anchor that no entrance reaches
  // blocks the run with the gap of each remaining link on its level; answers: fix it, or run anyway (W_NO_ROUTE).
  const coreNoGrade = context ? plan.rooms.filter(room => (room.tag === 'open-plan' || room.tag === 'cellular') && !plan.entrances.some(e => reachFrom([e]).has(room.id))) : [];
  const levelName = (id: string) => plan.levels.find(l => l.id === id)?.name || id;
  const isGrade = (id: string) => plan.levels.some(l => l.id === id && (l.kind === 'ground' || l.grade === true));
  if (coreNoGrade.length && !runAnyway(draft)) for (const room of coreNoGrade) {
    const gaps = plan.vertical_links.filter(link => link.stops.some(stop => stop.level === room.level)).map(link => {
      const grades = link.stops.filter(stop => isGrade(stop.level));
      if (!grades.length) return `${link.id}: no stop on a grade level`;
      const parts = grades.map(stop => !plan.doors.some(door => isPassable(door) && door.rooms.includes(stop.room)) ? `no captured door on ${levelName(stop.level)}` : `${plan.rooms.find(r => r.id === stop.room)?.label || stop.room} on ${levelName(stop.level)} reaches no street entrance`);
      return `${link.id}: ${[...new Set(parts)].join('; ')}`;
    });
    issues.push(`CORE_NO_GRADE {group: "commercial"} ${room.label || room.id}: no street entrance reaches it after residential context is removed. ${gaps.length ? gaps.join('. ') + '.' : `No link stops on ${levelName(room.level)}.`} Fix it by a source re-sync or the door / stop edit, or run anyway (its office occupants get W_NO_ROUTE).`);
  }
  const unreachable = (study ? [] : occupied).filter(room => !reached.has(room.id) && !coreNoGrade.includes(room));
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
  const warnings = [...sourceWarnings, ...result.warnings, ...(opening?.notes ?? []), ...(context?.notes ?? []), ...notes];
  if (context && coreNoGrade.length && runAnyway(draft)) warnings.push(`Run anyway (CORE_NO_GRADE): ${coreNoGrade.map(room => room.label || room.id).join(', ')} has no route from a street entrance; its office occupants get W_NO_ROUTE.`);
  if (context?.rooms.length) warnings.push(`Residential (not simulated): ${context.rooms.length} rooms and ${context.links.length} links are drawn as context, from the stops served${context.levels.length ? `; floors ${context.levels.map(levelName).join(', ')}` : ''}. Residential stairs are not simulated, so they are not counted as exits.`);
  if (deadEnds.length) warnings.push(`${deadEnds.length} of ${plan.entrances.length} entrances cannot reach every occupied room: ${tally(deadEnds.map(entranceName))}. ` +
    'Office workers and residents arrive only by entrances that reach their room; residential visitors, couriers and office visitors are not filtered and may still fail to route there (W_NO_ROUTE). ' +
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
    // Spec §11.8 W8: the passing, kept outdoor uses become the stated W6 / W7 keys (café links in plan order).
    const dining = new Map<string, string[]>();
    const openSpace: { room: string; cafe?: string }[] = [];
    for (const row of used) {
      const pu = draft.rooms.find(r => r.id === row.room)!.publicUse!;
      if (!plan.rooms.some(r => r.id === row.room)) continue;
      if (pu.use === 'dining' && pu.cafe) dining.set(pu.cafe, [...(dining.get(pu.cafe) ?? []), row.room]);
      if (pu.use === 'open-space') openSpace.push({ room: row.room, ...(pu.cafe ? { cafe: pu.cafe } : {}) });
    }
    const space = { ...(dining.size ? { outdoor_dining: { links: [...dining].map(([cafe, rooms]) => ({ cafe, rooms })) } } : {}), ...(openSpace.length ? { open_space: { rooms: openSpace } } : {}) };
    const building: OpenedPlan['runConfig'] = { preset: office && homes ? 'mixed-use' : homes ? 'residential' : 'office', run: { seed: 1, walk_cell_m: .25, snapshot_every_s: 900, snapshot_offset_s: 450 }, ...(publicRoom || dining.size || openSpace.length ? { public: space } : {}) } as OpenedPlan['runConfig'];
    return { opened: issues.length ? null : { plan, rawPlan: result.rawPlan, hash: result.hash, file, warnings, runConfig: building, runLabel: 'whole-building day' }, issues, population, arrival };
  }
  return { opened: issues.length ? null : { plan, rawPlan: result.rawPlan, hash: result.hash, file, warnings,...(runConfig?{runConfig,runLabel:'public visit study'}:{}) }, issues, population, arrival };
}
